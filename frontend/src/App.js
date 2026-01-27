import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import axios from "axios";
import { Upload, Loader2, Volume2, VolumeX, RotateCcw, Sparkles } from "lucide-react";
import { Toaster, toast } from "sonner";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

// Waveform Visualization Component (inside vinyl grooves)
const WaveformRing = ({ beats, duration, rotation, isActive }) => {
  const waveformData = useMemo(() => {
    if (!beats || beats.length === 0 || !duration) return [];
    
    // Generate waveform bars based on beat density
    const segments = 60;
    const segmentDuration = duration / segments;
    
    return Array.from({ length: segments }, (_, i) => {
      const segmentStart = i * segmentDuration;
      const segmentEnd = (i + 1) * segmentDuration;
      
      // Count beats in this segment
      const beatsInSegment = beats.filter(b => b >= segmentStart && b < segmentEnd).length;
      
      // Calculate intensity (height) based on beat density
      const intensity = Math.min(beatsInSegment / 3, 1);
      const baseHeight = 0.2 + Math.random() * 0.3;
      const height = baseHeight + intensity * 0.5;
      
      return {
        angle: (i / segments) * 360,
        height: height,
        intensity: intensity
      };
    });
  }, [beats, duration]);

  if (!isActive || waveformData.length === 0) return null;

  return (
    <div className="waveform-ring" style={{ transform: `rotate(${rotation}deg)` }}>
      {waveformData.map((bar, i) => (
        <div
          key={i}
          className="waveform-bar"
          style={{
            transform: `rotate(${bar.angle}deg)`,
            '--bar-height': `${bar.height * 40}px`,
            '--bar-intensity': bar.intensity,
          }}
        />
      ))}
    </div>
  );
};

// Beat Markers Component
const BeatMarkers = ({ beats, duration, rotation }) => {
  if (!beats || beats.length === 0 || !duration) return null;

  // Show only major beats (every 4th beat for cleaner visualization)
  const majorBeats = beats.filter((_, i) => i % 4 === 0).slice(0, 16);

  return (
    <div className="beat-markers" style={{ transform: `rotate(${rotation}deg)` }}>
      {majorBeats.map((beat, i) => {
        const angle = (beat / duration) * 360;
        return (
          <div
            key={i}
            className="beat-marker"
            style={{ transform: `rotate(${angle}deg)` }}
          />
        );
      })}
    </div>
  );
};

// Vinyl Disc Component with Snap-to-Beat
const VinylDisc = ({ 
  label, 
  file, 
  onFileSelect, 
  trackNumber, 
  analysis,
  rotation,
  onRotationChange,
  onSnapComplete,
  isPlaying,
  onPlayToggle,
  audioRef,
  currentTime,
  duration
}) => {
  const inputRef = useRef(null);
  const discRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [startAngle, setStartAngle] = useState(0);
  const [isSnapping, setIsSnapping] = useState(false);

  const handleFileInput = () => {
    inputRef.current?.click();
  };

  const handleFileChange = (e) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      onFileSelect(selectedFile);
    }
  };

  const handleFileDrop = (e) => {
    e.preventDefault();
    const droppedFile = e.dataTransfer.files[0];
    if (droppedFile && droppedFile.type.startsWith('audio/')) {
      onFileSelect(droppedFile);
    } else {
      toast.error("Please drop an audio file");
    }
  };

  const getAngle = (clientX, clientY) => {
    if (!discRef.current) return 0;
    const rect = discRef.current.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    return Math.atan2(clientY - centerY, clientX - centerX) * (180 / Math.PI);
  };

  // Find nearest beat and snap to it
  const snapToBeat = useCallback((currentRotation) => {
    if (!analysis || !analysis.beat_timestamps || analysis.beat_timestamps.length === 0) return currentRotation;

    const currentTime = (currentRotation / 360) * analysis.duration;
    
    // Find the nearest beat
    let nearestBeat = analysis.beat_timestamps[0];
    let minDiff = Math.abs(currentTime - nearestBeat);

    for (const beat of analysis.beat_timestamps) {
      const diff = Math.abs(currentTime - beat);
      if (diff < minDiff) {
        minDiff = diff;
        nearestBeat = beat;
      }
    }

    // Convert back to rotation
    const snappedRotation = (nearestBeat / analysis.duration) * 360;
    return snappedRotation;
  }, [analysis]);

  const handleMouseDown = (e) => {
    if (!file || !analysis) return;
    e.preventDefault();
    setIsDragging(true);
    setIsSnapping(false);
    setStartAngle(getAngle(e.clientX, e.clientY) - rotation);
  };

  const handleMouseMove = useCallback((e) => {
    if (!isDragging) return;
    const currentAngle = getAngle(e.clientX, e.clientY);
    let newRotation = currentAngle - startAngle;
    
    while (newRotation < 0) newRotation += 360;
    while (newRotation >= 360) newRotation -= 360;
    
    onRotationChange(newRotation, false);
  }, [isDragging, startAngle, onRotationChange]);

  const handleMouseUp = useCallback(() => {
    if (isDragging && analysis) {
      setIsSnapping(true);
      const snappedRotation = snapToBeat(rotation);
      
      // Animate to snapped position
      onRotationChange(snappedRotation, true);
      
      // Notify parent about snap completion
      setTimeout(() => {
        setIsSnapping(false);
        if (onSnapComplete) {
          onSnapComplete(snappedRotation);
        }
      }, 300);
    }
    setIsDragging(false);
  }, [isDragging, analysis, rotation, snapToBeat, onRotationChange, onSnapComplete]);

  useEffect(() => {
    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
      return () => {
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', handleMouseUp);
      };
    }
  }, [isDragging, handleMouseMove, handleMouseUp]);

  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;
  const circumference = 2 * Math.PI * 140;
  const strokeDashoffset = circumference - (progressPercent / 100) * circumference;
  const selectedTime = duration > 0 ? (rotation / 360) * duration : 0;

  return (
    <div className="vinyl-container" data-testid={`vinyl-disc-${trackNumber}`}>
      <span className="vinyl-label">{label}</span>
      
      <div 
        ref={discRef}
        className={`vinyl-disc ${file ? 'has-file' : ''} ${isDragging ? 'dragging' : ''} ${isSnapping ? 'snapping' : ''}`}
        onMouseDown={file && analysis ? handleMouseDown : undefined}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleFileDrop}
        onClick={!file ? handleFileInput : undefined}
        style={{ cursor: file && analysis ? (isDragging ? 'grabbing' : 'grab') : 'pointer' }}
      >
        {/* Outer ring with progress */}
        <svg className="vinyl-progress-ring" viewBox="0 0 300 300">
          <circle 
            cx="150" cy="150" r="140" 
            fill="none" 
            stroke="rgba(255,255,255,0.1)" 
            strokeWidth="4"
          />
          {file && analysis && (
            <circle 
              cx="150" cy="150" r="140" 
              fill="none" 
              stroke="var(--electric-blue)" 
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
              transform="rotate(-90 150 150)"
              className="progress-circle"
            />
          )}
        </svg>

        {/* Waveform visualization */}
        <WaveformRing 
          beats={analysis?.beat_timestamps}
          duration={analysis?.duration}
          rotation={rotation}
          isActive={!!file && !!analysis}
        />

        {/* Beat markers */}
        <BeatMarkers
          beats={analysis?.beat_timestamps}
          duration={analysis?.duration}
          rotation={rotation}
        />

        {/* Vinyl grooves */}
        <div 
          className="vinyl-grooves"
          style={{ transform: `rotate(${rotation}deg)` }}
        >
          {[...Array(8)].map((_, i) => (
            <div key={i} className="groove" style={{ transform: `rotate(${i * 45}deg)` }} />
          ))}
        </div>

        {/* Center label */}
        <div className="vinyl-center">
          {file ? (
            <>
              <div className="vinyl-title">{file.name.slice(0, 12)}...</div>
              {analysis && (
                <>
                  <div className="vinyl-bpm">{analysis.bpm} BPM</div>
                  <div className="vinyl-time">
                    {Math.floor(selectedTime / 60)}:{String(Math.floor(selectedTime % 60)).padStart(2, '0')}
                  </div>
                </>
              )}
            </>
          ) : (
            <>
              <Upload size={24} className="upload-icon" />
              <span className="upload-text">Drop track</span>
            </>
          )}
        </div>

        {/* Selection marker / Needle */}
        {file && analysis && (
          <div className="vinyl-needle">
            <div className="needle-arm" />
            <div className="needle-head" />
          </div>
        )}

        {/* Snap indicator */}
        {isSnapping && (
          <div className="snap-indicator">
            <Sparkles size={16} />
          </div>
        )}
      </div>

      {/* Controls */}
      {file && analysis && (
        <div className="vinyl-controls">
          <button 
            className="control-btn"
            onClick={onPlayToggle}
            data-testid={`play-btn-${trackNumber}`}
          >
            {isPlaying ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          <button 
            className="control-btn"
            onClick={() => onRotationChange(0, true)}
            data-testid={`reset-btn-${trackNumber}`}
          >
            <RotateCcw size={18} />
          </button>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept=".mp3,.wav,.ogg,.flac,.m4a,audio/*"
        onChange={handleFileChange}
        style={{ display: 'none' }}
        data-testid={`file-input-${trackNumber}`}
      />
    </div>
  );
};

// Enhanced Sync Bridge with Glow and Perfect Sync Badge
const SyncBridge = ({ isAligned, syncScore, isActive, showPerfectSync }) => {
  return (
    <div 
      className={`sync-bridge ${isAligned ? 'aligned' : 'misaligned'} ${isActive ? 'active' : ''}`} 
      data-testid="sync-bridge"
    >
      {/* Perfect Sync Badge */}
      {showPerfectSync && isAligned && (
        <div className="perfect-sync-badge" data-testid="perfect-sync-badge">
          <Sparkles size={14} />
          <span>PERFECT SYNC</span>
        </div>
      )}

      <div className="bridge-line">
        <div className="bridge-glow" />
        <div className="bridge-pulse" />
        {/* Connection dots */}
        <div className="bridge-dot top" />
        <div className="bridge-dot bottom" />
      </div>

      <div className="bridge-status">
        <div className={`status-dot ${isAligned ? 'green' : 'red'}`} />
        <span className="status-text">
          {isActive ? (isAligned ? 'SYNCED' : 'OFF BEAT') : 'WAITING'}
        </span>
        {isActive && syncScore !== null && (
          <span className="sync-score" style={{ 
            color: isAligned ? 'var(--neon-green)' : 'var(--signal-red)' 
          }}>
            {syncScore.toFixed(0)}%
          </span>
        )}
      </div>
    </div>
  );
};

// Results Panel
const ResultsPanel = ({ results }) => {
  if (!results) return null;

  return (
    <div className="results-panel fade-in" data-testid="results-panel">
      <div className="results-header">
        <h3>Analysis Results</h3>
        {results.status === 'green' && (
          <span className="results-badge green">
            <Sparkles size={14} />
            MIXABLE
          </span>
        )}
      </div>
      <div className="results-grid">
        <div className="result-item">
          <span className="result-label">Track 1 BPM</span>
          <span className="result-value">{results.track1.bpm}</span>
        </div>
        <div className="result-item">
          <span className="result-label">Track 2 BPM</span>
          <span className="result-value">{results.track2.bpm}</span>
        </div>
        <div className="result-item highlight">
          <span className="result-label">Sync Score</span>
          <span className="result-value" style={{ color: results.status === 'green' ? 'var(--neon-green)' : 'var(--signal-red)' }}>
            {results.sync_score.toFixed(1)}%
          </span>
        </div>
        <div className="result-item">
          <span className="result-label">Beats Aligned</span>
          <span className="result-value">{results.aligned_beats}/{results.total_beats_compared}</span>
        </div>
      </div>
    </div>
  );
};

const Home = () => {
  const [file1, setFile1] = useState(null);
  const [file2, setFile2] = useState(null);
  const [analysis1, setAnalysis1] = useState(null);
  const [analysis2, setAnalysis2] = useState(null);
  const [rotation1, setRotation1] = useState(0);
  const [rotation2, setRotation2] = useState(0);
  const [isPlaying1, setIsPlaying1] = useState(false);
  const [isPlaying2, setIsPlaying2] = useState(false);
  const [currentTime1, setCurrentTime1] = useState(0);
  const [currentTime2, setCurrentTime2] = useState(0);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [results, setResults] = useState(null);
  const [isAligned, setIsAligned] = useState(false);
  const [localSyncScore, setLocalSyncScore] = useState(null);
  const [showPerfectSync, setShowPerfectSync] = useState(false);

  const audio1Ref = useRef(null);
  const audio2Ref = useRef(null);

  useEffect(() => {
    audio1Ref.current = new Audio();
    audio2Ref.current = new Audio();
    
    audio1Ref.current.addEventListener('timeupdate', () => {
      setCurrentTime1(audio1Ref.current.currentTime);
    });
    audio2Ref.current.addEventListener('timeupdate', () => {
      setCurrentTime2(audio2Ref.current.currentTime);
    });

    return () => {
      audio1Ref.current?.pause();
      audio2Ref.current?.pause();
    };
  }, []);

  useEffect(() => {
    if (file1 && audio1Ref.current) {
      const url = URL.createObjectURL(file1);
      audio1Ref.current.src = url;
      audio1Ref.current.load();
    }
  }, [file1]);

  useEffect(() => {
    if (file2 && audio2Ref.current) {
      const url = URL.createObjectURL(file2);
      audio2Ref.current.src = url;
      audio2Ref.current.load();
    }
  }, [file2]);

  // Check beat alignment
  const checkAlignment = useCallback((rot1, rot2) => {
    if (!analysis1 || !analysis2) return;

    const time1 = (rot1 / 360) * analysis1.duration;
    const time2 = (rot2 / 360) * analysis2.duration;

    // Find nearest beats
    const nearestBeat1 = analysis1.beat_timestamps.reduce((prev, curr) => 
      Math.abs(curr - time1) < Math.abs(prev - time1) ? curr : prev, 
      analysis1.beat_timestamps[0] || 0
    );
    const nearestBeat2 = analysis2.beat_timestamps.reduce((prev, curr) => 
      Math.abs(curr - time2) < Math.abs(prev - time2) ? curr : prev, 
      analysis2.beat_timestamps[0] || 0
    );

    const beatOffset1 = Math.abs(time1 - nearestBeat1);
    const beatOffset2 = Math.abs(time2 - nearestBeat2);
    
    const maxOffset = 0.1;
    const avgOffset = (beatOffset1 + beatOffset2) / 2;
    const syncPercent = Math.max(0, (1 - avgOffset / maxOffset) * 100);
    
    setLocalSyncScore(syncPercent);
    setIsAligned(syncPercent > 70);
  }, [analysis1, analysis2]);

  // Handle rotation with optional snap
  const handleRotation1Change = useCallback((newRotation, isSnap = false) => {
    setRotation1(newRotation);
    if (audio1Ref.current && analysis1) {
      const seekTime = (newRotation / 360) * analysis1.duration;
      audio1Ref.current.currentTime = seekTime;
      
      if (!isPlaying1 && !isSnap) {
        audio1Ref.current.play();
        setTimeout(() => {
          if (!isPlaying1) audio1Ref.current.pause();
        }, 500);
      }
    }
    checkAlignment(newRotation, rotation2);
  }, [analysis1, isPlaying1, rotation2, checkAlignment]);

  const handleRotation2Change = useCallback((newRotation, isSnap = false) => {
    setRotation2(newRotation);
    if (audio2Ref.current && analysis2) {
      const seekTime = (newRotation / 360) * analysis2.duration;
      audio2Ref.current.currentTime = seekTime;
      
      if (!isPlaying2 && !isSnap) {
        audio2Ref.current.play();
        setTimeout(() => {
          if (!isPlaying2) audio2Ref.current.pause();
        }, 500);
      }
    }
    checkAlignment(rotation1, newRotation);
  }, [analysis2, isPlaying2, rotation1, checkAlignment]);

  // Handle snap completion - show Perfect Sync badge
  const handleSnapComplete = useCallback(() => {
    checkAlignment(rotation1, rotation2);
    if (isAligned) {
      setShowPerfectSync(true);
      toast.success("Snapped to beat!", { 
        icon: <Sparkles size={16} />,
        duration: 2000 
      });
      setTimeout(() => setShowPerfectSync(false), 3000);
    }
  }, [rotation1, rotation2, isAligned, checkAlignment]);

  const togglePlay1 = () => {
    if (isPlaying1) {
      audio1Ref.current?.pause();
    } else {
      audio1Ref.current?.play();
    }
    setIsPlaying1(!isPlaying1);
  };

  const togglePlay2 = () => {
    if (isPlaying2) {
      audio2Ref.current?.pause();
    } else {
      audio2Ref.current?.play();
    }
    setIsPlaying2(!isPlaying2);
  };

  const handleFile1Select = async (file) => {
    setFile1(file);
    setAnalysis1(null);
    setShowPerfectSync(false);
    await analyzeSingleTrack(file, setAnalysis1);
  };

  const handleFile2Select = async (file) => {
    setFile2(file);
    setAnalysis2(null);
    setShowPerfectSync(false);
    await analyzeSingleTrack(file, setAnalysis2);
  };

  const analyzeSingleTrack = async (file, setAnalysis) => {
    const formData = new FormData();
    formData.append('file', file);

    try {
      toast.loading("Analyzing track...", { id: 'analysis' });
      const response = await axios.post(`${API}/analyze/single`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setAnalysis(response.data);
      toast.success(`${response.data.bpm} BPM • ${response.data.beat_count} beats detected`, { id: 'analysis' });
    } catch (err) {
      toast.error(err.response?.data?.detail || "Analysis failed", { id: 'analysis' });
    }
  };

  const handleAnalyze = async () => {
    if (!file1 || !file2) {
      toast.error("Please upload both tracks");
      return;
    }

    setIsAnalyzing(true);
    const formData = new FormData();
    formData.append('file1', file1);
    formData.append('file2', file2);

    try {
      const response = await axios.post(`${API}/analyze/compare`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setResults(response.data);
      if (response.data.status === 'green') {
        toast.success("These tracks are mixable!", { icon: <Sparkles size={16} /> });
      } else {
        toast.info("Tracks have different rhythms");
      }
    } catch (err) {
      toast.error(err.response?.data?.detail || "Analysis failed");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const hasAnalysis = analysis1 && analysis2;

  return (
    <div className="app-container">
      <div className="noise-overlay" />
      
      <header className="header">
        <h1 className="gradient-text">Medley</h1>
        <p>Spin • Snap • Sync — Find your perfect mix</p>
      </header>

      <section className="mixer-section" data-testid="mixer-section">
        <VinylDisc
          label="Track 1"
          file={file1}
          onFileSelect={handleFile1Select}
          trackNumber={1}
          analysis={analysis1}
          rotation={rotation1}
          onRotationChange={handleRotation1Change}
          onSnapComplete={handleSnapComplete}
          isPlaying={isPlaying1}
          onPlayToggle={togglePlay1}
          audioRef={audio1Ref}
          currentTime={currentTime1}
          duration={analysis1?.duration || 0}
        />

        <SyncBridge 
          isAligned={isAligned} 
          syncScore={localSyncScore}
          isActive={hasAnalysis}
          showPerfectSync={showPerfectSync}
        />

        <VinylDisc
          label="Track 2"
          file={file2}
          onFileSelect={handleFile2Select}
          trackNumber={2}
          analysis={analysis2}
          rotation={rotation2}
          onRotationChange={handleRotation2Change}
          onSnapComplete={handleSnapComplete}
          isPlaying={isPlaying2}
          onPlayToggle={togglePlay2}
          audioRef={audio2Ref}
          currentTime={currentTime2}
          duration={analysis2?.duration || 0}
        />
      </section>

      {hasAnalysis && (
        <button
          className={`analyze-button ${isAnalyzing ? 'loading' : ''}`}
          onClick={handleAnalyze}
          disabled={isAnalyzing}
          data-testid="analyze-button"
        >
          {isAnalyzing ? (
            <>
              <Loader2 className="spinner" size={20} />
              Analyzing...
            </>
          ) : (
            <>
              <Sparkles size={20} />
              Run Full Analysis
            </>
          )}
        </button>
      )}

      <ResultsPanel results={results} />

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
