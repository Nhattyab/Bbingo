import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { User } from '../shared/types/bingo';
import {
  authFetch,
  parseApiError,
  parseApiJson,
  setApiAuthToken,
  setApiUnauthorizedHandler,
} from '../services/apiClient';
import {
  clearAuthToken,
  loadAuthToken,
  loadCustomApiUrl,
  saveAuthToken,
  saveCustomApiUrl,
} from '../services/secureStorage';
import { getApiBaseUrl, setApiBaseUrl } from '../services/config';
import {
  registerDevicePushTokenWithBackend,
  unregisterDevicePushToken,
} from '../services/pushNotifications';

interface AuthResult {
  success: boolean;
  error?: string;
  message?: string;
}

interface AuthContextType {
  user: User | null;
  bootstrapping: boolean;
  authNotice: string | null;
  serverUrl: string;
  clearAuthNotice: () => void;
  updateServerUrl: (url: string | null) => Promise<void>;
  login: (username: string, password: string) => Promise<AuthResult>;
  register: (input: {
    username: string;
    email: string;
    displayName: string;
    password: string;
  }) => Promise<AuthResult>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<User | null>;
  updateBalanceLocally: (newBalance: number) => void;
  changePassword: (currentPassword: string, newPassword: string) => Promise<AuthResult>;
  requestPasswordReset: (usernameOrEmail: string) => Promise<AuthResult>;
  confirmPasswordReset: (input: {
    usernameOrEmail: string;
    resetToken: string;
    newPassword: string;
  }) => Promise<AuthResult>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [bootstrapping, setBootstrapping] = useState<boolean>(true);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [serverUrl, setServerUrlState] = useState<string>(getApiBaseUrl());

  useEffect(() => {
    setApiUnauthorizedHandler(() => {
      void clearAuthToken();
      setApiAuthToken(null);
      setUser(null);
      setAuthNotice('Your session expired or was signed out on another device. Please sign in again.');
    });
    return () => setApiUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    let active = true;
    const restore = async () => {
      try {
        const customUrl = await loadCustomApiUrl();
        if (customUrl) {
          try {
            const resolved = setApiBaseUrl(customUrl);
            if (active) setServerUrlState(resolved);
          } catch {
            // Keep default URL
          }
        }
        const savedToken = await loadAuthToken();
        if (!savedToken) {
          return;
        }
        setApiAuthToken(savedToken);
        const res = await authFetch('/api/auth/me', { method: 'GET' }, 10000);
        if (!active) return;
        if (res.ok) {
          const freshUser = await parseApiJson<User>(res);
          if (freshUser?.id) {
            setUser(freshUser);
            void registerDevicePushTokenWithBackend();
          } else {
            await clearAuthToken();
            setApiAuthToken(null);
          }
        } else if (res.status === 401 || res.status === 403) {
          await clearAuthToken();
          setApiAuthToken(null);
        }
      } catch {
        // Preserve session token if server is temporarily unreachable
      } finally {
        if (active) setBootstrapping(false);
      }
    };
    void restore();
    return () => {
      active = false;
    };
  }, []);

  const refreshUser = useCallback(async (): Promise<User | null> => {
    try {
      const res = await authFetch('/api/auth/me', { method: 'GET' });
      if (!res.ok) return null;
      const fresh = await parseApiJson<User>(res);
      if (fresh?.id) {
        setUser((prev) => (prev && prev.id !== fresh.id ? prev : fresh));
        return fresh;
      }
      return null;
    } catch {
      return null;
    }
  }, []);

  const updateBalanceLocally = useCallback((newBalance: number) => {
    if (!Number.isFinite(newBalance)) return;
    setUser((prev) => (prev ? { ...prev, balance: newBalance } : prev));
  }, []);

  const updateServerUrl = useCallback(async (url: string | null) => {
    const resolved = setApiBaseUrl(url);
    await saveCustomApiUrl(url ? resolved : null);
    setServerUrlState(resolved);
  }, []);

  const login = useCallback(async (username: string, password: string): Promise<AuthResult> => {
    try {
      const res = await authFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = await parseApiJson<{ user?: User; token?: string; error?: string }>(res);
      if (!res.ok || !data?.token || !data?.user) {
        return {
          success: false,
          error: data?.error || (await parseApiError(res, 'Sign in failed.')),
        };
      }
      setApiAuthToken(data.token);
      await saveAuthToken(data.token);
      setAuthNotice(null);
      setUser(data.user);
      void registerDevicePushTokenWithBackend();
      return { success: true };
    } catch (err) {
      return {
        success: false,
        error:
          err instanceof Error
            ? `Unable to reach server (${err.message}). Check your connection or Server URL.`
            : 'Network error while signing in.',
      };
    }
  }, []);

  const register = useCallback(
    async (input: {
      username: string;
      email: string;
      displayName: string;
      password: string;
    }): Promise<AuthResult> => {
      try {
        const res = await authFetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: input.username.trim(),
            email: input.email.trim(),
            displayName: input.displayName.trim(),
            password: input.password,
          }),
        });
        const data = await parseApiJson<{ user?: User; token?: string; error?: string }>(res);
        if (!res.ok || !data?.token || !data?.user) {
          return {
            success: false,
            error: data?.error || 'Registration failed.',
          };
        }
        setApiAuthToken(data.token);
        await saveAuthToken(data.token);
        setAuthNotice(null);
        setUser(data.user);
        void registerDevicePushTokenWithBackend();
        return { success: true };
      } catch (err) {
        return {
          success: false,
          error:
            err instanceof Error
              ? `Unable to reach server (${err.message}).`
              : 'Network error while registering.',
        };
      }
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await unregisterDevicePushToken();
      await authFetch('/api/auth/logout', { method: 'POST' }, 5000);
    } catch {
      // Proceed with local cleanup even if offline
    } finally {
      setApiAuthToken(null);
      await clearAuthToken();
      setUser(null);
      setAuthNotice(null);
    }
  }, []);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<AuthResult> => {
      try {
        const res = await authFetch('/api/auth/change-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        const data = await parseApiJson<{
          token?: string;
          user?: User;
          message?: string;
          error?: string;
        }>(res);
        if (!res.ok) {
          return { success: false, error: data?.error || 'Unable to change password.' };
        }
        if (data?.token) {
          setApiAuthToken(data.token);
          await saveAuthToken(data.token);
        }
        if (data?.user) {
          setUser(data.user);
        }
        return {
          success: true,
          message: data?.message || 'Password updated and previous sessions revoked.',
        };
      } catch {
        return { success: false, error: 'Network error while updating password.' };
      }
    },
    []
  );

  const requestPasswordReset = useCallback(async (usernameOrEmail: string): Promise<AuthResult> => {
    try {
      const res = await authFetch('/api/auth/password-reset/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usernameOrEmail: usernameOrEmail.trim() }),
      });
      const data = await parseApiJson<{ message?: string; error?: string }>(res);
      if (!res.ok) {
        return { success: false, error: data?.error || 'Unable to request password reset.' };
      }
      return {
        success: true,
        message:
          data?.message ||
          'Reset request recorded. Contact an administrator for your one-time reset code.',
      };
    } catch {
      return { success: false, error: 'Network error while requesting password reset.' };
    }
  }, []);

  const confirmPasswordReset = useCallback(
    async (input: {
      usernameOrEmail: string;
      resetToken: string;
      newPassword: string;
    }): Promise<AuthResult> => {
      try {
        const res = await authFetch('/api/auth/password-reset/confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            usernameOrEmail: input.usernameOrEmail.trim(),
            resetToken: input.resetToken.trim(),
            newPassword: input.newPassword,
          }),
        });
        const data = await parseApiJson<{ message?: string; error?: string }>(res);
        if (!res.ok) {
          return { success: false, error: data?.error || 'Invalid or expired reset token.' };
        }
        return {
          success: true,
          message: data?.message || 'Password reset successfully. Sign in with your new password.',
        };
      } catch {
        return { success: false, error: 'Network error while resetting password.' };
      }
    },
    []
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        bootstrapping,
        authNotice,
        serverUrl,
        clearAuthNotice: () => setAuthNotice(null),
        updateServerUrl,
        login,
        register,
        logout,
        refreshUser,
        updateBalanceLocally,
        changePassword,
        requestPasswordReset,
        confirmPasswordReset,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
};
