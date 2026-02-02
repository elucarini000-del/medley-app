import { useState, useEffect } from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route, useLocation } from "react-router-dom";
import axios from "axios";
import { toast } from "sonner";

import Home from "./components/Home";
import AuthCallback from "./components/AuthCallback";
import LoginButton from "./components/LoginButton";
import ErrorBoundary from "./components/ErrorBoundary";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

const AppRouter = () => {
  const location = useLocation();
  const [user, setUser] = useState(() => {
    const stored = localStorage.getItem('medley_user');
    return stored ? JSON.parse(stored) : null;
  });

  // Check if we're handling auth callback
  const isAuthCallback = location.hash?.includes('session_id=');

  useEffect(() => {
    // Skip session check if handling auth callback
    if (isAuthCallback) return;
    
    const checkSession = async () => {
      try {
        const response = await axios.get(`${API}/auth/me`, { withCredentials: true });
        setUser(response.data);
        localStorage.setItem('medley_user', JSON.stringify(response.data));
      } catch (err) {
        localStorage.removeItem('medley_user');
        setUser(null);
      }
    };
    checkSession();
  }, [isAuthCallback]);

  const handleLogout = async () => {
    try {
      await axios.post(`${API}/auth/logout`, {}, { withCredentials: true });
    } catch (err) {
      console.error("Logout error:", err);
    }
    localStorage.removeItem('medley_user');
    setUser(null);
    toast.success("Logged out");
  };

  // Handle auth callback after all hooks
  if (isAuthCallback) {
    return <AuthCallback />;
  }

  return (
    <>
      <div className="mobile-nav" data-testid="mobile-nav">
        <LoginButton user={user} onLogout={handleLogout} />
      </div>
      <Routes>
        <Route path="/" element={
          <ErrorBoundary onRetry={() => window.location.reload()}>
            <Home user={user} />
          </ErrorBoundary>
        } />
      </Routes>
    </>
  );
};

function App() {
  return (
    <BrowserRouter>
      <AppRouter />
    </BrowserRouter>
  );
}

export default App;
