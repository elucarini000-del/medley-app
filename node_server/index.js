/**
 * MEDLEY - Node.js Frontend Server
 * 
 * This server handles:
 * 1. Serving the frontend UI
 * 2. Proxying requests to the Python backend on Emergent
 * 3. Downloading completed mixes to local storage
 * 
 * API Base URL: https://stem-mix-lab.preview.emergentagent.com
 */

const express = require('express');
const multer = require('multer');
const axios = require('axios');
const FormData = require('form-data');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 80;

// Emergent API URL
const EMERGENT_API_URL = 'https://stem-mix-lab.preview.emergentagent.com';

// Local uploads directory
const LOCAL_UPLOADS_DIR = '/root/medley/uploads';

// Ensure uploads directory exists
if (!fs.existsSync(LOCAL_UPLOADS_DIR)) {
    fs.mkdirSync(LOCAL_UPLOADS_DIR, { recursive: true });
    console.log(`Created uploads directory: ${LOCAL_UPLOADS_DIR}`);
}

// Multer configuration for file uploads
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, LOCAL_UPLOADS_DIR);
    },
    filename: (req, file, cb) => {
        const timestamp = Date.now();
        const ext = path.extname(file.originalname);
        cb(null, `track_${timestamp}${ext}`);
    }
});

const upload = multer({ 
    storage: storage,
    limits: { fileSize: 50 * 1024 * 1024 } // 50MB limit
});

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));

// Serve uploaded files
app.use('/uploads', express.static(LOCAL_UPLOADS_DIR));

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Poll job status until completed or error
 * @param {string} jobId - The job ID to poll
 * @param {number} maxAttempts - Maximum polling attempts
 * @param {number} intervalMs - Polling interval in milliseconds
 * @returns {Promise<object>} - Final job result
 */
async function pollJobStatus(jobId, maxAttempts = 60, intervalMs = 5000) {
    console.log(`[POLL] Starting to poll job: ${jobId}`);
    
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            const response = await axios.get(`${EMERGENT_API_URL}/api/stems/job/${jobId}`, {
                timeout: 10000
            });
            
            const { status, progress, result, error } = response.data;
            console.log(`[POLL] Attempt ${attempt}: status=${status}, progress=${progress}%`);
            
            if (status === 'completed') {
                console.log(`[POLL] Job completed successfully!`);
                return { success: true, result };
            }
            
            if (status === 'error') {
                console.log(`[POLL] Job failed: ${error}`);
                return { success: false, error };
            }
            
            // Wait before next poll
            await new Promise(resolve => setTimeout(resolve, intervalMs));
            
        } catch (err) {
            console.error(`[POLL] Error polling job: ${err.message}`);
            // Continue polling on network errors
            await new Promise(resolve => setTimeout(resolve, intervalMs));
        }
    }
    
    return { success: false, error: 'Polling timeout - job took too long' };
}

/**
 * Download a file from Emergent API and save locally
 * @param {string} remoteUrl - The API path to download from
 * @param {string} localFilename - Local filename to save as
 * @returns {Promise<string>} - Local file path
 */
async function downloadFile(remoteUrl, localFilename) {
    const fullUrl = `${EMERGENT_API_URL}${remoteUrl}`;
    const localPath = path.join(LOCAL_UPLOADS_DIR, localFilename);
    
    console.log(`[DOWNLOAD] Downloading: ${fullUrl}`);
    console.log(`[DOWNLOAD] Saving to: ${localPath}`);
    
    const response = await axios({
        method: 'GET',
        url: fullUrl,
        responseType: 'stream',
        timeout: 60000 // 60 second timeout for large files
    });
    
    const writer = fs.createWriteStream(localPath);
    response.data.pipe(writer);
    
    return new Promise((resolve, reject) => {
        writer.on('finish', () => {
            const stats = fs.statSync(localPath);
            console.log(`[DOWNLOAD] Complete: ${localFilename} (${(stats.size / 1024 / 1024).toFixed(2)} MB)`);
            resolve(localPath);
        });
        writer.on('error', reject);
    });
}

// ============================================================================
// API ENDPOINTS
// ============================================================================

/**
 * Health check endpoint
 */
app.get('/health', (req, res) => {
    res.json({ 
        status: 'healthy', 
        service: 'medley-nodejs-frontend',
        emergent_api: EMERGENT_API_URL,
        uploads_dir: LOCAL_UPLOADS_DIR
    });
});

/**
 * List local uploads
 */
app.get('/api/local/files', (req, res) => {
    try {
        const files = fs.readdirSync(LOCAL_UPLOADS_DIR)
            .filter(f => f.endsWith('.mp3') || f.endsWith('.wav'))
            .map(f => {
                const stats = fs.statSync(path.join(LOCAL_UPLOADS_DIR, f));
                return {
                    name: f,
                    size: stats.size,
                    created: stats.birthtime,
                    url: `/uploads/${f}`
                };
            })
            .sort((a, b) => b.created - a.created);
        
        res.json({ success: true, files });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * MAIN ENDPOINT: Create Magic Mix
 * 
 * This endpoint:
 * 1. Receives two audio files from the frontend
 * 2. Sends them to Emergent API for processing
 * 3. Polls for job completion
 * 4. Downloads the result to local storage
 * 5. Returns success with local file URL
 */
app.post('/api/magic-mix', upload.fields([
    { name: 'track1', maxCount: 1 },
    { name: 'track2', maxCount: 1 }
]), async (req, res) => {
    console.log('\n========================================');
    console.log('[MAGIC-MIX] New request received');
    console.log('========================================');
    
    try {
        // Validate files
        if (!req.files || !req.files.track1 || !req.files.track2) {
            return res.status(400).json({ 
                success: false, 
                error: 'Both track1 and track2 files are required' 
            });
        }
        
        const track1Path = req.files.track1[0].path;
        const track2Path = req.files.track2[0].path;
        
        console.log(`[MAGIC-MIX] Track 1: ${track1Path}`);
        console.log(`[MAGIC-MIX] Track 2: ${track2Path}`);
        
        // Get effect options from request
        const applyBeatDrop = req.body.beat_drop === 'true' || req.body.beat_drop === true;
        const applyHighPass = req.body.high_pass === 'true' || req.body.high_pass === true;
        
        console.log(`[MAGIC-MIX] Effects: beat_drop=${applyBeatDrop}, high_pass=${applyHighPass}`);
        
        // Step 1: Send files to Emergent API (async endpoint)
        console.log('[MAGIC-MIX] Step 1: Sending files to Emergent API...');
        
        const formData = new FormData();
        formData.append('file1', fs.createReadStream(track1Path));
        formData.append('file2', fs.createReadStream(track2Path));
        formData.append('apply_beat_drop_effect', applyBeatDrop.toString());
        formData.append('apply_high_pass_effect', applyHighPass.toString());
        
        const startResponse = await axios.post(
            `${EMERGENT_API_URL}/api/stems/magic-mix-async`,
            formData,
            {
                headers: {
                    ...formData.getHeaders()
                },
                timeout: 30000, // 30 second timeout for initial request
                maxContentLength: Infinity,
                maxBodyLength: Infinity
            }
        );
        
        if (!startResponse.data.success) {
            throw new Error(startResponse.data.error || 'Failed to start job');
        }
        
        const jobId = startResponse.data.job_id;
        console.log(`[MAGIC-MIX] Job started: ${jobId}`);
        
        // Step 2: Poll for completion
        console.log('[MAGIC-MIX] Step 2: Polling for completion...');
        
        const pollResult = await pollJobStatus(jobId, 60, 5000); // Max 5 minutes
        
        if (!pollResult.success) {
            throw new Error(pollResult.error || 'Job failed');
        }
        
        const { result } = pollResult;
        console.log(`[MAGIC-MIX] Job completed! Mix ID: ${result.mix_id}`);
        
        // Step 3: Download the resulting files
        console.log('[MAGIC-MIX] Step 3: Downloading results...');
        
        const mixId = result.mix_id;
        const wavFilename = `${mixId}.wav`;
        const mp3Filename = `${mixId}.mp3`;
        
        // Download WAV
        const localWavPath = await downloadFile(result.mix_url, wavFilename);
        
        // Download MP3
        const mp3Url = result.mix_url.replace('.wav', '.mp3');
        let localMp3Path = null;
        try {
            localMp3Path = await downloadFile(mp3Url, mp3Filename);
        } catch (mp3Err) {
            console.log(`[MAGIC-MIX] MP3 download skipped: ${mp3Err.message}`);
        }
        
        // Step 4: Cleanup temp files
        console.log('[MAGIC-MIX] Step 4: Cleaning up...');
        try {
            fs.unlinkSync(track1Path);
            fs.unlinkSync(track2Path);
        } catch (cleanupErr) {
            console.log(`[MAGIC-MIX] Cleanup warning: ${cleanupErr.message}`);
        }
        
        // Step 5: Return success response
        console.log('[MAGIC-MIX] SUCCESS!');
        console.log('========================================\n');
        
        res.json({
            success: true,
            message: 'Magic Mix created successfully!',
            mix_id: mixId,
            files: {
                wav: {
                    filename: wavFilename,
                    url: `/uploads/${wavFilename}`,
                    local_path: localWavPath
                },
                mp3: localMp3Path ? {
                    filename: mp3Filename,
                    url: `/uploads/${mp3Filename}`,
                    local_path: localMp3Path
                } : null
            },
            effects: {
                beat_drop: applyBeatDrop,
                high_pass: applyHighPass
            }
        });
        
    } catch (err) {
        console.error('[MAGIC-MIX] ERROR:', err.message);
        console.error(err.stack);
        console.log('========================================\n');
        
        res.status(500).json({
            success: false,
            error: err.message,
            details: err.response?.data || null
        });
    }
});

/**
 * Check job status (proxy to Emergent API)
 */
app.get('/api/job/:jobId', async (req, res) => {
    try {
        const response = await axios.get(
            `${EMERGENT_API_URL}/api/stems/job/${req.params.jobId}`,
            { timeout: 10000 }
        );
        res.json(response.data);
    } catch (err) {
        res.status(500).json({ 
            success: false, 
            error: err.message 
        });
    }
});

/**
 * Proxy health check to Emergent API
 */
app.get('/api/emergent/health', async (req, res) => {
    try {
        const response = await axios.get(
            `${EMERGENT_API_URL}/api/health`,
            { timeout: 10000 }
        );
        res.json({
            local_status: 'healthy',
            emergent_status: response.data
        });
    } catch (err) {
        res.json({
            local_status: 'healthy',
            emergent_status: 'unreachable',
            error: err.message
        });
    }
});

// ============================================================================
// SIMPLE HTML FRONTEND
// ============================================================================

app.get('/', (req, res) => {
    res.send(`
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Medley - Magic Mix</title>
    <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            background: linear-gradient(135deg, #1a1a2e 0%, #16213e 100%);
            color: #fff;
            min-height: 100vh;
            padding: 20px;
        }
        .container {
            max-width: 600px;
            margin: 0 auto;
        }
        h1 {
            text-align: center;
            font-size: 2.5rem;
            margin-bottom: 30px;
            background: linear-gradient(90deg, #e94560, #533483);
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
        }
        .upload-box {
            background: rgba(255,255,255,0.1);
            border-radius: 12px;
            padding: 20px;
            margin-bottom: 20px;
        }
        .upload-box h3 {
            margin-bottom: 10px;
            color: #e94560;
        }
        input[type="file"] {
            width: 100%;
            padding: 10px;
            background: rgba(0,0,0,0.3);
            border: 2px dashed rgba(255,255,255,0.3);
            border-radius: 8px;
            color: #fff;
            cursor: pointer;
        }
        .effects {
            display: flex;
            gap: 20px;
            margin-bottom: 20px;
        }
        .effect-toggle {
            display: flex;
            align-items: center;
            gap: 8px;
        }
        .effect-toggle input {
            width: 20px;
            height: 20px;
        }
        button {
            width: 100%;
            padding: 15px 30px;
            font-size: 1.2rem;
            font-weight: bold;
            background: linear-gradient(90deg, #e94560, #533483);
            border: none;
            border-radius: 8px;
            color: #fff;
            cursor: pointer;
            transition: transform 0.2s, box-shadow 0.2s;
        }
        button:hover {
            transform: translateY(-2px);
            box-shadow: 0 5px 20px rgba(233, 69, 96, 0.4);
        }
        button:disabled {
            opacity: 0.6;
            cursor: not-allowed;
            transform: none;
        }
        #status {
            margin-top: 20px;
            padding: 15px;
            border-radius: 8px;
            text-align: center;
            display: none;
        }
        #status.loading {
            display: block;
            background: rgba(83, 52, 131, 0.5);
        }
        #status.success {
            display: block;
            background: rgba(46, 204, 113, 0.5);
        }
        #status.error {
            display: block;
            background: rgba(231, 76, 60, 0.5);
        }
        .progress-bar {
            width: 100%;
            height: 10px;
            background: rgba(0,0,0,0.3);
            border-radius: 5px;
            margin-top: 10px;
            overflow: hidden;
        }
        .progress-fill {
            height: 100%;
            background: linear-gradient(90deg, #e94560, #533483);
            transition: width 0.3s;
        }
        #result {
            margin-top: 20px;
            display: none;
        }
        #result.show {
            display: block;
        }
        .download-btn {
            display: inline-block;
            margin: 5px;
            padding: 10px 20px;
            background: #2ecc71;
            text-decoration: none;
            color: #fff;
            border-radius: 5px;
        }
        .files-list {
            margin-top: 30px;
            background: rgba(255,255,255,0.05);
            border-radius: 12px;
            padding: 20px;
        }
        .files-list h3 {
            margin-bottom: 15px;
        }
        .file-item {
            padding: 10px;
            background: rgba(0,0,0,0.2);
            border-radius: 5px;
            margin-bottom: 10px;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }
        .file-item a {
            color: #e94560;
        }
    </style>
</head>
<body>
    <div class="container">
        <h1>Medley</h1>
        
        <form id="mixForm">
            <div class="upload-box">
                <h3>Track 1 (Vocals + Drums source)</h3>
                <input type="file" name="track1" id="track1" accept="audio/*" required>
            </div>
            
            <div class="upload-box">
                <h3>Track 2 (Instrumental source)</h3>
                <input type="file" name="track2" id="track2" accept="audio/*" required>
            </div>
            
            <div class="effects">
                <label class="effect-toggle">
                    <input type="checkbox" name="beat_drop" id="beat_drop">
                    <span>Beat Drop (+6dB Bass)</span>
                </label>
                <label class="effect-toggle">
                    <input type="checkbox" name="high_pass" id="high_pass">
                    <span>High-Pass Filter</span>
                </label>
            </div>
            
            <button type="submit" id="submitBtn">Create Magic Mix</button>
        </form>
        
        <div id="status">
            <div id="statusText">Processing...</div>
            <div class="progress-bar">
                <div class="progress-fill" id="progressFill" style="width: 0%"></div>
            </div>
        </div>
        
        <div id="result">
            <h3>Download Your Mix:</h3>
            <div id="downloadLinks"></div>
        </div>
        
        <div class="files-list">
            <h3>Recent Mixes</h3>
            <div id="filesList">Loading...</div>
        </div>
    </div>
    
    <script>
        const form = document.getElementById('mixForm');
        const submitBtn = document.getElementById('submitBtn');
        const status = document.getElementById('status');
        const statusText = document.getElementById('statusText');
        const progressFill = document.getElementById('progressFill');
        const result = document.getElementById('result');
        const downloadLinks = document.getElementById('downloadLinks');
        const filesList = document.getElementById('filesList');
        
        // Load existing files on page load
        loadFiles();
        
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            
            const track1 = document.getElementById('track1').files[0];
            const track2 = document.getElementById('track2').files[0];
            
            if (!track1 || !track2) {
                alert('Please select both tracks');
                return;
            }
            
            // Prepare form data
            const formData = new FormData();
            formData.append('track1', track1);
            formData.append('track2', track2);
            formData.append('beat_drop', document.getElementById('beat_drop').checked);
            formData.append('high_pass', document.getElementById('high_pass').checked);
            
            // Update UI
            submitBtn.disabled = true;
            status.className = 'loading';
            statusText.textContent = 'Uploading tracks...';
            progressFill.style.width = '5%';
            result.className = '';
            
            try {
                // Start the mix process
                statusText.textContent = 'Processing... This may take 1-2 minutes.';
                progressFill.style.width = '10%';
                
                const response = await fetch('/api/magic-mix', {
                    method: 'POST',
                    body: formData
                });
                
                const data = await response.json();
                
                if (data.success) {
                    // Success!
                    status.className = 'success';
                    statusText.textContent = 'Magic Mix created successfully!';
                    progressFill.style.width = '100%';
                    
                    // Show download links
                    result.className = 'show';
                    downloadLinks.innerHTML = '';
                    
                    if (data.files.wav) {
                        downloadLinks.innerHTML += '<a href="' + data.files.wav.url + '" class="download-btn" download>Download WAV</a>';
                    }
                    if (data.files.mp3) {
                        downloadLinks.innerHTML += '<a href="' + data.files.mp3.url + '" class="download-btn" download>Download MP3</a>';
                    }
                    
                    // Reload files list
                    loadFiles();
                    
                } else {
                    throw new Error(data.error || 'Unknown error');
                }
                
            } catch (err) {
                status.className = 'error';
                statusText.textContent = 'Error: ' + err.message;
                progressFill.style.width = '0%';
            } finally {
                submitBtn.disabled = false;
            }
        });
        
        async function loadFiles() {
            try {
                const response = await fetch('/api/local/files');
                const data = await response.json();
                
                if (data.success && data.files.length > 0) {
                    filesList.innerHTML = data.files.map(f => 
                        '<div class="file-item">' +
                        '<span>' + f.name + ' (' + (f.size / 1024 / 1024).toFixed(2) + ' MB)</span>' +
                        '<a href="' + f.url + '" download>Download</a>' +
                        '</div>'
                    ).join('');
                } else {
                    filesList.innerHTML = '<p>No mixes yet. Create your first one above!</p>';
                }
            } catch (err) {
                filesList.innerHTML = '<p>Error loading files</p>';
            }
        }
    </script>
</body>
</html>
    `);
});

// ============================================================================
// START SERVER
// ============================================================================

app.listen(PORT, '0.0.0.0', () => {
    console.log('============================================');
    console.log('  MEDLEY NODE.JS SERVER');
    console.log('============================================');
    console.log(`  Local server:    http://0.0.0.0:${PORT}`);
    console.log(`  Emergent API:    ${EMERGENT_API_URL}`);
    console.log(`  Uploads folder:  ${LOCAL_UPLOADS_DIR}`);
    console.log('============================================');
});
