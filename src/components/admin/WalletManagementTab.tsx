import React, { useState, useEffect, useCallback } from 'react';
import {
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  ShieldAlert,
  X,
  BarChart3,
  ArrowDownLeft,
  ArrowUpRight,
  Users,
  FileText,
  Settings,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Bell,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogBody,
  DialogFooter,
  Input,
  Textarea,
} from '../ui';
import type { User } from '../../types/bingo';
import type {
  DepositProvider,
  FinancialOverviewMetrics,
  FinancialReportPeriod,
  FinancialReportResponse,
  FraudMonitoringSummary,
  PaymentSettingsConfig,
  ReceivingAccount,
  ReconciliationReport,
  WalletTransactionStatus,
  WalletTransactionType,
} from '../../types/wallet';
import type {
  AdminDepositRecord,
  AdminLedgerRecord,
  AdminWalletRecord,
  AdminWithdrawalRecord,
  FinancialAuditEntry,
} from './wallet/shared';
import {
  FinancialOverviewSection,
  type OverviewDatePreset,
} from './wallet/FinancialOverviewSection';
import { DepositManagementSection } from './wallet/DepositManagementSection';
import { WithdrawalManagementSection } from './wallet/WithdrawalManagementSection';
import { PlayerWalletManagementSection } from './wallet/PlayerWalletManagementSection';
import { BalanceAdjustmentSection } from './wallet/BalanceAdjustmentSection';
import { TransactionHistorySection } from './wallet/TransactionHistorySection';
import { PaymentAccountSettingsSection } from './wallet/PaymentAccountSettingsSection';
import { FinancialReportsSection } from './wallet/FinancialReportsSection';
import { FinancialAuditLogsSection } from './wallet/FinancialAuditLogsSection';
import { FraudMonitoringSection } from './wallet/FraudMonitoringSection';
import { AdminNotificationsSection } from './wallet/AdminNotificationsSection';
import type { FinancialNotification } from '../../types/wallet';
import { authFetch, isTransientNetworkError } from '../../utils/apiClient';

export type WalletAdminSubTab =
  | 'overview'
  | 'alerts'
  | 'deposits'
  | 'withdrawals'
  | 'wallets'
  | 'adjust'
  | 'ledger'
  | 'settings'
  | 'reports'
  | 'fraud'
  | 'audit';

interface WalletManagementTabProps {
  currentUser: User | null;
  onRefreshParent: () => void;
  adminNotifications?: FinancialNotification[];
  adminUnreadCount?: number;
  adminNotificationsLoading?: boolean;
  onRefreshNotifications?: () => void;
  onMarkNotificationRead?: (id: string) => void;
  onMarkAllNotificationsRead?: () => void;
  requestedSubTab?: WalletAdminSubTab | null;
  onClearRequestedSubTab?: () => void;
}

function resolvePresetTimestamps(
  preset: OverviewDatePreset,
  customFrom: string,
  customTo: string
): { from?: number; to?: number } {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime();
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime();

  if (preset === 'today') {
    return { from: startOfToday, to: endOfToday };
  }
  if (preset === 'yesterday') {
    const dayMs = 24 * 60 * 60 * 1000;
    return { from: startOfToday - dayMs, to: startOfToday - 1 };
  }
  if (preset === '7d') {
    const dayMs = 24 * 60 * 60 * 1000;
    return { from: startOfToday - 6 * dayMs, to: endOfToday };
  }
  if (preset === '30d') {
    const dayMs = 24 * 60 * 60 * 1000;
    return { from: startOfToday - 29 * dayMs, to: endOfToday };
  }
  if (preset === 'custom') {
    const fromMs = customFrom ? new Date(`${customFrom}T00:00:00`).getTime() : undefined;
    const toMs = customTo ? new Date(`${customTo}T23:59:59.999`).getTime() : undefined;
    return {
      from: Number.isFinite(fromMs) ? fromMs : undefined,
      to: Number.isFinite(toMs) ? toMs : undefined,
    };
  }
  return {};
}

export function WalletManagementTab({
  currentUser,
  onRefreshParent,
  adminNotifications = [],
  adminUnreadCount = 0,
  adminNotificationsLoading = false,
  onRefreshNotifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  requestedSubTab = null,
  onClearRequestedSubTab,
}: WalletManagementTabProps) {
  const [subTab, setSubTab] = useState<WalletAdminSubTab>('overview');

  useEffect(() => {
    if (requestedSubTab) {
      setSubTab(requestedSubTab);
      onClearRequestedSubTab?.();
    }
  }, [requestedSubTab, onClearRequestedSubTab]);
  const [overview, setOverview] = useState<FinancialOverviewMetrics | null>(null);
  const [wallets, setWallets] = useState<AdminWalletRecord[]>([]);
  const [deposits, setDeposits] = useState<AdminDepositRecord[]>([]);
  const [verificationServiceConfigured, setVerificationServiceConfigured] = useState(false);
  const [withdrawals, setWithdrawals] = useState<AdminWithdrawalRecord[]>([]);
  const [transactions, setTransactions] = useState<AdminLedgerRecord[]>([]);
  const [receivingAccounts, setReceivingAccounts] = useState<ReceivingAccount[]>([]);
  const [paymentSettings, setPaymentSettings] = useState<PaymentSettingsConfig | null>(null);
  const [reportPeriod, setReportPeriod] = useState<FinancialReportPeriod>('daily');
  const [reportTxTypeFilter, setReportTxTypeFilter] = useState<WalletTransactionType | 'ALL'>('ALL');
  const [reportFromDate, setReportFromDate] = useState<string>('');
  const [reportToDate, setReportToDate] = useState<string>('');
  const [reportData, setReportData] = useState<FinancialReportResponse | null>(null);
  const [reconciliation, setReconciliation] = useState<ReconciliationReport | null>(null);
  const [reconciliationLoading, setReconciliationLoading] = useState(false);
  const [auditLogs, setAuditLogs] = useState<FinancialAuditEntry[]>([]);
  const [fraudMonitoring, setFraudMonitoring] = useState<FraudMonitoringSummary | null>(null);
  const [fraudStatusFilter, setFraudStatusFilter] = useState<string>('ALL');
  const [fraudTypeFilter, setFraudTypeFilter] = useState<string>('ALL');
  const [fraudSearch, setFraudSearch] = useState<string>('');

  // Overview date filters
  const [overviewPreset, setOverviewPreset] = useState<OverviewDatePreset>('all');
  const [overviewFromDate, setOverviewFromDate] = useState<string>('');
  const [overviewToDate, setOverviewToDate] = useState<string>('');

  // Section-level filters
  const [depositSearch, setDepositSearch] = useState('');
  const [depositProviderFilter, setDepositProviderFilter] = useState<'ALL' | 'TELEBIRR' | 'CBE'>('ALL');
  const [depositStatusFilter, setDepositStatusFilter] = useState('ALL');
  const [depositPlayerFilter, setDepositPlayerFilter] = useState('ALL');
  const [depositFromDate, setDepositFromDate] = useState('');
  const [depositToDate, setDepositToDate] = useState('');

  const [withdrawalSearch, setWithdrawalSearch] = useState('');
  const [wdStatusFilter, setWdStatusFilter] = useState<string>('ALL');
  const [wdProviderFilter, setWdProviderFilter] = useState<'ALL' | 'TELEBIRR' | 'CBE'>('ALL');

  const [walletSearch, setWalletSearch] = useState('');
  const [walletStatusFilter, setWalletStatusFilter] = useState<'ALL' | 'active' | 'suspended' | 'frozen'>('ALL');

  const [txSearch, setTxSearch] = useState('');
  const [txTypeFilter, setTxTypeFilter] = useState<WalletTransactionType | 'ALL'>('ALL');
  const [txDirectionFilter, setTxDirectionFilter] = useState<'ALL' | 'credit' | 'debit'>('ALL');
  const [txStatusFilter, setTxStatusFilter] = useState<WalletTransactionStatus | 'ALL'>('ALL');
  const [txUserFilter, setTxUserFilter] = useState<string>('ALL');
  const [txFromDate, setTxFromDate] = useState<string>('');
  const [txToDate, setTxToDate] = useState<string>('');
  const [txPage, setTxPage] = useState<number>(1);
  const [txPageSize, setTxPageSize] = useState<number>(50);
  const [txTotal, setTxTotal] = useState<number>(0);
  const [txTotalPages, setTxTotalPages] = useState<number>(1);

  const [auditSearch, setAuditSearch] = useState('');
  const [auditSeverityFilter, setAuditSeverityFilter] = useState('ALL');
  const [auditActionFilter, setAuditActionFilter] = useState('ALL');
  const [auditFromDate, setAuditFromDate] = useState('');
  const [auditToDate, setAuditToDate] = useState('');

  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  // Quick Modal state for Deposit / Adjust / Refund from Player Wallet Table
  const [modalMode, setModalMode] = useState<'deposit' | 'adjust' | 'refund' | null>(null);
  const [targetWallet, setTargetWallet] = useState<AdminWalletRecord | null>(null);
  const [formAmount, setFormAmount] = useState('100.00');
  const [adjustDirection, setAdjustDirection] = useState<'credit' | 'debit'>('credit');
  const [adjustConfirmed, setAdjustConfirmed] = useState(false);
  const [formReferenceId, setFormReferenceId] = useState('');
  const [formExternalRef, setFormExternalRef] = useState('');
  const [formNote, setFormNote] = useState('');

  // Modal state for Withdrawal Complete (PAID) / Reject / Fail
  const [wdModalMode, setWdModalMode] = useState<'complete' | 'reject' | 'fail' | null>(null);
  const [targetWithdrawal, setTargetWithdrawal] = useState<AdminWithdrawalRecord | null>(null);
  const [wdOutgoingRef, setWdOutgoingRef] = useState('');
  const [wdReasonOrNote, setWdReasonOrNote] = useState('');

  const isAdmin = currentUser?.role === 'admin';

  const showMessage = useCallback((text: string, type: 'success' | 'error') => {
    setFeedback({ text, type });
    setTimeout(() => setFeedback(null), 5000);
  }, []);

  const fetchAdminWalletData = useCallback(async () => {
    if (!currentUser?.id || !isAdmin) return;
    setLoading(true);
    try {
      const ovBounds = resolvePresetTimestamps(overviewPreset, overviewFromDate, overviewToDate);
      const ovParams = new URLSearchParams();
      if (ovBounds.from) ovParams.set('from', String(ovBounds.from));
      if (ovBounds.to) ovParams.set('to', String(ovBounds.to));

      const depParams = new URLSearchParams();
      if (depositProviderFilter !== 'ALL') depParams.set('provider', depositProviderFilter);
      if (depositStatusFilter !== 'ALL') depParams.set('status', depositStatusFilter);
      if (depositPlayerFilter !== 'ALL') depParams.set('playerId', depositPlayerFilter);
      if (depositSearch.trim()) depParams.set('search', depositSearch.trim());
      if (depositFromDate) {
        const ms = new Date(`${depositFromDate}T00:00:00`).getTime();
        if (Number.isFinite(ms)) depParams.set('from', String(ms));
      }
      if (depositToDate) {
        const ms = new Date(`${depositToDate}T23:59:59.999`).getTime();
        if (Number.isFinite(ms)) depParams.set('to', String(ms));
      }

      const txParams = new URLSearchParams();
      txParams.set('type', txTypeFilter);
      txParams.set('direction', txDirectionFilter);
      txParams.set('status', txStatusFilter);
      if (txUserFilter !== 'ALL') txParams.set('userId', txUserFilter);
      if (txSearch.trim()) txParams.set('search', txSearch.trim());
      if (txFromDate) {
        const fromMs = new Date(`${txFromDate}T00:00:00`).getTime();
        if (Number.isFinite(fromMs)) txParams.set('from', String(fromMs));
      }
      if (txToDate) {
        const toMs = new Date(`${txToDate}T23:59:59.999`).getTime();
        if (Number.isFinite(toMs)) txParams.set('to', String(toMs));
      }
      txParams.set('page', String(txPage));
      txParams.set('pageSize', String(txPageSize));

      const repParams = new URLSearchParams();
      repParams.set('period', reportPeriod);
      if (reportTxTypeFilter !== 'ALL') {
        repParams.set('transactionType', reportTxTypeFilter);
      }
      if (reportFromDate) {
        const fromMs = new Date(`${reportFromDate}T00:00:00`).getTime();
        if (Number.isFinite(fromMs)) repParams.set('from', String(fromMs));
      }
      if (reportToDate) {
        const toMs = new Date(`${reportToDate}T23:59:59.999`).getTime();
        if (Number.isFinite(toMs)) repParams.set('to', String(toMs));
      }

      const fraudParams = new URLSearchParams();
      if (fraudStatusFilter !== 'ALL') fraudParams.set('status', fraudStatusFilter);
      if (fraudTypeFilter !== 'ALL') fraudParams.set('alertType', fraudTypeFilter);
      if (fraudSearch.trim()) fraudParams.set('search', fraudSearch.trim());

      const [
        ovRes,
        wRes,
        depRes,
        wdRes,
        txRes,
        accRes,
        setRes,
        repRes,
        auditRes,
        recRes,
        fraudRes,
      ] = await Promise.all([
        authFetch(`/api/admin/wallet/overview?${ovParams.toString()}`),
        authFetch('/api/admin/wallet/wallets'),
        authFetch(`/api/admin/wallet/deposit-requests?${depParams.toString()}`),
        authFetch(
          `/api/admin/wallet/withdrawals?status=${encodeURIComponent(wdStatusFilter)}&provider=${encodeURIComponent(wdProviderFilter)}`
        ),
        authFetch(`/api/admin/wallet/transactions?${txParams.toString()}`),
        authFetch('/api/admin/wallet/receiving-accounts'),
        authFetch('/api/admin/wallet/settings'),
        authFetch(`/api/admin/wallet/reports?${repParams.toString()}`),
        authFetch('/api/admin/wallet/audit-logs?limit=500'),
        authFetch('/api/admin/wallet/reconciliation'),
        authFetch(`/api/admin/wallet/fraud-monitoring?${fraudParams.toString()}`),
      ]);

      if (ovRes.ok) {
        const ovData = await ovRes.json();
        setOverview(ovData.overview || null);
      }
      if (wRes.ok) {
        const wData = await wRes.json();
        setWallets(wData.wallets || []);
      }
      if (depRes.ok) {
        const depData = await depRes.json();
        setDeposits(depData.depositRequests || []);
        setVerificationServiceConfigured(Boolean(depData.verificationServiceConfigured));
      }
      if (wdRes.ok) {
        const wdData = await wdRes.json();
        setWithdrawals(wdData.withdrawals || []);
      }
      if (txRes.ok) {
        const txData = await txRes.json();
        setTransactions(txData.transactions || []);
        setTxTotal(typeof txData.total === 'number' ? txData.total : (txData.transactions || []).length);
        setTxTotalPages(typeof txData.totalPages === 'number' ? txData.totalPages : 1);
      }
      if (accRes.ok) {
        const accData = await accRes.json();
        setReceivingAccounts(accData.accounts || []);
      }
      if (setRes.ok) {
        const setData = await setRes.json();
        setPaymentSettings(setData.settings || null);
      }
      if (repRes.ok) {
        const repData = await repRes.json();
        setReportData(repData || null);
      }
      if (auditRes.ok) {
        const auditData = await auditRes.json();
        setAuditLogs(auditData.logs || []);
      }
      if (recRes.ok) {
        const recData = await recRes.json();
        setReconciliation(recData.report || null);
      }
      if (fraudRes.ok) {
        const fraudData = await fraudRes.json();
        setFraudMonitoring(fraudData.monitoring || null);
      }
    } catch (err) {
      if (!isTransientNetworkError(err)) {
        console.error('Error loading admin wallet data:', err);
      }
      showMessage('Failed to load wallet & financial administration data.', 'error');
    } finally {
      setLoading(false);
    }
  }, [
    currentUser?.id,
    isAdmin,
    overviewPreset,
    overviewFromDate,
    overviewToDate,
    depositProviderFilter,
    depositStatusFilter,
    depositPlayerFilter,
    depositSearch,
    depositFromDate,
    depositToDate,
    wdStatusFilter,
    wdProviderFilter,
    txTypeFilter,
    txDirectionFilter,
    txStatusFilter,
    txUserFilter,
    txSearch,
    txFromDate,
    txToDate,
    txPage,
    txPageSize,
    reportPeriod,
    reportTxTypeFilter,
    reportFromDate,
    reportToDate,
    fraudStatusFilter,
    fraudTypeFilter,
    fraudSearch,
    showMessage,
  ]);

  useEffect(() => {
    fetchAdminWalletData();
  }, [fetchAdminWalletData]);

  if (!isAdmin) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h3 className="font-bold text-slate-900 text-sm">Administrator Access Required</h3>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Financial ledger operations, deposit verification monitoring, withdrawal payouts, payment account settings, and financial audit logs require Administrator authorization.
        </p>
      </div>
    );
  }

  const openModal = (mode: 'deposit' | 'adjust' | 'refund', w: AdminWalletRecord) => {
    setModalMode(mode);
    setTargetWallet(w);
    setFormAmount('50.00');
    setAdjustDirection('credit');
    setAdjustConfirmed(false);
    setFormReferenceId(mode === 'refund' ? `ref-${Date.now()}` : '');
    setFormExternalRef('');
    setFormNote('');
  };

  const handleSubmitModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetWallet || !modalMode || !currentUser?.id) return;

    const amount = parseFloat(formAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      showMessage('Amount must be greater than 0 ETB.', 'error');
      return;
    }

    const trimmedNote = formNote.trim();
    if (trimmedNote.length < 3) {
      showMessage('A mandatory audit reason/description (at least 3 characters) is required.', 'error');
      return;
    }

    if (modalMode === 'adjust' && !adjustConfirmed) {
      showMessage('Please check the confirmation box to authorize this manual wallet balance adjustment.', 'error');
      return;
    }

    setActionLoading(true);
    const idempotencyKey = `admin-${modalMode}-${targetWallet.userId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    try {
      let url = '';
      let body: Record<string, unknown> = {};

      if (modalMode === 'deposit') {
        url = `/api/admin/wallet/${targetWallet.userId}/deposit`;
        body = {
          amount,
          externalReference: formExternalRef.trim() || undefined,
          referenceId: formReferenceId.trim() || undefined,
          description: trimmedNote,
        };
      } else if (modalMode === 'adjust') {
        url = `/api/admin/wallet/${targetWallet.userId}/adjust`;
        body = {
          amount,
          direction: adjustDirection,
          reason: trimmedNote,
        };
      } else if (modalMode === 'refund') {
        url = `/api/admin/wallet/${targetWallet.userId}/refund`;
        body = {
          amount,
          referenceId: formReferenceId.trim(),
          description: trimmedNote,
        };
      }

      const res = await authFetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(body),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Wallet operation failed.');
      }

      showMessage(
        `${modalMode.toUpperCase()} completed for ${targetWallet.displayName}: ${amount.toFixed(2)} ETB`,
        'success'
      );
      setModalMode(null);
      setTargetWallet(null);
      setAdjustConfirmed(false);
      await fetchAdminWalletData();
      onRefreshParent();
    } catch (err) {
      showMessage(err instanceof Error ? err.message : 'Operation failed.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSubmitDedicatedAdjustment = async (params: {
    userId: string;
    direction: 'credit' | 'debit';
    amount: number;
    reason: string;
  }): Promise<boolean> => {
    if (!currentUser?.id) return false;
    setActionLoading(true);
    const idempotencyKey = `admin-adjust-${params.userId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    try {
      const res = await authFetch(`/api/admin/wallet/${encodeURIComponent(params.userId)}/adjust`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          direction: params.direction,
          amount: params.amount,
          reason: params.reason,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Balance adjustment failed.');
      }
      showMessage(
        `${params.direction.toUpperCase()} ${params.amount.toFixed(2)} ETB applied cleanly (${data.previousBalance.toFixed(2)} → ${data.newBalance.toFixed(2)} ETB).`,
        'success'
      );
      await fetchAdminWalletData();
      onRefreshParent();
      return true;
    } catch (err) {
      showMessage(err instanceof Error ? err.message : 'Balance adjustment failed.', 'error');
      return false;
    } finally {
      setActionLoading(false);
    }
  };

  const handleUpdateWalletStatus = async (
    userId: string,
    payload: { accountStatus: 'active' | 'suspended' | 'frozen'; phoneNumber?: string; reason?: string }
  ): Promise<boolean> => {
    if (!currentUser?.id) return false;
    setActionLoading(true);
    try {
      const res = await authFetch(`/api/admin/wallet/wallets/${encodeURIComponent(userId)}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update wallet status.');
      }
      showMessage(`Updated account status to ${payload.accountStatus}.`, 'success');
      await fetchAdminWalletData();
      onRefreshParent();
      return true;
    } catch (err) {
      showMessage(err instanceof Error ? err.message : 'Unable to update status.', 'error');
      return false;
    } finally {
      setActionLoading(false);
    }
  };

  const handleRetryDepositVerification = async (depositId: string) => {
    if (!currentUser?.id) return;
    setActionLoading(true);
    try {
      const res = await authFetch(`/api/admin/wallet/deposit-requests/${depositId}/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to verify deposit.');
      }
      showMessage(
        data.credited
          ? `Deposit ${depositId.slice(0, 12)} verified and credited cleanly.`
          : `Deposit ${depositId.slice(0, 12)} checked — status: ${data.depositRequest?.status}`,
        'success'
      );
      await fetchAdminWalletData();
      onRefreshParent();
    } catch (err) {
      showMessage(err instanceof Error ? err.message : 'Deposit verification failed.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleManualReviewDeposit = async (
    depositId: string,
    payload: {
      decision: 'reject' | 'flag_review' | 'approve_exception';
      reason: string;
      externalEvidenceRef?: string;
      confirmAuditedOverride?: boolean;
    }
  ): Promise<boolean> => {
    if (!currentUser?.id) return false;
    setActionLoading(true);
    try {
      const res = await authFetch(
        `/api/admin/wallet/deposit-requests/${encodeURIComponent(depositId)}/manual-review`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Manual review submission failed.');
      }
      showMessage(
        `Manual review (${payload.decision}) recorded on deposit ${depositId.slice(0, 12)}.`,
        'success'
      );
      await fetchAdminWalletData();
      onRefreshParent();
      return true;
    } catch (err) {
      showMessage(err instanceof Error ? err.message : 'Manual review failed.', 'error');
      return false;
    } finally {
      setActionLoading(false);
    }
  };

  const handleReconcilePendingDeposits = async () => {
    if (!currentUser?.id) return;
    setActionLoading(true);
    try {
      const res = await authFetch('/api/admin/wallet/deposits/reconcile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Deposit reconciliation failed.');
      }
      const s = data.summary;
      showMessage(
        `Reconciled ${s.processed}/${s.scanned} pending deposits (Completed: ${s.completedCount}, Requires Review: ${s.requiresReviewCount}).`,
        'success'
      );
      await fetchAdminWalletData();
      onRefreshParent();
    } catch (err) {
      showMessage(err instanceof Error ? err.message : 'Deposit reconciliation failed.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleWithdrawalTransition = async (
    withdrawalId: string,
    action: 'review' | 'approve' | 'processing' | 'complete' | 'reject' | 'fail',
    payload?: { outgoingPaymentRef?: string; outgoingTelebirrRef?: string; reason?: string; note?: string }
  ) => {
    if (!currentUser?.id || actionLoading) return;
    setActionLoading(true);
    const idempotencyKey = `admin-wd-${action}-${withdrawalId}-${Date.now()}`;
    try {
      const res = await authFetch(`/api/admin/wallet/withdrawals/${withdrawalId}/${action}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(payload || {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Failed to ${action} withdrawal.`);
      }

      const refVal =
        data.withdrawal?.outgoingPaymentRef ||
        data.withdrawal?.outgoingTelebirrRef ||
        payload?.outgoingPaymentRef ||
        payload?.outgoingTelebirrRef;

      const msgMap: Record<typeof action, string> = {
        review: 'Withdrawal placed UNDER_REVIEW.',
        approve: 'Withdrawal APPROVED for payout.',
        processing: 'Withdrawal marked as PROCESSING_PAYMENT.',
        complete: `Withdrawal marked PAID (Ref: ${refVal}).`,
        reject: 'Withdrawal REJECTED and reserved funds released back to available balance.',
        fail: 'Withdrawal marked FAILED and reserved funds released back to available balance.',
      };
      showMessage(msgMap[action], 'success');
      setWdModalMode(null);
      setTargetWithdrawal(null);
      setWdOutgoingRef('');
      setWdReasonOrNote('');
      await fetchAdminWalletData();
      onRefreshParent();
    } catch (err) {
      showMessage(err instanceof Error ? err.message : 'Withdrawal update failed.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const openWithdrawalModal = (
    mode: 'complete' | 'reject' | 'fail',
    wd: AdminWithdrawalRecord
  ) => {
    setWdModalMode(mode);
    setTargetWithdrawal(wd);
    setWdOutgoingRef('');
    setWdReasonOrNote('');
  };

  const handleSubmitWithdrawalModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetWithdrawal || !wdModalMode) return;

    if (wdModalMode === 'complete') {
      const cleanRef = wdOutgoingRef.trim().toUpperCase();
      if (cleanRef.length < 5) {
        showMessage('Outgoing payment transaction reference must be at least 5 characters.', 'error');
        return;
      }
      await handleWithdrawalTransition(targetWithdrawal.id, 'complete', {
        outgoingPaymentRef: cleanRef,
        outgoingTelebirrRef: cleanRef,
        note: wdReasonOrNote.trim() || undefined,
      });
    } else {
      const reason = wdReasonOrNote.trim();
      if (reason.length < 3) {
        showMessage('A mandatory reason (at least 3 characters) is required.', 'error');
        return;
      }
      await handleWithdrawalTransition(targetWithdrawal.id, wdModalMode, {
        reason,
        note: reason,
      });
    }
  };

  const handleCreateReceivingAccount = async (payload: {
    provider: DepositProvider;
    accountNumber: string;
    accountHolderName: string;
    accountLabel?: string;
    isActive: boolean;
    isAuthorized: boolean;
  }): Promise<boolean> => {
    if (!currentUser?.id) return false;
    setActionLoading(true);
    try {
      const res = await authFetch('/api/admin/wallet/receiving-accounts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to add receiving account.');
      }
      showMessage(
        `Added ${payload.provider} receiving account ${payload.accountNumber}.`,
        'success'
      );
      await fetchAdminWalletData();
      onRefreshParent();
      return true;
    } catch (err) {
      showMessage(err instanceof Error ? err.message : 'Unable to add receiving account.', 'error');
      return false;
    } finally {
      setActionLoading(false);
    }
  };

  const handleUpdateReceivingAccount = async (
    accountId: string,
    payload: {
      accountNumber?: string;
      accountHolderName?: string;
      accountLabel?: string;
      isActive?: boolean;
      isAuthorized?: boolean;
    }
  ): Promise<boolean> => {
    if (!currentUser?.id) return false;
    setActionLoading(true);
    try {
      const res = await authFetch(`/api/admin/wallet/receiving-accounts/${encodeURIComponent(accountId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update receiving account.');
      }
      showMessage('Receiving account updated cleanly.', 'success');
      await fetchAdminWalletData();
      onRefreshParent();
      return true;
    } catch (err) {
      showMessage(err instanceof Error ? err.message : 'Unable to update receiving account.', 'error');
      return false;
    } finally {
      setActionLoading(false);
    }
  };

  const handleSavePaymentSettings = async (
    payload: Partial<PaymentSettingsConfig>
  ): Promise<boolean> => {
    if (!currentUser?.id) return false;
    setActionLoading(true);
    try {
      const res = await authFetch('/api/admin/wallet/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save payment settings.');
      }
      showMessage('Payment limits, instructions, and availability updated.', 'success');
      await fetchAdminWalletData();
      onRefreshParent();
      return true;
    } catch (err) {
      showMessage(err instanceof Error ? err.message : 'Unable to save payment settings.', 'error');
      return false;
    } finally {
      setActionLoading(false);
    }
  };

  const handleReviewFraudAlert = async (
    alertId: string,
    action: 'review' | 'escalate' | 'resolve' | 'dismiss',
    note?: string,
    confirmAction?: boolean
  ): Promise<boolean> => {
    if (!currentUser?.id) return false;
    setActionLoading(true);
    try {
      const res = await authFetch(
        `/api/admin/wallet/fraud-alerts/${encodeURIComponent(alertId)}/review`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ action, note, confirmAction }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update fraud alert.');
      }
      showMessage(`Fraud alert marked ${data.alert?.status || action.toUpperCase()}.`, 'success');
      await fetchAdminWalletData();
      onRefreshParent();
      return true;
    } catch (err) {
      showMessage(err instanceof Error ? err.message : 'Unable to review fraud alert.', 'error');
      return false;
    } finally {
      setActionLoading(false);
    }
  };

  const handlePlayerCooldown = async (
    userId: string,
    minutes: number,
    reason?: string
  ): Promise<boolean> => {
    if (!currentUser?.id) return false;
    setActionLoading(true);
    try {
      const res = await authFetch(
        `/api/admin/wallet/fraud-players/${encodeURIComponent(userId)}/cooldown`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ minutes, reason }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update temporary deposit restriction.');
      }
      showMessage(
        minutes > 0
          ? `Applied ${minutes}-minute temporary deposit restriction.`
          : 'Temporary deposit restriction cleared.',
        'success'
      );
      await fetchAdminWalletData();
      onRefreshParent();
      return true;
    } catch (err) {
      showMessage(
        err instanceof Error ? err.message : 'Unable to update temporary deposit restriction.',
        'error'
      );
      return false;
    } finally {
      setActionLoading(false);
    }
  };

  const handleApplyPlayerRestriction = async (payload: {
    userId: string;
    scope: 'DEPOSIT' | 'WITHDRAWAL' | 'BOTH';
    reason: string;
    expiresAt?: number | null;
    durationMinutes?: number | null;
    confirmAction: boolean;
  }): Promise<boolean> => {
    if (!currentUser?.id) return false;
    setActionLoading(true);
    try {
      const res = await authFetch(
        `/api/admin/wallet/risk/players/${encodeURIComponent(payload.userId)}/restrict`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            scope: payload.scope,
            reason: payload.reason,
            expiresAt: payload.expiresAt,
            durationMinutes: payload.durationMinutes,
            confirmAction: payload.confirmAction,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to apply player financial restriction.');
      }
      showMessage(
        `Applied ${payload.scope} financial restriction for ${payload.userId}.`,
        'success'
      );
      await fetchAdminWalletData();
      onRefreshParent();
      return true;
    } catch (err) {
      showMessage(
        err instanceof Error ? err.message : 'Unable to apply financial restriction.',
        'error'
      );
      return false;
    } finally {
      setActionLoading(false);
    }
  };

  const handleClearPlayerRestriction = async (payload: {
    userId: string;
    reason: string;
    confirmAction: boolean;
  }): Promise<boolean> => {
    if (!currentUser?.id) return false;
    setActionLoading(true);
    try {
      const res = await authFetch(
        `/api/admin/wallet/risk/players/${encodeURIComponent(payload.userId)}/unrestrict`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            reason: payload.reason,
            confirmAction: payload.confirmAction,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to lift player financial restriction.');
      }
      showMessage(`Lifted temporary financial restriction for ${payload.userId}.`, 'success');
      await fetchAdminWalletData();
      onRefreshParent();
      return true;
    } catch (err) {
      showMessage(
        err instanceof Error ? err.message : 'Unable to lift financial restriction.',
        'error'
      );
      return false;
    } finally {
      setActionLoading(false);
    }
  };

  const handleEscalatePlayerRisk = async (payload: {
    userId: string;
    reason: string;
    confirmAction: boolean;
    alertId?: string;
    applyTempRestrictionScope?: 'DEPOSIT' | 'WITHDRAWAL' | 'BOTH';
    durationMinutes?: number | null;
  }): Promise<boolean> => {
    if (!currentUser?.id) return false;
    setActionLoading(true);
    try {
      const res = await authFetch(
        `/api/admin/wallet/risk/players/${encodeURIComponent(payload.userId)}/escalate`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            reason: payload.reason,
            confirmAction: payload.confirmAction,
            alertId: payload.alertId,
            applyTempRestrictionScope: payload.applyTempRestrictionScope,
            durationMinutes: payload.durationMinutes,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to escalate player risk.');
      }
      showMessage(`Escalated financial risk case for ${payload.userId}.`, 'success');
      await fetchAdminWalletData();
      onRefreshParent();
      return true;
    } catch (err) {
      showMessage(
        err instanceof Error ? err.message : 'Unable to escalate player risk.',
        'error'
      );
      return false;
    } finally {
      setActionLoading(false);
    }
  };

  const pendingDepositsCount = deposits.filter((d) =>
    ['PENDING', 'VERIFYING', 'VERIFIED_AND_RESERVED', 'COMPLETION_PENDING', 'REQUIRES_REVIEW', 'PENDING_VERIFICATION', 'UNDER_REVIEW'].includes(d.status)
  ).length;

  const pendingWithdrawalsCount = withdrawals.filter((w) =>
    ['PENDING', 'UNDER_REVIEW', 'APPROVED', 'PROCESSING_PAYMENT'].includes(w.status)
  ).length;

  const openFraudCount = fraudMonitoring?.openAlertsCount ?? 0;

  const navItems: Array<{
    id: WalletAdminSubTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    badgeVariant?: 'danger' | 'warning' | 'neutral';
  }> = [
    { id: 'overview', label: 'Wallet Overview', icon: Scale },
    {
      id: 'alerts',
      label: 'Financial Alerts',
      icon: Bell,
      badge: adminUnreadCount,
      badgeVariant: 'danger',
    },
    { id: 'wallets', label: 'Player Wallets', icon: Users, badge: wallets.length },
    {
      id: 'deposits',
      label: 'Deposits',
      icon: ArrowDownLeft,
      badge: pendingDepositsCount,
      badgeVariant: 'warning',
    },
    {
      id: 'withdrawals',
      label: 'Withdrawals',
      icon: ArrowUpRight,
      badge: pendingWithdrawalsCount,
      badgeVariant: 'warning',
    },
    { id: 'adjust', label: 'Balance Adjustments', icon: SlidersHorizontal },
    { id: 'ledger', label: 'Transaction Ledger', icon: FileText },
    { id: 'reports', label: 'Financial Reports', icon: BarChart3 },
    {
      id: 'fraud',
      label: 'Fraud Monitoring',
      icon: ShieldAlert,
      badge: openFraudCount,
      badgeVariant: 'danger',
    },
    { id: 'settings', label: 'Payment Accounts', icon: Settings },
    { id: 'audit', label: 'Audit Logs', icon: ShieldCheck },
  ];

  const wdProviderLabel = targetWithdrawal?.provider || 'TELEBIRR';
  const wdDestAccount =
    targetWithdrawal?.destinationAccount ||
    targetWithdrawal?.telebirrPhone ||
    targetWithdrawal?.destination ||
    '';

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`no-print p-3.5 rounded-xl border flex items-center gap-2 text-xs font-medium ${
            feedback.type === 'success'
              ? 'bg-[#f0fdf4] border-[#bbf7d0] text-[#166534]'
              : 'bg-[#fef2f2] border-[#fecaca] text-[#991b1b]'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-[#15803d] shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-[#dc2626] shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Navigation Bar */}
      <Card padding="sm" className="no-print flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = subTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSubTab(item.id)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg font-display font-semibold text-xs transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                  active
                    ? 'bg-[#8a6e0b] text-white shadow-[var(--shadow-xs)]'
                    : 'bg-[#ededed] text-[#525250] hover:text-[#171717] hover:bg-[#e2e2e2]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <Badge
                    variant={item.badgeVariant || (active ? 'primary' : 'neutral')}
                    size="sm"
                  >
                    {item.badge}
                  </Badge>
                )}
              </button>
            );
          })}
        </div>

        <Button
          variant="outline"
          size="xs"
          onClick={fetchAdminWalletData}
          leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
          title="Refresh All Financial Data"
        >
          Refresh
        </Button>
      </Card>

      {/* Sub-Section Views */}
      {subTab === 'overview' && (
        <FinancialOverviewSection
          overview={overview}
          reconciliation={reconciliation}
          reconciliationLoading={reconciliationLoading}
          datePreset={overviewPreset}
          onDatePresetChange={setOverviewPreset}
          fromDate={overviewFromDate}
          onFromDateChange={setOverviewFromDate}
          toDate={overviewToDate}
          onToDateChange={setOverviewToDate}
          onRunReconciliation={async (checkExternal) => {
            if (!currentUser?.id) return;
            setReconciliationLoading(true);
            try {
              const res = await authFetch('/api/admin/wallet/reconciliation/run', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({ checkExternalReservations: checkExternal }),
              });
              const data = await res.json().catch(() => ({}));
              if (!res.ok) throw new Error(data.error || 'Reconciliation failed.');
              setReconciliation(data.report);
              showMessage(
                data.report.overallStatus === 'CLEAN'
                  ? 'Financial reconciliation passed: all domains CLEAN.'
                  : `Reconciliation flagged ${data.report.totalDiscrepancies} discrepancy(ies) for review.`,
                data.report.overallStatus === 'CLEAN' ? 'success' : 'error'
              );
              await fetchAdminWalletData();
            } catch (err) {
              showMessage(
                err instanceof Error ? err.message : 'Unable to run reconciliation audit.',
                'error'
              );
            } finally {
              setReconciliationLoading(false);
            }
          }}
          loading={loading}
          onNavigateSubTab={setSubTab}
        />
      )}

      {subTab === 'alerts' && (
        <AdminNotificationsSection
          notifications={adminNotifications}
          unreadCount={adminUnreadCount}
          loading={adminNotificationsLoading}
          onRefresh={() => {
            onRefreshNotifications?.();
            void fetchAdminWalletData();
          }}
          onMarkRead={(id) => onMarkNotificationRead?.(id)}
          onMarkAllRead={() => onMarkAllNotificationsRead?.()}
          onNavigateWalletSubTab={(target) => setSubTab(target)}
        />
      )}

      {subTab === 'deposits' && (
        <DepositManagementSection
          deposits={deposits}
          wallets={wallets}
          verificationServiceConfigured={verificationServiceConfigured}
          search={depositSearch}
          onSearchChange={setDepositSearch}
          providerFilter={depositProviderFilter}
          onProviderFilterChange={setDepositProviderFilter}
          statusFilter={depositStatusFilter}
          onStatusFilterChange={setDepositStatusFilter}
          playerFilter={depositPlayerFilter}
          onPlayerFilterChange={setDepositPlayerFilter}
          fromDate={depositFromDate}
          onFromDateChange={setDepositFromDate}
          toDate={depositToDate}
          onToDateChange={setDepositToDate}
          actionLoading={actionLoading}
          onRetryVerification={handleRetryDepositVerification}
          onReconcilePending={handleReconcilePendingDeposits}
          onManualReviewDeposit={handleManualReviewDeposit}
        />
      )}

      {subTab === 'withdrawals' && (
        <WithdrawalManagementSection
          withdrawals={withdrawals}
          search={withdrawalSearch}
          onSearchChange={setWithdrawalSearch}
          statusFilter={wdStatusFilter}
          onStatusFilterChange={setWdStatusFilter}
          providerFilter={wdProviderFilter}
          onProviderFilterChange={setWdProviderFilter}
          actionLoading={actionLoading}
          onTransition={(id, action) => handleWithdrawalTransition(id, action)}
          onOpenModal={openWithdrawalModal}
        />
      )}

      {subTab === 'wallets' && (
        <PlayerWalletManagementSection
          wallets={wallets}
          search={walletSearch}
          onSearchChange={setWalletSearch}
          statusFilter={walletStatusFilter}
          onStatusFilterChange={setWalletStatusFilter}
          adminUserId={currentUser.id}
          actionLoading={actionLoading}
          onOpenActionModal={openModal}
          onUpdateWalletStatus={handleUpdateWalletStatus}
          onManageRiskControls={() => setSubTab('fraud')}
          onNotifyError={(msg) => showMessage(msg, 'error')}
        />
      )}

      {subTab === 'adjust' && (
        <BalanceAdjustmentSection
          wallets={wallets}
          currentUser={currentUser}
          actionLoading={actionLoading}
          onSubmitAdjustment={handleSubmitDedicatedAdjustment}
        />
      )}

      {subTab === 'ledger' && (
        <TransactionHistorySection
          transactions={transactions}
          wallets={wallets}
          adminUserId={currentUser.id}
          search={txSearch}
          onSearchChange={(val) => {
            setTxSearch(val);
            setTxPage(1);
          }}
          typeFilter={txTypeFilter}
          onTypeFilterChange={(val) => {
            setTxTypeFilter(val);
            setTxPage(1);
          }}
          directionFilter={txDirectionFilter}
          onDirectionFilterChange={(val) => {
            setTxDirectionFilter(val);
            setTxPage(1);
          }}
          statusFilter={txStatusFilter}
          onStatusFilterChange={(val) => {
            setTxStatusFilter(val);
            setTxPage(1);
          }}
          userFilter={txUserFilter}
          onUserFilterChange={(val) => {
            setTxUserFilter(val);
            setTxPage(1);
          }}
          fromDate={txFromDate}
          onFromDateChange={(val) => {
            setTxFromDate(val);
            setTxPage(1);
          }}
          toDate={txToDate}
          onToDateChange={(val) => {
            setTxToDate(val);
            setTxPage(1);
          }}
          page={txPage}
          pageSize={txPageSize}
          total={txTotal}
          totalPages={txTotalPages}
          onPageChange={setTxPage}
          onPageSizeChange={(sz) => {
            setTxPageSize(sz);
            setTxPage(1);
          }}
          onResetFilters={() => {
            setTxSearch('');
            setTxTypeFilter('ALL');
            setTxDirectionFilter('ALL');
            setTxStatusFilter('ALL');
            setTxUserFilter('ALL');
            setTxFromDate('');
            setTxToDate('');
            setTxPage(1);
          }}
        />
      )}

      {subTab === 'settings' && (
        <PaymentAccountSettingsSection
          receivingAccounts={receivingAccounts}
          paymentSettings={paymentSettings}
          actionLoading={actionLoading}
          onCreateAccount={handleCreateReceivingAccount}
          onUpdateAccount={handleUpdateReceivingAccount}
          onSaveSettings={handleSavePaymentSettings}
        />
      )}

      {subTab === 'reports' && (
        <FinancialReportsSection
          period={reportPeriod}
          onPeriodChange={setReportPeriod}
          transactionType={reportTxTypeFilter}
          onTransactionTypeChange={setReportTxTypeFilter}
          fromDate={reportFromDate}
          onFromDateChange={setReportFromDate}
          toDate={reportToDate}
          onToDateChange={setReportToDate}
          onClearFilters={() => {
            setReportFromDate('');
            setReportToDate('');
            setReportTxTypeFilter('ALL');
          }}
          report={reportData}
          loading={loading}
          onRefresh={fetchAdminWalletData}
        />
      )}

      {subTab === 'fraud' && (
        <FraudMonitoringSection
          monitoring={fraudMonitoring}
          wallets={wallets}
          adminUserId={currentUser.id}
          statusFilter={fraudStatusFilter}
          onStatusFilterChange={setFraudStatusFilter}
          alertTypeFilter={fraudTypeFilter}
          onAlertTypeFilterChange={setFraudTypeFilter}
          search={fraudSearch}
          onSearchChange={setFraudSearch}
          actionLoading={actionLoading}
          onReviewAlert={handleReviewFraudAlert}
          onSetPlayerCooldown={handlePlayerCooldown}
          onApplyPlayerRestriction={handleApplyPlayerRestriction}
          onClearPlayerRestriction={handleClearPlayerRestriction}
          onEscalatePlayerRisk={handleEscalatePlayerRisk}
          onSaveRateLimits={handleSavePaymentSettings}
          onRefresh={fetchAdminWalletData}
          loading={loading}
        />
      )}

      {subTab === 'audit' && (
        <FinancialAuditLogsSection
          logs={auditLogs}
          search={auditSearch}
          onSearchChange={setAuditSearch}
          severityFilter={auditSeverityFilter}
          onSeverityFilterChange={setAuditSeverityFilter}
          actionFilter={auditActionFilter}
          onActionFilterChange={setAuditActionFilter}
          fromDate={auditFromDate}
          onFromDateChange={setAuditFromDate}
          toDate={auditToDate}
          onToDateChange={setAuditToDate}
          onResetFilters={() => {
            setAuditSearch('');
            setAuditSeverityFilter('ALL');
            setAuditActionFilter('ALL');
            setAuditFromDate('');
            setAuditToDate('');
          }}
          loading={loading}
          onRefresh={fetchAdminWalletData}
        />
      )}

      {/* Action Modal: Deposit / Adjust / Refund */}
      <Dialog
        isOpen={Boolean(modalMode && targetWallet)}
        onClose={() => setModalMode(null)}
        size="md"
        title={
          modalMode === 'deposit'
            ? `Record Verified Deposit: ${targetWallet?.displayName || ''}`
            : modalMode === 'adjust'
            ? `Audited Balance Adjustment: ${targetWallet?.displayName || ''}`
            : `Issue Refund: ${targetWallet?.displayName || ''}`
        }
      >
        {modalMode && targetWallet && (
          <form onSubmit={handleSubmitModal}>
            <DialogBody className="text-xs">
              <Card padding="sm" className="bg-[#fafafa] flex items-center justify-between">
                <span className="font-display font-semibold text-[#737370]">
                  Available Balance:
                </span>
                <span className="font-mono tabular-nums font-bold text-[#171717]">
                  {targetWallet.availableBalance.toFixed(2)} ETB
                </span>
              </Card>

              {modalMode === 'adjust' && (
                <>
                  <div className="p-3 bg-[#fffbeb] border border-[#fde68a] rounded-xl text-[#92400e] text-xs font-medium">
                    Manual adjustments create a permanent ADMIN_ADJUSTMENT ledger entry and security audit log. Provide a clear justification.
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant={adjustDirection === 'credit' ? 'success' : 'outline'}
                      size="sm"
                      onClick={() => setAdjustDirection('credit')}
                    >
                      + Credit
                    </Button>
                    <Button
                      variant={adjustDirection === 'debit' ? 'danger' : 'outline'}
                      size="sm"
                      onClick={() => setAdjustDirection('debit')}
                    >
                      - Debit
                    </Button>
                  </div>
                </>
              )}

              <Input
                type="number"
                step="0.01"
                min="0.01"
                required
                tabular
                label="Amount (ETB)"
                value={formAmount}
                onChange={(e) => setFormAmount(e.target.value)}
              />

              {modalMode === 'deposit' && (
                <Input
                  type="text"
                  tabular
                  label="External Reference (Optional, must be unique)"
                  value={formExternalRef}
                  onChange={(e) => setFormExternalRef(e.target.value)}
                  placeholder="e.g. BANK-REF-9012"
                />
              )}

              {modalMode === 'refund' && (
                <Input
                  type="text"
                  required
                  tabular
                  label="Unique Refund Reference ID"
                  value={formReferenceId}
                  onChange={(e) => setFormReferenceId(e.target.value)}
                  placeholder="e.g. refund-tx-123"
                />
              )}

              <Input
                type="text"
                required
                minLength={3}
                label="Mandatory Reason / Audit Description"
                value={formNote}
                onChange={(e) => setFormNote(e.target.value)}
                placeholder="Enter clear reason (min 3 characters)"
              />

              {modalMode === 'adjust' && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#fafafa] border border-[#e5e5e3] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={adjustConfirmed}
                    onChange={(e) => setAdjustConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#8a6e0b] cursor-pointer"
                  />
                  <span className="text-[11px] font-medium text-[#171717]">
                    I confirm this balance adjustment ({adjustDirection.toUpperCase()} {formAmount || '0'} ETB) is authorized and accurately documented for financial audit.
                  </span>
                </label>
              )}
            </DialogBody>

            <DialogFooter>
              <Button variant="neutral" size="sm" onClick={() => setModalMode(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={actionLoading}
                disabled={actionLoading || (modalMode === 'adjust' && !adjustConfirmed)}
              >
                {actionLoading ? 'Recording...' : 'Confirm Ledger Entry'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </Dialog>

      {/* Action Modal: Withdrawal Complete (PAID) / Reject / Fail */}
      <Dialog
        isOpen={Boolean(wdModalMode && targetWithdrawal)}
        onClose={() => {
          setWdModalMode(null);
          setTargetWithdrawal(null);
        }}
        size="md"
        title={
          wdModalMode === 'complete'
            ? `Confirm ${wdProviderLabel} Transfer & Mark PAID`
            : wdModalMode === 'reject'
            ? 'Reject Withdrawal & Release Funds'
            : 'Record Payout Failure & Release Funds'
        }
      >
        {wdModalMode && targetWithdrawal && (
          <form onSubmit={handleSubmitWithdrawalModal}>
            <DialogBody className="text-xs">
              <Card padding="sm" className="bg-[#fafafa] space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[#737370] font-semibold">Player:</span>
                  <span className="font-display font-bold text-[#171717]">
                    {targetWithdrawal.userDisplayName}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#737370] font-semibold">Amount:</span>
                  <span className="font-mono tabular-nums font-bold text-[#171717]">
                    {targetWithdrawal.amount.toFixed(2)} ETB
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#737370] font-semibold shrink-0">
                    {wdProviderLabel} Recipient:
                  </span>
                  <span className="font-mono tabular-nums font-bold text-[#171717] text-right truncate">
                    {wdDestAccount} ({targetWithdrawal.accountHolderName})
                  </span>
                </div>
              </Card>

              {wdModalMode === 'complete' ? (
                <>
                  <div className="p-3 bg-[#fffbeb] border border-[#fde68a] rounded-xl text-[#92400e] text-xs font-medium">
                    Only confirm payment after you have completed the {wdProviderLabel} transfer and verified the unique outgoing transaction reference.
                  </div>

                  <Input
                    type="text"
                    required
                    minLength={5}
                    maxLength={64}
                    tabular
                    label={`Outgoing ${wdProviderLabel} Payment Reference`}
                    value={wdOutgoingRef}
                    onChange={(e) => setWdOutgoingRef(e.target.value)}
                    placeholder={
                      wdProviderLabel === 'CBE' ? 'e.g. FT261128XYZ901' : 'e.g. TB-OUT-98421055'
                    }
                    className="uppercase font-bold"
                  />

                  <Input
                    type="text"
                    label="Payout Note (Optional)"
                    value={wdReasonOrNote}
                    onChange={(e) => setWdReasonOrNote(e.target.value)}
                    placeholder={`Manual ${wdProviderLabel} payout completed`}
                  />
                </>
              ) : (
                <>
                  <div className="p-3 bg-[#fef2f2] border border-[#fecaca] rounded-xl text-[#991b1b] text-xs font-medium">
                    This will release {targetWithdrawal.amount.toFixed(2)} ETB from Reserved Balance back to the player’s Available Balance and create an immutable WITHDRAWAL_RELEASE ledger entry.
                  </div>

                  <Textarea
                    required
                    minLength={3}
                    rows={3}
                    label={
                      wdModalMode === 'reject'
                        ? 'Mandatory Rejection Reason'
                        : 'Mandatory Failure Reason'
                    }
                    value={wdReasonOrNote}
                    onChange={(e) => setWdReasonOrNote(e.target.value)}
                    placeholder={
                      wdModalMode === 'reject'
                        ? 'Enter clear reason for rejecting this withdrawal request...'
                        : `Enter confirmed ${wdProviderLabel} payout failure reason...`
                    }
                  />
                </>
              )}
            </DialogBody>

            <DialogFooter>
              <Button
                variant="neutral"
                size="sm"
                onClick={() => {
                  setWdModalMode(null);
                  setTargetWithdrawal(null);
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant={
                  wdModalMode === 'complete'
                    ? 'success'
                    : wdModalMode === 'reject'
                    ? 'danger'
                    : 'warning'
                }
                size="sm"
                loading={actionLoading}
                disabled={actionLoading}
              >
                {actionLoading
                  ? 'Processing...'
                  : wdModalMode === 'complete'
                  ? 'Confirm Paid & Debit Reserved'
                  : wdModalMode === 'reject'
                  ? 'Reject & Release Funds'
                  : 'Mark Failed & Release Funds'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </Dialog>
    </div>
  );
}
