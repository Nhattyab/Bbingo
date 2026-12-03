import React, { useEffect, useState } from 'react';
import {
  Search,
  RefreshCw,
  Eye,
  CheckCircle2,
  XCircle,
  Clock,
  ShieldAlert,
  Smartphone,
  Building2,
  FileWarning,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { AdminDepositRecord, AdminWalletRecord } from './shared';
import { formatETB } from './shared';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  Dialog,
  DialogBody,
  DialogFooter,
  Input,
  Select,
  Textarea,
  TableContainer,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableEmpty,
} from '../../ui';

interface DepositManagementSectionProps {
  deposits: AdminDepositRecord[];
  wallets: AdminWalletRecord[];
  verificationServiceConfigured: boolean;
  search: string;
  onSearchChange: (value: string) => void;
  providerFilter: 'ALL' | 'TELEBIRR' | 'CBE';
  onProviderFilterChange: (value: 'ALL' | 'TELEBIRR' | 'CBE') => void;
  statusFilter: string;
  onStatusFilterChange: (value: string) => void;
  playerFilter: string;
  onPlayerFilterChange: (value: string) => void;
  fromDate: string;
  onFromDateChange: (value: string) => void;
  toDate: string;
  onToDateChange: (value: string) => void;
  actionLoading: boolean;
  onRetryVerification: (depositId: string) => Promise<void>;
  onReconcilePending: () => Promise<void>;
  onManualReviewDeposit: (
    depositId: string,
    payload: {
      decision: 'reject' | 'flag_review' | 'approve_exception';
      reason: string;
      externalEvidenceRef?: string;
      confirmAuditedOverride?: boolean;
    }
  ) => Promise<boolean>;
}

const PAGE_SIZE = 25;

function depositStatusVariant(
  status: string
): 'success' | 'primary' | 'warning' | 'danger' | 'neutral' {
  switch (status) {
    case 'VERIFIED':
    case 'COMPLETED':
    case 'CREDITED':
    case 'COMPLETION_PENDING':
      return 'success';
    case 'VERIFIED_AND_RESERVED':
    case 'VERIFYING':
    case 'UNDER_REVIEW':
      return 'primary';
    case 'PENDING':
    case 'PENDING_VERIFICATION':
    case 'MANUAL_REVIEW':
    case 'REQUIRES_REVIEW':
    case 'AMOUNT_MISMATCH':
      return 'warning';
    case 'RECEIVER_MISMATCH':
    case 'DUPLICATE':
    case 'FAILED':
    case 'REJECTED':
      return 'danger';
    default:
      return 'neutral';
  }
}

function renderBoolIndicator(value: boolean | null | undefined, label: string) {
  return (
    <div className="flex items-center justify-between py-2 px-3 rounded-lg bg-[#fafafa] border border-[#e5e5e3] text-xs">
      <span className="text-[#525250]">{label}</span>
      {value === true ? (
        <span className="inline-flex items-center gap-1 font-bold text-[#15803d]">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>PASS</span>
        </span>
      ) : value === false ? (
        <span className="inline-flex items-center gap-1 font-bold text-[#dc2626]">
          <XCircle className="w-3.5 h-3.5" />
          <span>FAIL</span>
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 font-semibold text-[#737370]">
          <Clock className="w-3.5 h-3.5" />
          <span>N/A</span>
        </span>
      )}
    </div>
  );
}

export function DepositManagementSection({
  deposits,
  wallets,
  verificationServiceConfigured,
  search,
  onSearchChange,
  providerFilter,
  onProviderFilterChange,
  statusFilter,
  onStatusFilterChange,
  playerFilter,
  onPlayerFilterChange,
  fromDate,
  onFromDateChange,
  toDate,
  onToDateChange,
  actionLoading,
  onRetryVerification,
  onReconcilePending,
  onManualReviewDeposit,
}: DepositManagementSectionProps) {
  const [inspectingDeposit, setInspectingDeposit] = useState<AdminDepositRecord | null>(null);
  const [reviewingDeposit, setReviewingDeposit] = useState<AdminDepositRecord | null>(null);
  const [reviewDecision, setReviewDecision] = useState<
    'flag_review' | 'reject' | 'approve_exception'
  >('flag_review');
  const [reviewReason, setReviewReason] = useState('');
  const [reviewEvidenceRef, setReviewEvidenceRef] = useState('');
  const [reviewOverrideConfirmed, setReviewOverrideConfirmed] = useState(false);
  const [page, setPage] = useState(1);

  const filteredDeposits = deposits.filter((dep) => {
    if (providerFilter !== 'ALL' && dep.provider !== providerFilter) return false;
    if (statusFilter !== 'ALL' && dep.status !== statusFilter) return false;
    if (playerFilter !== 'ALL' && dep.userId !== playerFilter) return false;
    if (fromDate) {
      const fromMs = new Date(`${fromDate}T00:00:00`).getTime();
      if (Number.isFinite(fromMs) && dep.createdAt < fromMs) return false;
    }
    if (toDate) {
      const toMs = new Date(`${toDate}T23:59:59.999`).getTime();
      if (Number.isFinite(toMs) && dep.createdAt > toMs) return false;
    }
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      dep.id.toLowerCase().includes(q) ||
      dep.userDisplayName.toLowerCase().includes(q) ||
      dep.username.toLowerCase().includes(q) ||
      (dep.confirmedReferenceId || '').toLowerCase().includes(q) ||
      (dep.verifyEtRequestId || '').toLowerCase().includes(q) ||
      (dep.receivingAccountNumber || '').toLowerCase().includes(q) ||
      (dep.payerAccount || '').toLowerCase().includes(q) ||
      (dep.receiverAccount || '').toLowerCase().includes(q) ||
      dep.status.toLowerCase().includes(q)
    );
  });

  useEffect(() => {
    setPage(1);
  }, [search, providerFilter, statusFilter, playerFilter, fromDate, toDate]);

  const totalPages = Math.max(1, Math.ceil(filteredDeposits.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filteredDeposits.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const activeInspect = inspectingDeposit
    ? deposits.find((d) => d.id === inspectingDeposit.id) || inspectingDeposit
    : null;

  const openManualReview = (dep: AdminDepositRecord) => {
    setReviewingDeposit(dep);
    setReviewDecision('flag_review');
    setReviewReason('');
    setReviewEvidenceRef('');
    setReviewOverrideConfirmed(false);
  };

  const handleSubmitManualReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewingDeposit) return;
    const ok = await onManualReviewDeposit(reviewingDeposit.id, {
      decision: reviewDecision,
      reason: reviewReason.trim(),
      externalEvidenceRef: reviewEvidenceRef.trim() || undefined,
      confirmAuditedOverride:
        reviewDecision === 'approve_exception' ? reviewOverrideConfirmed : false,
    });
    if (ok) {
      setReviewingDeposit(null);
    }
  };

  const renderRowActions = (dep: AdminDepositRecord, canSafeCheck: boolean) => (
    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
      <Button
        variant="neutral"
        size="xs"
        onClick={() => setInspectingDeposit(dep)}
        leftIcon={<Eye className="w-3 h-3" />}
      >
        Inspect
      </Button>
      {canSafeCheck && (
        <>
          <Button
            variant="primary"
            size="xs"
            disabled={actionLoading}
            onClick={() => onRetryVerification(dep.id)}
            leftIcon={<RefreshCw className="w-3 h-3" />}
            title="Verify via Verify.et without bypassing confirmation"
          >
            Verify
          </Button>
          <Button
            variant="warning"
            size="xs"
            disabled={actionLoading}
            onClick={() => openManualReview(dep)}
            leftIcon={<FileWarning className="w-3 h-3" />}
            title="Audited manual review for unverified or flagged deposit"
          >
            Review
          </Button>
        </>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <Card padding="sm" className="space-y-3">
        <CardHeader className="flex-wrap">
          <div className="min-w-0">
            <CardTitle>Deposit Management &amp; Verify.ET Integration</CardTitle>
            <CardDescription className="text-xs">
              Shows player info, provider, reference, declared/verified amounts, sender &amp; receiver snapshots, settlement match, and Verify.ET Request IDs. Normal Verify enforces Verify.ET confirmation; exceptions require audited manual review.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={verificationServiceConfigured ? 'success' : 'warning'}>
              Verify.et: {verificationServiceConfigured ? 'Connected' : 'Not Configured'}
            </Badge>
            <Button
              variant="primary"
              size="xs"
              disabled={actionLoading}
              onClick={onReconcilePending}
              leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${actionLoading ? 'animate-spin' : ''}`} />}
            >
              Reconcile Pending
            </Button>
          </div>
        </CardHeader>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="lg:col-span-2">
            <Input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search deposit ID, player, ref, Verify.ET ID..."
              leftAddon={<Search className="w-4 h-4" />}
            />
          </div>

          <Select
            value={providerFilter}
            onChange={(e) => onProviderFilterChange(e.target.value as 'ALL' | 'TELEBIRR' | 'CBE')}
            aria-label="Filter deposits by provider"
            options={[
              { value: 'ALL', label: 'All Providers' },
              { value: 'TELEBIRR', label: 'Telebirr' },
              { value: 'CBE', label: 'CBE' },
            ]}
          />

          <Select
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
            aria-label="Filter deposits by status"
            options={[
              { value: 'ALL', label: 'All Statuses' },
              { value: 'PENDING', label: 'PENDING' },
              { value: 'VERIFIED', label: 'VERIFIED' },
              { value: 'REJECTED', label: 'REJECTED' },
              { value: 'DUPLICATE', label: 'DUPLICATE' },
              { value: 'RECEIVER_MISMATCH', label: 'RECEIVER_MISMATCH' },
              { value: 'AMOUNT_MISMATCH', label: 'AMOUNT_MISMATCH' },
              { value: 'FAILED', label: 'FAILED' },
              { value: 'MANUAL_REVIEW', label: 'MANUAL_REVIEW' },
              { value: 'COMPLETED', label: 'COMPLETED' },
              { value: 'VERIFYING', label: 'VERIFYING' },
              { value: 'REQUIRES_REVIEW', label: 'REQUIRES_REVIEW' },
              { value: 'UNDER_REVIEW', label: 'UNDER_REVIEW' },
            ]}
          />

          <Select
            value={playerFilter}
            onChange={(e) => onPlayerFilterChange(e.target.value)}
            aria-label="Filter deposits by player"
          >
            <option value="ALL">All Players</option>
            {wallets.map((w) => (
              <option key={w.userId} value={w.userId}>
                {w.displayName} (@{w.username})
              </option>
            ))}
          </Select>

          <div className="flex items-center gap-1.5">
            <Input
              type="date"
              tabular
              value={fromDate}
              onChange={(e) => onFromDateChange(e.target.value)}
              aria-label="Deposit from date"
              containerClassName="flex-1"
            />
            <Input
              type="date"
              tabular
              value={toDate}
              onChange={(e) => onToDateChange(e.target.value)}
              aria-label="Deposit to date"
              containerClassName="flex-1"
            />
          </div>
        </div>
      </Card>

      {/* Desktop Table */}
      <TableContainer className="hidden md:block">
        <Table>
          <TableHeader>
            <tr>
              <TableHead>Submitted &amp; ID</TableHead>
              <TableHead>Player</TableHead>
              <TableHead>Provider</TableHead>
              <TableHead>Tx Ref &amp; Verify.ET ID</TableHead>
              <TableHead align="right">Declared / Verified</TableHead>
              <TableHead>Sender / Receiver</TableHead>
              <TableHead>Receiver Match</TableHead>
              <TableHead>Status</TableHead>
              <TableHead align="right">Actions</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {pageItems.length === 0 ? (
              <TableEmpty
                colSpan={9}
                title="No deposit requests match the current filter"
                description="Reset filters or expand the date window to inspect all Verify.ET deposits."
              />
            ) : (
              pageItems.map((dep) => {
                const isTerminal =
                  dep.status === 'COMPLETED' ||
                  dep.status === 'CREDITED' ||
                  dep.status === 'VERIFIED' ||
                  dep.status === 'DUPLICATE' ||
                  dep.status === 'REJECTED';
                const canSafeCheck = !isTerminal;
                const recMatch = dep.verification?.recipientMatched;

                return (
                  <TableRow key={dep.id} className="align-top">
                    <TableCell className="whitespace-nowrap">
                      <div className="font-mono font-bold text-xs text-[#171717]">
                        {dep.id.slice(0, 16)}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[#737370]">
                        {new Date(dep.createdAt).toLocaleString()}
                      </div>
                    </TableCell>

                    <TableCell className="whitespace-nowrap">
                      <div className="font-semibold text-xs text-[#171717]">
                        {dep.userDisplayName}
                      </div>
                      <div className="text-[11px] font-mono text-[#737370]">
                        @{dep.username} · {dep.userId}
                      </div>
                    </TableCell>

                    <TableCell className="whitespace-nowrap">
                      <Badge
                        variant={dep.provider === 'TELEBIRR' ? 'success' : 'primary'}
                        icon={
                          dep.provider === 'TELEBIRR' ? (
                            <Smartphone className="w-3 h-3" />
                          ) : (
                            <Building2 className="w-3 h-3" />
                          )
                        }
                      >
                        {dep.provider}
                      </Badge>
                    </TableCell>

                    <TableCell className="font-mono text-[11px] text-[#171717] whitespace-nowrap">
                      <div className="font-bold">{dep.confirmedReferenceId || '—'}</div>
                      <div className="text-[10px] text-[#737370]">
                        Req: {dep.verifyEtRequestId ? dep.verifyEtRequestId.slice(0, 18) : '—'}
                      </div>
                    </TableCell>

                    <TableCell align="right" tabular className="whitespace-nowrap">
                      <div className="font-bold text-[#171717]">
                        Decl: {formatETB(dep.requestedAmount)}
                      </div>
                      <div className="text-[11px]">
                        {dep.verifiedAmount !== undefined ? (
                          <span className="font-bold text-[#15803d]">
                            Ver: {formatETB(dep.verifiedAmount)}
                          </span>
                        ) : (
                          <span className="text-[#737370]">Ver: Pending</span>
                        )}
                      </div>
                    </TableCell>

                    <TableCell className="text-[11px] whitespace-nowrap">
                      <div className="text-[#525250]">
                        From:{' '}
                        <span className="font-mono font-semibold text-[#171717]">
                          {dep.payerAccount || dep.payerName || '—'}
                        </span>
                      </div>
                      <div className="text-[#525250]">
                        To:{' '}
                        <span className="font-mono font-semibold text-[#171717]">
                          {dep.receiverAccount || dep.receivingAccountNumber || '—'}
                        </span>
                      </div>
                    </TableCell>

                    <TableCell className="whitespace-nowrap">
                      {recMatch === true ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#15803d]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Matched</span>
                        </span>
                      ) : recMatch === false ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#dc2626]">
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Mismatch</span>
                        </span>
                      ) : (
                        <span className="text-[11px] text-[#737370]">Unchecked</span>
                      )}
                      {dep.receivingAccountMatchReason && (
                        <div
                          className="text-[10px] text-[#737370] max-w-[180px] truncate"
                          title={dep.receivingAccountMatchReason}
                        >
                          {dep.receivingAccountMatchReason}
                        </div>
                      )}
                    </TableCell>

                    <TableCell className="whitespace-nowrap">
                      <Badge variant={depositStatusVariant(dep.status)}>{dep.status}</Badge>
                    </TableCell>

                    <TableCell align="right" className="whitespace-nowrap">
                      {renderRowActions(dep, canSafeCheck)}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </TableContainer>

      {/* Mobile Cards */}
      <div className="md:hidden space-y-2.5">
        {pageItems.length === 0 ? (
          <Card padding="md" className="text-center text-xs text-[#525250]">
            No deposit requests match the current filter.
          </Card>
        ) : (
          pageItems.map((dep) => {
            const isTerminal =
              dep.status === 'COMPLETED' ||
              dep.status === 'CREDITED' ||
              dep.status === 'VERIFIED' ||
              dep.status === 'DUPLICATE' ||
              dep.status === 'REJECTED';
            const canSafeCheck = !isTerminal;

            return (
              <Card key={dep.id} padding="sm" className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-display font-bold text-sm text-[#171717] truncate">
                      {dep.userDisplayName}
                    </div>
                    <div className="text-[11px] font-mono text-[#737370]">
                      @{dep.username} · {dep.provider}
                    </div>
                  </div>
                  <Badge variant={depositStatusVariant(dep.status)}>{dep.status}</Badge>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs bg-[#fafafa] border border-[#e5e5e3] rounded-lg p-2.5">
                  <div>
                    <div className="text-[10px] text-[#737370] uppercase font-semibold">Declared</div>
                    <div className="font-mono tabular-nums font-bold text-[#171717]">
                      {formatETB(dep.requestedAmount)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#737370] uppercase font-semibold">Verified</div>
                    <div className="font-mono tabular-nums font-bold text-[#15803d]">
                      {dep.verifiedAmount !== undefined
                        ? formatETB(dep.verifiedAmount)
                        : 'Pending'}
                    </div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-[10px] text-[#737370] uppercase font-semibold">
                      Tx Reference
                    </div>
                    <div className="font-mono font-bold text-[#171717] break-all">
                      {dep.confirmedReferenceId || '—'}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1 border-t border-[#e5e5e3]">
                  {renderRowActions(dep, canSafeCheck)}
                </div>
              </Card>
            );
          })
        )}
      </div>

      {/* Pagination */}
      {filteredDeposits.length > PAGE_SIZE && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#525250]">
          <span className="font-mono tabular-nums">
            Showing {(safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, filteredDeposits.length)} of {filteredDeposits.length}{' '}
            deposits
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="xs"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              leftIcon={<ChevronLeft className="w-3.5 h-3.5" />}
            >
              Prev
            </Button>
            <span className="px-2 font-mono tabular-nums font-semibold text-[#171717]">
              {safePage} / {totalPages}
            </span>
            <Button
              variant="outline"
              size="xs"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              rightIcon={<ChevronRight className="w-3.5 h-3.5" />}
            >
              Next
            </Button>
          </div>
        </div>
      )}

      {/* Deposit Verification Inspection Dialog */}
      <Dialog
        isOpen={Boolean(activeInspect)}
        onClose={() => setInspectingDeposit(null)}
        size="lg"
        title="Deposit Verification Diagnostics"
        subtitle={
          activeInspect
            ? `${activeInspect.id} · Verify.ET Req: ${activeInspect.verifyEtRequestId || 'None'}`
            : undefined
        }
        footer={
          activeInspect && (
            <div className="w-full flex flex-wrap items-center justify-between gap-2">
              {activeInspect.status !== 'COMPLETED' &&
              activeInspect.status !== 'CREDITED' &&
              activeInspect.status !== 'VERIFIED' &&
              activeInspect.status !== 'DUPLICATE' &&
              activeInspect.status !== 'REJECTED' ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    loading={actionLoading}
                    disabled={actionLoading}
                    onClick={() => onRetryVerification(activeInspect.id)}
                    leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                  >
                    Verify with Verify.ET
                  </Button>
                  <Button
                    variant="warning"
                    size="sm"
                    disabled={actionLoading}
                    onClick={() => {
                      setInspectingDeposit(null);
                      openManualReview(activeInspect);
                    }}
                  >
                    Audited Manual Review
                  </Button>
                </div>
              ) : (
                <span
                  className={`text-xs font-bold inline-flex items-center gap-1 ${
                    activeInspect.status === 'DUPLICATE' || activeInspect.status === 'REJECTED'
                      ? 'text-[#dc2626]'
                      : 'text-[#15803d]'
                  }`}
                >
                  {activeInspect.status === 'DUPLICATE' || activeInspect.status === 'REJECTED' ? (
                    <>
                      <XCircle className="w-4 h-4" />
                      <span>
                        {activeInspect.status === 'DUPLICATE'
                          ? 'Rejected (Duplicate Reference)'
                          : 'Deposit Rejected'}
                      </span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Deposit Verified &amp; Settled</span>
                    </>
                  )}
                </span>
              )}

              <Button
                variant="neutral"
                size="sm"
                onClick={() => setInspectingDeposit(null)}
              >
                Close
              </Button>
            </div>
          )
        }
      >
        {activeInspect && (
          <DialogBody className="text-xs">
            <div className="p-3 bg-[#fafafa] border border-[#e5e5e3] rounded-xl flex items-start gap-2 text-xs text-[#525250]">
              <ShieldAlert className="w-4 h-4 text-[#8a6e0b] shrink-0 mt-0.5" />
              <span>
                Standard Verify credits funds only when Verify.et confirms verification, receiver account match, and exact amount match. Exceptions require the audited Manual Review workflow.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3.5 bg-[#fafafa] rounded-xl border border-[#e5e5e3] space-y-1">
                <div className="text-[10px] font-bold uppercase text-[#737370]">
                  Player &amp; Request
                </div>
                <div className="font-bold text-[#171717]">
                  {activeInspect.userDisplayName} (@{activeInspect.username})
                </div>
                <div className="font-mono text-[#525250]">
                  Provider: <strong className="text-[#171717]">{activeInspect.provider}</strong>
                </div>
                <div className="font-mono text-[#525250]">
                  Tx Ref:{' '}
                  <strong className="text-[#171717]">
                    {activeInspect.confirmedReferenceId || 'N/A'}
                  </strong>
                </div>
                <div className="font-mono tabular-nums text-[#525250]">
                  Declared:{' '}
                  <strong className="text-[#171717]">
                    {formatETB(activeInspect.requestedAmount)}
                  </strong>
                </div>
                <div className="font-mono tabular-nums text-[#15803d]">
                  Verified:{' '}
                  <strong>
                    {activeInspect.verifiedAmount !== undefined
                      ? formatETB(activeInspect.verifiedAmount)
                      : 'Pending'}
                  </strong>
                </div>
              </div>

              <div className="p-3.5 bg-[#fafafa] rounded-xl border border-[#e5e5e3] space-y-1">
                <div className="text-[10px] font-bold uppercase text-[#737370]">
                  Sender &amp; Receiver Details
                </div>
                <div className="text-[#525250]">
                  Sender:{' '}
                  <strong className="font-mono text-[#171717]">
                    {activeInspect.payerName || '—'} ({activeInspect.payerAccount || '—'})
                  </strong>
                </div>
                <div className="text-[#525250]">
                  Detected Receiver:{' '}
                  <strong className="font-mono text-[#171717]">
                    {activeInspect.receiverName || '—'} ({activeInspect.receiverAccount || '—'})
                  </strong>
                </div>
                <div className="text-[#525250]">
                  Configured Account:{' '}
                  <strong className="font-mono text-[#171717]">
                    {activeInspect.receivingAccountHolderName || '—'} (
                    {activeInspect.receivingAccountNumber || '—'})
                  </strong>
                </div>
                <div className="text-[11px] font-mono text-[#737370]">
                  Verify.ET ID: {activeInspect.verifyEtRequestId || '—'}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="text-[10px] font-bold uppercase text-[#737370]">
                  Verification Eligibility Checks
                </div>
                <span className="font-mono text-[11px] text-[#525250]">
                  Outcome: <strong>{activeInspect.verification?.outcome || 'PENDING'}</strong>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {renderBoolIndicator(
                  activeInspect.verification?.transactionExists,
                  'Transaction Exists'
                )}
                {renderBoolIndicator(
                  activeInspect.verification?.transactionSuccessful,
                  'Provider Status Successful'
                )}
                {renderBoolIndicator(
                  activeInspect.verification?.providerMatched,
                  'Provider Matched'
                )}
                {renderBoolIndicator(activeInspect.verification?.amountMatched, 'Amount Matched')}
                {renderBoolIndicator(
                  activeInspect.verification?.currencyMatched,
                  'Currency Matched (ETB)'
                )}
                {renderBoolIndicator(
                  activeInspect.verification?.recipientMatched,
                  'Authorized Recipient Matched'
                )}
                {renderBoolIndicator(
                  activeInspect.verification?.notAlreadyConsumed,
                  'Not Already Consumed'
                )}
                {renderBoolIndicator(
                  activeInspect.verification?.reservedForThisDeposit,
                  'Settled / Reserved Exclusively'
                )}
              </div>
            </div>

            <div className="p-3 bg-[#fafafa] rounded-xl border border-[#e5e5e3] space-y-1.5 text-xs">
              <div>
                <span className="text-[#737370]">Status Reason: </span>
                <span className="font-medium text-[#171717]">
                  {activeInspect.verification?.reason || activeInspect.verificationDisclaimer}
                </span>
              </div>
              {activeInspect.manualReviewStatus && (
                <div className="text-[#92400e] font-semibold">
                  Manual Review ({activeInspect.manualReviewStatus}) by {activeInspect.reviewedBy}:{' '}
                  {activeInspect.manualReviewNote}
                </div>
              )}
            </div>
          </DialogBody>
        )}
      </Dialog>

      {/* Audited Manual Review Dialog */}
      <Dialog
        isOpen={Boolean(reviewingDeposit)}
        onClose={() => setReviewingDeposit(null)}
        size="md"
        title="Audited Deposit Manual Review"
        subtitle={
          reviewingDeposit
            ? `${reviewingDeposit.id} · Ref: ${reviewingDeposit.confirmedReferenceId || '—'}`
            : undefined
        }
      >
        {reviewingDeposit && (
          <form onSubmit={handleSubmitManualReview}>
            <DialogBody className="text-xs">
              <div className="p-3 bg-[#fffbeb] border border-[#fde68a] rounded-xl text-[#92400e] text-xs">
                Every decision creates an immutable audit log. Approving an unverified deposit exception requires external bank evidence and explicit administrator override confirmation.
              </div>

              <Select
                label="Review Decision"
                required
                value={reviewDecision}
                onChange={(e) =>
                  setReviewDecision(
                    e.target.value as 'flag_review' | 'reject' | 'approve_exception'
                  )
                }
                options={[
                  { value: 'flag_review', label: 'Flag for Under Review' },
                  { value: 'reject', label: 'Reject Deposit Submission' },
                  {
                    value: 'approve_exception',
                    label: 'Approve Audited Exception & Credit',
                  },
                ]}
              />

              {reviewDecision === 'approve_exception' && (
                <Input
                  label="External Bank Statement / Receipt Reference"
                  required
                  minLength={4}
                  tabular
                  type="text"
                  value={reviewEvidenceRef}
                  onChange={(e) => setReviewEvidenceRef(e.target.value)}
                  placeholder="e.g. CBE-STMT-20261128-902"
                />
              )}

              <Textarea
                label="Mandatory Detailed Justification (min 10 chars)"
                required
                minLength={10}
                rows={3}
                value={reviewReason}
                onChange={(e) => setReviewReason(e.target.value)}
                placeholder="Document verified bank evidence or rejection reason..."
              />

              {reviewDecision === 'approve_exception' && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#fef2f2] border border-[#fecaca] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={reviewOverrideConfirmed}
                    onChange={(e) => setReviewOverrideConfirmed(e.target.checked)}
                    className="mt-0.5 accent-[#dc2626] cursor-pointer"
                  />
                  <span className="text-xs font-semibold text-[#991b1b]">
                    I confirm I inspected bank settlement outside Verify.ET and authorize crediting{' '}
                    {formatETB(reviewingDeposit.requestedAmount)} as an audited exception.
                  </span>
                </label>
              )}

              <DialogFooter className="-mx-4 -mb-4 sm:-mx-5 sm:-mb-5 mt-2">
                <Button
                  variant="neutral"
                  size="sm"
                  onClick={() => setReviewingDeposit(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={actionLoading}
                  disabled={
                    actionLoading ||
                    (reviewDecision === 'approve_exception' && !reviewOverrideConfirmed)
                  }
                >
                  {actionLoading ? 'Recording...' : 'Submit Review Decision'}
                </Button>
              </DialogFooter>
            </DialogBody>
          </form>
        )}
      </Dialog>
    </div>
  );
}
