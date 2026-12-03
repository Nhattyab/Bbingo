import React from 'react';
import { ShieldAlert, Star, Info } from 'lucide-react';
import { BingoCard, BingoBall } from '../types/bingo';
import { COLUMN_COLORS, getDisplayCardNumber } from '../utils/bingoRules';
import { useLanguage } from '../context/LanguageContext';
import { Badge, Button, Dialog, DialogBody } from './ui';

interface CardInspectModalProps {
  card: BingoCard | null;
  calledNumbers: BingoBall[];
  onClose: () => void;
}

export const CardInspectModal: React.FC<CardInspectModalProps> = ({
  card,
  calledNumbers,
  onClose,
}) => {
  const { t, language } = useLanguage();

  if (!card) return null;

  const calledSet = new Set(calledNumbers.map((b) => b.number));
  const columns = ['B', 'I', 'N', 'G', 'O'] as const;

  let markedCount = 0;
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      const isCenter = r === 2 && c === 2;
      if (card.marked?.[r]?.[c] || isCenter) markedCount++;
    }
  }

  return (
    <Dialog
      isOpen={Boolean(card)}
      onClose={onClose}
      size="md"
      title={`${language === 'am' ? 'የካርድ ምርመራ' : 'Card Inspector'}: #${getDisplayCardNumber(card.id)}`}
      subtitle={language === 'am' ? 'የካርድ ዝርዝር እና የ 5x5 ማትሪክስ' : 'Card details & 5x5 matrix'}
      headerIcon={<ShieldAlert className="w-5 h-5" />}
      footer={
        <Button variant="neutral" size="sm" onClick={onClose}>
          {t.close}
        </Button>
      }
    >
      <DialogBody className="space-y-3.5">
        {/* Status summary */}
        <div className="p-3 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <span className="text-[#64748B] block text-[10px] font-medium">
              {language === 'am' ? 'የባለቤት መለያ' : 'Owner ID'}
            </span>
            <span className="font-mono font-semibold text-[#0F172A]">{card.userId}</span>
          </div>

          <div className="flex items-center gap-2">
            <Badge variant="neutral" size="sm">
              {markedCount}/25 {t.sortByMarked}
            </Badge>
            {card.isBlocked ? (
              <Badge variant="danger" size="sm">
                {t.cardBlocked}
              </Badge>
            ) : card.isRegistered ? (
              <Badge variant="success" size="sm">
                {t.cardRegistered}
              </Badge>
            ) : (
              <Badge variant="warning" size="sm">
                {t.cardUnregistered}
              </Badge>
            )}
          </div>
        </div>

        {/* 5x5 Matrix */}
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
            {card.matrix.map((row, r) =>
              row.map((val, c) => {
                const isCenter = (r === 2 && c === 2) || val === 'FREE';
                const isMarked = card.marked?.[r]?.[c] ?? isCenter;
                const isCalled = typeof val === 'number' && calledSet.has(val);

                if (isCenter) {
                  return (
                    <div
                      key={`${r}-${c}`}
                      className="aspect-square rounded-lg flex flex-col items-center justify-center font-display font-bold bg-[#7C3AED] text-white ring-1 ring-[#ddd6fe]"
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
                      isMarked
                        ? 'bg-[#14B8A6] text-white font-black ring-1 ring-[#99f6e4]'
                        : isCalled
                        ? 'bg-[#1e3a8a] text-white border border-[#3b82f6]/40'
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

        <div className="text-center text-[11px] text-[#475569] font-medium flex items-center justify-center gap-1.5">
          <Info className="w-3.5 h-3.5 text-[#14B8A6] shrink-0" />
          <span>
            {language === 'am'
              ? 'ቱርኩይዝ ሴሎች በዚህ ካርድ ላይ የተመረጡትን ያሳያሉ'
              : 'Turquoise cells indicate marked squares on this card'}
          </span>
        </div>
      </DialogBody>
    </Dialog>
  );
};
