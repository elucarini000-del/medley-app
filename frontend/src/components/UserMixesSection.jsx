import { useState, useEffect } from "react";
import axios from "axios";
import { Music, Heart, Trash2, Play, Save, X } from "lucide-react";
import { toast } from "sonner";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

const UserMixesSection = ({ user, analysis1, analysis2, rotation1, rotation2, bpm1Adjustment, bpm2Adjustment, localSyncScore, file1, file2, onLoadRecipe }) => {
  const [myMixes, setMyMixes] = useState([]);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [mixName, setMixName] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  // Fetch user's mixes
  useEffect(() => {
    if (!user) {
      setMyMixes([]);
      return;
    }
    
    const fetchMyMixes = async () => {
      try {
        const response = await axios.get(`${API}/recipes/my`, { withCredentials: true });
        setMyMixes(response.data || []);
      } catch (err) {
        console.error("Failed to fetch my mixes", err);
      }
    };
    
    fetchMyMixes();
  }, [user]);

  const handleSaveMix = async () => {
    if (!mixName.trim()) {
      toast.error("Please enter a name for your mix");
      return;
    }
    
    if (!analysis1 || !analysis2) {
      toast.error("Please load and analyze both tracks first");
      return;
    }

    setIsSaving(true);
    try {
      const recipeData = {
        name: mixName,
        track1_name: file1?.name || "Track 1",
        track2_name: file2?.name || "Track 2",
        track1_bpm: analysis1.bpm,
        track2_bpm: analysis2.bpm,
        sync_score: localSyncScore || 0,
        track1_sync_point: (rotation1 / 360) * analysis1.duration,
        track2_sync_point: (rotation2 / 360) * analysis2.duration,
        bpm1_adjustment: bpm1Adjustment,
        bpm2_adjustment: bpm2Adjustment,
        creator: user?.name || "Anonymous",
        user_id: user?.user_id
      };

      const response = await axios.post(`${API}/recipes`, recipeData, { withCredentials: true });
      
      if (response.data.status === "success") {
        toast.success("Mix saved to your collection!", { icon: <Save size={16} /> });
        setMyMixes(prev => [response.data.recipe, ...prev]);
        setShowSaveModal(false);
        setMixName("");
      }
    } catch (err) {
      toast.error("Failed to save mix");
      console.error(err);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteMix = async (recipeId) => {
    try {
      await axios.delete(`${API}/recipes/${recipeId}`, { withCredentials: true });
      setMyMixes(prev => prev.filter(m => m.id !== recipeId));
      toast.success("Mix deleted");
    } catch (err) {
      toast.error("Failed to delete mix");
    }
  };

  const canSave = user && analysis1 && analysis2;

  return (
    <div className="user-mixes-section" data-testid="user-mixes">
      {/* Save Current Mix Button */}
      {canSave && (
        <button 
          className="save-mix-btn"
          onClick={() => setShowSaveModal(true)}
          data-testid="save-mix-button"
        >
          <Save size={16} />
          <span>Save This Mix</span>
        </button>
      )}

      {/* My Mixes Header */}
      {user && (
        <div className="my-mixes-header">
          <h3 className="section-title">
            <Music size={18} />
            <span>My Mixes</span>
          </h3>
          {myMixes.length === 0 && (
            <p className="empty-state">You haven't saved any mixes yet. Create and save your first mix!</p>
          )}
        </div>
      )}

      {/* My Mixes List */}
      {myMixes.length > 0 && (
        <div className="my-mixes-list">
          {myMixes.map((mix) => (
            <div key={mix.id} className="my-mix-card" data-testid={`my-mix-${mix.id}`}>
              <div className="mix-main">
                <span className="mix-name">{mix.name}</span>
                <div className="mix-tracks">
                  <span>{mix.track1_name?.slice(0, 15)}...</span>
                  <span className="mix-arrow">→</span>
                  <span>{mix.track2_name?.slice(0, 15)}...</span>
                </div>
              </div>
              <div className="mix-stats">
                <span className="mix-bpm">{mix.track1_bpm?.toFixed(0)}→{mix.track2_bpm?.toFixed(0)} BPM</span>
                <span className={`mix-score ${mix.sync_score >= 80 ? 'high' : mix.sync_score >= 60 ? 'medium' : 'low'}`}>
                  {Math.round(mix.sync_score)}%
                </span>
              </div>
              <div className="mix-actions">
                <button 
                  className="mix-action-btn delete-btn"
                  onClick={() => handleDeleteMix(mix.id)}
                  title="Delete mix"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Save Modal */}
      {showSaveModal && (
        <div className="save-modal-overlay" onClick={() => setShowSaveModal(false)}>
          <div className="save-modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h4>Save Your Mix</h4>
              <button className="close-btn" onClick={() => setShowSaveModal(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <label>Mix Name</label>
              <input 
                type="text"
                value={mixName}
                onChange={(e) => setMixName(e.target.value)}
                placeholder="e.g., Summer Vibes Mix"
                className="mix-name-input"
                autoFocus
                data-testid="mix-name-input"
              />
              <div className="mix-preview">
                <div className="preview-track">
                  <span className="preview-label">Track 1:</span>
                  <span>{file1?.name?.slice(0, 20)}...</span>
                  <span className="preview-bpm">{analysis1?.bpm?.toFixed(0)} BPM</span>
                </div>
                <div className="preview-track">
                  <span className="preview-label">Track 2:</span>
                  <span>{file2?.name?.slice(0, 20)}...</span>
                  <span className="preview-bpm">{analysis2?.bpm?.toFixed(0)} BPM</span>
                </div>
                <div className="preview-sync">
                  <span>Sync Score:</span>
                  <span className="sync-value">{Math.round(localSyncScore || 0)}%</span>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button className="cancel-btn" onClick={() => setShowSaveModal(false)}>
                Cancel
              </button>
              <button 
                className="confirm-btn" 
                onClick={handleSaveMix}
                disabled={isSaving}
                data-testid="confirm-save-button"
              >
                {isSaving ? "Saving..." : "Save Mix"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default UserMixesSection;
