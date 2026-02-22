/**
 * MEDLEY PRO - Node.js Backend Server
 * 
 * Architecture:
 * - Serves static frontend from /public folder
 * - Proxies requests to Emergent Python API
 * - Downloads completed mixes to local storage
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
    limits: { fileSize: 50 * 1024 * 1024 }
});

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve static frontend from public folder
app.use(express.static(path.join(__dirname, 'public')));

// Serve uploaded files
app.use('/uploads', express.static(LOCAL_UPLOADS_DIR));

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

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
            
            await new Promise(resolve => setTimeout(resolve, intervalMs));
            
        } catch (err) {
            console.error(`[POLL] Error polling job: ${err.message}`);
            await new Promise(resolve => setTimeout(resolve, intervalMs));
        }
    }
    
    return { success: false, error: 'Polling timeout - job took too long' };
}

async function downloadFile(remoteUrl, localFilename) {
    const fullUrl = `${EMERGENT_API_URL}${remoteUrl}`;
    const localPath = path.join(LOCAL_UPLOADS_DIR, localFilename);
    
    console.log(`[DOWNLOAD] Downloading: ${fullUrl}`);
    console.log(`[DOWNLOAD] Saving to: ${localPath}`);
    
    const response = await axios({
        method: 'GET',
        url: fullUrl,
        responseType: 'stream',
        timeout: 60000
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

app.get('/api/health', (req, res) => {
    res.json({ 
        status: 'healthy', 
        service: 'medley-pro-backend',
        emergent_api: EMERGENT_API_URL,
        uploads_dir: LOCAL_UPLOADS_DIR
    });
});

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
            .sort((a, b) => new Date(b.created) - new Date(a.created));
        
        res.json({ success: true, files });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * MAIN ENDPOINT: Create Magic Mix with all effects
 */
app.post('/api/magic-mix', upload.fields([
    { name: 'track1', maxCount: 1 },
    { name: 'track2', maxCount: 1 }
]), async (req, res) => {
    console.log('\n========================================');
    console.log('[MAGIC-MIX] New request received');
    console.log('========================================');
    
    try {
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
        
        // Parse effect options
        const applyPowerStop = req.body.power_stop === 'true' || req.body.power_stop === true;
        const applyBeatDrop = req.body.beat_drop === 'true' || req.body.beat_drop === true;
        const applyHighPass = req.body.high_pass === 'true' || req.body.high_pass === true;
        
        console.log(`[MAGIC-MIX] Effects: power_stop=${applyPowerStop}, beat_drop=${applyBeatDrop}, high_pass=${applyHighPass}`);
        
        // Step 1: Send files to Emergent API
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
                headers: { ...formData.getHeaders() },
                timeout: 30000,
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
        
        const pollResult = await pollJobStatus(jobId, 60, 5000);
        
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
        
        const localWavPath = await downloadFile(result.mix_url, wavFilename);
        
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
        
        console.log('[MAGIC-MIX] SUCCESS!');
        console.log('========================================\n');
        
        res.json({
            success: true,
            message: 'Magic Mix created successfully!',
            mix_id: mixId,
            files: {
                wav: { filename: wavFilename, url: `/uploads/${wavFilename}`, local_path: localWavPath },
                mp3: localMp3Path ? { filename: mp3Filename, url: `/uploads/${mp3Filename}`, local_path: localMp3Path } : null
            },
            effects: { 
                power_stop: applyPowerStop,
                beat_drop: applyBeatDrop, 
                high_pass: applyHighPass 
            }
        });
        
    } catch (err) {
        console.error('[MAGIC-MIX] ERROR:', err.message);
        console.log('========================================\n');
        
        res.status(500).json({
            success: false,
            error: err.message,
            details: err.response?.data || null
        });
    }
});

app.get('/api/job/:jobId', async (req, res) => {
    try {
        const response = await axios.get(
            `${EMERGENT_API_URL}/api/stems/job/${req.params.jobId}`,
            { timeout: 10000 }
        );
        res.json(response.data);
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/emergent/health', async (req, res) => {
    try {
        const response = await axios.get(`${EMERGENT_API_URL}/api/health`, { timeout: 10000 });
        res.json({ local_status: 'healthy', emergent_status: response.data });
    } catch (err) {
        res.json({ local_status: 'healthy', emergent_status: 'unreachable', error: err.message });
    }
});

// ============================================================================
// START SERVER
// ============================================================================

app.listen(PORT, '0.0.0.0', () => {
    console.log('');
    console.log('╔════════════════════════════════════════════╗');
    console.log('║         MEDLEY PRO - Backend Server        ║');
    console.log('╠════════════════════════════════════════════╣');
    console.log(`║  Local:     http://0.0.0.0:${PORT}              ║`);
    console.log(`║  Emergent:  ${EMERGENT_API_URL.substring(0,30)}... ║`);
    console.log(`║  Uploads:   ${LOCAL_UPLOADS_DIR}        ║`);
    console.log('╚════════════════════════════════════════════╝');
    console.log('');
});
