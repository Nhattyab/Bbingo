import React, { useState } from 'react';
import {
  User as UserIcon,
  Trophy,
  Layers,
  Award,
  Wallet,
  KeyRound,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { User } from '../types/bingo';
import { authFetch, setAuthToken } from '../utils/apiClient';
import { Badge, Button, Card, Dialog, DialogBody, Input } from './ui';

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  onOpenWallets?: () => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  isOpen,
  onClose,
  user,
  onOpenWallets,
}) => {
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdFeedback, setPwdFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  if (!isOpen || !user) return null;

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdFeedback(null);

    if (newPassword.length < 6) {
      setPwdFeedback({ type: 'error', text: 'New password must be at least 6 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdFeedback({ type: 'error', text: 'New password confirmation does not match.' });
      return;
    }

    setPwdBusy(true);
    try {
      const res = await authFetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Unable to change password.');
      }
      if (typeof data.token === 'string' && data.token) {
        setAuthToken(data.token);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowChangePassword(false);
      setPwdFeedback({
        type: 'success',
        text: data.message || 'Password updated and other active sessions revoked.',
      });
    } catch (err: unknown) {
      setPwdFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to change password.',
      });
    } finally {
      setPwdBusy(false);
    }
  };

  const roleVariant =
    user.role === 'admin' ? 'secondary' : user.role === 'host' ? 'warning' : 'primary';

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      size="md"
      title="User Profile"
      subtitle="Account status and career statistics"
      headerIcon={<UserIcon className="w-4 h-4" />}
    >
      <DialogBody className="text-xs text-[#475569]">
        {/* User ID & Role Card */}
        <Card padding="sm" className="bg-[#F8FAFC]">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-[#eff6ff] border border-[#bfdbfe] text-[#172554] flex items-center justify-center font-display font-bold text-lg shrink-0">
              {user.displayName.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="font-display font-bold text-[#0F172A] text-sm truncate">
                {user.displayName}
              </h3>
              <p className="text-[#64748B] font-mono text-[11px] truncate">{user.email}</p>
              <div className="flex flex-wrap items-center gap-2 mt-1.5">
                <Badge variant={roleVariant} className="uppercase">
                  Role: {user.role}
                </Badge>
                <span className="text-[11px] font-mono text-[#64748B] truncate">
                  ID: {user.id}
                </span>
              </div>
            </div>
          </div>
        </Card>

        {/* Balance / Credits */}
        <Card padding="sm" className="bg-[#F0FDF4] border-[#BBF7D0]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-[#16A34A] text-white flex items-center justify-center shrink-0">
                <Wallet className="w-4 h-4" />
              </div>
              <div>
                <div className="text-[11px] font-medium text-[#166534]">Account Balance</div>
                <div className="text-lg font-bold font-mono tabular-nums text-[#0F172A]">
                  {user.balance.toFixed(2)} ETB
                </div>
              </div>
            </div>
            {onOpenWallets && (
              <Button
                variant="success"
                size="sm"
                onClick={() => {
                  onClose();
                  onOpenWallets();
                }}
              >
                Open Wallet
              </Button>
            )}
          </div>
        </Card>

        {/* Career Stats */}
        <div className="space-y-2">
          <h4 className="font-display font-bold text-[#0F172A] text-xs">Lifetime Statistics</h4>
          <div className="grid grid-cols-3 gap-2.5">
            <Card padding="sm" className="bg-[#F8FAFC] text-center">
              <Trophy className="w-4 h-4 text-[#14B8A6] mx-auto mb-1" />
              <div className="text-lg font-bold font-mono tabular-nums text-[#0F172A]">
                {user.stats?.bingosWon ?? 0}
              </div>
              <div className="text-[11px] text-[#64748B] font-medium">Bingos Won</div>
            </Card>

            <Card padding="sm" className="bg-[#F8FAFC] text-center">
              <Layers className="w-4 h-4 text-[#172554] mx-auto mb-1" />
              <div className="text-lg font-bold font-mono tabular-nums text-[#0F172A]">
                {user.stats?.gamesPlayed ?? 0}
              </div>
              <div className="text-[11px] text-[#64748B] font-medium">Games Played</div>
            </Card>

            <Card padding="sm" className="bg-[#F8FAFC] text-center">
              <Award className="w-4 h-4 text-[#7C3AED] mx-auto mb-1" />
              <div className="text-lg font-bold font-mono tabular-nums text-[#0F172A]">
                {user.stats?.cardsPlayed ?? 0}
              </div>
              <div className="text-[11px] text-[#64748B] font-medium">Cards Played</div>
            </Card>
          </div>
        </div>

        {/* Account Security: Change Password */}
        <Card padding="sm" className="bg-[#F8FAFC] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#172554]" />
              <span className="font-display font-bold text-[#0F172A] text-xs">
                Account Security
              </span>
            </div>
            <Button
              variant="outline"
              size="xs"
              onClick={() => {
                setShowChangePassword(!showChangePassword);
                setPwdFeedback(null);
              }}
            >
              {showChangePassword ? 'Cancel' : 'Change Password'}
            </Button>
          </div>

          {pwdFeedback && (
            <div
              role={pwdFeedback.type === 'error' ? 'alert' : 'status'}
              className={`p-2.5 rounded-lg border text-xs font-medium flex items-start gap-2 ${
                pwdFeedback.type === 'success'
                  ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                  : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
              }`}
            >
              {pwdFeedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
              )}
              <span>{pwdFeedback.text}</span>
            </div>
          )}

          {showChangePassword && (
            <form onSubmit={handlePasswordChange} className="space-y-3 pt-1">
              <Input
                type="password"
                required
                label="Current Password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
              <Input
                type="password"
                required
                minLength={6}
                label="New Password (min 6 chars)"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
              <Input
                type="password"
                required
                minLength={6}
                label="Confirm New Password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
              <Button
                type="submit"
                variant="primary"
                size="sm"
                fullWidth
                loading={pwdBusy}
                disabled={pwdBusy}
              >
                {pwdBusy ? 'Updating Password...' : 'Update Password'}
              </Button>
            </form>
          )}
        </Card>
      </DialogBody>
    </Dialog>
  );
};
