import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import axios from "axios";
import { Upload, Loader2, Volume2, VolumeX, RotateCcw, Sparkles, Download, Settings, ChevronDown, ChevronUp } from "lucide-react";
import { Toaster, toast } from "sonner";
import { Slider } from "@/components/ui/slider";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

// Waveform Ring Component
const WaveformRing = ({ beats, duration, rotation, isActive }) => {
  const waveformData = useMemo(() => {
    if (!beats || beats.length === 0 || !duration) return [];
    const segments = 60;
    const segmentDuration = duration / segments;
    
    return Array.from({ length: segments }, (_, i) => {
      const segmentStart = i * segmentDuration;
      const segmentEnd = (i + 1) * segmentDuration;
      const beatsInSegment = beats.filter(b => b >= segmentStart && b < segmentEnd).length;
      const intensity = Math.min(beatsInSegment / 3, 1);
      const baseHeight = 0.2 + Math.random() * 0.3;
      return { angle: (i / segments) * 360, height: baseHeight + intensity * 0.5, intensity };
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
  const majorBeats = beats.filter((_, i) => i % 4 === 0).slice(0, 16);

  return (
    <div className="beat-markers" style={{ transform: `rotate(${rotation}deg)` }}>
      {majorBeats.map((beat, i) => (
        <div key={i} className="beat-marker" style={{ transform: `rotate(${(beat / duration) * 360}deg)` }} />
      ))}
    </div>
  );
};

// Vinyl Disc Component
const VinylDisc = ({ 
  label, file, onFileSelect, trackNumber, analysis,
  rotation, onRotationChange, onSnapComplete,
  isPlaying, onPlayToggle, currentTime, duration,
  bpmAdjustment
}) => {
  const inputRef = useRef(null);
  const discRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [startAngle, setStartAngle] = useState(0);
  const [isSnapping, setIsSnapping] = useState(false);

  const handleFileInput = () => inputRef.current?.click();
  const handleFileChange = (e) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) onFileSelect(selectedFile);
  };

  const handleFileDrop = (e) => {
    e.preventDefault();
    const droppedFile = e.dataTransfer.files[0];
    if (droppedFile?.type.startsWith('audio/')) onFileSelect(droppedFile);
    else toast.error("Please drop an audio file");
  };

  const getAngle = (clientX, clientY) => {
    if (!discRef.current) return 0;
    const rect = discRef.current.getBoundingClientRect();
    return Math.atan2(clientY - (rect.top + rect.height / 2), clientX - (rect.left + rect.width / 2)) * (180 / Math.PI);
  };

  const snapToBeat = useCallback((currentRotation) => {
    if (!analysis?.beat_timestamps?.length) return currentRotation;
    const currentTime = (currentRotation / 360) * analysis.duration;
    let nearestBeat = analysis.beat_timestamps[0];
    let minDiff = Math.abs(currentTime - nearestBeat);
    for (const beat of analysis.beat_timestamps) {
      const diff = Math.abs(currentTime - beat);
      if (diff < minDiff) { minDiff = diff; nearestBeat = beat; }
    }
    return (nearestBeat / analysis.duration) * 360;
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
    let newRotation = getAngle(e.clientX, e.clientY) - startAngle;
    while (newRotation < 0) newRotation += 360;
    while (newRotation >= 360) newRotation -= 360;
    onRotationChange(newRotation, false);
  }, [isDragging, startAngle, onRotationChange]);

  const handleMouseUp = useCallback(() => {
    if (isDragging && analysis) {
      setIsSnapping(true);
      const snappedRotation = snapToBeat(rotation);
      onRotationChange(snappedRotation, true);
      setTimeout(() => {
        setIsSnapping(false);
        onSnapComplete?.(snappedRotation);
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
  const selectedTime = duration > 0 ? (rotation / 360) * duration : 0;
  const adjustedBpm = analysis ? (analysis.bpm * bpmAdjustment).toFixed(1) : null;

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
        <svg className="vinyl-progress-ring" viewBox="0 0 300 300">
          <circle cx="150" cy="150" r="140" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="4" />
          {file && analysis && (
            <circle cx="150" cy="150" r="140" fill="none" stroke="var(--electric-blue)" strokeWidth="4"
              strokeLinecap="round" strokeDasharray={circumference}
              strokeDashoffset={circumference - (progressPercent / 100) * circumference}
              transform="rotate(-90 150 150)" className="progress-circle" />
          )}
        </svg>

        <WaveformRing beats={analysis?.beat_timestamps} duration={analysis?.duration} rotation={rotation} isActive={!!file && !!analysis} />
        <BeatMarkers beats={analysis?.beat_timestamps} duration={analysis?.duration} rotation={rotation} />

        <div className="vinyl-grooves" style={{ transform: `rotate(${rotation}deg)` }}>
          {[...Array(8)].map((_, i) => <div key={i} className="groove" style={{ transform: `rotate(${i * 45}deg)` }} />)}
        </div>

        <div className="vinyl-center">
          {file ? (
            <>
              <div className="vinyl-title">{file.name.slice(0, 12)}...</div>
              {analysis && (
                <>
                  <div className="vinyl-bpm">{adjustedBpm} <span className="bpm-label">BPM</span></div>
                  <div className="vinyl-time">{Math.floor(selectedTime / 60)}:{String(Math.floor(selectedTime % 60)).padStart(2, '0')}</div>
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

        {file && analysis && <div className="vinyl-needle"><div className="needle-arm" /><div className="needle-head" /></div>}
        {isSnapping && <div className="snap-indicator"><Sparkles size={16} /></div>}
      </div>

      {file && analysis && (
        <div className="vinyl-controls">
          <button className="control-btn" onClick={onPlayToggle} data-testid={`play-btn-${trackNumber}`}>
            {isPlaying ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          <button className="control-btn" onClick={() => onRotationChange(0, true)} data-testid={`reset-btn-${trackNumber}`}>
            <RotateCcw size={18} />
          </button>
        </div>
      )}

      <input ref={inputRef} type="file" accept=".mp3,.wav,.ogg,.flac,.m4a,audio/*" onChange={handleFileChange} style={{ display: 'none' }} />
    </div>
  );
};

// Sync Bridge Component
const SyncBridge = ({ isAligned, syncScore, isActive, showPerfectSync }) => (
  <div className={`sync-bridge ${isAligned ? 'aligned' : 'misaligned'} ${isActive ? 'active' : ''}`} data-testid="sync-bridge">
    {showPerfectSync && isAligned && (
      <div className="perfect-sync-badge" data-testid="perfect-sync-badge">
        <Sparkles size={14} /><span>PERFECT SYNC</span>
      </div>
    )}
    <div className="bridge-line">
      <div className="bridge-glow" />
      <div className="bridge-pulse" />
      <div className="bridge-dot top" />
      <div className="bridge-dot bottom" />
    </div>
    <div className="bridge-status">
      <div className={`status-dot ${isAligned ? 'green' : 'red'}`} />
      <span className="status-text">{isActive ? (isAligned ? 'SYNCED' : 'OFF BEAT') : 'WAITING'}</span>
      {isActive && syncScore !== null && (
        <span className="sync-score" style={{ color: isAligned ? 'var(--neon-green)' : 'var(--signal-red)' }}>{syncScore.toFixed(0)}%</span>
      )}
    </div>
  </div>
);

// Crossfader Component
const Crossfader = ({ value, onChange, onPreview }) => (
  <div className="crossfader-container" data-testid="crossfader">
    <div className="crossfader-labels">
      <span>Track 1</span>
      <span>Track 2</span>
    </div>
    <div className="crossfader-track">
      <Slider
        value={[value]}
        onValueChange={([v]) => onChange(v)}
        min={0}
        max={100}
        step={1}
        className="crossfader-slider"
      />
    </div>
    <div className="crossfader-value">
      <span>{100 - value}%</span>
      <button className="preview-btn" onClick={onPreview}>Preview Mix</button>
      <span>{value}%</span>
    </div>
  </div>
);

// BPM Matcher Component
const BpmMatcher = ({ analysis1, analysis2, bpm1Adjustment, bpm2Adjustment, onBpm1Change, onBpm2Change, onAutoMatch }) => {
  const targetBpm = analysis1 && analysis2 ? Math.round((analysis1.bpm + analysis2.bpm) / 2) : null;
  
  return (
    <div className="bpm-matcher" data-testid="bpm-matcher">
      <div className="bpm-matcher-header">
        <span>BPM Matcher</span>
        {targetBpm && (
          <button className="auto-match-btn" onClick={onAutoMatch}>
            <Sparkles size={14} /> Auto Match to {targetBpm} BPM
          </button>
        )}
      </div>
      
      <div className="bpm-controls">
        <div className="bpm-control">
          <span className="bpm-control-label">Track 1 Speed</span>
          <Slider
            value={[bpm1Adjustment * 100]}
            onValueChange={([v]) => onBpm1Change(v / 100)}
            min={80}
            max={120}
            step={1}
          />
          <span className="bpm-control-value">{(bpm1Adjustment * 100).toFixed(0)}%</span>
          {analysis1 && <span className="bpm-result">{(analysis1.bpm * bpm1Adjustment).toFixed(1)} BPM</span>}
        </div>
        
        <div className="bpm-control">
          <span className="bpm-control-label">Track 2 Speed</span>
          <Slider
            value={[bpm2Adjustment * 100]}
            onValueChange={([v]) => onBpm2Change(v / 100)}
            min={80}
            max={120}
            step={1}
          />
          <span className="bpm-control-value">{(bpm2Adjustment * 100).toFixed(0)}%</span>
          {analysis2 && <span className="bpm-result">{(analysis2.bpm * bpm2Adjustment).toFixed(1)} BPM</span>}
        </div>
      </div>
    </div>
  );
};

// Advanced Controls Panel
const AdvancedControls = ({ 
  isOpen, onToggle, crossfadeValue, onCrossfadeChange, onPreview,
  analysis1, analysis2, bpm1Adjustment, bpm2Adjustment,
  onBpm1Change, onBpm2Change, onAutoMatch
}) => (
  <div className={`advanced-controls ${isOpen ? 'open' : ''}`}>
    <button className="advanced-toggle" onClick={onToggle} data-testid="advanced-toggle">
      <Settings size={18} />
      <span>Advanced Controls</span>
      {isOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
    </button>
    
    {isOpen && (
      <div className="advanced-content fade-in">
        <Crossfader value={crossfadeValue} onChange={onCrossfadeChange} onPreview={onPreview} />
        <BpmMatcher 
          analysis1={analysis1} analysis2={analysis2}
          bpm1Adjustment={bpm1Adjustment} bpm2Adjustment={bpm2Adjustment}
          onBpm1Change={onBpm1Change} onBpm2Change={onBpm2Change}
          onAutoMatch={onAutoMatch}
        />
      </div>
    )}
  </div>
);

// Results Panel
const ResultsPanel = ({ results }) => {
  if (!results) return null;
  return (
    <div className="results-panel fade-in" data-testid="results-panel">
      <div className="results-header">
        <h3>Analysis Results</h3>
        {results.status === 'green' && <span className="results-badge green"><Sparkles size={14} />MIXABLE</span>}
      </div>
      <div className="results-grid">
        <div className="result-item"><span className="result-label">Track 1 BPM</span><span className="result-value">{results.track1.bpm}</span></div>
        <div className="result-item"><span className="result-label">Track 2 BPM</span><span className="result-value">{results.track2.bpm}</span></div>
        <div className="result-item highlight">
          <span className="result-label">Sync Score</span>
          <span className="result-value" style={{ color: results.status === 'green' ? 'var(--neon-green)' : 'var(--signal-red)' }}>{results.sync_score.toFixed(1)}%</span>
        </div>
        <div className="result-item"><span className="result-label">Beats Aligned</span><span className="result-value">{results.aligned_beats}/{results.total_beats_compared}</span></div>
      </div>
    </div>
  );
};

// Main Home Component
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
  const [isExporting, setIsExporting] = useState(false);
  const [results, setResults] = useState(null);
  const [isAligned, setIsAligned] = useState(false);
  const [localSyncScore, setLocalSyncScore] = useState(null);
  const [showPerfectSync, setShowPerfectSync] = useState(false);
  
  // Advanced controls state
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [crossfadeValue, setCrossfadeValue] = useState(50);
  const [bpm1Adjustment, setBpm1Adjustment] = useState(1.0);
  const [bpm2Adjustment, setBpm2Adjustment] = useState(1.0);

  const audio1Ref = useRef(null);
  const audio2Ref = useRef(null);

  useEffect(() => {
    audio1Ref.current = new Audio();
    audio2Ref.current = new Audio();
    
    audio1Ref.current.addEventListener('timeupdate', () => setCurrentTime1(audio1Ref.current.currentTime));
    audio2Ref.current.addEventListener('timeupdate', () => setCurrentTime2(audio2Ref.current.currentTime));

    return () => { audio1Ref.current?.pause(); audio2Ref.current?.pause(); };
  }, []);

  useEffect(() => {
    if (file1 && audio1Ref.current) {
      audio1Ref.current.src = URL.createObjectURL(file1);
      audio1Ref.current.load();
    }
  }, [file1]);

  useEffect(() => {
    if (file2 && audio2Ref.current) {
      audio2Ref.current.src = URL.createObjectURL(file2);
      audio2Ref.current.load();
    }
  }, [file2]);

  // Apply BPM adjustments to playback rate
  useEffect(() => {
    if (audio1Ref.current) audio1Ref.current.playbackRate = bpm1Adjustment;
  }, [bpm1Adjustment]);

  useEffect(() => {
    if (audio2Ref.current) audio2Ref.current.playbackRate = bpm2Adjustment;
  }, [bpm2Adjustment]);

  // Check alignment
  const checkAlignment = useCallback((rot1, rot2) => {
    if (!analysis1 || !analysis2) return;
    const time1 = (rot1 / 360) * analysis1.duration;
    const time2 = (rot2 / 360) * analysis2.duration;

    const nearestBeat1 = analysis1.beat_timestamps.reduce((prev, curr) => 
      Math.abs(curr - time1) < Math.abs(prev - time1) ? curr : prev, analysis1.beat_timestamps[0] || 0);
    const nearestBeat2 = analysis2.beat_timestamps.reduce((prev, curr) => 
      Math.abs(curr - time2) < Math.abs(prev - time2) ? curr : prev, analysis2.beat_timestamps[0] || 0);

    const avgOffset = (Math.abs(time1 - nearestBeat1) + Math.abs(time2 - nearestBeat2)) / 2;
    const syncPercent = Math.max(0, (1 - avgOffset / 0.1) * 100);
    
    setLocalSyncScore(syncPercent);
    setIsAligned(syncPercent > 70);
  }, [analysis1, analysis2]);

  const handleRotation1Change = useCallback((newRotation, isSnap = false) => {
    setRotation1(newRotation);
    if (audio1Ref.current && analysis1) {
      audio1Ref.current.currentTime = (newRotation / 360) * analysis1.duration;
      if (!isPlaying1 && !isSnap) {
        audio1Ref.current.play();
        setTimeout(() => { if (!isPlaying1) audio1Ref.current.pause(); }, 500);
      }
    }
    checkAlignment(newRotation, rotation2);
  }, [analysis1, isPlaying1, rotation2, checkAlignment]);

  const handleRotation2Change = useCallback((newRotation, isSnap = false) => {
    setRotation2(newRotation);
    if (audio2Ref.current && analysis2) {
      audio2Ref.current.currentTime = (newRotation / 360) * analysis2.duration;
      if (!isPlaying2 && !isSnap) {
        audio2Ref.current.play();
        setTimeout(() => { if (!isPlaying2) audio2Ref.current.pause(); }, 500);
      }
    }
    checkAlignment(rotation1, newRotation);
  }, [analysis2, isPlaying2, rotation1, checkAlignment]);

  const handleSnapComplete = useCallback(() => {
    checkAlignment(rotation1, rotation2);
    if (isAligned) {
      setShowPerfectSync(true);
      toast.success("Snapped to beat!", { icon: <Sparkles size={16} />, duration: 2000 });
      setTimeout(() => setShowPerfectSync(false), 3000);
    }
  }, [rotation1, rotation2, isAligned, checkAlignment]);

  const togglePlay1 = () => { isPlaying1 ? audio1Ref.current?.pause() : audio1Ref.current?.play(); setIsPlaying1(!isPlaying1); };
  const togglePlay2 = () => { isPlaying2 ? audio2Ref.current?.pause() : audio2Ref.current?.play(); setIsPlaying2(!isPlaying2); };

  const handleFile1Select = async (file) => {
    setFile1(file); setAnalysis1(null); setShowPerfectSync(false);
    await analyzeSingleTrack(file, setAnalysis1);
  };

  const handleFile2Select = async (file) => {
    setFile2(file); setAnalysis2(null); setShowPerfectSync(false);
    await analyzeSingleTrack(file, setAnalysis2);
  };

  const analyzeSingleTrack = async (file, setAnalysis) => {
    const formData = new FormData();
    formData.append('file', file);
    try {
      toast.loading("Analyzing track...", { id: 'analysis' });
      const response = await axios.post(`${API}/analyze/single`, formData, { headers: { 'Content-Type': 'multipart/form-data' } });
      setAnalysis(response.data);
      toast.success(`${response.data.bpm} BPM • ${response.data.beat_count} beats`, { id: 'analysis' });
    } catch (err) {
      toast.error(err.response?.data?.detail || "Analysis failed", { id: 'analysis' });
    }
  };

  const handleAnalyze = async () => {
    if (!file1 || !file2) { toast.error("Please upload both tracks"); return; }
    setIsAnalyzing(true);
    const formData = new FormData();
    formData.append('file1', file1);
    formData.append('file2', file2);
    try {
      const response = await axios.post(`${API}/analyze/compare`, formData, { headers: { 'Content-Type': 'multipart/form-data' } });
      setResults(response.data);
      toast.success(response.data.status === 'green' ? "These tracks are mixable!" : "Tracks have different rhythms", { icon: <Sparkles size={16} /> });
    } catch (err) {
      toast.error(err.response?.data?.detail || "Analysis failed");
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Crossfade preview
  const handleCrossfadePreview = () => {
    if (!audio1Ref.current || !audio2Ref.current) return;
    const vol1 = (100 - crossfadeValue) / 100;
    const vol2 = crossfadeValue / 100;
    audio1Ref.current.volume = vol1;
    audio2Ref.current.volume = vol2;
    audio1Ref.current.play();
    audio2Ref.current.play();
    setIsPlaying1(true);
    setIsPlaying2(true);
    toast.success(`Playing: Track 1 at ${Math.round(vol1 * 100)}%, Track 2 at ${Math.round(vol2 * 100)}%`);
  };

  // Auto BPM match
  const handleAutoMatch = () => {
    if (!analysis1 || !analysis2) return;
    const targetBpm = (analysis1.bpm + analysis2.bpm) / 2;
    const adj1 = targetBpm / analysis1.bpm;
    const adj2 = targetBpm / analysis2.bpm;
    setBpm1Adjustment(Math.max(0.8, Math.min(1.2, adj1)));
    setBpm2Adjustment(Math.max(0.8, Math.min(1.2, adj2)));
    toast.success(`BPM matched to ${targetBpm.toFixed(1)}!`, { icon: <Sparkles size={16} /> });
  };

  // Export medley
  const handleExport = async () => {
    if (!file1 || !file2 || !analysis1 || !analysis2) {
      toast.error("Please upload and analyze both tracks first");
      return;
    }

    setIsExporting(true);
    toast.loading("Creating your medley...", { id: 'export' });

    const formData = new FormData();
    formData.append('file1', file1);
    formData.append('file2', file2);
    formData.append('track1_start', String((rotation1 / 360) * analysis1.duration));
    formData.append('track2_start', String((rotation2 / 360) * analysis2.duration));
    formData.append('crossfade_duration', '4.0');
    formData.append('output_duration', '30.0');
    formData.append('track1_speed', String(bpm1Adjustment));
    formData.append('track2_speed', String(bpm2Adjustment));

    try {
      const response = await axios.post(`${API}/export/medley`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        responseType: 'blob'
      });

      const url = window.URL.createObjectURL(new Blob([response.data], { type: 'audio/mpeg' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `medley_mix_${Date.now()}.mp3`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);

      toast.success("Medley exported successfully!", { id: 'export', icon: <Download size={16} /> });
    } catch (err) {
      toast.error(err.response?.data?.detail || "Export failed", { id: 'export' });
    } finally {
      setIsExporting(false);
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
          label="Track 1" file={file1} onFileSelect={handleFile1Select} trackNumber={1}
          analysis={analysis1} rotation={rotation1} onRotationChange={handleRotation1Change}
          onSnapComplete={handleSnapComplete} isPlaying={isPlaying1} onPlayToggle={togglePlay1}
          currentTime={currentTime1} duration={analysis1?.duration || 0} bpmAdjustment={bpm1Adjustment}
        />

        <SyncBridge isAligned={isAligned} syncScore={localSyncScore} isActive={hasAnalysis} showPerfectSync={showPerfectSync} />

        <VinylDisc
          label="Track 2" file={file2} onFileSelect={handleFile2Select} trackNumber={2}
          analysis={analysis2} rotation={rotation2} onRotationChange={handleRotation2Change}
          onSnapComplete={handleSnapComplete} isPlaying={isPlaying2} onPlayToggle={togglePlay2}
          currentTime={currentTime2} duration={analysis2?.duration || 0} bpmAdjustment={bpm2Adjustment}
        />
      </section>

      {hasAnalysis && (
        <>
          <div className="action-buttons">
            <button className={`analyze-button ${isAnalyzing ? 'loading' : ''}`} onClick={handleAnalyze} disabled={isAnalyzing} data-testid="analyze-button">
              {isAnalyzing ? <><Loader2 className="spinner" size={20} />Analyzing...</> : <><Sparkles size={20} />Full Auto Analysis</>}
            </button>
            
            <button className={`export-button ${isExporting ? 'loading' : ''}`} onClick={handleExport} disabled={isExporting} data-testid="export-button">
              {isExporting ? <><Loader2 className="spinner" size={20} />Exporting...</> : <><Download size={20} />Export The Medley</>}
            </button>
          </div>

          <AdvancedControls
            isOpen={showAdvanced} onToggle={() => setShowAdvanced(!showAdvanced)}
            crossfadeValue={crossfadeValue} onCrossfadeChange={setCrossfadeValue} onPreview={handleCrossfadePreview}
            analysis1={analysis1} analysis2={analysis2}
            bpm1Adjustment={bpm1Adjustment} bpm2Adjustment={bpm2Adjustment}
            onBpm1Change={setBpm1Adjustment} onBpm2Change={setBpm2Adjustment}
            onAutoMatch={handleAutoMatch}
          />
        </>
      )}

      <ResultsPanel results={results} />

      <Toaster theme="dark" position="bottom-right" toastOptions={{ style: { background: 'var(--obsidian)', border: '1px solid var(--border-color)', color: 'var(--text-primary)' } }} />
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
