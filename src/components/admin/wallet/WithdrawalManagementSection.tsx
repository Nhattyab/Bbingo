import React, { useEffect, useState } from 'react';
import {
  Search,
  Eye,
  Smartphone,
  Building2,
  Clock,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { AdminWithdrawalRecord } from './shared';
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
  TableContainer,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableEmpty,
} from '../../ui';

interface WithdrawalManagementSectionProps {
  withdrawals: AdminWithdrawalRecord[];
  search: string;
  onSearchChange: (val: string) => void;
  statusFilter: string;
  onStatusFilterChange: (val: string) => void;
  providerFilter: 'ALL' | 'TELEBIRR' | 'CBE';
  onProviderFilterChange: (val: 'ALL' | 'TELEBIRR' | 'CBE') => void;
  actionLoading: boolean;
  onTransition: (
    withdrawalId: string,
    action: 'review' | 'approve' | 'processing'
  ) => Promise<void>;
  onOpenModal: (mode: 'complete' | 'reject' | 'fail', wd: AdminWithdrawalRecord) => void;
}

const PAGE_SIZE = 20;

function statusVariant(
  status: string
): 'warning' | 'primary' | 'secondary' | 'success' | 'danger' | 'neutral' {
  switch (status) {
    case 'PENDING':
      return 'warning';
    case 'UNDER_REVIEW':
      return 'primary';
    case 'APPROVED':
      return 'primary';
    case 'PROCESSING_PAYMENT':
      return 'secondary';
    case 'PAID':
    case 'COMPLETED':
      return 'success';
    case 'REJECTED':
    case 'FAILED':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function WithdrawalManagementSection({
  withdrawals,
  search,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  providerFilter,
  onProviderFilterChange,
  actionLoading,
  onTransition,
  onOpenModal,
}: WithdrawalManagementSectionProps) {
  const [inspectingWd, setInspectingWd] = useState<AdminWithdrawalRecord | null>(null);
  const [page, setPage] = useState(1);

  const filteredWithdrawals = withdrawals.filter((wd) => {
    if (providerFilter !== 'ALL' && (wd.provider || 'TELEBIRR') !== providerFilter) {
      return false;
    }
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      wd.id.toLowerCase().includes(q) ||
      wd.userDisplayName.toLowerCase().includes(q) ||
      wd.username.toLowerCase().includes(q) ||
      (wd.provider || 'TELEBIRR').toLowerCase().includes(q) ||
      (wd.destinationAccount || wd.telebirrPhone || '').toLowerCase().includes(q) ||
      (wd.accountHolderName || '').toLowerCase().includes(q) ||
      (wd.outgoingPaymentRef || wd.outgoingTelebirrRef || '').toLowerCase().includes(q)
    );
  });

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, providerFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredWithdrawals.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filteredWithdrawals.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const pendingReviewList = filteredWithdrawals.filter((w) =>
    ['PENDING', 'UNDER_REVIEW'].includes(w.status)
  );
  const approvedProcessingList = filteredWithdrawals.filter((w) =>
    ['APPROVED', 'PROCESSING_PAYMENT'].includes(w.status)
  );
  const paidList = filteredWithdrawals.filter((w) =>
    ['PAID', 'COMPLETED'].includes(w.status)
  );
  const closedRejectedList = filteredWithdrawals.filter((w) =>
    ['REJECTED', 'FAILED', 'CANCELLED'].includes(w.status)
  );

  const sumAmount = (rows: AdminWithdrawalRecord[]) =>
    rows.reduce((acc, r) => acc + (Number(r.amount) || 0), 0);

  const activeDetails = inspectingWd
    ? withdrawals.find((w) => w.id === inspectingWd.id) || inspectingWd
    : null;

  const renderActions = (wd: AdminWithdrawalRecord) => (
    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
      <Button
        variant="neutral"
        size="xs"
        onClick={() => setInspectingWd(wd)}
        leftIcon={<Eye className="w-3 h-3" />}
      >
        Details
      </Button>

      {wd.status === 'PENDING' && (
        <>
          <Button
            variant="outline"
            size="xs"
            disabled={actionLoading}
            onClick={() => onTransition(wd.id, 'review')}
          >
            Review
          </Button>
          <Button
            variant="primary"
            size="xs"
            disabled={actionLoading}
            onClick={() => onTransition(wd.id, 'approve')}
          >
            Approve
          </Button>
          <Button
            variant="danger"
            size="xs"
            disabled={actionLoading}
            onClick={() => onOpenModal('reject', wd)}
          >
            Reject
          </Button>
        </>
      )}

      {wd.status === 'UNDER_REVIEW' && (
        <>
          <Button
            variant="primary"
            size="xs"
            disabled={actionLoading}
            onClick={() => onTransition(wd.id, 'approve')}
          >
            Approve
          </Button>
          <Button
            variant="danger"
            size="xs"
            disabled={actionLoading}
            onClick={() => onOpenModal('reject', wd)}
          >
            Reject
          </Button>
        </>
      )}

      {wd.status === 'APPROVED' && (
        <>
          <Button
            variant="secondary"
            size="xs"
            disabled={actionLoading}
            onClick={() => onTransition(wd.id, 'processing')}
          >
            Mark Processing
          </Button>
          <Button
            variant="success"
            size="xs"
            disabled={actionLoading}
            onClick={() => onOpenModal('complete', wd)}
          >
            Mark Paid
          </Button>
          <Button
            variant="danger"
            size="xs"
            disabled={actionLoading}
            onClick={() => onOpenModal('reject', wd)}
          >
            Reject
          </Button>
        </>
      )}

      {wd.status === 'PROCESSING_PAYMENT' && (
        <>
          <Button
            variant="success"
            size="xs"
            disabled={actionLoading}
            onClick={() => onOpenModal('complete', wd)}
          >
            Mark Paid
          </Button>
          <Button
            variant="warning"
            size="xs"
            disabled={actionLoading}
            onClick={() => onOpenModal('fail', wd)}
          >
            Mark Failed
          </Button>
        </>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Queue Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Card padding="sm" className="border-[#fde68a]">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#92400e]">
            Pending / Under Review
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="text-lg font-bold font-mono tabular-nums text-[#171717]">
              {formatETB(sumAmount(pendingReviewList))}
            </span>
            <Badge variant="warning">{pendingReviewList.length} req</Badge>
          </div>
        </Card>

        <Card padding="sm" className="border-[#e5d8a7]">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#8a6e0b]">
            Approved / Processing
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="text-lg font-bold font-mono tabular-nums text-[#171717]">
              {formatETB(sumAmount(approvedProcessingList))}
            </span>
            <Badge variant="primary">{approvedProcessingList.length} req</Badge>
          </div>
        </Card>

        <Card padding="sm" className="border-[#bbf7d0]">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#166534]">
            Paid Payouts
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="text-lg font-bold font-mono tabular-nums text-[#15803d]">
              {formatETB(sumAmount(paidList))}
            </span>
            <Badge variant="success">{paidList.length} paid</Badge>
          </div>
        </Card>

        <Card padding="sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#737370]">
            Rejected / Failed / Cancelled
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="text-lg font-bold font-mono tabular-nums text-[#171717]">
              {formatETB(sumAmount(closedRejectedList))}
            </span>
            <Badge variant="neutral">{closedRejectedList.length} closed</Badge>
          </div>
        </Card>
      </div>

      {/* Filter Bar */}
      <Card padding="sm" className="space-y-3">
        <CardHeader className="flex-wrap">
          <div>
            <CardTitle>Withdrawal Management (Telebirr &amp; CBE)</CardTitle>
            <CardDescription className="text-xs">
              Review, approve, process, and settle manual payouts with unique outgoing payment references, or reject/fail to release reserved funds.
            </CardDescription>
          </div>
        </CardHeader>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <Input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search player, account, ref..."
            leftAddon={<Search className="w-4 h-4" />}
          />

          <Select
            value={providerFilter}
            onChange={(e) =>
              onProviderFilterChange(e.target.value as 'ALL' | 'TELEBIRR' | 'CBE')
            }
            aria-label="Filter by payout method"
            options={[
              { value: 'ALL', label: 'All Methods' },
              { value: 'TELEBIRR', label: 'Telebirr' },
              { value: 'CBE', label: 'CBE' },
            ]}
          />

          <Select
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
            aria-label="Filter by withdrawal status"
            options={[
              { value: 'ALL', label: 'All Statuses' },
              { value: 'PENDING', label: 'PENDING' },
              { value: 'UNDER_REVIEW', label: 'UNDER_REVIEW' },
              { value: 'APPROVED', label: 'APPROVED' },
              { value: 'PROCESSING_PAYMENT', label: 'PROCESSING_PAYMENT' },
              { value: 'PAID', label: 'PAID' },
              { value: 'REJECTED', label: 'REJECTED' },
              { value: 'FAILED', label: 'FAILED' },
              { value: 'CANCELLED', label: 'CANCELLED' },
            ]}
          />
        </div>
      </Card>

      {/* Desktop Table */}
      <TableContainer className="hidden md:block">
        <Table>
          <TableHeader>
            <tr>
              <TableHead>Withdrawal ID &amp; Date</TableHead>
              <TableHead>Player &amp; Balances</TableHead>
              <TableHead>Method</TableHead>
              <TableHead align="right">Amount</TableHead>
              <TableHead>Destination Account</TableHead>
              <TableHead>Status &amp; Payout Ref</TableHead>
              <TableHead align="right">Admin Actions</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {pageItems.length === 0 ? (
              <TableEmpty
                colSpan={7}
                title="No withdrawal requests match the current filter"
                description="Try clearing status or provider filters to view all payout requests."
              />
            ) : (
              pageItems.map((wd) => {
                const method = wd.provider || 'TELEBIRR';
                const destAccount = wd.destinationAccount || wd.telebirrPhone || wd.destination;
                const payoutRef = wd.outgoingPaymentRef || wd.outgoingTelebirrRef;

                return (
                  <TableRow key={wd.id} className="align-top">
                    <TableCell className="whitespace-nowrap">
                      <div className="font-mono font-bold text-xs text-[#171717]">
                        {wd.id.slice(0, 16)}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[#737370] mt-0.5">
                        {new Date(wd.createdAt).toLocaleString()}
                      </div>
                    </TableCell>

                    <TableCell className="whitespace-nowrap">
                      <div className="font-semibold text-[#171717] text-xs">
                        {wd.userDisplayName}
                      </div>
                      <div className="text-[11px] font-mono text-[#737370]">
                        @{wd.username} · {wd.userId}
                      </div>
                      <div className="text-[10px] font-mono tabular-nums text-[#525250] mt-1">
                        Avail:{' '}
                        <span className="font-bold text-[#15803d]">
                          {(wd.currentAvailableBalance ?? 0).toFixed(2)}
                        </span>{' '}
                        · Res:{' '}
                        <span className="font-bold text-[#b45309]">
                          {(wd.currentReservedBalance ?? 0).toFixed(2)}
                        </span>
                      </div>
                    </TableCell>

                    <TableCell className="whitespace-nowrap">
                      <Badge
                        variant={method === 'CBE' ? 'primary' : 'success'}
                        icon={
                          method === 'CBE' ? (
                            <Building2 className="w-3 h-3" />
                          ) : (
                            <Smartphone className="w-3 h-3" />
                          )
                        }
                      >
                        {method}
                      </Badge>
                    </TableCell>

                    <TableCell align="right" tabular className="font-bold text-[#171717] whitespace-nowrap">
                      {formatETB(wd.amount)}
                    </TableCell>

                    <TableCell>
                      <div className="font-mono font-bold text-xs text-[#171717]">
                        {destAccount}
                      </div>
                      {wd.accountHolderName && (
                        <div className="text-[11px] text-[#525250]">{wd.accountHolderName}</div>
                      )}
                    </TableCell>

                    <TableCell>
                      <Badge variant={statusVariant(wd.status)}>{wd.status}</Badge>
                      {payoutRef && (
                        <div className="text-[11px] font-mono font-bold text-[#15803d] mt-1">
                          Ref: {payoutRef}
                        </div>
                      )}
                      {(wd.rejectionReason || wd.failureReason || wd.reviewNote) && (
                        <div
                          className="text-[11px] text-[#525250] mt-1 max-w-[200px] truncate"
                          title={wd.rejectionReason || wd.failureReason || wd.reviewNote}
                        >
                          {wd.rejectionReason || wd.failureReason || wd.reviewNote}
                        </div>
                      )}
                    </TableCell>

                    <TableCell align="right" className="whitespace-nowrap">
                      {renderActions(wd)}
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
            No withdrawal requests match the current filter.
          </Card>
        ) : (
          pageItems.map((wd) => {
            const method = wd.provider || 'TELEBIRR';
            const destAccount = wd.destinationAccount || wd.telebirrPhone || wd.destination;
            const payoutRef = wd.outgoingPaymentRef || wd.outgoingTelebirrRef;

            return (
              <Card key={wd.id} padding="sm" className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-display font-bold text-sm text-[#171717] truncate">
                      {wd.userDisplayName}
                    </div>
                    <div className="text-[11px] font-mono text-[#737370]">
                      @{wd.username} · {wd.id.slice(0, 12)}
                    </div>
                  </div>
                  <Badge variant={statusVariant(wd.status)}>{wd.status}</Badge>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs bg-[#fafafa] border border-[#e5e5e3] rounded-lg p-2.5">
                  <div>
                    <div className="text-[10px] text-[#737370] uppercase font-semibold">Amount</div>
                    <div className="font-mono tabular-nums font-bold text-[#171717]">
                      {formatETB(wd.amount)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#737370] uppercase font-semibold">Method</div>
                    <div className="font-semibold text-[#171717]">{method}</div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-[10px] text-[#737370] uppercase font-semibold">
                      Destination
                    </div>
                    <div className="font-mono text-[#171717]">
                      {destAccount} {wd.accountHolderName ? `(${wd.accountHolderName})` : ''}
                    </div>
                  </div>
                  {payoutRef && (
                    <div className="col-span-2">
                      <div className="text-[10px] text-[#737370] uppercase font-semibold">
                        Payout Reference
                      </div>
                      <div className="font-mono font-bold text-[#15803d]">{payoutRef}</div>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1 border-t border-[#e5e5e3]">
                  {renderActions(wd)}
                </div>
              </Card>
            );
          })
        )}
      </div>

      {/* Pagination */}
      {filteredWithdrawals.length > PAGE_SIZE && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#525250]">
          <span className="font-mono tabular-nums">
            Showing {(safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, filteredWithdrawals.length)} of{' '}
            {filteredWithdrawals.length} withdrawals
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

      {/* Withdrawal Details & Audit History Dialog */}
      <Dialog
        isOpen={Boolean(activeDetails)}
        onClose={() => setInspectingWd(null)}
        size="lg"
        title="Withdrawal Request Details"
        subtitle={activeDetails?.id}
        footer={
          <Button variant="neutral" size="sm" onClick={() => setInspectingWd(null)}>
            Close
          </Button>
        }
      >
        {activeDetails && (
          <DialogBody className="text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#fafafa] border border-[#e5e5e3] rounded-xl p-3.5">
              <div>
                <div className="text-[10px] font-bold uppercase text-[#737370]">Player</div>
                <div className="font-bold text-[#171717] mt-0.5">
                  {activeDetails.userDisplayName} (@{activeDetails.username})
                </div>
                <div className="font-mono text-[10px] text-[#737370]">{activeDetails.userId}</div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[#737370]">
                  Amount &amp; Status
                </div>
                <div className="font-mono tabular-nums font-bold text-[#171717] mt-0.5">
                  {formatETB(activeDetails.amount)} · {activeDetails.status}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[#737370]">Payout Method</div>
                <div className="font-bold text-[#171717] mt-0.5">
                  {activeDetails.provider || 'TELEBIRR'}
                </div>
                <div className="font-mono text-[#525250]">
                  {activeDetails.destinationAccount || activeDetails.telebirrPhone}
                </div>
                <div className="text-[#525250]">{activeDetails.accountHolderName}</div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[#737370]">
                  Ledger &amp; Refs
                </div>
                <div className="font-mono text-[11px] text-[#525250] mt-0.5">
                  Hold Tx: {activeDetails.holdTransactionId}
                </div>
                <div className="font-mono text-[11px] text-[#525250]">
                  Settle Tx: {activeDetails.settlementTransactionId || '—'}
                </div>
                <div className="font-mono text-[11px] text-[#15803d] font-bold">
                  Payout Ref:{' '}
                  {activeDetails.outgoingPaymentRef || activeDetails.outgoingTelebirrRef || '—'}
                </div>
              </div>
            </div>

            {(activeDetails.rejectionReason ||
              activeDetails.failureReason ||
              activeDetails.reviewNote) && (
              <div className="p-3 bg-[#fffbeb] border border-[#fde68a] rounded-xl text-xs text-[#92400e]">
                <strong>Note / Reason:</strong>{' '}
                {activeDetails.rejectionReason ||
                  activeDetails.failureReason ||
                  activeDetails.reviewNote}
              </div>
            )}

            <div className="space-y-2">
              <div className="text-[10px] font-bold uppercase text-[#737370]">
                Audit Status History
              </div>
              <div className="divide-y divide-[#e5e5e3] border border-[#e5e5e3] rounded-xl overflow-hidden bg-white">
                {(activeDetails.statusHistory || []).length === 0 ? (
                  <div className="p-3 text-[#737370]">No transition history recorded.</div>
                ) : (
                  activeDetails.statusHistory!.map((entry, idx) => (
                    <div key={idx} className="p-3 flex items-start justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="font-bold text-[#171717]">
                          {entry.fromStatus ? `${entry.fromStatus} → ` : ''}
                          {entry.toStatus}
                        </div>
                        {entry.note && <div className="text-[#525250]">{entry.note}</div>}
                        <div className="font-mono text-[10px] text-[#737370]">
                          Actor: {entry.actorId} ({entry.actorRole})
                        </div>
                      </div>
                      <div className="font-mono tabular-nums text-[10px] text-[#737370] inline-flex items-center gap-1 whitespace-nowrap">
                        <Clock className="w-3 h-3" />
                        <span>{new Date(entry.timestamp).toLocaleString()}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </DialogBody>
        )}
      </Dialog>
    </div>
  );
}
