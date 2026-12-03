import React, { useEffect, useState } from 'react';
import { Search, ShieldCheck, RefreshCw, Download, Printer, ChevronLeft, ChevronRight } from 'lucide-react';
import { formatETB, downloadCsv, type FinancialAuditEntry } from './shared';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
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

interface FinancialAuditLogsSectionProps {
  logs: FinancialAuditEntry[];
  search: string;
  onSearchChange: (val: string) => void;
  severityFilter: string;
  onSeverityFilterChange: (val: string) => void;
  actionFilter: string;
  onActionFilterChange: (val: string) => void;
  fromDate: string;
  onFromDateChange: (val: string) => void;
  toDate: string;
  onToDateChange: (val: string) => void;
  onResetFilters: () => void;
  loading: boolean;
  onRefresh: () => void;
}

const PAGE_SIZE = 25;

const SEVERITY_VARIANT: Record<string, 'danger' | 'warning' | 'neutral'> = {
  critical: 'danger',
  warning: 'warning',
  info: 'neutral',
};

export function FinancialAuditLogsSection({
  logs,
  search,
  onSearchChange,
  severityFilter,
  onSeverityFilterChange,
  actionFilter,
  onActionFilterChange,
  fromDate,
  onFromDateChange,
  toDate,
  onToDateChange,
  onResetFilters,
  loading,
  onRefresh,
}: FinancialAuditLogsSectionProps) {
  const [page, setPage] = useState(1);

  const uniqueActions = Array.from(new Set(logs.map((l) => l.action))).sort();

  const fromMs = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : null;
  const toMs = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : null;

  const filtered = logs.filter((entry) => {
    if (severityFilter !== 'ALL' && (entry.severity || 'info') !== severityFilter) {
      return false;
    }
    if (actionFilter !== 'ALL' && entry.action !== actionFilter) {
      return false;
    }
    if (fromMs !== null && Number.isFinite(fromMs) && entry.timestamp < fromMs) {
      return false;
    }
    if (toMs !== null && Number.isFinite(toMs) && entry.timestamp > toMs) {
      return false;
    }
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      entry.action.toLowerCase().includes(q) ||
      entry.details.toLowerCase().includes(q) ||
      entry.actorName.toLowerCase().includes(q) ||
      entry.actorId.toLowerCase().includes(q) ||
      (entry.affectedPlayerId || '').toLowerCase().includes(q) ||
      (entry.affectedPlayerName || '').toLowerCase().includes(q) ||
      (entry.affectedPlayerUsername || '').toLowerCase().includes(q) ||
      (entry.reason || '').toLowerCase().includes(q) ||
      (entry.referenceId || entry.entityId || '').toLowerCase().includes(q)
    );
  });

  useEffect(() => {
    setPage(1);
  }, [search, severityFilter, actionFilter, fromDate, toDate]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleExportCsv = () => {
    const headers = [
      'Audit ID',
      'Timestamp',
      'Admin / Actor ID',
      'Admin / Actor Name',
      'Role',
      'Severity',
      'Action',
      'Affected Player ID',
      'Affected Player Name',
      'Amount (ETB)',
      'Before Balance (ETB)',
      'After Balance (ETB)',
      'Reference ID',
      'Reason',
      'Details',
    ];
    const rows = filtered.map((e) => [
      e.id,
      new Date(e.timestamp).toISOString(),
      e.actorId,
      e.actorName,
      e.actorRole,
      e.severity || 'info',
      e.action,
      e.affectedPlayerId || '',
      e.affectedPlayerName || '',
      e.amountETB !== undefined ? e.amountETB.toFixed(2) : '',
      e.previousBalanceETB !== undefined ? e.previousBalanceETB.toFixed(2) : '',
      e.newBalanceETB !== undefined ? e.newBalanceETB.toFixed(2) : '',
      e.referenceId || e.entityId || '',
      e.reason || '',
      e.details,
    ]);
    downloadCsv(`bingo-financial-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
  };

  const hasFilters =
    search.trim() !== '' ||
    severityFilter !== 'ALL' ||
    actionFilter !== 'ALL' ||
    fromDate !== '' ||
    toDate !== '';

  return (
    <div className="space-y-4">
      <Card padding="sm" className="space-y-3">
        <CardHeader className="flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#faf6e8] border border-[#e5d8a7] text-[#8a6e0b] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <CardTitle>Admin Financial Audit Logs</CardTitle>
              <CardDescription className="text-xs">
                Immutable security trail of administrator &amp; system financial actions including actor, affected player, amount, reason, timestamp, and before/after balances.
              </CardDescription>
            </div>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <Button
              variant="neutral"
              size="xs"
              onClick={onRefresh}
              leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
              title="Refresh Audit Logs"
            >
              Refresh
            </Button>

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
              disabled={filtered.length === 0}
              onClick={handleExportCsv}
              leftIcon={<Download className="w-3.5 h-3.5" />}
            >
              Export CSV ({filtered.length})
            </Button>
          </div>
        </CardHeader>

        <div className="no-print grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="lg:col-span-2">
            <Input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search admin, player, action, reason..."
              leftAddon={<Search className="w-4 h-4" />}
            />
          </div>

          <Select
            value={actionFilter}
            onChange={(e) => onActionFilterChange(e.target.value)}
            aria-label="Filter audit logs by action"
          >
            <option value="ALL">All Actions</option>
            {uniqueActions.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </Select>

          <Select
            value={severityFilter}
            onChange={(e) => onSeverityFilterChange(e.target.value)}
            aria-label="Filter audit logs by severity"
            options={[
              { value: 'ALL', label: 'All Severities' },
              { value: 'info', label: 'Info' },
              { value: 'warning', label: 'Warning' },
              { value: 'critical', label: 'Critical' },
            ]}
          />

          <div className="lg:col-span-2 flex items-center gap-1.5">
            <Input
              type="date"
              tabular
              value={fromDate}
              onChange={(e) => onFromDateChange(e.target.value)}
              aria-label="Audit from date"
              containerClassName="flex-1"
            />
            <span className="text-[#737370] text-xs shrink-0">→</span>
            <Input
              type="date"
              tabular
              value={toDate}
              onChange={(e) => onToDateChange(e.target.value)}
              aria-label="Audit to date"
              containerClassName="flex-1"
            />
          </div>
        </div>

        {hasFilters && (
          <div className="no-print flex justify-end">
            <Button variant="ghost" size="xs" onClick={onResetFilters}>
              Reset Filters
            </Button>
          </div>
        )}
      </Card>

      {/* Desktop Table View */}
      <TableContainer className="hidden md:block">
        <Table>
          <TableHeader>
            <tr>
              <TableHead>Timestamp</TableHead>
              <TableHead>Administrator / Actor</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Affected Player</TableHead>
              <TableHead align="right">Amount</TableHead>
              <TableHead>Before → After Balance</TableHead>
              <TableHead>Reason &amp; Details</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {pageItems.length === 0 ? (
              <TableEmpty
                colSpan={7}
                title="No financial audit events match your filter"
                description="Adjust search terms or date range to inspect earlier ledger and security events."
              />
            ) : (
              pageItems.map((entry) => {
                const sev = entry.severity || 'info';
                const sevVariant = SEVERITY_VARIANT[sev] || 'neutral';
                const hasBalanceChange =
                  entry.previousBalanceETB !== undefined && entry.newBalanceETB !== undefined;
                const hasReservedChange =
                  entry.previousReservedETB !== undefined &&
                  entry.newReservedETB !== undefined &&
                  entry.previousReservedETB !== entry.newReservedETB;

                return (
                  <TableRow key={entry.id} className="align-top">
                    <TableCell tabular className="text-[11px] text-[#525250] whitespace-nowrap">
                      {new Date(entry.timestamp).toLocaleString()}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="font-semibold text-[#171717] text-xs">{entry.actorName}</div>
                      <div className="text-[10px] font-mono text-[#737370]">
                        {entry.actorId} · {entry.actorRole}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap space-y-1">
                      <div className="font-mono font-bold text-xs text-[#171717]">{entry.action}</div>
                      <Badge variant={sevVariant}>{sev.toUpperCase()}</Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {entry.affectedPlayerId ? (
                        <div>
                          <div className="font-semibold text-xs text-[#171717]">
                            {entry.affectedPlayerName || entry.affectedPlayerId}
                          </div>
                          <div className="text-[10px] font-mono text-[#737370]">
                            {entry.affectedPlayerUsername
                              ? `@${entry.affectedPlayerUsername} · `
                              : ''}
                            {entry.affectedPlayerId}
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-[#737370]">—</span>
                      )}
                    </TableCell>
                    <TableCell align="right" tabular className="font-bold text-xs whitespace-nowrap">
                      {entry.amountETB !== undefined ? formatETB(entry.amountETB) : '—'}
                    </TableCell>
                    <TableCell tabular className="text-[11px] text-[#525250] whitespace-nowrap">
                      {hasBalanceChange ? (
                        <div>
                          {entry.previousBalanceETB!.toFixed(2)} → {entry.newBalanceETB!.toFixed(2)}{' '}
                          ETB
                        </div>
                      ) : (
                        <span className="text-[#737370]">—</span>
                      )}
                      {hasReservedChange && (
                        <div className="text-[10px] text-[#b45309]">
                          Res: {entry.previousReservedETB!.toFixed(2)} →{' '}
                          {entry.newReservedETB!.toFixed(2)}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-[#525250] max-w-md space-y-0.5">
                      {entry.reason && entry.reason !== entry.details && (
                        <div className="font-semibold text-[#171717]">Reason: {entry.reason}</div>
                      )}
                      <div>{entry.details}</div>
                      {(entry.referenceId || entry.entityId) && (
                        <div className="text-[10px] font-mono text-[#737370]">
                          Ref: {entry.referenceId || entry.entityId}
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </TableContainer>

      {/* Mobile Card List View */}
      <div className="md:hidden space-y-2.5">
        {pageItems.length === 0 ? (
          <Card padding="md" className="text-center text-xs text-[#525250]">
            No financial audit events match your filter.
          </Card>
        ) : (
          pageItems.map((entry) => {
            const sev = entry.severity || 'info';
            const sevVariant = SEVERITY_VARIANT[sev] || 'neutral';
            const hasBalanceChange =
              entry.previousBalanceETB !== undefined && entry.newBalanceETB !== undefined;

            return (
              <Card key={entry.id} padding="sm" className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-bold text-[#171717] break-all">
                      {entry.action}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-[#737370]">
                      {new Date(entry.timestamp).toLocaleString()}
                    </div>
                  </div>
                  <Badge variant={sevVariant}>{sev.toUpperCase()}</Badge>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs bg-[#fafafa] border border-[#e5e5e3] rounded-lg p-2.5">
                  <div>
                    <div className="text-[10px] text-[#737370] uppercase font-semibold">Actor</div>
                    <div className="font-semibold text-[#171717] truncate">{entry.actorName}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#737370] uppercase font-semibold">Amount</div>
                    <div className="font-mono tabular-nums font-bold text-[#171717]">
                      {entry.amountETB !== undefined ? formatETB(entry.amountETB) : '—'}
                    </div>
                  </div>
                  {entry.affectedPlayerId && (
                    <div className="col-span-2">
                      <div className="text-[10px] text-[#737370] uppercase font-semibold">
                        Affected Player
                      </div>
                      <div className="font-semibold text-[#171717]">
                        {entry.affectedPlayerName || entry.affectedPlayerId}
                      </div>
                    </div>
                  )}
                  {hasBalanceChange && (
                    <div className="col-span-2">
                      <div className="text-[10px] text-[#737370] uppercase font-semibold">
                        Balance Change
                      </div>
                      <div className="font-mono tabular-nums text-[#171717]">
                        {entry.previousBalanceETB!.toFixed(2)} → {entry.newBalanceETB!.toFixed(2)}{' '}
                        ETB
                      </div>
                    </div>
                  )}
                </div>

                <div className="text-xs text-[#525250] space-y-0.5">
                  {entry.reason && entry.reason !== entry.details && (
                    <div className="font-semibold text-[#171717]">Reason: {entry.reason}</div>
                  )}
                  <p className="break-words">{entry.details}</p>
                  {(entry.referenceId || entry.entityId) && (
                    <div className="text-[10px] font-mono text-[#737370]">
                      Ref: {entry.referenceId || entry.entityId}
                    </div>
                  )}
                </div>
              </Card>
            );
          })
        )}
      </div>

      {/* Pagination */}
      {filtered.length > PAGE_SIZE && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 text-xs text-[#525250]">
          <span className="font-mono tabular-nums">
            Showing {(safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length} events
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
    </div>
  );
}
