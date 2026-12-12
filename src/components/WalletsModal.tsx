import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Wallet as WalletIcon,
  ArrowDownLeft,
  ArrowUpRight,
  History,
  Smartphone,
  Landmark,
  CheckCircle2,
  Clock,
  AlertCircle,
  Loader2,
  ShieldCheck,
  RefreshCw,
  Copy,
  Check,
  AlertTriangle,
  Search,
  Lock,
} from 'lucide-react';
import {
  User,
  VerifyEtPaymentMethod,
  VerifyEtState,
  VerifyEtDepositValidation,
  VerifyEtApiResponse,
  VerifyEtFailureCategory,
  Phase1DepositStatus,
  ReceivingAccountConfig,
  AvailablePlayerPaymentMethod,
} from '../types/bingo';
import type {
  DepositLimitsConfig,
  PlayerRiskRestrictionInfo,
  Wallet as PlayerWallet,
  WalletSummary,
  WalletLedgerEntry,
  WalletTransactionStatus,
  WalletTransactionType,
  WithdrawalRequest,
} from '../types/wallet';
import { WithdrawPanel } from './wallet/WithdrawPanel';
import { useLanguage } from '../context/LanguageContext';
import { authFetch } from '../utils/apiClient';
import { Badge, Button, Card, Dialog, DialogBody, Input, Select } from './ui';
import type { BadgeRole } from '../design-system/tokens';

interface WalletsModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  initialTab?: 'deposit' | 'withdraw' | 'history';
  onOpenAuth?: () => void;
  onBalanceUpdated?: (newBalanceETB?: number) => void;
}

const QUICK_DEPOSIT_AMOUNTS = [50, 100, 250, 500, 1000];
const VERIFY_ET_POLL_TIMEOUT_MS = 125_000;

const PAYMENT_METHODS: {
  id: VerifyEtPaymentMethod;
  label: string;
  labelAm: string;
  subtitle: string;
  placeholder: string;
  helperText: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'telebirr',
    label: 'Telebirr',
    labelAm: 'ቴሌብር (Telebirr)',
    subtitle: 'Mobile wallet receipt verification',
    placeholder: 'e.g. BL47K92M1X or https://transactioninfo.ethiotelecom.et/receipt/...',
    helperText: 'Enter a Telebirr transaction number or full ethiotelecom.et receipt URL.',
    icon: Smartphone,
  },
  {
    id: 'cbe',
    label: 'CBE',
    labelAm: 'ንግድ ባንክ (CBE)',
    subtitle: 'Commercial Bank of Ethiopia',
    placeholder: 'e.g. FT26123ABCDE or https://apps.cbe.com.et:100/?id=...',
    helperText: 'Enter a CBE Receipt ID / FT reference or full cbe.com.et receipt URL.',
    icon: Landmark,
  },
];

function validateDepositAmount(rawAmount: string): {
  valid: boolean;
  amount?: number;
  error?: string;
} {
  const trimmed = rawAmount.trim();
  if (!trimmed) {
    return { valid: false, error: 'Please enter the deposit amount before verifying.' };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) {
    return { valid: false, error: 'Deposit amount must be a valid positive number.' };
  }
  if (num > 10000000) {
    return { valid: false, error: 'Deposit amount exceeds the maximum allowed limit.' };
  }
  return { valid: true, amount: Math.round(num * 100) / 100 };
}

function validateTransactionInput(
  method: VerifyEtPaymentMethod,
  rawReference: string
): { valid: boolean; error?: string; reference?: string; inputType?: 'url' | 'reference' } {
  const trimmedRef = rawReference.trim();
  if (!trimmedRef) {
    return { valid: false, error: 'Please enter a transaction or reference number.' };
  }
  if (trimmedRef.length > 500) {
    return { valid: false, error: 'Transaction or reference number is too long.' };
  }

  const lower = trimmedRef.toLowerCase();
  const isUrl = lower.startsWith('http://') || lower.startsWith('https://');

  if (method === 'telebirr') {
    if (isUrl) {
      try {
        const parsedUrl = new URL(trimmedRef);
        const host = parsedUrl.hostname.toLowerCase();
        if (
          (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') ||
          (host !== 'ethiotelecom.et' && !host.endsWith('.ethiotelecom.et'))
        ) {
          return {
            valid: false,
            error: 'Telebirr receipt links must be valid ethiotelecom.et receipt URLs.',
          };
        }
        return { valid: true, reference: trimmedRef, inputType: 'url' };
      } catch {
        return { valid: false, error: 'Invalid Telebirr receipt URL format.' };
      }
    }

    if (!/^[A-Za-z0-9_.-]{4,128}$/.test(trimmedRef)) {
      return {
        valid: false,
        error:
          'Invalid Telebirr transaction number. Enter a transaction number (4–128 characters, no spaces) or a full Telebirr receipt URL.',
      };
    }
    return { valid: true, reference: trimmedRef, inputType: 'reference' };
  }

  if (isUrl) {
    try {
      const parsedUrl = new URL(trimmedRef);
      const host = parsedUrl.hostname.toLowerCase();
      if (
        (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') ||
        (host !== 'cbe.com.et' && !host.endsWith('.cbe.com.et'))
      ) {
        return {
          valid: false,
          error: 'CBE receipt links must be valid URLs from cbe.com.et.',
        };
      }
      return { valid: true, reference: trimmedRef, inputType: 'url' };
    } catch {
      return { valid: false, error: 'Invalid CBE receipt link format.' };
    }
  }

  if (!/^[A-Za-z0-9_./+=:-]{4,160}$/.test(trimmedRef)) {
    return {
      valid: false,
      error:
        'Invalid CBE Receipt ID or reference number. Enter a valid Receipt ID (no spaces) or a full cbe.com.et receipt URL.',
    };
  }

  return { valid: true, reference: trimmedRef, inputType: 'reference' };
}

async function readApiResponseSafe(res: Response): Promise<VerifyEtApiResponse> {
  const text = await res.text();
  if (!text) {
    return {
      success: res.ok,
      state: res.ok ? 'verified' : 'failed',
      error: res.ok ? undefined : `Server returned HTTP ${res.status}.`,
    };
  }
  try {
    return JSON.parse(text) as VerifyEtApiResponse;
  } catch {
    return {
      success: false,
      state: 'failed',
      error: `Server returned HTTP ${res.status}: ${text.slice(0, 200)}`,
    };
  }
}

function getLedgerStatusVariant(status: WalletTransactionStatus): BadgeRole {
  switch (status) {
    case 'COMPLETED':
      return 'success';
    case 'PENDING':
      return 'warning';
    case 'REVERSED':
      return 'neutral';
    case 'FAILED':
    default:
      return 'danger';
  }
}

export const WalletsModal: React.FC<WalletsModalProps> = ({
  isOpen,
  onClose,
  user,
  initialTab = 'deposit',
  onOpenAuth,
  onBalanceUpdated,
}) => {
  const { t, language } = useLanguage();

  const [activeWalletTab, setActiveWalletTab] = useState<'deposit' | 'withdraw' | 'history'>(initialTab);
  const [walletSnapshot, setWalletSnapshot] = useState<PlayerWallet | null>(null);
  const [walletSummary, setWalletSummary] = useState<WalletSummary | null>(null);
  const [withdrawalsList, setWithdrawalsList] = useState<WithdrawalRequest[]>([]);
  const [loadingWithdrawals, setLoadingWithdrawals] = useState<boolean>(false);
  const [wdActionBusy, setWdActionBusy] = useState<boolean>(false);
  const [wdBanner, setWdBanner] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [ledgerEntries, setLedgerEntries] = useState<WalletLedgerEntry[]>([]);
  const [loadingLedger, setLoadingLedger] = useState<boolean>(false);
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<WalletTransactionType | 'ALL'>('ALL');
  const [ledgerStatusFilter, setLedgerStatusFilter] = useState<WalletTransactionStatus | 'ALL'>('ALL');
  const [ledgerSearch, setLedgerSearch] = useState<string>('');

  const [selectedMethod, setSelectedMethod] = useState<VerifyEtPaymentMethod>('telebirr');
  const [depositAmountInput, setDepositAmountInput] = useState<string>('');
  const [referenceInput, setReferenceInput] = useState<string>('');
  const [amountFieldError, setAmountFieldError] = useState<string | null>(null);
  const [referenceFieldError, setReferenceFieldError] = useState<string | null>(null);

  const [availableMethods, setAvailableMethods] = useState<AvailablePlayerPaymentMethod[]>([]);
  const [loadingMethods, setLoadingMethods] = useState<boolean>(false);
  const [selectedReceivingAccountId, setSelectedReceivingAccountId] = useState<string>('');
  const [copiedAccountId, setCopiedAccountId] = useState<string | null>(null);
  const [depositConfig, setDepositConfig] = useState<{
    depositsEnabled: boolean;
    telebirrEnabled: boolean;
    cbeEnabled: boolean;
    limits: DepositLimitsConfig;
    allowance?: {
      dailyUsedETB: number;
      dailyRemainingETB: number;
      restriction?: PlayerRiskRestrictionInfo;
    };
    restriction?: PlayerRiskRestrictionInfo;
  } | null>(null);

  const [verifyState, setVerifyState] = useState<VerifyEtState>('idle');
  const [isAutoPolling, setIsAutoPolling] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [failureCategory, setFailureCategory] = useState<VerifyEtFailureCategory | null>(null);
  const [depositOutcomeStatus, setDepositOutcomeStatus] = useState<Phase1DepositStatus | null>(null);
  const [creditedNotice, setCreditedNotice] = useState<{
    credited: boolean;
    creditedAmountETB?: number;
    alreadyApplied?: boolean;
    newBalanceETB?: number;
  } | null>(null);
  const [retryableFailure, setRetryableFailure] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [pendingRequestId, setPendingRequestId] = useState<string | null>(null);
  const [depositValidation, setDepositValidation] = useState<VerifyEtDepositValidation | null>(null);

  // Synchronous ref lock prevents duplicate initial submissions; pollSessionRef invalidates stale polling timers
  const inFlightRef = useRef<boolean>(false);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollSessionRef = useRef<number>(0);
  const pollDeadlineRef = useRef<number>(0);
  const pendingReferenceRef = useRef<string>('');
  const idempotencyAttemptRef = useRef<{ signature: string; key: string } | null>(null);
  const isMountedRef = useRef<boolean>(true);

  const clearPollTimer = useCallback(() => {
    pollSessionRef.current += 1;
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setIsAutoPolling(false);
  }, []);

  useEffect(() => {
    if (isOpen && initialTab) {
      setActiveWalletTab(initialTab);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, []);

  const loadDepositConfig = useCallback(async () => {
    if (!user?.id) return;
    try {
      const res = await authFetch('/api/wallet/deposit-config', {
        headers: {
          Accept: 'application/json',
        },
      });
      if (!isMountedRef.current) return;
      if (res.ok) {
        const data = await res.json();
        setDepositConfig({
          depositsEnabled: data.depositsEnabled !== false,
          telebirrEnabled: data.telebirrEnabled !== false,
          cbeEnabled: data.cbeEnabled !== false,
          limits: data.limits,
          allowance: data.allowance,
          restriction: data.restriction || data.allowance?.restriction,
        });
      }
    } catch {
      // Non-fatal fallback; backend still enforces limits authoritatively
    }
  }, [user?.id]);

  // Fetch enabled & properly configured payment methods when modal opens
  useEffect(() => {
    if (!isOpen || !user?.id) return;

    let cancelled = false;
    setLoadingMethods(true);
    void loadDepositConfig();

    authFetch('/api/verify-et/payment-methods', {
      headers: {
        Accept: 'application/json',
      },
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Failed to load'))))
      .then((data) => {
        if (cancelled || !isMountedRef.current) return;
        const list: AvailablePlayerPaymentMethod[] = Array.isArray(data.methods)
          ? data.methods
          : [];
        setAvailableMethods(list);
      })
      .catch(() => {
        if (!cancelled && isMountedRef.current) {
          setAvailableMethods([]);
        }
      })
      .finally(() => {
        if (!cancelled && isMountedRef.current) {
          setLoadingMethods(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, user?.id, loadDepositConfig]);

  // Keep selectedMethod & selectedReceivingAccountId synced with enabled & configured methods
  useEffect(() => {
    if (availableMethods.length === 0) {
      setSelectedReceivingAccountId('');
      return;
    }
    const currentAvailable = availableMethods.find((m) => m.method === selectedMethod);
    if (!currentAvailable) {
      const firstMethod = availableMethods[0];
      setSelectedMethod(firstMethod.method);
      setSelectedReceivingAccountId(firstMethod.accounts[0]?.id || '');
      return;
    }
    if (currentAvailable.accounts.length === 0) {
      setSelectedReceivingAccountId('');
    } else if (!currentAvailable.accounts.some((acc) => acc.id === selectedReceivingAccountId)) {
      setSelectedReceivingAccountId(currentAvailable.accounts[0].id);
    }
  }, [availableMethods, selectedMethod, selectedReceivingAccountId]);

  const loadWalletAndWithdrawals = useCallback(async () => {
    if (!user?.id) return;
    setLoadingWithdrawals(true);
    try {
      const headers = { Accept: 'application/json' };
      const [wRes, wdRes] = await Promise.all([
        authFetch('/api/wallet', { headers }),
        authFetch('/api/wallet/withdrawals', { headers }),
      ]);
      if (!isMountedRef.current) return;
      if (wRes.ok) {
        const wData = await wRes.json();
        if (wData.wallet) {
          setWalletSnapshot(wData.wallet);
          if (
            typeof wData.wallet.availableBalance === 'number' &&
            wData.wallet.availableBalance !== user?.balance
          ) {
            onBalanceUpdated?.(wData.wallet.availableBalance);
          }
        }
        if (wData.summary) {
          setWalletSummary(wData.summary);
        }
      }
      if (wdRes.ok) {
        const wdData = await wdRes.json();
        setWithdrawalsList(Array.isArray(wdData.withdrawals) ? wdData.withdrawals : []);
      }
    } catch {
      // Keep existing UI state if refresh fails transiently
    } finally {
      if (isMountedRef.current) setLoadingWithdrawals(false);
    }
  }, [user?.id, user?.balance, onBalanceUpdated]);

  const loadLedgerHistory = useCallback(async () => {
    if (!user?.id) return;
    setLoadingLedger(true);
    try {
      const params = new URLSearchParams({
        type: ledgerTypeFilter,
        status: ledgerStatusFilter,
        limit: '100',
      });
      const res = await authFetch(`/api/wallet/transactions?${params.toString()}`, {
        headers: { Accept: 'application/json' },
      });
      if (!isMountedRef.current) return;
      if (res.ok) {
        const data = await res.json();
        setLedgerEntries(Array.isArray(data.transactions) ? data.transactions : []);
      }
    } catch {
      // Ignore transient history fetch errors
    } finally {
      if (isMountedRef.current) setLoadingLedger(false);
    }
  }, [user?.id, ledgerTypeFilter, ledgerStatusFilter]);

  useEffect(() => {
    if (!isOpen || !user?.id) return;
    void loadWalletAndWithdrawals();
  }, [isOpen, user?.id, user?.balance, loadWalletAndWithdrawals]);

  useEffect(() => {
    if (!isOpen || !user?.id || activeWalletTab !== 'history') return;
    void loadLedgerHistory();
  }, [isOpen, user?.id, user?.balance, activeWalletTab, loadLedgerHistory]);

  // Reset transient verification state when modal closes
  useEffect(() => {
    if (!isOpen) {
      clearPollTimer();
      inFlightRef.current = false;
      pendingReferenceRef.current = '';
      idempotencyAttemptRef.current = null;
      setActiveWalletTab('deposit');
      setWdBanner(null);
      setVerifyState('idle');
      setErrorMessage(null);
      setAmountFieldError(null);
      setReferenceFieldError(null);
      setFailureCategory(null);
      setDepositOutcomeStatus(null);
      setCreditedNotice(null);
      setRetryableFailure(false);
      setStatusMessage(null);
      setPendingRequestId(null);
      setDepositValidation(null);
      setCopiedAccountId(null);
      setDepositConfig(null);
      setLedgerSearch('');
    }
  }, [isOpen, clearPollTimer]);

  const pollVerificationStatus = useCallback(
    async (
      requestId: string,
      methodForPoll: VerifyEtPaymentMethod,
      amountForPoll: number,
      sessionToken: number,
      deadlineAt: number,
      consecutiveTransientErrors: number = 0
    ) => {
      if (!user?.id || !isMountedRef.current || !isOpen || pollSessionRef.current !== sessionToken) {
        return;
      }
      if (Date.now() >= deadlineAt) {
        inFlightRef.current = false;
        setIsAutoPolling(false);
        setVerifyState('pending');
        setStatusMessage(
          'Verification is still processing on Verify.ET after 125 seconds. Click "Check Status" to refresh using the same Request ID.'
        );
        return;
      }

      try {
        const query = new URLSearchParams({
          method: methodForPoll,
          depositAmount: String(amountForPoll),
        }).toString();
        const res = await authFetch(
          `/api/verify-et/status/${encodeURIComponent(requestId)}?${query}`,
          {
            method: 'GET',
            headers: {
              Accept: 'application/json',
            },
          }
        );
        const data = await readApiResponseSafe(res);
        if (!isMountedRef.current || !isOpen || pollSessionRef.current !== sessionToken) return;

        if (res.ok && data.state === 'verified') {
          inFlightRef.current = false;
          setIsAutoPolling(false);
          setPendingRequestId(null);
          pendingReferenceRef.current = '';
          idempotencyAttemptRef.current = null;
          setVerifyState('verified');
          setDepositOutcomeStatus(data.depositStatus ?? null);
          setCreditedNotice(
            data.credited
              ? {
                  credited: true,
                  creditedAmountETB:
                    data.creditedAmountETB ??
                    data.depositValidation?.verifiedAmount ??
                    amountForPoll,
                  alreadyApplied: data.alreadyApplied,
                  newBalanceETB: data.newBalanceETB,
                }
              : { credited: false, newBalanceETB: data.newBalanceETB }
          );
          if (data.credited) {
            onBalanceUpdated?.(data.newBalanceETB);
            void loadWalletAndWithdrawals();
            void loadLedgerHistory();
            void loadDepositConfig();
          }
          setDepositValidation(data.depositValidation ?? null);
          setStatusMessage(data.message || 'Transaction verified by Verify.ET.');
          setErrorMessage(null);
          setFailureCategory(null);
          setRetryableFailure(false);
          return;
        }

        if (data.state === 'pending' && (res.status === 202 || res.ok)) {
          const nextId = data.requestId || requestId;
          setVerifyState('pending');
          setIsAutoPolling(true);
          setPendingRequestId(nextId);
          setErrorMessage(null);
          setFailureCategory(null);
          setStatusMessage(
            data.message || 'Transaction verification is still processing on Verify.ET...'
          );
          const delayMs = Math.max(800, Math.min(data.pollAfterMs ?? 1500, 15000));
          if (Date.now() + delayMs >= deadlineAt) {
            inFlightRef.current = false;
            setIsAutoPolling(false);
            setStatusMessage(
              'Verification is still processing on Verify.ET after 125 seconds. Click "Check Status" to refresh using the same Request ID.'
            );
            return;
          }
          if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
          pollTimerRef.current = setTimeout(() => {
            pollVerificationStatus(
              nextId,
              methodForPoll,
              amountForPoll,
              sessionToken,
              deadlineAt,
              0
            );
          }, delayMs);
          return;
        }

        const isApiOrNetworkError =
          data.failureCategory === 'api_error' ||
          data.failureCategory === 'network_error' ||
          res.status === 429 ||
          res.status >= 500;

        if (isApiOrNetworkError && res.status !== 404 && res.status !== 401 && res.status !== 403) {
          if (consecutiveTransientErrors < 2 && Date.now() + 2000 < deadlineAt) {
            setVerifyState('pending');
            setIsAutoPolling(true);
            setPendingRequestId(requestId);
            setStatusMessage(
              `Temporary service response (HTTP ${res.status}). Retrying status check with the same Request ID...`
            );
            if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
            pollTimerRef.current = setTimeout(() => {
              pollVerificationStatus(
                requestId,
                methodForPoll,
                amountForPoll,
                sessionToken,
                deadlineAt,
                consecutiveTransientErrors + 1
              );
            }, 2000);
            return;
          }

          inFlightRef.current = false;
          setIsAutoPolling(false);
          setVerifyState('failed');
          setPendingRequestId(requestId);
          setFailureCategory(data.failureCategory || 'api_error');
          setRetryableFailure(true);
          setErrorMessage(
            data.error || data.message || `Verify.ET status service returned HTTP ${res.status}.`
          );
          return;
        }

        inFlightRef.current = false;
        setIsAutoPolling(false);
        setPendingRequestId(null);
        pendingReferenceRef.current = '';
        idempotencyAttemptRef.current = null;
        setVerifyState('failed');
        setDepositOutcomeStatus(
          data.depositStatus ?? (res.status === 409 ? 'DUPLICATE' : 'FAILED')
        );
        setCreditedNotice(null);
        setFailureCategory(
          data.failureCategory || (res.status === 409 ? 'duplicate' : 'transaction_failed')
        );
        setRetryableFailure(Boolean(data.retryable));
        setDepositValidation(null);
        setErrorMessage(
          data.error || data.message || `Transaction verification failed (HTTP ${res.status}).`
        );
      } catch {
        if (!isMountedRef.current || !isOpen || pollSessionRef.current !== sessionToken) return;
        if (consecutiveTransientErrors < 2 && Date.now() + 2000 < deadlineAt) {
          setVerifyState('pending');
          setIsAutoPolling(true);
          setPendingRequestId(requestId);
          setStatusMessage('Temporary network issue while checking status. Retrying...');
          if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
          pollTimerRef.current = setTimeout(() => {
            pollVerificationStatus(
              requestId,
              methodForPoll,
              amountForPoll,
              sessionToken,
              deadlineAt,
              consecutiveTransientErrors + 1
            );
          }, 2000);
          return;
        }
        inFlightRef.current = false;
        setIsAutoPolling(false);
        setVerifyState('failed');
        setPendingRequestId(requestId);
        setFailureCategory('network_error');
        setRetryableFailure(true);
        setErrorMessage(
          'Network error while checking verification status. Click "Retry Status Check" to resume with the same Request ID.'
        );
      }
    },
    [user?.id, isOpen, onBalanceUpdated, loadWalletAndWithdrawals, loadLedgerHistory, loadDepositConfig]
  );

  const visibleMethods = PAYMENT_METHODS.filter((m) =>
    availableMethods.some((am) => am.method === m.id && am.enabled && am.accounts.length > 0)
  );
  const activeMethodMeta =
    visibleMethods.find((m) => m.id === selectedMethod) ||
    visibleMethods[0] ||
    PAYMENT_METHODS.find((m) => m.id === selectedMethod) ||
    PAYMENT_METHODS[0];
  const methodAccounts: ReceivingAccountConfig[] =
    availableMethods.find((am) => am.method === activeMethodMeta.id)?.accounts || [];
  const hasEnabledMethod = visibleMethods.length > 0;
  const depositRestriction =
    depositConfig?.restriction || depositConfig?.allowance?.restriction || null;
  const isDepositRestricted = Boolean(
    depositRestriction &&
      (depositRestriction.scope === 'DEPOSIT' || depositRestriction.scope === 'BOTH') &&
      (!depositRestriction.expiresAt || depositRestriction.expiresAt > Date.now())
  );
  const areDepositsGloballyPaused = depositConfig ? !depositConfig.depositsEnabled : false;
  const isDepositBlocked = areDepositsGloballyPaused || isDepositRestricted;
  const isDepositCompleted = verifyState === 'verified' && Boolean(creditedNotice?.credited);
  const isBusy = verifyState === 'loading' || isAutoPolling;

  const filteredLedgerEntries = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    if (!q) return ledgerEntries;
    return ledgerEntries.filter((tx) => {
      return (
        tx.description?.toLowerCase().includes(q) ||
        tx.referenceId?.toLowerCase().includes(q) ||
        tx.externalReference?.toLowerCase().includes(q) ||
        tx.type?.toLowerCase().includes(q)
      );
    });
  }, [ledgerEntries, ledgerSearch]);

  const handleResetForNewDeposit = () => {
    if (isBusy) return;
    clearPollTimer();
    inFlightRef.current = false;
    pendingReferenceRef.current = '';
    idempotencyAttemptRef.current = null;
    setVerifyState('idle');
    setErrorMessage(null);
    setAmountFieldError(null);
    setReferenceFieldError(null);
    setFailureCategory(null);
    setDepositOutcomeStatus(null);
    setCreditedNotice(null);
    setRetryableFailure(false);
    setStatusMessage(null);
    setPendingRequestId(null);
    setDepositValidation(null);
    setDepositAmountInput('');
    setReferenceInput('');
  };

  const handleMethodSelect = (method: VerifyEtPaymentMethod) => {
    if (verifyState === 'loading') return;
    clearPollTimer();
    inFlightRef.current = false;
    pendingReferenceRef.current = '';
    idempotencyAttemptRef.current = null;
    setSelectedMethod(method);
    setVerifyState('idle');
    setErrorMessage(null);
    setReferenceFieldError(null);
    setFailureCategory(null);
    setDepositOutcomeStatus(null);
    setCreditedNotice(null);
    setRetryableFailure(false);
    setStatusMessage(null);
    setPendingRequestId(null);
    setDepositValidation(null);
  };

  const handleCopyAccount = async (accountId: string, accountNumber: string) => {
    try {
      await navigator.clipboard.writeText(accountNumber);
      setCopiedAccountId(accountId);
      setTimeout(() => {
        if (isMountedRef.current) setCopiedAccountId(null);
      }, 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleManualStatusRefresh = () => {
    if (!pendingRequestId || verifyState === 'loading') return;
    clearPollTimer();
    const nextSession = pollSessionRef.current;
    const deadlineAt = Date.now() + VERIFY_ET_POLL_TIMEOUT_MS;
    pollDeadlineRef.current = deadlineAt;
    const amountCheck = validateDepositAmount(depositAmountInput);
    const amt = amountCheck.amount ?? 0;
    setErrorMessage(null);
    setFailureCategory(null);
    setRetryableFailure(false);
    setIsAutoPolling(true);
    setVerifyState('pending');
    setStatusMessage('Checking verification status with Verify.ET...');
    pollVerificationStatus(pendingRequestId, selectedMethod, amt, nextSession, deadlineAt, 0);
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.id || !hasEnabledMethod || isDepositCompleted || isDepositBlocked) return;
    if (inFlightRef.current || verifyState === 'loading') return;

    const trimmedRef = referenceInput.trim();
    if (pendingRequestId && pendingReferenceRef.current === `${selectedMethod}:${trimmedRef}`) {
      handleManualStatusRefresh();
      return;
    }

    clearPollTimer();
    setErrorMessage(null);
    setAmountFieldError(null);
    setReferenceFieldError(null);
    setFailureCategory(null);
    setDepositOutcomeStatus(null);
    setCreditedNotice(null);
    setRetryableFailure(false);
    setStatusMessage(null);
    setDepositValidation(null);
    setPendingRequestId(null);
    pendingReferenceRef.current = '';

    const amountValidation = validateDepositAmount(depositAmountInput);
    if (!amountValidation.valid || amountValidation.amount === undefined) {
      const errMsg = amountValidation.error || 'Please enter a valid deposit amount.';
      setAmountFieldError(errMsg);
      setVerifyState('failed');
      setFailureCategory('validation');
      setErrorMessage(errMsg);
      return;
    }

    const validation = validateTransactionInput(selectedMethod, referenceInput);
    if (!validation.valid || !validation.reference) {
      const errMsg = validation.error || 'Please enter a valid transaction number.';
      setReferenceFieldError(errMsg);
      setVerifyState('failed');
      setFailureCategory('validation');
      setErrorMessage(errMsg);
      return;
    }

    const attemptSignature = `${user.id}:${selectedMethod}:${amountValidation.amount}:${validation.reference}:${selectedReceivingAccountId || ''}`;
    if (!idempotencyAttemptRef.current || idempotencyAttemptRef.current.signature !== attemptSignature) {
      const randSuffix =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      idempotencyAttemptRef.current = {
        signature: attemptSignature,
        key: `verify-et-${user.id}-${randSuffix}`,
      };
    }

    inFlightRef.current = true;
    setVerifyState('loading');

    try {
      const res = await authFetch('/api/verify-et/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'Idempotency-Key': idempotencyAttemptRef.current.key,
        },
        body: JSON.stringify({
          method: selectedMethod,
          depositAmount: amountValidation.amount,
          reference: validation.reference,
          selectedReceivingAccountId: selectedReceivingAccountId || undefined,
        }),
      });

      const data = await readApiResponseSafe(res);
      if (!isMountedRef.current || !isOpen) return;

      if (res.ok && data.state === 'verified') {
        inFlightRef.current = false;
        idempotencyAttemptRef.current = null;
        setVerifyState('verified');
        setDepositOutcomeStatus(data.depositStatus ?? null);
        setCreditedNotice(
          data.credited
            ? {
                credited: true,
                creditedAmountETB:
                  data.creditedAmountETB ??
                  data.depositValidation?.verifiedAmount ??
                  amountValidation.amount,
                alreadyApplied: data.alreadyApplied,
                newBalanceETB: data.newBalanceETB,
              }
            : { credited: false, newBalanceETB: data.newBalanceETB }
        );
        if (data.credited) {
          onBalanceUpdated?.(data.newBalanceETB);
          void loadWalletAndWithdrawals();
          void loadLedgerHistory();
          void loadDepositConfig();
        }
        setDepositValidation(data.depositValidation ?? null);
        setStatusMessage(
          data.credited
            ? 'Deposit Made Successfully'
            : data.message || 'Transaction verified by Verify.ET.'
        );
        return;
      }

      if (data.state === 'pending' && data.requestId) {
        inFlightRef.current = false;
        const nextSession = pollSessionRef.current;
        const deadlineAt = Date.now() + VERIFY_ET_POLL_TIMEOUT_MS;
        pollDeadlineRef.current = deadlineAt;
        pendingReferenceRef.current = `${selectedMethod}:${validation.reference}`;
        setVerifyState('pending');
        setDepositOutcomeStatus(data.depositStatus ?? 'PENDING');
        setIsAutoPolling(true);
        setPendingRequestId(data.requestId);
        setStatusMessage(
          data.message || 'Verification queued on Verify.ET. Checking status...'
        );
        const delayMs = Math.max(800, Math.min(data.pollAfterMs ?? 1500, 15000));
        pollTimerRef.current = setTimeout(() => {
          pollVerificationStatus(
            data.requestId!,
            selectedMethod,
            amountValidation.amount!,
            nextSession,
            deadlineAt,
            0
          );
        }, delayMs);
        return;
      }

      inFlightRef.current = false;
      setVerifyState('failed');
      setDepositOutcomeStatus(
        data.depositStatus ?? (res.status === 409 ? 'DUPLICATE' : 'FAILED')
      );
      setFailureCategory(
        data.failureCategory ||
          (res.status === 429
            ? 'rate_limit'
            : res.status === 409
            ? 'duplicate'
            : res.status >= 500
            ? 'api_error'
            : 'transaction_failed')
      );
      setRetryableFailure(Boolean(data.retryable));
      if (data.requestId && (data.failureCategory === 'api_error' || data.failureCategory === 'network_error')) {
        setPendingRequestId(data.requestId);
        pendingReferenceRef.current = `${selectedMethod}:${validation.reference}`;
      } else {
        idempotencyAttemptRef.current = null;
      }
      setDepositValidation(null);
      setErrorMessage(
        data.error || data.message || `Transaction verification failed (HTTP ${res.status}).`
      );
      if (res.status === 403 || res.status === 429) {
        void loadDepositConfig();
      }
    } catch {
      if (!isMountedRef.current || !isOpen) return;
      inFlightRef.current = false;
      setVerifyState('failed');
      setFailureCategory('network_error');
      setRetryableFailure(true);
      setErrorMessage(
        'Unable to reach verification server. Please check your connection and try again.'
      );
    }
  };

  const handleCancelPendingWithdrawal = async (withdrawalId: string) => {
    if (!user?.id || wdActionBusy) return;
    setWdActionBusy(true);
    setWdBanner(null);
    const idempotencyKey = `wallet-cancel-${withdrawalId}-${Date.now()}`;
    try {
      const res = await authFetch(`/api/wallet/withdrawals/${encodeURIComponent(withdrawalId)}/cancel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({ reason: 'Cancelled by player' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to cancel pending withdrawal.');
      }
      if (data.wallet) {
        setWalletSnapshot(data.wallet);
        onBalanceUpdated?.(data.wallet.availableBalance);
      }
      setWdBanner({
        type: 'success',
        text: 'Pending withdrawal cancelled and reserved funds released back to available balance.',
      });
      await Promise.all([loadWalletAndWithdrawals(), loadLedgerHistory()]);
    } catch (err) {
      setWdBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to cancel withdrawal.',
      });
    } finally {
      setWdActionBusy(false);
    }
  };

  const liveAvailableBalance =
    creditedNotice?.newBalanceETB ?? walletSnapshot?.availableBalance ?? user?.balance ?? 0;
  const liveReservedBalance = walletSnapshot?.reservedBalance ?? 0;
  const pendingWithdrawalsCount = withdrawalsList.filter((w) =>
    ['PENDING', 'UNDER_REVIEW', 'APPROVED', 'PROCESSING_PAYMENT'].includes(w.status)
  ).length;

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      title={t.walletTitle}
      subtitle={t.walletSubtitle}
      headerIcon={<WalletIcon className="w-5 h-5" />}
    >
      {!user ? (
        <DialogBody className="py-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-[#F1F5F9] text-[#475569] flex items-center justify-center mx-auto">
            <WalletIcon className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-display text-sm font-bold text-[#0F172A]">{t.notSignedIn}</h3>
            <p className="text-xs text-[#64748B]">
              Sign in to manage deposits, withdrawals, and your ETB wallet ledger.
            </p>
          </div>
          {onOpenAuth && (
            <Button
              variant="primary"
              size="md"
              onClick={() => {
                onClose();
                onOpenAuth();
              }}
            >
              {t.signIn}
            </Button>
          )}
        </DialogBody>
      ) : (
        <DialogBody className="space-y-4 text-xs text-[#475569]">
          {/* Wallet Balance & Financial Summary Strip */}
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] overflow-hidden">
            <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-[#E2E8F0]">
              <div className="px-4 py-3 bg-white flex items-center justify-between gap-3">
                <div>
                  <span className="text-[11px] font-display font-semibold text-[#16A34A] block">
                    {t.availableBalance}
                  </span>
                  <span className="text-[11px] text-[#64748B]">
                    {language === 'am' ? 'ለጨዋታ እና ለማውጣት ዝግጁ' : 'Ready for play or payout'}
                  </span>
                </div>
                <span className="font-mono tabular-nums font-bold text-[#16A34A] text-base sm:text-lg">
                  {liveAvailableBalance.toFixed(2)} ETB
                </span>
              </div>

              <div className="px-4 py-3 bg-white flex items-center justify-between gap-3">
                <div>
                  <span className="text-[11px] font-display font-semibold text-[#D97706] block">
                    {language === 'am' ? 'የተያዘ ሂሳብ' : 'Reserved Balance'}
                  </span>
                  <span className="text-[11px] text-[#64748B]">
                    {pendingWithdrawalsCount > 0
                      ? `${pendingWithdrawalsCount} pending payout hold(s)`
                      : 'No active payout holds'}
                  </span>
                </div>
                <span className="font-mono tabular-nums font-bold text-[#D97706] text-base sm:text-lg">
                  {liveReservedBalance.toFixed(2)} ETB
                </span>
              </div>
            </div>

            {walletSummary && (
              <div className="border-t border-[#E2E8F0] px-4 py-2 grid grid-cols-3 gap-2 text-[11px] bg-[#F8FAFC]">
                <div className="min-w-0">
                  <span className="text-[#64748B] block truncate">Deposited</span>
                  <span className="font-mono tabular-nums font-bold text-[#0F172A]">
                    {walletSummary.totalDeposited.toFixed(2)} ETB
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-[#64748B] block truncate">Withdrawn</span>
                  <span className="font-mono tabular-nums font-bold text-[#0F172A]">
                    {walletSummary.totalWithdrawn.toFixed(2)} ETB
                  </span>
                </div>
                <div className="min-w-0 text-right sm:text-left">
                  <span className="text-[#64748B] block truncate">Bingo Prizes</span>
                  <span className="font-mono tabular-nums font-bold text-[#0f766e]">
                    {walletSummary.totalBingoPrizes.toFixed(2)} ETB
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* 3-Tab Segmented Navigation */}
          <div className="grid grid-cols-3 gap-1 bg-[#F1F5F9] p-1 rounded-xl border border-[#CBD5E1]">
            <button
              type="button"
              onClick={() => setActiveWalletTab('deposit')}
              className={`min-w-0 min-h-[42px] px-1.5 sm:px-2.5 py-2 rounded-lg font-display font-semibold text-[11px] sm:text-xs flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                activeWalletTab === 'deposit'
                  ? 'bg-[#16A34A] text-white shadow-[var(--shadow-xs)]'
                  : 'text-[#475569] hover:text-[#0F172A] hover:bg-white/70'
              }`}
            >
              <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t.depositTab}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveWalletTab('withdraw')}
              className={`min-w-0 min-h-[42px] px-1.5 sm:px-2.5 py-2 rounded-lg font-display font-semibold text-[11px] sm:text-xs flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                activeWalletTab === 'withdraw'
                  ? 'bg-[#7C3AED] text-white shadow-[var(--shadow-xs)]'
                  : 'text-[#475569] hover:text-[#0F172A] hover:bg-white/70'
              }`}
            >
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t.withdrawTab}</span>
              {pendingWithdrawalsCount > 0 && (
                <span
                  className={`px-1 sm:px-1.5 py-0.5 rounded font-mono tabular-nums text-[10px] font-bold shrink-0 ${
                    activeWalletTab === 'withdraw'
                      ? 'bg-white/20 text-white'
                      : 'bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A]'
                  }`}
                >
                  {pendingWithdrawalsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveWalletTab('history')}
              className={`min-w-0 min-h-[42px] px-1.5 sm:px-2.5 py-2 rounded-lg font-display font-semibold text-[11px] sm:text-xs flex items-center justify-center gap-1 sm:gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                activeWalletTab === 'history'
                  ? 'bg-[#172554] text-white shadow-[var(--shadow-xs)]'
                  : 'text-[#475569] hover:text-[#0F172A] hover:bg-white/70'
              }`}
            >
              <History className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t.walletLedger}</span>
            </button>
          </div>

          {activeWalletTab === 'withdraw' ? (
            <div className="space-y-3">
              {wdBanner && (
                <div
                  role="status"
                  className={`rounded-xl border px-3.5 py-2.5 flex items-start justify-between gap-2 text-xs font-medium ${
                    wdBanner.type === 'success'
                      ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                      : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {wdBanner.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                    )}
                    <span>{wdBanner.text}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setWdBanner(null)}
                    className="text-[11px] font-semibold underline shrink-0 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              <WithdrawPanel
                userId={user.id}
                availableBalance={liveAvailableBalance}
                reservedBalance={liveReservedBalance}
                withdrawals={withdrawalsList}
                loadingWithdrawals={loadingWithdrawals}
                onNotifySuccess={(msg) => setWdBanner({ type: 'success', text: msg })}
                onNotifyError={(msg) => setWdBanner({ type: 'error', text: msg })}
                onWalletUpdated={(updatedWallet) => {
                  setWalletSnapshot(updatedWallet);
                  onBalanceUpdated?.(updatedWallet.availableBalance);
                  void loadWalletAndWithdrawals();
                  void loadLedgerHistory();
                }}
                onCancelPendingWithdrawal={handleCancelPendingWithdrawal}
                actionBusy={wdActionBusy}
              />
            </div>
          ) : activeWalletTab === 'history' ? (
            <div className="space-y-3">
              {/* Ledger Filter Bar */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <div className="sm:col-span-5">
                  <Input
                    value={ledgerSearch}
                    onChange={(e) => setLedgerSearch(e.target.value)}
                    placeholder="Search reference or note..."
                    aria-label="Search wallet ledger"
                    leftAddon={<Search className="w-3.5 h-3.5" />}
                  />
                </div>
                <div className="sm:col-span-3">
                  <Select
                    value={ledgerTypeFilter}
                    onChange={(e) => setLedgerTypeFilter(e.target.value as WalletTransactionType | 'ALL')}
                    aria-label="Filter transactions by type"
                  >
                    <option value="ALL">All Types</option>
                    <option value="ENTRY_FEE">Card Registration</option>
                    <option value="DEPOSIT">Deposit</option>
                    <option value="WITHDRAWAL">Withdrawal</option>
                    <option value="WITHDRAWAL_RELEASE">Withdrawal Release</option>
                    <option value="BINGO_PRIZE">Bingo Prize</option>
                    <option value="REFUND">Refund</option>
                    <option value="ADMIN_ADJUSTMENT">Adjustment</option>
                  </Select>
                </div>
                <div className="sm:col-span-2">
                  <Select
                    value={ledgerStatusFilter}
                    onChange={(e) => setLedgerStatusFilter(e.target.value as WalletTransactionStatus | 'ALL')}
                    aria-label="Filter transactions by status"
                  >
                    <option value="ALL">All</option>
                    <option value="COMPLETED">Completed</option>
                    <option value="PENDING">Pending</option>
                    <option value="FAILED">Failed</option>
                    <option value="REVERSED">Reversed</option>
                  </Select>
                </div>
                <div className="sm:col-span-2 flex justify-end">
                  <Button
                    variant="neutral"
                    size="sm"
                    fullWidth
                    loading={loadingLedger}
                    onClick={() => void loadLedgerHistory()}
                    leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                  >
                    Refresh
                  </Button>
                </div>
              </div>

              {loadingLedger ? (
                <Card variant="subtle" padding="md" className="flex items-center justify-center gap-2 text-[#475569]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#172554]" />
                  <span>Loading ledger history...</span>
                </Card>
              ) : filteredLedgerEntries.length === 0 ? (
                <Card variant="subtle" padding="lg" className="text-center space-y-1.5">
                  <History className="w-6 h-6 text-[#64748B] mx-auto" />
                  <div className="font-display font-bold text-[#0F172A] text-sm">
                    No transactions found
                  </div>
                  <p className="text-xs text-[#64748B]">
                    Deposits, withdrawals, releases, and bingo payouts appear here automatically.
                  </p>
                </Card>
              ) : (
                <div className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-xl overflow-hidden bg-white">
                  {filteredLedgerEntries.map((tx) => {
                    const isCredit = tx.direction !== 'debit';
                    return (
                      <div key={tx.id} className="p-3.5 flex items-start justify-between gap-3 hover:bg-[#F8FAFC] transition-colors">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-display font-bold text-[#0F172A] text-xs">
                              {tx.type.replace(/_/g, ' ')}
                            </span>
                            <Badge variant={getLedgerStatusVariant(tx.status)} size="sm">
                              {tx.status}
                            </Badge>
                          </div>
                          <div className="text-xs text-[#475569] break-words leading-snug">
                            {tx.description}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-[#64748B] flex flex-wrap gap-x-2.5 gap-y-0.5">
                            <span>{new Date(tx.createdAt).toLocaleString()}</span>
                            {tx.externalReference && <span>Ref: {tx.externalReference}</span>}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div
                            className={`font-mono tabular-nums font-bold text-sm ${
                              isCredit ? 'text-[#16A34A]' : 'text-[#DC2626]'
                            }`}
                          >
                            {isCredit ? '+' : '-'}{tx.amount.toFixed(2)} ETB
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-[#475569] mt-0.5">
                            Bal: {tx.newBalance.toFixed(2)} ETB
                          </div>
                          {tx.newReservedBalance > 0 && (
                            <div className="text-[11px] font-mono tabular-nums text-[#D97706]">
                              Res: {tx.newReservedBalance.toFixed(2)} ETB
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {areDepositsGloballyPaused && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] flex items-start gap-2.5 text-xs text-[#92400E] font-medium"
                >
                  <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                  <span>
                    New deposits are temporarily paused by an administrator. Please check back shortly.
                  </span>
                </div>
              )}

              {isDepositRestricted && depositRestriction && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] flex items-start gap-2.5 text-xs text-[#991B1B]"
                >
                  <Lock className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-display font-bold">
                      Deposits Temporarily Restricted ({depositRestriction.scope})
                    </div>
                    <div>
                      {depositRestriction.reason ||
                        'Your account has a temporary deposit hold for financial review.'}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums">
                      {depositRestriction.expiresAt
                        ? `Expires: ${new Date(depositRestriction.expiresAt).toLocaleString()}`
                        : 'Active until lifted by an administrator'}
                    </div>
                  </div>
                </div>
              )}

              {loadingMethods ? (
                <Card variant="subtle" padding="md" className="flex items-center gap-3 text-[#475569]">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0 text-[#172554]" />
                  <span className="text-xs font-medium">{t.loadingPaymentMethods}</span>
                </Card>
              ) : !hasEnabledMethod ? (
                <div className="p-6 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] text-center space-y-2">
                  <AlertTriangle className="w-6 h-6 text-[#D97706] mx-auto" />
                  <h3 className="font-display text-sm font-bold text-[#92400E]">
                    {t.noPaymentMethodsAvailable}
                  </h3>
                  <p className="text-xs text-[#92400E] max-w-md mx-auto leading-relaxed">
                    {t.noPaymentMethodsAvailableDesc}
                  </p>
                </div>
              ) : (
                <form onSubmit={handleVerifySubmit} className="space-y-4">
                  {/* Step 1: Deposit Amount */}
                  <div className="space-y-2">
                    <Input
                      id="deposit-amount-input"
                      type="number"
                      min="1"
                      step="0.01"
                      tabular
                      label={t.depositAmountLabel}
                      error={amountFieldError}
                      disabled={verifyState === 'loading' || isDepositCompleted}
                      value={depositAmountInput}
                      onChange={(e) => {
                        setDepositAmountInput(e.target.value);
                        setAmountFieldError(null);
                        if (verifyState === 'failed' || (verifyState === 'verified' && !isDepositCompleted)) {
                          setVerifyState('idle');
                          setErrorMessage(null);
                          setFailureCategory(null);
                          setDepositOutcomeStatus(null);
                          setDepositValidation(null);
                          setStatusMessage(null);
                        }
                      }}
                      placeholder={t.depositAmountPlaceholder}
                      rightAddon={<span className="text-xs font-mono font-bold text-[#475569]">ETB</span>}
                    />

                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_DEPOSIT_AMOUNTS.map((amt) => {
                        const isChosen = depositAmountInput === String(amt);
                        return (
                          <button
                            key={amt}
                            type="button"
                            disabled={verifyState === 'loading' || isDepositCompleted}
                            onClick={() => {
                              setDepositAmountInput(String(amt));
                              setAmountFieldError(null);
                              if (verifyState === 'failed' || (verifyState === 'verified' && !isDepositCompleted)) {
                                setVerifyState('idle');
                                setErrorMessage(null);
                                setFailureCategory(null);
                                setDepositOutcomeStatus(null);
                                setDepositValidation(null);
                                setStatusMessage(null);
                              }
                            }}
                            className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-mono tabular-nums font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                              isChosen
                                ? 'bg-[#eff6ff] border-[#172554] text-[#172554]'
                                : 'bg-white border-[#CBD5E1] text-[#475569] hover:bg-[#F1F5F9]'
                            }`}
                          >
                            {amt} ETB
                          </button>
                        );
                      })}
                    </div>

                    {depositConfig?.limits && (
                      <p className="text-[11px] font-mono tabular-nums text-[#64748B]">
                        Limits: {depositConfig.limits.minDepositETB.toLocaleString()} –{' '}
                        {depositConfig.limits.maxDepositETB.toLocaleString()} ETB
                        {depositConfig.limits.dailyDepositLimitETB
                          ? ` · Daily Cap: ${depositConfig.limits.dailyDepositLimitETB.toLocaleString()} ETB`
                          : ''}
                        {depositConfig.allowance
                          ? ` (${depositConfig.allowance.dailyRemainingETB.toLocaleString(undefined, {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })} ETB remaining today)`
                          : ''}
                      </p>
                    )}
                  </div>

                  {/* Step 2: Payment Method Selection */}
                  <div className="space-y-1.5">
                    <span className="block font-display text-xs font-semibold text-[#0F172A]">
                      {t.paymentMethod}
                    </span>
                    <div className={`grid gap-2.5 ${visibleMethods.length === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
                      {visibleMethods.map((method) => {
                        const Icon = method.icon;
                        const isSelected = selectedMethod === method.id;
                        return (
                          <button
                            key={method.id}
                            type="button"
                            disabled={verifyState === 'loading' || isDepositCompleted}
                            onClick={() => handleMethodSelect(method.id)}
                            className={`min-h-[72px] p-3 rounded-xl border text-left transition-colors flex flex-col justify-between ${
                              verifyState === 'loading' || isDepositCompleted
                                ? 'opacity-60 cursor-not-allowed'
                                : 'cursor-pointer'
                            } ${
                              isSelected
                                ? 'bg-[#eff6ff] border-[#172554] text-[#0F172A]'
                                : 'bg-white border-[#CBD5E1] text-[#475569] hover:bg-[#F8FAFC]'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <Icon
                                className={`w-4 h-4 ${
                                  isSelected ? 'text-[#172554]' : 'text-[#64748B]'
                                }`}
                              />
                              {isSelected && (
                                <CheckCircle2 className="w-4 h-4 text-[#14B8A6] shrink-0" />
                              )}
                            </div>
                            <div className="mt-1.5">
                              <div className="font-display font-bold text-xs sm:text-sm text-[#0F172A] truncate">
                                {language === 'am' ? method.labelAm : method.label}
                              </div>
                              <div className="text-[11px] text-[#64748B] truncate">
                                {method.subtitle}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Assigned Receiving Accounts */}
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-2">
                    <div className="font-display font-semibold text-[#0F172A] text-xs">
                      {t.assignedReceivingNumbersLabel} ({activeMethodMeta.label})
                    </div>

                    <div className="space-y-1.5">
                      {methodAccounts.map((acc) => {
                        const isChosen = selectedReceivingAccountId === acc.id;
                        const showRadio = methodAccounts.length > 1;
                        return (
                          <div
                            key={acc.id}
                            className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg border bg-white ${
                              showRadio && isChosen ? 'border-[#172554]' : 'border-[#E2E8F0]'
                            }`}
                          >
                            <div
                              onClick={() => {
                                if (showRadio && !isBusy) setSelectedReceivingAccountId(acc.id);
                              }}
                              className={`min-w-0 flex items-center gap-2.5 ${
                                showRadio ? 'cursor-pointer flex-1' : ''
                              }`}
                            >
                              {showRadio && (
                                <input
                                  type="radio"
                                  name="selected-receiving-account"
                                  checked={isChosen}
                                  onChange={() => setSelectedReceivingAccountId(acc.id)}
                                  disabled={isBusy}
                                  className="accent-[#172554]"
                                />
                              )}
                              <div className="min-w-0">
                                <div className="font-mono tabular-nums font-bold text-[#0F172A] text-xs truncate">
                                  {acc.accountNumber}
                                </div>
                                {acc.accountName && (
                                  <div className="text-[11px] text-[#64748B] truncate">
                                    {acc.accountName}
                                  </div>
                                )}
                              </div>
                            </div>

                            <Button
                              variant={copiedAccountId === acc.id ? 'success' : 'neutral'}
                              size="xs"
                              onClick={() => handleCopyAccount(acc.id, acc.accountNumber)}
                              leftIcon={
                                copiedAccountId === acc.id ? (
                                  <Check className="w-3.5 h-3.5" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )
                              }
                            >
                              {copiedAccountId === acc.id ? t.copiedAccount : t.copyAccount}
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Step 3: Reference Input */}
                  <Input
                    id="verify-et-reference"
                    type="text"
                    maxLength={500}
                    tabular
                    label={t.referenceNumberLabel}
                    hint={activeMethodMeta.helperText}
                    error={referenceFieldError}
                    disabled={verifyState === 'loading' || isDepositCompleted}
                    value={referenceInput}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setReferenceInput(nextVal);
                      setReferenceFieldError(null);
                      if (
                        (verifyState === 'failed' || verifyState === 'pending' || (verifyState === 'verified' && !isDepositCompleted)) &&
                        pendingReferenceRef.current !== `${selectedMethod}:${nextVal.trim()}`
                      ) {
                        clearPollTimer();
                        inFlightRef.current = false;
                        pendingReferenceRef.current = '';
                        setVerifyState('idle');
                        setErrorMessage(null);
                        setFailureCategory(null);
                        setDepositOutcomeStatus(null);
                        setDepositValidation(null);
                        setRetryableFailure(false);
                        setStatusMessage(null);
                        setPendingRequestId(null);
                      }
                    }}
                    placeholder={activeMethodMeta.placeholder}
                  />

                  {/* Verify Action Row */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#475569]">
                      <ShieldCheck className="w-4 h-4 text-[#16A34A] shrink-0" />
                      <span>
                        {isDepositCompleted
                          ? 'Verified & credited to your ETB wallet'
                          : 'Verified via Verify.ET · Credited only on exact ETB match'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                      {isDepositCompleted && (
                        <Button
                          variant="neutral"
                          size="md"
                          onClick={handleResetForNewDeposit}
                        >
                          New Deposit
                        </Button>
                      )}

                      <Button
                        type="submit"
                        variant={
                          isDepositBlocked
                            ? 'neutral'
                            : isDepositCompleted
                            ? 'success'
                            : 'success'
                        }
                        size="md"
                        loading={isBusy}
                        disabled={isBusy || isDepositCompleted || isDepositBlocked}
                        leftIcon={
                          isDepositCompleted ? (
                            <CheckCircle2 className="w-4 h-4" />
                          ) : isDepositRestricted ? (
                            <AlertCircle className="w-4 h-4" />
                          ) : areDepositsGloballyPaused ? (
                            <AlertTriangle className="w-4 h-4" />
                          ) : (
                            <ShieldCheck className="w-4 h-4" />
                          )
                        }
                      >
                        {isBusy
                          ? t.verifyingButton
                          : isDepositCompleted
                          ? 'Deposit Verified'
                          : isDepositRestricted
                          ? 'Deposits Restricted'
                          : areDepositsGloballyPaused
                          ? 'Deposits Paused'
                          : t.verifyButton}
                      </Button>
                    </div>
                  </div>
                </form>
              )}

              {/* LOADING STATE */}
              {verifyState === 'loading' && (
                <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex items-center gap-3">
                  <Loader2 className="w-5 h-5 text-[#172554] animate-spin shrink-0" />
                  <div>
                    <div className="font-display font-bold text-[#0F172A] text-xs">
                      Verifying with Verify.ET
                    </div>
                    <div className="text-[11px] text-[#64748B] mt-0.5">
                      Checking {activeMethodMeta.label} transaction details securely...
                    </div>
                  </div>
                </div>
              )}

              {/* PENDING STATE */}
              {verifyState === 'pending' && (
                <div className="p-3.5 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Clock className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="font-display font-bold text-[#92400E] text-xs">
                        Verification Pending
                      </div>
                      <p className="text-[11px] text-[#92400E] mt-0.5">
                        {statusMessage || 'Waiting for Verify.ET confirmation...'}
                      </p>
                      {pendingRequestId && (
                        <p className="text-[10px] font-mono text-[#92400E] mt-1 break-all">
                          Request ID: {pendingRequestId}
                        </p>
                      )}
                    </div>
                  </div>
                  {pendingRequestId && (
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={handleManualStatusRefresh}
                      leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                    >
                      {t.checkStatusButton}
                    </Button>
                  )}
                </div>
              )}

              {/* FAILED STATE */}
              {verifyState === 'failed' && errorMessage && (
                <div
                  role="alert"
                  className={`p-3.5 rounded-xl border flex flex-wrap items-start justify-between gap-3 ${
                    failureCategory === 'api_error' ||
                    failureCategory === 'network_error' ||
                    failureCategory === 'rate_limit'
                      ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                      : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    {failureCategory === 'api_error' ||
                    failureCategory === 'network_error' ||
                    failureCategory === 'rate_limit' ? (
                      <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-1 min-w-0">
                      <div className="font-display font-bold text-xs">
                        {failureCategory === 'rate_limit'
                          ? 'Temporary Deposit Restriction'
                          : failureCategory === 'duplicate' || depositOutcomeStatus === 'DUPLICATE'
                          ? 'Duplicate Transaction Reference'
                          : failureCategory === 'not_found'
                          ? 'Transaction Not Found'
                          : failureCategory === 'api_error'
                          ? 'Verify.ET Service Error'
                          : failureCategory === 'network_error'
                          ? 'Network Connection Error'
                          : 'Verification Failed'}
                      </div>
                      <p className="text-xs leading-relaxed">{errorMessage}</p>
                      {retryableFailure &&
                        failureCategory !== 'api_error' &&
                        failureCategory !== 'network_error' &&
                        failureCategory !== 'rate_limit' && (
                          <p className="text-[11px] font-medium">
                            This upstream failure is marked retryable by Verify.ET — please try verifying again shortly.
                          </p>
                        )}
                      {pendingRequestId &&
                        (failureCategory === 'api_error' || failureCategory === 'network_error') && (
                          <p className="text-[10px] font-mono break-all">
                            Preserved Request ID: {pendingRequestId}
                          </p>
                        )}
                    </div>
                  </div>
                  {pendingRequestId &&
                    (failureCategory === 'api_error' || failureCategory === 'network_error') && (
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={handleManualStatusRefresh}
                        leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                      >
                        Retry Status Check
                      </Button>
                    )}
                </div>
              )}

              {/* VERIFIED OUTCOME MESSAGES ONLY */}
              {verifyState === 'verified' && (
                <div className="space-y-3">
                  {depositValidation ? (
                    <div
                      role="status"
                      className={`p-3.5 rounded-xl border flex items-start gap-3 ${
                        depositValidation.canMakeDeposit
                          ? 'bg-[#16A34A] border-[#15803D] text-white'
                          : depositValidation.receiverMatched && depositValidation.amountMatched === false
                          ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                          : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                      }`}
                    >
                      {depositValidation.canMakeDeposit ? (
                        <CheckCircle2 className="w-5 h-5 text-white shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle
                          className={`w-5 h-5 shrink-0 mt-0.5 ${
                            depositValidation.receiverMatched && depositValidation.amountMatched === false
                              ? 'text-[#D97706]'
                              : 'text-[#DC2626]'
                          }`}
                        />
                      )}
                      <div className="space-y-1 min-w-0">
                        <div className="font-display font-bold text-sm flex flex-wrap items-center gap-2">
                          <span>
                            {depositValidation.canMakeDeposit
                              ? creditedNotice?.credited
                                ? 'Deposit Made Successfully'
                                : t.validTransactionMakeDeposit
                              : depositOutcomeStatus === 'AMOUNT_MISMATCH'
                              ? 'Amount Mismatch — Not Credited'
                              : depositOutcomeStatus === 'RECEIVER_MISMATCH' || !depositValidation.receiverMatched
                              ? t.receivingAccountUnconfirmed
                              : t.depositValidationTitle}
                          </span>
                          {depositOutcomeStatus && (
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase ${
                                depositValidation.canMakeDeposit
                                  ? 'bg-white/20 text-white'
                                  : 'bg-white text-[#0F172A] border border-[#E2E8F0]'
                              }`}
                            >
                              {depositOutcomeStatus}
                            </span>
                          )}
                        </div>
                        <p className="text-xs leading-relaxed">
                          {depositValidation.canMakeDeposit
                            ? creditedNotice?.credited
                              ? `Credited ${(
                                  creditedNotice.creditedAmountETB ??
                                  depositValidation.verifiedAmount ??
                                  Number(depositAmountInput || 0)
                                ).toFixed(2)} ETB to your wallet${
                                  depositValidation.matchedAccountNumber
                                    ? ` via ${depositValidation.matchedAccountNumber}${
                                        depositValidation.matchedAccountName
                                          ? ` (${depositValidation.matchedAccountName})`
                                          : ''
                                      }`
                                    : ''
                                }.${
                                  typeof creditedNotice.newBalanceETB === 'number'
                                    ? ` Updated wallet balance: ${creditedNotice.newBalanceETB.toFixed(2)} ETB.`
                                    : ''
                                }`
                              : depositValidation.matchedAccountNumber
                              ? `Confirmed transfer to assigned receiving account ${depositValidation.matchedAccountNumber}${
                                  depositValidation.matchedAccountName
                                    ? ` (${depositValidation.matchedAccountName})`
                                    : ''
                                }.`
                              : depositValidation.message
                            : depositOutcomeStatus === 'AMOUNT_MISMATCH'
                            ? `${depositValidation.message} No funds were credited — enter the exact transferred ETB amount above and click Verify again with the same transaction reference.`
                            : `${depositValidation.message} Your wallet balance was not credited.`}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div
                      role="status"
                      className="p-3.5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] text-[#166534] flex items-start gap-3"
                    >
                      <CheckCircle2 className="w-5 h-5 text-[#16A34A] shrink-0 mt-0.5" />
                      <div className="space-y-1 min-w-0">
                        <div className="font-display font-bold text-sm">
                          {creditedNotice?.credited
                            ? 'Deposit Made Successfully'
                            : 'Transaction Verified'}
                        </div>
                        <p className="text-xs leading-relaxed">
                          {statusMessage || 'Transaction verified by Verify.ET.'}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </DialogBody>
      )}
    </Dialog>
  );
};
