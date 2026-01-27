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

### Phase 4: Advanced Controls (Dec 2025)
- **Crossfader**: Horizontal slider to preview audio transition (0-100%)
  - Real-time volume mixing between Track 1 and Track 2
  - "Preview Mix" button to hear the blend
- **BPM Matcher**: Speed adjustment sliders (80%-120%)
  - Independent control for each track
  - "Auto Match" button calculates target BPM and adjusts both tracks
  - Live BPM display updates as adjustment changes
- **Export The Medley**: Download button creates crossfaded MP3
  - Uses pydub for audio processing
  - Applies BPM adjustments and crossfade
  - 30-second output with 4-second crossfade
- **Full Auto Mode**: Primary "Full Auto Analysis" button for one-click analysis
- **Collapsible Panel**: Advanced controls hidden by default, expandable for power users

### Phase 5: Final Polish (Dec 2025)
- **Social Export**: TikTok/Instagram button exports 15-second snippet
  - Higher quality (256k bitrate)
  - +3dB volume boost for mobile speakers
  - Shorter 2-second crossfade for social clips
- **AI Branding**: Bot icon with neon glow on "Full Auto Analysis" button
- **Community Recipes**: Placeholder section showing successful mixes
  - 4 sample recipes with track names, BPM, sync scores
  - Creator attribution and like counts
  - Color-coded sync scores (green/blue/red)
  - Ready for user-generated content in future

### Phase 6: Centered Export & Database (Dec 2025)
- **Centered Export**: Fixed export to center on sync point
  - 15s social: 7.5s before + 7.5s after sync point
  - 30s standard: 15s before + 15s after sync point
  - BPM adjustments properly applied before segment extraction
- **Mix Here Marker**: Red visual marker on vinyls showing exact mix point
  - Fixed at top of vinyl with "MIX HERE" label
  - Shows where the transition will occur
- **Preview 15s Button**: Play exactly what will be exported
  - Crossfade animation during preview
  - Stop button to cancel preview
- **Save Recipe to Database**: MongoDB integration
  - POST /api/recipes saves new recipes
  - Stores sync points, BPM adjustments, track info
- **Like Recipes**: Community engagement
  - POST /api/recipes/{id}/like endpoint
  - Real-time like count updates

## Prioritized Backlog

### P0 (Critical) - ALL DONE ✅
- ✅ BPM detection
- ✅ Beat grid mapping
- ✅ Sync score calculation
- ✅ Interactive vinyl disc UI
- ✅ Sync bridge visualization
- ✅ Audio preview on rotation
- ✅ Snap-to-beat auto-alignment
- ✅ Waveform visualization
- ✅ PERFECT SYNC badge
- ✅ Crossfader with preview
- ✅ BPM Matcher with auto-match
- ✅ Export medley as MP3
- ✅ Social export (TikTok/IG)
- ✅ AI branding on Full Auto
- ✅ Community Recipes section
- ✅ Centered export (7.5s before/after)
- ✅ Mix Here visual marker
- ✅ Preview 15s button
- ✅ Save recipes to MongoDB
- ✅ Like recipes

### P1 (High Priority)
- [ ] Loop section selection (mark in/out points)
- [ ] Cue point markers
- [ ] Save/load mix projects

### P2 (Nice to Have)
- [ ] Multiple track support (3+ vinyls)
- [ ] Effects (reverb, echo, filter)
- [ ] Share medley to social media

## Next Tasks
1. Add loop section markers for precise selection
2. Cue point system for quick navigation
3. Project save/load functionality
4. User accounts to save analysis history
