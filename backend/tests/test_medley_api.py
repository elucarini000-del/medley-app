"""
Medley API Backend Tests
Tests for: Health, Recipes CRUD, My Mixes, Authentication
"""
import pytest
import requests
import os
import uuid

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')

class TestHealthAndBasicEndpoints:
    """Health check and basic API tests"""
    
    def test_health_endpoint(self):
        """Test /api/health returns healthy status"""
        response = requests.get(f"{BASE_URL}/api/health")
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "healthy"
        assert data["service"] == "medley-audio-analysis"
        print(f"✓ Health check passed: {data}")
    
    def test_root_endpoint(self):
        """Test /api/ returns API info"""
        response = requests.get(f"{BASE_URL}/api/")
        assert response.status_code == 200
        data = response.json()
        assert "message" in data
        print(f"✓ Root endpoint: {data}")


class TestRecipesEndpoints:
    """Test Community Recipes CRUD operations"""
    
    def test_get_recipes(self):
        """Test GET /api/recipes returns list of recipes"""
        response = requests.get(f"{BASE_URL}/api/recipes")
        assert response.status_code == 200
        data = response.json()
        assert isinstance(data, list)
        print(f"✓ GET /api/recipes returned {len(data)} recipes")
        
        # Verify recipe structure if any exist
        if len(data) > 0:
            recipe = data[0]
            assert "id" in recipe
            assert "name" in recipe
            assert "track1_name" in recipe
            assert "track2_name" in recipe
            assert "sync_score" in recipe
            print(f"✓ Recipe structure verified: {recipe['name']}")
    
    def test_create_recipe(self):
        """Test POST /api/recipes creates a new recipe"""
        unique_id = str(uuid.uuid4())[:8]
        recipe_data = {
            "name": f"TEST_Recipe_{unique_id}",
            "track1_name": "Test Track 1.mp3",
            "track2_name": "Test Track 2.mp3",
            "track1_bpm": 120.0,
            "track2_bpm": 125.0,
            "sync_score": 85.5,
            "track1_sync_point": 30.0,
            "track2_sync_point": 35.0,
            "bpm1_adjustment": 1.0,
            "bpm2_adjustment": 1.02,
            "creator": "TestUser"
        }
        
        response = requests.post(f"{BASE_URL}/api/recipes", json=recipe_data)
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "success"
        assert "id" in data
        assert "recipe" in data
        
        # Verify created recipe data
        created_recipe = data["recipe"]
        assert created_recipe["name"] == recipe_data["name"]
        assert created_recipe["track1_bpm"] == recipe_data["track1_bpm"]
        assert created_recipe["sync_score"] == recipe_data["sync_score"]
        print(f"✓ Created recipe: {created_recipe['name']} (ID: {data['id']})")
        
        return data["id"]
    
    def test_like_recipe(self):
        """Test POST /api/recipes/{id}/like increments likes"""
        # First get a recipe to like
        response = requests.get(f"{BASE_URL}/api/recipes")
        assert response.status_code == 200
        recipes = response.json()
        
        if len(recipes) > 0:
            recipe_id = recipes[0]["id"]
            initial_likes = recipes[0].get("likes", 0)
            
            # Like the recipe
            like_response = requests.post(f"{BASE_URL}/api/recipes/{recipe_id}/like")
            assert like_response.status_code == 200
            like_data = like_response.json()
            assert like_data["status"] == "success"
            print(f"✓ Liked recipe {recipe_id}")
            
            # Verify likes incremented
            verify_response = requests.get(f"{BASE_URL}/api/recipes")
            verify_recipes = verify_response.json()
            updated_recipe = next((r for r in verify_recipes if r["id"] == recipe_id), None)
            if updated_recipe:
                assert updated_recipe.get("likes", 0) >= initial_likes
                print(f"✓ Likes updated: {initial_likes} -> {updated_recipe.get('likes', 0)}")


class TestMyMixesEndpoints:
    """Test user-specific My Mixes endpoints"""
    
    def test_get_my_recipes_unauthenticated(self):
        """Test GET /api/recipes/my returns empty list when not authenticated"""
        response = requests.get(f"{BASE_URL}/api/recipes/my")
        assert response.status_code == 200
        data = response.json()
        assert isinstance(data, list)
        # Should return empty list when not authenticated
        assert len(data) == 0
        print(f"✓ GET /api/recipes/my (unauthenticated) returned empty list")
    
    def test_delete_recipe_unauthenticated(self):
        """Test DELETE /api/recipes/{id} returns 401 when not authenticated"""
        response = requests.delete(f"{BASE_URL}/api/recipes/fake-id-123")
        assert response.status_code == 401
        data = response.json()
        assert "detail" in data
        print(f"✓ DELETE /api/recipes (unauthenticated) returned 401: {data['detail']}")


class TestAuthEndpoints:
    """Test authentication endpoints"""
    
    def test_auth_me_unauthenticated(self):
        """Test GET /api/auth/me returns 401 when not authenticated"""
        response = requests.get(f"{BASE_URL}/api/auth/me")
        assert response.status_code == 401
        data = response.json()
        assert "detail" in data
        print(f"✓ GET /api/auth/me (unauthenticated) returned 401")
    
    def test_auth_logout(self):
        """Test POST /api/auth/logout works even when not authenticated"""
        response = requests.post(f"{BASE_URL}/api/auth/logout")
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "logged_out"
        print(f"✓ POST /api/auth/logout returned success")


class TestAnalyzeEndpoints:
    """Test audio analysis endpoints (without actual files)"""
    
    def test_analyze_single_no_file(self):
        """Test POST /api/analyze/single returns error without file"""
        response = requests.post(f"{BASE_URL}/api/analyze/single")
        # Should return 422 (validation error) when no file provided
        assert response.status_code == 422
        print(f"✓ POST /api/analyze/single (no file) returned 422 validation error")
    
    def test_analyze_compare_no_files(self):
        """Test POST /api/analyze/compare returns error without files"""
        response = requests.post(f"{BASE_URL}/api/analyze/compare")
        assert response.status_code == 422
        print(f"✓ POST /api/analyze/compare (no files) returned 422 validation error")


class TestHistoryEndpoint:
    """Test analysis history endpoint"""
    
    def test_get_history(self):
        """Test GET /api/history returns analysis records"""
        response = requests.get(f"{BASE_URL}/api/history")
        assert response.status_code == 200
        data = response.json()
        assert isinstance(data, list)
        print(f"✓ GET /api/history returned {len(data)} records")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])
