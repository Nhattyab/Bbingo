import React from 'react';
import { AlertOctagon, Eye, Star } from 'lucide-react';
import { BingoCard, BingoBall } from '../../types/bingo';
import { COLUMN_COLORS } from '../../utils/bingoRules';
import { Button, Dialog, DialogBody } from '../ui';

interface CardInspectModalProps {
  card: BingoCard | null;
  calledNumbers: BingoBall[];
  onClose: () => void;
  onBlockCard: (cardId: string) => void;
  onUnblockCard: (cardId: string) => void;
}

export function CardInspectModal({
  card,
  calledNumbers,
  onClose,
  onBlockCard,
  onUnblockCard,
}: CardInspectModalProps) {
  if (!card) return null;

  const calledSet = new Set(calledNumbers.map((b) => b.number));
  const headers = ['B', 'I', 'N', 'G', 'O'] as const;

  return (
    <Dialog
      isOpen={Boolean(card)}
      onClose={onClose}
      size="md"
      title="Inspect Bingo Card"
      subtitle={`Card #${card.id}`}
      headerIcon={<Eye className="w-4 h-4" />}
      footer={
        <div className="w-full flex items-center justify-between gap-2">
          {card.isBlocked ? (
            <Button
              variant="success"
              size="sm"
              onClick={() => {
                onUnblockCard(card.id);
                onClose();
              }}
            >
              Unblock Card
            </Button>
          ) : (
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                onBlockCard(card.id);
                onClose();
              }}
            >
              Block Card
            </Button>
          )}
          <Button variant="neutral" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <DialogBody className="space-y-4">
        {card.isBlocked && (
          <div className="bg-[#fef2f2] border border-[#fecaca] rounded-xl px-3.5 py-2.5 flex items-center gap-2 text-xs text-[#991b1b] font-semibold">
            <AlertOctagon className="w-4 h-4 text-[#dc2626] shrink-0" />
            <span>Card is blocked: {card.blockReason || 'Blocked by host'}</span>
          </div>
        )}

        <div>
          <div className="grid grid-cols-5 gap-1.5 mb-2 text-center font-display font-bold text-xs text-white">
            {headers.map((h) => (
              <div key={h} className={`py-1.5 rounded-lg ${COLUMN_COLORS[h].bg}`}>
                {h}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            {card.matrix.map((row, r) =>
              row.map((val, c) => {
                const isFree = val === 'FREE';
                const isMarked = card.marked?.[r]?.[c] || isFree;
                const isCalled = isFree || calledSet.has(val as number);

                return (
                  <div
                    key={`${r}-${c}`}
                    className={`aspect-square flex flex-col items-center justify-center rounded-xl font-mono tabular-nums font-bold text-sm border transition-colors ${
                      isFree
                        ? 'bg-[#8a6e0b] border-[#735c09] text-white'
                        : isMarked
                        ? 'bg-[#8a6e0b] text-white border-[#735c09]'
                        : isCalled
                        ? 'bg-[#faf6e8] border-[#e5d8a7] text-[#5a4706]'
                        : 'bg-white border-[#e5e5e3] text-[#171717]'
                    }`}
                  >
                    {isFree ? (
                      <>
                        <Star className="w-3.5 h-3.5 fill-current" />
                        <span className="text-[8px] font-display font-bold mt-0.5">FREE</span>
                      </>
                    ) : (
                      <>
                        <span>{val}</span>
                        {isMarked && (
                          <span className="text-[8px] font-display uppercase tracking-wider font-semibold opacity-85">
                            Marked
                          </span>
                        )}
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </DialogBody>
    </Dialog>
  );
}
