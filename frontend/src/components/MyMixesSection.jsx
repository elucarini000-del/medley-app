import { Music, Heart } from "lucide-react";

const MyMixesSection = ({ recipes, onLike }) => {
  if (!recipes || recipes.length === 0) return null;
  
  return (
    <div className="my-mixes-section" data-testid="my-mixes">
      <h3 className="section-title">
        <Music size={18} />
        <span>Community Mixes</span>
      </h3>
      <div className="mixes-list">
        {recipes.map((recipe) => (
          <div key={recipe.id} className="mix-card" data-testid={`mix-${recipe.id}`}>
            <div className="mix-info">
              <span className="mix-name">{recipe.name}</span>
              <span className="mix-score">{Math.round(recipe.sync_score)}% sync</span>
            </div>
            <button className="like-btn" onClick={() => onLike(recipe.id)}>
              <Heart size={14} />
              <span>{recipe.likes || 0}</span>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

export default MyMixesSection;
