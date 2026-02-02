import { useState, useRef, useCallback, useEffect } from "react";
import axios from "axios";
import { Sparkles, LogIn, Wand2, Download, Play, SkipBack } from "lucide-react";
import { Toaster, toast } from "sonner";

import CompactVinyl from "./CompactVinyl";
import TrackInfoPanel from "./TrackInfoPanel";
import HorizontalWaveform from "./HorizontalWaveform";
import SyncBridge from "./SyncBridge";
import ControlBar from "./ControlBar";
import AddTrackPlaceholder from "./AddTrackPlaceholder";
import MyMixesSection from "./MyMixesSection";
import UserMixesSection from "./UserMixesSection";
import VolumeMeter from "./VolumeMeter";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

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
  const [gain1, setGain1] = useState(1.0);
  const [gain2, setGain2] = useState(1.0);
  const [recipes, setRecipes] = useState([]);
  const [audioUrl1, setAudioUrl1] = useState(null);
  const [audioUrl2, setAudioUrl2] = useState(null);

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

  // Initialize audio elements with error handling
  useEffect(() => {
    audio1Ref.current = new Audio();
    audio2Ref.current = new Audio();
    
    // Error handlers to prevent crashes
    const handleError1 = (e) => {
      console.error('Audio 1 error:', e);
      setIsPlaying1(false);
    };
    const handleError2 = (e) => {
      console.error('Audio 2 error:', e);
      setIsPlaying2(false);
    };
    
    audio1Ref.current.addEventListener('error', handleError1);
    audio2Ref.current.addEventListener('error', handleError2);
    
    return () => {
      audio1Ref.current?.removeEventListener('error', handleError1);
      audio2Ref.current?.removeEventListener('error', handleError2);
      audio1Ref.current?.pause();
      audio2Ref.current?.pause();
      if (previewTimeoutRef.current) clearTimeout(previewTimeoutRef.current);
      if (fadeIntervalRef.current) clearInterval(fadeIntervalRef.current);
      // Revoke blob URLs to prevent memory leaks
      if (audioUrl1) URL.revokeObjectURL(audioUrl1);
      if (audioUrl2) URL.revokeObjectURL(audioUrl2);
    };
  }, []);

  // Update audio sources with proper URL management
  useEffect(() => {
    if (file1 && audio1Ref.current) {
      // Revoke old URL if exists
      if (audioUrl1) URL.revokeObjectURL(audioUrl1);
      const newUrl = URL.createObjectURL(file1);
      setAudioUrl1(newUrl);
      audio1Ref.current.src = newUrl;
      audio1Ref.current.load();
    }
  }, [file1]);

  useEffect(() => {
    if (file2 && audio2Ref.current) {
      // Revoke old URL if exists
      if (audioUrl2) URL.revokeObjectURL(audioUrl2);
      const newUrl = URL.createObjectURL(file2);
      setAudioUrl2(newUrl);
      audio2Ref.current.src = newUrl;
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
      audio1Ref.current.pause();
      setIsPlaying1(false);
    } else {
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
      audio2Ref.current.pause();
      setIsPlaying2(false);
    } else {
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

  // Stop preview and clean up properly
  const stopPreview = useCallback(() => {
    // Clear all timers first
    if (fadeIntervalRef.current) {
      clearInterval(fadeIntervalRef.current);
      fadeIntervalRef.current = null;
    }
    if (previewTimeoutRef.current) {
      clearTimeout(previewTimeoutRef.current);
      previewTimeoutRef.current = null;
    }
    
    // Stop audio playback
    if (audio1Ref.current) {
      audio1Ref.current.pause();
      audio1Ref.current.volume = 1;
    }
    if (audio2Ref.current) {
      audio2Ref.current.pause();
      audio2Ref.current.volume = 1;
    }
    
    setIsPlaying1(false);
    setIsPlaying2(false);
    setIsPreviewing(false);
  }, []);

  // Preview 15s handler with proper cleanup
  const handlePreview15s = useCallback(() => {
    if (!audio1Ref.current || !audio2Ref.current || !analysis1 || !analysis2) return;

    // Clean up any existing preview first
    stopPreview();
    
    // Small delay to ensure cleanup is complete
    setTimeout(() => {
      setIsPreviewing(true);

      const mixPoint1 = (rotation1 / 360) * analysis1.duration;
      const mixPoint2 = (rotation2 / 360) * analysis2.duration;
      const startTime1 = Math.max(0, mixPoint1 - 6);
      const startTime2 = mixPoint2;

      audio1Ref.current.playbackRate = bpm1Adjustment;
      audio2Ref.current.playbackRate = bpm2Adjustment;
      audio1Ref.current.currentTime = startTime1;
      audio2Ref.current.currentTime = startTime2;
      
      const maxVol1 = gain1;
      const maxVol2 = gain2;
      
      audio1Ref.current.volume = maxVol1;
      audio2Ref.current.volume = 0;

      audio1Ref.current.play().catch(console.error);
      setIsPlaying1(true);

      toast.success("Preview: Track 1 (6s) → Crossfade (3s) → Track 2 (6s)", { icon: <Play size={16} />, duration: 3000 });

      const startTimestamp = Date.now();
      let track2Started = false;

      fadeIntervalRef.current = setInterval(() => {
        const elapsed = (Date.now() - startTimestamp) / 1000;

        if (elapsed < 6) {
          if (audio1Ref.current) audio1Ref.current.volume = maxVol1;
          if (audio2Ref.current) audio2Ref.current.volume = 0;
        } else if (elapsed < 9) {
          const fadeProgress = (elapsed - 6) / 3;
          if (audio1Ref.current) audio1Ref.current.volume = Math.max(0, maxVol1 * (1 - fadeProgress));
          if (audio2Ref.current) audio2Ref.current.volume = Math.min(maxVol2, maxVol2 * fadeProgress);

          if (!track2Started && audio2Ref.current) {
            audio2Ref.current.play().catch(console.error);
            setIsPlaying2(true);
            track2Started = true;
          }
        } else if (elapsed < 15) {
          if (audio1Ref.current) audio1Ref.current.volume = 0;
          if (audio2Ref.current) audio2Ref.current.volume = maxVol2;
        } else {
          stopPreview();
        }
      }, 50);

      previewTimeoutRef.current = setTimeout(() => stopPreview(), 15500);
    }, 50);
  }, [analysis1, analysis2, rotation1, rotation2, bpm1Adjustment, bpm2Adjustment, gain1, gain2, stopPreview]);

  // Magic Mix - Auto BPM sync + Gain normalization (bulletproof version)
  const handleMagicMix = useCallback(() => {
    try {
      // Validate inputs with clear error messages
      if (!analysis1 || !analysis2) {
        toast.error("Please upload both tracks first");
        return;
      }
      
      // Show processing state
      toast.loading("Applying Magic Mix...", { id: 'magic-mix' });

      // Safely get BPM values with multiple fallbacks
      let bpm1 = 120;
      let bpm2 = 120;
      
      try {
        bpm1 = analysis1.bpm ? Number(analysis1.bpm) : 120;
        if (!isFinite(bpm1) || bpm1 <= 0) bpm1 = 120;
      } catch { bpm1 = 120; }
      
      try {
        bpm2 = analysis2.bpm ? Number(analysis2.bpm) : 120;
        if (!isFinite(bpm2) || bpm2 <= 0) bpm2 = 120;
      } catch { bpm2 = 120; }
      
      // Calculate optimal target BPM (weighted toward higher BPM to minimize stretch)
      const targetBpm = Math.max(bpm1, bpm2) * 0.9 + Math.min(bpm1, bpm2) * 0.1;
      
      // Apply BPM adjustments (clamped to ±20%)
      const newBpm1 = Math.max(0.8, Math.min(1.2, targetBpm / bpm1));
      const newBpm2 = Math.max(0.8, Math.min(1.2, targetBpm / bpm2));
      setBpm1Adjustment(newBpm1);
      setBpm2Adjustment(newBpm2);
      
      // Safely apply playback rates
      try {
        if (audio1Ref.current && typeof audio1Ref.current.playbackRate !== 'undefined') {
          audio1Ref.current.playbackRate = newBpm1;
        }
      } catch (e) { console.warn('Could not set playback rate for track 1:', e); }
      
      try {
        if (audio2Ref.current && typeof audio2Ref.current.playbackRate !== 'undefined') {
          audio2Ref.current.playbackRate = newBpm2;
        }
      } catch (e) { console.warn('Could not set playback rate for track 2:', e); }
      
      // Gain normalization using RMS dB
      let rms1 = -20;
      let rms2 = -20;
      
      try {
        rms1 = analysis1.rms_db ? Number(analysis1.rms_db) : -20;
        if (!isFinite(rms1)) rms1 = -20;
      } catch { rms1 = -20; }
      
      try {
        rms2 = analysis2.rms_db ? Number(analysis2.rms_db) : -20;
        if (!isFinite(rms2)) rms2 = -20;
      } catch { rms2 = -20; }
      
      const targetRms = (rms1 + rms2) / 2;
      
      let clampedGain1 = 1;
      let clampedGain2 = 1;
      
      try {
        const gainAdjust1 = Math.pow(10, (targetRms - rms1) / 20);
        clampedGain1 = Math.max(0.5, Math.min(2.0, isFinite(gainAdjust1) ? gainAdjust1 : 1));
      } catch { clampedGain1 = 1; }
      
      try {
        const gainAdjust2 = Math.pow(10, (targetRms - rms2) / 20);
        clampedGain2 = Math.max(0.5, Math.min(2.0, isFinite(gainAdjust2) ? gainAdjust2 : 1));
      } catch { clampedGain2 = 1; }
      
      setGain1(clampedGain1);
      setGain2(clampedGain2);
      
      // Safely apply volumes
      try {
        if (audio1Ref.current && typeof audio1Ref.current.volume !== 'undefined') {
          audio1Ref.current.volume = Math.min(1, clampedGain1);
        }
      } catch (e) { console.warn('Could not set volume for track 1:', e); }
      
      try {
        if (audio2Ref.current && typeof audio2Ref.current.volume !== 'undefined') {
          audio2Ref.current.volume = Math.min(1, clampedGain2);
        }
      } catch (e) { console.warn('Could not set volume for track 2:', e); }
      
      // Build description safely
      const rmsDiff = Math.abs(rms1 - rms2);
      let description = `BPM: ${Math.round(bpm1)} & ${Math.round(bpm2)} → ${Math.round(targetBpm)}`;
      if (rmsDiff > 3) {
        description += ` | Volume balanced`;
      }
        
      toast.success(`Magic Mix applied!`, { 
        id: 'magic-mix',
        icon: <Wand2 size={16} />,
        description: description,
        duration: 4000
      });
    } catch (error) {
      console.error("Magic Mix error:", error);
      toast.error("Could not apply Magic Mix. Please try again.", { id: 'magic-mix' });
    }
  }, [analysis1, analysis2]);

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
    formData.append('track1_gain', String(gain1));
    formData.append('track2_gain', String(gain2));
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
      toast.error(err.message || "Export failed. Please try again.", { id: 'export' });
    } finally {
      setIsExporting(false);
    }
  };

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

      {/* Sync Bridge with Volume Meter */}
      <div className="sync-area">
        <SyncBridge syncScore={localSyncScore} isAligned={isAligned} />
        {(analysis1 || analysis2) && (
          <VolumeMeter 
            audio1Ref={audio1Ref}
            audio2Ref={audio2Ref}
            isPlaying1={isPlaying1}
            isPlaying2={isPlaying2}
            gain1={gain1}
            gain2={gain2}
          />
        )}
      </div>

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

      {/* User's Saved Mixes (logged-in users) */}
      <UserMixesSection 
        user={user}
        analysis1={analysis1}
        analysis2={analysis2}
        rotation1={rotation1}
        rotation2={rotation2}
        bpm1Adjustment={bpm1Adjustment}
        bpm2Adjustment={bpm2Adjustment}
        localSyncScore={localSyncScore}
        file1={file1}
        file2={file2}
      />

      {/* Community Mixes Section */}
      <MyMixesSection recipes={recipes} onLike={handleLikeRecipe} />

      {/* Toast Container */}
      <Toaster theme="dark" position="top-center" toastOptions={{ 
        style: { background: 'var(--obsidian)', border: '1px solid rgba(255,255,255,0.1)', color: 'var(--text-primary)' } 
      }} />
    </div>
  );
};

export default Home;
