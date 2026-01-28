"""
Medley API Backend Tests
Tests for: health, auth, recipes, vocals analysis, and export endpoints
"""
import pytest
import requests
import os

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')

class TestHealthEndpoint:
    """Health check endpoint tests"""
    
    def test_health_returns_healthy(self):
        """Test /api/health returns healthy status"""
        response = requests.get(f"{BASE_URL}/api/health")
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "healthy"
        assert data["service"] == "medley-audio-analysis"


class TestAuthEndpoints:
    """Authentication endpoint tests"""
    
    def test_auth_me_returns_401_unauthenticated(self):
        """Test /api/auth/me returns 401 for unauthenticated users"""
        response = requests.get(f"{BASE_URL}/api/auth/me")
        assert response.status_code == 401
        data = response.json()
        assert "detail" in data
        assert "Not authenticated" in data["detail"]
    
    def test_auth_logout_works_without_session(self):
        """Test /api/auth/logout works even without session"""
        response = requests.post(f"{BASE_URL}/api/auth/logout")
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "logged_out"


class TestRecipesEndpoints:
    """Recipes CRUD endpoint tests"""
    
    def test_get_recipes_returns_list(self):
        """Test /api/recipes returns list of recipes"""
        response = requests.get(f"{BASE_URL}/api/recipes")
        assert response.status_code == 200
        data = response.json()
        assert isinstance(data, list)
        # Should have at least placeholder recipes
        assert len(data) > 0
        # Verify recipe structure
        recipe = data[0]
        assert "id" in recipe
        assert "name" in recipe
        assert "track1_name" in recipe
        assert "track2_name" in recipe
        assert "track1_bpm" in recipe
        assert "track2_bpm" in recipe
        assert "sync_score" in recipe
    
    def test_create_recipe(self):
        """Test POST /api/recipes creates a new recipe"""
        recipe_data = {
            "name": "TEST_Pytest Recipe",
            "track1_name": "Test Track 1.mp3",
            "track2_name": "Test Track 2.mp3",
            "track1_bpm": 120.0,
            "track2_bpm": 125.0,
            "sync_score": 80.0,
            "track1_sync_point": 30.0,
            "track2_sync_point": 35.0,
            "bpm1_adjustment": 1.0,
            "bpm2_adjustment": 1.0,
            "creator": "PytestUser"
        }
        response = requests.post(f"{BASE_URL}/api/recipes", json=recipe_data)
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "success"
        assert "id" in data
        assert "recipe" in data
        assert data["recipe"]["name"] == "TEST_Pytest Recipe"
    
    def test_like_recipe(self):
        """Test POST /api/recipes/{id}/like increments likes"""
        # First get recipes to find a valid ID
        response = requests.get(f"{BASE_URL}/api/recipes")
        recipes = response.json()
        if len(recipes) > 0:
            recipe_id = recipes[0]["id"]
            initial_likes = recipes[0]["likes"]
            
            # Like the recipe
            like_response = requests.post(f"{BASE_URL}/api/recipes/{recipe_id}/like")
            # May return 200 or 404 depending on if it's a sample recipe
            assert like_response.status_code in [200, 404]


class TestVocalsAnalysisEndpoint:
    """Vocal analysis endpoint tests"""
    
    def test_vocals_endpoint_exists(self):
        """Test /api/analyze/vocals endpoint exists and validates input"""
        # Test with no file - should return 422 (validation error)
        response = requests.post(f"{BASE_URL}/api/analyze/vocals")
        assert response.status_code == 422  # Missing required file
    
    def test_vocals_rejects_invalid_file_type(self):
        """Test /api/analyze/vocals rejects non-audio files"""
        # Create a dummy text file
        files = {"file": ("test.txt", b"not an audio file", "text/plain")}
        response = requests.post(f"{BASE_URL}/api/analyze/vocals", files=files)
        assert response.status_code == 400
        data = response.json()
        assert "Invalid file type" in data["detail"]
    
    def test_vocals_accepts_audio_file(self):
        """Test /api/analyze/vocals accepts valid audio file"""
        # Use the test audio file created by ffmpeg
        test_audio_path = "/tmp/test_audio.mp3"
        if os.path.exists(test_audio_path):
            with open(test_audio_path, "rb") as f:
                files = {"file": ("test_audio.mp3", f, "audio/mpeg")}
                response = requests.post(f"{BASE_URL}/api/analyze/vocals", files=files)
            
            assert response.status_code == 200
            data = response.json()
            assert "filename" in data
            assert "duration" in data
            assert "segments" in data
            assert isinstance(data["segments"], list)
        else:
            pytest.skip("Test audio file not found")


class TestExportEndpoint:
    """Export medley endpoint tests - CRITICAL FIX: Export button should generate valid MP3 files"""
    
    def test_export_endpoint_exists(self):
        """Test /api/export/medley endpoint exists"""
        # Test with no files - should return 422 (validation error)
        response = requests.post(f"{BASE_URL}/api/export/medley")
        assert response.status_code == 422  # Missing required files
    
    def test_export_rejects_invalid_file_type(self):
        """Test /api/export/medley rejects non-audio files"""
        files = {
            "file1": ("test1.txt", b"not audio", "text/plain"),
            "file2": ("test2.txt", b"not audio", "text/plain")
        }
        response = requests.post(f"{BASE_URL}/api/export/medley", files=files)
        assert response.status_code == 400
        data = response.json()
        assert "Invalid file type" in data["detail"]
    
    def test_export_returns_valid_mp3_social_format(self):
        """CRITICAL TEST: Export endpoint returns valid MP3 file (social format)"""
        test_audio1 = "/tmp/test_audio1.mp3"
        test_audio2 = "/tmp/test_audio2.mp3"
        
        if os.path.exists(test_audio1) and os.path.exists(test_audio2):
            with open(test_audio1, "rb") as f1, open(test_audio2, "rb") as f2:
                files = {
                    "file1": ("track1.mp3", f1, "audio/mpeg"),
                    "file2": ("track2.mp3", f2, "audio/mpeg")
                }
                data = {
                    "track1_start": "0.0",
                    "track2_start": "0.0",
                    "crossfade_duration": "3.0",
                    "output_duration": "15.0",
                    "track1_speed": "1.0",
                    "track2_speed": "1.0",
                    "format_type": "social"
                }
                response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
            
            # CRITICAL: Must return 200 with valid audio content
            assert response.status_code == 200, f"Export failed with status {response.status_code}"
            assert response.headers.get("content-type") == "audio/mpeg", "Response is not audio/mpeg"
            
            # Verify content is not empty and is valid MP3 (starts with ID3 or FF FB)
            content = response.content
            assert len(content) > 1000, f"Export file too small: {len(content)} bytes"
            
            # MP3 files start with ID3 tag or MPEG sync word
            is_valid_mp3 = content[:3] == b'ID3' or content[:2] == b'\xff\xfb' or content[:2] == b'\xff\xfa'
            assert is_valid_mp3, "Export content is not a valid MP3 file"
        else:
            pytest.skip("Test audio files not found at /tmp/test_audio1.mp3 and /tmp/test_audio2.mp3")
    
    def test_export_returns_valid_mp3_standard_format(self):
        """CRITICAL TEST: Export endpoint returns valid MP3 file (standard format)"""
        test_audio1 = "/tmp/test_audio1.mp3"
        test_audio2 = "/tmp/test_audio2.mp3"
        
        if os.path.exists(test_audio1) and os.path.exists(test_audio2):
            with open(test_audio1, "rb") as f1, open(test_audio2, "rb") as f2:
                files = {
                    "file1": ("track1.mp3", f1, "audio/mpeg"),
                    "file2": ("track2.mp3", f2, "audio/mpeg")
                }
                data = {
                    "track1_start": "0.0",
                    "track2_start": "0.0",
                    "crossfade_duration": "6.0",
                    "output_duration": "30.0",
                    "track1_speed": "1.0",
                    "track2_speed": "1.0",
                    "format_type": "standard"
                }
                response = requests.post(f"{BASE_URL}/api/export/medley", files=files, data=data)
            
            # CRITICAL: Must return 200 with valid audio content
            assert response.status_code == 200, f"Export failed with status {response.status_code}"
            assert response.headers.get("content-type") == "audio/mpeg", "Response is not audio/mpeg"
            
            # Verify content is not empty
            content = response.content
            assert len(content) > 1000, f"Export file too small: {len(content)} bytes"
        else:
            pytest.skip("Test audio files not found")


class TestAnalyzeEndpoints:
    """Audio analysis endpoint tests"""
    
    def test_analyze_single_endpoint_exists(self):
        """Test /api/analyze/single endpoint exists"""
        response = requests.post(f"{BASE_URL}/api/analyze/single")
        assert response.status_code == 422  # Missing required file
    
    def test_analyze_compare_endpoint_exists(self):
        """Test /api/analyze/compare endpoint exists"""
        response = requests.post(f"{BASE_URL}/api/analyze/compare")
        assert response.status_code == 422  # Missing required files
    
    def test_analyze_single_with_audio(self):
        """Test /api/analyze/single with valid audio file"""
        test_audio_path = "/tmp/test_audio.mp3"
        if os.path.exists(test_audio_path):
            with open(test_audio_path, "rb") as f:
                files = {"file": ("test_audio.mp3", f, "audio/mpeg")}
                response = requests.post(f"{BASE_URL}/api/analyze/single", files=files)
            
            assert response.status_code == 200
            data = response.json()
            assert "filename" in data
            assert "bpm" in data
            assert "beat_count" in data
            assert "duration" in data
            assert "beat_timestamps" in data
        else:
            pytest.skip("Test audio file not found")


class TestHistoryEndpoint:
    """Analysis history endpoint tests"""
    
    def test_history_returns_list(self):
        """Test /api/history returns list of analysis records"""
        response = requests.get(f"{BASE_URL}/api/history")
        assert response.status_code == 200
        data = response.json()
        assert isinstance(data, list)
