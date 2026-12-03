import React, { useState } from 'react';
import { Play, Pause, RotateCcw, Hash, AlertOctagon, Radio, AlertCircle } from 'lucide-react';
import { GameSession, BingoBall } from '../../types/bingo';
import { COLUMN_COLORS, WINNING_RULE_LABELS } from '../../utils/bingoRules';
import { Badge, Button, Card, Input } from '../ui';

interface LiveGameControlTabProps {
  game: GameSession | null;
  countdownSeconds: number;
  claimWindowSeconds: number;
  onStartGame: () => void;
  onPauseGame: () => void;
  onResumeGame: () => void;
  onStopGameRound?: () => void;
  onOpenRegistration?: () => void;
  onCloseRegistration?: () => void;
  onCallNumber: (num?: number) => void;
  onToggleAutoCall: (active: boolean) => void;
  onCancelGame: () => void;
  onResetGame: () => void;
}

export function LiveGameControlTab({
  game,
  countdownSeconds,
  claimWindowSeconds,
  onStartGame,
  onPauseGame,
  onResumeGame,
  onStopGameRound,
  onOpenRegistration,
  onCloseRegistration,
  onCallNumber,
  onToggleAutoCall,
  onCancelGame,
  onResetGame,
}: LiveGameControlTabProps) {
  const [specificNum, setSpecificNum] = useState<string>('');
  const [callWarning, setCallWarning] = useState<string | null>(null);

  if (!game) {
    return (
      <Card padding="lg" className="text-center text-xs text-[#737370]">
        Loading live game control...
      </Card>
    );
  }

  const calledMap = new Map<number, BingoBall>();
  game.calledNumbers.forEach((b) => calledMap.set(b.number, b));

  const columns: { letter: 'B' | 'I' | 'N' | 'G' | 'O'; start: number; end: number }[] = [
    { letter: 'B', start: 1, end: 15 },
    { letter: 'I', start: 16, end: 30 },
    { letter: 'N', start: 31, end: 45 },
    { letter: 'G', start: 46, end: 60 },
    { letter: 'O', start: 61, end: 75 },
  ];

  const handleManualSpecificCall = (e: React.FormEvent) => {
    e.preventDefault();
    setCallWarning(null);
    const num = parseInt(specificNum, 10);
    if (!isNaN(num) && num >= 1 && num <= 75) {
      if (calledMap.has(num)) {
        setCallWarning(`Number ${num} has already been called.`);
        return;
      }
      onCallNumber(num);
      setSpecificNum('');
    }
  };

  const isPlaying = game.status === 'in_progress' || game.status === 'running';
  const isCountingDown =
    game.status === 'pre_game_countdown' || game.status === 'starting_countdown';
  const isLiveOrCountingDown = isPlaying || isCountingDown;

  return (
    <div className="space-y-4">
      {/* Active State Countdown Banner */}
      {isCountingDown && (
        <Card padding="md" className="bg-[#fffbeb] border-[#fde68a]">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 bg-[#b45309] text-white rounded-xl flex items-center justify-center text-2xl font-mono font-bold tabular-nums shrink-0">
                {countdownSeconds}
              </div>
              <div>
                <h3 className="font-display font-bold text-sm sm:text-base text-[#171717]">
                  Pre-Game 15-Second Countdown Active
                </h3>
                <p className="text-xs text-[#92400e] mt-0.5">
                  The game is starting in 15 seconds, get ready! Winning rule:{' '}
                  {WINNING_RULE_LABELS[game.activeWinningRule] || 'Horizontal Line'}. Automatic ball calling begins after 5s buffer.
                </p>
              </div>
            </div>
            {onStopGameRound ? (
              <Button variant="danger" size="sm" onClick={onStopGameRound}>
                Stop Bingo
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={onCancelGame}>
                Cancel Countdown
              </Button>
            )}
          </div>
        </Card>
      )}

      {/* Claim Window Banner */}
      {game.claimWindowActive && (
        <Card padding="md" className="bg-[#fdf2f6] border-[#f4c4d6]">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 bg-[#ba2961] text-white rounded-xl flex items-center justify-center text-2xl font-mono font-bold tabular-nums shrink-0">
              {claimWindowSeconds}
            </div>
            <div>
              <h3 className="font-display font-bold text-sm sm:text-base text-[#171717]">
                15-Second Winner Claim Window Open
              </h3>
              <p className="text-xs text-[#8a1c47] mt-0.5">
                A valid winner has claimed. Other eligible players have{' '}
                <span className="font-mono tabular-nums font-bold">{claimWindowSeconds}s</span> to claim Bingo before the game completes.
              </p>
            </div>
          </div>
        </Card>
      )}

      {/* Primary Calling & Control Action Bar */}
      <Card padding="md" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {isLiveOrCountingDown ? (
              <>
                <Button
                  variant="warning"
                  size="sm"
                  onClick={onPauseGame}
                  leftIcon={<Pause className="w-3.5 h-3.5" />}
                >
                  Pause Game
                </Button>

                {onStopGameRound && (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={onStopGameRound}
                    leftIcon={<AlertOctagon className="w-3.5 h-3.5" />}
                  >
                    Stop Bingo
                  </Button>
                )}
              </>
            ) : game.status === 'paused' ? (
              <>
                <Button
                  variant="success"
                  size="sm"
                  onClick={onResumeGame}
                  leftIcon={<Play className="w-3.5 h-3.5 fill-current" />}
                >
                  Resume Game
                </Button>

                {onStopGameRound && (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={onStopGameRound}
                    leftIcon={<AlertOctagon className="w-3.5 h-3.5" />}
                  >
                    Stop Bingo
                  </Button>
                )}

                <Button
                  variant="outline"
                  size="sm"
                  onClick={onResetGame}
                  leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                >
                  Reset Round
                </Button>
              </>
            ) : game.status === 'stopped' ? (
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
                >
                  Reset Round
                </Button>

                {onOpenRegistration && (
                  <Button variant="success" size="sm" onClick={onOpenRegistration}>
                    Open Registration
                  </Button>
                )}
              </>
            ) : game.status === 'setup' && onOpenRegistration ? (
              <Button variant="success" size="sm" onClick={onOpenRegistration}>
                Open Registration (Stage 2)
              </Button>
            ) : game.status === 'registration_open' && onCloseRegistration ? (
              <Button variant="warning" size="sm" onClick={onCloseRegistration}>
                Close Registration (Stage 4)
              </Button>
            ) : (
              <Button
                variant="success"
                size="sm"
                onClick={onStartGame}
                disabled={game.status !== 'registration_closed'}
                leftIcon={<Play className="w-3.5 h-3.5 fill-current" />}
              >
                Start Game (Stage 5)
              </Button>
            )}

            <Button
              variant="primary"
              size="sm"
              onClick={() => onCallNumber()}
              disabled={!isLiveOrCountingDown}
              leftIcon={<Hash className="w-3.5 h-3.5" />}
            >
              Call Next Ball
            </Button>

            <Button
              variant={game.autoCallActive ? 'danger' : 'neutral'}
              size="sm"
              onClick={() => onToggleAutoCall(!game.autoCallActive)}
              disabled={!isPlaying && game.status !== 'paused'}
              leftIcon={<Radio className="w-3.5 h-3.5" />}
            >
              {game.autoCallActive ? 'Stop Auto' : `Auto Caller (${game.autoCallIntervalSeconds || 7}s)`}
            </Button>
          </div>

          {/* Specific Manual Ball Calling Form */}
          <form onSubmit={handleManualSpecificCall} className="flex items-center gap-2">
            <Input
              type="number"
              min={1}
              max={75}
              tabular
              value={specificNum}
              onChange={(e) => {
                setSpecificNum(e.target.value);
                if (callWarning) setCallWarning(null);
              }}
              placeholder="Call # (1-75)"
              disabled={game.status !== 'in_progress'}
              containerClassName="w-32"
            />
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              disabled={game.status !== 'in_progress' || !specificNum}
            >
              Call
            </Button>
          </form>
        </div>
      </Card>

      {callWarning && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl bg-[#fffbeb] border border-[#fde68a] text-[#92400e] text-xs font-medium flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#b45309] shrink-0" />
            <span>{callWarning}</span>
          </div>
          <Button variant="ghost" size="xs" onClick={() => setCallWarning(null)}>
            Dismiss
          </Button>
        </div>
      )}

      {/* 75-Ball Master Grid View */}
      <Card padding="md" className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="font-display font-bold text-xs text-[#171717]">
              75-Ball Master Matrix
            </h3>
            {game.currentNumber && (
              <Badge variant="secondary">
                Latest: {game.currentNumber.letter}-{game.currentNumber.number}
              </Badge>
            )}
          </div>
          <span className="font-mono tabular-nums text-xs text-[#737370]">
            {game.calledNumbers.length} / 75 Balls Called
          </span>
        </div>

        <div className="space-y-1.5 sm:space-y-2 w-full min-w-0">
          {columns.map(({ letter, start, end }) => {
            const numbers: number[] = [];
            for (let i = start; i <= end; i++) numbers.push(i);
            const colColor = COLUMN_COLORS[letter];

            return (
              <div key={letter} className="flex items-center gap-1 sm:gap-2 w-full min-w-0">
                <div
                  className={`w-6 h-6 sm:w-7 sm:h-7 rounded-md flex items-center justify-center font-display font-bold text-[10px] sm:text-xs text-white ${colColor.bg} shrink-0`}
                >
                  {letter}
                </div>
                <div className="grid grid-cols-15 gap-[2px] sm:gap-1.5 flex-1 min-w-0">
                  {numbers.map((num) => {
                    const isCalled = calledMap.has(num);
                    const isLatest = game.currentNumber?.number === num;

                    return (
                      <button
                        key={num}
                        type="button"
                        onClick={() => {
                          if (!isCalled && game.status === 'in_progress') {
                            onCallNumber(num);
                          }
                        }}
                        className={`min-h-[28px] sm:h-8 rounded sm:rounded-md text-[9px] sm:text-xs font-mono tabular-nums font-bold flex items-center justify-center transition-colors select-none p-0 min-w-0 ${
                          isLatest
                            ? 'bg-[#ba2961] text-white ring-2 ring-[#171717]'
                            : isCalled
                            ? 'bg-[#8a6e0b] text-white'
                            : 'bg-[#ededed] text-[#525250] hover:bg-[#e2e2e2] hover:text-[#171717] cursor-pointer'
                        }`}
                      >
                        {num}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
