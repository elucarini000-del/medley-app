#!/usr/bin/env python3
"""
LALAL.AI Stem Separation Script for Medley
Processes audio files and separates vocals from instrumentals
"""

import os
import sys
import time
import requests
from pathlib import Path
from dotenv import load_dotenv

# Load environment variables
load_dotenv(Path(__file__).parent / '.env')

# Configuration
API_KEY = os.environ.get('LALALAI_API_KEY')
URL_API = "https://www.lalal.ai/api/v1/"
INPUT_DIR = Path(__file__).parent / 'uploads'
OUTPUT_DIR = Path(__file__).parent / 'output_lala'

# Ensure output directory exists
OUTPUT_DIR.mkdir(exist_ok=True)


def upload_file(file_path: str) -> str:
    """Upload file to LALAL.AI and return source_id."""
    url = URL_API + "upload/"
    filename = os.path.basename(file_path)
    
    headers = {
        "Content-Disposition": f'attachment; filename="{filename}"',
        "X-License-Key": API_KEY,
    }
    
    print(f"  📤 Uploading {filename}...")
    
    with open(file_path, "rb") as f:
        response = requests.post(url, data=f, headers=headers, timeout=60)
    
    if response.status_code != 200:
        raise RuntimeError(f"Upload failed: {response.status_code} - {response.text}")
    
    result = response.json()
    source_id = result["id"]
    print(f"  ✅ Uploaded! Source ID: {source_id}")
    return source_id


def start_split(source_id: str, stem: str = "vocals") -> str:
    """Start stem separation task and return task_id."""
    url = URL_API + "split/stem_separator/"
    headers = {"X-License-Key": API_KEY}
    
    split_params = {
        "source_id": source_id,
        "presets": {
            "stem": stem,
            "extraction_level": "deep_extraction",  # More detail
        },
    }
    
    print(f"  🎵 Starting {stem} separation...")
    
    response = requests.post(url, json=split_params, headers=headers, timeout=30)
    
    if response.status_code != 200:
        raise RuntimeError(f"Split failed: {response.status_code} - {response.text}")
    
    task_id = response.json()["task_id"]
    print(f"  ✅ Task started! Task ID: {task_id}")
    return task_id


def check_task(task_id: str) -> dict:
    """Poll task status until completion."""
    url = URL_API + "check/"
    headers = {"X-License-Key": API_KEY}
    check_body = {"task_ids": [task_id]}
    
    last_progress = -1
    
    while True:
        response = requests.post(url, json=check_body, headers=headers, timeout=30)
        
        if response.status_code != 200:
            raise RuntimeError(f"Check failed: {response.status_code} - {response.text}")
        
        result = response.json()
        
        if task_id not in result["result"]:
            raise RuntimeError(f"Task {task_id} not found")
        
        task_status = result["result"][task_id]
        status = task_status.get("status")
        
        if status == "success":
            print(f"\r  ✅ Processing complete! (100%)")
            return task_status["result"]
        
        elif status == "cancelled":
            raise RuntimeError("Task was cancelled")
        
        elif status == "progress":
            progress = int(task_status.get("progress", 0))
            if progress != last_progress:
                print(f"\r  ⏳ Processing... {progress}%", end="", flush=True)
                last_progress = progress
        
        elif status == "error":
            raise RuntimeError(f"Task error: {task_status.get('error', 'Unknown error')}")
        
        time.sleep(3)


def download_file(url: str, output_dir: Path, label: str, original_name: str) -> str:
    """Download separated track."""
    response = requests.get(url, stream=True, timeout=120)
    
    if response.status_code != 200:
        raise RuntimeError(f"Download failed: {response.status_code}")
    
    # Get filename from header or create one
    content_disp = response.headers.get("Content-Disposition", "")
    if "filename=" in content_disp:
        # Extract filename
        filename = content_disp.split("filename=")[-1].strip('"').strip("'")
    else:
        # Create filename based on original + label
        base = Path(original_name).stem
        ext = Path(original_name).suffix or ".mp3"
        filename = f"{base}_{label}{ext}"
    
    file_path = output_dir / filename
    
    with open(file_path, "wb") as f:
        for chunk in response.iter_content(chunk_size=8192):
            if chunk:
                f.write(chunk)
    
    return str(file_path)


def delete_source(source_id: str):
    """Delete source file from LALAL.AI storage."""
    url = URL_API + "delete/"
    headers = {"X-License-Key": API_KEY}
    
    response = requests.post(url, json={"source_id": source_id}, headers=headers, timeout=30)
    
    if response.status_code != 200:
        print(f"  ⚠️ Warning: Could not delete from storage: {response.text}")


def process_file(file_path: Path, stem: str = "vocals"):
    """Process a single audio file."""
    print(f"\n{'='*60}")
    print(f"🎧 Processing: {file_path.name}")
    print(f"{'='*60}")
    
    try:
        # 1. Upload
        source_id = upload_file(str(file_path))
        
        # 2. Start split
        task_id = start_split(source_id, stem)
        
        # 3. Wait for completion
        result = check_task(task_id)
        
        # 4. Download tracks
        print(f"\n  📥 Downloading separated tracks...")
        for track in result.get("tracks", []):
            track_url = track["url"]
            track_label = track["label"]
            downloaded = download_file(track_url, OUTPUT_DIR, track_label, file_path.name)
            print(f"    ✅ {track_label}: {Path(downloaded).name}")
        
        # 5. Cleanup (optional - saves storage on LALAL.AI)
        delete_source(source_id)
        
        print(f"\n  🎉 Successfully processed {file_path.name}!")
        return True
        
    except Exception as e:
        print(f"\n  ❌ Error processing {file_path.name}: {e}")
        return False


def main():
    """Main function to process all files."""
    print("=" * 60)
    print("🎵 LALAL.AI Stem Separation for Medley")
    print("=" * 60)
    
    # Verify API key
    if not API_KEY:
        print("❌ ERROR: LALALAI_API_KEY not set in .env file!")
        sys.exit(1)
    
    print(f"📁 Input folder: {INPUT_DIR}")
    print(f"📁 Output folder: {OUTPUT_DIR}")
    print(f"🔑 API Key: {API_KEY[:8]}...")
    
    # Get audio files
    audio_extensions = {'.mp3', '.wav', '.flac', '.m4a', '.ogg', '.aac'}
    audio_files = [f for f in INPUT_DIR.iterdir() 
                   if f.is_file() and f.suffix.lower() in audio_extensions]
    
    if not audio_files:
        print(f"\n❌ No audio files found in {INPUT_DIR}")
        sys.exit(1)
    
    print(f"\n📋 Found {len(audio_files)} audio files:")
    for f in audio_files:
        print(f"   - {f.name}")
    
    # Process each file
    success_count = 0
    for audio_file in audio_files:
        if process_file(audio_file, stem="vocals"):
            success_count += 1
    
    # Summary
    print("\n" + "=" * 60)
    print(f"✅ COMPLETE: {success_count}/{len(audio_files)} files processed")
    print(f"📁 Output saved to: {OUTPUT_DIR}")
    print("=" * 60)


if __name__ == "__main__":
    main()
