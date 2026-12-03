import React from 'react';
import { Radio, Clock } from 'lucide-react';
import { BingoBall } from '../types/bingo';
import { COLUMN_COLORS, getLetterForNumber } from '../utils/bingoRules';
import { useLanguage } from '../context/LanguageContext';
import { Badge, Button, Dialog, DialogBody } from './ui';

interface NumberDetailModalProps {
  number: number | null;
  ball: BingoBall | null;
  isCalled: boolean;
  onClose: () => void;
}

export const NumberDetailModal: React.FC<NumberDetailModalProps> = ({
  number,
  ball,
  isCalled,
  onClose,
}) => {
  const { language, t } = useLanguage();

  if (number === null) return null;

  const letter = getLetterForNumber(number);
  const color = COLUMN_COLORS[letter];

  return (
    <Dialog
      isOpen={number !== null}
      onClose={onClose}
      size="sm"
      title={`${letter}-${number}`}
      subtitle={
        isCalled
          ? language === 'am'
            ? 'በአስተናጋጁ በይፋ የተጠራ ቁጥር'
            : 'Officially called by the host'
          : language === 'am'
          ? 'በዚህ ጨዋታ ገና አልተጠራም'
          : 'Not yet called in this game'
      }
      headerIcon={<Radio className="w-4 h-4" />}
      footer={
        <Button variant="neutral" size="sm" onClick={onClose}>
          {t.close}
        </Button>
      }
    >
      <DialogBody className="text-center space-y-4">
        <div
          className={`w-20 h-20 rounded-xl mx-auto flex flex-col items-center justify-center text-white border border-black/10 shadow-[var(--shadow-sm)] ${color.bg}`}
        >
          <span className="text-xs font-display font-bold uppercase opacity-95 leading-none">
            {letter}
          </span>
          <span className="text-3xl font-black font-mono tabular-nums leading-none mt-1">
            {number}
          </span>
        </div>

        <div className="flex justify-center">
          <Badge variant={isCalled ? 'success' : 'neutral'} size="md">
            {isCalled
              ? language === 'am'
                ? 'ተጠርቷል'
                : 'Called'
              : language === 'am'
              ? 'አልተጠራም'
              : 'Waiting'}
          </Badge>
        </div>

        {ball && (
          <div className="p-3 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0] text-xs text-[#475569] flex items-center justify-between gap-2">
            <span className="font-mono tabular-nums font-semibold text-[#0F172A]">
              {language === 'am' ? 'ቅደም ተከተል' : 'Sequence'}: #{ball.sequence}
            </span>
            <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#475569]">
              <Clock className="w-3.5 h-3.5 text-[#64748B]" />
              {new Date(ball.calledAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })}
            </span>
          </div>
        )}
      </DialogBody>
    </Dialog>
  );
};
