"""
🎵 Demucs Stem Separation Module for Medley
Provides audio stem separation using Meta's Demucs model
"""

import os
import gc
import logging
from pathlib import Path
from typing import Dict, Optional
import hashlib

import torch
import numpy as np
import soundfile as sf
import librosa

logger = logging.getLogger(__name__)

# Demucs imports (lazy loaded to avoid startup delay)
_demucs_model = None
_model_name = 'htdemucs'  # Use htdemucs for balance of speed/quality

# Stems output directory
STEMS_DIR = Path(__file__).parent / 'stems_cache'
STEMS_DIR.mkdir(exist_ok=True)


def get_file_hash(file_path: str) -> str:
    """Generate a hash for the audio file to use as cache key."""
    hasher = hashlib.md5()
    with open(file_path, 'rb') as f:
        # Read first 1MB for speed
        hasher.update(f.read(1024 * 1024))
    return hasher.hexdigest()[:12]


def load_demucs_model():
    """Lazy load Demucs model."""
    global _demucs_model
    
    if _demucs_model is None:
        logger.info(f"🎵 Loading Demucs model: {_model_name}...")
        from demucs.pretrained import get_model
        _demucs_model = get_model(_model_name)
        _demucs_model.to('cpu')
        _demucs_model.eval()
        logger.info("✅ Demucs model loaded")
    
    return _demucs_model


def separate_stems(audio_path: str, track_id: str) -> Optional[Dict[str, str]]:
    """
    Separate audio into stems using Demucs.
    
    Args:
        audio_path: Path to the audio file
        track_id: Unique identifier for this track
    
    Returns:
        Dict with paths to separated stems:
        {
            'vocals': '/path/to/vocals.wav',
            'drums': '/path/to/drums.wav',
            'bass': '/path/to/bass.wav',
            'other': '/path/to/other.wav'
        }
    """
    try:
        from demucs.apply import apply_model
        
        # Check cache first
        file_hash = get_file_hash(audio_path)
        cache_dir = STEMS_DIR / f"{track_id}_{file_hash}"
        
        # Check if already separated
        if cache_dir.exists():
            stems = {}
            for stem in ['vocals', 'drums', 'bass', 'other']:
                stem_path = cache_dir / f"{stem}.wav"
                if stem_path.exists():
                    stems[stem] = str(stem_path)
            
            if len(stems) == 4:
                logger.info(f"✅ Using cached stems for {track_id}")
                return stems
        
        logger.info(f"🎵 Separating stems for: {Path(audio_path).name}")
        
        # Load model
        model = load_demucs_model()
        
        # Load audio
        audio, sr = librosa.load(audio_path, sr=model.samplerate, mono=False)
        if audio.ndim == 1:
            audio = np.stack([audio, audio])
        
        duration = audio.shape[1] / sr
        logger.info(f"  📊 Audio: {duration:.1f}s, {sr}Hz")
        
        # Convert to tensor
        wav = torch.from_numpy(audio).float().unsqueeze(0)
        
        # Separate
        logger.info("  🔄 Running separation...")
        with torch.no_grad():
            sources = apply_model(
                model, wav, device='cpu',
                progress=False, shifts=1, overlap=0.25
            )
        
        sources = sources[0]  # Remove batch dim
        
        # Save stems
        cache_dir.mkdir(exist_ok=True)
        stems = {}
        stem_names = ['drums', 'bass', 'other', 'vocals']
        
        for i, stem_name in enumerate(stem_names):
            stem_audio = sources[i].cpu().numpy().T.astype(np.float32)
            
            # Normalize
            max_val = np.max(np.abs(stem_audio))
            if max_val > 1.0:
                stem_audio = stem_audio / max_val * 0.95
            
            stem_path = cache_dir / f"{stem_name}.wav"
            sf.write(str(stem_path), stem_audio, sr)
            stems[stem_name] = str(stem_path)
            logger.info(f"    ✅ {stem_name}.wav")
        
        # Cleanup
        del sources, wav
        gc.collect()
        
        logger.info(f"✅ Stems saved to: {cache_dir}")
        return stems
        
    except Exception as e:
        logger.error(f"❌ Stem separation failed: {e}")
        import traceback
        traceback.print_exc()
        return None


def create_magic_mix(
    track1_stems: Dict[str, str],
    track2_stems: Dict[str, str],
    output_path: str
) -> Optional[str]:
    """
    Create a Magic Mix combining:
    - VOCALS from Track 1
    - DRUMS from Track 1
    - OTHER (instrumental) from Track 2
    
    Args:
        track1_stems: Dict with paths to Track 1 stems
        track2_stems: Dict with paths to Track 2 stems
        output_path: Where to save the mix
    
    Returns:
        Path to the mixed file
    """
    try:
        logger.info("🎛️ Creating Magic Mix...")
        
        # Load stems
        vocals, sr = sf.read(track1_stems['vocals'])
        drums, _ = sf.read(track1_stems['drums'])
        other, _ = sf.read(track2_stems['other'])
        
        # Match lengths
        max_len = max(len(vocals), len(drums), len(other))
        
        def pad(audio, target):
            if len(audio) < target:
                padding = np.zeros((target - len(audio), audio.shape[1] if audio.ndim > 1 else 1))
                if audio.ndim == 1:
                    audio = audio.reshape(-1, 1)
                    padding = padding.reshape(-1, 1)
                return np.vstack([audio, padding])
            return audio[:target]
        
        vocals = pad(vocals, max_len).astype(np.float32)
        drums = pad(drums, max_len).astype(np.float32)
        other = pad(other, max_len).astype(np.float32)
        
        # Mix with balanced levels
        # Vocals: 0dB, Drums: -2dB, Other: -3dB
        mix = (vocals * 1.0) + (drums * 0.79) + (other * 0.71)
        
        # Normalize
        peak = np.max(np.abs(mix))
        if peak > 0.95:
            mix = mix * (0.95 / peak)
        
        # Save
        sf.write(output_path, mix.astype(np.float32), sr)
        
        logger.info(f"✅ Magic Mix saved: {output_path}")
        return output_path
        
    except Exception as e:
        logger.error(f"❌ Magic Mix failed: {e}")
        return None


def get_stem_url(stem_path: str, base_url: str = "/api/stems") -> str:
    """Convert local stem path to URL for frontend."""
    rel_path = Path(stem_path).relative_to(STEMS_DIR)
    return f"{base_url}/{rel_path}"
