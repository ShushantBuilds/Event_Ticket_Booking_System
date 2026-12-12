import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  apiClient,
  clearTokens,
  getStoredTokens,
  saveTokens,
} from "../api/client";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [initializing, setInitializing] = useState(true);
  const [justSignedOut, setJustSignedOut] = useState(false);
  const location = useLocation();

  const logout = useCallback(({ manual = false } = {}) => {
    clearTokens();
    setJustSignedOut(manual);
    setUser(null);
  }, []);

  useEffect(() => {
    if (justSignedOut && location.pathname === "/") {
      setJustSignedOut(false);
    }
  }, [justSignedOut, location.pathname]);

  useEffect(() => {
    const handleExpired = () => logout({ manual: false });
    window.addEventListener("auth:expired", handleExpired);
    return () => window.removeEventListener("auth:expired", handleExpired);
  }, [logout]);

  useEffect(() => {
    let active = true;
    async function hydrateUser() {
      const tokens = getStoredTokens();
      if (!tokens?.access) {
        if (active) setInitializing(false);
        return;
      }
      try {
        const { data } = await apiClient.get("/auth/me");
        if (active) setUser(data);
      } catch {
        clearTokens();
        if (active) setUser(null);
      } finally {
        if (active) setInitializing(false);
      }
    }
    hydrateUser();
    return () => {
      active = false;
    };
  }, []);

  const login = async ({ email, password }) => {
    const { data } = await apiClient.post("/auth/login", { email, password });
    saveTokens(data.tokens);
    setJustSignedOut(false);
    setUser(data.user);
    return data.user;
  };

  const register = async ({ full_name, email, password }) => {
    const { data } = await apiClient.post("/auth/register", {
      full_name,
      email,
      password,
    });
    saveTokens(data.tokens);
    setJustSignedOut(false);
    setUser(data.user);
    return data.user;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        initializing,
        justSignedOut,
        isAuthenticated: Boolean(user),
        isAdmin: user?.role === "admin",
        login,
        register,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside an AuthProvider.");
  }
  return context;
}