import React, { useState } from 'react';
import {
  Search,
  Download,
  Printer,
  Trophy,
  ArrowDownLeft,
  ArrowUpRight,
  Undo2,
  RotateCcw,
  SlidersHorizontal,
  Wallet as WalletIcon,
  Eye,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { WalletTransactionType, WalletTransactionStatus } from '../../../types/wallet';
import type { AdminLedgerRecord, AdminWalletRecord } from './shared';
import { formatETB, downloadCsv } from './shared';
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

interface TransactionHistorySectionProps {
  transactions: AdminLedgerRecord[];
  wallets: AdminWalletRecord[];
  adminUserId?: string;
  search: string;
  onSearchChange: (val: string) => void;
  typeFilter: WalletTransactionType | 'ALL';
  onTypeFilterChange: (val: WalletTransactionType | 'ALL') => void;
  directionFilter: 'ALL' | 'credit' | 'debit';
  onDirectionFilterChange: (val: 'ALL' | 'credit' | 'debit') => void;
  statusFilter: WalletTransactionStatus | 'ALL';
  onStatusFilterChange: (val: WalletTransactionStatus | 'ALL') => void;
  userFilter: string;
  onUserFilterChange: (val: string) => void;
  fromDate: string;
  onFromDateChange: (val: string) => void;
  toDate: string;
  onToDateChange: (val: string) => void;
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  onResetFilters: () => void;
}

function getTxStatusVariant(
  status: string
): 'success' | 'warning' | 'danger' | 'neutral' {
  switch (status) {
    case 'COMPLETED':
      return 'success';
    case 'PENDING':
      return 'warning';
    case 'FAILED':
      return 'danger';
    default:
      return 'neutral';
  }
}

function getTxTypeMeta(type: WalletTransactionType) {
  switch (type) {
    case 'BINGO_PRIZE':
      return { label: 'Bingo Prize', variant: 'primary' as const, Icon: Trophy };
    case 'DEPOSIT':
      return { label: 'Deposit', variant: 'success' as const, Icon: ArrowDownLeft };
    case 'WITHDRAWAL':
      return { label: 'Withdrawal', variant: 'danger' as const, Icon: ArrowUpRight };
    case 'WITHDRAWAL_RELEASE':
      return { label: 'Release', variant: 'primary' as const, Icon: Undo2 };
    case 'REFUND':
      return { label: 'Refund', variant: 'warning' as const, Icon: RotateCcw };
    case 'OPENING_BALANCE':
      return { label: 'Opening', variant: 'neutral' as const, Icon: WalletIcon };
    case 'ENTRY_FEE':
      return { label: 'Entry Fee', variant: 'warning' as const, Icon: ArrowUpRight };
    default:
      return { label: 'Adjustment', variant: 'secondary' as const, Icon: SlidersHorizontal };
  }
}

export function TransactionHistorySection({
  transactions,
  wallets,
  adminUserId,
  search,
  onSearchChange,
  typeFilter,
  onTypeFilterChange,
  directionFilter,
  onDirectionFilterChange,
  statusFilter,
  onStatusFilterChange,
  userFilter,
  onUserFilterChange,
  fromDate,
  onFromDateChange,
  toDate,
  onToDateChange,
  page,
  pageSize,
  total,
  totalPages,
  onPageChange,
  onPageSizeChange,
  onResetFilters,
}: TransactionHistorySectionProps) {
  const [selectedTx, setSelectedTx] = useState<AdminLedgerRecord | null>(null);
  const [exportingAll, setExportingAll] = useState(false);

  const handleExportCsv = async () => {
    if (adminUserId) {
      setExportingAll(true);
      try {
        const params = new URLSearchParams();
        params.set('dataset', 'transactions');
        params.set('type', typeFilter);
        params.set('direction', directionFilter);
        params.set('status', statusFilter);
        if (userFilter !== 'ALL') params.set('userId', userFilter);
        if (search.trim()) params.set('search', search.trim());
        if (fromDate) {
          const ms = new Date(`${fromDate}T00:00:00`).getTime();
          if (Number.isFinite(ms)) params.set('from', String(ms));
        }
        if (toDate) {
          const ms = new Date(`${toDate}T23:59:59.999`).getTime();
          if (Number.isFinite(ms)) params.set('to', String(ms));
        }
        const res = await authFetch(`/api/admin/wallet/export?${params.toString()}`);
        if (res.ok) {
          const csvText = await res.text();
          const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = `bingo-transactions-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(url);
          return;
        }
      } catch {
        // Fallback to client-side sanitized export below
      } finally {
        setExportingAll(false);
      }
    }

    const headers = [
      'Transaction ID',
      'Timestamp',
      'Player ID',
      'Username',
      'Display Name',
      'Type',
      'Direction',
      'Currency',
      'Status',
      'Amount (ETB)',
      'Previous Available',
      'New Available',
      'Previous Reserved',
      'New Reserved',
      'Reference Type',
      'Reference ID',
      'External Ref',
      'Responsible Admin',
      'Description',
    ];
    const rows = transactions.map((tx) => {
      const dir =
        tx.direction || (tx.newBalance >= tx.previousBalance ? 'credit' : 'debit');
      return [
        tx.id,
        new Date(tx.createdAt).toISOString(),
        tx.userId,
        tx.username,
        tx.userDisplayName,
        tx.type,
        dir.toUpperCase(),
        tx.currency || 'ETB',
        tx.status,
        tx.amount.toFixed(2),
        tx.previousBalance.toFixed(2),
        tx.newBalance.toFixed(2),
        tx.previousReservedBalance.toFixed(2),
        tx.newReservedBalance.toFixed(2),
        tx.referenceType,
        tx.referenceId,
        tx.externalReference || '',
        tx.actorName || tx.actorId || 'system',
        tx.description,
      ];
    });
    downloadCsv(
      `bingo-ledger-page-${page}-${new Date().toISOString().slice(0, 10)}.csv`,
      headers,
      rows
    );
  };

  const hasFilters =
    search.trim() !== '' ||
    typeFilter !== 'ALL' ||
    directionFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    userFilter !== 'ALL' ||
    fromDate !== '' ||
    toDate !== '';

  return (
    <div className="space-y-4">
      <Card padding="sm" className="space-y-3">
        <CardHeader className="flex-wrap">
          <div>
            <CardTitle>Platform Financial Ledger &amp; Transaction History</CardTitle>
            <CardDescription className="text-xs">
              Immutable append-only ledger ({total} total record(s)) covering deposits, withdrawals, prize payouts, refunds, and admin adjustments.
            </CardDescription>
          </div>
          <div className="no-print flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="xs"
              onClick={() => window.print()}
              leftIcon={<Printer className="w-3.5 h-3.5" />}
            >
              Print
            </Button>
            <Button
              variant="primary"
              size="xs"
              disabled={total === 0 || exportingAll}
              loading={exportingAll}
              onClick={handleExportCsv}
              leftIcon={<Download className="w-3.5 h-3.5" />}
            >
              {exportingAll ? 'Exporting...' : `Export CSV (${total})`}
            </Button>
          </div>
        </CardHeader>

        <div className="no-print grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
          <div className="lg:col-span-2">
            <Input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search tx ID, player ID, ref, description..."
              leftAddon={<Search className="w-4 h-4" />}
            />
          </div>

          <Select
            value={typeFilter}
            onChange={(e) => onTypeFilterChange(e.target.value as WalletTransactionType | 'ALL')}
            aria-label="Filter ledger by transaction type"
            options={[
              { value: 'ALL', label: 'All Types' },
              { value: 'DEPOSIT', label: 'DEPOSIT' },
              { value: 'WITHDRAWAL', label: 'WITHDRAWAL' },
              { value: 'WITHDRAWAL_RELEASE', label: 'WITHDRAWAL_RELEASE' },
              { value: 'BINGO_PRIZE', label: 'BINGO_PRIZE' },
              { value: 'REFUND', label: 'REFUND' },
              { value: 'ADMIN_ADJUSTMENT', label: 'ADMIN_ADJUSTMENT' },
              { value: 'ENTRY_FEE', label: 'ENTRY_FEE' },
              { value: 'OPENING_BALANCE', label: 'OPENING_BALANCE' },
            ]}
          />

          <Select
            value={directionFilter}
            onChange={(e) => onDirectionFilterChange(e.target.value as 'ALL' | 'credit' | 'debit')}
            aria-label="Filter ledger by direction"
            options={[
              { value: 'ALL', label: 'All Directions' },
              { value: 'credit', label: 'CREDIT (+)' },
              { value: 'debit', label: 'DEBIT (-)' },
            ]}
          />

          <Select
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value as WalletTransactionStatus | 'ALL')}
            aria-label="Filter ledger by status"
            options={[
              { value: 'ALL', label: 'All Statuses' },
              { value: 'COMPLETED', label: 'COMPLETED' },
              { value: 'PENDING', label: 'PENDING' },
              { value: 'FAILED', label: 'FAILED' },
              { value: 'REVERSED', label: 'REVERSED' },
            ]}
          />

          <Select
            value={userFilter}
            onChange={(e) => onUserFilterChange(e.target.value)}
            aria-label="Filter ledger by player"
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
              aria-label="From date"
              containerClassName="flex-1"
            />
            <Input
              type="date"
              tabular
              value={toDate}
              onChange={(e) => onToDateChange(e.target.value)}
              aria-label="To date"
              containerClassName="flex-1"
            />
          </div>
        </div>

        {hasFilters && (
          <div className="no-print flex items-center justify-end">
            <Button variant="ghost" size="xs" onClick={onResetFilters}>
              Clear Filters
            </Button>
          </div>
        )}
      </Card>

      {/* Desktop Table View */}
      <TableContainer className="hidden md:block">
        <Table>
          <TableHeader>
            <tr>
              <TableHead>Tx ID &amp; Created</TableHead>
              <TableHead>Player &amp; ID</TableHead>
              <TableHead>Type &amp; Dir</TableHead>
              <TableHead align="right">Amount (ETB)</TableHead>
              <TableHead>Prev → New Balance</TableHead>
              <TableHead>Reference ID</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Responsible Admin</TableHead>
              <TableHead align="right">Details</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {transactions.length === 0 ? (
              <TableEmpty
                colSpan={9}
                title="No ledger entries match the selected criteria"
                description="Reset filters or widen your date range to inspect ledger transactions."
              />
            ) : (
              transactions.map((tx) => {
                const typeMeta = getTxTypeMeta(tx.type);
                const BadgeIcon = typeMeta.Icon;
                const reservedChanged = tx.previousReservedBalance !== tx.newReservedBalance;
                const direction =
                  tx.direction ||
                  (tx.newBalance >= tx.previousBalance ? 'credit' : 'debit');

                return (
                  <TableRow
                    key={tx.id}
                    onClick={() => setSelectedTx(tx)}
                    className="align-top cursor-pointer"
                  >
                    <TableCell tabular className="text-[11px] whitespace-nowrap">
                      <div className="font-bold text-[#171717]">{tx.id.slice(0, 16)}</div>
                      <div className="text-[#737370]">
                        {new Date(tx.createdAt).toLocaleString()}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="font-semibold text-xs text-[#171717]">
                        {tx.userDisplayName}
                      </div>
                      <div className="text-[10px] font-mono text-[#737370]">
                        @{tx.username} · {tx.userId}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant={typeMeta.variant}
                          icon={<BadgeIcon className="w-3 h-3" />}
                        >
                          {typeMeta.label}
                        </Badge>
                        <Badge variant={direction === 'credit' ? 'success' : 'danger'}>
                          {direction.toUpperCase()}
                        </Badge>
                      </div>
                    </TableCell>
                    <TableCell
                      align="right"
                      tabular
                      className={`font-bold whitespace-nowrap ${
                        direction === 'credit' ? 'text-[#15803d]' : 'text-[#dc2626]'
                      }`}
                    >
                      {direction === 'credit' ? '+' : '-'}
                      {formatETB(tx.amount)}
                    </TableCell>
                    <TableCell tabular className="text-[11px] text-[#525250] whitespace-nowrap">
                      <div>
                        Avail: {tx.previousBalance.toFixed(2)} → {tx.newBalance.toFixed(2)}
                      </div>
                      {reservedChanged && (
                        <div className="text-[10px] text-[#b45309]">
                          Res: {tx.previousReservedBalance.toFixed(2)} →{' '}
                          {tx.newReservedBalance.toFixed(2)}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-[10px] text-[#525250] whitespace-nowrap">
                      <div>
                        {tx.referenceType}: {tx.referenceId.slice(0, 18)}
                      </div>
                      {tx.externalReference && (
                        <div className="text-[#15803d]">Ext: {tx.externalReference}</div>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Badge variant={getTxStatusVariant(tx.status)}>{tx.status}</Badge>
                    </TableCell>
                    <TableCell className="text-[11px] text-[#171717] whitespace-nowrap">
                      <div>{tx.actorName || tx.actorId || 'System'}</div>
                      <div className="text-[10px] font-mono text-[#737370] uppercase">
                        {tx.actorRole || 'system'}
                      </div>
                    </TableCell>
                    <TableCell align="right" className="whitespace-nowrap">
                      <Button
                        variant="neutral"
                        size="xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedTx(tx);
                        }}
                        leftIcon={<Eye className="w-3 h-3" />}
                      >
                        View
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </TableContainer>

      {/* Mobile Cards View */}
      <div className="md:hidden space-y-2.5">
        {transactions.length === 0 ? (
          <Card padding="md" className="text-center text-xs text-[#525250]">
            No ledger entries match the selected criteria.
          </Card>
        ) : (
          transactions.map((tx) => {
            const typeMeta = getTxTypeMeta(tx.type);
            const direction =
              tx.direction || (tx.newBalance >= tx.previousBalance ? 'credit' : 'debit');
            return (
              <Card
                key={tx.id}
                padding="sm"
                className="space-y-2 cursor-pointer"
                onClick={() => setSelectedTx(tx)}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-display font-bold text-sm text-[#171717] truncate">
                      {tx.userDisplayName}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-[#737370]">
                      {new Date(tx.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <span
                    className={`font-mono tabular-nums font-bold text-sm shrink-0 ${
                      direction === 'credit' ? 'text-[#15803d]' : 'text-[#dc2626]'
                    }`}
                  >
                    {direction === 'credit' ? '+' : '-'}
                    {formatETB(tx.amount)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={typeMeta.variant}>{typeMeta.label}</Badge>
                  <Badge variant={getTxStatusVariant(tx.status)}>{tx.status}</Badge>
                  <span className="text-[11px] font-mono tabular-nums text-[#525250]">
                    Avail: {tx.previousBalance.toFixed(2)} → {tx.newBalance.toFixed(2)}
                  </span>
                </div>

                <div className="flex items-center justify-between text-[11px] text-[#737370]">
                  <span className="font-mono truncate">{tx.referenceId}</span>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedTx(tx);
                    }}
                    leftIcon={<Eye className="w-3 h-3" />}
                  >
                    View
                  </Button>
                </div>
              </Card>
            );
          })
        )}
      </div>

      {/* Server Pagination Footer */}
      <Card padding="sm" className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="text-[#525250] font-medium">
          Page <strong className="font-mono tabular-nums text-[#171717]">{page}</strong> of{' '}
          <strong className="font-mono tabular-nums text-[#171717]">
            {Math.max(1, totalPages)}
          </strong>{' '}
          · <strong className="font-mono tabular-nums text-[#171717]">{total}</strong> total entry(ies)
        </div>

        <div className="flex items-center gap-2">
          <Select
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            aria-label="Rows per page"
            options={[
              { value: '25', label: '25 / page' },
              { value: '50', label: '50 / page' },
              { value: '100', label: '100 / page' },
            ]}
          />

          <Button
            variant="outline"
            size="xs"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            leftIcon={<ChevronLeft className="w-3.5 h-3.5" />}
          >
            Prev
          </Button>
          <Button
            variant="outline"
            size="xs"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
            rightIcon={<ChevronRight className="w-3.5 h-3.5" />}
          >
            Next
          </Button>
        </div>
      </Card>

      {/* Transaction Detail Dialog */}
      <Dialog
        isOpen={Boolean(selectedTx)}
        onClose={() => setSelectedTx(null)}
        size="md"
        title="Ledger Transaction Details"
        subtitle={selectedTx?.id}
        footer={
          <Button variant="neutral" size="sm" onClick={() => setSelectedTx(null)}>
            Close
          </Button>
        }
      >
        {selectedTx && (
          <DialogBody className="text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#fafafa] border border-[#e5e5e3] rounded-xl p-3.5">
              <div>
                <div className="text-[10px] font-bold uppercase text-[#737370]">Player</div>
                <div className="font-bold text-[#171717] mt-0.5">
                  {selectedTx.userDisplayName} (@{selectedTx.username})
                </div>
                <div className="font-mono text-[10px] text-[#737370]">{selectedTx.userId}</div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[#737370]">
                  Type &amp; Amount
                </div>
                <div className="font-bold text-[#171717] mt-0.5">
                  {selectedTx.type} ({(selectedTx.direction || 'credit').toUpperCase()})
                </div>
                <div className="font-mono tabular-nums font-bold text-[#171717]">
                  {formatETB(selectedTx.amount)} ({selectedTx.currency || 'ETB'})
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[#737370]">
                  Available Balance
                </div>
                <div className="font-mono tabular-nums text-[#171717] mt-0.5">
                  {selectedTx.previousBalance.toFixed(2)} → {selectedTx.newBalance.toFixed(2)} ETB
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[#737370]">
                  Reserved Balance
                </div>
                <div className="font-mono tabular-nums text-[#171717] mt-0.5">
                  {selectedTx.previousReservedBalance.toFixed(2)} →{' '}
                  {selectedTx.newReservedBalance.toFixed(2)} ETB
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[#737370]">Reference</div>
                <div className="font-mono text-[#171717] mt-0.5 break-all">
                  {selectedTx.referenceType}: {selectedTx.referenceId}
                </div>
                {selectedTx.externalReference && (
                  <div className="font-mono text-[11px] text-[#15803d]">
                    Ext: {selectedTx.externalReference}
                  </div>
                )}
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[#737370]">
                  Responsible Actor
                </div>
                <div className="font-bold text-[#171717] mt-0.5">
                  {selectedTx.actorName || selectedTx.actorId || 'System'}
                </div>
                <div className="font-mono text-[10px] text-[#737370]">
                  Role: {selectedTx.actorRole || 'system'} ·{' '}
                  {new Date(selectedTx.createdAt).toLocaleString()}
                </div>
              </div>
            </div>

            <div className="p-3 bg-[#fafafa] border border-[#e5e5e3] rounded-xl">
              <div className="text-[10px] font-bold uppercase text-[#737370] mb-1">Description</div>
              <div className="text-[#171717]">{selectedTx.description}</div>
            </div>

            {selectedTx.metadata && (
              <div className="p-3 bg-[#fffbeb] border border-[#fde68a] rounded-xl font-mono text-[11px] text-[#92400e]">
                Game {selectedTx.metadata.gameCode} · Card #{selectedTx.metadata.cardId} · Winner{' '}
                {selectedTx.metadata.winnerId}
              </div>
            )}
          </DialogBody>
        )}
      </Dialog>
    </div>
  );
}
