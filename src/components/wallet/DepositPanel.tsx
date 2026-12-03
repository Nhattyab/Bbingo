import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Smartphone,
  Building2,
  Copy,
  Check,
  Sparkles,
  Send,
  AlertCircle,
  ShieldCheck,
  Clock,
  RefreshCw,
  Lock,
  Loader2,
} from 'lucide-react';
import type {
  DepositProvider,
  ReceivingAccount,
  DepositLimitsConfig,
  ExtractedSmsDetails,
  DepositRequest,
  Wallet,
} from '../../types/wallet';
import { authFetch } from '../../utils/apiClient';
import { Badge, Button, Card, Input, Textarea } from '../ui';
import type { BadgeRole } from '../../design-system/tokens';

interface DepositPanelProps {
  userId: string;
  onNotifySuccess: (msg: string) => void;
  onNotifyError: (msg: string) => void;
  onWalletCredited?: (wallet: Wallet) => void;
}

const PROVIDER_META: Record<
  DepositProvider,
  { name: string; shortName: string; numberLabel: string; appHint: string }
> = {
  TELEBIRR: {
    name: 'Telebirr',
    shortName: 'Telebirr',
    numberLabel: 'Wallet Number',
    appHint: 'Telebirr App',
  },
  CBE: {
    name: 'Commercial Bank of Ethiopia (CBE)',
    shortName: 'CBE',
    numberLabel: 'Account Number',
    appHint: 'CBE Mobile Banking / Birr App',
  },
};

const DEPOSIT_INSTRUCTIONS: string[] = [
  'Select Telebirr or CBE.',
  'Select an authorized receiving account.',
  'Copy its account or wallet number.',
  'Open the relevant payment application.',
  'Transfer the requested amount.',
  'Return to the Bingo app.',
  'Enter your transaction reference number and transferred ETB amount (or paste the optional payment SMS to auto-fill).',
  'Submit the deposit for verification.',
];

const REQUEST_STATUS_STYLE: Record<
  DepositRequest['status'],
  { label: string; variant: BadgeRole }
> = {
  PENDING: { label: 'Pending', variant: 'warning' },
  VERIFIED: { label: 'Verified & Credited', variant: 'success' },
  DUPLICATE: { label: 'Duplicate', variant: 'danger' },
  RECEIVER_MISMATCH: { label: 'Receiver Mismatch', variant: 'danger' },
  AMOUNT_MISMATCH: { label: 'Amount Mismatch', variant: 'warning' },
  MANUAL_REVIEW: { label: 'Manual Review', variant: 'warning' },
  VERIFYING: { label: 'Verifying', variant: 'primary' },
  PENDING_VERIFICATION: { label: 'Pending', variant: 'warning' },
  UNDER_REVIEW: { label: 'Under Review', variant: 'primary' },
  VERIFIED_AND_RESERVED: { label: 'Verified & Reserved', variant: 'primary' },
  COMPLETION_PENDING: { label: 'Credited (Sync Pending)', variant: 'success' },
  COMPLETED: { label: 'Completed', variant: 'success' },
  REJECTED: { label: 'Rejected', variant: 'danger' },
  FAILED: { label: 'Failed', variant: 'danger' },
  REQUIRES_REVIEW: { label: 'Requires Review', variant: 'warning' },
  CREDITED: { label: 'Completed', variant: 'success' },
};

const OUTCOME_STYLE: Record<
  NonNullable<DepositRequest['verification']>['outcome'],
  { label: string; variant: BadgeRole }
> = {
  VERIFIED_AND_RESERVED: { label: 'VERIFIED AND RESERVED', variant: 'success' },
  PENDING: { label: 'PENDING', variant: 'warning' },
  WRONG_RECIPIENT: { label: 'WRONG RECIPIENT', variant: 'danger' },
  DUPLICATE: { label: 'DUPLICATE', variant: 'danger' },
  AMOUNT_MISMATCH: { label: 'AMOUNT MISMATCH', variant: 'danger' },
  INVALID: { label: 'INVALID', variant: 'danger' },
  UNCONFIRMED: { label: 'UNCONFIRMED', variant: 'warning' },
  VERIFICATION_FAILED: { label: 'VERIFICATION FAILED', variant: 'danger' },
};

function formatETB(value: number): string {
  return `${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ETB`;
}

export const DepositPanel: React.FC<DepositPanelProps> = ({
  userId,
  onNotifySuccess,
  onNotifyError,
  onWalletCredited,
}) => {
  const [provider, setProvider] = useState<DepositProvider>('TELEBIRR');
  const [accounts, setAccounts] = useState<ReceivingAccount[]>([]);
  const [limits, setLimits] = useState<DepositLimitsConfig | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [copiedAccountId, setCopiedAccountId] = useState<string | null>(null);

  const [amountInput, setAmountInput] = useState<string>('');
  const [rawSmsText, setRawSmsText] = useState<string>('');
  const [extracted, setExtracted] = useState<ExtractedSmsDetails | null>(null);
  const [extractDisclaimer, setExtractDisclaimer] = useState<string>('');
  const [confirmedReferenceId, setConfirmedReferenceId] = useState<string>('');
  const lastAutoRefRef = useRef<string>('');
  const lastAutoAmountRef = useRef<string>('');
  const userSelectedProviderRef = useRef<boolean>(false);
  const submitAttemptKeyRef = useRef<{ signature: string; key: string } | null>(null);

  const [depositRequests, setDepositRequests] = useState<DepositRequest[]>([]);
  const [verificationServiceConfigured, setVerificationServiceConfigured] = useState<boolean>(true);
  const [depositsEnabled, setDepositsEnabled] = useState<boolean>(true);
  const [instructions, setInstructions] = useState<string[]>(DEPOSIT_INSTRUCTIONS);
  const [telebirrNote, setTelebirrNote] = useState<string>('');
  const [cbeNote, setCbeNote] = useState<string>('');
  const [checkingRequestId, setCheckingRequestId] = useState<string | null>(null);
  const [loadingConfig, setLoadingConfig] = useState<boolean>(true);
  const [loadingRequests, setLoadingRequests] = useState<boolean>(true);
  const [extracting, setExtracting] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState<{
    restricted: boolean;
    cooldownUntil: number | null;
    reason: string | null;
    remainingSeconds: number;
  } | null>(null);

  const loadConfigAndRequests = useCallback(async () => {
    if (!userId) return;
    setLoadingConfig(true);
    setLoadingRequests(true);
    setLocalError(null);

    try {
      const [cfgRes, reqRes] = await Promise.all([
        authFetch('/api/wallet/deposit-config'),
        authFetch('/api/wallet/deposit-requests'),
      ]);

      if (!cfgRes.ok) {
        const err = await cfgRes.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to load authorized receiving accounts from backend.');
      }
      const cfgData = await cfgRes.json();
      const loadedAccounts: ReceivingAccount[] = Array.isArray(cfgData.accounts)
        ? cfgData.accounts.filter((a: ReceivingAccount) => a.isActive && a.isAuthorized)
        : [];
      setAccounts(loadedAccounts);
      if (cfgData.limits) {
        setLimits(cfgData.limits);
        if (typeof cfgData.limits.depositsEnabled === 'boolean') {
          setDepositsEnabled(cfgData.limits.depositsEnabled);
        }
      }
      if (typeof cfgData.depositsEnabled === 'boolean') {
        setDepositsEnabled(cfgData.depositsEnabled);
      }
      if (Array.isArray(cfgData.depositInstructions) && cfgData.depositInstructions.length > 0) {
        setInstructions(cfgData.depositInstructions);
      }
      if (typeof cfgData.telebirrInstructions === 'string') {
        setTelebirrNote(cfgData.telebirrInstructions);
      }
      if (typeof cfgData.cbeInstructions === 'string') {
        setCbeNote(cfgData.cbeInstructions);
      }
      if (typeof cfgData.verificationServiceConfigured === 'boolean') {
        setVerificationServiceConfigured(cfgData.verificationServiceConfigured);
      }
      if (cfgData.cooldown) {
        setCooldown(cfgData.cooldown);
      }

      if (reqRes.ok) {
        const reqData = await reqRes.json();
        setDepositRequests(Array.isArray(reqData.depositRequests) ? reqData.depositRequests : []);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load deposit settings.';
      setLocalError(message);
      onNotifyError(message);
    } finally {
      setLoadingConfig(false);
      setLoadingRequests(false);
    }
  }, [userId, onNotifyError]);

  useEffect(() => {
    loadConfigAndRequests();
  }, [loadConfigAndRequests]);

  const providerAccounts = accounts.filter((acc) => acc.provider === provider);
  const selectedAccount =
    providerAccounts.find((acc) => acc.id === selectedAccountId) || providerAccounts[0] || null;

  useEffect(() => {
    if (providerAccounts.length > 0) {
      const stillValid = providerAccounts.some((a) => a.id === selectedAccountId);
      if (!stillValid) {
        setSelectedAccountId(providerAccounts[0].id);
      }
    } else {
      setSelectedAccountId('');
    }
  }, [provider, providerAccounts, selectedAccountId]);

  const handleCopyAccount = async (account: ReceivingAccount) => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(account.accountNumber);
      } else {
        const tempInput = document.createElement('input');
        tempInput.value = account.accountNumber;
        document.body.appendChild(tempInput);
        tempInput.select();
        document.execCommand('copy');
        document.body.removeChild(tempInput);
      }
      setCopiedAccountId(account.id);
      setTimeout(() => {
        setCopiedAccountId((prev) => (prev === account.id ? null : prev));
      }, 2200);
    } catch {
      onNotifyError('Could not copy account number automatically. Please copy it manually.');
    }
  };

  const validateAmount = (): { valid: boolean; numericAmount: number | null; error?: string } => {
    const trimmed = amountInput.trim();
    if (!trimmed) {
      return { valid: false, numericAmount: null, error: 'Enter the deposit amount in ETB.' };
    }
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num <= 0) {
      return {
        valid: false,
        numericAmount: null,
        error: 'Deposit amount must be a positive number.',
      };
    }
    if (limits) {
      if (limits.currency !== 'ETB' || !limits.supportedCurrencies.includes('ETB')) {
        return {
          valid: false,
          numericAmount: null,
          error: 'Unsupported currency configured.',
        };
      }
      if (num < limits.minDepositETB) {
        return {
          valid: false,
          numericAmount: num,
          error: `Minimum deposit is ${limits.minDepositETB.toFixed(2)} ETB.`,
        };
      }
      if (num > limits.maxDepositETB) {
        return {
          valid: false,
          numericAmount: num,
          error: `Maximum deposit is ${limits.maxDepositETB.toFixed(2)} ETB.`,
        };
      }
    }
    return { valid: true, numericAmount: Math.round((num + Number.EPSILON) * 100) / 100 };
  };

  const runSmsExtraction = useCallback(
    async (
      smsText: string,
      explicitMode: boolean,
      providerOverride?: DepositProvider,
      preserveManualFields = false
    ) => {
      const trimmed = smsText.trim();
      if (!trimmed) {
        if (explicitMode) {
          setLocalError('Paste a payment SMS message first to auto-fill details, or enter your reference and amount manually above.');
        }
        return;
      }

      const targetProvider = providerOverride || provider;
      const targetProviderAccounts = accounts.filter((acc) => acc.provider === targetProvider);
      const targetAccount =
        targetProviderAccounts.find((acc) => acc.id === selectedAccountId) ||
        targetProviderAccounts[0] ||
        null;

      setExtracting(true);
      if (explicitMode) setLocalError(null);

      try {
        const parsedAmt = Number(amountInput);
        const res = await authFetch('/api/wallet/deposit/extract-sms', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            provider: targetProvider,
            rawSmsText: trimmed,
            amount: Number.isFinite(parsedAmt) && parsedAmt > 0 ? parsedAmt : undefined,
            receivingAccountId: targetAccount?.id,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Failed to extract transaction details from SMS.');
        }

        const details: ExtractedSmsDetails = data.extracted;
        setExtracted(details);
        setExtractDisclaimer(data.disclaimer || '');

        if (!preserveManualFields) {
          if (
            !userSelectedProviderRef.current &&
            !confirmedReferenceId.trim() &&
            details.providerDetected !== 'UNKNOWN' &&
            details.providerConfidence === 'HIGH' &&
            details.providerDetected !== targetProvider
          ) {
            setProvider(details.providerDetected);
          }

          if (details.transactionReference && !details.hasMultipleReferences) {
            const currentRef = confirmedReferenceId.trim().toUpperCase();
            if (explicitMode || !currentRef || currentRef === lastAutoRefRef.current) {
              setConfirmedReferenceId(details.transactionReference);
              lastAutoRefRef.current = details.transactionReference;
            }
          }

          if (details.amount !== null) {
            const nextAmt = details.amount.toFixed(2);
            const currentAmt = amountInput.trim();
            if (explicitMode || !currentAmt || currentAmt === lastAutoAmountRef.current) {
              setAmountInput(nextAmt);
              lastAutoAmountRef.current = nextAmt;
            }
          }
        }
      } catch (err) {
        if (explicitMode) {
          const msg = err instanceof Error ? err.message : 'Unable to extract SMS details.';
          setLocalError(msg);
          onNotifyError(msg);
        }
      } finally {
        setExtracting(false);
      }
    },
    [amountInput, confirmedReferenceId, provider, selectedAccountId, accounts, onNotifyError]
  );

  const handleSelectProvider = (nextProvider: DepositProvider, manual = true) => {
    if (manual) {
      userSelectedProviderRef.current = true;
    }
    setProvider(nextProvider);
    setLocalError(null);
    if (rawSmsText.trim().length >= 12 && extracted) {
      void runSmsExtraction(rawSmsText, false, nextProvider, true);
    }
  };

  const handleSmsChange = (nextText: string) => {
    setRawSmsText(nextText);
    if (extracted) {
      setExtracted(null);
    }
  };

  const handleExtractSms = async () => {
    await runSmsExtraction(rawSmsText, true);
  };

  const handleSubmitForVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setSuccessNotice(null);

    if (!depositsEnabled) {
      setLocalError('Deposits are temporarily paused by an administrator.');
      return;
    }

    if (!selectedAccount) {
      setLocalError('Select an active and authorized receiving account first.');
      return;
    }

    const normalizedRef = confirmedReferenceId.trim().replace(/\s+/g, '').toUpperCase();
    if (!normalizedRef) {
      setLocalError('Enter the transaction reference number to submit for verification.');
      return;
    }

    const amountCheck = validateAmount();
    if (!amountCheck.valid || amountCheck.numericAmount === null) {
      setLocalError(amountCheck.error || 'Enter a valid deposit amount in ETB.');
      return;
    }

    if (submitting) return;
    setSubmitting(true);
    const attemptSignature = `${userId}:${provider}:${selectedAccount.id}:${normalizedRef}:${amountCheck.numericAmount}`;
    if (!submitAttemptKeyRef.current || submitAttemptKeyRef.current.signature !== attemptSignature) {
      const randSuffix =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      submitAttemptKeyRef.current = {
        signature: attemptSignature,
        key: `dep-req-${userId}-${randSuffix}`,
      };
    }
    const idempotencyKey = submitAttemptKeyRef.current.key;

    try {
      const res = await authFetch('/api/wallet/deposit-requests', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          provider,
          receivingAccountId: selectedAccount.id,
          amount: amountCheck.numericAmount,
          currency: limits?.currency || 'ETB',
          rawSmsText: rawSmsText.trim() || undefined,
          confirmedReferenceId: normalizedRef,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 409 || res.status === 400 || res.status === 403 || res.status === 429) {
          submitAttemptKeyRef.current = null;
        }
        if (res.status === 429 && data.depositLockedUntil) {
          setCooldown({
            restricted: true,
            cooldownUntil: Number(data.depositLockedUntil),
            reason: data.error || null,
            remainingSeconds: Number(data.retryAfterSeconds || 60),
          });
        }
        throw new Error(data.error || 'Failed to submit deposit request for verification.');
      }

      submitAttemptKeyRef.current = null;

      if (data.depositRequest) {
        setDepositRequests((prev) => [
          data.depositRequest,
          ...prev.filter((item) => item.id !== data.depositRequest.id),
        ]);
      }

      const isAmountMismatch = data.depositRequest?.status === 'AMOUNT_MISMATCH';
      if (!isAmountMismatch) {
        setAmountInput('');
        setRawSmsText('');
        setExtracted(null);
        setExtractDisclaimer('');
        setConfirmedReferenceId('');
        lastAutoRefRef.current = '';
        lastAutoAmountRef.current = '';
        userSelectedProviderRef.current = false;
      }

      if (data.credited && data.wallet) {
        onWalletCredited?.(data.wallet);
        const creditedAmt = data.depositRequest?.verifiedAmount ?? amountCheck.numericAmount;
        const msg = `Deposit Made Successfully — ${formatETB(creditedAmt)} credited to your ETB wallet.`;
        setSuccessNotice(msg);
        onNotifySuccess(msg);
      } else if (isAmountMismatch) {
        const msg =
          data.depositRequest?.verification?.reason ||
          'Amount does not match the verified transfer. Correct the ETB amount above and resubmit with the same reference.';
        setLocalError(msg);
        onNotifyError(msg);
      } else {
        const statusLabel =
          data.depositRequest?.status?.replace(/_/g, ' ') ||
          data.depositRequest?.verification?.outcome?.replace(/_/g, ' ') ||
          'PENDING';
        onNotifySuccess(
          `Deposit ${data.depositRequest?.confirmedReferenceId || ''} (${formatETB(
            amountCheck.numericAmount
          )}) recorded — Status: ${statusLabel}.`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to submit deposit request.';
      setLocalError(msg);
      onNotifyError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckDepositStatus = async (depositId: string) => {
    setCheckingRequestId(depositId);
    setLocalError(null);
    try {
      const res = await authFetch(`/api/wallet/deposit-requests/${encodeURIComponent(depositId)}/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to check verification status.');
      }
      if (data.depositRequest) {
        setDepositRequests((prev) =>
          prev.map((item) => (item.id === data.depositRequest.id ? data.depositRequest : item))
        );
        if (data.credited && data.wallet) {
          onWalletCredited?.(data.wallet);
        }
        const statusLabel =
          data.depositRequest.status?.replace(/_/g, ' ') ||
          data.depositRequest.verification?.outcome?.replace(/_/g, ' ') ||
          'PENDING';
        const creditedMsg = `Deposit Made Successfully — ${formatETB(
          data.depositRequest.verifiedAmount ?? data.depositRequest.requestedAmount
        )} credited to your wallet.`;
        if (data.credited) {
          setSuccessNotice(creditedMsg);
        }
        onNotifySuccess(
          data.credited ? creditedMsg : `Deposit status updated: ${statusLabel}.`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to check verification status.';
      onNotifyError(msg);
    } finally {
      setCheckingRequestId((prev) => (prev === depositId ? null : prev));
    }
  };

  const amountValidation = amountInput.trim() ? validateAmount() : null;

  return (
    <div className="space-y-4">
      <Card padding="md" className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] pb-3.5">
          <div>
            <h3 className="font-display text-sm sm:text-base font-bold text-[#0F172A]">
              Deposit Funds (ETB)
            </h3>
            <p className="text-xs text-[#64748B] mt-0.5">
              Transfer to an authorized Telebirr or CBE account and submit your transaction reference and amount for backend verification.
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#475569]">
            <Lock className="w-3.5 h-3.5 text-[#172554]" />
            <span>Verification Required Before Credit</span>
          </div>
        </div>

        {/* Policy notice */}
        <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-[#475569]">
          <ShieldCheck className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
          <div className="space-y-1 leading-relaxed">
            <p>
              Submitting a deposit verifies your transaction reference through the backend Verify.ET service.{' '}
              <strong className="text-[#0F172A]">
                Neither manual entries nor pasted SMS text credit your wallet on their own
              </strong>{' '}
              — only verified and exclusively reserved ETB transfers are credited to your balance.
            </p>
            {!verificationServiceConfigured && (
              <p className="text-[#92400E] font-medium">
                External verification service is not yet configured on the server; new deposits are saved safely as PENDING for retry once connected.
              </p>
            )}
          </div>
        </div>

        {!depositsEnabled && (
          <div
            role="alert"
            className="bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] rounded-xl p-3.5 flex items-start gap-2.5 text-xs font-medium"
          >
            <AlertCircle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
            <span>
              New deposits are temporarily paused by an administrator. Previously submitted requests can still be tracked below.
            </span>
          </div>
        )}

        {cooldown?.restricted && (
          <div
            role="alert"
            className="bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] rounded-xl p-3.5 flex items-start gap-2.5 text-xs font-medium"
          >
            <Clock className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-display font-bold">Temporary Deposit Restriction Active</div>
              <p>
                {cooldown.reason || 'Too many verification attempts or mismatches.'} Please wait{' '}
                {Math.max(1, Math.ceil(cooldown.remainingSeconds / 60))} minute(s) before trying again.
              </p>
            </div>
          </div>
        )}

        {successNotice && (
          <div
            role="status"
            className="bg-[#F0FDF4] border border-[#BBF7D0] text-[#166534] rounded-xl p-3.5 flex items-start gap-2.5 text-xs font-semibold"
          >
            <ShieldCheck className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
            <span>{successNotice}</span>
          </div>
        )}

        {localError && (
          <div
            role="alert"
            className="bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] rounded-xl p-3.5 flex items-start gap-2.5 text-xs font-medium"
          >
            <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
            <span>{localError}</span>
          </div>
        )}

        <form onSubmit={handleSubmitForVerification} className="space-y-5">
          {/* Step 1: Provider Selection */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-xs font-bold text-[#0F172A]">
                1. Choose Payment Provider
              </span>
              <span className="text-[11px] text-[#64748B] font-mono">
                Currency: {limits?.currency || 'ETB'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => handleSelectProvider('TELEBIRR')}
                className={`min-h-[52px] px-4 py-3 rounded-xl border text-left flex items-center gap-3 transition-colors cursor-pointer ${
                  provider === 'TELEBIRR'
                    ? 'bg-[#eff6ff] border-[#172554] text-[#0F172A]'
                    : 'bg-[#F8FAFC] border-[#CBD5E1] text-[#475569] hover:bg-[#F1F5F9]'
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    provider === 'TELEBIRR'
                      ? 'bg-[#172554] text-white'
                      : 'bg-white border border-[#E2E8F0] text-[#64748B]'
                  }`}
                >
                  <Smartphone className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="font-display text-xs sm:text-sm font-bold text-[#0F172A] truncate">
                    Telebirr
                  </div>
                  <div className="text-[11px] text-[#64748B] truncate">Mobile Wallet Transfer</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleSelectProvider('CBE')}
                className={`min-h-[52px] px-4 py-3 rounded-xl border text-left flex items-center gap-3 transition-colors cursor-pointer ${
                  provider === 'CBE'
                    ? 'bg-[#eff6ff] border-[#172554] text-[#0F172A]'
                    : 'bg-[#F8FAFC] border-[#CBD5E1] text-[#475569] hover:bg-[#F1F5F9]'
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    provider === 'CBE'
                      ? 'bg-[#172554] text-white'
                      : 'bg-white border border-[#E2E8F0] text-[#64748B]'
                  }`}
                >
                  <Building2 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="font-display text-xs sm:text-sm font-bold text-[#0F172A] truncate">
                    Commercial Bank of Ethiopia (CBE)
                  </div>
                  <div className="text-[11px] text-[#64748B] truncate">Bank Account Transfer</div>
                </div>
              </button>
            </div>
          </div>

          {/* Step 2: Authorized Receiving Accounts */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-xs font-bold text-[#0F172A]">
                2. Authorized {PROVIDER_META[provider].shortName} Receiving Accounts
              </span>
              <Button
                variant="ghost"
                size="xs"
                loading={loadingConfig}
                onClick={loadConfigAndRequests}
                leftIcon={<RefreshCw className="w-3 h-3" />}
              >
                Refresh Accounts
              </Button>
            </div>

            {loadingConfig ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="h-24 bg-[#F1F5F9] rounded-xl" />
                <div className="h-24 bg-[#F1F5F9] rounded-xl" />
              </div>
            ) : providerAccounts.length === 0 ? (
              <div className="p-5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-center space-y-1">
                <div className="font-display text-xs font-bold text-[#0F172A]">
                  No active &amp; authorized receiving accounts available for {PROVIDER_META[provider].name}
                </div>
                <p className="text-[11px] text-[#64748B]">
                  Select another provider or contact support.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {providerAccounts.map((acc) => {
                  const isSelected = selectedAccount?.id === acc.id;
                  const isCopied = copiedAccountId === acc.id;
                  const meta = PROVIDER_META[acc.provider];

                  return (
                    <div
                      key={acc.id}
                      onClick={() => setSelectedAccountId(acc.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedAccountId(acc.id);
                        }
                      }}
                      className={`p-3.5 rounded-xl border transition-colors cursor-pointer flex flex-col justify-between gap-2.5 ${
                        isSelected
                          ? 'bg-[#eff6ff] border-[#172554]'
                          : 'bg-[#F8FAFC] border-[#E2E8F0] hover:border-[#CBD5E1]'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#64748B]">
                          <span className="font-display font-bold text-[#0F172A]">{meta.name}</span>
                          <span className={isSelected ? 'text-[#0f766e] font-semibold' : ''}>
                            {isSelected ? 'Selected' : 'Tap to select'}
                          </span>
                        </div>

                        {acc.accountLabel && (
                          <div className="text-xs font-display font-semibold text-[#172554]">
                            {acc.accountLabel}
                          </div>
                        )}

                        <div>
                          <div className="text-[11px] text-[#64748B]">{meta.numberLabel}</div>
                          <div className="text-base font-bold font-mono tabular-nums text-[#0F172A] tracking-wide break-all">
                            {acc.accountNumber}
                          </div>
                        </div>

                        <div className="text-xs text-[#475569]">
                          <span className="text-[#64748B]">Holder: </span>
                          <span className="font-semibold text-[#0F172A]">
                            {acc.accountHolderName}
                          </span>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-[#E2E8F0] flex items-center justify-between gap-2">
                        <span className="text-[11px] font-mono text-[#64748B]">
                          {acc.currency} · Authorized
                        </span>
                        <Button
                          variant={isCopied ? 'success' : 'primary'}
                          size="xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedAccountId(acc.id);
                            handleCopyAccount(acc);
                          }}
                          leftIcon={
                            isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />
                          }
                        >
                          {isCopied ? 'Copied' : 'Copy'}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Payment Instructions */}
          <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3.5 space-y-2">
            <div className="font-display text-xs font-bold text-[#0F172A]">
              Deposit Instructions ({PROVIDER_META[provider].shortName})
            </div>
            {(provider === 'TELEBIRR' ? telebirrNote : cbeNote) && (
              <p className="text-xs text-[#475569] leading-relaxed">
                {provider === 'TELEBIRR' ? telebirrNote : cbeNote}
              </p>
            )}
            <ol className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-xs text-[#475569] list-decimal list-inside">
              {instructions.map((step, index) => (
                <li key={index} className="leading-relaxed">
                  {step}
                </li>
              ))}
            </ol>
          </div>

          {/* Step 3: Transaction Reference & Amount */}
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-4">
            <div className="border-b border-[#E2E8F0] pb-2.5">
              <div className="font-display text-xs font-bold text-[#0F172A]">
                3. Enter Payment Details — Transaction Reference (Primary Method)
              </div>
              <p className="text-[11px] text-[#64748B] mt-0.5">
                Required. Enter your {PROVIDER_META[provider].shortName} transaction reference number and transferred ETB amount.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                id="confirmed-tx-ref"
                type="text"
                required
                tabular
                label="Transaction Reference Number"
                hint="Surrounding spaces are trimmed automatically."
                value={confirmedReferenceId}
                onChange={(e) => {
                  setConfirmedReferenceId(e.target.value.toUpperCase());
                  setLocalError(null);
                }}
                onBlur={(e) => {
                  const cleaned = e.target.value.trim().replace(/\s+/g, '').toUpperCase();
                  if (cleaned !== confirmedReferenceId) {
                    setConfirmedReferenceId(cleaned);
                  }
                }}
                placeholder={
                  provider === 'CBE'
                    ? 'Enter CBE reference (e.g. FT26325CBE01)'
                    : 'Enter Telebirr transaction ID (e.g. DBK7183X9A)'
                }
              />

              <Input
                id="deposit-amount-etb"
                type="number"
                required
                inputMode="decimal"
                step="0.01"
                min={limits?.minDepositETB ?? 1}
                max={limits?.maxDepositETB}
                tabular
                label={`Transferred Amount (${limits?.currency || 'ETB'})`}
                error={amountValidation && !amountValidation.valid ? amountValidation.error : null}
                hint={
                  limits
                    ? `Min ${limits.minDepositETB.toFixed(2)} · Max ${limits.maxDepositETB.toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })} ${limits.currency}${
                        limits.dailyDepositLimitETB
                          ? ` · Daily ${limits.dailyDepositLimitETB.toLocaleString('en-US', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })} ${limits.currency}`
                          : ''
                      }`
                    : undefined
                }
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  setLocalError(null);
                }}
                placeholder={
                  limits
                    ? `Enter amount (${limits.minDepositETB} - ${limits.maxDepositETB} ETB)`
                    : 'Enter amount in ETB'
                }
                rightAddon={
                  <span className="text-xs font-mono font-bold text-[#64748B]">
                    {limits?.currency || 'ETB'}
                  </span>
                }
              />
            </div>
          </div>

          {/* Step 4: Optional SMS Extraction */}
          <div className="space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-4">
            <Textarea
              id="deposit-sms-textarea"
              rows={3}
              label={`Paste the complete payment SMS (Optional · ${PROVIDER_META[provider].appHint})`}
              hint="You can enter your transaction reference manually instead. Pasting the complete SMS helps automatically extract payment details."
              value={rawSmsText}
              onChange={(e) => handleSmsChange(e.target.value)}
              onPaste={(e) => {
                const pasted = e.clipboardData?.getData('text');
                if (pasted && pasted.trim().length >= 12) {
                  setTimeout(() => {
                    void runSmsExtraction(pasted.trim(), false);
                  }, 40);
                }
              }}
              placeholder={`Optional: Paste the complete ${PROVIDER_META[provider].shortName} confirmation SMS to auto-fill your reference and amount...`}
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                variant="neutral"
                size="sm"
                loading={extracting}
                disabled={extracting || !rawSmsText.trim()}
                onClick={handleExtractSms}
                leftIcon={<Sparkles className="w-3.5 h-3.5 text-[#7C3AED]" />}
              >
                {extracting ? 'Extracting Details...' : 'Extract Details from SMS'}
              </Button>

              {rawSmsText.trim() && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setRawSmsText('');
                    setExtracted(null);
                    setExtractDisclaimer('');
                  }}
                >
                  Clear SMS
                </Button>
              )}
            </div>

            {extracted && (
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2">
                  <div className="font-display text-xs font-bold text-[#0F172A]">
                    Extracted SMS Preview (Review or Edit Fields Above)
                  </div>
                  <span className="text-[11px] font-mono text-[#64748B]">
                    Confidence: {extracted.confidenceLevel} · {extracted.parseConfidence}
                  </span>
                </div>

                {extracted.warnings.length > 0 && (
                  <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-lg p-2.5 space-y-1 text-xs text-[#92400E]">
                    {extracted.warnings.map((w, idx) => (
                      <div key={idx} className="flex items-start gap-2">
                        <AlertCircle className="w-3.5 h-3.5 text-[#D97706] shrink-0 mt-0.5" />
                        <span>{w}</span>
                      </div>
                    ))}
                  </div>
                )}

                {(extracted.requiresManualProviderSelection ||
                  (extracted.providerDetected !== 'UNKNOWN' &&
                    extracted.providerDetected !== provider)) && (
                  <div className="bg-white border border-[#FDE68A] rounded-lg p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="text-[#0F172A]">
                      {extracted.requiresManualProviderSelection ? (
                        <span>
                          Select the payment provider manually. Currently selected:{' '}
                          <strong>{PROVIDER_META[provider].name}</strong>
                        </span>
                      ) : (
                        <span>
                          SMS matches{' '}
                          <strong>
                            {PROVIDER_META[extracted.providerDetected as DepositProvider].name}
                          </strong>
                          , while <strong>{PROVIDER_META[provider].shortName}</strong> is selected. Confirm provider:
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant={provider === 'TELEBIRR' ? 'primary' : 'neutral'}
                        size="xs"
                        onClick={() => handleSelectProvider('TELEBIRR')}
                      >
                        Telebirr
                      </Button>
                      <Button
                        variant={provider === 'CBE' ? 'primary' : 'neutral'}
                        size="xs"
                        onClick={() => handleSelectProvider('CBE')}
                      >
                        CBE
                      </Button>
                    </div>
                  </div>
                )}

                {extracted.hasMultipleReferences && extracted.candidateReferences.length > 1 && (
                  <div className="bg-white border border-[#bfdbfe] rounded-lg p-3 space-y-2 text-xs">
                    <div className="font-display font-bold text-[#0F172A]">
                      Multiple Possible References Found — Select One:
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {extracted.candidateReferences.map((candidate) => (
                        <Button
                          key={candidate}
                          variant={
                            confirmedReferenceId.trim().toUpperCase() === candidate
                              ? 'primary'
                              : 'outline'
                          }
                          size="xs"
                          onClick={() => {
                            setConfirmedReferenceId(candidate);
                            setLocalError(null);
                          }}
                          className="font-mono"
                        >
                          {candidate}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}

                <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                  <div className="bg-white border border-[#E2E8F0] rounded-lg p-2.5">
                    <dt className="text-[11px] text-[#64748B]">Detected Provider</dt>
                    <dd className="font-bold text-[#0F172A] mt-0.5">
                      {extracted.providerDetected === 'UNKNOWN'
                        ? `Select manually (${PROVIDER_META[provider].shortName})`
                        : PROVIDER_META[extracted.providerDetected].name}
                    </dd>
                  </div>

                  <div className="bg-white border border-[#E2E8F0] rounded-lg p-2.5">
                    <dt className="text-[11px] text-[#64748B]">Extracted Reference</dt>
                    <dd className="font-mono font-bold text-[#0F172A] mt-0.5">
                      {extracted.transactionReference || 'Enter manually above'}
                    </dd>
                  </div>

                  <div className="bg-white border border-[#E2E8F0] rounded-lg p-2.5">
                    <dt className="text-[11px] text-[#64748B]">Extracted Amount</dt>
                    <dd className="font-mono tabular-nums font-bold text-[#0F172A] mt-0.5">
                      {extracted.amount !== null
                        ? `${extracted.amount.toFixed(2)} ${extracted.currency || 'ETB'}`
                        : 'Enter manually above'}
                    </dd>
                  </div>

                  {extracted.transactionDateText && (
                    <div className="bg-white border border-[#E2E8F0] rounded-lg p-2.5">
                      <dt className="text-[11px] text-[#64748B]">Transaction Date</dt>
                      <dd className="font-mono text-[#0F172A] mt-0.5">
                        {extracted.transactionDateText}
                      </dd>
                    </div>
                  )}

                  {(extracted.senderName || extracted.senderAccount) && (
                    <div className="bg-white border border-[#E2E8F0] rounded-lg p-2.5">
                      <dt className="text-[11px] text-[#64748B]">Sender Details</dt>
                      <dd className="font-medium text-[#0F172A] mt-0.5 font-mono">
                        {[extracted.senderName, extracted.senderAccount].filter(Boolean).join(' · ')}
                      </dd>
                    </div>
                  )}

                  {(extracted.recipientName || extracted.recipientAccount) && (
                    <div className="bg-white border border-[#E2E8F0] rounded-lg p-2.5">
                      <dt className="text-[11px] text-[#64748B]">Recipient Details</dt>
                      <dd className="font-medium text-[#0F172A] mt-0.5 font-mono">
                        {[extracted.recipientName, extracted.recipientAccount].filter(Boolean).join(' · ')}
                      </dd>
                    </div>
                  )}
                </dl>

                <p className="text-[11px] text-[#64748B] leading-relaxed">
                  {extractDisclaimer ||
                    'SMS text is optional and assistive only. You can review or edit the provider, transaction reference, and ETB amount above before submitting.'}
                </p>
              </div>
            )}
          </div>

          {/* Step 5: Submit */}
          <div className="pt-3 border-t border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-[11px] text-[#475569]">
              {selectedAccount ? (
                <span>
                  Receiving account:{' '}
                  <strong className="font-mono text-[#0F172A]">
                    {selectedAccount.accountNumber}
                  </strong>{' '}
                  ({PROVIDER_META[selectedAccount.provider].shortName})
                </span>
              ) : (
                <span>Select an active receiving account to continue.</span>
              )}
            </div>

            <Button
              type="submit"
              variant="success"
              size="md"
              loading={submitting}
              disabled={submitting || !depositsEnabled || !selectedAccount}
              leftIcon={<Send className="w-4 h-4" />}
            >
              {!depositsEnabled
                ? 'Deposits Temporarily Paused'
                : submitting
                ? 'Submitting Request...'
                : 'Submit for Verification'}
            </Button>
          </div>
        </form>
      </Card>

      {/* Submitted Deposit Requests */}
      <Card padding="none" className="overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[#E2E8F0] flex items-center justify-between gap-3">
          <div>
            <h4 className="font-display text-sm font-bold text-[#0F172A]">
              My Deposit Verification Requests
            </h4>
            <p className="text-xs text-[#64748B] mt-0.5">
              Track your submitted Telebirr and CBE deposit requests awaiting verification.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#64748B]">
            {depositRequests.length} request(s)
          </span>
        </div>

        {loadingRequests ? (
          <div className="p-6 flex items-center justify-center gap-2 text-xs text-[#475569]">
            <Loader2 className="w-4 h-4 animate-spin text-[#172554]" />
            <span>Loading deposit requests...</span>
          </div>
        ) : depositRequests.length === 0 ? (
          <div className="p-7 text-center space-y-1.5">
            <Clock className="w-6 h-6 text-[#64748B] mx-auto" />
            <div className="font-display text-xs font-bold text-[#0F172A]">
              No deposit requests submitted yet
            </div>
            <p className="text-[11px] text-[#64748B]">
              After transferring via Telebirr or CBE and submitting your transaction reference and amount, your submission appears here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E2E8F0]">
            {depositRequests.map((reqItem) => {
              const statusStyle =
                REQUEST_STATUS_STYLE[reqItem.status] || REQUEST_STATUS_STYLE.PENDING;
              const outcomeStyle =
                reqItem.status === 'COMPLETED' ||
                reqItem.status === 'VERIFIED' ||
                reqItem.status === 'DUPLICATE' ||
                reqItem.status === 'RECEIVER_MISMATCH' ||
                reqItem.status === 'AMOUNT_MISMATCH' ||
                reqItem.status === 'MANUAL_REVIEW' ||
                reqItem.status === 'COMPLETION_PENDING' ||
                reqItem.status === 'REQUIRES_REVIEW' ||
                reqItem.status === 'REJECTED' ||
                reqItem.status === 'FAILED'
                  ? statusStyle
                  : reqItem.verification?.outcome
                  ? OUTCOME_STYLE[reqItem.verification.outcome]
                  : statusStyle;
              const isTerminalStatus =
                reqItem.status === 'COMPLETED' ||
                reqItem.status === 'CREDITED' ||
                reqItem.status === 'VERIFIED' ||
                reqItem.status === 'DUPLICATE' ||
                reqItem.status === 'REJECTED';
              const canCheckOrRetry =
                !isTerminalStatus &&
                (reqItem.status === 'COMPLETION_PENDING' ||
                  reqItem.status === 'PENDING' ||
                  reqItem.status === 'VERIFYING' ||
                  reqItem.status === 'FAILED' ||
                  reqItem.status === 'VERIFIED_AND_RESERVED' ||
                  reqItem.verification?.canRetry);
              const isChecking = checkingRequestId === reqItem.id;
              const displayVerifiedAmount =
                reqItem.verifiedAmount ?? reqItem.verification?.verifiedAmount;
              const completionTimestamp = reqItem.completedAt ?? reqItem.creditedAt;

              return (
                <div
                  key={reqItem.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold tabular-nums text-sm text-[#0F172A]">
                        {displayVerifiedAmount !== undefined
                          ? formatETB(displayVerifiedAmount)
                          : formatETB(reqItem.requestedAmount)}
                      </span>
                      <Badge variant={statusStyle.variant} size="sm">
                        {statusStyle.label}
                      </Badge>
                      {reqItem.verification?.outcome && outcomeStyle !== statusStyle && (
                        <Badge variant={outcomeStyle.variant} size="sm">
                          {outcomeStyle.label}
                        </Badge>
                      )}
                    </div>

                    <div className="text-[11px] text-[#475569] flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-mono">Deposit Ref: {reqItem.id}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-[#0F172A]">
                        {PROVIDER_META[reqItem.provider].shortName}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">
                        Tx Ref: {reqItem.confirmedReferenceId || 'Pending'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Verified:{' '}
                        {displayVerifiedAmount !== undefined
                          ? formatETB(displayVerifiedAmount)
                          : 'Pending verification'}
                      </span>
                    </div>

                    <div className="text-[11px] text-[#64748B] leading-relaxed">
                      {reqItem.verificationDisclaimer || reqItem.verification?.reason}
                    </div>
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                    <div className="text-[11px] font-mono tabular-nums text-[#64748B] sm:text-right space-y-0.5">
                      <div>Submitted: {new Date(reqItem.createdAt).toLocaleString()}</div>
                      {completionTimestamp && (
                        <div className="text-[#16A34A]">
                          {reqItem.completedAt ? 'Completed' : 'Credited'}:{' '}
                          {new Date(completionTimestamp).toLocaleString()}
                        </div>
                      )}
                    </div>

                    {canCheckOrRetry && (
                      <Button
                        variant="outline"
                        size="xs"
                        loading={isChecking}
                        onClick={() => handleCheckDepositStatus(reqItem.id)}
                        leftIcon={<RefreshCw className="w-3 h-3" />}
                      >
                        {isChecking
                          ? 'Processing...'
                          : reqItem.status === 'COMPLETION_PENDING'
                          ? 'Sync Completion'
                          : reqItem.status === 'VERIFIED_AND_RESERVED'
                          ? 'Finalize Credit'
                          : 'Retry / Check Status'}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
};
