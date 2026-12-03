import React, { useState, useEffect } from 'react';
import { Archive, RotateCcw } from 'lucide-react';
import { BingoCard } from '../types/bingo';
import { getDisplayCardNumber } from '../utils/bingoRules';
import { authFetch } from '../utils/apiClient';
import { useLanguage } from '../context/LanguageContext';
import { Button, Dialog, DialogBody } from './ui';

interface SavedCardsModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  onCardRestored: (card: BingoCard) => void;
}

export const SavedCardsModal: React.FC<SavedCardsModalProps> = ({
  isOpen,
  onClose,
  userId,
  onCardRestored,
}) => {
  const { language, t } = useLanguage();
  const [cards, setCards] = useState<BingoCard[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && userId) {
      setLoading(true);
      authFetch('/api/game/cards/history')
        .then((res) => (res.ok ? res.json() : []))
        .then((data) => {
          setCards(Array.isArray(data) ? data : []);
          setLoading(false);
        })
        .catch(() => setLoading(false));
    }
  }, [isOpen, userId]);

  const handleRestore = async (cardId: string) => {
    setRestoringId(cardId);
    try {
      const res = await authFetch('/api/game/cards/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardId }),
      });
      const data = await res.json();
      if (data.success && data.card) {
        onCardRestored(data.card);
        setCards((prev) => prev.filter((c) => c.id !== cardId));
      }
    } catch {
      // Ignore
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      size="md"
      title={language === 'am' ? 'የተቀመጡ ካርዶች መዝገብ' : 'Saved Cards Archive'}
      subtitle={
        language === 'am' ? 'ቀደም ሲል የተፈጠሩ እና የተቀመጡ ካርዶች' : 'Previous and archived Bingo cards'
      }
      headerIcon={<Archive className="w-5 h-5" />}
      footer={
        <Button variant="neutral" size="sm" onClick={onClose}>
          {t.close}
        </Button>
      }
    >
      <DialogBody className="space-y-2.5 text-xs text-[#475569]">
        {loading ? (
          <div className="text-center py-8 text-[#64748B]">
            {language === 'am' ? 'የተቀመጡ ካርዶች በመጫን ላይ...' : 'Loading archived cards...'}
          </div>
        ) : cards.length === 0 ? (
          <div className="text-center py-8 text-[#64748B]">
            {language === 'am' ? 'በመዝገብዎ ውስጥ የተቀመጠ ካርድ የለም።' : 'No saved cards in your archive.'}
          </div>
        ) : (
          cards.map((card) => (
            <div
              key={card.id}
              className="p-3 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0] flex items-center justify-between gap-3"
            >
              <div>
                <span className="font-mono font-bold text-xs text-[#0F172A] block">
                  #{getDisplayCardNumber(card.id)}
                </span>
                <span className="text-[10px] text-[#64748B] font-medium">
                  {language === 'am' ? 'የተፈጠረው:' : 'Created:'} {card.cardDateString}
                </span>
              </div>
              <Button
                variant="outline"
                size="xs"
                loading={restoringId === card.id}
                onClick={() => handleRestore(card.id)}
                leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
              >
                {language === 'am' ? 'መልስ' : 'Restore'}
              </Button>
            </div>
          ))
        )}
      </DialogBody>
    </Dialog>
  );
};
