import React, { useEffect, useMemo, useState } from 'react';
import {
  Star,
  ShieldAlert,
  CheckCircle2,
  AlertCircle,
  FileCheck,
  Trophy,
  X,
  Plus,
  Clock,
  Grid,
  Zap,
  Eye,
  Maximize2,
  LayoutGrid,
} from 'lucide-react';
import { BingoCard, BingoColumn, GameStatus, BlockedCard } from '../types/bingo';
import { COLUMN_COLORS, getDisplayCardNumber } from '../utils/bingoRules';
import { useLanguage } from '../context/LanguageContext';
import { Badge, Button, Card } from './ui';

interface BingoCardViewProps {
  cards: BingoCard[];
  calledNumbers: number[];
  gameStatus: GameStatus;
  registrationOpen: boolean;
  claimWindowActive?: boolean;
  claimWindowSeconds?: number;
  blockedCards?: BlockedCard[];
  gridColumns: number;
  sortBy: 'id' | 'recent' | 'registration' | 'marked';
  autoComplete?: boolean;
  onToggleAutoComplete?: () => void;
  onSetSortBy?: (sort: 'id' | 'recent' | 'registration' | 'marked') => void;
  onToggleMark: (cardId: string, row: number, col: number, currentMarked: boolean) => void;
  onRegisterCard: (cardId: string) => Promise<boolean | void>;
  onRegisterAllCards: () => Promise<void>;
  onClaimBingo: (cardId: string) => Promise<void>;
  onPromptDeleteCard: (card: BingoCard) => void;
  onInspectCard?: (card: BingoCard) => void;
  onSetGridColumns?: (cols: 1 | 2 | 3) => void;
  onOpenGenerateCards?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  registeringCardId: string | null;
  claimingCardId: string | null;
  registrationConflictError?: string | null;
}

type CardFilter = 'all' | 'registered' | 'unregistered' | 'blocked';

const COLUMNS: BingoColumn[] = ['B', 'I', 'N', 'G', 'O'];

export const BingoCardView: React.FC<BingoCardViewProps> = React.memo(({
  cards,
  gameStatus,
  registrationOpen,
  claimWindowActive,
  claimWindowSeconds,
  blockedCards,
  gridColumns,
  sortBy,
  autoComplete = false,
  onToggleAutoComplete,
  onSetSortBy,
  onToggleMark,
  onRegisterCard,
  onRegisterAllCards,
  onClaimBingo,
  onPromptDeleteCard,
  onInspectCard,
  onSetGridColumns,
  onOpenGenerateCards,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  registeringCardId,
  claimingCardId,
  registrationConflictError,
}) => {
  const { t, language } = useLanguage();
  const [filter, setFilter] = useState<CardFilter>('all');
  const [focusMode, setFocusMode] = useState<boolean>(false);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);

  const blockedReasonMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of blockedCards || []) {
      map.set(b.cardId, b.reason || 'Card is blocked.');
    }
    return map;
  }, [blockedCards]);

  const isCardBlockedCheck = (card: BingoCard) =>
    Boolean(card.isBlocked || blockedReasonMap.has(card.id));

  const getMarkedCount = (card: BingoCard): number => {
    let count = 0;
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        if (card.marked[r][c]) count++;
      }
    }
    return count;
  };

  const sortedCards = useMemo(() => {
    return [...cards].sort((a, b) => {
      switch (sortBy) {
        case 'recent':
          return b.createdAt - a.createdAt;
        case 'registration':
          if (a.isRegistered === b.isRegistered) return a.id.localeCompare(b.id);
          return a.isRegistered ? -1 : 1;
        case 'marked':
          return getMarkedCount(b) - getMarkedCount(a);
        case 'id':
        default:
          return a.id.localeCompare(b.id, undefined, { numeric: true });
      }
    });
  }, [cards, sortBy]);

  const filteredCards = useMemo(() => {
    return sortedCards.filter((card) => {
      const blocked = Boolean(card.isBlocked || blockedReasonMap.has(card.id));
      if (filter === 'registered') return card.isRegistered && !blocked;
      if (filter === 'unregistered') return !card.isRegistered && !blocked;
      if (filter === 'blocked') return blocked;
      return true;
    });
  }, [sortedCards, filter, blockedReasonMap]);

  // Keep selectedCardId synced with available cards
  useEffect(() => {
    if (sortedCards.length === 0) {
      setSelectedCardId(null);
      setFocusMode(false);
      return;
    }
    if (!selectedCardId || !sortedCards.some((c) => c.id === selectedCardId)) {
      setSelectedCardId(sortedCards[0].id);
    }
  }, [sortedCards, selectedCardId]);

  if (cards.length === 0) {
    return (
      <Card padding="lg" className="text-center space-y-4 py-8 sm:py-10 border-[#E2E8F0]">
        <div className="w-12 h-12 rounded-xl bg-[#eff6ff] border border-[#bfdbfe] text-[#172554] flex items-center justify-center mx-auto">
          <Grid className="w-6 h-6" />
        </div>
        <div className="space-y-1.5 max-w-sm mx-auto">
          <h2 className="font-display font-bold text-[#0F172A] text-sm sm:text-base">
            {language === 'am' ? 'ምንም የቢንጎ ካርድ አልተፈጠረም' : 'No Bingo Cards Yet'}
          </h2>
          <p className="text-xs text-[#64748B] leading-relaxed">
            {language === 'am'
              ? 'ለዚህ ጨዋታ የቢንጎ ካርዶችን ይፍጠሩ እና ጨዋታው ከመጀመሩ በፊት "መዝግብ" የሚለውን ይጫኑ።'
              : 'Generate Bingo cards for this round and register them before the game starts to play.'}
          </p>
        </div>
        {onOpenGenerateCards && (
          <div>
            <Button
              variant="secondary"
              size="md"
              onClick={onOpenGenerateCards}
              leftIcon={<Plus className="w-4 h-4" />}
            >
              {language === 'am' ? 'የቢንጎ ካርዶችን ፍጠር' : 'Generate Bingo Cards'}
            </Button>
          </div>
        )}
      </Card>
    );
  }

  const { registeredCount, unregisteredCount, blockedCount } = useMemo(() => {
    let registered = 0;
    let unregistered = 0;
    let blocked = 0;
    for (const c of cards) {
      if (c.isBlocked || blockedReasonMap.has(c.id)) {
        blocked++;
      } else if (c.isRegistered) {
        registered++;
      } else {
        unregistered++;
      }
    }
    return { registeredCount: registered, unregisteredCount: unregistered, blockedCount: blocked };
  }, [cards, blockedReasonMap]);

  const isPlayActive =
    gameStatus === 'running' ||
    gameStatus === 'in_progress' ||
    gameStatus === 'claim_review' ||
    gameStatus === 'checking_winners' ||
    gameStatus === 'starting_countdown' ||
    gameStatus === 'pre_game_countdown';

  const isClaimEligible =
    gameStatus === 'running' ||
    gameStatus === 'in_progress' ||
    gameStatus === 'claim_review' ||
    gameStatus === 'checking_winners' ||
    Boolean(claimWindowActive);

  const activeFocusMode = focusMode && cards.length > 1;
  const displayedCards = activeFocusMode
    ? [sortedCards.find((c) => c.id === selectedCardId) || sortedCards[0]].filter(Boolean)
    : filteredCards;

  const getGridClass = () => {
    if (activeFocusMode) return 'grid-cols-1 max-w-md mx-auto w-full';
    if (gridColumns === 1) return 'grid-cols-1 gap-3';
    if (gridColumns === 2) return 'grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3';
    return 'grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5';
  };

  const isCompact = !activeFocusMode && gridColumns >= 2;
  const isVeryCompact = !activeFocusMode && gridColumns === 3;

  const handleSelectCard = (cardId: string, scrollIntoView = false) => {
    setSelectedCardId(cardId);
    if (scrollIntoView && !activeFocusMode) {
      const el = document.getElementById(`bingo-card-${cardId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  return (
    <Card padding="sm" className="p-3 sm:p-4 space-y-3 border-[#E2E8F0]">
      {/* Top Toolbar: Title, Counts, Add Cards, Auto Complete, Register All */}
      <div className="flex flex-col gap-2.5 pb-2.5 border-b border-[#E2E8F0]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="font-display text-sm sm:text-base font-bold text-[#0F172A] truncate">
              {t.myBingoCards}
            </h2>
            <Badge variant="primary" size="sm">
              {cards.length}
            </Badge>
            {unregisteredCount > 0 && registrationOpen && (
              <Badge variant="warning" size="sm">
                {unregisteredCount} {language === 'am' ? 'ያልተመዘገቡ' : 'Unreg'}
              </Badge>
            )}
          </div>

          {onOpenGenerateCards && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onOpenGenerateCards}
              leftIcon={<Plus className="w-4 h-4" />}
              className="min-h-[38px] shrink-0"
            >
              {language === 'am' ? 'ካርድ ጨምር' : 'Add Cards'}
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {/* Cross-Card Auto Complete Toggle */}
          {onToggleAutoComplete && (
            <button
              type="button"
              onClick={onToggleAutoComplete}
              aria-pressed={autoComplete}
              title={t.autoSyncDesc}
              className={`min-h-[38px] sm:min-h-[34px] px-3 py-1.5 rounded-lg border text-xs font-display font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer touch-manipulation ${
                autoComplete
                  ? 'bg-[#f0fdfa] text-[#0f766e] border-[#99f6e4]'
                  : 'bg-[#F1F5F9] text-[#475569] border-[#CBD5E1] hover:text-[#0F172A]'
              }`}
            >
              <Zap className={`w-3.5 h-3.5 ${autoComplete ? 'text-[#14B8A6]' : 'text-[#64748B]'}`} />
              <span>{t.autoSync}:</span>
              <span className="font-mono font-bold uppercase">{autoComplete ? 'ON' : 'OFF'}</span>
            </button>
          )}

          {/* Register All */}
          {unregisteredCount > 1 && registrationOpen && !isPlayActive && (
            <Button
              variant="success"
              size="sm"
              onClick={onRegisterAllCards}
              leftIcon={<FileCheck className="w-3.5 h-3.5" />}
              className="min-h-[38px] sm:min-h-[34px]"
            >
              {t.registerAll} ({unregisteredCount})
            </Button>
          )}
        </div>
      </div>

      {/* Card Management Bar: Filters, Sort, View Mode (Focus vs 1/2/3 Cols) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Status Filter Tabs */}
        <div className="inline-flex items-center gap-1 bg-[#F1F5F9] p-0.5 rounded-lg border border-[#E2E8F0] overflow-x-auto max-w-full admin-scrollbar">
          <button
            type="button"
            onClick={() => {
              setFilter('all');
              setFocusMode(false);
            }}
            className={`min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-md text-xs sm:text-[11px] font-display font-semibold whitespace-nowrap transition-colors cursor-pointer touch-manipulation ${
              filter === 'all' && !activeFocusMode
                ? 'bg-white text-[#172554] shadow-[var(--shadow-xs)]'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {t.allCards} ({cards.length})
          </button>

          {registeredCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setFilter('registered');
                setFocusMode(false);
              }}
              className={`min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-md text-xs sm:text-[11px] font-display font-semibold whitespace-nowrap transition-colors cursor-pointer touch-manipulation ${
                filter === 'registered' && !activeFocusMode
                  ? 'bg-white text-[#16A34A] shadow-[var(--shadow-xs)]'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {t.registeredOnly} ({registeredCount})
            </button>
          )}

          {unregisteredCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setFilter('unregistered');
                setFocusMode(false);
              }}
              className={`min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-md text-xs sm:text-[11px] font-display font-semibold whitespace-nowrap transition-colors cursor-pointer touch-manipulation ${
                filter === 'unregistered' && !activeFocusMode
                  ? 'bg-white text-[#D97706] shadow-[var(--shadow-xs)]'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {t.unregisteredOnly} ({unregisteredCount})
            </button>
          )}

          {blockedCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setFilter('blocked');
                setFocusMode(false);
              }}
              className={`min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-md text-xs sm:text-[11px] font-display font-semibold whitespace-nowrap transition-colors cursor-pointer touch-manipulation ${
                filter === 'blocked' && !activeFocusMode
                  ? 'bg-white text-[#DC2626] shadow-[var(--shadow-xs)]'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {t.cardBlocked} ({blockedCount})
            </button>
          )}
        </div>

        {/* Sort + Focus / Column Selector */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {onSetSortBy && cards.length > 1 && (
            <select
              aria-label={language === 'am' ? 'ካርዶችን ደርድር' : 'Sort cards'}
              value={sortBy}
              onChange={(e) =>
                onSetSortBy(e.target.value as 'id' | 'recent' | 'registration' | 'marked')
              }
              className="min-h-[38px] sm:min-h-[34px] px-2.5 py-1 rounded-lg bg-white border border-[#CBD5E1] text-xs sm:text-[11px] font-display font-semibold text-[#0F172A] cursor-pointer"
            >
              <option value="id">{t.sortById}</option>
              <option value="recent">{t.sortByRecent}</option>
              <option value="registration">{t.registeredOnly}</option>
              <option value="marked">{t.sortByMarked}</option>
            </select>
          )}

          {/* Focus vs Grid Columns */}
          <div className="inline-flex items-center bg-[#F1F5F9] p-0.5 rounded-lg border border-[#E2E8F0] text-xs sm:text-[11px] font-display font-semibold">
            {cards.length > 1 && (
              <button
                type="button"
                onClick={() => setFocusMode(true)}
                className={`min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-md inline-flex items-center gap-1 transition-colors cursor-pointer touch-manipulation ${
                  activeFocusMode
                    ? 'bg-white text-[#172554] shadow-[var(--shadow-xs)] font-bold'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
                title={language === 'am' ? 'ነጠላ ካርድ ትኩረት' : 'Single Card Focus View'}
              >
                <Maximize2 className="w-3 h-3" />
                <span>{language === 'am' ? 'ነጠላ' : 'Focus'}</span>
              </button>
            )}

            {onSetGridColumns &&
              [1, 2, 3].map((cols) => {
                const active = !activeFocusMode && gridColumns === cols;
                return (
                  <button
                    key={cols}
                    type="button"
                    onClick={() => {
                      setFocusMode(false);
                      onSetGridColumns(cols as 1 | 2 | 3);
                    }}
                    className={`${cols === 3 ? 'hidden sm:inline-flex' : 'inline-flex'} items-center min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-md transition-colors cursor-pointer touch-manipulation ${
                      active
                        ? 'bg-white text-[#172554] shadow-[var(--shadow-xs)] font-bold'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                    title={
                      language === 'am'
                        ? `ባለ ${cols} አምድ እይታ`
                        : `${cols} Column${cols > 1 ? 's' : ''} View`
                    }
                  >
                    {cols} {language === 'am' ? 'አምድ' : cols === 1 ? 'Col' : 'Cols'}
                  </button>
                );
              })}
          </div>
        </div>
      </div>

      {/* Multi-Card Quick Selector Strip (Always makes 2–10 cards fast to switch/select on mobile & desktop) */}
      {cards.length > 1 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 admin-scrollbar">
          <span className="text-[11px] font-display font-semibold text-[#64748B] shrink-0 flex items-center gap-1 pr-1">
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>{language === 'am' ? 'ካርድ ምረጥ' : 'Select'}:</span>
          </span>
          {sortedCards.map((card) => {
            const isSelected = selectedCardId === card.id;
            const blocked = isCardBlockedCheck(card);
            const markedCnt = getMarkedCount(card);

            return (
              <button
                key={card.id}
                type="button"
                onClick={() => handleSelectCard(card.id, true)}
                className={`shrink-0 min-h-[38px] px-2.5 py-1 rounded-lg border font-mono tabular-nums text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer touch-manipulation ${
                  isSelected
                    ? 'bg-[#172554] text-white border-[#172554]'
                    : blocked
                    ? 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]'
                    : card.isRegistered
                    ? 'bg-[#f0fdfa] text-[#0f766e] border-[#99f6e4] hover:border-[#14B8A6]'
                    : 'bg-white text-[#0F172A] border-[#CBD5E1] hover:bg-[#eff6ff]'
                }`}
              >
                <span>#{getDisplayCardNumber(card.id)}</span>
                <span className={`text-[10px] ${isSelected ? 'text-[#5eead4]' : 'opacity-70'}`}>
                  {markedCnt}/25
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Registration Conflict Alert */}
      {registrationConflictError && (
        <div className="p-2.5 bg-[#FEF2F2] text-[#991B1B] rounded-xl border border-[#FECACA] text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-[#DC2626]" />
          <span className="font-medium">{registrationConflictError}</span>
        </div>
      )}

      {/* Empty Filter State */}
      {displayedCards.length === 0 ? (
        <div className="py-8 text-center text-xs text-[#64748B] bg-[#F8FAFC] rounded-xl border border-dashed border-[#CBD5E1] space-y-2">
          <p>{language === 'am' ? 'በዚህ ማጣሪያ ውስጥ ምንም ካርድ የለም።' : 'No cards match the selected filter.'}</p>
          <Button variant="neutral" size="xs" onClick={() => setFilter('all')}>
            {t.allCards}
          </Button>
        </div>
      ) : (
        <div className={`grid ${getGridClass()}`}>
          {displayedCards.map((card) => {
            const isRegistering = registeringCardId === card.id;
            const isClaiming = claimingCardId === card.id;
            const markedCount = getMarkedCount(card);
            const isCardBlocked = isCardBlockedCheck(card);
            const cardBlockReason =
              card.blockReason ||
              blockedReasonMap.get(card.id) ||
              'Card is blocked.';
            const isSelected = selectedCardId === card.id;

            return (
              <div
                id={`bingo-card-${card.id}`}
                key={card.id}
                onClick={() => setSelectedCardId(card.id)}
                className={`rounded-xl border transition-colors min-w-0 overflow-hidden ${
                  isVeryCompact ? 'p-1.5 sm:p-2.5' : isCompact ? 'p-2 sm:p-3' : 'p-3 sm:p-3.5'
                } flex flex-col justify-between ${
                  isCardBlocked
                    ? 'border-[#FECACA] bg-[#FEF2F2]'
                    : isSelected && cards.length > 1
                    ? 'border-[#172554] ring-2 ring-[#7C3AED]/25 bg-white shadow-[var(--shadow-sm)]'
                    : card.isRegistered
                    ? 'border-[#99f6e4] bg-white shadow-[var(--shadow-xs)]'
                    : 'border-[#E2E8F0] bg-white hover:border-[#CBD5E1]'
                }`}
              >
                {/* Card Meta Header */}
                <div className="flex items-center justify-between gap-1 mb-2 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`font-mono tabular-nums font-bold rounded-md ${
                        isSelected && cards.length > 1
                          ? 'bg-[#172554] text-white'
                          : 'bg-[#F1F5F9] text-[#0F172A]'
                      } ${
                        isVeryCompact
                          ? 'text-[9px] px-1 py-0.5 max-w-[44px] sm:max-w-none truncate'
                          : isCompact
                          ? 'text-[11px] px-1.5 py-0.5'
                          : 'text-xs px-2 py-0.5'
                      }`}
                      title={`Card #${getDisplayCardNumber(card.id)}`}
                    >
                      #{getDisplayCardNumber(card.id)}
                    </span>

                    {!isVeryCompact && (
                      <span className="font-mono tabular-nums text-[10px] text-[#64748B] font-medium">
                        {markedCount}/25
                      </span>
                    )}

                    {isSelected && cards.length > 1 && !isVeryCompact && (
                      <span className="hidden sm:inline text-[10px] font-display font-bold text-[#7C3AED]">
                        {language === 'am' ? 'ተመርጧል' : 'Active'}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {isCardBlocked ? (
                      <span
                        className={`inline-flex items-center gap-0.5 rounded font-display font-bold bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA] ${
                          isVeryCompact ? 'px-1 py-0.5 text-[7px] sm:text-[9px]' : 'px-1.5 py-0.5 text-[10px]'
                        }`}
                      >
                        <ShieldAlert className="w-2.5 h-2.5 text-[#DC2626]" />
                        <span>
                          {isVeryCompact
                            ? language === 'am'
                              ? 'የታገደ'
                              : 'Blk'
                            : language === 'am'
                            ? 'የታገደ'
                            : 'Blocked'}
                        </span>
                      </span>
                    ) : card.isRegistered ? (
                      <span
                        className={`inline-flex items-center gap-0.5 rounded font-display font-bold bg-[#F0FDF4] text-[#166534] border border-[#BBF7D0] ${
                          isVeryCompact ? 'px-1 py-0.5 text-[7px] sm:text-[9px]' : 'px-1.5 py-0.5 text-[10px]'
                        }`}
                      >
                        <CheckCircle2 className="w-2.5 h-2.5 text-[#16A34A]" />
                        <span>
                          {isVeryCompact
                            ? language === 'am'
                              ? 'ተመዝግቧል'
                              : 'Reg'
                            : language === 'am'
                            ? 'የተመዘገበ'
                            : 'Registered'}
                        </span>
                      </span>
                    ) : (
                      <span
                        className={`inline-flex items-center rounded font-display font-bold bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A] ${
                          isVeryCompact ? 'px-1 py-0.5 text-[7px] sm:text-[9px]' : 'px-1.5 py-0.5 text-[10px]'
                        }`}
                      >
                        {isVeryCompact
                          ? language === 'am'
                            ? 'አዲስ'
                            : 'New'
                          : language === 'am'
                          ? 'አልተመዘገበም'
                          : 'New'}
                      </span>
                    )}

                    {onInspectCard && !isVeryCompact && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onInspectCard(card);
                        }}
                        className="min-h-[36px] min-w-[36px] rounded-md bg-[#F1F5F9] hover:bg-[#eff6ff] text-[#475569] hover:text-[#172554] flex items-center justify-center transition-colors cursor-pointer touch-manipulation"
                        title={t.inspectCard}
                        aria-label={`${t.inspectCard} #${getDisplayCardNumber(card.id)}`}
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onPromptDeleteCard(card);
                      }}
                      className={`${
                        isVeryCompact ? 'min-h-[32px] min-w-[32px]' : 'min-h-[36px] min-w-[36px]'
                      } rounded-md bg-[#F1F5F9] hover:bg-[#FEF2F2] text-[#64748B] hover:text-[#DC2626] flex items-center justify-center transition-colors cursor-pointer touch-manipulation`}
                      title={`Delete card #${getDisplayCardNumber(card.id)}`}
                      aria-label={`Delete card #${getDisplayCardNumber(card.id)}`}
                    >
                      <X className={isVeryCompact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
                    </button>
                  </div>
                </div>

                {/* Blocked Banner */}
                {isCardBlocked && (
                  <div className="mb-2 px-2 py-1 bg-[#FEE2E2] text-[#991B1B] rounded-lg text-[10px] font-medium flex items-center gap-1.5 border border-[#FECACA]">
                    <ShieldAlert className="w-3 h-3 text-[#DC2626] shrink-0" />
                    <span className="truncate">
                      {language === 'am' ? 'የታገደ: ' : 'Blocked: '}
                      {cardBlockReason}
                    </span>
                  </div>
                )}

                {/* 5x5 Touch-Optimized Matrix (Manual Daubing Only, Zero Auto-Highlighting) */}
                <div
                  className={`bg-[#172554] border border-[#1e3a8a] ${
                    isVeryCompact
                      ? 'p-1 rounded-lg'
                      : isCompact
                      ? 'p-1.5 rounded-lg'
                      : 'p-2 sm:p-2.5 rounded-xl'
                  }`}
                >
                  <div
                    className={`grid grid-cols-5 ${
                      isVeryCompact ? 'gap-[2px] mb-1' : 'gap-1 sm:gap-1.5 mb-1.5'
                    } text-center`}
                  >
                    {COLUMNS.map((col) => {
                      const colColor = COLUMN_COLORS[col];
                      return (
                        <div
                          key={col}
                          className={`${
                            isVeryCompact
                              ? 'py-0.5 text-[9px]'
                              : isCompact
                              ? 'py-0.5 text-[11px]'
                              : 'py-1 text-xs sm:text-sm'
                          } rounded font-display font-bold text-white ${colColor.bg} tracking-wider`}
                        >
                          {col}
                        </div>
                      );
                    })}
                  </div>

                  <div
                    className={`grid grid-cols-5 ${
                      isVeryCompact ? 'gap-[2px]' : 'gap-1 sm:gap-1.5'
                    }`}
                  >
                    {card.matrix.map((row, r) =>
                      row.map((val, c) => {
                        const isCenter = (r === 2 && c === 2) || val === 'FREE';
                        const isMarked = isCenter ? true : Boolean(card.marked[r]?.[c]);

                        if (isCenter) {
                          return (
                            <div
                              key={`${r}-${c}`}
                              className="aspect-square rounded-md flex flex-col items-center justify-center font-display font-bold bg-[#7C3AED] text-white select-none shadow-xs"
                            >
                              <Star
                                className={
                                  isVeryCompact
                                    ? 'w-2.5 h-2.5 fill-current'
                                    : isCompact
                                    ? 'w-3 h-3 fill-current'
                                    : 'w-4 h-4 fill-current'
                                }
                              />
                              <span
                                className={`${
                                  isVeryCompact ? 'text-[6px]' : isCompact ? 'text-[8px]' : 'text-[10px]'
                                } font-bold leading-none mt-0.5`}
                              >
                                {language === 'am' ? 'ነጻ' : 'FREE'}
                              </span>
                            </div>
                          );
                        }

                        return (
                          <button
                            key={`${r}-${c}`}
                            type="button"
                            disabled={isCardBlocked}
                            aria-pressed={isMarked}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedCardId(card.id);
                              if (isCardBlocked) return;
                              onToggleMark(card.id, r, c, isMarked);
                            }}
                            className={`aspect-square rounded-md flex items-center justify-center font-mono tabular-nums ${
                              isVeryCompact
                                ? 'text-xs sm:text-[11px] leading-none'
                                : isCompact
                                ? 'text-base sm:text-sm leading-tight'
                                : 'text-lg min-h-[44px]'
                            } font-bold transition-[background-color,transform] duration-100 select-none cursor-pointer touch-manipulation active:scale-95 ${
                              isMarked
                                ? 'bg-[#14B8A6] text-white ring-2 ring-[#99f6e4]'
                                : 'bg-white hover:bg-[#eff6ff] text-[#0F172A]'
                            } ${isCardBlocked ? 'opacity-60 cursor-not-allowed' : ''}`}
                          >
                            {val}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Card Action Footer */}
                <div className="pt-2.5 mt-2 border-t border-[#E2E8F0]">
                  {!card.isRegistered && !isCardBlocked && (
                    <Button
                      variant={registrationOpen && !isPlayActive ? 'success' : 'neutral'}
                      size={isVeryCompact ? 'xs' : 'sm'}
                      fullWidth
                      disabled={isRegistering || !registrationOpen || isPlayActive}
                      loading={isRegistering}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedCardId(card.id);
                        onRegisterCard(card.id);
                      }}
                      leftIcon={!isRegistering ? <CheckCircle2 className="w-3.5 h-3.5" /> : undefined}
                    >
                      {isRegistering
                        ? language === 'am'
                          ? 'በመመዝገብ ላይ...'
                          : 'Registering...'
                        : registrationOpen && !isPlayActive
                        ? language === 'am'
                          ? 'መዝግብ'
                          : 'Register'
                        : language === 'am'
                        ? 'ተዘግቷል'
                        : 'Closed'}
                    </Button>
                  )}

                  {card.isRegistered && !isCardBlocked && isClaimEligible && (
                    <Button
                      variant="secondary"
                      size={isVeryCompact ? 'xs' : 'sm'}
                      fullWidth
                      disabled={isClaiming}
                      loading={isClaiming}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedCardId(card.id);
                        onClaimBingo(card.id);
                      }}
                      leftIcon={!isClaiming ? <Trophy className="w-3.5 h-3.5" /> : undefined}
                      className="uppercase tracking-wider font-bold"
                    >
                      {isClaiming
                        ? language === 'am'
                          ? 'በማረጋገጥ ላይ...'
                          : 'VERIFYING...'
                        : claimWindowActive && claimWindowSeconds !== undefined && claimWindowSeconds > 0
                        ? `BINGO (${claimWindowSeconds}s)`
                        : 'CLAIM BINGO'}
                    </Button>
                  )}

                  {card.isRegistered &&
                    !isCardBlocked &&
                    (gameStatus === 'starting_countdown' || gameStatus === 'pre_game_countdown') && (
                      <div
                        className={`w-full ${
                          isVeryCompact ? 'py-1 px-1 text-[9px]' : 'min-h-[36px] px-2 text-xs'
                        } rounded-lg font-display font-semibold bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A] flex items-center justify-center gap-1.5`}
                      >
                        <Clock className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
                        <span className="truncate">
                          {language === 'am' ? 'በቅርቡ ይጀምራል' : 'Starts Soon'}
                        </span>
                      </div>
                    )}

                  {card.isRegistered &&
                    !isCardBlocked &&
                    !isClaimEligible &&
                    gameStatus !== 'starting_countdown' &&
                    gameStatus !== 'pre_game_countdown' && (
                      <div
                        className={`w-full ${
                          isVeryCompact ? 'py-1 px-1 text-[9px]' : 'min-h-[36px] px-2 text-xs'
                        } rounded-lg font-display font-semibold bg-[#F0FDF4] text-[#166534] border border-[#BBF7D0] flex items-center justify-center gap-1.5`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                        <span className="truncate">
                          {language === 'am' ? 'የተመዘገበ' : 'Registered'}
                        </span>
                      </div>
                    )}

                  {isCardBlocked && (
                    <Button
                      variant="neutral"
                      size={isVeryCompact ? 'xs' : 'sm'}
                      fullWidth
                      disabled
                      leftIcon={<Trophy className="w-3.5 h-3.5" />}
                      title={`This card is blocked: ${cardBlockReason}`}
                    >
                      {language === 'am' ? 'የታገደ' : 'BLOCKED'}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
});
