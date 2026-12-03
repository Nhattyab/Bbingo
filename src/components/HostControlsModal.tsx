import React, { useState } from 'react';
import { Play, Radio, Shield, Lock, Unlock, ShieldAlert } from 'lucide-react';
import { GameSession } from '../types/bingo';
import { WINNING_RULE_LABELS } from '../utils/bingoRules';
import { Badge, Button, Card, Dialog, DialogBody, Input } from './ui';

interface HostControlsModalProps {
  isOpen: boolean;
  onClose: () => void;
  game: GameSession | null;
  onStartGame: () => void;
  onCallNextNumber: () => void;
  onToggleAutoCall: (active: boolean) => void;
  onToggleRegistration: (open: boolean) => void;
  onSaveSetup: (setup: any) => void;
  onResetGame: (title: string, rule: any, price: number, pool: number, interval: number) => void;
  onBlockCard: (cardId: string, reason: string) => void;
  onCancelGame: () => void;
}

export const HostControlsModal: React.FC<HostControlsModalProps> = ({
  isOpen,
  onClose,
  game,
  onStartGame,
  onCallNextNumber,
  onToggleAutoCall,
  onToggleRegistration,
  onBlockCard,
}) => {
  const [manualCardId, setManualCardId] = useState('');
  const [blockReason] = useState('Administrative action');

  if (!isOpen || !game) return null;

  const isRunning = game.status === 'in_progress' || game.status === 'running';

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      size="md"
      title="Host Quick Controls"
      subtitle={`Rule: ${
        game.activeWinningRule === 'not_set'
          ? 'Not Set'
          : WINNING_RULE_LABELS[game.activeWinningRule] || game.activeWinningRule
      }`}
      headerIcon={<Shield className="w-4 h-4" />}
    >
      <DialogBody className="text-xs text-[#525250]">
        {/* Status Strip */}
        <Card padding="sm" className="bg-[#fafafa] flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] text-[#737370]">Live Game Status</div>
            <div className="font-mono font-bold text-[#171717] text-xs mt-0.5">{game.gameCode}</div>
          </div>
          <Badge variant={isRunning ? 'success' : 'neutral'} className="capitalize">
            {game.status.replace(/_/g, ' ')}
          </Badge>
        </Card>

        {/* Quick Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <Button
            variant="success"
            size="md"
            fullWidth
            onClick={() => {
              onStartGame();
              onClose();
            }}
            leftIcon={<Play className="w-4 h-4 fill-current" />}
          >
            Start Game (15s)
          </Button>

          <Button
            variant="primary"
            size="md"
            fullWidth
            disabled={!isRunning}
            onClick={onCallNextNumber}
            leftIcon={<Radio className="w-4 h-4" />}
          >
            Call 1 Number
          </Button>
        </div>

        {/* Auto Caller */}
        <Card padding="sm" className="bg-[#fafafa] flex items-center justify-between gap-3">
          <div>
            <div className="font-display font-bold text-[#171717] text-xs">Auto Caller</div>
            <div className="text-[11px] text-[#737370] font-mono tabular-nums">
              Interval: {game.autoCallIntervalSeconds || 7}s
            </div>
          </div>
          <Button
            variant={game.autoCallActive ? 'danger' : 'success'}
            size="sm"
            onClick={() => onToggleAutoCall(!game.autoCallActive)}
          >
            {game.autoCallActive ? 'Stop Auto' : 'Start Auto'}
          </Button>
        </Card>

        {/* Card Registration Toggle */}
        <Card padding="sm" className="bg-[#fafafa] flex items-center justify-between gap-3">
          <div>
            <div className="font-display font-bold text-[#171717] text-xs">Card Registration</div>
            <div className="text-[11px] text-[#737370]">
              {game.registrationOpen ? 'Open for players' : 'Closed'}
            </div>
          </div>
          <Button
            variant={game.registrationOpen ? 'warning' : 'outline'}
            size="sm"
            onClick={() => onToggleRegistration(!game.registrationOpen)}
            leftIcon={
              game.registrationOpen ? (
                <Lock className="w-3.5 h-3.5" />
              ) : (
                <Unlock className="w-3.5 h-3.5" />
              )
            }
          >
            {game.registrationOpen ? 'Close Registration' : 'Open Registration'}
          </Button>
        </Card>

        {/* Block Card Form */}
        <Card padding="sm" className="bg-[#fef2f2] border-[#fecaca] space-y-2.5">
          <div className="flex items-center gap-1.5 font-display font-bold text-[#991b1b] text-xs">
            <ShieldAlert className="w-4 h-4 text-[#dc2626]" />
            <span>Block A Card</span>
          </div>
          <div className="flex items-center gap-2">
            <Input
              type="text"
              tabular
              placeholder="Card ID (e.g. CARD-1024-1)"
              value={manualCardId}
              onChange={(e) => setManualCardId(e.target.value)}
              containerClassName="flex-1"
            />
            <Button
              variant="danger"
              size="sm"
              disabled={!manualCardId.trim()}
              onClick={() => {
                if (manualCardId.trim()) {
                  onBlockCard(manualCardId.trim(), blockReason);
                  setManualCardId('');
                }
              }}
            >
              Block
            </Button>
          </div>
        </Card>
      </DialogBody>
    </Dialog>
  );
};
