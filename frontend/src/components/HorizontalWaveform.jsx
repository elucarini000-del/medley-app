import { useRef, useState, useEffect, useMemo, useCallback } from "react";

/**
 * Professional Neon Waveform Component
 * High-density mirrored waveform with solid neon glow
 * Inspired by wavesurfer.js rendering approach
 */
const HorizontalWaveform = ({ beats, duration, rotation, onSeek, trackNumber, isActive, color = "purple" }) => {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [isDragging, setIsDragging] = useState(false);

  // Color configurations
  const colors = useMemo(() => {
    if (color === 'purple') {
      return {
        primary: '#7000FF',
        secondary: '#A855F7',
        glow: 'rgba(112, 0, 255, 0.8)',
        dim: 'rgba(112, 0, 255, 0.25)',
        dimGlow: 'rgba(112, 0, 255, 0.1)'
      };
    }
    return {
      primary: '#39FF14',
      secondary: '#22D3EE',
      glow: 'rgba(57, 255, 20, 0.8)',
      dim: 'rgba(57, 255, 20, 0.25)',
      dimGlow: 'rgba(57, 255, 20, 0.1)'
    };
  }, [color]);

  // Generate high-density waveform data (like real audio peaks)
  const waveformPeaks = useMemo(() => {
    const numPeaks = 256; // High density for smooth appearance
    const peaks = [];
    
    // Create realistic waveform pattern
    for (let i = 0; i < numPeaks; i++) {
      const x = i / numPeaks;
      
      // Multiple frequency components for realistic audio look
      const bass = Math.sin(x * Math.PI * 4) * 0.3;
      const mid = Math.sin(x * Math.PI * 12 + 1.2) * 0.25;
      const high = Math.sin(x * Math.PI * 28 + 0.7) * 0.15;
      const transient = Math.pow(Math.sin(x * Math.PI * 8), 4) * 0.2;
      
      // Random variation for natural look
      const noise = (Math.random() - 0.5) * 0.15;
      
      // Beat emphasis if beats data available
      let beatBoost = 0;
      if (beats && beats.length > 0 && duration > 0) {
        const currentTime = x * duration;
        const nearBeat = beats.some(b => Math.abs(b - currentTime) < (duration / numPeaks) * 2);
        if (nearBeat) beatBoost = 0.15;
      }
      
      // Combine all components
      const amplitude = Math.abs(0.35 + bass + mid + high + transient + noise + beatBoost);
      peaks.push(Math.min(1, Math.max(0.1, amplitude)));
    }
    
    return peaks;
  }, [beats, duration]);

  // Current playback position (0-1)
  const progress = useMemo(() => {
    return duration > 0 ? (rotation / 360) : 0;
  }, [rotation, duration]);

  // Handle resize
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateDimensions = () => {
      const rect = container.getBoundingClientRect();
      setDimensions({ width: rect.width, height: rect.height });
    };

    updateDimensions();
    const resizeObserver = new ResizeObserver(updateDimensions);
    resizeObserver.observe(container);
    
    return () => resizeObserver.disconnect();
  }, []);

  // Draw waveform
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || dimensions.width === 0) return;

    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const width = dimensions.width;
    const height = dimensions.height;

    // Set canvas size with DPR for crisp rendering
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    // Clear
    ctx.clearRect(0, 0, width, height);

    const centerY = height / 2;
    const maxAmplitude = height * 0.42; // Leave some padding
    const barWidth = width / waveformPeaks.length;
    const playedIndex = Math.floor(progress * waveformPeaks.length);

    // Draw center line (subtle)
    ctx.beginPath();
    ctx.moveTo(0, centerY);
    ctx.lineTo(width, centerY);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Draw each bar as mirrored peak
    waveformPeaks.forEach((peak, i) => {
      const x = i * barWidth;
      const amplitude = peak * maxAmplitude;
      const isPlayed = i <= playedIndex;

      // Create gradient for each bar
      const gradient = ctx.createLinearGradient(x, centerY - amplitude, x, centerY + amplitude);
      
      if (isPlayed) {
        // Played section - bright solid color with glow
        gradient.addColorStop(0, colors.secondary);
        gradient.addColorStop(0.3, colors.primary);
        gradient.addColorStop(0.5, colors.primary);
        gradient.addColorStop(0.7, colors.primary);
        gradient.addColorStop(1, colors.secondary);
        
        // Add glow effect
        ctx.shadowColor = colors.glow;
        ctx.shadowBlur = 8;
      } else {
        // Unplayed section - dimmed
        gradient.addColorStop(0, colors.dim);
        gradient.addColorStop(0.5, colors.dim);
        gradient.addColorStop(1, colors.dim);
        
        ctx.shadowColor = colors.dimGlow;
        ctx.shadowBlur = 2;
      }

      ctx.fillStyle = gradient;

      // Draw mirrored bar (top and bottom from center)
      const barActualWidth = Math.max(2, barWidth - 0.5);
      
      // Top bar
      ctx.fillRect(x, centerY - amplitude, barActualWidth, amplitude);
      // Bottom bar (mirrored)
      ctx.fillRect(x, centerY, barActualWidth, amplitude);
    });

    // Reset shadow
    ctx.shadowBlur = 0;

    // Draw playhead
    if (progress > 0 && progress < 1) {
      const playheadX = progress * width;
      
      // Playhead glow
      ctx.shadowColor = 'rgba(255, 255, 255, 0.9)';
      ctx.shadowBlur = 12;
      
      ctx.beginPath();
      ctx.moveTo(playheadX, 2);
      ctx.lineTo(playheadX, height - 2);
      ctx.strokeStyle = 'white';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      
      ctx.shadowBlur = 0;
    }

  }, [waveformPeaks, progress, dimensions, colors]);

  // Touch/Mouse handlers
  const handleInteraction = useCallback((e) => {
    if (!isActive || !containerRef.current) return;
    e.preventDefault();
    
    const rect = containerRef.current.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const percent = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const newRotation = percent * 360;
    onSeek?.(newRotation);
  }, [isActive, onSeek]);

  const handleStart = useCallback((e) => {
    setIsDragging(true);
    handleInteraction(e);
  }, [handleInteraction]);

  const handleMove = useCallback((e) => {
    if (!isDragging) return;
    handleInteraction(e);
  }, [isDragging, handleInteraction]);

  const handleEnd = useCallback(() => {
    setIsDragging(false);
  }, []);

  // Global event listeners for drag
  useEffect(() => {
    if (!isDragging) return;
    
    const onMove = (e) => handleMove(e);
    const onEnd = () => handleEnd();
    
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onEnd);
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', onEnd);
    
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onEnd);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
    };
  }, [isDragging, handleMove, handleEnd]);

  // Time display
  const currentTime = duration > 0 ? (rotation / 360) * duration : 0;
  const timeDisplay = `${Math.floor(currentTime / 60)}:${String(Math.floor(currentTime % 60)).padStart(2, '0')}`;

  return (
    <div 
      ref={containerRef}
      className={`pro-waveform ${color} ${isActive ? 'active' : ''}`}
      data-testid={`waveform-${trackNumber}`}
      onMouseDown={handleStart}
      onTouchStart={handleStart}
    >
      <canvas ref={canvasRef} className="waveform-canvas" />
      <div className="waveform-time">{timeDisplay}</div>
    </div>
  );
};

export default HorizontalWaveform;
