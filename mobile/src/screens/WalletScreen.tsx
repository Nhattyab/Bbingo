import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  Landmark,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react-native';
import type {
  AvailablePlayerPaymentMethod,
  VerifyEtApiResponse,
  VerifyEtPaymentMethod,
} from '../shared/types/bingo';
import type {
  DepositLimitsConfig,
  DepositRequest,
  Wallet as PlayerWallet,
  WalletLedgerEntry,
  WithdrawalLimitsConfig,
  WithdrawalRequest,
} from '../shared/types/wallet';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { authFetch, parseApiError, parseApiJson } from '../services/apiClient';
import { mobileSoundManager } from '../services/soundManager';
import { COLORS, RADII } from '../theme/tokens';
import { Badge, type BadgeTone } from '../components/Badge';

type WalletTab = 'deposit' | 'withdraw' | 'ledger';

const QUICK_AMOUNTS = [50, 100, 250, 500, 1000];

export const WalletScreen: React.FC = () => {
  const { user, refreshUser, updateBalanceLocally } = useAuth();
  const { t, language } = useLanguage();

  const [tab, setTab] = useState<WalletTab>('deposit');
  const [refreshing, setRefreshing] = useState(false);

  const [wallet, setWallet] = useState<PlayerWallet | null>(null);
  const [availableMethods, setAvailableMethods] = useState<AvailablePlayerPaymentMethod[]>([]);
  const [depositLimits, setDepositLimits] = useState<DepositLimitsConfig | null>(null);
  const [depositRequests, setDepositRequests] = useState<DepositRequest[]>([]);

  const [selectedMethod, setSelectedMethod] = useState<VerifyEtPaymentMethod>('telebirr');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [smsText, setSmsText] = useState('');
  const [extractingSms, setExtractingSms] = useState(false);
  const [depositAmount, setDepositAmount] = useState('');
  const [depositRef, setDepositRef] = useState('');
  const [depositBusy, setDepositBusy] = useState(false);
  const [depositBanner, setDepositBanner] = useState<{
    tone: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [pendingRequestId, setPendingRequestId] = useState<string | null>(null);

  const [wdLimits, setWdLimits] = useState<WithdrawalLimitsConfig | null>(null);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [wdProvider, setWdProvider] = useState<'TELEBIRR' | 'CBE'>('TELEBIRR');
  const [wdAccount, setWdAccount] = useState('');
  const [wdHolder, setWdHolder] = useState('');
  const [wdAmount, setWdAmount] = useState('');
  const [wdBusy, setWdBusy] = useState(false);
  const [wdBanner, setWdBanner] = useState<{ tone: 'success' | 'error'; text: string } | null>(
    null
  );

  const [ledger, setLedger] = useState<WalletLedgerEntry[]>([]);
  const [ledgerFilter, setLedgerFilter] = useState<string>('ALL');
  const [loadingLedger, setLoadingLedger] = useState(false);

  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, []);

  const loadWalletOverview = useCallback(async () => {
    if (!user?.id) return;
    try {
      const [wRes, mRes, dcRes, drRes, wcRes, wlRes] = await Promise.all([
        authFetch('/api/wallet'),
        authFetch('/api/verify-et/payment-methods'),
        authFetch('/api/wallet/deposit-config'),
        authFetch('/api/wallet/deposit-requests'),
        authFetch('/api/wallet/withdrawal-config'),
        authFetch('/api/wallet/withdrawals'),
      ]);

      if (!mountedRef.current) return;

      if (wRes.ok) {
        const wData = await parseApiJson<{ wallet?: PlayerWallet }>(wRes);
        if (wData?.wallet) {
          setWallet(wData.wallet);
          updateBalanceLocally(wData.wallet.availableBalance);
        }
      }
      if (mRes.ok) {
        const mData = await parseApiJson<{ methods?: AvailablePlayerPaymentMethod[] }>(mRes);
        const list = Array.isArray(mData?.methods) ? mData.methods : [];
        setAvailableMethods(list);
        if (list.length > 0) {
          const matching = list.find((m) => m.method === selectedMethod) || list[0];
          setSelectedMethod(matching.method);
          if (!matching.accounts.some((a) => a.id === selectedAccountId)) {
            setSelectedAccountId(matching.accounts[0]?.id || '');
          }
        }
      }
      if (dcRes.ok) {
        const dcData = await parseApiJson<{ limits?: DepositLimitsConfig }>(dcRes);
        if (dcData?.limits) setDepositLimits(dcData.limits);
      }
      if (drRes.ok) {
        const drData = await parseApiJson<{ depositRequests?: DepositRequest[] }>(drRes);
        if (Array.isArray(drData?.depositRequests)) setDepositRequests(drData.depositRequests);
      }
      if (wcRes.ok) {
        const wcData = await parseApiJson<{ limits?: WithdrawalLimitsConfig }>(wcRes);
        if (wcData?.limits) setWdLimits(wcData.limits);
      }
      if (wlRes.ok) {
        const wlData = await parseApiJson<{ withdrawals?: WithdrawalRequest[] }>(wlRes);
        if (Array.isArray(wlData?.withdrawals)) setWithdrawals(wlData.withdrawals);
      }
    } catch {
      // Transient fetch failure
    }
  }, [user?.id, selectedMethod, selectedAccountId, updateBalanceLocally]);

  const loadLedger = useCallback(async () => {
    if (!user?.id) return;
    setLoadingLedger(true);
    try {
      const res = await authFetch(
        `/api/wallet/transactions?type=${encodeURIComponent(ledgerFilter)}&limit=100`
      );
      if (res.ok) {
        const data = await parseApiJson<{ transactions?: WalletLedgerEntry[] }>(res);
        setLedger(Array.isArray(data?.transactions) ? data.transactions : []);
      }
    } finally {
      if (mountedRef.current) setLoadingLedger(false);
    }
  }, [user?.id, ledgerFilter]);

  useEffect(() => {
    void loadWalletOverview();
  }, [loadWalletOverview]);

  useEffect(() => {
    if (tab === 'ledger') {
      void loadLedger();
    }
  }, [tab, loadLedger]);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([loadWalletOverview(), loadLedger(), refreshUser()]);
    setRefreshing(false);
  };

  const handleCopyAccount = async (id: string, number: string) => {
    await Clipboard.setStringAsync(number);
    setCopiedId(id);
    mobileSoundManager.triggerTapHaptic();
    setTimeout(() => {
      if (mountedRef.current) setCopiedId(null);
    }, 1800);
  };

  const handleExtractSms = async () => {
    if (!smsText.trim()) return;
    setExtractingSms(true);
    setDepositBanner(null);
    try {
      const res = await authFetch('/api/wallet/deposit/extract-sms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawSmsText: smsText }),
      });
      const data = await parseApiJson<{
        extracted?: {
          providerDetected?: 'TELEBIRR' | 'CBE' | 'UNKNOWN';
          transactionReference?: string | null;
          amount?: number | null;
        };
        error?: string;
      }>(res);
      if (!res.ok || !data?.extracted) {
        setDepositBanner({
          tone: 'error',
          text: data?.error || 'Could not parse SMS text.',
        });
        return;
      }
      if (data.extracted.providerDetected === 'TELEBIRR') setSelectedMethod('telebirr');
      if (data.extracted.providerDetected === 'CBE') setSelectedMethod('cbe');
      if (data.extracted.transactionReference) setDepositRef(data.extracted.transactionReference);
      if (data.extracted.amount) setDepositAmount(String(data.extracted.amount));
      setDepositBanner({
        tone: 'warning',
        text: 'SMS details pre-filled. Tap "Verify & Deposit" to confirm via Verify.ET.',
      });
    } catch {
      setDepositBanner({ tone: 'error', text: 'Failed to analyze payment SMS.' });
    } finally {
      setExtractingSms(false);
    }
  };

  const pollStatus = useCallback(
    async (reqId: string, method: VerifyEtPaymentMethod, amt: number, attempt = 0) => {
      if (!mountedRef.current || attempt > 40) {
        setDepositBusy(false);
        setDepositBanner({
          tone: 'warning',
          text: 'Verification still pending. Tap "Check Status" to re-check.',
        });
        return;
      }
      try {
        const res = await authFetch(
          `/api/verify-et/status/${encodeURIComponent(reqId)}?method=${method}&depositAmount=${amt}`
        );
        const data = await parseApiJson<VerifyEtApiResponse>(res);
        if (!mountedRef.current) return;

        if (res.ok && data?.state === 'verified') {
          setDepositBusy(false);
          setPendingRequestId(null);
          mobileSoundManager.triggerSuccessHaptic();
          setDepositBanner({
            tone: 'success',
            text: data.credited
              ? `Credited +${(data.creditedAmountETB ?? amt).toFixed(2)} ETB to your wallet!`
              : data.message || 'Transaction verified.',
          });
          setDepositAmount('');
          setDepositRef('');
          setSmsText('');
          await Promise.all([loadWalletOverview(), refreshUser()]);
          return;
        }
        if (data?.state === 'pending') {
          const delay = Math.max(1200, Math.min(data.pollAfterMs ?? 2000, 10000));
          pollTimerRef.current = setTimeout(() => {
            void pollStatus(reqId, method, amt, attempt + 1);
          }, delay);
          return;
        }
        setDepositBusy(false);
        setDepositBanner({
          tone: 'error',
          text: data?.error || data?.message || 'Deposit verification failed.',
        });
      } catch {
        setDepositBusy(false);
        setDepositBanner({
          tone: 'error',
          text: 'Network interruption while checking verification status.',
        });
      }
    },
    [loadWalletOverview, refreshUser]
  );

  const handleSubmitDeposit = async () => {
    setDepositBanner(null);
    const amt = Number(depositAmount.trim());
    if (!Number.isFinite(amt) || amt <= 0) {
      setDepositBanner({ tone: 'error', text: 'Please enter a valid positive amount in ETB.' });
      return;
    }
    if (!depositRef.trim()) {
      setDepositBanner({ tone: 'error', text: 'Please enter your transaction reference or URL.' });
      return;
    }

    if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    setDepositBusy(true);

    try {
      const idempKey = `mob-dep-${user?.id || 'u'}-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 8)}`;
      const res = await authFetch('/api/verify-et/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempKey,
        },
        body: JSON.stringify({
          method: selectedMethod,
          depositAmount: amt,
          reference: depositRef.trim(),
          selectedReceivingAccountId: selectedAccountId || undefined,
        }),
      });
      const data = await parseApiJson<VerifyEtApiResponse>(res);

      if (res.ok && data?.state === 'verified') {
        setDepositBusy(false);
        mobileSoundManager.triggerSuccessHaptic();
        setDepositBanner({
          tone: 'success',
          text: data.credited
            ? `Credited +${(data.creditedAmountETB ?? amt).toFixed(2)} ETB successfully!`
            : data.message || 'Transaction verified.',
        });
        setDepositAmount('');
        setDepositRef('');
        setSmsText('');
        await Promise.all([loadWalletOverview(), refreshUser()]);
        return;
      }

      if (data?.state === 'pending' && data.requestId) {
        setPendingRequestId(data.requestId);
        setDepositBanner({
          tone: 'warning',
          text: data.message || 'Verification queued on Verify.ET. Polling automatically...',
        });
        pollTimerRef.current = setTimeout(() => {
          void pollStatus(data.requestId!, selectedMethod, amt, 0);
        }, 1500);
        return;
      }

      setDepositBusy(false);
      setDepositBanner({
        tone: 'error',
        text:
          data?.error ||
          data?.message ||
          (await parseApiError(res, 'Deposit verification failed.')),
      });
    } catch {
      setDepositBusy(false);
      setDepositBanner({
        tone: 'error',
        text: 'Network error contacting verification server.',
      });
    }
  };

  const handleWithdraw = async () => {
    setWdBanner(null);
    const amt = Number(wdAmount.trim());
    if (!Number.isFinite(amt) || amt <= 0) {
      setWdBanner({ tone: 'error', text: 'Enter a valid withdrawal amount in ETB.' });
      return;
    }
    if (!wdAccount.trim() || !wdHolder.trim()) {
      setWdBanner({ tone: 'error', text: 'Enter destination account/phone and holder name.' });
      return;
    }
    setWdBusy(true);
    try {
      const idempKey = `mob-wd-${user?.id || 'u'}-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 8)}`;
      const res = await authFetch('/api/wallet/withdraw', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempKey,
        },
        body: JSON.stringify({
          provider: wdProvider,
          destinationAccount: wdAccount.trim(),
          accountHolderName: wdHolder.trim(),
          amount: amt,
        }),
      });
      const data = await parseApiJson<{ error?: string; withdrawal?: WithdrawalRequest }>(res);
      if (!res.ok) {
        setWdBanner({
          tone: 'error',
          text: data?.error || (await parseApiError(res, 'Withdrawal failed.')),
        });
      } else {
        mobileSoundManager.triggerSuccessHaptic();
        setWdBanner({
          tone: 'success',
          text: `Withdrawal request of ${amt.toFixed(2)} ETB submitted and reserved.`,
        });
        setWdAmount('');
        await Promise.all([loadWalletOverview(), refreshUser()]);
      }
    } catch {
      setWdBanner({ tone: 'error', text: 'Network error submitting withdrawal.' });
    } finally {
      setWdBusy(false);
    }
  };

  const handleCancelWithdrawal = async (id: string) => {
    setWdBusy(true);
    try {
      const res = await authFetch(`/api/wallet/withdrawals/${encodeURIComponent(id)}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Cancelled from mobile app' }),
      });
      if (res.ok) {
        setWdBanner({ tone: 'success', text: 'Withdrawal cancelled and reserved funds restored.' });
        await Promise.all([loadWalletOverview(), refreshUser()]);
      } else {
        setWdBanner({
          tone: 'error',
          text: await parseApiError(res, 'Unable to cancel withdrawal.'),
        });
      }
    } finally {
      setWdBusy(false);
    }
  };

  const visibleMethods = availableMethods.filter((m) => m.enabled && m.accounts.length > 0);
  const currentAccounts =
    visibleMethods.find((m) => m.method === selectedMethod)?.accounts || [];

  const getStatusTone = (status: string): BadgeTone => {
    if (status === 'COMPLETED' || status === 'VERIFIED' || status === 'PAID') return 'success';
    if (status === 'PENDING' || status === 'APPROVED' || status === 'PROCESSING') return 'warning';
    if (status === 'CANCELLED' || status === 'REVERSED') return 'neutral';
    return 'danger';
  };

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.navy} />
      }
    >
      {/* Balance Hero */}
      <View style={styles.heroCard}>
        <View style={styles.heroTop}>
          <View>
            <Text style={styles.heroLabel}>{t.availableBalance}</Text>
            <Text style={styles.heroBalance}>
              {(wallet?.availableBalance ?? user?.balance ?? 0).toFixed(2)} ETB
            </Text>
          </View>
          <Badge
            label={(user?.accountStatus || 'active').toUpperCase()}
            tone={!user?.accountStatus || user.accountStatus === 'active' ? 'accent' : 'warning'}
          />
        </View>
        {(wallet?.reservedBalance ?? 0) > 0 && (
          <Text style={styles.reservedText}>
            Reserved in pending withdrawals: {(wallet?.reservedBalance ?? 0).toFixed(2)} ETB
          </Text>
        )}
      </View>

      {/* Sub Tabs */}
      <View style={styles.tabRow}>
        <TouchableOpacity
          onPress={() => setTab('deposit')}
          style={[styles.tabBtn, tab === 'deposit' && styles.tabBtnActive]}
        >
          <ArrowDownLeft size={14} color={tab === 'deposit' ? COLORS.navy : COLORS.textSubtle} />
          <Text style={[styles.tabText, tab === 'deposit' && styles.tabTextActive]}>
            {t.depositTab}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setTab('withdraw')}
          style={[styles.tabBtn, tab === 'withdraw' && styles.tabBtnActive]}
        >
          <ArrowUpRight size={14} color={tab === 'withdraw' ? COLORS.navy : COLORS.textSubtle} />
          <Text style={[styles.tabText, tab === 'withdraw' && styles.tabTextActive]}>
            {t.withdrawTab}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setTab('ledger')}
          style={[styles.tabBtn, tab === 'ledger' && styles.tabBtnActive]}
        >
          <RefreshCw size={14} color={tab === 'ledger' ? COLORS.navy : COLORS.textSubtle} />
          <Text style={[styles.tabText, tab === 'ledger' && styles.tabTextActive]}>
            {language === 'am' ? 'ታሪክ' : 'Ledger'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* DEPOSIT TAB */}
      {tab === 'deposit' && (
        <View style={styles.sectionGap}>
          <View style={styles.card}>
            <Text style={styles.cardHeading}>{t.paymentMethod}</Text>
            {visibleMethods.length === 0 ? (
              <Text style={styles.mutedCopy}>{t.noPaymentMethodsAvailable}</Text>
            ) : (
              <View style={styles.methodRow}>
                {visibleMethods.map((m) => {
                  const active = selectedMethod === m.method;
                  return (
                    <TouchableOpacity
                      key={m.method}
                      onPress={() => {
                        setSelectedMethod(m.method);
                        setSelectedAccountId(m.accounts[0]?.id || '');
                      }}
                      style={[styles.methodCard, active && styles.methodCardActive]}
                    >
                      {m.method === 'telebirr' ? (
                        <Smartphone size={18} color={active ? COLORS.navy : COLORS.textSubtle} />
                      ) : (
                        <Landmark size={18} color={active ? COLORS.navy : COLORS.textSubtle} />
                      )}
                      <Text style={[styles.methodName, active && styles.methodNameActive]}>
                        {m.method === 'telebirr' ? 'Telebirr' : 'CBE'}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {/* Active Receiving Accounts */}
            {currentAccounts.length > 0 && (
              <View style={styles.accountsList}>
                <Text style={styles.label}>{t.assignedReceivingNumbersLabel}</Text>
                {currentAccounts.map((acc) => (
                  <View
                    key={acc.id}
                    style={[
                      styles.accountBox,
                      selectedAccountId === acc.id && styles.accountBoxSelected,
                    ]}
                  >
                    <TouchableOpacity
                      onPress={() => setSelectedAccountId(acc.id)}
                      style={{ flex: 1 }}
                    >
                      <Text style={styles.accountHolder}>{acc.accountName}</Text>
                      <Text style={styles.accountNumber}>{acc.accountNumber}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => void handleCopyAccount(acc.id, acc.accountNumber)}
                      style={styles.copyBtn}
                    >
                      {copiedId === acc.id ? (
                        <Check size={14} color={COLORS.success} />
                      ) : (
                        <Copy size={14} color={COLORS.navy} />
                      )}
                      <Text style={styles.copyBtnText}>
                        {copiedId === acc.id ? t.copiedAccount : t.copyAccount}
                      </Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}

            {/* Optional SMS Quick Extract */}
            <View style={styles.smsBox}>
              <Text style={styles.label}>{t.paymentSmsOptional}</Text>
              <TextInput
                style={[styles.input, { minHeight: 62, textAlignVertical: 'top' }]}
                multiline
                value={smsText}
                onChangeText={setSmsText}
                placeholder="Paste Telebirr or CBE confirmation SMS to auto-fill..."
                placeholderTextColor={COLORS.textSubtle}
              />
              <TouchableOpacity
                onPress={handleExtractSms}
                disabled={extractingSms || !smsText.trim()}
                style={[
                  styles.secondaryBtn,
                  (!smsText.trim() || extractingSms) && styles.disabledOpacity,
                ]}
              >
                <Sparkles size={14} color={COLORS.navy} />
                <Text style={styles.secondaryBtnText}>
                  {extractingSms ? 'Reading SMS...' : 'Extract Details From SMS'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Amount & Quick Pills */}
            <View>
              <Text style={styles.label}>
                {t.depositAmountLabel}{' '}
                {depositLimits
                  ? `(Min ${depositLimits.minDepositETB} – Max ${depositLimits.maxDepositETB})`
                  : ''}
              </Text>
              <TextInput
                style={styles.input}
                keyboardType="decimal-pad"
                value={depositAmount}
                onChangeText={setDepositAmount}
                placeholder={t.depositAmountPlaceholder}
                placeholderTextColor={COLORS.textSubtle}
              />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.quickAmtRow}
              >
                {QUICK_AMOUNTS.map((amt) => (
                  <TouchableOpacity
                    key={amt}
                    onPress={() => setDepositAmount(String(amt))}
                    style={styles.quickAmtPill}
                  >
                    <Text style={styles.quickAmtText}>{amt} ETB</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>

            <View>
              <Text style={styles.label}>{t.referenceNumberLabel}</Text>
              <TextInput
                style={styles.input}
                value={depositRef}
                onChangeText={setDepositRef}
                autoCapitalize="characters"
                autoCorrect={false}
                placeholder={
                  selectedMethod === 'telebirr'
                    ? 'e.g. BL47K92M1X or receipt URL'
                    : 'e.g. FT26123ABCDE or CBE link'
                }
                placeholderTextColor={COLORS.textSubtle}
              />
            </View>

            {depositBanner && (
              <View
                style={[
                  styles.banner,
                  depositBanner.tone === 'success'
                    ? styles.bannerSuccess
                    : depositBanner.tone === 'warning'
                    ? styles.bannerWarning
                    : styles.bannerError,
                ]}
              >
                <Text
                  style={
                    depositBanner.tone === 'success'
                      ? styles.bannerTextSuccess
                      : depositBanner.tone === 'warning'
                      ? styles.bannerTextWarning
                      : styles.bannerTextError
                  }
                >
                  {depositBanner.text}
                </Text>
              </View>
            )}

            <TouchableOpacity
              onPress={handleSubmitDeposit}
              disabled={depositBusy || visibleMethods.length === 0}
              style={[
                styles.primaryBtn,
                (depositBusy || visibleMethods.length === 0) && styles.disabledOpacity,
              ]}
            >
              {depositBusy ? (
                <ActivityIndicator color={COLORS.white} />
              ) : (
                <>
                  <ShieldCheck size={16} color={COLORS.white} />
                  <Text style={styles.primaryBtnText}>{t.verifyButton} & Deposit</Text>
                </>
              )}
            </TouchableOpacity>

            {pendingRequestId && !depositBusy && (
              <TouchableOpacity
                onPress={() =>
                  void pollStatus(
                    pendingRequestId,
                    selectedMethod,
                    Number(depositAmount) || 0,
                    0
                  )
                }
                style={styles.secondaryBtn}
              >
                <Text style={styles.secondaryBtnText}>{t.checkStatusButton}</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Recent Deposits */}
          {depositRequests.length > 0 && (
            <View style={styles.card}>
              <Text style={styles.cardHeading}>{t.depositHistory}</Text>
              {depositRequests.slice(0, 8).map((dr) => (
                <View key={dr.id} style={styles.listRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>
                      {dr.provider} · {(dr.verifiedAmount ?? dr.requestedAmount).toFixed(2)} ETB
                    </Text>
                    <Text style={styles.rowSub} numberOfLines={1}>
                      Ref: {dr.confirmedReferenceId || dr.id}
                    </Text>
                  </View>
                  <Badge label={dr.status} tone={getStatusTone(dr.status)} />
                </View>
              ))}
            </View>
          )}
        </View>
      )}

      {/* WITHDRAW TAB */}
      {tab === 'withdraw' && (
        <View style={styles.sectionGap}>
          <View style={styles.card}>
            <Text style={styles.cardHeading}>Request Withdrawal (ETB)</Text>
            {wdLimits && (
              <Text style={styles.mutedCopy}>
                Min: {wdLimits.minWithdrawalETB} ETB · Max: {wdLimits.maxWithdrawalETB} ETB ·
                Daily Limit: {wdLimits.dailyWithdrawalLimitETB} ETB
              </Text>
            )}

            <View style={styles.methodRow}>
              {(['TELEBIRR', 'CBE'] as const).map((p) => (
                <TouchableOpacity
                  key={p}
                  onPress={() => setWdProvider(p)}
                  style={[styles.methodCard, wdProvider === p && styles.methodCardActive]}
                >
                  <Text
                    style={[styles.methodName, wdProvider === p && styles.methodNameActive]}
                  >
                    {p}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View>
              <Text style={styles.label}>
                {wdProvider === 'TELEBIRR' ? 'Telebirr Phone Number' : 'CBE Account Number'}
              </Text>
              <TextInput
                style={styles.input}
                value={wdAccount}
                onChangeText={setWdAccount}
                keyboardType="phone-pad"
                placeholder={wdProvider === 'TELEBIRR' ? '09XXXXXXXX' : '1000XXXXXXXXX'}
                placeholderTextColor={COLORS.textSubtle}
              />
            </View>

            <View>
              <Text style={styles.label}>Account Holder Full Name</Text>
              <TextInput
                style={styles.input}
                value={wdHolder}
                onChangeText={setWdHolder}
                placeholder="Registered account owner name"
                placeholderTextColor={COLORS.textSubtle}
              />
            </View>

            <View>
              <Text style={styles.label}>Withdrawal Amount (ETB)</Text>
              <TextInput
                style={styles.input}
                value={wdAmount}
                onChangeText={setWdAmount}
                keyboardType="decimal-pad"
                placeholder="e.g. 200"
                placeholderTextColor={COLORS.textSubtle}
              />
            </View>

            {wdBanner && (
              <View
                style={[
                  styles.banner,
                  wdBanner.tone === 'success' ? styles.bannerSuccess : styles.bannerError,
                ]}
              >
                <Text
                  style={
                    wdBanner.tone === 'success'
                      ? styles.bannerTextSuccess
                      : styles.bannerTextError
                  }
                >
                  {wdBanner.text}
                </Text>
              </View>
            )}

            <TouchableOpacity
              onPress={handleWithdraw}
              disabled={wdBusy || (wdLimits ? !wdLimits.withdrawalsEnabled : false)}
              style={[styles.primaryBtn, wdBusy && styles.disabledOpacity]}
            >
              {wdBusy ? (
                <ActivityIndicator color={COLORS.white} />
              ) : (
                <>
                  <CheckCircle2 size={16} color={COLORS.white} />
                  <Text style={styles.primaryBtnText}>Submit Withdrawal Request</Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardHeading}>Withdrawal Requests</Text>
            {withdrawals.length === 0 ? (
              <Text style={styles.mutedCopy}>No withdrawal requests yet.</Text>
            ) : (
              withdrawals.map((w) => (
                <View key={w.id} style={styles.listRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>
                      {w.provider} · {w.amount.toFixed(2)} ETB
                    </Text>
                    <Text style={styles.rowSub}>
                      {w.destinationAccount} · {new Date(w.createdAt).toLocaleDateString()}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Badge label={w.status} tone={getStatusTone(w.status)} />
                    {w.status === 'PENDING' && (
                      <TouchableOpacity onPress={() => void handleCancelWithdrawal(w.id)}>
                        <Text style={styles.cancelLink}>Cancel</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              ))
            )}
          </View>
        </View>
      )}

      {/* LEDGER TAB */}
      {tab === 'ledger' && (
        <View style={styles.card}>
          <Text style={styles.cardHeading}>{t.walletLedger}</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.quickAmtRow}
          >
            {['ALL', 'DEPOSIT', 'WITHDRAWAL', 'BINGO_PRIZE', 'REFUND'].map((type) => (
              <TouchableOpacity
                key={type}
                onPress={() => setLedgerFilter(type)}
                style={[
                  styles.filterPill,
                  ledgerFilter === type && styles.filterPillActive,
                ]}
              >
                <Text
                  style={[
                    styles.filterPillText,
                    ledgerFilter === type && styles.filterPillTextActive,
                  ]}
                >
                  {type.replace('_', ' ')}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {loadingLedger ? (
            <ActivityIndicator style={{ padding: 20 }} color={COLORS.navy} />
          ) : ledger.length === 0 ? (
            <Text style={styles.mutedCopy}>No wallet ledger transactions found.</Text>
          ) : (
            ledger.map((tx) => (
              <View key={tx.id} style={styles.listRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{tx.description || tx.type}</Text>
                  <Text style={styles.rowSub}>
                    {new Date(tx.createdAt).toLocaleString()} · Bal: {tx.newBalance.toFixed(2)}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 3 }}>
                  <Text
                    style={[
                      styles.txAmt,
                      { color: tx.direction === 'credit' ? COLORS.success : COLORS.danger },
                    ]}
                  >
                    {tx.direction === 'credit' ? '+' : '-'}
                    {tx.amount.toFixed(2)} ETB
                  </Text>
                  <Badge label={tx.status} tone={getStatusTone(tx.status)} />
                </View>
              </View>
            ))
          )}
        </View>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 12, gap: 12, paddingBottom: 28 },
  heroCard: {
    backgroundColor: COLORS.navy,
    borderRadius: RADII.xl,
    padding: 16,
    gap: 8,
  },
  heroTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  heroLabel: {
    color: '#BFDBFE',
    fontSize: 12,
    fontWeight: '600',
  },
  heroBalance: {
    color: COLORS.white,
    fontSize: 26,
    fontWeight: '900',
    marginTop: 2,
  },
  reservedText: {
    color: '#99F6E4',
    fontSize: 12,
    fontWeight: '600',
  },
  tabRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 4,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: RADII.sm,
  },
  tabBtnActive: { backgroundColor: COLORS.blueTint },
  tabText: { fontSize: 12, fontWeight: '700', color: COLORS.textSubtle },
  tabTextActive: { color: COLORS.navy },
  sectionGap: { gap: 12 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 12,
  },
  cardHeading: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  mutedCopy: { fontSize: 12, color: COLORS.textSubtle, lineHeight: 17 },
  methodRow: { flexDirection: 'row', gap: 10 },
  methodCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.bg,
  },
  methodCardActive: {
    borderColor: COLORS.navy,
    backgroundColor: COLORS.blueTint,
  },
  methodName: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted },
  methodNameActive: { color: COLORS.navy, fontWeight: '800' },
  accountsList: { gap: 6 },
  accountBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  accountBoxSelected: {
    borderColor: COLORS.tealDark,
    backgroundColor: COLORS.tealTint,
  },
  accountHolder: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  accountNumber: { fontSize: 14, fontWeight: '800', color: COLORS.navy, marginTop: 1 },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADII.sm,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  copyBtnText: { fontSize: 11, fontWeight: '700', color: COLORS.navy },
  smsBox: { gap: 6 },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.textMuted, marginBottom: 4 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.bg,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.text,
  },
  quickAmtRow: { flexDirection: 'row', gap: 6, paddingTop: 6 },
  quickAmtPill: {
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  quickAmtText: { fontSize: 12, fontWeight: '700', color: COLORS.navy },
  primaryBtn: {
    backgroundColor: COLORS.navy,
    borderRadius: RADII.md,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: { color: COLORS.white, fontSize: 14, fontWeight: '800' },
  secondaryBtn: {
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADII.md,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  secondaryBtnText: { color: COLORS.navy, fontSize: 13, fontWeight: '700' },
  disabledOpacity: { opacity: 0.55 },
  banner: { borderRadius: RADII.md, padding: 10, borderWidth: 1 },
  bannerSuccess: { backgroundColor: COLORS.successTint, borderColor: COLORS.successBorder },
  bannerWarning: { backgroundColor: COLORS.warningTint, borderColor: COLORS.warningBorder },
  bannerError: { backgroundColor: COLORS.dangerTint, borderColor: COLORS.dangerBorder },
  bannerTextSuccess: { color: COLORS.success, fontSize: 12, fontWeight: '600' },
  bannerTextWarning: { color: COLORS.warning, fontSize: 12, fontWeight: '600' },
  bannerTextError: { color: COLORS.danger, fontSize: 12, fontWeight: '600' },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.surfaceAlt,
  },
  rowTitle: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  rowSub: { fontSize: 11, color: COLORS.textSubtle, marginTop: 2 },
  cancelLink: { fontSize: 11, fontWeight: '800', color: COLORS.danger },
  filterPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surfaceAlt,
  },
  filterPillActive: { backgroundColor: COLORS.navy },
  filterPillText: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted },
  filterPillTextActive: { color: COLORS.white },
  txAmt: { fontSize: 13, fontWeight: '800' },
});
