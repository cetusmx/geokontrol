import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { AuthUser, DistributionCenter } from '@geokontrol/core';
import { ApiError, api, registerApiHooks } from '../lib/api.js';

interface AuthContextValue {
  user: AuthUser | null;
  companyConfigured: boolean;
  distributionCenter: DistributionCenter | null;
  loading: boolean;
  sessionExpired: boolean;
  clearSessionExpired: () => void;
  refreshMe: () => Promise<void>;
  login: (username: string, password: string) => Promise<{ user: AuthUser; redirectTo: string }>;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<{ redirectTo: string }>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [companyConfigured, setCompanyConfigured] = useState(false);
  const [distributionCenter, setDistributionCenter] = useState<DistributionCenter | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);

  const refreshMe = useCallback(async () => {
    try {
      const me = await api.me();
      setUser(me.user);
      setCompanyConfigured(me.companyConfigured);
      setDistributionCenter(me.distributionCenter);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
        setCompanyConfigured(false);
        setDistributionCenter(null);
      } else {
        throw err;
      }
    }
  }, []);

  useEffect(() => {
    registerApiHooks({
      onUnauthorized: () => {
        setUser(null);
        setCompanyConfigured(false);
        setDistributionCenter(null);
        setSessionExpired(true);
      },
      onPasswordChangeRequired: () => {
        setUser((prev) => (prev ? { ...prev, mustChangePassword: true } : prev));
      },
    });
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const me = await api.me();
        if (!active) return;
        setUser(me.user);
        setCompanyConfigured(me.companyConfigured);
        setDistributionCenter(me.distributionCenter);
      } catch {
        if (!active) return;
        setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const res = await api.login({ username, password });
    setUser(res.user);
    setSessionExpired(false);
    try {
      const me = await api.me();
      setUser(me.user);
      setCompanyConfigured(me.companyConfigured);
      setDistributionCenter(me.distributionCenter);
    } catch {
      // Keep login user state even if /me fails transiently.
    }
    return res;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      setUser(null);
      setCompanyConfigured(false);
      setDistributionCenter(null);
      setSessionExpired(false);
    }
  }, []);

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const res = await api.changePassword({ currentPassword, newPassword });
    setUser((prev) => (prev ? { ...prev, mustChangePassword: false } : prev));
    try {
      const me = await api.me();
      setUser(me.user);
      setCompanyConfigured(me.companyConfigured);
      setDistributionCenter(me.distributionCenter);
    } catch {
      // Keep updated flag.
    }
    return res;
  }, []);

  const clearSessionExpired = useCallback(() => {
    setSessionExpired(false);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        companyConfigured,
        distributionCenter,
        loading,
        sessionExpired,
        clearSessionExpired,
        refreshMe,
        login,
        logout,
        changePassword,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
