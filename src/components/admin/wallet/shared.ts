import type {
  Wallet,
  WalletLedgerEntry,
  WithdrawalRequest,
  DepositRequest,
  FinancialRestrictionScope,
} from '../../../types/wallet';

export interface AdminWalletRecord extends Wallet {
  username: string;
  displayName: string;
  email: string;
  phoneNumber?: string;
  accountStatus?: 'active' | 'suspended' | 'frozen';
  depositCooldownUntil?: number;
  depositCooldownReason?: string;
  restrictionScope?: FinancialRestrictionScope;
  restrictionUntil?: number | null;
  restrictionReason?: string;
  restrictionBy?: string;
  restrictionUpdatedAt?: number;
  riskEscalated?: boolean;
  riskEscalationReason?: string;
  escalatedAt?: number;
  escalatedBy?: string;
  depositRiskFlag?: boolean;
  openFraudAlertsCount?: number;
  role: string;
  totalDeposited?: number;
  totalWithdrawn?: number;
  totalBingoPrizes?: number;
  pendingWithdrawalsCount?: number;
  transactionCount?: number;
  lastTransactionAt?: number;
}

export interface AdminLedgerRecord extends WalletLedgerEntry {
  userDisplayName: string;
  username: string;
  direction?: 'credit' | 'debit';
  actorName?: string;
  actorRole?: string;
}

export interface AdminWithdrawalRecord extends WithdrawalRequest {
  userDisplayName: string;
  username: string;
  email?: string;
  currentAvailableBalance: number;
  currentReservedBalance: number;
}

export interface AdminDepositRecord extends DepositRequest {
  userDisplayName: string;
  username: string;
}

export interface FinancialAuditEntry {
  id: string;
  timestamp: number;
  actorId: string;
  actorName: string;
  actorRole: 'admin' | 'host' | 'system' | 'player';
  action: string;
  entityType: string;
  entityId?: string;
  affectedPlayerId?: string;
  affectedPlayerName?: string;
  affectedPlayerUsername?: string;
  amountETB?: number;
  reason?: string;
  previousBalanceETB?: number;
  newBalanceETB?: number;
  previousReservedETB?: number;
  newReservedETB?: number;
  referenceId?: string;
  details: string;
  severity?: 'info' | 'warning' | 'critical';
}

export function formatETB(value: number): string {
  const num = Number.isFinite(value) ? value : 0;
  return `${num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ETB`;
}

export function sanitizeCsvCell(val: string | number | undefined | null): string {
  if (val === undefined || val === null) return '';
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : '';
  }
  let str = String(val);
  // Prevent CSV / spreadsheet formula injection when opened in Excel or Google Sheets
  if (/^[=+\-@\t\r]/.test(str) && !/^-?\d+(?:\.\d+)?$/.test(str.trim())) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvContent(headers: string[], rows: Array<Array<string | number | undefined | null>>): string {
  return [
    headers.map((h) => sanitizeCsvCell(h)).join(','),
    ...rows.map((r) => r.map((cell) => sanitizeCsvCell(cell)).join(',')),
  ].join('\n');
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number | undefined | null>>): void {
  const csv = buildCsvContent(headers, rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
