import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route, useLocation, useNavigate } from "react-router-dom";
import axios from "axios";
import { Upload, Loader2, Volume2, VolumeX, RotateCcw, Sparkles, Download, Settings, ChevronDown, ChevronUp, Share2, Heart, Bot, Music, Play, Pause, Save, Target, LogIn, LogOut, User, Plus, Wand2, SkipBack } from "lucide-react";
import { Toaster, toast } from "sonner";
import { Slider } from "@/components/ui/slider";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

// REMINDER: DO NOT HARDCODE THE URL, OR ADD ANY FALLBACKS OR REDIRECT URLS, THIS BREAKS THE AUTH

// ============================================
// HORIZONTAL WAVEFORM COMPONENT (Mobile Optimized)
// ============================================
const HorizontalWaveform = ({ beats, duration, rotation, onSeek, trackNumber, isActive, color = "purple" }) => {
  const waveformRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  
  const waveformData = useMemo(() => {
    if (!beats || beats.length === 0 || !duration) {
      // Generate placeholder waveform
      return Array.from({ length: 100 }, (_, i) => ({
        position: i,
        height: 0.3 + Math.random() * 0.4
      }));
    }
    const segments = 100;
    const segmentDuration = duration / segments;
    return Array.from({ length: segments }, (_, i) => {
      const segmentStart = i * segmentDuration;
      const segmentEnd = (i + 1) * segmentDuration;
      const beatsInSegment = beats.filter(b => b >= segmentStart && b < segmentEnd).length;
      const intensity = Math.min(beatsInSegment / 2, 1);
      return { position: i, height: 0.2 + intensity * 0.6 + Math.random() * 0.2 };
    });
  }, [beats, duration]);

  const currentPosition = duration > 0 ? (rotation / 360) * 100 : 0;

  const handleTouch = (e) => {
    if (!isActive || !waveformRef.current) return;
    e.preventDefault();
    setIsDragging(true);
    const rect = waveformRef.current.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const percent = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const newRotation = (percent / 100) * 360;
    onSeek?.(newRotation);
  };

  const handleTouchMove = (e) => {
    if (!isDragging || !waveformRef.current) return;
    const rect = waveformRef.current.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const percent = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const newRotation = (percent / 100) * 360;
    onSeek?.(newRotation);
  };

  const handleTouchEnd = () => setIsDragging(false);

  useEffect(() => {
    if (isDragging) {
      window.addEventListener('mousemove', handleTouchMove);
      window.addEventListener('mouseup', handleTouchEnd);
      window.addEventListener('touchmove', handleTouchMove);
      window.addEventListener('touchend', handleTouchEnd);
      return () => {
        window.removeEventListener('mousemove', handleTouchMove);
        window.removeEventListener('mouseup', handleTouchEnd);
        window.removeEventListener('touchmove', handleTouchMove);
        window.removeEventListener('touchend', handleTouchEnd);
      };
    }
  }, [isDragging]);

  return (
    <div 
      ref={waveformRef}
      className={`horizontal-waveform ${color} ${isActive ? 'active' : ''}`}
      data-testid={`waveform-${trackNumber}`}
      onMouseDown={handleTouch}
      onTouchStart={handleTouch}
    >
      <div className="waveform-bars">
        {waveformData.map((bar, i) => (
          <div 
            key={i} 
            className={`waveform-bar-h ${i < currentPosition ? 'played' : ''}`}
            style={{ height: `${bar.height * 100}%` }}
          />
        ))}
      </div>
      <div className="waveform-playhead" style={{ left: `${currentPosition}%` }} />
      <div className="waveform-time-marker">{duration > 0 ? `${Math.floor((rotation / 360) * duration / 60)}:${String(Math.floor((rotation / 360) * duration % 60)).padStart(2, '0')}` : '0:00'}</div>
    </div>
  );
};

// ============================================
// COMPACT VINYL COMPONENT (15% Smaller for Mobile)
// ============================================
const CompactVinyl = ({ file, onFileSelect, trackNumber, analysis, rotation, onRotationChange, onSnapComplete, isPlaying, bpmAdjustment, isLoggedIn, onRequireLogin }) => {
  const inputRef = useRef(null);
  const discRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [startAngle, setStartAngle] = useState(0);

  const handleFileInput = () => {
    if (!isLoggedIn) { onRequireLogin?.(); return; }
    inputRef.current?.click();
  };

  const handleFileChange = (e) => {
    if (!isLoggedIn) { onRequireLogin?.(); return; }
    const f = e.target.files?.[0];
    if (f) onFileSelect(f);
  };

  const handleFileDrop = (e) => {
    e.preventDefault();
    if (!isLoggedIn) { onRequireLogin?.(); return; }
    const f = e.dataTransfer.files[0];
    if (f?.type.startsWith('audio/')) onFileSelect(f);
    else toast.error("Please drop an audio file");
  };

  const getAngle = (clientX, clientY) => {
    if (!discRef.current) return 0;
    const rect = discRef.current.getBoundingClientRect();
    return Math.atan2(clientY - (rect.top + rect.height / 2), clientX - (rect.left + rect.width / 2)) * (180 / Math.PI);
  };

  const snapToBeat = useCallback((currentRotation) => {
    if (!analysis?.beat_timestamps?.length) return currentRotation;
    const time = (currentRotation / 360) * analysis.duration;
    let nearestBeat = analysis.beat_timestamps[0], minDiff = Math.abs(time - nearestBeat);
    for (const beat of analysis.beat_timestamps) {
      const diff = Math.abs(time - beat);
      if (diff < minDiff) { minDiff = diff; nearestBeat = beat; }
    }
    return (nearestBeat / analysis.duration) * 360;
  }, [analysis]);

  const handleStart = (e) => {
    if (!file || !analysis) return;
    e.preventDefault();
    setIsDragging(true);
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    setStartAngle(getAngle(clientX, clientY) - rotation);
  };

  const handleMove = useCallback((e) => {
    if (!isDragging) return;
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    let newRot = getAngle(clientX, clientY) - startAngle;
    while (newRot < 0) newRot += 360;
    while (newRot >= 360) newRot -= 360;
    onRotationChange(newRot, false);
  }, [isDragging, startAngle, onRotationChange]);

  const handleEnd = useCallback(() => {
    if (isDragging && analysis) {
      const snapped = snapToBeat(rotation);
      onRotationChange(snapped, true);
      onSnapComplete?.(snapped);
    }
    setIsDragging(false);
  }, [isDragging, analysis, rotation, snapToBeat, onRotationChange, onSnapComplete]);

  useEffect(() => {
    if (isDragging) {
      window.addEventListener('mousemove', handleMove);
      window.addEventListener('mouseup', handleEnd);
      window.addEventListener('touchmove', handleMove);
      window.addEventListener('touchend', handleEnd);
      return () => {
        window.removeEventListener('mousemove', handleMove);
        window.removeEventListener('mouseup', handleEnd);
        window.removeEventListener('touchmove', handleMove);
        window.removeEventListener('touchend', handleEnd);
      };
    }
  }, [isDragging, handleMove, handleEnd]);

  const selectedTime = analysis?.duration > 0 ? (rotation / 360) * analysis.duration : 0;

  return (
    <div className="compact-vinyl-wrapper" data-testid={`vinyl-${trackNumber}`}>
      <input ref={inputRef} type="file" accept="audio/*" onChange={handleFileChange} style={{ display: 'none' }} />
      <div
        ref={discRef}
        className={`compact-vinyl ${file ? 'has-file' : ''} ${isDragging ? 'dragging' : ''} ${isPlaying ? 'playing' : ''}`}
        onMouseDown={file && analysis ? handleStart : undefined}
        onTouchStart={file && analysis ? handleStart : undefined}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleFileDrop}
        onClick={!file ? handleFileInput : undefined}
      >
        <div className="vinyl-grooves-compact" style={{ transform: `rotate(${rotation}deg)` }}>
          {[...Array(6)].map((_, i) => <div key={i} className="groove-compact" style={{ transform: `rotate(${i * 60}deg)` }} />)}
        </div>
        <div className="vinyl-center-compact">
          {file ? (
            <span className="vinyl-filename">{file.name.slice(0, 8)}...</span>
          ) : (
            isLoggedIn ? <Upload size={20} /> : <LogIn size={20} />
          )}
        </div>
        <div className="vinyl-marker" style={{ transform: `rotate(${rotation}deg)` }} />
      </div>
    </div>
  );
};

// ============================================
// TRACK CONTROLS (Play/Pause + Restart per Track)
// ============================================
const TrackControls = ({ isPlaying, onPlayPause, onRestart, isActive, trackNumber }) => {
  return (
    <div className={`track-controls track-${trackNumber}`} data-testid={`track-controls-${trackNumber}`}>
      <button 
        className={`track-btn restart-btn ${!isActive ? 'disabled' : ''}`}
        onClick={onRestart}
        disabled={!isActive}
        title="Restart track"
        data-testid={`restart-${trackNumber}`}
      >
        <SkipBack size={16} />
      </button>
      <button 
        className={`track-btn play-pause-btn ${isPlaying ? 'playing' : ''} ${!isActive ? 'disabled' : ''}`}
        onClick={onPlayPause}
        disabled={!isActive}
        title={isPlaying ? 'Pause' : 'Play'}
        data-testid={`play-pause-${trackNumber}`}
      >
        {isPlaying ? <Pause size={18} /> : <Play size={18} />}
      </button>
    </div>
  );
};

// ============================================
// TRACK INFO PANEL (BPM + Timer Display)
// ============================================
const TrackInfoPanel = ({ analysis, rotation, bpmAdjustment, trackNumber, isPlaying, onPlayPause, onRestart }) => {
  const duration = analysis?.duration || 0;
  const currentTime = duration > 0 ? (rotation / 360) * duration : 0;
  const adjustedBpm = analysis ? (analysis.bpm * bpmAdjustment).toFixed(0) : '--';

  return (
    <div className={`track-info-panel track-${trackNumber}`} data-testid={`track-info-${trackNumber}`}>
      <div className="track-info-row">
        <div className="info-stats">
          <div className="info-bpm">
            <span className="info-value">{adjustedBpm}</span>
            <span className="info-label">BPM</span>
          </div>
          <div className="info-time">
            <span className="info-value">
              {Math.floor(currentTime / 60)}:{String(Math.floor(currentTime % 60)).padStart(2, '0')}
            </span>
            <span className="info-label">/ {Math.floor(duration / 60)}:{String(Math.floor(duration % 60)).padStart(2, '0')}</span>
          </div>
        </div>
        <TrackControls 
          isPlaying={isPlaying}
          onPlayPause={onPlayPause}
          onRestart={onRestart}
          isActive={!!analysis}
          trackNumber={trackNumber}
        />
      </div>
      {isPlaying && <div className="playing-indicator"><Music size={14} /> Playing</div>}
    </div>
  );
};

// ============================================
// SYNC BRIDGE (Central Sync Indicator)
// ============================================
const SyncBridge = ({ syncScore, isAligned }) => {
  const displayScore = syncScore !== null ? Math.round(syncScore) : 0;
  const status = displayScore >= 90 ? 'perfect' : displayScore >= 70 ? 'good' : displayScore > 0 ? 'partial' : 'waiting';

  return (
    <div className={`sync-bridge-vertical ${status}`} data-testid="sync-bridge">
      <div className="sync-line sync-line-top" />
      <div className="sync-pill">
        <span className="sync-value">{displayScore}%</span>
        <span className="sync-label">SYNC</span>
      </div>
      <div className="sync-line sync-line-bottom" />
    </div>
  );
};

// ============================================
// CONTROL BAR (Bottom Fixed Controls)
// ============================================
const ControlBar = ({ 
  onPlay, onPreview, onMagicMix, onExport, 
  isPlaying, isPreviewing, isExporting,
  canMix, crossfadeValue, onCrossfadeChange
}) => {
  return (
    <div className="control-bar" data-testid="control-bar">
      <div className="control-row">
        <button 
          className={`control-btn play-btn ${isPlaying ? 'active' : ''}`}
          onClick={onPlay}
          disabled={!canMix}
          data-testid="play-button"
        >
          {isPlaying ? <Pause size={20} /> : <Play size={20} />}
        </button>
        
        <button 
          className={`control-btn preview-btn ${isPreviewing ? 'active' : ''}`}
          onClick={onPreview}
          disabled={!canMix}
          data-testid="preview-button"
        >
          <span>Preview 15s</span>
        </button>
        
        <button 
          className="control-btn magic-btn"
          onClick={onMagicMix}
          disabled={!canMix}
          data-testid="magic-mix-button"
        >
          <Wand2 size={18} />
          <span>MAGIC MIX</span>
        </button>
      </div>
      
      <div className="crossfader-row">
        <span className="fade-label">T1</span>
        <Slider
          value={[crossfadeValue]}
          onValueChange={(v) => onCrossfadeChange(v[0])}
          max={100}
          step={1}
          className="crossfader-slider"
          data-testid="crossfader"
        />
        <span className="fade-label">T2</span>
      </div>
      
      <div className="export-row">
        <button 
          className={`control-btn export-btn ${isExporting ? 'loading' : ''}`}
          onClick={onExport}
          disabled={!canMix || isExporting}
          data-testid="export-button"
        >
          {isExporting ? <Loader2 size={18} className="spin" /> : <Download size={18} />}
          <span>TikTok/IG Export</span>
        </button>
      </div>
    </div>
  );
};

// ============================================
// MY MIXES SECTION
// ============================================
const MyMixesSection = ({ recipes, onLike }) => {
  if (!recipes || recipes.length === 0) return null;
  
  return (
    <div className="my-mixes-section" data-testid="my-mixes">
      <h3 className="section-title">
        <Music size={18} />
        <span>Community Mixes</span>
      </h3>
      <div className="mixes-list">
        {recipes.map((recipe) => (
          <div key={recipe.id} className="mix-card" data-testid={`mix-${recipe.id}`}>
            <div className="mix-info">
              <span className="mix-name">{recipe.name}</span>
              <span className="mix-score">{Math.round(recipe.sync_score)}% sync</span>
            </div>
            <button className="like-btn" onClick={() => onLike(recipe.id)}>
              <Heart size={14} />
              <span>{recipe.likes || 0}</span>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

// ============================================
// ADD TRACK PLACEHOLDER
// ============================================
const AddTrackPlaceholder = () => (
  <button className="add-track-placeholder" data-testid="add-track-button">
    <Plus size={20} />
    <span>Add another track to this Mix</span>
  </button>
);

// ============================================
// MAIN HOME COMPONENT (Vertical Mobile Layout)
// ============================================
const Home = ({ user }) => {
  // State
  const [file1, setFile1] = useState(null);
  const [file2, setFile2] = useState(null);
  const [analysis1, setAnalysis1] = useState(null);
  const [analysis2, setAnalysis2] = useState(null);
  const [rotation1, setRotation1] = useState(0);
  const [rotation2, setRotation2] = useState(0);
  const [isPlaying1, setIsPlaying1] = useState(false);
  const [isPlaying2, setIsPlaying2] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [localSyncScore, setLocalSyncScore] = useState(null);
  const [isAligned, setIsAligned] = useState(false);
  const [crossfadeValue, setCrossfadeValue] = useState(50);
  const [bpm1Adjustment, setBpm1Adjustment] = useState(1.0);
  const [bpm2Adjustment, setBpm2Adjustment] = useState(1.0);
  const [gain1, setGain1] = useState(1.0);  // Gain multiplier for Track 1
  const [gain2, setGain2] = useState(1.0);  // Gain multiplier for Track 2
  const [recipes, setRecipes] = useState([]);

  // Refs
  const audio1Ref = useRef(null);
  const audio2Ref = useRef(null);
  const previewTimeoutRef = useRef(null);
  const fadeIntervalRef = useRef(null);

  // Fetch recipes
  useEffect(() => {
    const fetchRecipes = async () => {
      try {
        const response = await axios.get(`${API}/recipes`);
        setRecipes(response.data);
      } catch (err) {
        console.error("Failed to load recipes", err);
      }
    };
    fetchRecipes();
  }, []);

  // Initialize audio elements
  useEffect(() => {
    audio1Ref.current = new Audio();
    audio2Ref.current = new Audio();
    return () => {
      audio1Ref.current?.pause();
      audio2Ref.current?.pause();
      if (previewTimeoutRef.current) clearTimeout(previewTimeoutRef.current);
      if (fadeIntervalRef.current) clearInterval(fadeIntervalRef.current);
    };
  }, []);

  // Update audio sources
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

  // Update playback rates
  useEffect(() => { if (audio1Ref.current) audio1Ref.current.playbackRate = bpm1Adjustment; }, [bpm1Adjustment]);
  useEffect(() => { if (audio2Ref.current) audio2Ref.current.playbackRate = bpm2Adjustment; }, [bpm2Adjustment]);

  // Sync vinyl rotation with audio playback position
  useEffect(() => {
    const audio1 = audio1Ref.current;
    if (!audio1 || !analysis1) return;
    
    const handleTimeUpdate = () => {
      if (isPlaying1 && analysis1.duration > 0) {
        const newRotation = (audio1.currentTime / analysis1.duration) * 360;
        setRotation1(newRotation);
      }
    };
    
    audio1.addEventListener('timeupdate', handleTimeUpdate);
    return () => audio1.removeEventListener('timeupdate', handleTimeUpdate);
  }, [analysis1, isPlaying1]);

  useEffect(() => {
    const audio2 = audio2Ref.current;
    if (!audio2 || !analysis2) return;
    
    const handleTimeUpdate = () => {
      if (isPlaying2 && analysis2.duration > 0) {
        const newRotation = (audio2.currentTime / analysis2.duration) * 360;
        setRotation2(newRotation);
      }
    };
    
    audio2.addEventListener('timeupdate', handleTimeUpdate);
    return () => audio2.removeEventListener('timeupdate', handleTimeUpdate);
  }, [analysis2, isPlaying2]);

  // Check alignment
  const checkAlignment = useCallback((rot1, rot2) => {
    if (!analysis1 || !analysis2) return;
    if (!analysis1.beat_timestamps?.length || !analysis2.beat_timestamps?.length) return;

    try {
      const time1 = (rot1 / 360) * analysis1.duration;
      const time2 = (rot2 / 360) * analysis2.duration;

      const nearestBeat1 = analysis1.beat_timestamps.reduce((prev, curr) =>
        Math.abs(curr - time1) < Math.abs(prev - time1) ? curr : prev,
        analysis1.beat_timestamps[0]
      );
      const nearestBeat2 = analysis2.beat_timestamps.reduce((prev, curr) =>
        Math.abs(curr - time2) < Math.abs(prev - time2) ? curr : prev,
        analysis2.beat_timestamps[0]
      );

      const avgOffset = (Math.abs(time1 - nearestBeat1) + Math.abs(time2 - nearestBeat2)) / 2;
      const syncPercent = Math.max(0, Math.min(100, (1 - avgOffset / 0.1) * 100));

      setLocalSyncScore(syncPercent);
      setIsAligned(syncPercent > 70);
    } catch (e) { /* Ignore calculation errors */ }
  }, [analysis1, analysis2]);

  // Rotation handlers
  const handleRotation1Change = useCallback((newRot, isSnap = false) => {
    setRotation1(newRot);
    if (audio1Ref.current && analysis1 && audio1Ref.current.readyState >= 2) {
      try {
        const newTime = (newRot / 360) * analysis1.duration;
        if (isFinite(newTime) && newTime >= 0 && newTime <= analysis1.duration) {
          audio1Ref.current.currentTime = newTime;
          if (!isPlaying1 && !isSnap) {
            audio1Ref.current.play().catch(() => {});
            setTimeout(() => { if (!isPlaying1 && audio1Ref.current) audio1Ref.current.pause(); }, 500);
          }
        }
      } catch (e) { /* Ignore seek errors */ }
    }
    checkAlignment(newRot, rotation2);
  }, [analysis1, isPlaying1, rotation2, checkAlignment]);

  const handleRotation2Change = useCallback((newRot, isSnap = false) => {
    setRotation2(newRot);
    if (audio2Ref.current && analysis2 && audio2Ref.current.readyState >= 2) {
      try {
        const newTime = (newRot / 360) * analysis2.duration;
        if (isFinite(newTime) && newTime >= 0 && newTime <= analysis2.duration) {
          audio2Ref.current.currentTime = newTime;
          if (!isPlaying2 && !isSnap) {
            audio2Ref.current.play().catch(() => {});
            setTimeout(() => { if (!isPlaying2 && audio2Ref.current) audio2Ref.current.pause(); }, 500);
          }
        }
      } catch (e) { /* Ignore seek errors */ }
    }
    checkAlignment(rotation1, newRot);
  }, [analysis2, isPlaying2, rotation1, checkAlignment]);

  const handleSnapComplete = useCallback(() => {
    checkAlignment(rotation1, rotation2);
    if (isAligned) {
      toast.success("Snapped to beat!", { icon: <Sparkles size={16} />, duration: 2000 });
    }
  }, [rotation1, rotation2, isAligned, checkAlignment]);

  // Login enforcement
  const requireLogin = () => {
    toast.error("Please sign in to use Medley", {
      description: "Click 'Continue with Google' to get started",
      icon: <LogIn size={16} />,
      duration: 4000
    });
  };

  // File handlers
  const handleFile1Select = async (file) => {
    if (!user) { requireLogin(); return; }
    setFile1(file);
    setAnalysis1(null);
    await analyzeSingleTrack(file, setAnalysis1);
  };

  const handleFile2Select = async (file) => {
    if (!user) { requireLogin(); return; }
    setFile2(file);
    setAnalysis2(null);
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

  // Playback controls
  const togglePlayback = () => {
    if (isPlaying1 || isPlaying2) {
      audio1Ref.current?.pause();
      audio2Ref.current?.pause();
      setIsPlaying1(false);
      setIsPlaying2(false);
    } else {
      audio1Ref.current?.play();
      audio2Ref.current?.play();
      setIsPlaying1(true);
      setIsPlaying2(true);
    }
  };

  // Individual Track 1 controls
  const toggleTrack1 = () => {
    if (!audio1Ref.current || !analysis1) return;
    if (isPlaying1) {
      // Pause: Just pause the audio, don't change anything
      audio1Ref.current.pause();
      setIsPlaying1(false);
    } else {
      // Resume: Just play from current audio position (don't seek)
      // The audio element remembers where it was paused
      audio1Ref.current.playbackRate = bpm1Adjustment;
      audio1Ref.current.play();
      setIsPlaying1(true);
    }
  };

  const restartTrack1 = () => {
    if (!audio1Ref.current || !analysis1) return;
    setRotation1(0);
    audio1Ref.current.currentTime = 0;
    if (isPlaying1) {
      audio1Ref.current.play();
    }
    toast.success("Track 1 restarted", { icon: <SkipBack size={14} />, duration: 1500 });
  };

  // Individual Track 2 controls
  const toggleTrack2 = () => {
    if (!audio2Ref.current || !analysis2) return;
    if (isPlaying2) {
      // Pause: Just pause the audio, don't change anything
      audio2Ref.current.pause();
      setIsPlaying2(false);
    } else {
      // Resume: Just play from current audio position (don't seek)
      // The audio element remembers where it was paused
      audio2Ref.current.playbackRate = bpm2Adjustment;
      audio2Ref.current.play();
      setIsPlaying2(true);
    }
  };

  const restartTrack2 = () => {
    if (!audio2Ref.current || !analysis2) return;
    setRotation2(0);
    audio2Ref.current.currentTime = 0;
    if (isPlaying2) {
      audio2Ref.current.play();
    }
    toast.success("Track 2 restarted", { icon: <SkipBack size={14} />, duration: 1500 });
  };

  const stopPreview = () => {
    if (fadeIntervalRef.current) clearInterval(fadeIntervalRef.current);
    if (previewTimeoutRef.current) clearTimeout(previewTimeoutRef.current);
    audio1Ref.current?.pause();
    audio2Ref.current?.pause();
    if (audio1Ref.current) audio1Ref.current.volume = 1;
    if (audio2Ref.current) audio2Ref.current.volume = 1;
    setIsPlaying1(false);
    setIsPlaying2(false);
    setIsPreviewing(false);
  };

  // Preview 15s handler
  const handlePreview15s = () => {
    if (!audio1Ref.current || !audio2Ref.current || !analysis1 || !analysis2) return;

    setIsPreviewing(true);

    const mixPoint1 = (rotation1 / 360) * analysis1.duration;
    const mixPoint2 = (rotation2 / 360) * analysis2.duration;
    const startTime1 = Math.max(0, mixPoint1 - 6);
    const startTime2 = mixPoint2;

    audio1Ref.current.playbackRate = bpm1Adjustment;
    audio2Ref.current.playbackRate = bpm2Adjustment;
    audio1Ref.current.currentTime = startTime1;
    audio2Ref.current.currentTime = startTime2;
    
    // Apply gain normalization to max volumes
    const maxVol1 = gain1;
    const maxVol2 = gain2;
    
    audio1Ref.current.volume = maxVol1;
    audio2Ref.current.volume = 0;

    audio1Ref.current.play();
    setIsPlaying1(true);

    toast.success("Preview: Track 1 (6s) → Crossfade (3s) → Track 2 (6s)", { icon: <Play size={16} />, duration: 3000 });

    let startTimestamp = Date.now();

    fadeIntervalRef.current = setInterval(() => {
      const elapsed = (Date.now() - startTimestamp) / 1000;

      if (elapsed < 6) {
        // Track 1 solo phase with normalized gain
        audio1Ref.current.volume = maxVol1;
        audio2Ref.current.volume = 0;
      } else if (elapsed < 9) {
        // Crossfade phase with normalized gains
        const fadeProgress = (elapsed - 6) / 3;
        audio1Ref.current.volume = Math.max(0, maxVol1 * (1 - fadeProgress));
        audio2Ref.current.volume = Math.min(maxVol2, maxVol2 * fadeProgress);

        if (elapsed < 6.1 && !isPlaying2) {
          audio2Ref.current.play();
          setIsPlaying2(true);
        }
      } else if (elapsed < 15) {
        // Track 2 solo phase with normalized gain
        audio1Ref.current.volume = 0;
        audio2Ref.current.volume = maxVol2;
      } else {
        stopPreview();
      }
    }, 50);

    previewTimeoutRef.current = setTimeout(() => stopPreview(), 15500);
  };

  // Magic Mix - Auto BPM sync + Gain normalization
  const handleMagicMix = () => {
    if (!analysis1 || !analysis2) return;
    
    // === BPM SYNC ===
    // Match both tracks to the average BPM, but prefer the higher BPM track
    // to avoid too much time-stretching which degrades quality
    const bpm1 = analysis1.bpm;
    const bpm2 = analysis2.bpm;
    
    // Calculate optimal target BPM (weighted toward the higher one to minimize stretch)
    const targetBpm = Math.max(bpm1, bpm2) * 0.9 + Math.min(bpm1, bpm2) * 0.1;
    
    // Calculate adjustment ratios (clamped to ±20% to prevent pitch artifacts)
    const newBpm1 = Math.max(0.8, Math.min(1.2, targetBpm / bpm1));
    const newBpm2 = Math.max(0.8, Math.min(1.2, targetBpm / bpm2));
    setBpm1Adjustment(newBpm1);
    setBpm2Adjustment(newBpm2);
    
    // === GAIN NORMALIZATION ===
    // Use RMS dB values to balance volume levels between tracks
    const rms1 = analysis1.rms_db || -20; // Default if not available
    const rms2 = analysis2.rms_db || -20;
    
    // Target loudness: average of both tracks
    const targetRms = (rms1 + rms2) / 2;
    
    // Calculate gain adjustments (convert dB difference to linear gain)
    // Formula: gain = 10^((targetRms - trackRms) / 20)
    const gainAdjust1 = Math.pow(10, (targetRms - rms1) / 20);
    const gainAdjust2 = Math.pow(10, (targetRms - rms2) / 20);
    
    // Clamp to reasonable range (0.5x to 2.0x) to prevent distortion
    const clampedGain1 = Math.max(0.5, Math.min(2.0, gainAdjust1));
    const clampedGain2 = Math.max(0.5, Math.min(2.0, gainAdjust2));
    setGain1(clampedGain1);
    setGain2(clampedGain2);
    
    // Apply gains to audio elements
    if (audio1Ref.current) audio1Ref.current.volume = clampedGain1;
    if (audio2Ref.current) audio2Ref.current.volume = clampedGain2;
    
    // Show detailed feedback
    const bpmDiff = Math.abs(bpm1 - bpm2);
    const rmsDiff = Math.abs(rms1 - rms2);
    
    let description = `BPM: ${bpm1.toFixed(0)} & ${bpm2.toFixed(0)} → ${targetBpm.toFixed(0)}`;
    if (rmsDiff > 3) {
      description += ` | Volume balanced`;
    }
    
    toast.success(`Magic Mix applied!`, { 
      icon: <Wand2 size={16} />,
      description: description,
      duration: 4000
    });
  };

  // Export handler
  const handleExport = async () => {
    if (!file1 || !file2 || !analysis1 || !analysis2) {
      toast.error("Please upload and analyze both tracks first");
      return;
    }

    setIsExporting(true);
    toast.loading("Creating your mix...", { id: 'export' });

    const mixPoint1 = (rotation1 / 360) * analysis1.duration;
    const mixPoint2 = (rotation2 / 360) * analysis2.duration;

    const formData = new FormData();
    formData.append('file1', file1);
    formData.append('file2', file2);
    formData.append('track1_start', String(mixPoint1));
    formData.append('track2_start', String(mixPoint2));
    formData.append('crossfade_duration', '3.0');
    formData.append('output_duration', '15.0');
    formData.append('track1_speed', String(bpm1Adjustment));
    formData.append('track2_speed', String(bpm2Adjustment));
    formData.append('track1_gain', String(gain1));  // Add gain normalization
    formData.append('track2_gain', String(gain2));  // Add gain normalization
    formData.append('format_type', 'social');

    try {
      const response = await fetch(`${API}/export/medley`, {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const contentType = response.headers.get('content-type');
        if (contentType && contentType.includes('application/json')) {
          const errorData = await response.json();
          throw new Error(errorData.detail || `Export failed: ${response.status}`);
        }
        throw new Error(`Export failed: ${response.status}`);
      }

      const blob = await response.blob();
      if (blob.size === 0) throw new Error("Export returned empty file");

      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `medley_mix_${Date.now()}.mp3`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => window.URL.revokeObjectURL(url), 100);

      toast.success("Mix exported! Ready for TikTok/IG", { id: 'export', icon: <Download size={16} /> });
    } catch (err) {
      console.error("Export error:", err);
      toast.error(err.message || "Export failed", { id: 'export', duration: 5000 });
    } finally {
      setIsExporting(false);
    }
  };

  // Like recipe handler
  const handleLikeRecipe = async (recipeId) => {
    try {
      await axios.post(`${API}/recipes/${recipeId}/like`);
      setRecipes(recipes.map(r => r.id === recipeId ? { ...r, likes: (r.likes || 0) + 1 } : r));
    } catch (err) {
      console.error("Failed to like recipe", err);
    }
  };

  const canMix = !!analysis1 && !!analysis2;

  return (
    <div className="mobile-app" data-testid="mobile-app">
      {/* Header */}
      <header className="mobile-header">
        <h1 className="app-logo">Medley</h1>
      </header>

      {/* Track 1 Deck */}
      <section className="deck deck-1" data-testid="deck-1">
        <div className="deck-content">
          <CompactVinyl
            file={file1}
            onFileSelect={handleFile1Select}
            trackNumber={1}
            analysis={analysis1}
            rotation={rotation1}
            onRotationChange={handleRotation1Change}
            onSnapComplete={handleSnapComplete}
            isPlaying={isPlaying1}
            bpmAdjustment={bpm1Adjustment}
            isLoggedIn={!!user}
            onRequireLogin={requireLogin}
          />
          <TrackInfoPanel
            analysis={analysis1}
            rotation={rotation1}
            bpmAdjustment={bpm1Adjustment}
            trackNumber={1}
            isPlaying={isPlaying1}
            onPlayPause={toggleTrack1}
            onRestart={restartTrack1}
          />
        </div>
        <HorizontalWaveform
          beats={analysis1?.beat_timestamps}
          duration={analysis1?.duration}
          rotation={rotation1}
          onSeek={handleRotation1Change}
          trackNumber={1}
          isActive={!!analysis1}
          color="purple"
        />
      </section>

      {/* Sync Bridge */}
      <SyncBridge syncScore={localSyncScore} isAligned={isAligned} />

      {/* Track 2 Deck */}
      <section className="deck deck-2" data-testid="deck-2">
        <div className="deck-content">
          <CompactVinyl
            file={file2}
            onFileSelect={handleFile2Select}
            trackNumber={2}
            analysis={analysis2}
            rotation={rotation2}
            onRotationChange={handleRotation2Change}
            onSnapComplete={handleSnapComplete}
            isPlaying={isPlaying2}
            bpmAdjustment={bpm2Adjustment}
            isLoggedIn={!!user}
            onRequireLogin={requireLogin}
          />
          <TrackInfoPanel
            analysis={analysis2}
            rotation={rotation2}
            bpmAdjustment={bpm2Adjustment}
            trackNumber={2}
            isPlaying={isPlaying2}
            onPlayPause={toggleTrack2}
            onRestart={restartTrack2}
          />
        </div>
        <HorizontalWaveform
          beats={analysis2?.beat_timestamps}
          duration={analysis2?.duration}
          rotation={rotation2}
          onSeek={handleRotation2Change}
          trackNumber={2}
          isActive={!!analysis2}
          color="green"
        />
      </section>

      {/* Control Bar */}
      <ControlBar
        onPlay={togglePlayback}
        onPreview={handlePreview15s}
        onMagicMix={handleMagicMix}
        onExport={handleExport}
        isPlaying={isPlaying1 || isPlaying2}
        isPreviewing={isPreviewing}
        isExporting={isExporting}
        canMix={canMix}
        crossfadeValue={crossfadeValue}
        onCrossfadeChange={setCrossfadeValue}
      />

      {/* Add Track Placeholder */}
      <AddTrackPlaceholder />

      {/* My Mixes Section */}
      <MyMixesSection recipes={recipes} onLike={handleLikeRecipe} />

      {/* Toast Container */}
      <Toaster theme="dark" position="top-center" toastOptions={{ 
        style: { background: 'var(--obsidian)', border: '1px solid rgba(255,255,255,0.1)', color: 'var(--text-primary)' } 
      }} />
    </div>
  );
};

// ============================================
// AUTH COMPONENTS
// ============================================
const AuthCallback = () => {
  const navigate = useNavigate();
  const hasProcessed = useRef(false);

  useEffect(() => {
    if (hasProcessed.current) return;
    hasProcessed.current = true;

    const processAuth = async () => {
      const hash = window.location.hash;
      const sessionIdMatch = hash.match(/session_id=([^&]+)/);

      if (!sessionIdMatch) {
        navigate('/', { replace: true });
        return;
      }

      const sessionId = sessionIdMatch[1];

      try {
        const response = await axios.post(`${API}/auth/session`, { session_id: sessionId }, { withCredentials: true });
        localStorage.setItem('medley_user', JSON.stringify(response.data.user));
        toast.success("La tua privacy è importante, i tuoi dati sono al sicuro sotto il tuo profilo", {
          duration: 5000,
          icon: <User size={16} />
        });
        navigate('/', { replace: true, state: { user: response.data.user } });
      } catch (err) {
        console.error("Auth error:", err);
        toast.error("Authentication failed. Please try again.");
        navigate('/', { replace: true });
      }
    };

    processAuth();
  }, [navigate]);

  return (
    <div className="auth-callback" data-testid="auth-callback">
      <Loader2 className="spin" size={48} />
      <p>Signing you in...</p>
    </div>
  );
};

const LoginButton = ({ user, onLogout }) => {
  const handleLogin = () => {
    const redirectUrl = window.location.origin + '/';
    window.location.href = `https://auth.emergentagent.com/?redirect=${encodeURIComponent(redirectUrl)}`;
  };

  if (user) {
    return (
      <div className="user-menu" data-testid="user-menu">
        <img src={user.picture || 'https://via.placeholder.com/40'} alt={user.name} className="user-avatar" />
        <span className="user-name">{user.name?.split(' ')[0]}</span>
        <button className="logout-btn" onClick={onLogout} data-testid="logout-button">
          <LogOut size={16} />
        </button>
      </div>
    );
  }

  return (
    <button className="login-btn" onClick={handleLogin} data-testid="login-button">
      <LogIn size={16} />
      <span>Sign in</span>
    </button>
  );
};

const AppRouter = () => {
  const location = useLocation();
  const [user, setUser] = useState(() => {
    const stored = localStorage.getItem('medley_user');
    return stored ? JSON.parse(stored) : null;
  });

  // Check if we're handling auth callback
  const isAuthCallback = location.hash?.includes('session_id=');

  useEffect(() => {
    // Skip session check if handling auth callback
    if (isAuthCallback) return;
    
    const checkSession = async () => {
      try {
        const response = await axios.get(`${API}/auth/me`, { withCredentials: true });
        setUser(response.data);
        localStorage.setItem('medley_user', JSON.stringify(response.data));
      } catch (err) {
        localStorage.removeItem('medley_user');
        setUser(null);
      }
    };
    checkSession();
  }, [isAuthCallback]);

  const handleLogout = async () => {
    try {
      await axios.post(`${API}/auth/logout`, {}, { withCredentials: true });
    } catch (err) {
      console.error("Logout error:", err);
    }
    localStorage.removeItem('medley_user');
    setUser(null);
    toast.success("Logged out");
  };

  // Handle auth callback after all hooks
  if (isAuthCallback) {
    return <AuthCallback />;
  }

  return (
    <>
      <div className="mobile-nav" data-testid="mobile-nav">
        <LoginButton user={user} onLogout={handleLogout} />
      </div>
      <Routes>
        <Route path="/" element={<Home user={user} />} />
      </Routes>
    </>
  );
};

function App() {
  return (
    <BrowserRouter>
      <AppRouter />
    </BrowserRouter>
  );
}

export default App;
