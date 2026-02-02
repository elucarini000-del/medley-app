import { Play, Pause, Wand2, Download, Loader2, Scissors } from "lucide-react";
import { Slider } from "@/components/ui/slider";

const ControlBar = ({ 
  onPlay, onPreview, onMagicMix, onExport, 
  isPlaying, isPreviewing, isExporting,
  canMix, crossfadeValue, onCrossfadeChange,
  showMarkers, onToggleMarkers
}) => {
  // Safe click handlers that prevent crashes
  const handleMagicMix = () => {
    try {
      if (canMix && onMagicMix) {
        onMagicMix();
      }
    } catch (e) {
      console.error('Magic Mix click error:', e);
    }
  };

  const handlePreview = () => {
    try {
      if (canMix && onPreview) {
        onPreview();
      }
    } catch (e) {
      console.error('Preview click error:', e);
    }
  };

  const handlePlay = () => {
    try {
      if (canMix && onPlay) {
        onPlay();
      }
    } catch (e) {
      console.error('Play click error:', e);
    }
  };

  const handleExport = () => {
    try {
      if (canMix && !isExporting && onExport) {
        onExport();
      }
    } catch (e) {
      console.error('Export click error:', e);
    }
  };

  return (
    <div className="control-bar" data-testid="control-bar">
      <div className="control-row">
        <button 
          className={`control-btn play-btn ${isPlaying ? 'active' : ''}`}
          onClick={handlePlay}
          disabled={!canMix}
          data-testid="play-button"
        >
          {isPlaying ? <Pause size={20} /> : <Play size={20} />}
        </button>
        
        <button 
          className={`control-btn marker-btn ${showMarkers ? 'active' : ''}`}
          onClick={onToggleMarkers}
          disabled={!canMix}
          data-testid="marker-toggle-button"
          title="Toggle Loop Markers"
        >
          <Scissors size={18} />
        </button>
        
        <button 
          className={`control-btn preview-btn ${isPreviewing ? 'active' : ''}`}
          onClick={handlePreview}
          disabled={!canMix}
          data-testid="preview-button"
        >
          <span>Preview 15s</span>
        </button>
        
        <button 
          className="control-btn magic-btn"
          onClick={handleMagicMix}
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
          onClick={handleExport}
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

export default ControlBar;
