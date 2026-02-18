#!/usr/bin/env python3
"""
Demucs Stem Separation - Memory Optimized
Uses htdemucs model with chunked processing to avoid OOM
"""

import os
import sys
import gc
from pathlib import Path

os.environ['PYTORCH_CUDA_ALLOC_CONF'] = 'expandable_segments:True'

import torch
import numpy as np
import soundfile as sf
import librosa
from demucs.pretrained import get_model
from demucs.apply import apply_model

# Configuration
INPUT_DIR = Path('/app/backend/uploads')
OUTPUT_DIR = Path('/app/backend/output_demucs_mdx')
OUTPUT_DIR.mkdir(exist_ok=True)

DEVICE = 'cpu'
MODEL_NAME = 'htdemucs'  # More memory efficient than mdx_extra_q


def load_audio(path: str, target_sr: int = 44100):
    """Load audio file using librosa."""
    audio, sr = librosa.load(path, sr=target_sr, mono=False)
    if audio.ndim == 1:
        audio = np.stack([audio, audio])
    return torch.from_numpy(audio).float(), sr


def separate_stems(audio_path: Path, output_dir: Path):
    """Separate audio into stems with memory optimization."""
    
    print(f"\n{'='*60}")
    print(f"🎧 Processing: {audio_path.name}")
    print(f"{'='*60}")
    
    # Clear memory before starting
    gc.collect()
    torch.cuda.empty_cache() if torch.cuda.is_available() else None
    
    print(f"  📥 Loading model: {MODEL_NAME}...")
    model = get_model(MODEL_NAME)
    model.to(DEVICE)
    model.eval()
    
    print(f"  📂 Loading audio file...")
    wav, sr = load_audio(str(audio_path), target_sr=model.samplerate)
    
    duration = wav.shape[1]/sr
    print(f"  📊 Audio: {duration:.1f}s, {sr}Hz, {wav.shape[0]} channels")
    
    wav = wav.unsqueeze(0)
    
    print(f"  🎵 Running stem separation (with memory optimization)...")
    
    # Use smaller shifts for memory efficiency
    with torch.no_grad():
        sources = apply_model(
            model, 
            wav, 
            device=DEVICE, 
            progress=True,
            shifts=1,  # Reduce shifts to save memory
            overlap=0.25  # Default overlap
        )
    
    sources = sources[0]
    
    # Free model memory
    del model
    gc.collect()
    
    track_output = output_dir / audio_path.stem
    track_output.mkdir(exist_ok=True)
    
    print(f"\n  💾 Saving separated stems to {track_output}/")
    
    stem_names = ['drums', 'bass', 'other', 'vocals']
    for i, stem_name in enumerate(stem_names):
        stem_audio = sources[i].cpu().numpy().T
        
        max_val = np.max(np.abs(stem_audio))
        if max_val > 1.0:
            stem_audio = stem_audio / max_val * 0.95
        
        output_path = track_output / f"{stem_name}.wav"
        sf.write(str(output_path), stem_audio, sr)
        
        print(f"    ✅ {stem_name}.wav saved")
    
    # Clean up
    del sources, wav
    gc.collect()
    
    print(f"\n  🎉 Successfully separated {audio_path.name}!")
    return True


def main():
    files_to_process = [
        INPUT_DIR / "Civil_War_Guns_N_Roses.mp3",
        INPUT_DIR / "Fata_Morgana_Live_Litfiba.mp3"
    ]
    
    print("=" * 60)
    print(f"🎵 Demucs {MODEL_NAME} Stem Separation (Memory Optimized)")
    print("=" * 60)
    
    success = 0
    for audio_file in files_to_process:
        if audio_file.exists():
            try:
                if separate_stems(audio_file, OUTPUT_DIR):
                    success += 1
                # Force garbage collection between files
                gc.collect()
            except Exception as e:
                print(f"\n  ❌ Error: {e}")
                import traceback
                traceback.print_exc()
        else:
            print(f"  ⚠️ File not found: {audio_file}")
    
    print("\n" + "=" * 60)
    print(f"✅ COMPLETE: {success}/{len(files_to_process)} files processed")
    print(f"📁 Results saved to: {OUTPUT_DIR}")
    print("=" * 60)


if __name__ == "__main__":
    main()
