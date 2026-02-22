"""
🎵 Demucs Stem Separation Module for Medley
OPTIMIZED: 2-stems model + 60s limit for preview testing
"""

import os
import gc
import logging
from pathlib import Path
from typing import Dict, Optional
import hashlib
import traceback

import torch
import numpy as np
import soundfile as sf
import librosa

logger = logging.getLogger(__name__)

# Demucs imports (lazy loaded to avoid startup delay)
_demucs_model = None

# 🔧 OPTIMIZATION: Use lighter 2-stems model (vocals/accompaniment only)
# Options: 'htdemucs_ft' (fine-tuned, still heavy), 'htdemucs_6s' (6 stems)
# Best for RAM: 2-stem separation via htdemucs with --two-stems=vocals
_model_name = 'htdemucs'
_two_stems_mode = True  # Only separate vocals vs accompaniment

# 🔧 OPTIMIZATION: Process only first 60 seconds for preview
MAX_DURATION_SECONDS = 60

# Stems output directory
STEMS_DIR = Path(__file__).parent / 'stems_cache'
STEMS_DIR.mkdir(exist_ok=True)


def get_file_hash(file_path: str) -> str:
    """Generate a hash for the audio file to use as cache key."""
    hasher = hashlib.md5()
    with open(file_path, 'rb') as f:
        hasher.update(f.read(1024 * 1024))
    return hasher.hexdigest()[:12]


def load_demucs_model():
    """Lazy load Demucs model."""
    global _demucs_model
    
    if _demucs_model is None:
        try:
            logger.info(f"🎵 Loading Demucs model: {_model_name}...")
            from demucs.pretrained import get_model
            _demucs_model = get_model(_model_name)
            _demucs_model.to('cpu')
            _demucs_model.eval()
            logger.info(f"✅ Demucs model loaded (2-stems mode: {_two_stems_mode})")
        except Exception as e:
            logger.error(f"❌ Failed to load Demucs model: {e}")
            logger.error(traceback.format_exc())
            raise
    
    return _demucs_model


def separate_stems(audio_path: str, track_id: str) -> Optional[Dict[str, str]]:
    """
    Separate audio into stems using Demucs.
    
    OPTIMIZATIONS:
    - Only processes first 60 seconds
    - Uses 2-stems mode (vocals/other) to reduce RAM
    
    Returns:
        Dict with paths to separated stems
    """
    try:
        from demucs.apply import apply_model
        
        # Check cache first
        file_hash = get_file_hash(audio_path)
        cache_dir = STEMS_DIR / f"{track_id}_{file_hash}"
        
        # Check if already separated
        if cache_dir.exists():
            stems = {}
            expected_stems = ['vocals', 'other'] if _two_stems_mode else ['vocals', 'drums', 'bass', 'other']
            for stem in expected_stems:
                stem_path = cache_dir / f"{stem}.wav"
                if stem_path.exists():
                    stems[stem] = str(stem_path)
            
            if len(stems) == len(expected_stems):
                logger.info(f"✅ Using cached stems for {track_id}")
                return stems
        
        logger.info(f"🎵 Separating stems for: {Path(audio_path).name}")
        logger.info(f"   Mode: {'2-stems (vocals/other)' if _two_stems_mode else '4-stems'}")
        logger.info(f"   Max duration: {MAX_DURATION_SECONDS}s")
        
        # Load model
        model = load_demucs_model()
        sr = model.samplerate
        
        # Load audio with duration limit
        logger.info(f"  📂 Loading audio (max {MAX_DURATION_SECONDS}s)...")
        
        try:
            # Try loading with librosa (handles most formats)
            audio, file_sr = librosa.load(
                audio_path, 
                sr=sr, 
                mono=False,
                duration=MAX_DURATION_SECONDS  # 🔧 LIMIT TO 60 SECONDS
            )
        except Exception as load_error:
            logger.error(f"  ❌ Librosa load failed: {load_error}")
            logger.error(traceback.format_exc())
            return None
        
        if audio.ndim == 1:
            audio = np.stack([audio, audio])
        
        duration = audio.shape[1] / sr
        logger.info(f"  📊 Audio loaded: {duration:.1f}s, {sr}Hz, stereo")
        
        # Convert to tensor
        wav = torch.from_numpy(audio).float().unsqueeze(0)
        original_samples = wav.shape[-1]  # Save for trimming after separation
        
        # 🔧 Pad to multiple of 10 seconds (441000 samples @ 44100Hz) for HTDemucs compatibility
        chunk_size = sr * 10  # 10 seconds
        current_samples = wav.shape[-1]
        padding_needed = (chunk_size - (current_samples % chunk_size)) % chunk_size
        if padding_needed > 0:
            wav = torch.nn.functional.pad(wav, (0, padding_needed))
            logger.info(f"  📊 Padded audio: {current_samples} → {wav.shape[-1]} samples")
        
        # Free memory before separation
        del audio
        gc.collect()
        
        # Separate with memory optimizations
        logger.info("  🔄 Running separation (this may take 1-2 minutes)...")
        
        try:
            with torch.no_grad():
                # 🔧 MEMORY OPTIMIZATION: Minimal settings for CPU
                sources = apply_model(
                    model, 
                    wav, 
                    device='cpu',
                    progress=True,
                    shifts=0,  # No shifts = less memory
                    overlap=0.25,  # Standard overlap
                    split=True,  # Process in segments
                    segment=None  # Use model's default segment size
                )
        except Exception as sep_error:
            logger.error(f"  ❌ Separation failed: {sep_error}")
            logger.error(traceback.format_exc())
            del wav
            gc.collect()
            return None
        
        sources = sources[0]  # Remove batch dim
        
        # Free wav tensor
        del wav
        gc.collect()
        
        # Save stems
        cache_dir.mkdir(exist_ok=True)
        stems = {}
        
        # Model sources order: ['drums', 'bass', 'other', 'vocals']
        if _two_stems_mode:
            # Combine drums+bass+other as accompaniment, keep vocals separate
            stem_names = ['vocals', 'other']
            
            # Vocals - trim to original length (remove padding)
            vocals = sources[3][:, :original_samples].cpu().numpy().T.astype(np.float32)
            max_val = np.max(np.abs(vocals))
            if max_val > 1.0:
                vocals = vocals / max_val * 0.95
            
            stem_path = cache_dir / "vocals.wav"
            sf.write(str(stem_path), vocals, sr)
            stems['vocals'] = str(stem_path)
            logger.info(f"    ✅ vocals.wav ({len(vocals)/sr:.1f}s)")
            
            del vocals
            gc.collect()
            
            # Other (combine drums + bass + other) - trim to original length
            other_combined = (sources[0] + sources[1] + sources[2])[:, :original_samples]
            other = other_combined.cpu().numpy().T.astype(np.float32)
            max_val = np.max(np.abs(other))
            if max_val > 1.0:
                other = other / max_val * 0.95
            
            stem_path = cache_dir / "other.wav"
            sf.write(str(stem_path), other, sr)
            stems['other'] = str(stem_path)
            logger.info(f"    ✅ other.wav (drums+bass+other combined, {len(other)/sr:.1f}s)")
            
            # Also save drums separately for Magic Mix - trim to original length
            drums = sources[0][:, :original_samples].cpu().numpy().T.astype(np.float32)
            max_val = np.max(np.abs(drums))
            if max_val > 1.0:
                drums = drums / max_val * 0.95
            stem_path = cache_dir / "drums.wav"
            sf.write(str(stem_path), drums, sr)
            stems['drums'] = str(stem_path)
            logger.info(f"    ✅ drums.wav ({len(drums)/sr:.1f}s)")
            
            del other, drums, other_combined
            
        else:
            # Full 4-stem separation
            stem_names = ['drums', 'bass', 'other', 'vocals']
            for i, stem_name in enumerate(stem_names):
                # Trim to original length (remove padding)
                stem_audio = sources[i][:, :original_samples].cpu().numpy().T.astype(np.float32)
                
                max_val = np.max(np.abs(stem_audio))
                if max_val > 1.0:
                    stem_audio = stem_audio / max_val * 0.95
                
                stem_path = cache_dir / f"{stem_name}.wav"
                sf.write(str(stem_path), stem_audio, sr)
                stems[stem_name] = str(stem_path)
                logger.info(f"    ✅ {stem_name}.wav ({len(stem_audio)/sr:.1f}s)")
                
                del stem_audio
                gc.collect()
        
        # Cleanup
        del sources
        gc.collect()
        
        logger.info(f"✅ Stems saved to: {cache_dir}")
        return stems
        
    except Exception as e:
        logger.error(f"❌ Stem separation failed: {e}")
        logger.error(traceback.format_exc())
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
    """
    try:
        logger.info("🎛️ Creating Magic Mix...")
        logger.info("   Recipe: T1 Vocals + T1 Drums + T2 Other")
        
        # Load stems
        vocals, sr = sf.read(track1_stems['vocals'])
        drums, _ = sf.read(track1_stems['drums'])
        other, _ = sf.read(track2_stems['other'])
        
        logger.info(f"   Loaded: vocals={len(vocals)/sr:.1f}s, drums={len(drums)/sr:.1f}s, other={len(other)/sr:.1f}s")
        
        # Match lengths (use shortest to avoid padding issues)
        min_len = min(len(vocals), len(drums), len(other))
        
        vocals = vocals[:min_len].astype(np.float32)
        drums = drums[:min_len].astype(np.float32)
        other = other[:min_len].astype(np.float32)
        
        # Ensure 2D
        if vocals.ndim == 1:
            vocals = vocals.reshape(-1, 1)
        if drums.ndim == 1:
            drums = drums.reshape(-1, 1)
        if other.ndim == 1:
            other = other.reshape(-1, 1)
        
        # Mix with balanced levels
        mix = (vocals * 1.0) + (drums * 0.8) + (other * 0.7)
        
        # Normalize
        peak = np.max(np.abs(mix))
        if peak > 0.95:
            mix = mix * (0.95 / peak)
            logger.info(f"   Normalized peak: {peak:.3f} → 0.95")
        
        # Save
        sf.write(output_path, mix.astype(np.float32), sr)
        
        duration = min_len / sr
        logger.info(f"✅ Magic Mix saved: {output_path} ({duration:.1f}s)")
        return output_path
        
    except Exception as e:
        logger.error(f"❌ Magic Mix failed: {e}")
        logger.error(traceback.format_exc())
        return None


def get_stem_url(stem_path: str, base_url: str = "/api/stems") -> str:
    """Convert local stem path to URL for frontend."""
    rel_path = Path(stem_path).relative_to(STEMS_DIR)
    return f"{base_url}/{rel_path}"
