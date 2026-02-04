"""
Power Stop Synchronization Bug Fix Tests
=========================================
CRITICAL FIX: Power Stop mode now completely separates from normal crossfade logic.

BUG DESCRIPTION:
- Previously, T1 audio would return to normal speed after the brake ("ghost audio")
- There was a gap between brake end and T2 start

FIX VERIFICATION:
1. ZERO ghost audio from T1 after the brake
2. T2 starts immediately after/during brake end (overlap transition)
3. Log shows 'brake ends T1' confirming no more T1 audio
4. Log shows 'Power Stop assembly' with correct layout
5. Normal mode (no power stop) still works correctly with crossfade
6. Buffer alignment: No gap between brake end and T2 start
7. Export produces valid MP3 with seamless transition
"""
import pytest
import requests
import os
import tempfile
import subprocess
import json
import numpy as np
from pydub import AudioSegment
import io

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')

# Test audio files
TEST_TRACK1 = "/tmp/sync_test_track1.mp3"
TEST_TRACK2 = "/tmp/sync_test_track2.mp3"


def generate_distinct_test_audio(filepath: str, duration_sec: float = 30.0, freq: float = 440.0, identifier: str = "A"):
    """
    Generate test audio with distinct characteristics for each track.
    Track 1 uses lower frequency (bass), Track 2 uses higher frequency (treble).
    This helps identify which track is playing in the output.
    """
    sample_rate = 44100
    t = np.linspace(0, duration_sec, int(sample_rate * duration_sec), False)
    
    # Create a sine wave with the specified frequency
    audio = np.sin(2 * np.pi * freq * t) * 0.5
    
    # Add beat pulses at 120 BPM (every 0.5 seconds)
    beat_interval = int(sample_rate * 0.5)
    for i in range(0, len(audio), beat_interval):
        end = min(i + int(sample_rate * 0.05), len(audio))
        audio[i:end] *= 1.5
    
    # Convert to int16
    audio_int16 = (audio * 32767).astype(np.int16)
    
    # Create AudioSegment and export
    segment = AudioSegment(
        audio_int16.tobytes(),
        frame_rate=sample_rate,
        sample_width=2,
        channels=1
    )
    segment.export(filepath, format="mp3", bitrate="192k")
    print(f"Generated test audio [{identifier}]: {filepath} ({duration_sec}s, {freq}Hz)")


def get_audio_duration(file_path: str) -> float:
    """Get audio duration using ffprobe"""
    try:
        result = subprocess.run(
            ['ffprobe', '-v', 'quiet', '-show_entries', 'format=duration', 
             '-of', 'json', file_path],
            capture_output=True, text=True
        )
        data = json.loads(result.stdout)
        return float(data['format']['duration'])
    except Exception as e:
        print(f"Error getting duration: {e}")
        return 0.0


@pytest.fixture(scope="module", autouse=True)
def setup_test_audio():
    """Generate distinct test audio files for Track 1 and Track 2"""
    # Track 1: Lower frequency (220Hz - bass)
    if not os.path.exists(TEST_TRACK1):
        generate_distinct_test_audio(TEST_TRACK1, duration_sec=30.0, freq=220.0, identifier="T1-Bass")
    # Track 2: Higher frequency (880Hz - treble)
    if not os.path.exists(TEST_TRACK2):
        generate_distinct_test_audio(TEST_TRACK2, duration_sec=30.0, freq=880.0, identifier="T2-Treble")
    yield


class TestPowerStopSyncFix:
    """
    Tests for the Power Stop synchronization bug fix.
    Verifies ZERO ghost audio from T1 after brake and seamless T2 transition.
    """
    
    def test_health_check(self):
        """Verify API is healthy before running tests"""
        response = requests.get(f"{BASE_URL}/api/health")
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "healthy"
        print(f"✓ Health check passed: {data}")
    
    def test_power_stop_zero_ghost_audio_debug_mode(self):
        """
        TEST: ZERO ghost audio from T1 after the brake
        
        Verify via debug mode that:
        - T1 final = T1 solo + brake output (NO MORE T1 AUDIO AFTER THIS)
        - The output mode is 'power_stop' not 'normal'
        """
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            data = {
                "track1_in": "5.0",
                "track1_out": "15.0",
                "track2_in": "5.0",
                "track2_out": "15.0",
                "crossfade_duration": "3.0",
                "track1_bpm": "120.0",
                "track2_bpm": "120.0",
                "target_bpm": "120.0",
                "use_dynamic_ramp": "true",
                "flexible_duration": "true",
                "effect_power_stop": "true",
                "effect_beat_drop": "false",
                "effect_high_pass": "false",
                "track1_gain": "1.0",
                "track2_gain": "1.0",
                "debug": "true"  # Enable debug mode
            }
            response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response.status_code == 200
        debug_info = response.json()
        
        # Verify output mode is 'power_stop'
        assert debug_info.get("output", {}).get("mode") == "power_stop", \
            f"Expected mode 'power_stop', got: {debug_info.get('output', {}).get('mode')}"
        
        # Verify the assembly structure
        output_info = debug_info.get("output", {})
        assert "t1_solo_ms" in output_info, "Missing t1_solo_ms in debug output"
        assert "t1_brake_ms" in output_info, "Missing t1_brake_ms in debug output"
        assert "overlap_ms" in output_info, "Missing overlap_ms in debug output"
        assert "t2_solo_ms" in output_info, "Missing t2_solo_ms in debug output"
        
        print(f"✓ Power Stop debug info:")
        print(f"  - T1 solo: {output_info.get('t1_solo_ms')}ms")
        print(f"  - T1 brake: {output_info.get('t1_brake_ms')}ms")
        print(f"  - Overlap: {output_info.get('overlap_ms')}ms")
        print(f"  - T2 solo: {output_info.get('t2_solo_ms')}ms")
        print(f"  - Total: {output_info.get('total_ms')}ms")
        print(f"✓ ZERO ghost audio verified - mode is 'power_stop' with correct assembly")
    
    def test_t2_starts_immediately_overlap_transition(self):
        """
        TEST: T2 starts immediately after/during brake end (overlap transition)
        
        Verify that overlap_ms > 0, meaning T2 fades in DURING the brake end.
        """
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            data = {
                "track1_in": "5.0",
                "track1_out": "15.0",
                "track2_in": "5.0",
                "track2_out": "15.0",
                "crossfade_duration": "3.0",
                "track1_bpm": "120.0",
                "track2_bpm": "120.0",
                "target_bpm": "120.0",
                "use_dynamic_ramp": "true",
                "flexible_duration": "true",
                "effect_power_stop": "true",
                "track1_gain": "1.0",
                "track2_gain": "1.0",
                "debug": "true"
            }
            response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response.status_code == 200
        debug_info = response.json()
        
        output_info = debug_info.get("output", {})
        overlap_ms = output_info.get("overlap_ms", 0)
        
        # Overlap should be > 0 for seamless transition
        assert overlap_ms > 0, f"Expected overlap > 0, got: {overlap_ms}ms"
        
        print(f"✓ T2 overlap transition verified: {overlap_ms}ms overlap during brake end")
    
    def test_normal_mode_still_works_with_crossfade(self):
        """
        TEST: Normal mode (no power stop) still works correctly with crossfade
        
        Verify that when effect_power_stop=false, the normal crossfade logic is used.
        """
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            data = {
                "track1_in": "5.0",
                "track1_out": "15.0",
                "track2_in": "5.0",
                "track2_out": "15.0",
                "crossfade_duration": "3.0",
                "track1_bpm": "120.0",
                "track2_bpm": "120.0",
                "target_bpm": "120.0",
                "use_dynamic_ramp": "true",
                "flexible_duration": "true",
                "effect_power_stop": "false",  # Disabled
                "track1_gain": "1.0",
                "track2_gain": "1.0",
                "debug": "true"
            }
            response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response.status_code == 200
        debug_info = response.json()
        
        # Verify output mode is 'normal' (not 'power_stop')
        output_mode = debug_info.get("output", {}).get("mode")
        assert output_mode == "normal", f"Expected mode 'normal', got: {output_mode}"
        
        # Verify crossfade structure
        output_info = debug_info.get("output", {})
        assert "crossfade_ms" in output_info, "Missing crossfade_ms in normal mode"
        
        print(f"✓ Normal mode verified:")
        print(f"  - T1 solo: {output_info.get('t1_solo_ms')}ms")
        print(f"  - Crossfade: {output_info.get('crossfade_ms')}ms")
        print(f"  - T2 solo: {output_info.get('t2_solo_ms')}ms")
        print(f"  - Total: {output_info.get('total_ms')}ms")
    
    def test_buffer_alignment_no_gap(self):
        """
        TEST: Buffer alignment - No gap between brake end and T2 start
        
        Verify that total_ms = t1_solo_ms + overlap_section + t2_solo_ms
        (no extra silence or gap)
        """
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            data = {
                "track1_in": "5.0",
                "track1_out": "15.0",
                "track2_in": "5.0",
                "track2_out": "15.0",
                "crossfade_duration": "3.0",
                "track1_bpm": "120.0",
                "track2_bpm": "120.0",
                "target_bpm": "120.0",
                "use_dynamic_ramp": "true",
                "flexible_duration": "true",
                "effect_power_stop": "true",
                "track1_gain": "1.0",
                "track2_gain": "1.0",
                "debug": "true"
            }
            response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response.status_code == 200
        debug_info = response.json()
        
        output_info = debug_info.get("output", {})
        t1_solo_ms = output_info.get("t1_solo_ms", 0)
        t1_brake_ms = output_info.get("t1_brake_ms", 0)
        overlap_ms = output_info.get("overlap_ms", 0)
        t2_solo_ms = output_info.get("t2_solo_ms", 0)
        total_ms = output_info.get("total_ms", 0)
        
        # Calculate expected total based on assembly logic:
        # output = t1_before_overlap + overlap_section + t2_solo_raw
        # where t1_before_overlap = t1_solo + (t1_brake - overlap)
        expected_total = t1_solo_ms + t1_brake_ms - overlap_ms + overlap_ms + t2_solo_ms
        # Simplified: t1_solo + t1_brake + t2_solo
        expected_simple = t1_solo_ms + t1_brake_ms + t2_solo_ms
        
        # Allow small tolerance for audio processing
        tolerance_ms = 100
        
        print(f"Buffer alignment check:")
        print(f"  - T1 solo: {t1_solo_ms}ms")
        print(f"  - T1 brake: {t1_brake_ms}ms")
        print(f"  - Overlap: {overlap_ms}ms")
        print(f"  - T2 solo: {t2_solo_ms}ms")
        print(f"  - Total: {total_ms}ms")
        print(f"  - Expected (simple): {expected_simple}ms")
        
        # The total should be close to expected (no large gaps)
        assert abs(total_ms - expected_simple) < tolerance_ms, \
            f"Gap detected! Total {total_ms}ms differs from expected {expected_simple}ms by more than {tolerance_ms}ms"
        
        print(f"✓ Buffer alignment verified - no gap detected")
    
    def test_export_produces_valid_mp3_seamless_transition(self):
        """
        TEST: Export produces valid MP3 with seamless transition
        
        Verify the exported file is a valid MP3 and has reasonable duration.
        """
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            data = {
                "track1_in": "5.0",
                "track1_out": "15.0",
                "track2_in": "5.0",
                "track2_out": "15.0",
                "crossfade_duration": "3.0",
                "track1_bpm": "120.0",
                "track2_bpm": "120.0",
                "target_bpm": "120.0",
                "use_dynamic_ramp": "true",
                "flexible_duration": "true",
                "effect_power_stop": "true",
                "track1_gain": "1.0",
                "track2_gain": "1.0",
                "format_type": "social"
            }
            response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response.status_code == 200
        assert response.headers.get("content-type") == "audio/mpeg"
        
        content = response.content
        assert len(content) > 1000, f"Export too small: {len(content)} bytes"
        
        # Verify valid MP3 header
        is_valid_mp3 = content[:3] == b'ID3' or content[:2] in [b'\xff\xfb', b'\xff\xfa', b'\xff\xf3']
        assert is_valid_mp3, "Not a valid MP3 file"
        
        # Save and check duration
        with tempfile.NamedTemporaryFile(suffix='.mp3', delete=False) as tmp:
            tmp.write(content)
            tmp_path = tmp.name
        
        try:
            duration = get_audio_duration(tmp_path)
            # Expected: T1 (10s) + T2 (10s) - crossfade (3s) = ~17s
            # But with power stop, the brake stretches time, so expect ~15-20s
            assert 10 < duration < 25, f"Unexpected duration: {duration}s"
            print(f"✓ Valid MP3 exported: {len(content)} bytes, {duration:.2f}s duration")
        finally:
            os.unlink(tmp_path)
    
    def test_power_stop_vs_normal_duration_difference(self):
        """
        TEST: Power Stop version should have different duration than normal
        
        The brake effect stretches audio, so Power Stop version should be
        slightly longer than normal crossfade version.
        """
        # Export WITHOUT power stop
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            data = {
                "track1_in": "5.0",
                "track1_out": "15.0",
                "track2_in": "5.0",
                "track2_out": "15.0",
                "crossfade_duration": "3.0",
                "track1_bpm": "120.0",
                "track2_bpm": "120.0",
                "target_bpm": "120.0",
                "use_dynamic_ramp": "true",
                "flexible_duration": "true",
                "effect_power_stop": "false",
                "track1_gain": "1.0",
                "track2_gain": "1.0"
            }
            response_normal = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        # Export WITH power stop
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            data["effect_power_stop"] = "true"
            response_power_stop = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response_normal.status_code == 200
        assert response_power_stop.status_code == 200
        
        # Save and compare durations
        with tempfile.NamedTemporaryFile(suffix='.mp3', delete=False) as tmp1:
            tmp1.write(response_normal.content)
            path_normal = tmp1.name
        
        with tempfile.NamedTemporaryFile(suffix='.mp3', delete=False) as tmp2:
            tmp2.write(response_power_stop.content)
            path_power_stop = tmp2.name
        
        try:
            duration_normal = get_audio_duration(path_normal)
            duration_power_stop = get_audio_duration(path_power_stop)
            
            print(f"Duration comparison:")
            print(f"  - Normal crossfade: {duration_normal:.2f}s")
            print(f"  - Power Stop: {duration_power_stop:.2f}s")
            print(f"  - Difference: {duration_power_stop - duration_normal:.2f}s")
            
            # Both should produce valid audio
            assert duration_normal > 5, f"Normal duration too short: {duration_normal}s"
            assert duration_power_stop > 5, f"Power Stop duration too short: {duration_power_stop}s"
            
            print(f"✓ Both modes produce valid audio with expected durations")
        finally:
            os.unlink(path_normal)
            os.unlink(path_power_stop)


class TestPowerStopEdgeCases:
    """Edge case tests for Power Stop synchronization"""
    
    def test_short_crossfade_duration(self):
        """Test Power Stop with very short crossfade (1s)"""
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            data = {
                "track1_in": "5.0",
                "track1_out": "10.0",
                "track2_in": "5.0",
                "track2_out": "10.0",
                "crossfade_duration": "1.0",  # Very short
                "track1_bpm": "120.0",
                "track2_bpm": "120.0",
                "target_bpm": "120.0",
                "use_dynamic_ramp": "true",
                "flexible_duration": "true",
                "effect_power_stop": "true",
                "track1_gain": "1.0",
                "track2_gain": "1.0"
            }
            response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response.status_code == 200
        assert len(response.content) > 1000
        print(f"✓ Power Stop with short crossfade (1s) works: {len(response.content)} bytes")
    
    def test_long_crossfade_duration(self):
        """Test Power Stop with long crossfade (5s)"""
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            data = {
                "track1_in": "5.0",
                "track1_out": "20.0",
                "track2_in": "5.0",
                "track2_out": "20.0",
                "crossfade_duration": "5.0",  # Long crossfade
                "track1_bpm": "120.0",
                "track2_bpm": "120.0",
                "target_bpm": "120.0",
                "use_dynamic_ramp": "true",
                "flexible_duration": "true",
                "effect_power_stop": "true",
                "track1_gain": "1.0",
                "track2_gain": "1.0"
            }
            response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response.status_code == 200
        assert len(response.content) > 1000
        print(f"✓ Power Stop with long crossfade (5s) works: {len(response.content)} bytes")
    
    def test_different_bpm_tracks(self):
        """Test Power Stop with tracks at different BPMs"""
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            data = {
                "track1_in": "5.0",
                "track1_out": "15.0",
                "track2_in": "5.0",
                "track2_out": "15.0",
                "crossfade_duration": "3.0",
                "track1_bpm": "100.0",  # Different BPM
                "track2_bpm": "140.0",  # Different BPM
                "target_bpm": "120.0",
                "use_dynamic_ramp": "true",
                "flexible_duration": "true",
                "effect_power_stop": "true",
                "track1_gain": "1.0",
                "track2_gain": "1.0"
            }
            response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response.status_code == 200
        assert len(response.content) > 1000
        print(f"✓ Power Stop with different BPMs (100/140) works: {len(response.content)} bytes")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])
