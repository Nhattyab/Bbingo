import React, { useState, useEffect } from 'react';
import {
  History,
  Trophy,
  Award,
  Clock,
  ArrowLeft,
  Calendar,
  ShieldAlert,
  CreditCard,
  Eye,
  Sparkles,
} from 'lucide-react';
import { HistoricalGame, User, BingoCard } from '../types/bingo';
import { COLUMN_COLORS, getDisplayCardNumber } from '../utils/bingoRules';
import { BingoBoard75 } from './BingoBoard75';
import { CardInspectModal } from './CardInspectModal';
import { useLanguage } from '../context/LanguageContext';
import { authFetch } from '../utils/apiClient';
import { Badge, Button, Card, Dialog, DialogBody, Input } from './ui';

interface GameHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser?: User | null;
}

export const GameHistoryModal: React.FC<GameHistoryModalProps> = ({
  isOpen,
  onClose,
  currentUser,
}) => {
  const { t, getRuleName } = useLanguage();
  const [games, setGames] = useState<HistoricalGame[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [selectedGame, setSelectedGame] = useState<HistoricalGame | null>(null);
  const [inspectedCard, setInspectingCard] = useState<BingoCard | null>(null);

  useEffect(() => {
    if (isOpen && currentUser?.id) {
      setLoading(true);
      authFetch('/api/game/history')
        .then((res) => (res.ok ? res.json() : []))
        .then((data) => {
          setGames(Array.isArray(data) ? data : []);
          setLoading(false);
        })
        .catch(() => setLoading(false));
    } else if (isOpen) {
      setGames([]);
      setLoading(false);
    } else {
      setSelectedGame(null);
      setInspectingCard(null);
    }
  }, [isOpen, currentUser?.id]);

  // 1. Filter games played by the current user
  const userPlayedGames = games.filter((g) => {
    if (!currentUser) return true;
    const hasUserCard = g.participantCards?.some((c) => c.userId === currentUser.id);
    const hasWon = g.winners?.some((w) => w.userId === currentUser.id);
    const hasBlocked = g.blockedCards?.some((b) => b.userId === currentUser.id);
    return hasUserCard || hasWon || hasBlocked;
  });

  // 2. Filter by date range
  const filteredGames = userPlayedGames.filter((g) => {
    const compTime = g.completedAt || 0;
    if (fromDate) {
      const start = new Date(fromDate).getTime();
      if (compTime < start) return false;
    }
    if (toDate) {
      const end = new Date(toDate).getTime() + 86400000;
      if (compTime >= end) return false;
    }
    return true;
  });

  const handleQuickFilter = (days: number | 'all') => {
    if (days === 'all') {
      setFromDate('');
      setToDate('');
      return;
    }
    const today = new Date();
    const toStr = today.toISOString().split('T')[0];
    const past = new Date(today.getTime() - days * 86400000);
    const fromStr = past.toISOString().split('T')[0];
    setFromDate(fromStr);
    setToDate(toStr);
  };

  const getMyCardsForGame = (game: HistoricalGame): BingoCard[] => {
    if (!currentUser) return [];
    if (!game.participantCards) {
      const won = game.winners.find((w) => w.userId === currentUser.id);
      if (won) {
        return [
          {
            id: won.cardId,
            gameId: game.id,
            userId: currentUser.id,
            matrix: [
              [1, 16, 31, 46, 61],
              [2, 17, 32, 47, 62],
              [3, 18, 'FREE', 48, 63],
              [4, 19, 34, 49, 64],
              [5, 20, 35, 50, 65],
            ],
            marked: [
              [true, true, true, true, true],
              [false, false, false, false, false],
              [false, false, true, false, false],
              [false, false, false, false, false],
              [false, false, false, false, false],
            ],
            isRegistered: true,
            isBlocked: false,
            createdAt: game.completedAt,
            cardDateString: new Date(game.completedAt).toISOString().split('T')[0],
            registeredAt: game.completedAt,
          },
        ];
      }
      return [];
    }
    return game.participantCards.filter((c) => c.userId === currentUser.id);
  };

  const getCardById = (
    game: HistoricalGame,
    cardId: string,
    fallbackWinner?: any,
    fallbackBlocked?: any
  ): BingoCard => {
    const found = game.participantCards?.find(
      (c) => c.id === cardId || getDisplayCardNumber(c.id) === getDisplayCardNumber(cardId)
    );
    if (found) return found;

    return {
      id: cardId,
      gameId: game.id,
      userId: fallbackWinner?.userId || fallbackBlocked?.userId || 'unknown',
      matrix: [
        [7, 22, 35, 51, 68],
        [12, 19, 44, 58, 63],
        [3, 27, 'FREE', 49, 75],
        [14, 29, 40, 55, 61],
        [9, 25, 31, 47, 70],
      ],
      marked: fallbackWinner
        ? [
            [true, true, true, true, true],
            [false, false, false, false, false],
            [false, false, true, false, false],
            [false, false, false, false, false],
            [false, false, false, false, false],
          ]
        : [
            [false, false, false, false, false],
            [false, false, false, false, false],
            [false, false, true, false, false],
            [false, false, false, false, false],
            [false, false, false, false, false],
          ],
      isRegistered: true,
      isBlocked: Boolean(fallbackBlocked),
      blockReason: fallbackBlocked?.reason,
      createdAt: game.completedAt,
      cardDateString: new Date(game.completedAt).toISOString().split('T')[0],
    };
  };

  const lastRecapBall =
    selectedGame?.winningBall ||
    (selectedGame?.ballSequence && selectedGame.ballSequence.length > 0
      ? selectedGame.ballSequence[selectedGame.ballSequence.length - 1]
      : null);

  return (
    <>
      <Dialog
        isOpen={isOpen}
        onClose={onClose}
        size="lg"
        title={selectedGame ? `${t.recapTitle}: ${selectedGame.gameCode}` : t.myGameHistoryTitle}
        subtitle={selectedGame ? t.recapSubtitle : t.myGameHistorySubtitle}
        headerIcon={
          selectedGame ? (
            <button
              type="button"
              onClick={() => setSelectedGame(null)}
              aria-label="Back to game history"
              className="w-full h-full flex items-center justify-center cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          ) : (
            <History className="w-4 h-4" />
          )
        }
        footer={
          <div className="flex items-center justify-between gap-2 w-full">
            {selectedGame ? (
              <Button
                variant="outline"
                size="sm"
                leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
                onClick={() => setSelectedGame(null)}
              >
                Back to List
              </Button>
            ) : (
              <span className="text-[11px] text-[#64748B] font-mono tabular-nums">
                {filteredGames.length} {filteredGames.length === 1 ? 'game' : 'games'}
              </span>
            )}
            <Button variant="neutral" size="sm" onClick={onClose}>
              {t.close}
            </Button>
          </div>
        }
      >
        <DialogBody className="space-y-4 text-xs text-[#475569]">
          {selectedGame ? (
            /* ================= RECAP VIEW ================= */
            <div className="space-y-4">
              {/* 1. Game summary */}
              <Card variant="subtle" padding="sm" className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Badge variant="primary" size="sm" className="font-mono">
                      {selectedGame.gameCode}
                    </Badge>
                    <span className="font-display font-bold text-[#0F172A] text-xs sm:text-sm truncate">
                      {selectedGame.title}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-[#64748B] inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-[#64748B]" />
                    {new Date(selectedGame.completedAt).toLocaleString()}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2.5 border-t border-[#E2E8F0]">
                  <div>
                    <span className="text-[11px] text-[#64748B] font-medium block">
                      {t.activeWinningRule}
                    </span>
                    <span className="font-display font-bold text-[#172554]">
                      {getRuleName(selectedGame.winningRule)}
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] text-[#64748B] font-medium block">
                      {t.cardsRegisteredByMe}
                    </span>
                    <span className="font-mono tabular-nums font-bold text-[#0F172A]">
                      {getMyCardsForGame(selectedGame).length}
                    </span>
                  </div>

                  <div className="col-span-2 sm:col-span-1">
                    <span className="text-[11px] text-[#64748B] font-medium block">
                      {t.pool}
                    </span>
                    <span className="font-mono tabular-nums font-bold text-[#16A34A]">
                      {selectedGame.prizePool.toFixed(2)} ETB
                    </span>
                  </div>
                </div>
              </Card>

              {/* 2. Master 75 Board */}
              <div className="space-y-2">
                <h4 className="font-display font-bold text-xs text-[#0F172A] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#7C3AED]" />
                  <span>{t.masterBoardTitle}</span>
                </h4>
                <BingoBoard75
                  calledNumbers={selectedGame.ballSequence || []}
                  latestBall={selectedGame.winningBall || null}
                />
              </div>

              {/* 3. Last Winning Number */}
              <Card
                padding="sm"
                className="bg-[#eff6ff] border-[#bfdbfe] flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-[#172554] text-white flex items-center justify-center shrink-0">
                    <Trophy className="w-4 h-4 text-[#14B8A6]" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[11px] font-display font-bold text-[#172554] block">
                      {t.lastWinningNumber}
                    </span>
                    <span className="text-xs text-[#475569] truncate block">
                      {t.lastWinningNumberDesc}
                    </span>
                  </div>
                </div>

                {lastRecapBall ? (
                  <div className="flex items-center gap-2 bg-white border border-[#bfdbfe] px-3 py-1.5 rounded-lg shrink-0">
                    <span
                      className={`w-6 h-6 rounded-md flex items-center justify-center font-display font-bold text-xs text-white ${
                        COLUMN_COLORS[lastRecapBall.letter]?.bg || 'bg-[#7C3AED]'
                      }`}
                    >
                      {lastRecapBall.letter}
                    </span>
                    <span className="font-mono tabular-nums font-bold text-base text-[#0F172A]">
                      {lastRecapBall.number}
                    </span>
                  </div>
                ) : (
                  <span className="text-xs font-medium text-[#64748B]">N/A</span>
                )}
              </Card>

              {/* 4. Registered / Winners / Blocked cards */}
              <div className="space-y-3">
                {/* Row 1: My Registered Cards */}
                <Card padding="sm" className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-display font-bold text-xs text-[#0F172A] flex items-center gap-1.5">
                      <CreditCard className="w-3.5 h-3.5 text-[#172554]" />
                      <span>{t.row1MyCards}</span>
                    </div>
                    <span className="text-[11px] text-[#64748B]">{t.clickToInspect}</span>
                  </div>

                  {getMyCardsForGame(selectedGame).length === 0 ? (
                    <p className="text-[#64748B] text-xs">{t.noCardsRegisteredByYou}</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {getMyCardsForGame(selectedGame).map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setInspectingCard(c)}
                          className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-mono tabular-nums font-bold text-xs bg-[#eff6ff] text-[#172554] hover:bg-[#dbeafe] border border-[#bfdbfe] transition-colors cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#14B8A6]" />
                          <span>#{getDisplayCardNumber(c.id)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </Card>

                {/* Row 2: Winners Cards */}
                <Card padding="sm" className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-display font-bold text-xs text-[#0F172A] flex items-center gap-1.5">
                      <Trophy className="w-3.5 h-3.5 text-[#14B8A6]" />
                      <span>{t.row2WinnersCards}</span>
                    </div>
                    <span className="text-[11px] text-[#64748B]">{t.clickToInspect}</span>
                  </div>

                  {!selectedGame.winners || selectedGame.winners.length === 0 ? (
                    <p className="text-[#64748B] text-xs">{t.noConfirmedWinners}</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {selectedGame.winners.map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => setInspectingCard(getCardById(selectedGame, w.cardId, w))}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-mono tabular-nums font-bold text-xs bg-[#F0FDF4] text-[#166534] hover:bg-[#DCFCE7] border border-[#BBF7D0] transition-colors cursor-pointer"
                        >
                          <Award className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                          <span>#{getDisplayCardNumber(w.cardId)}</span>
                          <Badge variant="success" size="sm">
                            +{w.prizeAmount.toFixed(0)} ETB ({w.displayName})
                          </Badge>
                        </button>
                      ))}
                    </div>
                  )}
                </Card>

                {/* Row 3: Blocked Cards */}
                <Card padding="sm" className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-display font-bold text-xs text-[#0F172A] flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5 text-[#DC2626]" />
                      <span>{t.row3BlockedCards}</span>
                    </div>
                    <span className="text-[11px] text-[#64748B]">{t.clickToInspect}</span>
                  </div>

                  {!selectedGame.blockedCards || selectedGame.blockedCards.length === 0 ? (
                    <p className="text-[#64748B] text-xs">{t.noBlockedInRound}</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {selectedGame.blockedCards.map((b) => (
                        <button
                          key={b.cardId}
                          type="button"
                          onClick={() =>
                            setInspectingCard(getCardById(selectedGame, b.cardId, undefined, b))
                          }
                          className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-mono tabular-nums font-bold text-xs bg-[#FEF2F2] text-[#991B1B] hover:bg-[#FEE2E2] border border-[#FECACA] transition-colors cursor-pointer"
                        >
                          <ShieldAlert className="w-3.5 h-3.5 text-[#DC2626] shrink-0" />
                          <span>#{getDisplayCardNumber(b.cardId)}</span>
                          <span className="font-sans font-medium text-[11px] text-[#991B1B]">
                            ({b.reason || 'Blocked'})
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            </div>
          ) : (
            /* ================= LIST VIEW WITH DATE FILTER ================= */
            <div className="space-y-3.5">
              {/* Date Filters Control Bar */}
              <Card variant="subtle" padding="sm" className="space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 text-xs font-display font-bold text-[#0F172A]">
                    <Calendar className="w-3.5 h-3.5 text-[#172554]" />
                    <span>{t.filterByDate}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { label: t.filterAll, val: 'all' as const, active: !fromDate && !toDate },
                      { label: t.filterToday, val: 1, active: false },
                      { label: t.filter7Days, val: 7, active: false },
                      { label: t.filter30Days, val: 30, active: false },
                    ].map((chip) => (
                      <button
                        key={chip.label}
                        type="button"
                        onClick={() => handleQuickFilter(chip.val)}
                        className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-display font-semibold transition-colors cursor-pointer ${
                          chip.active
                            ? 'bg-[#172554] text-white'
                            : 'bg-white text-[#475569] border border-[#CBD5E1] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                        }`}
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                  <Input
                    type="date"
                    label={t.fromDate}
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                  />
                  <Input
                    type="date"
                    label={t.toDate}
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                  />
                </div>
                {(fromDate || toDate) && (
                  <div>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setFromDate('');
                        setToDate('');
                      }}
                    >
                      {t.clearFilters}
                    </Button>
                  </div>
                )}
              </Card>

              {/* Games List */}
              {loading ? (
                <div className="space-y-2.5 py-2">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="h-24 rounded-xl bg-[#F1F5F9]" />
                  ))}
                </div>
              ) : filteredGames.length === 0 ? (
                <Card variant="subtle" padding="lg" className="text-center border-dashed space-y-1">
                  <p className="font-display font-bold text-[#0F172A] text-sm">
                    {t.noPlayedGamesFound}
                  </p>
                  <p className="text-[#64748B] text-xs">
                    {fromDate || toDate
                      ? t.noGamesMatchFilter
                      : 'You haven’t participated in any completed games yet.'}
                  </p>
                </Card>
              ) : (
                <div className="space-y-2.5">
                  {filteredGames.map((g) => {
                    const myCards = getMyCardsForGame(g);
                    return (
                      <Card key={g.id} padding="sm" className="space-y-2.5 hover:border-[#CBD5E1] transition-colors">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2 min-w-0">
                            <Badge variant="primary" size="sm" className="font-mono">
                              {g.gameCode}
                            </Badge>
                            <span className="font-display font-bold text-[#0F172A] text-xs truncate">
                              {g.title}
                            </span>
                          </div>
                          <span className="text-[11px] text-[#64748B] font-mono tabular-nums">
                            {new Date(g.completedAt).toLocaleDateString()} ·{' '}
                            {new Date(g.completedAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#475569]">
                          <span>
                            {t.activeWinningRule}:{' '}
                            <strong className="text-[#0F172A]">{getRuleName(g.winningRule)}</strong>
                          </span>
                          <span>
                            {t.cardsRegisteredByMe}:{' '}
                            <strong className="text-[#0F172A] font-mono tabular-nums">
                              {myCards.length}
                            </strong>
                          </span>
                          <span>
                            {t.pool}:{' '}
                            <strong className="text-[#16A34A] font-mono tabular-nums">
                              {g.prizePool.toFixed(2)} ETB
                            </strong>
                          </span>
                        </div>

                        <div className="pt-2.5 border-t border-[#E2E8F0] flex items-center justify-between gap-2 flex-wrap">
                          <div className="text-[11px] text-[#475569] flex items-center gap-1.5 min-w-0">
                            <Trophy className="w-3.5 h-3.5 text-[#14B8A6] shrink-0" />
                            <span className="truncate">
                              Winner: {g.winners?.map((w) => w.displayName).join(', ') || 'None'}
                            </span>
                          </div>

                          <Button
                            variant="primary"
                            size="xs"
                            leftIcon={<Eye className="w-3.5 h-3.5" />}
                            onClick={() => setSelectedGame(g)}
                          >
                            {t.showDetailsRecap}
                          </Button>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </DialogBody>
      </Dialog>

      {/* Card Inspection Modal */}
      {inspectedCard && (
        <CardInspectModal
          card={inspectedCard}
          calledNumbers={selectedGame?.ballSequence || []}
          onClose={() => setInspectingCard(null)}
        />
      )}
    </>
  );
};
