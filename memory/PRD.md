# Medley - Audio Analysis Engine PRD

## Original Problem Statement
Build Medley - an app for dancers and creators to mix songs. Step 1: Audio Analysis Engine with Python backend (librosa, pydub), API endpoint accepting two MP3 files, BPM detection, beat grid mapping, sync score calculation, and green/red status based on 50ms threshold.

## User Personas
- **Dancers**: Need to find songs with matching BPM for choreography
- **DJs/Creators**: Want to mix songs seamlessly by analyzing beat alignment
- **Music Producers**: Analyze track compatibility before mixing

## Core Requirements (Static)
- [x] Python backend with librosa and pydub
- [x] API endpoint for dual MP3 upload
- [x] BPM detection per track
- [x] Beat grid mapping (timestamps)
- [x] Sync score calculation (50ms threshold)
- [x] Green/Red status indicator
- [x] 25MB file size limit
- [x] Dark theme UI (music production style)
- [x] Neon Green/Deep Purple/Electric Blue color scheme

## What's Been Implemented (Dec 2025)
- **Backend API** (`/app/backend/server.py`):
  - `GET /api/` - Health check
  - `GET /api/health` - Service status
  - `POST /api/analyze/single` - Single track BPM analysis
  - `POST /api/analyze/compare` - Dual track comparison with sync score
  - `GET /api/history` - Analysis history from MongoDB

- **Frontend** (`/app/frontend/src/App.js`):
  - Dual upload zones with drag & drop
  - File validation (type, size)
  - Analysis results display
  - Sync status indicator (green/red with pulse animation)
  - Beat grid visualization
  - BPM display for both tracks
  - Toast notifications

## Prioritized Backlog

### P0 (Critical)
- ✅ BPM detection
- ✅ Beat grid mapping
- ✅ Sync score calculation
- ✅ Upload interface

### P1 (High Priority)
- [ ] Audio preview player
- [ ] Download analysis report
- [ ] Adjust sync threshold via UI

### P2 (Nice to Have)
- [ ] Waveform visualization with actual audio data
- [ ] Recommended mix points
- [ ] Save/load analysis sessions
- [ ] Share results feature

## Next Tasks
1. Add audio preview/playback functionality
2. Visual beat grid comparison overlay
3. Export analysis results as PDF/JSON
4. User accounts to save analysis history
