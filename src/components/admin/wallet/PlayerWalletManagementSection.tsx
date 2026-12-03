import React, { useEffect, useState } from 'react';
import {
  Search,
  Eye,
  ArrowDownLeft,
  DollarSign,
  RotateCcw,
  Trophy,
  ArrowUpRight,
  Undo2,
  SlidersHorizontal,
  ShieldAlert,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type {
  Wallet,
  WalletSummary,
  WalletLedgerEntry,
  DepositRequest,
  WithdrawalRequest,
} from '../../../types/wallet';
import type { AdminWalletRecord } from './shared';
import { formatETB } from './shared';
import { authFetch } from '../../../utils/apiClient';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  Dialog,
  DialogBody,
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

interface PlayerWalletInspectionData {
  user: {
    id: string;
    username: string;
    displayName: string;
    email: string;
    phoneNumber?: string;
    accountStatus?: 'active' | 'suspended' | 'frozen';
    role: string;
  };
  wallet: Wallet;
  summary: WalletSummary;
  deposits: DepositRequest[];
  withdrawals: WithdrawalRequest[];
  transactions: WalletLedgerEntry[];
}

interface PlayerWalletManagementSectionProps {
  wallets: AdminWalletRecord[];
  search: string;
  onSearchChange: (value: string) => void;
  statusFilter: 'ALL' | 'active' | 'suspended' | 'frozen';
  onStatusFilterChange: (value: 'ALL' | 'active' | 'suspended' | 'frozen') => void;
  adminUserId: string;
  actionLoading: boolean;
  onOpenActionModal: (mode: 'deposit' | 'adjust' | 'refund', wallet: AdminWalletRecord) => void;
  onUpdateWalletStatus: (
    userId: string,
    payload: { accountStatus: 'active' | 'suspended' | 'frozen'; phoneNumber?: string; reason?: string }
  ) => Promise<boolean>;
  onManageRiskControls?: () => void;
  onNotifyError: (msg: string) => void;
}

const PAGE_SIZE = 25;

function accountStatusVariant(status: string): 'success' | 'warning' | 'danger' | 'neutral' {
  switch (status) {
    case 'active':
      return 'success';
    case 'suspended':
      return 'warning';
    case 'frozen':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function PlayerWalletManagementSection({
  wallets,
  search,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  actionLoading,
  onOpenActionModal,
  onUpdateWalletStatus,
  onManageRiskControls,
  onNotifyError,
}: PlayerWalletManagementSectionProps) {
  const [inspecting, setInspecting] = useState<PlayerWalletInspectionData | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectTab, setInspectTab] = useState<'ledger' | 'deposits' | 'withdrawals'>('ledger');
  const [page, setPage] = useState(1);

  const [statusModalWallet, setStatusModalWallet] = useState<AdminWalletRecord | null>(null);
  const [nextStatus, setNextStatus] = useState<'active' | 'suspended' | 'frozen'>('active');
  const [editPhone, setEditPhone] = useState('');
  const [statusReason, setStatusReason] = useState('');

  const filteredWallets = wallets.filter((w) => {
    const st = w.accountStatus || 'active';
    if (statusFilter !== 'ALL' && st !== statusFilter) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      w.displayName.toLowerCase().includes(q) ||
      w.username.toLowerCase().includes(q) ||
      w.userId.toLowerCase().includes(q) ||
      w.id.toLowerCase().includes(q) ||
      (w.phoneNumber || '').toLowerCase().includes(q)
    );
  });

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredWallets.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filteredWallets.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleInspectWallet = async (userId: string) => {
    setInspectLoading(true);
    try {
      const res = await authFetch(
        `/api/admin/wallet/wallets/${encodeURIComponent(userId)}/inspect`
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to inspect player wallet.');
      }
      setInspecting(data);
      setInspectTab('ledger');
    } catch (err) {
      onNotifyError(err instanceof Error ? err.message : 'Unable to load player wallet details.');
    } finally {
      setInspectLoading(false);
    }
  };

  const openStatusModal = (w: AdminWalletRecord) => {
    setStatusModalWallet(w);
    setNextStatus(w.accountStatus || 'active');
    setEditPhone(w.phoneNumber || '');
    setStatusReason('');
  };

  const handleSaveStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusModalWallet) return;
    const ok = await onUpdateWalletStatus(statusModalWallet.userId, {
      accountStatus: nextStatus,
      phoneNumber: editPhone.trim() || undefined,
      reason: statusReason.trim() || undefined,
    });
    if (ok) {
      setStatusModalWallet(null);
    }
  };

  const renderWalletActions = (w: AdminWalletRecord) => (
    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
      <Button
        variant="neutral"
        size="xs"
        disabled={inspectLoading}
        onClick={() => handleInspectWallet(w.userId)}
        leftIcon={<Eye className="w-3 h-3" />}
      >
        Inspect
      </Button>
      <Button
        variant="success"
        size="xs"
        onClick={() => onOpenActionModal('deposit', w)}
        leftIcon={<ArrowDownLeft className="w-3 h-3" />}
      >
        Deposit
      </Button>
      <Button
        variant="primary"
        size="xs"
        onClick={() => onOpenActionModal('adjust', w)}
        leftIcon={<DollarSign className="w-3 h-3" />}
      >
        Adjust
      </Button>
      <Button
        variant="outline"
        size="xs"
        onClick={() => onOpenActionModal('refund', w)}
        leftIcon={<RotateCcw className="w-3 h-3" />}
      >
        Refund
      </Button>
    </div>
  );

  return (
    <div className="space-y-4">
      <Card padding="sm" className="space-y-3">
        <CardHeader className="flex-wrap">
          <div>
            <CardTitle>Player Wallet Management</CardTitle>
            <CardDescription className="text-xs">
              Search players, inspect complete wallet histories &amp; summaries, manage account statuses, and record audited adjustments.
            </CardDescription>
          </div>
          {onManageRiskControls && (
            <Button
              variant="danger"
              size="xs"
              onClick={onManageRiskControls}
              leftIcon={<ShieldAlert className="w-3.5 h-3.5" />}
            >
              Risk Controls
            </Button>
          )}
        </CardHeader>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="sm:col-span-2">
            <Input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search ID, username, phone..."
              leftAddon={<Search className="w-4 h-4" />}
            />
          </div>

          <Select
            value={statusFilter}
            onChange={(e) =>
              onStatusFilterChange(e.target.value as 'ALL' | 'active' | 'suspended' | 'frozen')
            }
            aria-label="Filter wallets by account status"
            options={[
              { value: 'ALL', label: 'All Account Statuses' },
              { value: 'active', label: 'Active' },
              { value: 'suspended', label: 'Suspended' },
              { value: 'frozen', label: 'Frozen' },
            ]}
          />
        </div>
      </Card>

      {/* Desktop Table */}
      <TableContainer className="hidden md:block">
        <Table>
          <TableHeader>
            <tr>
              <TableHead>Player ID &amp; User</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead>Status</TableHead>
              <TableHead align="right">Current Balance</TableHead>
              <TableHead align="right">Total Deposits</TableHead>
              <TableHead align="right">Total Withdrawals</TableHead>
              <TableHead align="right">Total Winnings</TableHead>
              <TableHead>Last Transaction</TableHead>
              <TableHead align="right">Actions</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {pageItems.length === 0 ? (
              <TableEmpty
                colSpan={9}
                title="No player wallets match the current search/filter"
                description="Clear filters or try another username or phone number."
              />
            ) : (
              pageItems.map((w) => {
                const status = w.accountStatus || 'active';
                return (
                  <TableRow key={w.id} className="align-top">
                    <TableCell className="whitespace-nowrap">
                      <div className="font-semibold text-xs text-[#171717]">{w.displayName}</div>
                      <div className="text-[11px] text-[#737370] font-mono">
                        @{w.username} · {w.userId}
                      </div>
                    </TableCell>
                    <TableCell tabular className="text-[11px] text-[#525250] whitespace-nowrap">
                      {w.phoneNumber || '—'}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="flex flex-col items-start gap-1">
                        <button
                          type="button"
                          onClick={() => openStatusModal(w)}
                          className="cursor-pointer hover:opacity-80"
                          title="Click to update account status or phone"
                        >
                          <Badge variant={accountStatusVariant(status)}>
                            {status.toUpperCase()}
                          </Badge>
                        </button>
                        {w.restrictionScope &&
                          w.restrictionScope !== 'NONE' &&
                          (!w.restrictionUntil || w.restrictionUntil > Date.now()) && (
                            <Badge
                              variant="warning"
                              title={
                                w.restrictionReason
                                  ? `${w.restrictionReason}${
                                      w.restrictionUntil
                                        ? ` (Expires: ${new Date(w.restrictionUntil).toLocaleString()})`
                                        : ' (Until removed)'
                                    }`
                                  : undefined
                              }
                            >
                              {w.restrictionScope === 'BOTH'
                                ? 'Deposit & Payout Blocked'
                                : w.restrictionScope === 'DEPOSIT'
                                ? 'Deposit Blocked'
                                : 'Withdrawal Blocked'}
                            </Badge>
                          )}
                        {w.riskEscalated && (
                          <Badge
                            variant="secondary"
                            title={w.riskEscalationReason || 'Risk Escalated for Manual Review'}
                          >
                            ESCALATED
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell align="right" tabular className="whitespace-nowrap">
                      <div className="font-bold text-[#15803d]">{formatETB(w.availableBalance)}</div>
                      {w.reservedBalance > 0 && (
                        <div className="text-[10px] font-bold text-[#b45309]">
                          Res: {formatETB(w.reservedBalance)}
                        </div>
                      )}
                    </TableCell>
                    <TableCell align="right" tabular className="text-[#525250] whitespace-nowrap">
                      {formatETB(w.totalDeposited ?? 0)}
                    </TableCell>
                    <TableCell align="right" tabular className="text-[#525250] whitespace-nowrap">
                      {formatETB(w.totalWithdrawn ?? 0)}
                    </TableCell>
                    <TableCell align="right" tabular className="text-[#8a6e0b] font-semibold whitespace-nowrap">
                      {formatETB(w.totalBingoPrizes ?? 0)}
                    </TableCell>
                    <TableCell tabular className="text-[11px] text-[#737370] whitespace-nowrap">
                      {w.lastTransactionAt ? new Date(w.lastTransactionAt).toLocaleString() : '—'}
                    </TableCell>
                    <TableCell align="right" className="whitespace-nowrap">
                      {renderWalletActions(w)}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </TableContainer>

      {/* Mobile Card View */}
      <div className="md:hidden space-y-2.5">
        {pageItems.length === 0 ? (
          <Card padding="md" className="text-center text-xs text-[#525250]">
            No player wallets match the current search/filter.
          </Card>
        ) : (
          pageItems.map((w) => {
            const status = w.accountStatus || 'active';
            return (
              <Card key={w.id} padding="sm" className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-display font-bold text-sm text-[#171717] truncate">
                      {w.displayName}
                    </div>
                    <div className="text-[11px] font-mono text-[#737370]">
                      @{w.username} · {w.phoneNumber || 'No phone'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openStatusModal(w)}
                    className="cursor-pointer shrink-0"
                  >
                    <Badge variant={accountStatusVariant(status)}>{status.toUpperCase()}</Badge>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs bg-[#fafafa] border border-[#e5e5e3] rounded-lg p-2.5">
                  <div>
                    <div className="text-[10px] text-[#737370] uppercase font-semibold">
                      Available
                    </div>
                    <div className="font-mono tabular-nums font-bold text-[#15803d]">
                      {formatETB(w.availableBalance)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#737370] uppercase font-semibold">
                      Reserved
                    </div>
                    <div className="font-mono tabular-nums font-bold text-[#b45309]">
                      {formatETB(w.reservedBalance)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#737370] uppercase font-semibold">
                      Deposits
                    </div>
                    <div className="font-mono tabular-nums text-[#171717]">
                      {formatETB(w.totalDeposited ?? 0)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#737370] uppercase font-semibold">
                      Winnings
                    </div>
                    <div className="font-mono tabular-nums text-[#8a6e0b] font-semibold">
                      {formatETB(w.totalBingoPrizes ?? 0)}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1 border-t border-[#e5e5e3]">
                  {renderWalletActions(w)}
                </div>
              </Card>
            );
          })
        )}
      </div>

      {/* Pagination */}
      {filteredWallets.length > PAGE_SIZE && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#525250]">
          <span className="font-mono tabular-nums">
            Showing {(safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, filteredWallets.length)} of {filteredWallets.length}{' '}
            wallets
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

      {/* Account Status / Phone Modal */}
      <Dialog
        isOpen={Boolean(statusModalWallet)}
        onClose={() => setStatusModalWallet(null)}
        size="sm"
        title={`Account Status & Contact: ${statusModalWallet?.displayName || ''}`}
      >
        {statusModalWallet && (
          <form onSubmit={handleSaveStatus}>
            <DialogBody className="text-xs">
              <div className="p-3 bg-[#fafafa] rounded-xl border border-[#e5e5e3] flex items-start gap-2 text-xs text-[#525250]">
                <ShieldAlert className="w-4 h-4 text-[#b45309] shrink-0 mt-0.5" />
                <span>
                  Suspending or freezing an account prevents new withdrawals until reactivated. Status updates are recorded in the financial audit log.
                </span>
              </div>

              <Select
                label="Account Status"
                required
                value={nextStatus}
                onChange={(e) =>
                  setNextStatus(e.target.value as 'active' | 'suspended' | 'frozen')
                }
                options={[
                  { value: 'active', label: 'Active' },
                  { value: 'suspended', label: 'Suspended' },
                  { value: 'frozen', label: 'Frozen' },
                ]}
              />

              <Input
                label="Phone Number"
                type="text"
                tabular
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                placeholder="e.g. 0912345678"
              />

              <Input
                label="Audit Note"
                type="text"
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                placeholder="Reason for status change..."
              />

              <div className="pt-2 border-t border-[#e5e5e3] flex justify-end gap-2">
                <Button
                  variant="neutral"
                  size="sm"
                  onClick={() => setStatusModalWallet(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={actionLoading}
                  disabled={actionLoading}
                >
                  {actionLoading ? 'Saving...' : 'Save Status'}
                </Button>
              </div>
            </DialogBody>
          </form>
        )}
      </Dialog>

      {/* Player Wallet Detailed Inspector Dialog */}
      <Dialog
        isOpen={Boolean(inspecting)}
        onClose={() => setInspecting(null)}
        size="xl"
        title={
          inspecting
            ? `Player Wallet Inspector — ${inspecting.user.displayName} (@${inspecting.user.username})`
            : ''
        }
        subtitle={
          inspecting
            ? `Player ID: ${inspecting.user.id} · Wallet: ${inspecting.wallet.id} · Phone: ${inspecting.user.phoneNumber || '—'} · Status: ${inspecting.user.accountStatus || 'active'}`
            : undefined
        }
        footer={
          <Button variant="neutral" size="sm" onClick={() => setInspecting(null)}>
            Close
          </Button>
        }
      >
        {inspecting && (
          <DialogBody className="text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div className="p-3 bg-[#f0fdf4] border border-[#bbf7d0] rounded-xl">
                <div className="text-[10px] font-bold uppercase text-[#166534]">Available</div>
                <div className="text-sm font-bold font-mono tabular-nums text-[#15803d] mt-0.5">
                  {formatETB(inspecting.summary.availableBalance)}
                </div>
              </div>
              <div className="p-3 bg-[#fffbeb] border border-[#fde68a] rounded-xl">
                <div className="text-[10px] font-bold uppercase text-[#92400e]">Reserved</div>
                <div className="text-sm font-bold font-mono tabular-nums text-[#b45309] mt-0.5">
                  {formatETB(inspecting.summary.reservedBalance)}
                </div>
              </div>
              <div className="p-3 bg-[#fafafa] border border-[#e5e5e3] rounded-xl">
                <div className="text-[10px] font-bold uppercase text-[#737370]">Total Deposited</div>
                <div className="text-sm font-bold font-mono tabular-nums text-[#171717] mt-0.5">
                  {formatETB(inspecting.summary.totalDeposited)}
                </div>
              </div>
              <div className="p-3 bg-[#fafafa] border border-[#e5e5e3] rounded-xl">
                <div className="text-[10px] font-bold uppercase text-[#737370]">Total Withdrawn</div>
                <div className="text-sm font-bold font-mono tabular-nums text-[#171717] mt-0.5">
                  {formatETB(inspecting.summary.totalWithdrawn)}
                </div>
              </div>
              <div className="p-3 bg-[#faf6e8] border border-[#e5d8a7] rounded-xl">
                <div className="text-[10px] font-bold uppercase text-[#8a6e0b]">Bingo Winnings</div>
                <div className="text-sm font-bold font-mono tabular-nums text-[#8a6e0b] mt-0.5">
                  {formatETB(inspecting.summary.totalBingoPrizes)}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-b border-[#e5e5e3] pb-2">
              <Button
                variant={inspectTab === 'ledger' ? 'primary' : 'neutral'}
                size="xs"
                onClick={() => setInspectTab('ledger')}
              >
                Complete Ledger ({inspecting.transactions.length})
              </Button>
              <Button
                variant={inspectTab === 'deposits' ? 'primary' : 'neutral'}
                size="xs"
                onClick={() => setInspectTab('deposits')}
              >
                Deposit Requests ({inspecting.deposits.length})
              </Button>
              <Button
                variant={inspectTab === 'withdrawals' ? 'primary' : 'neutral'}
                size="xs"
                onClick={() => setInspectTab('withdrawals')}
              >
                Withdrawals ({inspecting.withdrawals.length})
              </Button>
            </div>

            {inspectTab === 'ledger' && (
              <TableContainer>
                <Table>
                  <TableHeader>
                    <tr>
                      <TableHead>Date</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead align="right">Amount</TableHead>
                      <TableHead>Available</TableHead>
                      <TableHead>Description</TableHead>
                    </tr>
                  </TableHeader>
                  <TableBody>
                    {inspecting.transactions.length === 0 ? (
                      <TableEmpty colSpan={5} title="No ledger transactions recorded." />
                    ) : (
                      inspecting.transactions.map((tx) => (
                        <TableRow key={tx.id}>
                          <TableCell tabular className="text-[11px] text-[#737370] whitespace-nowrap">
                            {new Date(tx.createdAt).toLocaleString()}
                          </TableCell>
                          <TableCell className="font-semibold text-xs text-[#171717] whitespace-nowrap">
                            <span className="inline-flex items-center gap-1">
                              {tx.type === 'BINGO_PRIZE' ? (
                                <Trophy className="w-3 h-3 text-[#8a6e0b]" />
                              ) : tx.type === 'DEPOSIT' ? (
                                <ArrowDownLeft className="w-3 h-3 text-[#15803d]" />
                              ) : tx.type === 'WITHDRAWAL' ? (
                                <ArrowUpRight className="w-3 h-3 text-[#dc2626]" />
                              ) : tx.type === 'WITHDRAWAL_RELEASE' ? (
                                <Undo2 className="w-3 h-3 text-[#8a6e0b]" />
                              ) : tx.type === 'REFUND' ? (
                                <RotateCcw className="w-3 h-3 text-[#b45309]" />
                              ) : (
                                <SlidersHorizontal className="w-3 h-3 text-[#ba2961]" />
                              )}
                              <span>{tx.type}</span>
                            </span>
                          </TableCell>
                          <TableCell align="right" tabular className="font-bold whitespace-nowrap">
                            {formatETB(tx.amount)}
                          </TableCell>
                          <TableCell tabular className="text-[11px] text-[#525250] whitespace-nowrap">
                            {tx.previousBalance.toFixed(2)} → {tx.newBalance.toFixed(2)}
                          </TableCell>
                          <TableCell className="text-xs text-[#525250]">{tx.description}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            )}

            {inspectTab === 'deposits' && (
              <TableContainer>
                <Table>
                  <TableHeader>
                    <tr>
                      <TableHead>Date</TableHead>
                      <TableHead>Provider</TableHead>
                      <TableHead>Tx Ref</TableHead>
                      <TableHead align="right">Requested</TableHead>
                      <TableHead align="right">Verified</TableHead>
                      <TableHead>Status</TableHead>
                    </tr>
                  </TableHeader>
                  <TableBody>
                    {inspecting.deposits.length === 0 ? (
                      <TableEmpty colSpan={6} title="No deposit requests for this player." />
                    ) : (
                      inspecting.deposits.map((d) => (
                        <TableRow key={d.id}>
                          <TableCell tabular className="text-[11px] text-[#737370] whitespace-nowrap">
                            {new Date(d.createdAt).toLocaleString()}
                          </TableCell>
                          <TableCell className="font-semibold text-xs">{d.provider}</TableCell>
                          <TableCell className="font-mono text-xs">
                            {d.confirmedReferenceId || '—'}
                          </TableCell>
                          <TableCell align="right" tabular className="text-xs">
                            {formatETB(d.requestedAmount)}
                          </TableCell>
                          <TableCell align="right" tabular className="text-xs text-[#15803d]">
                            {d.verifiedAmount !== undefined ? formatETB(d.verifiedAmount) : 'Pending'}
                          </TableCell>
                          <TableCell className="font-semibold text-xs">{d.status}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            )}

            {inspectTab === 'withdrawals' && (
              <TableContainer>
                <Table>
                  <TableHeader>
                    <tr>
                      <TableHead>Date</TableHead>
                      <TableHead>Method</TableHead>
                      <TableHead align="right">Amount</TableHead>
                      <TableHead>Recipient</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Outgoing Ref</TableHead>
                    </tr>
                  </TableHeader>
                  <TableBody>
                    {inspecting.withdrawals.length === 0 ? (
                      <TableEmpty colSpan={6} title="No withdrawal requests for this player." />
                    ) : (
                      inspecting.withdrawals.map((w) => (
                        <TableRow key={w.id}>
                          <TableCell tabular className="text-[11px] text-[#737370] whitespace-nowrap">
                            {new Date(w.createdAt).toLocaleString()}
                          </TableCell>
                          <TableCell className="font-semibold text-xs">
                            {w.provider || 'TELEBIRR'}
                          </TableCell>
                          <TableCell align="right" tabular className="font-bold text-xs">
                            {formatETB(w.amount)}
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {w.destinationAccount || w.telebirrPhone} ({w.accountHolderName})
                          </TableCell>
                          <TableCell className="font-semibold text-xs">{w.status}</TableCell>
                          <TableCell className="font-mono text-xs text-[#15803d]">
                            {w.outgoingPaymentRef || w.outgoingTelebirrRef || '—'}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </DialogBody>
        )}
      </Dialog>
    </div>
  );
}
