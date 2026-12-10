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
import { Award, Calendar, ChevronDown, ChevronUp, Trophy } from 'lucide-react-native';
import type { BingoCard, HistoricalGame, Winner } from '../shared/types/bingo';
import { getDisplayCardNumber } from '../shared/utils/bingoRules';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { authFetch, parseApiJson } from '../services/apiClient';
import { COLORS, RADII } from '../theme/tokens';
import { Badge } from '../components/Badge';
import { WinnerInspectModal } from '../components/PatternPreviewModal';

type DateRangeFilter = 'all' | 'today' | '7d' | '30d';

export const HistoryScreen: React.FC = () => {
  const { user } = useAuth();
  const { t, getRuleName } = useLanguage();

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
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.navy} />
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
        ).map(([key, label]) => (
          <TouchableOpacity
            key={key}
            onPress={() => setRange(key)}
            style={[styles.filterPill, range === key && styles.filterPillActive]}
          >
            <Text style={[styles.filterText, range === key && styles.filterTextActive]}>
              {label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <ActivityIndicator style={{ padding: 28 }} color={COLORS.navy} />
      ) : filteredGames.length === 0 ? (
        <View style={styles.emptyCard}>
          <Calendar size={26} color={COLORS.textSubtle} />
          <Text style={styles.emptyTitle}>{t.noPlayedGamesFound}</Text>
          <Text style={styles.emptySub}>{t.myGameHistorySubtitle}</Text>
        </View>
      ) : (
        filteredGames.map((g) => {
          const isOpen = expandedId === g.id;
          const myWin = g.winners?.find((w: Winner) => w.userId === user?.id);
          const lastBall =
            g.winningBall ||
            (g.ballSequence?.length > 0 ? g.ballSequence[g.ballSequence.length - 1] : null);

          return (
            <View key={g.id} style={styles.card}>
              <TouchableOpacity
                onPress={() => setExpandedId(isOpen ? null : g.id)}
                style={styles.headerRow}
              >
                <View style={{ flex: 1, gap: 3 }}>
                  <View style={styles.titleRow}>
                    <Text style={styles.gameCode}>#{g.gameCode}</Text>
                    <Badge label={getRuleName(g.winningRule)} tone="primary" />
                    {myWin && (
                      <Badge label={`Won +${myWin.prizeAmount.toFixed(0)} ETB`} tone="success" />
                    )}
                  </View>
                  <Text style={styles.meta}>
                    {new Date(g.completedAt).toLocaleString()} · Pool {(g.prizePool ?? 0).toFixed(2)} ETB
                  </Text>
                </View>
                {isOpen ? (
                  <ChevronUp size={18} color={COLORS.textMuted} />
                ) : (
                  <ChevronDown size={18} color={COLORS.textMuted} />
                )}
              </TouchableOpacity>

              {isOpen && (
                <View style={styles.recapBody}>
                  <View style={styles.recapStats}>
                    <View style={styles.statBox}>
                      <Text style={styles.statLabel}>Called Balls</Text>
                      <Text style={styles.statVal}>{g.ballsCalledCount} / 75</Text>
                    </View>
                    <View style={styles.statBox}>
                      <Text style={styles.statLabel}>{t.lastWinningNumber}</Text>
                      <Text style={styles.statVal}>
                        {lastBall ? `${lastBall.letter}-${lastBall.number}` : '—'}
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.subTitle}>
                    {t.cardsRegisteredByMe} ({g.participantCards?.length || 0})
                  </Text>
                  {!g.participantCards || g.participantCards.length === 0 ? (
                    <Text style={styles.meta}>{t.noCardsRegisteredByYou}</Text>
                  ) : (
                    <View style={styles.chipsRow}>
                      {g.participantCards.map((c: BingoCard) => (
                        <View key={c.id} style={styles.cardChip}>
                          <Text style={styles.cardChipText}>
                            #{getDisplayCardNumber(c.id)}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}

                  <Text style={styles.subTitle}>
                    {t.gameWinners} ({g.winners?.length || 0})
                  </Text>
                  {!g.winners || g.winners.length === 0 ? (
                    <Text style={styles.meta}>{t.noConfirmedWinners}</Text>
                  ) : (
                    g.winners.map((w: Winner) => (
                      <TouchableOpacity
                        key={w.id}
                        onPress={() => setInspectWinner(w)}
                        style={styles.winnerItem}
                      >
                        <View style={styles.winnerLeft}>
                          <Award size={15} color={COLORS.tealDark} />
                          <Text style={styles.winnerText}>
                            {w.displayName} · #{getDisplayCardNumber(w.cardId)}
                          </Text>
                        </View>
                        <Text style={styles.prizeText}>+{w.prizeAmount.toFixed(2)} ETB</Text>
                      </TouchableOpacity>
                    ))
                  )}
                </View>
              )}
            </View>
          );
        })
      )}

      <WinnerInspectModal winner={inspectWinner} onClose={() => setInspectWinner(null)} />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 12, gap: 10, paddingBottom: 28 },
  filterRow: { flexDirection: 'row', gap: 6 },
  filterPill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  filterPillActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  filterText: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted },
  filterTextActive: { color: COLORS.white },
  emptyCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 28,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  emptySub: { fontSize: 12, color: COLORS.textSubtle, textAlign: 'center' },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    gap: 10,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  gameCode: { fontSize: 14, fontWeight: '900', color: COLORS.navy },
  meta: { fontSize: 11, color: COLORS.textSubtle },
  recapBody: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    padding: 12,
    gap: 8,
    backgroundColor: COLORS.bg,
  },
  recapStats: { flexDirection: 'row', gap: 8 },
  statBox: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    padding: 10,
  },
  statLabel: { fontSize: 11, color: COLORS.textSubtle },
  statVal: { fontSize: 14, fontWeight: '800', color: COLORS.navy, marginTop: 2 },
  subTitle: { fontSize: 12, fontWeight: '800', color: COLORS.text, marginTop: 4 },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  cardChip: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADII.sm,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  cardChipText: { fontSize: 12, fontWeight: '700', color: COLORS.navy },
  winnerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    padding: 10,
  },
  winnerLeft: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  winnerText: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  prizeText: { fontSize: 12, fontWeight: '800', color: COLORS.success },
});
