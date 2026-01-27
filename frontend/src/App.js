import { useState, useRef, useCallback } from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import axios from "axios";
import { Upload, Music2, Loader2, CheckCircle2, XCircle, Zap } from "lucide-react";
import { Toaster, toast } from "sonner";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const UploadZone = ({ label, file, onFileSelect, trackNumber }) => {
  const inputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleDragOver = useCallback((e) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback((e) => {
    e.preventDefault();
    setIsDragging(false);
    const droppedFile = e.dataTransfer.files[0];
    if (droppedFile && droppedFile.type.startsWith('audio/')) {
      onFileSelect(droppedFile);
    } else {
      toast.error("Please drop an audio file (MP3, WAV, etc.)");
    }
  }, [onFileSelect]);

  const handleClick = () => {
    inputRef.current?.click();
  };

  const handleFileChange = (e) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      onFileSelect(selectedFile);
    }
  };

  const formatFileSize = (bytes) => {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  };

  return (
    <div
      data-testid={`upload-zone-${trackNumber}`}
      className={`upload-card upload-zone ${isDragging ? 'dragging' : ''} ${file ? 'has-file' : ''}`}
      onClick={handleClick}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <span className="track-label">{label}</span>
      
      {file ? (
        <>
          <Music2 className="icon" style={{ color: 'var(--deep-purple)' }} />
          <h3>Track Ready</h3>
          <div className="file-info">
            <div className="filename">{file.name}</div>
            <div className="file-size">{formatFileSize(file.size)}</div>
          </div>
        </>
      ) : (
        <>
          <Upload className="icon" />
          <h3>Drop your track here</h3>
          <p>or click to browse (MP3, WAV, OGG, FLAC)</p>
        </>
      )}
      
      <input
        ref={inputRef}
        type="file"
        accept=".mp3,.wav,.ogg,.flac,.m4a,audio/*"
        onChange={handleFileChange}
        data-testid={`file-input-${trackNumber}`}
      />
    </div>
  );
};

const WaveformVisualizer = ({ beats, isActive }) => {
  // Generate visual bars based on beat count
  const barCount = 40;
  const normalizedBeats = beats || [];
  
  return (
    <div className="waveform-container" data-testid="waveform-visualizer">
      {Array.from({ length: barCount }).map((_, i) => {
        const hasBeat = normalizedBeats.length > 0 && i < (normalizedBeats.length / barCount * 40);
        const height = Math.random() * 60 + 20;
        return (
          <div
            key={i}
            className={`waveform-bar ${hasBeat && isActive ? 'active' : ''}`}
            style={{ height: `${height}%` }}
          />
        );
      })}
    </div>
  );
};

const SyncStatusIndicator = ({ status, score }) => {
  const isGreen = status === 'green';
  
  return (
    <div className="result-card sync-status-card" data-testid="sync-status-card">
      <span className="card-label">Sync Status</span>
      <div 
        className={`status-indicator ${isGreen ? 'green pulse-green' : 'red pulse-red'}`}
        data-testid="sync-status-indicator"
      >
        {isGreen ? (
          <CheckCircle2 size={40} />
        ) : (
          <XCircle size={40} />
        )}
      </div>
      <div className={`status-text`} style={{ color: isGreen ? 'var(--neon-green)' : 'var(--signal-red)' }}>
        {isGreen ? 'In Sync' : 'Out of Sync'}
      </div>
      <div className="status-subtext">
        {score.toFixed(1)}% beats aligned
      </div>
    </div>
  );
};

const Home = () => {
  const [file1, setFile1] = useState(null);
  const [file2, setFile2] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [results, setResults] = useState(null);
  const [error, setError] = useState(null);

  const handleAnalyzeClick = () => {
    if (!file1 && !file2) {
      toast.error("Please upload both tracks to analyze");
      return;
    }
    if (!file1) {
      toast.error("Please upload Track 1");
      return;
    }
    if (!file2) {
      toast.error("Please upload Track 2");
      return;
    }
    handleAnalyze();
  };

  const handleAnalyze = async () => {
    if (!file1 || !file2) {
      return;
    }

    setIsAnalyzing(true);
    setError(null);
    setResults(null);

    const formData = new FormData();
    formData.append('file1', file1);
    formData.append('file2', file2);

    try {
      const response = await axios.post(`${API}/analyze/compare`, formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });
      
      setResults(response.data);
      toast.success("Analysis complete!");
    } catch (err) {
      const errorMessage = err.response?.data?.detail || "Failed to analyze tracks. Please try again.";
      setError(errorMessage);
      toast.error(errorMessage);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const canAnalyze = file1 && file2 && !isAnalyzing;

  return (
    <div className="app-container">
      <div className="noise-overlay" />
      
      <header className="header">
        <h1 className="gradient-text">Medley</h1>
        <p>Mix songs perfectly. Analyze BPM, map beats, and find your sync.</p>
      </header>

      <section className="upload-section" data-testid="upload-section">
        <UploadZone
          label="Track 1"
          file={file1}
          onFileSelect={setFile1}
          trackNumber={1}
        />
        <UploadZone
          label="Track 2"
          file={file2}
          onFileSelect={setFile2}
          trackNumber={2}
        />
      </section>

      <button
        className={`analyze-button ${isAnalyzing ? 'loading' : ''}`}
        onClick={handleAnalyzeClick}
        disabled={isAnalyzing}
        data-testid="analyze-button"
      >
        {isAnalyzing ? (
          <>
            <Loader2 className="spinner" size={20} />
            Analyzing Beats...
          </>
        ) : (
          <>
            <Zap size={20} />
            Analyze & Compare
          </>
        )}
      </button>

      {error && (
        <div className="error-message" data-testid="error-message">
          {error}
        </div>
      )}

      {results && (
        <section className="results-section fade-in" data-testid="results-section">
          <div className="results-grid">
            {/* Sync Status */}
            <SyncStatusIndicator 
              status={results.status} 
              score={results.sync_score} 
            />

            {/* Sync Score */}
            <div className="result-card" data-testid="sync-score-card">
              <span className="card-label">Sync Score</span>
              <div className="card-value" style={{ 
                color: results.status === 'green' ? 'var(--neon-green)' : 'var(--signal-red)' 
              }}>
                {results.sync_score.toFixed(1)}
                <span className="card-unit">%</span>
              </div>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.75rem', marginTop: '0.5rem' }}>
                {results.aligned_beats} of {results.total_beats_compared} beats aligned
              </p>
            </div>

            {/* Threshold */}
            <div className="result-card" data-testid="threshold-card">
              <span className="card-label">Threshold</span>
              <div className="card-value">
                {results.threshold_ms}
                <span className="card-unit">ms</span>
              </div>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.75rem', marginTop: '0.5rem' }}>
                Beat alignment tolerance
              </p>
            </div>

            {/* Waveform Visualization */}
            <div className="result-card full-width" data-testid="waveform-card">
              <span className="card-label">Beat Grid Visualization</span>
              <WaveformVisualizer 
                beats={results.track1.beat_timestamps} 
                isActive={true}
              />
              
              {/* Track Comparison */}
              <div className="track-comparison">
                <div className="track-info">
                  <div className="track-name" title={results.track1.filename}>
                    {results.track1.filename}
                  </div>
                  <div className="bpm-display" data-testid="track1-bpm">
                    {results.track1.bpm}
                  </div>
                  <div className="bpm-label">BPM • {results.track1.beat_count} beats • {results.track1.duration}s</div>
                </div>
                
                <div className="track-info">
                  <div className="track-name" title={results.track2.filename}>
                    {results.track2.filename}
                  </div>
                  <div className="bpm-display" data-testid="track2-bpm">
                    {results.track2.bpm}
                  </div>
                  <div className="bpm-label">BPM • {results.track2.beat_count} beats • {results.track2.duration}s</div>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}
      
      <Toaster 
        theme="dark" 
        position="bottom-right"
        toastOptions={{
          style: {
            background: 'var(--obsidian)',
            border: '1px solid var(--border-color)',
            color: 'var(--text-primary)',
          },
        }}
      />
    </div>
  );
};

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
