from fastapi import FastAPI, APIRouter, File, UploadFile, HTTPException, Form, Request, Response, Cookie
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
from typing import List, Optional
import uuid
from datetime import datetime, timezone, timedelta
import tempfile
import librosa
import numpy as np
from pydub import AudioSegment
import io
import httpx
import soundfile as sf
import pyrubberband as pyrb

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Create the main app without a prefix
app = FastAPI()

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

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
    import subprocess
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
    Apply vinyl brake (Power Stop) effect using FFmpeg asetrate filter.
    Creates authentic turntable motor stopping sound by lowering both pitch AND speed.
    
    Uses asetrate filter which changes sample rate - this simultaneously:
    - Slows down playback (like turntable losing power)
    - Lowers pitch (natural vinyl slowdown sound)
    - No digital artifacts or "metallic" sound
    
    The deceleration follows a smooth logarithmic curve to avoid clicks.
    
    Args:
        segment: Audio segment to apply effect to
        duration_ms: Duration of the brake effect (default 800ms)
    
    Returns:
        AudioSegment with authentic vinyl brake effect applied at the end
    """
    if len(segment) <= duration_ms:
        duration_ms = len(segment) - 100
        if duration_ms <= 0:
            return segment
    
    # Split segment: keep beginning untouched, process the end
    untouched_part = segment[:-duration_ms]
    brake_part = segment[-duration_ms:]
    
    # Use more segments for smoother curve (24 steps = ~33ms each)
    num_steps = 24
    step_duration = duration_ms // num_steps
    
    result_brake = AudioSegment.empty()
    original_sample_rate = segment.frame_rate
    
    for i in range(num_steps):
        # Calculate progress (0 to 1)
        progress = i / (num_steps - 1) if num_steps > 1 else 0
        
        # LOGARITHMIC curve for smooth, natural deceleration
        # Starts fast, slows down gradually (like real motor stopping)
        # log curve: speed = 1 - log(1 + progress * 9) / log(10)
        # This gives: 0->1.0, 0.5->0.6, 1.0->0.0
        import math
        speed_factor = 1.0 - (math.log10(1 + progress * 9) / math.log10(10))
        speed_factor = max(0.15, min(1.0, speed_factor))  # Clamp to 0.15-1.0
        
        # Volume fades smoothly (100% -> 50%)
        volume_factor = 1.0 - (progress * 0.5)
        
        # Extract this step's chunk
        start_ms = i * step_duration
        end_ms = start_ms + step_duration
        chunk = brake_part[start_ms:end_ms]
        
        if len(chunk) == 0:
            continue
        
        # Apply asetrate using FFmpeg for authentic vinyl slowdown
        try:
            # Calculate new sample rate (lower = slower + lower pitch)
            new_sample_rate = int(original_sample_rate * speed_factor)
            new_sample_rate = max(8000, new_sample_rate)  # Minimum safe rate
            
            # Export chunk to temp file
            with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp_in:
                chunk.export(tmp_in.name, format='wav')
                tmp_in_path = tmp_in.name
            
            tmp_out_path = tmp_in_path.replace('.wav', '_slowed.wav')
            
            # Use FFmpeg asetrate + aresample for smooth vinyl slowdown
            # asetrate changes playback rate (pitch + speed together)
            # aresample converts back to original rate for concatenation
            cmd = [
                'ffmpeg', '-y', '-i', tmp_in_path,
                '-af', f'asetrate={new_sample_rate},aresample={original_sample_rate}:async=1',
                '-ar', str(original_sample_rate),
                tmp_out_path
            ]
            
            result = subprocess.run(cmd, capture_output=True, timeout=10)
            
            if result.returncode == 0 and os.path.exists(tmp_out_path):
                slowed_chunk = AudioSegment.from_file(tmp_out_path)
            else:
                # Fallback: use original chunk
                slowed_chunk = chunk
            
            # Clean up temp files
            for f in [tmp_in_path, tmp_out_path]:
                if os.path.exists(f):
                    try:
                        os.remove(f)
                    except:
                        pass
                        
        except Exception as e:
            logger.warning(f"FFmpeg asetrate failed for step {i}: {e}")
            slowed_chunk = chunk
        
        # Apply volume fade
        volume_db = 20 * math.log10(max(0.01, volume_factor))
        slowed_chunk = slowed_chunk + volume_db
        
        # Apply short crossfade between segments to avoid clicks
        if len(result_brake) > 0 and len(slowed_chunk) > 10:
            # 10ms crossfade for smooth transitions
            result_brake = result_brake.append(slowed_chunk, crossfade=10)
        else:
            result_brake += slowed_chunk
    
    # Fade out the very end to eliminate any pop
    if len(result_brake) > 50:
        result_brake = result_brake.fade_out(50)
    
    logger.info(f"⚡ Power Stop (analog): {duration_ms}ms vinyl brake with logarithmic curve")
    return untouched_part + result_brake


def time_stretch_preserve_pitch(segment: AudioSegment, speed: float, preserve_pitch: bool = True) -> AudioSegment:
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
    
    # Validate file type
    if not file.filename.lower().endswith(('.mp3', '.wav', '.ogg', '.flac', '.m4a')):
        raise HTTPException(status_code=400, detail="Invalid file type. Supported: MP3, WAV, OGG, FLAC, M4A")
    
    # Read file content
    content = await file.read()
    
    # Validate file size
    if len(content) > MAX_FILE_SIZE:
        raise HTTPException(status_code=400, detail=f"File size exceeds {MAX_FILE_SIZE // (1024*1024)}MB limit")
    
    # Save to temp file for processing
    with tempfile.NamedTemporaryFile(suffix=Path(file.filename).suffix, delete=False) as tmp:
        tmp.write(content)
        tmp_path = tmp.name
    
    try:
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
    
    # Save to temp files
    tmp_paths = []
    try:
        with tempfile.NamedTemporaryFile(suffix=Path(file1.filename).suffix, delete=False) as tmp1:
            tmp1.write(content1)
            tmp_paths.append(tmp1.name)
        
        with tempfile.NamedTemporaryFile(suffix=Path(file2.filename).suffix, delete=False) as tmp2:
            tmp2.write(content2)
            tmp_paths.append(tmp2.name)
        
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
    if not file.filename.lower().endswith(('.mp3', '.wav', '.ogg', '.flac', '.m4a')):
        raise HTTPException(status_code=400, detail="Invalid file type")
    
    content = await file.read()
    if len(content) > MAX_FILE_SIZE:
        raise HTTPException(status_code=400, detail="File exceeds size limit")
    
    with tempfile.NamedTemporaryFile(suffix=Path(file.filename).suffix, delete=False) as tmp:
        tmp.write(content)
        tmp_path = tmp.name
    
    try:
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
    """Health check endpoint."""
    return {"status": "healthy", "service": "medley-audio-analysis"}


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
        with tempfile.NamedTemporaryFile(suffix=Path(file1.filename).suffix, delete=False) as tmp1:
            tmp1.write(content1)
            tmp_paths.append(tmp1.name)
        
        with tempfile.NamedTemporaryFile(suffix=Path(file2.filename).suffix, delete=False) as tmp2:
            tmp2.write(content2)
            tmp_paths.append(tmp2.name)
        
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
            
            # Apply gain normalization
            if track1_gain != 1.0:
                gain_db1 = 20 * np.log10(max(0.01, track1_gain))
                segment1_raw = segment1_raw + gain_db1
            if track2_gain != 1.0:
                gain_db2 = 20 * np.log10(max(0.01, track2_gain))
                segment2_raw = segment2_raw + gain_db2
            
            # Calculate phase durations (in ms)
            # T1 solo = T1 duration - crossfade
            # Crossfade = crossfade duration
            # T2 solo = T2 duration - crossfade
            power_stop_ms = 800 if effect_power_stop else 0  # Vinyl brake duration
            t1_solo_ms = int(max(0, (t1_duration - fade_duration)) * 1000) - power_stop_ms
            fade_ms = int(fade_duration * 1000)
            t2_solo_ms = int(max(0, (t2_duration - fade_duration)) * 1000)
            
            # Split Track 1: solo portion + (power stop) + fade portion
            t1_solo_raw = segment1_raw[:t1_solo_ms] if t1_solo_ms > 0 else AudioSegment.empty()
            
            # POWER STOP EFFECT: Apply vinyl brake to the section before crossfade
            if effect_power_stop and power_stop_ms > 0:
                # Extract the portion that will have the power stop applied
                power_stop_section = segment1_raw[t1_solo_ms:t1_solo_ms + power_stop_ms]
                if len(power_stop_section) > 0:
                    power_stop_section = apply_power_stop(power_stop_section, power_stop_ms)
                    logger.info(f"⚡ Power Stop: Applied {power_stop_ms}ms vinyl brake to T1")
                # Append power stop to solo section
                t1_solo_raw = t1_solo_raw + power_stop_section
            
            # Crossfade portion starts after solo + power stop
            t1_fade_start = t1_solo_ms + power_stop_ms
            t1_fade_raw = segment1_raw[t1_fade_start:t1_fade_start + fade_ms] if fade_ms > 0 else AudioSegment.empty()
            
            # Split Track 2: fade portion + solo portion  
            t2_fade_raw = segment2_raw[:fade_ms] if fade_ms > 0 else AudioSegment.empty()
            t2_solo_raw = segment2_raw[fade_ms:fade_ms + t2_solo_ms] if t2_solo_ms > 0 else AudioSegment.empty()
            
            # Apply Dynamic Speed Ramp ONLY to crossfade portions
            # Track 1 fade: gradually speed up from 1.0 to t1_sync_speed
            # Track 2 fade: gradually slow down from t2_sync_speed to 1.0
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
            
            # Ensure crossfade portions match target duration
            if len(t1_fade_stretched) > fade_ms:
                t1_fade_stretched = t1_fade_stretched[:fade_ms]
            elif len(t1_fade_stretched) < fade_ms and len(t1_fade_stretched) > 0:
                t1_fade_stretched = t1_fade_stretched + AudioSegment.silent(duration=fade_ms - len(t1_fade_stretched))
                
            if len(t2_fade_stretched) > fade_ms:
                t2_fade_stretched = t2_fade_stretched[:fade_ms]
            elif len(t2_fade_stretched) < fade_ms and len(t2_fade_stretched) > 0:
                t2_fade_stretched = t2_fade_stretched + AudioSegment.silent(duration=fade_ms - len(t2_fade_stretched))
            
            # Apply linear fades to crossfade portions
            t1_fade_final = apply_linear_fade(t1_fade_stretched, fade_out=True) if len(t1_fade_stretched) > 0 else AudioSegment.empty()
            t2_fade_final = apply_linear_fade(t2_fade_stretched, fade_in=True) if len(t2_fade_stretched) > 0 else AudioSegment.empty()
            
            # Create crossfade by overlaying
            if len(t1_fade_final) > 0 and len(t2_fade_final) > 0:
                crossfade_section = t1_fade_final.overlay(t2_fade_final)
            elif len(t1_fade_final) > 0:
                crossfade_section = t1_fade_final
            elif len(t2_fade_final) > 0:
                crossfade_section = t2_fade_final
            else:
                crossfade_section = AudioSegment.empty()
            
            # Assemble final output: T1 solo + Crossfade + T2 solo (RESPECTS EXACT MARKERS)
            output = AudioSegment.empty()
            if len(t1_solo_raw) > 0:
                output = output + t1_solo_raw
            if len(crossfade_section) > 0:
                output = output + crossfade_section
            if len(t2_solo_raw) > 0:
                output = output + t2_solo_raw
            
            logger.info(f"Final output assembled: T1 solo={len(t1_solo_raw)}ms + crossfade={len(crossfade_section)}ms + T2 solo={len(t2_solo_raw)}ms = {len(output)}ms")
            
            debug_info["output"] = {
                "t1_solo_ms": len(t1_solo_raw),
                "crossfade_ms": len(crossfade_section),
                "t2_solo_ms": len(t2_solo_raw),
                "total_ms": len(output),
                "expected_ms": int(total_output_duration * 1000)
            }
            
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
            elif len(segment1) < target_t1_ms:
                segment1 = segment1 + AudioSegment.silent(duration=target_t1_ms - len(segment1))
            
            if len(segment2) > target_t2_ms:
                segment2 = segment2[:target_t2_ms]
            elif len(segment2) < target_t2_ms:
                segment2 = segment2 + AudioSegment.silent(duration=target_t2_ms - len(segment2))
            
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
        
        # Normalize and boost
        output = output.normalize()
        if format_type == "social":
            output = output + 2
        
        # Export to MP3
        buffer = io.BytesIO()
        bitrate = "256k" if format_type == "social" else "192k"
        output.export(buffer, format="mp3", bitrate=bitrate)
        buffer.seek(0)
        
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        suffix = "_social" if format_type == "social" else ""
        filename = f"medley_mix{suffix}_{timestamp}.mp3"
        
        logger.info(f"Export success: {filename}, duration={len(output)}ms")
        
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
