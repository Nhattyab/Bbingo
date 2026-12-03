import React, { useState, useEffect, useCallback } from 'react';
import {
  Smartphone,
  Building2,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  Clock,
  Ban,
  ArrowRight,
  Edit3,
  Send,
  Lock,
  Loader2,
} from 'lucide-react';
import type {
  PlayerRiskRestrictionInfo,
  Wallet,
  WithdrawalLimitsConfig,
  WithdrawalRequest,
  WithdrawalRequestStatus,
} from '../../types/wallet';
import { authFetch } from '../../utils/apiClient';
import { Badge, Button, Card, Dialog, DialogBody, Input } from '../ui';
import type { BadgeRole } from '../../design-system/tokens';

interface WithdrawPanelProps {
  userId: string;
  availableBalance: number;
  reservedBalance: number;
  withdrawals: WithdrawalRequest[];
  loadingWithdrawals: boolean;
  onNotifySuccess: (msg: string) => void;
  onNotifyError: (msg: string) => void;
  onWalletUpdated: (wallet: Wallet) => void;
  onCancelPendingWithdrawal: (withdrawalId: string) => Promise<void>;
  actionBusy: boolean;
}

const WITHDRAWAL_STATUS_META: Record<
  WithdrawalRequestStatus,
  { label: string; variant: BadgeRole }
> = {
  PENDING: { label: 'Pending', variant: 'warning' },
  UNDER_REVIEW: { label: 'Under Review', variant: 'primary' },
  APPROVED: { label: 'Approved', variant: 'primary' },
  PROCESSING_PAYMENT: { label: 'Processing Payment', variant: 'secondary' },
  PAID: { label: 'Paid', variant: 'success' },
  COMPLETED: { label: 'Paid', variant: 'success' },
  REJECTED: { label: 'Rejected', variant: 'danger' },
  FAILED: { label: 'Failed', variant: 'danger' },
  CANCELLED: { label: 'Cancelled', variant: 'neutral' },
};

function formatETB(value: number): string {
  return `${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ETB`;
}

function normalizeTelebirrPhoneInput(raw: string): string {
  const cleaned = raw.trim().replace(/[\s()-]/g, '');
  if (/^\+251(9|7)\d{8}$/.test(cleaned)) {
    return `0${cleaned.slice(4)}`;
  }
  if (/^251(9|7)\d{8}$/.test(cleaned)) {
    return `0${cleaned.slice(3)}`;
  }
  return cleaned;
}

function isValidTelebirrPhone(raw: string): boolean {
  const norm = normalizeTelebirrPhoneInput(raw);
  return /^0(9|7)\d{8}$/.test(norm);
}

function normalizeCbeAccountInput(raw: string): string {
  return raw.trim().replace(/[\s-]/g, '');
}

function isValidCbeAccount(raw: string): boolean {
  const cleaned = normalizeCbeAccountInput(raw);
  return /^\d{10,16}$/.test(cleaned) && !/^0+$/.test(cleaned) && !/^(\d)\1+$/.test(cleaned);
}

export const WithdrawPanel: React.FC<WithdrawPanelProps> = ({
  userId,
  availableBalance,
  reservedBalance,
  withdrawals,
  loadingWithdrawals,
  onNotifySuccess,
  onNotifyError,
  onWalletUpdated,
  onCancelPendingWithdrawal,
  actionBusy,
}) => {
  const [limits, setLimits] = useState<WithdrawalLimitsConfig>({
    currency: 'ETB',
    supportedCurrencies: ['ETB'],
    minWithdrawalETB: 100,
    maxWithdrawalETB: 25000,
    supportedProviders: ['TELEBIRR', 'CBE'],
  });
  const [withdrawalsEnabled, setWithdrawalsEnabled] = useState(true);
  const [allowance, setAllowance] = useState<{
    dailyUsedETB: number;
    dailyRemainingETB: number;
    pendingWithdrawalsCount: number;
    pendingWithdrawalsETB: number;
    restriction?: PlayerRiskRestrictionInfo;
  } | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(true);

  const [provider, setProvider] = useState<'TELEBIRR' | 'CBE'>('TELEBIRR');
  const [amountInput, setAmountInput] = useState('');
  const [destinationAccount, setDestinationAccount] = useState('');
  const [accountHolderName, setAccountHolderName] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [step, setStep] = useState<'form' | 'review'>('form');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submissionKey, setSubmissionKey] = useState<string>(() => `wd-req-${Date.now()}`);
  const [cancelTarget, setCancelTarget] = useState<WithdrawalRequest | null>(null);

  const loadConfig = useCallback(async () => {
    if (!userId) return;
    setLoadingConfig(true);
    try {
      const res = await authFetch('/api/wallet/withdrawal-config');
      if (res.ok) {
        const data = await res.json();
        if (data.limits) {
          setLimits(data.limits);
          if (typeof data.limits.withdrawalsEnabled === 'boolean') {
            setWithdrawalsEnabled(data.limits.withdrawalsEnabled);
          }
        }
        if (typeof data.withdrawalsEnabled === 'boolean') {
          setWithdrawalsEnabled(data.withdrawalsEnabled);
        }
        if (data.allowance) {
          setAllowance(data.allowance);
        }
      }
    } catch {
      // Fallback defaults already set; backend enforces authoritatively
    } finally {
      setLoadingConfig(false);
    }
  }, [userId]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const parsedAmount = parseFloat(amountInput);

  const normalizedDest =
    provider === 'TELEBIRR'
      ? normalizeTelebirrPhoneInput(destinationAccount)
      : normalizeCbeAccountInput(destinationAccount);

  const restriction = allowance?.restriction;
  const isWithdrawalRestricted = Boolean(
    restriction &&
      (restriction.scope === 'WITHDRAWAL' || restriction.scope === 'BOTH') &&
      (!restriction.expiresAt || restriction.expiresAt > Date.now())
  );

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!withdrawalsEnabled) {
      setFormError('Withdrawals are temporarily paused by an administrator.');
      return;
    }

    if (isWithdrawalRestricted && restriction) {
      setFormError(
        `Withdrawals are temporarily restricted${
          restriction.reason ? `: ${restriction.reason}` : '.'
        }${
          restriction.expiresAt
            ? ` Active until ${new Date(restriction.expiresAt).toLocaleString()}.`
            : ''
        }`
      );
      return;
    }

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError('Enter a valid positive withdrawal amount in ETB.');
      return;
    }
    if (parsedAmount < limits.minWithdrawalETB) {
      setFormError(`Minimum withdrawal amount is ${formatETB(limits.minWithdrawalETB)}.`);
      return;
    }
    if (parsedAmount > limits.maxWithdrawalETB) {
      setFormError(`Maximum withdrawal amount per request is ${formatETB(limits.maxWithdrawalETB)}.`);
      return;
    }
    if (parsedAmount > availableBalance) {
      setFormError(
        `Insufficient available balance (${formatETB(availableBalance)}). Reserved balance cannot be withdrawn.`
      );
      return;
    }
    if (provider === 'TELEBIRR' && !isValidTelebirrPhone(destinationAccount)) {
      setFormError('Enter a valid Ethiopian Telebirr number (e.g., 0912345678 or +251912345678).');
      return;
    }
    if (provider === 'CBE' && !isValidCbeAccount(destinationAccount)) {
      setFormError('Enter a valid CBE bank account number (10 to 16 digits, e.g., 1000123456789).');
      return;
    }
    const cleanName = accountHolderName.trim().replace(/\s+/g, ' ');
    const letterCount = (cleanName.match(/\p{L}/gu) || []).length;
    if (cleanName.length < 2 || cleanName.length > 100 || letterCount < 2) {
      setFormError('Enter a valid recipient account holder name (2 to 100 letters).');
      return;
    }

    if (allowance && parsedAmount > allowance.dailyRemainingETB) {
      setFormError(
        `Daily withdrawal limit exceeded. Remaining allowance today: ${formatETB(allowance.dailyRemainingETB)}.`
      );
      return;
    }

    setSubmissionKey(`wd-req-${userId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    setStep('review');
  };

  const handleConfirmWithdrawal = async () => {
    if (submitting) return;
    setFormError(null);
    setSubmitting(true);

    try {
      const cleanName = accountHolderName.trim().replace(/\s+/g, ' ');

      const res = await authFetch('/api/wallet/withdraw', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': submissionKey,
        },
        body: JSON.stringify({
          provider,
          amount: Math.round(parsedAmount * 100) / 100,
          destinationAccount: normalizedDest,
          telebirrPhone: normalizedDest,
          accountHolderName: cleanName,
          currency: 'ETB',
          description: noteInput.trim() || undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.restriction) {
          setAllowance((prev) => ({
            dailyUsedETB: prev?.dailyUsedETB ?? 0,
            dailyRemainingETB: prev?.dailyRemainingETB ?? 0,
            pendingWithdrawalsCount: prev?.pendingWithdrawalsCount ?? 0,
            pendingWithdrawalsETB: prev?.pendingWithdrawalsETB ?? 0,
            restriction: data.restriction as PlayerRiskRestrictionInfo,
          }));
        }
        throw new Error(data.error || 'Failed to submit withdrawal request.');
      }

      if (data.wallet) {
        onWalletUpdated(data.wallet);
      }
      onNotifySuccess(
        `Withdrawal request submitted for ${formatETB(data.withdrawal?.amount ?? parsedAmount)} via ${provider} (${normalizedDest}). Funds are reserved pending admin verification and transfer.`
      );

      setAmountInput('');
      setDestinationAccount('');
      setAccountHolderName('');
      setNoteInput('');
      setStep('form');
      void loadConfig();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to submit withdrawal request.';
      setFormError(msg);
      onNotifyError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const maxWithdrawable = Math.max(0, Math.min(availableBalance, limits.maxWithdrawalETB));
  const roundedAmount = Number.isFinite(parsedAmount) ? Math.round(parsedAmount * 100) / 100 : 0;
  const isAmountValid =
    Number.isFinite(roundedAmount) &&
    roundedAmount >= limits.minWithdrawalETB &&
    roundedAmount <= limits.maxWithdrawalETB &&
    roundedAmount <= availableBalance;

  const providersAvailable = limits.supportedProviders?.length
    ? limits.supportedProviders
    : (['TELEBIRR', 'CBE'] as ('TELEBIRR' | 'CBE')[]);

  return (
    <>
      <Card padding="md" className="space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] pb-3.5">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-display text-sm sm:text-base font-bold text-[#0F172A]">
                Withdraw Funds (ETB)
              </h3>
              <Badge variant="secondary" size="sm" icon={<Smartphone className="w-3 h-3" />}>
                Telebirr &amp; CBE Payouts
              </Badge>
            </div>
            <p className="text-xs text-[#64748B] mt-1">
              Requested funds move immediately to Reserved Balance and are paid after administrator approval.
            </p>
          </div>
        </div>

        {!withdrawalsEnabled && (
          <div
            role="alert"
            className="bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] rounded-xl px-3.5 py-2.5 flex items-start gap-2.5 text-xs font-medium"
          >
            <AlertCircle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
            <span>
              New withdrawal requests are temporarily paused by an administrator. Existing requests continue to be processed below.
            </span>
          </div>
        )}

        {isWithdrawalRestricted && restriction && (
          <div
            role="alert"
            className="bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] rounded-xl px-3.5 py-2.5 flex items-start gap-2.5 text-xs"
          >
            <Lock className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-display font-bold">
                Withdrawals Temporarily Restricted ({restriction.scope})
              </div>
              <div>
                {restriction.reason || 'Your account has a temporary withdrawal hold for financial review.'}
              </div>
              <div className="text-[11px] font-mono tabular-nums">
                {restriction.expiresAt
                  ? `Expires: ${new Date(restriction.expiresAt).toLocaleString()}`
                  : 'Active until lifted by an administrator'}
              </div>
            </div>
          </div>
        )}

        {/* Form Error Banner */}
        {formError && (
          <div
            role="alert"
            className="bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] rounded-xl px-3.5 py-2.5 flex items-start gap-2.5 text-xs font-medium"
          >
            <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
            <span>{formError}</span>
          </div>
        )}

        {/* Step 1: Entry Form vs Step 2: Review Details */}
        {step === 'form' ? (
          <form onSubmit={handleReviewSubmit} className="space-y-4">
            <div>
              <span className="block font-display text-xs font-semibold text-[#0F172A] mb-1.5">
                Payout Method <span className="text-[#DC2626]">*</span>
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {providersAvailable.includes('TELEBIRR') && (
                  <button
                    type="button"
                    onClick={() => {
                      setProvider('TELEBIRR');
                      setDestinationAccount('');
                      setFormError(null);
                    }}
                    className={`min-h-[44px] px-3.5 py-2.5 rounded-xl border text-xs font-display font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                      provider === 'TELEBIRR'
                        ? 'bg-[#f5f3ff] border-[#7C3AED] text-[#5b21b6]'
                        : 'bg-[#F8FAFC] border-[#CBD5E1] text-[#475569] hover:bg-[#F1F5F9]'
                    }`}
                  >
                    <Smartphone className="w-4 h-4 shrink-0" />
                    <span>Telebirr Mobile Wallet</span>
                  </button>
                )}
                {providersAvailable.includes('CBE') && (
                  <button
                    type="button"
                    onClick={() => {
                      setProvider('CBE');
                      setDestinationAccount('');
                      setFormError(null);
                    }}
                    className={`min-h-[44px] px-3.5 py-2.5 rounded-xl border text-xs font-display font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                      provider === 'CBE'
                        ? 'bg-[#f5f3ff] border-[#7C3AED] text-[#5b21b6]'
                        : 'bg-[#F8FAFC] border-[#CBD5E1] text-[#475569] hover:bg-[#F1F5F9]'
                    }`}
                  >
                    <Building2 className="w-4 h-4 shrink-0" />
                    <span>Commercial Bank of Ethiopia (CBE)</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="wd-amount" className="font-display text-xs font-semibold text-[#0F172A]">
                    Withdrawal Amount (ETB) <span className="text-[#DC2626]">*</span>
                  </label>
                  <button
                    type="button"
                    disabled={maxWithdrawable < limits.minWithdrawalETB}
                    onClick={() => {
                      setAmountInput(maxWithdrawable.toFixed(2));
                      setFormError(null);
                    }}
                    className="text-[11px] font-display font-semibold text-[#7C3AED] hover:text-[#5b21b6] disabled:text-[#64748B] cursor-pointer"
                  >
                    Use Max ({formatETB(maxWithdrawable)})
                  </button>
                </div>
                <Input
                  id="wd-amount"
                  type="number"
                  step="0.01"
                  min={limits.minWithdrawalETB}
                  max={limits.maxWithdrawalETB}
                  required
                  tabular
                  value={amountInput}
                  onChange={(e) => {
                    setAmountInput(e.target.value);
                    setFormError(null);
                  }}
                  placeholder={`${limits.minWithdrawalETB.toFixed(2)} - ${limits.maxWithdrawalETB.toFixed(2)}`}
                  rightAddon={<span className="text-xs font-mono font-bold text-[#64748B]">ETB</span>}
                  hint={
                    loadingConfig
                      ? 'Loading configured limits...'
                      : `Min ${formatETB(limits.minWithdrawalETB)} · Max ${formatETB(limits.maxWithdrawalETB)}${
                          limits.dailyWithdrawalLimitETB
                            ? ` · Daily ${formatETB(limits.dailyWithdrawalLimitETB)}`
                            : ''
                        }${
                          allowance
                            ? ` (${formatETB(allowance.dailyRemainingETB)} left today)`
                            : ''
                        }`
                  }
                />
              </div>

              <Input
                id="wd-dest"
                type="text"
                required
                tabular
                label={
                  provider === 'TELEBIRR'
                    ? 'Telebirr Phone / Wallet Number'
                    : 'CBE Bank Account Number'
                }
                value={destinationAccount}
                onChange={(e) => {
                  setDestinationAccount(e.target.value);
                  setFormError(null);
                }}
                placeholder={
                  provider === 'TELEBIRR' ? 'e.g. 0912345678 or +251912345678' : 'e.g. 1000123456789'
                }
                hint={
                  provider === 'TELEBIRR'
                    ? 'Ethiopian Telebirr mobile number (09XXXXXXXX or 07XXXXXXXX)'
                    : '10 to 16 digit Commercial Bank of Ethiopia account number'
                }
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <Input
                id="wd-name"
                type="text"
                required
                minLength={2}
                maxLength={100}
                label={
                  provider === 'TELEBIRR'
                    ? 'Telebirr Account Holder Name'
                    : 'CBE Account Holder Name'
                }
                value={accountHolderName}
                onChange={(e) => {
                  setAccountHolderName(e.target.value);
                  setFormError(null);
                }}
                placeholder={`Full registered name on ${provider}`}
              />

              <Input
                id="wd-note"
                type="text"
                maxLength={140}
                label="Optional Note"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="Optional note for payout review"
              />
            </div>

            <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3 flex items-start gap-2.5 text-xs text-[#475569]">
              <Lock className="w-4 h-4 text-[#64748B] shrink-0 mt-0.5" />
              <div>
                When you submit, the requested ETB amount moves atomically from{' '}
                <strong className="text-[#0F172A]">Available Balance</strong> to{' '}
                <strong className="text-[#0F172A]">Reserved Balance</strong> while administrators verify and transfer funds to your {provider} account.
              </div>
            </div>

            <div className="flex items-center justify-end">
              <Button
                type="submit"
                variant="secondary"
                size="md"
                disabled={
                  !withdrawalsEnabled ||
                  isWithdrawalRestricted ||
                  availableBalance < limits.minWithdrawalETB
                }
                rightIcon={<ArrowRight className="w-4 h-4" />}
              >
                {!withdrawalsEnabled
                  ? 'Withdrawals Paused'
                  : isWithdrawalRestricted
                  ? 'Withdrawals Restricted'
                  : 'Review Withdrawal Details'}
              </Button>
            </div>
          </form>
        ) : (
          <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-[#7C3AED]" />
                <h4 className="font-display text-sm font-bold text-[#0F172A]">
                  Review Withdrawal Request
                </h4>
              </div>
              <Badge variant="secondary" size="sm">
                {provider} (ETB)
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="bg-white rounded-lg border border-[#E2E8F0] p-3">
                <div className="text-[11px] text-[#64748B]">Withdrawal Amount</div>
                <div className="text-base font-bold font-mono tabular-nums text-[#7C3AED] mt-0.5">
                  {formatETB(roundedAmount)}
                </div>
              </div>
              <div className="bg-white rounded-lg border border-[#E2E8F0] p-3">
                <div className="text-[11px] text-[#64748B]">{provider} Recipient</div>
                <div className="text-sm font-bold font-mono tabular-nums text-[#0F172A] mt-0.5">
                  {normalizedDest}
                </div>
                <div className="text-[11px] text-[#475569]">{accountHolderName.trim()}</div>
              </div>
              <div className="bg-white rounded-lg border border-[#E2E8F0] p-3">
                <div className="text-[11px] text-[#64748B]">Available Balance Impact</div>
                <div className="text-xs font-mono tabular-nums font-bold text-[#0F172A] mt-0.5">
                  {formatETB(availableBalance)} →{' '}
                  <span className={isAmountValid ? 'text-[#16A34A]' : 'text-[#DC2626]'}>
                    {formatETB(Math.max(0, availableBalance - roundedAmount))}
                  </span>
                </div>
              </div>
              <div className="bg-white rounded-lg border border-[#E2E8F0] p-3">
                <div className="text-[11px] text-[#64748B]">Reserved Balance Impact</div>
                <div className="text-xs font-mono tabular-nums font-bold text-[#D97706] mt-0.5">
                  {formatETB(reservedBalance)} → {formatETB(reservedBalance + roundedAmount)}
                </div>
              </div>
            </div>

            {noteInput.trim() && (
              <div className="text-xs text-[#475569] bg-white border border-[#E2E8F0] rounded-lg px-3 py-2">
                <span className="font-semibold text-[#0F172A]">Note:</span> {noteInput.trim()}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <Button
                variant="outline"
                size="md"
                disabled={submitting}
                onClick={() => setStep('form')}
                leftIcon={<Edit3 className="w-3.5 h-3.5" />}
              >
                Edit Details
              </Button>

              <Button
                variant="success"
                size="md"
                loading={submitting}
                onClick={handleConfirmWithdrawal}
                leftIcon={<Send className="w-4 h-4" />}
              >
                {submitting ? 'Reserving & Submitting...' : 'Confirm & Submit Request'}
              </Button>
            </div>
          </div>
        )}

        {/* Withdrawal Requests List */}
        <div className="space-y-3 pt-3 border-t border-[#E2E8F0]">
          <div className="flex items-center justify-between">
            <h4 className="font-display text-xs font-bold text-[#0F172A]">
              My Withdrawal Requests
            </h4>
            <span className="text-[11px] text-[#64748B] font-mono tabular-nums">
              {withdrawals.length} record(s)
            </span>
          </div>

          {loadingWithdrawals ? (
            <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-center gap-2 text-xs text-[#475569]">
              <Loader2 className="w-4 h-4 animate-spin text-[#7C3AED]" />
              <span>Loading withdrawal requests...</span>
            </div>
          ) : withdrawals.length === 0 ? (
            <div className="p-6 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-center space-y-1.5">
              <Clock className="w-6 h-6 text-[#64748B] mx-auto" />
              <div className="font-display text-xs font-bold text-[#0F172A]">
                No withdrawal requests yet
              </div>
              <p className="text-[11px] text-[#64748B]">
                Submitted Telebirr or CBE withdrawal requests and their live payout status will appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-xl overflow-hidden">
              {withdrawals.map((wd) => {
                const statusMeta = WITHDRAWAL_STATUS_META[wd.status] || WITHDRAWAL_STATUS_META.PENDING;
                const payoutRef = wd.outgoingPaymentRef || wd.outgoingTelebirrRef;
                const method = wd.provider || 'TELEBIRR';
                return (
                  <div
                    key={wd.id}
                    className="p-3.5 bg-white flex flex-wrap items-start justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold tabular-nums text-sm text-[#0F172A]">
                          {formatETB(wd.amount)}
                        </span>
                        <Badge variant={statusMeta.variant} size="sm">
                          {statusMeta.label}
                        </Badge>
                        <span className="text-[11px] font-mono text-[#64748B]">
                          {method} · #{wd.id.slice(0, 12)}
                        </span>
                      </div>

                      <div className="text-[11px] text-[#475569] flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-[#0F172A] font-mono tabular-nums">
                          {wd.destinationAccount || wd.telebirrPhone || wd.destination}
                        </span>
                        {wd.accountHolderName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{wd.accountHolderName}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {new Date(wd.createdAt).toLocaleString()}
                        </span>
                      </div>

                      {payoutRef && (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-[#166534] font-mono text-[11px] font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                          <span>{method} Ref: {payoutRef}</span>
                          {wd.paidAt && (
                            <span className="font-sans font-normal">
                              ({new Date(wd.paidAt).toLocaleString()})
                            </span>
                          )}
                        </div>
                      )}

                      {(wd.rejectionReason || wd.failureReason || wd.reviewNote) &&
                        wd.status !== 'PAID' &&
                        wd.status !== 'COMPLETED' && (
                          <div
                            className={`text-[11px] ${
                              wd.status === 'REJECTED' || wd.status === 'FAILED'
                                ? 'text-[#991B1B] font-medium'
                                : 'text-[#475569]'
                            }`}
                          >
                            {wd.status === 'REJECTED'
                              ? `Rejection reason: ${wd.rejectionReason || wd.reviewNote}`
                              : wd.status === 'FAILED'
                              ? `Failure reason: ${wd.failureReason || wd.reviewNote}`
                              : `Note: ${wd.reviewNote}`}
                          </div>
                        )}
                    </div>

                    {wd.status === 'PENDING' && (
                      <Button
                        variant="danger"
                        size="xs"
                        disabled={actionBusy}
                        onClick={() => setCancelTarget(wd)}
                        leftIcon={<Ban className="w-3.5 h-3.5" />}
                      >
                        Cancel Hold
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Card>

      {/* Cancel Withdrawal Confirmation Dialog */}
      <Dialog
        isOpen={Boolean(cancelTarget)}
        onClose={() => !actionBusy && setCancelTarget(null)}
        size="sm"
        title="Cancel Pending Withdrawal"
        subtitle="Release reserved ETB back to your available balance"
        headerIcon={<Ban className="w-4 h-4 text-[#DC2626]" />}
        footer={
          <>
            <Button
              variant="neutral"
              size="sm"
              disabled={actionBusy}
              onClick={() => setCancelTarget(null)}
            >
              Keep Request
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={actionBusy}
              onClick={async () => {
                if (!cancelTarget) return;
                await onCancelPendingWithdrawal(cancelTarget.id);
                setCancelTarget(null);
              }}
            >
              Confirm Cancel
            </Button>
          </>
        }
      >
        {cancelTarget && (
          <DialogBody className="space-y-3 text-xs text-[#475569]">
            <p className="leading-relaxed">
              Are you sure you want to cancel your pending{' '}
              <strong className="text-[#0F172A]">{cancelTarget.provider || 'TELEBIRR'}</strong>{' '}
              withdrawal request for{' '}
              <strong className="font-mono tabular-nums text-[#0F172A]">
                {formatETB(cancelTarget.amount)}
              </strong>
              ?
            </p>
            <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] font-mono tabular-nums text-[11px] text-[#0F172A]">
              Destination: {cancelTarget.destinationAccount || cancelTarget.telebirrPhone || cancelTarget.destination}
            </div>
          </DialogBody>
        )}
      </Dialog>
    </>
  );
};
