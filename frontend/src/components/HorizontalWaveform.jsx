import { useRef, useState, useEffect, useMemo, useCallback } from "react";

/**
 * Ocean Wave Waveform Component
 * Smooth, continuous Bezier curves with neon glow
 * Looks like a professional oscilloscope / audio wave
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
        stroke: '#A855F7',
        fill: 'rgba(112, 0, 255, 0.3)',
        fillPlayed: 'rgba(168, 85, 247, 0.5)',
        glow: '#7000FF',
        playedStroke: '#D8B4FE'
      };
    }
    return {
      stroke: '#22D3EE',
      fill: 'rgba(57, 255, 20, 0.3)',
      fillPlayed: 'rgba(34, 211, 238, 0.5)',
      glow: '#39FF14',
      playedStroke: '#86EFAC'
    };
  }, [color]);

  // Generate smooth waveform points
  const waveformPoints = useMemo(() => {
    const numPoints = 128;
    const points = [];
    
    for (let i = 0; i < numPoints; i++) {
      const x = i / (numPoints - 1);
      
      // Create smooth, organic wave pattern
      const wave1 = Math.sin(x * Math.PI * 6) * 0.35;
      const wave2 = Math.sin(x * Math.PI * 14 + 0.8) * 0.2;
      const wave3 = Math.sin(x * Math.PI * 3 + 1.5) * 0.15;
      const wave4 = Math.sin(x * Math.PI * 22 + 2.1) * 0.1;
      
      // Subtle noise for realism
      const noise = (Math.random() - 0.5) * 0.08;
      
      // Beat emphasis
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

  // Draw ocean wave waveform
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

    // Helper function to draw smooth Bezier curve
    const drawSmoothWave = (points, startX, endX, isTop, strokeColor, fillColor, glowColor, intensity) => {
      if (points.length < 2) return;

      ctx.save();
      
      // Clip to region
      ctx.beginPath();
      ctx.rect(startX, 0, endX - startX, height);
      ctx.clip();

      // Create path for the wave
      ctx.beginPath();
      
      // Start at center line
      ctx.moveTo(startX, centerY);

      // Draw smooth curve using quadratic Bezier
      const filteredPoints = points.filter(p => {
        const px = p.x * width;
        return px >= startX && px <= endX;
      });

      if (filteredPoints.length > 0) {
        // Move to first point
        const firstPoint = filteredPoints[0];
        const firstX = firstPoint.x * width;
        const firstY = isTop 
          ? centerY - firstPoint.y * maxAmplitude 
          : centerY + firstPoint.y * maxAmplitude;
        ctx.lineTo(firstX, firstY);

        // Draw smooth curves through all points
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
          
          // Control point for smooth curve
          const cpX = (prevX + currX) / 2;
          const cpY = (prevY + currY) / 2;
          
          ctx.quadraticCurveTo(prevX, prevY, cpX, cpY);
        }

        // Last point
        const lastPoint = filteredPoints[filteredPoints.length - 1];
        const lastX = lastPoint.x * width;
        const lastY = isTop 
          ? centerY - lastPoint.y * maxAmplitude 
          : centerY + lastPoint.y * maxAmplitude;
        ctx.lineTo(lastX, lastY);
      }

      // Close path back to center line
      ctx.lineTo(endX, centerY);
      ctx.lineTo(startX, centerY);
      ctx.closePath();

      // Fill with gradient
      const gradient = ctx.createLinearGradient(0, isTop ? 0 : centerY, 0, isTop ? centerY : height);
      gradient.addColorStop(0, fillColor);
      gradient.addColorStop(1, 'transparent');
      ctx.fillStyle = gradient;
      ctx.fill();

      // Draw stroke with glow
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

    // Draw center line
    ctx.beginPath();
    ctx.moveTo(0, centerY);
    ctx.lineTo(width, centerY);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.lineWidth = 1;
    ctx.stroke();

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

  }, [waveformPoints, progress, dimensions, colors, color]);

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

  const currentTime = duration > 0 ? (rotation / 360) * duration : 0;
  const timeDisplay = `${Math.floor(currentTime / 60)}:${String(Math.floor(currentTime % 60)).padStart(2, '0')}`;

  return (
    <div 
      ref={containerRef}
      className={`ocean-waveform ${color} ${isActive ? 'active' : ''}`}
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
