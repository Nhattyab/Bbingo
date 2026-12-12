import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Award, Calendar, ChevronDown, ChevronUp } from 'lucide-react-native';
import type { BingoCard, HistoricalGame, Winner } from '../shared/types/bingo';
import { getDisplayCardNumber } from '../shared/utils/bingoRules';
import { useAuth } from '../context/AuthContext';
import { useGame } from '../context/GameContext';
import { useLanguage } from '../context/LanguageContext';
import { authFetch, parseApiJson } from '../services/apiClient';
import { getThemePalette, RADII, SHADOWS } from '../theme/tokens';
import { Badge } from '../components/Badge';
import { WinnerInspectModal } from '../components/PatternPreviewModal';
import { SubScreenHeader } from '../components/SubScreenHeader';

type DateRangeFilter = 'all' | 'today' | '7d' | '30d';

export const HistoryScreen: React.FC = () => {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { preferences } = useGame();
  const { t, getRuleName } = useLanguage();

  const themeMode = preferences.themeMode;
  const palette = getThemePalette(themeMode);

  const [games, setGames] = useState<HistoricalGame[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [range, setRange] = useState<DateRangeFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [inspectWinner, setInspectWinner] = useState<Winner | null>(null);

  const loadHistory = useCallback(async () => {
    if (!user?.id) return;
    try {
      const res = await authFetch('/api/game/history');
      if (res.ok) {
        const list = await parseApiJson<HistoricalGame[]>(res);
        setGames(Array.isArray(list) ? list : []);
      }
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadHistory();
    setRefreshing(false);
  };

  const filteredGames = useMemo(() => {
    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    return games.filter((g) => {
      if (range === 'today') return g.completedAt >= startOfToday.getTime();
      if (range === '7d') return g.completedAt >= now - 7 * 86400_000;
      if (range === '30d') return g.completedAt >= now - 30 * 86400_000;
      return true;
    });
  }, [games, range]);

  return (
    <View style={[styles.root, { backgroundColor: palette.bg }]}>
      <SubScreenHeader
        title={t.gameHistory}
        subtitle={t.myGameHistorySubtitle}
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
        <View style={styles.filterRow}>
          {(
            [
              ['all', t.filterAll],
              ['today', t.filterToday],
              ['7d', t.filter7Days],
              ['30d', t.filter30Days],
            ] as [DateRangeFilter, string][]
          ).map(([key, label]) => {
            const active = range === key;
            return (
              <TouchableOpacity
                key={key}
                onPress={() => setRange(key)}
                style={[
                  styles.filterPill,
                  {
                    backgroundColor: active ? palette.royal : palette.surface,
                    borderColor: active ? palette.royal : palette.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.filterText,
                    { color: active ? '#FFFFFF' : palette.textMuted },
                  ]}
                >
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {loading ? (
          <ActivityIndicator style={{ padding: 28 }} color={palette.royal} />
        ) : filteredGames.length === 0 ? (
          <View
            style={[
              styles.emptyCard,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Calendar size={26} color={palette.textSubtle} />
            <Text style={[styles.emptyTitle, { color: palette.text }]}>
              {t.noPlayedGamesFound}
            </Text>
            <Text style={[styles.emptySub, { color: palette.textSubtle }]}>
              {t.myGameHistorySubtitle}
            </Text>
          </View>
        ) : (
          filteredGames.map((g) => {
            const isOpen = expandedId === g.id;
            const myWin = g.winners?.find((w: Winner) => w.userId === user?.id);
            const lastBall =
              g.winningBall ||
              (g.ballSequence?.length > 0 ? g.ballSequence[g.ballSequence.length - 1] : null);

            return (
              <View
                key={g.id}
                style={[
                  styles.card,
                  SHADOWS.card,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <TouchableOpacity
                  onPress={() => setExpandedId(isOpen ? null : g.id)}
                  style={styles.headerRow}
                >
                  <View style={{ flex: 1, gap: 4 }}>
                    <View style={styles.titleRow}>
                      <Text style={[styles.gameCode, { color: palette.royal }]}>#{g.gameCode}</Text>
                      <Badge
                        label={getRuleName(g.winningRule)}
                        tone="secondary"
                        themeMode={themeMode}
                      />
                      {myWin && (
                        <Badge
                          label={`Won +${myWin.prizeAmount.toFixed(0)} ETB`}
                          tone="success"
                          themeMode={themeMode}
                        />
                      )}
                    </View>
                    <Text style={[styles.meta, { color: palette.textSubtle }]}>
                      {new Date(g.completedAt).toLocaleString()} · Pool {(g.prizePool ?? 0).toFixed(2)}{' '}
                      ETB
                    </Text>
                  </View>
                  {isOpen ? (
                    <ChevronUp size={18} color={palette.textMuted} />
                  ) : (
                    <ChevronDown size={18} color={palette.textMuted} />
                  )}
                </TouchableOpacity>

                {isOpen && (
                  <View
                    style={[
                      styles.recapBody,
                      { backgroundColor: palette.surfaceAlt, borderTopColor: palette.border },
                    ]}
                  >
                    <View style={styles.recapStats}>
                      <View
                        style={[
                          styles.statBox,
                          { backgroundColor: palette.surface, borderColor: palette.border },
                        ]}
                      >
                        <Text style={[styles.statLabel, { color: palette.textSubtle }]}>
                          Called Balls
                        </Text>
                        <Text style={[styles.statVal, { color: palette.text }]}>
                          {g.ballsCalledCount} / 75
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.statBox,
                          { backgroundColor: palette.surface, borderColor: palette.border },
                        ]}
                      >
                        <Text style={[styles.statLabel, { color: palette.textSubtle }]}>
                          {t.lastWinningNumber}
                        </Text>
                        <Text style={[styles.statVal, { color: palette.text }]}>
                          {lastBall ? `${lastBall.letter}-${lastBall.number}` : '—'}
                        </Text>
                      </View>
                    </View>

                    <Text style={[styles.subTitle, { color: palette.text }]}>
                      {t.cardsRegisteredByMe} ({g.participantCards?.length || 0})
                    </Text>
                    {!g.participantCards || g.participantCards.length === 0 ? (
                      <Text style={[styles.meta, { color: palette.textSubtle }]}>
                        {t.noCardsRegisteredByYou}
                      </Text>
                    ) : (
                      <View style={styles.chipsRow}>
                        {g.participantCards.map((c: BingoCard) => (
                          <View
                            key={c.id}
                            style={[
                              styles.cardChip,
                              {
                                backgroundColor: palette.surface,
                                borderColor: palette.borderStrong,
                              },
                            ]}
                          >
                            <Text style={[styles.cardChipText, { color: palette.royal }]}>
                              #{getDisplayCardNumber(c.id)}
                            </Text>
                          </View>
                        ))}
                      </View>
                    )}

                    <Text style={[styles.subTitle, { color: palette.text }]}>
                      {t.gameWinners} ({g.winners?.length || 0})
                    </Text>
                    {!g.winners || g.winners.length === 0 ? (
                      <Text style={[styles.meta, { color: palette.textSubtle }]}>
                        {t.noConfirmedWinners}
                      </Text>
                    ) : (
                      g.winners.map((w: Winner) => (
                        <TouchableOpacity
                          key={w.id}
                          onPress={() => setInspectWinner(w)}
                          style={[
                            styles.winnerItem,
                            { backgroundColor: palette.surface, borderColor: palette.border },
                          ]}
                        >
                          <View style={styles.winnerLeft}>
                            <Award size={15} color={palette.tealDark} />
                            <Text style={[styles.winnerText, { color: palette.text }]}>
                              {w.displayName} · #{getDisplayCardNumber(w.cardId)}
                            </Text>
                          </View>
                          <Text style={[styles.prizeText, { color: palette.success }]}>
                            +{w.prizeAmount.toFixed(2)} ETB
                          </Text>
                        </TouchableOpacity>
                      ))
                    )}
                  </View>
                )}
              </View>
            );
          })
        )}

        <WinnerInspectModal
          winner={inspectWinner}
          themeMode={themeMode}
          onClose={() => setInspectWinner(null)}
        />
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  flexOne: { flex: 1 },
  content: { padding: 12, gap: 10 },
  filterRow: { flexDirection: 'row', gap: 6 },
  filterPill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: RADII.full,
    borderWidth: 1,
    alignItems: 'center',
  },
  filterText: { fontSize: 11.5, fontWeight: '800' },
  emptyCard: {
    borderRadius: RADII.xl,
    borderWidth: 1,
    padding: 28,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: { fontSize: 15, fontWeight: '800' },
  emptySub: { fontSize: 12, textAlign: 'center' },
  card: {
    borderRadius: RADII.xl,
    borderWidth: 1,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 13,
    gap: 10,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  gameCode: { fontSize: 14.5, fontWeight: '900' },
  meta: { fontSize: 11.5 },
  recapBody: {
    borderTopWidth: 1,
    padding: 12,
    gap: 8,
  },
  recapStats: { flexDirection: 'row', gap: 8 },
  statBox: {
    flex: 1,
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: 10,
  },
  statLabel: { fontSize: 11 },
  statVal: { fontSize: 14, fontWeight: '800', marginTop: 2, fontVariant: ['tabular-nums'] },
  subTitle: { fontSize: 12.5, fontWeight: '800', marginTop: 4 },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  cardChip: {
    borderWidth: 1,
    borderRadius: RADII.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  cardChipText: { fontSize: 12, fontWeight: '800' },
  winnerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: 10,
  },
  winnerLeft: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  winnerText: { fontSize: 12.5, fontWeight: '700' },
  prizeText: { fontSize: 12.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
});
