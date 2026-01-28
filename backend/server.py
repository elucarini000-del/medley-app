from fastapi import FastAPI, APIRouter, File, UploadFile, HTTPException, Form, Request, Response, Cookie
from fastapi.responses import JSONResponse, StreamingResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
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


def analyze_audio(file_path: str, filename: str) -> AudioAnalysis:
    """Analyze audio file for BPM and beat grid."""
    try:
        # Load audio file with a standard sample rate for consistency
        y, sr = librosa.load(file_path, sr=22050, duration=300)  # Limit to 5 minutes
        
        if len(y) == 0:
            raise HTTPException(status_code=400, detail="Audio file appears to be empty or corrupted")
        
        duration = librosa.get_duration(y=y, sr=sr)
        
        if duration < 1.0:
            raise HTTPException(status_code=400, detail="Audio file is too short (minimum 1 second)")
        
        # Detect tempo (BPM) and beats with error handling
        try:
            tempo, beat_frames = librosa.beat.beat_track(y=y, sr=sr)
        except Exception as beat_error:
            logger.warning(f"Beat detection failed, using onset detection: {beat_error}")
            # Fallback: use onset detection
            onset_frames = librosa.onset.onset_detect(y=y, sr=sr)
            beat_frames = onset_frames
            # Estimate tempo from onsets
            if len(onset_frames) > 1:
                onset_times = librosa.frames_to_time(onset_frames, sr=sr)
                intervals = np.diff(onset_times)
                if len(intervals) > 0 and np.mean(intervals) > 0:
                    tempo = 60.0 / np.mean(intervals)
                else:
                    tempo = 120.0  # Default BPM
            else:
                tempo = 120.0
        
        # Handle numpy array tempo (librosa can return array)
        if isinstance(tempo, np.ndarray):
            bpm = float(tempo[0]) if len(tempo) > 0 else 120.0
        else:
            bpm = float(tempo) if tempo and tempo > 0 else 120.0
        
        # Ensure BPM is in reasonable range
        if bpm < 20:
            bpm = bpm * 2  # Double if too slow
        elif bpm > 300:
            bpm = bpm / 2  # Halve if too fast
        
        # Convert beat frames to timestamps (in seconds)
        beat_timestamps = librosa.frames_to_time(beat_frames, sr=sr).tolist()
        
        return AudioAnalysis(
            filename=filename,
            bpm=round(bpm, 2),
            beat_count=len(beat_timestamps),
            duration=round(duration, 2),
            beat_timestamps=beat_timestamps
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error analyzing audio: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error analyzing audio: {str(e)}")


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


@api_router.post("/export/medley")
async def export_medley(
    file1: UploadFile = File(...),
    file2: UploadFile = File(...),
    track1_start: float = Form(0.0),
    track2_start: float = Form(0.0),
    crossfade_duration: float = Form(4.0),
    output_duration: float = Form(30.0),
    track1_speed: float = Form(1.0),
    track2_speed: float = Form(1.0),
    format_type: str = Form("standard")  # "standard" or "social"
):
    """
    Export a medley that matches EXACTLY what the frontend preview plays:
    
    CLEAN SWITCH LOGIC (Social 15s):
    - 0s-6s: Track 1 plays alone (ending AT mix point)
    - 6s-9s: Crossfade (Track 1 fades OUT, Track 2 fades IN)
    - 9s-15s: Track 2 plays alone (starting FROM mix point)
    
    Mix Point = THE WALL where Track 1 ENDS and Track 2 BEGINS
    """
    
    # Validate file types
    for f in [file1, file2]:
        if not f.filename.lower().endswith(('.mp3', '.wav', '.ogg', '.flac', '.m4a')):
            raise HTTPException(status_code=400, detail=f"Invalid file type for {f.filename}")
    
    # Read file contents
    content1 = await file1.read()
    content2 = await file2.read()
    
    # Validate file sizes
    for content, fname in [(content1, file1.filename), (content2, file2.filename)]:
        if len(content) > MAX_FILE_SIZE:
            raise HTTPException(status_code=400, detail=f"File {fname} exceeds size limit")
    
    tmp_paths = []
    try:
        # Save to temp files
        with tempfile.NamedTemporaryFile(suffix=Path(file1.filename).suffix, delete=False) as tmp1:
            tmp1.write(content1)
            tmp_paths.append(tmp1.name)
        
        with tempfile.NamedTemporaryFile(suffix=Path(file2.filename).suffix, delete=False) as tmp2:
            tmp2.write(content2)
            tmp_paths.append(tmp2.name)
        
        # Load audio with pydub
        audio1 = AudioSegment.from_file(tmp_paths[0])
        audio2 = AudioSegment.from_file(tmp_paths[1])
        
        # CLEAN SWITCH timing (matches frontend preview EXACTLY)
        if format_type == "social":
            track1_solo_duration = 6.0    # Track 1 plays alone for 6s
            crossfade_duration = 3.0       # 3s crossfade
            track2_solo_duration = 6.0    # Track 2 plays alone for 6s
        else:
            track1_solo_duration = 12.0
            crossfade_duration = 6.0
            track2_solo_duration = 12.0
        
        # Mix points from vinyl positions (in seconds, at original speed)
        # track1_start = where Track 1's section ENDS (the END marker)
        # track2_start = where Track 2's section BEGINS (the START marker)
        mix_point1 = track1_start  # Track 1 END point
        mix_point2 = track2_start  # Track 2 START point
        
        # === TRACK 1 PROCESSING ===
        # Frontend preview: starts at (mixPoint1 - 6), plays until crossfade ends
        # Total Track 1 duration = solo + crossfade = 6 + 3 = 9s (at adjusted speed)
        
        # Calculate segment boundaries (in original audio time)
        t1_start_time = max(0, mix_point1 - track1_solo_duration - crossfade_duration)
        t1_end_time = mix_point1  # Ends exactly at mix point
        
        # Apply BPM adjustment via resampling
        if track1_speed != 1.0:
            # Resample to change playback speed
            new_frame_rate = int(audio1.frame_rate * track1_speed)
            audio1 = audio1._spawn(audio1.raw_data, overrides={'frame_rate': new_frame_rate})
            audio1 = audio1.set_frame_rate(44100)
            # Adjust time positions for the speed change
            t1_start_time = t1_start_time / track1_speed
            t1_end_time = t1_end_time / track1_speed
        
        # Extract Track 1 segment
        t1_start_ms = int(t1_start_time * 1000)
        t1_end_ms = int(t1_end_time * 1000)
        segment1 = audio1[t1_start_ms:t1_end_ms]
        
        # === TRACK 2 PROCESSING ===
        # Frontend preview: Track 2 starts at mixPoint2 when crossfade begins
        # It plays through crossfade + solo = 3 + 6 = 9s (at adjusted speed)
        
        t2_start_time = mix_point2  # Starts exactly at mix point
        t2_end_time = mix_point2 + crossfade_duration + track2_solo_duration
        
        # Apply BPM adjustment via resampling
        if track2_speed != 1.0:
            new_frame_rate = int(audio2.frame_rate * track2_speed)
            audio2 = audio2._spawn(audio2.raw_data, overrides={'frame_rate': new_frame_rate})
            audio2 = audio2.set_frame_rate(44100)
            # Adjust time positions for the speed change
            t2_start_time = t2_start_time / track2_speed
            t2_end_time = t2_end_time / track2_speed
        
        # Extract Track 2 segment
        t2_start_ms = int(t2_start_time * 1000)
        t2_end_ms = int(t2_end_time * 1000)
        segment2 = audio2[t2_start_ms:t2_end_ms]
        
        # Convert durations to ms
        crossfade_ms = int(crossfade_duration * 1000)
        track1_solo_ms = int(track1_solo_duration * 1000)
        
        # === BUILD THE OUTPUT (matching frontend preview) ===
        # Structure: [Track1 Solo (6s)] [Crossfade (3s)] [Track2 Solo (6s)]
        
        # Split Track 1 into solo part and crossfade part
        if len(segment1) >= crossfade_ms:
            t1_solo_part = segment1[:-crossfade_ms]  # First part plays alone
            t1_fade_part = segment1[-crossfade_ms:]  # Last part fades out during crossfade
        else:
            t1_solo_part = segment1
            t1_fade_part = AudioSegment.silent(duration=crossfade_ms)
        
        # Split Track 2 into crossfade part and solo part
        if len(segment2) >= crossfade_ms:
            t2_fade_part = segment2[:crossfade_ms]   # First part fades in during crossfade
            t2_solo_part = segment2[crossfade_ms:]  # Rest plays alone
        else:
            t2_fade_part = segment2
            t2_solo_part = AudioSegment.silent(duration=track2_solo_duration * 1000)
        
        # Apply fades to crossfade parts
        t1_fade_part = t1_fade_part.fade_out(len(t1_fade_part))
        t2_fade_part = t2_fade_part.fade_in(len(t2_fade_part))
        
        # Create crossfade section by overlaying
        crossfade_section = t1_fade_part.overlay(t2_fade_part)
        
        # Assemble final output: Solo1 + Crossfade + Solo2
        output = t1_solo_part + crossfade_section + t2_solo_part
        
        # Normalize output
        output = output.normalize()
        
        # Boost for social media
        if format_type == "social":
            output = output + 2  # +2dB boost
        
        # Export to MP3
        buffer = io.BytesIO()
        bitrate = "256k" if format_type == "social" else "192k"
        output.export(buffer, format="mp3", bitrate=bitrate)
        buffer.seek(0)
        
        # Generate filename
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        suffix = "_social" if format_type == "social" else ""
        filename = f"medley_mix{suffix}_{timestamp}.mp3"
        
        logger.info(f"Export success: {filename}, duration={len(output)}ms, format={format_type}")
        
        return StreamingResponse(
            buffer,
            media_type="audio/mpeg",
            headers={
                "Content-Disposition": f'attachment; filename="{filename}"'
            }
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
        creator=recipe.creator
    )
    doc = new_recipe.model_dump()
    doc['created_at'] = doc['created_at'].isoformat()
    await db.recipes.insert_one(doc)
    return {"status": "success", "id": new_recipe.id, "recipe": new_recipe}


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
