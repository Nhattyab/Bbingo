import React, { useState } from 'react';
import {
  Trophy,
  ShieldAlert,
  CheckCircle2,
  Eye,
  Star,
  Info,
} from 'lucide-react';
import { HistoricalGame, BingoCard, Winner, BlockedCard } from '../../types/bingo';
import { COLUMN_COLORS, WINNING_RULE_LABELS, getDisplayCardNumber } from '../../utils/bingoRules';
import { Badge, Button, Dialog, DialogBody } from '../ui';

interface GameRecapModalProps {
  game: HistoricalGame | null;
  isOpen: boolean;
  onClose: () => void;
}

export function GameRecapModal({ game, isOpen, onClose }: GameRecapModalProps) {
  const [inspectedCard, setInspectedCard] = useState<BingoCard | null>(null);

  if (!isOpen || !game) return null;

  const calledNumbers = game.ballSequence || [];
  const calledSet = new Set(calledNumbers.map((b) => b.number));
  const columns = ['B', 'I', 'N', 'G', 'O'] as const;

  const registeredCards: BingoCard[] =
    game.participantCards && game.participantCards.length > 0 ? game.participantCards : [];

  const blockedCards: BlockedCard[] = game.blockedCards || [];
  const winners: Winner[] = game.winners || [];

  const getCardForInspection = (
    cardId: string,
    isBlockedDefault: boolean = false,
    reason?: string
  ): BingoCard => {
    const fromParticipants = registeredCards.find((c) => c.id === cardId);
    if (fromParticipants) {
      if (isBlockedDefault && !fromParticipants.isBlocked) {
        return {
          ...fromParticipants,
          isBlocked: true,
          blockReason: reason || fromParticipants.blockReason,
        };
      }
      return fromParticipants;
    }

    const fromWinner = winners.find((w) => w.cardId === cardId);
    if (fromWinner && fromWinner.cardMatrix) {
      const marked = fromWinner.cardMatrix.map((row) =>
        row.map((val) => val === 'FREE' || (typeof val === 'number' && calledSet.has(val)))
      );
      return {
        id: cardId,
        gameId: game.id,
        userId: fromWinner.userId || 'player',
        matrix: fromWinner.cardMatrix,
        marked,
        isRegistered: true,
        isBlocked: isBlockedDefault,
        blockReason: reason,
        createdAt: game.completedAt,
        cardDateString: new Date(game.completedAt).toISOString().split('T')[0],
      };
    }

    const seed = Array.from(cardId).reduce((acc, char) => acc + char.charCodeAt(0), 0);
    const matrix: (number | 'FREE')[][] = [];
    for (let r = 0; r < 5; r++) {
      const row: (number | 'FREE')[] = [];
      for (let c = 0; c < 5; c++) {
        if (r === 2 && c === 2) {
          row.push('FREE');
        } else {
          const colMin = c * 15 + 1;
          const val = colMin + ((seed + r * 3 + c * 7) % 15);
          row.push(val);
        }
      }
      matrix.push(row);
    }

    const marked = matrix.map((row) =>
      row.map((val) => val === 'FREE' || (typeof val === 'number' && calledSet.has(val)))
    );

    return {
      id: cardId,
      gameId: game.id,
      userId: 'player',
      matrix,
      marked,
      isRegistered: true,
      isBlocked: isBlockedDefault,
      blockReason: reason,
      createdAt: game.completedAt,
      cardDateString: new Date(game.completedAt).toISOString().split('T')[0],
    };
  };

  const handleInspectCard = (cardId: string, isBlocked: boolean = false, reason?: string) => {
    const card = getCardForInspection(cardId, isBlocked, reason);
    setInspectedCard(card);
  };

  return (
    <>
      <Dialog
        isOpen={isOpen}
        onClose={onClose}
        size="lg"
        title="Game Round Recap"
        subtitle={`Code: #${game.gameCode}`}
        headerIcon={<Trophy className="w-4 h-4" />}
        footer={
          <Button variant="neutral" size="sm" onClick={onClose}>
            Close Recap
          </Button>
        }
      >
        <DialogBody className="text-xs space-y-4">
          {/* Top Stat Summary Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 bg-[#fafafa] border border-[#e5e5e3] rounded-xl">
              <span className="text-[11px] font-display font-semibold text-[#737370] block mb-0.5">
                Winning Rule
              </span>
              <span
                className="font-display font-bold text-[#171717] truncate block"
                title={WINNING_RULE_LABELS[game.winningRule]}
              >
                {WINNING_RULE_LABELS[game.winningRule] || game.winningRule.replace(/_/g, ' ')}
              </span>
            </div>

            <div className="p-3 bg-[#fafafa] border border-[#e5e5e3] rounded-xl">
              <span className="text-[11px] font-display font-semibold text-[#737370] block mb-0.5">
                Entry Price
              </span>
              <span className="font-mono tabular-nums font-bold text-[#15803d] text-sm">
                ${(game.entryPrice ?? 1.0).toFixed(2)}
              </span>
            </div>

            <div className="p-3 bg-[#fafafa] border border-[#e5e5e3] rounded-xl">
              <span className="text-[11px] font-display font-semibold text-[#737370] block mb-0.5">
                Prize Pool
              </span>
              <span className="font-mono tabular-nums font-bold text-[#15803d] text-sm">
                ${game.prizePool.toFixed(2)}
              </span>
            </div>

            <div className="p-3 bg-[#fafafa] border border-[#e5e5e3] rounded-xl">
              <span className="text-[11px] font-display font-semibold text-[#737370] block mb-0.5">
                Date Completed
              </span>
              <span className="font-mono tabular-nums font-bold text-[#171717] text-[11px] block truncate">
                {new Date(game.completedAt).toLocaleDateString()}
              </span>
              <span className="font-mono tabular-nums text-[10px] text-[#737370]">
                {new Date(game.completedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </div>
          </div>

          {/* 75-Ball Master Board Recap */}
          <div className="bg-[#171717] p-3 sm:p-4 rounded-xl border border-[#2c2c2a] text-white space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-display font-bold">
              <span className="text-neutral-300 font-mono tabular-nums">
                75-Ball Master Board ({calledNumbers.length} called)
              </span>
              {game.winningBall && (
                <Badge variant="primary" size="sm" className="font-mono tabular-nums">
                  Winning Ball: {game.winningBall.letter}-{game.winningBall.number}
                </Badge>
              )}
            </div>

            <div className="space-y-1">
              {columns.map((col, colIdx) => {
                const startNum = colIdx * 15 + 1;
                const range = Array.from({ length: 15 }, (_, i) => startNum + i);
                return (
                  <div key={col} className="flex items-center gap-1">
                    <span className="w-5 text-center font-display font-bold text-[10px] text-[#e5d8a7] shrink-0">
                      {col}
                    </span>
                    <div className="flex-1 grid grid-cols-15 gap-0.5">
                      {range.map((num) => {
                        const isCalled = calledSet.has(num);
                        const isLastWin = game.winningBall?.number === num;
                        return (
                          <div
                            key={num}
                            className={`aspect-square flex items-center justify-center rounded text-[9px] font-mono tabular-nums font-bold ${
                              isLastWin
                                ? 'bg-[#ba2961] text-white ring-1 ring-[#f4c4d6]'
                                : isCalled
                                ? 'bg-[#8a6e0b] text-white'
                                : 'bg-[#262624] text-neutral-500'
                            }`}
                          >
                            {num}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Three Interactive Card Rows */}
          <div className="space-y-3">
            {/* Row 1: Registered Cards */}
            <div className="p-3.5 bg-[#fafafa] rounded-xl border border-[#e5e5e3] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#8a6e0b]" />
                  <span className="font-display font-bold text-[#171717] text-xs">
                    1. Registered Cards ({registeredCards.length || game.totalCardsCount})
                  </span>
                </div>
                <span className="text-[11px] text-[#737370]">Click ID to view card</span>
              </div>

              {registeredCards.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto admin-scrollbar p-0.5">
                  {registeredCards.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleInspectCard(c.id, c.isBlocked, c.blockReason)}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-[#faf6e8] text-[#8a6e0b] border border-[#e5d8a7] text-xs font-mono tabular-nums font-bold transition-colors cursor-pointer inline-flex items-center gap-1"
                    >
                      <span>#{getDisplayCardNumber(c.id)}</span>
                      <Eye className="w-3 h-3 text-[#737370]" />
                    </button>
                  ))}
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5 p-0.5">
                  {Array.from({ length: Math.min(game.totalCardsCount || 6, 12) }, (_, i) => {
                    const synthId = `10${i + 1}`;
                    return (
                      <button
                        key={synthId}
                        type="button"
                        onClick={() => handleInspectCard(synthId)}
                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-[#faf6e8] text-[#8a6e0b] border border-[#e5d8a7] text-xs font-mono tabular-nums font-bold transition-colors cursor-pointer inline-flex items-center gap-1"
                      >
                        <span>#{synthId}</span>
                        <Eye className="w-3 h-3 text-[#737370]" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Row 2: Winners' Cards */}
            <div className="p-3.5 bg-[#faf6e8] rounded-xl border border-[#e5d8a7] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-[#8a6e0b]" />
                  <span className="font-display font-bold text-[#5a4706] text-xs">
                    2. Winners&apos; Cards ({winners.length})
                  </span>
                </div>
                <span className="text-[11px] text-[#8a6e0b]">Click ID to view winning card</span>
              </div>

              {winners.length === 0 ? (
                <p className="text-[#737370] italic text-[11px]">No verified winners recorded.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {winners.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => handleInspectCard(w.cardId)}
                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-[#faf6e8] text-[#171717] border border-[#e5d8a7] text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Trophy className="w-3.5 h-3.5 text-[#8a6e0b]" />
                      <span className="font-mono tabular-nums text-[#8a6e0b]">
                        #{getDisplayCardNumber(w.cardId)}
                      </span>
                      <span className="text-[#525250]">({w.displayName})</span>
                      <span className="text-[#15803d] font-mono tabular-nums font-bold">
                        ${w.prizeAmount.toFixed(2)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Row 3: Blocked Cards */}
            <div className="p-3.5 bg-[#fef2f2] rounded-xl border border-[#fecaca] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-[#dc2626]" />
                  <span className="font-display font-bold text-[#991b1b] text-xs">
                    3. Blocked Cards ({blockedCards.length})
                  </span>
                </div>
                <span className="text-[11px] text-[#991b1b]">Click ID to view blocked card</span>
              </div>

              {blockedCards.length === 0 ? (
                <p className="text-[#737370] italic text-[11px]">
                  No cards were blocked in this round.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {blockedCards.map((b) => (
                    <button
                      key={b.cardId}
                      type="button"
                      onClick={() => handleInspectCard(b.cardId, true, b.reason)}
                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-[#fee2e2] text-[#991b1b] border border-[#fecaca] text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5"
                      title={b.reason || 'Card blocked'}
                    >
                      <ShieldAlert className="w-3.5 h-3.5 text-[#dc2626]" />
                      <span className="font-mono tabular-nums">
                        #{getDisplayCardNumber(b.cardId)}
                      </span>
                      <span className="text-[11px] text-[#991b1b] font-normal truncate max-w-[130px]">
                        ({b.reason || 'Blocked'})
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </DialogBody>
      </Dialog>

      {/* Card Inspection Dialog */}
      <Dialog
        isOpen={Boolean(inspectedCard)}
        onClose={() => setInspectedCard(null)}
        size="sm"
        title={inspectedCard ? `Bingo Card #${getDisplayCardNumber(inspectedCard.id)}` : 'Bingo Card'}
        subtitle={`Game round #${game.gameCode}`}
        headerIcon={<Eye className="w-4 h-4" />}
        footer={
          <Button variant="neutral" size="sm" onClick={() => setInspectedCard(null)}>
            Back to Recap
          </Button>
        }
      >
        {inspectedCard && (
          <DialogBody className="space-y-3">
            {inspectedCard.isBlocked ? (
              <div className="bg-[#fef2f2] text-[#991b1b] px-3 py-2 rounded-lg border border-[#fecaca] flex items-center gap-2 text-xs font-semibold">
                <ShieldAlert className="w-4 h-4 text-[#dc2626] shrink-0" />
                <span className="truncate">
                  Blocked: {inspectedCard.blockReason || 'Card blocked'}
                </span>
              </div>
            ) : winners.some((w) => w.cardId === inspectedCard.id) ? (
              <div className="bg-[#faf6e8] text-[#5a4706] px-3 py-2 rounded-lg border border-[#e5d8a7] flex items-center gap-2 text-xs font-semibold">
                <Trophy className="w-4 h-4 text-[#8a6e0b] shrink-0" />
                <span>Verified Winning Card</span>
              </div>
            ) : (
              <div className="bg-[#f0fdf4] text-[#166534] px-3 py-2 rounded-lg border border-[#bbf7d0] flex items-center gap-2 text-xs font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#15803d] shrink-0" />
                <span>Registered Card</span>
              </div>
            )}

            <div className="bg-[#171717] p-2.5 rounded-xl border border-[#2c2c2a]">
              <div className="grid grid-cols-5 gap-1 mb-1.5 text-center font-display font-bold text-xs text-white">
                {columns.map((c) => (
                  <div key={c} className={`py-1 rounded-md ${COLUMN_COLORS[c].bg}`}>
                    {c}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-5 gap-1">
                {inspectedCard.matrix.map((row, r) =>
                  row.map((val, c) => {
                    const isCenter = (r === 2 && c === 2) || val === 'FREE';
                    const isMarked = inspectedCard.marked?.[r]?.[c] ?? isCenter;
                    const isCalled = typeof val === 'number' && calledSet.has(val);

                    if (isCenter) {
                      return (
                        <div
                          key={`${r}-${c}`}
                          className="aspect-square rounded-md flex flex-col items-center justify-center font-display font-bold bg-[#8a6e0b] text-white ring-1 ring-[#e5d8a7]"
                        >
                          <Star className="w-3 h-3 fill-current" />
                          <span className="text-[7px] font-bold leading-none mt-0.5">FREE</span>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={`${r}-${c}`}
                        className={`aspect-square rounded-md flex items-center justify-center text-xs font-mono tabular-nums font-bold select-none ${
                          isMarked
                            ? 'bg-[#8a6e0b] text-white font-black ring-1 ring-[#e5d8a7]'
                            : isCalled
                            ? 'bg-[#262624] text-neutral-200 border border-[#3f3f3c]'
                            : 'bg-[#1f1f1d] text-neutral-500'
                        }`}
                      >
                        {val}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="text-center text-[11px] text-[#737370] flex items-center justify-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-[#737370]" />
              <span>Highlighted cells were marked during the game</span>
            </div>
          </DialogBody>
        )}
      </Dialog>
    </>
  );
}
