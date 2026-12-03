import React, { useState } from 'react';
import { Sparkles, Check } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { Button, Dialog, DialogBody } from './ui';

interface CardGenerationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onGenerate: (count: number) => Promise<boolean>;
  currentCardCount: number;
  maxCards: number;
  entryPrice: number;
}

export const CardGenerationModal: React.FC<CardGenerationModalProps> = ({
  isOpen,
  onClose,
  onGenerate,
  currentCardCount,
  maxCards,
}) => {
  const { language } = useLanguage();
  const [quantity, setQuantity] = useState<number>(1);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);

  const remainingCards = Math.max(0, maxCards - currentCardCount);
  const allowedQuantity = Math.min(quantity, remainingCards);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (allowedQuantity < 1) return;

    setIsGenerating(true);
    const success = await onGenerate(allowedQuantity);
    setIsGenerating(false);
    if (success) {
      onClose();
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={isGenerating ? () => {} : onClose}
      closeOnBackdrop={!isGenerating}
      size="sm"
      title={language === 'am' ? 'የቢንጎ ካርዶችን ፍጠር' : 'Generate Bingo Cards'}
      subtitle={language === 'am' ? 'ለጨዋታዎ ካርዶችን ያክሉ' : 'Add cards to your game selection'}
      headerIcon={<Sparkles className="w-4 h-4" />}
      footer={
        <div className="flex items-center gap-2 w-full">
          <Button
            variant="neutral"
            size="sm"
            fullWidth
            disabled={isGenerating}
            onClick={onClose}
          >
            {language === 'am' ? 'ሰርዝ' : 'Cancel'}
          </Button>
          <Button
            type="submit"
            form="generate-cards-form"
            variant="secondary"
            size="sm"
            fullWidth
            loading={isGenerating}
            disabled={isGenerating || remainingCards < 1}
            leftIcon={!isGenerating ? <Check className="w-3.5 h-3.5" /> : undefined}
          >
            {isGenerating
              ? language === 'am'
                ? 'በመፍጠር ላይ...'
                : 'Generating...'
              : language === 'am'
              ? `ፍጠር (${allowedQuantity})`
              : `Generate (${allowedQuantity})`}
          </Button>
        </div>
      }
    >
      <DialogBody>
        <form id="generate-cards-form" onSubmit={handleSubmit} className="space-y-4 text-xs text-[#475569]">
          <div className="p-3 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0] flex items-center justify-between">
            <div>
              <span className="text-[11px] text-[#64748B] font-medium block">
                {language === 'am' ? 'የአሁን ካርዶች' : 'Current Cards'}
              </span>
              <span className="font-mono tabular-nums text-sm font-bold text-[#0F172A]">
                {currentCardCount} / {maxCards}
              </span>
            </div>
            <div className="text-right">
              <span className="text-[11px] text-[#64748B] font-medium block">
                {language === 'am' ? 'የቀረው የተፈቀደ' : 'Remaining Allowed'}
              </span>
              <span className="font-mono tabular-nums text-sm font-bold text-[#14B8A6]">
                {remainingCards}
              </span>
            </div>
          </div>

          <div>
            <label className="font-display font-bold text-[#0F172A] block mb-2">
              {language === 'am'
                ? 'የሚፈጠሩትን የካርድ ብዛት ይምረጡ'
                : 'Select Number of Cards to Generate'}
            </label>
            <div className="grid grid-cols-4 gap-2">
              {[1, 2, 3, 5].map((cnt) => {
                const disabled = cnt > remainingCards;
                const active = quantity === cnt;
                return (
                  <button
                    key={cnt}
                    type="button"
                    disabled={disabled}
                    onClick={() => setQuantity(cnt)}
                    className={`min-h-[42px] rounded-lg font-mono tabular-nums font-bold text-xs transition-colors border cursor-pointer ${
                      active
                        ? 'bg-[#172554] text-white border-[#172554]'
                        : disabled
                        ? 'bg-[#F1F5F9] text-[#94A3B8] border-[#E2E8F0] cursor-not-allowed'
                        : 'bg-white hover:bg-[#eff6ff] text-[#0F172A] border-[#CBD5E1]'
                    }`}
                  >
                    +{cnt}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-3 bg-[#FFFBEB] rounded-xl border border-[#FDE68A] text-[#92400E] text-[11px] leading-relaxed">
            <p className="font-display font-bold mb-0.5">
              {language === 'am' ? 'አስፈላጊ ማስታወሻ:' : 'Important:'}
            </p>
            <p>
              {language === 'am'
                ? 'የተፈጠሩ ካርዶች ያልተመዘገቡ ሆነው ይፈጠራሉ። በጨዋታው ለመሳተፍ ጨዋታው ከመጀመሩ በፊት በእያንዳንዱ ካርድ ላይ "መዝግብ" የሚለውን መጫን አለብዎት።'
                : 'Generated cards are created as unregistered. Click "Register" on each card (or "Register All") before the game starts to participate.'}
            </p>
          </div>
        </form>
      </DialogBody>
    </Dialog>
  );
};
