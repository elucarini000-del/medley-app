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
import useWebAudioEngine from "../hooks/useWebAudioEngine";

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
  const [audioReady1, setAudioReady1] = useState(false);
  const [audioReady2, setAudioReady2] = useState(false);
  
  // 🎵 DEMUCS STEMS STATE
  const [stems1, setStems1] = useState(null);  // { vocals, drums, bass, other } URLs
  const [stems2, setStems2] = useState(null);
  const [isSeparating1, setIsSeparating1] = useState(false);
  const [isSeparating2, setIsSeparating2] = useState(false);
  const [magicMixUrl, setMagicMixUrl] = useState(null);
  const [isMagicMixMode, setIsMagicMixMode] = useState(false);
  
  // Loop Markers State (0-1 position)
  const [inMarker1, setInMarker1] = useState(0.1);   // Track 1 IN marker
  const [outMarker1, setOutMarker1] = useState(0.8); // Track 1 OUT marker (end of T1 section)
  const [inMarker2, setInMarker2] = useState(0.1);   // Track 2 IN marker (start of T2 section)
  const [outMarker2, setOutMarker2] = useState(0.9); // Track 2 OUT marker
  const [showMarkers, setShowMarkers] = useState(true);
  const [selectedPreset, setSelectedPreset] = useState(null); // 'tiktok' | 'reels' | 'stories' | null
  const crossfadeDuration = 3; // Fixed 3 second crossfade

  // Social Effects State
  const [effectPowerStop, setEffectPowerStop] = useState(false);  // Vinyl brake at T1 end
  const [effectBeatDrop, setEffectBeatDrop] = useState(false);    // Bass boost at T2 start
  const [effectHighPass, setEffectHighPass] = useState(false);    // Radio effect during transition

  // Social Presets Configuration
  const presets = {
    tiktok: { duration: 15, label: 'TikTok', icon: '📱' },
    reels: { duration: 30, label: 'Reels', icon: '🎬' },
    stories: { duration: 60, label: 'Stories', icon: '📸' }
  };

  // Apply preset - auto-adjust markers to reach target duration
  const applyPreset = useCallback((presetKey) => {
    if (!analysis1 || !analysis2) {
      toast.error("Please load both tracks first");
      return;
    }

    const targetDuration = presets[presetKey].duration;
    const t1Dur = analysis1.duration;
    const t2Dur = analysis2.duration;

    // We need: T1(out-in) + T2(out-in) - crossfade = targetDuration
    // So: T1_len + T2_len = targetDuration + crossfade
    const totalContentNeeded = targetDuration + crossfadeDuration;
    
    // Split evenly between tracks, but ensure we don't exceed track duration
    let t1Content = Math.min(totalContentNeeded / 2, t1Dur * 0.8);
    let t2Content = Math.min(totalContentNeeded / 2, t2Dur * 0.8);
    
    // If one track is shorter, give more to the other
    if (t1Content + t2Content < totalContentNeeded) {
      const deficit = totalContentNeeded - t1Content - t2Content;
      if (t1Dur * 0.9 - t1Content > deficit) {
        t1Content += deficit;
      } else if (t2Dur * 0.9 - t2Content > deficit) {
        t2Content += deficit;
      }
    }

    // Center the selection in each track
    // Track 1: end at 80% of track, work backwards
    const t1OutPos = 0.85;
    const t1InPos = Math.max(0.05, t1OutPos - (t1Content / t1Dur));
    
    // Track 2: start at 10% of track, work forwards
    const t2InPos = 0.1;
    const t2OutPos = Math.min(0.95, t2InPos + (t2Content / t2Dur));

    setInMarker1(t1InPos);
    setOutMarker1(t1OutPos);
    setInMarker2(t2InPos);
    setOutMarker2(t2OutPos);
    setSelectedPreset(presetKey);

    toast.success(`${presets[presetKey].label} preset applied (${targetDuration}s)`, { duration: 2000 });
  }, [analysis1, analysis2, crossfadeDuration]);

  // Detect manual marker changes - deselect preset
  const handleMarkerChange = useCallback((setter, value) => {
    setter(value);
    if (selectedPreset) {
      setSelectedPreset(null); // Switch to Manual Mode
    }
  }, [selectedPreset]);

  // Calculate dynamic mix duration based on markers
  const calculateMixDuration = useCallback(() => {
    if (!analysis1 || !analysis2) return 0;
    
    const t1Duration = (outMarker1 - inMarker1) * analysis1.duration;
    const t2Duration = (outMarker2 - inMarker2) * analysis2.duration;
    
    // Total = T1 duration + T2 duration - crossfade overlap
    // Because during crossfade, both tracks play simultaneously
    return Math.max(0, t1Duration + t2Duration - crossfadeDuration);
  }, [analysis1, analysis2, inMarker1, outMarker1, inMarker2, outMarker2, crossfadeDuration]);

  const mixDuration = calculateMixDuration();

  // 🎧 Web Audio Engine for high-fidelity preview
  const webAudio = useWebAudioEngine();

  // Refs
  const audio1Ref = useRef(null);
  const audio2Ref = useRef(null);
  const previewTimeoutRef = useRef(null);
  const fadeIntervalRef = useRef(null);
  const audioUrl1Ref = useRef(null);
  const audioUrl2Ref = useRef(null);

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
    const a1 = new Audio();
    const a2 = new Audio();
    
    a1.preload = 'auto';
    a2.preload = 'auto';
    
    // Set up event listeners
    a1.addEventListener('canplaythrough', () => setAudioReady1(true));
    a2.addEventListener('canplaythrough', () => setAudioReady2(true));
    a1.addEventListener('error', (e) => {
      console.error('Audio 1 error:', e);
      setAudioReady1(false);
      setIsPlaying1(false);
    });
    a2.addEventListener('error', (e) => {
      console.error('Audio 2 error:', e);
      setAudioReady2(false);
      setIsPlaying2(false);
    });
    
    audio1Ref.current = a1;
    audio2Ref.current = a2;
    
    return () => {
      a1.pause();
      a2.pause();
      a1.src = '';
      a2.src = '';
      if (audioUrl1Ref.current) URL.revokeObjectURL(audioUrl1Ref.current);
      if (audioUrl2Ref.current) URL.revokeObjectURL(audioUrl2Ref.current);
      if (previewTimeoutRef.current) clearTimeout(previewTimeoutRef.current);
      if (fadeIntervalRef.current) clearInterval(fadeIntervalRef.current);
    };
  }, []);

  // Update audio source for Track 1
  useEffect(() => {
    if (!file1 || !audio1Ref.current) return;
    
    setAudioReady1(false);
    
    // Revoke old URL
    if (audioUrl1Ref.current) {
      URL.revokeObjectURL(audioUrl1Ref.current);
    }
    
    // Create new URL
    const newUrl = URL.createObjectURL(file1);
    audioUrl1Ref.current = newUrl;
    audio1Ref.current.src = newUrl;
    audio1Ref.current.load();
  }, [file1]);

  // Update audio source for Track 2
  useEffect(() => {
    if (!file2 || !audio2Ref.current) return;
    
    setAudioReady2(false);
    
    // Revoke old URL
    if (audioUrl2Ref.current) {
      URL.revokeObjectURL(audioUrl2Ref.current);
    }
    
    // Create new URL
    const newUrl = URL.createObjectURL(file2);
    audioUrl2Ref.current = newUrl;
    audio2Ref.current.src = newUrl;
    audio2Ref.current.load();
  }, [file2]);

  // Update playback rates when BPM adjustment changes
  useEffect(() => {
    if (audio1Ref.current && audioReady1) {
      audio1Ref.current.playbackRate = bpm1Adjustment;
    }
  }, [bpm1Adjustment, audioReady1]);

  useEffect(() => {
    if (audio2Ref.current && audioReady2) {
      audio2Ref.current.playbackRate = bpm2Adjustment;
    }
  }, [bpm2Adjustment, audioReady2]);

  // Sync vinyl rotation with audio playback
  useEffect(() => {
    if (!audio1Ref.current || !analysis1 || !isPlaying1) return;
    
    const handleTimeUpdate = () => {
      if (analysis1.duration > 0) {
        const newRotation = (audio1Ref.current.currentTime / analysis1.duration) * 360;
        setRotation1(newRotation);
      }
    };
    
    audio1Ref.current.addEventListener('timeupdate', handleTimeUpdate);
    return () => audio1Ref.current?.removeEventListener('timeupdate', handleTimeUpdate);
  }, [analysis1, isPlaying1]);

  useEffect(() => {
    if (!audio2Ref.current || !analysis2 || !isPlaying2) return;
    
    const handleTimeUpdate = () => {
      if (analysis2.duration > 0) {
        const newRotation = (audio2Ref.current.currentTime / analysis2.duration) * 360;
        setRotation2(newRotation);
      }
    };
    
    audio2Ref.current.addEventListener('timeupdate', handleTimeUpdate);
    return () => audio2Ref.current?.removeEventListener('timeupdate', handleTimeUpdate);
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
    } catch (e) { /* Ignore */ }
  }, [analysis1, analysis2]);

  // Rotation handlers
  const handleRotation1Change = useCallback((newRot, isSnap = false) => {
    setRotation1(newRot);
    if (audio1Ref.current && audioReady1 && analysis1) {
      try {
        const newTime = (newRot / 360) * analysis1.duration;
        if (isFinite(newTime) && newTime >= 0 && newTime <= analysis1.duration) {
          audio1Ref.current.currentTime = newTime;
          if (!isPlaying1 && !isSnap) {
            audio1Ref.current.play().catch(() => {});
            setTimeout(() => { if (!isPlaying1 && audio1Ref.current) audio1Ref.current.pause(); }, 500);
          }
        }
      } catch (e) { /* Ignore */ }
    }
    checkAlignment(newRot, rotation2);
  }, [analysis1, audioReady1, isPlaying1, rotation2, checkAlignment]);

  const handleRotation2Change = useCallback((newRot, isSnap = false) => {
    setRotation2(newRot);
    if (audio2Ref.current && audioReady2 && analysis2) {
      try {
        const newTime = (newRot / 360) * analysis2.duration;
        if (isFinite(newTime) && newTime >= 0 && newTime <= analysis2.duration) {
          audio2Ref.current.currentTime = newTime;
          if (!isPlaying2 && !isSnap) {
            audio2Ref.current.play().catch(() => {});
            setTimeout(() => { if (!isPlaying2 && audio2Ref.current) audio2Ref.current.pause(); }, 500);
          }
        }
      } catch (e) { /* Ignore */ }
    }
    checkAlignment(rotation1, newRot);
  }, [analysis2, audioReady2, isPlaying2, rotation1, checkAlignment]);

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

  // 🎵 DEMUCS: Separate stems for a track
  const separateStems = async (file, trackNum) => {
    const trackId = `track${trackNum}_${Date.now()}`;
    const formData = new FormData();
    formData.append('file', file);
    formData.append('track_id', trackId);
    
    try {
      if (trackNum === 1) setIsSeparating1(true);
      else setIsSeparating2(true);
      
      toast.loading(`Separating stems for Track ${trackNum}...`, { 
        id: `stems-${trackNum}`,
        description: "This may take a few minutes"
      });
      
      const response = await axios.post(`${API}/stems/separate`, formData);
      
      if (response.data.success) {
        const stems = response.data.stems;
        // Convert relative URLs to full URLs
        const fullStems = {};
        for (const [key, url] of Object.entries(stems)) {
          fullStems[key] = `${process.env.REACT_APP_BACKEND_URL}${url}`;
        }
        
        if (trackNum === 1) setStems1(fullStems);
        else setStems2(fullStems);
        
        toast.success(`Track ${trackNum} stems ready!`, { 
          id: `stems-${trackNum}`,
          description: "Vocals, Drums, Bass, Other separated"
        });
        
        return fullStems;
      }
    } catch (error) {
      console.error('Stem separation failed:', error);
      toast.error(`Stem separation failed for Track ${trackNum}`, { 
        id: `stems-${trackNum}` 
      });
    } finally {
      if (trackNum === 1) setIsSeparating1(false);
      else setIsSeparating2(false);
    }
    return null;
  };

  // 🎛️ MAGIC MIX: Combine vocals+drums from T1 with instrumental from T2
  const createMagicMix = async () => {
    if (!stems1 || !stems2) {
      toast.error("Please wait for both tracks to be separated");
      return;
    }
    
    try {
      toast.loading("Creating Magic Mix...", { id: 'magic-mix' });
      
      // Get track IDs from stems URLs
      const track1Id = stems1.vocals.split('/').slice(-2, -1)[0].split('_')[0];
      const track2Id = stems2.vocals.split('/').slice(-2, -1)[0].split('_')[0];
      
      const formData = new FormData();
      formData.append('track1_id', 'track1');
      formData.append('track2_id', 'track2');
      
      const response = await axios.post(`${API}/stems/magic-mix`, formData);
      
      if (response.data.success) {
        const mixUrl = `${process.env.REACT_APP_BACKEND_URL}${response.data.mix_url}`;
        setMagicMixUrl(mixUrl);
        setIsMagicMixMode(true);
        
        toast.success("Magic Mix created!", { 
          id: 'magic-mix',
          description: "T1 Vocals + T1 Drums + T2 Instrumental"
        });
        
        return mixUrl;
      }
    } catch (error) {
      console.error('Magic Mix failed:', error);
      toast.error("Magic Mix creation failed", { id: 'magic-mix' });
    }
    return null;
  };

  // File handlers - Load into both HTML5 Audio and Web Audio Engine
  const handleFile1Select = async (file) => {
    if (!user) { requireLogin(); return; }
    setFile1(file);
    setAnalysis1(null);
    setAudioReady1(false);
    setStems1(null);  // Reset stems
    setMagicMixUrl(null);
    setIsMagicMixMode(false);
    
    // Load into Web Audio Engine for high-fidelity preview
    try {
      await webAudio.loadTrack(file, 1);
      console.log('🎧 Track 1 loaded into Web Audio Engine');
    } catch (e) {
      console.warn('Web Audio Engine load failed, using HTML5 fallback:', e);
    }
    
    await analyzeSingleTrack(file, setAnalysis1);
    
    // 🎵 Auto-start stem separation
    separateStems(file, 1);
  };

  const handleFile2Select = async (file) => {
    if (!user) { requireLogin(); return; }
    setFile2(file);
    setAnalysis2(null);
    setAudioReady2(false);
    setStems2(null);  // Reset stems
    setMagicMixUrl(null);
    setIsMagicMixMode(false);
    
    // Load into Web Audio Engine for high-fidelity preview
    try {
      await webAudio.loadTrack(file, 2);
      console.log('🎧 Track 2 loaded into Web Audio Engine');
    } catch (e) {
      console.warn('Web Audio Engine load failed, using HTML5 fallback:', e);
    }
    
    await analyzeSingleTrack(file, setAnalysis2);
    
    // 🎵 Auto-start stem separation
    separateStems(file, 2);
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
    if (!audioReady1 || !audioReady2) {
      toast.error("Please wait for tracks to load");
      return;
    }
    
    if (isPlaying1 || isPlaying2) {
      audio1Ref.current?.pause();
      audio2Ref.current?.pause();
      setIsPlaying1(false);
      setIsPlaying2(false);
    } else {
      audio1Ref.current?.play().catch(console.error);
      audio2Ref.current?.play().catch(console.error);
      setIsPlaying1(true);
      setIsPlaying2(true);
    }
  };

  // Individual Track 1 controls
  const toggleTrack1 = () => {
    if (!audio1Ref.current || !audioReady1) {
      toast.error("Track 1 not ready");
      return;
    }
    if (isPlaying1) {
      audio1Ref.current.pause();
      setIsPlaying1(false);
    } else {
      audio1Ref.current.playbackRate = bpm1Adjustment;
      audio1Ref.current.play().catch(console.error);
      setIsPlaying1(true);
    }
  };

  const restartTrack1 = () => {
    if (!audio1Ref.current || !audioReady1) return;
    setRotation1(0);
    audio1Ref.current.currentTime = 0;
    if (isPlaying1) {
      audio1Ref.current.play().catch(console.error);
    }
    toast.success("Track 1 restarted", { icon: <SkipBack size={14} />, duration: 1500 });
  };

  // Individual Track 2 controls
  const toggleTrack2 = () => {
    if (!audio2Ref.current || !audioReady2) {
      toast.error("Track 2 not ready");
      return;
    }
    if (isPlaying2) {
      audio2Ref.current.pause();
      setIsPlaying2(false);
    } else {
      audio2Ref.current.playbackRate = bpm2Adjustment;
      audio2Ref.current.play().catch(console.error);
      setIsPlaying2(true);
    }
  };

  const restartTrack2 = () => {
    if (!audio2Ref.current || !audioReady2) return;
    setRotation2(0);
    audio2Ref.current.currentTime = 0;
    if (isPlaying2) {
      audio2Ref.current.play().catch(console.error);
    }
    toast.success("Track 2 restarted", { icon: <SkipBack size={14} />, duration: 1500 });
  };

  // Stop preview and clean up
  const stopPreview = useCallback(() => {
    if (fadeIntervalRef.current) {
      clearInterval(fadeIntervalRef.current);
      fadeIntervalRef.current = null;
    }
    if (previewTimeoutRef.current) {
      clearTimeout(previewTimeoutRef.current);
      previewTimeoutRef.current = null;
    }
    
    if (audio1Ref.current) {
      audio1Ref.current.pause();
      audio1Ref.current.volume = 1;
      audio1Ref.current.playbackRate = 1.0; // Reset to original speed
    }
    if (audio2Ref.current) {
      audio2Ref.current.pause();
      audio2Ref.current.volume = 1;
      audio2Ref.current.playbackRate = 1.0; // Reset to original speed
    }
    
    setIsPlaying1(false);
    setIsPlaying2(false);
    setIsPreviewing(false);
  }, []);

  // Clear track handlers - FIXED: proper cleanup without crash
  // Positioned AFTER stopPreview to avoid initialization error
  const handleFile1Clear = useCallback(() => {
    // Stop any ongoing preview first
    stopPreview();
    
    // Clear from Web Audio Engine
    webAudio.clearTrack(1);
    
    // Revoke object URL to free memory
    if (audio1Ref.current?.src) {
      URL.revokeObjectURL(audio1Ref.current.src);
    }
    
    // Reset audio element safely
    if (audio1Ref.current) {
      try {
        audio1Ref.current.pause();
        audio1Ref.current.currentTime = 0;
        audio1Ref.current.src = '';
        audio1Ref.current.load(); // Reset the element
      } catch (e) {
        console.warn('Audio cleanup warning:', e);
      }
    }
    
    // Reset all state
    setFile1(null);
    setAnalysis1(null);
    setAudioReady1(false);
    setRotation1(0);
    setIsPlaying1(false);
    setBpm1Adjustment(1.0);
    setGain1(1.0);
    
    // Reset markers to defaults
    setInMarker1(0.1);
    setOutMarker1(0.8);
    
    console.log('🗑️ Track 1 cleared successfully');
  }, [stopPreview, webAudio]);

  const handleFile2Clear = useCallback(() => {
    // Stop any ongoing preview first
    stopPreview();
    
    // Clear from Web Audio Engine
    webAudio.clearTrack(2);
    
    // Revoke object URL to free memory
    if (audio2Ref.current?.src) {
      URL.revokeObjectURL(audio2Ref.current.src);
    }
    
    // Reset audio element safely
    if (audio2Ref.current) {
      try {
        audio2Ref.current.pause();
        audio2Ref.current.currentTime = 0;
        audio2Ref.current.src = '';
        audio2Ref.current.load(); // Reset the element
      } catch (e) {
        console.warn('Audio cleanup warning:', e);
      }
    }
    
    // Reset all state
    setFile2(null);
    setAnalysis2(null);
    setAudioReady2(false);
    setRotation2(0);
    setIsPlaying2(false);
    setBpm2Adjustment(1.0);
    setGain2(1.0);
    
    // Reset markers to defaults
    setInMarker2(0.1);
    setOutMarker2(0.9);
    
    console.log('🗑️ Track 2 cleared successfully');
  }, [stopPreview, webAudio]);

  /**
   * Dynamic Speed Ramp Preview - WITH SOCIAL EFFECTS
   * - Power Stop: Vinyl brake effect in the last 0.8s before crossfade
   * - Beat Drop: Simulated bass boost at T2 start (visual indicator)
   * - High-Pass: Volume reduction for "radio effect" feeling
   * - Plays Track 1 from IN to OUT marker
   * - During crossfade: gradually ramps BPM to match
   * - STOPS EXACTLY at Track 2 OUT marker (Blue marker)
   */
  const handlePreview15s = useCallback(() => {
    if (!audio1Ref.current || !audio2Ref.current) {
      toast.error("Audio players not initialized");
      return;
    }
    
    if (!audioReady1 || !audioReady2) {
      toast.error("Please wait for both tracks to load completely");
      return;
    }
    
    if (!analysis1 || !analysis2) {
      toast.error("Please upload and analyze both tracks first");
      return;
    }

    if (!audio1Ref.current.src || audio1Ref.current.src === '') {
      toast.error("Track 1 audio source is missing");
      return;
    }
    
    if (!audio2Ref.current.src || audio2Ref.current.src === '') {
      toast.error("Track 2 audio source is missing");
      return;
    }

    stopPreview();
    setIsPreviewing(true);
    
    try {
      // Calculate marker positions in seconds
      const t1InTime = inMarker1 * analysis1.duration;
      const t1OutTime = outMarker1 * analysis1.duration;
      const t2InTime = inMarker2 * analysis2.duration;
      const t2OutTime = outMarker2 * analysis2.duration;
      
      // Duration calculations - RESPECT EXACT MARKERS
      const t1Duration = t1OutTime - t1InTime;
      const t2Duration = t2OutTime - t2InTime;
      
      // BPM values
      const bpm1 = Number(analysis1.bpm) || 120;
      const bpm2 = Number(analysis2.bpm) || 120;
      const targetBpm = (bpm1 + bpm2) / 2;
      
      // Speed ratios for BPM sync
      const t1SyncSpeed = targetBpm / bpm1;
      const t2SyncSpeed = targetBpm / bpm2;
      
      // Set initial positions
      audio1Ref.current.currentTime = t1InTime;
      audio2Ref.current.currentTime = t2InTime;
      
      // Start at ORIGINAL speed (1.0)
      audio1Ref.current.playbackRate = 1.0;
      audio2Ref.current.playbackRate = 1.0;
      
      const maxVol1 = Math.min(1, gain1);
      const maxVol2 = Math.min(1, gain2);
      
      audio1Ref.current.volume = maxVol1;
      audio2Ref.current.volume = 0;

      // Calculate timing phases
      const powerStopDuration = effectPowerStop ? 0.8 : 0; // Vinyl brake duration
      const preCrossfadeDuration = Math.max(0, t1Duration - crossfadeDuration - powerStopDuration);
      const totalDuration = t1Duration + t2Duration - crossfadeDuration;

      // Build effects string for toast
      const activeEffects = [];
      if (effectPowerStop) activeEffects.push('⚡Power Stop');
      if (effectBeatDrop) activeEffects.push('💥Beat Drop');
      if (effectHighPass) activeEffects.push('🔊High-Pass');
      const effectsStr = activeEffects.length > 0 ? ` [${activeEffects.join(', ')}]` : '';

      // Start Track 1
      audio1Ref.current.play()
        .then(() => {
          setIsPlaying1(true);
          toast.success(`Preview: ${totalDuration.toFixed(1)}s${effectsStr}`, { 
            icon: <Play size={16} />, 
            duration: 4000 
          });
        })
        .catch((err) => {
          console.error("Failed to play Track 1:", err);
          toast.error("Failed to start preview");
          stopPreview();
          return;
        });

      const startTimestamp = Date.now();
      let track2Started = false;
      let powerStopStarted = false;

      fadeIntervalRef.current = setInterval(() => {
        try {
          const elapsed = (Date.now() - startTimestamp) / 1000;

          // Phase 1: Track 1 at ORIGINAL speed (before power stop / crossfade)
          if (elapsed < preCrossfadeDuration) {
            audio1Ref.current.playbackRate = 1.0;
            audio1Ref.current.volume = maxVol1;
            audio2Ref.current.volume = 0;
          }
          // Phase 1.5: POWER STOP - Vinyl Brake Effect (rapid deceleration)
          else if (effectPowerStop && elapsed < preCrossfadeDuration + powerStopDuration) {
            const brakeProgress = (elapsed - preCrossfadeDuration) / powerStopDuration;
            
            // Exponential slowdown: 1.0 → 0.1 (pitch drops dramatically)
            // Using exponential curve for more realistic vinyl brake
            const brakeSpeed = Math.max(0.1, 1.0 - (brakeProgress * brakeProgress * 0.9));
            audio1Ref.current.playbackRate = brakeSpeed;
            
            // Volume dips during brake, reaching 0 at end
            audio1Ref.current.volume = maxVol1 * Math.max(0, 1 - brakeProgress);
            
            if (!powerStopStarted) {
              powerStopStarted = true;
              console.log('⚡ Power Stop activated - vinyl brake starting');
            }
            
            // 🛑 HARD CUT: At 100% brake progress, kill Track 1 IMMEDIATELY
            if (brakeProgress >= 0.99) {
              audio1Ref.current.volume = 0;
              audio1Ref.current.pause();
              audio1Ref.current.playbackRate = 1.0;
              setIsPlaying1(false);
              console.log('🛑 HARD CUT executed - Track 1 killed at brake end');
            }
          }
          // Phase 2: CROSSFADE (or direct T2 if Power Stop was used)
          else if (elapsed < preCrossfadeDuration + powerStopDuration + crossfadeDuration) {
            const fadeStart = preCrossfadeDuration + powerStopDuration;
            const fadeProgress = (elapsed - fadeStart) / crossfadeDuration;
            
            // Track 1: After power stop, resume and ramp to sync speed
            // Start from brake speed (0.3) and ramp up to sync, then fade out
            let t1Speed;
            
            // If Power Stop was used, Track 1 is already DEAD - skip T1 processing
            if (effectPowerStop) {
              // Track 1 is killed, ensure it stays silent
              audio1Ref.current.volume = 0;
              t1Speed = 1.0; // Doesn't matter, not playing
            } else {
              // 🎵 FIDELITY FIX: Keep original speed during preview
              // BPM sync is applied in EXPORT only, not preview
              // This prevents pitch/speed artifacts in browser playback
              t1Speed = 1.0; // Original speed for high fidelity
              audio1Ref.current.playbackRate = 1.0;
              
              // 🛑 HARD CUT: Apply aggressive fade-out during crossfade
              // T1 volume drops to 0 by end of crossfade
              const fadeOutCurve = Math.pow(1 - fadeProgress, 2); // Quadratic for smoother cut
              audio1Ref.current.volume = Math.max(0, maxVol1 * fadeOutCurve);
              
              // Kill T1 completely at 95% through crossfade
              if (fadeProgress >= 0.95) {
                audio1Ref.current.volume = 0;
                audio1Ref.current.pause();
                setIsPlaying1(false);
                console.log('🛑 HARD CUT - Track 1 killed at crossfade end');
              }
            }
            
            // Track 2: Keep original speed for high fidelity
            // BPM sync is applied in EXPORT only
            audio2Ref.current.playbackRate = 1.0;
            
            // High-Pass Effect: Start T2 quieter, ramp up over 2 seconds
            let t2Vol = maxVol2 * fadeProgress;
            if (effectHighPass && fadeProgress < 0.66) {
              // First 2s of 3s crossfade: reduced volume for "thin" effect
              t2Vol *= 0.6 + (fadeProgress / 0.66) * 0.4;
            }
            audio2Ref.current.volume = Math.min(maxVol2, t2Vol);

            // Start Track 2 at beginning of crossfade
            if (!track2Started) {
              audio2Ref.current.currentTime = t2InTime;
              audio2Ref.current.play()
                .then(() => {
                  setIsPlaying2(true);
                  if (effectBeatDrop) {
                    console.log('💥 Beat Drop - T2 entering with bass boost');
                  }
                })
                .catch(console.error);
              track2Started = true;
            }
          }
          // Phase 3: Track 2 at ORIGINAL speed until OUT marker
          else if (elapsed < totalDuration) {
            // 🛑 ENSURE Track 1 stays DEAD (hard cut protection)
            audio1Ref.current.volume = 0;
            if (effectPowerStop && isPlaying1) {
              audio1Ref.current.pause();
              setIsPlaying1(false);
            }
            
            audio2Ref.current.volume = maxVol2;
            audio2Ref.current.playbackRate = 1.0;
            
            // Check if Track 2 reached its OUT marker - HARD STOP
            if (audio2Ref.current.currentTime >= t2OutTime) {
              stopPreview();
            }
          }
          // End - EXACTLY at calculated duration
          else {
            stopPreview();
          }
        } catch (err) {
          console.error("Preview interval error:", err);
          stopPreview();
        }
      }, 50);

      previewTimeoutRef.current = setTimeout(() => stopPreview(), (totalDuration + 0.5) * 1000);
      
    } catch (err) {
      console.error("Preview error:", err);
      toast.error("Preview failed");
      stopPreview();
    }
  }, [analysis1, analysis2, audioReady1, audioReady2, stopPreview, inMarker1, outMarker1, inMarker2, outMarker2, crossfadeDuration, gain1, gain2, effectPowerStop, effectBeatDrop, effectHighPass]);

  // Magic Mix - syncs BPM and balances volume, then starts preview
  const handleMagicMix = useCallback(() => {
    if (!analysis1 || !analysis2) {
      toast.error("Please upload both tracks first");
      return;
    }
    
    if (!audioReady1 || !audioReady2) {
      toast.error("Please wait for both tracks to load");
      return;
    }

    toast.loading("Applying Magic Mix...", { id: 'magic-mix' });

    try {
      // Get BPM values
      const bpm1 = Number(analysis1.bpm) || 120;
      const bpm2 = Number(analysis2.bpm) || 120;
      
      // Calculate target BPM
      const targetBpm = Math.max(bpm1, bpm2) * 0.9 + Math.min(bpm1, bpm2) * 0.1;
      
      // Apply BPM adjustments
      const newBpm1 = Math.max(0.8, Math.min(1.2, targetBpm / bpm1));
      const newBpm2 = Math.max(0.8, Math.min(1.2, targetBpm / bpm2));
      setBpm1Adjustment(newBpm1);
      setBpm2Adjustment(newBpm2);
      
      // Gain normalization
      const rms1 = Number(analysis1.rms_db) || -20;
      const rms2 = Number(analysis2.rms_db) || -20;
      const targetRms = (rms1 + rms2) / 2;
      
      const gainAdjust1 = Math.pow(10, (targetRms - rms1) / 20);
      const gainAdjust2 = Math.pow(10, (targetRms - rms2) / 20);
      
      const newGain1 = Math.max(0.5, Math.min(1.5, isFinite(gainAdjust1) ? gainAdjust1 : 1));
      const newGain2 = Math.max(0.5, Math.min(1.5, isFinite(gainAdjust2) ? gainAdjust2 : 1));
      setGain1(newGain1);
      setGain2(newGain2);
      
      // Show success and auto-start preview
      const description = `BPM: ${Math.round(bpm1)} & ${Math.round(bpm2)} → ${Math.round(targetBpm)}`;
      
      toast.success("Magic Mix applied! Starting preview...", { 
        id: 'magic-mix',
        icon: <Wand2 size={16} />,
        description: description,
        duration: 3000
      });
      
      // Auto-start preview after a short delay
      setTimeout(() => {
        handlePreview15s();
      }, 500);
      
    } catch (error) {
      console.error("Magic Mix error:", error);
      toast.error("Could not apply Magic Mix", { id: 'magic-mix' });
    }
  }, [analysis1, analysis2, audioReady1, audioReady2, handlePreview15s]);

  // Export handler - uses marker positions for FLEXIBLE DURATION export
  const handleExport = async () => {
    if (!file1 || !file2 || !analysis1 || !analysis2) {
      toast.error("Please upload and analyze both tracks first");
      return;
    }

    setIsExporting(true);
    
    // Calculate marker times in seconds
    const t1InTime = inMarker1 * analysis1.duration;
    const t1OutTime = outMarker1 * analysis1.duration;
    const t2InTime = inMarker2 * analysis2.duration;
    const t2OutTime = outMarker2 * analysis2.duration;
    
    // Calculate total duration from markers
    const t1Duration = t1OutTime - t1InTime;
    const t2Duration = t2OutTime - t2InTime;
    const totalDuration = t1Duration + t2Duration - crossfadeDuration;

    // Build effects string for toast
    const activeEffects = [];
    if (effectPowerStop) activeEffects.push('⚡');
    if (effectBeatDrop) activeEffects.push('💥');
    if (effectHighPass) activeEffects.push('🔊');
    const effectsStr = activeEffects.length > 0 ? ` [${activeEffects.join('')}]` : '';

    toast.loading(`Creating ${totalDuration.toFixed(1)}s mix${effectsStr}...`, { id: 'export' });

    // BPM values for dynamic speed ramp
    const bpm1 = analysis1.bpm || 120;
    const bpm2 = analysis2.bpm || 120;
    const targetBpm = (bpm1 + bpm2) / 2;

    const formData = new FormData();
    formData.append('file1', file1);
    formData.append('file2', file2);
    // Pass marker positions
    formData.append('track1_in', String(t1InTime));
    formData.append('track1_out', String(t1OutTime));
    formData.append('track2_in', String(t2InTime));
    formData.append('track2_out', String(t2OutTime));
    formData.append('crossfade_duration', String(crossfadeDuration));
    // Pass BPM values for dynamic speed calculation on backend
    formData.append('track1_bpm', String(bpm1));
    formData.append('track2_bpm', String(bpm2));
    formData.append('target_bpm', String(targetBpm));
    formData.append('track1_gain', String(gain1));
    formData.append('track2_gain', String(gain2));
    formData.append('use_dynamic_ramp', 'true');
    formData.append('flexible_duration', 'true');
    // Pass social effects
    formData.append('effect_power_stop', String(effectPowerStop));
    formData.append('effect_beat_drop', String(effectBeatDrop));
    formData.append('effect_high_pass', String(effectHighPass));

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
      link.download = `medley_mix_${Math.round(totalDuration)}s_${Date.now()}.mp3`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => window.URL.revokeObjectURL(url), 100);

      toast.success(`${totalDuration.toFixed(1)}s mix exported!`, { id: 'export', icon: <Download size={16} /> });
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

  const canMix = audioReady1 && audioReady2 && !!analysis1 && !!analysis2;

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
            onFileClear={handleFile1Clear}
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
          isActive={audioReady1}
          color="purple"
          inMarker={inMarker1}
          outMarker={outMarker1}
          onInMarkerChange={(v) => handleMarkerChange(setInMarker1, v)}
          onOutMarkerChange={(v) => handleMarkerChange(setOutMarker1, v)}
          showMarkers={showMarkers && !!analysis1}
        />
        {file1 && !audioReady1 && (
          <div className="loading-indicator">Loading audio...</div>
        )}
      </section>

      {/* Sync Bridge with Duration Counter, Presets & Effects */}
      <div className="sync-area" data-testid="sync-area">
        {/* Left: Volume Meter */}
        {(audioReady1 || audioReady2) && (
          <VolumeMeter 
            audio1Ref={audio1Ref}
            audio2Ref={audio2Ref}
            isPlaying1={isPlaying1}
            isPlaying2={isPlaying2}
            gain1={gain1}
            gain2={gain2}
          />
        )}
        
        {/* Center: Sync + Duration + Presets */}
        <div className="sync-center">
          <SyncBridge syncScore={localSyncScore} isAligned={isAligned} />
          
          {/* 🎵 STEMS STATUS INDICATOR */}
          {(file1 || file2) && (
            <div className="stems-status" data-testid="stems-status">
              <div className={`stem-indicator ${stems1 ? 'ready' : isSeparating1 ? 'loading' : ''}`}>
                T1 {stems1 ? '✓' : isSeparating1 ? '⏳' : '○'}
              </div>
              <div className={`stem-indicator ${stems2 ? 'ready' : isSeparating2 ? 'loading' : ''}`}>
                T2 {stems2 ? '✓' : isSeparating2 ? '⏳' : '○'}
              </div>
            </div>
          )}
          
          {/* 🎛️ MAGIC MIX DEMUCS BUTTON */}
          {stems1 && stems2 && (
            <button
              className={`magic-mix-btn ${isMagicMixMode ? 'active' : ''}`}
              onClick={createMagicMix}
              data-testid="magic-mix-demucs"
              title="Create Magic Mix: T1 Vocals + T1 Drums + T2 Instrumental"
            >
              <Wand2 size={16} />
              <span>Magic Mix</span>
            </button>
          )}
          
          {/* Duration Counter - Always visible when markers active */}
          {showMarkers && analysis1 && analysis2 && (
            <div className="mix-duration-counter" data-testid="mix-duration-counter">
              <div className="duration-value">{mixDuration.toFixed(1)}s</div>
              <div className="duration-label">
                {selectedPreset ? presets[selectedPreset].label : 'Manual'}
              </div>
            </div>
          )}
          
          {/* Social Presets */}
          {analysis1 && analysis2 && (
            <div className="social-presets" data-testid="social-presets">
              <button 
                className={`preset-btn ${selectedPreset === 'tiktok' ? 'active' : ''}`}
                onClick={() => applyPreset('tiktok')}
                data-testid="preset-tiktok"
              >
                <span className="preset-icon">📱</span>
                <span className="preset-label">15s</span>
              </button>
              <button 
                className={`preset-btn ${selectedPreset === 'reels' ? 'active' : ''}`}
                onClick={() => applyPreset('reels')}
                data-testid="preset-reels"
              >
                <span className="preset-icon">🎬</span>
                <span className="preset-label">30s</span>
              </button>
              <button 
                className={`preset-btn ${selectedPreset === 'stories' ? 'active' : ''}`}
                onClick={() => applyPreset('stories')}
                data-testid="preset-stories"
              >
                <span className="preset-icon">📸</span>
                <span className="preset-label">60s</span>
              </button>
            </div>
          )}
        </div>

        {/* Right: Social Effects (Now Active!) */}
        <div className="effects-panel" data-testid="effects-panel">
          <button 
            className={`effect-btn ${effectPowerStop ? 'active' : ''}`}
            onClick={() => setEffectPowerStop(!effectPowerStop)}
            title="Power Stop - Vinyl brake effect"
            data-testid="effect-power-stop"
          >
            <span className="effect-icon">⚡</span>
          </button>
          <button 
            className={`effect-btn ${effectBeatDrop ? 'active' : ''}`}
            onClick={() => setEffectBeatDrop(!effectBeatDrop)}
            title="Beat Drop - Bass boost at T2 start"
            data-testid="effect-beat-drop"
          >
            <span className="effect-icon">💥</span>
          </button>
          <button 
            className={`effect-btn ${effectHighPass ? 'active' : ''}`}
            onClick={() => setEffectHighPass(!effectHighPass)}
            title="High-Pass - Radio effect during transition"
            data-testid="effect-high-pass"
          >
            <span className="effect-icon">🔊</span>
          </button>
        </div>
      </div>

      {/* Track 2 Deck */}
      <section className="deck deck-2" data-testid="deck-2">
        <div className="deck-content">
          <CompactVinyl
            file={file2}
            onFileSelect={handleFile2Select}
            onFileClear={handleFile2Clear}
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
          isActive={audioReady2}
          color="green"
          inMarker={inMarker2}
          outMarker={outMarker2}
          onInMarkerChange={(v) => handleMarkerChange(setInMarker2, v)}
          onOutMarkerChange={(v) => handleMarkerChange(setOutMarker2, v)}
          showMarkers={showMarkers && !!analysis2}
        />
        {file2 && !audioReady2 && (
          <div className="loading-indicator">Loading audio...</div>
        )}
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
        showMarkers={showMarkers}
        onToggleMarkers={() => setShowMarkers(!showMarkers)}
      />

      {/* Add Track Placeholder */}
      <AddTrackPlaceholder />

      {/* User's Saved Mixes */}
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

      {/* Community Mixes */}
      <MyMixesSection recipes={recipes} onLike={handleLikeRecipe} />

      {/* Toast Container */}
      <Toaster theme="dark" position="top-center" toastOptions={{ 
        style: { background: 'var(--obsidian)', border: '1px solid rgba(255,255,255,0.1)', color: 'var(--text-primary)' } 
      }} />
    </div>
  );
};

export default Home;
