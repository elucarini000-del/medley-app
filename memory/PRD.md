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

### Phase 1: Backend API
- `GET /api/` - Health check
- `GET /api/health` - Service status
- `POST /api/analyze/single` - Single track BPM analysis
- `POST /api/analyze/compare` - Dual track comparison with sync score
- `GET /api/history` - Analysis history from MongoDB

### Phase 2: Interactive Vinyl UI
- **Circular Vinyl Discs**: Each track represented as interactive vinyl record
- **Drag to Seek**: Rotate discs to select song position (chorus, verse, etc.)
- **Sync Bridge**: Vertical line between discs showing alignment status
  - Neon Green + glow when beats aligned
  - Red when out of sync
  - "WAITING" state before tracks loaded
- **Audio Preview**: Short preview plays when rotating discs
- **Progress Ring**: Shows playback position around vinyl
- **Play/Pause Controls**: Toggle continuous playback per track
- **Real-time Sync Score**: Live percentage display on bridge

### Phase 3: Pro DJ Features
- **Snap-to-Beat**: Auto-aligns to nearest beat when releasing vinyl disc
- **Waveform Visualization**: Beat density visualization inside vinyl grooves
- **Beat Markers**: Neon green markers showing major beats on vinyl edge
- **Vinyl Needle**: Visual needle indicator at top of loaded tracks
- **Enhanced Glow**: Multi-layer neon green glow on sync bridge when aligned
- **PERFECT SYNC Badge**: Animated badge appears when snap results in sync
- **Snap Flash Animation**: Visual feedback when snapping to beat

## Prioritized Backlog

### P0 (Critical) - DONE
- ✅ BPM detection
- ✅ Beat grid mapping
- ✅ Sync score calculation
- ✅ Interactive vinyl disc UI
- ✅ Sync bridge visualization
- ✅ Audio preview on rotation
- ✅ Snap-to-beat auto-alignment
- ✅ Waveform visualization
- ✅ PERFECT SYNC badge

### P1 (High Priority)
- [ ] Export mix transition timestamps as JSON
- [ ] Adjust sync threshold via slider
- [ ] Crossfader for live mix preview

### P2 (Nice to Have)
- [ ] Save/load mix sessions
- [ ] Share results feature
- [ ] Multiple track support (3+ vinyls)
- [ ] BPM matching suggestions

## Next Tasks
1. Add export feature for mix timestamps
2. Crossfader control for simultaneous preview
3. BPM tempo adjustment slider
4. User accounts to save analysis history
