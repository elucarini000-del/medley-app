from fastapi import FastAPI, APIRouter, File, UploadFile, HTTPException, Form, Request, Response, Cookie, BackgroundTasks
from fastapi.responses import JSONResponse, StreamingResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
import subprocess
import math
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import List, Optional, Dict, Any
import uuid
from datetime import datetime, timezone, timedelta
import tempfile
import librosa
import numpy as np
from pydub import AudioSegment
import io
import httpx
import soundfile as sf
from scipy.signal import butter, sosfilt  # For Beat Drop bass boost
import asyncio
import traceback
import shutil

# =============================================================================
# 🔒 HARDCODE FFMPEG PATHS FOR PYDUB - CRITICAL FOR STABILITY
# =============================================================================
# This MUST be set BEFORE any pydub operations
AudioSegment.converter = '/usr/bin/ffmpeg'
AudioSegment.ffmpeg = '/usr/bin/ffmpeg'
AudioSegment.ffprobe = '/usr/bin/ffprobe'
import pyrubberband as pyrb
import re
import threading
import shutil

ROOT_DIR = Path(__file__).parent

# Configure logging EARLY - needed by ensure_environment()
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# =============================================================================
# 🔒 PERMANENT ENVIRONMENT CONFIG - DO NOT MODIFY
# =============================================================================

# Hardcoded FFmpeg paths - NEVER use system lookup
FFMPEG_PATH = '/usr/bin/ffmpeg'
FFPROBE_PATH = '/usr/bin/ffprobe'

# Persistent uploads directory with guaranteed creation
UPLOADS_DIR = ROOT_DIR / 'uploads'

# Thread-safe counter for temp file naming
_track_counter = 0
_track_counter_lock = threading.Lock()

# =============================================================================
# 🎵 EXTERNAL API INFRASTRUCTURE (Smart Grid Ready)
# =============================================================================
# Placeholder for future Music.ai/Moises integration
# Set MOISES_API_KEY in .env to enable smart segment detection

MOISES_API_KEY = os.environ.get('MOISES_API_KEY', None)
MUSIC_AI_API_KEY = os.environ.get('MUSIC_AI_API_KEY', None)

# Smart Grid feature flag
SMART_GRID_ENABLED = bool(MOISES_API_KEY or MUSIC_AI_API_KEY)


async def get_smart_segments(audio_path: str, filename: str) -> dict:
    """
    🎵 STUB: Fetch BPM and musical structure metadata from external API.
    
    When MOISES_API_KEY is set, this will:
    - Detect Chorus, Verse, Bridge sections
    - Get precise BPM with confidence score
    - Identify beat grid with sub-beat accuracy
    - Suggest optimal mix points
    
    Returns:
        dict: {
            'segments': [
                {'type': 'intro', 'start': 0.0, 'end': 15.2},
                {'type': 'verse', 'start': 15.2, 'end': 45.8},
                {'type': 'chorus', 'start': 45.8, 'end': 76.3},
                ...
            ],
            'bpm': 128.0,
            'bpm_confidence': 0.95,
            'key': 'Am',
            'time_signature': '4/4',
            'suggested_mix_points': [45.8, 76.3, 106.8]  # Chorus starts
        }
    """
    # Check if external API is available
    if not SMART_GRID_ENABLED:
        logger.info(f"Smart Grid disabled - using fallback timer-based logic for {filename}")
        return {
            'segments': [],
            'bpm': None,  # Will be computed by librosa
            'bpm_confidence': None,
            'key': None,
            'time_signature': None,
            'suggested_mix_points': [],
            'source': 'fallback'
        }
    
    # TODO: Implement actual Moises/Music.ai API call
    # For now, return placeholder indicating API would be called
    logger.info(f"Smart Grid API call would be made for {filename} (MOISES_API_KEY set)")
    
    # Placeholder response structure
    return {
        'segments': [],
        'bpm': None,
        'bpm_confidence': None,
        'key': None,
        'time_signature': None,
        'suggested_mix_points': [],
        'source': 'moises_api_placeholder'
    }


def ensure_environment():
    """
    CRITICAL: Called at startup AND before every upload request.
    Ensures directories exist and FFmpeg is available.
    """
    global UPLOADS_DIR
    
    # 1. Create uploads directory with full permissions
    UPLOADS_DIR.mkdir(mode=0o777, parents=True, exist_ok=True)
    os.chmod(str(UPLOADS_DIR), 0o777)
    
    # 2. Also ensure /tmp is writable
    try:
        os.chmod('/tmp', 0o777)
    except:
        pass
    
    # 3. Verify FFmpeg - install if missing
    if not os.path.exists(FFMPEG_PATH):
        logger.warning("⚠️ FFmpeg missing! Attempting to install...")
        try:
            result = subprocess.run(
                ['apt-get', 'update'], 
                capture_output=True, timeout=60
            )
            result = subprocess.run(
                ['apt-get', 'install', '-y', 'ffmpeg'], 
                capture_output=True, timeout=120
            )
            if os.path.exists(FFMPEG_PATH):
                logger.info("✅ FFmpeg installed successfully")
            else:
                logger.error("❌ FFmpeg installation failed")
        except Exception as e:
            logger.error(f"❌ FFmpeg auto-install failed: {e}")
    
    return os.path.exists(FFMPEG_PATH) and UPLOADS_DIR.exists()


# Run environment check at module load (server startup)
_env_ready = ensure_environment()
if _env_ready:
    logger.info(f"✅ Environment ready: UPLOADS={UPLOADS_DIR}, FFMPEG={FFMPEG_PATH}")
else:
    logger.error("❌ Environment setup failed!")


def get_safe_temp_path(original_filename: str, track_num: int = None) -> str:
    """
    Generate a safe temp file path that bypasses OS/encoding issues.
    Returns: /app/backend/uploads/temp_track_X.ext
    """
    global _track_counter
    
    # Get file extension
    ext = Path(original_filename).suffix.lower() or '.mp3'
    
    # Use provided track number or auto-increment
    if track_num is None:
        with _track_counter_lock:
            _track_counter += 1
            track_num = _track_counter
    
    # Create safe filename: temp_track_1.mp3, temp_track_2.mp3, etc.
    safe_name = f"temp_track_{track_num}{ext}"
    safe_path = UPLOADS_DIR / safe_name
    
    return str(safe_path)


load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Create the main app without a prefix
app = FastAPI()


# =============================================================================
# 🛡️ GLOBAL EXCEPTION HANDLER - Always return JSON, never HTML
# =============================================================================
@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    """
    Catch ALL unhandled exceptions and return proper JSON response.
    This prevents the reverse proxy from returning HTML error pages.
    """
    error_id = str(uuid.uuid4())[:8]
    logger.error(f"[{error_id}] Unhandled exception: {type(exc).__name__}: {exc}")
    logger.error(f"[{error_id}] Traceback: {traceback.format_exc()}")
    
    return JSONResponse(
        status_code=500,
        content={
            "success": False,
            "error": str(exc),
            "error_type": type(exc).__name__,
            "error_id": error_id,
            "message": "Internal server error. Check server logs for details."
        }
    )


# =============================================================================
# 🔄 JOB TRACKING - For async processing status
# =============================================================================
# In-memory job tracking (use Redis/DB in production)
processing_jobs: Dict[str, Dict[str, Any]] = {}


# =============================================================================
# 🔒 STARTUP EVENT - Runs every time server boots
# =============================================================================
@app.on_event("startup")
async def startup_event():
    """
    CRITICAL: Run environment checks on every server boot.
    Ensures FFmpeg and uploads directory are always available.
    """
    logger.info("=" * 60)
    logger.info("🚀 MEDLEY SERVER STARTING UP")
    logger.info("=" * 60)
    
    # Verify environment
    env_ok = ensure_environment()
    
    # Log FFmpeg status
    if os.path.exists(FFMPEG_PATH):
        logger.info(f"✅ FFMPEG verified at: {FFMPEG_PATH}")
    else:
        logger.error(f"❌ FFMPEG NOT FOUND at: {FFMPEG_PATH}")
    
    # Log uploads directory status
    if UPLOADS_DIR.exists():
        logger.info(f"✅ UPLOADS_DIR verified at: {UPLOADS_DIR}")
    else:
        logger.error(f"❌ UPLOADS_DIR NOT FOUND at: {UPLOADS_DIR}")
    
    logger.info(f"📊 Environment status: {'READY' if env_ok else 'DEGRADED'}")
    logger.info("=" * 60)


# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")

# Constants
MAX_FILE_SIZE = 25 * 1024 * 1024  # 25MB
SYNC_THRESHOLD_MS = 50  # 50ms threshold for beat alignment


# Models
class AudioAnalysis(BaseModel):
    model_config = ConfigDict(extra="ignore")
    
    filename: str
    bpm: float
    beat_count: int
    duration: float
    beat_timestamps: List[float]
    rms_db: Optional[float] = None  # RMS loudness in dB for gain normalization


class SyncResult(BaseModel):
    model_config = ConfigDict(extra="ignore")
    
    track1: AudioAnalysis
    track2: AudioAnalysis
    sync_score: float
    status: str  # "green" or "red"
    aligned_beats: int
    total_beats_compared: int
    threshold_ms: int


class AnalysisRecord(BaseModel):
    model_config = ConfigDict(extra="ignore")
    
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    track1_filename: str
    track2_filename: str
    track1_bpm: float
    track2_bpm: float
    sync_score: float
    status: str


def convert_to_wav(input_path: str, output_path: str) -> bool:
    """
    Convert audio file to WAV using ffmpeg for better librosa compatibility.
    Returns True if conversion successful, False otherwise.
    """
    try:
        result = subprocess.run(
            ['ffmpeg', '-y', '-i', input_path, '-ar', '22050', '-ac', '1', '-acodec', 'pcm_s16le', output_path],
            capture_output=True,
            timeout=60
        )
        return result.returncode == 0 and os.path.exists(output_path)
    except Exception as e:
        logger.warning(f"FFmpeg conversion failed: {e}")
        return False


def analyze_audio(file_path: str, filename: str) -> AudioAnalysis:
    """
    Analyze audio file for BPM and beat grid.
    Uses ffmpeg pre-conversion for problematic formats (VBR MP3, M4A, etc.)
    """
    wav_path = None
    analysis_path = file_path
    
    try:
        # Check if file exists and has content
        if not os.path.exists(file_path):
            raise HTTPException(status_code=400, detail="File not found or failed to upload")
        
        file_size = os.path.getsize(file_path)
        if file_size == 0:
            raise HTTPException(status_code=400, detail="Uploaded file is empty (0 bytes)")
        
        if file_size < 1000:  # Less than 1KB is suspicious
            raise HTTPException(status_code=400, detail=f"File too small ({file_size} bytes) - may be corrupted")
        
        logger.info(f"Analyzing: {filename}, size: {file_size} bytes, path: {file_path}")
        
        # Try loading directly with librosa first
        try:
            y, sr = librosa.load(file_path, sr=22050, duration=300)
            if len(y) == 0:
                raise ValueError("Librosa returned empty array")
        except Exception as load_error:
            logger.warning(f"Direct librosa load failed for {filename}: {load_error}")
            
            # Try ffmpeg conversion as fallback
            wav_path = file_path + ".converted.wav"
            logger.info(f"Attempting ffmpeg conversion to: {wav_path}")
            
            if not convert_to_wav(file_path, wav_path):
                raise HTTPException(
                    status_code=400, 
                    detail=f"Unsupported or corrupted audio format. FFmpeg could not process '{filename}'. "
                           f"Try re-encoding as MP3 320kbps or WAV."
                )
            
            # Try loading the converted file
            try:
                y, sr = librosa.load(wav_path, sr=22050, duration=300)
                analysis_path = wav_path
                logger.info(f"Successfully loaded converted file: {len(y)} samples")
            except Exception as conv_load_error:
                raise HTTPException(
                    status_code=400,
                    detail=f"Audio file could not be decoded even after conversion. "
                           f"Error: {str(conv_load_error)[:100]}"
                )
        
        if len(y) == 0:
            raise HTTPException(status_code=400, detail="Audio file appears to be empty or contains no audio data")
        
        duration = librosa.get_duration(y=y, sr=sr)
        logger.info(f"Audio loaded: {len(y)} samples, {duration:.2f}s duration")
        
        if duration < 1.0:
            raise HTTPException(status_code=400, detail=f"Audio file is too short ({duration:.1f}s). Minimum 1 second required.")
        
        if duration > 600:  # More than 10 minutes
            logger.warning(f"Long audio file: {duration:.0f}s, truncating to 5 minutes")
        
        # Detect tempo (BPM) and beats with error handling
        try:
            tempo, beat_frames = librosa.beat.beat_track(y=y, sr=sr)
            logger.info(f"Beat detection successful: tempo={tempo}, {len(beat_frames)} beats")
        except Exception as beat_error:
            logger.warning(f"Beat detection failed for {filename}: {beat_error}")
            # Fallback: use onset detection
            try:
                onset_frames = librosa.onset.onset_detect(y=y, sr=sr)
                beat_frames = onset_frames
                # Estimate tempo from onsets
                if len(onset_frames) > 1:
                    onset_times = librosa.frames_to_time(onset_frames, sr=sr)
                    intervals = np.diff(onset_times)
                    if len(intervals) > 0 and np.mean(intervals) > 0:
                        tempo = 60.0 / np.mean(intervals)
                    else:
                        tempo = 120.0
                else:
                    tempo = 120.0
                logger.info(f"Fallback onset detection: tempo={tempo}, {len(beat_frames)} onsets")
            except Exception as onset_error:
                logger.error(f"Both beat and onset detection failed: {onset_error}")
                raise HTTPException(
                    status_code=400,
                    detail=f"BPM detection failed for '{filename}'. The audio may be too quiet, "
                           f"have no clear rhythm, or be corrupted. Try a different file."
                )
        
        # Handle numpy array tempo (librosa can return array)
        if isinstance(tempo, np.ndarray):
            bpm = float(tempo[0]) if len(tempo) > 0 else 120.0
        else:
            bpm = float(tempo) if tempo and tempo > 0 else 120.0
        
        # Ensure BPM is in reasonable range (60-200 typical for music)
        original_bpm = bpm
        if bpm < 20:
            bpm = bpm * 4
        elif bpm < 40:
            bpm = bpm * 2
        elif bpm > 300:
            bpm = bpm / 2
        
        if bpm != original_bpm:
            logger.info(f"BPM adjusted: {original_bpm:.1f} -> {bpm:.1f}")
        
        # Convert beat frames to timestamps (in seconds)
        beat_timestamps = librosa.frames_to_time(beat_frames, sr=sr).tolist()
        
        # Calculate RMS loudness in dB for gain normalization
        rms = librosa.feature.rms(y=y)[0]
        rms_mean = np.mean(rms)
        rms_db = float(20 * np.log10(rms_mean + 1e-10))  # Add small value to avoid log(0)
        
        logger.info(f"Analysis complete: {filename}, BPM={bpm:.1f}, beats={len(beat_timestamps)}, duration={duration:.1f}s, rms={rms_db:.1f}dB")
        
        return AudioAnalysis(
            filename=filename,
            bpm=round(bpm, 2),
            beat_count=len(beat_timestamps),
            duration=round(duration, 2),
            beat_timestamps=beat_timestamps,
            rms_db=round(rms_db, 2)
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Unexpected error analyzing {filename}: {type(e).__name__}: {str(e)}")
        raise HTTPException(
            status_code=500, 
            detail=f"Analysis failed for '{filename}': {type(e).__name__} - {str(e)[:150]}"
        )
    finally:
        # Clean up converted file if created
        if wav_path and os.path.exists(wav_path):
            try:
                os.remove(wav_path)
            except:
                pass


def apply_power_stop(segment: AudioSegment, duration_ms: int = 800) -> AudioSegment:
    """
    Apply vinyl brake (Power Stop) using RAW SAMPLE STRETCHING.
    
    NO FFmpeg filters, NO rubberband, NO pitch compensation.
    Just raw sample interpolation - exactly like a real turntable motor losing power.
    
    How it works:
    - Converts audio to numpy array
    - Applies progressive time-stretching by interpolating samples
    - Pitch drops NATURALLY with speed (no artificial processing)
    - Single continuous operation (no segmentation = no metallic artifacts)
    
    Args:
        segment: Audio segment to apply effect to
        duration_ms: Duration of the brake effect (default 800ms)
    
    Returns:
        AudioSegment with authentic vinyl brake effect
    """
    if len(segment) <= duration_ms:
        duration_ms = len(segment) - 100
        if duration_ms <= 0:
            return segment
    
    # Split: keep beginning untouched, process only the brake section
    untouched_part = segment[:-duration_ms]
    brake_part = segment[-duration_ms:]
    
    # Convert brake section to numpy array
    samples = np.array(brake_part.get_array_of_samples(), dtype=np.float64)
    sample_rate = brake_part.frame_rate
    channels = brake_part.channels
    
    if channels == 2:
        # Reshape stereo: [L, R, L, R, ...] -> [[L, R], [L, R], ...]
        samples = samples.reshape((-1, 2))
    
    num_input_samples = len(samples)
    
    # Calculate output length based on slowdown curve
    # We want the audio to gradually slow from 1.0x to ~0.1x speed
    # This means we need MORE output samples than input samples
    
    # Build a speed curve: starts at 1.0, ends at 0.1
    # Use a smooth polynomial curve for natural feel
    t = np.linspace(0, 1, num_input_samples)
    
    # Quadratic slowdown: speed = 1.0 - 0.9 * t^1.5
    # This gives a natural motor-losing-power feel
    speed_curve = 1.0 - 0.9 * np.power(t, 1.5)
    speed_curve = np.maximum(speed_curve, 0.1)  # Minimum speed 0.1x
    
    # Calculate cumulative time: integral of 1/speed gives us position mapping
    # dt_output[i] = dt_input / speed[i]
    # So output position = integral(1/speed) from 0 to input_position
    inverse_speed = 1.0 / speed_curve
    cumulative_time = np.cumsum(inverse_speed)
    cumulative_time = cumulative_time / cumulative_time[-1]  # Normalize to 0-1
    
    # Total output samples: input_samples * average_stretch_factor
    avg_stretch = np.mean(inverse_speed)
    num_output_samples = int(num_input_samples * avg_stretch)
    
    # Create output time indices
    output_t = np.linspace(0, 1, num_output_samples)
    
    # Map output positions back to input positions using inverse of cumulative_time
    # This tells us: for each output sample, which input sample does it come from?
    input_positions = np.interp(output_t, cumulative_time, np.linspace(0, num_input_samples - 1, num_input_samples))
    
    # Interpolate samples (this is the actual slowdown - no filtering!)
    if channels == 2:
        output_left = np.interp(input_positions, np.arange(num_input_samples), samples[:, 0])
        output_right = np.interp(input_positions, np.arange(num_input_samples), samples[:, 1])
        output_samples = np.column_stack([output_left, output_right])
        output_samples = output_samples.flatten()
    else:
        output_samples = np.interp(input_positions, np.arange(num_input_samples), samples)
    
    # Apply gentle volume fade (100% -> 60%) to simulate motor losing energy
    fade_curve = np.linspace(1.0, 0.6, num_output_samples)
    if channels == 2:
        fade_curve = np.repeat(fade_curve, 2)
    output_samples = output_samples * fade_curve
    
    # Convert back to int16
    output_samples = np.clip(output_samples, -32768, 32767).astype(np.int16)
    
    # Create new AudioSegment
    brake_result = AudioSegment(
        output_samples.tobytes(),
        frame_rate=sample_rate,
        sample_width=2,
        channels=channels
    )
    
    # Apply very short fade at junction to avoid click
    if len(untouched_part) > 20:
        untouched_part = untouched_part.fade_out(20)
    if len(brake_result) > 20:
        brake_result = brake_result.fade_in(20)
    
    logger.info(f"⚡ Power Stop (raw): {duration_ms}ms brake, {num_input_samples} → {num_output_samples} samples (no filters)")
    return untouched_part + brake_result


def apply_beat_drop(segment: AudioSegment, duration_ms: int = 2000, boost_db: float = 6.0, cutoff_hz: int = 150) -> AudioSegment:
    """
    Apply Beat Drop effect: +6dB bass boost below 150Hz at the start of Track 2.
    
    Uses a low-pass Butterworth filter to isolate bass frequencies,
    boosts them, then mixes back with the original.
    
    Args:
        segment: Audio segment to apply effect to
        duration_ms: Duration to apply the effect (default 2000ms = first 2 seconds)
        boost_db: Amount of bass boost in dB (default +6dB)
        cutoff_hz: Frequency cutoff for bass (default 150Hz)
    
    Returns:
        AudioSegment with bass-boosted beginning
    """
    if len(segment) < 100:
        return segment
    
    # Apply only to the first duration_ms
    apply_duration = min(duration_ms, len(segment))
    
    # Split: effect portion + untouched rest
    effect_part = segment[:apply_duration]
    remaining_part = segment[apply_duration:] if apply_duration < len(segment) else AudioSegment.empty()
    
    # Convert to numpy array
    samples = np.array(effect_part.get_array_of_samples(), dtype=np.float64)
    sample_rate = effect_part.frame_rate
    channels = effect_part.channels
    
    # Normalize to -1 to 1
    samples = samples / 32768.0
    
    if channels == 2:
        # Process stereo: reshape and process each channel
        samples = samples.reshape((-1, 2))
        boosted_samples = np.zeros_like(samples)
        
        for ch in range(2):
            channel_samples = samples[:, ch]
            boosted_samples[:, ch] = _apply_bass_boost(channel_samples, sample_rate, cutoff_hz, boost_db)
        
        # Flatten back
        boosted_samples = boosted_samples.flatten()
    else:
        boosted_samples = _apply_bass_boost(samples, sample_rate, cutoff_hz, boost_db)
    
    # Convert back to int16
    boosted_samples = np.clip(boosted_samples * 32768.0, -32768, 32767).astype(np.int16)
    
    # Create AudioSegment
    boosted_result = AudioSegment(
        data=boosted_samples.tobytes(),
        frame_rate=sample_rate,
        sample_width=2,
        channels=channels
    )
    
    # Smooth transition to avoid click at junction
    if len(boosted_result) > 50 and len(remaining_part) > 50:
        boosted_result = boosted_result.fade_out(50)
        remaining_part = remaining_part.fade_in(50)
    
    logger.info(f"💥 Beat Drop: +{boost_db}dB bass boost below {cutoff_hz}Hz for {apply_duration}ms")
    return boosted_result + remaining_part


def _apply_bass_boost(samples: np.ndarray, sample_rate: int, cutoff_hz: int, boost_db: float) -> np.ndarray:
    """
    Helper function to apply bass boost to a single channel.
    Uses a low-pass Butterworth filter to isolate bass, boosts it, and adds back.
    
    Args:
        samples: 1D numpy array of audio samples
        sample_rate: Audio sample rate
        cutoff_hz: Low-pass filter cutoff frequency
        boost_db: Bass boost amount in dB
    
    Returns:
        Boosted audio samples
    """
    # Design low-pass Butterworth filter (2nd order)
    nyquist = sample_rate / 2
    normalized_cutoff = cutoff_hz / nyquist
    
    # Clamp to valid range (0, 1)
    normalized_cutoff = min(0.99, max(0.01, normalized_cutoff))
    
    # Create filter (second-order sections for numerical stability)
    sos = butter(2, normalized_cutoff, btype='low', output='sos')
    
    # Extract bass frequencies
    bass_only = sosfilt(sos, samples)
    
    # Calculate boost factor from dB
    boost_factor = 10 ** (boost_db / 20) - 1  # -1 because we add to original
    
    # Apply boost: original + boosted_bass
    boosted = samples + bass_only * boost_factor
    
    # Soft clip to prevent distortion
    boosted = np.tanh(boosted * 0.8) / 0.8  # Gentle compression
    
    return boosted


def apply_high_pass(segment: AudioSegment, duration_ms: int = 2000, cutoff_hz: int = 500, fade_in_cutoff: bool = True) -> AudioSegment:
    """
    Apply High-Pass Filter effect: Cut frequencies below cutoff_hz at the start of transition.
    
    Creates a "radio" or "thin" sound that gradually opens up to full frequency.
    This is commonly used in DJ transitions to create tension before the drop.
    
    Args:
        segment: Audio segment to apply effect to
        duration_ms: Duration to apply the effect (default 2000ms = first 2 seconds)
        cutoff_hz: Frequency cutoff for high-pass (default 500Hz)
        fade_in_cutoff: If True, cutoff frequency gradually decreases (filter opens up)
    
    Returns:
        AudioSegment with high-pass filtered beginning
    """
    if len(segment) < 100:
        return segment
    
    # Apply only to the first duration_ms
    apply_duration = min(duration_ms, len(segment))
    
    # Split: effect portion + untouched rest
    effect_part = segment[:apply_duration]
    remaining_part = segment[apply_duration:] if apply_duration < len(segment) else AudioSegment.empty()
    
    # Convert to numpy array
    samples = np.array(effect_part.get_array_of_samples(), dtype=np.float64)
    sample_rate = effect_part.frame_rate
    channels = effect_part.channels
    
    # Normalize to -1 to 1
    samples = samples / 32768.0
    
    if channels == 2:
        # Process stereo: reshape and process each channel
        samples = samples.reshape((-1, 2))
        filtered_samples = np.zeros_like(samples)
        
        for ch in range(2):
            channel_samples = samples[:, ch]
            filtered_samples[:, ch] = _apply_high_pass_filter(channel_samples, sample_rate, cutoff_hz, fade_in_cutoff)
        
        # Flatten back
        filtered_samples = filtered_samples.flatten()
    else:
        filtered_samples = _apply_high_pass_filter(samples, sample_rate, cutoff_hz, fade_in_cutoff)
    
    # Convert back to int16
    filtered_samples = np.clip(filtered_samples * 32768.0, -32768, 32767).astype(np.int16)
    
    # Create AudioSegment
    filtered_result = AudioSegment(
        data=filtered_samples.tobytes(),
        frame_rate=sample_rate,
        sample_width=2,
        channels=channels
    )
    
    # Smooth transition to avoid click at junction
    if len(filtered_result) > 50 and len(remaining_part) > 50:
        filtered_result = filtered_result.fade_out(50)
        remaining_part = remaining_part.fade_in(50)
    
    logger.info(f"🔊 High-Pass: Cut below {cutoff_hz}Hz for {apply_duration}ms (fade_in={fade_in_cutoff})")
    return filtered_result + remaining_part


def _apply_high_pass_filter(samples: np.ndarray, sample_rate: int, cutoff_hz: int, fade_in_cutoff: bool) -> np.ndarray:
    """
    Helper function to apply high-pass filter to a single channel.
    
    Args:
        samples: 1D numpy array of audio samples
        sample_rate: Audio sample rate
        cutoff_hz: High-pass filter cutoff frequency
        fade_in_cutoff: If True, applies filter in segments with decreasing cutoff
    
    Returns:
        Filtered audio samples
    """
    nyquist = sample_rate / 2
    num_samples = len(samples)
    
    if fade_in_cutoff:
        # Process in segments with decreasing cutoff frequency
        # Creates a "filter sweep" effect that opens up gradually
        num_segments = 8
        segment_len = num_samples // num_segments
        output = np.zeros_like(samples)
        
        for i in range(num_segments):
            start = i * segment_len
            end = start + segment_len if i < num_segments - 1 else num_samples
            
            # Cutoff decreases from cutoff_hz to 50Hz (nearly full frequency)
            progress = i / (num_segments - 1) if num_segments > 1 else 0
            current_cutoff = cutoff_hz * (1 - progress * 0.9)  # 500 → 50Hz
            current_cutoff = max(50, current_cutoff)  # Minimum 50Hz
            
            normalized_cutoff = current_cutoff / nyquist
            normalized_cutoff = min(0.99, max(0.01, normalized_cutoff))
            
            # Create high-pass filter
            sos = butter(2, normalized_cutoff, btype='high', output='sos')
            
            # Apply filter to segment
            output[start:end] = sosfilt(sos, samples[start:end])
        
        # Smooth transitions between segments
        for i in range(1, num_segments):
            start = i * segment_len
            if start < num_samples:
                # Small crossfade (100 samples) to avoid clicks
                fade_len = min(100, segment_len // 4)
                if start + fade_len < num_samples and start - fade_len >= 0:
                    for j in range(fade_len):
                        alpha = j / fade_len
                        # Blend the junction
                        if start + j < num_samples:
                            output[start + j] = output[start + j] * alpha + output[start - fade_len + j] * (1 - alpha) * 0.3
        
        return output
    else:
        # Simple high-pass filter (no sweep)
        normalized_cutoff = cutoff_hz / nyquist
        normalized_cutoff = min(0.99, max(0.01, normalized_cutoff))
        
        sos = butter(2, normalized_cutoff, btype='high', output='sos')
        return sosfilt(sos, samples)
    """
    Time-stretch audio using pyrubberband for pitch-preserving speed change.
    Matches browser playbackRate behavior where pitch stays constant.
    
    Args:
        segment: Audio segment to stretch
        speed: Playback speed (1.0 = normal, 2.0 = double speed, 0.5 = half speed)
        preserve_pitch: If True, pitch stays constant. If False, pitch changes with speed (vinyl effect)
    
    Returns:
        Time-stretched AudioSegment
    """
    if abs(speed - 1.0) < 0.01:
        return segment  # No change needed
    
    # Convert to numpy array
    samples = np.array(segment.get_array_of_samples())
    if segment.channels == 2:
        samples = samples.reshape((-1, 2))
    samples = samples.astype(np.float32) / 32768.0
    
    try:
        if preserve_pitch:
            # Pitch-preserving time stretch (like browser playbackRate)
            stretched = pyrb.time_stretch(samples, segment.frame_rate, speed)
        else:
            # Speed change WITH pitch change (vinyl effect)
            # When speed < 1.0, pitch drops (like slowing vinyl)
            stretched = pyrb.pitch_shift(samples, segment.frame_rate, 12 * np.log2(speed))
            # Also adjust the length
            new_length = int(len(samples) / speed)
            if len(stretched) > new_length:
                stretched = stretched[:new_length]
    except Exception as e:
        logger.warning(f"Pyrubberband failed: {e}, using fallback")
        # Fallback: simple resampling (changes pitch with speed)
        new_length = int(len(samples) / speed)
        stretched = np.interp(
            np.linspace(0, len(samples) - 1, new_length),
            np.arange(len(samples)),
            samples.flatten() if segment.channels == 1 else samples[:, 0]
        )
        if segment.channels == 2:
            stretched = np.column_stack([stretched, stretched])
    
    # Convert back to int16
    stretched = (stretched * 32768.0).astype(np.int16)
    
    # Create new AudioSegment
    return AudioSegment(
        stretched.tobytes(),
        frame_rate=segment.frame_rate,
        sample_width=2,
        channels=segment.channels
    )


def calculate_sync_score(beats1: List[float], beats2: List[float], threshold_ms: int = SYNC_THRESHOLD_MS) -> tuple:
    """
    Compare two beat grids and calculate sync score.
    Returns (sync_score, aligned_beats, total_beats_compared)
    """
    threshold_sec = threshold_ms / 1000.0
    
    # Use the shorter beat list as reference
    if len(beats1) == 0 or len(beats2) == 0:
        return 0.0, 0, 0
    
    # Compare beat alignment
    aligned_beats = 0
    total_compared = min(len(beats1), len(beats2))
    
    # For each beat in the shorter list, find the closest beat in the longer list
    ref_beats = beats1 if len(beats1) <= len(beats2) else beats2
    compare_beats = beats2 if len(beats1) <= len(beats2) else beats1
    
    for ref_beat in ref_beats:
        # Find the closest beat in compare_beats
        min_diff = float('inf')
        for comp_beat in compare_beats:
            diff = abs(ref_beat - comp_beat)
            if diff < min_diff:
                min_diff = diff
        
        # Check if within threshold
        if min_diff <= threshold_sec:
            aligned_beats += 1
    
    sync_score = (aligned_beats / total_compared) * 100 if total_compared > 0 else 0.0
    return round(sync_score, 2), aligned_beats, total_compared


def detect_vocal_segments(file_path: str, segment_duration: float = 0.5) -> List[dict]:
    """
    Detect vocal energy in audio segments using harmonic-percussive separation.
    Returns list of segments with their vocal energy levels.
    """
    try:
        y, sr = librosa.load(file_path, sr=22050, duration=300)
        duration = librosa.get_duration(y=y, sr=sr)
        
        # Harmonic-percussive source separation (harmonic = vocals/melody)
        y_harmonic, y_percussive = librosa.effects.hpss(y)
        
        # Calculate RMS energy for harmonic component (vocal proxy)
        hop_length = int(sr * segment_duration)
        harmonic_rms = librosa.feature.rms(y=y_harmonic, hop_length=hop_length)[0]
        
        # Normalize to 0-1 range
        if harmonic_rms.max() > 0:
            harmonic_rms = harmonic_rms / harmonic_rms.max()
        
        # Create segments with timestamps and vocal energy
        segments = []
        for i, energy in enumerate(harmonic_rms):
            timestamp = i * segment_duration
            if timestamp < duration:
                # Classify vocal intensity
                vocal_intensity = "high" if energy > 0.6 else "medium" if energy > 0.3 else "low"
                segments.append({
                    "timestamp": round(timestamp, 2),
                    "vocal_energy": round(float(energy), 3),
                    "intensity": vocal_intensity
                })
        
        return segments
    except Exception as e:
        logger.error(f"Error detecting vocals: {str(e)}")
        return []


class VocalSegment(BaseModel):
    timestamp: float
    vocal_energy: float
    intensity: str


class VocalAnalysis(BaseModel):
    model_config = ConfigDict(extra="ignore")
    
    filename: str
    duration: float
    segments: List[VocalSegment]
    first_vocal_timestamp: Optional[float] = None  # When significant vocals start


# Routes
@api_router.get("/")
async def root():
    return {"message": "Medley Audio Analysis API"}


@api_router.post("/analyze/single", response_model=AudioAnalysis)
async def analyze_single_track(file: UploadFile = File(...)):
    """Analyze a single audio file for BPM and beat grid."""
    
    # 🔒 CRITICAL: Verify environment before EVERY upload
    ensure_environment()
    
    # Validate file type
    if not file.filename.lower().endswith(('.mp3', '.wav', '.ogg', '.flac', '.m4a')):
        raise HTTPException(status_code=400, detail="Invalid file type. Supported: MP3, WAV, OGG, FLAC, M4A")
    
    # Read file content
    content = await file.read()
    
    # Validate file size
    if len(content) > MAX_FILE_SIZE:
        raise HTTPException(status_code=400, detail=f"File size exceeds {MAX_FILE_SIZE // (1024*1024)}MB limit")
    
    # Save to safe temp file (bypasses filename encoding issues)
    tmp_path = get_safe_temp_path(file.filename)
    try:
        with open(tmp_path, 'wb') as f:
            f.write(content)
        logger.info(f"Saved upload as: {tmp_path} (original: {file.filename})")
        
        analysis = analyze_audio(tmp_path, file.filename)
        return analysis
    finally:
        # Clean up temp file
        if os.path.exists(tmp_path):
            os.remove(tmp_path)


@api_router.post("/analyze/compare", response_model=SyncResult)
async def analyze_and_compare(
    file1: UploadFile = File(...),
    file2: UploadFile = File(...)
):
    """Analyze two audio files and compare their beat grids."""
    
    # 🔒 CRITICAL: Verify environment before EVERY upload
    ensure_environment()
    
    # Validate file types
    for f in [file1, file2]:
        if not f.filename.lower().endswith(('.mp3', '.wav', '.ogg', '.flac', '.m4a')):
            raise HTTPException(status_code=400, detail=f"Invalid file type for {f.filename}. Supported: MP3, WAV, OGG, FLAC, M4A")
    
    # Read file contents
    content1 = await file1.read()
    content2 = await file2.read()
    
    # Validate file sizes
    for content, fname in [(content1, file1.filename), (content2, file2.filename)]:
        if len(content) > MAX_FILE_SIZE:
            raise HTTPException(status_code=400, detail=f"File {fname} exceeds {MAX_FILE_SIZE // (1024*1024)}MB limit")
    
    # Save to safe temp files (bypasses filename encoding issues)
    tmp_paths = []
    try:
        tmp_path1 = get_safe_temp_path(file1.filename, track_num=1)
        with open(tmp_path1, 'wb') as f:
            f.write(content1)
        tmp_paths.append(tmp_path1)
        logger.info(f"Saved track 1 as: {tmp_path1} (original: {file1.filename})")
        
        tmp_path2 = get_safe_temp_path(file2.filename, track_num=2)
        with open(tmp_path2, 'wb') as f:
            f.write(content2)
        tmp_paths.append(tmp_path2)
        logger.info(f"Saved track 2 as: {tmp_path2} (original: {file2.filename})")
        
        # Analyze both tracks
        analysis1 = analyze_audio(tmp_paths[0], file1.filename)
        analysis2 = analyze_audio(tmp_paths[1], file2.filename)
        
        # Calculate sync score
        sync_score, aligned_beats, total_compared = calculate_sync_score(
            analysis1.beat_timestamps,
            analysis2.beat_timestamps,
            SYNC_THRESHOLD_MS
        )
        
        # Determine status (green if >= 70% aligned)
        status = "green" if sync_score >= 70 else "red"
        
        result = SyncResult(
            track1=analysis1,
            track2=analysis2,
            sync_score=sync_score,
            status=status,
            aligned_beats=aligned_beats,
            total_beats_compared=total_compared,
            threshold_ms=SYNC_THRESHOLD_MS
        )
        
        # Store analysis record in MongoDB
        record = AnalysisRecord(
            track1_filename=file1.filename,
            track2_filename=file2.filename,
            track1_bpm=analysis1.bpm,
            track2_bpm=analysis2.bpm,
            sync_score=sync_score,
            status=status
        )
        doc = record.model_dump()
        doc['timestamp'] = doc['timestamp'].isoformat()
        await db.analysis_records.insert_one(doc)
        
        return result
        
    finally:
        # Clean up temp files
        for path in tmp_paths:
            if os.path.exists(path):
                os.remove(path)


@api_router.post("/analyze/vocals", response_model=VocalAnalysis)
async def analyze_vocals(file: UploadFile = File(...)):
    """
    Analyze audio file for vocal segments.
    Used for Auto-Mute feature to detect when vocals begin.
    """
    # 🔒 CRITICAL: Verify environment before EVERY upload
    ensure_environment()
    
    if not file.filename.lower().endswith(('.mp3', '.wav', '.ogg', '.flac', '.m4a')):
        raise HTTPException(status_code=400, detail="Invalid file type")
    
    content = await file.read()
    if len(content) > MAX_FILE_SIZE:
        raise HTTPException(status_code=400, detail="File exceeds size limit")
    
    # Save to safe temp file (bypasses filename encoding issues)
    tmp_path = get_safe_temp_path(file.filename)
    try:
        with open(tmp_path, 'wb') as f:
            f.write(content)
        logger.info(f"Saved vocals analysis as: {tmp_path} (original: {file.filename})")
        # Get duration
        y, sr = librosa.load(tmp_path, sr=22050, duration=300)
        duration = librosa.get_duration(y=y, sr=sr)
        
        # Detect vocal segments
        segments = detect_vocal_segments(tmp_path)
        
        # Find first significant vocal timestamp (energy > 0.5)
        first_vocal = None
        for seg in segments:
            if seg['vocal_energy'] > 0.5:
                first_vocal = seg['timestamp']
                break
        
        return VocalAnalysis(
            filename=file.filename,
            duration=round(duration, 2),
            segments=[VocalSegment(**s) for s in segments],
            first_vocal_timestamp=first_vocal
        )
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)


@api_router.get("/history", response_model=List[AnalysisRecord])
async def get_analysis_history():
    """Get recent analysis history."""
    records = await db.analysis_records.find({}, {"_id": 0}).sort("timestamp", -1).limit(20).to_list(20)
    
    for record in records:
        if isinstance(record.get('timestamp'), str):
            record['timestamp'] = datetime.fromisoformat(record['timestamp'])
    
    return records


@api_router.get("/health")
async def health_check():
    """Health check endpoint with environment verification."""
    env_ok = ensure_environment()
    ffmpeg_ok = os.path.exists(FFMPEG_PATH)
    uploads_ok = UPLOADS_DIR.exists()
    
    return {
        "status": "healthy" if (env_ok and ffmpeg_ok and uploads_ok) else "degraded",
        "service": "medley-audio-analysis",
        "environment": {
            "ffmpeg": ffmpeg_ok,
            "ffmpeg_path": FFMPEG_PATH,
            "uploads_dir": str(UPLOADS_DIR),
            "uploads_exists": uploads_ok
        }
    }


# =============================================================================
# 🎵 DEMUCS STEM SEPARATION ENDPOINTS
# =============================================================================

from fastapi.staticfiles import StaticFiles

# Import Demucs engine
try:
    from demucs_engine import separate_stems, create_magic_mix, STEMS_DIR
    DEMUCS_AVAILABLE = True
    logger.info("✅ Demucs engine loaded")
except ImportError as e:
    DEMUCS_AVAILABLE = False
    logger.warning(f"⚠️ Demucs not available: {e}")


@api_router.post("/stems/separate")
async def separate_audio_stems(
    file: UploadFile = File(...),
    track_id: str = Form(...)
):
    """
    🎵 Separate audio file into stems using Demucs.
    Returns URLs to the separated stems (vocals, drums, bass, other).
    """
    if not DEMUCS_AVAILABLE:
        raise HTTPException(status_code=503, detail="Demucs engine not available")
    
    ensure_environment()
    
    # Validate file
    if not file.filename.lower().endswith(('.mp3', '.wav', '.ogg', '.flac', '.m4a')):
        raise HTTPException(status_code=400, detail="Invalid file type")
    
    content = await file.read()
    if len(content) > MAX_FILE_SIZE:
        raise HTTPException(status_code=400, detail="File too large")
    
    # Save temp file
    tmp_path = get_safe_temp_path(file.filename)
    try:
        with open(tmp_path, 'wb') as f:
            f.write(content)
        
        logger.info(f"🎵 Starting stem separation for {file.filename} (track_id: {track_id})")
        
        # Separate stems
        stems = separate_stems(tmp_path, track_id)
        
        if stems is None:
            raise HTTPException(status_code=500, detail="Stem separation failed")
        
        # Convert paths to URLs
        stem_urls = {}
        for stem_name, stem_path in stems.items():
            # Create relative URL
            rel_path = Path(stem_path).relative_to(STEMS_DIR)
            stem_urls[stem_name] = f"/api/stems/audio/{rel_path}"
        
        return {
            "success": True,
            "track_id": track_id,
            "stems": stem_urls
        }
        
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)


@api_router.get("/stems/audio/{path:path}")
async def serve_stem_audio(path: str):
    """Serve separated stem audio files."""
    if not DEMUCS_AVAILABLE:
        raise HTTPException(status_code=503, detail="Demucs not available")
    
    file_path = STEMS_DIR / path
    
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Stem not found")
    
    # Security check - ensure path is within STEMS_DIR
    try:
        file_path.resolve().relative_to(STEMS_DIR.resolve())
    except ValueError:
        raise HTTPException(status_code=403, detail="Access denied")
    
    return StreamingResponse(
        open(file_path, 'rb'),
        media_type="audio/wav",
        headers={
            "Content-Disposition": f'inline; filename="{file_path.name}"',
            "Accept-Ranges": "bytes"
        }
    )


# =============================================================================
# 🎛️ ASYNC MAGIC MIX - Non-blocking with status polling
# =============================================================================

def run_magic_mix_job(
    job_id: str,
    tmp_path1: str,
    tmp_path2: str,
    apply_beat_drop: bool,
    apply_high_pass: bool
):
    """
    Background job to run the full Magic Mix pipeline.
    Updates job status in processing_jobs dict.
    """
    import time
    timestamp = int(time.time() * 1000)
    
    try:
        processing_jobs[job_id]["status"] = "separating_track1"
        processing_jobs[job_id]["progress"] = 10
        logger.info(f"[{job_id}] Step 1/4: Separating Track 1...")
        
        track1_id = f"magic_t1_{timestamp}"
        stems1 = separate_stems(tmp_path1, track1_id)
        
        if stems1 is None:
            processing_jobs[job_id]["status"] = "error"
            processing_jobs[job_id]["error"] = "Track 1 stem separation failed"
            return
        
        processing_jobs[job_id]["status"] = "separating_track2"
        processing_jobs[job_id]["progress"] = 40
        logger.info(f"[{job_id}] Step 2/4: Separating Track 2...")
        
        track2_id = f"magic_t2_{timestamp}"
        stems2 = separate_stems(tmp_path2, track2_id)
        
        if stems2 is None:
            processing_jobs[job_id]["status"] = "error"
            processing_jobs[job_id]["error"] = "Track 2 stem separation failed"
            return
        
        processing_jobs[job_id]["status"] = "mixing"
        processing_jobs[job_id]["progress"] = 70
        logger.info(f"[{job_id}] Step 3/4: Creating Magic Mix...")
        
        mix_id = f"magic_mix_{timestamp}"
        output_path = STEMS_DIR / f"{mix_id}.wav"
        
        result = create_magic_mix(stems1, stems2, str(output_path))
        
        if not result:
            processing_jobs[job_id]["status"] = "error"
            processing_jobs[job_id]["error"] = "Magic Mix creation failed"
            return
        
        # Apply effects
        processing_jobs[job_id]["status"] = "applying_effects"
        processing_jobs[job_id]["progress"] = 85
        logger.info(f"[{job_id}] Step 4/4: Applying effects...")
        
        if apply_beat_drop and os.path.exists(output_path):
            mix_audio = AudioSegment.from_wav(str(output_path))
            mix_with_effect = apply_beat_drop_func(mix_audio, duration_ms=2000, boost_db=6.0, cutoff_hz=150)
            mix_with_effect.export(str(output_path), format='wav')
            logger.info(f"[{job_id}] Beat Drop applied")
        
        if apply_high_pass and os.path.exists(output_path):
            mix_audio = AudioSegment.from_wav(str(output_path))
            mix_with_effect = apply_high_pass_func(mix_audio, duration_ms=2000, cutoff_hz=500, fade_in_cutoff=True)
            mix_with_effect.export(str(output_path), format='wav')
            logger.info(f"[{job_id}] High-Pass applied")
        
        # Copy to external directory
        external_uploads_dir = Path("/root/medley/uploads")
        external_uploads_dir.mkdir(parents=True, exist_ok=True)
        
        external_wav_path = external_uploads_dir / f"{mix_id}.wav"
        external_mp3_path = external_uploads_dir / f"{mix_id}.mp3"
        
        shutil.copy(str(output_path), str(external_wav_path))
        logger.info(f"[{job_id}] Copied WAV to: {external_wav_path}")
        
        # Also copy to /app/backend/uploads/ as backup location
        backend_wav_path = UPLOADS_DIR / f"{mix_id}.wav"
        backend_mp3_path = UPLOADS_DIR / f"{mix_id}.mp3"
        shutil.copy(str(output_path), str(backend_wav_path))
        logger.info(f"[{job_id}] Copied WAV to backup: {backend_wav_path}")
        
        try:
            final_audio = AudioSegment.from_wav(str(output_path))
            final_audio.export(str(external_mp3_path), format='mp3', bitrate='320k')
            logger.info(f"[{job_id}] Created MP3: {external_mp3_path}")
            
            # Also save MP3 to backup location
            final_audio.export(str(backend_mp3_path), format='mp3', bitrate='320k')
            logger.info(f"[{job_id}] Created MP3 backup: {backend_mp3_path}")
        except Exception as mp3_error:
            logger.warning(f"[{job_id}] MP3 conversion failed: {mp3_error}")
        
        # Build response
        stem1_urls = {name: f"/api/stems/audio/{Path(path).relative_to(STEMS_DIR)}" for name, path in stems1.items()}
        stem2_urls = {name: f"/api/stems/audio/{Path(path).relative_to(STEMS_DIR)}" for name, path in stems2.items()}
        
        processing_jobs[job_id]["status"] = "completed"
        processing_jobs[job_id]["progress"] = 100
        processing_jobs[job_id]["result"] = {
            "success": True,
            "mix_id": mix_id,
            "mix_url": f"/api/stems/audio/{mix_id}.wav",
            "external_path_wav": str(external_wav_path),
            "external_path_mp3": str(external_mp3_path),
            "track1_stems": stem1_urls,
            "track2_stems": stem2_urls,
            "beat_drop_applied": apply_beat_drop,
            "high_pass_applied": apply_high_pass
        }
        logger.info(f"[{job_id}] ✅ Job completed successfully")
        
    except Exception as e:
        logger.error(f"[{job_id}] Job failed: {e}")
        logger.error(traceback.format_exc())
        processing_jobs[job_id]["status"] = "error"
        processing_jobs[job_id]["error"] = str(e)
    
    finally:
        # Cleanup temp files
        if tmp_path1 and os.path.exists(tmp_path1):
            os.remove(tmp_path1)
        if tmp_path2 and os.path.exists(tmp_path2):
            os.remove(tmp_path2)


# Alias functions for the background job (avoid name collision)
apply_beat_drop_func = None
apply_high_pass_func = None


@api_router.post("/stems/magic-mix-async")
async def magic_mix_async_start(
    background_tasks: BackgroundTasks,
    file1: UploadFile = File(...),
    file2: UploadFile = File(...),
    apply_beat_drop_effect: bool = Form(False),
    apply_high_pass_effect: bool = Form(False)
):
    """
    🎛️ Async Magic Mix - Returns immediately with a job_id for polling.
    
    Use GET /api/stems/job/{job_id} to check status.
    
    This endpoint:
    1. Saves uploaded files
    2. Starts background processing
    3. Returns immediately with job_id (< 2 seconds)
    
    The client should poll /api/stems/job/{job_id} until status is 'completed' or 'error'.
    """
    global apply_beat_drop_func, apply_high_pass_func
    apply_beat_drop_func = apply_beat_drop
    apply_high_pass_func = apply_high_pass
    
    if not DEMUCS_AVAILABLE:
        return JSONResponse(
            status_code=503,
            content={"success": False, "error": "Demucs not available"}
        )
    
    import time
    timestamp = int(time.time() * 1000)
    job_id = f"job_{timestamp}_{uuid.uuid4().hex[:8]}"
    
    try:
        # Save uploaded files
        ext1 = Path(file1.filename).suffix or '.mp3'
        ext2 = Path(file2.filename).suffix or '.mp3'
        tmp_path1 = os.path.join(UPLOADS_DIR, f"async_track1_{timestamp}{ext1}")
        tmp_path2 = os.path.join(UPLOADS_DIR, f"async_track2_{timestamp}{ext2}")
        
        content1 = await file1.read()
        content2 = await file2.read()
        
        with open(tmp_path1, 'wb') as f:
            f.write(content1)
        with open(tmp_path2, 'wb') as f:
            f.write(content2)
        
        logger.info(f"[{job_id}] Starting async Magic Mix job...")
        logger.info(f"[{job_id}] Track 1: {file1.filename} ({len(content1)} bytes)")
        logger.info(f"[{job_id}] Track 2: {file2.filename} ({len(content2)} bytes)")
        
        # Initialize job status
        processing_jobs[job_id] = {
            "status": "queued",
            "progress": 0,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "result": None,
            "error": None
        }
        
        # Start background task
        import threading
        thread = threading.Thread(
            target=run_magic_mix_job,
            args=(job_id, tmp_path1, tmp_path2, apply_beat_drop_effect, apply_high_pass_effect)
        )
        thread.start()
        
        return JSONResponse(
            status_code=202,
            content={
                "success": True,
                "job_id": job_id,
                "status": "queued",
                "message": "Job started. Poll /api/stems/job/{job_id} for status.",
                "poll_url": f"/api/stems/job/{job_id}"
            }
        )
        
    except Exception as e:
        logger.error(f"Failed to start async job: {e}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e)}
        )


@api_router.get("/stems/job/{job_id}")
async def get_job_status(job_id: str):
    """
    📊 Get the status of an async Magic Mix job.
    
    Returns:
        - status: queued | separating_track1 | separating_track2 | mixing | applying_effects | completed | error
        - progress: 0-100
        - result: Final result when status is 'completed'
        - error: Error message when status is 'error'
    """
    if job_id not in processing_jobs:
        return JSONResponse(
            status_code=404,
            content={"success": False, "error": f"Job {job_id} not found"}
        )
    
    job = processing_jobs[job_id]
    
    response = {
        "success": True,
        "job_id": job_id,
        "status": job["status"],
        "progress": job["progress"],
        "created_at": job["created_at"]
    }
    
    if job["status"] == "completed":
        response["result"] = job["result"]
    elif job["status"] == "error":
        response["error"] = job["error"]
    
    return JSONResponse(content=response)


@api_router.post("/stems/full-magic-mix")
async def full_magic_mix_endpoint(
    file1: UploadFile = File(...),
    file2: UploadFile = File(...),
    apply_beat_drop_effect: bool = Form(False),
    apply_high_pass_effect: bool = Form(False)
):
    """
    🎛️ Full Magic Mix Pipeline: Upload → Separate → Mix
    
    Complete workflow that:
    1. Receives two audio files
    2. Separates stems for both using Demucs
    3. Creates Magic Mix (T1 vocals + T1 drums + T2 other)
    4. Optionally applies Beat Drop effect (+6dB bass boost)
    5. Optionally applies High-Pass filter effect (cut below 500Hz)
    
    Returns:
        - mix_url: URL to download the final Magic Mix
        - track1_stems: URLs to Track 1 separated stems
        - track2_stems: URLs to Track 2 separated stems
    """
    if not DEMUCS_AVAILABLE:
        raise HTTPException(status_code=503, detail="Demucs not available")
    
    import time
    timestamp = int(time.time() * 1000)
    
    tmp_path1 = None
    tmp_path2 = None
    
    try:
        # Save uploaded files temporarily
        ext1 = Path(file1.filename).suffix or '.mp3'
        ext2 = Path(file2.filename).suffix or '.mp3'
        tmp_path1 = os.path.join(UPLOADS_DIR, f"magic_track1_{timestamp}{ext1}")
        tmp_path2 = os.path.join(UPLOADS_DIR, f"magic_track2_{timestamp}{ext2}")
        
        content1 = await file1.read()
        content2 = await file2.read()
        
        with open(tmp_path1, 'wb') as f:
            f.write(content1)
        with open(tmp_path2, 'wb') as f:
            f.write(content2)
        
        logger.info(f"🎛️ Full Magic Mix: Received {file1.filename} ({len(content1)} bytes) and {file2.filename} ({len(content2)} bytes)")
        
        # Step 1: Separate stems for Track 1
        logger.info("🎵 Step 1/3: Separating Track 1...")
        track1_id = f"magic_t1_{timestamp}"
        stems1 = separate_stems(tmp_path1, track1_id)
        
        if stems1 is None:
            raise HTTPException(status_code=500, detail="Track 1 stem separation failed")
        
        # Step 2: Separate stems for Track 2
        logger.info("🎵 Step 2/3: Separating Track 2...")
        track2_id = f"magic_t2_{timestamp}"
        stems2 = separate_stems(tmp_path2, track2_id)
        
        if stems2 is None:
            raise HTTPException(status_code=500, detail="Track 2 stem separation failed")
        
        # Step 3: Create Magic Mix
        logger.info("🎛️ Step 3/3: Creating Magic Mix...")
        mix_id = f"magic_mix_{timestamp}"
        output_path = STEMS_DIR / f"{mix_id}.wav"
        
        result = create_magic_mix(stems1, stems2, str(output_path))
        
        if not result:
            raise HTTPException(status_code=500, detail="Magic Mix creation failed")
        
        # Step 4 (Optional): Apply Beat Drop effect
        if apply_beat_drop_effect and os.path.exists(output_path):
            logger.info("💥 Applying Beat Drop effect to Magic Mix...")
            
            # Load the mix
            mix_audio = AudioSegment.from_wav(str(output_path))
            
            # Apply beat drop
            mix_with_effect = apply_beat_drop(mix_audio, duration_ms=2000, boost_db=6.0, cutoff_hz=150)
            
            # Save back
            mix_with_effect.export(str(output_path), format='wav')
            logger.info(f"💥 Beat Drop applied to Magic Mix: +6dB bass below 150Hz for first 2s")
        
        # Step 5 (Optional): Apply High-Pass filter effect
        if apply_high_pass_effect and os.path.exists(output_path):
            logger.info("🔊 Applying High-Pass filter effect to Magic Mix...")
            
            # Load the mix (or reload if Beat Drop was applied)
            mix_audio = AudioSegment.from_wav(str(output_path))
            
            # Apply high-pass filter
            mix_with_effect = apply_high_pass(mix_audio, duration_ms=2000, cutoff_hz=500, fade_in_cutoff=True)
            
            # Save back
            mix_with_effect.export(str(output_path), format='wav')
            logger.info(f"🔊 High-Pass applied to Magic Mix: cut below 500Hz for first 2s")
        
        # Copy final mix to /root/medley/uploads for Node.js frontend access
        external_uploads_dir = Path("/root/medley/uploads")
        external_uploads_dir.mkdir(parents=True, exist_ok=True)
        
        # Create both WAV and MP3 versions
        external_wav_path = external_uploads_dir / f"{mix_id}.wav"
        external_mp3_path = external_uploads_dir / f"{mix_id}.mp3"
        
        # Copy WAV
        shutil.copy(str(output_path), str(external_wav_path))
        logger.info(f"📁 Copied WAV to: {external_wav_path}")
        
        # Convert to MP3 for smaller file size
        try:
            final_audio = AudioSegment.from_wav(str(output_path))
            final_audio.export(str(external_mp3_path), format='mp3', bitrate='320k')
            logger.info(f"📁 Created MP3: {external_mp3_path}")
        except Exception as mp3_error:
            logger.warning(f"⚠️ MP3 conversion failed: {mp3_error}")
        
        # Build response URLs
        stem1_urls = {name: f"/api/stems/audio/{Path(path).relative_to(STEMS_DIR)}" for name, path in stems1.items()}
        stem2_urls = {name: f"/api/stems/audio/{Path(path).relative_to(STEMS_DIR)}" for name, path in stems2.items()}
        
        return {
            "success": True,
            "mix_id": mix_id,
            "mix_url": f"/api/stems/audio/{mix_id}.wav",
            "external_path_wav": str(external_wav_path),
            "external_path_mp3": str(external_mp3_path),
            "track1_stems": stem1_urls,
            "track2_stems": stem2_urls,
            "beat_drop_applied": apply_beat_drop_effect,
            "high_pass_applied": apply_high_pass_effect
        }
        
    finally:
        # Cleanup temp files
        if tmp_path1 and os.path.exists(tmp_path1):
            os.remove(tmp_path1)
        if tmp_path2 and os.path.exists(tmp_path2):
            os.remove(tmp_path2)


@api_router.post("/stems/magic-mix")
async def create_magic_mix_endpoint(
    track1_id: str = Form(...),
    track2_id: str = Form(...)
):
    """
    🎛️ Create a Magic Mix combining:
    - VOCALS from Track 1
    - DRUMS from Track 1
    - OTHER (instrumental) from Track 2
    """
    if not DEMUCS_AVAILABLE:
        raise HTTPException(status_code=503, detail="Demucs not available")
    
    # Find stems for both tracks
    track1_dir = None
    track2_dir = None
    
    for d in STEMS_DIR.iterdir():
        if d.is_dir():
            if d.name.startswith(track1_id):
                track1_dir = d
            elif d.name.startswith(track2_id):
                track2_dir = d
    
    if not track1_dir or not track2_dir:
        raise HTTPException(status_code=404, detail="Stems not found. Please separate tracks first.")
    
    # Build stem paths
    track1_stems = {
        'vocals': str(track1_dir / 'vocals.wav'),
        'drums': str(track1_dir / 'drums.wav'),
        'bass': str(track1_dir / 'bass.wav'),
        'other': str(track1_dir / 'other.wav')
    }
    track2_stems = {
        'vocals': str(track2_dir / 'vocals.wav'),
        'drums': str(track2_dir / 'drums.wav'),
        'bass': str(track2_dir / 'bass.wav'),
        'other': str(track2_dir / 'other.wav')
    }
    
    # Verify all stems exist
    for stem_path in list(track1_stems.values()) + list(track2_stems.values()):
        if not os.path.exists(stem_path):
            raise HTTPException(status_code=404, detail=f"Missing stem: {stem_path}")
    
    # Create mix
    mix_id = f"magic_mix_{track1_id}_{track2_id}"
    output_path = STEMS_DIR / f"{mix_id}.wav"
    
    result = create_magic_mix(track1_stems, track2_stems, str(output_path))
    
    if not result:
        raise HTTPException(status_code=500, detail="Magic Mix creation failed")
    
    return {
        "success": True,
        "mix_id": mix_id,
        "mix_url": f"/api/stems/audio/{mix_id}.wav"
    }


@api_router.get("/stems/status")
async def get_demucs_status():
    """Check Demucs availability and cached stems."""
    stems_count = 0
    cached_tracks = []
    
    if DEMUCS_AVAILABLE and STEMS_DIR.exists():
        for d in STEMS_DIR.iterdir():
            if d.is_dir():
                stems_count += 1
                cached_tracks.append(d.name)
    
    return {
        "demucs_available": DEMUCS_AVAILABLE,
        "stems_dir": str(STEMS_DIR) if DEMUCS_AVAILABLE else None,
        "cached_tracks": cached_tracks,
        "cache_count": stems_count
    }


# =============================================================================
# 📥 DOWNLOAD ENDPOINTS - For Node.js server files
# =============================================================================

@api_router.get("/download/index.js")
async def download_nodejs_index():
    """Serve the Node.js index.js file for external servers."""
    nodejs_path = Path("/app/node_server/index.js")
    if not nodejs_path.exists():
        raise HTTPException(status_code=404, detail="Node.js index.js not found")
    
    return StreamingResponse(
        open(nodejs_path, 'rb'),
        media_type="application/javascript",
        headers={
            "Content-Disposition": "attachment; filename=index.js"
        }
    )


@api_router.get("/download/index.html")
async def download_nodejs_html():
    """Serve the Node.js public/index.html file for external servers."""
    html_path = Path("/app/node_server/public/index.html")
    if not html_path.exists():
        raise HTTPException(status_code=404, detail="Node.js index.html not found")
    
    return StreamingResponse(
        open(html_path, 'rb'),
        media_type="text/html",
        headers={
            "Content-Disposition": "attachment; filename=index.html"
        }
    )


class ExportRequest(BaseModel):
    track1_start: float  # Start time in seconds for track 1
    track2_start: float  # Start time in seconds for track 2
    crossfade_duration: float = 4.0  # Duration of crossfade in seconds
    output_duration: float = 30.0  # Total output duration
    track1_bpm_adjustment: float = 1.0  # Speed multiplier for track 1
    track2_bpm_adjustment: float = 1.0  # Speed multiplier for track 2


def apply_linear_fade(audio_segment: AudioSegment, fade_in: bool = False, fade_out: bool = False) -> AudioSegment:
    """
    Apply linear volume fade matching browser's audio.volume behavior.
    Browser uses linear amplitude scaling, not logarithmic dB fades.
    """
    samples = np.array(audio_segment.get_array_of_samples()).astype(np.float64)
    num_samples = len(samples)
    
    if audio_segment.channels == 2:
        samples = samples.reshape((-1, 2))
        num_samples = len(samples)
    
    if fade_in:
        # Linear ramp from 0 to 1
        fade_curve = np.linspace(0.0, 1.0, num_samples)
        if audio_segment.channels == 2:
            fade_curve = fade_curve[:, np.newaxis]
        samples = samples * fade_curve
    
    if fade_out:
        # Linear ramp from 1 to 0
        fade_curve = np.linspace(1.0, 0.0, num_samples)
        if audio_segment.channels == 2:
            fade_curve = fade_curve[:, np.newaxis]
        samples = samples * fade_curve
    
    # Flatten if stereo and convert back
    if audio_segment.channels == 2:
        samples = samples.flatten()
    
    samples = samples.astype(np.int16)
    
    return audio_segment._spawn(samples.tobytes())


def normalize_for_social_media(audio_segment: AudioSegment, target_lufs: float = -14.0) -> AudioSegment:
    """
    🎵 Normalize audio loudness for social media platforms.
    
    Target Loudness Levels:
    - TikTok: -14 LUFS (recommended)
    - Instagram Reels: -14 LUFS
    - YouTube Shorts: -14 LUFS
    - Spotify: -14 LUFS
    - Apple Music: -16 LUFS
    
    Args:
        audio_segment: Input audio
        target_lufs: Target integrated loudness (-14 LUFS default for social)
    
    Returns:
        Loudness-normalized AudioSegment
    """
    # Get current RMS as proxy for loudness
    samples = np.array(audio_segment.get_array_of_samples()).astype(np.float64)
    
    # Normalize to -1 to 1 range
    max_val = 32768.0  # 16-bit audio
    samples_normalized = samples / max_val
    
    # Calculate RMS (proxy for loudness)
    rms = np.sqrt(np.mean(samples_normalized ** 2))
    current_db = 20 * np.log10(rms + 1e-10)
    
    # LUFS is approximately RMS in dB for music content
    # Target -14 LUFS means we want RMS around -14 dB
    target_db = target_lufs
    gain_db = target_db - current_db
    
    # Limit gain to avoid clipping and extreme changes
    gain_db = np.clip(gain_db, -12, 12)
    
    # Apply gain
    gain_linear = 10 ** (gain_db / 20)
    samples_adjusted = samples * gain_linear
    
    # Soft limiter to prevent clipping
    peak = np.max(np.abs(samples_adjusted))
    if peak > 32000:  # Leave headroom
        samples_adjusted = samples_adjusted * (32000 / peak)
    
    # Convert back
    samples_adjusted = np.clip(samples_adjusted, -32768, 32767).astype(np.int16)
    
    logger.info(f"🔊 Loudness normalization: {current_db:.1f}dB → {target_db:.1f}dB (gain: {gain_db:+.1f}dB)")
    
    return audio_segment._spawn(samples_adjusted.tobytes())


@api_router.post("/export/medley")
async def export_medley(
    file1: UploadFile = File(...),
    file2: UploadFile = File(...),
    # Legacy parameters (kept for backwards compatibility)
    track1_start: float = Form(None),
    track2_start: float = Form(None),
    track1_speed: float = Form(1.0),
    track2_speed: float = Form(1.0),
    # New Dynamic Speed Ramp parameters
    track1_in: float = Form(None),
    track1_out: float = Form(None),
    track2_in: float = Form(None),
    track2_out: float = Form(None),
    track1_bpm: float = Form(None),
    track2_bpm: float = Form(None),
    target_bpm: float = Form(None),
    use_dynamic_ramp: bool = Form(False),
    flexible_duration: bool = Form(False),
    # Social Effects
    effect_power_stop: bool = Form(False),  # Vinyl brake at T1 end
    effect_beat_drop: bool = Form(False),   # Bass boost at T2 start
    effect_high_pass: bool = Form(False),   # Radio effect during transition
    # Common parameters
    crossfade_duration: float = Form(3.0),
    output_duration: float = Form(15.0),
    track1_gain: float = Form(1.0),
    track2_gain: float = Form(1.0),
    format_type: str = Form("social"),
    debug: bool = Form(False)
):
    """
    Export medley with Dynamic Speed Ramp, Flexible Duration, and Social Effects.
    
    SOCIAL EFFECTS:
    - effect_power_stop: Vinyl brake (pitch/speed drop to zero) in last 0.8s of T1
    - effect_beat_drop: Bass boost (+6dB below 150Hz) at T2 IN point
    - effect_high_pass: High-pass filter (cut below 500Hz) for first 2s of transition
    """
    
    # 🔒 CRITICAL: Verify environment before EVERY export
    ensure_environment()
    
    logger.info(f"=== EXPORT REQUEST (Dynamic Ramp: {use_dynamic_ramp}, Flexible: {flexible_duration}) ===")
    logger.info(f"Effects: PowerStop={effect_power_stop}, BeatDrop={effect_beat_drop}, HighPass={effect_high_pass}")
    
    # Handle backwards compatibility
    if use_dynamic_ramp and track1_in is not None:
        logger.info(f"Dynamic Ramp Mode - Markers: T1[{track1_in:.2f}s-{track1_out:.2f}s], T2[{track2_in:.2f}s-{track2_out:.2f}s]")
        logger.info(f"BPM: T1={track1_bpm}, T2={track2_bpm}, Target={target_bpm}")
        logger.info(f"Crossfade: {crossfade_duration}s, Flexible Duration: {flexible_duration}")
    else:
        # Legacy mode
        logger.info(f"Legacy Mode - track1_start: {track1_start}, track2_start: {track2_start}")
        logger.info(f"Speed: T1={track1_speed}, T2={track2_speed}")
    
    logger.info(f"Gain: T1={track1_gain}, T2={track2_gain}, Format: {format_type}")
    
    for f in [file1, file2]:
        if not f.filename.lower().endswith(('.mp3', '.wav', '.ogg', '.flac', '.m4a')):
            raise HTTPException(status_code=400, detail=f"Invalid file type for {f.filename}")
    
    content1 = await file1.read()
    content2 = await file2.read()
    
    for content, fname in [(content1, file1.filename), (content2, file2.filename)]:
        if len(content) > MAX_FILE_SIZE:
            raise HTTPException(status_code=400, detail=f"File {fname} exceeds size limit")
    
    tmp_paths = []
    debug_info = {"mode": "dynamic_ramp" if use_dynamic_ramp else "legacy", "timing": {}, "processing": {}, "output": {}}
    
    try:
        # Save to safe temp files (bypasses filename encoding issues)
        tmp_path1 = get_safe_temp_path(file1.filename, track_num=1)
        with open(tmp_path1, 'wb') as f:
            f.write(content1)
        tmp_paths.append(tmp_path1)
        logger.info(f"Export: Saved track 1 as: {tmp_path1}")
        
        tmp_path2 = get_safe_temp_path(file2.filename, track_num=2)
        with open(tmp_path2, 'wb') as f:
            f.write(content2)
        tmp_paths.append(tmp_path2)
        logger.info(f"Export: Saved track 2 as: {tmp_path2}")
        
        audio1 = AudioSegment.from_file(tmp_paths[0])
        audio2 = AudioSegment.from_file(tmp_paths[1])
        
        if use_dynamic_ramp and track1_in is not None:
            # === FLEXIBLE DURATION MODE ===
            # Duration is determined by marker positions
            
            # Calculate speed ratios for BPM sync during crossfade
            bpm1 = track1_bpm or 120
            bpm2 = track2_bpm or 120
            target = target_bpm or ((bpm1 + bpm2) / 2)
            
            t1_sync_speed = max(0.5, min(2.0, target / bpm1))
            t2_sync_speed = max(0.5, min(2.0, target / bpm2))
            
            logger.info(f"Dynamic Ramp - Sync speeds: T1={t1_sync_speed:.3f}, T2={t2_sync_speed:.3f}")
            
            # Extract EXACTLY from markers (IN to OUT)
            t1_extract_start = track1_in
            t1_extract_end = track1_out
            t2_extract_start = track2_in
            t2_extract_end = track2_out
            
            # Calculate actual durations from markers
            t1_duration = t1_extract_end - t1_extract_start
            t2_duration = t2_extract_end - t2_extract_start
            fade_duration = crossfade_duration
            
            # Total output duration = T1 + T2 - crossfade overlap
            total_output_duration = t1_duration + t2_duration - fade_duration
            
            logger.info(f"FLEXIBLE DURATION: T1={t1_duration:.2f}s + T2={t2_duration:.2f}s - {fade_duration:.2f}s fade = {total_output_duration:.2f}s total")
            logger.info(f"Extract T1: {t1_extract_start:.2f}s to {t1_extract_end:.2f}s")
            logger.info(f"Extract T2: {t2_extract_start:.2f}s to {t2_extract_end:.2f}s")
            
            debug_info["timing"] = {
                "mode": "flexible_duration",
                "bpm1": bpm1, "bpm2": bpm2, "target_bpm": target,
                "t1_sync_speed": t1_sync_speed, "t2_sync_speed": t2_sync_speed,
                "t1_duration": t1_duration, "t2_duration": t2_duration,
                "crossfade_duration": fade_duration,
                "total_output_duration": total_output_duration,
                "t1_extract": [t1_extract_start, t1_extract_end],
                "t2_extract": [t2_extract_start, t2_extract_end]
            }
            
            # Extract raw segments (EXACT marker positions)
            segment1_raw = audio1[int(t1_extract_start * 1000):int(t1_extract_end * 1000)]
            segment2_raw = audio2[int(t2_extract_start * 1000):int(t2_extract_end * 1000)]
            
            # 💥 BEAT DROP: Apply bass boost to Track 2 if enabled
            if effect_beat_drop and len(segment2_raw) > 0:
                segment2_raw = apply_beat_drop(segment2_raw, duration_ms=2000, boost_db=6.0, cutoff_hz=150)
                logger.info(f"💥 Beat Drop applied to Track 2: +6dB bass boost below 150Hz for first 2s")
            
            # 🔊 HIGH-PASS: Apply high-pass filter to Track 2 start if enabled
            if effect_high_pass and len(segment2_raw) > 0:
                segment2_raw = apply_high_pass(segment2_raw, duration_ms=2000, cutoff_hz=500, fade_in_cutoff=True)
                logger.info(f"🔊 High-Pass applied to Track 2: cut below 500Hz for first 2s (filter sweep)")
            
            # Apply gain normalization
            if track1_gain != 1.0:
                gain_db1 = 20 * np.log10(max(0.01, track1_gain))
                segment1_raw = segment1_raw + gain_db1
            if track2_gain != 1.0:
                gain_db2 = 20 * np.log10(max(0.01, track2_gain))
                segment2_raw = segment2_raw + gain_db2
            
            # Calculate phase durations (in ms)
            fade_ms = int(fade_duration * 1000)
            t2_solo_ms = int(max(0, (t2_duration - fade_duration)) * 1000)
            
            # Split Track 2: fade portion + solo portion  
            t2_fade_raw = segment2_raw[:fade_ms] if fade_ms > 0 else AudioSegment.empty()
            t2_solo_raw = segment2_raw[fade_ms:fade_ms + t2_solo_ms] if t2_solo_ms > 0 else AudioSegment.empty()
            
            if effect_power_stop:
                # === POWER STOP MODE ===
                # The brake IS the end of T1 - NO additional T1 audio after it
                # Layout: [T1 solo] + [Power Stop brake] → [T2 fade in] + [T2 solo]
                #         The brake replaces T1's crossfade portion
                
                power_stop_ms = 800
                t1_pre_brake_ms = int(max(0, (t1_duration - fade_duration)) * 1000)
                
                # T1 solo = everything before the crossfade zone
                t1_solo_raw = segment1_raw[:t1_pre_brake_ms] if t1_pre_brake_ms > 0 else AudioSegment.empty()
                
                # The brake section comes from T1's crossfade zone
                # We take the FIRST 800ms of the crossfade zone for the brake
                t1_brake_section = segment1_raw[t1_pre_brake_ms:t1_pre_brake_ms + power_stop_ms]
                
                if len(t1_brake_section) > 0:
                    # Apply the vinyl brake effect
                    t1_brake_output = apply_power_stop(t1_brake_section, min(power_stop_ms, len(t1_brake_section)))
                    logger.info(f"⚡ Power Stop: {len(t1_brake_section)}ms input → {len(t1_brake_output)}ms output (brake ends T1)")
                    
                    # 🛑 HARD CUT: Apply aggressive fade-out to eliminate ANY bleeding
                    # The brake naturally drops to near-silence, but we enforce absolute zero
                    t1_brake_output = apply_linear_fade(t1_brake_output, fade_out=True)
                    logger.info(f"🛑 HARD CUT applied: T1 brake faded to absolute zero")
                else:
                    t1_brake_output = AudioSegment.empty()
                
                # T1 final = solo + brake output (NO MORE T1 AUDIO AFTER THIS!)
                t1_final = t1_solo_raw + t1_brake_output
                
                # Apply T2 fade-in
                if len(t2_fade_raw) > 0:
                    t2_fade_final = apply_linear_fade(t2_fade_raw, fade_in=True)
                else:
                    t2_fade_final = AudioSegment.empty()
                
                # Calculate overlap: T2 starts fading in during the last part of the brake
                # This creates a seamless transition
                overlap_ms = min(fade_ms, len(t1_brake_output)) if len(t1_brake_output) > 0 else fade_ms
                
                # Assemble: T1 ends with brake, T2 starts fresh (no overlay bleeding)
                if len(t1_brake_output) > 0 and len(t2_fade_final) > 0:
                    # 🛑 HARD CUT ASSEMBLY: T1 ends completely, then T2 starts
                    # No overlay - sequential assembly to prevent ANY bleeding
                    
                    # Option 1: If we want a tiny overlap for smoothness (50ms max)
                    # But T1 is already faded to zero, so overlay is safe
                    tiny_overlap_ms = min(50, len(t1_brake_output), len(t2_fade_final))
                    
                    t1_before_overlap = t1_final[:-tiny_overlap_ms] if tiny_overlap_ms > 0 else t1_final
                    t1_overlap_part = t1_final[-tiny_overlap_ms:] if tiny_overlap_ms > 0 else AudioSegment.empty()
                    
                    # T2 fade starts - since T1 is already at zero volume, no bleeding
                    t2_overlap_part = t2_fade_final[:tiny_overlap_ms] if tiny_overlap_ms > 0 else AudioSegment.empty()
                    t2_remaining = t2_fade_final[tiny_overlap_ms:] if tiny_overlap_ms > 0 else t2_fade_final
                    
                    # Create minimal overlap (T1 is already silent here)
                    if len(t1_overlap_part) > 0 and len(t2_overlap_part) > 0:
                        # Ensure lengths match
                        min_len = min(len(t1_overlap_part), len(t2_overlap_part))
                        overlap_section = t1_overlap_part[:min_len].overlay(t2_overlap_part[:min_len])
                    else:
                        overlap_section = AudioSegment.empty()
                    
                    output = t1_before_overlap + overlap_section + t2_remaining + t2_solo_raw
                    overlap_ms = tiny_overlap_ms
                    logger.info(f"🛑 HARD CUT assembly: T1 fully terminated, minimal {tiny_overlap_ms}ms overlap (T1 at zero vol)")
                else:
                    output = t1_final + t2_fade_final + t2_solo_raw
                    overlap_ms = 0
                
                logger.info(f"Power Stop assembly: T1 solo={len(t1_solo_raw)}ms + brake={len(t1_brake_output)}ms → overlap={overlap_ms}ms → T2 solo={len(t2_solo_raw)}ms")
                
                debug_info["output"] = {
                    "mode": "power_stop",
                    "t1_solo_ms": len(t1_solo_raw),
                    "t1_brake_ms": len(t1_brake_output),
                    "overlap_ms": overlap_ms,
                    "t2_solo_ms": len(t2_solo_raw),
                    "total_ms": len(output),
                    "effects": {
                        "power_stop": True,
                        "beat_drop": effect_beat_drop,
                        "high_pass": effect_high_pass
                    }
                }
            else:
                # === NORMAL MODE (no power stop) ===
                # 🛑 HARD CUT applied to ALL transitions for clean audio
                t1_solo_ms = int(max(0, (t1_duration - fade_duration)) * 1000)
                
                # Split Track 1: solo portion + fade portion
                t1_solo_raw = segment1_raw[:t1_solo_ms] if t1_solo_ms > 0 else AudioSegment.empty()
                t1_fade_raw = segment1_raw[t1_solo_ms:t1_solo_ms + fade_ms] if fade_ms > 0 else AudioSegment.empty()
            
                # Apply Dynamic Speed Ramp to crossfade portions
                avg_t1_fade_speed = (1.0 + t1_sync_speed) / 2
                avg_t2_fade_speed = (t2_sync_speed + 1.0) / 2
                
                logger.info(f"Crossfade speeds: T1={avg_t1_fade_speed:.3f}, T2={avg_t2_fade_speed:.3f}")
                
                # Time-stretch crossfade portions
                if abs(avg_t1_fade_speed - 1.0) > 0.02 and len(t1_fade_raw) > 0:
                    t1_fade_stretched = time_stretch_preserve_pitch(t1_fade_raw, avg_t1_fade_speed)
                else:
                    t1_fade_stretched = t1_fade_raw
                    
                if abs(avg_t2_fade_speed - 1.0) > 0.02 and len(t2_fade_raw) > 0:
                    t2_fade_stretched = time_stretch_preserve_pitch(t2_fade_raw, avg_t2_fade_speed)
                else:
                    t2_fade_stretched = t2_fade_raw
                
                # Trim to exact fade duration
                if len(t1_fade_stretched) > fade_ms:
                    t1_fade_stretched = t1_fade_stretched[:fade_ms]
                if len(t2_fade_stretched) > fade_ms:
                    t2_fade_stretched = t2_fade_stretched[:fade_ms]
                
                # 🛑 HARD CUT: Apply aggressive fade-out to T1 crossfade portion
                # This ensures T1 is completely silent before T2 takes over
                t1_fade_final = apply_linear_fade(t1_fade_stretched, fade_out=True) if len(t1_fade_stretched) > 0 else AudioSegment.empty()
                t2_fade_final = apply_linear_fade(t2_fade_stretched, fade_in=True) if len(t2_fade_stretched) > 0 else AudioSegment.empty()
                
                # 🛑 HARD CUT ASSEMBLY: Minimal overlap to prevent ANY bleeding
                if len(t1_fade_final) > 0 and len(t2_fade_final) > 0:
                    # T1 fade ends at zero volume, T2 fade starts from zero
                    # Use small overlap (100ms) - T1 is already silent at end
                    overlap_ms = min(100, len(t1_fade_final), len(t2_fade_final))
                    
                    # Split T1 fade: main part + overlap part
                    t1_fade_main = t1_fade_final[:-overlap_ms] if overlap_ms > 0 else t1_fade_final
                    t1_overlap = t1_fade_final[-overlap_ms:] if overlap_ms > 0 else AudioSegment.empty()
                    
                    # Split T2 fade: overlap part + remaining
                    t2_overlap = t2_fade_final[:overlap_ms] if overlap_ms > 0 else AudioSegment.empty()
                    t2_fade_remaining = t2_fade_final[overlap_ms:] if overlap_ms > 0 else t2_fade_final
                    
                    # Create minimal overlap section (T1 is nearly silent here)
                    if len(t1_overlap) > 0 and len(t2_overlap) > 0:
                        min_len = min(len(t1_overlap), len(t2_overlap))
                        overlap_section = t1_overlap[:min_len].overlay(t2_overlap[:min_len])
                    else:
                        overlap_section = AudioSegment.empty()
                    
                    # Assemble: T1 solo → T1 fade main → overlap → T2 fade remaining → T2 solo
                    crossfade_section = t1_fade_main + overlap_section + t2_fade_remaining
                    logger.info(f"🛑 HARD CUT crossfade: T1 fade={len(t1_fade_main)}ms + overlap={overlap_ms}ms + T2 fade={len(t2_fade_remaining)}ms")
                elif len(t1_fade_final) > 0:
                    crossfade_section = t1_fade_final
                elif len(t2_fade_final) > 0:
                    crossfade_section = t2_fade_final
                else:
                    crossfade_section = AudioSegment.empty()
                
                # Assemble final output
                output = t1_solo_raw + crossfade_section + t2_solo_raw
                
                debug_info["output"] = {
                    "mode": "normal_hardcut",
                    "t1_solo_ms": len(t1_solo_raw),
                    "crossfade_ms": len(crossfade_section),
                    "t2_solo_ms": len(t2_solo_raw),
                    "total_ms": len(output),
                    "effects": {
                        "power_stop": False,
                        "beat_drop": effect_beat_drop,
                        "high_pass": effect_high_pass
                    }
                }
            
            logger.info(f"Final output: {len(output)}ms")
            
        else:
            # === LEGACY MODE (constant speed throughout) ===
            # Fixed durations for legacy compatibility
            phase1_wall = 6.0   # Track 1 solo
            fade_wall = 3.0     # Crossfade
            phase3_wall = 6.0   # Track 2 solo
            
            mix_point1 = track1_start or 0
            mix_point2 = track2_start or 0
            
            t1_content_duration = (phase1_wall + fade_wall) * track1_speed
            t1_extract_start = max(0, mix_point1 - 6)
            t1_extract_end = t1_extract_start + t1_content_duration
            
            t2_content_duration = (fade_wall + phase3_wall) * track2_speed
            t2_extract_start = mix_point2
            t2_extract_end = min(len(audio2) / 1000.0, mix_point2 + t2_content_duration)
            
            debug_info["timing"] = {
                "mode": "legacy",
                "format": format_type,
                "track1_speed": track1_speed,
                "track2_speed": track2_speed,
                "t1_extract": [t1_extract_start, t1_extract_end],
                "t2_extract": [t2_extract_start, t2_extract_end]
            }
            
            segment1 = audio1[int(t1_extract_start * 1000):int(t1_extract_end * 1000)]
            segment2 = audio2[int(t2_extract_start * 1000):int(t2_extract_end * 1000)]
            
            # Apply gain
            if track1_gain != 1.0:
                gain_db1 = 20 * np.log10(max(0.01, track1_gain))
                segment1 = segment1 + gain_db1
            if track2_gain != 1.0:
                gain_db2 = 20 * np.log10(max(0.01, track2_gain))
                segment2 = segment2 + gain_db2
            
            # Apply time-stretch
            if track1_speed != 1.0:
                segment1 = time_stretch_preserve_pitch(segment1, track1_speed)
            if track2_speed != 1.0:
                segment2 = time_stretch_preserve_pitch(segment2, track2_speed)
            
            phase1_ms = int(phase1_wall * 1000)
            fade_ms = int(fade_wall * 1000)
            phase3_ms = int(phase3_wall * 1000)
            target_t1_ms = phase1_ms + fade_ms
            target_t2_ms = fade_ms + phase3_ms
            
            if len(segment1) > target_t1_ms:
                segment1 = segment1[:target_t1_ms]
            elif len(segment1) < target_t1_ms and len(segment1) > 0:
                # Loop end portion instead of adding silence for zero-latency
                needed = target_t1_ms - len(segment1)
                loop_src = segment1[-min(200, len(segment1)):]
                while len(segment1) < target_t1_ms:
                    segment1 = segment1 + loop_src[:min(len(loop_src), target_t1_ms - len(segment1))]
            
            if len(segment2) > target_t2_ms:
                segment2 = segment2[:target_t2_ms]
            elif len(segment2) < target_t2_ms and len(segment2) > 0:
                # Loop end portion instead of adding silence for zero-latency
                needed = target_t2_ms - len(segment2)
                loop_src = segment2[-min(200, len(segment2)):]
                while len(segment2) < target_t2_ms:
                    segment2 = segment2 + loop_src[:min(len(loop_src), target_t2_ms - len(segment2))]
            
            t1_solo = segment1[:phase1_ms]
            t1_fade = segment1[phase1_ms:]
            t2_fade = segment2[:fade_ms]
            t2_solo = segment2[fade_ms:]
            
            t1_fade = apply_linear_fade(t1_fade, fade_out=True)
            t2_fade = apply_linear_fade(t2_fade, fade_in=True)
            
            crossfade_section = t1_fade.overlay(t2_fade)
            output = t1_solo + crossfade_section + t2_solo
            
            debug_info["output"] = {
                "t1_solo_ms": len(t1_solo),
                "crossfade_ms": len(crossfade_section),
                "t2_solo_ms": len(t2_solo),
                "total_ms": len(output)
            }
        
        logger.info(f"Final output: {len(output)}ms")
        
        if debug:
            return JSONResponse(content=debug_info)
        
        # Normalize and apply social media loudness standards
        output = output.normalize()
        if format_type == "social":
            # Apply professional loudness normalization for TikTok/Reels (-14 LUFS)
            output = normalize_for_social_media(output, target_lufs=-14.0)
        
        # Export to high-quality MP3
        buffer = io.BytesIO()
        bitrate = "320k" if format_type == "social" else "256k"  # Maximum quality for social
        output.export(buffer, format="mp3", bitrate=bitrate)
        buffer.seek(0)
        
        # Calculate final duration for filename
        final_duration_s = len(output) / 1000
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        suffix = f"_{int(final_duration_s)}s_social" if format_type == "social" else f"_{int(final_duration_s)}s"
        filename = f"medley_mix{suffix}_{timestamp}.mp3"
        
        logger.info(f"Export success: {filename}, duration={len(output)}ms, bitrate={bitrate}")
        
        return StreamingResponse(
            buffer,
            media_type="audio/mpeg",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'}
        )
        
    except Exception as e:
        logger.error(f"Error exporting medley: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error creating medley: {str(e)}")
    finally:
        for path in tmp_paths:
            if os.path.exists(path):
                os.remove(path)


# Saved Recipes endpoints
class Recipe(BaseModel):
    model_config = ConfigDict(extra="ignore")
    
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    track1_name: str
    track2_name: str
    track1_bpm: float
    track2_bpm: float
    sync_score: float
    track1_sync_point: float = 0.0  # Sync point in seconds
    track2_sync_point: float = 0.0
    bpm1_adjustment: float = 1.0
    bpm2_adjustment: float = 1.0
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    likes: int = 0
    creator: str = "Anonymous"
    user_id: Optional[str] = None  # User ID for "My Mixes"


class RecipeCreate(BaseModel):
    name: str
    track1_name: str
    track2_name: str
    track1_bpm: float
    track2_bpm: float
    sync_score: float
    track1_sync_point: float = 0.0
    track2_sync_point: float = 0.0
    bpm1_adjustment: float = 1.0
    bpm2_adjustment: float = 1.0
    creator: str = "Anonymous"
    user_id: Optional[str] = None  # User ID for "My Mixes"


@api_router.get("/recipes")
async def get_recipes():
    """Get saved recipe mixes from database + placeholder samples."""
    # Fetch real recipes from database
    real_recipes = await db.recipes.find({}, {"_id": 0}).sort("created_at", -1).limit(20).to_list(20)
    
    # Parse datetime strings back to datetime objects
    for recipe in real_recipes:
        if isinstance(recipe.get('created_at'), str):
            recipe['created_at'] = datetime.fromisoformat(recipe['created_at'].replace('Z', '+00:00'))
    
    # Add placeholder recipes if database is empty
    if len(real_recipes) < 4:
        placeholder_recipes = [
            {
                "id": "sample-1",
                "name": "Summer Vibes Mix",
                "track1_name": "Blinding Lights",
                "track2_name": "Levitating",
                "track1_bpm": 171.0,
                "track2_bpm": 103.0,
                "sync_score": 85.5,
                "track1_sync_point": 45.0,
                "track2_sync_point": 30.0,
                "bpm1_adjustment": 1.0,
                "bpm2_adjustment": 1.0,
                "created_at": datetime.now(timezone.utc),
                "likes": 234,
                "creator": "DJ_Nova"
            },
            {
                "id": "sample-2", 
                "name": "Dance Floor Banger",
                "track1_name": "Don't Start Now",
                "track2_name": "Physical",
                "track1_bpm": 124.0,
                "track2_bpm": 120.0,
                "sync_score": 92.3,
                "track1_sync_point": 60.0,
                "track2_sync_point": 55.0,
                "bpm1_adjustment": 0.98,
                "bpm2_adjustment": 1.02,
                "created_at": datetime.now(timezone.utc),
                "likes": 189,
                "creator": "MixMaster_K"
            },
            {
                "id": "sample-3",
                "name": "Chill Transition",
                "track1_name": "Watermelon Sugar",
                "track2_name": "Peaches",
                "track1_bpm": 95.0,
                "track2_bpm": 90.0,
                "sync_score": 78.8,
                "track1_sync_point": 75.0,
                "track2_sync_point": 40.0,
                "bpm1_adjustment": 1.0,
                "bpm2_adjustment": 1.05,
                "created_at": datetime.now(timezone.utc),
                "likes": 156,
                "creator": "BeatsBy_Sam"
            },
            {
                "id": "sample-4",
                "name": "Energy Boost",
                "track1_name": "Uptown Funk",
                "track2_name": "Can't Stop The Feeling",
                "track1_bpm": 115.0,
                "track2_bpm": 113.0,
                "sync_score": 94.1,
                "track1_sync_point": 90.0,
                "track2_sync_point": 85.0,
                "bpm1_adjustment": 0.99,
                "bpm2_adjustment": 1.01,
                "created_at": datetime.now(timezone.utc),
                "likes": 312,
                "creator": "DJ_Spark"
            }
        ]
        # Only add placeholders that don't exist yet
        existing_ids = {r.get('id') for r in real_recipes}
        for p in placeholder_recipes:
            if p['id'] not in existing_ids and len(real_recipes) < 8:
                real_recipes.append(p)
    
    return real_recipes


@api_router.post("/recipes")
async def save_recipe(recipe: RecipeCreate):
    """Save a new recipe mix to database."""
    new_recipe = Recipe(
        name=recipe.name,
        track1_name=recipe.track1_name,
        track2_name=recipe.track2_name,
        track1_bpm=recipe.track1_bpm,
        track2_bpm=recipe.track2_bpm,
        sync_score=recipe.sync_score,
        track1_sync_point=recipe.track1_sync_point,
        track2_sync_point=recipe.track2_sync_point,
        bpm1_adjustment=recipe.bpm1_adjustment,
        bpm2_adjustment=recipe.bpm2_adjustment,
        creator=recipe.creator,
        user_id=recipe.user_id
    )
    doc = new_recipe.model_dump()
    doc['created_at'] = doc['created_at'].isoformat()
    await db.recipes.insert_one(doc)
    return {"status": "success", "id": new_recipe.id, "recipe": new_recipe}


@api_router.get("/recipes/my")
async def get_my_recipes(request: Request):
    """Get recipes saved by the current logged-in user."""
    # Get session from cookie
    session_token = request.cookies.get('session_token')
    if not session_token:
        return []
    
    # Look up session
    session = await db.sessions.find_one({"session_id": session_token})
    if not session:
        return []
    
    # Get user's recipes
    user_recipes = await db.recipes.find(
        {"user_id": session.get("user_id")}, 
        {"_id": 0}
    ).sort("created_at", -1).limit(50).to_list(50)
    
    # Parse datetime strings
    for recipe in user_recipes:
        if isinstance(recipe.get('created_at'), str):
            recipe['created_at'] = datetime.fromisoformat(recipe['created_at'].replace('Z', '+00:00'))
    
    return user_recipes


@api_router.delete("/recipes/{recipe_id}")
async def delete_recipe(recipe_id: str, request: Request):
    """Delete a recipe (only if user owns it)."""
    # Get session from cookie
    session_token = request.cookies.get('session_token')
    if not session_token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    
    # Look up session
    session = await db.sessions.find_one({"session_id": session_token})
    if not session:
        raise HTTPException(status_code=401, detail="Invalid session")
    
    # Delete only if user owns the recipe
    result = await db.recipes.delete_one({
        "id": recipe_id,
        "user_id": session.get("user_id")
    })
    
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Recipe not found or not owned by user")
    
    return {"status": "success", "deleted_id": recipe_id}


@api_router.post("/recipes/{recipe_id}/like")
async def like_recipe(recipe_id: str):
    """Increment likes for a recipe."""
    result = await db.recipes.update_one(
        {"id": recipe_id},
        {"$inc": {"likes": 1}}
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Recipe not found")
    return {"status": "success", "recipe_id": recipe_id}


# ============================================
# AUTHENTICATION MODELS & ENDPOINTS
# ============================================

class User(BaseModel):
    model_config = ConfigDict(extra="ignore")
    
    user_id: str
    email: str
    name: str
    picture: Optional[str] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class UserSession(BaseModel):
    model_config = ConfigDict(extra="ignore")
    
    user_id: str
    session_token: str
    expires_at: datetime
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


async def get_current_user(request: Request, session_token: Optional[str] = Cookie(None)) -> Optional[User]:
    """
    Get current user from session token (cookie or Authorization header).
    WARNING: Don't use FastAPI's HTTPAuthorizationCredentials - it breaks cookie auth.
    """
    token = session_token
    
    # Fallback to Authorization header if no cookie
    if not token:
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header.replace("Bearer ", "")
    
    if not token:
        return None
    
    # Find session in database
    session_doc = await db.user_sessions.find_one({"session_token": token}, {"_id": 0})
    if not session_doc:
        return None
    
    # Check expiry (handle timezone-naive datetimes from MongoDB)
    expires_at = session_doc["expires_at"]
    if isinstance(expires_at, str):
        expires_at = datetime.fromisoformat(expires_at)
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < datetime.now(timezone.utc):
        return None
    
    # Find user
    user_doc = await db.users.find_one({"user_id": session_doc["user_id"]}, {"_id": 0})
    if not user_doc:
        return None
    
    # Handle datetime conversion
    if isinstance(user_doc.get("created_at"), str):
        user_doc["created_at"] = datetime.fromisoformat(user_doc["created_at"])
    
    return User(**user_doc)


@api_router.post("/auth/session")
async def create_session(request: Request, response: Response):
    """
    Exchange session_id from Emergent OAuth for a session token.
    Sets httpOnly cookie with the session token.
    """
    body = await request.json()
    session_id = body.get("session_id")
    
    if not session_id:
        raise HTTPException(status_code=400, detail="session_id is required")
    
    # Exchange session_id for user data from Emergent OAuth
    try:
        async with httpx.AsyncClient() as client_http:
            oauth_response = await client_http.get(
                "https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data",
                headers={"X-Session-ID": session_id}
            )
            
            if oauth_response.status_code != 200:
                logger.error(f"OAuth error: {oauth_response.text}")
                raise HTTPException(status_code=401, detail="Invalid session_id")
            
            oauth_data = oauth_response.json()
    except httpx.RequestError as e:
        logger.error(f"OAuth request failed: {str(e)}")
        raise HTTPException(status_code=500, detail="Authentication service unavailable")
    
    # Create or update user in database
    user_id = f"user_{uuid.uuid4().hex[:12]}"
    existing_user = await db.users.find_one({"email": oauth_data["email"]}, {"_id": 0})
    
    if existing_user:
        user_id = existing_user["user_id"]
        # Update user data if needed
        await db.users.update_one(
            {"email": oauth_data["email"]},
            {"$set": {
                "name": oauth_data["name"],
                "picture": oauth_data.get("picture")
            }}
        )
    else:
        # Create new user
        new_user = {
            "user_id": user_id,
            "email": oauth_data["email"],
            "name": oauth_data["name"],
            "picture": oauth_data.get("picture"),
            "created_at": datetime.now(timezone.utc).isoformat()
        }
        await db.users.insert_one(new_user)
    
    # Create session
    session_token = oauth_data.get("session_token") or f"session_{uuid.uuid4().hex}"
    expires_at = datetime.now(timezone.utc) + timedelta(days=7)
    
    # Delete any existing sessions for this user
    await db.user_sessions.delete_many({"user_id": user_id})
    
    # Create new session
    session_doc = {
        "user_id": user_id,
        "session_token": session_token,
        "expires_at": expires_at.isoformat(),
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    await db.user_sessions.insert_one(session_doc)
    
    # Set httpOnly cookie
    response.set_cookie(
        key="session_token",
        value=session_token,
        httponly=True,
        secure=True,
        samesite="none",
        path="/",
        max_age=7 * 24 * 60 * 60  # 7 days
    )
    
    # Get final user data
    user_doc = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    
    return {
        "user": {
            "user_id": user_doc["user_id"],
            "email": user_doc["email"],
            "name": user_doc["name"],
            "picture": user_doc.get("picture")
        }
    }


@api_router.get("/auth/me")
async def get_me(request: Request, session_token: Optional[str] = Cookie(None)):
    """Get current authenticated user."""
    user = await get_current_user(request, session_token)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")
    
    return {
        "user_id": user.user_id,
        "email": user.email,
        "name": user.name,
        "picture": user.picture
    }


@api_router.post("/auth/logout")
async def logout(request: Request, response: Response, session_token: Optional[str] = Cookie(None)):
    """Logout user and clear session."""
    user = await get_current_user(request, session_token)
    
    if user:
        # Delete session from database
        await db.user_sessions.delete_many({"user_id": user.user_id})
    
    # Clear cookie
    response.delete_cookie(
        key="session_token",
        path="/",
        secure=True,
        samesite="none"
    )
    
    return {"status": "logged_out"}


# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
