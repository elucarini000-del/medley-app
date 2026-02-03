"""
Dynamic Speed Ramp and Loop Markers Tests
Tests for: 
- /api/export/medley with use_dynamic_ramp=true
- Marker positions (track1_in, track1_out, track2_in, track2_out)
- BPM parameters (track1_bpm, track2_bpm, target_bpm)
- /api/analyze/single endpoint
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


class TestAnalyzeSingleEndpoint:
    """Tests for /api/analyze/single endpoint"""
    
    @pytest.fixture(autouse=True)
    def check_test_files(self):
        """Skip tests if test audio files don't exist"""
        if not os.path.exists(TEST_TRACK1):
            pytest.skip("Test audio file not found at /tmp/track1_test.mp3")
    
    def test_analyze_single_returns_bpm_and_beats(self):
        """Test: /api/analyze/single returns BPM, beat_count, duration, beat_timestamps"""
        with open(TEST_TRACK1, "rb") as f:
            files = {"file": ("track1.mp3", f, "audio/mpeg")}
            response = requests.post(f"{BASE_URL}/api/analyze/single", files=files)
        
        assert response.status_code == 200, f"Analysis failed: {response.text}"
        data = response.json()
        
        # Verify required fields
        assert "bpm" in data, "Missing 'bpm' field"
        assert "beat_count" in data, "Missing 'beat_count' field"
        assert "duration" in data, "Missing 'duration' field"
        assert "beat_timestamps" in data, "Missing 'beat_timestamps' field"
        assert "filename" in data, "Missing 'filename' field"
        
        # Verify data types
        assert isinstance(data["bpm"], (int, float)), "BPM should be numeric"
        assert isinstance(data["beat_count"], int), "beat_count should be integer"
        assert isinstance(data["duration"], (int, float)), "duration should be numeric"
        assert isinstance(data["beat_timestamps"], list), "beat_timestamps should be list"
        
        # Verify reasonable values
        assert data["bpm"] > 0, "BPM should be positive"
        assert data["duration"] > 0, "Duration should be positive"
        
        print(f"✓ Analysis result: BPM={data['bpm']}, beats={data['beat_count']}, duration={data['duration']:.2f}s")
    
    def test_analyze_single_returns_rms_db(self):
        """Test: /api/analyze/single returns rms_db for gain normalization"""
        with open(TEST_TRACK1, "rb") as f:
            files = {"file": ("track1.mp3", f, "audio/mpeg")}
            response = requests.post(f"{BASE_URL}/api/analyze/single", files=files)
        
        assert response.status_code == 200
        data = response.json()
        
        # rms_db is optional but should be present
        assert "rms_db" in data, "Missing 'rms_db' field for gain normalization"
        assert isinstance(data["rms_db"], (int, float)), "rms_db should be numeric"
        
        print(f"✓ RMS dB: {data['rms_db']}")
    
    def test_analyze_single_invalid_file_type(self):
        """Test: /api/analyze/single rejects invalid file types"""
        # Create a fake text file
        with tempfile.NamedTemporaryFile(suffix='.txt', delete=False) as tmp:
            tmp.write(b"This is not an audio file")
            tmp_path = tmp.name
        
        try:
            with open(tmp_path, "rb") as f:
                files = {"file": ("test.txt", f, "text/plain")}
                response = requests.post(f"{BASE_URL}/api/analyze/single", files=files)
            
            assert response.status_code == 400, f"Should reject .txt files, got {response.status_code}"
            print(f"✓ Invalid file type rejected: {response.json().get('detail', 'error')}")
        finally:
            os.unlink(tmp_path)


class TestDynamicSpeedRampExport:
    """Tests for /api/export/medley with Dynamic Speed Ramp mode"""
    
    @pytest.fixture(autouse=True)
    def check_test_files(self):
        """Skip tests if test audio files don't exist"""
        if not os.path.exists(TEST_TRACK1) or not os.path.exists(TEST_TRACK2):
            pytest.skip("Test audio files not found")
    
    def test_export_with_dynamic_ramp_mode(self):
        """Test: Export with use_dynamic_ramp=true accepts marker positions"""
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            data = {
                # New Dynamic Speed Ramp parameters
                "track1_in": "3.0",      # IN marker at 3s
                "track1_out": "24.0",    # OUT marker at 24s
                "track2_in": "3.0",      # IN marker at 3s
                "track2_out": "27.0",    # OUT marker at 27s
                "track1_bpm": "120.0",
                "track2_bpm": "130.0",
                "target_bpm": "125.0",
                "use_dynamic_ramp": "true",
                "crossfade_duration": "3.0",
                "output_duration": "15.0",
                "track1_gain": "1.0",
                "track2_gain": "1.0",
                "format_type": "social"
            }
            response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response.status_code == 200, f"Export failed: {response.text}"
        assert response.headers.get("content-type") == "audio/mpeg"
        
        # Verify valid MP3 content
        content = response.content
        assert len(content) > 1000, f"Export too small: {len(content)} bytes"
        is_valid_mp3 = content[:3] == b'ID3' or content[:2] in [b'\xff\xfb', b'\xff\xfa', b'\xff\xf3']
        assert is_valid_mp3, "Not a valid MP3 file"
        
        print(f"✓ Dynamic Ramp export succeeded: {len(content)} bytes")
    
    def test_export_dynamic_ramp_produces_marker_based_output(self):
        """Test: Dynamic Ramp export produces marker-based duration (flexible_duration=true)
        
        With markers: T1[3-24]=21s, T2[3-27]=24s, crossfade=3s
        Expected: 21 + 24 - 3 = 42s
        """
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            data = {
                "track1_in": "3.0",
                "track1_out": "24.0",    # 21s duration
                "track2_in": "3.0",
                "track2_out": "27.0",    # 24s duration
                "track1_bpm": "120.0",
                "track2_bpm": "130.0",
                "target_bpm": "125.0",
                "use_dynamic_ramp": "true",
                "flexible_duration": "true",  # NEW: Use marker-defined duration
                "crossfade_duration": "3.0",
                "format_type": "social"
            }
            response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response.status_code == 200
        
        # Save and verify duration
        with tempfile.NamedTemporaryFile(suffix='.mp3', delete=False) as tmp:
            tmp.write(response.content)
            tmp_path = tmp.name
        
        try:
            duration = get_audio_duration(tmp_path)
            print(f"Dynamic Ramp export duration: {duration:.2f}s")
            
            # Expected: 21 + 24 - 3 = 42s (marker-based)
            expected = 42.0
            assert abs(duration - expected) < 2.0, f"Duration {duration:.2f}s not ~{expected}s"
            print(f"✓ Duration correct: {duration:.2f}s (expected ~{expected}s)")
        finally:
            os.unlink(tmp_path)
    
    def test_export_dynamic_ramp_with_different_bpms(self):
        """Test: Dynamic Ramp handles different BPM values correctly with flexible duration
        
        With markers: T1[3-24]=21s, T2[3-27]=24s, crossfade=3s
        Expected: 21 + 24 - 3 = 42s
        """
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            # Test with significantly different BPMs
            data = {
                "track1_in": "3.0",
                "track1_out": "24.0",    # 21s
                "track2_in": "3.0",
                "track2_out": "27.0",    # 24s
                "track1_bpm": "100.0",   # Slow track
                "track2_bpm": "140.0",   # Fast track
                "target_bpm": "120.0",   # Target in between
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
            # Expected: 21 + 24 - 3 = 42s
            expected = 42.0
            assert abs(duration - expected) < 2.0, f"Duration {duration:.2f}s not ~{expected}s"
            print(f"✓ Different BPMs handled: {duration:.2f}s")
        finally:
            os.unlink(tmp_path)
    
    def test_export_dynamic_ramp_with_gain_adjustment(self):
        """Test: Dynamic Ramp export respects gain parameters"""
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            data = {
                "track1_in": "3.0",
                "track1_out": "24.0",
                "track2_in": "3.0",
                "track2_out": "27.0",
                "track1_bpm": "120.0",
                "track2_bpm": "120.0",
                "target_bpm": "120.0",
                "use_dynamic_ramp": "true",
                "track1_gain": "0.8",    # Reduce track 1 volume
                "track2_gain": "1.2",    # Boost track 2 volume
                "format_type": "social"
            }
            response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response.status_code == 200, f"Export failed: {response.text}"
        print(f"✓ Gain adjustment export succeeded: {len(response.content)} bytes")
    
    def test_export_dynamic_ramp_debug_mode(self):
        """Test: Dynamic Ramp export with debug=true returns JSON info"""
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            data = {
                "track1_in": "3.0",
                "track1_out": "24.0",
                "track2_in": "3.0",
                "track2_out": "27.0",
                "track1_bpm": "120.0",
                "track2_bpm": "130.0",
                "target_bpm": "125.0",
                "use_dynamic_ramp": "true",
                "debug": "true",
                "format_type": "social"
            }
            response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response.status_code == 200
        
        # Debug mode should return JSON
        data = response.json()
        assert "mode" in data, "Debug response should have 'mode' field"
        assert data["mode"] == "dynamic_ramp", f"Mode should be 'dynamic_ramp', got {data['mode']}"
        assert "timing" in data, "Debug response should have 'timing' field"
        assert "output" in data, "Debug response should have 'output' field"
        
        print(f"✓ Debug mode response: {json.dumps(data, indent=2)}")


class TestMarkerPositionValidation:
    """Tests for marker position handling in export"""
    
    @pytest.fixture(autouse=True)
    def check_test_files(self):
        """Skip tests if test audio files don't exist"""
        if not os.path.exists(TEST_TRACK1) or not os.path.exists(TEST_TRACK2):
            pytest.skip("Test audio files not found")
    
    def test_export_with_early_markers(self):
        """Test: Export handles markers near start of track"""
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            data = {
                "track1_in": "0.5",       # Very early IN marker
                "track1_out": "15.0",
                "track2_in": "0.5",
                "track2_out": "15.0",
                "track1_bpm": "120.0",
                "track2_bpm": "120.0",
                "target_bpm": "120.0",
                "use_dynamic_ramp": "true",
                "format_type": "social"
            }
            response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response.status_code == 200, f"Export failed: {response.text}"
        print(f"✓ Early markers handled: {len(response.content)} bytes")
    
    def test_export_with_late_markers(self):
        """Test: Export handles markers near end of track"""
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            data = {
                "track1_in": "15.0",
                "track1_out": "28.0",     # Near end of 30s track
                "track2_in": "15.0",
                "track2_out": "28.0",
                "track1_bpm": "120.0",
                "track2_bpm": "120.0",
                "target_bpm": "120.0",
                "use_dynamic_ramp": "true",
                "format_type": "social"
            }
            response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response.status_code == 200, f"Export failed: {response.text}"
        print(f"✓ Late markers handled: {len(response.content)} bytes")


class TestLegacyModeBackwardsCompatibility:
    """Tests for backwards compatibility with legacy export mode"""
    
    @pytest.fixture(autouse=True)
    def check_test_files(self):
        """Skip tests if test audio files don't exist"""
        if not os.path.exists(TEST_TRACK1) or not os.path.exists(TEST_TRACK2):
            pytest.skip("Test audio files not found")
    
    def test_export_legacy_mode_still_works(self):
        """Test: Export without use_dynamic_ramp uses legacy mode"""
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            # Legacy parameters (no use_dynamic_ramp)
            data = {
                "track1_start": "15.0",
                "track2_start": "5.0",
                "track1_speed": "1.0",
                "track2_speed": "1.0",
                "crossfade_duration": "3.0",
                "format_type": "social"
            }
            response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response.status_code == 200, f"Legacy export failed: {response.text}"
        
        with tempfile.NamedTemporaryFile(suffix='.mp3', delete=False) as tmp:
            tmp.write(response.content)
            tmp_path = tmp.name
        
        try:
            duration = get_audio_duration(tmp_path)
            assert 14.5 <= duration <= 15.5, f"Duration {duration:.2f}s not ~15s"
            print(f"✓ Legacy mode still works: {duration:.2f}s")
        finally:
            os.unlink(tmp_path)
    
    def test_export_legacy_debug_mode(self):
        """Test: Legacy mode debug returns correct mode identifier"""
        with open(TEST_TRACK1, "rb") as f1, open(TEST_TRACK2, "rb") as f2:
            files = {
                "file1": ("track1.mp3", f1, "audio/mpeg"),
                "file2": ("track2.mp3", f2, "audio/mpeg")
            }
            data = {
                "track1_start": "15.0",
                "track2_start": "5.0",
                "debug": "true",
                "format_type": "social"
            }
            response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
        
        assert response.status_code == 200
        data = response.json()
        assert data["mode"] == "legacy", f"Mode should be 'legacy', got {data['mode']}"
        print(f"✓ Legacy debug mode: {data['mode']}")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])
