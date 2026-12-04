import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Trophy,
  Ticket,
  Clock,
  Sparkles,
  Copy,
  Check,
  Lock,
  Users,
  ShieldAlert,
  Award,
  Eye,
  HelpCircle,
  Ban,
} from 'lucide-react';
import { BingoBall, GameSession, Winner, BlockedCard, WinningPattern } from '../types/bingo';
import { getDisplayCardNumber } from '../utils/bingoRules';
import { BingoBoard75 } from './BingoBoard75';
import { useLanguage } from '../context/LanguageContext';
import { Badge, Button, Card, Dialog, DialogBody } from './ui';
import type { BadgeRole } from '../design-system/tokens';

interface CollapsibleGameInfoProps {
  game: GameSession | null;
  calledNumbers: BingoBall[];
  latestBall: BingoBall | null;
  countdownSeconds?: number;
  completionSeconds?: number;
  onNumberClick?: (number: number) => void;
  isHost?: boolean;
  onSelectWinnerCard: (winner: Winner) => void;
  onSelectBlockedCardId: (cardId: string) => void;
}

export const CollapsibleGameInfo: React.FC<CollapsibleGameInfoProps> = React.memo(({
  game,
  calledNumbers,
  latestBall,
  countdownSeconds,
  completionSeconds,
  onNumberClick,
  isHost,
  onSelectWinnerCard,
  onSelectBlockedCardId,
}) => {
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [showPatternHintModal, setShowPatternHintModal] = useState<boolean>(false);
  const [showBlockedModal, setShowBlockedModal] = useState<boolean>(false);

  const { t, language, getRuleName, getStatusLabel } = useLanguage();

  if (!game) {
    return (
      <Card padding="sm" className="space-y-3">
        <div className="h-4 bg-[#E2E8F0] rounded w-1/3" />
        <div className="h-3 bg-[#F1F5F9] rounded w-1/2" />
      </Card>
    );
  }

  const getStatusBadge = (status: string): { label: string; variant: BadgeRole } => {
    switch (status) {
      case 'next_game':
      case 'setup':
        return { label: t.nextGame, variant: 'neutral' };
      case 'registration_open':
        return { label: getStatusLabel('registration_open'), variant: 'accent' };
      case 'registration_closed':
        return { label: getStatusLabel('registration_closed'), variant: 'warning' };
      case 'starting_countdown':
      case 'pre_game_countdown':
        return {
          label: countdownSeconds && countdownSeconds > 0 ? `${t.startsIn} ${countdownSeconds}s` : t.startingSoon,
          variant: 'warning',
        };
      case 'running':
      case 'in_progress':
        return { label: getStatusLabel('running'), variant: 'success' };
      case 'paused':
        return { label: getStatusLabel('paused'), variant: 'warning' };
      case 'stopped':
      case 'cancelled':
        return { label: getStatusLabel(status), variant: 'danger' };
      case 'claim_review':
      case 'checking_winners':
        return { label: getStatusLabel('checking_winners'), variant: 'secondary' };
      case 'game_completed':
      case 'winner_confirmed':
      case 'completed':
        return { label: getStatusLabel('game_completed'), variant: 'primary' };
      default:
        return { label: getStatusLabel(status), variant: 'neutral' };
    }
  };

  const statusInfo = getStatusBadge(game.status);
  const activeRule = game.activeWinningRule || 'not_set';
  const ruleName = getRuleName(activeRule);

  const handleCopyCode = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(game.gameCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const blockedList: BlockedCard[] = game.blockedCards || [];
  const winnersList: Winner[] = game.winners || [];

  return (
    <>
      <Card padding="none" className="overflow-hidden border-[#E2E8F0]">
        {/* Compact Top Header Row: Title (left) & Small More/Less Toggle (top-right corner) */}
        <div className="px-3.5 py-2.5 sm:px-4 flex items-center justify-between gap-2 bg-white">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-6 h-6 rounded-md bg-[#eff6ff] border border-[#bfdbfe] text-[#172554] flex items-center justify-center shrink-0">
              <Trophy className="w-3.5 h-3.5" />
            </div>
            <h2 className="font-display font-bold text-xs sm:text-sm text-[#0F172A] tracking-tight truncate">
              {language === 'am' ? 'የሻምፒዮንሺፕ ቦርድ' : 'Championship Board'}
            </h2>
          </div>

          <Button
            variant="outline"
            size="xs"
            onClick={() => setIsExpanded(!isExpanded)}
            aria-expanded={isExpanded}
            rightIcon={
              isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />
            }
            className="!min-h-[26px] px-2 py-0.5 text-[11px] gap-1 shrink-0"
          >
            {isExpanded
              ? language === 'am'
                ? 'አሳንስ'
                : 'Less'
              : language === 'am'
              ? 'ተጨማሪ'
              : 'More'}
          </Button>
        </div>

        {/* Collapsible Championship Board Content: Rule/Status, Code/Registration, Pattern, Metrics, 75-Board & Winners */}
        {isExpanded && (
          <>
            <div className="border-t border-[#E2E8F0] px-3.5 py-3 sm:px-4 space-y-2.5 bg-white">
              {/* Row 1: Game Rule (left) & Pattern Button (right) */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                  <span className="text-[11px] font-display font-medium text-[#64748B]">
                    {language === 'am' ? 'የጨዋታ ደንብ:' : 'Game Rule:'}
                  </span>
                  <span className="font-display font-bold text-xs sm:text-sm text-[#0F172A] tracking-tight truncate">
                    {ruleName}
                  </span>
                  {game.isRuleLocked && (
                    <span
                      className="inline-flex items-center text-[#64748B]"
                      title={language === 'am' ? 'ደንቡ ተቆልፏል' : 'Winning pattern locked'}
                    >
                      <Lock className="w-3 h-3" />
                    </span>
                  )}
                </div>

                <Button
                  variant="neutral"
                  size="xs"
                  onClick={() => setShowPatternHintModal(true)}
                  leftIcon={<HelpCircle className="w-3.5 h-3.5 text-[#7C3AED]" />}
                  aria-label={language === 'am' ? 'የአሸናፊነት ንድፍ ይመልከቱ' : 'View winning pattern diagram'}
                  title={language === 'am' ? 'የአሸናፊነት ንድፍ ይመልከቱ' : 'View winning pattern diagram'}
                  className="!min-h-[26px] !min-w-[26px] px-1.5 py-0.5 gap-0 shrink-0 ml-auto"
                />
              </div>

              {/* Row 2: Code (left) & Status (right) side-to-side */}
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#F1F5F9]">
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#172554] bg-[#F1F5F9] hover:bg-[#E2E8F0] border border-[#E2E8F0] px-2 py-1 rounded-md transition-colors cursor-pointer min-w-0"
                  title={language === 'am' ? 'ኮድ ቅዳ' : 'Copy Code'}
                >
                  <span className="text-[#64748B] font-sans font-medium shrink-0">
                    {language === 'am' ? 'ኮድ:' : 'Code:'}
                  </span>
                  <span className="truncate">{game.gameCode}</span>
                  {copied ? (
                    <Check className="w-3 h-3 text-[#16A34A] shrink-0" />
                  ) : (
                    <Copy className="w-3 h-3 text-[#64748B] shrink-0" />
                  )}
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  {game.status === 'game_completed' && completionSeconds !== undefined && completionSeconds > 0 && (
                    <span className="font-mono tabular-nums text-[11px] font-semibold text-[#7C3AED]">
                      {language === 'am' ? `ቀጣይ በ ${completionSeconds}ሰ` : `Next in ${completionSeconds}s`}
                    </span>
                  )}
                  <span className="text-[11px] font-display font-medium text-[#64748B]">
                    {language === 'am' ? 'ሁኔታ:' : 'Status:'}
                  </span>
                  <Badge variant={statusInfo.variant} size="sm">
                    {statusInfo.label}
                  </Badge>
                </div>
              </div>
            </div>
            {/* Compact Game Metrics Grid (Single surface, crisp hairline dividers) */}
            <div className="border-t border-[#E2E8F0] bg-[#E2E8F0] grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-px">
              <div className="bg-[#F8FAFC] px-3.5 py-2.5 flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-md bg-[#f0fdfa] border border-[#99f6e4] text-[#0f766e] flex items-center justify-center shrink-0">
                  <Trophy className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] text-[#64748B] leading-none">{t.pool}</div>
                  <div className="font-mono tabular-nums text-xs sm:text-sm font-bold text-[#172554] mt-0.5 truncate">
                    {(game.totalPrizePool ?? 0).toFixed(2)} ETB
                  </div>
                </div>
              </div>

              <div className="bg-[#F8FAFC] px-3.5 py-2.5 flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-md bg-[#f5f3ff] border border-[#ddd6fe] text-[#7C3AED] flex items-center justify-center shrink-0">
                  <Ticket className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] text-[#64748B] leading-none">{t.entry}</div>
                  <div className="font-mono tabular-nums text-xs sm:text-sm font-bold text-[#0F172A] mt-0.5 truncate">
                    {game.entryPrice > 0
                      ? `${game.entryPrice.toFixed(2)} ETB`
                      : language === 'am'
                      ? 'ነጻ'
                      : 'Free Play'}
                  </div>
                </div>
              </div>

              <div className="bg-[#F8FAFC] px-3.5 py-2.5 flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-md bg-[#F1F5F9] border border-[#CBD5E1] text-[#475569] flex items-center justify-center shrink-0">
                  <Clock className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] text-[#64748B] leading-none">
                    {language === 'am' ? 'መጀመሪያ ሰዓት' : 'Start Time'}
                  </div>
                  <div className="font-mono tabular-nums text-xs sm:text-sm font-bold text-[#0F172A] mt-0.5 truncate">
                    {game.startTime || '—'}
                  </div>
                </div>
              </div>

              <div className="bg-[#F8FAFC] px-3.5 py-2.5 flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-md bg-[#F0FDF4] border border-[#BBF7D0] text-[#16A34A] flex items-center justify-center shrink-0">
                  <Users className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] text-[#64748B] leading-none">
                    {isHost
                      ? language === 'am'
                        ? 'የተመዘገቡ ካርዶች'
                        : 'Registered'
                      : language === 'am'
                      ? 'የተጠሩ ኳሶች'
                      : 'Called Balls'}
                  </div>
                  <div className="font-mono tabular-nums text-xs sm:text-sm font-bold text-[#0F172A] mt-0.5 truncate">
                    {isHost
                      ? `${game.registeredPlayersCount} ${t.cardsCount}`
                      : `${calledNumbers.length} / 75`}
                  </div>
                </div>
              </div>
            </div>

            <div className="border-t border-[#E2E8F0] p-3.5 sm:p-4 space-y-3.5 bg-white">
              <BingoBoard75
              calledNumbers={calledNumbers}
              latestBall={latestBall}
              onNumberClick={onNumberClick}
              isHost={isHost}
              gameStatus={game.status}
            />

            {/* Winners & Blocked Summary */}
            <div className="pt-3 border-t border-[#E2E8F0] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-[#14B8A6]" />
                  <h3 className="font-display text-xs sm:text-sm font-bold text-[#0F172A]">
                    {t.gameWinners}
                  </h3>
                  {winnersList.length > 0 && (
                    <Badge variant="primary" size="sm">
                      {winnersList.length}
                    </Badge>
                  )}
                </div>

                <Button
                  variant="neutral"
                  size="xs"
                  onClick={() => setShowBlockedModal(true)}
                  leftIcon={<ShieldAlert className="w-3.5 h-3.5 text-[#DC2626]" />}
                >
                  {blockedList.length} {t.cardBlocked}
                </Button>
              </div>

              {winnersList.length === 0 ? (
                <div className="py-3 px-3 text-center text-xs text-[#64748B] bg-[#F8FAFC] rounded-lg border border-dashed border-[#CBD5E1]">
                  {t.noWinnersYet}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {winnersList.map((w) => (
                    <div
                      key={w.id}
                      className="p-2.5 bg-[#F8FAFC] rounded-lg border border-[#E2E8F0] flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-7 h-7 rounded-md bg-[#eff6ff] border border-[#bfdbfe] text-[#172554] flex items-center justify-center shrink-0">
                          <Award className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-display font-bold text-[#0F172A] text-xs truncate">
                              {w.displayName}
                            </span>
                            <button
                              type="button"
                              onClick={() => onSelectWinnerCard(w)}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[11px] font-semibold text-[#172554] bg-white border border-[#bfdbfe] hover:bg-[#eff6ff] transition-colors cursor-pointer"
                              title="Inspect winning 5x5 card"
                            >
                              <span>#{getDisplayCardNumber(w.cardId)}</span>
                              <Eye className="w-3 h-3 text-[#7C3AED]" />
                            </button>
                          </div>
                          <div className="text-[11px] text-[#64748B] truncate">
                            {w.winningPattern} ·{' '}
                            {new Date(w.confirmedAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="font-mono tabular-nums font-bold text-xs text-[#16A34A] block">
                          +{w.prizeAmount.toFixed(2)} ETB
                        </span>
                        <span className="text-[10px] text-[#64748B] block">{w.prizeCategory}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            </div>
          </>
        )}
      </Card>

      {/* Winning Rule Pattern Hint & Diagram Modal */}
      <Dialog
        isOpen={showPatternHintModal}
        onClose={() => setShowPatternHintModal(false)}
        size="sm"
        title={language === 'am' ? 'የአሸናፊነት ደንብ ንድፍ' : 'Winning Rule Pattern'}
        subtitle={ruleName}
        headerIcon={<Sparkles className="w-4 h-4" />}
        footer={
          <Button variant="primary" size="sm" fullWidth onClick={() => setShowPatternHintModal(false)}>
            {language === 'am' ? 'ገባኝ' : 'Got It'}
          </Button>
        }
      >
        <DialogBody className="text-center space-y-4">
          <div className="flex justify-center">
            <PatternGridPreview pattern={activeRule} />
          </div>
          <div className="p-3 bg-[#eff6ff] rounded-xl border border-[#bfdbfe] text-xs text-[#172554] font-medium leading-relaxed">
            {getPatternDescription(activeRule)}
          </div>
        </DialogBody>
      </Dialog>

      {/* Blocked Cards List Modal */}
      <Dialog
        isOpen={showBlockedModal}
        onClose={() => setShowBlockedModal(false)}
        size="sm"
        title={`${t.blockedCards} (${blockedList.length})`}
        subtitle={language === 'am' ? 'በዚህ ጨዋታ የታገዱ ካርዶች' : 'Cards restricted during this round'}
        headerIcon={<ShieldAlert className="w-4 h-4 text-[#DC2626]" />}
        footer={
          <Button variant="neutral" size="sm" fullWidth onClick={() => setShowBlockedModal(false)}>
            {t.close}
          </Button>
        }
      >
        <DialogBody className="space-y-2.5">
          {blockedList.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#64748B] bg-[#F8FAFC] rounded-xl border border-dashed border-[#CBD5E1] flex flex-col items-center justify-center gap-2">
              <Ban className="w-5 h-5 text-[#64748B]" />
              <span>{t.noBlockedCards}</span>
            </div>
          ) : (
            blockedList.map((b) => (
              <div
                key={b.cardId}
                className="p-3 bg-[#FEF2F2] rounded-xl border border-[#FECACA] flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-bold text-xs text-[#991B1B]">
                      #{getDisplayCardNumber(b.cardId)}
                    </span>
                    <Badge variant="danger" size="sm">
                      {t.cardBlocked}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-[#475569] truncate mt-1" title={b.reason}>
                    {b.reason || 'Administrative action'}
                  </p>
                </div>

                <Button
                  variant="outline"
                  size="xs"
                  leftIcon={<Eye className="w-3 h-3" />}
                  onClick={() => {
                    setShowBlockedModal(false);
                    onSelectBlockedCardId(b.cardId);
                  }}
                >
                  {t.inspectCard}
                </Button>
              </div>
            ))
          )}
        </DialogBody>
      </Dialog>
    </>
  );
});

// Helper: 5x5 pattern visual grid preview
function PatternGridPreview({ pattern }: { pattern: WinningPattern }) {
  const isCellHighlighted = (r: number, c: number): boolean => {
    if (r === 2 && c === 2) return true;
    switch (pattern) {
      case 'horizontal_line':
        return r === 0;
      case 'vertical_line':
        return c === 0;
      case 'diagonal_line':
        return r === c || r + c === 4;
      case 'four_corners':
        return (r === 0 || r === 4) && (c === 0 || c === 4);
      case 'blackout':
        return true;
      default:
        return false;
    }
  };

  const columns = ['B', 'I', 'N', 'G', 'O'];

  return (
    <div className="p-3 bg-[#172554] rounded-xl inline-block border border-[#1e3a8a] shadow-[var(--shadow-sm)]">
      <div className="grid grid-cols-5 gap-1.5 mb-1.5 text-center">
        {columns.map((col) => (
          <span key={col} className="text-[10px] font-display font-bold text-[#93c5fd] w-7">
            {col}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-5 gap-1.5">
        {Array.from({ length: 5 }).map((_, r) =>
          Array.from({ length: 5 }).map((_, c) => {
            const isFree = r === 2 && c === 2;
            const highlighted = isCellHighlighted(r, c);
            return (
              <div
                key={`${r}-${c}`}
                className={`w-7 h-7 rounded-md flex items-center justify-center text-[10px] font-bold transition-colors ${
                  isFree
                    ? 'bg-[#14B8A6] text-white'
                    : highlighted
                    ? 'bg-[#7C3AED] text-white'
                    : 'bg-[#1e3a8a]/70 text-[#93c5fd]/70'
                }`}
              >
                {isFree ? '★' : highlighted ? '●' : '·'}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function getPatternDescription(pattern: WinningPattern): string {
  switch (pattern) {
    case 'horizontal_line':
      return 'Cover all 5 numbers in any complete horizontal row across B-I-N-G-O. Center FREE square is included.';
    case 'vertical_line':
      return 'Cover all 5 numbers in any complete vertical column under B, I, N, G, or O. Center FREE square is included.';
    case 'diagonal_line':
      return 'Cover all numbers in a complete diagonal from corner to corner passing through center FREE.';
    case 'four_corners':
      return 'Cover all four outer corners of the card (top-left, top-right, bottom-left, bottom-right).';
    case 'blackout':
      return 'Full Card Blackout: Every single space across the entire 5x5 card must be called and marked.';
    case 'not_set':
    default:
      return 'The tournament host has not set the active winning pattern for this game session yet.';
  }
}
