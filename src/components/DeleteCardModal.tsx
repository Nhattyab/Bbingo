import React from 'react';
import { Trash2, AlertTriangle } from 'lucide-react';
import { BingoCard } from '../types/bingo';
import { getDisplayCardNumber } from '../utils/bingoRules';
import { useLanguage } from '../context/LanguageContext';
import { Button, Dialog, DialogBody } from './ui';

interface DeleteCardModalProps {
  card: BingoCard | null;
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (cardId: string) => Promise<void>;
  isDeleting: boolean;
}

export const DeleteCardModal: React.FC<DeleteCardModalProps> = ({
  card,
  isOpen,
  onClose,
  onConfirm,
  isDeleting,
}) => {
  const { language } = useLanguage();

  if (!card) return null;

  return (
    <Dialog
      isOpen={isOpen}
      onClose={isDeleting ? () => {} : onClose}
      closeOnBackdrop={!isDeleting}
      size="sm"
      title={language === 'am' ? 'የቢንጎ ካርድ ይሰረዝ?' : 'Delete Bingo Card?'}
      subtitle={language === 'am' ? 'ካርዱን እስከመጨረሻው የማጥፋት ማረጋገጫ' : 'Confirm permanent card removal'}
      headerIcon={<Trash2 className="w-4 h-4 text-[#DC2626]" />}
      footer={
        <div className="flex items-center gap-2 w-full">
          <Button
            variant="neutral"
            size="sm"
            fullWidth
            disabled={isDeleting}
            onClick={onClose}
          >
            {language === 'am' ? 'ሰርዝ' : 'Cancel'}
          </Button>
          <Button
            variant="danger"
            size="sm"
            fullWidth
            loading={isDeleting}
            disabled={isDeleting}
            leftIcon={!isDeleting ? <Trash2 className="w-3.5 h-3.5" /> : undefined}
            onClick={() => onConfirm(card.id)}
          >
            {isDeleting
              ? language === 'am'
                ? 'በመሰረዝ ላይ...'
                : 'Deleting...'
              : language === 'am'
              ? 'መሰረዝን አረጋግጥ'
              : 'Confirm Delete'}
          </Button>
        </div>
      }
    >
      <DialogBody className="space-y-4 text-xs text-[#475569]">
        <div className="text-center p-3.5 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0]">
          <span className="text-[11px] text-[#64748B] font-medium block mb-1.5">
            {language === 'am' ? 'የካርድ መለያ:' : 'Target Card ID:'}
          </span>
          <span className="font-mono tabular-nums text-base font-bold text-[#0F172A] bg-white px-3 py-1 rounded-lg border border-[#E2E8F0] inline-block">
            #{getDisplayCardNumber(card.id)}
          </span>
        </div>

        <div className="p-3.5 bg-[#FFFBEB] rounded-xl border border-[#FDE68A] flex items-start gap-2.5 text-[#92400E]">
          <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
          <div className="text-[11px] leading-relaxed">
            {card.isRegistered ? (
              <p>
                {language === 'am'
                  ? 'ይህ ካርድ በአሁኑ ጊዜ ለጨዋታው ተመዝግቧል። መሰረዝ ይህንን ካርድ ከአሁኑ ክፍለ-ጊዜ ያስወጣዋል እንዲሁም ከተሳታፊ ካርዶችዎ ይቀንሳል።'
                  : 'This card is currently registered for the game. Deleting it will remove it from the current game session and deduct it from your active cards.'}
              </p>
            ) : (
              <p>
                {language === 'am'
                  ? 'ይህ ካርድ አልተመዘገበም። መሰረዝ ከምርጫዎችዎ ውስጥ እስከመጨረሻው ያስወግደዋል።'
                  : 'This card is unregistered. Deleting it will permanently remove it from your selection.'}
              </p>
            )}
          </div>
        </div>
      </DialogBody>
    </Dialog>
  );
};
