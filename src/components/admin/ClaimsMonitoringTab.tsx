import React, { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Eye,
  Trophy,
  Clock,
  Shield,
  ShieldAlert,
  AlertCircle,
  FileCheck,
} from 'lucide-react';
import { BingoClaim, GameSession } from '../../types/bingo';
import { WINNING_RULE_LABELS, getDisplayCardNumber } from '../../utils/bingoRules';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogBody,
  DialogFooter,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui';

interface ClaimsMonitoringTabProps {
  claims: (BingoClaim & { cardMatrix?: any; cardMarked?: any; isCardBlocked?: boolean })[];
  game: GameSession | null;
  onApproveClaim?: (claimId: string) => Promise<void>;
  onRejectClaim?: (claimId: string, reason: string, blockCard?: boolean) => Promise<void>;
  onConfirmWinner?: (claimId: string) => Promise<void>;
  onFinalizeGame?: () => Promise<void>;
  onResolveClaim: (
    claimId: string,
    action: 'confirm' | 'reject' | 'approve',
    reason?: string,
    blockCard?: boolean
  ) => Promise<void>;
  onInspectCard: (cardId: string) => void;
  claimWindowSeconds?: number;
}

export function ClaimsMonitoringTab({
  claims,
  game,
  onApproveClaim,
  onRejectClaim,
  onConfirmWinner,
  onFinalizeGame,
  onResolveClaim,
  claimWindowSeconds,
}: ClaimsMonitoringTabProps) {
  const [selectedClaimForReview, setSelectedClaimForReview] = useState<BingoClaim | null>(null);
  const [rejectingClaim, setRejectingClaim] = useState<BingoClaim | null>(null);
  const [rejectionReason, setRejectionReason] = useState<string>(
    'Pattern incomplete or contains uncalled numbers'
  );
  const [alsoBlockCard, setAlsoBlockCard] = useState<boolean>(false);
  const [actionLoading, setActionLoading] = useState<boolean>(false);

  const [statusFilter, setStatusFilter] = useState<
    'all' | 'pending' | 'approved' | 'confirmed' | 'rejected'
  >('all');

  const filteredClaims = claims.filter((cl) => {
    if (statusFilter === 'all') return true;
    if (statusFilter === 'pending') {
      return (
        cl.status === 'pending' ||
        cl.status === 'submitted' ||
        cl.status === 'under_verification'
      );
    }
    return cl.status === statusFilter;
  });

  const pendingCount = claims.filter(
    (c) =>
      c.status === 'pending' || c.status === 'submitted' || c.status === 'under_verification'
  ).length;
  const approvedCount = claims.filter((c) => c.status === 'approved').length;
  const confirmedCount = claims.filter((c) => c.status === 'confirmed').length;

  const handleApprove = async (claimId: string) => {
    setActionLoading(true);
    try {
      if (onApproveClaim) {
        await onApproveClaim(claimId);
      } else {
        await onResolveClaim(claimId, 'approve');
      }
      if (selectedClaimForReview?.id === claimId) {
        setSelectedClaimForReview((prev) => (prev ? { ...prev, status: 'approved' } : null));
      }
    } finally {
      setActionLoading(false);
    }
  };

  const handleConfirmWinnerAction = async (claimId: string) => {
    setActionLoading(true);
    try {
      if (onConfirmWinner) {
        await onConfirmWinner(claimId);
      } else {
        await onResolveClaim(claimId, 'confirm');
      }
      if (selectedClaimForReview?.id === claimId) {
        setSelectedClaimForReview((prev) => (prev ? { ...prev, status: 'confirmed' } : null));
      }
    } finally {
      setActionLoading(false);
    }
  };

  const handleExecuteReject = async () => {
    if (!rejectingClaim) return;
    setActionLoading(true);
    try {
      if (onRejectClaim) {
        await onRejectClaim(rejectingClaim.id, rejectionReason, alsoBlockCard);
      } else {
        await onResolveClaim(rejectingClaim.id, 'reject', rejectionReason, alsoBlockCard);
      }
      if (selectedClaimForReview?.id === rejectingClaim.id) {
        setSelectedClaimForReview((prev) =>
          prev ? { ...prev, status: 'rejected', rejectionReason } : null
        );
      }
      setRejectingClaim(null);
    } finally {
      setActionLoading(false);
    }
  };

  const calledNumbersSet = new Set((game?.calledNumbers || []).map((b) => b.number));

  return (
    <div className="space-y-4">
      {/* Stage Banner: Checking Winning Cards & 15-second claim window */}
      {(game?.status === 'checking_winners' ||
        game?.status === 'claim_review' ||
        (claimWindowSeconds !== undefined && claimWindowSeconds > 0)) && (
        <Card padding="md" className="bg-[#fdf2f6] border-[#f4c4d6]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 bg-[#ba2961] text-white rounded-xl flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5 animate-spin" />
              </div>
              <div>
                <h3 className="font-display font-bold text-sm text-[#171717]">
                  Checking Winning Cards (Claim Window Active)
                </h3>
                <p className="text-xs text-[#8a1c47] mt-0.5">
                  Number calling is paused. Review player claims below, verify pattern eligibility, approve valid claims, and confirm official winners.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {claimWindowSeconds !== undefined && claimWindowSeconds > 0 && (
                <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-lg border border-[#f4c4d6]">
                  <span className="text-[11px] font-semibold text-[#8a1c47]">Window:</span>
                  <span className="font-mono font-bold text-base text-[#ba2961] tabular-nums">
                    {claimWindowSeconds}s
                  </span>
                </div>
              )}
              {confirmedCount > 0 && onFinalizeGame && (
                <Button
                  variant="success"
                  size="sm"
                  disabled={actionLoading}
                  onClick={onFinalizeGame}
                  leftIcon={<Trophy className="w-3.5 h-3.5" />}
                >
                  Finalize Game
                </Button>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* Top Stats & Workflow Filter Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter('all')}
          className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
            statusFilter === 'all'
              ? 'bg-[#faf6e8] border-[#8a6e0b]'
              : 'bg-white border-[#e5e5e3] hover:border-[#d1d1ce]'
          }`}
        >
          <div className="text-[11px] font-display font-semibold text-[#737370]">Total Claims</div>
          <div className="text-xl font-bold text-[#171717] mt-1 font-mono tabular-nums">
            {claims.length}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('pending')}
          className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
            statusFilter === 'pending'
              ? 'bg-[#fffbeb] border-[#b45309]'
              : 'bg-white border-[#e5e5e3] hover:border-[#d1d1ce]'
          }`}
        >
          <div className="text-[11px] font-display font-semibold text-[#92400e]">
            Pending Review
          </div>
          <div className="text-xl font-bold text-[#b45309] mt-1 font-mono tabular-nums">
            {pendingCount}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('approved')}
          className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
            statusFilter === 'approved'
              ? 'bg-[#faf6e8] border-[#8a6e0b]'
              : 'bg-white border-[#e5e5e3] hover:border-[#d1d1ce]'
          }`}
        >
          <div className="text-[11px] font-display font-semibold text-[#8a6e0b]">Approved</div>
          <div className="text-xl font-bold text-[#8a6e0b] mt-1 font-mono tabular-nums">
            {approvedCount}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('confirmed')}
          className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
            statusFilter === 'confirmed'
              ? 'bg-[#f0fdf4] border-[#15803d]'
              : 'bg-white border-[#e5e5e3] hover:border-[#d1d1ce]'
          }`}
        >
          <div className="text-[11px] font-display font-semibold text-[#166534]">
            Confirmed Winners
          </div>
          <div className="text-xl font-bold text-[#15803d] mt-1 font-mono tabular-nums">
            {confirmedCount}
          </div>
        </button>
      </div>

      {/* Main Claims Container */}
      <Card padding="none" className="overflow-hidden">
        <div className="p-4 border-b border-[#e5e5e3] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#fafafa]">
          <div>
            <h3 className="font-display font-bold text-sm text-[#171717]">Bingo Claims Activity</h3>
            <p className="text-xs text-[#737370] mt-0.5">
              Player submissions during this game. A claim requires automatic validation and administrator confirmation to win.
            </p>
          </div>

          <div className="w-full sm:w-56">
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              aria-label="Filter claims by status"
            >
              <option value="all">All Claims ({claims.length})</option>
              <option value="pending">Pending Verification ({pendingCount})</option>
              <option value="approved">Approved Claims ({approvedCount})</option>
              <option value="confirmed">Confirmed Winners ({confirmedCount})</option>
              <option value="rejected">Rejected Claims</option>
            </Select>
          </div>
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block">
          <Table className="border-0 rounded-none shadow-none">
            <TableHeader>
              <TableRow>
                <TableHead>Player &amp; Game</TableHead>
                <TableHead>Card ID</TableHead>
                <TableHead>Claimed Pattern</TableHead>
                <TableHead>Auto-Check</TableHead>
                <TableHead>Review Status</TableHead>
                <TableHead align="right">Verification Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredClaims.length === 0 ? (
                <TableEmpty colSpan={6} title="No claims match the selected filter." />
              ) : (
                filteredClaims.map((cl) => {
                  const isPending =
                    cl.status === 'pending' ||
                    cl.status === 'submitted' ||
                    cl.status === 'under_verification';
                  const isApproved = cl.status === 'approved';
                  const isConfirmed = cl.status === 'confirmed';
                  const isRejected = cl.status === 'rejected';
                  const autoCheckValid = cl.autoVerification?.valid;

                  return (
                    <TableRow key={cl.id}>
                      <TableCell>
                        <span className="font-display font-semibold text-[#171717] block">
                          {cl.userName}
                        </span>
                        <div className="flex items-center gap-1.5 text-[11px] text-[#737370] font-mono tabular-nums mt-0.5">
                          <span>{cl.userId}</span>
                          <span>·</span>
                          <span>
                            {new Date(cl.submittedAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            })}
                          </span>
                        </div>
                      </TableCell>

                      <TableCell>
                        <span className="font-mono font-bold text-[#8a6e0b] bg-[#faf6e8] px-2 py-0.5 rounded border border-[#e5d8a7]">
                          #{getDisplayCardNumber(cl.cardId)}
                        </span>
                      </TableCell>

                      <TableCell>
                        <span className="font-semibold text-[#171717] block">
                          {WINNING_RULE_LABELS[cl.pattern] || cl.pattern}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-[#737370]">
                          Prize: ${(cl.prizeAmount || game?.totalPrizePool || 0).toFixed(2)}
                        </span>
                      </TableCell>

                      <TableCell>
                        {autoCheckValid ? (
                          <Badge variant="success" icon={<CheckCircle2 className="w-3 h-3" />}>
                            Passed
                          </Badge>
                        ) : (
                          <Badge
                            variant="danger"
                            icon={<AlertCircle className="w-3 h-3" />}
                            title={cl.autoVerification?.reason || 'Verification incomplete'}
                          >
                            Incomplete
                          </Badge>
                        )}
                      </TableCell>

                      <TableCell>
                        {isPending && (
                          <Badge variant="warning" icon={<Clock className="w-3 h-3" />}>
                            Pending Verification
                          </Badge>
                        )}
                        {isApproved && (
                          <Badge variant="primary" icon={<FileCheck className="w-3 h-3" />}>
                            Approved
                          </Badge>
                        )}
                        {isConfirmed && (
                          <Badge variant="success" icon={<CheckCircle2 className="w-3 h-3" />}>
                            Confirmed Winner
                          </Badge>
                        )}
                        {isRejected && (
                          <Badge
                            variant="danger"
                            icon={<XCircle className="w-3 h-3" />}
                            title={cl.rejectionReason}
                          >
                            Rejected
                          </Badge>
                        )}
                      </TableCell>

                      <TableCell align="right">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => setSelectedClaimForReview(cl)}
                            leftIcon={<Eye className="w-3.5 h-3.5" />}
                          >
                            Inspect
                          </Button>

                          {isPending && (
                            <>
                              <Button
                                variant="primary"
                                size="xs"
                                disabled={actionLoading}
                                onClick={() => handleApprove(cl.id)}
                              >
                                Approve
                              </Button>
                              <Button
                                variant="danger"
                                size="xs"
                                disabled={actionLoading}
                                onClick={() => setRejectingClaim(cl)}
                              >
                                Reject
                              </Button>
                            </>
                          )}

                          {isApproved && (
                            <>
                              <Button
                                variant="success"
                                size="xs"
                                disabled={actionLoading}
                                onClick={() => handleConfirmWinnerAction(cl.id)}
                                leftIcon={<Trophy className="w-3.5 h-3.5" />}
                              >
                                Confirm Winner
                              </Button>
                              <Button
                                variant="outline"
                                size="xs"
                                disabled={actionLoading}
                                onClick={() => setRejectingClaim(cl)}
                              >
                                Reject
                              </Button>
                            </>
                          )}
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
          {filteredClaims.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#737370]">
              No claims match the selected filter.
            </div>
          ) : (
            filteredClaims.map((cl) => {
              const isPending =
                cl.status === 'pending' ||
                cl.status === 'submitted' ||
                cl.status === 'under_verification';
              const isApproved = cl.status === 'approved';
              const isConfirmed = cl.status === 'confirmed';
              const isRejected = cl.status === 'rejected';
              const autoCheckValid = cl.autoVerification?.valid;

              return (
                <div key={cl.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-display font-bold text-[#171717]">{cl.userName}</div>
                      <div className="text-[11px] font-mono tabular-nums text-[#737370]">
                        Card #{getDisplayCardNumber(cl.cardId)} ·{' '}
                        {new Date(cl.submittedAt).toLocaleTimeString()}
                      </div>
                    </div>
                    {isPending && <Badge variant="warning">Pending</Badge>}
                    {isApproved && <Badge variant="primary">Approved</Badge>}
                    {isConfirmed && <Badge variant="success">Confirmed Winner</Badge>}
                    {isRejected && <Badge variant="danger">Rejected</Badge>}
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-[#525250]">
                      {WINNING_RULE_LABELS[cl.pattern] || cl.pattern} ·{' '}
                      <strong className="font-mono tabular-nums">
                        ${(cl.prizeAmount || game?.totalPrizePool || 0).toFixed(2)}
                      </strong>
                    </span>
                    <Badge variant={autoCheckValid ? 'success' : 'danger'}>
                      {autoCheckValid ? 'Auto-Check Passed' : 'Incomplete'}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => setSelectedClaimForReview(cl)}
                      leftIcon={<Eye className="w-3.5 h-3.5" />}
                    >
                      Inspect
                    </Button>
                    {isPending && (
                      <>
                        <Button
                          variant="primary"
                          size="xs"
                          disabled={actionLoading}
                          onClick={() => handleApprove(cl.id)}
                        >
                          Approve
                        </Button>
                        <Button
                          variant="danger"
                          size="xs"
                          disabled={actionLoading}
                          onClick={() => setRejectingClaim(cl)}
                        >
                          Reject
                        </Button>
                      </>
                    )}
                    {isApproved && (
                      <>
                        <Button
                          variant="success"
                          size="xs"
                          disabled={actionLoading}
                          onClick={() => handleConfirmWinnerAction(cl.id)}
                          leftIcon={<Trophy className="w-3.5 h-3.5" />}
                        >
                          Confirm Winner
                        </Button>
                        <Button
                          variant="outline"
                          size="xs"
                          disabled={actionLoading}
                          onClick={() => setRejectingClaim(cl)}
                        >
                          Reject
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </Card>

      {/* MODAL 1: Inspect Complete Card & Review Claim Modal */}
      <Dialog
        isOpen={Boolean(selectedClaimForReview)}
        onClose={() => setSelectedClaimForReview(null)}
        size="md"
        title="Review Claim & Inspect Card"
        subtitle={
          selectedClaimForReview
            ? `Card #${selectedClaimForReview.cardId} · Player: ${selectedClaimForReview.userName}`
            : undefined
        }
        headerIcon={<Shield className="w-4 h-4" />}
        footer={
          selectedClaimForReview && (
            <div className="w-full flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {(selectedClaimForReview.status === 'pending' ||
                  selectedClaimForReview.status === 'submitted') && (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={actionLoading}
                    onClick={() => handleApprove(selectedClaimForReview.id)}
                  >
                    Approve Claim
                  </Button>
                )}

                {(selectedClaimForReview.status === 'approved' ||
                  selectedClaimForReview.status === 'pending') && (
                  <Button
                    variant="success"
                    size="sm"
                    disabled={actionLoading}
                    onClick={() => handleConfirmWinnerAction(selectedClaimForReview.id)}
                    leftIcon={<Trophy className="w-3.5 h-3.5" />}
                  >
                    Confirm Winner
                  </Button>
                )}

                {selectedClaimForReview.status !== 'rejected' &&
                  selectedClaimForReview.status !== 'confirmed' && (
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={actionLoading}
                      onClick={() => setRejectingClaim(selectedClaimForReview)}
                    >
                      Reject...
                    </Button>
                  )}
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setSelectedClaimForReview(null)}
              >
                Close
              </Button>
            </div>
          )
        }
      >
        {selectedClaimForReview && (
          <DialogBody className="text-xs">
            <Card padding="sm" className="bg-[#fafafa] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[#737370]">Claimed Pattern:</span>
                <span className="font-display font-bold text-[#171717]">
                  {WINNING_RULE_LABELS[selectedClaimForReview.pattern] ||
                    selectedClaimForReview.pattern}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#737370]">Claim Time:</span>
                <span className="font-mono tabular-nums text-[#171717]">
                  {new Date(selectedClaimForReview.submittedAt).toLocaleTimeString()}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#737370]">Review Status:</span>
                <span className="font-display font-bold capitalize text-[#171717]">
                  {selectedClaimForReview.status.replace(/_/g, ' ')}
                </span>
              </div>
            </Card>

            <div
              className={`p-3.5 rounded-xl border flex items-start gap-2.5 text-xs ${
                selectedClaimForReview.autoVerification?.valid
                  ? 'bg-[#f0fdf4] border-[#bbf7d0] text-[#166534]'
                  : 'bg-[#fffbeb] border-[#fde68a] text-[#92400e]'
              }`}
            >
              {selectedClaimForReview.autoVerification?.valid ? (
                <CheckCircle2 className="w-4 h-4 text-[#15803d] shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-[#b45309] shrink-0 mt-0.5" />
              )}
              <div className="flex-1">
                <div className="font-display font-bold text-[#171717]">
                  Automatic Verification:{' '}
                  {selectedClaimForReview.autoVerification?.valid
                    ? 'PASSED'
                    : 'FLAGGED / INCOMPLETE'}
                </div>
                <div className="text-xs mt-0.5">
                  {selectedClaimForReview.autoVerification?.reason ||
                    'Automated pattern verification completed.'}
                </div>
                {selectedClaimForReview.autoVerification?.diagnostics && (
                  <div className="mt-1.5 text-[11px] text-[#525250] font-mono bg-white p-2 rounded border border-[#e5e5e3]">
                    {selectedClaimForReview.autoVerification.diagnostics}
                  </div>
                )}
              </div>
            </div>

            {/* 5x5 Card Grid Display */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-display font-bold text-xs text-[#171717]">
                  Full 5×5 Card Matrix
                </span>
                <span className="text-[11px] text-[#737370]">
                  Gold = Marked · Green = Winning Pattern
                </span>
              </div>

              <div className="grid grid-cols-5 gap-1.5 text-center font-display font-bold text-xs text-[#171717]">
                {['B', 'I', 'N', 'G', 'O'].map((h) => (
                  <div key={h} className="py-1 bg-[#ededed] rounded-md">
                    {h}
                  </div>
                ))}
              </div>

              {selectedClaimForReview.cardMatrix && (
                <div className="grid grid-cols-5 gap-1.5">
                  {selectedClaimForReview.cardMatrix.map((row: any[], r: number) =>
                    row.map((val: any, c: number) => {
                      const isFree = val === 'FREE';
                      const isMarked =
                        isFree || Boolean(selectedClaimForReview.cardMarked?.[r]?.[c]);
                      const isCalled =
                        isFree || (typeof val === 'number' && calledNumbersSet.has(val));

                      const isWinningCoord =
                        selectedClaimForReview.autoVerification?.winningCoordinates?.some(
                          ([wr, wc]) => wr === r && wc === c
                        );

                      return (
                        <div
                          key={`${r}-${c}`}
                          className={`aspect-square flex flex-col items-center justify-center rounded-lg font-mono tabular-nums font-bold text-xs border ${
                            isWinningCoord
                              ? 'bg-[#15803d] text-white border-[#166534] ring-2 ring-[#bbf7d0]'
                              : isFree
                              ? 'bg-[#faf6e8] border-[#e5d8a7] text-[#8a6e0b]'
                              : isMarked
                              ? 'bg-[#8a6e0b] text-white border-[#735c09]'
                              : isCalled
                              ? 'bg-[#ededed] border-[#d1d1ce] text-[#171717]'
                              : 'bg-white border-[#e5e5e3] text-[#737370]'
                          }`}
                        >
                          <span>{isFree ? 'FREE' : val}</span>
                          {isWinningCoord && (
                            <span className="text-[8px] font-display font-bold uppercase mt-0.5">
                              WIN
                            </span>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            <Card padding="sm" className="bg-[#fafafa]">
              <div className="flex items-center justify-between text-[#737370] mb-1">
                <span>Called Balls at Claim Time:</span>
                <span className="font-bold text-[#171717] font-mono tabular-nums">
                  {selectedClaimForReview.calledNumbersAtClaim?.length ||
                    game?.calledNumbers?.length ||
                    0}{' '}
                  Balls
                </span>
              </div>
              <div className="text-xs text-[#525250]">
                Last called:{' '}
                {game?.calledNumbers && game.calledNumbers.length > 0 ? (
                  <span className="font-mono font-bold text-[#8a6e0b]">
                    {game.calledNumbers
                      .slice(-5)
                      .map((b) => `${b.letter}-${b.number}`)
                      .join(', ')}
                  </span>
                ) : (
                  'None'
                )}
              </div>
            </Card>
          </DialogBody>
        )}
      </Dialog>

      {/* MODAL 2: Reject Claim Modal */}
      <Dialog
        isOpen={Boolean(rejectingClaim)}
        onClose={() => setRejectingClaim(null)}
        size="md"
        title="Reject Bingo Claim"
        headerIcon={<ShieldAlert className="w-4 h-4 text-[#dc2626]" />}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setRejectingClaim(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={actionLoading}
              disabled={actionLoading || !rejectionReason.trim()}
              onClick={handleExecuteReject}
            >
              Confirm Rejection
            </Button>
          </>
        }
      >
        {rejectingClaim && (
          <DialogBody className="text-xs">
            <p className="text-[#525250]">
              You are rejecting the claim submitted by{' '}
              <strong className="text-[#171717]">{rejectingClaim.userName}</strong> for card{' '}
              <strong className="font-mono text-[#8a6e0b]">#{rejectingClaim.cardId}</strong>.
            </p>

            <div className="space-y-2">
              <Input
                type="text"
                required
                label="Recorded Rejection Reason"
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="e.g., Missing called numbers for horizontal line"
              />
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Uncalled numbers on card',
                  'Pattern incomplete',
                  'Card not eligible',
                  'Technical marking discrepancy',
                ].map((quick) => (
                  <Button
                    key={quick}
                    variant="neutral"
                    size="xs"
                    onClick={() => setRejectionReason(quick)}
                  >
                    {quick}
                  </Button>
                ))}
              </div>
            </div>

            <label
              htmlFor="alsoBlockCardCheckbox"
              className="p-3 bg-[#fafafa] rounded-xl border border-[#e5e5e3] flex items-start gap-2.5 cursor-pointer"
            >
              <input
                type="checkbox"
                id="alsoBlockCardCheckbox"
                checked={alsoBlockCard}
                onChange={(e) => setAlsoBlockCard(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-[#dc2626] rounded cursor-pointer"
              />
              <div>
                <span className="font-display font-bold text-[#171717] block">
                  Also Block Card
                </span>
                <span className="text-[11px] text-[#737370]">
                  By default, false or technical claims do not block the card. Check this only for intentional abuse or invalid cards.
                </span>
              </div>
            </label>
          </DialogBody>
        )}
      </Dialog>
    </div>
  );
}
