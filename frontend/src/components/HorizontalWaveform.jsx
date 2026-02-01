import { useRef, useState, useEffect, useMemo } from "react";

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

export default HorizontalWaveform;
