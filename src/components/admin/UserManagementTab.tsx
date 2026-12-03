import React, { useState, useMemo, useEffect } from 'react';
import {
  Users,
  UserPlus,
  Search,
  Shield,
  Edit2,
  Trash2,
  DollarSign,
  RotateCcw,
  RefreshCw,
  Trophy,
  Gamepad2,
  CheckCircle2,
  AlertCircle,
  CreditCard,
  UserCheck,
  KeyRound,
  Copy,
  Check,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { User } from '../../types/bingo';
import { authFetch } from '../../utils/apiClient';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogBody,
  DialogFooter,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui';

export type UserWithStats = User & {
  cardsCount?: number;
  registeredCardsCount?: number;
  blockedCardsCount?: number;
};

interface UserManagementTabProps {
  users: UserWithStats[];
  currentUser: User | null;
  onRefresh: () => void;
}

const PAGE_SIZE = 25;

export function UserManagementTab({
  users,
  currentUser,
  onRefresh,
}: UserManagementTabProps) {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'player' | 'host' | 'admin'>('all');
  const [sortBy, setSortBy] = useState<'name' | 'balance' | 'wins' | 'games'>('name');
  const [page, setPage] = useState(1);

  // Modals state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserWithStats | null>(null);
  const [balanceUser, setBalanceUser] = useState<UserWithStats | null>(null);
  const [deletingUser, setDeletingUser] = useState<UserWithStats | null>(null);
  const [resetStatsUser, setResetStatsUser] = useState<UserWithStats | null>(null);
  const [resetCodeModal, setResetCodeModal] = useState<{
    username: string;
    displayName: string;
    resetToken: string;
    expiresAt: number;
  } | null>(null);
  const [copiedResetCode, setCopiedResetCode] = useState(false);

  // Form states
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'player' | 'host' | 'admin'>('player');
  const [newBalance, setNewBalance] = useState('100.00');

  // Edit form states
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<'player' | 'host' | 'admin'>('player');

  // Balance adjust states
  const [adjustType, setAdjustType] = useState<'add' | 'deduct'>('add');
  const [adjustAmount, setAdjustAmount] = useState('25.00');
  const [adjustReason, setAdjustReason] = useState('');

  // Status & action loading
  const [actionLoading, setActionLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const showFeedback = (text: string, type: 'success' | 'error') => {
    setFeedback({ text, type });
    setTimeout(() => setFeedback(null), 4000);
  };

  const filteredUsers = useMemo(() => {
    return users
      .filter((u) => {
        const q = search.toLowerCase();
        const matchesSearch =
          u.displayName.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.id.toLowerCase().includes(q);

        if (!matchesSearch) return false;
        if (roleFilter !== 'all' && u.role !== roleFilter) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'name') return a.displayName.localeCompare(b.displayName);
        if (sortBy === 'balance') return (b.balance || 0) - (a.balance || 0);
        if (sortBy === 'wins') return (b.stats?.bingosWon || 0) - (a.stats?.bingosWon || 0);
        if (sortBy === 'games') return (b.stats?.gamesPlayed || 0) - (a.stats?.gamesPlayed || 0);
        return 0;
      });
  }, [users, search, roleFilter, sortBy]);

  useEffect(() => {
    setPage(1);
  }, [search, roleFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedUsers = filteredUsers.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  // Summary metrics
  const totalUsersCount = users.length;
  const playersCount = users.filter((u) => u.role === 'player').length;
  const staffCount = users.filter((u) => u.role === 'host' || u.role === 'admin').length;
  const totalBalance = users.reduce((sum, u) => sum + (u.balance || 0), 0);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUsername.trim() || !newDisplayName.trim()) {
      showFeedback('Username and Display Name are required.', 'error');
      return;
    }

    if (newPassword && newPassword.length < 6) {
      showFeedback(
        'Initial password must be at least 6 characters (or leave blank to generate one).',
        'error'
      );
      return;
    }

    setActionLoading(true);
    try {
      const res = await authFetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: newUsername.trim(),
          displayName: newDisplayName.trim(),
          email: newEmail.trim(),
          role: newRole,
          balance: parseFloat(newBalance) || 0,
          password: newPassword || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create user.');

      showFeedback(`User account "${data.user.displayName}" created successfully!`, 'success');
      setIsAddModalOpen(false);
      setNewUsername('');
      setNewDisplayName('');
      setNewEmail('');
      setNewPassword('');
      setNewBalance('100.00');
      onRefresh();
    } catch (err: any) {
      showFeedback(err.message || 'Error creating user account.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleOpenEdit = (user: UserWithStats) => {
    setEditingUser(user);
    setEditDisplayName(user.displayName);
    setEditEmail(user.email);
    setEditRole(user.role);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;

    setActionLoading(true);
    try {
      const res = await authFetch(`/api/admin/users/${editingUser.id}/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: editDisplayName.trim(),
          email: editEmail.trim(),
          role: editRole,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update user.');

      showFeedback(`User "${data.user.displayName}" updated successfully!`, 'success');
      setEditingUser(null);
      onRefresh();
    } catch (err: any) {
      showFeedback(err.message || 'Error updating user.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleAdjustBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!balanceUser) return;
    const amount = parseFloat(adjustAmount);
    if (isNaN(amount) || amount <= 0) {
      showFeedback('Please enter a valid amount greater than 0.', 'error');
      return;
    }

    setActionLoading(true);
    try {
      const res = await authFetch(`/api/admin/users/${balanceUser.id}/adjust-balance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount,
          type: adjustType,
          reason: adjustReason.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to adjust balance.');

      showFeedback(
        `${adjustType === 'add' ? 'Credited' : 'Deducted'} ${amount.toFixed(2)} ETB to ${balanceUser.displayName}! New balance: ${data.newBalance.toFixed(2)} ETB`,
        'success'
      );
      setBalanceUser(null);
      setAdjustReason('');
      onRefresh();
    } catch (err: any) {
      showFeedback(err.message || 'Error adjusting balance.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleConfirmResetStats = async () => {
    if (!resetStatsUser) return;
    setActionLoading(true);
    try {
      const res = await authFetch(`/api/admin/users/${resetStatsUser.id}/reset-stats`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to reset stats.');

      showFeedback(`Stats reset for ${resetStatsUser.displayName}.`, 'success');
      setResetStatsUser(null);
      onRefresh();
    } catch (err: any) {
      showFeedback(err.message || 'Error resetting stats.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleIssuePasswordReset = async (user: UserWithStats) => {
    if (actionLoading) return;
    setActionLoading(true);
    setCopiedResetCode(false);
    try {
      const res = await authFetch(
        `/api/admin/users/${encodeURIComponent(user.id)}/reset-password`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to issue password reset code.');
      setResetCodeModal({
        username: data.username || user.username,
        displayName: user.displayName,
        resetToken: data.resetToken,
        expiresAt: Number(data.expiresAt || Date.now() + 15 * 60 * 1000),
      });
      showFeedback(
        `One-time password reset code issued for @${user.username}. Existing sessions revoked.`,
        'success'
      );
    } catch (err: any) {
      showFeedback(err.message || 'Error issuing password reset.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!deletingUser) return;
    setActionLoading(true);
    try {
      const res = await authFetch(`/api/admin/users/${deletingUser.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete user.');

      showFeedback(`User account "${deletingUser.displayName}" permanently deleted.`, 'success');
      setDeletingUser(null);
      onRefresh();
    } catch (err: any) {
      showFeedback(err.message || 'Error deleting user.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const roleBadgeVariant = (role: User['role']) =>
    role === 'admin' ? 'secondary' : role === 'host' ? 'warning' : 'primary';

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`p-3.5 rounded-xl border flex items-center gap-2 text-xs font-medium ${
            feedback.type === 'success'
              ? 'bg-[#f0fdf4] border-[#bbf7d0] text-[#166534]'
              : 'bg-[#fef2f2] border-[#fecaca] text-[#991b1b]'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#15803d]" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 text-[#dc2626]" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card padding="sm" className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#ededed] text-[#171717] flex items-center justify-center shrink-0">
            <Users className="w-4 h-4" />
          </div>
          <div>
            <div className="text-[11px] font-display font-semibold text-[#737370]">Total Users</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#171717]">
              {totalUsersCount}
            </div>
          </div>
        </Card>

        <Card padding="sm" className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#faf6e8] border border-[#e5d8a7] text-[#8a6e0b] flex items-center justify-center shrink-0">
            <UserCheck className="w-4 h-4" />
          </div>
          <div>
            <div className="text-[11px] font-display font-semibold text-[#737370]">Players</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#171717]">
              {playersCount}
            </div>
          </div>
        </Card>

        <Card padding="sm" className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#fdf2f6] border border-[#f4c4d6] text-[#ba2961] flex items-center justify-center shrink-0">
            <Shield className="w-4 h-4" />
          </div>
          <div>
            <div className="text-[11px] font-display font-semibold text-[#737370]">
              Hosts &amp; Admins
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#171717]">
              {staffCount}
            </div>
          </div>
        </Card>

        <Card padding="sm" className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#f0fdf4] border border-[#bbf7d0] text-[#15803d] flex items-center justify-center shrink-0">
            <DollarSign className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-display font-semibold text-[#737370]">
              Total Balances
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#15803d] truncate">
              {totalBalance.toFixed(2)} ETB
            </div>
          </div>
        </Card>
      </div>

      {/* Action / Search Bar */}
      <Card padding="sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0 sm:min-w-[240px]">
            <Input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, username, email..."
              leftAddon={<Search className="w-4 h-4" />}
              containerClassName="w-full sm:flex-1 sm:min-w-[200px] sm:max-w-xs"
            />

            <div className="w-full sm:w-36">
              <Select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as any)}
                aria-label="Filter users by role"
              >
                <option value="all">All Roles ({users.length})</option>
                <option value="player">Players only</option>
                <option value="host">Hosts only</option>
                <option value="admin">Admins only</option>
              </Select>
            </div>

            <div className="w-full sm:w-40">
              <Select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                aria-label="Sort users"
              >
                <option value="name">Sort by Name</option>
                <option value="balance">Sort by Balance</option>
                <option value="wins">Sort by Bingos Won</option>
                <option value="games">Sort by Games</option>
              </Select>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={onRefresh}
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
            >
              Refresh
            </Button>
          </div>

          <Button
            variant="primary"
            size="sm"
            onClick={() => setIsAddModalOpen(true)}
            leftIcon={<UserPlus className="w-4 h-4" />}
          >
            Add New User
          </Button>
        </div>
      </Card>

      {/* Users Table & Mobile Layout */}
      <Card padding="none" className="overflow-hidden">
        <div className="hidden md:block">
          <Table className="border-0 rounded-none shadow-none">
            <TableHeader>
              <TableRow>
                <TableHead>User</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Wallet Balance</TableHead>
                <TableHead>Gameplay Stats</TableHead>
                <TableHead>Active Cards</TableHead>
                <TableHead align="right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagedUsers.length === 0 ? (
                <TableEmpty colSpan={6} title="No users found matching your criteria." />
              ) : (
                pagedUsers.map((u) => {
                  const isCurrentAdmin = u.id === currentUser?.id;
                  return (
                    <TableRow key={u.id}>
                      <TableCell>
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center font-display font-bold text-xs shrink-0 ${
                              u.role === 'admin'
                                ? 'bg-[#fdf2f6] text-[#ba2961] border border-[#f4c4d6]'
                                : u.role === 'host'
                                ? 'bg-[#fffbeb] text-[#b45309] border border-[#fde68a]'
                                : 'bg-[#faf6e8] text-[#8a6e0b] border border-[#e5d8a7]'
                            }`}
                          >
                            {u.displayName.charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <div className="font-display font-bold text-[#171717] flex items-center gap-1.5">
                              <span>{u.displayName}</span>
                              {isCurrentAdmin && <Badge variant="neutral">You</Badge>}
                            </div>
                            <div className="text-[11px] text-[#737370] font-mono">
                              @{u.username} · {u.email}
                            </div>
                          </div>
                        </div>
                      </TableCell>

                      <TableCell>
                        <Badge variant={roleBadgeVariant(u.role)} className="uppercase">
                          {u.role}
                        </Badge>
                      </TableCell>

                      <TableCell>
                        <div className="font-mono tabular-nums font-bold text-[#171717] flex items-center gap-1.5">
                          <span>{(u.balance || 0).toFixed(2)} ETB</span>
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => {
                              setBalanceUser(u);
                              setAdjustAmount('25.00');
                              setAdjustType('add');
                            }}
                            title="Adjust Balance"
                            aria-label={`Adjust balance for ${u.displayName}`}
                          >
                            <DollarSign className="w-3.5 h-3.5 text-[#8a6e0b]" />
                          </Button>
                        </div>
                      </TableCell>

                      <TableCell>
                        <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-[#525250]">
                          <span className="flex items-center gap-1" title="Games Played">
                            <Gamepad2 className="w-3.5 h-3.5 text-[#737370]" />
                            <span>{u.stats?.gamesPlayed || 0}</span>
                          </span>
                          <span
                            className="flex items-center gap-1 text-[#8a6e0b] font-bold"
                            title="Bingos Won"
                          >
                            <Trophy className="w-3.5 h-3.5" />
                            <span>{u.stats?.bingosWon || 0}</span>
                          </span>
                        </div>
                      </TableCell>

                      <TableCell className="font-mono tabular-nums text-[#525250]">
                        <span>{u.registeredCardsCount || 0} registered</span>
                        {Boolean(u.blockedCardsCount) && (
                          <span className="ml-1.5 text-[#dc2626] font-bold">
                            ({u.blockedCardsCount} blocked)
                          </span>
                        )}
                      </TableCell>

                      <TableCell align="right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => handleOpenEdit(u)}
                            title="Edit User"
                            aria-label={`Edit ${u.displayName}`}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </Button>

                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => handleIssuePasswordReset(u)}
                            disabled={actionLoading}
                            title="Issue One-Time Password Reset Code"
                            aria-label={`Reset password for ${u.displayName}`}
                          >
                            <KeyRound className="w-3.5 h-3.5 text-[#8a6e0b]" />
                          </Button>

                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => setResetStatsUser(u)}
                            title="Reset Gameplay Stats"
                            aria-label={`Reset stats for ${u.displayName}`}
                          >
                            <RotateCcw className="w-3.5 h-3.5 text-[#b45309]" />
                          </Button>

                          {!isCurrentAdmin && (
                            <Button
                              variant="ghost"
                              size="xs"
                              onClick={() => setDeletingUser(u)}
                              title="Delete User"
                              aria-label={`Delete ${u.displayName}`}
                            >
                              <Trash2 className="w-3.5 h-3.5 text-[#dc2626]" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-[#e5e5e3]">
          {pagedUsers.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#737370]">
              No users found matching your criteria.
            </div>
          ) : (
            pagedUsers.map((u) => {
              const isCurrentAdmin = u.id === currentUser?.id;
              return (
                <div key={u.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-display font-bold text-[#171717] flex items-center gap-1.5">
                        <span className="truncate">{u.displayName}</span>
                        {isCurrentAdmin && <Badge variant="neutral">You</Badge>}
                      </div>
                      <div className="font-mono text-[11px] text-[#737370] truncate">
                        @{u.username} · {u.email}
                      </div>
                    </div>
                    <Badge variant={roleBadgeVariant(u.role)} className="uppercase">
                      {u.role}
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#525250]">
                    <span>
                      {u.stats?.gamesPlayed || 0} games · {u.stats?.bingosWon || 0} wins ·{' '}
                      {u.registeredCardsCount || 0} cards
                    </span>
                    <strong className="text-[#171717]">{(u.balance || 0).toFixed(2)} ETB</strong>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => {
                        setBalanceUser(u);
                        setAdjustAmount('25.00');
                        setAdjustType('add');
                      }}
                    >
                      Balance
                    </Button>
                    <Button variant="outline" size="xs" onClick={() => handleOpenEdit(u)}>
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      size="xs"
                      disabled={actionLoading}
                      onClick={() => handleIssuePasswordReset(u)}
                    >
                      Reset Code
                    </Button>
                    <Button variant="outline" size="xs" onClick={() => setResetStatsUser(u)}>
                      Reset Stats
                    </Button>
                    {!isCurrentAdmin && (
                      <Button variant="danger" size="xs" onClick={() => setDeletingUser(u)}>
                        Delete
                      </Button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {totalPages > 1 && (
          <div className="px-4 py-3 border-t border-[#e5e5e3] bg-[#fafafa] flex items-center justify-between gap-2 text-xs">
            <span className="text-[#737370] font-mono tabular-nums">
              Page {safePage} of {totalPages} · {filteredUsers.length} users
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="xs"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                leftIcon={<ChevronLeft className="w-3.5 h-3.5" />}
              >
                Prev
              </Button>
              <Button
                variant="outline"
                size="xs"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                rightIcon={<ChevronRight className="w-3.5 h-3.5" />}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* MODAL 1: ADD USER MODAL */}
      <Dialog
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        size="md"
        title="Add New User Account"
        headerIcon={<UserPlus className="w-4 h-4" />}
      >
        <form onSubmit={handleCreateUser}>
          <DialogBody>
            <Input
              type="text"
              required
              tabular
              label="Username"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value.toLowerCase().replace(/\s+/g, '_'))}
              placeholder="e.g. bingo_star"
            />
            <Input
              type="text"
              required
              label="Display Name"
              value={newDisplayName}
              onChange={(e) => setNewDisplayName(e.target.value)}
              placeholder="e.g. Bingo Star"
            />
            <Input
              type="email"
              label="Email Address"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="e.g. star@bingo.app"
            />
            <Input
              type="password"
              minLength={6}
              maxLength={128}
              label="Initial Password (optional, min 6 chars)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Leave blank to set via reset code later"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label="Role"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as any)}
              >
                <option value="player">Player</option>
                <option value="host">Host</option>
                <option value="admin">Administrator</option>
              </Select>
              <Input
                type="number"
                step="any"
                min="0"
                tabular
                label="Initial Balance (ETB)"
                value={newBalance}
                onChange={(e) => setNewBalance(e.target.value)}
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setIsAddModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={actionLoading}
              disabled={actionLoading}
              leftIcon={<UserPlus className="w-3.5 h-3.5" />}
            >
              {actionLoading ? 'Creating...' : 'Create Account'}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* MODAL 2: EDIT USER MODAL */}
      <Dialog
        isOpen={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        size="md"
        title={editingUser ? `Edit User: ${editingUser.displayName}` : 'Edit User'}
        headerIcon={<Edit2 className="w-4 h-4" />}
      >
        <form onSubmit={handleSaveEdit}>
          <DialogBody>
            <Input
              type="text"
              required
              label="Display Name"
              value={editDisplayName}
              onChange={(e) => setEditDisplayName(e.target.value)}
            />
            <Input
              type="email"
              label="Email Address"
              value={editEmail}
              onChange={(e) => setEditEmail(e.target.value)}
            />
            <Select
              label="Role"
              hint="To update wallet funds with an audit ledger entry, use the Adjust Balance action in the table."
              value={editRole}
              onChange={(e) => setEditRole(e.target.value as any)}
            >
              <option value="player">Player</option>
              <option value="host">Host</option>
              <option value="admin">Administrator</option>
            </Select>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setEditingUser(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={actionLoading}
              disabled={actionLoading}
            >
              {actionLoading ? 'Saving...' : 'Save Changes'}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* MODAL 3: ADJUST BALANCE MODAL */}
      <Dialog
        isOpen={Boolean(balanceUser)}
        onClose={() => setBalanceUser(null)}
        size="sm"
        title={balanceUser ? `Adjust Balance: ${balanceUser.displayName}` : 'Adjust Balance'}
        headerIcon={<CreditCard className="w-4 h-4" />}
      >
        {balanceUser && (
          <form onSubmit={handleAdjustBalance}>
            <DialogBody className="text-xs">
              <Card padding="sm" className="bg-[#fafafa] flex items-center justify-between">
                <span className="text-[#737370] font-medium">Current Balance:</span>
                <span className="font-mono tabular-nums font-bold text-sm text-[#171717]">
                  {(balanceUser.balance || 0).toFixed(2)} ETB
                </span>
              </Card>

              <div className="space-y-1.5">
                <span className="block font-display text-xs font-semibold text-[#171717]">
                  Adjustment Type
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant={adjustType === 'add' ? 'success' : 'outline'}
                    size="sm"
                    onClick={() => setAdjustType('add')}
                  >
                    + Add / Credit
                  </Button>
                  <Button
                    variant={adjustType === 'deduct' ? 'danger' : 'outline'}
                    size="sm"
                    onClick={() => setAdjustType('deduct')}
                  >
                    - Deduct / Debit
                  </Button>
                </div>
              </div>

              <Input
                type="number"
                step="any"
                min="0.01"
                required
                tabular
                label="Amount (ETB)"
                value={adjustAmount}
                onChange={(e) => setAdjustAmount(e.target.value)}
              />

              <Input
                type="text"
                label="Reason / Note"
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="e.g. Tournament bonus, manual payout..."
              />
            </DialogBody>
            <DialogFooter>
              <Button variant="outline" size="sm" onClick={() => setBalanceUser(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant={adjustType === 'add' ? 'success' : 'danger'}
                size="sm"
                loading={actionLoading}
                disabled={actionLoading}
              >
                {actionLoading
                  ? 'Updating...'
                  : adjustType === 'add'
                  ? 'Credit Funds'
                  : 'Deduct Funds'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </Dialog>

      {/* MODAL 4: DELETE CONFIRMATION MODAL */}
      <Dialog
        isOpen={Boolean(deletingUser)}
        onClose={() => setDeletingUser(null)}
        size="sm"
        title="Delete User Account"
        headerIcon={<Trash2 className="w-4 h-4 text-[#dc2626]" />}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setDeletingUser(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={actionLoading}
              disabled={actionLoading}
              onClick={handleDeleteUser}
            >
              {actionLoading ? 'Deleting...' : 'Confirm Delete'}
            </Button>
          </>
        }
      >
        {deletingUser && (
          <DialogBody className="text-xs">
            <p className="text-[#525250]">
              Are you sure you want to permanently delete{' '}
              <strong className="text-[#171717]">{deletingUser.displayName}</strong> (@
              {deletingUser.username})?
            </p>
            <div className="p-3 bg-[#fef2f2] border border-[#fecaca] rounded-xl text-[#991b1b] text-xs leading-relaxed">
              This action cannot be undone. All user data, account credentials, and active sessions will be terminated immediately.
            </div>
          </DialogBody>
        )}
      </Dialog>

      {/* MODAL 5: RESET GAMEPLAY STATS CONFIRMATION */}
      <Dialog
        isOpen={Boolean(resetStatsUser)}
        onClose={() => setResetStatsUser(null)}
        size="sm"
        title="Reset Gameplay Stats"
        headerIcon={<RotateCcw className="w-4 h-4 text-[#b45309]" />}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setResetStatsUser(null)}>
              Cancel
            </Button>
            <Button
              variant="warning"
              size="sm"
              loading={actionLoading}
              disabled={actionLoading}
              onClick={handleConfirmResetStats}
            >
              {actionLoading ? 'Resetting...' : 'Confirm Reset'}
            </Button>
          </>
        }
      >
        {resetStatsUser && (
          <DialogBody className="text-xs">
            <p className="text-[#525250] leading-relaxed">
              Reset tournament gameplay statistics (games played, wins, cards played) for{' '}
              <strong className="text-[#171717]">{resetStatsUser.displayName}</strong>? Wallet balance and ledger history remain untouched.
            </p>
          </DialogBody>
        )}
      </Dialog>

      {/* MODAL 6: ONE-TIME PASSWORD RESET CODE */}
      <Dialog
        isOpen={Boolean(resetCodeModal)}
        onClose={() => setResetCodeModal(null)}
        size="md"
        title="One-Time Password Reset Code"
        headerIcon={<KeyRound className="w-4 h-4" />}
        footer={
          <Button variant="primary" size="sm" onClick={() => setResetCodeModal(null)}>
            Done
          </Button>
        }
      >
        {resetCodeModal && (
          <DialogBody className="text-xs">
            <p className="text-[#525250] leading-relaxed">
              Share this single-use reset code securely with{' '}
              <strong className="text-[#171717]">{resetCodeModal.displayName}</strong> (@
              {resetCodeModal.username}). All existing login sessions for this user have been revoked.
            </p>

            <Card padding="sm" className="bg-[#fafafa] space-y-2">
              <div className="text-[11px] font-display font-semibold text-[#737370]">
                Reset Code
              </div>
              <div className="flex items-center justify-between gap-2">
                <code className="font-mono text-sm font-bold text-[#8a6e0b] break-all select-all">
                  {resetCodeModal.resetToken}
                </code>
                <Button
                  variant={copiedResetCode ? 'success' : 'outline'}
                  size="xs"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(resetCodeModal.resetToken);
                      setCopiedResetCode(true);
                      setTimeout(() => setCopiedResetCode(false), 2000);
                    } catch {}
                  }}
                  leftIcon={
                    copiedResetCode ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )
                  }
                >
                  {copiedResetCode ? 'Copied' : 'Copy'}
                </Button>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-[#737370]">
                Expires: {new Date(resetCodeModal.expiresAt).toLocaleString()}
              </div>
            </Card>
          </DialogBody>
        )}
      </Dialog>
    </div>
  );
}
