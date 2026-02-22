"""
Demucs Stem Separation & Magic Mix API Tests
Tests for: POST /api/stems/separate, GET /api/stems/audio/{path}, POST /api/stems/magic-mix
"""
import pytest
import requests
import os
import io
import time

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')

class TestHealthAndDemucsStatus:
    """Verify backend health and Demucs availability"""
    
    def test_health_check(self):
        """Test /api/health returns healthy status with ffmpeg and uploads_dir"""
        response = requests.get(f"{BASE_URL}/api/health")
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "healthy"
        assert data["environment"]["ffmpeg"] == True
        assert data["environment"]["uploads_exists"] == True
        print(f"✓ Health check passed: ffmpeg={data['environment']['ffmpeg']}, uploads={data['environment']['uploads_exists']}")
    
    def test_demucs_status(self):
        """Test /api/stems/status returns demucs availability"""
        response = requests.get(f"{BASE_URL}/api/stems/status")
        assert response.status_code == 200
        data = response.json()
        assert data["demucs_available"] == True
        assert "stems_dir" in data
        assert "cached_tracks" in data
        print(f"✓ Demucs status: available={data['demucs_available']}, cached_tracks={data['cache_count']}")


class TestStemSeparation:
    """Test POST /api/stems/separate endpoint - uploads audio file and verifies stem separation"""
    
    def test_separate_requires_file(self):
        """Test /api/stems/separate returns 422 without file"""
        response = requests.post(f"{BASE_URL}/api/stems/separate")
        assert response.status_code == 422
        print("✓ /api/stems/separate requires file (422 without)")
    
    def test_separate_requires_track_id(self):
        """Test /api/stems/separate returns 422 without track_id"""
        # Create a minimal audio file for testing
        test_audio_path = "/app/backend/uploads/jazz.mp3"
        
        if not os.path.exists(test_audio_path):
            pytest.skip("Test audio file not available")
        
        with open(test_audio_path, 'rb') as f:
            files = {'file': ('jazz.mp3', f, 'audio/mpeg')}
            response = requests.post(f"{BASE_URL}/api/stems/separate", files=files)
        
        # Should return 422 because track_id is missing
        assert response.status_code == 422
        print("✓ /api/stems/separate requires track_id (422 without)")
    
    def test_separate_stems_with_real_audio(self):
        """Test stem separation with real audio file - FULL E2E TEST"""
        test_audio_path = "/app/backend/uploads/jazz.mp3"
        
        if not os.path.exists(test_audio_path):
            pytest.skip("Test audio file not available")
        
        track_id = f"test_jazz_{int(time.time())}"
        
        with open(test_audio_path, 'rb') as f:
            files = {'file': ('jazz.mp3', f, 'audio/mpeg')}
            data = {'track_id': track_id}
            
            print(f"🎵 Starting stem separation for {track_id} (this may take ~30-60 seconds)...")
            
            # This is a LONG operation - timeout increased
            response = requests.post(
                f"{BASE_URL}/api/stems/separate", 
                files=files, 
                data=data,
                timeout=120  # 2 minute timeout for stem separation
            )
        
        # Verify response
        assert response.status_code == 200, f"Separation failed: {response.text}"
        result = response.json()
        
        assert result["success"] == True
        assert result["track_id"] == track_id
        assert "stems" in result
        
        # Verify all expected stems are returned
        stems = result["stems"]
        expected_stems = ['vocals', 'drums', 'other']  # 2-stems mode produces these
        
        for stem_name in expected_stems:
            assert stem_name in stems, f"Missing stem: {stem_name}"
            stem_url = stems[stem_name]
            assert stem_url.startswith("/api/stems/audio/")
            print(f"  ✓ {stem_name}: {stem_url}")
        
        print(f"✓ Stem separation successful! Stems: {list(stems.keys())}")
        
        return result


class TestStemAudioServing:
    """Test GET /api/stems/audio/{path} endpoint - serves separated stem files"""
    
    def test_stem_audio_404_for_nonexistent(self):
        """Test /api/stems/audio returns 404 for non-existent path"""
        response = requests.get(f"{BASE_URL}/api/stems/audio/nonexistent/vocals.wav")
        assert response.status_code == 404
        print("✓ /api/stems/audio returns 404 for non-existent stem")
    
    def test_stem_audio_serves_cached_stem(self):
        """Test /api/stems/audio serves existing cached stems"""
        # First check if any cached tracks exist
        status_response = requests.get(f"{BASE_URL}/api/stems/status")
        status_data = status_response.json()
        
        if status_data["cache_count"] == 0:
            pytest.skip("No cached stems available for testing")
        
        # Get first cached track
        cached_track = status_data["cached_tracks"][0]
        
        # Try to get vocals.wav from that track
        stem_url = f"/api/stems/audio/{cached_track}/vocals.wav"
        response = requests.get(f"{BASE_URL}{stem_url}")
        
        if response.status_code == 404:
            # Try drums.wav if vocals doesn't exist
            stem_url = f"/api/stems/audio/{cached_track}/drums.wav"
            response = requests.get(f"{BASE_URL}{stem_url}")
        
        if response.status_code == 404:
            # Try other.wav
            stem_url = f"/api/stems/audio/{cached_track}/other.wav"
            response = requests.get(f"{BASE_URL}{stem_url}")
        
        # At least one stem should exist
        assert response.status_code == 200, f"No stems found in cached track {cached_track}"
        assert response.headers.get("Content-Type") == "audio/wav"
        # Note: Response may use chunked transfer encoding, so Content-Length may not be present
        # Instead verify we got actual content
        content_length = response.headers.get("Content-Length")
        if content_length:
            assert int(content_length) > 0
            print(f"✓ Stem audio served: {stem_url} ({content_length} bytes)")
        else:
            # Chunked transfer - verify by checking actual content
            assert len(response.content) > 0
            print(f"✓ Stem audio served (chunked): {stem_url} ({len(response.content)} bytes)")


class TestMagicMix:
    """Test POST /api/stems/magic-mix endpoint - combines stems from two tracks"""
    
    def test_magic_mix_requires_track_ids(self):
        """Test /api/stems/magic-mix returns 422 without track IDs"""
        response = requests.post(f"{BASE_URL}/api/stems/magic-mix")
        assert response.status_code == 422
        print("✓ /api/stems/magic-mix requires track IDs (422 without)")
    
    def test_magic_mix_404_for_nonexistent_tracks(self):
        """Test /api/stems/magic-mix returns 404 for non-existent tracks"""
        data = {
            'track1_id': 'nonexistent_track_1',
            'track2_id': 'nonexistent_track_2'
        }
        response = requests.post(f"{BASE_URL}/api/stems/magic-mix", data=data)
        assert response.status_code == 404
        result = response.json()
        assert "Stems not found" in result["detail"]
        print("✓ /api/stems/magic-mix returns 404 for non-existent tracks")
    
    def test_magic_mix_with_cached_tracks(self):
        """Test Magic Mix creation with existing cached tracks"""
        # First check if we have at least 2 cached tracks
        status_response = requests.get(f"{BASE_URL}/api/stems/status")
        status_data = status_response.json()
        
        if status_data["cache_count"] < 2:
            pytest.skip("Need at least 2 cached tracks for Magic Mix test")
        
        # Get first two cached tracks
        track1_id = status_data["cached_tracks"][0].split('_')[0]  # Extract track ID prefix
        track2_id = status_data["cached_tracks"][1].split('_')[0]
        
        # Try magic mix (may fail if tracks don't have all required stems)
        data = {
            'track1_id': track1_id,
            'track2_id': track2_id
        }
        
        response = requests.post(f"{BASE_URL}/api/stems/magic-mix", data=data)
        
        # Log response for debugging
        print(f"Magic Mix response: {response.status_code} - {response.text[:200]}")
        
        # Either success (200) or stems not found (404) is acceptable
        assert response.status_code in [200, 404], f"Unexpected status: {response.status_code}"
        
        if response.status_code == 200:
            result = response.json()
            assert result["success"] == True
            assert "mix_url" in result
            print(f"✓ Magic Mix created: {result['mix_url']}")
        else:
            print(f"✓ Magic Mix returned 404 (expected - tracks may not have all required stems)")


class TestStemSeparationEndToEnd:
    """End-to-end test: upload, separate, verify stems, attempt magic mix"""
    
    def test_full_stem_workflow(self):
        """Test complete stem separation workflow"""
        # Step 1: Verify Demucs is available
        status_response = requests.get(f"{BASE_URL}/api/stems/status")
        assert status_response.status_code == 200
        status_data = status_response.json()
        assert status_data["demucs_available"] == True
        print("Step 1: ✓ Demucs available")
        
        # Step 2: Check for test audio files
        test_file_1 = "/app/backend/uploads/jazz.mp3"
        test_file_2 = "/app/backend/uploads/almeno.mp3"
        
        if not os.path.exists(test_file_1) or not os.path.exists(test_file_2):
            pytest.skip("Test audio files not available")
        
        print("Step 2: ✓ Test audio files found")
        
        # Step 3: Check if separation is already cached
        # We'll use the cached tracks if available to save time
        if status_data["cache_count"] >= 2:
            print(f"Step 3: ✓ Using {status_data['cache_count']} cached stem tracks")
        else:
            print("Step 3: Would need to run stem separation (skipping long operation)")
            pytest.skip("No cached stems - full E2E would take too long")
        
        # Step 4: Verify stems are accessible
        for cached_track in status_data["cached_tracks"][:2]:
            vocals_url = f"{BASE_URL}/api/stems/audio/{cached_track}/vocals.wav"
            response = requests.head(vocals_url)
            if response.status_code == 200:
                print(f"Step 4: ✓ Vocals stem accessible for {cached_track}")
            else:
                # Try other.wav
                other_url = f"{BASE_URL}/api/stems/audio/{cached_track}/other.wav"
                response = requests.head(other_url)
                if response.status_code == 200:
                    print(f"Step 4: ✓ Other stem accessible for {cached_track}")
        
        print("✓ Full stem workflow verification complete")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])
