#!/usr/bin/env python3
"""
Full Export Test - Demucs MDX Extra Q + Mastering Pipeline
Separates stems and creates a mastered 32-bit float WAV mix
"""

import os
import gc
from pathlib import Path

import torch
import numpy as np
import soundfile as sf
import librosa
from demucs.pretrained import get_model
from demucs.apply import apply_model

# Configuration
INPUT_DIR = Path('/app/backend/uploads')
OUTPUT_DIR = Path('/app/backend/export_test_mdx')
OUTPUT_DIR.mkdir(exist_ok=True)

DEVICE = 'cpu'
MODEL_NAME = 'mdx_extra_q'  # Higher quality model

# Files to process
FILES = [
    INPUT_DIR / "Civil_War_Guns_N_Roses.mp3",
    INPUT_DIR / "Fata_Morgana_Live_Litfiba.mp3"
]


def load_audio(path: str, target_sr: int = 44100):
    """Load audio file using librosa."""
    audio, sr = librosa.load(path, sr=target_sr, mono=False)
    if audio.ndim == 1:
        audio = np.stack([audio, audio])
    return torch.from_numpy(audio).float(), sr


def separate_stems(audio_path: Path, output_dir: Path, model):
    """Separate audio into stems."""
    
    print(f"\n{'='*60}")
    print(f"🎧 Separating: {audio_path.name}")
    print(f"{'='*60}")
    
    print(f"  📂 Loading audio file...")
    wav, sr = load_audio(str(audio_path), target_sr=model.samplerate)
    
    duration = wav.shape[1]/sr
    print(f"  📊 Audio: {duration:.1f}s, {sr}Hz, stereo")
    
    wav = wav.unsqueeze(0)
    
    print(f"  🎵 Running {MODEL_NAME} separation...")
    
    with torch.no_grad():
        sources = apply_model(
            model, wav, device=DEVICE, 
            progress=True, shifts=1, overlap=0.25
        )
    
    sources = sources[0]
    
    track_output = output_dir / audio_path.stem
    track_output.mkdir(exist_ok=True)
    
    print(f"\n  💾 Saving stems (32-bit float)...")
    
    stem_names = ['drums', 'bass', 'other', 'vocals']
    stems = {}
    
    for i, stem_name in enumerate(stem_names):
        stem_audio = sources[i].cpu().numpy().T.astype(np.float32)
        
        output_path = track_output / f"{stem_name}.wav"
        sf.write(str(output_path), stem_audio, sr, subtype='FLOAT')
        stems[stem_name] = stem_audio
        
        print(f"    ✅ {stem_name}.wav")
    
    del sources, wav
    gc.collect()
    
    return stems, sr


def detect_bpm_key(audio: np.ndarray, sr: int):
    """Detect BPM and musical key."""
    # Convert to mono for analysis
    if audio.ndim == 2:
        mono = np.mean(audio, axis=1)
    else:
        mono = audio
    
    # BPM detection
    tempo, _ = librosa.beat.beat_track(y=mono, sr=sr)
    bpm = float(tempo) if isinstance(tempo, np.ndarray) else tempo
    
    # Key detection using chroma features
    chroma = librosa.feature.chroma_cqt(y=mono, sr=sr)
    chroma_avg = np.mean(chroma, axis=1)
    
    # Map to key names
    key_names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
    key_idx = int(np.argmax(chroma_avg))
    
    # Determine major/minor using mode detection
    # Simple heuristic: check relative minor position
    minor_idx = (key_idx + 9) % 12
    if chroma_avg[minor_idx] > chroma_avg[key_idx] * 0.8:
        key = f"{key_names[minor_idx]}m"
    else:
        key = key_names[key_idx]
    
    return round(bpm, 1), key


def create_master_mix(stems_civil: dict, stems_fata: dict, sr: int, output_path: Path):
    """
    Create the final mix:
    - VOCALS from Civil War
    - DRUMS from Civil War  
    - OTHER from Fata Morgana
    
    Output: 32-bit float WAV with mastering
    """
    print(f"\n{'='*60}")
    print("🎛️  Creating Master Mix")
    print("{'='*60}")
    
    print("  📋 Mix Recipe:")
    print("     🎤 VOCALS: Civil War - Guns N' Roses")
    print("     🥁 DRUMS:  Civil War - Guns N' Roses")
    print("     🎸 OTHER:  Fata Morgana Live - Litfiba")
    
    vocals = stems_civil['vocals']
    drums = stems_civil['drums']
    other = stems_fata['other']
    
    # Match lengths (use longest)
    max_len = max(len(vocals), len(drums), len(other))
    
    def pad_to_length(audio, target_len):
        if len(audio) < target_len:
            padding = np.zeros((target_len - len(audio), audio.shape[1]), dtype=np.float32)
            return np.vstack([audio, padding])
        return audio[:target_len]
    
    vocals = pad_to_length(vocals, max_len)
    drums = pad_to_length(drums, max_len)
    other = pad_to_length(other, max_len)
    
    print(f"\n  🔊 Mixing stems (duration: {max_len/sr:.1f}s)...")
    
    # Mix with balanced levels
    # Vocals: 0dB, Drums: -2dB, Other: -3dB
    vocals_gain = 1.0
    drums_gain = 0.79  # -2dB
    other_gain = 0.71  # -3dB
    
    mix = (vocals * vocals_gain + drums * drums_gain + other * other_gain)
    
    # Normalize to prevent clipping while maintaining headroom
    peak = np.max(np.abs(mix))
    if peak > 0.95:
        mix = mix * (0.95 / peak)
        print(f"  📉 Peak normalized: {peak:.3f} → 0.95")
    
    # Soft limiter for mastering
    threshold = 0.9
    mix = np.where(
        np.abs(mix) > threshold,
        np.sign(mix) * (threshold + (1 - threshold) * np.tanh((np.abs(mix) - threshold) / (1 - threshold))),
        mix
    )
    
    print(f"  💾 Exporting 32-bit float WAV...")
    sf.write(str(output_path), mix.astype(np.float32), sr, subtype='FLOAT')
    
    # Detect BPM and Key
    print(f"\n  🔍 Analyzing final mix...")
    bpm, key = detect_bpm_key(mix, sr)
    
    file_size = output_path.stat().st_size / (1024 * 1024)
    duration = max_len / sr
    
    print(f"\n{'='*60}")
    print("✅ EXPORT COMPLETE")
    print(f"{'='*60}")
    print(f"  📁 File: {output_path.name}")
    print(f"  📊 Size: {file_size:.1f} MB")
    print(f"  ⏱️  Duration: {duration/60:.0f}:{duration%60:05.2f}")
    print(f"  🎵 BPM: {bpm}")
    print(f"  🎹 Key: {key}")
    print(f"  🔊 Format: 32-bit float WAV @ {sr}Hz")
    print(f"{'='*60}")
    
    return {
        'file': str(output_path),
        'size_mb': round(file_size, 1),
        'duration_s': round(duration, 2),
        'bpm': bpm,
        'key': key,
        'sample_rate': sr,
        'bit_depth': '32-bit float'
    }


def main():
    print("=" * 60)
    print("🎵 FULL EXPORT TEST - Demucs MDX Extra Q")
    print("=" * 60)
    print(f"📥 Model: {MODEL_NAME}")
    print(f"🖥️  Device: {DEVICE}")
    
    # Load model once
    print(f"\n📥 Loading {MODEL_NAME} model...")
    model = get_model(MODEL_NAME)
    model.to(DEVICE)
    model.eval()
    print("✅ Model loaded")
    
    # Separate both tracks
    stems = {}
    sr = None
    
    for audio_file in FILES:
        if audio_file.exists():
            track_stems, sr = separate_stems(audio_file, OUTPUT_DIR, model)
            stems[audio_file.stem] = track_stems
            gc.collect()
        else:
            print(f"❌ File not found: {audio_file}")
            return
    
    # Free model memory
    del model
    gc.collect()
    
    # Create master mix
    output_path = OUTPUT_DIR / "MASTER_MIX_32bit.wav"
    result = create_master_mix(
        stems['Civil_War_Guns_N_Roses'],
        stems['Fata_Morgana_Live_Litfiba'],
        sr,
        output_path
    )
    
    return result


if __name__ == "__main__":
    result = main()
    
    # Save result for reference
    if result:
        import json
        with open(OUTPUT_DIR / "export_info.json", 'w') as f:
            json.dump(result, f, indent=2)
