import React, { useMemo } from 'react';
import { BingoBall, BingoColumn } from '../types/bingo';
import { COLUMN_COLORS } from '../utils/bingoRules';
import { useLanguage } from '../context/LanguageContext';

interface BingoBoard75Props {
  calledNumbers: BingoBall[];
  latestBall: BingoBall | null;
  onNumberClick?: (number: number) => void;
  isHost?: boolean;
  gameStatus?: string;
  onStartGame?: () => void;
  onCallNext?: () => void;
  onToggleAutoCall?: () => void;
  autoCallActive?: boolean;
}

const COLUMNS: { col: BingoColumn; numbers: number[] }[] = [
  { col: 'B', numbers: Array.from({ length: 15 }, (_, i) => i + 1) },
  { col: 'I', numbers: Array.from({ length: 15 }, (_, i) => i + 16) },
  { col: 'N', numbers: Array.from({ length: 15 }, (_, i) => i + 31) },
  { col: 'G', numbers: Array.from({ length: 15 }, (_, i) => i + 46) },
  { col: 'O', numbers: Array.from({ length: 15 }, (_, i) => i + 61) },
];

export const BingoBoard75: React.FC<BingoBoard75Props> = React.memo(({
  calledNumbers,
  latestBall,
  onNumberClick,
}) => {
  const { t } = useLanguage();
  const calledSet = useMemo(
    () => new Set(calledNumbers.map((b) => b.number)),
    [calledNumbers]
  );
  const latestNum = latestBall?.number;

  return (
    <div className="bg-[#172554] text-white rounded-xl p-2.5 sm:p-3.5 border border-[#1e3a8a] space-y-2.5 w-full min-w-0 shadow-[var(--shadow-xs)]">
      <div className="flex items-center justify-between gap-2">
        <div className="font-display text-xs font-bold text-slate-100 uppercase tracking-wider flex items-center gap-2">
          <span>{t.masterBoardTitle}</span>
        </div>
        <span className="font-mono tabular-nums text-[11px] font-semibold bg-[#0f172a]/50 text-[#5eead4] border border-[#14B8A6]/40 px-2 py-0.5 rounded-md shrink-0">
          {calledNumbers.length}/75 {t.calledCount}
        </span>
      </div>

      <div className="space-y-1.5 w-full min-w-0">
        {COLUMNS.map(({ col, numbers }) => {
          const colTheme = COLUMN_COLORS[col];

          return (
            <div key={col} className="flex items-center gap-1.5 w-full min-w-0">
              {/* Column Letter Badge */}
              <div
                className={`w-5 h-5 sm:w-6 sm:h-6 rounded-md flex items-center justify-center font-display font-bold text-[10px] sm:text-xs text-white ${colTheme.bg} shrink-0`}
              >
                {col}
              </div>

              {/* Row of 15 numbers in column */}
              <div className="grid grid-cols-15 gap-[2px] sm:gap-1 flex-1 min-w-0">
                {numbers.map((num) => {
                  const isCalled = calledSet.has(num);
                  const isLatest = num === latestNum;

                  return (
                    <button
                      key={num}
                      type="button"
                      onClick={() => onNumberClick?.(num)}
                      className={`min-h-[28px] sm:min-h-[30px] rounded-[3px] sm:rounded-md font-mono tabular-nums text-[9px] sm:text-[11px] font-semibold flex items-center justify-center transition-colors select-none cursor-pointer p-0 min-w-0 ${
                        isLatest
                          ? 'bg-[#7C3AED] text-white font-bold ring-1 sm:ring-2 ring-white'
                          : isCalled
                          ? 'bg-[#14B8A6] text-white font-bold'
                          : 'bg-[#0f172a]/55 text-slate-300/75 hover:bg-[#1e3a8a] hover:text-white'
                      }`}
                      title={`Number ${num}${isCalled ? ' (Called)' : ''}`}
                    >
                      {num}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
});
