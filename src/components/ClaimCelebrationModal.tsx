import React, { useEffect } from 'react';
import { Trophy, Wallet, Calendar, Hash, CheckCircle2, ArrowRight } from 'lucide-react';
import type { PrizeCreditedNotification, Winner } from '../types/bingo';
import confetti from 'canvas-confetti';
import { getDisplayCardNumber } from '../utils/bingoRules';
import { useLanguage } from '../context/LanguageContext';
import { Badge, Button, Dialog, DialogBody } from './ui';

interface ClaimCelebrationModalProps {
  prizeNotification?: PrizeCreditedNotification | null;
  winner?: Winner | null;
  remainingCount?: number;
  onClose: () => void;
  onViewWallet?: () => void;
}

export const ClaimCelebrationModal: React.FC<ClaimCelebrationModalProps> = ({
  prizeNotification,
  winner,
  remainingCount = 0,
  onClose,
  onViewWallet,
}) => {
  const { language } = useLanguage();

  const resolvedNotification: PrizeCreditedNotification | null =
    prizeNotification ??
    (winner
      ? {
          displayName: winner.displayName,
          winningPattern: winner.winningPattern,
          prizeAmount: winner.prizeAmount,
          currency: 'ETB',
          gameCode: winner.gameCode || winner.gameId,
          cardId: winner.cardId,
          creditedAt: winner.walletCreditedAt || winner.confirmedAt || Date.now(),
          walletTransactionId: winner.walletTransactionId || winner.id,
        }
      : null);

  useEffect(() => {
    if (resolvedNotification) {
      try {
        confetti({
          particleCount: 80,
          spread: 70,
          origin: { y: 0.6 },
        });
      } catch {
        // Ignore
      }
    }
  }, [resolvedNotification?.walletTransactionId]);

  if (!resolvedNotification) return null;
  const activeNotification = resolvedNotification;

  return (
    <Dialog
      isOpen={Boolean(activeNotification)}
      onClose={onClose}
      size="sm"
      title={language === 'am' ? 'የቢንጎ ሽልማት ገቢ ሆኗል!' : 'Bingo Prize Credited'}
      subtitle={
        language === 'am'
          ? `እንኳን ደስ አለዎት፣ ${activeNotification.displayName}!`
          : `Congratulations, ${activeNotification.displayName}!`
      }
      headerIcon={<Trophy className="w-5 h-5" />}
    >
      <DialogBody className="text-center space-y-4">
        <div className="w-14 h-14 rounded-xl bg-[#172554] text-[#14B8A6] flex items-center justify-center mx-auto shadow-[var(--shadow-sm)]">
          <Trophy className="w-7 h-7 fill-current" />
        </div>

        <div className="space-y-1">
          <Badge variant="success" size="md" icon={<CheckCircle2 className="w-3.5 h-3.5" />}>
            {language === 'am' ? 'ሽልማቱ ወደ ዋሌትዎ ገቢ ሆኗል' : 'Prize Credited to Wallet'}
          </Badge>
        </div>

        <div className="p-4 bg-[#eff6ff] rounded-xl border border-[#bfdbfe] space-y-2.5">
          <span className="text-xs font-display font-semibold text-[#172554] block">
            {activeNotification.winningPattern}
          </span>
          <span className="font-mono text-2xl font-extrabold text-[#16A34A] block tabular-nums">
            +{activeNotification.prizeAmount.toFixed(2)} {activeNotification.currency}
          </span>

          <div className="pt-2.5 border-t border-[#bfdbfe] text-left space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#475569] font-medium">
                {language === 'am' ? 'የጨዋታ ኮድ' : 'Game Code'}
              </span>
              <span className="font-mono font-bold text-[#0F172A]">{activeNotification.gameCode}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#475569] font-medium">
                {language === 'am' ? 'አሸናፊ ካርድ' : 'Winning Card'}
              </span>
              <span className="font-mono font-bold text-[#7C3AED]">
                #{getDisplayCardNumber(activeNotification.cardId)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#475569] font-medium inline-flex items-center gap-1">
                <Calendar className="w-3 h-3 text-[#64748B]" />
                <span>{language === 'am' ? 'የገቢ ቀን' : 'Credit Date'}</span>
              </span>
              <span className="font-mono tabular-nums text-[#0F172A]">
                {new Date(activeNotification.creditedAt).toLocaleString()}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#475569] font-medium inline-flex items-center gap-1">
                <Hash className="w-3 h-3 text-[#64748B]" />
                <span>{language === 'am' ? 'የግብይት መለያ' : 'Tx Reference'}</span>
              </span>
              <span
                className="font-mono text-[10px] font-semibold text-[#0F172A] truncate max-w-[160px]"
                title={activeNotification.walletTransactionId}
              >
                {activeNotification.walletTransactionId}
              </span>
            </div>
          </div>
        </div>

        <div className="space-y-2 pt-1">
          {onViewWallet && (
            <Button
              variant="success"
              size="md"
              fullWidth
              onClick={() => {
                onClose();
                onViewWallet();
              }}
              leftIcon={<Wallet className="w-4 h-4" />}
              rightIcon={<ArrowRight className="w-4 h-4" />}
            >
              {language === 'am' ? 'የዋሌት መዝገብ ይመልከቱ' : 'View Wallet Ledger'}
            </Button>
          )}
          <Button variant="primary" size="md" fullWidth onClick={onClose}>
            {remainingCount > 0
              ? language === 'am'
                ? `ቀጣይ ሽልማት (${remainingCount} ቀሪ)`
                : `Next Credited Prize (${remainingCount} more)`
              : language === 'am'
              ? 'ጨዋታውን ይቀጥሉ'
              : 'Continue Playing'}
          </Button>
        </div>
      </DialogBody>
    </Dialog>
  );
};
