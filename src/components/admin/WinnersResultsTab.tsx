import React, { useState } from 'react';
import {
  Trophy,
  Eye,
  FileText,
  CheckCircle2,
  Clock,
  AlertTriangle,
  RotateCw,
  MinusCircle,
  History,
  ShieldCheck,
} from 'lucide-react';
import type {
  GameSession,
  HistoricalGame,
  User,
  Winner,
  WinnerWalletCreditStatus,
} from '../../types/bingo';
import {
  Badge,
  Button,
  Card,
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui';
import type { BadgeRole } from '../../design-system/tokens';

interface WinnersResultsTabProps {
  game?: GameSession | null;
  winners: Winner[];
  totalPrizePool: number;
  history?: HistoricalGame[];
  currentUser?: User | null;
  onInspectWinnerCard: (winner: Winner) => void;
  onExportCertificate: (winner: Winner) => void;
  onRetryPrizeCredits?: (params: {
    gameId: string;
    winnerId?: string;
    allocationId?: string;
  }) => Promise<{ success: boolean; error?: string; prizeDistributionStatus?: string }>;
  onReconcileHistoricalPrizes?: (gameId: string) => Promise<{
    success: boolean;
    error?: string;
    prizeDistributionStatus?: string;
  }>;
}

const CREDIT_STATUS_BADGE: Record<
  WinnerWalletCreditStatus,
  { label: string; variant: BadgeRole }
> = {
  CREDITED: { label: 'Credited', variant: 'success' },
  PENDING_FINALIZATION: { label: 'Pending Finalization', variant: 'warning' },
  FAILED: { label: 'Credit Failed', variant: 'danger' },
  SKIPPED_ZERO_PRIZE: { label: 'Zero Prize (Skipped)', variant: 'neutral' },
  HISTORICAL_UNMIGRATED: { label: 'Historical (Unmigrated)', variant: 'primary' },
};

export function WinnersResultsTab({
  game = null,
  winners,
  totalPrizePool,
  history = [],
  currentUser = null,
  onInspectWinnerCard,
  onExportCertificate,
  onRetryPrizeCredits,
  onReconcileHistoricalPrizes,
}: WinnersResultsTabProps) {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const isGameFinalized = game?.status === 'game_completed' && !game?.claimWindowActive;
  const distStatus = game?.prizeDistributionStatus || 'NOT_STARTED';
  const summary = game?.prizeDistributionSummary;
  const hasRetryableActive =
    isGameFinalized &&
    winners.some(
      (w) => w.walletCreditStatus === 'FAILED' || w.walletCreditStatus === 'PENDING_FINALIZATION'
    );

  const showMsg = (text: string, type: 'success' | 'error') => {
    setFeedback({ text, type });
    setTimeout(() => setFeedback(null), 6000);
  };

  const handleRetry = async (params: {
    gameId: string;
    winnerId?: string;
    allocationId?: string;
  }) => {
    if (!onRetryPrizeCredits) return;
    const key = params.winnerId || params.gameId;
    setBusyKey(key);
    try {
      const res = await onRetryPrizeCredits(params);
      if (res.success) {
        showMsg(
          `Prize distribution updated: ${res.prizeDistributionStatus || 'COMPLETED'}`,
          res.prizeDistributionStatus === 'PARTIAL_FAILURE' ? 'error' : 'success'
        );
      } else {
        showMsg(res.error || 'Failed to retry prize credit.', 'error');
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleReconcileHistorical = async (histGameId: string) => {
    if (!onReconcileHistoricalPrizes) return;
    setBusyKey(`hist-${histGameId}`);
    try {
      const res = await onReconcileHistoricalPrizes(histGameId);
      if (res.success) {
        showMsg(
          `Historical game ${histGameId} reconciled: ${res.prizeDistributionStatus || 'COMPLETED'}`,
          res.prizeDistributionStatus === 'PARTIAL_FAILURE' ? 'error' : 'success'
        );
      } else {
        showMsg(res.error || 'Historical reconciliation failed.', 'error');
      }
    } finally {
      setBusyKey(null);
    }
  };

  const renderStatusBadge = (winner: Winner) => {
    const status: WinnerWalletCreditStatus = winner.walletCreditStatus || 'PENDING_FINALIZATION';
    const meta = CREDIT_STATUS_BADGE[status] || CREDIT_STATUS_BADGE.PENDING_FINALIZATION;

    const icon =
      status === 'CREDITED' ? (
        <CheckCircle2 className="w-3 h-3" />
      ) : status === 'PENDING_FINALIZATION' ? (
        <Clock className="w-3 h-3" />
      ) : status === 'FAILED' ? (
        <AlertTriangle className="w-3 h-3" />
      ) : status === 'SKIPPED_ZERO_PRIZE' ? (
        <MinusCircle className="w-3 h-3" />
      ) : (
        <History className="w-3 h-3" />
      );

    return (
      <div className="space-y-1">
        <Badge variant={meta.variant} icon={icon} title={winner.walletCreditError || undefined}>
          {meta.label}
        </Badge>
        {winner.walletCreditError && (
          <div
            className="text-[11px] text-[#991b1b] max-w-[200px] truncate"
            title={winner.walletCreditError}
          >
            {winner.walletCreditError}
          </div>
        )}
      </div>
    );
  };

  const archivedFinalizedGames = history.filter((h) => h.winners && h.winners.length > 0);

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`p-3.5 rounded-xl border text-xs font-medium flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-[#f0fdf4] border-[#bbf7d0] text-[#166534]'
              : 'bg-[#fef2f2] border-[#fecaca] text-[#991b1b]'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-[#15803d] shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-[#dc2626] shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Header & Distribution Summary */}
      <Card padding="md">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-display font-bold text-sm text-[#171717]">
                Confirmed Tournament Winners &amp; Wallet Payouts
              </h3>
              {game?.gameCode && (
                <span className="px-2 py-0.5 rounded bg-[#faf6e8] border border-[#e5d8a7] text-[#8a6e0b] font-mono text-[11px] font-bold">
                  {game.gameCode}
                </span>
              )}
              <Badge
                variant={
                  distStatus === 'COMPLETED'
                    ? 'success'
                    : distStatus === 'PARTIAL_FAILURE'
                    ? 'danger'
                    : distStatus === 'NO_WINNERS'
                    ? 'neutral'
                    : 'warning'
                }
              >
                {distStatus.replace(/_/g, ' ')}
              </Badge>
            </div>
            <p className="text-xs text-[#737370]">
              Prizes are credited atomically to player ETB wallets only after game finalization.
              {summary && winners.length > 0 && (
                <span className="ml-1.5 font-mono tabular-nums text-[#171717]">
                  ({summary.creditedCount ?? 0}/{summary.totalWinners ?? winners.length} credited ·{' '}
                  {summary.failedCount ?? 0} failed ·{' '}
                  {(summary.totalCreditedETB ?? summary.creditedAmount ?? 0).toFixed(2)} ETB settled)
                </span>
              )}
            </p>
          </div>

          <div className="flex items-center gap-3">
            {hasRetryableActive && game && (
              <Button
                variant="danger"
                size="sm"
                loading={busyKey === game.id}
                disabled={busyKey !== null}
                onClick={() => handleRetry({ gameId: game.id })}
                leftIcon={<RotateCw className="w-3.5 h-3.5" />}
              >
                Retry Incomplete Payouts
              </Button>
            )}
            <div className="text-right">
              <span className="text-[11px] font-medium text-[#737370] block">Prize Pool</span>
              <span className="text-lg font-bold font-mono tabular-nums text-[#15803d] block">
                {totalPrizePool.toFixed(2)} ETB
              </span>
            </div>
          </div>
        </div>
      </Card>

      {/* Active Game Winners */}
      <Card padding="none" className="overflow-hidden">
        <div className="hidden md:block">
          <Table className="border-0 rounded-none shadow-none">
            <TableHeader>
              <TableRow>
                <TableHead>Winner &amp; Game</TableHead>
                <TableHead>Card ID</TableHead>
                <TableHead>Pattern</TableHead>
                <TableHead>Confirmed Prize</TableHead>
                <TableHead>Wallet Status</TableHead>
                <TableHead>Ledger Ref &amp; Credited At</TableHead>
                <TableHead align="right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {winners.length === 0 ? (
                <TableEmpty
                  colSpan={7}
                  title="No confirmed winners in the active championship round yet."
                />
              ) : (
                winners.map((w) => {
                  const canRetrySingle =
                    isGameFinalized &&
                    (w.walletCreditStatus === 'FAILED' ||
                      w.walletCreditStatus === 'PENDING_FINALIZATION');

                  return (
                    <TableRow key={w.id}>
                      <TableCell>
                        <div className="flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded-lg bg-[#faf6e8] border border-[#e5d8a7] text-[#8a6e0b] flex items-center justify-center shrink-0">
                            <Trophy className="w-3.5 h-3.5" />
                          </div>
                          <div>
                            <div className="font-display font-bold text-[#171717]">
                              {w.displayName}
                            </div>
                            <div className="text-[11px] font-mono tabular-nums text-[#737370]">
                              {w.gameCode || game?.gameCode} · Confirmed{' '}
                              {new Date(w.confirmedAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })}
                            </div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="font-mono font-bold text-[#8a6e0b]">
                        #{w.cardId}
                      </TableCell>
                      <TableCell className="text-[#171717]">{w.winningPattern}</TableCell>
                      <TableCell className="font-mono tabular-nums font-bold text-[#15803d] whitespace-nowrap">
                        {w.prizeAmount.toFixed(2)} ETB
                      </TableCell>
                      <TableCell>{renderStatusBadge(w)}</TableCell>
                      <TableCell className="font-mono tabular-nums text-[11px] text-[#525250]">
                        {w.walletTransactionId ? (
                          <div>
                            <div className="font-bold text-[#171717]">
                              {w.walletTransactionId}
                            </div>
                            <div className="text-[#737370]">
                              {w.walletCreditedAt
                                ? new Date(w.walletCreditedAt).toLocaleString()
                                : 'Credited'}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[#737370]">
                            {w.allocationId
                              ? `Alloc: ${w.allocationId.slice(0, 20)}...`
                              : 'Awaiting finalization'}
                          </span>
                        )}
                      </TableCell>
                      <TableCell align="right" className="whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          {canRetrySingle && game && (
                            <Button
                              variant="danger"
                              size="xs"
                              loading={busyKey === w.id}
                              disabled={busyKey !== null}
                              onClick={() =>
                                handleRetry({
                                  gameId: game.id,
                                  winnerId: w.id,
                                  allocationId: w.allocationId,
                                })
                              }
                              leftIcon={<RotateCw className="w-3 h-3" />}
                            >
                              Retry
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => onInspectWinnerCard(w)}
                            leftIcon={<Eye className="w-3.5 h-3.5" />}
                          >
                            Inspect
                          </Button>
                          <Button
                            variant="primary"
                            size="xs"
                            onClick={() => onExportCertificate(w)}
                            leftIcon={<FileText className="w-3.5 h-3.5" />}
                          >
                            Certificate
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-[#e5e5e3]">
          {winners.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#737370]">
              No confirmed winners in the active championship round yet.
            </div>
          ) : (
            winners.map((w) => {
              const canRetrySingle =
                isGameFinalized &&
                (w.walletCreditStatus === 'FAILED' ||
                  w.walletCreditStatus === 'PENDING_FINALIZATION');

              return (
                <div key={w.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-display font-bold text-[#171717]">{w.displayName}</div>
                      <div className="font-mono text-[11px] text-[#737370]">
                        Card #{w.cardId} · {w.winningPattern}
                      </div>
                    </div>
                    <div className="font-mono tabular-nums font-bold text-[#15803d]">
                      {w.prizeAmount.toFixed(2)} ETB
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    {renderStatusBadge(w)}
                    <span className="text-[11px] font-mono tabular-nums text-[#737370]">
                      {new Date(w.confirmedAt).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {canRetrySingle && game && (
                      <Button
                        variant="danger"
                        size="xs"
                        loading={busyKey === w.id}
                        disabled={busyKey !== null}
                        onClick={() =>
                          handleRetry({
                            gameId: game.id,
                            winnerId: w.id,
                            allocationId: w.allocationId,
                          })
                        }
                        leftIcon={<RotateCw className="w-3 h-3" />}
                      >
                        Retry
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => onInspectWinnerCard(w)}
                      leftIcon={<Eye className="w-3.5 h-3.5" />}
                    >
                      Inspect
                    </Button>
                    <Button
                      variant="primary"
                      size="xs"
                      onClick={() => onExportCertificate(w)}
                      leftIcon={<FileText className="w-3.5 h-3.5" />}
                    >
                      Certificate
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </Card>

      {/* Archived / Finalized Games Wallet Payout Registry */}
      {archivedFinalizedGames.length > 0 && (
        <Card padding="none" className="overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 bg-[#fafafa] border-b border-[#e5e5e3]">
            <h4 className="font-display font-bold text-xs text-[#171717]">
              Archived Finalized Game Payouts
            </h4>
            <p className="text-[11px] text-[#737370] mt-0.5">
              Historical winner records are preserved without auto-crediting on startup. Incomplete payouts can be retried safely here.
            </p>
          </div>

          <div className="divide-y divide-[#e5e5e3]">
            {archivedFinalizedGames.slice(0, 10).map((hg) => {
              const hasFailed = hg.winners.some(
                (w) =>
                  w.walletCreditStatus === 'FAILED' ||
                  w.walletCreditStatus === 'PENDING_FINALIZATION'
              );
              const hasHistoricalUnmigrated = hg.winners.some(
                (w) => !w.walletCreditStatus || w.walletCreditStatus === 'HISTORICAL_UNMIGRATED'
              );

              return (
                <div key={hg.id} className="p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-display font-bold text-[#171717]">{hg.title}</span>
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#ededed] text-[#171717]">
                        {hg.gameCode}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-[#737370]">
                        {new Date(hg.completedAt).toLocaleString()}
                      </span>
                      {hg.prizeDistributionStatus && (
                        <Badge
                          variant={
                            hg.prizeDistributionStatus === 'COMPLETED'
                              ? 'success'
                              : hg.prizeDistributionStatus === 'PARTIAL_FAILURE'
                              ? 'danger'
                              : 'neutral'
                          }
                        >
                          {hg.prizeDistributionStatus.replace(/_/g, ' ')}
                        </Badge>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {hasFailed && (
                        <Button
                          variant="danger"
                          size="xs"
                          loading={busyKey === hg.id}
                          disabled={busyKey !== null}
                          onClick={() => handleRetry({ gameId: hg.id })}
                          leftIcon={<RotateCw className="w-3 h-3" />}
                        >
                          Retry Payouts
                        </Button>
                      )}
                      {hasHistoricalUnmigrated && currentUser?.role === 'admin' && (
                        <Button
                          variant="primary"
                          size="xs"
                          loading={busyKey === `hist-${hg.id}`}
                          disabled={busyKey !== null}
                          onClick={() => handleReconcileHistorical(hg.id)}
                          leftIcon={<ShieldCheck className="w-3.5 h-3.5" />}
                          title="Explicit admin-only historical prize reconciliation"
                        >
                          Reconcile Historical Prizes
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {hg.winners.map((w) => (
                      <div
                        key={w.id}
                        className="p-3 rounded-xl bg-[#fafafa] border border-[#e5e5e3] flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-display font-bold text-[#171717] truncate">
                            {w.displayName}{' '}
                            <span className="font-mono text-[#8a6e0b]">#{w.cardId}</span>
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-[#525250] truncate">
                            {w.prizeAmount.toFixed(2)} ETB ·{' '}
                            {w.walletTransactionId
                              ? `Tx ${w.walletTransactionId}`
                              : w.allocationId || w.id}
                          </div>
                          {w.walletCreditedAt && (
                            <div className="text-[11px] font-mono tabular-nums text-[#737370]">
                              Credited {new Date(w.walletCreditedAt).toLocaleString()}
                            </div>
                          )}
                        </div>
                        <div className="shrink-0">{renderStatusBadge(w)}</div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
}
