import React from 'react';
import {
  Wallet as WalletIcon,
  Lock,
  ArrowDownLeft,
  ArrowUpRight,
  Clock,
  XCircle,
  Trophy,
  Smartphone,
  Building2,
  Scale,
  RotateCcw,
  SlidersHorizontal,
  ShieldCheck,
  AlertTriangle,
  RefreshCw,
  Calendar,
  Download,
  Printer,
  TrendingUp,
} from 'lucide-react';
import type { FinancialOverviewMetrics, ReconciliationReport } from '../../../types/wallet';
import { formatETB, downloadCsv } from './shared';
import { Badge, Button, Card, CardHeader, CardTitle, CardDescription, Input } from '../../ui';

export type OverviewDatePreset = 'all' | 'today' | 'yesterday' | '7d' | '30d' | 'custom';

interface FinancialOverviewSectionProps {
  overview: FinancialOverviewMetrics | null;
  reconciliation: ReconciliationReport | null;
  reconciliationLoading: boolean;
  onRunReconciliation: (checkExternal: boolean) => Promise<void>;
  loading: boolean;
  datePreset: OverviewDatePreset;
  onDatePresetChange: (preset: OverviewDatePreset) => void;
  fromDate: string;
  onFromDateChange: (val: string) => void;
  toDate: string;
  onToDateChange: (val: string) => void;
  onNavigateSubTab: (
    tab:
      | 'overview'
      | 'deposits'
      | 'withdrawals'
      | 'wallets'
      | 'adjust'
      | 'ledger'
      | 'settings'
      | 'reports'
      | 'fraud'
      | 'audit'
  ) => void;
}

export function FinancialOverviewSection({
  overview,
  reconciliation,
  reconciliationLoading,
  onRunReconciliation,
  loading,
  datePreset,
  onDatePresetChange,
  fromDate,
  onFromDateChange,
  toDate,
  onToDateChange,
  onNavigateSubTab,
}: FinancialOverviewSectionProps) {
  if (loading && !overview) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {Array.from({ length: 8 }).map((_, i) => (
          <Card key={i} padding="md" className="h-24 bg-[#fafafa]" />
        ))}
      </div>
    );
  }

  if (!overview) {
    return (
      <Card padding="lg" className="text-center text-xs text-[#525250]">
        Unable to load financial overview metrics.
      </Card>
    );
  }

  const telebirr = overview.depositsByProvider.TELEBIRR;
  const cbe = overview.depositsByProvider.CBE;
  const rejectedTotalETB =
    overview.rejectedTransactionsETB ??
    overview.rejectedDepositsETB + (overview.rejectedWithdrawalsETB ?? 0);
  const rejectedTotalCount =
    overview.rejectedTransactionsCount ??
    overview.rejectedDepositsCount + (overview.rejectedWithdrawalsCount ?? 0);

  const handleExportReconciliationCsv = () => {
    if (!reconciliation) return;
    const headers = [
      'Discrepancy ID',
      'Category',
      'Severity',
      'Code',
      'Entity Type',
      'Entity ID',
      'Player ID',
      'Expected',
      'Actual',
      'Description',
      'Recommended Action',
    ];
    const rows =
      reconciliation.discrepancies.length > 0
        ? reconciliation.discrepancies.map((d) => [
            d.id,
            d.category,
            d.severity,
            d.code,
            d.entityType,
            d.entityId,
            d.userId || '',
            d.expected,
            d.actual,
            d.description,
            d.recommendedAction,
          ])
        : [
            [
              reconciliation.id,
              'ALL_DOMAINS',
              'info',
              'CLEAN',
              'wallet',
              'all',
              '',
              '0 discrepancies',
              '0 discrepancies',
              'All wallet balances, deposits, withdrawals, and Bingo prizes reconcile cleanly with wallet_ledger.',
              'None',
            ],
          ];
    downloadCsv(
      `bingo-reconciliation-${new Date(reconciliation.generatedAt).toISOString().slice(0, 10)}.csv`,
      headers,
      rows
    );
  };

  return (
    <div className="space-y-4">
      {/* Date Filter Bar */}
      <Card padding="sm" className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-display font-bold text-[#171717]">
          <Calendar className="w-4 h-4 text-[#8a6e0b]" />
          <span>Activity Date Window</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap rounded-lg bg-[#ededed] p-1 border border-[#d4d4d4] gap-0.5">
            {(
              [
                { id: 'all', label: 'All Time' },
                { id: 'today', label: 'Today' },
                { id: 'yesterday', label: 'Yesterday' },
                { id: '7d', label: 'Last 7 Days' },
                { id: '30d', label: 'Last 30 Days' },
                { id: 'custom', label: 'Custom' },
              ] as Array<{ id: OverviewDatePreset; label: string }>
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onDatePresetChange(preset.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-display font-semibold cursor-pointer transition ${
                  datePreset === preset.id
                    ? 'bg-white text-[#171717] shadow-[var(--shadow-xs)]'
                    : 'text-[#525250] hover:text-[#171717]'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {datePreset === 'custom' && (
            <div className="flex items-center gap-1.5">
              <Input
                type="date"
                tabular
                value={fromDate}
                onChange={(e) => onFromDateChange(e.target.value)}
                aria-label="Overview from date"
              />
              <span className="text-xs text-[#737370]">to</span>
              <Input
                type="date"
                tabular
                value={toDate}
                onChange={(e) => onToDateChange(e.target.value)}
                aria-label="Overview to date"
              />
            </div>
          )}

          <Button
            variant="outline"
            size="xs"
            onClick={() => window.print()}
            leftIcon={<Printer className="w-3.5 h-3.5" />}
          >
            Print
          </Button>
        </div>
      </Card>

      {/* Liability & Revenue Separation Banner */}
      <Card padding="md" className="bg-[#171717] border-[#2e2e2c] text-white space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2.5">
            <Scale className="w-5 h-5 text-[#e5d8a7] shrink-0" />
            <div>
              <h3 className="font-display text-sm font-bold text-white">
                Platform Wallet Liabilities vs. Operational Revenue
              </h3>
              <p className="text-xs text-[#a3a3a0]">
                Player wallet balances (Available + Reserved) are platform liabilities owed to players — never counted as company revenue or profit.
              </p>
            </div>
          </div>
          <span className="text-[11px] font-mono text-[#a3a3a0] tabular-nums">
            {overview.walletCount} Wallets · {overview.ledgerEntryCount} Ledger Entries
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white/5 border border-white/10 rounded-xl p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#a3a3a0]">
              Total Player Liabilities
            </div>
            <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-white mt-1">
              {formatETB(overview.totalPlayerLiabilitiesETB)}
            </div>
            <div className="text-[11px] text-[#a3a3a0] mt-1">
              Available + Reserved owed to players
            </div>
          </div>

          <div className="bg-white/5 border border-white/10 rounded-xl p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#86efac] flex items-center gap-1.5">
              <WalletIcon className="w-3.5 h-3.5" />
              <span>Available Wallet Balances</span>
            </div>
            <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-[#86efac] mt-1">
              {formatETB(overview.totalAvailableETB)}
            </div>
            <div className="text-[11px] text-[#a3a3a0] mt-1">
              Spendable / withdrawable balances
            </div>
          </div>

          <div className="bg-white/5 border border-white/10 rounded-xl p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#fde68a] flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              <span>Reserved Withdrawal Holds</span>
            </div>
            <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-[#fde68a] mt-1">
              {formatETB(overview.totalReservedETB)}
            </div>
            <div className="text-[11px] text-[#a3a3a0] mt-1">
              Held for pending Telebirr &amp; CBE payouts
            </div>
          </div>

          <div className="bg-[#8a6e0b]/20 border border-[#8a6e0b]/50 rounded-xl p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#e5d8a7] flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5" />
              <span>House Gaming Margin</span>
            </div>
            <div
              className={`text-lg sm:text-xl font-bold font-mono tabular-nums mt-1 ${
                (overview.houseGamingMarginETB ?? 0) >= 0 ? 'text-[#faf6e8]' : 'text-[#fecaca]'
              }`}
            >
              {(overview.houseGamingMarginETB ?? 0) >= 0 ? '+' : ''}
              {formatETB(overview.houseGamingMarginETB ?? 0)}
            </div>
            <div className="text-[11px] text-[#d4d4d0] mt-1 font-mono tabular-nums">
              Entry Fees ({formatETB(overview.totalEntryFeesETB ?? 0)}) − Prizes
            </div>
          </div>
        </div>
      </Card>

      {/* Core Activity KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onNavigateSubTab('deposits')}
          className="bg-white hover:border-[#8a6e0b] transition text-left p-4 rounded-xl border border-[#e5e5e3] shadow-[var(--shadow-xs)] space-y-1.5 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#737370]">
              Successful Deposits
            </span>
            <ArrowDownLeft className="w-4 h-4 text-[#15803d]" />
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#15803d]">
            {formatETB(overview.successfulDepositsETB)}
          </div>
          <div className="text-[11px] text-[#525250] font-mono tabular-nums">
            {overview.successfulDepositsCount} completed deposit(s)
            {overview.adminDirectDepositsCount > 0
              ? ` (incl. ${overview.adminDirectDepositsCount} admin-recorded)`
              : ''}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSubTab('withdrawals')}
          className="bg-white hover:border-[#8a6e0b] transition text-left p-4 rounded-xl border border-[#e5e5e3] shadow-[var(--shadow-xs)] space-y-1.5 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#737370]">
              Paid Withdrawals
            </span>
            <ArrowUpRight className="w-4 h-4 text-[#dc2626]" />
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#171717]">
            {formatETB(overview.totalWithdrawalsPaidETB)}
          </div>
          <div className="text-[11px] text-[#525250] font-mono tabular-nums">
            {overview.totalWithdrawalsPaidCount} completed payout(s)
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSubTab('ledger')}
          className="bg-white hover:border-[#8a6e0b] transition text-left p-4 rounded-xl border border-[#e5d8a7] shadow-[var(--shadow-xs)] space-y-1.5 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#8a6e0b]">
              Prize Payouts
            </span>
            <Trophy className="w-4 h-4 text-[#8a6e0b]" />
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#8a6e0b]">
            {formatETB(overview.totalBingoPrizesETB)}
          </div>
          <div className="text-[11px] text-[#525250] font-mono tabular-nums">
            {overview.totalBingoPrizesCount} finalized winner credit(s)
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSubTab('adjust')}
          className="bg-white hover:border-[#ba2961] transition text-left p-4 rounded-xl border border-[#f4c4d6] shadow-[var(--shadow-xs)] space-y-1.5 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#ba2961]">
              Manual Adjustments
            </span>
            <SlidersHorizontal className="w-4 h-4 text-[#ba2961]" />
          </div>
          <div
            className={`text-lg font-bold font-mono tabular-nums ${
              overview.totalNetAdjustmentsETB >= 0 ? 'text-[#8a1c47]' : 'text-[#dc2626]'
            }`}
          >
            {overview.totalNetAdjustmentsETB >= 0 ? '+' : ''}
            {formatETB(overview.totalNetAdjustmentsETB)}
          </div>
          <div className="text-[11px] text-[#525250] font-mono tabular-nums">
            {overview.adjustmentsCount ?? 0} entry(ies) · Cr +{formatETB(overview.totalAdjustmentCreditsETB ?? 0)} / Dr -{formatETB(overview.totalAdjustmentDebitsETB ?? 0)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSubTab('deposits')}
          className="bg-white hover:border-[#8a6e0b] transition text-left p-4 rounded-xl border border-[#e5e5e3] shadow-[var(--shadow-xs)] space-y-1.5 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#737370]">
              Pending Deposits
            </span>
            <Clock className="w-4 h-4 text-[#b45309]" />
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#b45309]">
            {formatETB(overview.pendingDepositsETB)}
          </div>
          <div className="text-[11px] text-[#525250] font-mono tabular-nums">
            {overview.pendingDepositsCount} awaiting verification or review
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSubTab('withdrawals')}
          className="bg-white hover:border-[#8a6e0b] transition text-left p-4 rounded-xl border border-[#e5e5e3] shadow-[var(--shadow-xs)] space-y-1.5 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#737370]">
              Pending Withdrawals
            </span>
            <Clock className="w-4 h-4 text-[#8a6e0b]" />
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#8a6e0b]">
            {formatETB(overview.pendingWithdrawalsETB)}
          </div>
          <div className="text-[11px] text-[#525250] font-mono tabular-nums">
            {overview.pendingWithdrawalsCount} active payout request(s)
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSubTab('deposits')}
          className="bg-white hover:border-[#dc2626] transition text-left p-4 rounded-xl border border-[#e5e5e3] shadow-[var(--shadow-xs)] space-y-1.5 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#737370]">
              Rejected Deposits
            </span>
            <XCircle className="w-4 h-4 text-[#dc2626]" />
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#dc2626]">
            {formatETB(overview.rejectedDepositsETB)}
          </div>
          <div className="text-[11px] text-[#525250] font-mono tabular-nums">
            {overview.rejectedDepositsCount} rejected/failed deposit(s)
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSubTab('ledger')}
          className="bg-white hover:border-[#dc2626] transition text-left p-4 rounded-xl border border-[#fecaca] shadow-[var(--shadow-xs)] space-y-1.5 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#991b1b]">
              Rejected Transactions
            </span>
            <XCircle className="w-4 h-4 text-[#dc2626]" />
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#991b1b]">
            {formatETB(rejectedTotalETB)}
          </div>
          <div className="text-[11px] text-[#525250] font-mono tabular-nums">
            {rejectedTotalCount} rejected/failed total ({overview.rejectedWithdrawalsCount ?? 0} wd)
          </div>
        </button>
      </div>

      {/* Provider Breakdown & Refunds/Adjustments */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card padding="sm" className="space-y-3">
          <div className="flex items-center justify-between border-b border-[#e5e5e3] pb-2.5">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#f0fdf4] border border-[#bbf7d0] text-[#15803d] flex items-center justify-center">
                <Smartphone className="w-4 h-4" />
              </div>
              <div>
                <div className="font-display text-xs font-bold text-[#171717]">Telebirr Deposits</div>
                <div className="text-[10px] text-[#737370]">Completed mobile wallet inflows</div>
              </div>
            </div>
            <span className="text-xs font-mono tabular-nums font-bold text-[#15803d]">
              {formatETB(telebirr.successfulETB)}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center text-[11px] font-mono tabular-nums">
            <div className="bg-[#f0fdf4] border border-[#bbf7d0] rounded-lg p-2">
              <div className="text-[#525250] font-sans text-[10px]">Completed</div>
              <div className="font-bold text-[#166534]">{telebirr.successfulCount}</div>
            </div>
            <div className="bg-[#fffbeb] border border-[#fde68a] rounded-lg p-2">
              <div className="text-[#525250] font-sans text-[10px]">Pending</div>
              <div className="font-bold text-[#92400e]">{telebirr.pendingCount}</div>
            </div>
            <div className="bg-[#fef2f2] border border-[#fecaca] rounded-lg p-2">
              <div className="text-[#525250] font-sans text-[10px]">Rejected</div>
              <div className="font-bold text-[#991b1b]">{telebirr.rejectedCount}</div>
            </div>
          </div>
        </Card>

        <Card padding="sm" className="space-y-3">
          <div className="flex items-center justify-between border-b border-[#e5e5e3] pb-2.5">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#faf6e8] border border-[#e5d8a7] text-[#8a6e0b] flex items-center justify-center">
                <Building2 className="w-4 h-4" />
              </div>
              <div>
                <div className="font-display text-xs font-bold text-[#171717]">CBE Deposits</div>
                <div className="text-[10px] text-[#737370]">Completed bank transfer inflows</div>
              </div>
            </div>
            <span className="text-xs font-mono tabular-nums font-bold text-[#8a6e0b]">
              {formatETB(cbe.successfulETB)}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center text-[11px] font-mono tabular-nums">
            <div className="bg-[#f0fdf4] border border-[#bbf7d0] rounded-lg p-2">
              <div className="text-[#525250] font-sans text-[10px]">Completed</div>
              <div className="font-bold text-[#166534]">{cbe.successfulCount}</div>
            </div>
            <div className="bg-[#fffbeb] border border-[#fde68a] rounded-lg p-2">
              <div className="text-[#525250] font-sans text-[10px]">Pending</div>
              <div className="font-bold text-[#92400e]">{cbe.pendingCount}</div>
            </div>
            <div className="bg-[#fef2f2] border border-[#fecaca] rounded-lg p-2">
              <div className="text-[#525250] font-sans text-[10px]">Rejected</div>
              <div className="font-bold text-[#991b1b]">{cbe.rejectedCount}</div>
            </div>
          </div>
        </Card>

        <Card padding="sm" className="space-y-3">
          <div className="flex items-center justify-between border-b border-[#e5e5e3] pb-2.5">
            <div className="font-display text-xs font-bold text-[#171717]">
              Refunds &amp; Adjustments Breakdown
            </div>
            <Button
              variant="ghost"
              size="xs"
              className="no-print"
              onClick={() => onNavigateSubTab('adjust')}
            >
              Adjust Balance →
            </Button>
          </div>
          <div className="space-y-2 text-xs tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[#525250]">
                <RotateCcw className="w-3.5 h-3.5 text-[#8a6e0b]" />
                <span>Total Refunds Issued ({overview.totalRefundsCount ?? 0})</span>
              </span>
              <span className="font-mono font-bold text-[#8a6e0b]">
                {formatETB(overview.totalRefundsETB)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[#525250]">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#ba2961]" />
                <span>Admin Credits / Debits</span>
              </span>
              <span className="font-mono font-bold text-[#171717]">
                +{formatETB(overview.totalAdjustmentCreditsETB ?? 0)} / -{formatETB(overview.totalAdjustmentDebitsETB ?? 0)}
              </span>
            </div>
          </div>
        </Card>
      </div>

      {/* Financial Reconciliation & Ledger Integrity Check */}
      <Card padding="md" className="space-y-4">
        <CardHeader className="flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${
                reconciliation?.overallStatus === 'DISCREPANCIES_FOUND'
                  ? 'bg-[#fef2f2] border-[#fecaca] text-[#dc2626]'
                  : 'bg-[#f0fdf4] border-[#bbf7d0] text-[#15803d]'
              }`}
            >
              {reconciliation?.overallStatus === 'DISCREPANCIES_FOUND' ? (
                <AlertTriangle className="w-4 h-4" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <CardTitle>Wallet Reconciliation &amp; Integrity Audit (Read-Only)</CardTitle>
              <CardDescription className="text-xs">
                Compares wallet balances against ledger chains, detects missing entries or duplicate transactions, and audits deposits, prizes &amp; withdrawals. Never auto-modifies balances.
              </CardDescription>
            </div>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="xs"
              disabled={reconciliationLoading}
              onClick={() => onRunReconciliation(false)}
              leftIcon={
                <RefreshCw
                  className={`w-3.5 h-3.5 ${reconciliationLoading ? 'animate-spin' : ''}`}
                />
              }
            >
              Run Reconciliation
            </Button>
            <Button
              variant="secondary"
              size="xs"
              disabled={reconciliationLoading}
              onClick={() => onRunReconciliation(true)}
            >
              Deep Check
            </Button>
            <Button
              variant="outline"
              size="xs"
              disabled={!reconciliation}
              onClick={handleExportReconciliationCsv}
              leftIcon={<Download className="w-3.5 h-3.5" />}
            >
              Export CSV
            </Button>
          </div>
        </CardHeader>

        {reconciliation ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {[
                {
                  title: 'Wallets vs. Ledger',
                  data: reconciliation.domains.walletsVsLedger,
                  unit: 'wallet(s)',
                },
                {
                  title: 'Deposits vs. Ledger',
                  data: reconciliation.domains.depositsVsReservations,
                  unit: 'deposit(s)',
                },
                {
                  title: 'Bingo Prizes vs. Ledger',
                  data: reconciliation.domains.prizesVsLedger,
                  unit: 'winner(s)',
                },
                {
                  title: 'Withdrawals vs. Reserved',
                  data: reconciliation.domains.withdrawalsVsReserved,
                  unit: 'check(s)',
                },
              ].map((domain) => (
                <div
                  key={domain.title}
                  className={`p-3 rounded-xl border ${
                    domain.data.status === 'CLEAN'
                      ? 'bg-[#f0fdf4]/70 border-[#bbf7d0]'
                      : 'bg-[#fef2f2]/70 border-[#fecaca]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display font-bold text-[#171717]">{domain.title}</span>
                    <Badge variant={domain.data.status === 'CLEAN' ? 'success' : 'danger'}>
                      {domain.data.status === 'CLEAN'
                        ? 'CLEAN'
                        : `${domain.data.discrepancyCount} FLAGGED`}
                    </Badge>
                  </div>
                  <div className="text-[11px] text-[#525250] mt-1 font-mono tabular-nums">
                    Checked {domain.data.checkedCount} {domain.unit}
                  </div>
                </div>
              ))}
            </div>

            {reconciliation.discrepancies.length > 0 && (
              <div className="border border-[#fecaca] rounded-xl overflow-hidden">
                <div className="px-3.5 py-2 bg-[#fef2f2] border-b border-[#fecaca] text-xs font-bold text-[#991b1b]">
                  Flagged Discrepancies ({reconciliation.totalDiscrepancies} —{' '}
                  {reconciliation.criticalCount} critical, {reconciliation.warningCount} warning)
                </div>
                <div className="divide-y divide-[#fecaca]/60 max-h-64 overflow-y-auto text-[11px]">
                  {reconciliation.discrepancies.map((d) => (
                    <div key={d.id} className="p-3 bg-white space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-bold text-[#171717]">{d.code}</span>
                        <Badge variant={d.severity === 'critical' ? 'danger' : 'warning'}>
                          {d.severity.toUpperCase()} · {d.category}
                        </Badge>
                      </div>
                      <div className="text-[#525250]">{d.description}</div>
                      <div className="font-mono text-[10px] text-[#737370]">
                        Expected: {d.expected} | Actual: {d.actual}
                      </div>
                      <div className="text-[10px] text-[#8a6e0b] font-semibold">
                        Action: {d.recommendedAction}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="text-xs text-[#737370]">Reconciliation status not loaded yet.</div>
        )}
      </Card>
    </div>
  );
}
