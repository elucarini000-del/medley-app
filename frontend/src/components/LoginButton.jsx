import { LogIn, LogOut } from "lucide-react";

const LoginButton = ({ user, onLogout }) => {
  const handleLogin = () => {
    const redirectUrl = window.location.origin + '/';
    window.location.href = `https://auth.emergentagent.com/?redirect=${encodeURIComponent(redirectUrl)}`;
  };

  if (user) {
    return (
      <div className="user-menu" data-testid="user-menu">
        <img src={user.picture || 'https://via.placeholder.com/40'} alt={user.name} className="user-avatar" />
        <span className="user-name">{user.name?.split(' ')[0]}</span>
        <button className="logout-btn" onClick={onLogout} data-testid="logout-button">
          <LogOut size={16} />
        </button>
      </div>
    );
  }

  return (
    <button className="login-btn" onClick={handleLogin} data-testid="login-button">
      <LogIn size={16} />
      <span>Sign in</span>
    </button>
  );
};

export default LoginButton;
