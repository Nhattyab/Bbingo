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
import { type RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import * as Clipboard from 'expo-clipboard';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  Landmark,
  ReceiptText,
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
import type { RootStackParamList } from '../navigation/types';
import { useAuth } from '../context/AuthContext';
import { useGame } from '../context/GameContext';
import { useLanguage } from '../context/LanguageContext';
import { authFetch, parseApiError, parseApiJson } from '../services/apiClient';
import { mobileSoundManager } from '../services/soundManager';
import { getThemePalette, RADII, SHADOWS } from '../theme/tokens';
import { Badge, type BadgeTone } from '../components/Badge';
import { SubScreenHeader } from '../components/SubScreenHeader';

type WalletTab = 'deposit' | 'withdraw' | 'ledger';
type WalletRouteProp = RouteProp<RootStackParamList, 'Wallet'>;
type WalletNavProp = NativeStackNavigationProp<RootStackParamList, 'Wallet'>;

const QUICK_AMOUNTS = [50, 100, 250, 500, 1000];

export const WalletScreen: React.FC = () => {
  const navigation = useNavigation<WalletNavProp>();
  const route = useRoute<WalletRouteProp>();
  const insets = useSafeAreaInsets();

  const { user, refreshUser, updateBalanceLocally } = useAuth();
  const { preferences, refreshWallet, wallet: liveContextWallet } = useGame();
  const { t, language } = useLanguage();

  const themeMode = preferences.themeMode;
  const palette = getThemePalette(themeMode);

  const [tab, setTab] = useState<WalletTab>(route.params?.initialTab || 'deposit');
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
    if (route.params?.initialTab) {
      setTab(route.params.initialTab);
    }
  }, [route.params?.initialTab]);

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
    if (liveContextWallet) {
      setWallet(liveContextWallet);
    }
  }, [liveContextWallet]);

  useEffect(() => {
    if (tab === 'ledger') {
      void loadLedger();
    }
  }, [tab, loadLedger, liveContextWallet?.updatedAt]);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([loadWalletOverview(), loadLedger(), refreshUser(), refreshWallet()]);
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
          await Promise.all([loadWalletOverview(), refreshUser(), refreshWallet()]);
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
    [loadWalletOverview, refreshUser, refreshWallet]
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
        await Promise.all([loadWalletOverview(), refreshUser(), refreshWallet()]);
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
        await Promise.all([loadWalletOverview(), refreshUser(), refreshWallet()]);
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
        await Promise.all([loadWalletOverview(), refreshUser(), refreshWallet()]);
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

  const withdrawableBalance = wallet?.availableBalance ?? user?.balance ?? 0;
  const reservedBalance = wallet?.reservedBalance ?? 0;
  const totalBalance = withdrawableBalance + reservedBalance;

  return (
    <View style={[styles.root, { backgroundColor: palette.bg }]}>
      <SubScreenHeader
        title={t.walletTitle}
        subtitle={`@${user?.username || 'player'} · Verify.ET Instant`}
        themeMode={themeMode}
        onBack={() => navigation.goBack()}
      />

      <ScrollView
        style={styles.flexOne}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(28, insets.bottom + 20) },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={palette.royal}
          />
        }
      >
        {/* Gradient Balance Hero */}
        <View style={[styles.heroCard, SHADOWS.card]}>
          <Svg
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            viewBox="0 0 340 130"
            style={StyleSheet.absoluteFillObject}
          >
            <Defs>
              <LinearGradient id="walletHero" x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0%" stopColor="#172554" />
                <Stop offset="60%" stopColor="#1E3A8A" />
                <Stop offset="100%" stopColor="#5B21B6" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="340" height="130" fill="url(#walletHero)" />
            <Circle cx="305" cy="20" r="46" fill="rgba(20, 184, 166, 0.16)" />
          </Svg>

          <View style={styles.heroTop}>
            <View style={{ flex: 1 }}>
              <Text style={styles.heroLabel}>{t.availableBalance}</Text>
              <Text style={styles.heroBalance} numberOfLines={1} adjustsFontSizeToFit>
                {withdrawableBalance.toFixed(2)} ETB
              </Text>
            </View>
            <Badge
              label={(user?.accountStatus || 'active').toUpperCase()}
              tone={!user?.accountStatus || user.accountStatus === 'active' ? 'accent' : 'warning'}
              themeMode="dark"
            />
          </View>

          <View style={styles.heroMetaRow}>
            <Text style={styles.reservedText}>
              Total: {totalBalance.toFixed(2)} ETB
            </Text>
            {reservedBalance > 0 && (
              <Text style={styles.reservedText}>
                Reserved: {reservedBalance.toFixed(2)} ETB
              </Text>
            )}
          </View>
        </View>

        {/* Sub Tabs */}
        <View
          style={[
            styles.tabRow,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <TouchableOpacity
            onPress={() => setTab('deposit')}
            style={[
              styles.tabBtn,
              tab === 'deposit' && { backgroundColor: palette.royalTint },
            ]}
          >
            <ArrowDownLeft
              size={14}
              color={tab === 'deposit' ? palette.royal : palette.textSubtle}
            />
            <Text
              style={[
                styles.tabText,
                { color: tab === 'deposit' ? palette.royal : palette.textSubtle },
              ]}
            >
              {t.depositTab}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setTab('withdraw')}
            style={[
              styles.tabBtn,
              tab === 'withdraw' && { backgroundColor: palette.violetTint },
            ]}
          >
            <ArrowUpRight
              size={14}
              color={tab === 'withdraw' ? palette.violet : palette.textSubtle}
            />
            <Text
              style={[
                styles.tabText,
                { color: tab === 'withdraw' ? palette.violet : palette.textSubtle },
              ]}
            >
              {t.withdrawTab}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setTab('ledger')}
            style={[
              styles.tabBtn,
              tab === 'ledger' && { backgroundColor: palette.tealTint },
            ]}
          >
            <ReceiptText
              size={14}
              color={tab === 'ledger' ? palette.tealDark : palette.textSubtle}
            />
            <Text
              style={[
                styles.tabText,
                { color: tab === 'ledger' ? palette.tealDark : palette.textSubtle },
              ]}
            >
              {language === 'am' ? 'ታሪክ' : 'Transactions'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* DEPOSIT TAB */}
        {tab === 'deposit' && (
          <View style={styles.sectionGap}>
            <View
              style={[
                styles.card,
                SHADOWS.card,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <Text style={[styles.cardHeading, { color: palette.text }]}>
                Bank or Wallet
              </Text>
              {visibleMethods.length === 0 ? (
                <Text style={[styles.mutedCopy, { color: palette.textSubtle }]}>
                  {t.noPaymentMethodsAvailable}
                </Text>
              ) : (
                <View style={styles.radioMethodList}>
                  {visibleMethods.map((m) => {
                    const active = selectedMethod === m.method;
                    return (
                      <TouchableOpacity
                        key={m.method}
                        onPress={() => {
                          setSelectedMethod(m.method);
                          setSelectedAccountId(m.accounts[0]?.id || '');
                        }}
                        activeOpacity={0.8}
                        style={[
                          styles.radioMethodRow,
                          {
                            backgroundColor: active ? palette.royalTint : palette.surfaceAlt,
                            borderColor: active ? palette.royal : palette.border,
                          },
                        ]}
                      >
                        <View style={styles.radioLeft}>
                          <View
                            style={[
                              styles.methodIconTile,
                              {
                                backgroundColor:
                                  m.method === 'telebirr' ? palette.tealTint : palette.blueTint,
                              },
                            ]}
                          >
                            {m.method === 'telebirr' ? (
                              <Smartphone size={18} color={palette.tealDark} />
                            ) : (
                              <Landmark size={18} color={palette.royal} />
                            )}
                          </View>
                          <View>
                            <Text style={[styles.methodName, { color: palette.text }]}>
                              {m.method === 'telebirr' ? 'Telebirr' : 'CBE Bank'}
                            </Text>
                            <Text style={[styles.rowSub, { color: palette.textSubtle }]}>
                              Instant Verify.ET confirmation
                            </Text>
                          </View>
                        </View>

                        <View
                          style={[
                            styles.radioOuter,
                            { borderColor: active ? palette.royal : palette.borderStrong },
                          ]}
                        >
                          {active && (
                            <View style={[styles.radioInner, { backgroundColor: palette.royal }]} />
                          )}
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {/* Active Receiving Accounts */}
              {currentAccounts.length > 0 && (
                <View style={styles.accountsList}>
                  <Text style={[styles.label, { color: palette.textMuted }]}>
                    {t.assignedReceivingNumbersLabel}
                  </Text>
                  {currentAccounts.map((acc) => {
                    const selected = selectedAccountId === acc.id;
                    return (
                      <View
                        key={acc.id}
                        style={[
                          styles.accountBox,
                          {
                            backgroundColor: selected ? palette.tealTint : palette.surfaceAlt,
                            borderColor: selected ? palette.teal : palette.border,
                          },
                        ]}
                      >
                        <TouchableOpacity
                          onPress={() => setSelectedAccountId(acc.id)}
                          style={{ flex: 1 }}
                        >
                          <Text style={[styles.accountHolder, { color: palette.text }]}>
                            {acc.accountName}
                          </Text>
                          <Text style={[styles.accountNumber, { color: palette.royal }]}>
                            {acc.accountNumber}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => void handleCopyAccount(acc.id, acc.accountNumber)}
                          style={[
                            styles.copyBtn,
                            {
                              backgroundColor:
                                copiedId === acc.id ? palette.success : palette.royal,
                            },
                          ]}
                        >
                          {copiedId === acc.id ? (
                            <Check size={14} color="#FFFFFF" />
                          ) : (
                            <Copy size={14} color="#FFFFFF" />
                          )}
                          <Text style={styles.copyBtnText}>
                            {copiedId === acc.id ? t.copiedAccount : t.copyAccount}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </View>
              )}

              {/* Optional SMS Quick Extract */}
              <View style={styles.smsBox}>
                <Text style={[styles.label, { color: palette.textMuted }]}>
                  {t.paymentSmsOptional}
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    {
                      minHeight: 62,
                      textAlignVertical: 'top',
                      backgroundColor: palette.surfaceAlt,
                      borderColor: palette.borderStrong,
                      color: palette.text,
                    },
                  ]}
                  multiline
                  value={smsText}
                  onChangeText={setSmsText}
                  placeholder="Paste Telebirr or CBE confirmation SMS to auto-fill..."
                  placeholderTextColor={palette.textSubtle}
                />
                <TouchableOpacity
                  onPress={() => void handleExtractSms()}
                  disabled={extractingSms || !smsText.trim()}
                  style={[
                    styles.secondaryBtn,
                    {
                      backgroundColor: palette.violetTint,
                      borderColor: palette.violetBorder,
                    },
                    (!smsText.trim() || extractingSms) && styles.disabledOpacity,
                  ]}
                >
                  <Sparkles size={14} color={palette.violet} />
                  <Text style={[styles.secondaryBtnText, { color: palette.violet }]}>
                    {extractingSms ? 'Reading SMS...' : 'Extract Details From SMS'}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Amount & Quick Pills */}
              <View>
                <Text style={[styles.label, { color: palette.textMuted }]}>
                  {t.depositAmountLabel}{' '}
                  {depositLimits
                    ? `(Min ${depositLimits.minDepositETB} – Max ${depositLimits.maxDepositETB})`
                    : ''}
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    {
                      backgroundColor: palette.surfaceAlt,
                      borderColor: palette.borderStrong,
                      color: palette.text,
                    },
                  ]}
                  keyboardType="decimal-pad"
                  value={depositAmount}
                  onChangeText={setDepositAmount}
                  placeholder={t.depositAmountPlaceholder}
                  placeholderTextColor={palette.textSubtle}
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
                      style={[
                        styles.quickAmtPill,
                        {
                          backgroundColor: palette.surfaceAlt,
                          borderColor: palette.borderStrong,
                        },
                      ]}
                    >
                      <Text style={[styles.quickAmtText, { color: palette.royal }]}>{amt} ETB</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>

              <View>
                <Text style={[styles.label, { color: palette.textMuted }]}>
                  {t.referenceNumberLabel}
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    {
                      backgroundColor: palette.surfaceAlt,
                      borderColor: palette.borderStrong,
                      color: palette.text,
                    },
                  ]}
                  value={depositRef}
                  onChangeText={setDepositRef}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  placeholder={
                    selectedMethod === 'telebirr'
                      ? 'e.g. BL47K92M1X or receipt URL'
                      : 'e.g. FT26123ABCDE or CBE link'
                  }
                  placeholderTextColor={palette.textSubtle}
                />
              </View>

              {depositBanner && (
                <View
                  style={[
                    styles.banner,
                    {
                      backgroundColor:
                        depositBanner.tone === 'success'
                          ? palette.successTint
                          : depositBanner.tone === 'warning'
                          ? palette.warningTint
                          : palette.dangerTint,
                      borderColor:
                        depositBanner.tone === 'success'
                          ? palette.successBorder
                          : depositBanner.tone === 'warning'
                          ? palette.warningBorder
                          : palette.dangerBorder,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12.5,
                      fontWeight: '600',
                      color:
                        depositBanner.tone === 'success'
                          ? palette.success
                          : depositBanner.tone === 'warning'
                          ? palette.warning
                          : palette.danger,
                    }}
                  >
                    {depositBanner.text}
                  </Text>
                </View>
              )}

              <TouchableOpacity
                onPress={() => void handleSubmitDeposit()}
                disabled={depositBusy || visibleMethods.length === 0}
                style={[
                  styles.primaryBtn,
                  { backgroundColor: palette.royal },
                  (depositBusy || visibleMethods.length === 0) && styles.disabledOpacity,
                ]}
              >
                {depositBusy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <>
                    <ShieldCheck size={16} color="#FFFFFF" />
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
                  style={[
                    styles.secondaryBtn,
                    { backgroundColor: palette.surfaceAlt, borderColor: palette.borderStrong },
                  ]}
                >
                  <Text style={[styles.secondaryBtnText, { color: palette.text }]}>
                    {t.checkStatusButton}
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Recent Deposits */}
            {depositRequests.length > 0 && (
              <View
                style={[
                  styles.card,
                  SHADOWS.card,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <Text style={[styles.cardHeading, { color: palette.text }]}>
                  {t.depositHistory}
                </Text>
                {depositRequests.slice(0, 8).map((dr) => (
                  <View
                    key={dr.id}
                    style={[styles.listRow, { borderBottomColor: palette.border }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.rowTitle, { color: palette.text }]}>
                        {dr.provider} · {(dr.verifiedAmount ?? dr.requestedAmount).toFixed(2)} ETB
                      </Text>
                      <Text style={[styles.rowSub, { color: palette.textSubtle }]} numberOfLines={1}>
                        Ref: {dr.confirmedReferenceId || dr.id}
                      </Text>
                    </View>
                    <Badge label={dr.status} tone={getStatusTone(dr.status)} themeMode={themeMode} />
                  </View>
                ))}
              </View>
            )}
          </View>
        )}

        {/* WITHDRAW TAB */}
        {tab === 'withdraw' && (
          <View style={styles.sectionGap}>
            <View
              style={[
                styles.card,
                SHADOWS.card,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <Text style={[styles.cardHeading, { color: palette.text }]}>
                Request Withdrawal (ETB)
              </Text>
              {wdLimits && (
                <Text style={[styles.mutedCopy, { color: palette.textSubtle }]}>
                  Min: {wdLimits.minWithdrawalETB} ETB · Max: {wdLimits.maxWithdrawalETB} ETB ·
                  Daily Limit: {wdLimits.dailyWithdrawalLimitETB} ETB
                </Text>
              )}

              <View style={styles.radioMethodList}>
                {(['TELEBIRR', 'CBE'] as const).map((p) => {
                  const active = wdProvider === p;
                  return (
                    <TouchableOpacity
                      key={p}
                      onPress={() => setWdProvider(p)}
                      style={[
                        styles.radioMethodRow,
                        {
                          backgroundColor: active ? palette.violetTint : palette.surfaceAlt,
                          borderColor: active ? palette.violet : palette.border,
                        },
                      ]}
                    >
                      <View style={styles.radioLeft}>
                        <View
                          style={[
                            styles.methodIconTile,
                            {
                              backgroundColor:
                                p === 'TELEBIRR' ? palette.tealTint : palette.blueTint,
                            },
                          ]}
                        >
                          {p === 'TELEBIRR' ? (
                            <Smartphone size={18} color={palette.tealDark} />
                          ) : (
                            <Landmark size={18} color={palette.royal} />
                          )}
                        </View>
                        <Text style={[styles.methodName, { color: palette.text }]}>
                          {p === 'TELEBIRR' ? 'Telebirr' : 'CBE Bank'}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.radioOuter,
                          { borderColor: active ? palette.violet : palette.borderStrong },
                        ]}
                      >
                        {active && (
                          <View style={[styles.radioInner, { backgroundColor: palette.violet }]} />
                        )}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View>
                <Text style={[styles.label, { color: palette.textMuted }]}>
                  {wdProvider === 'TELEBIRR' ? 'Telebirr Phone Number' : 'CBE Account Number'}
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    {
                      backgroundColor: palette.surfaceAlt,
                      borderColor: palette.borderStrong,
                      color: palette.text,
                    },
                  ]}
                  value={wdAccount}
                  onChangeText={setWdAccount}
                  keyboardType="phone-pad"
                  placeholder={wdProvider === 'TELEBIRR' ? '09XXXXXXXX' : '1000XXXXXXXXX'}
                  placeholderTextColor={palette.textSubtle}
                />
              </View>

              <View>
                <Text style={[styles.label, { color: palette.textMuted }]}>
                  Account Holder Full Name
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    {
                      backgroundColor: palette.surfaceAlt,
                      borderColor: palette.borderStrong,
                      color: palette.text,
                    },
                  ]}
                  value={wdHolder}
                  onChangeText={setWdHolder}
                  placeholder="Registered account owner name"
                  placeholderTextColor={palette.textSubtle}
                />
              </View>

              <View>
                <Text style={[styles.label, { color: palette.textMuted }]}>
                  Withdrawal Amount (ETB)
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    {
                      backgroundColor: palette.surfaceAlt,
                      borderColor: palette.borderStrong,
                      color: palette.text,
                    },
                  ]}
                  value={wdAmount}
                  onChangeText={setWdAmount}
                  keyboardType="decimal-pad"
                  placeholder="e.g. 200"
                  placeholderTextColor={palette.textSubtle}
                />
              </View>

              {wdBanner && (
                <View
                  style={[
                    styles.banner,
                    {
                      backgroundColor:
                        wdBanner.tone === 'success' ? palette.successTint : palette.dangerTint,
                      borderColor:
                        wdBanner.tone === 'success'
                          ? palette.successBorder
                          : palette.dangerBorder,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12.5,
                      fontWeight: '600',
                      color: wdBanner.tone === 'success' ? palette.success : palette.danger,
                    }}
                  >
                    {wdBanner.text}
                  </Text>
                </View>
              )}

              <TouchableOpacity
                onPress={() => void handleWithdraw()}
                disabled={wdBusy || (wdLimits ? !wdLimits.withdrawalsEnabled : false)}
                style={[
                  styles.primaryBtn,
                  { backgroundColor: palette.violet },
                  wdBusy && styles.disabledOpacity,
                ]}
              >
                {wdBusy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <>
                    <CheckCircle2 size={16} color="#FFFFFF" />
                    <Text style={styles.primaryBtnText}>Submit Withdrawal Request</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            <View
              style={[
                styles.card,
                SHADOWS.card,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <Text style={[styles.cardHeading, { color: palette.text }]}>Withdrawal Requests</Text>
              {withdrawals.length === 0 ? (
                <Text style={[styles.mutedCopy, { color: palette.textSubtle }]}>
                  No withdrawal requests yet.
                </Text>
              ) : (
                withdrawals.map((w) => (
                  <View
                    key={w.id}
                    style={[styles.listRow, { borderBottomColor: palette.border }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.rowTitle, { color: palette.text }]}>
                        {w.provider} · {w.amount.toFixed(2)} ETB
                      </Text>
                      <Text style={[styles.rowSub, { color: palette.textSubtle }]}>
                        {w.destinationAccount} · {new Date(w.createdAt).toLocaleDateString()}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 4 }}>
                      <Badge label={w.status} tone={getStatusTone(w.status)} themeMode={themeMode} />
                      {w.status === 'PENDING' && (
                        <TouchableOpacity onPress={() => void handleCancelWithdrawal(w.id)}>
                          <Text style={[styles.cancelLink, { color: palette.danger }]}>Cancel</Text>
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
          <View
            style={[
              styles.card,
              SHADOWS.card,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.cardHeading, { color: palette.text }]}>{t.walletLedger}</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.quickAmtRow}
            >
              {['ALL', 'ENTRY_FEE', 'DEPOSIT', 'WITHDRAWAL', 'BINGO_PRIZE', 'REFUND'].map((type) => {
                const active = ledgerFilter === type;
                const label =
                  type === 'ENTRY_FEE'
                    ? 'CARD ENTRY'
                    : type.replace('_', ' ');
                return (
                  <TouchableOpacity
                    key={type}
                    onPress={() => setLedgerFilter(type)}
                    style={[
                      styles.filterPill,
                      {
                        backgroundColor: active ? palette.royal : palette.surfaceAlt,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterPillText,
                        { color: active ? '#FFFFFF' : palette.textMuted },
                      ]}
                    >
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {loadingLedger ? (
              <ActivityIndicator style={{ padding: 20 }} color={palette.royal} />
            ) : ledger.length === 0 ? (
              <Text style={[styles.mutedCopy, { color: palette.textSubtle }]}>
                No wallet ledger transactions found.
              </Text>
            ) : (
              ledger.map((tx) => (
                <View
                  key={tx.id}
                  style={[styles.listRow, { borderBottomColor: palette.border }]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.rowTitle, { color: palette.text }]}>
                      {tx.description || tx.type}
                    </Text>
                    <Text style={[styles.rowSub, { color: palette.textSubtle }]}>
                      {new Date(tx.createdAt).toLocaleString()} · Bal: {tx.newBalance.toFixed(2)}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 3 }}>
                    <Text
                      style={[
                        styles.txAmt,
                        {
                          color:
                            tx.direction === 'credit' ? palette.success : palette.danger,
                        },
                      ]}
                    >
                      {tx.direction === 'credit' ? '+' : '-'}
                      {tx.amount.toFixed(2)} ETB
                    </Text>
                    <Badge
                      label={tx.status}
                      tone={getStatusTone(tx.status)}
                      themeMode={themeMode}
                    />
                  </View>
                </View>
              ))
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  flexOne: { flex: 1 },
  content: { padding: 12, gap: 12 },
  heroCard: {
    borderRadius: RADII.xl,
    overflow: 'hidden',
    padding: 16,
    gap: 10,
  },
  heroTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  heroLabel: {
    color: '#BFDBFE',
    fontSize: 12,
    fontWeight: '600',
  },
  heroBalance: {
    color: '#FFFFFF',
    fontSize: 27,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  heroMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  reservedText: {
    color: '#99F6E4',
    fontSize: 12,
    fontWeight: '700',
  },
  tabRow: {
    flexDirection: 'row',
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 10,
    borderRadius: RADII.md,
  },
  tabText: { fontSize: 12, fontWeight: '800' },
  sectionGap: { gap: 12 },
  card: {
    borderRadius: RADII.xl,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  cardHeading: { fontSize: 15.5, fontWeight: '900' },
  mutedCopy: { fontSize: 12, lineHeight: 17 },
  radioMethodList: { gap: 8 },
  radioMethodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: RADII.lg,
    borderWidth: 1.5,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  radioLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  methodIconTile: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  methodName: { fontSize: 14, fontWeight: '800' },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  accountsList: { gap: 6 },
  accountBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  accountHolder: { fontSize: 12, fontWeight: '700' },
  accountNumber: { fontSize: 14.5, fontWeight: '900', marginTop: 1, fontVariant: ['tabular-nums'] },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: RADII.full,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  copyBtnText: { fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' },
  smsBox: { gap: 6 },
  label: { fontSize: 12, fontWeight: '700', marginBottom: 4 },
  input: {
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  quickAmtRow: { flexDirection: 'row', gap: 6, paddingTop: 6 },
  quickAmtPill: {
    borderWidth: 1,
    borderRadius: RADII.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  quickAmtText: { fontSize: 12, fontWeight: '800' },
  primaryBtn: {
    borderRadius: RADII.lg,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '800' },
  secondaryBtn: {
    borderWidth: 1,
    borderRadius: RADII.lg,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  secondaryBtnText: { fontSize: 13, fontWeight: '800' },
  disabledOpacity: { opacity: 0.55 },
  banner: { borderRadius: RADII.md, padding: 10, borderWidth: 1 },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 9,
    borderBottomWidth: 1,
  },
  rowTitle: { fontSize: 13, fontWeight: '700' },
  rowSub: { fontSize: 11, marginTop: 2 },
  cancelLink: { fontSize: 11.5, fontWeight: '800' },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADII.full,
  },
  filterPillText: { fontSize: 11.5, fontWeight: '800' },
  txAmt: { fontSize: 13, fontWeight: '900', fontVariant: ['tabular-nums'] },
});
