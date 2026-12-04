import React from 'react';
import { AlertCircle, Megaphone, Clock, Trophy } from 'lucide-react';
import { GameSession } from '../types/bingo';
import { useLanguage } from '../context/LanguageContext';
import { Badge } from './ui';

interface LiveAnnouncementsProps {
  announcements?: string[];
  isServiceSuspended?: boolean;
  game?: GameSession | null;
  countdownSeconds?: number;
  claimWindowSeconds?: number;
  completionSeconds?: number;
}

export const LiveAnnouncements: React.FC<LiveAnnouncementsProps> = React.memo(({
  announcements,
  isServiceSuspended,
  game,
  countdownSeconds = 0,
  claimWindowSeconds = 0,
  completionSeconds = 0,
}) => {
  const { translateAnnouncement, language, t } = useLanguage();

  let displayMessage = 'Next game';
  const firstAnnouncement = announcements?.[0];

  if (isServiceSuspended || game?.isServiceSuspended) {
    displayMessage = 'Game suspended by administrator';
  } else if (game?.status === 'stopped') {
    displayMessage = 'Game stopped';
  } else if (game?.status === 'paused') {
    displayMessage = 'Game paused';
  } else if (game?.claimWindowActive || game?.status === 'checking_winners' || game?.status === 'claim_review') {
    const secs = claimWindowSeconds > 0 ? claimWindowSeconds : 15;
    displayMessage = `Bingo claimed, bingo claim window will be closed in ${secs} seconds`;
  } else if (
    game?.status === 'game_completed' ||
    game?.status === 'winner_confirmed' ||
    game?.status === 'completed'
  ) {
    displayMessage = 'game completed, ready for the next game';
  } else if (
    game?.status === 'starting_countdown' ||
    game?.status === 'pre_game_countdown'
  ) {
    displayMessage = 'Game is starting ..';
  } else if (game?.status === 'running' || game?.status === 'in_progress') {
    if (firstAnnouncement === 'Game resumed') {
      displayMessage = 'Game resumed';
    } else {
      displayMessage = 'Game is playing';
    }
  } else if (game?.status === 'registration_open' || game?.registrationOpen) {
    displayMessage = 'registration opened';
  } else if (game?.status === 'registration_closed') {
    displayMessage = 'registration closed';
  } else if (firstAnnouncement === 'Game reset') {
    displayMessage = 'Game reset';
  } else if (game?.status === 'setup' || game?.status === 'next_game') {
    displayMessage = 'Next game';
  } else if (firstAnnouncement) {
    displayMessage = firstAnnouncement;
  }

  const localizedMessage = translateAnnouncement(displayMessage, claimWindowSeconds);
  const suspended = Boolean(isServiceSuspended || game?.isServiceSuspended);
  const claimActive = Boolean(
    game?.claimWindowActive || game?.status === 'checking_winners' || game?.status === 'claim_review'
  );
  const isCountdown =
    game?.status === 'starting_countdown' || game?.status === 'pre_game_countdown';
  const isCompleted =
    game?.status === 'game_completed' ||
    game?.status === 'winner_confirmed' ||
    game?.status === 'completed';
  const isStopped = suspended || game?.status === 'stopped';
  const isPaused = game?.status === 'paused';
  const isRegOpen = game?.status === 'registration_open' || Boolean(game?.registrationOpen);

  const activeTimer = claimActive
    ? { seconds: claimWindowSeconds, total: 15, barColor: 'bg-[#7C3AED]' }
    : isCountdown && countdownSeconds > 0
    ? { seconds: countdownSeconds, total: 15, barColor: 'bg-[#D97706]' }
    : isCompleted && completionSeconds > 0
    ? { seconds: completionSeconds, total: 20, barColor: 'bg-[#16A34A]' }
    : null;

  const containerCls = isStopped
    ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
    : claimActive
    ? 'bg-[#f5f3ff] border-[#ddd6fe] text-[#5b21b6]'
    : isCountdown || isPaused
    ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
    : isCompleted
    ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
    : isRegOpen
    ? 'bg-[#f0fdfa] border-[#99f6e4] text-[#0f766e]'
    : 'bg-white border-[#E2E8F0] text-[#0F172A]';

  const iconWrapCls = isStopped
    ? 'bg-[#FEE2E2] text-[#DC2626]'
    : claimActive
    ? 'bg-[#ede9fe] text-[#7C3AED]'
    : isCountdown || isPaused
    ? 'bg-[#FEF3C7] text-[#D97706]'
    : isCompleted
    ? 'bg-[#DCFCE7] text-[#16A34A]'
    : isRegOpen
    ? 'bg-[#ccfbf1] text-[#0f766e]'
    : 'bg-[#eff6ff] text-[#172554]';

  const timerPct = activeTimer
    ? Math.max(0, Math.min(100, (activeTimer.seconds / activeTimer.total) * 100))
    : 0;

  return (
    <div
      aria-label={t.liveNotification}
      className={`rounded-xl border shadow-[var(--shadow-xs)] overflow-hidden transition-colors ${containerCls}`}
    >
      <div className="px-3.5 py-3 flex items-center justify-between gap-2.5 text-xs">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${iconWrapCls}`}>
            {claimActive || isCountdown ? (
              <Clock className="w-4 h-4" />
            ) : isCompleted ? (
              <Trophy className="w-4 h-4" />
            ) : (
              <Megaphone className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[10px] font-display font-semibold uppercase tracking-wider opacity-75 block leading-none mb-0.5">
              {t.liveNotification}
            </span>
            <p className="font-display font-bold leading-snug">{localizedMessage}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
          {game && (
            <Badge variant={game.registrationOpen ? 'accent' : 'neutral'} size="sm">
              {language === 'am'
                ? game.registrationOpen
                  ? 'ምዝገባ ክፍት'
                  : 'ምዝገባ ዝግ'
                : game.registrationOpen
                ? 'Registration Open'
                : 'Registration Closed'}
            </Badge>
          )}

          {suspended && (
            <Badge variant="danger" size="sm" icon={<AlertCircle className="w-3 h-3" />}>
              {t.suspendedBadge}
            </Badge>
          )}

          {!suspended && claimActive && claimWindowSeconds > 0 && (
            <Badge variant="secondary" size="md" icon={<Clock className="w-3 h-3" />}>
              {claimWindowSeconds}s
            </Badge>
          )}

          {!suspended && isCountdown && countdownSeconds > 0 && (
            <Badge variant="warning" size="md" icon={<Clock className="w-3 h-3" />}>
              {countdownSeconds}s
            </Badge>
          )}

          {!suspended && isCompleted && completionSeconds > 0 && (
            <Badge variant="success" size="sm" icon={<Clock className="w-3 h-3" />}>
              {language === 'am' ? `ቀጣይ ${completionSeconds}ሰ` : `Next ${completionSeconds}s`}
            </Badge>
          )}
        </div>
      </div>

      {activeTimer && activeTimer.seconds > 0 && (
        <div className="h-1 w-full bg-slate-900/10">
          <div
            className={`h-full ${activeTimer.barColor} transition-[width] duration-250 ease-linear`}
            style={{ width: `${timerPct}%` }}
          />
        </div>
      )}
    </div>
  );
});
