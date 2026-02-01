import { Plus } from "lucide-react";

const AddTrackPlaceholder = () => (
  <button className="add-track-placeholder" data-testid="add-track-button">
    <Plus size={20} />
    <span>Add another track to this Mix</span>
  </button>
);

export default AddTrackPlaceholder;
