import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import {
  ArchiveRestore,
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  HelpCircle,
  Lock,
  Plus,
  Redo2,
  RefreshCw,
  Sparkles,
  Trophy,
  Undo2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react-native';
import type { BingoCard, Winner } from '../shared/types/bingo';
import { getDisplayCardNumber } from '../shared/utils/bingoRules';
import { useAuth } from '../context/AuthContext';
import { useGame } from '../context/GameContext';
import { useLanguage } from '../context/LanguageContext';
import { authFetch, parseApiJson } from '../services/apiClient';
import { BINGO_COLUMN_COLORS, COLORS, RADII } from '../theme/tokens';
import { Badge, type BadgeTone } from '../components/Badge';
import { BingoCardView } from '../components/BingoCardView';
import { Board75View } from '../components/Board75View';
import { PatternPreviewModal, WinnerInspectModal } from '../components/PatternPreviewModal';

type CardFilter = 'all' | 'registered' | 'unregistered';

export const PlayScreen: React.FC = () => {
  const { width } = useWindowDimensions();
  const isTablet = width >= 720;

  const { user } = useAuth();
  const {
    game,
    cards,
    loading,
    sseStatus,
    countdownSeconds,
    claimWindowSeconds,
    completionSeconds,
    preferences,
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
    undoLastMark,
    redoLastMark,
    submitBingoClaim,
  } = useGame();
  const { t, language, getRuleName, getStatusLabel, translateAnnouncement } = useLanguage();

  const [boardExpanded, setBoardExpanded] = useState(false);
  const [showPatternModal, setShowPatternModal] = useState(false);
  const [inspectWinner, setInspectWinner] = useState<Winner | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);

  const [genCount, setGenCount] = useState(1);
  const [busyAction, setBusyAction] = useState(false);
  const [busyCardId, setBusyCardId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{ text: string; tone: 'success' | 'error' } | null>(
    null
  );
  const [refreshing, setRefreshing] = useState(false);

  const [cardFilter, setCardFilter] = useState<CardFilter>('all');
  const [twoColumns, setTwoColumns] = useState(isTablet);

  const [savedModalOpen, setSavedModalOpen] = useState(false);
  const [savedCards, setSavedCards] = useState<BingoCard[]>([]);
  const [loadingSaved, setLoadingSaved] = useState(false);

  const calledSet = useMemo(
    () => new Set((game?.calledNumbers || []).map((b) => b.number)),
    [game?.calledNumbers]
  );

  const recentBalls = useMemo(
    () => [...(game?.calledNumbers || [])].slice(-12).reverse(),
    [game?.calledNumbers]
  );

  const filteredCards = useMemo(() => {
    if (cardFilter === 'registered') return cards.filter((c) => c.isRegistered);
    if (cardFilter === 'unregistered') return cards.filter((c) => !c.isRegistered);
    return cards;
  }, [cards, cardFilter]);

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

  const unregisteredCount = cards.filter((c) => !c.isRegistered && !c.isBlocked).length;
  const maxAllowed = game?.maxCardsPerPlayer ?? 10;

  const onRefresh = async () => {
    setRefreshing(true);
    await refreshAll();
    setRefreshing(false);
  };

  const handleCopyCode = async () => {
    if (!game?.gameCode) return;
    await Clipboard.setStringAsync(game.gameCode);
    setCodeCopied(true);
    setTimeout(() => setCodeCopied(false), 1800);
  };

  const handleGenerate = async () => {
    setActionMsg(null);
    setBusyAction(true);
    const res = await generateCards(genCount);
    setBusyAction(false);
    if (res.success) {
      setActionMsg({
        text: `Generated ${res.count} card(s). Tap "Register Card" when registration opens.`,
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
    Alert.alert(
      t.deleteCard,
      t.confirmDelete,
      [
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
      ]
    );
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
  const rawAnnouncement = game?.announcements?.[0] || 'Next game';
  const announcementText = game?.isServiceSuspended
    ? t.gameSuspended
    : translateAnnouncement(rawAnnouncement, claimWindowSeconds);
  const latestBall =
    game?.currentNumber ||
    (game?.calledNumbers?.length ? game.calledNumbers[game.calledNumbers.length - 1] : null);

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.navy} />
      }
    >
      {/* Top User Balance & Live Sync Strip */}
      <View style={styles.topStrip}>
        <View style={styles.balanceChip}>
          <Text style={styles.balanceLabel}>{t.availableBalance}</Text>
          <Text style={styles.balanceVal}>{(user?.balance ?? 0).toFixed(2)} ETB</Text>
        </View>

        <TouchableOpacity
          onPress={reconnectRealtime}
          style={styles.syncChip}
          accessibilityLabel="Live connection status"
        >
          {sseStatus === 'connected' ? (
            <Wifi size={14} color={COLORS.success} />
          ) : (
            <WifiOff size={14} color={COLORS.warning} />
          )}
          <Text style={styles.syncChipText}>
            {sseStatus === 'connected' ? 'Live' : sseStatus === 'reconnecting' ? 'Reconnecting' : 'Sync'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Live Game Notification & Latest Ball Card */}
      <View style={styles.liveCard}>
        <View style={styles.liveHeaderRow}>
          <View style={styles.liveTitleRow}>
            <View style={styles.liveDot} />
            <Text style={styles.liveCardLabel}>{t.liveNotification}</Text>
          </View>
          <View style={styles.badgeCluster}>
            {game?.isServiceSuspended ? (
              <Badge label={t.suspendedBadge} tone="danger" />
            ) : (
              <Badge
                label={game?.registrationOpen ? t.cardRegistered : t.registrationClosed}
                tone={game?.registrationOpen ? 'accent' : 'neutral'}
              />
            )}
          </View>
        </View>

        <View style={styles.liveBodyRow}>
          <View style={styles.announcementWrap}>
            <Text style={styles.announcementText}>{announcementText}</Text>
            {game?.claimWindowActive && claimWindowSeconds > 0 && (
              <Badge label={`${t.claimWindow}: ${claimWindowSeconds}s`} tone="warning" />
            )}
            {game?.status === 'game_completed' && completionSeconds > 0 && (
              <Badge label={`Next in ${completionSeconds}s`} tone="secondary" />
            )}
          </View>

          {latestBall ? (
            <View
              style={[
                styles.latestBallCircle,
                { backgroundColor: BINGO_COLUMN_COLORS[latestBall.letter] || COLORS.navy },
              ]}
            >
              <Text style={styles.latestBallLetter}>{latestBall.letter}</Text>
              <Text style={styles.latestBallNum}>{latestBall.number}</Text>
            </View>
          ) : (
            <View style={styles.emptyBallCircle}>
              <Text style={styles.emptyBallText}>--</Text>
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
                  { borderColor: BINGO_COLUMN_COLORS[ball.letter] || COLORS.border },
                ]}
              >
                <Text
                  style={[
                    styles.recentPillLetter,
                    { color: BINGO_COLUMN_COLORS[ball.letter] || COLORS.navy },
                  ]}
                >
                  {ball.letter}
                </Text>
                <Text style={styles.recentPillNum}>{ball.number}</Text>
              </View>
            ))}
          </ScrollView>
        )}
      </View>

      {/* Collapsible Championship Board Card */}
      <View style={styles.boardCard}>
        <View style={styles.boardHeaderRow}>
          <View style={styles.boardTitleRow}>
            <View style={styles.trophyBox}>
              <Trophy size={15} color={COLORS.navy} />
            </View>
            <Text style={styles.boardTitle}>
              {language === 'am' ? 'የሻምፒዮንሺፕ ቦርድ' : 'Championship Board'}
            </Text>
          </View>

          <TouchableOpacity
            onPress={() => setBoardExpanded((v) => !v)}
            style={styles.moreBtn}
          >
            <Text style={styles.moreBtnText}>
              {boardExpanded
                ? language === 'am'
                  ? 'አሳንስ'
                  : 'Less'
                : language === 'am'
                ? 'ተጨማሪ'
                : 'More'}
            </Text>
            {boardExpanded ? (
              <ChevronUp size={13} color={COLORS.navy} />
            ) : (
              <ChevronDown size={13} color={COLORS.navy} />
            )}
          </TouchableOpacity>
        </View>

        {boardExpanded && game && (
          <View style={styles.boardBody}>
            {/* Rule + Icon-Only Pattern Button */}
            <View style={styles.boardSubRow}>
              <View style={styles.ruleTextGroup}>
                <Text style={styles.metaMuted}>
                  {language === 'am' ? 'የጨዋታ ደንብ:' : 'Game Rule:'}
                </Text>
                <Text style={styles.metaStrong}>{ruleName}</Text>
                {game.isRuleLocked && <Lock size={12} color={COLORS.textSubtle} />}
              </View>
              <TouchableOpacity
                onPress={() => setShowPatternModal(true)}
                style={styles.patternIconBtn}
                accessibilityLabel="View winning pattern"
              >
                <HelpCircle size={15} color={COLORS.violet} />
              </TouchableOpacity>
            </View>

            {/* Code + Status Side-by-Side */}
            <View style={styles.boardSubRow}>
              <TouchableOpacity onPress={handleCopyCode} style={styles.codeBtn}>
                <Text style={styles.metaMuted}>{language === 'am' ? 'ኮድ:' : 'Code:'}</Text>
                <Text style={styles.codeText}>{game.gameCode}</Text>
                {codeCopied ? (
                  <Check size={13} color={COLORS.success} />
                ) : (
                  <Copy size={13} color={COLORS.textSubtle} />
                )}
              </TouchableOpacity>

              <View style={styles.statusGroup}>
                <Text style={styles.metaMuted}>{language === 'am' ? 'ሁኔታ:' : 'Status:'}</Text>
                <Badge label={statusTone.label} tone={statusTone.tone} />
              </View>
            </View>

            {/* Metrics 2x2 Grid */}
            <View style={styles.metricsGrid}>
              <View style={styles.metricCell}>
                <Text style={styles.metricLabel}>{t.pool}</Text>
                <Text style={styles.metricValue}>{(game.totalPrizePool ?? 0).toFixed(2)} ETB</Text>
              </View>
              <View style={styles.metricCell}>
                <Text style={styles.metricLabel}>{t.entry}</Text>
                <Text style={styles.metricValue}>
                  {game.entryPrice > 0 ? `${game.entryPrice.toFixed(2)} ETB` : 'Free'}
                </Text>
              </View>
              <View style={styles.metricCell}>
                <Text style={styles.metricLabel}>Called Balls</Text>
                <Text style={styles.metricValue}>{game.calledNumbers.length} / 75</Text>
              </View>
              <View style={styles.metricCell}>
                <Text style={styles.metricLabel}>Registered Cards</Text>
                <Text style={styles.metricValue}>{game.registeredPlayersCount}</Text>
              </View>
            </View>

            {/* 75-Ball Master Board */}
            <View style={styles.masterBoardBox}>
              <Text style={styles.sectionMiniTitle}>{t.masterBoardTitle}</Text>
              <Board75View calledNumbers={game.calledNumbers} latestBall={latestBall} />
            </View>

            {/* Winners List */}
            <View style={styles.winnersBox}>
              <Text style={styles.sectionMiniTitle}>
                {t.gameWinners} ({game.winners?.length || 0})
              </Text>
              {!game.winners || game.winners.length === 0 ? (
                <Text style={styles.emptyWinners}>{t.noWinnersYet}</Text>
              ) : (
                <View style={styles.winnersList}>
                  {game.winners.map((w) => (
                    <TouchableOpacity
                      key={w.id}
                      onPress={() => setInspectWinner(w)}
                      style={styles.winnerRow}
                    >
                      <View style={styles.winnerLeft}>
                        <Award size={16} color={COLORS.navy} />
                        <View>
                          <Text style={styles.winnerName}>{w.displayName}</Text>
                          <Text style={styles.winnerMeta}>
                            #{getDisplayCardNumber(w.cardId)} · {w.winningPattern}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.winnerPrize}>+{w.prizeAmount.toFixed(2)} ETB</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>
          </View>
        )}
      </View>

      {/* Card Controls & Generator */}
      <View style={styles.controlsCard}>
        <View style={styles.controlsHeader}>
          <Text style={styles.controlsTitle}>
            {t.myCards} ({cards.length}/{maxAllowed})
          </Text>
          <View style={styles.undoRedoRow}>
            <TouchableOpacity
              onPress={openSavedCardsModal}
              style={styles.smallIconBtn}
              accessibilityLabel="Restore saved cards"
            >
              <ArchiveRestore size={15} color={COLORS.navy} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => void undoLastMark()}
              disabled={!canUndo}
              style={[styles.smallIconBtn, !canUndo && styles.disabledOpacity]}
              accessibilityLabel="Undo mark"
            >
              <Undo2 size={15} color={COLORS.navy} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => void redoLastMark()}
              disabled={!canRedo}
              style={[styles.smallIconBtn, !canRedo && styles.disabledOpacity]}
              accessibilityLabel="Redo mark"
            >
              <Redo2 size={15} color={COLORS.navy} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Generate & Register Row */}
        <View style={styles.genRow}>
          <View style={styles.stepper}>
            <TouchableOpacity
              onPress={() => setGenCount((n) => Math.max(1, n - 1))}
              style={styles.stepBtn}
            >
              <Text style={styles.stepBtnText}>-</Text>
            </TouchableOpacity>
            <Text style={styles.stepVal}>{genCount}</Text>
            <TouchableOpacity
              onPress={() => setGenCount((n) => Math.min(10, n + 1))}
              style={styles.stepBtn}
            >
              <Text style={styles.stepBtnText}>+</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            onPress={handleGenerate}
            disabled={busyAction}
            style={[styles.genBtn, busyAction && styles.disabledOpacity]}
          >
            {busyAction ? (
              <ActivityIndicator size="small" color={COLORS.white} />
            ) : (
              <>
                <Plus size={15} color={COLORS.white} />
                <Text style={styles.genBtnText}>{t.generateCard}</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {unregisteredCount > 0 && canRegister && (
          <TouchableOpacity
            onPress={handleRegisterAll}
            disabled={busyAction}
            style={styles.regAllBtn}
          >
            <CheckCircle2 size={15} color={COLORS.white} />
            <Text style={styles.genBtnText}>
              {t.registerAll} ({unregisteredCount})
            </Text>
          </TouchableOpacity>
        )}

        {/* Auto-Complete & Filters */}
        <View style={styles.autoCompleteRow}>
          <View style={styles.autoCompleteTextWrap}>
            <Text style={styles.autoCompleteTitle}>{t.autoSync}</Text>
            <Text style={styles.autoCompleteSub}>{t.autoSyncDesc}</Text>
          </View>
          <Switch
            value={preferences.autoCompleteEnabled}
            onValueChange={(val) => updatePreferences({ autoCompleteEnabled: val })}
            trackColor={{ false: COLORS.borderStrong, true: COLORS.teal }}
            thumbColor={COLORS.white}
          />
        </View>

        <View style={styles.filterRow}>
          {(['all', 'registered', 'unregistered'] as CardFilter[]).map((f) => (
            <TouchableOpacity
              key={f}
              onPress={() => setCardFilter(f)}
              style={[styles.filterPill, cardFilter === f && styles.filterPillActive]}
            >
              <Text
                style={[styles.filterPillText, cardFilter === f && styles.filterPillTextActive]}
              >
                {f === 'all'
                  ? t.allCards
                  : f === 'registered'
                  ? t.registeredOnly
                  : t.unregisteredOnly}
              </Text>
            </TouchableOpacity>
          ))}
          <TouchableOpacity
            onPress={() => setTwoColumns((v) => !v)}
            style={styles.colToggleBtn}
          >
            <Text style={styles.colToggleText}>{twoColumns ? t.columns1 : t.columns2}</Text>
          </TouchableOpacity>
        </View>

        {actionMsg && (
          <View
            style={[
              styles.feedbackBanner,
              actionMsg.tone === 'success' ? styles.feedbackSuccess : styles.feedbackError,
            ]}
          >
            <Text
              style={
                actionMsg.tone === 'success' ? styles.feedbackSuccessText : styles.feedbackErrorText
              }
            >
              {actionMsg.text}
            </Text>
          </View>
        )}
      </View>

      {/* Cards Grid */}
      {loading && cards.length === 0 ? (
        <View style={styles.emptyCardsBox}>
          <ActivityIndicator size="large" color={COLORS.navy} />
          <Text style={styles.emptyCardsSub}>Loading live Bingo cards...</Text>
        </View>
      ) : filteredCards.length === 0 ? (
        <View style={styles.emptyCardsBox}>
          <Sparkles size={26} color={COLORS.violet} />
          <Text style={styles.emptyCardsTitle}>No Bingo Cards Yet</Text>
          <Text style={styles.emptyCardsSub}>
            Tap "Generate Card" above to get up to {maxAllowed} active cards for today's tournament.
          </Text>
        </View>
      ) : (
        <View style={twoColumns ? styles.cardsGridTwoCol : styles.cardsGridOneCol}>
          {filteredCards.map((card) => (
            <View
              key={card.id}
              style={twoColumns ? styles.cardHalfWidth : styles.cardFullWidth}
            >
              <BingoCardView
                card={card}
                calledSet={calledSet}
                compact={twoColumns && !isTablet}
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

      {/* Pattern Diagram Modal */}
      <PatternPreviewModal
        visible={showPatternModal}
        pattern={activeRule}
        ruleName={ruleName}
        onClose={() => setShowPatternModal(false)}
      />

      {/* Winner Card Inspection Modal */}
      <WinnerInspectModal winner={inspectWinner} onClose={() => setInspectWinner(null)} />

      {/* Saved / Archived Cards Restore Modal */}
      <Modal
        visible={savedModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setSavedModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Saved Card History</Text>
              <TouchableOpacity onPress={() => setSavedModalOpen(false)}>
                <X size={20} color={COLORS.textMuted} />
              </TouchableOpacity>
            </View>
            {loadingSaved ? (
              <ActivityIndicator style={{ padding: 24 }} color={COLORS.navy} />
            ) : savedCards.length === 0 ? (
              <Text style={styles.emptyWinners}>No archived cards available to restore.</Text>
            ) : (
              <ScrollView style={{ maxHeight: 320 }} contentContainerStyle={{ gap: 8 }}>
                {savedCards.map((sc) => (
                  <View key={sc.id} style={styles.savedRow}>
                    <View>
                      <Text style={styles.winnerName}>#{getDisplayCardNumber(sc.id)}</Text>
                      <Text style={styles.winnerMeta}>{sc.cardDateString}</Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => void handleRestoreSaved(sc.id)}
                      style={styles.restoreBtn}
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
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text
              style={[
                styles.modalTitle,
                {
                  color:
                    claimFeedback?.type === 'success' ? COLORS.success : COLORS.danger,
                },
              ]}
            >
              {claimFeedback?.title}
            </Text>
            <Text style={styles.feedbackModalBody}>{claimFeedback?.message}</Text>
            <TouchableOpacity onPress={dismissClaimFeedback} style={styles.genBtn}>
              <Text style={styles.genBtnText}>{t.close}</Text>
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
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={{ alignItems: 'center', gap: 10 }}>
              <Trophy size={42} color={COLORS.teal} />
              <Text style={styles.celebTitle}>BINGO WINNER!</Text>
              <Text style={styles.celebSub}>
                Card #{celebrationWinner ? getDisplayCardNumber(celebrationWinner.cardId) : ''} won{' '}
                {celebrationWinner?.prizeAmount.toFixed(2)} ETB ({celebrationWinner?.winningPattern})
              </Text>
            </View>
            <TouchableOpacity onPress={dismissCelebration} style={styles.genBtn}>
              <Text style={styles.genBtnText}>Awesome!</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  content: {
    padding: 12,
    gap: 12,
    paddingBottom: 28,
  },
  topStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  balanceChip: {
    backgroundColor: COLORS.navy,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  balanceLabel: {
    color: '#BFDBFE',
    fontSize: 11,
    fontWeight: '600',
  },
  balanceVal: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '900',
  },
  syncChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  syncChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textMuted,
  },
  liveCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    gap: 10,
  },
  liveHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  liveTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.teal,
  },
  liveCardLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.navy,
  },
  badgeCluster: {
    flexDirection: 'row',
    gap: 6,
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
  announcementText: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.text,
  },
  latestBallCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  latestBallLetter: {
    color: COLORS.white,
    fontSize: 11,
    fontWeight: '800',
    lineHeight: 13,
  },
  latestBallNum: {
    color: COLORS.white,
    fontSize: 20,
    fontWeight: '900',
    lineHeight: 22,
  },
  emptyBallCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBallText: {
    color: COLORS.textSubtle,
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
    borderRadius: RADII.sm,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
  },
  recentPillLetter: {
    fontSize: 11,
    fontWeight: '900',
  },
  recentPillNum: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.text,
  },
  boardCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  boardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  boardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  trophyBox: {
    width: 26,
    height: 26,
    borderRadius: 7,
    backgroundColor: COLORS.blueTint,
    borderWidth: 1,
    borderColor: COLORS.blueBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boardTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.text,
  },
  moreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADII.sm,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: COLORS.bg,
  },
  moreBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.navy,
  },
  boardBody: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    padding: 12,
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
    color: COLORS.textSubtle,
    fontWeight: '600',
  },
  metaStrong: {
    fontSize: 13,
    color: COLORS.text,
    fontWeight: '800',
  },
  patternIconBtn: {
    width: 28,
    height: 28,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  codeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.sm,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  codeText: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.navy,
  },
  statusGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  metricCell: {
    width: '48.5%',
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    padding: 10,
  },
  metricLabel: {
    fontSize: 11,
    color: COLORS.textSubtle,
    fontWeight: '600',
  },
  metricValue: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.navy,
    marginTop: 2,
  },
  masterBoardBox: {
    gap: 6,
    paddingTop: 4,
  },
  sectionMiniTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.text,
  },
  winnersBox: {
    gap: 6,
    paddingTop: 4,
  },
  emptyWinners: {
    fontSize: 12,
    color: COLORS.textSubtle,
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
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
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
    color: COLORS.text,
  },
  winnerMeta: {
    fontSize: 11,
    color: COLORS.textSubtle,
  },
  winnerPrize: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.success,
  },
  controlsCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    gap: 10,
  },
  controlsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  controlsTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.text,
  },
  undoRedoRow: {
    flexDirection: 'row',
    gap: 6,
  },
  smallIconBtn: {
    width: 34,
    height: 34,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabledOpacity: {
    opacity: 0.45,
  },
  genRow: {
    flexDirection: 'row',
    gap: 8,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADII.md,
  },
  stepBtn: {
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  stepBtnText: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.navy,
  },
  stepVal: {
    minWidth: 24,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.text,
  },
  genBtn: {
    flex: 1,
    backgroundColor: COLORS.navy,
    borderRadius: RADII.md,
    paddingVertical: 11,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  genBtnText: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '800',
  },
  regAllBtn: {
    backgroundColor: COLORS.tealDark,
    borderRadius: RADII.md,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  autoCompleteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.bg,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  autoCompleteTextWrap: {
    flex: 1,
    paddingRight: 8,
  },
  autoCompleteTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.text,
  },
  autoCompleteSub: {
    fontSize: 11,
    color: COLORS.textSubtle,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  filterPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surfaceAlt,
  },
  filterPillActive: {
    backgroundColor: COLORS.navy,
  },
  filterPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textMuted,
  },
  filterPillTextActive: {
    color: COLORS.white,
  },
  colToggleBtn: {
    marginLeft: 'auto',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  colToggleText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.navy,
  },
  feedbackBanner: {
    borderRadius: RADII.md,
    padding: 9,
    borderWidth: 1,
  },
  feedbackSuccess: {
    backgroundColor: COLORS.successTint,
    borderColor: COLORS.successBorder,
  },
  feedbackError: {
    backgroundColor: COLORS.dangerTint,
    borderColor: COLORS.dangerBorder,
  },
  feedbackSuccessText: {
    color: COLORS.success,
    fontSize: 12,
    fontWeight: '600',
  },
  feedbackErrorText: {
    color: COLORS.danger,
    fontSize: 12,
    fontWeight: '600',
  },
  emptyCardsBox: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.borderStrong,
    padding: 28,
    alignItems: 'center',
    gap: 8,
  },
  emptyCardsTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.text,
  },
  emptyCardsSub: {
    fontSize: 12,
    color: COLORS.textSubtle,
    textAlign: 'center',
  },
  cardsGridOneCol: {
    gap: 12,
  },
  cardsGridTwoCol: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  cardFullWidth: {
    width: '100%',
  },
  cardHalfWidth: {
    width: '48.8%',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    padding: 18,
    gap: 14,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.text,
  },
  savedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    padding: 10,
  },
  restoreBtn: {
    backgroundColor: COLORS.navy,
    borderRadius: RADII.sm,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  restoreBtnText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '700',
  },
  feedbackModalBody: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.textMuted,
  },
  celebTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: COLORS.navy,
  },
  celebSub: {
    fontSize: 13,
    textAlign: 'center',
    color: COLORS.textMuted,
    fontWeight: '600',
  },
});
