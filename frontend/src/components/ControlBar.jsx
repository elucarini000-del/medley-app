import { Play, Pause, Wand2, Download, Loader2 } from "lucide-react";
import { Slider } from "@/components/ui/slider";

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

export default ControlBar;
