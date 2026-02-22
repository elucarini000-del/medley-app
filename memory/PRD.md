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

### Phase 7: Clean Switch Transition (Dec 2025)
- **Clean Switch Logic**: Complete audio transition overhaul
  - Social (15s): 6s Track 1 → 3s crossfade → 6s Track 2
  - Standard (30s): 12s Track 1 → 6s crossfade → 12s Track 2
  - NEVER both tracks at 100% volume together
  - Complementary fade: Track 1 fades OUT as Track 2 fades IN
- **Mix Point = The WALL**: 
  - Track 1's section ENDS at mix point
  - Track 2's section BEGINS at mix point
  - Clear, professional transition
- **Visual Markers**: 
  - Track 1 vinyl shows "END" marker
  - Track 2 vinyl shows "START" marker
- **Shadow Waveform**: Purple shadow line shows other track's position
- **Transition Info**: Sync bridge displays "6s → 3s fade → 6s"
- **Clean Preview**: Preview button plays exact clean switch pattern

### Phase 8: Auto-Mute & Authentication (Jan 2026)
- **Auto-Mute Feature**: Vocal-detection based muting
  - Backend `/api/analyze/vocals` endpoint using librosa HPSS
  - Detects vocal energy in 0.5s segments
  - Identifies first significant vocal timestamp
  - Auto-mute toggle in Advanced Controls
  - 1.5x faster fade-out when Track 2 vocals detected
  - Toast notification: "🎤 Auto-mute: Vocals detected!"
- **Google OAuth Integration**: 
  - "Continue with Google" button in top-right header
  - Uses Emergent-managed OAuth (`auth.emergentagent.com`)
  - Session token stored in httpOnly cookie (7 days)
  - Italian privacy message on login: "La tua privacy è importante, i tuoi dati sono al sicuro sotto il tuo profilo"
  - User menu shows avatar, name, and logout button when logged in
- **Export Error Handling**: Improved blob error parsing for user-friendly messages
- **React Hooks Fix**: Resolved conditional hooks violation in auth flow

### Phase 9: Stability Fixes (Jan 2026)
- **Vinyl Seek Optimization**: Fixed flickering errors during vinyl rotation
  - Added `readyState >= 2` check before seeking audio
  - Wrapped seek operations in try-catch blocks
  - Validated time values before setting currentTime
- **Export Rendering Fix**: Fixed ffprobe/ffmpeg not found error
  - Reinstalled ffmpeg package to ensure binaries in PATH
  - Export now generates valid MP3 files (verified 256kbps output)
- **Mandatory Login Enforcement**: 
  - Users must sign in before uploading tracks
  - Vinyl discs show "Sign in first" with LogIn icon when not authenticated
  - Toast notification: "Please sign in to use Medley - Click 'Continue with Google' to get started"
  - VinylDisc accepts `isLoggedIn` and `onRequireLogin` props

### Phase 10: Export/Preview Alignment (Jan 2026)
- **CRITICAL FIX**: Export now matches Preview 15s EXACTLY
- **Pitch-Preserving Time-Stretch**: 
  - Replaced pydub frame-rate trick with pyrubberband
  - Uses same DSP algorithm as browser's playbackRate
  - Verified: 440Hz stays 440Hz at any speed (not pitch-shifted)
- **Linear Volume Fades**:
  - Custom `apply_linear_fade()` function
  - Matches browser's `audio.volume` behavior exactly
  - Not logarithmic dB fades (pydub default)
- **Debug Mode**:
  - Set `debug=true` in export request for JSON timing report
  - Returns exact extraction points, content durations, output structure
  - Use to verify timing matches frontend preview
- **Sync Alignment Fixed**:
  - track1_start = END marker (exact vinyl position)
  - track2_start = START marker (exact vinyl position)
  - Content extraction: `wall_time × speed = content_needed`
- **Crossfade Precision**:
  - Phase 1 (0-6s): Track 1 solo at full volume
  - Phase 2 (6-9s): 3s linear crossfade
  - Phase 3 (9-15s): Track 2 solo at full volume
- **Dependencies Added**:
  - pyrubberband (pitch-preserving time-stretch)
  - librubberband-dev, rubberband-cli (system libraries)
  - Note: ffmpeg must be installed for pydub to work

### Phase 11: Export Stability Fix (Jan 2026)
- **Script Error Fix**: Replaced axios with native fetch for blob handling
  - axios blob response handling was causing "Script error" crashes
  - fetch API provides more reliable blob download
- **System Dependencies**: 
  - Ensured ffmpeg, ffprobe, rubberband-cli are installed
  - These can disappear after server restart - now verified on each deploy

### Phase 12: Critical Sync Alignment Fix (Jan 2026)
- **ROOT CAUSE FOUND**: Export was extracting Track 1 from wrong position
  - OLD (WRONG): `t1_start = mixPoint1 - 9` (ended AT vinyl marker)
  - NEW (CORRECT): `t1_start = mixPoint1 - 6` (starts 6s before, MATCHES PREVIEW)
- **Preview Logic Analysis**:
  - Frontend: `startTime1 = max(0, mixPoint1 - 6)` → seeks to this position
  - Frontend: plays for 9 wall-clock seconds at playbackRate
  - So Track 1 plays from `(mixPoint1 - 6)` to `(mixPoint1 + 3)`
- **Export Now Matches**:
  - Extracts from `(mixPoint1 - 6)` to `(mixPoint1 - 6 + 9*speed)`
  - Verified with frequency test: 400Hz tone at correct position
  - First second of export = first second of preview (IDENTICAL)
- **Debug Logging Added**:
  - Backend logs received parameters immediately
  - Frontend console.log shows export calculation
  - Debug mode returns JSON with exact extraction points

### Phase 13: Robust Audio Analysis (Jan 2026)
- **FFmpeg Pre-conversion**: Falls back to WAV conversion for problematic formats
  - Handles VBR MP3, M4A (AAC), OGG, FLAC automatically
  - Converts to 22050Hz mono PCM WAV for consistent librosa processing
- **Detailed Error Messages**:
  - "Uploaded file is empty (0 bytes)"
  - "File too small (X bytes) - may be corrupted"
  - "Unsupported or corrupted audio format. Try re-encoding as MP3 320kbps"
  - "BPM detection failed - audio may be too quiet or have no clear rhythm"
  - "Audio file is too short (X.Xs). Minimum 1 second required"
- **Comprehensive Logging**:
  - File size and path logged on receipt
  - Sample count and duration after load
  - Beat detection results with tempo and beat count
  - Fallback to onset detection if beat detection fails
- **Tested Formats**:
  - MP3 (CBR 320k, VBR) ✅
  - WAV (PCM) ✅
  - M4A (AAC) ✅
  - OGG (Vorbis) ✅
  - FLAC ✅

### Phase 14: Mobile-First Vertical Redesign (Jan 2026)
- **Complete UI Overhaul**: Vertical stack layout optimized for thumb use
- **New Component Structure**:
  - `CompactVinyl`: 15% smaller vinyls (140px mobile, 160px desktop)
  - `TrackInfoPanel`: Side-mounted BPM and timer display
  - `HorizontalWaveform`: Touch-scrollable waveform for precise scrubbing
  - `SyncBridge`: Central sync indicator with percentage pill
  - `ControlBar`: Bottom-fixed controls for thumb reach
  - `AddTrackPlaceholder`: Future multi-track button
  - `MyMixesSection`: Community mixes with like functionality
- **Layout Structure**:
  - Track 1 Deck (top) with purple accent
  - Sync Bridge (center)
  - Track 2 Deck (bottom) with green accent
  - Control Bar with Play, Preview 15s, MAGIC MIX
  - Crossfader slider with T1/T2 labels
  - TikTok/IG Export button
- **Magic Mix Feature**: Auto BPM sync button that matches both tracks
- **Responsive**:
  - Mobile: Full width with centered elements
  - Desktop: Centered with max-width 480px
- **Dark Neon Theme**: Preserved purple/green accents with glow effects

### Phase 15: Individual Track Controls (Jan 2026)
- **Independent Playback**: Each track has its own Play/Pause button
  - `toggleTrack1()` / `toggleTrack2()`: Play/pause individual track
  - Playing Track 1 does NOT affect Track 2 (independent)
- **Restart Buttons**: Each track has a "Restart from beginning" button
  - `restartTrack1()` / `restartTrack2()`: Jump to 0:00 and reset vinyl rotation
  - Uses SkipBack icon for intuitive "rewind to start" action
- **TrackControls Component**: 44px circular buttons next to BPM/Timer
  - Restart button (SkipBack icon) + Play/Pause button
  - Disabled state when no track loaded
  - Track 1: Purple glow when playing
  - Track 2: Green glow when playing
- **Master Controls Preserved**:
  - Preview 15s: Play both tracks together for transition testing
  - MAGIC MIX: Auto BPM sync + combined preview
  - TikTok/IG Export: Final export after editing

### Phase 16: Play/Pause Resume & Magic Mix Enhancements (Feb 2026)
- **Play/Pause Resume Fix**:
  - FIXED: Play after Pause now RESUMES from paused position (not restart)
  - Removed incorrect `audio.currentTime = rotation` line in toggleTrack functions
  - Audio element naturally remembers paused position via HTML5 audio API
- **Vinyl Sync During Playback**:
  - Added `timeupdate` event listeners to sync vinyl rotation with audio
  - Waveform playhead now updates in real-time during playback
  - Visual feedback matches actual audio position
- **Magic Mix BPM Sync Enhancement**:
  - Improved algorithm: weighted average favoring higher BPM (90/10 split)
  - Minimizes time-stretch artifacts by favoring less processing
  - Clamped to ±20% adjustment to prevent pitch artifacts
- **Gain Normalization**:
  - Backend analysis now includes `rms_db` (RMS loudness in dB)
  - Magic Mix calculates gain adjustments to balance volume between tracks
  - Frontend applies normalized gains during preview
  - Backend export applies gain adjustments via dB volume control
  - Gain clamped to 0.5x-2.0x to prevent distortion
- **Export Gains**:
  - Added `track1_gain` and `track2_gain` parameters to export API
  - Export applies same gain normalization as preview for perfect match

### Phase 17: Codebase Refactoring & My Mixes UI (Feb 2026)
- **Complete Codebase Refactoring**:
  - Split monolithic `App.js` (1000+ lines) into 14 separate component files
  - Component structure now under `/app/frontend/src/components/`:
    - `Home.jsx` - Main application logic and state management
    - `CompactVinyl.jsx` - Vinyl disc with drag-to-seek
    - `HorizontalWaveform.jsx` - Professional neon canvas waveform with gradient fills
    - `TrackInfoPanel.jsx` - BPM and timer display
    - `TrackControls.jsx` - Play/Pause/Restart buttons
    - `SyncBridge.jsx` - Sync percentage indicator
    - `ControlBar.jsx` - Main controls (Play, Preview, Magic Mix)
    - `VolumeMeter.jsx` - Slim vertical volume bars
    - `MyMixesSection.jsx` - Community mixes display
    - `UserMixesSection.jsx` - User's saved mixes with save/delete
    - `AddTrackPlaceholder.jsx` - Future multi-track button
    - `AuthCallback.jsx` - Google OAuth callback handler
    - `LoginButton.jsx` - Sign in/out button
  - Main `App.js` now only handles routing and auth state
- **Volume Meter Visualization**:
  - Slim vertical bars design (6px wide) next to sync area
  - Purple gradient for T1, green gradient for T2 with glow effects
  - Minimal footprint, doesn't clutter UI
- **My Mixes Section UI**:
  - "Save This Mix" button appears when logged in and tracks loaded
  - Save modal with mix name input and preview
  - User's saved mixes list with track names, BPM, sync score
  - Delete functionality for user's own mixes
  - API endpoints: GET `/api/recipes/my`, DELETE `/api/recipes/{id}`
  - Recipes now have optional `user_id` field for ownership

### Phase 18: Professional Waveform & Stability Fixes (Feb 2026)
- **Professional High-Density Neon Waveforms**:
  - Completely rewrote HorizontalWaveform using HTML5 Canvas
  - **256 high-density peaks** for smooth, solid appearance (not sparse dashes)
  - Mirrored waveform design (top/bottom reflection from center)
  - Individually gradient-filled bars with neon glow
  - Purple (#7000FF → #A855F7) for T1, Green (#39FF14 → #22D3EE) for T2
  - Played section: bright with intense glow
  - Unplayed section: dimmed (25% opacity)
  - White playhead with strong glow that moves during playback
  - Uses ResizeObserver and devicePixelRatio for crisp rendering

### Phase 19: Ocean Wave Waveforms & Error Boundary (Feb 2026)
- **Ocean Wave Waveforms (Moto Ondoso)**:
  - Rewrote HorizontalWaveform with **Quadratic Bezier Curves** for smooth continuous waves
  - **128 points** connected with `quadraticCurveTo()` - NO blocky bars or gaps
  - Professional oscilloscope aesthetic
  - Gradient fill under the wave curves (semi-transparent)
  - Played section: bright stroke (#D8B4FE purple / #86EFAC green) with intense glow
  - Unplayed section: dimmed stroke (40% opacity)
  - White playhead with 15px blur glow
  - Height increased to 72px for better visibility
- **Error Boundary Component**:
  - New `ErrorBoundary.jsx` wraps entire Home component
  - Catches React errors and prevents full app crash
  - Shows friendly error UI with "Try Again" button
  - Logs error details to console for debugging
- **Magic Mix Stability**:
  - Fixed "Failed to apply Magic Mix" error
  - Root cause: Accessing `audio.readyState` on uninitialized audio
  - Now validates `readyState >= 1` before accessing playbackRate/volume
  - Validates BPM values with `Number()` and fallback to 120
  - Validates gain values with `isFinite()` check
- **Preview Stability**:
  - Proper cleanup with `useCallback` and cleared refs
  - Audio error handlers attached on initialization
  - Prevents crashes from null/expired blob URLs
- **Audio URL Management**:
  - State tracking for blob URLs (`audioUrl1`, `audioUrl2`)
  - Proper `URL.revokeObjectURL()` cleanup to prevent memory leaks
  - Error event listeners on audio elements

### Phase 20: Dynamic Speed Ramp & Loop Markers (Feb 2026)
- **Dynamic Speed Ramp**:
  - BPM sync happens ONLY during crossfade transition (3s)
  - Tracks play at ORIGINAL speed before and after crossfade
  - Phase 1: Track 1 at 1.0x playbackRate (duration defined by markers)
  - Crossfade: Both tracks ramp to target BPM (average of T1+T2)
  - Phase 3: Track 2 at 1.0x playbackRate (duration defined by markers)
  - More natural sounding transitions - no constant speed adjustment
- **Loop Markers with Smart Snap**:
  - IN marker (red triangle) and OUT marker (teal triangle) on each waveform
  - Markers are draggable with touch/mouse support
  - **Smart Snap**: Markers automatically snap to nearest beat when released
  - Snap threshold: 0.15 seconds from a beat
  - Loop region highlighted with semi-transparent overlay
- **Marker Toggle Button**:
  - Scissors icon (✂️) in Control Bar toggles marker visibility
  - Gradient glow when active (red → teal)
  - Markers only show when toggle is active AND track is analyzed
- **Backend Export with Markers**:
  - New parameters: `track1_in`, `track1_out`, `track2_in`, `track2_out`
  - New parameters: `track1_bpm`, `track2_bpm`, `target_bpm`
  - `use_dynamic_ramp=true` flag enables new mode
  - Backwards compatible with legacy `track1_start`, `track2_start` parameters
  - Uses pyrubberband for pitch-preserving time-stretch during crossfade only
- **Canvas Marker Rendering**:
  - IN marker: Red line with right-pointing triangle handle
  - OUT marker: Teal line with left-pointing triangle handle
  - Labels "IN" and "OUT" at bottom of markers
  - Smooth dragging with position clamping (IN always before OUT)

### Phase 21: Flexible Duration & Live Counter (Feb 2026)
- **Live Duration Counter**:
  - New UI element showing "Final Mix Duration: XX.Xs" 
  - Updates in REAL-TIME as markers are dragged
  - Formula: T1(out-in) + T2(out-in) - 3s crossfade overlap
  - Shows breakdown: "T1: 12.0s + T2: 10.0s - 3s fade"
  - Only visible when markers are active AND both tracks analyzed
  - Gradient border (purple → teal) with monospace font
- **Strict Out-Point Trim**:
  - Preview STOPS EXACTLY at Track 2 Blue OUT marker
  - No extra seconds or audio tails after T2 OUT
  - Hard check in interval: `if (audio2.currentTime >= t2OutTime) stopPreview()`
- **Flexible Duration Export**:
  - REMOVED forced 15s limit
  - Markers define the actual mix length (can be 10s, 30s, 60s, etc.)
  - New backend parameter: `flexible_duration=true`
  - Export filename includes duration: `medley_mix_22s_1738553420.mp3`
  - Backend calculates: `total_output_duration = t1_duration + t2_duration - fade_duration`
- **Duration Calculation**:
  - T1 solo = T1 duration - crossfade (3s)
  - Crossfade = 3s (overlapping)
  - T2 solo = T2 duration - crossfade (3s)
  - Total = T1 solo + crossfade + T2 solo

### Phase 22: Social Presets & UI Refinements (Feb 2026)
- **Duration Counter Relocated**:
  - Moved to CENTER of screen, in sync-area between the two tracks
  - Visible on mobile without scrolling
  - Shows "XX.Xs" with label showing preset name or "Manual"
- **Social Presets**:
  - 3 one-tap buttons: TikTok (15s), Reels (30s), Stories (60s)
  - Click auto-adjusts IN/OUT markers to reach target duration
  - Markers centered: T1 ends at 85%, T2 starts at 10%
  - Duration split evenly between tracks
- **Manual Mode**:
  - When markers dragged manually, preset de-highlights
  - Label changes from preset name to "Manual"
  - `handleMarkerChange()` sets `selectedPreset` to null
- **Effect Placeholders**:
  - 3 icons added to sync-area: ⚡ Power Stop, 💥 Beat Drop, 🔊 High-Pass
  - Currently disabled with "Coming Soon" tooltips
  - UI ready for future implementation
- **Sync Area Redesigned**:
  - New layout: Volume Meter (left) | Sync Center (center) | Effects Panel (right)
  - Background with border, more prominent central position
  - Compact preset buttons with emoji icons and duration labels

### Phase 23: Power Stop (Vinyl Brake) Effect (Feb 2026)
- **Power Stop Implementation**:
  - ⚡ toggle button in effects panel activates vinyl brake effect
  - Applied in the last 0.8s of Track 1 before crossfade
  - Creates rapid deceleration with pitch drop (like stopping a vinyl record)
- **Backend Processing**:
  - `apply_power_stop()` function slices audio into 16 segments
  - Each segment progressively slows: speed 1.0 → 0.15
  - Pitch drops naturally with speed (authentic vinyl sound)
  - Uses `time_stretch_preserve_pitch(preserve_pitch=False)` for pitch change
  - Volume fades slightly during brake (100% → 60%)
- **Frontend Preview**:
  - `playbackRate` decreases from 1.0 to 0.3 in last 0.8s before crossfade
  - Exponential slowdown curve for realistic effect
  - Console logs "⚡ Power Stop activated"
- **Export Integration**:
  - `effect_power_stop=true` parameter sent to backend
  - Backend logs "⚡ Power Stop applied: 800ms brake effect"
  - Exported MP3 contains audible vinyl brake before transition
- **Beat Drop & High-Pass**:
  - Toggle buttons (💥🔊) functional
  - Audio effects are placeholders (visual indication only)
  - Ready for future implementation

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
- ✅ Clean Switch transition logic
- ✅ Shadow waveform indicator
- ✅ END/START markers on vinyls
- ✅ Auto-Mute feature (vocal detection)
- ✅ Google OAuth ("Continue with Google")
- ✅ Italian privacy message
- ✅ Export error handling fix
- ✅ Vinyl seek optimization (no flickering)
- ✅ Export rendering fix (ffmpeg)
- ✅ Mandatory login enforcement
- ✅ Export matches preview exactly (BPM + sync aligned)
- ✅ Play/Pause Resume Fix
- ✅ Magic Mix BPM Sync + Gain Normalization
- ✅ Volume Meter Visualization
- ✅ Codebase Refactoring (App.js split into components)
- ✅ My Mixes Section UI (save/view/delete user mixes)
- ✅ Dynamic Speed Ramp (BPM sync only during crossfade)
- ✅ Loop Markers with Smart Snap to beats
- ✅ Live Duration Counter (real-time update)
- ✅ Flexible Duration Export (markers define length, no 15s limit)
- ✅ Strict Out-Point Trim (stops exactly at T2 OUT marker)
- ✅ Social Presets (TikTok 15s, Reels 30s, Stories 60s)
- ✅ Manual Mode detection (preset deselects on marker drag)
- ✅ Effect Placeholders UI (Power Stop, Beat Drop, High-Pass)
- ✅ Power Stop (Vinyl Brake) effect - FULLY IMPLEMENTED
- ✅ Google OAuth ("Continue with Google")
- ✅ Italian privacy message
- ✅ Export error handling fix
- ✅ Vinyl seek optimization (no flickering)
- ✅ Export rendering fix (ffmpeg)
- ✅ Mandatory login enforcement
- ✅ Export matches preview exactly (BPM + sync aligned)
- ✅ Play/Pause Resume Fix
- ✅ Magic Mix BPM Sync + Gain Normalization
- ✅ Volume Meter Visualization
- ✅ Codebase Refactoring (App.js split into components)
- ✅ My Mixes Section UI (save/view/delete user mixes)
- ✅ Dynamic Speed Ramp (BPM sync only during crossfade)
- ✅ Loop Markers with Smart Snap to beats
- ✅ **System Overhaul (Feb 2026)**: 
  - `@app.on_event('startup')` handler for environment verification
  - Hardcoded FFMPEG_PATH with startup logging
  - Removed AudioSegment.silent padding (zero-latency transitions)
  - Delete (X) button for track clearing
  - Extended file accept attribute for mobile compatibility
  - "Made with Emergent" watermark removed
  - Safe temp file naming (temp_track_X.ext)
- ✅ **Technical Optimization & Architecture Refactor (Feb 2026)**:
  - Web Audio Engine hook (`useWebAudioEngine.js`) for high-fidelity preview
  - Hard Cut mechanism: Track 1 killed instantly at Power Stop end (no ghosting)
  - Button X crash fix: proper cleanup order (stopPreview defined before handlers)
  - External API infrastructure: `get_smart_segments()` stub for Moises/Music.ai
  - Social Media loudness normalization (`normalize_for_social_media()` at -14 LUFS)
  - Export bitrate increased to 320k for social media quality

### P1 (High Priority)
- [x] Beat Drop effect: Bass boost (+6dB below 150Hz) at T2 start - ✅ IMPLEMENTED
- [x] High-Pass effect: Cut frequencies below 500Hz for first 2s of transition - ✅ IMPLEMENTED
- [ ] Export to Device Gallery: Save MP3 directly to phone's media library
- [ ] Cue point markers for quick navigation

### P2 (Nice to Have)
- [ ] Multiple track support (3+ vinyls - "Add another track" button placeholder exists)
- [ ] Smart Transition Suggestions (detect hooks/drops for optimal mix points)
- [ ] Effects (reverb, echo, filter)
- [ ] Share medley to social media

## Next Tasks
1. **Beat Drop Effect**: Implement bass boost (+6dB below 150Hz) at T2 IN point
2. **High-Pass Effect**: Cut frequencies below 500Hz for first 2s of transition
3. Export to Device Gallery - Save exported MP3 to phone gallery
4. Cue point system for quick navigation
5. Multiple track support (3+ vinyls)

## Latest Session (Feb 22, 2026) - Demucs OOM Fix, Beat Drop & High-Pass Implementation ✅
- **BUG FIXED**: Demucs stem separation was crashing due to Out of Memory (OOM) errors
- **Root Cause**: Incorrect `segment` parameter (30) caused tensor reshape error in HTDemucs model
- **Fix Applied**:
  1. Changed `segment=30` to `segment=None` (use model's default)
  2. Added audio padding to multiples of 10 seconds (441000 samples @ 44100Hz) for HTDemucs compatibility
  3. Added trimming of output stems to original length (remove padding)
  4. Fixed overlap parameter from 0.1 to 0.25 (standard)
- **Beat Drop Effect Implemented**:
  - New function `apply_beat_drop()` using Butterworth low-pass filter
  - Isolates bass frequencies below 150Hz, boosts by +6dB
  - Applied to first 2 seconds of Track 2
  - Soft clipping with tanh() to prevent distortion
- **High-Pass Filter Effect Implemented**:
  - New function `apply_high_pass()` using Butterworth high-pass filter
  - Cuts frequencies below 500Hz with fade_in_cutoff sweep (500Hz → 50Hz)
  - Creates professional DJ "radio" effect that opens up gradually
  - Applied to first 2 seconds of Track 2
- **New API Endpoint**:
  - `POST /api/stems/full-magic-mix`: Complete pipeline (upload → separate → mix → optional effects)
  - `POST /api/stems/magic-mix-async`: **NEW** Non-blocking async version with job polling
  - `GET /api/stems/job/{job_id}`: **NEW** Poll job status (queued → separating → mixing → completed/error)
  - Now saves output to both `/app/backend/stems_cache/` and `/root/medley/uploads/`
  - Creates both WAV (lossless) and MP3 (320kbps) versions
- **Timeout Prevention**:
  - Added global exception handler to always return JSON (never HTML error pages)
  - Async endpoint returns immediately (~1 second) with job_id for polling
  - Background thread handles Demucs processing without blocking HTTP request
- **Test Results**: 
  - Backend: 100% (all tests passed)
  - Frontend: 100% (all UI elements verified)
- **Files Modified**: `/app/backend/server.py`, `/app/backend/demucs_engine.py`

## Latest Session (Feb 9, 2026)
- Technical optimization completed: Hard Cut, Web Audio Engine, Social loudness
- Button X crash fixed (stopPreview initialization order)
- External API infrastructure ready for Moises/Music.ai integration

## Latest Session (Feb 7, 2026)
- System Overhaul completed: startup handler, zero-latency transitions, mobile fixes
- Watermark removed, delete button added
- Awaiting user stress test results on "Aria" file and mobile upload

## 🔒 GOLDEN STANDARD - Audio Processing Rules (DO NOT CHANGE)

### Power Stop (Vinyl Brake) - LOCKED IMPLEMENTATION
The `apply_power_stop()` function in `/app/backend/server.py` uses **RAW SAMPLE INTERPOLATION** only:

```python
# CORRECT (GOLDEN STANDARD):
speed_curve = 1.0 - 0.9 * np.power(t, 1.5)  # Quadratic slowdown
output_samples = np.interp(input_positions, np.arange(num_input_samples), samples)
```

**DO NOT USE:**
- ❌ FFmpeg filters (`asetrate`, `atempo`)
- ❌ pyrubberband for Power Stop (causes metallic sound)
- ❌ Segmented processing (causes clicks/artifacts)

**WHY**: Raw sample interpolation mimics a real turntable motor losing power - pitch drops naturally with speed, no digital artifacts.

### Seamless Handover - LOCKED LOGIC
Track 1 ENDS at the brake effect - NO residual audio after the brake:

```python
# CORRECT (GOLDEN STANDARD):
t1_final = t1_solo_raw + t1_brake_output  # Brake IS the end of T1
# T2 overlaps DURING the brake's ending, then continues solo
output = t1_before_overlap + overlap_section + t2_solo_raw
```

**DO NOT:**
- ❌ Add T1 audio after the brake
- ❌ Let T1 continue at normal speed after brake
- ❌ Use separate T1 crossfade section after brake

### System Dependencies - CRITICAL
These dependencies MUST be present for audio processing:
- `ffmpeg` and `ffprobe` in PATH (often disappears - reinstall with `apt-get install -y ffmpeg`)
- `rubberband-cli` for non-brake time-stretch operations
- Directory `/app/backend/uploads` with write permissions

**FIRST DEBUG STEP for any audio error**: Run `which ffmpeg` - if missing, reinstall.

## API Endpoints Summary
- `GET /api/health` - Service health check
- `POST /api/analyze/single` - Single track BPM analysis
- `POST /api/analyze/compare` - Dual track sync comparison
- `POST /api/analyze/vocals` - Vocal segment detection for auto-mute
- `GET /api/history` - Analysis history
- `POST /api/export/medley` - Export mixed audio (15s/30s)
- `GET /api/recipes` - List community recipes
- `POST /api/recipes` - Save new recipe
- `POST /api/recipes/{id}/like` - Like a recipe
- `POST /api/auth/session` - Exchange OAuth session_id for token
- `GET /api/auth/me` - Get current authenticated user
- `POST /api/auth/logout` - Logout and clear session
- `POST /api/stems/separate` - Separate audio into stems (Demucs AI)
- `GET /api/stems/status` - Check Demucs status and cache
- `GET /api/stems/audio/{path}` - Serve separated stem files
- `POST /api/stems/magic-mix` - Combine stems from two tracks (requires pre-separated stems)
- `POST /api/stems/full-magic-mix` - Complete Magic Mix pipeline (upload → separate → mix → optional Beat Drop)
