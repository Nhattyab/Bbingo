import React, { useState, useEffect } from 'react';
import {
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Eye,
  Save,
  Search,
  RefreshCw,
  Unlock,
  SlidersHorizontal,
  History,
  Lock,
  ArrowUpRight,
} from 'lucide-react';
import type {
  FinancialRestrictionScope,
  FraudAlertSeverity,
  FraudAlertStatus,
  FraudAlertType,
  FraudMonitoringSummary,
  PaymentSettingsConfig,
  PlayerFraudHistoryResponse,
} from '../../../types/wallet';
import type { AdminWalletRecord } from './shared';
import { authFetch } from '../../../utils/apiClient';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  Dialog,
  DialogBody,
  DialogFooter,
  Input,
  Select,
  Textarea,
  TableContainer,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '../../ui';

interface FraudMonitoringSectionProps {
  monitoring: FraudMonitoringSummary | null;
  wallets?: AdminWalletRecord[];
  adminUserId: string;
  statusFilter: string;
  onStatusFilterChange: (val: string) => void;
  alertTypeFilter: string;
  onAlertTypeFilterChange: (val: string) => void;
  search: string;
  onSearchChange: (val: string) => void;
  actionLoading: boolean;
  onReviewAlert: (
    alertId: string,
    action: 'review' | 'escalate' | 'resolve' | 'dismiss',
    note?: string,
    confirmAction?: boolean
  ) => Promise<boolean>;
  onSetPlayerCooldown: (
    userId: string,
    minutes: number,
    reason?: string
  ) => Promise<boolean>;
  onApplyPlayerRestriction: (payload: {
    userId: string;
    scope: 'DEPOSIT' | 'WITHDRAWAL' | 'BOTH';
    reason: string;
    expiresAt?: number | null;
    durationMinutes?: number | null;
    confirmAction: boolean;
  }) => Promise<boolean>;
  onClearPlayerRestriction: (payload: {
    userId: string;
    reason: string;
    confirmAction: boolean;
  }) => Promise<boolean>;
  onEscalatePlayerRisk: (payload: {
    userId: string;
    reason: string;
    confirmAction: boolean;
    alertId?: string;
    applyTempRestrictionScope?: 'DEPOSIT' | 'WITHDRAWAL' | 'BOTH';
    durationMinutes?: number | null;
  }) => Promise<boolean>;
  onSaveRateLimits: (payload: Partial<PaymentSettingsConfig>) => Promise<boolean>;
  onRefresh: () => void;
  loading: boolean;
}

const ALERT_TYPE_LABELS: Record<FraudAlertType, string> = {
  REPEATED_INVALID_REF: 'Repeated Invalid Refs',
  CROSS_ACCOUNT_DUPLICATE: 'Cross-Account Duplicate',
  RATE_LIMIT_EXCEEDED: 'Rate Limit Breach',
  RECEIVER_MISMATCH: 'Receiver Mismatch',
  AMOUNT_MISMATCH: 'Amount Mismatch',
  MANIPULATED_REQUEST: 'Manipulated Request',
  UNUSUAL_PATTERN: 'Unusual Pattern',
  HIGH_FREQUENCY: 'High-Frequency Burst',
  SUSPICIOUS_WITHDRAWAL_PATTERN: 'Suspicious Withdrawal Pattern',
};

const SEVERITY_VARIANT: Record<FraudAlertSeverity, 'danger' | 'warning' | 'neutral'> = {
  critical: 'danger',
  high: 'danger',
  medium: 'warning',
  low: 'neutral',
};

const STATUS_VARIANT: Record<
  FraudAlertStatus,
  'danger' | 'primary' | 'secondary' | 'success' | 'neutral'
> = {
  OPEN: 'danger',
  UNDER_REVIEW: 'primary',
  ESCALATED: 'secondary',
  RESOLVED: 'success',
  DISMISSED: 'neutral',
};

function formatRemaining(untilMs: number): string {
  const diffSec = Math.max(0, Math.ceil((untilMs - Date.now()) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  const mins = Math.ceil(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remM = mins % 60;
  return remM > 0 ? `${hrs}h ${remM}m` : `${hrs}h`;
}

export function FraudMonitoringSection({
  monitoring,
  wallets = [],
  statusFilter,
  onStatusFilterChange,
  alertTypeFilter,
  onAlertTypeFilterChange,
  search,
  onSearchChange,
  actionLoading,
  onReviewAlert,
  onApplyPlayerRestriction,
  onClearPlayerRestriction,
  onEscalatePlayerRisk,
  onSaveRateLimits,
  onRefresh,
  loading,
}: FraudMonitoringSectionProps) {
  const [ratePerMin, setRatePerMin] = useState('6');
  const [ratePerHour, setRatePerHour] = useState('25');
  const [invalidThreshold, setInvalidThreshold] = useState('4');
  const [mismatchThreshold, setMismatchThreshold] = useState('3');
  const [unusualAmountEtb, setUnusualAmountEtb] = useState('10000');
  const [tempRestrictionMin, setTempRestrictionMin] = useState('15');
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [configError, setConfigError] = useState<string | null>(null);
  const [playerHistory, setPlayerHistory] = useState<PlayerFraudHistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [riskModal, setRiskModal] = useState<{
    mode: 'restrict' | 'unrestrict' | 'escalate' | 'escalate_alert';
    userId: string;
    playerLabel: string;
    alertId?: string;
    currentScope?: FinancialRestrictionScope;
  } | null>(null);
  const [ctrlScope, setCtrlScope] = useState<'DEPOSIT' | 'WITHDRAWAL' | 'BOTH'>('BOTH');
  const [ctrlExpiryType, setCtrlExpiryType] = useState<
    '15' | '60' | '1440' | '10080' | 'custom' | 'indefinite'
  >('60');
  const [ctrlCustomDatetime, setCtrlCustomDatetime] = useState('');
  const [ctrlReason, setCtrlReason] = useState('');
  const [ctrlHoldScope, setCtrlHoldScope] = useState<
    'NONE' | 'DEPOSIT' | 'WITHDRAWAL' | 'BOTH'
  >('NONE');
  const [ctrlConfirm, setCtrlConfirm] = useState(false);
  const [ctrlError, setCtrlError] = useState<string | null>(null);

  const openRiskControlModal = (params: {
    mode: 'restrict' | 'unrestrict' | 'escalate' | 'escalate_alert';
    userId: string;
    playerLabel: string;
    alertId?: string;
    currentScope?: FinancialRestrictionScope;
  }) => {
    setRiskModal(params);
    setCtrlScope(
      params.currentScope && params.currentScope !== 'NONE' ? params.currentScope : 'BOTH'
    );
    setCtrlExpiryType('60');
    setCtrlCustomDatetime('');
    setCtrlReason('');
    setCtrlHoldScope('NONE');
    setCtrlConfirm(false);
    setCtrlError(null);
  };

  const handleRiskControlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!riskModal) return;
    setCtrlError(null);
    const cleanReason = ctrlReason.trim();
    if (cleanReason.length < 3) {
      setCtrlError('A mandatory reason (at least 3 characters) is required.');
      return;
    }
    if (!ctrlConfirm) {
      setCtrlError(
        'Please check the confirmation box before applying this administrative control.'
      );
      return;
    }

    let ok = false;
    if (riskModal.mode === 'restrict') {
      let expiresAt: number | null = null;
      let durationMinutes: number | null = null;
      if (ctrlExpiryType === 'custom') {
        const ts = new Date(ctrlCustomDatetime).getTime();
        if (!ctrlCustomDatetime || !Number.isFinite(ts) || ts <= Date.now()) {
          setCtrlError('Select a valid future expiration date and time.');
          return;
        }
        expiresAt = ts;
      } else if (ctrlExpiryType !== 'indefinite') {
        durationMinutes = Number(ctrlExpiryType);
      }
      ok = await onApplyPlayerRestriction({
        userId: riskModal.userId,
        scope: ctrlScope,
        reason: cleanReason,
        expiresAt,
        durationMinutes,
        confirmAction: true,
      });
    } else if (riskModal.mode === 'unrestrict') {
      ok = await onClearPlayerRestriction({
        userId: riskModal.userId,
        reason: cleanReason,
        confirmAction: true,
      });
    } else if (riskModal.mode === 'escalate') {
      ok = await onEscalatePlayerRisk({
        userId: riskModal.userId,
        reason: cleanReason,
        confirmAction: true,
        alertId: riskModal.alertId,
        applyTempRestrictionScope: ctrlHoldScope === 'NONE' ? undefined : ctrlHoldScope,
        durationMinutes: ctrlHoldScope === 'NONE' ? null : 60,
      });
    } else if (riskModal.mode === 'escalate_alert' && riskModal.alertId) {
      ok = await onReviewAlert(riskModal.alertId, 'escalate', cleanReason, true);
    }

    if (ok) {
      setRiskModal(null);
    }
  };

  const handleOpenPlayerHistory = async (userId: string) => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await authFetch(
        `/api/admin/wallet/fraud-players/${encodeURIComponent(userId)}/history`
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to load player fraud history.');
      }
      setPlayerHistory(data.history || null);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Unable to load player history.');
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    if (!monitoring?.rateLimitConfig) return;
    const cfg = monitoring.rateLimitConfig;
    setRatePerMin(String(cfg.verifyRateLimitPerMin));
    setRatePerHour(String(cfg.verifyRateLimitPerHour));
    setInvalidThreshold(String(cfg.invalidRefThreshold));
    setMismatchThreshold(String(cfg.mismatchThreshold));
    setUnusualAmountEtb(String(cfg.unusualAmountThresholdETB));
    setTempRestrictionMin(String(cfg.tempRestrictionMinutes));
  }, [monitoring?.rateLimitConfig]);

  const handleSaveThresholds = async (e: React.FormEvent) => {
    e.preventDefault();
    setConfigError(null);
    const rMin = Math.round(Number(ratePerMin));
    const rHour = Math.round(Number(ratePerHour));
    const inv = Math.round(Number(invalidThreshold));
    const mm = Math.round(Number(mismatchThreshold));
    const unAmt = Number(unusualAmountEtb);
    const coolMin = Math.round(Number(tempRestrictionMin));

    if (!Number.isFinite(rMin) || rMin < 1 || rMin > 120) {
      setConfigError('Per-minute verification rate limit must be between 1 and 120.');
      return;
    }
    if (!Number.isFinite(rHour) || rHour < rMin || rHour > 1000) {
      setConfigError('Hourly verification rate limit must be >= per-minute limit and <= 1000.');
      return;
    }
    if (!Number.isFinite(inv) || inv < 2 || inv > 50) {
      setConfigError('Repeated invalid-reference threshold must be between 2 and 50.');
      return;
    }
    if (!Number.isFinite(mm) || mm < 2 || mm > 50) {
      setConfigError('Mismatch threshold must be between 2 and 50.');
      return;
    }
    if (!Number.isFinite(unAmt) || unAmt < 100) {
      setConfigError('Unusual deposit alert threshold must be at least 100 ETB.');
      return;
    }
    if (!Number.isFinite(coolMin) || coolMin < 1 || coolMin > 1440) {
      setConfigError('Temporary restriction duration must be between 1 and 1440 minutes.');
      return;
    }

    await onSaveRateLimits({
      verifyRateLimitPerMin: rMin,
      verifyRateLimitPerHour: rHour,
      invalidRefThreshold: inv,
      mismatchThreshold: mm,
      unusualAmountThresholdETB: unAmt,
      tempRestrictionMinutes: coolMin,
    });
  };

  if (loading && !monitoring) {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i} padding="md" className="h-24 bg-[#fafafa]" />
          ))}
        </div>
        <Card padding="lg" className="h-48 bg-[#fafafa]" />
      </div>
    );
  }

  const alerts = monitoring?.alerts || [];
  const suspiciousDeposits = monitoring?.suspiciousDeposits || [];
  const playerRisks = monitoring?.playerRisks || [];

  return (
    <div className="space-y-4 text-xs">
      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <Card padding="sm" className="space-y-1">
          <div className="text-[11px] font-semibold text-[#737370]">Open Alerts</div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#dc2626]">
            {monitoring?.openAlertsCount ?? 0}
          </div>
          <div className="text-[10px] text-[#737370] font-mono tabular-nums">
            {monitoring?.criticalAlertsCount ?? 0} high/critical
          </div>
        </Card>

        <Card padding="sm" className="space-y-1">
          <div className="text-[11px] font-semibold text-[#737370]">Active Cooldowns</div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#b45309]">
            {monitoring?.restrictedPlayersCount ?? 0}
          </div>
          <div className="text-[10px] text-[#737370]">Temporary restrictions only</div>
        </Card>

        <Card padding="sm" className="space-y-1">
          <div className="text-[11px] font-semibold text-[#737370]">Duplicate Attempts</div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#171717]">
            {monitoring?.duplicateAttemptsCount ?? 0}
          </div>
          <div className="text-[10px] text-[#737370]">Blocked reference reuses</div>
        </Card>

        <Card padding="sm" className="space-y-1">
          <div className="text-[11px] font-semibold text-[#737370]">Mismatches</div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#b45309]">
            {monitoring?.mismatchesCount ?? 0}
          </div>
          <div className="text-[10px] text-[#737370]">Amount &amp; receiver alerts</div>
        </Card>

        <Card padding="sm" className="space-y-1">
          <div className="text-[11px] font-semibold text-[#737370]">Failed Verifications</div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#171717]">
            {monitoring?.failedVerificationsCount ?? 0}
          </div>
          <div className="text-[10px] text-[#737370]">Unverified or rejected</div>
        </Card>

        <Card padding="sm" className="space-y-1">
          <div className="text-[11px] font-semibold text-[#737370]">Tampered Payloads</div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#dc2626]">
            {monitoring?.manipulatedRequestsCount ?? 0}
          </div>
          <div className="text-[10px] text-[#737370]">Blocked API manipulations</div>
        </Card>
      </div>

      {/* Policy Banner */}
      <div className="bg-[#fffbeb] border border-[#fde68a] rounded-xl p-3.5 flex items-start gap-2.5 text-[#92400e]">
        <ShieldAlert className="w-4 h-4 text-[#b45309] shrink-0 mt-0.5" />
        <div className="leading-relaxed text-xs">
          <strong>Graduated Safeguard Policy:</strong> Suspicious verification bursts, repeated mismatches, or
          invalid references automatically apply a <strong>temporary deposit restriction (cooldown)</strong> and
          flag the account for admin review. Player accounts are <strong>never permanently banned automatically</strong>.
        </div>
      </div>

      {/* Configurable Rate-Limit & Fraud Thresholds */}
      <Card padding="md">
        <form onSubmit={handleSaveThresholds} className="space-y-4">
          <CardHeader className="flex-wrap">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#faf6e8] border border-[#e5d8a7] text-[#8a6e0b] flex items-center justify-center shrink-0">
                <SlidersHorizontal className="w-4 h-4" />
              </div>
              <div>
                <CardTitle>Verification Rate Limits &amp; Fraud Detection Thresholds</CardTitle>
                <CardDescription className="text-xs">
                  Configure backend anti-abuse thresholds and automatic temporary restriction durations.
                </CardDescription>
              </div>
            </div>

            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={actionLoading}
              disabled={actionLoading}
              leftIcon={<Save className="w-3.5 h-3.5" />}
            >
              Save Fraud Controls
            </Button>
          </CardHeader>

          {configError && (
            <div className="p-3 rounded-xl bg-[#fef2f2] border border-[#fecaca] text-[#991b1b] text-xs font-medium">
              {configError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <Input
              label="Max Verify Attempts / Minute"
              type="number"
              min={1}
              max={120}
              tabular
              value={ratePerMin}
              onChange={(e) => setRatePerMin(e.target.value)}
            />
            <Input
              label="Max Verify Attempts / Hour"
              type="number"
              min={1}
              max={1000}
              tabular
              value={ratePerHour}
              onChange={(e) => setRatePerHour(e.target.value)}
            />
            <Input
              label="Temporary Restriction (Minutes)"
              type="number"
              min={1}
              max={1440}
              tabular
              value={tempRestrictionMin}
              onChange={(e) => setTempRestrictionMin(e.target.value)}
            />
            <Input
              label="Invalid Ref Alert Threshold (1h)"
              type="number"
              min={2}
              max={50}
              tabular
              value={invalidThreshold}
              onChange={(e) => setInvalidThreshold(e.target.value)}
            />
            <Input
              label="Mismatch Alert Threshold (1h)"
              type="number"
              min={2}
              max={50}
              tabular
              value={mismatchThreshold}
              onChange={(e) => setMismatchThreshold(e.target.value)}
            />
            <Input
              label="High-Amount Pattern Alert (ETB)"
              type="number"
              min={100}
              step="100"
              tabular
              value={unusualAmountEtb}
              onChange={(e) => setUnusualAmountEtb(e.target.value)}
            />
          </div>
        </form>
      </Card>

      {/* Player Risk & Temporary Restriction Controls */}
      <Card padding="none" className="overflow-hidden">
        <div className="p-4 border-b border-[#e5e5e3] flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Flagged Accounts &amp; Player Financial Controls</CardTitle>
            <CardDescription className="text-xs">
              Monitor 24h risk signals, manage temporary deposit/withdrawal restrictions with optional expiration, and escalate accounts for compliance review.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {wallets.length > 0 && (
              <Select
                defaultValue=""
                aria-label="Restrict any player"
                onChange={(e) => {
                  const uid = e.target.value;
                  if (!uid) return;
                  const target = wallets.find((w) => w.userId === uid);
                  e.target.value = '';
                  if (target) {
                    openRiskControlModal({
                      mode: 'restrict',
                      userId: target.userId,
                      playerLabel: `${target.displayName} (@${target.username})`,
                      currentScope: target.restrictionScope,
                    });
                  }
                }}
              >
                <option value="">+ Restrict Any Player...</option>
                {wallets.map((w) => (
                  <option key={w.userId} value={w.userId}>
                    {w.displayName} (@{w.username})
                    {w.restrictionScope && w.restrictionScope !== 'NONE'
                      ? ` [${w.restrictionScope} RESTRICTED]`
                      : ''}
                  </option>
                ))}
              </Select>
            )}
            <Badge variant="neutral">{playerRisks.length} flagged profile(s)</Badge>
          </div>
        </div>

        {playerRisks.length === 0 ? (
          <div className="p-6 text-center text-[#525250]">
            No flagged accounts or active temporary financial restrictions. Use the dropdown above to apply a manual temporary restriction to any player.
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <Table>
                <TableHeader>
                  <tr>
                    <TableHead>Player</TableHead>
                    <TableHead>24h Signals (Fail / MM / Dup / Tamper)</TableHead>
                    <TableHead>Open Alerts</TableHead>
                    <TableHead>Financial Restriction</TableHead>
                    <TableHead align="right">Actions</TableHead>
                  </tr>
                </TableHeader>
                <TableBody>
                  {playerRisks.map((p) => {
                    const scope =
                      p.restrictionScope || (p.depositCooldownUntil ? 'DEPOSIT' : 'NONE');
                    const isRestricted = scope !== 'NONE';
                    const expiryMs = p.restrictionUntil ?? p.depositCooldownUntil ?? null;
                    return (
                      <TableRow key={p.userId}>
                        <TableCell>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-[#171717]">{p.displayName}</span>
                            {p.riskEscalated && <Badge variant="secondary">ESCALATED</Badge>}
                          </div>
                          <div className="text-[11px] text-[#737370] font-mono">
                            @{p.username} · {p.accountStatus}
                          </div>
                          {p.riskEscalated && p.riskEscalationReason && (
                            <div className="text-[10px] text-[#8a1c47] mt-0.5 max-w-xs truncate">
                              Escalation: {p.riskEscalationReason}
                            </div>
                          )}
                        </TableCell>
                        <TableCell tabular className="text-xs text-[#525250]">
                          {p.failedAttempts24h} / {p.mismatchAttempts24h} / {p.duplicateAttempts24h}{' '}
                          / {p.manipulatedAttempts24h}
                        </TableCell>
                        <TableCell tabular>
                          <span className="font-mono font-bold text-[#171717]">
                            {p.openAlertsCount}
                          </span>{' '}
                          <span className="text-[11px] text-[#737370]">
                            (max score {p.maxRiskScore})
                          </span>
                        </TableCell>
                        <TableCell>
                          {isRestricted ? (
                            <div className="space-y-0.5">
                              <Badge variant="warning" icon={<Lock className="w-3 h-3" />}>
                                {scope === 'BOTH'
                                  ? 'Deposits & Withdrawals Blocked'
                                  : scope === 'WITHDRAWAL'
                                  ? 'Withdrawals Blocked'
                                  : 'Deposits Blocked'}{' '}
                                ({expiryMs ? `${formatRemaining(expiryMs)} left` : 'Until removed'})
                              </Badge>
                              {(p.restrictionReason || p.depositCooldownReason) && (
                                <div className="text-[10px] text-[#737370] max-w-xs truncate">
                                  {p.restrictionReason || p.depositCooldownReason}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-[#15803d] font-semibold">Allowed</span>
                          )}
                        </TableCell>
                        <TableCell align="right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <Button
                              variant="neutral"
                              size="xs"
                              disabled={historyLoading}
                              onClick={() => handleOpenPlayerHistory(p.userId)}
                              leftIcon={<History className="w-3 h-3" />}
                            >
                              History
                            </Button>
                            <Button
                              variant="warning"
                              size="xs"
                              disabled={actionLoading}
                              onClick={() =>
                                openRiskControlModal({
                                  mode: 'restrict',
                                  userId: p.userId,
                                  playerLabel: `${p.displayName} (@${p.username})`,
                                  currentScope: scope,
                                })
                              }
                              leftIcon={<Lock className="w-3 h-3" />}
                            >
                              {isRestricted ? 'Edit Hold' : 'Restrict'}
                            </Button>
                            {isRestricted && (
                              <Button
                                variant="success"
                                size="xs"
                                disabled={actionLoading}
                                onClick={() =>
                                  openRiskControlModal({
                                    mode: 'unrestrict',
                                    userId: p.userId,
                                    playerLabel: `${p.displayName} (@${p.username})`,
                                    currentScope: scope,
                                  })
                                }
                                leftIcon={<Unlock className="w-3 h-3" />}
                              >
                                Remove
                              </Button>
                            )}
                            <Button
                              variant="secondary"
                              size="xs"
                              disabled={actionLoading}
                              onClick={() =>
                                openRiskControlModal({
                                  mode: 'escalate',
                                  userId: p.userId,
                                  playerLabel: `${p.displayName} (@${p.username})`,
                                  currentScope: scope,
                                })
                              }
                              leftIcon={<ArrowUpRight className="w-3 h-3" />}
                            >
                              Escalate
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* Mobile Cards for Flagged Players */}
            <div className="md:hidden divide-y divide-[#e5e5e3]">
              {playerRisks.map((p) => {
                const scope =
                  p.restrictionScope || (p.depositCooldownUntil ? 'DEPOSIT' : 'NONE');
                const isRestricted = scope !== 'NONE';
                return (
                  <div key={p.userId} className="p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-sm text-[#171717]">{p.displayName}</div>
                        <div className="text-[11px] font-mono text-[#737370]">
                          @{p.username} · Alerts: {p.openAlertsCount}
                        </div>
                      </div>
                      {p.riskEscalated && <Badge variant="secondary">ESCALATED</Badge>}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-[#525250]">
                      24h Fail/MM/Dup/Tamper: {p.failedAttempts24h}/{p.mismatchAttempts24h}/
                      {p.duplicateAttempts24h}/{p.manipulatedAttempts24h}
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <Button
                        variant="neutral"
                        size="xs"
                        disabled={historyLoading}
                        onClick={() => handleOpenPlayerHistory(p.userId)}
                        leftIcon={<History className="w-3 h-3" />}
                      >
                        History
                      </Button>
                      <Button
                        variant="warning"
                        size="xs"
                        disabled={actionLoading}
                        onClick={() =>
                          openRiskControlModal({
                            mode: 'restrict',
                            userId: p.userId,
                            playerLabel: `${p.displayName} (@${p.username})`,
                            currentScope: scope,
                          })
                        }
                      >
                        {isRestricted ? 'Edit Hold' : 'Restrict'}
                      </Button>
                      {isRestricted && (
                        <Button
                          variant="success"
                          size="xs"
                          disabled={actionLoading}
                          onClick={() =>
                            openRiskControlModal({
                              mode: 'unrestrict',
                              userId: p.userId,
                              playerLabel: `${p.displayName} (@${p.username})`,
                              currentScope: scope,
                            })
                          }
                        >
                          Remove
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        size="xs"
                        disabled={actionLoading}
                        onClick={() =>
                          openRiskControlModal({
                            mode: 'escalate',
                            userId: p.userId,
                            playerLabel: `${p.displayName} (@${p.username})`,
                            currentScope: scope,
                          })
                        }
                      >
                        Escalate
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </Card>

      {/* Suspicious, Duplicate, Failed & Mismatched Deposits */}
      <Card padding="none" className="overflow-hidden">
        <div className="p-4 border-b border-[#e5e5e3] flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Suspicious, Duplicate, Failed &amp; Mismatched Deposits</CardTitle>
            <CardDescription className="text-xs">
              Non-credited deposit attempts rejected or flagged by Verify.ET, receiver matching, or duplicate locks.
            </CardDescription>
          </div>
          <Badge variant="neutral">{suspiciousDeposits.length} deposit record(s)</Badge>
        </div>

        {suspiciousDeposits.length === 0 ? (
          <div className="p-6 text-center text-[#525250]">
            No suspicious, duplicate, failed, or mismatched deposit attempts recorded.
          </div>
        ) : (
          <TableContainer className="border-0 rounded-none shadow-none">
            <Table>
              <TableHeader>
                <tr>
                  <TableHead>Player</TableHead>
                  <TableHead>Provider &amp; Ref</TableHead>
                  <TableHead>Declared vs Verified</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Risk / Failure Reason</TableHead>
                  <TableHead align="right">Time</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {suspiciousDeposits.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell>
                      <button
                        type="button"
                        onClick={() => handleOpenPlayerHistory(d.playerId)}
                        className="text-left hover:underline cursor-pointer"
                      >
                        <div className="font-semibold text-[#171717]">
                          {d.playerDisplayName || d.playerId}
                        </div>
                        {d.playerUsername && (
                          <div className="text-[11px] text-[#737370] font-mono">
                            @{d.playerUsername}
                          </div>
                        )}
                      </button>
                    </TableCell>
                    <TableCell>
                      <div className="font-bold text-[#171717]">{d.provider}</div>
                      <div className="font-mono text-[11px] text-[#525250]">
                        {d.transactionReference}
                      </div>
                    </TableCell>
                    <TableCell tabular className="text-[11px]">
                      <div>Decl: {d.declaredAmountETB.toFixed(2)} ETB</div>
                      <div className="text-[#737370]">
                        Ver:{' '}
                        {d.verifiedAmountETB !== undefined
                          ? `${d.verifiedAmountETB.toFixed(2)} ETB`
                          : '—'}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="danger">{d.depositStatus}</Badge>
                    </TableCell>
                    <TableCell className="text-[11px] text-[#525250] max-w-sm">
                      <div>{d.failureReason || 'Flagged for security review'}</div>
                      {d.verifiedReceiverAccount &&
                        d.receivingAccountNumber &&
                        d.verifiedReceiverAccount !== d.receivingAccountNumber && (
                          <div className="text-[10px] text-[#b45309] font-mono mt-0.5">
                            Expected {d.receivingAccountNumber} · Got {d.verifiedReceiverAccount}
                          </div>
                        )}
                    </TableCell>
                    <TableCell align="right" tabular className="text-[11px] text-[#737370] whitespace-nowrap">
                      {new Date(d.submittedAt).toLocaleString()}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Card>

      {/* Fraud Alerts Log & Review Queue */}
      <Card padding="none" className="overflow-hidden">
        <div className="p-4 border-b border-[#e5e5e3] flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>Suspicious Deposit Activity Alerts</CardTitle>
            <CardDescription className="text-xs">
              All automated security &amp; fraud alerts logged in SQLite with admin review trail.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search ref, player, reason..."
              leftAddon={<Search className="w-3.5 h-3.5" />}
            />

            <Select
              value={statusFilter}
              onChange={(e) => onStatusFilterChange(e.target.value)}
              aria-label="Filter fraud alerts by status"
              options={[
                { value: 'ALL', label: 'All Statuses' },
                { value: 'OPEN', label: 'OPEN' },
                { value: 'UNDER_REVIEW', label: 'UNDER REVIEW' },
                { value: 'ESCALATED', label: 'ESCALATED' },
                { value: 'RESOLVED', label: 'RESOLVED' },
                { value: 'DISMISSED', label: 'DISMISSED' },
              ]}
            />

            <Select
              value={alertTypeFilter}
              onChange={(e) => onAlertTypeFilterChange(e.target.value)}
              aria-label="Filter fraud alerts by type"
            >
              <option value="ALL">All Alert Types</option>
              {(Object.keys(ALERT_TYPE_LABELS) as FraudAlertType[]).map((tKey) => (
                <option key={tKey} value={tKey}>
                  {ALERT_TYPE_LABELS[tKey]}
                </option>
              ))}
            </Select>

            <Button
              variant="neutral"
              size="xs"
              onClick={onRefresh}
              leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
              title="Refresh Fraud Alerts"
            >
              Refresh
            </Button>
          </div>
        </div>

        {alerts.length === 0 ? (
          <div className="p-8 text-center text-[#525250] space-y-1">
            <AlertTriangle className="w-6 h-6 text-[#a3a3a0] mx-auto" />
            <div className="font-display font-semibold text-[#171717]">
              No matching fraud alerts
            </div>
            <p className="text-xs text-[#737370]">
              Adjust filters above or check back as new verification attempts arrive.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#e5e5e3]">
            {alerts.map((alert) => {
              const isOpen =
                alert.status === 'OPEN' ||
                alert.status === 'UNDER_REVIEW' ||
                alert.status === 'ESCALATED';
              return (
                <div
                  key={alert.id}
                  className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={SEVERITY_VARIANT[alert.severity]}>
                        {alert.severity.toUpperCase()} ({alert.riskScore})
                      </Badge>
                      <Badge variant="neutral">
                        {ALERT_TYPE_LABELS[alert.alertType] || alert.alertType}
                      </Badge>
                      <Badge variant={STATUS_VARIANT[alert.status]}>{alert.status}</Badge>
                      {alert.provider && (
                        <span className="font-mono text-[10px] font-bold text-[#737370]">
                          {alert.provider}
                        </span>
                      )}
                      {alert.transactionReference && (
                        <span className="font-mono text-[10px] text-[#171717] bg-[#fafafa] px-1.5 py-0.5 rounded border border-[#e5e5e3]">
                          Ref: {alert.transactionReference}
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-[#171717] font-medium leading-relaxed">
                      {alert.reason}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#737370]">
                      {alert.playerDisplayName && (
                        <span>
                          Player:{' '}
                          <strong className="text-[#171717]">{alert.playerDisplayName}</strong>{' '}
                          <span className="font-mono">(@{alert.playerUsername})</span>
                        </span>
                      )}
                      <span className="font-mono tabular-nums">
                        Detected: {new Date(alert.createdAt).toLocaleString()}
                      </span>
                      {alert.reviewNote && (
                        <span className="text-[#525250]">
                          Review Note: <em>{alert.reviewNote}</em>
                        </span>
                      )}
                    </div>
                  </div>

                  {isOpen && (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                      <Input
                        type="text"
                        value={reviewNotes[alert.id] || ''}
                        onChange={(e) =>
                          setReviewNotes((prev) => ({ ...prev, [alert.id]: e.target.value }))
                        }
                        placeholder="Optional review note..."
                        containerClassName="min-w-[160px]"
                      />
                      <div className="flex flex-wrap items-center gap-1.5">
                        {alert.status === 'OPEN' && (
                          <Button
                            variant="outline"
                            size="xs"
                            disabled={actionLoading}
                            onClick={() =>
                              onReviewAlert(alert.id, 'review', reviewNotes[alert.id])
                            }
                            leftIcon={<Eye className="w-3 h-3" />}
                          >
                            Review
                          </Button>
                        )}
                        {alert.status !== 'ESCALATED' && (
                          <Button
                            variant="secondary"
                            size="xs"
                            disabled={actionLoading}
                            onClick={() =>
                              openRiskControlModal({
                                mode: 'escalate_alert',
                                userId: alert.playerId || '',
                                playerLabel: alert.playerDisplayName
                                  ? `${alert.playerDisplayName} (@${alert.playerUsername})`
                                  : alert.playerId || alert.id,
                                alertId: alert.id,
                              })
                            }
                            leftIcon={<ArrowUpRight className="w-3 h-3" />}
                          >
                            Escalate
                          </Button>
                        )}
                        <Button
                          variant="success"
                          size="xs"
                          disabled={actionLoading}
                          onClick={() =>
                            onReviewAlert(alert.id, 'resolve', reviewNotes[alert.id])
                          }
                          leftIcon={<CheckCircle2 className="w-3 h-3" />}
                        >
                          Resolve
                        </Button>
                        <Button
                          variant="neutral"
                          size="xs"
                          disabled={actionLoading}
                          onClick={() =>
                            onReviewAlert(alert.id, 'dismiss', reviewNotes[alert.id])
                          }
                          leftIcon={<XCircle className="w-3 h-3" />}
                        >
                          Dismiss
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Player Fraud & Deposit History Dialog */}
      <Dialog
        isOpen={Boolean(playerHistory || historyError)}
        onClose={() => {
          setPlayerHistory(null);
          setHistoryError(null);
        }}
        size="lg"
        title={
          playerHistory
            ? `Player Security & Deposit History — ${playerHistory.profile.displayName} (@${playerHistory.profile.username})`
            : 'Player Security History'
        }
        subtitle={
          playerHistory
            ? `Current Balance: ${playerHistory.profile.balanceETB.toFixed(2)} ETB · Status: ${playerHistory.profile.accountStatus} · 24h Signals (Fail/MM/Dup/Tamper): ${playerHistory.profile.failedAttempts24h}/${playerHistory.profile.mismatchAttempts24h}/${playerHistory.profile.duplicateAttempts24h}/${playerHistory.profile.manipulatedAttempts24h}`
            : undefined
        }
        footer={
          <Button
            variant="neutral"
            size="sm"
            onClick={() => {
              setPlayerHistory(null);
              setHistoryError(null);
            }}
          >
            Close
          </Button>
        }
      >
        <DialogBody className="text-xs">
          {historyError && (
            <div className="p-3 rounded-xl bg-[#fef2f2] border border-[#fecaca] text-[#991b1b]">
              {historyError}
            </div>
          )}

          {playerHistory && (
            <>
              <div>
                <h5 className="font-display text-xs font-bold text-[#171717] mb-2">
                  Recent Deposit Attempts ({playerHistory.deposits.length})
                </h5>
                {playerHistory.deposits.length === 0 ? (
                  <div className="text-xs text-[#737370]">No deposit attempts recorded.</div>
                ) : (
                  <div className="border border-[#e5e5e3] rounded-xl overflow-hidden divide-y divide-[#e5e5e3]">
                    {playerHistory.deposits.slice(0, 15).map((dep) => (
                      <div
                        key={dep.id}
                        className="p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                      >
                        <div>
                          <span className="font-bold text-[#171717]">{dep.provider}</span> ·{' '}
                          <span className="font-mono text-[#525250]">
                            {dep.transactionReference}
                          </span>
                          <div className="text-[#737370] font-mono tabular-nums">
                            Declared {dep.declaredAmountETB.toFixed(2)} ETB
                            {dep.verifiedAmountETB !== undefined
                              ? ` · Verified ${dep.verifiedAmountETB.toFixed(2)} ETB`
                              : ''}
                            {dep.failureReason ? ` · ${dep.failureReason}` : ''}
                          </div>
                        </div>
                        <div className="text-right">
                          <Badge variant="neutral">{dep.depositStatus}</Badge>
                          <div className="text-[10px] font-mono tabular-nums text-[#737370] mt-0.5">
                            {new Date(dep.submittedAt).toLocaleString()}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h5 className="font-display text-xs font-bold text-[#171717] mb-2">
                  Security &amp; Fraud Alerts ({playerHistory.alerts.length})
                </h5>
                {playerHistory.alerts.length === 0 ? (
                  <div className="text-xs text-[#737370]">No fraud alerts recorded.</div>
                ) : (
                  <div className="border border-[#e5e5e3] rounded-xl overflow-hidden divide-y divide-[#e5e5e3]">
                    {playerHistory.alerts.slice(0, 15).map((a) => (
                      <div key={a.id} className="p-2.5 text-[11px] space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[#171717]">
                            {ALERT_TYPE_LABELS[a.alertType] || a.alertType} ({a.severity} ·{' '}
                            {a.status})
                          </span>
                          <span className="text-[10px] font-mono tabular-nums text-[#737370]">
                            {new Date(a.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <div className="text-[#525250]">{a.reason}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h5 className="font-display text-xs font-bold text-[#171717] mb-2">
                  Payment &amp; Admin Audit Events ({playerHistory.auditEvents.length})
                </h5>
                {playerHistory.auditEvents.length === 0 ? (
                  <div className="text-xs text-[#737370]">No audit events recorded.</div>
                ) : (
                  <div className="border border-[#e5e5e3] rounded-xl overflow-hidden divide-y divide-[#e5e5e3]">
                    {playerHistory.auditEvents.slice(0, 15).map((ev) => (
                      <div key={ev.id} className="p-2.5 text-[11px] space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-[#171717]">{ev.eventType}</span>
                          <span className="text-[10px] font-mono tabular-nums text-[#737370]">
                            {new Date(ev.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <div className="text-[#525250]">{ev.details}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </DialogBody>
      </Dialog>

      {/* Risk Control / Escalation Confirmation Dialog */}
      <Dialog
        isOpen={Boolean(riskModal)}
        onClose={() => setRiskModal(null)}
        size="sm"
        title={
          riskModal
            ? riskModal.mode === 'restrict'
              ? 'Temporary Financial Restriction'
              : riskModal.mode === 'unrestrict'
              ? 'Remove Financial Restriction'
              : riskModal.mode === 'escalate_alert'
              ? 'Escalate Fraud Alert'
              : 'Escalate Player Risk Review'
            : ''
        }
      >
        {riskModal && (
          <form onSubmit={handleRiskControlSubmit}>
            <DialogBody className="text-xs">
              <div className="p-3 rounded-xl bg-[#fafafa] border border-[#e5e5e3]">
                <div className="text-[11px] text-[#737370]">Target Account</div>
                <div className="font-bold text-[#171717] mt-0.5">{riskModal.playerLabel}</div>
              </div>

              {ctrlError && (
                <div className="p-3 rounded-xl bg-[#fef2f2] border border-[#fecaca] text-[#991b1b] font-medium">
                  {ctrlError}
                </div>
              )}

              {riskModal.mode === 'restrict' && (
                <>
                  <Select
                    label="Restriction Scope"
                    required
                    value={ctrlScope}
                    onChange={(e) =>
                      setCtrlScope(e.target.value as 'DEPOSIT' | 'WITHDRAWAL' | 'BOTH')
                    }
                    options={[
                      { value: 'DEPOSIT', label: 'Restrict Deposits Only' },
                      { value: 'WITHDRAWAL', label: 'Restrict Withdrawals Only' },
                      { value: 'BOTH', label: 'Restrict Both Deposits & Withdrawals' },
                    ]}
                  />

                  <Select
                    label="Expiration Duration (Optional)"
                    value={ctrlExpiryType}
                    onChange={(e) =>
                      setCtrlExpiryType(
                        e.target.value as
                          | '15'
                          | '60'
                          | '1440'
                          | '10080'
                          | 'custom'
                          | 'indefinite'
                      )
                    }
                    options={[
                      { value: '15', label: '15 minutes' },
                      { value: '60', label: '1 hour' },
                      { value: '1440', label: '24 hours' },
                      { value: '10080', label: '7 days' },
                      { value: 'custom', label: 'Custom expiration date & time' },
                      { value: 'indefinite', label: 'Until manually removed by admin' },
                    ]}
                  />

                  {ctrlExpiryType === 'custom' && (
                    <Input
                      label="Expiration Date & Time"
                      type="datetime-local"
                      required
                      tabular
                      value={ctrlCustomDatetime}
                      onChange={(e) => setCtrlCustomDatetime(e.target.value)}
                    />
                  )}
                </>
              )}

              {(riskModal.mode === 'escalate' || riskModal.mode === 'escalate_alert') && (
                <div className="p-3 rounded-xl bg-[#fdf2f6] border border-[#f4c4d6] text-[#8a1c47] text-xs leading-relaxed">
                  Escalating flags this account for senior compliance review. Player accounts are{' '}
                  <strong>never permanently banned</strong> automatically or by escalation.
                </div>
              )}

              {riskModal.mode === 'escalate' && (
                <Select
                  label="Optional 1-Hour Temporary Hold During Review"
                  value={ctrlHoldScope}
                  onChange={(e) =>
                    setCtrlHoldScope(
                      e.target.value as 'NONE' | 'DEPOSIT' | 'WITHDRAWAL' | 'BOTH'
                    )
                  }
                  options={[
                    { value: 'NONE', label: 'Flag & Escalate Only (No Financial Hold)' },
                    { value: 'WITHDRAWAL', label: 'Also Hold Withdrawals for 60m' },
                    { value: 'DEPOSIT', label: 'Also Hold Deposits for 60m' },
                    { value: 'BOTH', label: 'Also Hold Deposits & Withdrawals for 60m' },
                  ]}
                />
              )}

              <Textarea
                label="Mandatory Reason (min 3 characters)"
                rows={3}
                required
                minLength={3}
                value={ctrlReason}
                onChange={(e) => setCtrlReason(e.target.value)}
                placeholder="Enter clear compliance or administrative reason..."
              />

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#fafafa] border border-[#e5e5e3] cursor-pointer">
                <input
                  type="checkbox"
                  checked={ctrlConfirm}
                  onChange={(e) => setCtrlConfirm(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#8a6e0b] cursor-pointer"
                />
                <span className="text-xs font-semibold text-[#171717]">
                  I confirm this financial risk action and want it permanently recorded in the admin audit log.
                </span>
              </label>

              <DialogFooter className="-mx-4 -mb-4 sm:-mx-5 sm:-mb-5 mt-2">
                <Button
                  variant="neutral"
                  size="sm"
                  onClick={() => setRiskModal(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant={
                    riskModal.mode === 'unrestrict'
                      ? 'success'
                      : riskModal.mode === 'restrict'
                      ? 'warning'
                      : 'secondary'
                  }
                  size="sm"
                  loading={actionLoading}
                  disabled={actionLoading || !ctrlConfirm}
                >
                  {actionLoading ? 'Applying...' : 'Confirm Action'}
                </Button>
              </DialogFooter>
            </DialogBody>
          </form>
        )}
      </Dialog>
    </div>
  );
}
