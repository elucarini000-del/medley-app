import { useRef, useState, useEffect, useMemo, useCallback } from "react";

/**
 * Ocean Wave Waveform with Loop Markers
 * - Smooth Bezier curves with neon glow
 * - In/Out draggable markers with smart snap to beats
 */
const HorizontalWaveform = ({ 
  beats, 
  duration, 
  rotation, 
  onSeek, 
  trackNumber, 
  isActive, 
  color = "purple",
  // Loop marker props
  inMarker,      // 0-1 position of IN marker
  outMarker,     // 0-1 position of OUT marker  
  onInMarkerChange,
  onOutMarkerChange,
  showMarkers = false
}) => {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [draggingMarker, setDraggingMarker] = useState(null); // 'in', 'out', or null

  // Color configurations
  const colors = useMemo(() => {
    if (color === 'purple') {
      return {
        stroke: '#A855F7',
        fill: 'rgba(112, 0, 255, 0.3)',
        fillPlayed: 'rgba(168, 85, 247, 0.5)',
        glow: '#7000FF',
        playedStroke: '#D8B4FE',
        markerIn: '#FF6B6B',
        markerOut: '#4ECDC4',
        loopRegion: 'rgba(168, 85, 247, 0.15)'
      };
    }
    return {
      stroke: '#22D3EE',
      fill: 'rgba(57, 255, 20, 0.3)',
      fillPlayed: 'rgba(34, 211, 238, 0.5)',
      glow: '#39FF14',
      playedStroke: '#86EFAC',
      markerIn: '#FF6B6B',
      markerOut: '#4ECDC4',
      loopRegion: 'rgba(57, 255, 20, 0.15)'
    };
  }, [color]);

  // Smart snap to nearest beat
  const snapToNearestBeat = useCallback((position) => {
    if (!beats || beats.length === 0 || !duration) return position;
    
    const time = position * duration;
    let nearestBeat = beats[0];
    let minDiff = Math.abs(time - nearestBeat);
    
    for (const beat of beats) {
      const diff = Math.abs(time - beat);
      if (diff < minDiff) {
        minDiff = diff;
        nearestBeat = beat;
      }
    }
    
    // Only snap if within 0.1 seconds of a beat
    if (minDiff < 0.15) {
      return nearestBeat / duration;
    }
    return position;
  }, [beats, duration]);

  // Generate smooth waveform points
  const waveformPoints = useMemo(() => {
    const numPoints = 128;
    const points = [];
    
    for (let i = 0; i < numPoints; i++) {
      const x = i / (numPoints - 1);
      
      const wave1 = Math.sin(x * Math.PI * 6) * 0.35;
      const wave2 = Math.sin(x * Math.PI * 14 + 0.8) * 0.2;
      const wave3 = Math.sin(x * Math.PI * 3 + 1.5) * 0.15;
      const wave4 = Math.sin(x * Math.PI * 22 + 2.1) * 0.1;
      const noise = (Math.random() - 0.5) * 0.08;
      
      let beatBoost = 0;
      if (beats && beats.length > 0 && duration > 0) {
        const currentTime = x * duration;
        const nearBeat = beats.some(b => Math.abs(b - currentTime) < (duration / numPoints) * 1.5);
        if (nearBeat) beatBoost = 0.12;
      }
      
      const amplitude = 0.4 + wave1 + wave2 + wave3 + wave4 + noise + beatBoost;
      points.push({ x, y: Math.max(0.15, Math.min(0.95, amplitude)) });
    }
    
    return points;
  }, [beats, duration]);

  const progress = useMemo(() => duration > 0 ? (rotation / 360) : 0, [rotation, duration]);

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

  // Draw waveform with markers
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || dimensions.width === 0) return;

    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const width = dimensions.width;
    const height = dimensions.height;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const centerY = height / 2;
    const maxAmplitude = height * 0.4;
    const playheadX = progress * width;

    // Draw loop region highlight if markers are set
    if (showMarkers && inMarker !== undefined && outMarker !== undefined) {
      const inX = inMarker * width;
      const outX = outMarker * width;
      
      ctx.fillStyle = colors.loopRegion;
      ctx.fillRect(inX, 0, outX - inX, height);
    }

    // Draw center line
    ctx.beginPath();
    ctx.moveTo(0, centerY);
    ctx.lineTo(width, centerY);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Helper function to draw smooth wave
    const drawSmoothWave = (points, startX, endX, isTop, strokeColor, fillColor, glowColor, intensity) => {
      if (points.length < 2) return;

      ctx.save();
      ctx.beginPath();
      ctx.rect(startX, 0, endX - startX, height);
      ctx.clip();

      ctx.beginPath();
      ctx.moveTo(startX, centerY);

      const filteredPoints = points.filter(p => {
        const px = p.x * width;
        return px >= startX && px <= endX;
      });

      if (filteredPoints.length > 0) {
        const firstPoint = filteredPoints[0];
        const firstX = firstPoint.x * width;
        const firstY = isTop 
          ? centerY - firstPoint.y * maxAmplitude 
          : centerY + firstPoint.y * maxAmplitude;
        ctx.lineTo(firstX, firstY);

        for (let i = 1; i < filteredPoints.length; i++) {
          const prev = filteredPoints[i - 1];
          const curr = filteredPoints[i];
          
          const prevX = prev.x * width;
          const currX = curr.x * width;
          const prevY = isTop 
            ? centerY - prev.y * maxAmplitude 
            : centerY + prev.y * maxAmplitude;
          const currY = isTop 
            ? centerY - curr.y * maxAmplitude 
            : centerY + curr.y * maxAmplitude;
          
          const cpX = (prevX + currX) / 2;
          const cpY = (prevY + currY) / 2;
          
          ctx.quadraticCurveTo(prevX, prevY, cpX, cpY);
        }

        const lastPoint = filteredPoints[filteredPoints.length - 1];
        const lastX = lastPoint.x * width;
        const lastY = isTop 
          ? centerY - lastPoint.y * maxAmplitude 
          : centerY + lastPoint.y * maxAmplitude;
        ctx.lineTo(lastX, lastY);
      }

      ctx.lineTo(endX, centerY);
      ctx.lineTo(startX, centerY);
      ctx.closePath();

      const gradient = ctx.createLinearGradient(0, isTop ? 0 : centerY, 0, isTop ? centerY : height);
      gradient.addColorStop(0, fillColor);
      gradient.addColorStop(1, 'transparent');
      ctx.fillStyle = gradient;
      ctx.fill();

      // Draw stroke
      ctx.beginPath();
      if (filteredPoints.length > 0) {
        const firstPoint = filteredPoints[0];
        ctx.moveTo(firstPoint.x * width, isTop 
          ? centerY - firstPoint.y * maxAmplitude 
          : centerY + firstPoint.y * maxAmplitude);

        for (let i = 1; i < filteredPoints.length; i++) {
          const prev = filteredPoints[i - 1];
          const curr = filteredPoints[i];
          
          const prevX = prev.x * width;
          const currX = curr.x * width;
          const prevY = isTop 
            ? centerY - prev.y * maxAmplitude 
            : centerY + prev.y * maxAmplitude;
          const currY = isTop 
            ? centerY - curr.y * maxAmplitude 
            : centerY + curr.y * maxAmplitude;
          
          const cpX = (prevX + currX) / 2;
          const cpY = (prevY + currY) / 2;
          
          ctx.quadraticCurveTo(prevX, prevY, cpX, cpY);
        }

        const lastPoint = filteredPoints[filteredPoints.length - 1];
        ctx.lineTo(lastPoint.x * width, isTop 
          ? centerY - lastPoint.y * maxAmplitude 
          : centerY + lastPoint.y * maxAmplitude);
      }

      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2;
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = intensity;
      ctx.stroke();

      ctx.restore();
    };

    // Draw unplayed section (dimmed)
    if (playheadX < width) {
      const dimStroke = color === 'purple' ? 'rgba(168, 85, 247, 0.4)' : 'rgba(34, 211, 238, 0.4)';
      const dimFill = color === 'purple' ? 'rgba(112, 0, 255, 0.1)' : 'rgba(57, 255, 20, 0.1)';
      const dimGlow = color === 'purple' ? 'rgba(112, 0, 255, 0.3)' : 'rgba(57, 255, 20, 0.3)';
      
      drawSmoothWave(waveformPoints, playheadX, width, true, dimStroke, dimFill, dimGlow, 4);
      drawSmoothWave(waveformPoints, playheadX, width, false, dimStroke, dimFill, dimGlow, 4);
    }

    // Draw played section (bright)
    if (playheadX > 0) {
      drawSmoothWave(waveformPoints, 0, playheadX, true, colors.playedStroke, colors.fillPlayed, colors.glow, 15);
      drawSmoothWave(waveformPoints, 0, playheadX, false, colors.playedStroke, colors.fillPlayed, colors.glow, 15);
    }

    // Draw IN marker
    if (showMarkers && inMarker !== undefined) {
      const inX = inMarker * width;
      
      // Marker line
      ctx.beginPath();
      ctx.moveTo(inX, 0);
      ctx.lineTo(inX, height);
      ctx.strokeStyle = colors.markerIn;
      ctx.lineWidth = 3;
      ctx.shadowColor = colors.markerIn;
      ctx.shadowBlur = 8;
      ctx.stroke();
      ctx.shadowBlur = 0;
      
      // Marker handle (triangle pointing right)
      ctx.beginPath();
      ctx.moveTo(inX, 8);
      ctx.lineTo(inX + 12, 16);
      ctx.lineTo(inX, 24);
      ctx.closePath();
      ctx.fillStyle = colors.markerIn;
      ctx.fill();
      
      // Label
      ctx.font = 'bold 10px JetBrains Mono';
      ctx.fillStyle = colors.markerIn;
      ctx.fillText('IN', inX + 4, height - 6);
    }

    // Draw OUT marker
    if (showMarkers && outMarker !== undefined) {
      const outX = outMarker * width;
      
      // Marker line
      ctx.beginPath();
      ctx.moveTo(outX, 0);
      ctx.lineTo(outX, height);
      ctx.strokeStyle = colors.markerOut;
      ctx.lineWidth = 3;
      ctx.shadowColor = colors.markerOut;
      ctx.shadowBlur = 8;
      ctx.stroke();
      ctx.shadowBlur = 0;
      
      // Marker handle (triangle pointing left)
      ctx.beginPath();
      ctx.moveTo(outX, 8);
      ctx.lineTo(outX - 12, 16);
      ctx.lineTo(outX, 24);
      ctx.closePath();
      ctx.fillStyle = colors.markerOut;
      ctx.fill();
      
      // Label
      ctx.font = 'bold 10px JetBrains Mono';
      ctx.fillStyle = colors.markerOut;
      ctx.textAlign = 'right';
      ctx.fillText('OUT', outX - 4, height - 6);
      ctx.textAlign = 'left';
    }

    // Draw playhead
    if (progress > 0 && progress < 1) {
      ctx.beginPath();
      ctx.moveTo(playheadX, 4);
      ctx.lineTo(playheadX, height - 4);
      ctx.strokeStyle = 'white';
      ctx.lineWidth = 2.5;
      ctx.shadowColor = 'white';
      ctx.shadowBlur = 15;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

  }, [waveformPoints, progress, dimensions, colors, color, showMarkers, inMarker, outMarker]);

  // Check if click is near a marker
  const getClickedMarker = (clickX) => {
    if (!showMarkers) return null;
    
    const width = dimensions.width;
    const threshold = 15; // pixels
    
    if (inMarker !== undefined) {
      const inX = inMarker * width;
      if (Math.abs(clickX - inX) < threshold) return 'in';
    }
    
    if (outMarker !== undefined) {
      const outX = outMarker * width;
      if (Math.abs(clickX - outX) < threshold) return 'out';
    }
    
    return null;
  };

  // Handle interaction
  const handleInteraction = useCallback((e, isStart = false) => {
    if (!containerRef.current) return;
    e.preventDefault();
    
    const rect = containerRef.current.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clickX = clientX - rect.left;
    const percent = Math.max(0, Math.min(1, clickX / rect.width));
    
    if (isStart) {
      // Check if clicking on a marker
      const marker = getClickedMarker(clickX);
      if (marker) {
        setDraggingMarker(marker);
        return;
      }
      setIsDragging(true);
    }
    
    if (draggingMarker === 'in' && onInMarkerChange) {
      const snapped = snapToNearestBeat(percent);
      // Ensure IN marker stays before OUT marker
      const maxPos = outMarker !== undefined ? outMarker - 0.02 : 1;
      onInMarkerChange(Math.min(snapped, maxPos));
    } else if (draggingMarker === 'out' && onOutMarkerChange) {
      const snapped = snapToNearestBeat(percent);
      // Ensure OUT marker stays after IN marker
      const minPos = inMarker !== undefined ? inMarker + 0.02 : 0;
      onOutMarkerChange(Math.max(snapped, minPos));
    } else if (isDragging && isActive && onSeek) {
      const newRotation = percent * 360;
      onSeek(newRotation);
    }
  }, [isActive, onSeek, draggingMarker, onInMarkerChange, onOutMarkerChange, snapToNearestBeat, inMarker, outMarker, isDragging]);

  const handleStart = useCallback((e) => {
    handleInteraction(e, true);
  }, [handleInteraction]);

  const handleMove = useCallback((e) => {
    if (!isDragging && !draggingMarker) return;
    handleInteraction(e);
  }, [isDragging, draggingMarker, handleInteraction]);

  const handleEnd = useCallback(() => {
    setIsDragging(false);
    setDraggingMarker(null);
  }, []);

  useEffect(() => {
    if (!isDragging && !draggingMarker) return;
    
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
  }, [isDragging, draggingMarker, handleMove, handleEnd]);

  const currentTime = duration > 0 ? (rotation / 360) * duration : 0;
  const timeDisplay = `${Math.floor(currentTime / 60)}:${String(Math.floor(currentTime % 60)).padStart(2, '0')}`;

  return (
    <div 
      ref={containerRef}
      className={`ocean-waveform ${color} ${isActive ? 'active' : ''} ${showMarkers ? 'with-markers' : ''}`}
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
