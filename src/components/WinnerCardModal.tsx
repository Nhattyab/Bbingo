import React from 'react';
import { Trophy, Star } from 'lucide-react';
import { Winner } from '../types/bingo';
import { COLUMN_COLORS, getDisplayCardNumber } from '../utils/bingoRules';
import { useLanguage } from '../context/LanguageContext';
import { Badge, Button, Dialog, DialogBody } from './ui';

interface WinnerCardModalProps {
  winner: Winner | null;
  onClose: () => void;
}

export const WinnerCardModal: React.FC<WinnerCardModalProps> = ({ winner, onClose }) => {
  const { t, language } = useLanguage();

  if (!winner) return null;

  const columns = ['B', 'I', 'N', 'G', 'O'] as const;
  const calledSet = new Set(winner.calledNumbersAtWin || []);
  const winningCoordSet = new Set(
    (winner.winningCoordinates || []).map(([r, c]) => `${r}-${c}`)
  );

  return (
    <Dialog
      isOpen={Boolean(winner)}
      onClose={onClose}
      size="md"
      title={`${language === 'am' ? 'አሸናፊ ካርድ' : 'Winning Card'}: #${getDisplayCardNumber(winner.cardId)}`}
      subtitle={`${winner.displayName} · ${winner.winningPattern}`}
      headerIcon={<Trophy className="w-5 h-5" />}
      footer={
        <Button variant="neutral" size="sm" onClick={onClose}>
          {t.close}
        </Button>
      }
    >
      <DialogBody className="space-y-4">
        <div className="flex items-center justify-between gap-3 p-3.5 bg-[#eff6ff] rounded-xl border border-[#bfdbfe] text-xs">
          <div>
            <span className="font-display font-semibold text-[#172554] block">
              {language === 'am' ? 'የተሸለመው ሽልማት' : 'Prize Awarded'}
            </span>
            <span className="font-mono tabular-nums text-lg font-extrabold text-[#16A34A]">
              {winner.prizeAmount.toFixed(2)} ETB
            </span>
          </div>
          <div className="text-right space-y-1">
            <Badge variant="secondary" size="sm">
              {winner.prizeCategory}
            </Badge>
            <span className="block font-mono tabular-nums text-[10px] text-[#64748B]">
              {new Date(winner.confirmedAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })}
            </span>
          </div>
        </div>

        {/* 5x5 Matrix Inspection */}
        {winner.cardMatrix ? (
          <div className="bg-[#172554] p-3 rounded-xl border border-[#1e3a8a]">
            <div className="grid grid-cols-5 gap-1.5 mb-1.5 text-center">
              {columns.map((col) => (
                <div
                  key={col}
                  className={`py-1 rounded-md font-display font-bold text-white ${COLUMN_COLORS[col].bg} text-xs`}
                >
                  {col}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {winner.cardMatrix.map((row, r) =>
                row.map((val, c) => {
                  const isCenter = (r === 2 && c === 2) || val === 'FREE';
                  const isWinningCell = winningCoordSet.has(`${r}-${c}`);
                  const isCalled = typeof val === 'number' && calledSet.has(val);

                  if (isCenter) {
                    return (
                      <div
                        key={`${r}-${c}`}
                        className={`aspect-square rounded-lg flex flex-col items-center justify-center font-display font-bold ${
                          isWinningCell
                            ? 'bg-[#16A34A] text-white ring-2 ring-[#BBF7D0]'
                            : 'bg-[#7C3AED] text-white ring-1 ring-[#ddd6fe]'
                        }`}
                      >
                        <Star className="w-3.5 h-3.5 fill-current" />
                        <span className="text-[8px] font-bold leading-none mt-0.5">
                          {t.freeSpace}
                        </span>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={`${r}-${c}`}
                      className={`aspect-square rounded-lg flex flex-col items-center justify-center text-xs font-mono tabular-nums font-bold select-none ${
                        isWinningCell
                          ? 'bg-[#16A34A] text-white font-black ring-2 ring-[#BBF7D0]'
                          : isCalled
                          ? 'bg-[#14B8A6] text-white font-bold'
                          : 'bg-[#0f172a]/55 text-slate-300/75'
                      }`}
                    >
                      <span>{val}</span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <div className="text-center py-6 text-xs text-[#64748B]">
            {language === 'am'
              ? 'የካርዱ ማትሪክስ ዝርዝር ለዚህ ያለፈ ጨዋታ አልተመዘገበም'
              : 'Card matrix details not recorded for historical game.'}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3 text-[11px] text-[#475569] font-medium">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#16A34A] inline-block" />
            {language === 'am' ? 'የአሸናፊ ቅርጽ መጋጠሚያዎች' : 'Verified winning pattern'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#14B8A6] inline-block" />
            {language === 'am' ? 'የተጠሩ ቁጥሮች' : 'Called numbers'}
          </span>
        </div>
      </DialogBody>
    </Dialog>
  );
};
