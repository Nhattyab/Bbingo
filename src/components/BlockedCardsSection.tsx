import React, { useState } from 'react';
import { ShieldAlert, ShieldCheck, ChevronDown, ChevronUp, Eye } from 'lucide-react';
import { BlockedCard } from '../types/bingo';
import { Badge, Button, Card } from './ui';

interface BlockedCardsSectionProps {
  blockedCards: BlockedCard[];
  onSelectCardId?: (cardId: string) => void;
}

export const BlockedCardsSection: React.FC<BlockedCardsSectionProps> = ({
  blockedCards,
  onSelectCardId,
}) => {
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const count = blockedCards.length;

  return (
    <Card padding="sm" className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-4 h-4" />
          </div>
          <h3 className="text-xs font-display font-bold text-[#0F172A] flex items-center gap-1.5">
            <span>Blocked Cards</span>
            <Badge variant="danger" size="sm">
              {count} {count === 1 ? 'Card' : 'Cards'}
            </Badge>
          </h3>
        </div>

        {count > 0 && (
          <Button
            variant="outline"
            size="xs"
            onClick={() => setIsExpanded(!isExpanded)}
            rightIcon={isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          >
            {isExpanded ? 'Hide' : 'Show All'}
          </Button>
        )}
      </div>

      {count === 0 ? (
        <div className="py-3 text-center text-xs text-[#64748B] bg-[#F8FAFC] rounded-xl border border-dashed border-[#CBD5E1] flex items-center justify-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[#16A34A]" />
          <span>No blocked cards in this championship game.</span>
        </div>
      ) : isExpanded ? (
        <div className="pt-2 border-t border-[#E2E8F0] space-y-2">
          <p className="text-[11px] text-[#475569]">
            Click any blocked card ID to inspect its 5x5 matrix:
          </p>
          <div className="flex flex-wrap gap-1.5">
            {blockedCards.map((b) => (
              <button
                key={b.cardId}
                type="button"
                onClick={() => onSelectCardId?.(b.cardId)}
                className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono tabular-nums font-bold text-[#991B1B] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] transition-colors cursor-pointer"
                title="Inspect blocked 5x5 card"
              >
                <span>{b.cardId}</span>
                <Eye className="w-3.5 h-3.5 text-[#DC2626]" />
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </Card>
  );
};
