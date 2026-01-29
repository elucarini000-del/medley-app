import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route, useLocation, useNavigate } from "react-router-dom";
import axios from "axios";
import { Upload, Loader2, Volume2, VolumeX, RotateCcw, Sparkles, Download, Settings, ChevronDown, ChevronUp, Share2, Heart, Bot, Music, Play, Pause, Save, Target, LogIn, LogOut, User } from "lucide-react";
import { Toaster, toast } from "sonner";
import { Slider } from "@/components/ui/slider";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

// REMINDER: DO NOT HARDCODE THE URL, OR ADD ANY FALLBACKS OR REDIRECT URLS, THIS BREAKS THE AUTH

// Shadow Waveform Component - shows other track's position
const ShadowWaveform = ({ beats, duration, rotation, otherRotation, otherDuration, isActive, trackNumber }) => {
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

  // Calculate where the other track's mix point would be on this disc
  const otherMixAngle = useMemo(() => {
    if (!otherDuration || !duration) return null;
    const otherTime = (otherRotation / 360) * otherDuration;
    // Normalize to this track's duration scale
    const normalizedAngle = (otherTime / duration) * 360;
    return normalizedAngle % 360;
  }, [otherRotation, otherDuration, duration]);

  if (!isActive || waveformData.length === 0) return null;

  return (
    <>
      {/* Main waveform */}
      <div className="waveform-ring" style={{ transform: `rotate(${rotation}deg)` }}>
        {waveformData.map((bar, i) => (
          <div key={i} className="waveform-bar" style={{ transform: `rotate(${bar.angle}deg)`, '--bar-height': `${bar.height * 40}px`, '--bar-intensity': bar.intensity }} />
        ))}
      </div>
      
      {/* Shadow indicator showing other track's position */}
      {otherMixAngle !== null && (
        <div className="shadow-indicator" style={{ transform: `rotate(${otherMixAngle}deg)` }} data-testid={`shadow-${trackNumber}`}>
          <div className="shadow-line" />
        </div>
      )}
    </>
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

// Vinyl Disc Component with Mix Here marker as THE WALL
const VinylDisc = ({ label, file, onFileSelect, trackNumber, analysis, rotation, onRotationChange, onSnapComplete, isPlaying, onPlayToggle, currentTime, duration, bpmAdjustment, otherRotation, otherDuration, otherAnalysis, isLoggedIn, onRequireLogin }) => {
  const inputRef = useRef(null);
  const discRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [startAngle, setStartAngle] = useState(0);
  const [isSnapping, setIsSnapping] = useState(false);

  const handleFileInput = () => {
    if (!isLoggedIn) { onRequireLogin?.(); return; }
    inputRef.current?.click();
  };
  const handleFileChange = (e) => { 
    if (!isLoggedIn) { onRequireLogin?.(); return; }
    const f = e.target.files?.[0]; if (f) onFileSelect(f); 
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
    for (const beat of analysis.beat_timestamps) { const diff = Math.abs(time - beat); if (diff < minDiff) { minDiff = diff; nearestBeat = beat; } }
    return (nearestBeat / analysis.duration) * 360;
  }, [analysis]);

  const handleMouseDown = (e) => { if (!file || !analysis) return; e.preventDefault(); setIsDragging(true); setIsSnapping(false); setStartAngle(getAngle(e.clientX, e.clientY) - rotation); };
  const handleMouseMove = useCallback((e) => { if (!isDragging) return; let newRot = getAngle(e.clientX, e.clientY) - startAngle; while (newRot < 0) newRot += 360; while (newRot >= 360) newRot -= 360; onRotationChange(newRot, false); }, [isDragging, startAngle, onRotationChange]);
  const handleMouseUp = useCallback(() => { if (isDragging && analysis) { setIsSnapping(true); const snapped = snapToBeat(rotation); onRotationChange(snapped, true); setTimeout(() => { setIsSnapping(false); onSnapComplete?.(snapped); }, 300); } setIsDragging(false); }, [isDragging, analysis, rotation, snapToBeat, onRotationChange, onSnapComplete]);

  useEffect(() => { if (isDragging) { window.addEventListener('mousemove', handleMouseMove); window.addEventListener('mouseup', handleMouseUp); return () => { window.removeEventListener('mousemove', handleMouseMove); window.removeEventListener('mouseup', handleMouseUp); }; } }, [isDragging, handleMouseMove, handleMouseUp]);

  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;
  const circumference = 2 * Math.PI * 140;
  const selectedTime = duration > 0 ? (rotation / 360) * duration : 0;
  const adjustedBpm = analysis ? (analysis.bpm * bpmAdjustment).toFixed(1) : null;

  return (
    <div className="vinyl-container" data-testid={`vinyl-disc-${trackNumber}`}>
      <span className="vinyl-label">{label}</span>
      <div ref={discRef} className={`vinyl-disc ${file ? 'has-file' : ''} ${isDragging ? 'dragging' : ''} ${isSnapping ? 'snapping' : ''}`}
        onMouseDown={file && analysis ? handleMouseDown : undefined} onDragOver={(e) => e.preventDefault()} onDrop={handleFileDrop}
        onClick={!file ? handleFileInput : undefined} style={{ cursor: file && analysis ? (isDragging ? 'grabbing' : 'grab') : 'pointer' }}>
        <svg className="vinyl-progress-ring" viewBox="0 0 300 300">
          <circle cx="150" cy="150" r="140" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="4" />
          {file && analysis && <circle cx="150" cy="150" r="140" fill="none" stroke="var(--electric-blue)" strokeWidth="4" strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={circumference - (progressPercent / 100) * circumference} transform="rotate(-90 150 150)" className="progress-circle" />}
        </svg>
        
        {/* Shadow Waveform with other track's position */}
        <ShadowWaveform 
          beats={analysis?.beat_timestamps} 
          duration={analysis?.duration} 
          rotation={rotation} 
          otherRotation={otherRotation}
          otherDuration={otherDuration}
          isActive={!!file && !!analysis}
          trackNumber={trackNumber}
        />
        
        <BeatMarkers beats={analysis?.beat_timestamps} duration={analysis?.duration} rotation={rotation} />
        <div className="vinyl-grooves" style={{ transform: `rotate(${rotation}deg)` }}>{[...Array(8)].map((_, i) => <div key={i} className="groove" style={{ transform: `rotate(${i * 45}deg)` }} />)}</div>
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
              {isLoggedIn ? (
                <>
                  <Upload size={24} className="upload-icon" />
                  <span className="upload-text">Drop track</span>
                </>
              ) : (
                <>
                  <LogIn size={24} className="upload-icon" />
                  <span className="upload-text">Sign in first</span>
                </>
              )}
            </>
          )}
        </div>
        
        {/* Mix Here Marker - THE WALL where Track 1 ends / Track 2 begins */}
        {file && analysis && (
          <div className="mix-here-marker" data-testid={`mix-marker-${trackNumber}`}>
            <div className="mix-marker-line" />
            <div className="mix-marker-label">
              <Target size={10} /> 
              {trackNumber === 1 ? 'END' : 'START'}
            </div>
          </div>
        )}
        
        {file && analysis && <div className="vinyl-needle"><div className="needle-arm" /><div className="needle-head" /></div>}
        {isSnapping && <div className="snap-indicator"><Sparkles size={16} /></div>}
      </div>
      {file && analysis && (<div className="vinyl-controls"><button className="control-btn" onClick={onPlayToggle}>{isPlaying ? <VolumeX size={18} /> : <Volume2 size={18} />}</button><button className="control-btn" onClick={() => onRotationChange(0, true)}><RotateCcw size={18} /></button></div>)}
      <input ref={inputRef} type="file" accept=".mp3,.wav,.ogg,.flac,.m4a,audio/*" onChange={handleFileChange} style={{ display: 'none' }} />
    </div>
  );
};

// Sync Bridge Component
const SyncBridge = ({ isAligned, syncScore, isActive, showPerfectSync }) => (
  <div className={`sync-bridge ${isAligned ? 'aligned' : 'misaligned'} ${isActive ? 'active' : ''}`} data-testid="sync-bridge">
    {showPerfectSync && isAligned && <div className="perfect-sync-badge" data-testid="perfect-sync-badge"><Sparkles size={14} /><span>PERFECT SYNC</span></div>}
    <div className="bridge-line"><div className="bridge-glow" /><div className="bridge-pulse" /><div className="bridge-dot top" /><div className="bridge-dot bottom" /></div>
    <div className="bridge-status"><div className={`status-dot ${isAligned ? 'green' : 'red'}`} /><span className="status-text">{isActive ? (isAligned ? 'SYNCED' : 'OFF BEAT') : 'WAITING'}</span>{isActive && syncScore !== null && <span className="sync-score" style={{ color: isAligned ? 'var(--neon-green)' : 'var(--signal-red)' }}>{syncScore.toFixed(0)}%</span>}</div>
    {/* Transition info */}
    {isActive && (
      <div className="transition-info">
        <span>6s → 3s fade → 6s</span>
      </div>
    )}
  </div>
);

// Crossfader Component
const Crossfader = ({ value, onChange, onPreview }) => (
  <div className="crossfader-container" data-testid="crossfader">
    <div className="crossfader-labels"><span>Track 1</span><span>Track 2</span></div>
    <div className="crossfader-track"><Slider value={[value]} onValueChange={([v]) => onChange(v)} min={0} max={100} step={1} className="crossfader-slider" /></div>
    <div className="crossfader-value"><span>{100 - value}%</span><button className="preview-btn" onClick={onPreview}>Preview Mix</button><span>{value}%</span></div>
  </div>
);

// BPM Matcher Component
const BpmMatcher = ({ analysis1, analysis2, bpm1Adjustment, bpm2Adjustment, onBpm1Change, onBpm2Change, onAutoMatch }) => {
  const targetBpm = analysis1 && analysis2 ? Math.round((analysis1.bpm + analysis2.bpm) / 2) : null;
  return (
    <div className="bpm-matcher" data-testid="bpm-matcher">
      <div className="bpm-matcher-header"><span>BPM Matcher</span>{targetBpm && <button className="auto-match-btn" onClick={onAutoMatch}><Bot size={14} /> Auto Match to {targetBpm} BPM</button>}</div>
      <div className="bpm-controls">
        <div className="bpm-control"><span className="bpm-control-label">Track 1 Speed</span><Slider value={[bpm1Adjustment * 100]} onValueChange={([v]) => onBpm1Change(v / 100)} min={80} max={120} step={1} /><span className="bpm-control-value">{(bpm1Adjustment * 100).toFixed(0)}%</span>{analysis1 && <span className="bpm-result">{(analysis1.bpm * bpm1Adjustment).toFixed(1)} BPM</span>}</div>
        <div className="bpm-control"><span className="bpm-control-label">Track 2 Speed</span><Slider value={[bpm2Adjustment * 100]} onValueChange={([v]) => onBpm2Change(v / 100)} min={80} max={120} step={1} /><span className="bpm-control-value">{(bpm2Adjustment * 100).toFixed(0)}%</span>{analysis2 && <span className="bpm-result">{(analysis2.bpm * bpm2Adjustment).toFixed(1)} BPM</span>}</div>
      </div>
    </div>
  );
};

// Advanced Controls Panel
const AdvancedControls = ({ isOpen, onToggle, crossfadeValue, onCrossfadeChange, onPreview, analysis1, analysis2, bpm1Adjustment, bpm2Adjustment, onBpm1Change, onBpm2Change, onAutoMatch, autoMuteEnabled, onAutoMuteChange, vocalData, isAnalyzingVocals }) => (
  <div className={`advanced-controls ${isOpen ? 'open' : ''}`}>
    <button className="advanced-toggle" onClick={onToggle} data-testid="advanced-toggle"><Settings size={18} /><span>Advanced Controls</span>{isOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}</button>
    {isOpen && (
      <div className="advanced-content fade-in">
        <Crossfader value={crossfadeValue} onChange={onCrossfadeChange} onPreview={onPreview} />
        <BpmMatcher analysis1={analysis1} analysis2={analysis2} bpm1Adjustment={bpm1Adjustment} bpm2Adjustment={bpm2Adjustment} onBpm1Change={onBpm1Change} onBpm2Change={onBpm2Change} onAutoMatch={onAutoMatch} />
        <div className="auto-mute-control" data-testid="auto-mute-control">
          <div className="auto-mute-header">
            <span className="auto-mute-label">
              <VolumeX size={16} />
              Auto-Mute
            </span>
            <button 
              className={`auto-mute-toggle ${autoMuteEnabled ? 'enabled' : ''}`}
              onClick={() => onAutoMuteChange(!autoMuteEnabled)}
              data-testid="auto-mute-toggle"
            >
              {autoMuteEnabled ? 'ON' : 'OFF'}
            </button>
          </div>
          <span className="auto-mute-description">
            {isAnalyzingVocals ? 'Analyzing vocals...' : 
              vocalData?.first_vocal_timestamp 
                ? `Duck Track 1 when Track 2 vocals start (${vocalData.first_vocal_timestamp.toFixed(1)}s)`
                : 'Automatically lower Track 1 when Track 2 vocals begin'}
          </span>
        </div>
      </div>
    )}
  </div>
);

// Saved Recipes Section
const SavedRecipes = ({ recipes, onLike, onLoadRecipe }) => (
  <div className="recipes-section" data-testid="saved-recipes">
    <div className="recipes-header">
      <h2><Music size={20} /> Community Recipes</h2>
      <span className="recipes-subtitle">Discover successful mixes by the community</span>
    </div>
    <div className="recipes-grid">
      {recipes.map((recipe) => (
        <div key={recipe.id} className="recipe-card" data-testid={`recipe-${recipe.id}`} onClick={() => onLoadRecipe?.(recipe)}>
          <div className="recipe-header">
            <span className="recipe-name">{recipe.name}</span>
            <span className={`recipe-score ${recipe.sync_score >= 80 ? 'high' : recipe.sync_score >= 60 ? 'medium' : 'low'}`}>{recipe.sync_score.toFixed(0)}%</span>
          </div>
          <div className="recipe-tracks">
            <div className="recipe-track"><span className="track-label">Track 1</span><span className="track-name">{recipe.track1_name}</span><span className="track-bpm">{recipe.track1_bpm} BPM</span></div>
            <div className="recipe-divider">→</div>
            <div className="recipe-track"><span className="track-label">Track 2</span><span className="track-name">{recipe.track2_name}</span><span className="track-bpm">{recipe.track2_bpm} BPM</span></div>
          </div>
          <div className="recipe-footer">
            <span className="recipe-creator">by {recipe.creator}</span>
            <button className="recipe-like-btn" onClick={(e) => { e.stopPropagation(); onLike(recipe.id); }}><Heart size={14} /> {recipe.likes}</button>
          </div>
        </div>
      ))}
    </div>
  </div>
);

// Save Recipe Modal
const SaveRecipeModal = ({ isOpen, onClose, onSave, analysis1, analysis2, syncScore, file1, file2 }) => {
  const [name, setName] = useState('');
  const [creator, setCreator] = useState('');
  
  if (!isOpen) return null;
  
  const handleSave = () => {
    if (!name.trim()) { toast.error("Please enter a recipe name"); return; }
    onSave({ name, creator: creator || 'Anonymous' });
    setName(''); setCreator('');
    onClose();
  };
  
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()} data-testid="save-recipe-modal">
        <h3>Save Your Recipe</h3>
        <div className="modal-preview">
          <div className="preview-track"><span>{file1?.name?.slice(0, 15) || 'Track 1'}...</span><span>{analysis1?.bpm} BPM</span></div>
          <span className="preview-arrow">→</span>
          <div className="preview-track"><span>{file2?.name?.slice(0, 15) || 'Track 2'}...</span><span>{analysis2?.bpm} BPM</span></div>
        </div>
        <div className="modal-field"><label>Recipe Name</label><input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g., Summer Dance Mix" /></div>
        <div className="modal-field"><label>Your Name (optional)</label><input type="text" value={creator} onChange={(e) => setCreator(e.target.value)} placeholder="e.g., DJ_YourName" /></div>
        <div className="modal-actions">
          <button className="modal-cancel" onClick={onClose}>Cancel</button>
          <button className="modal-save" onClick={handleSave}><Save size={16} /> Save Recipe</button>
        </div>
      </div>
    </div>
  );
};

// Results Panel
const ResultsPanel = ({ results }) => {
  if (!results) return null;
  return (
    <div className="results-panel fade-in" data-testid="results-panel">
      <div className="results-header"><h3>Analysis Results</h3>{results.status === 'green' && <span className="results-badge green"><Sparkles size={14} />MIXABLE</span>}</div>
      <div className="results-grid">
        <div className="result-item"><span className="result-label">Track 1 BPM</span><span className="result-value">{results.track1.bpm}</span></div>
        <div className="result-item"><span className="result-label">Track 2 BPM</span><span className="result-value">{results.track2.bpm}</span></div>
        <div className="result-item highlight"><span className="result-label">Sync Score</span><span className="result-value" style={{ color: results.status === 'green' ? 'var(--neon-green)' : 'var(--signal-red)' }}>{results.sync_score.toFixed(1)}%</span></div>
        <div className="result-item"><span className="result-label">Beats Aligned</span><span className="result-value">{results.aligned_beats}/{results.total_beats_compared}</span></div>
      </div>
    </div>
  );
};

// Main Home Component
const Home = ({ user }) => {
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
  const [isExportingSocial, setIsExportingSocial] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [results, setResults] = useState(null);
  const [isAligned, setIsAligned] = useState(false);
  const [localSyncScore, setLocalSyncScore] = useState(null);
  const [showPerfectSync, setShowPerfectSync] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [crossfadeValue, setCrossfadeValue] = useState(50);
  const [bpm1Adjustment, setBpm1Adjustment] = useState(1.0);
  const [bpm2Adjustment, setBpm2Adjustment] = useState(1.0);
  const [recipes, setRecipes] = useState([]);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [autoMuteEnabled, setAutoMuteEnabled] = useState(true);
  const [vocalData2, setVocalData2] = useState(null); // Track 2 vocal segments
  const [isAnalyzingVocals, setIsAnalyzingVocals] = useState(false);

  const audio1Ref = useRef(null);
  const audio2Ref = useRef(null);
  const previewTimeoutRef = useRef(null);
  const fadeIntervalRef = useRef(null);

  // Fetch recipes on mount
  useEffect(() => {
    const fetchRecipes = async () => {
      try { const response = await axios.get(`${API}/recipes`); setRecipes(response.data); }
      catch (err) { console.error("Failed to load recipes", err); }
    };
    fetchRecipes();
  }, []);

  useEffect(() => {
    audio1Ref.current = new Audio();
    audio2Ref.current = new Audio();
    audio1Ref.current.addEventListener('timeupdate', () => setCurrentTime1(audio1Ref.current.currentTime));
    audio2Ref.current.addEventListener('timeupdate', () => setCurrentTime2(audio2Ref.current.currentTime));
    return () => { audio1Ref.current?.pause(); audio2Ref.current?.pause(); if (previewTimeoutRef.current) clearTimeout(previewTimeoutRef.current); if (fadeIntervalRef.current) clearInterval(fadeIntervalRef.current); };
  }, []);

  useEffect(() => { if (file1 && audio1Ref.current) { audio1Ref.current.src = URL.createObjectURL(file1); audio1Ref.current.load(); } }, [file1]);
  useEffect(() => { if (file2 && audio2Ref.current) { audio2Ref.current.src = URL.createObjectURL(file2); audio2Ref.current.load(); } }, [file2]);
  useEffect(() => { if (audio1Ref.current) audio1Ref.current.playbackRate = bpm1Adjustment; }, [bpm1Adjustment]);
  useEffect(() => { if (audio2Ref.current) audio2Ref.current.playbackRate = bpm2Adjustment; }, [bpm2Adjustment]);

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
    } catch (e) {
      // Silently ignore calculation errors
    }
  }, [analysis1, analysis2]);

  const handleRotation1Change = useCallback((newRot, isSnap = false) => {
    setRotation1(newRot);
    // Only seek if audio is loaded and ready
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
      } catch (e) { /* Ignore seek errors during drag */ }
    }
    checkAlignment(newRot, rotation2);
  }, [analysis1, isPlaying1, rotation2, checkAlignment]);

  const handleRotation2Change = useCallback((newRot, isSnap = false) => {
    setRotation2(newRot);
    // Only seek if audio is loaded and ready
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
      } catch (e) { /* Ignore seek errors during drag */ }
    }
    checkAlignment(rotation1, newRot);
  }, [analysis2, isPlaying2, rotation1, checkAlignment]);

  const handleSnapComplete = useCallback(() => { checkAlignment(rotation1, rotation2); if (isAligned) { setShowPerfectSync(true); toast.success("Snapped to beat!", { icon: <Sparkles size={16} />, duration: 2000 }); setTimeout(() => setShowPerfectSync(false), 3000); } }, [rotation1, rotation2, isAligned, checkAlignment]);
  const togglePlay1 = () => { isPlaying1 ? audio1Ref.current?.pause() : audio1Ref.current?.play(); setIsPlaying1(!isPlaying1); };
  const togglePlay2 = () => { isPlaying2 ? audio2Ref.current?.pause() : audio2Ref.current?.play(); setIsPlaying2(!isPlaying2); };

  // Login enforcement: Check if user is logged in before allowing file upload
  const requireLogin = () => {
    toast.error("Please sign in to use Medley", { 
      description: "Click 'Continue with Google' to get started",
      icon: <LogIn size={16} />,
      duration: 4000 
    });
  };

  const handleFile1Select = async (file) => { 
    if (!user) { requireLogin(); return; }
    setFile1(file); setAnalysis1(null); setShowPerfectSync(false); await analyzeSingleTrack(file, setAnalysis1); 
  };
  const handleFile2Select = async (file) => { 
    if (!user) { requireLogin(); return; }
    setFile2(file); 
    setAnalysis2(null); 
    setVocalData2(null);
    setShowPerfectSync(false); 
    await analyzeSingleTrack(file, setAnalysis2); 
    // Also analyze vocals for Track 2 (for auto-mute feature)
    await analyzeVocals(file);
  };

  const analyzeVocals = async (file) => {
    const formData = new FormData(); 
    formData.append('file', file);
    try { 
      setIsAnalyzingVocals(true);
      const response = await axios.post(`${API}/analyze/vocals`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }); 
      setVocalData2(response.data);
      if (response.data.first_vocal_timestamp) {
        toast.success(`Vocals detected at ${response.data.first_vocal_timestamp.toFixed(1)}s`, { icon: <Music size={16} />, duration: 3000 });
      }
    } catch (err) { 
      console.error("Vocal analysis failed:", err); 
      // Non-critical, don't show error to user
    } finally {
      setIsAnalyzingVocals(false);
    }
  };

  const analyzeSingleTrack = async (file, setAnalysis) => {
    const formData = new FormData(); formData.append('file', file);
    try { toast.loading("Analyzing track...", { id: 'analysis' }); const response = await axios.post(`${API}/analyze/single`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }); setAnalysis(response.data); toast.success(`${response.data.bpm} BPM • ${response.data.beat_count} beats`, { id: 'analysis' }); }
    catch (err) { toast.error(err.response?.data?.detail || "Analysis failed", { id: 'analysis' }); }
  };

  const handleAnalyze = async () => {
    if (!file1 || !file2) { toast.error("Please upload both tracks"); return; }
    setIsAnalyzing(true);
    const formData = new FormData(); formData.append('file1', file1); formData.append('file2', file2);
    try { const response = await axios.post(`${API}/analyze/compare`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }); setResults(response.data); toast.success(response.data.status === 'green' ? "These tracks are mixable!" : "Tracks have different rhythms", { icon: <Sparkles size={16} /> }); }
    catch (err) { toast.error(err.response?.data?.detail || "Analysis failed"); }
    finally { setIsAnalyzing(false); }
  };

  const handleCrossfadePreview = () => {
    if (!audio1Ref.current || !audio2Ref.current) return;
    const vol1 = (100 - crossfadeValue) / 100, vol2 = crossfadeValue / 100;
    audio1Ref.current.volume = vol1; audio2Ref.current.volume = vol2;
    audio1Ref.current.play(); audio2Ref.current.play();
    setIsPlaying1(true); setIsPlaying2(true);
    toast.success(`Playing: Track 1 at ${Math.round(vol1 * 100)}%, Track 2 at ${Math.round(vol2 * 100)}%`);
  };

  const handleAutoMatch = () => {
    if (!analysis1 || !analysis2) return;
    const targetBpm = (analysis1.bpm + analysis2.bpm) / 2;
    setBpm1Adjustment(Math.max(0.8, Math.min(1.2, targetBpm / analysis1.bpm)));
    setBpm2Adjustment(Math.max(0.8, Math.min(1.2, targetBpm / analysis2.bpm)));
    toast.success(`BPM matched to ${targetBpm.toFixed(1)}!`, { icon: <Bot size={16} /> });
  };

  // CLEAN SWITCH Preview - 6s Track1 → 3s crossfade → 6s Track2 with Auto-Mute
  const handlePreview15s = () => {
    if (!audio1Ref.current || !audio2Ref.current || !analysis1 || !analysis2) return;
    
    setIsPreviewing(true);
    
    // Mix points (where Track 1 ENDS and Track 2 BEGINS)
    const mixPoint1 = (rotation1 / 360) * analysis1.duration;
    const mixPoint2 = (rotation2 / 360) * analysis2.duration;
    
    // Track 1: Start 6s before mix point (ends AT mix point)
    const startTime1 = Math.max(0, mixPoint1 - 6);
    // Track 2: Start AT mix point
    const startTime2 = mixPoint2;
    
    // Set playback rates
    audio1Ref.current.playbackRate = bpm1Adjustment;
    audio2Ref.current.playbackRate = bpm2Adjustment;
    
    // Seek to start positions
    audio1Ref.current.currentTime = startTime1;
    audio2Ref.current.currentTime = startTime2;
    
    // Start with Track 1 at full volume, Track 2 muted
    audio1Ref.current.volume = 1;
    audio2Ref.current.volume = 0;
    
    // Start Track 1 only
    audio1Ref.current.play();
    setIsPlaying1(true);
    
    const previewMsg = autoMuteEnabled && vocalData2?.first_vocal_timestamp 
      ? "Preview with Auto-Mute: Track 1 ducks when Track 2 vocals hit" 
      : "Preview: Track 1 (6s) → Crossfade (3s) → Track 2 (6s)";
    toast.success(previewMsg, { icon: <Play size={16} />, duration: 3000 });
    
    let startTimestamp = Date.now();
    let autoMuteTriggered = false;
    
    // Calculate when Track 2 vocals start relative to the preview timeline
    // Track 2 starts playing at 6s into the preview, so vocals start at 6 + (first_vocal - startTime2)
    const track2VocalOffset = vocalData2?.first_vocal_timestamp 
      ? Math.max(0, vocalData2.first_vocal_timestamp - startTime2) 
      : null;
    
    // CLEAN SWITCH: 6s Track1 → 3s crossfade → 6s Track2 with AUTO-MUTE
    fadeIntervalRef.current = setInterval(() => {
      const elapsed = (Date.now() - startTimestamp) / 1000;
      const track2PlayTime = elapsed - 6; // How long Track 2 has been playing
      
      // AUTO-MUTE: When Track 2 vocals are detected, duck Track 1 early
      if (autoMuteEnabled && track2VocalOffset !== null && !autoMuteTriggered && 
          track2PlayTime > 0 && track2PlayTime >= track2VocalOffset) {
        autoMuteTriggered = true;
        // Quick duck of Track 1 when vocals hit
        toast("🎤 Auto-mute: Vocals detected!", { duration: 1500 });
      }
      
      if (elapsed < 6) {
        // Phase 1: Track 1 plays alone (0-6s)
        audio1Ref.current.volume = 1;
        audio2Ref.current.volume = 0;
      } else if (elapsed < 9) {
        // Phase 2: Crossfade (6-9s) - Track 1 fades OUT, Track 2 fades IN
        let fadeProgress = (elapsed - 6) / 3; // 0 to 1 over 3 seconds
        
        // AUTO-MUTE: If vocals detected, accelerate the fade-out of Track 1
        if (autoMuteEnabled && autoMuteTriggered) {
          fadeProgress = Math.min(1, fadeProgress * 1.5); // 1.5x faster fade
        }
        
        audio1Ref.current.volume = Math.max(0, 1 - fadeProgress); // 1 → 0
        audio2Ref.current.volume = Math.min(1, fadeProgress); // 0 → 1
        
        // Start Track 2 at beginning of crossfade
        if (elapsed < 6.1 && !isPlaying2) {
          audio2Ref.current.play();
          setIsPlaying2(true);
        }
      } else if (elapsed < 15) {
        // Phase 3: Track 2 plays alone (9-15s)
        audio1Ref.current.volume = 0;
        audio2Ref.current.volume = 1;
        
        // Stop Track 1 completely
        if (audio1Ref.current.volume === 0 && isPlaying1) {
          audio1Ref.current.pause();
          setIsPlaying1(false);
        }
      } else {
        // Done
        stopPreview();
      }
    }, 50);
    
    // Auto-stop after 15 seconds
    previewTimeoutRef.current = setTimeout(() => {
      stopPreview();
    }, 15500);
  };

  const stopPreview = () => {
    if (previewTimeoutRef.current) clearTimeout(previewTimeoutRef.current);
    if (fadeIntervalRef.current) clearInterval(fadeIntervalRef.current);
    audio1Ref.current?.pause();
    audio2Ref.current?.pause();
    audio1Ref.current.volume = 1;
    audio2Ref.current.volume = 1;
    setIsPlaying1(false);
    setIsPlaying2(false);
    setIsPreviewing(false);
  };

  const handleExport = async (formatType = "standard") => {
    if (!file1 || !file2 || !analysis1 || !analysis2) { 
      toast.error("Please upload and analyze both tracks first"); 
      return; 
    }
    
    const isSocial = formatType === "social";
    isSocial ? setIsExportingSocial(true) : setIsExporting(true);
    toast.loading(isSocial ? "Creating clean 15s switch..." : "Creating your medley...", { id: 'export' });

    // Calculate exact parameters matching preview logic
    // mixPoint1 = END marker (where Track 1 section ENDS)
    // mixPoint2 = START marker (where Track 2 section BEGINS)
    const mixPoint1 = (rotation1 / 360) * analysis1.duration;
    const mixPoint2 = (rotation2 / 360) * analysis2.duration;
    
    // DEBUG: Log export parameters
    console.log("=== EXPORT PARAMETERS ===");
    console.log(`rotation1: ${rotation1}°, rotation2: ${rotation2}°`);
    console.log(`analysis1.duration: ${analysis1.duration}s, analysis2.duration: ${analysis2.duration}s`);
    console.log(`mixPoint1 (Track1 END): ${mixPoint1.toFixed(3)}s`);
    console.log(`mixPoint2 (Track2 START): ${mixPoint2.toFixed(3)}s`);
    console.log(`BPM adjustments: ${bpm1Adjustment}, ${bpm2Adjustment}`);
    console.log(`Track1 will extract from: ${Math.max(0, mixPoint1 - 9 * bpm1Adjustment).toFixed(3)}s to ${mixPoint1.toFixed(3)}s`);

    const formData = new FormData();
    formData.append('file1', file1);
    formData.append('file2', file2);
    formData.append('track1_start', String(mixPoint1));
    formData.append('track2_start', String(mixPoint2));
    formData.append('crossfade_duration', isSocial ? '3.0' : '6.0');
    formData.append('output_duration', isSocial ? '15.0' : '30.0');
    formData.append('track1_speed', String(bpm1Adjustment));
    formData.append('track2_speed', String(bpm2Adjustment));
    formData.append('format_type', formatType);

    try {
      // Use fetch instead of axios for more reliable blob handling
      const response = await fetch(`${API}/export/medley`, {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        // Try to parse error message
        const contentType = response.headers.get('content-type');
        if (contentType && contentType.includes('application/json')) {
          const errorData = await response.json();
          throw new Error(errorData.detail || `Export failed: ${response.status}`);
        }
        throw new Error(`Export failed: ${response.status}`);
      }

      // Get the blob
      const blob = await response.blob();
      
      if (blob.size === 0) {
        throw new Error("Export returned empty file");
      }

      // Create download link
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = isSocial ? `medley_social_${Date.now()}.mp3` : `medley_mix_${Date.now()}.mp3`;
      
      // Trigger download
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      
      // Cleanup
      setTimeout(() => window.URL.revokeObjectURL(url), 100);
      
      toast.success(isSocial ? "Clean 15s switch ready! 🎵" : "Medley exported!", { 
        id: 'export', 
        icon: <Download size={16} /> 
      });
      
    } catch (err) {
      console.error("Export error:", err);
      const errorMessage = err.message || "Export failed. Please try again.";
      toast.error(errorMessage, { id: 'export', duration: 5000 });
    } finally {
      isSocial ? setIsExportingSocial(false) : setIsExporting(false);
    }
  };

  // Save recipe to database
  const handleSaveRecipe = async ({ name, creator }) => {
    if (!analysis1 || !analysis2) return;
    try {
      const recipeData = {
        name,
        track1_name: file1?.name || 'Track 1',
        track2_name: file2?.name || 'Track 2',
        track1_bpm: analysis1.bpm,
        track2_bpm: analysis2.bpm,
        sync_score: localSyncScore || 0,
        track1_sync_point: (rotation1 / 360) * analysis1.duration,
        track2_sync_point: (rotation2 / 360) * analysis2.duration,
        bpm1_adjustment: bpm1Adjustment,
        bpm2_adjustment: bpm2Adjustment,
        creator
      };
      await axios.post(`${API}/recipes`, recipeData);
      toast.success("Recipe saved to community! 🎉", { icon: <Save size={16} /> });
      const response = await axios.get(`${API}/recipes`);
      setRecipes(response.data);
    } catch (err) { toast.error("Failed to save recipe"); }
  };

  const handleLikeRecipe = async (recipeId) => {
    try {
      await axios.post(`${API}/recipes/${recipeId}/like`);
      setRecipes(prev => prev.map(r => r.id === recipeId ? { ...r, likes: r.likes + 1 } : r));
    } catch (err) { console.error("Failed to like recipe"); }
  };

  const hasAnalysis = analysis1 && analysis2;

  return (
    <div className="app-container">
      <div className="noise-overlay" />
      <header className="header"><h1 className="gradient-text">Medley</h1><p>Clean Switch — Track 1 ends, Track 2 begins</p></header>

      <section className="mixer-section" data-testid="mixer-section">
        <VinylDisc label="Track 1" file={file1} onFileSelect={handleFile1Select} trackNumber={1} analysis={analysis1} rotation={rotation1} onRotationChange={handleRotation1Change} onSnapComplete={handleSnapComplete} isPlaying={isPlaying1} onPlayToggle={togglePlay1} currentTime={currentTime1} duration={analysis1?.duration || 0} bpmAdjustment={bpm1Adjustment} otherRotation={rotation2} otherDuration={analysis2?.duration} otherAnalysis={analysis2} isLoggedIn={!!user} onRequireLogin={requireLogin} />
        <SyncBridge isAligned={isAligned} syncScore={localSyncScore} isActive={hasAnalysis} showPerfectSync={showPerfectSync} />
        <VinylDisc label="Track 2" file={file2} onFileSelect={handleFile2Select} trackNumber={2} analysis={analysis2} rotation={rotation2} onRotationChange={handleRotation2Change} onSnapComplete={handleSnapComplete} isPlaying={isPlaying2} onPlayToggle={togglePlay2} currentTime={currentTime2} duration={analysis2?.duration || 0} bpmAdjustment={bpm2Adjustment} otherRotation={rotation1} otherDuration={analysis1?.duration} otherAnalysis={analysis1} isLoggedIn={!!user} onRequireLogin={requireLogin} />
      </section>

      {hasAnalysis && (
        <>
          <div className="action-buttons">
            <button className={`analyze-button ${isAnalyzing ? 'loading' : ''}`} onClick={handleAnalyze} disabled={isAnalyzing} data-testid="analyze-button">
              {isAnalyzing ? <><Loader2 className="spinner" size={20} />Analyzing...</> : <><Bot size={20} className="ai-icon" /><Sparkles size={16} className="ai-sparkle" />Full Auto</>}
            </button>
            
            <button className={`preview-15s-button ${isPreviewing ? 'active' : ''}`} onClick={isPreviewing ? stopPreview : handlePreview15s} data-testid="preview-15s-button">
              {isPreviewing ? <><Pause size={18} />Stop</> : <><Play size={18} />Preview 15s</>}
            </button>
            
            <button className={`export-button ${isExporting ? 'loading' : ''}`} onClick={() => handleExport("standard")} disabled={isExporting} data-testid="export-button">
              {isExporting ? <><Loader2 className="spinner" size={20} />...</> : <><Download size={20} />Export</>}
            </button>
            
            <button className={`social-button ${isExportingSocial ? 'loading' : ''}`} onClick={() => handleExport("social")} disabled={isExportingSocial} data-testid="social-export-button">
              {isExportingSocial ? <><Loader2 className="spinner" size={18} />...</> : <><Share2 size={18} />TikTok/IG</>}
            </button>
            
            <button className="save-recipe-button" onClick={() => setShowSaveModal(true)} data-testid="save-recipe-button">
              <Save size={18} />Save
            </button>
          </div>

          <AdvancedControls isOpen={showAdvanced} onToggle={() => setShowAdvanced(!showAdvanced)} crossfadeValue={crossfadeValue} onCrossfadeChange={setCrossfadeValue} onPreview={handleCrossfadePreview} analysis1={analysis1} analysis2={analysis2} bpm1Adjustment={bpm1Adjustment} bpm2Adjustment={bpm2Adjustment} onBpm1Change={setBpm1Adjustment} onBpm2Change={setBpm2Adjustment} onAutoMatch={handleAutoMatch} autoMuteEnabled={autoMuteEnabled} onAutoMuteChange={setAutoMuteEnabled} vocalData={vocalData2} isAnalyzingVocals={isAnalyzingVocals} />
        </>
      )}

      <ResultsPanel results={results} />
      
      {recipes.length > 0 && <SavedRecipes recipes={recipes} onLike={handleLikeRecipe} />}
      
      <SaveRecipeModal isOpen={showSaveModal} onClose={() => setShowSaveModal(false)} onSave={handleSaveRecipe} analysis1={analysis1} analysis2={analysis2} syncScore={localSyncScore} file1={file1} file2={file2} />

      <Toaster theme="dark" position="bottom-right" toastOptions={{ style: { background: 'var(--obsidian)', border: '1px solid var(--border-color)', color: 'var(--text-primary)' } }} />
    </div>
  );
};

// Auth Callback Component - Handles OAuth redirect
const AuthCallback = () => {
  const navigate = useNavigate();
  const hasProcessed = useRef(false);
  
  useEffect(() => {
    // Prevent double processing in StrictMode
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
        
        // Store user in localStorage for quick access
        localStorage.setItem('medley_user', JSON.stringify(response.data.user));
        
        // Show Italian privacy message
        toast.success("La tua privacy è importante, i tuoi dati sono al sicuro sotto il tuo profilo", { 
          duration: 5000,
          icon: <User size={16} />
        });
        
        // Navigate to home with user data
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
      <Loader2 className="spinner" size={48} />
      <p>Signing you in...</p>
    </div>
  );
};

// Login Button Component
const LoginButton = ({ user, onLogin, onLogout }) => {
  const handleLogin = () => {
    // REMINDER: DO NOT HARDCODE THE URL, OR ADD ANY FALLBACKS OR REDIRECT URLS, THIS BREAKS THE AUTH
    const redirectUrl = window.location.origin + '/';
    window.location.href = `https://auth.emergentagent.com/?redirect=${encodeURIComponent(redirectUrl)}`;
  };
  
  if (user) {
    return (
      <div className="user-menu" data-testid="user-menu">
        <img src={user.picture || 'https://via.placeholder.com/40'} alt={user.name} className="user-avatar" />
        <span className="user-name">{user.name}</span>
        <button className="logout-button" onClick={onLogout} data-testid="logout-button">
          <LogOut size={16} />
        </button>
      </div>
    );
  }
  
  return (
    <button className="login-button" onClick={handleLogin} data-testid="login-button">
      <LogIn size={18} />
      <span>Continue with Google</span>
    </button>
  );
};

// App Router - Detects session_id synchronously to prevent race conditions
const AppRouter = () => {
  const location = useLocation();
  const [user, setUser] = useState(() => {
    const stored = localStorage.getItem('medley_user');
    return stored ? JSON.parse(stored) : null;
  });
  
  // Check if we're in auth callback mode
  const isAuthCallback = location.hash?.includes('session_id=');
  
  // Check existing session on mount (only when not in auth callback)
  useEffect(() => {
    if (isAuthCallback) return; // Skip session check during auth callback
    
    const checkSession = async () => {
      try {
        const response = await axios.get(`${API}/auth/me`, { withCredentials: true });
        setUser(response.data);
        localStorage.setItem('medley_user', JSON.stringify(response.data));
      } catch (err) {
        // Not authenticated - clear any stale data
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
    toast.success("Logged out successfully");
  };
  
  // Render auth callback if session_id is in URL
  if (isAuthCallback) {
    return <AuthCallback />;
  }
  
  return (
    <>
      <header className="app-header" data-testid="app-header">
        <LoginButton user={user} onLogout={handleLogout} />
      </header>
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
