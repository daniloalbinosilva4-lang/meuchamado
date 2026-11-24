import React, { createContext, useContext, useEffect, useState } from 'react';
import { authService } from '../services/authService.js';
import { giftsService } from '../services/giftsService.js';
import { pushNotificationService } from '../services/pushNotificationService.js';
import { ActiveChurch, AuthSession, ChurchMembership, UserProfile } from '../types/auth.js';

export interface AuthContextValue {
  session: AuthSession | null;
  user: UserProfile | null;
  activeChurch: ActiveChurch | null;
  churches: ChurchMembership[];
  isLoading: boolean;
  error: string | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  switchChurch: (churchId: string) => Promise<void>;
  setActiveChurch: (church: ActiveChurch | null) => void;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    authService
      .restoreSession()
      .then((restored) => {
        if (isMounted) {
          setSession(restored);
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const login = async (email: string, password: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const newSession = await authService.signIn(email, password);
      setSession(newSession);
    } catch (err: any) {
      setError(err?.message || 'Erro ao entrar. Tente novamente.');
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    setIsLoading(true);
    try {
      if (session?.user?.id) {
        await pushNotificationService.deactivateCurrentDeviceToken(session.user.id);
      }
      await authService.signOut();
      await giftsService.clearDraft();
      setSession(null);
    } finally {
      setIsLoading(false);
    }
  };

  const switchChurch = async (churchId: string) => {
    if (!session) return;
    setIsLoading(true);
    setError(null);
    try {
      const updated = await authService.switchChurch(churchId, session);
      setSession(updated);
    } catch (err: any) {
      setError(err?.message || 'Erro ao trocar de igreja.');
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const setActiveChurch = (church: ActiveChurch | null) => {
    if (!session) return;
    setSession({
      ...session,
      activeChurch: church,
    });
  };

  const clearError = () => setError(null);

  return React.createElement(
    AuthContext.Provider,
    {
      value: {
        session,
        user: session?.user || null,
        activeChurch: session?.activeChurch || null,
        churches: session?.churches || [],
        isLoading,
        error,
        login,
        logout,
        switchChurch,
        setActiveChurch,
        clearError,
      },
    },
    children
  );
};

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
