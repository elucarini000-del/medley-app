#!/usr/bin/env python3
"""
Demucs Stem Separation Script for Medley
Separates audio files into 4 stems: vocals, drums, bass, other
"""

import os
import sys
from pathlib import Path

# Suppress torch warnings
os.environ['PYTORCH_ENABLE_MPS_FALLBACK'] = '1'

import torch
import torchaudio
from demucs.pretrained import get_model
from demucs.apply import apply_model
import soundfile as sf
import numpy as np

# Configuration
INPUT_DIR = Path('/app/backend/uploads')
OUTPUT_DIR = Path('/app/backend/output_demucs')
OUTPUT_DIR.mkdir(exist_ok=True)

# Use CPU (no GPU in container)
DEVICE = 'cpu'


def separate_stems(audio_path: Path, output_dir: Path):
    """Separate audio into 4 stems using Demucs."""
    
    print(f"\n{'='*60}")
    print(f"🎧 Processing: {audio_path.name}")
    print(f"{'='*60}")
    
    # Load model (htdemucs - Hybrid Transformer)
    print("  📥 Loading Demucs model (htdemucs)...")
    model = get_model('htdemucs')
    model.to(DEVICE)
    model.eval()
    
    # Load audio
    print(f"  📂 Loading audio file...")
    wav, sr = torchaudio.load(str(audio_path))
    
    # Resample if needed (Demucs expects 44100 Hz)
    if sr != model.samplerate:
        print(f"  🔄 Resampling {sr}Hz → {model.samplerate}Hz...")
        wav = torchaudio.functional.resample(wav, sr, model.samplerate)
        sr = model.samplerate
    
    # Add batch dimension
    wav = wav.unsqueeze(0)
    
    # Ensure stereo
    if wav.shape[1] == 1:
        wav = wav.repeat(1, 2, 1)
    
    print(f"  🎵 Running stem separation (this may take a few minutes)...")
    
    # Apply model
    with torch.no_grad():
        sources = apply_model(model, wav, device=DEVICE, progress=True)
    
    # sources shape: [batch, num_sources, channels, samples]
    # model.sources: ['drums', 'bass', 'other', 'vocals']
    sources = sources[0]  # Remove batch dimension
    
    # Create output folder for this track
    track_output = output_dir / audio_path.stem
    track_output.mkdir(exist_ok=True)
    
    print(f"\n  💾 Saving separated stems to {track_output}/")
    
    # Save each stem
    for i, stem_name in enumerate(model.sources):
        stem_audio = sources[i].cpu().numpy()
        
        # Convert to proper format (channels, samples) -> (samples, channels)
        stem_audio = stem_audio.T
        
        # Normalize to prevent clipping
        max_val = np.max(np.abs(stem_audio))
        if max_val > 1.0:
            stem_audio = stem_audio / max_val * 0.95
        
        # Save as WAV (high quality)
        output_path = track_output / f"{stem_name}.wav"
        sf.write(str(output_path), stem_audio, sr)
        
        print(f"    ✅ {stem_name}.wav saved")
    
    print(f"\n  🎉 Successfully separated {audio_path.name} into 4 stems!")
    return True


def main():
    """Process all audio files."""
    print("=" * 60)
    print("🎵 Demucs Stem Separation for Medley")
    print("=" * 60)
    print(f"📁 Input: {INPUT_DIR}")
    print(f"📁 Output: {OUTPUT_DIR}")
    print(f"🖥️  Device: {DEVICE}")
    
    # Get audio files
    audio_extensions = {'.mp3', '.wav', '.flac', '.m4a', '.ogg'}
    audio_files = sorted([f for f in INPUT_DIR.iterdir() 
                          if f.is_file() and f.suffix.lower() in audio_extensions])
    
    if not audio_files:
        print(f"\n❌ No audio files found in {INPUT_DIR}")
        return
    
    print(f"\n📋 Found {len(audio_files)} audio files:")
    for f in audio_files:
        print(f"   - {f.name}")
    
    # Process files
    success = 0
    for audio_file in audio_files:
        try:
            if separate_stems(audio_file, OUTPUT_DIR):
                success += 1
        except Exception as e:
            print(f"\n  ❌ Error: {e}")
    
    print("\n" + "=" * 60)
    print(f"✅ COMPLETE: {success}/{len(audio_files)} files processed")
    print(f"📁 Results saved to: {OUTPUT_DIR}")
    print("=" * 60)


if __name__ == "__main__":
    # Process only the first file for quality check
    if len(sys.argv) > 1 and sys.argv[1] == "--first":
        audio_files = sorted(INPUT_DIR.glob("*.mp3"))
        if audio_files:
            separate_stems(audio_files[0], OUTPUT_DIR)
    else:
        main()
