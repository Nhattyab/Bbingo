import React, { useMemo } from 'react';
import { BingoBall } from '../types/bingo';
import { COLUMN_COLORS } from '../utils/bingoRules';
import { useLanguage } from '../context/LanguageContext';
import { Badge, Card } from './ui';

interface CalledNumbersHistoryProps {
  calledNumbers: BingoBall[];
  selectedNumber: number | null;
  onSelectBall?: (ball: BingoBall) => void;
}

export const CalledNumbersHistory: React.FC<CalledNumbersHistoryProps> = React.memo(({
  calledNumbers,
  selectedNumber,
  onSelectBall,
}) => {
  const { language, t } = useLanguage();
  const reversed = useMemo(() => [...calledNumbers].reverse(), [calledNumbers]);

  if (calledNumbers.length === 0) {
    return (
      <Card padding="sm" className="px-3.5 py-3 flex items-center justify-between gap-2 text-xs text-[#475569]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#F1F5F9] border border-[#CBD5E1] text-[#64748B] font-mono font-bold text-xs flex items-center justify-center shrink-0">
            --
          </div>
          <div className="min-w-0">
            <span className="font-display font-bold text-[#0F172A] block">
              {language === 'am' ? 'የተጠሩ ቁጥሮች' : 'Called Numbers'}
            </span>
            <span className="text-[11px] text-[#64748B] truncate block">
              {language === 'am'
                ? 'አስተናጋጁ የመጀመሪያውን ቁጥር እስኪጠራ በመጠባበቅ ላይ...'
                : 'Waiting for the first number call...'}
            </span>
          </div>
        </div>
        <Badge variant="neutral" size="sm">
          0/75
        </Badge>
      </Card>
    );
  }

  const latestBall = reversed[0];
  const latestColor = COLUMN_COLORS[latestBall.letter];

  return (
    <Card padding="sm" className="p-3 sm:p-4 space-y-2.5 border-[#E2E8F0]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs min-w-0">
          <span className="font-display font-bold text-[#0F172A] truncate">
            {language === 'am' ? 'የተጠሩ ቁጥሮች' : 'Called Numbers'}
          </span>
          <Badge variant="accent" size="sm">
            {calledNumbers.length}/75 {t.calledCount}
          </Badge>
        </div>

        <span className="hidden sm:inline text-[11px] font-medium text-[#64748B]">
          {language === 'am' ? 'ዝርዝር ለማየት ቁጥሩን ይጫኑ' : 'Tap any ball for details'}
        </span>
      </div>

      {/* Prominent Latest Ball + Scrollable History Stream */}
      <div className="flex items-center gap-3 min-w-0">
        {/* Latest Ball Spotlight */}
        <button
          type="button"
          onClick={() => onSelectBall?.(latestBall)}
          className={`shrink-0 w-14 h-14 sm:w-16 sm:h-16 rounded-xl ${latestColor.bg} text-white ring-2 ring-[#7C3AED] ring-offset-2 ring-offset-white flex flex-col items-center justify-center cursor-pointer transition-transform active:scale-95 touch-manipulation shadow-[var(--shadow-sm)]`}
          title={`${t.latestCall}: ${latestBall.letter}-${latestBall.number} (#${latestBall.sequence})`}
          aria-label={`${t.latestCall}: ${latestBall.letter}-${latestBall.number}`}
        >
          <span className="text-[10px] sm:text-[11px] font-display font-bold uppercase tracking-wider leading-none opacity-95">
            {latestBall.letter}
          </span>
          <span className="text-xl sm:text-2xl font-mono tabular-nums font-extrabold leading-none mt-0.5">
            {latestBall.number}
          </span>
          <span className="text-[9px] font-mono tabular-nums opacity-85 leading-none mt-0.5">
            #{latestBall.sequence}
          </span>
        </button>

        {/* Scrollable Previous Calls Stream */}
        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-[#64748B]">
            <span className="font-display font-semibold text-[#475569]">
              {t.latestCall}:{' '}
              <strong className="font-mono tabular-nums text-[#172554]">
                {latestBall.letter}-{latestBall.number}
              </strong>
            </span>
            {reversed.length > 1 && (
              <span className="hidden sm:inline font-mono tabular-nums text-[10px]">
                {language === 'am' ? 'የቀደሙ ቁጥሮች →' : 'Recent →'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto py-0.5 admin-scrollbar">
            {reversed.slice(1).length === 0 ? (
              <span className="text-[11px] text-[#64748B] italic">
                {language === 'am' ? 'የመጀመሪያው ቁጥር ተጠርቷል።' : 'First ball called.'}
              </span>
            ) : (
              reversed.slice(1).map((ball) => {
                const colColor = COLUMN_COLORS[ball.letter];
                const isSelected = selectedNumber === ball.number;

                return (
                  <button
                    key={`${ball.number}-${ball.sequence}`}
                    type="button"
                    onClick={() => onSelectBall?.(ball)}
                    className={`shrink-0 min-w-[44px] h-11 px-1.5 rounded-lg flex flex-col items-center justify-center transition-colors cursor-pointer select-none touch-manipulation ${
                      isSelected
                        ? 'bg-[#172554] text-white font-bold ring-2 ring-[#14B8A6]'
                        : `${colColor.bg} text-white hover:opacity-90`
                    }`}
                    title={`${ball.letter}-${ball.number} (#${ball.sequence})`}
                  >
                    <span className="text-[9px] font-display font-bold uppercase leading-none opacity-90">
                      {ball.letter}
                    </span>
                    <span className="text-sm font-mono tabular-nums font-bold leading-none mt-0.5">
                      {ball.number}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </Card>
  );
});
