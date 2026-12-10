import React, { useState } from 'react';
import {
  User,
  KeyRound,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Crown,
  Mic,
  Target,
} from 'lucide-react';
import { User as UserType } from '../types/bingo';
import { Badge, Button, Card, Dialog, DialogBody, Input } from './ui';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (user: UserType, token: string) => void;
  canClose?: boolean;
  notice?: string | null;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  canClose = true,
  notice = null,
}) => {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [username, setUsername] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [resetIdentifier, setResetIdentifier] = useState<string>('');
  const [resetToken, setResetToken] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);

  const handleQuickLogin = async (presetUser: 'admin' | 'host' | 'player') => {
    setError(null);
    setResetSuccess(null);
    setLoading(true);
    let targetUsername = 'admin_bob';
    let targetPass = 'admin123';
    if (presetUser === 'host') {
      targetUsername = 'host_alice';
      targetPass = 'host123';
    } else if (presetUser === 'player') {
      targetUsername = 'lucky_player';
      targetPass = 'player123';
    }

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ username: targetUsername, password: targetPass }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Authentication failed.');
      }
      onSuccess(data.user, data.token);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error logging in');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResetSuccess(null);
    setLoading(true);

    try {
      const isRegister = mode === 'register';
      const endpoint = isRegister ? '/api/auth/register' : '/api/auth/login';
      const payload = isRegister
        ? { username, email, password, displayName: username }
        : { username: username || email, password };

      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Authentication failed.');
      }

      onSuccess(data.user, data.token);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error logging in');
    } finally {
      setLoading(false);
    }
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResetSuccess(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/password-reset/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: resetIdentifier.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to initiate password reset.');
      }
      setResetSuccess(
        data.message ||
          'Reset request recorded. Obtain your one-time reset code from an administrator or email and confirm below.'
      );
      setResetStep('confirm');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to request password reset.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResetSuccess(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/password-reset/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resetToken: resetToken.trim(),
          newPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to reset password.');
      }
      setMode('login');
      setResetStep('request');
      setResetToken('');
      setNewPassword('');
      setPassword('');
      setResetSuccess(data.message || 'Password updated cleanly. Sign in with your new password.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to confirm password reset.');
    } finally {
      setLoading(false);
    }
  };

  const modalTitle =
    mode === 'reset'
      ? 'Reset Account Password'
      : mode === 'register'
      ? 'Create Player Account'
      : canClose
      ? 'Sign In / Switch Account'
      : 'Welcome to MY Bingo';

  const modalSubtitle =
    mode === 'reset'
      ? 'Recover access with a one-time reset code'
      : mode === 'register'
      ? 'Join upcoming 75-ball championship rounds'
      : '10:20 BINGO Championship · Sign In';

  return (
    <Dialog
      isOpen={isOpen}
      onClose={canClose ? onClose : () => {}}
      closeOnBackdrop={canClose}
      closeOnEscape={canClose}
      showCloseButton={canClose}
      size="md"
      title={modalTitle}
      subtitle={modalSubtitle}
      headerIcon={mode === 'reset' ? <KeyRound className="w-4 h-4" /> : <User className="w-4 h-4" />}
    >
      <DialogBody className="space-y-4 text-xs text-[#475569]">
        {notice && (
          <div
            role="status"
            className="p-3 bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A] rounded-xl text-xs font-medium flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}

        {resetSuccess && (
          <div
            role="status"
            className="p-3 bg-[#F0FDF4] text-[#166534] border border-[#BBF7D0] rounded-xl text-xs font-medium flex items-start gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
            <span>{resetSuccess}</span>
          </div>
        )}

        {mode !== 'reset' && (
          <>
            {/* Quick Demo Logins */}
            <Card variant="subtle" padding="sm" className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-bold text-[#0F172A] text-xs">
                  Demo Accounts
                </span>
                <Badge variant="primary" size="sm">
                  1-Click Sign In
                </Badge>
              </div>

              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleQuickLogin('admin')}
                  className="w-full min-h-[54px] p-2.5 bg-white hover:bg-[#eff6ff] active:bg-[#dbeafe] border border-[#bfdbfe] rounded-xl text-left transition-colors cursor-pointer flex items-center justify-between gap-2 disabled:opacity-50"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-[#172554] text-white flex items-center justify-center shrink-0">
                      <Crown className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-display font-bold text-[#0F172A] text-xs flex items-center gap-1.5 flex-wrap">
                        <span>Admin Bob</span>
                        <Badge variant="primary" size="sm">
                          Admin
                        </Badge>
                      </div>
                      <div className="text-[11px] text-[#64748B] font-mono tabular-nums truncate mt-0.5">
                        admin_bob · admin123
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-display font-semibold text-[#172554] inline-flex items-center gap-1 shrink-0">
                    <span>Sign In</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </button>

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleQuickLogin('host')}
                  className="w-full min-h-[54px] p-2.5 bg-white hover:bg-[#f5f3ff] active:bg-[#ede9fe] border border-[#ddd6fe] rounded-xl text-left transition-colors cursor-pointer flex items-center justify-between gap-2 disabled:opacity-50"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-[#7C3AED] text-white flex items-center justify-center shrink-0">
                      <Mic className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-display font-bold text-[#0F172A] text-xs flex items-center gap-1.5 flex-wrap">
                        <span>Host Alice</span>
                        <Badge variant="secondary" size="sm">
                          Host
                        </Badge>
                      </div>
                      <div className="text-[11px] text-[#64748B] font-mono tabular-nums truncate mt-0.5">
                        host_alice · host123
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-display font-semibold text-[#7C3AED] inline-flex items-center gap-1 shrink-0">
                    <span>Sign In</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </button>

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleQuickLogin('player')}
                  className="w-full min-h-[54px] p-2.5 bg-white hover:bg-[#f0fdfa] active:bg-[#ccfbf1] border border-[#99f6e4] rounded-xl text-left transition-colors cursor-pointer flex items-center justify-between gap-2 disabled:opacity-50"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-[#14B8A6] text-white flex items-center justify-center shrink-0">
                      <Target className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-display font-bold text-[#0F172A] text-xs flex items-center gap-1.5 flex-wrap">
                        <span>Lucky Player</span>
                        <Badge variant="accent" size="sm">
                          Player
                        </Badge>
                      </div>
                      <div className="text-[11px] text-[#64748B] font-mono tabular-nums truncate mt-0.5">
                        lucky_player · player123
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-display font-semibold text-[#0f766e] inline-flex items-center gap-1 shrink-0">
                    <span>Sign In</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </button>
              </div>
            </Card>

            <div className="flex items-center gap-2 text-[#64748B]">
              <div className="h-px bg-[#E2E8F0] flex-1" />
              <span className="text-[10px] font-display font-semibold uppercase tracking-wider">
                or sign in manually
              </span>
              <div className="h-px bg-[#E2E8F0] flex-1" />
            </div>
          </>
        )}

        {mode === 'reset' ? (
          <div className="space-y-3.5">
            {error && (
              <div
                role="alert"
                className="p-3 bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA] rounded-xl text-xs font-medium flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-1 bg-[#F1F5F9] p-1 rounded-xl border border-[#CBD5E1]">
              <button
                type="button"
                onClick={() => {
                  setResetStep('request');
                  setError(null);
                }}
                className={`min-h-[38px] px-2 py-1.5 rounded-lg text-xs font-display font-semibold cursor-pointer transition-colors ${
                  resetStep === 'request'
                    ? 'bg-white text-[#0F172A] shadow-[var(--shadow-xs)]'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                1. Request Reset
              </button>
              <button
                type="button"
                onClick={() => {
                  setResetStep('confirm');
                  setError(null);
                }}
                className={`min-h-[38px] px-2 py-1.5 rounded-lg text-xs font-display font-semibold cursor-pointer transition-colors ${
                  resetStep === 'confirm'
                    ? 'bg-white text-[#0F172A] shadow-[var(--shadow-xs)]'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                2. Enter Reset Code
              </button>
            </div>

            {resetStep === 'request' ? (
              <form onSubmit={handleRequestReset} className="space-y-3">
                <Input
                  type="text"
                  required
                  label="Username or Email"
                  value={resetIdentifier}
                  onChange={(e) => setResetIdentifier(e.target.value)}
                  placeholder="Enter your username or email"
                  hint="Submit a reset request or ask an administrator in User Management to generate a one-time 15-minute reset code."
                />
                <Button type="submit" variant="primary" size="md" fullWidth loading={loading}>
                  {loading ? 'Submitting...' : 'Request Password Reset'}
                </Button>
              </form>
            ) : (
              <form onSubmit={handleConfirmReset} className="space-y-3">
                <Input
                  type="text"
                  required
                  tabular
                  label="One-Time Reset Code"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  placeholder="Paste reset code"
                />
                <Input
                  type="password"
                  required
                  minLength={6}
                  label="New Password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                />
                <Button type="submit" variant="success" size="md" fullWidth loading={loading}>
                  {loading ? 'Updating Password...' : 'Confirm & Set New Password'}
                </Button>
              </form>
            )}

            <div className="pt-2 border-t border-[#E2E8F0] text-center">
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
              >
                Back to Sign In
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            {error && (
              <div
                role="alert"
                className="p-3 bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA] rounded-xl text-xs font-medium flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <Input
              type="text"
              required
              label={mode === 'register' ? 'Username' : 'Username or Email'}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. admin_bob or host_alice"
            />

            {mode === 'register' && (
              <Input
                type="email"
                required
                label="Email Address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="player@bingo.app"
              />
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="auth-password-input"
                  className="font-display text-xs font-semibold text-[#0F172A]"
                >
                  Password
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('reset');
                      setError(null);
                      setResetSuccess(null);
                    }}
                    className="min-h-[28px] px-1 text-xs font-display font-semibold text-[#7C3AED] hover:text-[#6d28d9] hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <Input
                id="auth-password-input"
                type="password"
                required
                minLength={mode === 'register' ? 6 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? 'Minimum 6 characters' : 'Enter your password'}
              />
            </div>

            <Button type="submit" variant="primary" size="md" fullWidth loading={loading}>
              {loading
                ? 'Authenticating...'
                : mode === 'register'
                ? 'Register Player'
                : 'Sign In'}
            </Button>

            <div className="text-center pt-2 border-t border-[#E2E8F0]">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setMode(mode === 'register' ? 'login' : 'register');
                  setError(null);
                  setResetSuccess(null);
                }}
              >
                {mode === 'register'
                  ? 'Already have an account? Sign In'
                  : 'Need a new account? Register as New Player'}
              </Button>
            </div>
          </form>
        )}
      </DialogBody>
    </Dialog>
  );
};
