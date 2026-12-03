import React from 'react';
import { Trophy, Award, Eye } from 'lucide-react';
import { Winner } from '../types/bingo';
import { Badge, Card } from './ui';

interface WinnersSectionProps {
  winners: Winner[];
  onSelectWinnerCard: (winner: Winner) => void;
}

export const WinnersSection: React.FC<WinnersSectionProps> = ({
  winners,
  onSelectWinnerCard,
}) => {
  return (
    <Card padding="sm" className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-[#eff6ff] border border-[#bfdbfe] text-[#172554] flex items-center justify-center shrink-0">
            <Trophy className="w-4 h-4" />
          </div>
          <div className="flex items-center gap-1.5 text-xs font-display font-bold text-[#0F172A]">
            <span>Game Winners</span>
            {winners.length > 0 && (
              <Badge variant="primary" size="sm">
                {winners.length}
              </Badge>
            )}
          </div>
        </div>
        {winners.length > 0 && (
          <span className="text-[11px] text-[#64748B]">Click card ID to inspect</span>
        )}
      </div>

      {winners.length === 0 ? (
        <div className="py-3 text-center text-xs text-[#64748B] bg-[#F8FAFC] rounded-xl border border-dashed border-[#CBD5E1]">
          No confirmed winners yet in this game session.
        </div>
      ) : (
        <div className="space-y-2 pt-2 border-t border-[#E2E8F0]">
          {winners.map((w) => (
            <div
              key={w.id}
              className="p-2.5 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0] flex items-center justify-between gap-2 text-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[#172554] text-[#14B8A6] flex items-center justify-center shrink-0">
                  <Award className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-display font-bold text-[#0F172A] truncate">
                      {w.displayName}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectWinnerCard(w)}
                      className="min-h-[28px] inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono tabular-nums text-[11px] font-bold text-[#172554] bg-white border border-[#bfdbfe] hover:bg-[#eff6ff] transition-colors cursor-pointer"
                      title="Inspect winning 5x5 card"
                    >
                      <span>{w.cardId}</span>
                      <Eye className="w-3 h-3 text-[#7C3AED]" />
                    </button>
                  </div>
                  <div className="text-[11px] text-[#64748B] truncate mt-0.5 font-mono tabular-nums">
                    {w.winningPattern} ·{' '}
                    {new Date(w.confirmedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </div>
                </div>
              </div>

              <div className="text-right shrink-0">
                <span className="font-mono tabular-nums font-bold text-xs text-[#16A34A] block">
                  +{w.prizeAmount.toFixed(2)} ETB
                </span>
                <span className="text-[10px] text-[#64748B] block">{w.prizeCategory}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
};
