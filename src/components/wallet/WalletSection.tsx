import React, { useState, useEffect, useCallback } from 'react';
import {
  ArrowLeft,
  Wallet as WalletIcon,
  ArrowDownLeft,
  ArrowUpRight,
  History,
  Trophy,
  RotateCcw,
  SlidersHorizontal,
  Undo2,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Search,
  Loader2,
} from 'lucide-react';
import { DepositPanel } from './DepositPanel';
import { WithdrawPanel } from './WithdrawPanel';
import type { User } from '../../types/bingo';
import type {
  Wallet,
  WalletSummary,
  WalletLedgerEntry,
  WalletTransactionType,
  WalletTransactionStatus,
  WithdrawalRequest,
} from '../../types/wallet';
import { authFetch } from '../../utils/apiClient';
import {
  Badge,
  Button,
  Card,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui';
import type { BadgeRole } from '../../design-system/tokens';

interface WalletSectionProps {
  user: User | null;
  wallet: Wallet | null;
  onBackToGame: () => void;
  onWalletUpdated?: (wallet: Wallet) => void;
}

type WalletActionView = 'history' | 'deposit' | 'withdraw';

const TX_VISUALS: Record<
  WalletTransactionType,
  {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    variant: BadgeRole;
  }
> = {
  DEPOSIT: { label: 'Deposit', icon: ArrowDownLeft, variant: 'success' },
  BINGO_PRIZE: { label: 'Bingo Prize', icon: Trophy, variant: 'primary' },
  REFUND: { label: 'Refund', icon: RotateCcw, variant: 'neutral' },
  WITHDRAWAL_RELEASE: { label: 'Withdrawal Release', icon: Undo2, variant: 'primary' },
  WITHDRAWAL: { label: 'Withdrawal', icon: ArrowUpRight, variant: 'secondary' },
  ADMIN_ADJUSTMENT: { label: 'Adjustment', icon: SlidersHorizontal, variant: 'neutral' },
  OPENING_BALANCE: { label: 'Opening Balance', icon: WalletIcon, variant: 'neutral' },
  ENTRY_FEE: { label: 'Entry Fee', icon: ArrowUpRight, variant: 'warning' },
};

const STATUS_STYLES: Record<
  WalletTransactionStatus,
  { label: string; variant: BadgeRole }
> = {
  COMPLETED: { label: 'Completed', variant: 'success' },
  PENDING: { label: 'Pending', variant: 'warning' },
  FAILED: { label: 'Failed', variant: 'danger' },
  REVERSED: { label: 'Reversed', variant: 'neutral' },
};

function formatETB(value: number): string {
  return `${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ETB`;
}

export const WalletSection: React.FC<WalletSectionProps> = ({
  user,
  wallet: propWallet,
  onBackToGame,
  onWalletUpdated,
}) => {
  const [actionView, setActionView] = useState<WalletActionView>('history');
  const [wallet, setWallet] = useState<Wallet | null>(propWallet);
  const [summary, setSummary] = useState<WalletSummary | null>(null);
  const [transactions, setTransactions] = useState<WalletLedgerEntry[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);

  // Filters
  const [typeFilter, setTypeFilter] = useState<WalletTransactionType | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<WalletTransactionStatus | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // UI states
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [loadingTransactions, setLoadingTransactions] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (propWallet) {
      setWallet(propWallet);
    }
  }, [propWallet]);

  useEffect(() => {
    if (propWallet?.updatedAt) {
      loadOverviewAndWithdrawals(false);
      loadTransactions();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propWallet?.updatedAt]);

  const showSuccess = useCallback((msg: string) => {
    setErrorMessage(null);
    setSuccessMessage(msg);
  }, []);

  const showError = useCallback((msg: string) => {
    setSuccessMessage(null);
    setErrorMessage(msg);
  }, []);

  const loadOverviewAndWithdrawals = useCallback(
    async (notifySuccess = false) => {
      if (!user?.id) return;
      setLoadingOverview(true);
      setErrorMessage(null);

      try {
        const [walletRes, wdRes] = await Promise.all([
          authFetch('/api/wallet'),
          authFetch('/api/wallet/withdrawals'),
        ]);

        if (!walletRes.ok) {
          const errData = await walletRes.json().catch(() => ({}));
          throw new Error(errData.error || 'Unable to load wallet overview from server.');
        }

        const walletData = await walletRes.json();
        if (walletData.wallet) {
          setWallet(walletData.wallet);
          onWalletUpdated?.(walletData.wallet);
        }
        if (walletData.summary) {
          setSummary(walletData.summary);
        }

        if (wdRes.ok) {
          const wdData = await wdRes.json();
          setWithdrawals(wdData.withdrawals || []);
        }

        if (notifySuccess) {
          showSuccess('Wallet balance and ledger totals refreshed from server.');
        }
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Failed to load wallet information.');
      } finally {
        setLoadingOverview(false);
      }
    },
    [user?.id, onWalletUpdated, showSuccess, showError]
  );

  const loadTransactions = useCallback(async () => {
    if (!user?.id) return;
    setLoadingTransactions(true);

    try {
      const params = new URLSearchParams();
      params.set('type', typeFilter);
      params.set('status', statusFilter);
      if (searchQuery.trim()) {
        params.set('search', searchQuery.trim());
      }
      params.set('limit', '150');

      const res = await authFetch(`/api/wallet/transactions?${params.toString()}`);

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Unable to retrieve transaction history.');
      }

      const data = await res.json();
      setTransactions(data.transactions || []);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to load transaction history.');
    } finally {
      setLoadingTransactions(false);
    }
  }, [user?.id, typeFilter, statusFilter, searchQuery, showError]);

  useEffect(() => {
    loadOverviewAndWithdrawals(false);
  }, [loadOverviewAndWithdrawals]);

  useEffect(() => {
    loadTransactions();
  }, [loadTransactions]);

  const handleRefreshAll = async () => {
    await Promise.all([loadOverviewAndWithdrawals(true), loadTransactions()]);
  };

  const handleCancelPendingWithdrawal = async (withdrawalId: string) => {
    if (!user?.id) return;
    setActionBusy(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    const idempotencyKey = `wallet-cancel-${withdrawalId}-${Date.now()}`;
    try {
      const res = await authFetch(`/api/wallet/withdrawals/${withdrawalId}/cancel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({ reason: 'Cancelled by player from Wallet' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to cancel pending withdrawal.');
      }
      if (data.wallet) {
        setWallet(data.wallet);
        onWalletUpdated?.(data.wallet);
      }
      showSuccess('Pending withdrawal cancelled and reserved funds released back to available balance.');
      await Promise.all([loadOverviewAndWithdrawals(false), loadTransactions()]);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to cancel withdrawal.');
    } finally {
      setActionBusy(false);
    }
  };

  if (!user) {
    return (
      <Card padding="lg" className="text-center space-y-3">
        <WalletIcon className="w-10 h-10 text-[#64748B] mx-auto" />
        <h2 className="font-display text-base font-bold text-[#0F172A]">
          Sign in to view your Wallet
        </h2>
        <p className="text-xs text-[#64748B] max-w-md mx-auto">
          Player wallet balances and permanent transaction records are strictly protected per authenticated account.
        </p>
        <div className="flex justify-center">
          <Button
            variant="primary"
            size="md"
            onClick={onBackToGame}
            leftIcon={<ArrowLeft className="w-4 h-4" />}
          >
            Back to Bingo Game
          </Button>
        </div>
      </Card>
    );
  }

  const availableBalance = summary?.availableBalance ?? wallet?.availableBalance ?? 0;
  const reservedBalance = summary?.reservedBalance ?? wallet?.reservedBalance ?? 0;
  const totalDeposited = summary?.totalDeposited ?? 0;
  const totalWithdrawn = summary?.totalWithdrawn ?? 0;
  const totalBingoPrizes = summary?.totalBingoPrizes ?? 0;
  const pendingWithdrawals = withdrawals.filter((w) =>
    ['PENDING', 'UNDER_REVIEW', 'APPROVED', 'PROCESSING_PAYMENT'].includes(w.status)
  );
  const hasActiveFilters = typeFilter !== 'ALL' || statusFilter !== 'ALL' || searchQuery.trim() !== '';

  return (
    <section className="space-y-4" aria-label="Player Wallet">
      {/* Top Context Bar */}
      <Card padding="sm" className="px-4 py-3 sm:px-5 sm:py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Button
            variant="neutral"
            size="sm"
            onClick={onBackToGame}
            leftIcon={<ArrowLeft className="w-4 h-4" />}
          >
            Back to Game
          </Button>

          <div className="min-w-0">
            <h2 className="font-display text-base sm:text-lg font-bold text-[#0F172A] tracking-tight truncate">
              Player Wallet
            </h2>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#64748B] font-medium">
              <span className="truncate">{user.displayName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">ETB</span>
              {wallet?.id && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">ID {wallet.id.slice(0, 12)}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <Button
          variant="primary"
          size="sm"
          loading={loadingOverview || loadingTransactions}
          onClick={handleRefreshAll}
          leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
        >
          Refresh Wallet
        </Button>
      </Card>

      {/* Feedback Alerts */}
      {errorMessage && (
        <div
          role="alert"
          className="bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] rounded-xl px-4 py-3 flex items-start justify-between gap-3 text-xs font-medium"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-[#991B1B] hover:underline font-semibold text-xs shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="bg-[#F0FDF4] border border-[#BBF7D0] text-[#166534] rounded-xl px-4 py-3 flex items-start justify-between gap-3 text-xs font-medium"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
            <span>{successMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMessage(null)}
            className="text-[#166534] hover:underline font-semibold text-xs shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 1. Wallet Overview (5 KPI Metrics from Backend) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {loadingOverview && !wallet ? (
          Array.from({ length: 5 }).map((_, idx) => (
            <Card key={idx} padding="sm" className="space-y-2">
              <div className="h-3 w-24 bg-[#F1F5F9] rounded" />
              <div className="h-6 w-32 bg-[#F1F5F9] rounded" />
              <div className="h-2.5 w-20 bg-[#F8FAFC] rounded" />
            </Card>
          ))
        ) : (
          <>
            <Card padding="sm" className="border-[#BBF7D0] flex flex-col justify-between">
              <div className="font-display text-xs font-semibold text-[#16A34A]">
                Available Balance
              </div>
              <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-[#0F172A] mt-1">
                {formatETB(availableBalance)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">Ready for play or payout</div>
            </Card>

            <Card padding="sm" className="border-[#FDE68A] flex flex-col justify-between">
              <div className="font-display text-xs font-semibold text-[#D97706]">
                Reserved Balance
              </div>
              <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-[#0F172A] mt-1">
                {formatETB(reservedBalance)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">
                {pendingWithdrawals.length > 0
                  ? `${pendingWithdrawals.length} pending hold(s)`
                  : 'No active holds'}
              </div>
            </Card>

            <Card padding="sm" className="flex flex-col justify-between">
              <div className="font-display text-xs font-semibold text-[#475569]">
                Total Deposited
              </div>
              <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-[#16A34A] mt-1">
                {formatETB(totalDeposited)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">Verified deposits</div>
            </Card>

            <Card padding="sm" className="flex flex-col justify-between">
              <div className="font-display text-xs font-semibold text-[#475569]">
                Total Withdrawn
              </div>
              <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-[#7C3AED] mt-1">
                {formatETB(totalWithdrawn)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">Completed payouts</div>
            </Card>

            <Card padding="sm" className="border-[#99f6e4] flex flex-col justify-between sm:col-span-2 lg:col-span-1">
              <div className="font-display text-xs font-semibold text-[#0f766e]">
                Bingo Prizes Received
              </div>
              <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-[#172554] mt-1">
                {formatETB(totalBingoPrizes)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">Official win payouts</div>
            </Card>
          </>
        )}
      </div>

      {/* 2. Three Main Wallet Actions */}
      <div className="bg-[#F1F5F9] border border-[#CBD5E1] rounded-xl p-1 grid grid-cols-3 gap-1">
        <button
          type="button"
          onClick={() => setActionView('deposit')}
          className={`min-w-0 min-h-[44px] px-2 sm:px-3 py-2 rounded-lg text-xs sm:text-sm font-display font-semibold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors cursor-pointer whitespace-nowrap ${
            actionView === 'deposit'
              ? 'bg-[#16A34A] text-white shadow-[var(--shadow-xs)]'
              : 'text-[#475569] hover:text-[#0F172A] hover:bg-white/70'
          }`}
        >
          <ArrowDownLeft className="w-4 h-4 shrink-0" />
          <span className="truncate">Deposit</span>
        </button>

        <button
          type="button"
          onClick={() => setActionView('withdraw')}
          className={`min-w-0 min-h-[44px] px-2 sm:px-3 py-2 rounded-lg text-xs sm:text-sm font-display font-semibold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors cursor-pointer whitespace-nowrap ${
            actionView === 'withdraw'
              ? 'bg-[#7C3AED] text-white shadow-[var(--shadow-xs)]'
              : 'text-[#475569] hover:text-[#0F172A] hover:bg-white/70'
          }`}
        >
          <ArrowUpRight className="w-4 h-4 shrink-0" />
          <span className="truncate">Withdraw</span>
        </button>

        <button
          type="button"
          onClick={() => setActionView('history')}
          className={`min-w-0 min-h-[44px] px-2 sm:px-3 py-2 rounded-lg text-xs sm:text-sm font-display font-semibold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors cursor-pointer whitespace-nowrap ${
            actionView === 'history'
              ? 'bg-[#172554] text-white shadow-[var(--shadow-xs)]'
              : 'text-[#475569] hover:text-[#0F172A] hover:bg-white/70'
          }`}
        >
          <History className="w-4 h-4 shrink-0" />
          <span className="truncate">Transaction History</span>
        </button>
      </div>

      {/* Action Content Viewport */}
      {actionView === 'deposit' && (
        <DepositPanel
          userId={user.id}
          onNotifySuccess={showSuccess}
          onNotifyError={showError}
          onWalletCredited={(updatedWallet) => {
            setWallet(updatedWallet);
            onWalletUpdated?.(updatedWallet);
            loadOverviewAndWithdrawals(false);
            loadTransactions();
          }}
        />
      )}

      {actionView === 'withdraw' && (
        <WithdrawPanel
          userId={user.id}
          availableBalance={availableBalance}
          reservedBalance={reservedBalance}
          withdrawals={withdrawals}
          loadingWithdrawals={loadingOverview}
          onNotifySuccess={showSuccess}
          onNotifyError={showError}
          onWalletUpdated={(updatedWallet) => {
            setWallet(updatedWallet);
            onWalletUpdated?.(updatedWallet);
            loadOverviewAndWithdrawals(false);
            loadTransactions();
          }}
          onCancelPendingWithdrawal={handleCancelPendingWithdrawal}
          actionBusy={actionBusy}
        />
      )}

      {actionView === 'history' && (
        <Card padding="none" className="overflow-hidden">
          {/* Filter Controls */}
          <div className="p-4 sm:p-5 border-b border-[#E2E8F0] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm sm:text-base font-bold text-[#0F172A]">
                  Transaction History
                </h3>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Permanent audit trail of every credit, debit, prize, refund, and balance adjustment.
                </p>
              </div>
              {hasActiveFilters && (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setTypeFilter('ALL');
                    setStatusFilter('ALL');
                    setSearchQuery('');
                  }}
                >
                  Clear Filters
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <Input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search reference or description..."
                aria-label="Search transactions"
                leftAddon={<Search className="w-3.5 h-3.5" />}
              />

              <Select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as WalletTransactionType | 'ALL')}
                aria-label="Filter by transaction type"
              >
                <option value="ALL">All Transaction Types</option>
                <option value="DEPOSIT">Deposit</option>
                <option value="WITHDRAWAL">Withdrawal</option>
                <option value="WITHDRAWAL_RELEASE">Withdrawal Release</option>
                <option value="BINGO_PRIZE">Bingo Prize</option>
                <option value="REFUND">Refund</option>
                <option value="ADMIN_ADJUSTMENT">Adjustment</option>
                <option value="ENTRY_FEE">Entry Fee</option>
                <option value="OPENING_BALANCE">Opening Balance</option>
              </Select>

              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as WalletTransactionStatus | 'ALL')}
                aria-label="Filter by transaction status"
              >
                <option value="ALL">All Statuses</option>
                <option value="COMPLETED">Completed</option>
                <option value="PENDING">Pending</option>
                <option value="FAILED">Failed</option>
                <option value="REVERSED">Reversed</option>
              </Select>
            </div>
          </div>

          {/* Loading / Empty / Populated Transaction Views */}
          {loadingTransactions ? (
            <div className="p-8 flex items-center justify-center gap-2 text-xs text-[#475569]">
              <Loader2 className="w-4 h-4 animate-spin text-[#172554]" />
              <span>Loading transaction history...</span>
            </div>
          ) : transactions.length === 0 ? (
            <div className="p-8 sm:p-10 text-center space-y-2.5">
              <History className="w-8 h-8 text-[#64748B] mx-auto" />
              <div className="font-display text-sm font-bold text-[#0F172A]">
                No transactions found
              </div>
              <p className="text-xs text-[#64748B] max-w-md mx-auto">
                {hasActiveFilters
                  ? 'No wallet transactions match the selected type, status, or search filter.'
                  : 'Your wallet ledger does not have any recorded transactions yet.'}
              </p>
              {hasActiveFilters && (
                <div className="pt-1 flex justify-center">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      setTypeFilter('ALL');
                      setStatusFilter('ALL');
                      setSearchQuery('');
                    }}
                  >
                    Reset Filters
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Desktop Table View */}
              <div className="hidden md:block">
                <TableContainer className="border-0 rounded-none shadow-none">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Reference</TableHead>
                        <TableHead>Description</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead align="right">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {transactions.map((tx) => {
                        const visual = TX_VISUALS[tx.type];
                        const TypeIcon = visual.icon;
                        const statusStyle = STATUS_STYLES[tx.status] || STATUS_STYLES.COMPLETED;
                        const isCredit = tx.newBalance > tx.previousBalance;
                        const isDebit =
                          tx.newBalance < tx.previousBalance ||
                          tx.newReservedBalance < tx.previousReservedBalance;

                        return (
                          <TableRow key={tx.id}>
                            <TableCell tabular className="whitespace-nowrap text-[#475569] text-[11px]">
                              {new Date(tx.createdAt).toLocaleString()}
                            </TableCell>
                            <TableCell className="whitespace-nowrap">
                              <Badge
                                variant={visual.variant}
                                size="sm"
                                icon={<TypeIcon className="w-3 h-3" />}
                              >
                                {visual.label}
                              </Badge>
                            </TableCell>
                            <TableCell className="font-mono text-[11px] text-[#475569]">
                              <div className="font-semibold text-[#0F172A]">{tx.referenceId}</div>
                              <div className="text-[#64748B] text-[10px]">
                                {tx.referenceType}
                                {tx.externalReference ? ` · Ext: ${tx.externalReference}` : ''}
                              </div>
                              {tx.metadata && (
                                <div className="text-[10px] text-[#7C3AED] font-semibold mt-0.5">
                                  Game {tx.metadata.gameCode} · Card #{tx.metadata.cardId}
                                </div>
                              )}
                            </TableCell>
                            <TableCell className="max-w-xs text-xs">
                              <div className="text-[#0F172A]">{tx.description}</div>
                              <div className="text-[10px] font-mono tabular-nums text-[#64748B] mt-0.5">
                                Avail {tx.previousBalance.toFixed(2)} → {tx.newBalance.toFixed(2)} ETB
                                {tx.previousReservedBalance !== tx.newReservedBalance && (
                                  <>
                                    {' '}
                                    · Res {tx.previousReservedBalance.toFixed(2)} →{' '}
                                    {tx.newReservedBalance.toFixed(2)} ETB
                                  </>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="whitespace-nowrap">
                              <Badge variant={statusStyle.variant} size="sm">
                                {statusStyle.label}
                              </Badge>
                            </TableCell>
                            <TableCell
                              align="right"
                              tabular
                              className={`font-bold whitespace-nowrap ${
                                isCredit
                                  ? 'text-[#16A34A]'
                                  : isDebit
                                  ? 'text-[#DC2626]'
                                  : 'text-[#0F172A]'
                              }`}
                            >
                              {isCredit ? '+' : isDebit ? '-' : ''}
                              {formatETB(tx.amount)}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableContainer>
              </div>

              {/* Mobile Card List View */}
              <div className="md:hidden divide-y divide-[#E2E8F0]">
                {transactions.map((tx) => {
                  const visual = TX_VISUALS[tx.type];
                  const TypeIcon = visual.icon;
                  const statusStyle = STATUS_STYLES[tx.status] || STATUS_STYLES.COMPLETED;
                  const isCredit = tx.newBalance > tx.previousBalance;
                  const isDebit =
                    tx.newBalance < tx.previousBalance ||
                    tx.newReservedBalance < tx.previousReservedBalance;

                  return (
                    <div key={tx.id} className="p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <Badge
                          variant={visual.variant}
                          size="sm"
                          icon={<TypeIcon className="w-3 h-3" />}
                        >
                          {visual.label}
                        </Badge>

                        <span
                          className={`font-mono font-bold tabular-nums text-sm ${
                            isCredit
                              ? 'text-[#16A34A]'
                              : isDebit
                              ? 'text-[#DC2626]'
                              : 'text-[#0F172A]'
                          }`}
                        >
                          {isCredit ? '+' : isDebit ? '-' : ''}
                          {formatETB(tx.amount)}
                        </span>
                      </div>

                      <p className="text-[#0F172A] font-medium leading-snug">{tx.description}</p>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
                        <div className="font-mono truncate max-w-full">
                          Ref: {tx.referenceType} · {tx.referenceId}
                        </div>
                        <Badge variant={statusStyle.variant} size="sm">
                          {statusStyle.label}
                        </Badge>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-[#64748B]">
                        <span>
                          Avail {tx.previousBalance.toFixed(2)} → {tx.newBalance.toFixed(2)} ETB
                        </span>
                        <span>{new Date(tx.createdAt).toLocaleString()}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </Card>
      )}
    </section>
  );
};
