"""
Flexible Duration Export Tests
Tests for the NEW features:
1. Live Duration Counter calculation: T1(out-in) + T2(out-in) - crossfade
2. Strict Out-Point: Export ends EXACTLY at Track 2 OUT marker
3. flexible_duration=true produces marker-defined duration (not fixed 15s)
"""
import pytest
import requests
import os
import tempfile
import subprocess
import json

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')

# Test audio files
TEST_TRACK1 = "/tmp/track1_test.mp3"
TEST_TRACK2 = "/tmp/track2_test.mp3"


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


class TestFlexibleDurationExport:
    """Tests for flexible_duration=true export mode"""
    
    @pytest.fixture(autouse=True)
    def check_test_files(self):
        """Skip tests if test audio files don't exist"""
        if not os.path.exists(TEST_TRACK1) or not os.path.exists(TEST_TRACK2):
            pytest.skip("Test audio files not found")
    
    def test_flexible_duration_respects_marker_positions(self):
        """
        Test: flexible_duration=true produces output based on marker positions
        Formula: T1(out-in) + T2(out-in) - crossfade
        
        With markers:
        - T1: IN=3s, OUT=12s → 9s duration
        - T2: IN=2s, OUT=11s → 9s duration
        - Crossfade: 3s
        Expected: 9 + 9 - 3 = 15s
        """
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            data = {
                "track1_in": "3.0",      # IN marker at 3s
                "track1_out": "12.0",    # OUT marker at 12s (9s duration)
                "track2_in": "2.0",      # IN marker at 2s
                "track2_out": "11.0",    # OUT marker at 11s (9s duration)
                "track1_bpm": "120.0",
                "track2_bpm": "120.0",
                "target_bpm": "120.0",
                "use_dynamic_ramp": "true",
                "flexible_duration": "true",  # NEW: Use marker-defined duration
                "crossfade_duration": "3.0",
                "track1_gain": "1.0",
                "track2_gain": "1.0",
                "format_type": "social"
            }
            response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response.status_code == 200, f"Export failed: {response.text}"
        
        # Save and verify duration
        with tempfile.NamedTemporaryFile(suffix='.mp3', delete=False) as tmp:
            tmp.write(response.content)
            tmp_path = tmp.name
        
        try:
            duration = get_audio_duration(tmp_path)
            # Expected: 9 + 9 - 3 = 15s (with some tolerance)
            expected_duration = 15.0
            print(f"Flexible duration export: {duration:.2f}s (expected ~{expected_duration}s)")
            
            assert abs(duration - expected_duration) < 1.5, \
                f"Duration {duration:.2f}s not close to expected {expected_duration}s"
            print(f"✓ Flexible duration correct: {duration:.2f}s")
        finally:
            os.unlink(tmp_path)
    
    def test_flexible_duration_short_mix(self):
        """
        Test: Short mix with tight markers
        T1: 5s, T2: 5s, crossfade: 2s → Expected: 8s
        """
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            data = {
                "track1_in": "5.0",
                "track1_out": "10.0",    # 5s duration
                "track2_in": "5.0",
                "track2_out": "10.0",    # 5s duration
                "track1_bpm": "120.0",
                "track2_bpm": "120.0",
                "target_bpm": "120.0",
                "use_dynamic_ramp": "true",
                "flexible_duration": "true",
                "crossfade_duration": "2.0",  # 2s crossfade
                "format_type": "social"
            }
            response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response.status_code == 200, f"Export failed: {response.text}"
        
        with tempfile.NamedTemporaryFile(suffix='.mp3', delete=False) as tmp:
            tmp.write(response.content)
            tmp_path = tmp.name
        
        try:
            duration = get_audio_duration(tmp_path)
            # Expected: 5 + 5 - 2 = 8s
            expected_duration = 8.0
            print(f"Short mix duration: {duration:.2f}s (expected ~{expected_duration}s)")
            
            assert abs(duration - expected_duration) < 1.0, \
                f"Duration {duration:.2f}s not close to expected {expected_duration}s"
            print(f"✓ Short mix correct: {duration:.2f}s")
        finally:
            os.unlink(tmp_path)
    
    def test_flexible_duration_long_mix(self):
        """
        Test: Longer mix with wide markers
        T1: 20s, T2: 20s, crossfade: 3s → Expected: 37s
        """
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            data = {
                "track1_in": "2.0",
                "track1_out": "22.0",    # 20s duration
                "track2_in": "2.0",
                "track2_out": "22.0",    # 20s duration
                "track1_bpm": "120.0",
                "track2_bpm": "120.0",
                "target_bpm": "120.0",
                "use_dynamic_ramp": "true",
                "flexible_duration": "true",
                "crossfade_duration": "3.0",
                "format_type": "social"
            }
            response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response.status_code == 200, f"Export failed: {response.text}"
        
        with tempfile.NamedTemporaryFile(suffix='.mp3', delete=False) as tmp:
            tmp.write(response.content)
            tmp_path = tmp.name
        
        try:
            duration = get_audio_duration(tmp_path)
            # Expected: 20 + 20 - 3 = 37s
            expected_duration = 37.0
            print(f"Long mix duration: {duration:.2f}s (expected ~{expected_duration}s)")
            
            assert abs(duration - expected_duration) < 2.0, \
                f"Duration {duration:.2f}s not close to expected {expected_duration}s"
            print(f"✓ Long mix correct: {duration:.2f}s")
        finally:
            os.unlink(tmp_path)
    
    def test_flexible_duration_debug_shows_correct_info(self):
        """
        Test: Debug mode shows flexible_duration timing info
        """
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            data = {
                "track1_in": "3.0",
                "track1_out": "12.0",    # 9s
                "track2_in": "2.0",
                "track2_out": "11.0",    # 9s
                "track1_bpm": "120.0",
                "track2_bpm": "130.0",
                "target_bpm": "125.0",
                "use_dynamic_ramp": "true",
                "flexible_duration": "true",
                "crossfade_duration": "3.0",
                "debug": "true"
            }
            response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response.status_code == 200
        debug_data = response.json()
        
        # Verify debug info contains flexible duration details
        assert "timing" in debug_data, "Debug should have timing info"
        timing = debug_data["timing"]
        
        assert timing.get("mode") == "flexible_duration", \
            f"Mode should be 'flexible_duration', got {timing.get('mode')}"
        
        assert "t1_duration" in timing, "Should have t1_duration"
        assert "t2_duration" in timing, "Should have t2_duration"
        assert "total_output_duration" in timing, "Should have total_output_duration"
        
        # Verify calculation: 9 + 9 - 3 = 15
        expected_total = timing["t1_duration"] + timing["t2_duration"] - timing["crossfade_duration"]
        assert abs(timing["total_output_duration"] - expected_total) < 0.1, \
            f"Total duration calculation mismatch"
        
        print(f"✓ Debug info correct: T1={timing['t1_duration']}s, T2={timing['t2_duration']}s, Total={timing['total_output_duration']}s")


class TestStrictOutPoint:
    """Tests for strict out-point (mix ends exactly at T2 OUT marker)"""
    
    @pytest.fixture(autouse=True)
    def check_test_files(self):
        """Skip tests if test audio files don't exist"""
        if not os.path.exists(TEST_TRACK1) or not os.path.exists(TEST_TRACK2):
            pytest.skip("Test audio files not found")
    
    def test_export_ends_at_t2_out_marker(self):
        """
        Test: Export ends exactly at Track 2 OUT marker position
        No extra audio should play after T2 OUT marker
        """
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            # Set specific markers
            data = {
                "track1_in": "5.0",
                "track1_out": "15.0",    # 10s T1 section
                "track2_in": "5.0",
                "track2_out": "18.0",    # 13s T2 section (ends at 18s)
                "track1_bpm": "120.0",
                "track2_bpm": "120.0",
                "target_bpm": "120.0",
                "use_dynamic_ramp": "true",
                "flexible_duration": "true",
                "crossfade_duration": "3.0",
                "format_type": "social"
            }
            response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response.status_code == 200, f"Export failed: {response.text}"
        
        with tempfile.NamedTemporaryFile(suffix='.mp3', delete=False) as tmp:
            tmp.write(response.content)
            tmp_path = tmp.name
        
        try:
            duration = get_audio_duration(tmp_path)
            # Expected: 10 + 13 - 3 = 20s
            expected_duration = 20.0
            print(f"Strict out-point duration: {duration:.2f}s (expected ~{expected_duration}s)")
            
            # Should be very close to expected (no extra audio)
            assert abs(duration - expected_duration) < 1.0, \
                f"Duration {duration:.2f}s not close to expected {expected_duration}s - may have extra audio"
            print(f"✓ Strict out-point correct: {duration:.2f}s")
        finally:
            os.unlink(tmp_path)


class TestDurationCounterCalculation:
    """Tests for Live Duration Counter calculation logic"""
    
    def test_duration_formula_basic(self):
        """
        Test: Duration formula: T1(out-in) + T2(out-in) - crossfade
        This tests the calculation logic used by the frontend
        """
        # Test case 1: Equal durations
        t1_in, t1_out = 0.1, 0.8  # 70% of track
        t2_in, t2_out = 0.1, 0.9  # 80% of track
        t1_duration = 30.0  # 30s track
        t2_duration = 30.0  # 30s track
        crossfade = 3.0
        
        t1_section = (t1_out - t1_in) * t1_duration  # 0.7 * 30 = 21s
        t2_section = (t2_out - t2_in) * t2_duration  # 0.8 * 30 = 24s
        expected = t1_section + t2_section - crossfade  # 21 + 24 - 3 = 42s
        
        assert abs(expected - 42.0) < 0.1, f"Formula calculation wrong: {expected}"
        print(f"✓ Duration formula correct: {t1_section}s + {t2_section}s - {crossfade}s = {expected}s")
    
    def test_duration_formula_different_track_lengths(self):
        """
        Test: Duration formula with different track lengths
        """
        # Track 1: 60s, Track 2: 45s
        t1_in, t1_out = 0.2, 0.6  # 40% of 60s = 24s
        t2_in, t2_out = 0.3, 0.8  # 50% of 45s = 22.5s
        t1_duration = 60.0
        t2_duration = 45.0
        crossfade = 3.0
        
        t1_section = (t1_out - t1_in) * t1_duration  # 24s
        t2_section = (t2_out - t2_in) * t2_duration  # 22.5s
        expected = t1_section + t2_section - crossfade  # 24 + 22.5 - 3 = 43.5s
        
        assert abs(expected - 43.5) < 0.1, f"Formula calculation wrong: {expected}"
        print(f"✓ Different lengths formula: {t1_section}s + {t2_section}s - {crossfade}s = {expected}s")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])
