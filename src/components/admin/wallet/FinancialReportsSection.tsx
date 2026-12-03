import React from 'react';
import { Download, BarChart3, RefreshCw, Printer, Scale } from 'lucide-react';
import type {
  FinancialReportPeriod,
  FinancialReportResponse,
  WalletTransactionType,
} from '../../../types/wallet';
import { formatETB, downloadCsv } from './shared';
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

interface FinancialReportsSectionProps {
  period: FinancialReportPeriod;
  onPeriodChange: (period: FinancialReportPeriod) => void;
  transactionType: WalletTransactionType | 'ALL';
  onTransactionTypeChange: (type: WalletTransactionType | 'ALL') => void;
  fromDate: string;
  onFromDateChange: (val: string) => void;
  toDate: string;
  onToDateChange: (val: string) => void;
  onClearFilters: () => void;
  report: FinancialReportResponse | null;
  loading: boolean;
  onRefresh: () => void;
}

export function FinancialReportsSection({
  period,
  onPeriodChange,
  transactionType,
  onTransactionTypeChange,
  fromDate,
  onFromDateChange,
  toDate,
  onToDateChange,
  onClearFilters,
  report,
  loading,
  onRefresh,
}: FinancialReportsSectionProps) {
  const handleExportCsv = () => {
    if (!report) return;
    const headers = [
      'Period Key',
      'Period Label',
      'Transaction Type Filter',
      'Deposits Count',
      'Deposits Total (ETB)',
      'Telebirr Deposits (ETB)',
      'CBE Deposits (ETB)',
      'Withdrawals Paid Count',
      'Withdrawals Paid (ETB)',
      'Bingo Prizes Count',
      'Bingo Prizes (ETB)',
      'Entry Fees Count',
      'Entry Fees (ETB)',
      'Refunds (ETB)',
      'Adjustment Credits (ETB)',
      'Adjustment Debits (ETB)',
      'Net Adjustments (ETB)',
      'Net Cashflow (ETB)',
      'House Gaming Margin (ETB)',
    ];
    const rows = report.buckets.map((b) => [
      b.periodKey,
      b.label,
      report.transactionType || transactionType || 'ALL',
      b.depositsCount,
      b.depositsETB.toFixed(2),
      b.telebirrDepositsETB.toFixed(2),
      b.cbeDepositsETB.toFixed(2),
      b.withdrawalsPaidCount,
      b.withdrawalsPaidETB.toFixed(2),
      b.bingoPrizesCount,
      b.bingoPrizesETB.toFixed(2),
      b.entryFeesCount ?? 0,
      (b.entryFeesETB ?? 0).toFixed(2),
      b.refundsETB.toFixed(2),
      (b.adjustmentCreditsETB ?? 0).toFixed(2),
      (b.adjustmentDebitsETB ?? 0).toFixed(2),
      b.adjustmentsNetETB.toFixed(2),
      b.netCashflowETB.toFixed(2),
      (b.houseGamingMarginETB ?? 0).toFixed(2),
    ]);
    downloadCsv(
      `bingo-financial-report-${period}-${transactionType.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`,
      headers,
      rows
    );
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-4">
      <Card padding="sm" className="space-y-3">
        <CardHeader className="flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#faf6e8] border border-[#e5d8a7] text-[#8a6e0b] flex items-center justify-center shrink-0">
              <BarChart3 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <CardTitle>Financial Reports</CardTitle>
              <CardDescription className="text-xs">
                Daily, weekly, and monthly reports calculated from completed wallet ledger transactions with date range, transaction-type filters, CSV export, and print support.
              </CardDescription>
            </div>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-[#ededed] p-1 border border-[#d4d4d4]">
              {(['daily', 'weekly', 'monthly'] as FinancialReportPeriod[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => onPeriodChange(p)}
                  className={`px-3 py-1 rounded-md text-xs font-display font-semibold capitalize cursor-pointer transition ${
                    period === p
                      ? 'bg-white text-[#171717] shadow-[var(--shadow-xs)]'
                      : 'text-[#525250] hover:text-[#171717]'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>

            <Button
              variant="neutral"
              size="xs"
              onClick={onRefresh}
              leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
              title="Refresh Report"
            >
              Refresh
            </Button>

            <Button
              variant="outline"
              size="xs"
              onClick={handlePrint}
              leftIcon={<Printer className="w-3.5 h-3.5" />}
            >
              Print Report
            </Button>

            <Button
              variant="primary"
              size="xs"
              disabled={!report || report.buckets.length === 0}
              onClick={handleExportCsv}
              leftIcon={<Download className="w-3.5 h-3.5" />}
            >
              Export CSV
            </Button>
          </div>
        </CardHeader>

        <div className="no-print grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-end">
          <Input
            label="From Date"
            type="date"
            tabular
            value={fromDate}
            onChange={(e) => onFromDateChange(e.target.value)}
            aria-label="Report from date"
          />
          <Input
            label="To Date"
            type="date"
            tabular
            value={toDate}
            onChange={(e) => onToDateChange(e.target.value)}
            aria-label="Report to date"
          />
          <Select
            label="Transaction Type"
            value={transactionType}
            onChange={(e) => onTransactionTypeChange(e.target.value as WalletTransactionType | 'ALL')}
            aria-label="Report transaction type filter"
            options={[
              { value: 'ALL', label: 'All Completed Types' },
              { value: 'DEPOSIT', label: 'Deposits (DEPOSIT)' },
              { value: 'WITHDRAWAL', label: 'Paid Withdrawals (WITHDRAWAL)' },
              { value: 'BINGO_PRIZE', label: 'Bingo Prizes (BINGO_PRIZE)' },
              { value: 'REFUND', label: 'Refunds (REFUND)' },
              { value: 'ADMIN_ADJUSTMENT', label: 'Manual Adjustments (ADMIN_ADJUSTMENT)' },
              { value: 'ENTRY_FEE', label: 'Game Entry Fees (ENTRY_FEE)' },
            ]}
          />

          <div className="flex items-center">
            {(fromDate || toDate || transactionType !== 'ALL') && (
              <Button variant="ghost" size="sm" onClick={onClearFilters}>
                Reset Filters
              </Button>
            )}
          </div>
        </div>

        <div className="hidden print:block text-[11px] text-[#525250] pt-1">
          Period: <strong className="capitalize">{period}</strong> · Type Filter:{' '}
          <strong>{transactionType}</strong> · Range:{' '}
          <strong>{fromDate || 'Beginning'} → {toDate || 'Present'}</strong> · Generated:{' '}
          {report ? new Date(report.generatedAt).toLocaleString() : new Date().toLocaleString()}
        </div>
      </Card>

      {report && (
        <>
          {report.liabilitiesSnapshot && (
            <Card padding="sm" className="bg-[#171717] border-[#2e2e2c] text-white space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-display font-bold">
                  <Scale className="w-4 h-4 text-[#e5d8a7]" />
                  <span>Player Wallet Liabilities Snapshot (Balance Sheet)</span>
                </div>
                <span className="text-[11px] text-[#e5d8a7] font-medium">
                  Accounting Rule: Player wallet balances are liabilities owed to players, separate from house revenue or cashflow.
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="bg-white/5 border border-white/10 rounded-lg p-3">
                  <div className="text-[10px] uppercase text-[#a3a3a0] font-semibold">
                    Total Player Liabilities
                  </div>
                  <div className="text-sm font-bold font-mono tabular-nums mt-0.5 text-white">
                    {formatETB(report.liabilitiesSnapshot.totalPlayerLiabilitiesETB)}
                  </div>
                </div>
                <div className="bg-white/5 border border-white/10 rounded-lg p-3">
                  <div className="text-[10px] uppercase text-[#86efac] font-semibold">
                    Available Owed
                  </div>
                  <div className="text-sm font-bold font-mono tabular-nums text-[#86efac] mt-0.5">
                    {formatETB(report.liabilitiesSnapshot.totalAvailableETB)}
                  </div>
                </div>
                <div className="bg-white/5 border border-white/10 rounded-lg p-3">
                  <div className="text-[10px] uppercase text-[#fde68a] font-semibold">
                    Reserved Holds Owed
                  </div>
                  <div className="text-sm font-bold font-mono tabular-nums text-[#fde68a] mt-0.5">
                    {formatETB(report.liabilitiesSnapshot.totalReservedETB)}
                  </div>
                </div>
                <div className="bg-[#8a6e0b]/20 border border-[#8a6e0b]/50 rounded-lg p-3">
                  <div className="text-[10px] uppercase text-[#e5d8a7] font-semibold">
                    House Gaming Margin
                  </div>
                  <div className="text-sm font-bold font-mono tabular-nums text-[#faf6e8] mt-0.5">
                    {(report.totals.houseGamingMarginETB ?? 0) >= 0 ? '+' : ''}
                    {formatETB(report.totals.houseGamingMarginETB ?? 0)}
                  </div>
                </div>
              </div>
            </Card>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Card padding="sm">
              <div className="text-[10px] font-semibold uppercase text-[#737370]">Period Deposits</div>
              <div className="text-base font-bold font-mono tabular-nums text-[#15803d] mt-1">
                {formatETB(report.totals.depositsETB)}
              </div>
              <div className="text-[11px] text-[#525250] mt-0.5 font-mono tabular-nums">
                Telebirr {formatETB(report.totals.telebirrDepositsETB)} · CBE{' '}
                {formatETB(report.totals.cbeDepositsETB)}
              </div>
            </Card>

            <Card padding="sm">
              <div className="text-[10px] font-semibold uppercase text-[#737370]">
                Withdrawals Paid
              </div>
              <div className="text-base font-bold font-mono tabular-nums text-[#dc2626] mt-1">
                {formatETB(report.totals.withdrawalsPaidETB)}
              </div>
              <div className="text-[11px] text-[#525250] mt-0.5 font-mono tabular-nums">
                {report.totals.withdrawalsPaidCount} completed payout(s)
              </div>
            </Card>

            <Card padding="sm">
              <div className="text-[10px] font-semibold uppercase text-[#737370]">
                Bingo Prize Credits
              </div>
              <div className="text-base font-bold font-mono tabular-nums text-[#8a6e0b] mt-1">
                {formatETB(report.totals.bingoPrizesETB)}
              </div>
              <div className="text-[11px] text-[#525250] mt-0.5 font-mono tabular-nums">
                {report.totals.bingoPrizesCount} finalized prize credit(s)
              </div>
            </Card>

            <Card padding="sm">
              <div className="text-[10px] font-semibold uppercase text-[#737370]">
                Net Cashflow (Deposits − Paid)
              </div>
              <div
                className={`text-base font-bold font-mono tabular-nums mt-1 ${
                  report.totals.netCashflowETB >= 0 ? 'text-[#171717]' : 'text-[#dc2626]'
                }`}
              >
                {report.totals.netCashflowETB >= 0 ? '+' : ''}
                {formatETB(report.totals.netCashflowETB)}
              </div>
              <div className="text-[11px] text-[#525250] mt-0.5 font-mono tabular-nums">
                Refunds: {formatETB(report.totals.refundsETB)} · Adj:{' '}
                {report.totals.adjustmentsNetETB >= 0 ? '+' : ''}
                {formatETB(report.totals.adjustmentsNetETB)}
              </div>
            </Card>
          </div>

          {/* Desktop Table View */}
          <TableContainer className="hidden md:block">
            <Table>
              <TableHeader>
                <tr>
                  <TableHead>Period</TableHead>
                  <TableHead align="right">Deposits</TableHead>
                  <TableHead align="right">Telebirr</TableHead>
                  <TableHead align="right">CBE</TableHead>
                  <TableHead align="right">Withdrawals Paid</TableHead>
                  <TableHead align="right">Bingo Prizes</TableHead>
                  <TableHead>Refunds / Adj</TableHead>
                  <TableHead align="right">Net Cashflow</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {report.buckets.length === 0 ? (
                  <TableEmpty
                    colSpan={8}
                    title="No completed financial activity recorded"
                    description="Adjust date range or transaction type filters to review ledger buckets."
                  />
                ) : (
                  report.buckets.map((b) => (
                    <TableRow key={b.periodKey}>
                      <TableCell className="font-semibold text-[#171717] whitespace-nowrap">
                        {b.label}
                      </TableCell>
                      <TableCell align="right" tabular className="font-bold text-[#15803d] whitespace-nowrap">
                        {formatETB(b.depositsETB)}
                        <span className="text-[10px] text-[#737370] font-normal ml-1">
                          ({b.depositsCount})
                        </span>
                      </TableCell>
                      <TableCell align="right" tabular className="text-[#525250] whitespace-nowrap">
                        {formatETB(b.telebirrDepositsETB)}
                      </TableCell>
                      <TableCell align="right" tabular className="text-[#525250] whitespace-nowrap">
                        {formatETB(b.cbeDepositsETB)}
                      </TableCell>
                      <TableCell align="right" tabular className="font-bold text-[#dc2626] whitespace-nowrap">
                        {formatETB(b.withdrawalsPaidETB)}
                        <span className="text-[10px] text-[#737370] font-normal ml-1">
                          ({b.withdrawalsPaidCount})
                        </span>
                      </TableCell>
                      <TableCell align="right" tabular className="font-bold text-[#8a6e0b] whitespace-nowrap">
                        {formatETB(b.bingoPrizesETB)}
                        <span className="text-[10px] text-[#737370] font-normal ml-1">
                          ({b.bingoPrizesCount})
                        </span>
                      </TableCell>
                      <TableCell tabular className="text-[11px] text-[#525250] whitespace-nowrap">
                        Ref {b.refundsETB.toFixed(2)} · Adj {b.adjustmentsNetETB.toFixed(2)}
                      </TableCell>
                      <TableCell
                        align="right"
                        tabular
                        className={`font-bold whitespace-nowrap ${
                          b.netCashflowETB >= 0 ? 'text-[#171717]' : 'text-[#dc2626]'
                        }`}
                      >
                        {b.netCashflowETB >= 0 ? '+' : ''}
                        {formatETB(b.netCashflowETB)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>

          {/* Mobile Card View */}
          <div className="md:hidden space-y-2.5">
            {report.buckets.length === 0 ? (
              <Card padding="md" className="text-center text-xs text-[#525250]">
                No completed financial activity recorded for the selected filters.
              </Card>
            ) : (
              report.buckets.map((b) => (
                <Card key={b.periodKey} padding="sm" className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display font-bold text-sm text-[#171717]">{b.label}</span>
                    <Badge variant={b.netCashflowETB >= 0 ? 'success' : 'danger'}>
                      {b.netCashflowETB >= 0 ? '+' : ''}
                      {formatETB(b.netCashflowETB)}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs bg-[#fafafa] border border-[#e5e5e3] rounded-lg p-2.5">
                    <div>
                      <div className="text-[10px] text-[#737370] uppercase font-semibold">Deposits</div>
                      <div className="font-mono tabular-nums font-bold text-[#15803d]">
                        {formatETB(b.depositsETB)} ({b.depositsCount})
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#737370] uppercase font-semibold">Withdrawals</div>
                      <div className="font-mono tabular-nums font-bold text-[#dc2626]">
                        {formatETB(b.withdrawalsPaidETB)} ({b.withdrawalsPaidCount})
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#737370] uppercase font-semibold">Prizes</div>
                      <div className="font-mono tabular-nums font-bold text-[#8a6e0b]">
                        {formatETB(b.bingoPrizesETB)} ({b.bingoPrizesCount})
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#737370] uppercase font-semibold">Channels</div>
                      <div className="font-mono tabular-nums text-[11px] text-[#525250]">
                        TB {b.telebirrDepositsETB.toFixed(0)} / CBE {b.cbeDepositsETB.toFixed(0)}
                      </div>
                    </div>
                  </div>
                </Card>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}
