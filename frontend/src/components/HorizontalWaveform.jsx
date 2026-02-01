import { useRef, useState, useEffect, useMemo } from "react";

const HorizontalWaveform = ({ beats, duration, rotation, onSeek, trackNumber, isActive, color = "purple" }) => {
  const waveformRef = useRef(null);
  const canvasRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);

  // Generate smooth waveform data with peaks and valleys
  const waveformData = useMemo(() => {
    const segments = 200; // More segments for smoother curve
    const data = [];
    
    if (!beats || beats.length === 0 || !duration) {
      // Generate a smooth placeholder waveform
      for (let i = 0; i < segments; i++) {
        const x = i / segments;
        // Create natural-looking wave pattern using multiple sine waves
        const wave1 = Math.sin(x * Math.PI * 8) * 0.3;
        const wave2 = Math.sin(x * Math.PI * 16 + 0.5) * 0.2;
        const wave3 = Math.sin(x * Math.PI * 4) * 0.15;
        const noise = (Math.random() - 0.5) * 0.1;
        data.push(0.5 + wave1 + wave2 + wave3 + noise);
      }
    } else {
      // Generate waveform based on beat intensity
      const segmentDuration = duration / segments;
      for (let i = 0; i < segments; i++) {
        const segmentStart = i * segmentDuration;
        const segmentEnd = (i + 1) * segmentDuration;
        const beatsInSegment = beats.filter(b => b >= segmentStart && b < segmentEnd).length;
        
        // Base amplitude from beats
        const beatIntensity = Math.min(beatsInSegment / 3, 1);
        
        // Add natural variation
        const x = i / segments;
        const wave = Math.sin(x * Math.PI * 12) * 0.15;
        const noise = (Math.random() - 0.5) * 0.08;
        
        data.push(0.3 + beatIntensity * 0.5 + wave + noise);
      }
    }
    
    return data;
  }, [beats, duration]);

  const currentPosition = duration > 0 ? (rotation / 360) : 0;

  // Draw the waveform on canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    
    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;
    const centerY = height / 2;
    
    // Clear canvas
    ctx.clearRect(0, 0, width, height);
    
    // Set up gradient for played section
    const isPurple = color === 'purple';
    const primaryColor = isPurple ? '#7000FF' : '#39FF14';
    const secondaryColor = isPurple ? '#9B59B6' : '#00FF88';
    const dimColor = isPurple ? 'rgba(112, 0, 255, 0.3)' : 'rgba(57, 255, 20, 0.3)';
    
    // Create gradient for the glow effect
    const playedGradient = ctx.createLinearGradient(0, 0, 0, height);
    playedGradient.addColorStop(0, secondaryColor);
    playedGradient.addColorStop(0.5, primaryColor);
    playedGradient.addColorStop(1, secondaryColor);
    
    const playedPos = Math.floor(currentPosition * waveformData.length);
    
    // Draw the waveform as a mirrored path (top and bottom)
    const drawWaveSection = (startIdx, endIdx, fillStyle, isPlayed) => {
      if (startIdx >= endIdx) return;
      
      ctx.beginPath();
      ctx.moveTo((startIdx / waveformData.length) * width, centerY);
      
      // Top half
      for (let i = startIdx; i <= endIdx && i < waveformData.length; i++) {
        const x = (i / waveformData.length) * width;
        const amplitude = waveformData[i] * (height * 0.4);
        ctx.lineTo(x, centerY - amplitude);
      }
      
      // Bottom half (mirror)
      for (let i = Math.min(endIdx, waveformData.length - 1); i >= startIdx; i--) {
        const x = (i / waveformData.length) * width;
        const amplitude = waveformData[i] * (height * 0.4);
        ctx.lineTo(x, centerY + amplitude);
      }
      
      ctx.closePath();
      ctx.fillStyle = fillStyle;
      ctx.fill();
      
      // Add glow effect for played section
      if (isPlayed) {
        ctx.shadowColor = primaryColor;
        ctx.shadowBlur = 15;
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    };
    
    // Draw unplayed section (dimmed)
    drawWaveSection(playedPos, waveformData.length - 1, dimColor, false);
    
    // Draw played section (bright with glow)
    drawWaveSection(0, playedPos, playedGradient, true);
    
    // Draw center line
    ctx.beginPath();
    ctx.moveTo(0, centerY);
    ctx.lineTo(width, centerY);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.lineWidth = 1;
    ctx.stroke();
    
    // Draw playhead
    const playheadX = currentPosition * width;
    ctx.beginPath();
    ctx.moveTo(playheadX, 0);
    ctx.lineTo(playheadX, height);
    ctx.strokeStyle = 'white';
    ctx.lineWidth = 2;
    ctx.shadowColor = 'white';
    ctx.shadowBlur = 10;
    ctx.stroke();
    ctx.shadowBlur = 0;
    
  }, [waveformData, currentPosition, color]);

  // Handle canvas resize
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = waveformRef.current;
    if (!canvas || !container) return;
    
    const resizeCanvas = () => {
      const rect = container.getBoundingClientRect();
      canvas.width = rect.width * window.devicePixelRatio;
      canvas.height = rect.height * window.devicePixelRatio;
      canvas.style.width = rect.width + 'px';
      canvas.style.height = rect.height + 'px';
      
      const ctx = canvas.getContext('2d');
      ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
    };
    
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    return () => window.removeEventListener('resize', resizeCanvas);
  }, []);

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
      const moveHandler = (e) => handleTouchMove(e);
      const endHandler = () => handleTouchEnd();
      
      window.addEventListener('mousemove', moveHandler);
      window.addEventListener('mouseup', endHandler);
      window.addEventListener('touchmove', moveHandler);
      window.addEventListener('touchend', endHandler);
      return () => {
        window.removeEventListener('mousemove', moveHandler);
        window.removeEventListener('mouseup', endHandler);
        window.removeEventListener('touchmove', moveHandler);
        window.removeEventListener('touchend', endHandler);
      };
    }
  }, [isDragging]);

  const currentTime = duration > 0 ? (rotation / 360) * duration : 0;
  const timeDisplay = `${Math.floor(currentTime / 60)}:${String(Math.floor(currentTime % 60)).padStart(2, '0')}`;

  return (
    <div 
      ref={waveformRef}
      className={`horizontal-waveform ${color} ${isActive ? 'active' : ''}`}
      data-testid={`waveform-${trackNumber}`}
      onMouseDown={handleTouch}
      onTouchStart={handleTouch}
    >
      <canvas ref={canvasRef} className="waveform-canvas" />
      <div className="waveform-time-marker">{timeDisplay}</div>
    </div>
  );
};

export default HorizontalWaveform;
