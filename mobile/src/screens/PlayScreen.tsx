import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import {
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  HelpCircle,
  LayoutGrid,
  Lightbulb,
  Lock,
  Menu,
  Plus,
  Redo2,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trophy,
  Undo2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react-native';
import type { BingoCard, Winner } from '../shared/types/bingo';
import { getDisplayCardNumber } from '../shared/utils/bingoRules';
import type { RootStackParamList } from '../navigation/types';
import { useGame } from '../context/GameContext';
import { useLanguage } from '../context/LanguageContext';
import { authFetch, parseApiJson } from '../services/apiClient';
import {
  BINGO_COLUMN_COLORS,
  getThemePalette,
  RADII,
  SHADOWS,
} from '../theme/tokens';
import { Badge, type BadgeTone } from '../components/Badge';
import { BingoCardView } from '../components/BingoCardView';
import { Board75View } from '../components/Board75View';
import { BrandMark } from '../components/BrandMark';
import { GameSettingsModal } from '../components/GameSettingsModal';
import { GenerateCardsModal } from '../components/GenerateCardsModal';
import { PatternPreviewModal, WinnerInspectModal } from '../components/PatternPreviewModal';
import { PlayerSidebar } from '../components/PlayerSidebar';

type NavProp = NativeStackNavigationProp<RootStackParamList, 'Home'>;

export const PlayScreen: React.FC = () => {
  const navigation = useNavigation<NavProp>();
  const { width: screenWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const {
    game,
    cards,
    loading,
    sseStatus,
    countdownSeconds,
    claimWindowSeconds,
    completionSeconds,
    preferences,
    unreadNotificationsCount,
    celebrationWinner,
    claimFeedback,
    canUndo,
    canRedo,
    dismissCelebration,
    dismissClaimFeedback,
    updatePreferences,
    refreshAll,
    reconnectRealtime,
    generateCards,
    registerCard,
    registerAllCards,
    deleteCard,
    restoreSavedCard,
    toggleMarkCell,
    clearAllMarks,
    undoLastMark,
    redoLastMark,
    submitBingoClaim,
  } = useGame();
  const { t, language, getRuleName, getStatusLabel, translateAnnouncement } = useLanguage();

  const themeMode = preferences.themeMode;
  const palette = getThemePalette(themeMode);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [boardExpanded, setBoardExpanded] = useState(false);
  const [showPatternModal, setShowPatternModal] = useState(false);
  const [inspectWinner, setInspectWinner] = useState<Winner | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);

  const [busyAction, setBusyAction] = useState(false);
  const [busyCardId, setBusyCardId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{ text: string; tone: 'success' | 'error' } | null>(
    null
  );
  const [refreshing, setRefreshing] = useState(false);

  const [savedModalOpen, setSavedModalOpen] = useState(false);
  const [savedCards, setSavedCards] = useState<BingoCard[]>([]);
  const [loadingSaved, setLoadingSaved] = useState(false);

  // Responsive grid calculation: 2 cols on normal phones, 3 on wider phones, 4 on tablets or chosen
  const autoColumns: 2 | 3 | 4 = screenWidth >= 820 ? 4 : screenWidth >= 540 ? 3 : 2;
  const activeColumns: 2 | 3 | 4 = preferences.boardColumns ?? autoColumns;
  const gridGap = activeColumns === 2 ? 10 : activeColumns === 3 ? 8 : 6;
  const horizontalPad = 12;
  const cardWidth = Math.floor(
    (screenWidth - horizontalPad * 2 - gridGap * (activeColumns - 1)) / activeColumns
  );

  const calledSet = useMemo(
    () => new Set((game?.calledNumbers || []).map((b) => b.number)),
    [game?.calledNumbers]
  );

  const recentBalls = useMemo(
    () => [...(game?.calledNumbers || [])].slice(-12).reverse(),
    [game?.calledNumbers]
  );

  const visibleCards = useMemo(() => {
    let list = preferences.hideUnregistered
      ? cards.filter((c) => c.isRegistered)
      : [...cards];

    if (preferences.sortCards === 'registered') {
      list.sort((a, b) => Number(b.isRegistered) - Number(a.isRegistered));
    } else if (preferences.sortCards === 'marked') {
      const countMarks = (c: BingoCard) =>
        (c.marked || []).reduce(
          (acc, row) => acc + row.filter(Boolean).length,
          0
        );
      list.sort((a, b) => countMarks(b) - countMarks(a));
    }
    return list;
  }, [cards, preferences.hideUnregistered, preferences.sortCards]);

  const statusTone = useMemo((): { label: string; tone: BadgeTone } => {
    if (!game) return { label: 'Loading', tone: 'neutral' };
    switch (game.status) {
      case 'registration_open':
        return { label: getStatusLabel('registration_open'), tone: 'accent' };
      case 'registration_closed':
        return { label: getStatusLabel('registration_closed'), tone: 'warning' };
      case 'starting_countdown':
      case 'pre_game_countdown':
        return {
          label: countdownSeconds > 0 ? `${t.startsIn} ${countdownSeconds}s` : t.startingSoon,
          tone: 'warning',
        };
      case 'running':
      case 'in_progress':
        return { label: getStatusLabel('running'), tone: 'success' };
      case 'paused':
        return { label: getStatusLabel('paused'), tone: 'warning' };
      case 'stopped':
      case 'cancelled':
        return { label: getStatusLabel(game.status), tone: 'danger' };
      case 'claim_review':
      case 'checking_winners':
        return { label: getStatusLabel('checking_winners'), tone: 'secondary' };
      case 'game_completed':
      case 'winner_confirmed':
      case 'completed':
        return { label: getStatusLabel('game_completed'), tone: 'primary' };
      default:
        return { label: getStatusLabel(game.status), tone: 'neutral' };
    }
  }, [game, countdownSeconds, getStatusLabel, t]);

  const canRegister = Boolean(
    game && game.registrationOpen && game.status === 'registration_open' && !game.isServiceSuspended
  );
  const canClaim = Boolean(
    game &&
      ['in_progress', 'running', 'checking_winners', 'claim_review'].includes(game.status) &&
      !game.isServiceSuspended
  );
  const canDeleteUnactive = Boolean(
    !game || !['in_progress', 'running', 'pre_game_countdown', 'checking_winners'].includes(game.status)
  );

  const registeredCount = cards.filter((c) => c.isRegistered).length;
  const unregisteredCount = cards.filter((c) => !c.isRegistered && !c.isBlocked).length;
  const maxAllowed = game?.maxCardsPerPlayer ?? 10;

  const onRefresh = async () => {
    setRefreshing(true);
    await refreshAll();
    setRefreshing(false);
  };

  const handleCycleColumns = () => {
    const nextCols: 2 | 3 | 4 =
      activeColumns === 2 ? 3 : activeColumns === 3 ? 4 : 2;
    updatePreferences({ boardColumns: nextCols });
  };

  const handleCycleSort = () => {
    const nextSort =
      preferences.sortCards === 'default'
        ? 'registered'
        : preferences.sortCards === 'registered'
        ? 'marked'
        : 'default';
    updatePreferences({ sortCards: nextSort });
  };

  const handleCopyCode = async () => {
    if (!game?.gameCode) return;
    await Clipboard.setStringAsync(game.gameCode);
    setCodeCopied(true);
    setTimeout(() => setCodeCopied(false), 1800);
  };

  const handleGenerateCount = async (quantity: number) => {
    setActionMsg(null);
    setBusyAction(true);
    const res = await generateCards(quantity);
    setBusyAction(false);
    if (res.success) {
      setGenerateOpen(false);
      setActionMsg({
        text: `Generated ${res.count} card(s). Tap "Register Card" when registration is open.`,
        tone: 'success',
      });
    } else {
      setActionMsg({ text: res.error || 'Could not generate cards.', tone: 'error' });
    }
  };

  const handleRegisterCard = async (cardId: string) => {
    setActionMsg(null);
    setBusyCardId(cardId);
    const res = await registerCard(cardId);
    setBusyCardId(null);
    if (!res.success) {
      setActionMsg({ text: res.error || 'Registration failed.', tone: 'error' });
    }
  };

  const handleRegisterAll = async () => {
    setActionMsg(null);
    setBusyAction(true);
    const res = await registerAllCards();
    setBusyAction(false);
    if (res.success) {
      setActionMsg({ text: `Registered ${res.registered} card(s) for this round.`, tone: 'success' });
    } else {
      setActionMsg({ text: res.error || 'Could not register cards.', tone: 'error' });
    }
  };

  const handleDeleteCard = (cardId: string) => {
    Alert.alert(t.deleteCard, t.confirmDelete, [
      { text: t.cancel, style: 'cancel' },
      {
        text: t.deleteCard,
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setBusyCardId(cardId);
            const res = await deleteCard(cardId);
            setBusyCardId(null);
            if (!res.success) {
              setActionMsg({ text: res.error || 'Unable to delete card.', tone: 'error' });
            }
          })();
        },
      },
    ]);
  };

  const handleClaimCard = async (cardId: string) => {
    setBusyCardId(cardId);
    await submitBingoClaim(cardId);
    setBusyCardId(null);
  };

  const openSavedCardsModal = async () => {
    setSavedModalOpen(true);
    setLoadingSaved(true);
    try {
      const res = await authFetch('/api/game/cards/history');
      if (res.ok) {
        const list = await parseApiJson<BingoCard[]>(res);
        setSavedCards(Array.isArray(list) ? list : []);
      }
    } finally {
      setLoadingSaved(false);
    }
  };

  const handleRestoreSaved = async (cardId: string) => {
    setBusyAction(true);
    const res = await restoreSavedCard(cardId);
    setBusyAction(false);
    if (res.success) {
      setSavedCards((prev) => prev.filter((c) => c.id !== cardId));
      setActionMsg({ text: 'Card restored as unregistered.', tone: 'success' });
    } else {
      setActionMsg({ text: res.error || 'Failed to restore card.', tone: 'error' });
    }
  };

  const activeRule = game?.activeWinningRule || 'not_set';
  const ruleName = getRuleName(activeRule);
  const rawAnnouncement = game?.announcements?.[0] || '';
  const announcementText = game?.isServiceSuspended
    ? t.gameSuspended
    : rawAnnouncement
    ? translateAnnouncement(rawAnnouncement, claimWindowSeconds)
    : '';
  const latestBall =
    game?.currentNumber ||
    (game?.calledNumbers?.length ? game.calledNumbers[game.calledNumbers.length - 1] : null);
  const calledCount = game?.calledNumbers?.length ?? 0;

  return (
    <View style={[styles.root, { backgroundColor: palette.bg }]}>
      {/* Compact Safe-Area Top Header */}
      <View
        style={[
          styles.topHeader,
          {
            paddingTop: Math.max(8, insets.top + 4),
            backgroundColor: palette.bg,
          },
        ]}
      >
        <View style={styles.brandLeft}>
          <BrandMark size={32} showWordmark themeMode={themeMode} />
          <TouchableOpacity
            onPress={() => void onRefresh()}
            disabled={refreshing}
            style={styles.refreshIconBtn}
            accessibilityLabel="Refresh game state"
          >
            {refreshing ? (
              <ActivityIndicator size="small" color={palette.text} />
            ) : (
              <RefreshCw size={20} color={palette.text} />
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.headerActions}>
          {/* Undo / Redo Pill */}
          <View
            style={[
              styles.undoRedoPill,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <TouchableOpacity
              onPress={() => void undoLastMark()}
              disabled={!canUndo}
              style={[styles.undoBtn, !canUndo && styles.disabledOpacity]}
              accessibilityLabel="Undo mark"
            >
              <Undo2 size={16} color={canUndo ? palette.text : palette.textSubtle} />
            </TouchableOpacity>
            <View style={[styles.pillDivider, { backgroundColor: palette.border }]} />
            <TouchableOpacity
              onPress={() => void redoLastMark()}
              disabled={!canRedo}
              style={[styles.undoBtn, !canRedo && styles.disabledOpacity]}
              accessibilityLabel="Redo mark"
            >
              <Redo2 size={16} color={canRedo ? palette.text : palette.textSubtle} />
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            onPress={() => setSettingsOpen(true)}
            style={styles.iconActionBtn}
            accessibilityLabel="Open game settings"
          >
            <SlidersHorizontal size={19} color={palette.text} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={handleCycleColumns}
            style={styles.iconActionBtn}
            accessibilityLabel={`Switch card columns (current ${activeColumns})`}
          >
            <LayoutGrid size={19} color={palette.text} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setSidebarOpen(true)}
            style={[
              styles.menuBtn,
              SHADOWS.card,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
            accessibilityLabel="Open player menu"
          >
            <Menu size={20} color={palette.text} />
            {unreadNotificationsCount > 0 && (
              <View style={[styles.menuDot, { backgroundColor: palette.violet }]} />
            )}
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        style={styles.flexOne}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingHorizontal: horizontalPad,
            paddingBottom: Math.max(104, insets.bottom + 94),
          },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={palette.royal}
          />
        }
      >
        {/* Compact Right-Aligned More / Less Toggle Pill */}
        <View style={styles.moreToggleRow}>
          <TouchableOpacity
            onPress={reconnectRealtime}
            style={[
              styles.liveMiniChip,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
            accessibilityLabel="Live connection status"
          >
            {sseStatus === 'connected' ? (
              <Wifi size={12} color={palette.tealDark} />
            ) : (
              <WifiOff size={12} color={palette.warning} />
            )}
            <Text style={[styles.liveMiniText, { color: palette.textMuted }]}>
              {sseStatus === 'connected'
                ? 'Live'
                : sseStatus === 'reconnecting'
                ? 'Syncing'
                : 'Offline'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setBoardExpanded((v) => !v)}
            style={[
              styles.morePillBtn,
              { backgroundColor: palette.surface, borderColor: palette.borderStrong },
            ]}
          >
            {boardExpanded ? (
              <ChevronUp size={14} color={palette.royal} />
            ) : (
              <ChevronDown size={14} color={palette.royal} />
            )}
            <Text style={[styles.morePillText, { color: palette.royal }]}>
              {boardExpanded
                ? language === 'am'
                  ? 'አሳንስ'
                  : 'Less'
                : language === 'am'
                ? 'ተጨማሪ'
                : 'More'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Championship Game Status Panel */}
        <View
          style={[
            styles.statusPanel,
            SHADOWS.card,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          {/* Top Status Meta Strip */}
          <View style={styles.statusTopRow}>
            <View
              style={[
                styles.registeredPill,
                {
                  backgroundColor: palette.successTint,
                  borderColor: palette.successBorder,
                },
              ]}
            >
              <Text style={[styles.registeredPillText, { color: palette.success }]}>
                Registered Cards: {registeredCount}/{cards.length || maxAllowed}
              </Text>
            </View>

            <TouchableOpacity
              onPress={() => setShowPatternModal(true)}
              style={[
                styles.ruleChip,
                { backgroundColor: palette.surfaceAlt, borderColor: palette.borderStrong },
              ]}
              accessibilityLabel="View pattern hints"
            >
              <Lightbulb size={13} color={palette.violet} />
              <Text style={[styles.ruleChipText, { color: palette.text }]} numberOfLines={1}>
                {ruleName}
              </Text>
            </TouchableOpacity>

            <View style={styles.drawnRow}>
              <Text style={[styles.drawnLabel, { color: palette.textMuted }]}>Drawn</Text>
              <Text style={[styles.drawnBig, { color: palette.text }]}>{calledCount}</Text>
              <Text style={[styles.drawnTotal, { color: palette.textSubtle }]}>/ 75</Text>
            </View>
          </View>

          {/* Main Status / Called Ball Display */}
          {calledCount === 0 &&
          countdownSeconds === 0 &&
          !game?.claimWindowActive &&
          !game?.isServiceSuspended ? (
            <View style={styles.notCalledWrap}>
              <Text style={[styles.notCalledText, { color: palette.textMuted }]}>
                Not called yet
              </Text>
              <View style={styles.notCalledSubRow}>
                <Badge label={statusTone.label} tone={statusTone.tone} themeMode={themeMode} />
                {announcementText ? (
                  <Text
                    style={[styles.announcementInline, { color: palette.textSubtle }]}
                    numberOfLines={1}
                  >
                    {announcementText}
                  </Text>
                ) : null}
              </View>
            </View>
          ) : (
            <View style={styles.activeCallBody}>
              <View style={styles.liveBodyRow}>
                <View style={styles.announcementWrap}>
                  <View style={styles.badgeCluster}>
                    <Badge label={statusTone.label} tone={statusTone.tone} themeMode={themeMode} />
                    {game?.claimWindowActive && claimWindowSeconds > 0 && (
                      <Badge
                        label={`${t.claimWindow}: ${claimWindowSeconds}s`}
                        tone="warning"
                        themeMode={themeMode}
                      />
                    )}
                    {game?.status === 'game_completed' && completionSeconds > 0 && (
                      <Badge
                        label={`Next in ${completionSeconds}s`}
                        tone="secondary"
                        themeMode={themeMode}
                      />
                    )}
                  </View>
                  <Text style={[styles.announcementText, { color: palette.text }]}>
                    {announcementText || statusTone.label}
                  </Text>
                </View>

                {latestBall ? (
                  <View
                    style={[
                      styles.latestBallCircle,
                      {
                        backgroundColor:
                          BINGO_COLUMN_COLORS[latestBall.letter] || palette.navy,
                      },
                    ]}
                  >
                    <Text style={styles.latestBallLetter}>{latestBall.letter}</Text>
                    <Text style={styles.latestBallNum}>{latestBall.number}</Text>
                  </View>
                ) : (
                  <View
                    style={[
                      styles.emptyBallCircle,
                      { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
                    ]}
                  >
                    <Text style={[styles.emptyBallText, { color: palette.textSubtle }]}>--</Text>
                  </View>
                )}
              </View>

              {recentBalls.length > 0 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.recentStrip}
                >
                  {recentBalls.map((ball) => (
                    <View
                      key={ball.number}
                      style={[
                        styles.recentPill,
                        {
                          backgroundColor: palette.surfaceAlt,
                          borderColor:
                            BINGO_COLUMN_COLORS[ball.letter] || palette.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.recentPillLetter,
                          { color: BINGO_COLUMN_COLORS[ball.letter] || palette.royal },
                        ]}
                      >
                        {ball.letter}
                      </Text>
                      <Text style={[styles.recentPillNum, { color: palette.text }]}>
                        {ball.number}
                      </Text>
                    </View>
                  ))}
                </ScrollView>
              )}
            </View>
          )}

          {/* Register All Banner inside Panel when applicable */}
          {unregisteredCount > 0 && canRegister && (
            <TouchableOpacity
              onPress={() => void handleRegisterAll()}
              disabled={busyAction}
              activeOpacity={0.85}
              style={[styles.regAllBtn, { backgroundColor: palette.tealDark }]}
            >
              <CheckCircle2 size={15} color="#FFFFFF" />
              <Text style={styles.regAllText}>
                {t.registerAll} ({unregisteredCount})
              </Text>
            </TouchableOpacity>
          )}

          {/* Expandable Championship Details, 75-Ball Board & Winners */}
          {boardExpanded && game && (
            <View style={[styles.boardBody, { borderTopColor: palette.border }]}>
              <View style={styles.boardSubRow}>
                <View style={styles.ruleTextGroup}>
                  <Text style={[styles.metaMuted, { color: palette.textSubtle }]}>
                    {language === 'am' ? 'የጨዋታ ደንብ:' : 'Rule:'}
                  </Text>
                  <Text style={[styles.metaStrong, { color: palette.text }]}>{ruleName}</Text>
                  {game.isRuleLocked && <Lock size={12} color={palette.textSubtle} />}
                </View>

                <TouchableOpacity
                  onPress={() => setShowPatternModal(true)}
                  style={[
                    styles.patternIconBtn,
                    { backgroundColor: palette.violetTint, borderColor: palette.violetBorder },
                  ]}
                  accessibilityLabel="Pattern hints"
                >
                  <HelpCircle size={15} color={palette.violet} />
                </TouchableOpacity>
              </View>

              <View style={styles.boardSubRow}>
                <TouchableOpacity
                  onPress={() => void handleCopyCode()}
                  style={[
                    styles.codeBtn,
                    { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
                  ]}
                >
                  <Text style={[styles.metaMuted, { color: palette.textSubtle }]}>Code:</Text>
                  <Text style={[styles.codeText, { color: palette.royal }]}>{game.gameCode}</Text>
                  {codeCopied ? (
                    <Check size={13} color={palette.success} />
                  ) : (
                    <Copy size={13} color={palette.textSubtle} />
                  )}
                </TouchableOpacity>

                <Badge label={statusTone.label} tone={statusTone.tone} themeMode={themeMode} />
              </View>

              <View style={styles.metricsGrid}>
                <View
                  style={[
                    styles.metricCell,
                    { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
                  ]}
                >
                  <Text style={[styles.metricLabel, { color: palette.textSubtle }]}>{t.pool}</Text>
                  <Text style={[styles.metricValue, { color: palette.text }]}>
                    {(game.totalPrizePool ?? 0).toFixed(2)} ETB
                  </Text>
                </View>

                <View
                  style={[
                    styles.metricCell,
                    { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
                  ]}
                >
                  <Text style={[styles.metricLabel, { color: palette.textSubtle }]}>{t.entry}</Text>
                  <Text style={[styles.metricValue, { color: palette.text }]}>
                    {game.entryPrice > 0 ? `${game.entryPrice.toFixed(2)} ETB` : 'Free'}
                  </Text>
                </View>

                <View
                  style={[
                    styles.metricCell,
                    { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
                  ]}
                >
                  <Text style={[styles.metricLabel, { color: palette.textSubtle }]}>
                    Total Reg. Players
                  </Text>
                  <Text style={[styles.metricValue, { color: palette.text }]}>
                    {game.registeredPlayersCount}
                  </Text>
                </View>

                <View
                  style={[
                    styles.metricCell,
                    { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
                  ]}
                >
                  <Text style={[styles.metricLabel, { color: palette.textSubtle }]}>My Cards</Text>
                  <Text style={[styles.metricValue, { color: palette.text }]}>
                    {cards.length} / {maxAllowed}
                  </Text>
                </View>
              </View>

              <View style={styles.masterBoardBox}>
                <Text style={[styles.sectionMiniTitle, { color: palette.text }]}>
                  {t.masterBoardTitle}
                </Text>
                <Board75View
                  calledNumbers={game.calledNumbers}
                  latestBall={latestBall}
                  themeMode={themeMode}
                />
              </View>

              <View style={styles.winnersBox}>
                <Text style={[styles.sectionMiniTitle, { color: palette.text }]}>
                  {t.gameWinners} ({game.winners?.length || 0})
                </Text>
                {!game.winners || game.winners.length === 0 ? (
                  <Text style={[styles.emptyWinners, { color: palette.textSubtle }]}>
                    {t.noWinnersYet}
                  </Text>
                ) : (
                  <View style={styles.winnersList}>
                    {game.winners.map((w) => (
                      <TouchableOpacity
                        key={w.id}
                        onPress={() => setInspectWinner(w)}
                        style={[
                          styles.winnerRow,
                          { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
                        ]}
                      >
                        <View style={styles.winnerLeft}>
                          <Award size={16} color={palette.tealDark} />
                          <View>
                            <Text style={[styles.winnerName, { color: palette.text }]}>
                              {w.displayName}
                            </Text>
                            <Text style={[styles.winnerMeta, { color: palette.textSubtle }]}>
                              #{getDisplayCardNumber(w.cardId)} · {w.winningPattern}
                            </Text>
                          </View>
                        </View>
                        <Text style={[styles.winnerPrize, { color: palette.success }]}>
                          +{w.prizeAmount.toFixed(2)} ETB
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>
            </View>
          )}
        </View>

        {/* Action Feedback Banner */}
        {actionMsg && (
          <View
            style={[
              styles.feedbackBanner,
              {
                backgroundColor:
                  actionMsg.tone === 'success' ? palette.successTint : palette.dangerTint,
                borderColor:
                  actionMsg.tone === 'success' ? palette.successBorder : palette.dangerBorder,
              },
            ]}
          >
            <Text
              style={[
                styles.feedbackText,
                {
                  color: actionMsg.tone === 'success' ? palette.success : palette.danger,
                },
              ]}
            >
              {actionMsg.text}
            </Text>
            <TouchableOpacity onPress={() => setActionMsg(null)}>
              <X size={15} color={actionMsg.tone === 'success' ? palette.success : palette.danger} />
            </TouchableOpacity>
          </View>
        )}

        {/* My Bingo Cards Grid */}
        {loading && cards.length === 0 ? (
          <View
            style={[
              styles.emptyCardsBox,
              { backgroundColor: palette.surface, borderColor: palette.borderStrong },
            ]}
          >
            <ActivityIndicator size="large" color={palette.royal} />
            <Text style={[styles.emptyCardsSub, { color: palette.textSubtle }]}>
              Loading live Bingo cards...
            </Text>
          </View>
        ) : visibleCards.length === 0 ? (
          <View
            style={[
              styles.emptyCardsBox,
              { backgroundColor: palette.surface, borderColor: palette.borderStrong },
            ]}
          >
            <Sparkles size={28} color={palette.violet} />
            <Text style={[styles.emptyCardsTitle, { color: palette.text }]}>
              {preferences.hideUnregistered && cards.length > 0
                ? 'No Registered Cards Shown'
                : 'No Bingo Cards Yet'}
            </Text>
            <Text style={[styles.emptyCardsSub, { color: palette.textSubtle }]}>
              {preferences.hideUnregistered && cards.length > 0
                ? 'Unregistered cards are hidden in Game Settings, or register your cards first.'
                : `Tap the blue + button below to generate up to ${maxAllowed} cards for this round.`}
            </Text>
          </View>
        ) : (
          <View style={[styles.cardsGrid, { gap: gridGap }]}>
            {visibleCards.map((card) => (
              <View key={card.id} style={{ width: cardWidth }}>
                <BingoCardView
                  card={card}
                  calledSet={calledSet}
                  columnsCount={activeColumns}
                  cardWidth={cardWidth}
                  themeMode={themeMode}
                  canRegister={canRegister}
                  canClaim={canClaim}
                  canDelete={!card.isRegistered || canDeleteUnactive}
                  busyAction={busyCardId === card.id}
                  onToggleCell={(id, r, c) => void toggleMarkCell(id, r, c)}
                  onRegister={(id) => void handleRegisterCard(id)}
                  onDelete={handleDeleteCard}
                  onClaim={(id) => void handleClaimCard(id)}
                />
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      {/* Floating Royal Blue + Button (Anchored cleanly with bottom padding on ScrollView) */}
      <TouchableOpacity
        onPress={() => setGenerateOpen(true)}
        activeOpacity={0.88}
        style={[
          styles.fabBtn,
          SHADOWS.floating,
          {
            backgroundColor: palette.royal,
            bottom: Math.max(18, insets.bottom + 14),
          },
        ]}
        accessibilityLabel="Add Bingo cards"
      >
        <Plus size={26} color="#FFFFFF" strokeWidth={2.5} />
      </TouchableOpacity>

      {/* Slide-out Player Sidebar */}
      <PlayerSidebar
        visible={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onNavigate={(screen, params) => {
          navigation.navigate(screen as any, params as any);
        }}
      />

      {/* Game Settings Bottom Sheet */}
      <GameSettingsModal
        visible={settingsOpen}
        themeMode={themeMode}
        activeColumns={activeColumns}
        boardColumnsPref={preferences.boardColumns}
        sortCards={preferences.sortCards}
        autoCompleteEnabled={preferences.autoCompleteEnabled}
        hideUnregistered={preferences.hideUnregistered}
        soundEnabled={preferences.soundEnabled}
        voiceCallerEnabled={preferences.voiceCallerEnabled}
        vibrationEnabled={preferences.vibrationEnabled}
        canRegisterAll={canRegister}
        unregisteredCount={unregisteredCount}
        onSelectColumns={(cols) => updatePreferences({ boardColumns: cols })}
        onCycleSort={handleCycleSort}
        onToggleAutoComplete={(val) => updatePreferences({ autoCompleteEnabled: val })}
        onToggleHideUnregistered={(val) => updatePreferences({ hideUnregistered: val })}
        onToggleSound={(val) => updatePreferences({ soundEnabled: val })}
        onToggleVoice={(val) => updatePreferences({ voiceCallerEnabled: val })}
        onToggleVibration={(val) => updatePreferences({ vibrationEnabled: val })}
        onRegisterAll={() => void handleRegisterAll()}
        onClearMarks={() => void clearAllMarks()}
        onOpenSavedCards={() => void openSavedCardsModal()}
        onClose={() => setSettingsOpen(false)}
      />

      {/* Generate Cards Bottom Sheet */}
      <GenerateCardsModal
        visible={generateOpen}
        themeMode={themeMode}
        currentCount={cards.length}
        maxAllowed={maxAllowed}
        entryPrice={game?.entryPrice ?? 0}
        busy={busyAction}
        onGenerate={handleGenerateCount}
        onOpenSavedCards={() => void openSavedCardsModal()}
        onClose={() => setGenerateOpen(false)}
      />

      {/* Pattern Hints Bottom Sheet */}
      <PatternPreviewModal
        visible={showPatternModal}
        pattern={activeRule}
        ruleName={ruleName}
        themeMode={themeMode}
        onClose={() => setShowPatternModal(false)}
      />

      {/* Winner Card Inspection Bottom Sheet */}
      <WinnerInspectModal
        winner={inspectWinner}
        themeMode={themeMode}
        onClose={() => setInspectWinner(null)}
      />

      {/* Saved / Archived Cards Restore Modal */}
      <Modal
        visible={savedModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setSavedModalOpen(false)}
      >
        <View style={[styles.sheetBackdrop, { backgroundColor: palette.backdrop }]}>
          <TouchableOpacity
            style={styles.flexOne}
            activeOpacity={1}
            onPress={() => setSavedModalOpen(false)}
          />
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: palette.surface,
                paddingBottom: Math.max(20, insets.bottom + 12),
              },
            ]}
          >
            <View style={[styles.dragHandle, { backgroundColor: palette.borderStrong }]} />
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: palette.text }]}>Saved Card History</Text>
              <TouchableOpacity
                onPress={() => setSavedModalOpen(false)}
                style={[styles.closeCircle, { backgroundColor: palette.surfaceAlt }]}
              >
                <X size={18} color={palette.textMuted} />
              </TouchableOpacity>
            </View>
            {loadingSaved ? (
              <ActivityIndicator style={{ padding: 24 }} color={palette.royal} />
            ) : savedCards.length === 0 ? (
              <Text style={[styles.emptyWinners, { color: palette.textSubtle }]}>
                No archived cards available to restore.
              </Text>
            ) : (
              <ScrollView style={{ maxHeight: 320 }} contentContainerStyle={{ gap: 8 }}>
                {savedCards.map((sc) => (
                  <View
                    key={sc.id}
                    style={[
                      styles.savedRow,
                      { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
                    ]}
                  >
                    <View>
                      <Text style={[styles.winnerName, { color: palette.text }]}>
                        #{getDisplayCardNumber(sc.id)}
                      </Text>
                      <Text style={[styles.winnerMeta, { color: palette.textSubtle }]}>
                        {sc.cardDateString}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => void handleRestoreSaved(sc.id)}
                      style={[styles.restoreBtn, { backgroundColor: palette.royal }]}
                    >
                      <Text style={styles.restoreBtnText}>Restore</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* Claim Feedback Modal */}
      <Modal
        visible={Boolean(claimFeedback)}
        transparent
        animationType="fade"
        onRequestClose={dismissClaimFeedback}
      >
        <View style={[styles.centerBackdrop, { backgroundColor: palette.backdrop }]}>
          <View style={[styles.dialogCard, { backgroundColor: palette.surface }]}>
            <Text
              style={[
                styles.modalTitle,
                {
                  color:
                    claimFeedback?.type === 'success' ? palette.success : palette.danger,
                },
              ]}
            >
              {claimFeedback?.title}
            </Text>
            <Text style={[styles.feedbackModalBody, { color: palette.textMuted }]}>
              {claimFeedback?.message}
            </Text>
            <TouchableOpacity
              onPress={dismissClaimFeedback}
              style={[styles.dialogBtn, { backgroundColor: palette.royal }]}
            >
              <Text style={styles.dialogBtnText}>{t.close}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Winner Celebration Modal */}
      <Modal
        visible={Boolean(celebrationWinner)}
        transparent
        animationType="fade"
        onRequestClose={dismissCelebration}
      >
        <View style={[styles.centerBackdrop, { backgroundColor: palette.backdrop }]}>
          <View style={[styles.dialogCard, { backgroundColor: palette.surface }]}>
            <View style={{ alignItems: 'center', gap: 10 }}>
              <View style={[styles.celebIconCircle, { backgroundColor: palette.tealTint }]}>
                <Trophy size={36} color={palette.tealDark} />
              </View>
              <Text style={[styles.celebTitle, { color: palette.text }]}>BINGO WINNER!</Text>
              <Text style={[styles.celebSub, { color: palette.textMuted }]}>
                Card #{celebrationWinner ? getDisplayCardNumber(celebrationWinner.cardId) : ''} won{' '}
                {celebrationWinner?.prizeAmount.toFixed(2)} ETB ({celebrationWinner?.winningPattern})
              </Text>
            </View>
            <TouchableOpacity
              onPress={dismissCelebration}
              style={[styles.dialogBtn, { backgroundColor: palette.violet }]}
            >
              <Text style={styles.dialogBtnText}>Awesome!</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  flexOne: {
    flex: 1,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingBottom: 8,
    gap: 8,
  },
  brandLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  refreshIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  undoRedoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: RADII.full,
    borderWidth: 1,
    paddingHorizontal: 4,
    height: 36,
  },
  undoBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  pillDivider: {
    width: 1,
    height: 16,
  },
  disabledOpacity: {
    opacity: 0.4,
  },
  iconActionBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuDot: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  scrollContent: {
    gap: 10,
    paddingTop: 2,
  },
  moreToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  liveMiniChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.full,
    borderWidth: 1,
  },
  liveMiniText: {
    fontSize: 11,
    fontWeight: '700',
  },
  morePillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: RADII.full,
    borderWidth: 1,
  },
  morePillText: {
    fontSize: 12,
    fontWeight: '800',
  },
  statusPanel: {
    borderRadius: RADII.xl,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  statusTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    flexWrap: 'wrap',
  },
  registeredPill: {
    borderRadius: RADII.full,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  registeredPillText: {
    fontSize: 11.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  ruleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: RADII.full,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    maxWidth: 155,
  },
  ruleChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  drawnRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 3,
    marginLeft: 'auto',
  },
  drawnLabel: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  drawnBig: {
    fontSize: 18,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  drawnTotal: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  notCalledWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    gap: 8,
  },
  notCalledText: {
    fontSize: 15.5,
    fontWeight: '700',
  },
  notCalledSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  announcementInline: {
    fontSize: 12,
    fontWeight: '600',
    maxWidth: 220,
  },
  activeCallBody: {
    gap: 10,
  },
  liveBodyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  announcementWrap: {
    flex: 1,
    gap: 6,
  },
  badgeCluster: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  announcementText: {
    fontSize: 14.5,
    fontWeight: '800',
  },
  latestBallCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  latestBallLetter: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    lineHeight: 13,
  },
  latestBallNum: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '900',
    lineHeight: 22,
    fontVariant: ['tabular-nums'],
  },
  emptyBallCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBallText: {
    fontWeight: '800',
  },
  recentStrip: {
    flexDirection: 'row',
    gap: 6,
  },
  recentPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.full,
    borderWidth: 1,
  },
  recentPillLetter: {
    fontSize: 11,
    fontWeight: '900',
  },
  recentPillNum: {
    fontSize: 12,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  regAllBtn: {
    borderRadius: RADII.full,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  regAllText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800',
  },
  boardBody: {
    borderTopWidth: 1,
    paddingTop: 10,
    gap: 10,
  },
  boardSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  ruleTextGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flex: 1,
    flexWrap: 'wrap',
  },
  metaMuted: {
    fontSize: 12,
    fontWeight: '600',
  },
  metaStrong: {
    fontSize: 13,
    fontWeight: '800',
  },
  patternIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  codeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: RADII.full,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  codeText: {
    fontSize: 12,
    fontWeight: '800',
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  metricCell: {
    width: '48.5%',
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: 10,
  },
  metricLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  metricValue: {
    fontSize: 13.5,
    fontWeight: '800',
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  masterBoardBox: {
    gap: 6,
    paddingTop: 2,
  },
  sectionMiniTitle: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  winnersBox: {
    gap: 6,
    paddingTop: 2,
  },
  emptyWinners: {
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: 10,
  },
  winnersList: {
    gap: 6,
  },
  winnerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: 10,
  },
  winnerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  winnerName: {
    fontSize: 13,
    fontWeight: '800',
  },
  winnerMeta: {
    fontSize: 11,
  },
  winnerPrize: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  feedbackBanner: {
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  feedbackText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
  },
  emptyCardsBox: {
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderStyle: 'dashed',
    padding: 28,
    alignItems: 'center',
    gap: 8,
  },
  emptyCardsTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  emptyCardsSub: {
    fontSize: 12.5,
    textAlign: 'center',
    lineHeight: 18,
  },
  cardsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  fabBtn: {
    position: 'absolute',
    right: 16,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 18,
    paddingTop: 10,
    gap: 12,
  },
  dragHandle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 4,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '900',
  },
  closeCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  savedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: 10,
  },
  restoreBtn: {
    borderRadius: RADII.full,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  restoreBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  centerBackdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  dialogCard: {
    borderRadius: RADII.xl,
    padding: 20,
    gap: 14,
  },
  feedbackModalBody: {
    fontSize: 13.5,
    lineHeight: 19,
  },
  dialogBtn: {
    minHeight: 46,
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  celebIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  celebTitle: {
    fontSize: 22,
    fontWeight: '900',
  },
  celebSub: {
    fontSize: 13.5,
    textAlign: 'center',
    fontWeight: '600',
    lineHeight: 19,
  },
});
