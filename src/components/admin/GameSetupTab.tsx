import React, { useState, useEffect } from 'react';
import {
  Save,
  RotateCcw,
  Lock,
  AlertCircle,
  CheckCircle,
  DoorOpen,
  DoorClosed,
  AlertTriangle,
} from 'lucide-react';
import { GameSession, WinningPattern } from '../../types/bingo';
import { Badge, Button, Card, Input } from '../ui';

interface GameSetupTabProps {
  game: GameSession | null;
  onSaveSetup: (setup: any) => Promise<void>;
  onResetGame: (config?: any) => Promise<void>;
  onOpenRegistration?: () => Promise<void>;
  onCloseRegistration?: () => Promise<void>;
}

export function GameSetupTab({
  game,
  onSaveSetup,
  onResetGame,
  onOpenRegistration,
  onCloseRegistration,
}: GameSetupTabProps) {
  const [title, setTitle] = useState(game?.title || '10:20 BINGO Championship');
  const [gameCode, setGameCode] = useState(game?.gameCode || '10:20-BINGO-101');
  const [activeRule, setActiveRule] = useState<WinningPattern>(
    game?.activeWinningRule && game.activeWinningRule !== 'not_set'
      ? game.activeWinningRule
      : 'horizontal_line'
  );
  const [entryPrice, setEntryPrice] = useState(game?.entryPrice?.toString() || '1.00');
  const [prizePool, setPrizePool] = useState(
    game?.totalPrizePool !== undefined ? game.totalPrizePool.toString() : ''
  );
  const [interval, setInterval] = useState(game?.autoCallIntervalSeconds?.toString() || '7');
  const [saving, setSaving] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [message, setMessage] = useState<{
    text: string;
    type: 'success' | 'error' | 'warning';
  } | null>(null);

  useEffect(() => {
    if (game) {
      if (game.title) setTitle(game.title);
      if (game.gameCode) setGameCode(game.gameCode);
      if (game.activeWinningRule && game.activeWinningRule !== 'not_set') {
        setActiveRule(game.activeWinningRule);
      }
      if (game.entryPrice !== undefined) setEntryPrice(game.entryPrice.toString());
      if (game.totalPrizePool !== undefined) setPrizePool(game.totalPrizePool.toString());
      if (game.autoCallIntervalSeconds !== undefined) {
        setInterval(game.autoCallIntervalSeconds.toString());
      }
    }
  }, [game]);

  const isLocked = Boolean(
    game?.isRuleLocked || (game && game.status !== 'next_game' && game.status !== 'setup')
  );

  const isFormConfigured = Boolean(
    activeRule !== 'not_set' &&
      gameCode.trim() &&
      prizePool.trim() !== '' &&
      !isNaN(parseFloat(prizePool)) &&
      parseFloat(prizePool) >= 0
  );

  const isConfigured = Boolean(
    isFormConfigured ||
      (game &&
        game.activeWinningRule !== 'not_set' &&
        game.title &&
        game.gameCode &&
        game.totalPrizePool !== undefined &&
        !isNaN(game.totalPrizePool) &&
        game.totalPrizePool >= 0)
  );

  const isPlayActive =
    game?.status === 'starting_countdown' ||
    game?.status === 'pre_game_countdown' ||
    game?.status === 'running' ||
    game?.status === 'in_progress' ||
    game?.status === 'claim_review';

  const canOpenRegistration = Boolean(isConfigured && !game?.registrationOpen && !isPlayActive);
  const canCloseRegistration = Boolean(game?.registrationOpen);

  const handleOpenRegistrationClick = async () => {
    setMessage(null);
    if (!isConfigured) {
      setMessage({
        text: 'Registration can open only after the game has been configured correctly. Please configure and save title, game code, winning rule, and prize pool first.',
        type: 'error',
      });
      return;
    }

    if (!onOpenRegistration) return;
    setActionLoading(true);
    try {
      if (!isLocked) {
        await onSaveSetup({
          title: title.trim(),
          gameCode: gameCode.trim().toUpperCase(),
          activeWinningRule: activeRule,
          individualPrize: parseFloat(prizePool) || 0,
          totalPrizePool: parseFloat(prizePool) || 0,
          entryPrice: parseFloat(entryPrice) || 0,
          autoCallIntervalSeconds: parseInt(interval, 10) || 7,
        });
      }
      await onOpenRegistration();
      setMessage({
        text: `Registration opened successfully for ${gameCode}! Card registration is now active and game configuration is locked.`,
        type: 'success',
      });
    } catch (err: any) {
      setMessage({
        text: err.message || 'Failed to open registration.',
        type: 'error',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleCloseRegistrationClick = async () => {
    setMessage(null);
    if (!onCloseRegistration) return;
    setActionLoading(true);
    try {
      await onCloseRegistration();
      setMessage({
        text: `Registration closed successfully for ${gameCode}. Players can no longer register cards. Ready to start game.`,
        type: 'success',
      });
    } catch (err: any) {
      setMessage({
        text: err.message || 'Failed to close registration.',
        type: 'error',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleAuthorizedCorrectionReset = async () => {
    setActionLoading(true);
    setMessage(null);
    try {
      await onResetGame({
        reason: 'Authorized host rule correction before tournament start',
        skipConfirm: true,
      });
      setMessage({
        text: 'Game configuration has been reset and unlocked. Registration is closed. Please update settings and save before reopening registration.',
        type: 'warning',
      });
    } catch (err: any) {
      setMessage({
        text: err.message || 'Failed to reset configuration.',
        type: 'error',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked) {
      setMessage({
        text: 'Game setup is locked because registration has opened.',
        type: 'error',
      });
      return;
    }

    if (!gameCode.trim()) {
      setMessage({ text: 'Unique game code is required.', type: 'error' });
      return;
    }
    if (!activeRule || activeRule === 'not_set') {
      setMessage({ text: 'Please select a winning rule.', type: 'error' });
      return;
    }

    const totalNum = parseFloat(prizePool);
    if (isNaN(totalNum) || totalNum < 0) {
      setMessage({ text: 'Total prize pool must be a valid number (0 or greater).', type: 'error' });
      return;
    }

    setSaving(true);
    setMessage(null);
    try {
      await onSaveSetup({
        title: '75-Ball Bingo',
        gameCode: gameCode.trim().toLowerCase(),
        activeWinningRule: activeRule,
        individualPrize: totalNum,
        totalPrizePool: totalNum,
        entryPrice: parseFloat(entryPrice) || 0,
        autoCallIntervalSeconds: parseInt(interval, 10) || 7,
      });
      setMessage({
        text: 'Championship game configured successfully! Click "Open Registration" to start accepting cards.',
        type: 'success',
      });
    } catch (err: any) {
      setMessage({ text: err.message || 'Failed to save configuration.', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const rules: { id: WinningPattern; label: string; desc: string }[] = [
    {
      id: 'horizontal_line',
      label: 'Horizontal Line',
      desc: 'Any complete row (5 squares including Free space)',
    },
    {
      id: 'vertical_line',
      label: 'Vertical Line',
      desc: 'Any complete column (5 squares including Free space)',
    },
    {
      id: 'diagonal_line',
      label: 'Diagonal Line',
      desc: 'Corner to corner line (5 squares including Free space)',
    },
    {
      id: 'four_corners',
      label: 'Four Corners',
      desc: 'All 4 outer corner squares (Top-Left, Top-Right, Bottom-Left, Bottom-Right)',
    },
    {
      id: 'blackout',
      label: 'Full Card / Blackout',
      desc: 'All 25 squares on the card',
    },
  ];

  return (
    <div className="max-w-4xl space-y-4">
      {/* 1. REGISTRATION CONTROLS CARD */}
      <Card padding="md" className="space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-display font-bold text-sm text-[#171717]">
                Registration Controls
              </h3>
              <Badge variant={game?.registrationOpen ? 'success' : 'neutral'}>
                {game?.registrationOpen ? 'Registration: OPEN' : 'Registration: CLOSED'}
              </Badge>
            </div>
            <p className="text-xs text-[#737370]">
              Registration can open only after the game has been configured correctly. Closing registration prevents all new registrations.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="success"
              size="sm"
              loading={actionLoading && canOpenRegistration}
              disabled={actionLoading || !canOpenRegistration}
              onClick={handleOpenRegistrationClick}
              leftIcon={<DoorOpen className="w-4 h-4" />}
              title={
                !isConfigured
                  ? 'Registration can open only after the game has been configured correctly.'
                  : game?.registrationOpen
                  ? 'Registration is already open.'
                  : 'Open Registration'
              }
            >
              Open Registration
            </Button>

            <Button
              variant="warning"
              size="sm"
              loading={actionLoading && canCloseRegistration}
              disabled={actionLoading || !canCloseRegistration}
              onClick={handleCloseRegistrationClick}
              leftIcon={<DoorClosed className="w-4 h-4" />}
              title={
                !game?.registrationOpen ? 'Registration is already closed.' : 'Close Registration'
              }
            >
              Close Registration
            </Button>
          </div>
        </div>

        <div className="text-xs text-[#525250] bg-[#fafafa] px-3.5 py-2.5 rounded-xl border border-[#e5e5e3] flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2 flex-wrap">
            <span>
              Current Status:{' '}
              <strong className="text-[#171717] uppercase font-mono">
                {game?.status ? game.status.replace(/_/g, ' ') : 'UNKNOWN'}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Registered Cards:{' '}
              <strong className="text-[#171717] font-mono tabular-nums">
                {game?.registeredPlayersCount ?? 0}
              </strong>
            </span>
          </span>
          {game?.registrationOpen ? (
            <span className="text-[#15803d] font-semibold">
              Eligible players may register cards
            </span>
          ) : (
            <span className="text-[#737370]">New card registrations are blocked</span>
          )}
        </div>
      </Card>

      {/* 2. GAME SETUP & LOCK PANEL */}
      <Card padding="md" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#e5e5e3] pb-3.5">
          <div>
            <h3 className="font-display font-bold text-sm sm:text-base text-[#171717]">
              Game Configuration
            </h3>
            <p className="text-xs text-[#737370] mt-0.5">
              Configure game title, unique code, winning rule, entry price, and total prize pool before opening registration.
            </p>
          </div>
          {isLocked ? (
            <Badge variant="warning" size="md" icon={<Lock className="w-3.5 h-3.5" />}>
              Configuration Locked
            </Badge>
          ) : (
            <Badge variant="primary" size="md">
              Editable (Pre-Registration)
            </Badge>
          )}
        </div>

        {/* MANDATORY EXACT LOCK MESSAGE DISPLAY */}
        {isLocked && (
          <div className="p-4 bg-[#fffbeb] rounded-xl border border-[#fde68a] flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs text-[#92400e]">
            <div className="flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-[#b45309] shrink-0 mt-0.5" />
              <div>
                <p className="font-display font-bold text-sm text-[#171717]">
                  Game setup is locked because registration has opened.
                </p>
                <p className="text-xs text-[#92400e] mt-0.5 leading-relaxed">
                  The game code, winning pattern, entry price, and total prize pool are locked to guarantee fair competition. Direct modifications are blocked on both frontend and backend.
                </p>
              </div>
            </div>

            <Button
              variant="outline"
              size="sm"
              disabled={actionLoading}
              onClick={handleAuthorizedCorrectionReset}
              leftIcon={<RotateCcw className="w-3.5 h-3.5 text-[#b45309]" />}
              title="Reset game configuration for rule correction (audited)"
              className="shrink-0 bg-white border-[#fde68a] text-[#92400e] hover:bg-[#fef3c7]"
            >
              Cancel &amp; Reset for Correction
            </Button>
          </div>
        )}

        {message && (
          <div
            role={message.type === 'error' ? 'alert' : 'status'}
            className={`p-3.5 rounded-xl border flex items-start gap-2.5 text-xs font-medium ${
              message.type === 'success'
                ? 'bg-[#f0fdf4] text-[#166534] border-[#bbf7d0]'
                : message.type === 'warning'
                ? 'bg-[#fffbeb] text-[#92400e] border-[#fde68a]'
                : 'bg-[#fef2f2] text-[#991b1b] border-[#fecaca]'
            }`}
          >
            {message.type === 'success' ? (
              <CheckCircle className="w-4 h-4 text-[#15803d] shrink-0 mt-0.5" />
            ) : message.type === 'warning' ? (
              <AlertTriangle className="w-4 h-4 text-[#b45309] shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-[#dc2626] shrink-0 mt-0.5" />
            )}
            <span>{message.text}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            type="text"
            tabular
            disabled={isLocked}
            label="Unique Game Code"
            value={gameCode}
            onChange={(e) => setGameCode(e.target.value.toLowerCase())}
            placeholder="e.g. bg009a2b7"
          />

          <div className="space-y-1.5">
            <label className="font-display font-semibold text-[#171717] block text-xs">
              Active Winning Rule (Strict 1-Rule Tournament)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {rules.map((r) => (
                <label
                  key={r.id}
                  className={`flex items-start gap-2.5 p-3 rounded-xl border transition-colors ${
                    isLocked ? 'cursor-not-allowed opacity-75' : 'cursor-pointer'
                  } ${
                    activeRule === r.id
                      ? 'bg-[#faf6e8] border-[#8a6e0b] text-[#171717]'
                      : 'bg-[#fafafa] border-[#e5e5e3] hover:bg-[#ededed] text-[#525250]'
                  }`}
                >
                  <input
                    type="radio"
                    name="rule"
                    disabled={isLocked}
                    value={r.id}
                    checked={activeRule === r.id}
                    onChange={() => setActiveRule(r.id)}
                    className="mt-0.5 accent-[#8a6e0b]"
                  />
                  <div className="min-w-0">
                    <span className="font-display font-bold block text-xs text-[#171717]">
                      {r.label}
                    </span>
                    <span className="text-[11px] text-[#737370] leading-snug block mt-0.5">
                      {r.desc}
                    </span>
                  </div>
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-1">
            <Input
              type="number"
              step="any"
              min="0"
              tabular
              disabled={isLocked}
              label="Total Prize Pool ($)"
              hint="Entire tournament pool amount (given by host only)"
              value={prizePool}
              onChange={(e) => setPrizePool(e.target.value)}
              placeholder="Enter prize pool amount"
            />

            <Input
              type="number"
              step="any"
              min="0"
              tabular
              disabled={isLocked}
              label="Entry Price ($)"
              hint="Card purchase cost"
              value={entryPrice}
              onChange={(e) => setEntryPrice(e.target.value)}
              placeholder="0.00"
            />

            <Input
              type="number"
              min="5"
              max="15"
              tabular
              disabled={isLocked}
              label="Auto-Call Interval (Seconds)"
              hint="Draw pace between 5 and 15 seconds"
              value={interval}
              onChange={(e) => setInterval(e.target.value)}
            />
          </div>

          <div className="pt-4 border-t border-[#e5e5e3] flex flex-wrap items-center justify-between gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={isLocked || actionLoading}
              onClick={() => onResetGame()}
            >
              Reset to Defaults
            </Button>

            <Button
              type="submit"
              variant="primary"
              size="md"
              loading={saving}
              disabled={saving || isLocked || actionLoading}
              leftIcon={<Save className="w-4 h-4" />}
            >
              {saving ? 'Saving...' : 'Save Configuration'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
