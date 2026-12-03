import React from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  CreditCard,
  Hash,
  AlertTriangle,
  ArrowRight,
  Radio,
  Sparkles,
  DollarSign,
} from 'lucide-react';
import { GameSession, AuditLogEntry } from '../../types/bingo';
import { WINNING_RULE_LABELS } from '../../utils/bingoRules';
import { Badge, Button, Card } from '../ui';

interface OverviewTabProps {
  game: GameSession | null;
  auditLogs: AuditLogEntry[];
  registeredCardsCount: number;
  totalCardsCount: number;
  pendingClaimsCount: number;
  onNavigate: (tab: any) => void;
  onStartGame: () => void;
  onPauseGame: () => void;
  onResumeGame: () => void;
  onStopGameRound?: () => void;
  onOpenRegistration?: () => void;
  onCloseRegistration?: () => void;
  onCallNumber: () => void;
  onToggleAutoCall: (active: boolean) => void;
  onToggleRegistration: (open: boolean) => void;
  onResetGame: () => void;
  countdownSeconds: number;
  claimWindowSeconds: number;
}

export function OverviewTab({
  game,
  auditLogs,
  registeredCardsCount,
  totalCardsCount,
  pendingClaimsCount,
  onNavigate,
  onStartGame,
  onPauseGame,
  onResumeGame,
  onStopGameRound,
  onOpenRegistration,
  onCloseRegistration,
  onCallNumber,
  onToggleAutoCall,
  onResetGame,
}: OverviewTabProps) {
  if (!game) {
    return (
      <Card padding="lg" className="text-center text-xs text-[#737370]">
        Loading overview...
      </Card>
    );
  }

  const calledCount = game.calledNumbers.length;
  const progressPercent = Math.round((calledCount / 75) * 100);
  const statusVariant =
    game.status === 'in_progress' || game.status === 'running'
      ? 'success'
      : game.status === 'paused' || game.status === 'stopped'
      ? 'warning'
      : 'neutral';

  return (
    <div className="space-y-4">
      {/* 4 Top KPI Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <Card padding="sm" className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <span className="text-[11px] font-display font-semibold text-[#737370] block">
              Game Status
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant={statusVariant} className="capitalize">
                {game.status.replace(/_/g, ' ')}
              </Badge>
              <span className="font-mono text-xs font-bold text-[#8a6e0b] bg-[#faf6e8] px-2 py-0.5 rounded border border-[#e5d8a7]">
                {game.gameCode}
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs text-[#525250] flex-wrap font-mono tabular-nums">
              <span>Entry ${(game.entryPrice ?? 0).toFixed(2)}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#15803d] font-semibold">
                Pool ${(game.totalPrizePool ?? 0).toFixed(2)}
              </span>
            </div>
          </div>
          <div className="w-9 h-9 rounded-lg bg-[#faf6e8] border border-[#e5d8a7] text-[#8a6e0b] flex items-center justify-center shrink-0">
            <Radio className="w-4 h-4" />
          </div>
        </Card>

        <Card padding="sm" className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="text-[11px] font-display font-semibold text-[#737370] block">
              Registered Cards
            </span>
            <div className="text-xl font-bold text-[#171717] mt-1 font-mono tabular-nums">
              {registeredCardsCount}{' '}
              <span className="text-xs text-[#737370] font-normal">/ {totalCardsCount}</span>
            </div>
            <span className="text-[11px] text-[#737370] mt-0.5 block">
              {game.registrationOpen ? 'Registration open' : 'Registration closed'}
            </span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-[#f0fdf4] border border-[#bbf7d0] text-[#15803d] flex items-center justify-center shrink-0">
            <CreditCard className="w-4 h-4" />
          </div>
        </Card>

        <Card padding="sm" className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="text-[11px] font-display font-semibold text-[#737370] block">
              Balls Called
            </span>
            <div className="text-xl font-bold text-[#171717] mt-1 font-mono tabular-nums">
              {calledCount}{' '}
              <span className="text-xs text-[#737370] font-normal">/ 75 ({progressPercent}%)</span>
            </div>
            <span className="text-[11px] text-[#737370] mt-0.5 block">
              {game.autoCallActive ? 'Auto caller active' : 'Manual draw mode'}
            </span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-[#fdf2f6] border border-[#f4c4d6] text-[#ba2961] flex items-center justify-center shrink-0">
            <Hash className="w-4 h-4" />
          </div>
        </Card>

        <Card padding="sm" className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="text-[11px] font-display font-semibold text-[#737370] block">
              Cash Registered
            </span>
            <div className="text-xl font-bold text-[#15803d] mt-1 font-mono tabular-nums">
              ${(registeredCardsCount * (game.entryPrice ?? 0)).toFixed(2)}
            </div>
            <div className="flex items-center gap-2 mt-0.5 text-[11px] text-[#737370] font-mono tabular-nums">
              <span>
                {registeredCardsCount} × ${(game.entryPrice ?? 0).toFixed(2)}
              </span>
              {pendingClaimsCount > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('claims')}
                  className="text-[#b45309] font-display font-semibold hover:underline cursor-pointer"
                >
                  · {pendingClaimsCount} claim(s)
                </button>
              )}
            </div>
          </div>
          <div className="w-9 h-9 rounded-lg bg-[#f0fdf4] border border-[#bbf7d0] text-[#15803d] flex items-center justify-center shrink-0">
            <DollarSign className="w-4 h-4" />
          </div>
        </Card>
      </div>

      {/* Main Control Strip */}
      <Card padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-bold text-sm text-[#171717] flex items-center gap-2">
              <span className="font-mono">{game.gameCode}</span>
              <span className="text-[#737370] font-normal text-xs">· Round Control</span>
            </h3>
            <p className="text-xs text-[#525250] mt-0.5">
              Rule:{' '}
              <span className="font-semibold text-[#171717]">
                {game.activeWinningRule === 'not_set'
                  ? 'Not Set'
                  : WINNING_RULE_LABELS[game.activeWinningRule]}
              </span>{' '}
              · Individual:{' '}
              <span className="font-mono tabular-nums">
                ${(game.individualPrize ?? 0).toFixed(2)}
              </span>{' '}
              · Pool:{' '}
              <span className="font-mono tabular-nums font-semibold text-[#15803d]">
                ${(game.totalPrizePool ?? 0).toFixed(2)}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Stage 1: Unconfigured Game */}
            {game.status === 'next_game' && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => onNavigate('setup')}
                leftIcon={<Sparkles className="w-3.5 h-3.5" />}
              >
                Configure Game (Stage 1)
              </Button>
            )}

            {/* Stage 2: Setup Complete -> Open Registration */}
            {game.status === 'setup' && onOpenRegistration && (
              <Button
                variant="success"
                size="sm"
                onClick={onOpenRegistration}
                leftIcon={<CreditCard className="w-3.5 h-3.5" />}
              >
                Open Registration (Stage 2)
              </Button>
            )}

            {/* Stage 3: Registration Open -> Close Registration */}
            {game.status === 'registration_open' && onCloseRegistration && (
              <Button variant="warning" size="sm" onClick={onCloseRegistration}>
                Close Registration (Stage 4)
              </Button>
            )}

            {/* Stage 4: Registration Closed -> Start Game */}
            {game.status === 'registration_closed' && (
              <>
                <Button
                  variant="success"
                  size="sm"
                  onClick={onStartGame}
                  leftIcon={<Play className="w-3.5 h-3.5 fill-current" />}
                >
                  Start Game (Stage 5)
                </Button>
                {onOpenRegistration && (
                  <Button variant="outline" size="sm" onClick={onOpenRegistration}>
                    Re-open Registration
                  </Button>
                )}
              </>
            )}

            {/* Active Running Gameplay */}
            {(game.status === 'running' || game.status === 'in_progress') && (
              <>
                <Button
                  variant="warning"
                  size="sm"
                  onClick={onPauseGame}
                  leftIcon={<Pause className="w-3.5 h-3.5" />}
                >
                  Pause
                </Button>

                {onStopGameRound && (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={onStopGameRound}
                    leftIcon={<AlertTriangle className="w-3.5 h-3.5" />}
                  >
                    Stop Bingo
                  </Button>
                )}

                <Button
                  variant="primary"
                  size="sm"
                  onClick={onCallNumber}
                  leftIcon={<Hash className="w-3.5 h-3.5" />}
                >
                  Call Ball
                </Button>

                <Button
                  variant={game.autoCallActive ? 'danger' : 'neutral'}
                  size="sm"
                  onClick={() => onToggleAutoCall(!game.autoCallActive)}
                  leftIcon={<Radio className="w-3.5 h-3.5" />}
                >
                  {game.autoCallActive ? 'Stop Auto' : 'Auto Caller'}
                </Button>
              </>
            )}

            {/* Paused or Stopped State */}
            {(game.status === 'paused' || game.status === 'stopped') && (
              <>
                <Button
                  variant="success"
                  size="sm"
                  onClick={onResumeGame}
                  leftIcon={<Play className="w-3.5 h-3.5 fill-current" />}
                >
                  Resume Game
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={onResetGame}
                  leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                  title="Reset Round"
                >
                  Reset Round
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Progress Bar */}
        <div>
          <div className="flex justify-between text-xs text-[#737370] mb-1.5">
            <span>Tournament Ball Progress</span>
            <span className="font-mono tabular-nums font-bold text-[#171717]">
              {calledCount} / 75 balls
            </span>
          </div>
          <div className="w-full h-2 bg-[#ededed] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#8a6e0b] rounded-full transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      </Card>

      {/* Recent Audit Logs Strip */}
      <Card padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-display font-bold text-xs text-[#171717]">Recent System Events</h4>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => onNavigate('audit-logs')}
            rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
          >
            View All Logs
          </Button>
        </div>

        {auditLogs.length === 0 ? (
          <div className="py-6 text-center text-xs text-[#737370] bg-[#fafafa] rounded-xl border border-dashed border-[#d1d1ce]">
            No system events logged yet.
          </div>
        ) : (
          <div className="divide-y divide-[#e5e5e3] border border-[#e5e5e3] rounded-xl overflow-hidden bg-[#fafafa]">
            {auditLogs.slice(0, 5).map((log) => (
              <div key={log.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="font-display font-semibold text-xs text-[#171717] block truncate">
                    {log.action}
                  </span>
                  <span className="text-[11px] text-[#525250] block truncate">{log.details}</span>
                </div>
                <span className="text-[11px] text-[#737370] font-mono tabular-nums shrink-0">
                  {new Date(log.timestamp).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
