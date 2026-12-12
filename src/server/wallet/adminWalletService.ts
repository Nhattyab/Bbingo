import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  db as defaultDb,
  type DbUserRow,
  etbToMinor,
  minorToEtb,
  roundMoney,
} from '../db/sqlite.ts';
import { recordPaymentAuditEvent } from './paymentAuditService.ts';
import { safeEmitFinancialNotification } from './notificationService.ts';
import type {
  DepositProvider,
  DepositRequestStatus,
  FinancialOverviewMetrics,
  FinancialReportBucket,
  FinancialReportPeriod,
  FinancialReportResponse,
  FinancialRestrictionScope,
  FraudAlertRecord,
  FraudAlertSeverity,
  FraudAlertStatus,
  FraudAlertType,
  FraudMonitoringSummary,
  FraudRateLimitConfig,
  FraudSuspiciousDepositRecord,
  PaymentSettingsConfig,
  PlayerFraudHistoryResponse,
  PlayerFraudRiskProfile,
  PlayerRiskRestrictionInfo,
  ReceivingAccount,
  ReconciliationDiscrepancy,
  ReconciliationReport,
  WalletLedgerEntry,
  WalletTransactionStatus,
  WalletTransactionType,
  WithdrawalRequest,
  WithdrawalRequestStatus,
  WithdrawalStatusHistoryEntry,
} from '../../types/wallet.ts';

export type Phase1DepositStatus =
  | 'PENDING'
  | 'VERIFIED'
  | 'REJECTED'
  | 'DUPLICATE'
  | 'RECEIVER_MISMATCH'
  | 'AMOUNT_MISMATCH'
  | 'FAILED'
  | 'MANUAL_REVIEW';

export function canonicalPaymentAccountKey(provider: string, account: string): string {
  const compact = String(account || '').trim().replace(/[\s()-]/g, '');
  if (String(provider).toLowerCase() === 'telebirr') {
    if (/^\+251(9|7)\d{8}$/.test(compact)) return `0${compact.slice(4)}`;
    if (/^251(9|7)\d{8}$/.test(compact)) return `0${compact.slice(3)}`;
  }
  return compact.toUpperCase();
}

export class AdminWalletError extends Error {
  statusCode: number;
  code: string;
  constructor(message: string, statusCode: number = 400, code: string = 'WALLET_ADMIN_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface WalletActor {
  id: string;
  displayName: string;
  username?: string;
  role: 'player' | 'host' | 'admin' | 'system';
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function normalizeLedgerEntryType(raw: string): WalletTransactionType {
  switch (raw) {
    case 'DEPOSIT':
    case 'telebirr_deposit':
      return 'DEPOSIT';
    case 'WITHDRAWAL':
      return 'WITHDRAWAL';
    case 'WITHDRAWAL_RELEASE':
      return 'WITHDRAWAL_RELEASE';
    case 'BINGO_PRIZE':
    case 'prize_payout':
      return 'BINGO_PRIZE';
    case 'REFUND':
      return 'REFUND';
    case 'ADMIN_ADJUSTMENT':
    case 'admin_credit':
    case 'admin_debit':
      return 'ADMIN_ADJUSTMENT';
    case 'opening_balance':
    case 'OPENING_BALANCE':
      return 'OPENING_BALANCE';
    case 'entry_fee':
    case 'ENTRY_FEE':
      return 'ENTRY_FEE';
    default:
      return 'ADMIN_ADJUSTMENT';
  }
}

function getIsoWeekKey(ts: number): { key: string; label: string } {
  const d = new Date(ts);
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  const key = `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  return { key, label: `Week ${String(weekNo).padStart(2, '0')}, ${utc.getUTCFullYear()}` };
}

function getPeriodBucketMeta(ts: number, period: FinancialReportPeriod): { key: string; label: string } {
  const d = new Date(ts);
  if (period === 'monthly') {
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', timeZone: 'UTC' });
    return { key, label };
  }
  if (period === 'weekly') {
    return getIsoWeekKey(ts);
  }
  const key = d.toISOString().slice(0, 10);
  return { key, label: key };
}

export function normalizeTelebirrPhone(raw: string): string {
  const cleaned = raw.trim().replace(/[\s()-]/g, '');
  if (/^\+251(9|7)\d{8}$/.test(cleaned)) return `0${cleaned.slice(4)}`;
  if (/^251(9|7)\d{8}$/.test(cleaned)) return `0${cleaned.slice(3)}`;
  return cleaned;
}

export function validateWithdrawalDestination(
  provider: 'TELEBIRR' | 'CBE',
  destination: string
): { valid: boolean; normalized?: string; error?: string } {
  const trimmed = destination.trim();
  if (provider === 'TELEBIRR') {
    const norm = normalizeTelebirrPhone(trimmed);
    if (!/^0(9|7)\d{8}$/.test(norm)) {
      return {
        valid: false,
        error: 'Enter a valid Ethiopian Telebirr number (09XXXXXXXX or 07XXXXXXXX).',
      };
    }
    return { valid: true, normalized: norm };
  }
  const digits = trimmed.replace(/[\s-]+/g, '');
  if (!/^\d{10,16}$/.test(digits) || /^0+$/.test(digits) || /^(\d)\1+$/.test(digits)) {
    return {
      valid: false,
      error: 'Enter a valid CBE account number (10 to 16 digits).',
    };
  }
  return { valid: true, normalized: digits };
}

export class AdminWalletService {
  private readonly db: Database.Database;

  constructor(database: Database.Database = defaultDb) {
    this.db = database;
  }

  /**
   * Ensure user exists in SQLite without overwriting authoritative SQLite balances if already present.
   */
  syncUserRecord(user: {
    id: string;
    username: string;
    displayName: string;
    email: string;
    role: 'player' | 'host' | 'admin';
    balance: number;
    phoneNumber?: string;
    stats?: { gamesPlayed: number; bingosWon: number; cardsPlayed: number };
    passwordHash?: string;
  }): DbUserRow {
    const existing = this.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(user.id) as DbUserRow | undefined;

    if (existing) {
      this.db
        .prepare(
          `UPDATE users
           SET display_name = ?, email = ?, role = ?, phone_number = COALESCE(?, phone_number),
               games_played = ?, bingos_won = ?, cards_played = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          user.displayName,
          user.email,
          user.role,
          user.phoneNumber ?? null,
          user.stats?.gamesPlayed ?? existing.games_played,
          user.stats?.bingosWon ?? existing.bingos_won,
          user.stats?.cardsPlayed ?? existing.cards_played,
          Date.now(),
          user.id
        );
      return this.db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as DbUserRow;
    }

    const existingByUnique = this.db
      .prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?) LIMIT 1')
      .get(user.email, user.username) as DbUserRow | undefined;
    if (existingByUnique) {
      return existingByUnique;
    }

    const now = Date.now();
    const balanceMinor = Math.max(0, etbToMinor(Number(user.balance) || 0));
    const passwordHash =
      user.passwordHash || `${crypto.randomBytes(16).toString('hex')}:${crypto.randomBytes(64).toString('hex')}`;

    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO users (
            id, username, display_name, email, role, password_hash,
            balance, balance_minor, reserved_balance_minor, phone_number, account_status,
            games_played, bingos_won, cards_played, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'active', ?, ?, ?, ?, ?)`
        )
        .run(
          user.id,
          user.username,
          user.displayName,
          user.email,
          user.role,
          passwordHash,
          minorToEtb(balanceMinor),
          balanceMinor,
          user.phoneNumber ?? null,
          user.stats?.gamesPlayed ?? 0,
          user.stats?.bingosWon ?? 0,
          user.stats?.cardsPlayed ?? 0,
          now,
          now
        );

      if (balanceMinor > 0) {
        this.db
          .prepare(
            `INSERT OR IGNORE INTO wallet_ledger (
              id, user_id, entry_type, direction, amount_minor, currency,
              balance_before_minor, balance_after_minor, previous_reserved_minor, new_reserved_minor,
              reference_type, reference_id, external_reference, status, idempotency_key, actor_id, description, created_at
            ) VALUES (?, ?, 'opening_balance', 'credit', ?, 'ETB', 0, ?, 0, 0, 'migration', ?, NULL, 'COMPLETED', ?, 'system', ?, ?)`
          )
          .run(
            `led-open-${user.id}`,
            user.id,
            balanceMinor,
            balanceMinor,
            user.id,
            `opening_balance:${user.id}`,
            'Initial synced wallet balance',
            now
          );
      }
    }).immediate();

    return this.db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as DbUserRow;
  }

  getPaymentSettings(): PaymentSettingsConfig {
    let row = this.db
      .prepare('SELECT * FROM payment_settings_config WHERE id = ?')
      .get('default') as any;

    if (!row) {
      const now = Date.now();
      const defaultSteps = [
        'Select Telebirr or CBE.',
        'Copy the active receiving account number.',
        'Complete your transfer in Telebirr or CBE app.',
        'Enter the transaction reference number and transferred amount (ETB) to verify.',
      ];
      this.db
        .prepare(
          `INSERT OR IGNORE INTO payment_settings_config (
            id, deposits_enabled, withdrawals_enabled, telebirr_enabled, cbe_enabled,
            min_deposit_minor, max_deposit_minor, daily_deposit_limit_minor,
            min_withdrawal_minor, max_withdrawal_minor, daily_withdrawal_limit_minor,
            deposit_instructions_json, telebirr_instructions, cbe_instructions, updated_by, updated_at
          ) VALUES ('default', 1, 1, 1, 1, 1000, 5000000, 10000000, 5000, 5000000, 10000000, ?, '', '', 'system', ?)`
        )
        .run(JSON.stringify(defaultSteps), now);
      row = this.db.prepare('SELECT * FROM payment_settings_config WHERE id = ?').get('default');
    }

    return {
      currency: 'ETB',
      supportedCurrencies: ['ETB'],
      depositsEnabled: Boolean(row.deposits_enabled),
      withdrawalsEnabled: Boolean(row.withdrawals_enabled),
      telebirrEnabled: row.telebirr_enabled === undefined || row.telebirr_enabled === null ? true : Boolean(row.telebirr_enabled),
      cbeEnabled: row.cbe_enabled === undefined || row.cbe_enabled === null ? true : Boolean(row.cbe_enabled),
      minDepositETB: minorToEtb(row.min_deposit_minor),
      maxDepositETB: minorToEtb(row.max_deposit_minor),
      dailyDepositLimitETB: minorToEtb(row.daily_deposit_limit_minor),
      minWithdrawalETB: minorToEtb(row.min_withdrawal_minor),
      maxWithdrawalETB: minorToEtb(row.max_withdrawal_minor),
      dailyWithdrawalLimitETB: minorToEtb(row.daily_withdrawal_limit_minor),
      depositInstructions: parseJsonSafe<string[]>(row.deposit_instructions_json, []),
      telebirrInstructions: row.telebirr_instructions || '',
      cbeInstructions: row.cbe_instructions || '',
      verifyRateLimitPerMin: Number(row.verify_rate_limit_per_min ?? 6),
      verifyRateLimitPerHour: Number(row.verify_rate_limit_per_hour ?? 25),
      invalidRefThreshold: Number(row.invalid_ref_threshold ?? 4),
      mismatchThreshold: Number(row.mismatch_threshold ?? 3),
      unusualAmountThresholdETB: minorToEtb(Number(row.unusual_amount_threshold_minor ?? 1000000)),
      tempRestrictionMinutes: Number(row.temp_restriction_minutes ?? 15),
      updatedAt: Number(row.updated_at) || Date.now(),
      updatedBy: row.updated_by || undefined,
    };
  }

  savePaymentSettings(
    payload: Partial<PaymentSettingsConfig> & { reason?: string },
    actor: WalletActor
  ): PaymentSettingsConfig {
    const current = this.getPaymentSettings();
    const minDep = payload.minDepositETB ?? current.minDepositETB;
    const maxDep = payload.maxDepositETB ?? current.maxDepositETB;
    const dailyDep = payload.dailyDepositLimitETB ?? current.dailyDepositLimitETB;
    const minWd = payload.minWithdrawalETB ?? current.minWithdrawalETB;
    const maxWd = payload.maxWithdrawalETB ?? current.maxWithdrawalETB;
    const dailyWd = payload.dailyWithdrawalLimitETB ?? current.dailyWithdrawalLimitETB;
    const nextDepositsEnabled = payload.depositsEnabled !== undefined ? Boolean(payload.depositsEnabled) : current.depositsEnabled;
    const nextWithdrawalsEnabled = payload.withdrawalsEnabled !== undefined ? Boolean(payload.withdrawalsEnabled) : current.withdrawalsEnabled;
    const nextTelebirrEnabled = payload.telebirrEnabled !== undefined ? Boolean(payload.telebirrEnabled) : current.telebirrEnabled;
    const nextCbeEnabled = payload.cbeEnabled !== undefined ? Boolean(payload.cbeEnabled) : current.cbeEnabled;

    if ([minDep, maxDep, dailyDep, minWd, maxWd, dailyWd].some((v) => !Number.isFinite(v) || v <= 0)) {
      throw new AdminWalletError('All limit amounts must be positive numbers.', 400);
    }
    if (minDep > maxDep || dailyDep < maxDep) {
      throw new AdminWalletError('Invalid deposit limit hierarchy (min <= max <= daily).', 400);
    }
    if (minWd > maxWd || dailyWd < maxWd) {
      throw new AdminWalletError('Invalid withdrawal limit hierarchy (min <= max <= daily).', 400);
    }

    const ratePerMin = Math.round(Number(payload.verifyRateLimitPerMin ?? current.verifyRateLimitPerMin ?? 6));
    const ratePerHour = Math.round(Number(payload.verifyRateLimitPerHour ?? current.verifyRateLimitPerHour ?? 25));
    const invalidThreshold = Math.round(Number(payload.invalidRefThreshold ?? current.invalidRefThreshold ?? 4));
    const mismatchThreshold = Math.round(Number(payload.mismatchThreshold ?? current.mismatchThreshold ?? 3));
    const unusualAmountETB = Number(payload.unusualAmountThresholdETB ?? current.unusualAmountThresholdETB ?? 10000);
    const tempMinutes = Math.round(Number(payload.tempRestrictionMinutes ?? current.tempRestrictionMinutes ?? 15));

    if (
      !Number.isInteger(ratePerMin) || ratePerMin < 1 || ratePerMin > 120 ||
      !Number.isInteger(ratePerHour) || ratePerHour < ratePerMin || ratePerHour > 1000 ||
      !Number.isInteger(invalidThreshold) || invalidThreshold < 1 || invalidThreshold > 50 ||
      !Number.isInteger(mismatchThreshold) || mismatchThreshold < 1 || mismatchThreshold > 50 ||
      !Number.isFinite(unusualAmountETB) || unusualAmountETB <= 0 ||
      !Number.isInteger(tempMinutes) || tempMinutes < 1 || tempMinutes > 1440
    ) {
      throw new AdminWalletError('Invalid fraud rate-limit or threshold configuration.', 400);
    }

    const now = Date.now();
    this.db
      .prepare(
        `UPDATE payment_settings_config
         SET deposits_enabled = ?,
             withdrawals_enabled = ?,
             telebirr_enabled = ?,
             cbe_enabled = ?,
             min_deposit_minor = ?,
             max_deposit_minor = ?,
             daily_deposit_limit_minor = ?,
             min_withdrawal_minor = ?,
             max_withdrawal_minor = ?,
             daily_withdrawal_limit_minor = ?,
             deposit_instructions_json = ?,
             telebirr_instructions = ?,
             cbe_instructions = ?,
             verify_rate_limit_per_min = ?,
             verify_rate_limit_per_hour = ?,
             invalid_ref_threshold = ?,
             mismatch_threshold = ?,
             unusual_amount_threshold_minor = ?,
             temp_restriction_minutes = ?,
             updated_by = ?,
             updated_at = ?
         WHERE id = 'default'`
      )
      .run(
        nextDepositsEnabled ? 1 : 0,
        nextWithdrawalsEnabled ? 1 : 0,
        nextTelebirrEnabled ? 1 : 0,
        nextCbeEnabled ? 1 : 0,
        etbToMinor(minDep),
        etbToMinor(maxDep),
        etbToMinor(dailyDep),
        etbToMinor(minWd),
        etbToMinor(maxWd),
        etbToMinor(dailyWd),
        JSON.stringify(payload.depositInstructions ?? current.depositInstructions),
        payload.telebirrInstructions ?? current.telebirrInstructions,
        payload.cbeInstructions ?? current.cbeInstructions,
        ratePerMin,
        ratePerHour,
        invalidThreshold,
        mismatchThreshold,
        etbToMinor(unusualAmountETB),
        tempMinutes,
        actor.id,
        now
      );

    const changedFields: Record<string, { before: unknown; after: unknown }> = {};
    const trackChange = (key: string, before: unknown, after: unknown) => {
      if (before !== after) changedFields[key] = { before, after };
    };
    trackChange('depositsEnabled', current.depositsEnabled, nextDepositsEnabled);
    trackChange('withdrawalsEnabled', current.withdrawalsEnabled, nextWithdrawalsEnabled);
    trackChange('telebirrEnabled', current.telebirrEnabled, nextTelebirrEnabled);
    trackChange('cbeEnabled', current.cbeEnabled, nextCbeEnabled);
    trackChange('minDepositETB', current.minDepositETB, minDep);
    trackChange('maxDepositETB', current.maxDepositETB, maxDep);
    trackChange('dailyDepositLimitETB', current.dailyDepositLimitETB, dailyDep);
    trackChange('minWithdrawalETB', current.minWithdrawalETB, minWd);
    trackChange('maxWithdrawalETB', current.maxWithdrawalETB, maxWd);
    trackChange('dailyWithdrawalLimitETB', current.dailyWithdrawalLimitETB, dailyWd);
    trackChange('verifyRateLimitPerMin', current.verifyRateLimitPerMin, ratePerMin);
    trackChange('verifyRateLimitPerHour', current.verifyRateLimitPerHour, ratePerHour);
    trackChange('invalidRefThreshold', current.invalidRefThreshold, invalidThreshold);
    trackChange('mismatchThreshold', current.mismatchThreshold, mismatchThreshold);
    trackChange('unusualAmountThresholdETB', current.unusualAmountThresholdETB, unusualAmountETB);
    trackChange('tempRestrictionMinutes', current.tempRestrictionMinutes, tempMinutes);

    const cleanReason =
      typeof payload.reason === 'string' && payload.reason.trim()
        ? payload.reason.trim()
        : `Updated payment configuration (${Object.keys(changedFields).length > 0 ? Object.keys(changedFields).join(', ') : 'settings saved'})`;

    recordPaymentAuditEvent({
      actorId: actor.id,
      actorName: actor.displayName,
      actorRole: 'admin',
      eventType: 'PAYMENT_SETTINGS_UPDATED',
      details: `Updated wallet limits, payment methods & risk controls: ${cleanReason} (Deposits=${nextDepositsEnabled}, Telebirr=${nextTelebirrEnabled}, CBE=${nextCbeEnabled}, Withdrawals=${nextWithdrawalsEnabled}, Dep=${minDep}-${maxDep}/day ${dailyDep}, Wd=${minWd}-${maxWd}/day ${dailyWd}).`,
      metadata: {
        reason: cleanReason,
        changedFields,
        updatedAt: now,
      },
      severity: !nextDepositsEnabled || !nextWithdrawalsEnabled || !nextTelebirrEnabled || !nextCbeEnabled ? 'warning' : 'info',
    });

    return this.getPaymentSettings();
  }

  listReceivingAccounts(): ReceivingAccount[] {
    const rows = this.db
      .prepare('SELECT * FROM receiving_accounts ORDER BY created_at DESC')
      .all() as any[];
    return rows.map((r) => ({
      id: r.id,
      provider: r.provider,
      accountNumber: r.account_number,
      accountHolderName: r.account_holder_name,
      accountLabel: r.account_label || undefined,
      currency: 'ETB',
      isActive: Boolean(r.is_active),
      isAuthorized: Boolean(r.is_authorized),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    }));
  }

  upsertReceivingAccount(acc: {
    id: string;
    provider: DepositProvider;
    accountNumber: string;
    accountHolderName: string;
    accountLabel?: string;
    isActive: boolean;
    isAuthorized: boolean;
    createdAt?: number;
    updatedAt?: number;
  }): ReceivingAccount {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO receiving_accounts (
          id, provider, account_number, account_holder_name, account_label, currency,
          is_active, is_authorized, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'ETB', ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          provider = excluded.provider,
          account_number = excluded.account_number,
          account_holder_name = excluded.account_holder_name,
          account_label = excluded.account_label,
          is_active = excluded.is_active,
          is_authorized = excluded.is_authorized,
          updated_at = excluded.updated_at`
      )
      .run(
        acc.id,
        acc.provider,
        acc.accountNumber,
        acc.accountHolderName,
        acc.accountLabel || null,
        acc.isActive ? 1 : 0,
        acc.isAuthorized ? 1 : 0,
        acc.createdAt ?? now,
        acc.updatedAt ?? now
      );

    return this.listReceivingAccounts().find((a) => a.id === acc.id)!;
  }

  deleteReceivingAccountFromDb(id: string): void {
    this.db.prepare('DELETE FROM receiving_accounts WHERE id = ?').run(id);
  }

  /**
   * Persist or update a Verify.ET submission/status check into telebirr_deposits so Deposit Management
   * always tracks real player submissions, sender/receiver accounts, Verify.ET Request IDs, and match statuses.
   */
  recordVerifyEtVerificationSnapshot(params: {
    playerId: string;
    provider: 'telebirr' | 'cbe';
    reference: string;
    declaredAmountEtb: number;
    verifiedAmountEtb?: number | null;
    requestId?: string | null;
    receivingAccountId?: string | null;
    receivingAccountNumber?: string | null;
    receivingAccountHolderName?: string | null;
    receiverAccount?: string | null;
    receiverName?: string | null;
    payerAccount?: string | null;
    payerName?: string | null;
    settlementMatched?: boolean | null;
    settlementAmbiguous?: boolean | null;
    amountMatched?: boolean | null;
    providerTransactionStatus?: string | null;
    state: 'pending' | 'verified' | 'failed';
    failureReason?: string | null;
    rawPayload?: unknown;
  }): void {
    const now = Date.now();
    const cleanRef = params.reference.trim();
    if (!cleanRef) return;
    const declaredMinor = Math.max(1, etbToMinor(params.declaredAmountEtb));
    const verifiedMinor =
      params.verifiedAmountEtb !== null &&
      params.verifiedAmountEtb !== undefined &&
      Number.isFinite(params.verifiedAmountEtb) &&
      params.verifiedAmountEtb > 0
        ? etbToMinor(params.verifiedAmountEtb)
        : null;

    let verificationStatus: 'pending' | 'verified' | 'mismatch' | 'failed' | 'rejected' | 'requires_review' = 'pending';
    let processingStatus:
      | 'initiated'
      | 'submitted_to_provider'
      | 'queued'
      | 'verifying'
      | 'completed'
      | 'credited'
      | 'failed'
      | 'rejected'
      | 'requires_review' = 'queued';

    if (params.state === 'pending') {
      verificationStatus = 'pending';
      processingStatus = params.requestId ? 'queued' : 'submitted_to_provider';
    } else if (params.state === 'failed') {
      verificationStatus = 'failed';
      processingStatus = 'failed';
    } else {
      const receiverOk = params.settlementMatched === true && params.settlementAmbiguous !== true;
      const amountOk = params.amountMatched === true;
      if (!receiverOk) {
        verificationStatus = 'rejected';
        processingStatus = 'rejected';
      } else if (!amountOk) {
        verificationStatus = 'mismatch';
        processingStatus = 'requires_review';
      } else {
        verificationStatus = 'verified';
        processingStatus = 'completed';
      }
    }

    const existingByReq = params.requestId
      ? (this.db
          .prepare('SELECT * FROM telebirr_deposits WHERE verify_et_request_id = ? LIMIT 1')
          .get(params.requestId) as any)
      : undefined;
    const existingByRef = !existingByReq
      ? (this.db
          .prepare(
            'SELECT * FROM telebirr_deposits WHERE provider = ? AND LOWER(transaction_reference) = LOWER(?) LIMIT 1'
          )
          .get(params.provider, cleanRef) as any)
      : undefined;
    const existing = existingByReq || existingByRef;

    const rawJson = params.rawPayload ? JSON.stringify(params.rawPayload) : null;

    this.db.transaction(() => {
      if (existing) {
        // Never overwrite an already credited deposit
        if (existing.processing_status === 'credited') {
          return;
        }
        this.db
          .prepare(
            `UPDATE telebirr_deposits
             SET verify_et_request_id = COALESCE(?, verify_et_request_id),
                 verified_amount_minor = COALESCE(?, verified_amount_minor),
                 verification_status = ?,
                 processing_status = ?,
                 receiving_account_id = COALESCE(?, receiving_account_id),
                 receiving_account_number = COALESCE(?, receiving_account_number),
                 receiving_account_holder_name = COALESCE(?, receiving_account_holder_name),
                 receiver_account = COALESCE(?, receiver_account),
                 receiver_name = COALESCE(?, receiver_name),
                 payer_account = COALESCE(?, payer_account),
                 payer_name = COALESCE(?, payer_name),
                 settlement_matched = COALESCE(?, settlement_matched),
                 settlement_ambiguous = COALESCE(?, settlement_ambiguous),
                 amount_matched = COALESCE(?, amount_matched),
                 provider_transaction_status = COALESCE(?, provider_transaction_status),
                 failure_reason = ?,
                 provider_raw_payload = COALESCE(?, provider_raw_payload),
                 verify_attempt_count = COALESCE(verify_attempt_count, 0) + 1,
                 last_verify_attempt_at = ?,
                 verified_at = CASE WHEN ? != 'pending' THEN ? ELSE verified_at END,
                 updated_at = ?
             WHERE id = ?`
          )
          .run(
            params.requestId ?? null,
            verifiedMinor,
            verificationStatus,
            processingStatus,
            params.receivingAccountId ?? null,
            params.receivingAccountNumber ?? null,
            params.receivingAccountHolderName ?? null,
            params.receiverAccount ?? null,
            params.receiverName ?? null,
            params.payerAccount ?? null,
            params.payerName ?? null,
            params.settlementMatched === null || params.settlementMatched === undefined
              ? null
              : params.settlementMatched
              ? 1
              : 0,
            params.settlementAmbiguous === null || params.settlementAmbiguous === undefined
              ? null
              : params.settlementAmbiguous
              ? 1
              : 0,
            params.amountMatched === null || params.amountMatched === undefined
              ? null
              : params.amountMatched
              ? 1
              : 0,
            params.providerTransactionStatus ?? null,
            params.failureReason ?? null,
            rawJson,
            now,
            params.state,
            now,
            now,
            existing.id
          );
      } else {
        const depId = `dep-${crypto.randomUUID()}`;
        this.db
          .prepare(
            `INSERT INTO telebirr_deposits (
              id, player_id, provider, transaction_reference, declared_amount_minor, verified_amount_minor,
              currency, verification_status, processing_status, verify_et_request_id,
              receiving_account_id, receiving_account_number, receiving_account_holder_name,
              receiver_account, receiver_name, payer_account, payer_name,
              settlement_matched, settlement_ambiguous, amount_matched,
              provider_transaction_status, failure_reason, verify_attempt_count, last_verify_attempt_at,
              provider_raw_payload, submitted_at, verified_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'ETB', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            depId,
            params.playerId,
            params.provider,
            cleanRef,
            declaredMinor,
            verifiedMinor,
            verificationStatus,
            processingStatus,
            params.requestId ?? null,
            params.receivingAccountId ?? null,
            params.receivingAccountNumber ?? null,
            params.receivingAccountHolderName ?? null,
            params.receiverAccount ?? null,
            params.receiverName ?? null,
            params.payerAccount ?? null,
            params.payerName ?? null,
            params.settlementMatched === null || params.settlementMatched === undefined
              ? null
              : params.settlementMatched
              ? 1
              : 0,
            params.settlementAmbiguous === null || params.settlementAmbiguous === undefined
              ? null
              : params.settlementAmbiguous
              ? 1
              : 0,
            params.amountMatched === null || params.amountMatched === undefined
              ? null
              : params.amountMatched
              ? 1
              : 0,
            params.providerTransactionStatus ?? null,
            params.failureReason ?? null,
            now,
            rawJson,
            now,
            params.state === 'pending' ? null : now,
            now,
            now
          );
      }
    }).immediate();
  }

  getDepositRequestRawById(depositId: string): any | null {
    return (this.db.prepare('SELECT * FROM telebirr_deposits WHERE id = ?').get(depositId) as any) || null;
  }

  getDepositRequestRawByRequestId(requestId: string): any | null {
    return (
      (this.db
        .prepare('SELECT * FROM telebirr_deposits WHERE verify_et_request_id = ? ORDER BY created_at DESC LIMIT 1')
        .get(requestId) as any) || null
    );
  }

  private mapPhase1ToInternalStatuses(status: Phase1DepositStatus, hasRequestId: boolean): {
    verificationStatus: string;
    processingStatus: string;
  } {
    switch (status) {
      case 'VERIFIED':
        return { verificationStatus: 'verified', processingStatus: 'completed' };
      case 'REJECTED':
        return { verificationStatus: 'rejected', processingStatus: 'rejected' };
      case 'DUPLICATE':
        return { verificationStatus: 'duplicate', processingStatus: 'duplicate' };
      case 'RECEIVER_MISMATCH':
        return { verificationStatus: 'receiver_mismatch', processingStatus: 'rejected' };
      case 'AMOUNT_MISMATCH':
        return { verificationStatus: 'amount_mismatch', processingStatus: 'requires_review' };
      case 'FAILED':
        return { verificationStatus: 'failed', processingStatus: 'failed' };
      case 'MANUAL_REVIEW':
        return { verificationStatus: 'manual_review', processingStatus: 'requires_review' };
      case 'PENDING':
      default:
        return {
          verificationStatus: 'pending',
          processingStatus: hasRequestId ? 'queued' : 'initiated',
        };
    }
  }

  private appendDepositStatusHistory(params: {
    depositId: string;
    prevVerificationStatus: string | null;
    newVerificationStatus: string;
    prevProcessingStatus: string | null;
    newProcessingStatus: string;
    reason?: string | null;
    actorId?: string | null;
    timestamp: number;
  }): void {
    this.db
      .prepare(
        `INSERT INTO deposit_status_history (
          id, deposit_id, previous_verification_status, new_verification_status,
          previous_processing_status, new_processing_status, reason, actor_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        `dhist-${crypto.randomUUID()}`,
        params.depositId,
        params.prevVerificationStatus ?? null,
        params.newVerificationStatus,
        params.prevProcessingStatus ?? null,
        params.newProcessingStatus,
        params.reason ?? null,
        params.actorId ?? null,
        params.timestamp
      );
  }

  /**
   * Atomically reserve a deposit submission BEFORE calling Verify.ET.
   * Enforces:
   * - Payment settings (deposits enabled, positive amount, optional limits)
   * - Active & authorized receiving account configured in DB
   * - Idempotency-Key replay protection
   * - Case-insensitive duplicate check against telebirr_deposits AND wallet_ledger
   * - DB unique constraint on (LOWER(provider), UPPER(TRIM(transaction_reference)))
   */
  reserveDepositAttempt(params: {
    playerId: string;
    provider: 'telebirr' | 'cbe';
    reference: string;
    declaredAmountEtb: number;
    receivingAccountId: string;
    receivingAccountNumber: string;
    receivingAccountHolderName: string;
    receivingAccountLabel?: string | null;
    rawPaymentSms?: string | null;
    idempotencyKey?: string | null;
    enforceMinMaxLimits?: boolean;
  }):
    | { outcome: 'RESERVED'; depositRow: any }
    | { outcome: 'IDEMPOTENT_REPLAY'; depositRow: any }
    | { outcome: 'DUPLICATE'; reason: string; existingDepositId?: string } {
    const cleanRef = params.reference.trim();
    if (!cleanRef) {
      throw new AdminWalletError('Transaction reference is required.', 400, 'INVALID_REFERENCE');
    }
    const cleanProvider = String(params.provider || '').trim().toLowerCase() === 'cbe' ? 'cbe' : 'telebirr';
    const providerUpper = cleanProvider === 'cbe' ? 'CBE' : 'TELEBIRR';
    const declaredMinor = etbToMinor(params.declaredAmountEtb);
    if (!Number.isInteger(declaredMinor) || declaredMinor <= 0) {
      throw new AdminWalletError('Deposit amount must be greater than 0 ETB.', 400, 'INVALID_AMOUNT');
    }

    const settings = this.getPaymentSettings();
    if (!settings.depositsEnabled) {
      throw new AdminWalletError('Deposits are currently disabled by the administrator.', 400, 'DEPOSITS_DISABLED');
    }
    if (cleanProvider === 'telebirr' && !settings.telebirrEnabled) {
      throw new AdminWalletError('Telebirr deposits are currently disabled by the administrator.', 400, 'PAYMENT_METHOD_DISABLED');
    }
    if (cleanProvider === 'cbe' && !settings.cbeEnabled) {
      throw new AdminWalletError('CBE deposits are currently disabled by the administrator.', 400, 'PAYMENT_METHOD_DISABLED');
    }
    if (params.enforceMinMaxLimits !== false) {
      if (params.declaredAmountEtb < settings.minDepositETB) {
        throw new AdminWalletError(
          `Minimum deposit is ${settings.minDepositETB.toFixed(2)} ETB.`,
          400,
          'BELOW_MIN_DEPOSIT'
        );
      }
      if (params.declaredAmountEtb > settings.maxDepositETB) {
        throw new AdminWalletError(
          `Maximum single deposit is ${settings.maxDepositETB.toFixed(2)} ETB.`,
          400,
          'ABOVE_MAX_DEPOSIT'
        );
      }
    }

    const cleanIdempotencyKey =
      typeof params.idempotencyKey === 'string' && params.idempotencyKey.trim()
        ? params.idempotencyKey.trim()
        : null;

    const auditHolder: {
      duplicateAuditContext: {
        existingId?: string;
        reason: string;
        crossAccount?: boolean;
        existingOwnerId?: string;
      } | null;
      crossAccountPriorAttempt: {
        existingId: string;
        existingOwnerId: string;
        existingStatus: string;
      } | null;
      highFrequencyBurst: {
        attempts5m: number;
      } | null;
    } = { duplicateAuditContext: null, crossAccountPriorAttempt: null, highFrequencyBurst: null };

    const txOutcome = this.db
      .transaction(() => {
        const now = Date.now();
        const userRow = this.db
          .prepare(
            `SELECT id, username, display_name, account_status,
                    deposit_cooldown_until, deposit_cooldown_reason,
                    restriction_scope, restriction_until, restriction_reason, restriction_by, restriction_updated_at,
                    risk_escalated, risk_escalation_reason, risk_escalated_by, risk_escalated_at
             FROM users WHERE id = ?`
          )
          .get(params.playerId) as any;
        if (!userRow) {
          throw new AdminWalletError('Authenticated player account not found.', 404, 'USER_NOT_FOUND');
        }
        if (userRow.account_status === 'suspended' || userRow.account_status === 'frozen') {
          throw new AdminWalletError(
            `Wallet account is currently ${userRow.account_status}. Deposits are blocked.`,
            403,
            'ACCOUNT_RESTRICTED'
          );
        }

        // 0A. Resolve & auto-expire temporary restriction / cooldown (never permanently bans)
        const activeRestriction = this.resolveAndExpireRestrictionInTx(userRow, now);
        if (activeRestriction.scope === 'DEPOSIT' || activeRestriction.scope === 'BOTH') {
          const isManualAdminRestriction =
            userRow.restriction_scope === 'DEPOSIT' || userRow.restriction_scope === 'BOTH';
          if (activeRestriction.expiresAt && activeRestriction.expiresAt > now) {
            const remainingMin = Math.max(1, Math.ceil((activeRestriction.expiresAt - now) / 60_000));
            throw new AdminWalletError(
              isManualAdminRestriction
                ? `Your account deposits are temporarily restricted for ${remainingMin} minute(s): ${activeRestriction.reason || 'Administrative review'}.`
                : `Deposit verification is temporarily paused for ${remainingMin} minute(s): ${activeRestriction.reason || 'excessive verification attempts or repeated mismatches'}.`,
              isManualAdminRestriction ? 403 : 429,
              isManualAdminRestriction ? 'PLAYER_DEPOSIT_RESTRICTED' : 'TEMPORARY_DEPOSIT_RESTRICTION'
            );
          }
          throw new AdminWalletError(
            `Your account deposits are temporarily restricted until removed by an administrator: ${activeRestriction.reason || 'Administrative review'}.`,
            403,
            'PLAYER_DEPOSIT_RESTRICTED'
          );
        }

        // 0B. Enforce configurable per-minute & per-hour verification rate limits
        const rateMin = Number(settings.verifyRateLimitPerMin ?? 6);
        const rateHour = Number(settings.verifyRateLimitPerHour ?? 25);
        const tempCooldownMin = Number(settings.tempRestrictionMinutes ?? 15);

        const attempts1mRow = this.db
          .prepare(
            `SELECT
               (SELECT COUNT(*) FROM telebirr_deposits WHERE player_id = ? AND submitted_at >= ?) +
               (SELECT COUNT(*) FROM payment_audit_events WHERE actor_id = ? AND event_type IN ('DEPOSIT_DUPLICATE_REJECTED', 'MANIPULATED_REQUEST_BLOCKED') AND created_at >= ?) AS cnt`
          )
          .get(params.playerId, now - 60_000, params.playerId, now - 60_000) as { cnt: number };

        const attempts1hRow = this.db
          .prepare(
            `SELECT
               (SELECT COUNT(*) FROM telebirr_deposits WHERE player_id = ? AND submitted_at >= ?) +
               (SELECT COUNT(*) FROM payment_audit_events WHERE actor_id = ? AND event_type IN ('DEPOSIT_DUPLICATE_REJECTED', 'MANIPULATED_REQUEST_BLOCKED') AND created_at >= ?) AS cnt`
          )
          .get(params.playerId, now - 3_600_000, params.playerId, now - 3_600_000) as { cnt: number };

        const cnt1m = Number(attempts1mRow?.cnt ?? 0);
        const cnt1h = Number(attempts1hRow?.cnt ?? 0);

        if (cnt1m >= rateMin || cnt1h >= rateHour) {
          const cooldownUntil = now + tempCooldownMin * 60_000;
          const reason =
            cnt1m >= rateMin
              ? `Exceeded per-minute verification rate limit (${cnt1m}/${rateMin} in 60s)`
              : `Exceeded hourly verification rate limit (${cnt1h}/${rateHour} in 1h)`;
          this.db
            .prepare(
              `UPDATE users
               SET deposit_cooldown_until = ?,
                   deposit_cooldown_reason = ?,
                   restriction_scope = CASE WHEN restriction_scope = 'WITHDRAWAL' THEN 'BOTH' ELSE 'DEPOSIT' END,
                   restriction_until = ?,
                   restriction_reason = ?,
                   restriction_by = 'system',
                   restriction_updated_at = ?,
                   deposit_risk_flag = 1,
                   updated_at = ?
               WHERE id = ?`
            )
            .run(cooldownUntil, reason, cooldownUntil, reason, now, now, params.playerId);

          return {
            outcome: 'RATE_LIMITED' as const,
            errorMessage: `Too many deposit verification attempts. Temporary ${tempCooldownMin}-minute cooldown applied.`,
            reason,
            cooldownUntil,
            attempts1m: cnt1m,
            attempts1h: cnt1h,
          };
        }

        // 1. Check Idempotency-Key first
        if (cleanIdempotencyKey) {
          const byKey = this.db
            .prepare('SELECT * FROM telebirr_deposits WHERE idempotency_key = ? LIMIT 1')
            .get(cleanIdempotencyKey) as any;
          if (byKey) {
            if (byKey.player_id !== params.playerId) {
              auditHolder.duplicateAuditContext = {
                existingId: byKey.id,
                reason: 'Idempotency key belongs to another player account.',
                crossAccount: true,
                existingOwnerId: byKey.player_id,
              };
              return {
                outcome: 'DUPLICATE' as const,
                reason: 'Duplicate or invalid idempotency key.',
                existingDepositId: byKey.id,
              };
            }
            return { outcome: 'IDEMPOTENT_REPLAY' as const, depositRow: byKey };
          }
        }

        // 2. Check ledger for already consumed reference (case-insensitive)
        const refUpper = cleanRef.toUpperCase();
        const existingLedger = this.db
          .prepare('SELECT id, user_id, reference_id FROM wallet_ledger WHERE UPPER(TRIM(external_reference)) = ? LIMIT 1')
          .get(refUpper) as { id: string; user_id: string; reference_id: string } | undefined;
        if (existingLedger) {
          const crossAccount = existingLedger.user_id !== params.playerId;
          auditHolder.duplicateAuditContext = {
            reason: crossAccount
              ? `Cross-account duplicate attempt: reference '${cleanRef}' already credited to user ${existingLedger.user_id}.`
              : `Reference '${cleanRef}' already credited in wallet_ledger (${existingLedger.id}).`,
            crossAccount,
            existingOwnerId: existingLedger.user_id,
          };
          return {
            outcome: 'DUPLICATE' as const,
            reason: 'This transaction reference has already been verified and credited and cannot be used again.',
          };
        }

        // 3. Check telebirr_deposits ONLY for active PENDING or VERIFIED/credited rows.
        //    Failed, AMOUNT_MISMATCH, RECEIVER_MISMATCH, and REJECTED attempts MUST allow retry with same reference!
        const existingDep = this.db
          .prepare(
            `SELECT * FROM telebirr_deposits
             WHERE LOWER(provider) = LOWER(?)
               AND UPPER(TRIM(transaction_reference)) = ?
               AND (
                 deposit_status IN ('PENDING', 'VERIFIED')
                 OR processing_status = 'credited'
                 OR wallet_ledger_id IS NOT NULL
               )
             ORDER BY created_at DESC
             LIMIT 1`
          )
          .get(cleanProvider, refUpper) as any;
        if (existingDep) {
          const crossAccount = existingDep.player_id !== params.playerId;
          const isPending = existingDep.deposit_status === 'PENDING' && existingDep.processing_status !== 'credited';
          const reasonMsg = crossAccount
            ? `Cross-account duplicate attempt: reference '${cleanRef}' is already ${isPending ? 'pending verification' : 'verified/credited'} on another account (${existingDep.player_id}).`
            : `Duplicate submission: reference '${cleanRef}' is already ${existingDep.deposit_status}.`;
          auditHolder.duplicateAuditContext = {
            existingId: existingDep.id,
            reason: reasonMsg,
            crossAccount,
            existingOwnerId: existingDep.player_id,
          };
          return {
            outcome: 'DUPLICATE' as const,
            reason: isPending
              ? 'Verification for this transaction reference is already in progress. Please wait or check status.'
              : 'This transaction reference has already been verified and credited and cannot be submitted again.',
            existingDepositId: existingDep.id,
          };
        }

        // 3B. Detect cross-account reuse even when a prior attempt by another account failed/mismatched
        const crossAccountPrior = this.db
          .prepare(
            `SELECT id, player_id, deposit_status
             FROM telebirr_deposits
             WHERE LOWER(provider) = LOWER(?)
               AND UPPER(TRIM(transaction_reference)) = ?
               AND player_id != ?
             ORDER BY submitted_at DESC
             LIMIT 1`
          )
          .get(cleanProvider, refUpper, params.playerId) as
          | { id: string; player_id: string; deposit_status: string }
          | undefined;
        if (crossAccountPrior) {
          auditHolder.crossAccountPriorAttempt = {
            existingId: crossAccountPrior.id,
            existingOwnerId: crossAccountPrior.player_id,
            existingStatus: crossAccountPrior.deposit_status,
          };
        }

        // 3C. Atomic daily deposit limit check (completed ledger deposits today + active pending reservations today)
        const startOfDay = new Date();
        startOfDay.setUTCHours(0, 0, 0, 0);
        const startOfDayMs = startOfDay.getTime();
        const completedTodayRow = this.db
          .prepare(
            `SELECT COALESCE(SUM(amount_minor), 0) AS total_minor
             FROM wallet_ledger
             WHERE user_id = ? AND entry_type IN ('DEPOSIT', 'telebirr_deposit') AND status = 'COMPLETED' AND created_at >= ?`
          )
          .get(params.playerId, startOfDayMs) as { total_minor: number };
        const pendingTodayRow = this.db
          .prepare(
            `SELECT COALESCE(SUM(declared_amount_minor), 0) AS total_minor
             FROM telebirr_deposits
             WHERE player_id = ?
               AND deposit_status = 'PENDING'
               AND processing_status != 'credited'
               AND wallet_ledger_id IS NULL
               AND submitted_at >= ?`
          )
          .get(params.playerId, startOfDayMs) as { total_minor: number };
        const usedTodayMinor = Number(completedTodayRow?.total_minor ?? 0) + Number(pendingTodayRow?.total_minor ?? 0);
        const dailyLimitMinor = etbToMinor(settings.dailyDepositLimitETB);
        if (usedTodayMinor + declaredMinor > dailyLimitMinor) {
          const remainingEtb = Math.max(0, minorToEtb(dailyLimitMinor - usedTodayMinor));
          throw new AdminWalletError(
            `Daily deposit limit (${settings.dailyDepositLimitETB.toFixed(2)} ETB) exceeded. Remaining allowance today: ${remainingEtb.toFixed(2)} ETB.`,
            400,
            'DAILY_DEPOSIT_LIMIT_EXCEEDED'
          );
        }

        // Check 5-minute high-frequency deposit signal
        const attempts5mRow = this.db
          .prepare('SELECT COUNT(*) AS cnt FROM telebirr_deposits WHERE player_id = ? AND submitted_at >= ?')
          .get(params.playerId, now - 5 * 60_000) as { cnt: number };
        const cnt5m = Number(attempts5mRow?.cnt ?? 0) + 1;
        if (cnt5m >= Math.max(4, Math.min(rateMin, 6))) {
          auditHolder.highFrequencyBurst = { attempts5m: cnt5m };
        }

        // 4. Verify active & authorized receiving account in SQLite
        const activeRecv = this.db
          .prepare(
            `SELECT * FROM receiving_accounts
             WHERE id = ? AND UPPER(provider) = ? AND is_active = 1 AND is_authorized = 1
             LIMIT 1`
          )
          .get(params.receivingAccountId, providerUpper) as any;
        if (!activeRecv) {
          throw new AdminWalletError(
            `Selected ${providerUpper} receiving account is not active or authorized.`,
            400,
            'NO_ACTIVE_RECEIVER'
          );
        }

        // 5. Insert reserved PENDING row inside immediate transaction
        const depId = `dep-${crypto.randomUUID()}`;
        try {
          this.db
            .prepare(
              `INSERT INTO telebirr_deposits (
                id, player_id, provider, transaction_reference, declared_amount_minor,
                currency, deposit_status, verification_status, processing_status,
                idempotency_key, receiving_account_id, receiving_account_number,
                receiving_account_holder_name, receiving_account_label,
                raw_payment_sms, verify_attempt_count, last_verify_attempt_at,
                submitted_at, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, 'ETB', 'PENDING', 'pending', 'initiated', ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
            )
            .run(
              depId,
              params.playerId,
              cleanProvider,
              cleanRef,
              declaredMinor,
              cleanIdempotencyKey,
              activeRecv.id,
              activeRecv.account_number,
              activeRecv.account_holder_name,
              params.receivingAccountLabel ?? activeRecv.account_label ?? null,
              params.rawPaymentSms ?? null,
              now,
              now,
              now,
              now
            );
        } catch (insertErr: any) {
          if (insertErr?.code === 'SQLITE_CONSTRAINT_UNIQUE' || String(insertErr?.message || '').includes('UNIQUE')) {
            auditHolder.duplicateAuditContext = {
              reason: `Unique DB constraint blocked concurrent duplicate reference '${cleanRef}'.`,
            };
            return {
              outcome: 'DUPLICATE' as const,
              reason: 'This transaction reference is already pending verification or has already been credited.',
            };
          }
          throw insertErr;
        }

        this.appendDepositStatusHistory({
          depositId: depId,
          prevVerificationStatus: null,
          newVerificationStatus: 'pending',
          prevProcessingStatus: null,
          newProcessingStatus: 'initiated',
          reason: 'Deposit attempt reserved for Verify.ET backend verification',
          actorId: params.playerId,
          timestamp: now,
        });

        const inserted = this.db
          .prepare('SELECT * FROM telebirr_deposits WHERE id = ?')
          .get(depId) as any;

        return { outcome: 'RESERVED' as const, depositRow: inserted };
      })
      .immediate();

    if (txOutcome.outcome === 'RATE_LIMITED') {
      this.recordFraudAlert({
        playerId: params.playerId,
        provider: cleanProvider,
        transactionReference: cleanRef,
        alertType: 'RATE_LIMIT_EXCEEDED',
        severity: 'high',
        riskScore: 75,
        reason: txOutcome.reason,
        metadata: {
          attempts1m: txOutcome.attempts1m,
          attempts1h: txOutcome.attempts1h,
          cooldownUntil: txOutcome.cooldownUntil,
        },
      });
      throw new AdminWalletError(txOutcome.errorMessage, 429, 'RATE_LIMIT_EXCEEDED');
    }

    if (txOutcome.outcome === 'RESERVED') {
      const dep = txOutcome.depositRow;
      const declaredAmt = minorToEtb(dep.declared_amount_minor);
      safeEmitFinancialNotification({
        audience: 'admin',
        category: 'DEPOSIT',
        eventType: 'ADMIN_NEW_DEPOSIT_REQUEST',
        severity: 'info',
        title: `New ${providerUpper} deposit verification request`,
        message: `Player ${params.playerId} submitted ${declaredAmt.toFixed(2)} ETB via ${providerUpper} (Ref: ${cleanRef}) to account ${dep.receiving_account_number || 'active receiver'}.`,
        amountETB: declaredAmt,
        relatedEntityType: 'deposit',
        relatedEntityId: dep.id,
        referenceId: cleanRef,
        metadata: { playerId: params.playerId, provider: providerUpper, depositId: dep.id },
        dedupeKey: `admin:dep_reserved:${dep.id}`,
      });

      if (auditHolder.crossAccountPriorAttempt) {
        this.recordFraudAlert({
          playerId: params.playerId,
          depositId: dep.id,
          provider: cleanProvider,
          transactionReference: cleanRef,
          alertType: 'CROSS_ACCOUNT_DUPLICATE',
          severity: 'high',
          riskScore: 82,
          reason: `Multiple accounts submitted reference '${cleanRef}' (previously attempted as ${auditHolder.crossAccountPriorAttempt.existingStatus} by ${auditHolder.crossAccountPriorAttempt.existingOwnerId}).`,
          metadata: {
            existingOwnerId: auditHolder.crossAccountPriorAttempt.existingOwnerId,
            priorDepositId: auditHolder.crossAccountPriorAttempt.existingId,
            priorStatus: auditHolder.crossAccountPriorAttempt.existingStatus,
          },
        });
      }

      if (auditHolder.highFrequencyBurst) {
        this.recordFraudAlert({
          playerId: params.playerId,
          depositId: dep.id,
          provider: cleanProvider,
          transactionReference: cleanRef,
          alertType: 'HIGH_FREQUENCY',
          severity: 'medium',
          riskScore: 60,
          reason: `Unusual deposit verification frequency (${auditHolder.highFrequencyBurst.attempts5m} attempts in 5 minutes).`,
          metadata: { attempts5m: auditHolder.highFrequencyBurst.attempts5m },
        });
      }
    }

    if (txOutcome.outcome === 'DUPLICATE' && auditHolder.duplicateAuditContext) {
      recordPaymentAuditEvent({
        depositId: auditHolder.duplicateAuditContext.existingId ?? null,
        actorId: params.playerId,
        actorRole: 'player',
        eventType: 'DEPOSIT_DUPLICATE_REJECTED',
        details: auditHolder.duplicateAuditContext.reason,
        metadata: {
          provider: cleanProvider,
          reference: cleanRef,
          crossAccount: Boolean(auditHolder.duplicateAuditContext.crossAccount),
          existingOwnerId: auditHolder.duplicateAuditContext.existingOwnerId ?? null,
        },
        severity: auditHolder.duplicateAuditContext.crossAccount ? 'critical' : 'warning',
      });

      if (auditHolder.duplicateAuditContext.crossAccount) {
        this.recordFraudAlert({
          playerId: params.playerId,
          depositId: auditHolder.duplicateAuditContext.existingId ?? undefined,
          provider: cleanProvider,
          transactionReference: cleanRef,
          alertType: 'CROSS_ACCOUNT_DUPLICATE',
          severity: 'high',
          riskScore: 85,
          reason: auditHolder.duplicateAuditContext.reason,
          metadata: {
            existingOwnerId: auditHolder.duplicateAuditContext.existingOwnerId,
          },
        });
      } else {
        safeEmitFinancialNotification({
          audience: 'admin',
          category: 'FRAUD_ALERT',
          eventType: 'ADMIN_DUPLICATE_DEPOSIT_REF',
          severity: 'warning',
          title: `Repeated ${providerUpper} deposit reference blocked`,
          message: `Player ${params.playerId} attempted to reuse ${providerUpper} reference ${cleanRef}. ${auditHolder.duplicateAuditContext.reason}`,
          relatedEntityType: 'deposit',
          relatedEntityId: auditHolder.duplicateAuditContext.existingId ?? null,
          referenceId: cleanRef,
          metadata: {
            playerId: params.playerId,
            provider: providerUpper,
            existingOwnerId: auditHolder.duplicateAuditContext.existingOwnerId ?? null,
          },
          dedupeKey: `admin:dep_dup:${params.playerId}:${cleanRef.toUpperCase()}:${Math.floor(Date.now() / 60000)}`,
        });
      }
    }

    return txOutcome;
  }

  /**
   * Authoritative backend settlement & state machine after Verify.ET responds.
   * Runs inside an atomic immediate SQLite transaction:
   * - Never credits PENDING, FAILED, REJECTED, DUPLICATE, RECEIVER_MISMATCH, AMOUNT_MISMATCH, or MANUAL_REVIEW.
   * - Credits ONLY when Verify.ET confirms success+verified, receiver matches an active DB receiving account
   *   unambiguously, verified currency is ETB, verified minor amount exactly equals declared minor amount,
   *   and transaction reference is not already in wallet_ledger.
   */
  applyVerifyEtVerificationResult(params: {
    depositId: string;
    playerId?: string;
    verifyEtState: 'pending' | 'verified' | 'failed';
    requestId?: string | null;
    transactionStatus?: string | null;
    processingStatus?: string | null;
    verifiedAmountEtb?: number | null;
    verifiedCurrency?: string | null;
    providerReference?: string | null;
    receiverAccount?: string | null;
    receiverName?: string | null;
    payerAccount?: string | null;
    payerName?: string | null;
    settlementMatched?: boolean | null;
    settlementAmbiguous?: boolean | null;
    matchedSettlementAccount?: string | null;
    matchReason?: string | null;
    failureReason?: string | null;
    rawPayload?: unknown;
    autoCredit?: boolean;
    actor?: WalletActor;
  }): {
    depositRow: any;
    depositStatus: Phase1DepositStatus;
    credited: boolean;
    alreadyCredited: boolean;
    newBalanceETB?: number;
    amountMatched: boolean | null;
    currencyMatched: boolean | null;
    receiverMatched: boolean | null;
    matchFailureReason: string | null;
  } {
    const now = Date.now();
    const safeActor: WalletActor = params.actor ?? {
      id: params.playerId || 'system',
      displayName: 'System',
      role: 'system',
    };
    const rawJson = params.rawPayload ? JSON.stringify(params.rawPayload) : null;
    const auditEventHolder: {
      event: {
        eventType: string;
        details: string;
        severity: 'info' | 'warning' | 'critical';
        metadata?: Record<string, unknown>;
      } | null;
    } = { event: null };

    const txResult = this.db
      .transaction(() => {
        const dep = this.db
          .prepare('SELECT * FROM telebirr_deposits WHERE id = ?')
          .get(params.depositId) as any;
        if (!dep) {
          throw new AdminWalletError(`Deposit '${params.depositId}' not found.`, 404, 'DEPOSIT_NOT_FOUND');
        }
        if (params.playerId && dep.player_id !== params.playerId) {
          throw new AdminWalletError('You are not authorized to access this deposit.', 403, 'FORBIDDEN');
        }

        // Idempotency: already credited deposits can NEVER be credited or downgraded
        if (dep.processing_status === 'credited' || dep.wallet_ledger_id) {
          const userNow = this.db
            .prepare('SELECT balance_minor FROM users WHERE id = ?')
            .get(dep.player_id) as DbUserRow | undefined;
          return {
            depositRow: dep,
            depositStatus: 'VERIFIED' as Phase1DepositStatus,
            credited: true,
            alreadyCredited: true,
            newBalanceETB: minorToEtb(userNow?.balance_minor ?? 0),
            amountMatched: dep.amount_matched === 1,
            currencyMatched: dep.verified_currency ? dep.verified_currency === 'ETB' : true,
            receiverMatched: dep.settlement_matched === 1 && dep.settlement_ambiguous !== 1,
            matchFailureReason: null,
          };
        }

        // Terminal DUPLICATE or admin-rejected rows cannot be re-verified into a credit
        if (dep.deposit_status === 'DUPLICATE' || (dep.deposit_status === 'REJECTED' && dep.manual_review_status === 'REJECTED_BY_ADMIN')) {
          return {
            depositRow: dep,
            depositStatus: dep.deposit_status as Phase1DepositStatus,
            credited: false,
            alreadyCredited: false,
            amountMatched: dep.amount_matched === null ? null : dep.amount_matched === 1,
            currencyMatched: dep.verified_currency ? dep.verified_currency === 'ETB' : null,
            receiverMatched: dep.settlement_matched === null ? null : dep.settlement_matched === 1,
            matchFailureReason: dep.failure_reason || null,
          };
        }

        const providerLower = String(dep.provider).toLowerCase() === 'cbe' ? 'cbe' : 'telebirr';
        const providerUpper = providerLower === 'cbe' ? 'CBE' : 'TELEBIRR';
        const declaredMinor = Number(dep.declared_amount_minor);
        const verifiedMinor =
          params.verifiedAmountEtb !== null &&
          params.verifiedAmountEtb !== undefined &&
          Number.isFinite(params.verifiedAmountEtb) &&
          params.verifiedAmountEtb > 0
            ? etbToMinor(params.verifiedAmountEtb)
            : null;

        const hasExplicitCurrency =
          typeof params.verifiedCurrency === 'string' && params.verifiedCurrency.trim().length > 0;
        const cleanCurrency = hasExplicitCurrency
          ? params.verifiedCurrency!.trim().toUpperCase()
          : 'ETB';
        const currencyMatched = params.verifyEtState === 'verified' ? cleanCurrency === 'ETB' : null;
        const amountMatched =
          params.verifyEtState === 'verified'
            ? verifiedMinor !== null && verifiedMinor === declaredMinor
            : null;

        // Check active authorized receiving accounts in DB
        const activeDbAccounts = this.db
          .prepare(
            `SELECT * FROM receiving_accounts
             WHERE UPPER(provider) = ? AND is_active = 1 AND is_authorized = 1`
          )
          .all(providerUpper) as any[];

        const activeCanonicalKeys = new Set(
          activeDbAccounts.map((a) => canonicalPaymentAccountKey(providerLower, a.account_number))
        );
        const snapshotCanonical = dep.receiving_account_number
          ? canonicalPaymentAccountKey(providerLower, dep.receiving_account_number)
          : '';
        const matchedAccountCanonical = params.matchedSettlementAccount
          ? canonicalPaymentAccountKey(providerLower, params.matchedSettlementAccount)
          : params.receiverAccount
          ? canonicalPaymentAccountKey(providerLower, params.receiverAccount)
          : '';

        const snapshotStillActive = snapshotCanonical ? activeCanonicalKeys.has(snapshotCanonical) : false;
        const settlementMatchesActiveAccount =
          matchedAccountCanonical && !matchedAccountCanonical.includes('*')
            ? activeCanonicalKeys.has(matchedAccountCanonical)
            : snapshotStillActive;

        const receiverMatched =
          params.verifyEtState === 'verified'
            ? params.settlementMatched === true &&
              params.settlementAmbiguous === false &&
              activeDbAccounts.length > 0 &&
              (snapshotStillActive || settlementMatchesActiveAccount)
            : null;

        // Check whether reference (or canonical Verify.ET providerReference) was already consumed
        const refsToCheck = [String(dep.transaction_reference).trim().toUpperCase()];
        if (params.providerReference && params.providerReference.trim()) {
          const provRefUpper = params.providerReference.trim().toUpperCase();
          if (!refsToCheck.includes(provRefUpper)) {
            refsToCheck.push(provRefUpper);
          }
        }

        let isDuplicateRef = false;
        let duplicateOwnerId: string | null = null;
        for (const r of refsToCheck) {
          const dupLed = this.db
            .prepare('SELECT id, user_id FROM wallet_ledger WHERE UPPER(TRIM(external_reference)) = ? LIMIT 1')
            .get(r) as { id: string; user_id: string } | undefined;
          if (dupLed) {
            isDuplicateRef = true;
            duplicateOwnerId = dupLed.user_id;
            break;
          }
          const dupDep = this.db
            .prepare(
              `SELECT id, player_id FROM telebirr_deposits
               WHERE id != ?
                 AND LOWER(provider) = ?
                 AND UPPER(TRIM(transaction_reference)) = ?
                 AND (
                   deposit_status IN ('PENDING', 'VERIFIED')
                   OR processing_status = 'credited'
                   OR wallet_ledger_id IS NOT NULL
                 )
               LIMIT 1`
            )
            .get(dep.id, providerLower, r) as { id: string; player_id: string } | undefined;
          if (dupDep) {
            isDuplicateRef = true;
            duplicateOwnerId = dupDep.player_id;
            break;
          }
        }

        const txStatLower = String(params.transactionStatus || '').trim().toLowerCase();
        let nextDepositStatus: Phase1DepositStatus = 'PENDING';
        let failureReason: string | null = params.failureReason ?? null;

        if (isDuplicateRef) {
          nextDepositStatus = 'DUPLICATE';
          failureReason = 'Transaction reference has already been used or credited.';
        } else if (params.verifyEtState === 'pending') {
          nextDepositStatus = 'PENDING';
          failureReason = null;
        } else if (params.verifyEtState === 'failed') {
          if (['rejected', 'cancelled', 'invalid'].includes(txStatLower)) {
            nextDepositStatus = 'REJECTED';
          } else {
            nextDepositStatus = 'FAILED';
          }
          failureReason = failureReason || 'Transaction could not be verified by Verify.ET.';
        } else {
          // Verify.ET completed & returned verified
          if (txStatLower && !['success', 'completed', 'verified', 'paid'].includes(txStatLower)) {
            nextDepositStatus = 'REJECTED';
            failureReason = `Provider returned non-successful transaction status (${params.transactionStatus}).`;
          } else if (!receiverMatched) {
            nextDepositStatus = 'RECEIVER_MISMATCH';
            failureReason =
              params.matchReason ||
              'Receiving account does not unambiguously match an active administrator receiving account.';
          } else if (!currencyMatched) {
            nextDepositStatus = 'REJECTED';
            failureReason = `Verified currency (${cleanCurrency}) does not match expected currency (ETB).`;
          } else if (!amountMatched) {
            nextDepositStatus = 'AMOUNT_MISMATCH';
            const declStr = minorToEtb(declaredMinor).toFixed(2);
            const verStr = verifiedMinor !== null ? minorToEtb(verifiedMinor).toFixed(2) : 'missing';
            failureReason = `Verified amount (${verStr} ETB) does not match declared deposit amount (${declStr} ETB).`;
          } else {
            nextDepositStatus = 'VERIFIED';
            failureReason = null;
          }
        }

        const mapped = this.mapPhase1ToInternalStatuses(
          nextDepositStatus,
          Boolean(params.requestId || dep.verify_et_request_id)
        );

        this.db
          .prepare(
            `UPDATE telebirr_deposits
             SET verify_et_request_id = COALESCE(?, verify_et_request_id),
                 verified_amount_minor = COALESCE(?, verified_amount_minor),
                 verified_currency = COALESCE(?, verified_currency),
                 deposit_status = ?,
                 verification_status = ?,
                 processing_status = ?,
                 receiving_account_match_reason = COALESCE(?, receiving_account_match_reason),
                 receiver_account = COALESCE(?, receiver_account),
                 receiver_name = COALESCE(?, receiver_name),
                 payer_account = COALESCE(?, payer_account),
                 payer_name = COALESCE(?, payer_name),
                 settlement_matched = COALESCE(?, settlement_matched),
                 settlement_ambiguous = COALESCE(?, settlement_ambiguous),
                 amount_matched = COALESCE(?, amount_matched),
                 provider_transaction_status = COALESCE(?, provider_transaction_status),
                 failure_reason = ?,
                 provider_raw_payload = COALESCE(?, provider_raw_payload),
                 verify_attempt_count = COALESCE(verify_attempt_count, 0) + 1,
                 last_verify_attempt_at = ?,
                 verified_at = CASE WHEN ? != 'PENDING' THEN COALESCE(verified_at, ?) ELSE verified_at END,
                 updated_at = ?
             WHERE id = ?`
          )
          .run(
            params.requestId ?? null,
            verifiedMinor,
            params.verifyEtState === 'verified' ? cleanCurrency : null,
            nextDepositStatus,
            mapped.verificationStatus,
            mapped.processingStatus,
            params.matchReason ?? failureReason,
            params.receiverAccount ?? null,
            params.receiverName ?? null,
            params.payerAccount ?? null,
            params.payerName ?? null,
            receiverMatched === null ? null : receiverMatched ? 1 : 0,
            params.settlementAmbiguous === null || params.settlementAmbiguous === undefined
              ? null
              : params.settlementAmbiguous
              ? 1
              : 0,
            amountMatched === null ? null : amountMatched ? 1 : 0,
            params.transactionStatus ?? params.processingStatus ?? null,
            failureReason,
            rawJson,
            now,
            nextDepositStatus,
            now,
            now,
            dep.id
          );

        if (
          dep.verification_status !== mapped.verificationStatus ||
          dep.processing_status !== mapped.processingStatus
        ) {
          this.appendDepositStatusHistory({
            depositId: dep.id,
            prevVerificationStatus: dep.verification_status,
            newVerificationStatus: mapped.verificationStatus,
            prevProcessingStatus: dep.processing_status,
            newProcessingStatus: mapped.processingStatus,
            reason: failureReason || `Verify.ET status updated to ${nextDepositStatus}`,
            actorId: safeActor.id,
            timestamp: now,
          });
        }

        let credited = false;
        let newBalanceETB: number | undefined;

        if (
          params.autoCredit &&
          nextDepositStatus === 'VERIFIED' &&
          receiverMatched === true &&
          currencyMatched === true &&
          amountMatched === true &&
          verifiedMinor !== null &&
          verifiedMinor === declaredMinor
        ) {
          const user = this.db
            .prepare('SELECT * FROM users WHERE id = ?')
            .get(dep.player_id) as DbUserRow | undefined;
          if (!user) {
            throw new AdminWalletError('Player account for deposit not found.', 404);
          }

          const prevAvail = Number(user.balance_minor);
          const newAvail = prevAvail + verifiedMinor;
          const resMinor = Number(user.reserved_balance_minor ?? 0);
          const ledgerId = `led-${crypto.randomUUID()}`;

          this.db
            .prepare(
              `INSERT INTO wallet_ledger (
                id, user_id, entry_type, direction, amount_minor, currency,
                balance_before_minor, balance_after_minor, previous_reserved_minor, new_reserved_minor,
                reference_type, reference_id, external_reference, status, idempotency_key,
                actor_id, description, created_at
              ) VALUES (?, ?, 'DEPOSIT', 'credit', ?, 'ETB', ?, ?, ?, ?, 'verify_et_deposit', ?, ?, 'COMPLETED', ?, ?, ?, ?)`
            )
            .run(
              ledgerId,
              user.id,
              verifiedMinor,
              prevAvail,
              newAvail,
              resMinor,
              resMinor,
              dep.id,
              dep.transaction_reference,
              `verify_et_dep:${dep.id}`,
              safeActor.id,
              `Verified ${providerUpper} deposit (Ref: ${dep.transaction_reference})`,
              now
            );

          this.db
            .prepare('UPDATE users SET balance_minor = ?, balance = ?, updated_at = ? WHERE id = ?')
            .run(newAvail, minorToEtb(newAvail), now, user.id);

          this.db
            .prepare(
              `UPDATE telebirr_deposits
               SET processing_status = 'credited',
                   wallet_ledger_id = ?,
                   credited_at = ?,
                   updated_at = ?
               WHERE id = ?`
            )
            .run(ledgerId, now, now, dep.id);

          this.appendDepositStatusHistory({
            depositId: dep.id,
            prevVerificationStatus: mapped.verificationStatus,
            newVerificationStatus: mapped.verificationStatus,
            prevProcessingStatus: mapped.processingStatus,
            newProcessingStatus: 'credited',
            reason: `Credited ${minorToEtb(verifiedMinor).toFixed(2)} ETB after Verify.ET, receiver, currency, and exact amount confirmation`,
            actorId: safeActor.id,
            timestamp: now,
          });

          credited = true;
          newBalanceETB = minorToEtb(newAvail);
          auditEventHolder.event = {
            eventType: 'DEPOSIT_VERIFIED_AND_CREDITED',
            details: `Verified ${providerUpper} deposit ${dep.id} (Ref: ${dep.transaction_reference}) credited ${minorToEtb(verifiedMinor).toFixed(2)} ETB to ${user.id}.`,
            severity: 'info',
            metadata: {
              userId: user.id,
              amountETB: minorToEtb(verifiedMinor),
              previousBalance: minorToEtb(prevAvail),
              newBalance: minorToEtb(newAvail),
              previousReserved: minorToEtb(resMinor),
              newReserved: minorToEtb(resMinor),
              referenceId: dep.transaction_reference,
              reason: `Verified ${providerUpper} deposit auto-credited`,
              requestId: params.requestId ?? dep.verify_et_request_id ?? null,
              verifiedAmountETB: minorToEtb(verifiedMinor),
              currency: cleanCurrency,
            },
          };
        } else if (nextDepositStatus !== 'PENDING' && nextDepositStatus !== dep.deposit_status) {
          auditEventHolder.event = {
            eventType: `DEPOSIT_${nextDepositStatus}`,
            details: `${providerUpper} deposit ${dep.id} (Ref: ${dep.transaction_reference}) transitioned to ${nextDepositStatus}: ${failureReason || 'Verified without auto-credit'}`,
            severity: 'warning',
            metadata: {
              userId: dep.player_id,
              amountETB: verifiedMinor !== null ? minorToEtb(verifiedMinor) : minorToEtb(declaredMinor),
              referenceId: dep.transaction_reference,
              reason: failureReason || `Transitioned to ${nextDepositStatus}`,
              requestId: params.requestId ?? dep.verify_et_request_id ?? null,
              declaredAmountETB: minorToEtb(declaredMinor),
              verifiedAmountETB: verifiedMinor !== null ? minorToEtb(verifiedMinor) : null,
              currency: cleanCurrency,
              receiverMatched,
              amountMatched,
            },
          };
        }

        const updatedRow = this.db
          .prepare('SELECT * FROM telebirr_deposits WHERE id = ?')
          .get(dep.id) as any;

        return {
          depositRow: updatedRow,
          depositStatus: nextDepositStatus,
          credited,
          alreadyCredited: false,
          newBalanceETB,
          amountMatched,
          currencyMatched,
          receiverMatched,
          matchFailureReason: failureReason,
          duplicateOwnerId,
        };
      })
      .immediate();

    if (auditEventHolder.event) {
      recordPaymentAuditEvent({
        depositId: params.depositId,
        actorId: safeActor.id,
        actorName: safeActor.displayName,
        actorRole: safeActor.role === 'admin' ? 'admin' : safeActor.role === 'player' ? 'player' : 'system',
        eventType: auditEventHolder.event.eventType,
        details: auditEventHolder.event.details,
        metadata: auditEventHolder.event.metadata,
        severity: auditEventHolder.event.severity,
      });
    }

    if (txResult.credited && !txResult.alreadyCredited && txResult.depositRow) {
      const depRow = txResult.depositRow;
      const amtEtb =
        depRow.verified_amount_minor !== null && depRow.verified_amount_minor !== undefined
          ? minorToEtb(depRow.verified_amount_minor)
          : minorToEtb(depRow.declared_amount_minor);
      const provLabel = String(depRow.provider || '').toUpperCase() === 'CBE' ? 'CBE' : 'Telebirr';
      safeEmitFinancialNotification({
        audience: 'player',
        recipientUserId: depRow.player_id,
        category: 'DEPOSIT',
        eventType: 'DEPOSIT_CREDITED',
        severity: 'success',
        title: 'Deposit Credited',
        message: `Your ${provLabel} deposit of ${amtEtb.toFixed(2)} ETB (Ref: ${depRow.transaction_reference}) has been verified and credited to your wallet.${txResult.newBalanceETB !== undefined ? ` New balance: ${txResult.newBalanceETB.toFixed(2)} ETB.` : ''}`,
        amountETB: amtEtb,
        relatedEntityType: 'deposit',
        relatedEntityId: depRow.id,
        referenceId: depRow.transaction_reference,
        metadata: { provider: provLabel, newBalanceETB: txResult.newBalanceETB ?? null },
        dedupeKey: `player:dep_credited:${depRow.id}`,
      });
    } else if (
      txResult.depositStatus !== 'PENDING' &&
      !txResult.credited &&
      !txResult.alreadyCredited &&
      txResult.depositRow
    ) {
      const depRow = txResult.depositRow;
      const provLabel = String(depRow.provider || '').toUpperCase() === 'CBE' ? 'CBE' : 'Telebirr';
      const amtEtb = minorToEtb(depRow.declared_amount_minor);
      const reasonMsg =
        txResult.matchFailureReason ||
        depRow.failure_reason ||
        `Verification ended with status ${txResult.depositStatus}.`;
      const isReview = txResult.depositStatus === 'MANUAL_REVIEW';

      safeEmitFinancialNotification({
        audience: 'player',
        recipientUserId: depRow.player_id,
        category: 'DEPOSIT',
        eventType: isReview ? 'DEPOSIT_REQUIRES_REVIEW' : `DEPOSIT_${txResult.depositStatus}`,
        severity: 'warning',
        title: isReview ? 'Deposit Requires Review' : 'Deposit Verification Failed',
        message: `Your ${provLabel} deposit of ${amtEtb.toFixed(2)} ETB (Ref: ${depRow.transaction_reference}) ${isReview ? 'requires review' : 'could not be credited'}: ${reasonMsg}`,
        amountETB: amtEtb,
        relatedEntityType: 'deposit',
        relatedEntityId: depRow.id,
        referenceId: depRow.transaction_reference,
        metadata: { depositStatus: txResult.depositStatus, reason: reasonMsg },
        dedupeKey: `player:dep_outcome:${depRow.id}:${txResult.depositStatus}`,
      });

      safeEmitFinancialNotification({
        audience: 'admin',
        category: 'DEPOSIT',
        eventType: 'ADMIN_DEPOSIT_VERIFICATION_FAILED',
        severity:
          txResult.depositStatus === 'RECEIVER_MISMATCH' || txResult.depositStatus === 'DUPLICATE'
            ? 'critical'
            : 'warning',
        title: `Deposit verification ${txResult.depositStatus.replace(/_/g, ' ').toLowerCase()}`,
        message: `${provLabel} deposit ${depRow.id} by player ${depRow.player_id} (${amtEtb.toFixed(2)} ETB, Ref: ${depRow.transaction_reference}) failed verification: ${reasonMsg}`,
        amountETB: amtEtb,
        relatedEntityType: 'deposit',
        relatedEntityId: depRow.id,
        referenceId: depRow.transaction_reference,
        metadata: {
          playerId: depRow.player_id,
          depositStatus: txResult.depositStatus,
          reason: reasonMsg,
        },
        dedupeKey: `admin:dep_failed:${depRow.id}:${txResult.depositStatus}`,
      });
    }

    if (txResult.depositStatus !== 'PENDING' && !txResult.alreadyCredited) {
      this.evaluateFraudSignalsForAttempt({
        depositRow: txResult.depositRow,
        depositStatus: txResult.depositStatus,
        failureReason: txResult.matchFailureReason,
        duplicateOwnerId: txResult.duplicateOwnerId,
      });
    }

    const { duplicateOwnerId: _ignoredOwner, ...cleanResult } = txResult;
    return cleanResult;
  }

  /**
   * Atomically credit a deposit ONLY when Verify.ET automated checks passed:
   * - deposit_status === 'VERIFIED' & verification_status === 'verified'
   * - receiver unambiguously matched an active DB receiving account
   * - verified currency === 'ETB'
   * - amount_matched === 1 and exact verified_amount_minor === declared_amount_minor
   * - not already credited or consumed in wallet_ledger
   */
  creditVerifiedDeposit(params: { depositId: string; actor: WalletActor }) {
    const result = this.db
      .transaction(() => {
        const dep = this.db.prepare('SELECT * FROM telebirr_deposits WHERE id = ?').get(params.depositId) as any;
        if (!dep) {
          throw new AdminWalletError(`Deposit '${params.depositId}' not found.`, 404);
        }
        if (dep.processing_status === 'credited' || dep.wallet_ledger_id) {
          const userNow = this.db.prepare('SELECT balance_minor FROM users WHERE id = ?').get(dep.player_id) as DbUserRow | undefined;
          return {
            alreadyCredited: true,
            credited: true,
            playerId: dep.player_id,
            newBalanceETB: minorToEtb(userNow?.balance_minor ?? 0),
          };
        }

        if (dep.verification_status !== 'verified' || (dep.deposit_status && dep.deposit_status !== 'VERIFIED')) {
          throw new AdminWalletError(
            'Cannot approve/credit deposit without confirmed Verify.ET verification. Use Audited Manual Review if documented offline evidence exists.',
            409,
            'VERIFICATION_REQUIRED'
          );
        }
        if (Number(dep.settlement_matched) !== 1 || Number(dep.settlement_ambiguous) === 1) {
          throw new AdminWalletError(
            'Cannot credit deposit with unconfirmed or ambiguous receiving account match.',
            409,
            'RECEIVER_MISMATCH'
          );
        }

        const providerUpper = String(dep.provider).toUpperCase() === 'CBE' ? 'CBE' : 'TELEBIRR';
        const activeAccounts = this.db
          .prepare('SELECT account_number FROM receiving_accounts WHERE UPPER(provider) = ? AND is_active = 1 AND is_authorized = 1')
          .all(providerUpper) as Array<{ account_number: string }>;
        if (dep.receiving_account_number) {
          const snapKey = canonicalPaymentAccountKey(providerUpper, dep.receiving_account_number);
          const stillActive = activeAccounts.some(
            (a) => canonicalPaymentAccountKey(providerUpper, a.account_number) === snapKey
          );
          if (!stillActive) {
            throw new AdminWalletError(
              'Configured receiving account is no longer active or authorized.',
              409,
              'RECEIVER_MISMATCH'
            );
          }
        }

        const depCurrency = String(dep.verified_currency || dep.currency || 'ETB').trim().toUpperCase();
        if (depCurrency !== 'ETB') {
          throw new AdminWalletError(
            `Cannot credit non-ETB deposit (${depCurrency}).`,
            409,
            'AMOUNT_MISMATCH'
          );
        }

        const declaredMinor = Number(dep.declared_amount_minor);
        const verifiedMinor = Number(dep.verified_amount_minor);
        if (
          Number(dep.amount_matched) !== 1 ||
          !Number.isInteger(verifiedMinor) ||
          verifiedMinor <= 0 ||
          verifiedMinor !== declaredMinor
        ) {
          throw new AdminWalletError(
            'Cannot auto-credit deposit without exact ETB amount match. Review amount discrepancy via Audited Manual Review.',
            409,
            'AMOUNT_MISMATCH'
          );
        }

        const dupLedger = this.db
          .prepare('SELECT id FROM wallet_ledger WHERE UPPER(TRIM(external_reference)) = ?')
          .get(String(dep.transaction_reference).trim().toUpperCase());
        if (dupLedger) {
          throw new AdminWalletError(
            `Transaction reference '${dep.transaction_reference}' has already been credited.`,
            409,
            'DUPLICATE_REFERENCE'
          );
        }

        const user = this.db.prepare('SELECT * FROM users WHERE id = ?').get(dep.player_id) as DbUserRow | undefined;
        if (!user) {
          throw new AdminWalletError('Player account for deposit not found.', 404);
        }

        const now = Date.now();
        const prevAvail = Number(user.balance_minor);
        const newAvail = prevAvail + verifiedMinor;
        const resMinor = Number(user.reserved_balance_minor ?? 0);
        const ledgerId = `led-${crypto.randomUUID()}`;

        this.db
          .prepare(
            `INSERT INTO wallet_ledger (
              id, user_id, entry_type, direction, amount_minor, currency,
              balance_before_minor, balance_after_minor, previous_reserved_minor, new_reserved_minor,
              reference_type, reference_id, external_reference, status, idempotency_key,
              actor_id, description, created_at
            ) VALUES (?, ?, 'DEPOSIT', 'credit', ?, 'ETB', ?, ?, ?, ?, 'verify_et_deposit', ?, ?, 'COMPLETED', ?, ?, ?, ?)`
          )
          .run(
            ledgerId,
            user.id,
            verifiedMinor,
            prevAvail,
            newAvail,
            resMinor,
            resMinor,
            dep.id,
            dep.transaction_reference,
            `verify_et_dep:${dep.id}`,
            params.actor.id,
            `Verified ${providerUpper} deposit (Ref: ${dep.transaction_reference})`,
            now
          );

        this.db
          .prepare('UPDATE users SET balance_minor = ?, balance = ?, updated_at = ? WHERE id = ?')
          .run(newAvail, minorToEtb(newAvail), now, user.id);

        this.db
          .prepare(
            `UPDATE telebirr_deposits
             SET processing_status = 'credited',
                 deposit_status = 'VERIFIED',
                 wallet_ledger_id = ?,
                 credited_at = ?,
                 updated_at = ?
             WHERE id = ?`
          )
          .run(ledgerId, now, now, dep.id);

        this.appendDepositStatusHistory({
          depositId: dep.id,
          prevVerificationStatus: dep.verification_status,
          newVerificationStatus: dep.verification_status,
          prevProcessingStatus: dep.processing_status,
          newProcessingStatus: 'credited',
          reason: `Credited ${minorToEtb(verifiedMinor).toFixed(2)} ETB`,
          actorId: params.actor.id,
          timestamp: now,
        });

        return {
          alreadyCredited: false,
          credited: true,
          playerId: user.id,
          amountETB: minorToEtb(verifiedMinor),
          previousBalanceETB: minorToEtb(prevAvail),
          newBalanceETB: minorToEtb(newAvail),
          referenceId: dep.transaction_reference as string,
        };
      })
      .immediate();

    if (!result.alreadyCredited) {
      recordPaymentAuditEvent({
        depositId: params.depositId,
        actorId: params.actor.id,
        actorName: params.actor.displayName,
        actorRole: params.actor.role === 'admin' ? 'admin' : 'system',
        eventType: 'DEPOSIT_VERIFIED_AND_CREDITED',
        details: `Verified deposit ${params.depositId} credited ${result.amountETB?.toFixed(2)} ETB to ${result.playerId}.`,
        metadata: {
          userId: result.playerId,
          amountETB: result.amountETB ?? null,
          previousBalance: (result as any).previousBalanceETB ?? null,
          newBalance: result.newBalanceETB,
          referenceId: (result as any).referenceId ?? params.depositId,
          reason: 'Verified deposit credited',
        },
        severity: 'info',
      });

      safeEmitFinancialNotification({
        audience: 'player',
        recipientUserId: result.playerId,
        category: 'DEPOSIT',
        eventType: 'DEPOSIT_CREDITED',
        severity: 'success',
        title: 'Deposit Credited',
        message: `Your deposit of ${(result.amountETB ?? 0).toFixed(2)} ETB (Ref: ${(result as any).referenceId ?? params.depositId}) has been verified and credited to your wallet. New balance: ${result.newBalanceETB.toFixed(2)} ETB.`,
        amountETB: result.amountETB ?? null,
        relatedEntityType: 'deposit',
        relatedEntityId: params.depositId,
        referenceId: (result as any).referenceId ?? params.depositId,
        metadata: { newBalanceETB: result.newBalanceETB },
        dedupeKey: `player:dep_credited:${params.depositId}`,
      });
    }

    return result;
  }

  /**
   * Admin audited manual review for deposits ONLY (reject, flag_review, or audited exception override).
   * Unverified payments can never be approved by normal Verify actions; only a separately audited review with
   * explicit confirmation and external evidence reference can override.
   */
  manualReviewDeposit(params: {
    depositId: string;
    decision: 'reject' | 'flag_review' | 'approve_exception';
    reason: string;
    externalEvidenceRef?: string;
    confirmAuditedOverride?: boolean;
    admin: WalletActor;
  }) {
    const cleanReason = params.reason.trim();
    if (cleanReason.length < 10) {
      throw new AdminWalletError(
        'Audited manual review requires a detailed reason of at least 10 characters.',
        400
      );
    }

    const result = this.db
      .transaction(() => {
        const dep = this.db
          .prepare('SELECT * FROM telebirr_deposits WHERE id = ?')
          .get(params.depositId) as any;

        if (!dep) {
          throw new AdminWalletError(`Deposit '${params.depositId}' not found.`, 404);
        }
        if (dep.processing_status === 'credited') {
          throw new AdminWalletError('Cannot modify a deposit that has already been credited.', 409);
        }

        const now = Date.now();
        if (params.decision === 'flag_review') {
          this.db
            .prepare(
              `UPDATE telebirr_deposits
               SET deposit_status = 'MANUAL_REVIEW',
                   verification_status = 'manual_review',
                   processing_status = 'requires_review',
                   manual_review_status = 'UNDER_REVIEW',
                   manual_review_note = ?,
                   reviewed_by = ?,
                   reviewed_at = ?,
                   updated_at = ?
               WHERE id = ?`
            )
            .run(cleanReason, params.admin.id, now, now, dep.id);

          this.appendDepositStatusHistory({
            depositId: dep.id,
            prevVerificationStatus: dep.verification_status,
            newVerificationStatus: 'manual_review',
            prevProcessingStatus: dep.processing_status,
            newProcessingStatus: 'requires_review',
            reason: cleanReason,
            actorId: params.admin.id,
            timestamp: now,
          });

          return { decision: params.decision, credited: false, depositId: dep.id, playerId: dep.player_id };
        }

        if (params.decision === 'reject') {
          this.db
            .prepare(
              `UPDATE telebirr_deposits
               SET deposit_status = 'REJECTED',
                   verification_status = 'rejected',
                   processing_status = 'rejected',
                   manual_review_status = 'REJECTED_BY_ADMIN',
                   manual_review_note = ?,
                   failure_reason = ?,
                   reviewed_by = ?,
                   reviewed_at = ?,
                   updated_at = ?
               WHERE id = ?`
            )
            .run(cleanReason, `Admin manual review rejection: ${cleanReason}`, params.admin.id, now, now, dep.id);

          this.appendDepositStatusHistory({
            depositId: dep.id,
            prevVerificationStatus: dep.verification_status,
            newVerificationStatus: 'rejected',
            prevProcessingStatus: dep.processing_status,
            newProcessingStatus: 'rejected',
            reason: cleanReason,
            actorId: params.admin.id,
            timestamp: now,
          });

          return { decision: params.decision, credited: false, depositId: dep.id, playerId: dep.player_id };
        }

        // approve_exception requires explicit dual confirmation & external reference
        if (!params.confirmAuditedOverride) {
          throw new AdminWalletError(
            'Audited override confirmation is strictly required to approve a flagged deposit.',
            400
          );
        }
        const evidenceRef = (params.externalEvidenceRef || '').trim();
        if (evidenceRef.length < 4) {
          throw new AdminWalletError(
            'An external bank/provider evidence reference (min 4 characters) is required for audited exception approval.',
            400
          );
        }

        const user = this.db.prepare('SELECT * FROM users WHERE id = ?').get(dep.player_id) as DbUserRow | undefined;
        if (!user) {
          throw new AdminWalletError('Player account for deposit not found.', 404);
        }

        const creditMinor =
          dep.verified_amount_minor && Number(dep.verified_amount_minor) > 0
            ? Number(dep.verified_amount_minor)
            : Number(dep.declared_amount_minor);

        const prevAvail = Number(user.balance_minor);
        const newAvail = prevAvail + creditMinor;
        const resMinor = Number(user.reserved_balance_minor ?? 0);
        const ledgerId = `led-${crypto.randomUUID()}`;
        const extRef = `AUDITED-DEP-${evidenceRef}`;

        const dupExt = this.db
          .prepare('SELECT id FROM wallet_ledger WHERE external_reference = ?')
          .get(extRef);
        if (dupExt) {
          throw new AdminWalletError(
            `External evidence reference '${evidenceRef}' has already been used on a ledger entry.`,
            409
          );
        }

        this.db
          .prepare(
            `INSERT INTO wallet_ledger (
              id, user_id, entry_type, direction, amount_minor, currency,
              balance_before_minor, balance_after_minor, previous_reserved_minor, new_reserved_minor,
              reference_type, reference_id, external_reference, status, idempotency_key,
              actor_id, description, metadata_json, created_at
            ) VALUES (?, ?, 'DEPOSIT', 'credit', ?, 'ETB', ?, ?, ?, ?, 'deposit_manual_review', ?, ?, 'COMPLETED', ?, ?, ?, ?, ?)`
          )
          .run(
            ledgerId,
            user.id,
            creditMinor,
            prevAvail,
            newAvail,
            resMinor,
            resMinor,
            dep.id,
            extRef,
            `manual_review_credit:${dep.id}`,
            params.admin.id,
            `Audited deposit review override (${dep.provider.toUpperCase()} ref ${dep.transaction_reference}): ${cleanReason}`,
            JSON.stringify({ manualReviewOverride: true, externalEvidenceRef: evidenceRef }),
            now
          );

        this.db
          .prepare('UPDATE users SET balance_minor = ?, balance = ?, updated_at = ? WHERE id = ?')
          .run(newAvail, minorToEtb(newAvail), now, user.id);

        this.db
          .prepare(
            `UPDATE telebirr_deposits
             SET deposit_status = 'VERIFIED',
                 processing_status = 'credited',
                 verification_status = 'verified',
                 verified_amount_minor = COALESCE(verified_amount_minor, ?),
                 verified_currency = COALESCE(verified_currency, 'ETB'),
                 wallet_ledger_id = ?,
                 credited_at = ?,
                 manual_review_status = 'AUDITED_EXCEPTION_APPROVED',
                 manual_review_note = ?,
                 reviewed_by = ?,
                 reviewed_at = ?,
                 updated_at = ?
             WHERE id = ?`
          )
          .run(creditMinor, ledgerId, now, cleanReason, params.admin.id, now, now, dep.id);

        this.appendDepositStatusHistory({
          depositId: dep.id,
          prevVerificationStatus: dep.verification_status,
          newVerificationStatus: 'verified',
          prevProcessingStatus: dep.processing_status,
          newProcessingStatus: 'credited',
          reason: `Audited exception approved: ${cleanReason}`,
          actorId: params.admin.id,
          timestamp: now,
        });

        return {
          decision: params.decision,
          credited: true,
          depositId: dep.id,
          playerId: user.id,
          amountETB: minorToEtb(creditMinor),
          previousBalanceETB: minorToEtb(prevAvail),
          newBalanceETB: minorToEtb(newAvail),
          referenceId: dep.transaction_reference as string,
        };
      })
      .immediate();

    recordPaymentAuditEvent({
      depositId: result.depositId,
      actorId: params.admin.id,
      actorName: params.admin.displayName,
      actorRole: 'admin',
      eventType:
        params.decision === 'approve_exception'
          ? 'DEPOSIT_AUDITED_EXCEPTION_APPROVED'
          : params.decision === 'reject'
          ? 'DEPOSIT_MANUAL_REJECTED'
          : 'DEPOSIT_FLAGGED_FOR_REVIEW',
      details: `Admin ${params.admin.displayName} executed manual review (${params.decision}) on deposit ${result.depositId}: ${cleanReason}`,
      metadata: {
        userId: result.playerId,
        amountETB: (result as any).amountETB ?? null,
        previousBalance: (result as any).previousBalanceETB ?? null,
        newBalance: (result as any).newBalanceETB ?? null,
        referenceId: (result as any).referenceId ?? result.depositId,
        reason: cleanReason,
        externalEvidenceRef: params.externalEvidenceRef || null,
        credited: result.credited,
      },
      severity: params.decision === 'approve_exception' ? 'critical' : 'warning',
    });

    if (params.decision === 'approve_exception' && result.credited) {
      safeEmitFinancialNotification({
        audience: 'player',
        recipientUserId: result.playerId,
        category: 'DEPOSIT',
        eventType: 'DEPOSIT_CREDITED',
        severity: 'success',
        title: 'Deposit Approved & Credited',
        message: `Your deposit (Ref: ${(result as any).referenceId ?? result.depositId}) of ${(result as any).amountETB?.toFixed(2) ?? '0.00'} ETB has been approved after review and credited to your wallet.`,
        amountETB: (result as any).amountETB ?? null,
        relatedEntityType: 'deposit',
        relatedEntityId: result.depositId,
        referenceId: (result as any).referenceId ?? result.depositId,
        metadata: { newBalanceETB: (result as any).newBalanceETB ?? null },
        dedupeKey: `player:dep_credited:${result.depositId}`,
      });
    } else if (params.decision === 'flag_review') {
      safeEmitFinancialNotification({
        audience: 'player',
        recipientUserId: result.playerId,
        category: 'DEPOSIT',
        eventType: 'DEPOSIT_REQUIRES_REVIEW',
        severity: 'warning',
        title: 'Deposit Requires Admin Review',
        message: `Your deposit request (${result.depositId}) has been placed under review: ${cleanReason}`,
        relatedEntityType: 'deposit',
        relatedEntityId: result.depositId,
        referenceId: result.depositId,
        metadata: { reason: cleanReason },
        dedupeKey: `player:dep_review:${result.depositId}:${cleanReason.slice(0, 40)}`,
      });
    } else if (params.decision === 'reject') {
      safeEmitFinancialNotification({
        audience: 'player',
        recipientUserId: result.playerId,
        category: 'DEPOSIT',
        eventType: 'DEPOSIT_REJECTED',
        severity: 'warning',
        title: 'Deposit Rejected',
        message: `Your deposit request (${result.depositId}) was rejected: ${cleanReason}`,
        relatedEntityType: 'deposit',
        relatedEntityId: result.depositId,
        referenceId: result.depositId,
        metadata: { reason: cleanReason },
        dedupeKey: `player:dep_rejected:${result.depositId}`,
      });
      safeEmitFinancialNotification({
        audience: 'admin',
        category: 'DEPOSIT',
        eventType: 'ADMIN_DEPOSIT_VERIFICATION_FAILED',
        severity: 'warning',
        title: 'Deposit rejected during manual review',
        message: `Admin ${params.admin.displayName} rejected deposit ${result.depositId} for player ${result.playerId}. Reason: ${cleanReason}`,
        relatedEntityType: 'deposit',
        relatedEntityId: result.depositId,
        referenceId: result.depositId,
        metadata: { playerId: result.playerId, reason: cleanReason },
        dedupeKey: `admin:dep_manual_reject:${result.depositId}`,
      });
    }

    return result;
  }

  /**
   * Direct audited deposit entry from Wallet Admin tab (requires explicit unique external ref if provided).
   */
  recordAdminDirectDeposit(params: {
    userId: string;
    amountEtb: number;
    externalReference?: string;
    referenceId?: string;
    description: string;
    admin: WalletActor;
    idempotencyKey: string;
  }) {
    const amountMinor = etbToMinor(roundMoney(params.amountEtb));
    if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
      throw new AdminWalletError('Deposit amount must be greater than 0 ETB.', 400);
    }
    const cleanDesc = params.description.trim();
    if (cleanDesc.length < 3) {
      throw new AdminWalletError('A mandatory description (min 3 characters) is required.', 400);
    }
    const extRef = params.externalReference?.trim() || null;

    const txResult = this.db
      .transaction(() => {
        const existingIdem = this.db
          .prepare('SELECT * FROM wallet_ledger WHERE idempotency_key = ?')
          .get(params.idempotencyKey) as any;
        if (existingIdem) {
          const currentUser = this.db
            .prepare('SELECT balance_minor FROM users WHERE id = ?')
            .get(params.userId) as { balance_minor: number };
          return {
            alreadyApplied: true,
            previousBalance: minorToEtb(existingIdem.balance_before_minor),
            newBalance: minorToEtb(currentUser?.balance_minor ?? existingIdem.balance_after_minor),
            ledgerEntry: this.mapLedgerRow(existingIdem),
          };
        }

        if (extRef) {
          const dupExt = this.db
            .prepare('SELECT id FROM wallet_ledger WHERE external_reference = ?')
            .get(extRef);
          if (dupExt) {
            throw new AdminWalletError(`External reference '${extRef}' is already recorded.`, 409);
          }
        }

        const user = this.db.prepare('SELECT * FROM users WHERE id = ?').get(params.userId) as DbUserRow | undefined;
        if (!user) {
          throw new AdminWalletError(`Player '${params.userId}' not found.`, 404);
        }

        const now = Date.now();
        const prevAvail = Number(user.balance_minor);
        const newAvail = prevAvail + amountMinor;
        const resMinor = Number(user.reserved_balance_minor ?? 0);
        const ledgerId = `led-${crypto.randomUUID()}`;
        const refId = params.referenceId?.trim() || `adm-dep-${now}`;

        this.db
          .prepare(
            `INSERT INTO wallet_ledger (
              id, user_id, entry_type, direction, amount_minor, currency,
              balance_before_minor, balance_after_minor, previous_reserved_minor, new_reserved_minor,
              reference_type, reference_id, external_reference, status, idempotency_key,
              actor_id, description, created_at
            ) VALUES (?, ?, 'DEPOSIT', 'credit', ?, 'ETB', ?, ?, ?, ?, 'admin_direct_deposit', ?, ?, 'COMPLETED', ?, ?, ?, ?)`
          )
          .run(
            ledgerId,
            user.id,
            amountMinor,
            prevAvail,
            newAvail,
            resMinor,
            resMinor,
            refId,
            extRef,
            params.idempotencyKey,
            params.admin.id,
            cleanDesc,
            now
          );

        this.db
          .prepare('UPDATE users SET balance_minor = ?, balance = ?, updated_at = ? WHERE id = ?')
          .run(newAvail, minorToEtb(newAvail), now, user.id);

        const row = this.db
          .prepare(
            `SELECT wl.*, u.username, u.display_name AS user_display_name, a.display_name AS actor_name, a.role AS actor_role
             FROM wallet_ledger wl
             LEFT JOIN users u ON u.id = wl.user_id
             LEFT JOIN users a ON a.id = wl.actor_id
             WHERE wl.id = ?`
          )
          .get(ledgerId);

        return {
          alreadyApplied: false,
          previousBalance: minorToEtb(prevAvail),
          newBalance: minorToEtb(newAvail),
          ledgerEntry: this.mapLedgerRow(row),
        };
      })
      .immediate();

    if (!txResult.alreadyApplied) {
      recordPaymentAuditEvent({
        actorId: params.admin.id,
        actorName: params.admin.displayName,
        actorRole: 'admin',
        eventType: 'ADMIN_DIRECT_DEPOSIT',
        details: `Admin ${params.admin.displayName} credited ${minorToEtb(amountMinor).toFixed(2)} ETB deposit to ${params.userId}: ${cleanDesc}`,
        metadata: {
          userId: params.userId,
          amountETB: minorToEtb(amountMinor),
          previousBalance: txResult.previousBalance,
          newBalance: txResult.newBalance,
          referenceId: txResult.ledgerEntry.referenceId,
          externalReference: extRef,
          reason: cleanDesc,
        },
        severity: 'info',
      });

      const creditedEtb = minorToEtb(amountMinor);
      safeEmitFinancialNotification({
        audience: 'player',
        recipientUserId: params.userId,
        category: 'DEPOSIT',
        eventType: 'DEPOSIT_CREDITED',
        severity: 'success',
        title: 'Deposit Credited',
        message: `A deposit of ${creditedEtb.toFixed(2)} ETB has been credited to your wallet (${cleanDesc}). New balance: ${txResult.newBalance.toFixed(2)} ETB.`,
        amountETB: creditedEtb,
        relatedEntityType: 'ledger',
        relatedEntityId: txResult.ledgerEntry.id,
        referenceId: extRef || txResult.ledgerEntry.referenceId,
        metadata: { newBalanceETB: txResult.newBalance, actorName: params.admin.displayName },
        dedupeKey: `player:admin_dep:${txResult.ledgerEntry.id}`,
      });
    }

    return txResult;
  }

  /**
   * Admin manual Credit or Debit adjustment with strict negative balance protection & mandatory reason.
   */
  adjustBalanceAdmin(params: {
    userId: string;
    direction: 'credit' | 'debit';
    amountEtb: number;
    reason: string;
    admin: WalletActor;
    idempotencyKey: string;
  }) {
    const amountMinor = etbToMinor(roundMoney(params.amountEtb));
    if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
      throw new AdminWalletError('Adjustment amount must be greater than 0 ETB.', 400);
    }
    const cleanReason = params.reason.trim();
    if (cleanReason.length < 3) {
      throw new AdminWalletError('A mandatory reason (min 3 characters) is required.', 400);
    }

    const txResult = this.db
      .transaction(() => {
        const existing = this.db
          .prepare('SELECT * FROM wallet_ledger WHERE idempotency_key = ?')
          .get(params.idempotencyKey) as any;
        if (existing) {
          const userNow = this.db
            .prepare('SELECT balance_minor FROM users WHERE id = ?')
            .get(params.userId) as { balance_minor: number };
          return {
            alreadyApplied: true,
            previousBalance: minorToEtb(existing.balance_before_minor),
            newBalance: minorToEtb(userNow?.balance_minor ?? existing.balance_after_minor),
            ledgerEntry: this.mapLedgerRow(existing),
          };
        }

        const user = this.db.prepare('SELECT * FROM users WHERE id = ?').get(params.userId) as DbUserRow | undefined;
        if (!user) {
          throw new AdminWalletError(`Player '${params.userId}' not found.`, 404);
        }

        const prevAvail = Number(user.balance_minor);
        const resMinor = Number(user.reserved_balance_minor ?? 0);

        if (params.direction === 'debit' && prevAvail < amountMinor) {
          throw new AdminWalletError(
            `Cannot debit ${minorToEtb(amountMinor).toFixed(2)} ETB. Available balance is only ${minorToEtb(prevAvail).toFixed(2)} ETB (negative balances are forbidden).`,
            400,
            'INSUFFICIENT_BALANCE'
          );
        }

        const newAvail =
          params.direction === 'credit' ? prevAvail + amountMinor : prevAvail - amountMinor;

        const now = Date.now();
        const ledgerId = `led-${crypto.randomUUID()}`;
        const refId = `adj-${now}-${Math.floor(100 + Math.random() * 900)}`;

        this.db
          .prepare(
            `INSERT INTO wallet_ledger (
              id, user_id, entry_type, direction, amount_minor, currency,
              balance_before_minor, balance_after_minor, previous_reserved_minor, new_reserved_minor,
              reference_type, reference_id, external_reference, status, idempotency_key,
              actor_id, description, metadata_json, created_at
            ) VALUES (?, ?, 'ADMIN_ADJUSTMENT', ?, ?, 'ETB', ?, ?, ?, ?, 'admin_adjustment', ?, NULL, 'COMPLETED', ?, ?, ?, ?, ?)`
          )
          .run(
            ledgerId,
            user.id,
            params.direction,
            amountMinor,
            prevAvail,
            newAvail,
            resMinor,
            resMinor,
            refId,
            params.idempotencyKey,
            params.admin.id,
            cleanReason,
            JSON.stringify({ adminName: params.admin.displayName, direction: params.direction }),
            now
          );

        this.db
          .prepare('UPDATE users SET balance_minor = ?, balance = ?, updated_at = ? WHERE id = ?')
          .run(newAvail, minorToEtb(newAvail), now, user.id);

        const row = this.db
          .prepare(
            `SELECT wl.*, u.username, u.display_name AS user_display_name, a.display_name AS actor_name, a.role AS actor_role
             FROM wallet_ledger wl
             LEFT JOIN users u ON u.id = wl.user_id
             LEFT JOIN users a ON a.id = wl.actor_id
             WHERE wl.id = ?`
          )
          .get(ledgerId);

        return {
          alreadyApplied: false,
          previousBalance: minorToEtb(prevAvail),
          newBalance: minorToEtb(newAvail),
          ledgerEntry: this.mapLedgerRow(row),
          userDisplayName: user.display_name,
        };
      })
      .immediate();

    if (!txResult.alreadyApplied) {
      recordPaymentAuditEvent({
        actorId: params.admin.id,
        actorName: params.admin.displayName,
        actorRole: 'admin',
        eventType: 'ADMIN_BALANCE_ADJUSTMENT',
        details: `Admin ${params.admin.displayName} ${params.direction === 'credit' ? 'credited' : 'debited'} ${minorToEtb(amountMinor).toFixed(2)} ETB for ${params.userId} (${txResult.previousBalance.toFixed(2)} -> ${txResult.newBalance.toFixed(2)} ETB). Reason: ${cleanReason}`,
        metadata: {
          userId: params.userId,
          direction: params.direction,
          amountETB: minorToEtb(amountMinor),
          previousBalance: txResult.previousBalance,
          newBalance: txResult.newBalance,
          reason: cleanReason,
        },
        severity: 'warning',
      });

      const adjEtb = minorToEtb(amountMinor);
      const isCredit = params.direction === 'credit';
      safeEmitFinancialNotification({
        audience: 'player',
        recipientUserId: params.userId,
        category: 'ADJUSTMENT',
        eventType: isCredit ? 'ADMIN_BALANCE_CREDIT' : 'ADMIN_BALANCE_DEBIT',
        severity: isCredit ? 'info' : 'warning',
        title: isCredit ? 'Wallet Balance Credited by Admin' : 'Wallet Balance Adjusted by Admin',
        message: `An administrator ${isCredit ? 'credited' : 'debited'} ${adjEtb.toFixed(2)} ETB ${isCredit ? 'to' : 'from'} your wallet. Reason: ${cleanReason}. New balance: ${txResult.newBalance.toFixed(2)} ETB.`,
        amountETB: adjEtb,
        relatedEntityType: 'ledger',
        relatedEntityId: txResult.ledgerEntry.id,
        referenceId: txResult.ledgerEntry.referenceId,
        metadata: {
          direction: params.direction,
          reason: cleanReason,
          previousBalanceETB: txResult.previousBalance,
          newBalanceETB: txResult.newBalance,
        },
        dedupeKey: `player:adj:${txResult.ledgerEntry.id}`,
      });
    }

    return txResult;
  }

  /**
   * Issue audited refund credit.
   */
  issueRefundAdmin(params: {
    userId: string;
    amountEtb: number;
    referenceId: string;
    description: string;
    admin: WalletActor;
    idempotencyKey: string;
  }) {
    const amountMinor = etbToMinor(roundMoney(params.amountEtb));
    if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
      throw new AdminWalletError('Refund amount must be greater than 0 ETB.', 400);
    }
    const cleanRef = params.referenceId.trim();
    const cleanDesc = params.description.trim();
    if (!cleanRef) {
      throw new AdminWalletError('Unique refund reference ID is required.', 400);
    }
    if (cleanDesc.length < 3) {
      throw new AdminWalletError('A mandatory reason/description is required.', 400);
    }

    const txResult = this.db
      .transaction(() => {
        const existing = this.db
          .prepare('SELECT * FROM wallet_ledger WHERE idempotency_key = ?')
          .get(params.idempotencyKey) as any;
        if (existing) {
          const userNow = this.db
            .prepare('SELECT balance_minor FROM users WHERE id = ?')
            .get(params.userId) as { balance_minor: number };
          return {
            alreadyApplied: true,
            previousBalance: minorToEtb(existing.balance_before_minor),
            newBalance: minorToEtb(userNow?.balance_minor ?? existing.balance_after_minor),
            ledgerEntry: this.mapLedgerRow(existing),
          };
        }

        const dupRef = this.db
          .prepare("SELECT id FROM wallet_ledger WHERE entry_type = 'REFUND' AND reference_id = ?")
          .get(cleanRef);
        if (dupRef) {
          throw new AdminWalletError(`Refund reference '${cleanRef}' has already been used.`, 409);
        }

        const user = this.db.prepare('SELECT * FROM users WHERE id = ?').get(params.userId) as DbUserRow | undefined;
        if (!user) {
          throw new AdminWalletError(`Player '${params.userId}' not found.`, 404);
        }

        const now = Date.now();
        const prevAvail = Number(user.balance_minor);
        const newAvail = prevAvail + amountMinor;
        const resMinor = Number(user.reserved_balance_minor ?? 0);
        const ledgerId = `led-${crypto.randomUUID()}`;

        this.db
          .prepare(
            `INSERT INTO wallet_ledger (
              id, user_id, entry_type, direction, amount_minor, currency,
              balance_before_minor, balance_after_minor, previous_reserved_minor, new_reserved_minor,
              reference_type, reference_id, external_reference, status, idempotency_key,
              actor_id, description, created_at
            ) VALUES (?, ?, 'REFUND', 'credit', ?, 'ETB', ?, ?, ?, ?, 'refund', ?, NULL, 'COMPLETED', ?, ?, ?, ?)`
          )
          .run(
            ledgerId,
            user.id,
            amountMinor,
            prevAvail,
            newAvail,
            resMinor,
            resMinor,
            cleanRef,
            params.idempotencyKey,
            params.admin.id,
            cleanDesc,
            now
          );

        this.db
          .prepare('UPDATE users SET balance_minor = ?, balance = ?, updated_at = ? WHERE id = ?')
          .run(newAvail, minorToEtb(newAvail), now, user.id);

        const row = this.db
          .prepare(
            `SELECT wl.*, u.username, u.display_name AS user_display_name, a.display_name AS actor_name, a.role AS actor_role
             FROM wallet_ledger wl
             LEFT JOIN users u ON u.id = wl.user_id
             LEFT JOIN users a ON a.id = wl.actor_id
             WHERE wl.id = ?`
          )
          .get(ledgerId);

        return {
          alreadyApplied: false,
          previousBalance: minorToEtb(prevAvail),
          newBalance: minorToEtb(newAvail),
          ledgerEntry: this.mapLedgerRow(row),
        };
      })
      .immediate();

    if (!txResult.alreadyApplied) {
      recordPaymentAuditEvent({
        actorId: params.admin.id,
        actorName: params.admin.displayName,
        actorRole: 'admin',
        eventType: 'ADMIN_REFUND_ISSUED',
        details: `Admin ${params.admin.displayName} issued refund ${minorToEtb(amountMinor).toFixed(2)} ETB (ref ${cleanRef}) to ${params.userId}: ${cleanDesc}`,
        metadata: {
          userId: params.userId,
          amountETB: minorToEtb(amountMinor),
          previousBalance: txResult.previousBalance,
          newBalance: txResult.newBalance,
          referenceId: cleanRef,
          reason: cleanDesc,
        },
        severity: 'info',
      });

      const refEtb = minorToEtb(amountMinor);
      safeEmitFinancialNotification({
        audience: 'player',
        recipientUserId: params.userId,
        category: 'ADJUSTMENT',
        eventType: 'REFUND_CREDITED',
        severity: 'success',
        title: 'Wallet Refund Credited',
        message: `A refund of ${refEtb.toFixed(2)} ETB (Ref: ${cleanRef}) was credited to your wallet: ${cleanDesc}. New balance: ${txResult.newBalance.toFixed(2)} ETB.`,
        amountETB: refEtb,
        relatedEntityType: 'ledger',
        relatedEntityId: txResult.ledgerEntry.id,
        referenceId: cleanRef,
        metadata: { reason: cleanDesc, newBalanceETB: txResult.newBalance },
        dedupeKey: `player:refund:${txResult.ledgerEntry.id}`,
      });
    }

    return txResult;
  }

  /**
   * Idempotent Bingo prize credit recorded cleanly on the authoritative wallet ledger.
   */
  recordBingoPrizeCredit(params: {
    userId: string;
    amountEtb: number;
    gameId: string;
    gameCode: string;
    winnerId: string;
    claimId: string;
    cardId: string;
    winningPattern?: string;
    winnerCount?: number;
    actorId: string;
  }) {
    const amountMinor = etbToMinor(roundMoney(params.amountEtb));
    if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
      return null;
    }

    const idempotencyKey = `bingo_prize:${params.gameId}:${params.cardId}`;
    const legacyIdempotencyKey = `bingo_prize:${params.winnerId}`;
    const result = this.db
      .transaction(() => {
        const existing = this.db
          .prepare('SELECT * FROM wallet_ledger WHERE idempotency_key = ? OR idempotency_key = ? LIMIT 1')
          .get(idempotencyKey, legacyIdempotencyKey) as any;
        if (existing) {
          const userNow = this.db
            .prepare('SELECT balance_minor FROM users WHERE id = ?')
            .get(params.userId) as { balance_minor: number };
          return {
            alreadyApplied: true,
            newBalance: minorToEtb(userNow?.balance_minor ?? existing.balance_after_minor),
          };
        }

        const user = this.db.prepare('SELECT * FROM users WHERE id = ?').get(params.userId) as DbUserRow | undefined;
        if (!user) return null;

        const now = Date.now();
        const prevAvail = Number(user.balance_minor);
        const newAvail = prevAvail + amountMinor;
        const resMinor = Number(user.reserved_balance_minor ?? 0);
        const ledgerId = `led-${crypto.randomUUID()}`;

        this.db
          .prepare(
            `INSERT INTO wallet_ledger (
              id, user_id, entry_type, direction, amount_minor, currency,
              balance_before_minor, balance_after_minor, previous_reserved_minor, new_reserved_minor,
              reference_type, reference_id, external_reference, status, idempotency_key,
              actor_id, description, metadata_json, created_at
            ) VALUES (?, ?, 'BINGO_PRIZE', 'credit', ?, 'ETB', ?, ?, ?, ?, 'bingo_winner', ?, NULL, 'COMPLETED', ?, ?, ?, ?, ?)`
          )
          .run(
            ledgerId,
            user.id,
            amountMinor,
            prevAvail,
            newAvail,
            resMinor,
            resMinor,
            params.winnerId,
            idempotencyKey,
            params.actorId || 'system',
            `Bingo prize payout (${params.gameCode} · Card #${params.cardId}${params.winningPattern ? ` · ${params.winningPattern}` : ''})`,
            JSON.stringify({
              gameId: params.gameId,
              gameCode: params.gameCode,
              winnerId: params.winnerId,
              claimId: params.claimId,
              cardId: params.cardId,
              allocationId: params.winnerId,
              winningPattern: params.winningPattern,
              winnerCount: params.winnerCount,
            }),
            now
          );

        this.db
          .prepare('UPDATE users SET balance_minor = ?, balance = ?, bingos_won = bingos_won + 1, updated_at = ? WHERE id = ?')
          .run(newAvail, minorToEtb(newAvail), now, user.id);

        return {
          alreadyApplied: false,
          previousBalance: minorToEtb(prevAvail),
          newBalance: minorToEtb(newAvail),
        };
      })
      .immediate();

    if (result && !result.alreadyApplied) {
      recordPaymentAuditEvent({
        actorId: params.actorId || 'system',
        actorRole: 'system',
        eventType: 'BINGO_PRIZE_CREDITED',
        details: `Bingo prize ${roundMoney(params.amountEtb).toFixed(2)} ETB credited to ${params.userId} for game ${params.gameCode} (Card #${params.cardId}).`,
        metadata: {
          userId: params.userId,
          amountETB: roundMoney(params.amountEtb),
          previousBalance: result.previousBalance,
          newBalance: result.newBalance,
          referenceId: params.winnerId,
          gameCode: params.gameCode,
          reason: `Bingo prize (${params.gameCode} · Card #${params.cardId})`,
        },
        severity: 'info',
      });

      const prizeEtb = roundMoney(params.amountEtb);
      safeEmitFinancialNotification({
        audience: 'player',
        recipientUserId: params.userId,
        category: 'PRIZE',
        eventType: 'PRIZE_CREDITED',
        severity: 'success',
        title: 'Bingo Prize Credited!',
        message: `Congratulations! ${prizeEtb.toFixed(2)} ETB Bingo prize from game ${params.gameCode} (Card #${params.cardId}${params.winningPattern ? ` · ${params.winningPattern}` : ''}) has been credited to your wallet. New balance: ${result.newBalance.toFixed(2)} ETB.`,
        amountETB: prizeEtb,
        relatedEntityType: 'prize',
        relatedEntityId: params.winnerId,
        referenceId: params.gameCode,
        metadata: {
          gameId: params.gameId,
          gameCode: params.gameCode,
          cardId: params.cardId,
          newBalanceETB: result.newBalance,
        },
        dedupeKey: `player:prize:${params.winnerId}`,
      });
    }

    return result;
  }

  /**
   * Atomically deducts a Bingo card registration entry fee from the player's available wallet balance.
   * Rejects insufficient balance or restricted accounts without modifying any balance or ledger state.
   * Uses deterministic idempotency key `entry_fee:${gameId}:${cardId}` to prevent duplicate deductions.
   */
  chargeCardRegistrationFee(params: {
    userId: string;
    amountEtb: number;
    gameId: string;
    gameCode: string;
    cardId: string;
    cardNumber?: string | number;
    actor?: WalletActor;
  }) {
    const amountEtb = roundMoney(params.amountEtb);
    const amountMinor = etbToMinor(amountEtb);
    if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
      throw new AdminWalletError('Card entry price must be greater than 0 ETB.', 400, 'INVALID_ENTRY_FEE');
    }

    const idempotencyKey = `entry_fee:${params.gameId}:${params.cardId}`;
    const cardLabel = params.cardNumber ? `#${params.cardNumber}` : `#${params.cardId}`;

    const txResult = this.db
      .transaction(() => {
        const existing = this.db
          .prepare('SELECT * FROM wallet_ledger WHERE idempotency_key = ? LIMIT 1')
          .get(idempotencyKey) as any;
        if (existing) {
          const currentUser = this.db
            .prepare('SELECT balance_minor, COALESCE(reserved_balance_minor, 0) AS reserved_balance_minor FROM users WHERE id = ?')
            .get(params.userId) as { balance_minor: number; reserved_balance_minor: number } | undefined;
          return {
            alreadyApplied: true,
            amountETB: minorToEtb(existing.amount_minor),
            previousBalance: minorToEtb(existing.balance_before_minor),
            newBalance: minorToEtb(currentUser?.balance_minor ?? existing.balance_after_minor),
            reservedBalance: minorToEtb(currentUser?.reserved_balance_minor ?? existing.new_reserved_minor ?? 0),
            ledgerEntry: this.mapLedgerRow(existing),
          };
        }

        const user = this.db.prepare('SELECT * FROM users WHERE id = ?').get(params.userId) as DbUserRow | undefined;
        if (!user) {
          throw new AdminWalletError(`Player '${params.userId}' not found.`, 404, 'USER_NOT_FOUND');
        }
        if (user.account_status === 'frozen' || user.account_status === 'suspended') {
          throw new AdminWalletError(
            `Your account is currently ${user.account_status}. Card registration payments are disabled.`,
            403,
            'ACCOUNT_RESTRICTED'
          );
        }

        const prevAvail = Number(user.balance_minor ?? 0);
        const resMinor = Number(user.reserved_balance_minor ?? 0);
        if (prevAvail < amountMinor) {
          throw new AdminWalletError(
            `Insufficient wallet balance. Available: ${minorToEtb(prevAvail).toFixed(2)} ETB, required entry fee: ${amountEtb.toFixed(2)} ETB.`,
            400,
            'INSUFFICIENT_BALANCE'
          );
        }

        const now = Date.now();
        const newAvail = prevAvail - amountMinor;
        const ledgerId = `led-${crypto.randomUUID()}`;
        const desc = `Card registration (${params.gameCode} · Card ${cardLabel})`;

        this.db
          .prepare(
            `INSERT INTO wallet_ledger (
              id, user_id, entry_type, direction, amount_minor, currency,
              balance_before_minor, balance_after_minor, previous_reserved_minor, new_reserved_minor,
              reference_type, reference_id, external_reference, status, idempotency_key,
              actor_id, description, metadata_json, created_at
            ) VALUES (?, ?, 'entry_fee', 'debit', ?, 'ETB', ?, ?, ?, ?, 'game_registration', ?, NULL, 'COMPLETED', ?, ?, ?, ?, ?)`
          )
          .run(
            ledgerId,
            user.id,
            amountMinor,
            prevAvail,
            newAvail,
            resMinor,
            resMinor,
            params.cardId,
            idempotencyKey,
            params.actor?.id || user.id,
            desc,
            JSON.stringify({
              gameId: params.gameId,
              gameCode: params.gameCode,
              cardId: params.cardId,
              cardNumber: params.cardNumber ?? null,
              entryPriceETB: amountEtb,
            }),
            now
          );

        this.db
          .prepare('UPDATE users SET balance_minor = ?, balance = ?, updated_at = ? WHERE id = ?')
          .run(newAvail, minorToEtb(newAvail), now, user.id);

        const row = this.db
          .prepare(
            `SELECT wl.*, u.username, u.display_name AS user_display_name, a.display_name AS actor_name, a.role AS actor_role
             FROM wallet_ledger wl
             LEFT JOIN users u ON u.id = wl.user_id
             LEFT JOIN users a ON a.id = wl.actor_id
             WHERE wl.id = ?`
          )
          .get(ledgerId);

        return {
          alreadyApplied: false,
          amountETB: amountEtb,
          previousBalance: minorToEtb(prevAvail),
          newBalance: minorToEtb(newAvail),
          reservedBalance: minorToEtb(resMinor),
          ledgerEntry: this.mapLedgerRow(row),
        };
      })
      .immediate();

    if (!txResult.alreadyApplied) {
      recordPaymentAuditEvent({
        actorId: params.actor?.id || params.userId,
        actorName: params.actor?.displayName || undefined,
        actorRole: params.actor?.role === 'admin' ? 'admin' : 'player',
        eventType: 'CARD_REGISTRATION_FEE_DEBITED',
        details: `Deducted ${txResult.amountETB.toFixed(2)} ETB card entry fee for game ${params.gameCode} (Card ${cardLabel}): ${txResult.previousBalance.toFixed(2)} -> ${txResult.newBalance.toFixed(2)} ETB.`,
        metadata: {
          userId: params.userId,
          gameId: params.gameId,
          gameCode: params.gameCode,
          cardId: params.cardId,
          amountETB: txResult.amountETB,
          previousBalance: txResult.previousBalance,
          newBalance: txResult.newBalance,
          ledgerId: txResult.ledgerEntry.id,
        },
        severity: 'info',
      });
    }

    return txResult;
  }

  /**
   * Player withdrawal request: validates available balance & limits, atomically moves funds from available to reserved.
   */
  createWithdrawalRequest(params: {
    userId: string;
    amountEtb: number;
    provider?: 'TELEBIRR' | 'CBE';
    destinationAccount: string;
    accountHolderName: string;
    description?: string;
    idempotencyKey: string;
  }) {
    const provider: 'TELEBIRR' | 'CBE' = params.provider === 'CBE' ? 'CBE' : 'TELEBIRR';
    const settings = this.getPaymentSettings();
    if (!settings.withdrawalsEnabled) {
      throw new AdminWalletError(
        'Withdrawals are currently paused by the administrator.',
        400,
        'WITHDRAWALS_DISABLED'
      );
    }

    const amountEtb = roundMoney(params.amountEtb);
    const amountMinor = etbToMinor(amountEtb);
    if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
      throw new AdminWalletError('Withdrawal amount must be greater than 0 ETB.', 400, 'INVALID_AMOUNT');
    }
    if (amountEtb < settings.minWithdrawalETB || amountEtb > settings.maxWithdrawalETB) {
      throw new AdminWalletError(
        `Withdrawal amount must be between ${settings.minWithdrawalETB.toFixed(2)} ETB and ${settings.maxWithdrawalETB.toFixed(2)} ETB.`,
        400,
        'AMOUNT_OUT_OF_RANGE'
      );
    }

    const destCheck = validateWithdrawalDestination(provider, params.destinationAccount);
    if (!destCheck.valid || !destCheck.normalized) {
      throw new AdminWalletError(destCheck.error || 'Invalid withdrawal account.', 400, 'INVALID_ACCOUNT');
    }

    const cleanHolder = params.accountHolderName.trim().replace(/\s+/g, ' ');
    const letterMatches = cleanHolder.match(/\p{L}/gu) || [];
    if (cleanHolder.length < 2 || cleanHolder.length > 100 || letterMatches.length < 2) {
      throw new AdminWalletError(
        'Account holder name must be 2 to 100 characters and contain valid letters.',
        400,
        'INVALID_HOLDER_NAME'
      );
    }

    const txResult = this.db
      .transaction(() => {
        const existingWd = this.db
          .prepare('SELECT * FROM withdrawal_requests WHERE idempotency_key = ?')
          .get(params.idempotencyKey) as any;
        if (existingWd) {
          if (
            existingWd.user_id !== params.userId ||
            existingWd.provider !== provider ||
            Number(existingWd.amount_minor) !== amountMinor ||
            existingWd.destination_account !== destCheck.normalized
          ) {
            throw new AdminWalletError(
              'Idempotency key has already been used for a different withdrawal payload.',
              409,
              'DUPLICATE_IDEMPOTENCY_CONFLICT'
            );
          }
          const userNow = this.db.prepare('SELECT * FROM users WHERE id = ?').get(params.userId) as DbUserRow;
          return {
            alreadyApplied: true,
            withdrawal: this.mapWithdrawalRow(existingWd),
            availableBalance: minorToEtb(userNow.balance_minor),
            reservedBalance: minorToEtb(userNow.reserved_balance_minor ?? 0),
          };
        }

        const now = Date.now();
        const user = this.db.prepare('SELECT * FROM users WHERE id = ?').get(params.userId) as DbUserRow | undefined;
        if (!user) {
          throw new AdminWalletError(`Player '${params.userId}' not found.`, 404, 'USER_NOT_FOUND');
        }
        if ((user.account_status || 'active') !== 'active') {
          throw new AdminWalletError(
            `Withdrawals are disabled while account status is '${user.account_status}'.`,
            403,
            'ACCOUNT_RESTRICTED'
          );
        }

        const activeRestriction = this.resolveAndExpireRestrictionInTx(user, now);
        if (activeRestriction.scope === 'WITHDRAWAL' || activeRestriction.scope === 'BOTH') {
          const expiryText = activeRestriction.expiresAt
            ? ` (expires ${new Date(activeRestriction.expiresAt).toLocaleString()})`
            : ' (until removed by an administrator)';
          throw new AdminWalletError(
            `Your account withdrawals are temporarily restricted${expiryText}: ${activeRestriction.reason || 'Administrative review'}.`,
            403,
            'PLAYER_WITHDRAWAL_RESTRICTED'
          );
        }

        const prevAvail = Number(user.balance_minor);
        const prevRes = Number(user.reserved_balance_minor ?? 0);

        if (prevAvail < amountMinor) {
          throw new AdminWalletError(
            `Insufficient available balance (${minorToEtb(prevAvail).toFixed(2)} ETB). Cannot withdraw ${amountEtb.toFixed(2)} ETB.`,
            400,
            'INSUFFICIENT_BALANCE'
          );
        }

        // Guard against unbounded open pending requests
        const pendingCntRow = this.db
          .prepare(
            `SELECT COUNT(*) AS cnt
             FROM withdrawal_requests
             WHERE user_id = ? AND status IN ('PENDING', 'UNDER_REVIEW', 'APPROVED', 'PROCESSING_PAYMENT')`
          )
          .get(user.id) as { cnt: number };
        if (Number(pendingCntRow?.cnt ?? 0) >= 5) {
          throw new AdminWalletError(
            'You already have 5 active pending withdrawal requests. Please wait for them to settle or cancel a pending request.',
            400,
            'TOO_MANY_PENDING_WITHDRAWALS'
          );
        }

        // Daily limit check (exclude rejected/failed/cancelled)
        const startOfDay = new Date();
        startOfDay.setUTCHours(0, 0, 0, 0);
        const dailyRow = this.db
          .prepare(
            `SELECT COALESCE(SUM(amount_minor), 0) AS total_minor
             FROM withdrawal_requests
             WHERE user_id = ? AND created_at >= ? AND status NOT IN ('REJECTED', 'FAILED', 'CANCELLED')`
          )
          .get(user.id, startOfDay.getTime()) as { total_minor: number };
        const dailyLimitMinor = etbToMinor(settings.dailyWithdrawalLimitETB);
        if (Number(dailyRow.total_minor) + amountMinor > dailyLimitMinor) {
          const remainingEtb = Math.max(0, minorToEtb(dailyLimitMinor - Number(dailyRow.total_minor)));
          throw new AdminWalletError(
            `Daily withdrawal limit (${settings.dailyWithdrawalLimitETB.toFixed(2)} ETB) exceeded. Remaining today: ${remainingEtb.toFixed(2)} ETB.`,
            400,
            'DAILY_LIMIT_EXCEEDED'
          );
        }

        const wdId = `wd-${crypto.randomUUID()}`;
        const holdLedId = `led-${crypto.randomUUID()}`;
        const newAvail = prevAvail - amountMinor;
        const newRes = prevRes + amountMinor;

        const history: WithdrawalStatusHistoryEntry[] = [
          {
            toStatus: 'PENDING',
            actorId: user.id,
            actorRole: 'player',
            note: params.description?.trim() || 'Player submitted withdrawal request (funds reserved)',
            timestamp: now,
          },
        ];

        this.db
          .prepare(
            `INSERT INTO wallet_ledger (
              id, user_id, entry_type, direction, amount_minor, currency,
              balance_before_minor, balance_after_minor, previous_reserved_minor, new_reserved_minor,
              reference_type, reference_id, external_reference, status, idempotency_key,
              actor_id, description, created_at
            ) VALUES (?, ?, 'WITHDRAWAL', 'debit', ?, 'ETB', ?, ?, ?, ?, 'withdrawal_hold', ?, NULL, 'PENDING', ?, ?, ?, ?)`
          )
          .run(
            holdLedId,
            user.id,
            amountMinor,
            prevAvail,
            newAvail,
            prevRes,
            newRes,
            wdId,
            `wd_hold:${params.idempotencyKey}`,
            user.id,
            `Withdrawal requested (${provider} ${destCheck.normalized}) — funds reserved`,
            now
          );

        this.db
          .prepare(
            `INSERT INTO withdrawal_requests (
              id, user_id, provider, amount_minor, currency, destination_account, account_holder_name,
              status, hold_transaction_id, status_history_json, idempotency_key, created_at, updated_at
            ) VALUES (?, ?, ?, ?, 'ETB', ?, ?, 'PENDING', ?, ?, ?, ?, ?)`
          )
          .run(
            wdId,
            user.id,
            provider,
            amountMinor,
            destCheck.normalized,
            cleanHolder,
            holdLedId,
            JSON.stringify(history),
            params.idempotencyKey,
            now,
            now
          );

        this.db
          .prepare(
            `UPDATE users
             SET balance_minor = ?, balance = ?, reserved_balance_minor = ?,
                 phone_number = COALESCE(phone_number, ?), updated_at = ?
             WHERE id = ?`
          )
          .run(
            newAvail,
            minorToEtb(newAvail),
            newRes,
            provider === 'TELEBIRR' ? destCheck.normalized : null,
            now,
            user.id
          );

        const row = this.db.prepare('SELECT * FROM withdrawal_requests WHERE id = ?').get(wdId);
        return {
          alreadyApplied: false,
          withdrawal: this.mapWithdrawalRow(row),
          availableBalance: minorToEtb(newAvail),
          reservedBalance: minorToEtb(newRes),
        };
      })
      .immediate();

    if (!txResult.alreadyApplied) {
      recordPaymentAuditEvent({
        actorId: params.userId,
        actorRole: 'player',
        eventType: 'WITHDRAWAL_REQUESTED',
        details: `Withdrawal requested: ${amountEtb.toFixed(2)} ETB via ${provider} to ${destCheck.normalized} (reserved).`,
        metadata: {
          userId: params.userId,
          withdrawalId: txResult.withdrawal.id,
          amountETB: amountEtb,
          previousBalance: roundMoney(txResult.availableBalance + amountEtb),
          newBalance: txResult.availableBalance,
          previousReserved: roundMoney(txResult.reservedBalance - amountEtb),
          newReserved: txResult.reservedBalance,
          referenceId: txResult.withdrawal.id,
          provider,
          destination: destCheck.normalized,
          reason: params.description?.trim() || `Withdrawal requested via ${provider}`,
        },
        severity: 'info',
      });

      const wd = txResult.withdrawal;
      safeEmitFinancialNotification({
        audience: 'player',
        recipientUserId: params.userId,
        category: 'WITHDRAWAL',
        eventType: 'WITHDRAWAL_SUBMITTED',
        severity: 'info',
        title: 'Withdrawal Request Submitted',
        message: `Your withdrawal request of ${amountEtb.toFixed(2)} ETB via ${provider} to ${destCheck.normalized} has been submitted and reserved from your available balance.`,
        amountETB: amountEtb,
        relatedEntityType: 'withdrawal',
        relatedEntityId: wd.id,
        referenceId: wd.id,
        metadata: {
          provider,
          destinationAccount: destCheck.normalized,
          availableBalanceETB: txResult.availableBalance,
          reservedBalanceETB: txResult.reservedBalance,
        },
        dedupeKey: `player:wd_submitted:${wd.id}`,
      });

      safeEmitFinancialNotification({
        audience: 'admin',
        category: 'WITHDRAWAL',
        eventType: 'ADMIN_NEW_WITHDRAWAL_REQUEST',
        severity: 'info',
        title: `New ${provider} withdrawal request`,
        message: `Player ${params.userId} requested a ${amountEtb.toFixed(2)} ETB withdrawal via ${provider} to ${destCheck.normalized}.`,
        amountETB: amountEtb,
        relatedEntityType: 'withdrawal',
        relatedEntityId: wd.id,
        referenceId: wd.id,
        metadata: {
          playerId: params.userId,
          provider,
          destinationAccount: destCheck.normalized,
        },
        dedupeKey: `admin:wd_new:${wd.id}`,
      });

      this.evaluateWithdrawalRiskSignals({
        userId: params.userId,
        withdrawalId: wd.id,
        provider,
        amountEtb,
      });
    }

    return txResult;
  }

  private evaluateWithdrawalRiskSignals(params: {
    userId: string;
    withdrawalId: string;
    provider: 'TELEBIRR' | 'CBE';
    amountEtb: number;
  }): void {
    const now = Date.now();
    const paySettings = this.getPaymentSettings();
    const thresholdEtb = Number(paySettings.unusualAmountThresholdETB ?? 5000);

    // 1. High-value withdrawal check
    if (thresholdEtb > 0 && params.amountEtb >= thresholdEtb) {
      this.recordFraudAlert({
        playerId: params.userId,
        provider: params.provider,
        transactionReference: params.withdrawalId,
        alertType: 'UNUSUAL_PATTERN',
        severity: 'medium',
        riskScore: 60,
        reason: `High-value withdrawal requested (${params.amountEtb.toFixed(2)} ETB >= ${thresholdEtb.toFixed(2)} ETB threshold via ${params.provider}).`,
        metadata: {
          withdrawalId: params.withdrawalId,
          amountETB: params.amountEtb,
          thresholdETB: thresholdEtb,
          provider: params.provider,
        },
      });
    }

    // 2. Withdrawal frequency burst (3+ requests in 15m or 5+ in 1h)
    const burst15mRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM withdrawal_requests WHERE user_id = ? AND created_at >= ?')
      .get(params.userId, now - 15 * 60_000) as { cnt: number };
    const burst15m = Number(burst15mRow?.cnt ?? 0);
    if (burst15m >= 3) {
      this.recordFraudAlert({
        playerId: params.userId,
        provider: params.provider,
        transactionReference: params.withdrawalId,
        alertType: 'HIGH_FREQUENCY',
        severity: burst15m >= 5 ? 'high' : 'medium',
        riskScore: burst15m >= 5 ? 78 : 62,
        reason: `Unusual withdrawal frequency detected (${burst15m} withdrawal requests within 15 minutes).`,
        metadata: {
          withdrawalId: params.withdrawalId,
          requests15m: burst15m,
          amountETB: params.amountEtb,
        },
      });
    }

    // 3. Rapid deposit-then-withdrawal pattern without gameplay
    const recentDeposit = this.db
      .prepare(
        `SELECT MAX(created_at) AS last_dep_at, COALESCE(SUM(amount_minor), 0) AS total_minor
         FROM wallet_ledger
         WHERE user_id = ?
           AND entry_type IN ('DEPOSIT', 'telebirr_deposit')
           AND status = 'COMPLETED'
           AND created_at >= ?`
      )
      .get(params.userId, now - 30 * 60_000) as { last_dep_at?: number | null; total_minor: number };
    if (recentDeposit?.last_dep_at) {
      const gameplayRow = this.db
        .prepare(
          `SELECT COUNT(*) AS cnt
           FROM wallet_ledger
           WHERE user_id = ?
             AND entry_type IN ('ENTRY_FEE', 'entry_fee')
             AND status = 'COMPLETED'
             AND created_at >= ?`
        )
        .get(params.userId, Number(recentDeposit.last_dep_at)) as { cnt: number };
      if (Number(gameplayRow?.cnt ?? 0) === 0) {
        const depositTotalEtb = minorToEtb(recentDeposit.total_minor);
        const minsSinceDep = Math.max(0, Math.round((now - Number(recentDeposit.last_dep_at)) / 60_000));
        this.recordFraudAlert({
          playerId: params.userId,
          provider: params.provider,
          transactionReference: params.withdrawalId,
          alertType: 'SUSPICIOUS_WITHDRAWAL_PATTERN',
          severity: 'high',
          riskScore: 78,
          reason: `Rapid deposit-to-withdrawal pattern without gameplay: deposited ${depositTotalEtb.toFixed(2)} ETB (~${minsSinceDep}m ago) and requested ${params.amountEtb.toFixed(2)} ETB withdrawal with 0 game entries.`,
          metadata: {
            withdrawalId: params.withdrawalId,
            recentDepositETB: depositTotalEtb,
            withdrawalAmountETB: params.amountEtb,
            minutesSinceDeposit: minsSinceDep,
            gameplayEntriesSinceDeposit: 0,
          },
        });
      }
    }
  }

  /**
   * Transition withdrawal status atomically (review, approve, processing, complete/PAID, reject, fail, cancel).
   */
  transitionWithdrawal(params: {
    withdrawalId: string;
    action: 'review' | 'approve' | 'processing' | 'complete' | 'reject' | 'fail' | 'cancel';
    actor: WalletActor;
    outgoingPaymentRef?: string;
    reason?: string;
    note?: string;
    idempotencyKey?: string;
  }) {
    const cleanRef = params.outgoingPaymentRef?.trim().toUpperCase() || '';
    const cleanReason = (params.reason || params.note || '').trim();
    const cleanIdemKey = params.idempotencyKey?.trim() || '';

    if (params.action === 'complete' && cleanRef.length < 5) {
      throw new AdminWalletError(
        'A unique payment reference (at least 5 characters) is strictly required before marking Paid.',
        400,
        'PAYMENT_REF_REQUIRED'
      );
    }
    if ((params.action === 'reject' || params.action === 'fail') && cleanReason.length < 3) {
      throw new AdminWalletError(
        'A mandatory reason (at least 3 characters) is required.',
        400,
        'REASON_REQUIRED'
      );
    }

    const txResult = this.db
      .transaction(() => {
        if (cleanIdemKey) {
          const existingAction = this.db
            .prepare('SELECT * FROM admin_action_idempotency WHERE idempotency_key = ?')
            .get(cleanIdemKey) as
            | {
                idempotency_key: string;
                action: string;
                target_id: string;
                actor_id: string;
                response_json: string;
              }
            | undefined;
          if (existingAction) {
            if (
              existingAction.action !== params.action ||
              existingAction.target_id !== params.withdrawalId ||
              existingAction.actor_id !== params.actor.id
            ) {
              throw new AdminWalletError(
                'Idempotency key has already been used for a different withdrawal action.',
                409,
                'DUPLICATE_IDEMPOTENCY_CONFLICT'
              );
            }
            const parsed = JSON.parse(existingAction.response_json);
            return { ...parsed, alreadyApplied: true };
          }
        }

        const wd = this.db
          .prepare('SELECT * FROM withdrawal_requests WHERE id = ?')
          .get(params.withdrawalId) as any;

        if (!wd) {
          throw new AdminWalletError(`Withdrawal '${params.withdrawalId}' not found.`, 404, 'WITHDRAWAL_NOT_FOUND');
        }

        const currentStatus = wd.status as WithdrawalRequestStatus;
        if (['PAID', 'REJECTED', 'FAILED', 'CANCELLED'].includes(currentStatus)) {
          throw new AdminWalletError(
            `Withdrawal '${wd.id}' is already finalized with status '${currentStatus}'. Duplicate payout or mutation blocked.`,
            409,
            'ALREADY_FINALIZED'
          );
        }

        if (params.action === 'cancel' && params.actor.role === 'player' && wd.user_id !== params.actor.id) {
          throw new AdminWalletError('You can only cancel your own withdrawal requests.', 403, 'FORBIDDEN');
        }

        const allowedTransitions: Record<typeof params.action, WithdrawalRequestStatus[]> = {
          review: ['PENDING'],
          approve: ['PENDING', 'UNDER_REVIEW'],
          processing: ['APPROVED'],
          complete: ['APPROVED', 'PROCESSING_PAYMENT'],
          reject: ['PENDING', 'UNDER_REVIEW', 'APPROVED'],
          fail: ['APPROVED', 'PROCESSING_PAYMENT'],
          cancel: ['PENDING'],
        };

        if (!allowedTransitions[params.action].includes(currentStatus)) {
          throw new AdminWalletError(
            `Cannot perform '${params.action}' on withdrawal in '${currentStatus}' state.`,
            409,
            'INVALID_TRANSITION'
          );
        }

        const user = this.db.prepare('SELECT * FROM users WHERE id = ?').get(wd.user_id) as DbUserRow | undefined;
        if (!user) {
          throw new AdminWalletError('Player account not found.', 404, 'USER_NOT_FOUND');
        }

        const now = Date.now();
        const history = parseJsonSafe<WithdrawalStatusHistoryEntry[]>(wd.status_history_json, []);
        const amountMinor = Number(wd.amount_minor);
        const availMinor = Number(user.balance_minor);
        const resMinor = Number(user.reserved_balance_minor ?? 0);

        const persistIdempotency = (payload: any) => {
          if (!cleanIdemKey) return;
          this.db
            .prepare(
              `INSERT OR IGNORE INTO admin_action_idempotency (
                idempotency_key, action, target_id, actor_id, response_json, created_at
              ) VALUES (?, ?, ?, ?, ?, ?)`
            )
            .run(cleanIdemKey, params.action, params.withdrawalId, params.actor.id, JSON.stringify(payload), now);
        };

        if (params.action === 'review' || params.action === 'approve' || params.action === 'processing') {
          const nextStatus: WithdrawalRequestStatus =
            params.action === 'review'
              ? 'UNDER_REVIEW'
              : params.action === 'approve'
              ? 'APPROVED'
              : 'PROCESSING_PAYMENT';

          history.push({
            fromStatus: currentStatus,
            toStatus: nextStatus,
            actorId: params.actor.id,
            actorRole: params.actor.role === 'admin' ? 'admin' : 'system',
            note: cleanReason || `Admin marked ${nextStatus}`,
            timestamp: now,
          });

          if (params.action === 'review') {
            this.db
              .prepare(
                `UPDATE withdrawal_requests
                 SET status = 'UNDER_REVIEW', reviewed_by = ?, reviewed_at = ?, review_note = COALESCE(?, review_note),
                     status_history_json = ?, updated_at = ?
                 WHERE id = ?`
              )
              .run(params.actor.id, now, cleanReason || null, JSON.stringify(history), now, wd.id);
          } else if (params.action === 'approve') {
            this.db
              .prepare(
                `UPDATE withdrawal_requests
                 SET status = 'APPROVED', approved_by = ?, approved_at = ?, review_note = COALESCE(?, review_note),
                     status_history_json = ?, updated_at = ?
                 WHERE id = ?`
              )
              .run(params.actor.id, now, cleanReason || null, JSON.stringify(history), now, wd.id);
          } else {
            this.db
              .prepare(
                `UPDATE withdrawal_requests
                 SET status = 'PROCESSING_PAYMENT', processing_by = ?, processing_at = ?,
                     status_history_json = ?, updated_at = ?
                 WHERE id = ?`
              )
              .run(params.actor.id, now, JSON.stringify(history), now, wd.id);
          }

          const updated = this.db.prepare('SELECT * FROM withdrawal_requests WHERE id = ?').get(wd.id);
          const outPayload = {
            alreadyApplied: false,
            withdrawal: this.mapWithdrawalRow(updated),
            previousAvailableBalance: minorToEtb(availMinor),
            availableBalance: minorToEtb(availMinor),
            previousReservedBalance: minorToEtb(resMinor),
            reservedBalance: minorToEtb(resMinor),
          };
          persistIdempotency(outPayload);
          return outPayload;
        }

        if (params.action === 'complete') {
          const dupOutRef = this.db
            .prepare(
              'SELECT id FROM withdrawal_requests WHERE UPPER(TRIM(outgoing_payment_ref)) = ? AND id != ?'
            )
            .get(cleanRef, wd.id);
          const dupLedExt = this.db
            .prepare('SELECT id FROM wallet_ledger WHERE UPPER(TRIM(external_reference)) = ?')
            .get(cleanRef);
          if (dupOutRef || dupLedExt) {
            throw new AdminWalletError(
              `Payment reference '${cleanRef}' has already been used for another transaction.`,
              409,
              'DUPLICATE_PAYMENT_REF'
            );
          }

          if (resMinor < amountMinor) {
            throw new AdminWalletError(
              `Insufficient reserved balance (${minorToEtb(resMinor).toFixed(2)} ETB) to settle ${minorToEtb(amountMinor).toFixed(2)} ETB withdrawal.`,
              409
            );
          }

          const newRes = resMinor - amountMinor;
          const settlementLedId = `led-${crypto.randomUUID()}`;
          history.push({
            fromStatus: currentStatus,
            toStatus: 'PAID',
            actorId: params.actor.id,
            actorRole: 'admin',
            note: `Paid via ${wd.provider} (Ref: ${cleanRef})${cleanReason ? ` · ${cleanReason}` : ''}`,
            timestamp: now,
          });

          // Mark hold ledger completed & append settlement record showing reserved balance release upon payout
          this.db
            .prepare("UPDATE wallet_ledger SET status = 'COMPLETED' WHERE id = ?")
            .run(wd.hold_transaction_id);

          this.db
            .prepare(
              `INSERT INTO wallet_ledger (
                id, user_id, entry_type, direction, amount_minor, currency,
                balance_before_minor, balance_after_minor, previous_reserved_minor, new_reserved_minor,
                reference_type, reference_id, external_reference, status, idempotency_key,
                actor_id, description, created_at
              ) VALUES (?, ?, 'WITHDRAWAL', 'debit', ?, 'ETB', ?, ?, ?, ?, 'withdrawal_payout', ?, ?, 'COMPLETED', ?, ?, ?, ?)`
            )
            .run(
              settlementLedId,
              user.id,
              amountMinor,
              availMinor,
              availMinor,
              resMinor,
              newRes,
              wd.id,
              cleanRef,
              `wd_settle:${wd.id}`,
              params.actor.id,
              `Withdrawal paid via ${wd.provider} to ${wd.destination_account} (Ref: ${cleanRef})`,
              now
            );

          this.db
            .prepare('UPDATE users SET reserved_balance_minor = ?, updated_at = ? WHERE id = ?')
            .run(newRes, now, user.id);

          this.db
            .prepare(
              `UPDATE withdrawal_requests
               SET status = 'PAID', settlement_transaction_id = ?, outgoing_payment_ref = ?,
                   paid_by = ?, paid_at = ?, review_note = COALESCE(?, review_note),
                   status_history_json = ?, updated_at = ?
               WHERE id = ?`
            )
            .run(
              settlementLedId,
              cleanRef,
              params.actor.id,
              now,
              cleanReason || null,
              JSON.stringify(history),
              now,
              wd.id
            );

          const updated = this.db.prepare('SELECT * FROM withdrawal_requests WHERE id = ?').get(wd.id);
          const outPayload = {
            alreadyApplied: false,
            withdrawal: this.mapWithdrawalRow(updated),
            previousAvailableBalance: minorToEtb(availMinor),
            availableBalance: minorToEtb(availMinor),
            previousReservedBalance: minorToEtb(resMinor),
            reservedBalance: minorToEtb(newRes),
          };
          persistIdempotency(outPayload);
          return outPayload;
        }

        // reject | fail | cancel -> Release reserved balance back to available balance
        if (resMinor < amountMinor) {
          throw new AdminWalletError(
            `Cannot release reserved funds: reserved balance (${minorToEtb(resMinor).toFixed(2)} ETB) is less than ${minorToEtb(amountMinor).toFixed(2)} ETB.`,
            409
          );
        }

        const nextStatus: WithdrawalRequestStatus =
          params.action === 'reject'
            ? 'REJECTED'
            : params.action === 'fail'
            ? 'FAILED'
            : 'CANCELLED';

        const newAvail = availMinor + amountMinor;
        const newRes = resMinor - amountMinor;
        const releaseLedId = `led-${crypto.randomUUID()}`;
        const releaseDesc =
          nextStatus === 'CANCELLED'
            ? `Withdrawal cancelled — released ${minorToEtb(amountMinor).toFixed(2)} ETB back to available balance`
            : `Withdrawal ${nextStatus.toLowerCase()} (${cleanReason}) — released ${minorToEtb(amountMinor).toFixed(2)} ETB back to available balance`;

        history.push({
          fromStatus: currentStatus,
          toStatus: nextStatus,
          actorId: params.actor.id,
          actorRole: params.actor.role === 'admin' ? 'admin' : 'player',
          note: cleanReason || releaseDesc,
          timestamp: now,
        });

        this.db
          .prepare("UPDATE wallet_ledger SET status = 'REVERSED' WHERE id = ?")
          .run(wd.hold_transaction_id);

        this.db
          .prepare(
            `INSERT INTO wallet_ledger (
              id, user_id, entry_type, direction, amount_minor, currency,
              balance_before_minor, balance_after_minor, previous_reserved_minor, new_reserved_minor,
              reference_type, reference_id, external_reference, status, idempotency_key,
              actor_id, description, created_at
            ) VALUES (?, ?, 'WITHDRAWAL_RELEASE', 'credit', ?, 'ETB', ?, ?, ?, ?, 'withdrawal_release', ?, NULL, 'COMPLETED', ?, ?, ?, ?)`
          )
          .run(
            releaseLedId,
            user.id,
            amountMinor,
            availMinor,
            newAvail,
            resMinor,
            newRes,
            wd.id,
            `wd_release:${wd.id}`,
            params.actor.id,
            releaseDesc,
            now
          );

        this.db
          .prepare(
            'UPDATE users SET balance_minor = ?, balance = ?, reserved_balance_minor = ?, updated_at = ? WHERE id = ?'
          )
          .run(newAvail, minorToEtb(newAvail), newRes, now, user.id);

        if (nextStatus === 'REJECTED') {
          this.db
            .prepare(
              `UPDATE withdrawal_requests
               SET status = 'REJECTED', rejected_by = ?, rejected_at = ?, rejection_reason = ?,
                   settlement_transaction_id = ?, status_history_json = ?, updated_at = ?
               WHERE id = ?`
            )
            .run(params.actor.id, now, cleanReason, releaseLedId, JSON.stringify(history), now, wd.id);
        } else if (nextStatus === 'FAILED') {
          this.db
            .prepare(
              `UPDATE withdrawal_requests
               SET status = 'FAILED', failed_by = ?, failed_at = ?, failure_reason = ?,
                   settlement_transaction_id = ?, status_history_json = ?, updated_at = ?
               WHERE id = ?`
            )
            .run(params.actor.id, now, cleanReason, releaseLedId, JSON.stringify(history), now, wd.id);
        } else {
          this.db
            .prepare(
              `UPDATE withdrawal_requests
               SET status = 'CANCELLED', review_note = ?, settlement_transaction_id = ?,
                   status_history_json = ?, updated_at = ?
               WHERE id = ?`
            )
            .run(cleanReason || 'Cancelled', releaseLedId, JSON.stringify(history), now, wd.id);
        }

        const updated = this.db.prepare('SELECT * FROM withdrawal_requests WHERE id = ?').get(wd.id);
        const outPayload = {
          alreadyApplied: false,
          withdrawal: this.mapWithdrawalRow(updated),
          previousAvailableBalance: minorToEtb(availMinor),
          availableBalance: minorToEtb(newAvail),
          previousReservedBalance: minorToEtb(resMinor),
          reservedBalance: minorToEtb(newRes),
        };
        persistIdempotency(outPayload);
        return outPayload;
      })
      .immediate();

    if (!txResult.alreadyApplied) {
      recordPaymentAuditEvent({
        actorId: params.actor.id,
        actorName: params.actor.displayName,
        actorRole: params.actor.role === 'admin' ? 'admin' : 'player',
        eventType: `WITHDRAWAL_${params.action.toUpperCase()}`,
        details: `Withdrawal ${params.withdrawalId} transitioned via '${params.action}' to ${txResult.withdrawal.status}${cleanRef ? ` (Payment Ref: ${cleanRef})` : ''}${cleanReason ? ` — ${cleanReason}` : ''}.`,
        metadata: {
          userId: txResult.withdrawal.userId,
          withdrawalId: params.withdrawalId,
          amountETB: txResult.withdrawal.amount,
          previousBalance: txResult.previousAvailableBalance ?? txResult.availableBalance,
          newBalance: txResult.availableBalance,
          previousReserved: txResult.previousReservedBalance ?? txResult.reservedBalance,
          newReserved: txResult.reservedBalance,
          referenceId: cleanRef || params.withdrawalId,
          reason: cleanReason || `Transitioned to ${txResult.withdrawal.status}`,
          status: txResult.withdrawal.status,
          outgoingPaymentRef: cleanRef || null,
        },
        severity: params.action === 'reject' || params.action === 'fail' ? 'warning' : 'info',
      });

      const wd = txResult.withdrawal;
      const amtEtb = wd.amount;
      if (params.action === 'approve') {
        safeEmitFinancialNotification({
          audience: 'player',
          recipientUserId: wd.userId,
          category: 'WITHDRAWAL',
          eventType: 'WITHDRAWAL_APPROVED',
          severity: 'info',
          title: 'Withdrawal Approved',
          message: `Your withdrawal of ${amtEtb.toFixed(2)} ETB via ${wd.provider} to ${wd.destinationAccount || wd.destination} has been approved and is queued for payout.`,
          amountETB: amtEtb,
          relatedEntityType: 'withdrawal',
          relatedEntityId: wd.id,
          referenceId: wd.id,
          dedupeKey: `player:wd_approved:${wd.id}`,
        });
      } else if (params.action === 'processing') {
        safeEmitFinancialNotification({
          audience: 'player',
          recipientUserId: wd.userId,
          category: 'WITHDRAWAL',
          eventType: 'WITHDRAWAL_PROCESSING',
          severity: 'info',
          title: 'Withdrawal Payment Processing',
          message: `Your ${wd.provider} withdrawal of ${amtEtb.toFixed(2)} ETB is now being processed for payout.`,
          amountETB: amtEtb,
          relatedEntityType: 'withdrawal',
          relatedEntityId: wd.id,
          referenceId: wd.id,
          dedupeKey: `player:wd_processing:${wd.id}`,
        });
      } else if (params.action === 'complete') {
        safeEmitFinancialNotification({
          audience: 'player',
          recipientUserId: wd.userId,
          category: 'WITHDRAWAL',
          eventType: 'WITHDRAWAL_PAID',
          severity: 'success',
          title: 'Withdrawal Marked as Paid',
          message: `Your ${wd.provider} withdrawal of ${amtEtb.toFixed(2)} ETB to ${wd.destinationAccount || wd.destination} has been paid. Payment Reference: ${cleanRef}.`,
          amountETB: amtEtb,
          relatedEntityType: 'withdrawal',
          relatedEntityId: wd.id,
          referenceId: cleanRef || wd.id,
          metadata: { outgoingPaymentRef: cleanRef, provider: wd.provider },
          dedupeKey: `player:wd_paid:${wd.id}`,
        });
      } else if (params.action === 'reject') {
        safeEmitFinancialNotification({
          audience: 'player',
          recipientUserId: wd.userId,
          category: 'WITHDRAWAL',
          eventType: 'WITHDRAWAL_REJECTED',
          severity: 'warning',
          title: 'Withdrawal Rejected',
          message: `Your withdrawal of ${amtEtb.toFixed(2)} ETB via ${wd.provider} was rejected. Reason: ${cleanReason}. The reserved funds have been returned to your available balance (${txResult.availableBalance.toFixed(2)} ETB).`,
          amountETB: amtEtb,
          relatedEntityType: 'withdrawal',
          relatedEntityId: wd.id,
          referenceId: wd.id,
          metadata: { reason: cleanReason, availableBalanceETB: txResult.availableBalance },
          dedupeKey: `player:wd_rejected:${wd.id}`,
        });
      } else if (params.action === 'fail') {
        safeEmitFinancialNotification({
          audience: 'player',
          recipientUserId: wd.userId,
          category: 'WITHDRAWAL',
          eventType: 'WITHDRAWAL_FAILED',
          severity: 'warning',
          title: 'Withdrawal Payout Failed',
          message: `Your ${wd.provider} withdrawal payout of ${amtEtb.toFixed(2)} ETB failed (${cleanReason}). The reserved amount has been released back to your available balance (${txResult.availableBalance.toFixed(2)} ETB).`,
          amountETB: amtEtb,
          relatedEntityType: 'withdrawal',
          relatedEntityId: wd.id,
          referenceId: wd.id,
          metadata: { reason: cleanReason, availableBalanceETB: txResult.availableBalance },
          dedupeKey: `player:wd_failed:${wd.id}`,
        });
        safeEmitFinancialNotification({
          audience: 'admin',
          category: 'WITHDRAWAL',
          eventType: 'ADMIN_WITHDRAWAL_PAYMENT_FAILED',
          severity: 'critical',
          title: `Withdrawal payout failed (${wd.provider})`,
          message: `Withdrawal ${wd.id} (${amtEtb.toFixed(2)} ETB) for player ${wd.userId} failed during payment processing: ${cleanReason}`,
          amountETB: amtEtb,
          relatedEntityType: 'withdrawal',
          relatedEntityId: wd.id,
          referenceId: wd.id,
          metadata: { playerId: wd.userId, reason: cleanReason },
          dedupeKey: `admin:wd_failed:${wd.id}`,
        });
      } else if (params.action === 'cancel') {
        safeEmitFinancialNotification({
          audience: 'player',
          recipientUserId: wd.userId,
          category: 'WITHDRAWAL',
          eventType: 'WITHDRAWAL_CANCELLED',
          severity: 'info',
          title: 'Withdrawal Cancelled',
          message: `Your withdrawal request of ${amtEtb.toFixed(2)} ETB was cancelled and returned to your available balance (${txResult.availableBalance.toFixed(2)} ETB).`,
          amountETB: amtEtb,
          relatedEntityType: 'withdrawal',
          relatedEntityId: wd.id,
          referenceId: wd.id,
          dedupeKey: `player:wd_cancelled:${wd.id}`,
        });
      }
    }

    return txResult;
  }

  private mapWithdrawalRow(r: any): WithdrawalRequest {
    return {
      id: r.id,
      walletId: `wal-${r.user_id}`,
      userId: r.user_id,
      provider: (r.provider === 'CBE' ? 'CBE' : 'TELEBIRR') as 'TELEBIRR' | 'CBE',
      amount: minorToEtb(r.amount_minor),
      currency: 'ETB',
      telebirrPhone: r.destination_account,
      destinationAccount: r.destination_account,
      accountHolderName: r.account_holder_name,
      destination: r.destination_account,
      status: r.status as WithdrawalRequestStatus,
      holdTransactionId: r.hold_transaction_id,
      settlementTransactionId: r.settlement_transaction_id || undefined,
      outgoingTelebirrRef: r.outgoing_payment_ref || undefined,
      outgoingPaymentRef: r.outgoing_payment_ref || undefined,
      reviewedBy: r.reviewed_by || undefined,
      reviewedAt: r.reviewed_at ? Number(r.reviewed_at) : undefined,
      reviewNote: r.review_note || undefined,
      approvedBy: r.approved_by || undefined,
      approvedAt: r.approved_at ? Number(r.approved_at) : undefined,
      processingBy: r.processing_by || undefined,
      processingAt: r.processing_at ? Number(r.processing_at) : undefined,
      paidBy: r.paid_by || undefined,
      paidAt: r.paid_at ? Number(r.paid_at) : undefined,
      rejectedBy: r.rejected_by || undefined,
      rejectedAt: r.rejected_at ? Number(r.rejected_at) : undefined,
      rejectionReason: r.rejection_reason || undefined,
      failedBy: r.failed_by || undefined,
      failedAt: r.failed_at ? Number(r.failed_at) : undefined,
      failureReason: r.failure_reason || undefined,
      statusHistory: parseJsonSafe<WithdrawalStatusHistoryEntry[]>(r.status_history_json, []),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  }

  getPlayerWalletSummary(userId: string) {
    const user = this.db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as DbUserRow | undefined;
    if (!user) {
      throw new AdminWalletError(`Player '${userId}' not found.`, 404);
    }
    const statsRow = this.db
      .prepare(
        `SELECT
           COALESCE((SELECT SUM(amount_minor) FROM wallet_ledger WHERE user_id = ? AND entry_type IN ('DEPOSIT', 'telebirr_deposit') AND status = 'COMPLETED'), 0) AS deposited_minor,
           COALESCE((SELECT SUM(amount_minor) FROM withdrawal_requests WHERE user_id = ? AND status = 'PAID'), 0) AS withdrawn_minor,
           COALESCE((SELECT SUM(amount_minor) FROM wallet_ledger WHERE user_id = ? AND entry_type IN ('BINGO_PRIZE', 'prize_payout') AND status = 'COMPLETED'), 0) AS prizes_minor,
           COALESCE((SELECT COUNT(*) FROM withdrawal_requests WHERE user_id = ? AND status IN ('PENDING', 'UNDER_REVIEW', 'APPROVED', 'PROCESSING_PAYMENT')), 0) AS pending_wd_cnt,
           COALESCE((SELECT COUNT(*) FROM wallet_ledger WHERE user_id = ?), 0) AS tx_cnt`
      )
      .get(userId, userId, userId, userId, userId) as any;

    const avail = minorToEtb(user.balance_minor ?? 0);
    const res = minorToEtb(user.reserved_balance_minor ?? 0);
    return {
      wallet: {
        id: `wal-${user.id}`,
        userId: user.id,
        availableBalance: avail,
        reservedBalance: res,
        currency: 'ETB' as const,
        createdAt: Number(user.created_at),
        updatedAt: Number(user.updated_at),
      },
      summary: {
        walletId: `wal-${user.id}`,
        userId: user.id,
        currency: 'ETB' as const,
        availableBalance: avail,
        reservedBalance: res,
        totalDeposited: minorToEtb(statsRow?.deposited_minor ?? 0),
        totalWithdrawn: minorToEtb(statsRow?.withdrawn_minor ?? 0),
        totalBingoPrizes: minorToEtb(statsRow?.prizes_minor ?? 0),
        pendingWithdrawalsCount: Number(statsRow?.pending_wd_cnt ?? 0),
        transactionCount: Number(statsRow?.tx_cnt ?? 0),
      },
    };
  }

  listPlayerWithdrawals(userId: string) {
    const rows = this.db
      .prepare('SELECT * FROM withdrawal_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 100')
      .all(userId) as any[];
    return rows.map((r) => this.mapWithdrawalRow(r));
  }

  listAdminWithdrawals(filters?: { status?: string; search?: string; provider?: string }) {
    const where: string[] = [];
    const params: unknown[] = [];

    if (filters?.status && filters.status !== 'ALL') {
      where.push('w.status = ?');
      params.push(filters.status);
    }
    if (filters?.provider && filters.provider !== 'ALL') {
      where.push('w.provider = ?');
      params.push(filters.provider);
    }
    if (filters?.search && filters.search.trim()) {
      const q = `%${filters.search.trim()}%`;
      where.push(
        '(w.id LIKE ? OR w.user_id LIKE ? OR w.destination_account LIKE ? OR w.account_holder_name LIKE ? OR COALESCE(w.outgoing_payment_ref, \'\') LIKE ? OR u.username LIKE ? OR u.display_name LIKE ?)'
      );
      params.push(q, q, q, q, q, q, q);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = this.db
      .prepare(
        `SELECT w.*, u.username, u.display_name AS user_display_name, u.email,
                u.balance_minor AS current_avail_minor, u.reserved_balance_minor AS current_res_minor
         FROM withdrawal_requests w
         LEFT JOIN users u ON u.id = w.user_id
         ${whereSql}
         ORDER BY w.created_at DESC
         LIMIT 500`
      )
      .all(...params) as any[];

    return rows.map((r) => ({
      ...this.mapWithdrawalRow(r),
      userDisplayName: r.user_display_name || r.user_id,
      username: r.username || r.user_id,
      email: r.email || undefined,
      currentAvailableBalance: minorToEtb(r.current_avail_minor ?? 0),
      currentReservedBalance: minorToEtb(r.current_res_minor ?? 0),
    }));
  }

  private mapLedgerRow(r: any): WalletLedgerEntry & {
    userDisplayName: string;
    username: string;
    direction: 'credit' | 'debit';
    actorName?: string;
    actorRole?: string;
  } {
    return {
      id: r.id,
      walletId: `wal-${r.user_id}`,
      userId: r.user_id,
      userDisplayName: r.user_display_name || r.display_name || r.user_id,
      username: r.username || r.user_id,
      type: normalizeLedgerEntryType(r.entry_type),
      direction: (r.direction === 'debit' ? 'debit' : 'credit') as 'credit' | 'debit',
      amount: minorToEtb(r.amount_minor),
      currency: 'ETB',
      previousBalance: minorToEtb(r.balance_before_minor),
      newBalance: minorToEtb(r.balance_after_minor),
      previousReservedBalance: minorToEtb(r.previous_reserved_minor ?? 0),
      newReservedBalance: minorToEtb(r.new_reserved_minor ?? 0),
      referenceType: r.reference_type,
      referenceId: r.reference_id,
      externalReference: r.external_reference || undefined,
      description: r.description || '',
      status: (r.status || 'COMPLETED') as WalletTransactionStatus,
      actorId: r.actor_id || undefined,
      actorName: r.actor_name || (r.actor_id === 'system' || !r.actor_id ? 'System' : r.actor_id),
      actorRole: r.actor_role || undefined,
      metadata: parseJsonSafe(r.metadata_json, undefined),
      createdAt: Number(r.created_at),
    };
  }

  queryAdminLedger(filters?: {
    type?: string;
    status?: string;
    direction?: string;
    userId?: string;
    search?: string;
    from?: number;
    to?: number;
    page?: number;
    pageSize?: number;
    limit?: number;
  }) {
    const where: string[] = [];
    const params: unknown[] = [];

    if (filters?.userId && filters.userId !== 'ALL') {
      where.push('wl.user_id = ?');
      params.push(filters.userId);
    }
    if (filters?.direction && filters.direction !== 'ALL') {
      where.push('wl.direction = ?');
      params.push(filters.direction);
    }
    if (filters?.status && filters.status !== 'ALL') {
      where.push('wl.status = ?');
      params.push(filters.status);
    }
    if (filters?.type && filters.type !== 'ALL') {
      const t = filters.type;
      if (t === 'DEPOSIT') {
        where.push("wl.entry_type IN ('DEPOSIT', 'telebirr_deposit')");
      } else if (t === 'BINGO_PRIZE') {
        where.push("wl.entry_type IN ('BINGO_PRIZE', 'prize_payout')");
      } else if (t === 'ADMIN_ADJUSTMENT') {
        where.push("wl.entry_type IN ('ADMIN_ADJUSTMENT', 'admin_credit', 'admin_debit')");
      } else if (t === 'OPENING_BALANCE') {
        where.push("wl.entry_type IN ('OPENING_BALANCE', 'opening_balance')");
      } else if (t === 'ENTRY_FEE') {
        where.push("wl.entry_type IN ('ENTRY_FEE', 'entry_fee')");
      } else {
        where.push('wl.entry_type = ?');
        params.push(t);
      }
    }
    if (filters?.from && Number.isFinite(filters.from)) {
      where.push('wl.created_at >= ?');
      params.push(filters.from);
    }
    if (filters?.to && Number.isFinite(filters.to)) {
      where.push('wl.created_at <= ?');
      params.push(filters.to);
    }
    if (filters?.search && filters.search.trim()) {
      const q = `%${filters.search.trim()}%`;
      where.push(
        '(wl.id LIKE ? OR wl.user_id LIKE ? OR wl.reference_id LIKE ? OR COALESCE(wl.external_reference, \'\') LIKE ? OR COALESCE(wl.description, \'\') LIKE ? OR COALESCE(u.username, \'\') LIKE ? OR COALESCE(u.display_name, \'\') LIKE ?)'
      );
      params.push(q, q, q, q, q, q, q);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const totalRow = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM wallet_ledger wl
         LEFT JOIN users u ON u.id = wl.user_id
         ${whereSql}`
      )
      .get(...params) as { cnt: number };

    const total = Number(totalRow?.cnt ?? 0);
    const pageSize = Math.min(500, Math.max(1, Number(filters?.pageSize || filters?.limit || 50)));
    const page = Math.max(1, Number(filters?.page || 1));
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const offset = (page - 1) * pageSize;

    const rows = this.db
      .prepare(
        `SELECT wl.*, u.username, u.display_name AS user_display_name,
                a.display_name AS actor_name, a.role AS actor_role
         FROM wallet_ledger wl
         LEFT JOIN users u ON u.id = wl.user_id
         LEFT JOIN users a ON a.id = wl.actor_id
         ${whereSql}
         ORDER BY wl.created_at DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, pageSize, offset) as any[];

    return {
      transactions: rows.map((r) => this.mapLedgerRow(r)),
      total,
      page,
      pageSize,
      totalPages,
    };
  }

  getLedgerTransactionById(id: string) {
    const row = this.db
      .prepare(
        `SELECT wl.*, u.username, u.display_name AS user_display_name,
                a.display_name AS actor_name, a.role AS actor_role
         FROM wallet_ledger wl
         LEFT JOIN users u ON u.id = wl.user_id
         LEFT JOIN users a ON a.id = wl.actor_id
         WHERE wl.id = ?`
      )
      .get(id);
    if (!row) return null;
    return this.mapLedgerRow(row);
  }

  listAdminWallets() {
    const now = Date.now();
    const rows = this.db
      .prepare(
        `SELECT
           u.id, u.username, u.display_name, u.email, u.role,
           u.phone_number, COALESCE(u.account_status, 'active') AS account_status,
           u.deposit_cooldown_until, u.deposit_cooldown_reason, COALESCE(u.deposit_risk_flag, 0) AS deposit_risk_flag,
           u.restriction_scope, u.restriction_until, u.restriction_reason, u.restriction_by, u.restriction_updated_at,
           COALESCE(u.risk_escalated, 0) AS risk_escalated, u.risk_escalation_reason, u.risk_escalated_by, u.risk_escalated_at,
           u.balance_minor, COALESCE(u.reserved_balance_minor, 0) AS reserved_balance_minor,
           u.created_at, u.updated_at,
           COALESCE((SELECT SUM(wl.amount_minor) FROM wallet_ledger wl WHERE wl.user_id = u.id AND wl.entry_type IN ('DEPOSIT', 'telebirr_deposit') AND wl.status = 'COMPLETED'), 0) AS deposited_minor,
           COALESCE((SELECT SUM(w.amount_minor) FROM withdrawal_requests w WHERE w.user_id = u.id AND w.status = 'PAID'), 0) AS withdrawn_minor,
           COALESCE((SELECT SUM(wl.amount_minor) FROM wallet_ledger wl WHERE wl.user_id = u.id AND wl.entry_type IN ('BINGO_PRIZE', 'prize_payout') AND wl.status = 'COMPLETED'), 0) AS prizes_minor,
           COALESCE((SELECT COUNT(*) FROM withdrawal_requests w WHERE w.user_id = u.id AND w.status IN ('PENDING', 'UNDER_REVIEW', 'APPROVED', 'PROCESSING_PAYMENT')), 0) AS pending_wd_cnt,
           COALESCE((SELECT COUNT(*) FROM wallet_ledger wl WHERE wl.user_id = u.id), 0) AS tx_cnt,
           COALESCE((SELECT COUNT(*) FROM fraud_alerts fa WHERE fa.player_id = u.id AND fa.status IN ('OPEN', 'UNDER_REVIEW', 'ESCALATED')), 0) AS open_fraud_cnt,
           (SELECT MAX(wl.created_at) FROM wallet_ledger wl WHERE wl.user_id = u.id) AS last_tx_at
         FROM users u
         ORDER BY u.created_at ASC`
      )
      .all() as any[];

    return rows.map((r) => {
      const resolved = this.resolveAndExpireRestrictionInTx(r, now);
      return {
        id: `wal-${r.id}`,
        userId: r.id,
        username: r.username,
        displayName: r.display_name,
        email: r.email,
        phoneNumber: r.phone_number || undefined,
        accountStatus: (r.account_status || 'active') as 'active' | 'suspended' | 'frozen',
        depositCooldownUntil:
          resolved.scope === 'DEPOSIT' || resolved.scope === 'BOTH'
            ? resolved.expiresAt ?? undefined
            : undefined,
        depositCooldownReason:
          resolved.scope === 'DEPOSIT' || resolved.scope === 'BOTH'
            ? resolved.reason
            : undefined,
        restrictionScope: resolved.scope,
        restrictionUntil: resolved.expiresAt ?? null,
        restrictionReason: resolved.reason,
        restrictionBy: resolved.appliedBy,
        restrictionUpdatedAt: resolved.updatedAt,
        riskEscalated: resolved.isEscalated,
        riskEscalationReason: resolved.escalationReason,
        escalatedAt: resolved.escalatedAt,
        escalatedBy: resolved.escalatedBy,
        depositRiskFlag: Boolean(r.deposit_risk_flag),
        openFraudAlertsCount: Number(r.open_fraud_cnt ?? 0),
        role: r.role,
        availableBalance: minorToEtb(r.balance_minor),
        reservedBalance: minorToEtb(r.reserved_balance_minor),
        currency: 'ETB' as const,
        totalDeposited: minorToEtb(r.deposited_minor),
        totalWithdrawn: minorToEtb(r.withdrawn_minor),
        totalBingoPrizes: minorToEtb(r.prizes_minor),
        pendingWithdrawalsCount: Number(r.pending_wd_cnt),
        transactionCount: Number(r.tx_cnt),
        lastTransactionAt: r.last_tx_at ? Number(r.last_tx_at) : undefined,
        createdAt: Number(r.created_at),
        updatedAt: Number(r.updated_at),
      };
    });
  }

  updatePlayerWalletStatus(params: {
    userId: string;
    accountStatus: 'active' | 'suspended' | 'frozen';
    phoneNumber?: string;
    reason?: string;
    admin: WalletActor;
  }) {
    if (!['active', 'suspended', 'frozen'].includes(params.accountStatus)) {
      throw new AdminWalletError('Account status must be active, suspended, or frozen.', 400);
    }
    const user = this.db.prepare('SELECT * FROM users WHERE id = ?').get(params.userId) as DbUserRow | undefined;
    if (!user) {
      throw new AdminWalletError(`Player '${params.userId}' not found.`, 404);
    }
    const now = Date.now();
    this.db
      .prepare(
        'UPDATE users SET account_status = ?, phone_number = COALESCE(?, phone_number), updated_at = ? WHERE id = ?'
      )
      .run(params.accountStatus, params.phoneNumber?.trim() || null, now, user.id);

    recordPaymentAuditEvent({
      actorId: params.admin.id,
      actorName: params.admin.displayName,
      actorRole: 'admin',
      eventType: 'WALLET_STATUS_UPDATED',
      details: `Updated wallet account status for ${user.display_name} (@${user.username}) from '${user.account_status || 'active'}' to '${params.accountStatus}'${params.reason ? `: ${params.reason}` : ''}`,
      metadata: {
        userId: user.id,
        previousStatus: user.account_status || 'active',
        newStatus: params.accountStatus,
        reason: params.reason?.trim() || `Status changed to ${params.accountStatus}`,
      },
      severity: params.accountStatus === 'active' ? 'info' : 'warning',
    });

    return this.listAdminWallets().find((w) => w.userId === user.id)!;
  }

  inspectPlayerWallet(userId: string) {
    const walletRow = this.listAdminWallets().find((w) => w.userId === userId);
    if (!walletRow) {
      throw new AdminWalletError(`Player wallet '${userId}' not found.`, 404);
    }

    const deposits = this.listDepositRequestsAdmin({ playerId: userId, limit: 200 });
    const withdrawals = this.listAdminWithdrawals({ search: '' }).filter((w) => w.userId === userId);
    const ledgerRes = this.queryAdminLedger({ userId, pageSize: 200, page: 1 });

    return {
      user: {
        id: walletRow.userId,
        username: walletRow.username,
        displayName: walletRow.displayName,
        email: walletRow.email,
        phoneNumber: walletRow.phoneNumber,
        accountStatus: walletRow.accountStatus,
        role: walletRow.role,
      },
      wallet: {
        id: walletRow.id,
        userId: walletRow.userId,
        availableBalance: walletRow.availableBalance,
        reservedBalance: walletRow.reservedBalance,
        currency: 'ETB' as const,
        createdAt: walletRow.createdAt,
        updatedAt: walletRow.updatedAt,
      },
      summary: {
        walletId: walletRow.id,
        userId: walletRow.userId,
        currency: 'ETB' as const,
        availableBalance: walletRow.availableBalance,
        reservedBalance: walletRow.reservedBalance,
        totalDeposited: walletRow.totalDeposited,
        totalWithdrawn: walletRow.totalWithdrawn,
        totalBingoPrizes: walletRow.totalBingoPrizes,
        pendingWithdrawalsCount: walletRow.pendingWithdrawalsCount,
        transactionCount: walletRow.transactionCount,
        lastTransactionAt: walletRow.lastTransactionAt,
      },
      deposits,
      withdrawals,
      transactions: ledgerRes.transactions,
    };
  }

  listDepositRequestsAdmin(filters?: {
    provider?: string;
    status?: string;
    search?: string;
    playerId?: string;
    from?: number;
    to?: number;
    limit?: number;
  }) {
    const where: string[] = [];
    const params: unknown[] = [];

    if (filters?.playerId) {
      where.push('d.player_id = ?');
      params.push(filters.playerId);
    }
    if (filters?.provider && filters.provider !== 'ALL') {
      where.push('LOWER(d.provider) = LOWER(?)');
      params.push(filters.provider);
    }
    if (filters?.from && Number.isFinite(filters.from)) {
      where.push('d.submitted_at >= ?');
      params.push(filters.from);
    }
    if (filters?.to && Number.isFinite(filters.to)) {
      where.push('d.submitted_at <= ?');
      params.push(filters.to);
    }
    if (filters?.search && filters.search.trim()) {
      const q = `%${filters.search.trim()}%`;
      where.push(
        '(d.id LIKE ? OR d.transaction_reference LIKE ? OR COALESCE(d.verify_et_request_id, \'\') LIKE ? OR COALESCE(d.payer_account, \'\') LIKE ? OR COALESCE(d.receiver_account, \'\') LIKE ? OR COALESCE(u.username, \'\') LIKE ? OR COALESCE(u.display_name, \'\') LIKE ?)'
      );
      params.push(q, q, q, q, q, q, q);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const limit = Math.min(500, Math.max(1, Number(filters?.limit) || 300));
    const rows = this.db
      .prepare(
        `SELECT d.*, u.username, u.display_name AS user_display_name
         FROM telebirr_deposits d
         LEFT JOIN users u ON u.id = d.player_id
         ${whereSql}
         ORDER BY d.submitted_at DESC
         LIMIT ?`
      )
      .all(...params, limit) as any[];

    const mapped = rows.map((r) => this.mapDepositRowToRecord(r));

    if (filters?.status && filters.status !== 'ALL') {
      return mapped.filter((d) => d.status === filters.status);
    }
    return mapped;
  }

  mapDepositRowToRecord(r: any) {
    const providerUpper: DepositProvider = String(r.provider).toUpperCase() === 'CBE' ? 'CBE' : 'TELEBIRR';
    const normalizedStatus = this.mapDepositStatusToUi(r.deposit_status, r.verification_status, r.processing_status);
    const amountMatched =
      r.amount_matched !== null && r.amount_matched !== undefined
        ? Boolean(r.amount_matched)
        : r.verified_amount_minor !== null
        ? Number(r.verified_amount_minor) === Number(r.declared_amount_minor)
        : null;
    const recMatched =
      r.settlement_matched !== null && r.settlement_matched !== undefined
        ? Boolean(r.settlement_matched) && Number(r.settlement_ambiguous) !== 1
        : null;
    const verifiedCurr = r.verified_currency || (r.verified_amount_minor ? 'ETB' : undefined);
    const currencyMatched = verifiedCurr ? verifiedCurr.toUpperCase() === 'ETB' : null;

    return {
      id: r.id,
      walletId: `wal-${r.player_id}`,
      userId: r.player_id,
      userDisplayName: r.user_display_name || r.player_id,
      username: r.username || r.player_id,
      provider: providerUpper,
      receivingAccountId: r.receiving_account_id || 'N/A',
      receivingAccountNumber: r.receiving_account_number || r.receiver_account || '—',
      receivingAccountHolderName: r.receiving_account_holder_name || r.receiver_name || '—',
      receivingAccountLabel: r.receiving_account_label || undefined,
      receivingAccountMatchReason: r.receiving_account_match_reason || undefined,
      requestedAmount: minorToEtb(r.declared_amount_minor),
      verifiedAmount:
        r.verified_amount_minor !== null && r.verified_amount_minor !== undefined
          ? minorToEtb(r.verified_amount_minor)
          : undefined,
      currency: 'ETB' as const,
      verifiedCurrency: verifiedCurr,
      verifyEtRequestId: r.verify_et_request_id || undefined,
      payerAccount: r.payer_account || undefined,
      payerName: r.payer_name || undefined,
      receiverAccount: r.receiver_account || undefined,
      receiverName: r.receiver_name || undefined,
      manualReviewStatus: r.manual_review_status || undefined,
      manualReviewNote: r.manual_review_note || undefined,
      reviewedBy: r.reviewed_by || undefined,
      reviewedAt: r.reviewed_at ? Number(r.reviewed_at) : undefined,
      extractedDetails: {
        providerDetected: providerUpper,
        providerConfidence: 'HIGH' as const,
        requiresManualProviderSelection: false,
        transactionReference: r.transaction_reference,
        candidateReferences: [r.transaction_reference],
        hasMultipleReferences: false,
        requiresReferenceConfirmation: false,
        amount: minorToEtb(r.declared_amount_minor),
        currency: 'ETB',
        senderName: r.payer_name || null,
        senderAccount: r.payer_account || null,
        recipientName: r.receiver_name || r.receiving_account_holder_name || null,
        recipientAccount: r.receiver_account || r.receiving_account_number || null,
        transactionDateText: null,
        parseConfidence: 'PARSED' as const,
        confidenceLevel: 'HIGH' as const,
        requiresManualCorrection: false,
        warnings: [],
      },
      confirmedReferenceId: r.transaction_reference,
      status: normalizedStatus,
      verification: {
        outcome: this.mapDepositOutcome(normalizedStatus, r.verification_status, r.processing_status, recMatched, amountMatched),
        eligibleForCredit:
          normalizedStatus === 'VERIFIED' &&
          recMatched === true &&
          amountMatched === true &&
          currencyMatched !== false,
        transactionExists:
          ['VERIFIED', 'RECEIVER_MISMATCH', 'AMOUNT_MISMATCH'].includes(normalizedStatus)
            ? true
            : ['FAILED', 'REJECTED'].includes(normalizedStatus)
            ? false
            : null,
        transactionSuccessful:
          ['VERIFIED', 'RECEIVER_MISMATCH', 'AMOUNT_MISMATCH'].includes(normalizedStatus)
            ? true
            : ['FAILED', 'REJECTED'].includes(normalizedStatus)
            ? false
            : null,
        providerMatched: true,
        amountMatched,
        currencyMatched,
        recipientMatched: recMatched,
        notAlreadyConsumed: r.processing_status !== 'credited' && normalizedStatus !== 'DUPLICATE',
        notReservedElsewhere: normalizedStatus !== 'DUPLICATE',
        reservedForThisDeposit: Boolean(r.wallet_ledger_id),
        verifiedAmount: r.verified_amount_minor ? minorToEtb(r.verified_amount_minor) : undefined,
        verifiedCurrency: verifiedCurr,
        verifiedProvider: providerUpper,
        verifiedRecipientAccount: r.receiver_account || undefined,
        verifiedAt: r.verified_at ? Number(r.verified_at) : undefined,
        attemptCount: Number(r.verify_attempt_count ?? 1),
        lastAttemptAt: r.last_verify_attempt_at ? Number(r.last_verify_attempt_at) : undefined,
        canRetry:
          r.processing_status !== 'credited' &&
          normalizedStatus !== 'DUPLICATE' &&
          normalizedStatus !== 'REJECTED',
        reason: r.failure_reason || r.manual_review_note || (normalizedStatus === 'VERIFIED' ? 'Verified via Verify.ET' : 'Awaiting Verify.ET confirmation'),
      },
      ledgerTransactionId: r.wallet_ledger_id || undefined,
      externalCompletionStatus: (r.processing_status === 'credited'
        ? 'COMPLETED'
        : normalizedStatus === 'VERIFIED'
        ? 'COMPLETED'
        : ['FAILED', 'REJECTED', 'DUPLICATE', 'RECEIVER_MISMATCH', 'AMOUNT_MISMATCH'].includes(normalizedStatus)
        ? 'FAILED'
        : 'PENDING') as any,
      creditedAt: r.credited_at ? Number(r.credited_at) : undefined,
      completedAt: r.verified_at ? Number(r.verified_at) : undefined,
      verificationDisclaimer:
        'Verified exclusively through backend Verify.ET API; duplicate, receiver-mismatched, or amount-mismatched deposits are never auto-credited.',
      createdAt: Number(r.submitted_at || r.created_at),
      updatedAt: Number(r.updated_at),
    };
  }

  private mapDepositStatusToUi(
    depositStatus: string | undefined,
    verStatus: string,
    procStatus: string
  ): DepositRequestStatus {
    const validPhase1: Phase1DepositStatus[] = [
      'PENDING',
      'VERIFIED',
      'REJECTED',
      'DUPLICATE',
      'RECEIVER_MISMATCH',
      'AMOUNT_MISMATCH',
      'FAILED',
      'MANUAL_REVIEW',
    ];
    if (depositStatus && validPhase1.includes(depositStatus as Phase1DepositStatus)) {
      return depositStatus as DepositRequestStatus;
    }
    if (procStatus === 'credited' || verStatus === 'verified') return 'VERIFIED';
    if (verStatus === 'duplicate' || procStatus === 'duplicate') return 'DUPLICATE';
    if (verStatus === 'receiver_mismatch') return 'RECEIVER_MISMATCH';
    if (verStatus === 'amount_mismatch' || verStatus === 'mismatch') return 'AMOUNT_MISMATCH';
    if (verStatus === 'manual_review' || verStatus === 'requires_review' || procStatus === 'requires_review') return 'MANUAL_REVIEW';
    if (verStatus === 'rejected' || procStatus === 'rejected') return 'REJECTED';
    if (verStatus === 'failed' || procStatus === 'failed') return 'FAILED';
    return 'PENDING';
  }

  private mapDepositOutcome(
    uiStatus: DepositRequestStatus,
    verStatus: string,
    procStatus: string,
    recMatched: boolean | null,
    amountMatched: boolean | null
  ) {
    if (uiStatus === 'VERIFIED' || procStatus === 'credited' || verStatus === 'verified') {
      return 'VERIFIED_AND_RESERVED' as const;
    }
    if (uiStatus === 'DUPLICATE') return 'DUPLICATE' as const;
    if (uiStatus === 'RECEIVER_MISMATCH' || recMatched === false) return 'WRONG_RECIPIENT' as const;
    if (uiStatus === 'AMOUNT_MISMATCH' || amountMatched === false) return 'AMOUNT_MISMATCH' as const;
    if (uiStatus === 'REJECTED') return 'INVALID' as const;
    if (uiStatus === 'FAILED') return 'VERIFICATION_FAILED' as const;
    return 'PENDING' as const;
  }

  getFinancialOverview(filters?: { from?: number; to?: number }): FinancialOverviewMetrics {
    const from = filters?.from && Number.isFinite(filters.from) ? filters.from : null;
    const to = filters?.to && Number.isFinite(filters.to) ? filters.to : null;

    // 1. Player Wallet Liabilities (Available + Reserved owed to players — distinct from revenue/profit)
    const liabRow = this.db
      .prepare(
        `SELECT
           COUNT(*) AS wallet_cnt,
           COALESCE(SUM(balance_minor), 0) AS avail_minor,
           COALESCE(SUM(COALESCE(reserved_balance_minor, 0)), 0) AS res_minor
         FROM users`
      )
      .get() as any;

    const totalAvailableETB = minorToEtb(liabRow.avail_minor ?? 0);
    const totalReservedETB = minorToEtb(liabRow.res_minor ?? 0);

    // 2. Completed Financial Totals strictly from successful ledger transactions (wallet_ledger status = 'COMPLETED')
    const ledDateCond = `${from !== null ? 'AND wl.created_at >= ?' : ''} ${to !== null ? 'AND wl.created_at <= ?' : ''}`;
    const ledDateParams = [...(from !== null ? [from] : []), ...(to !== null ? [to] : [])];

    const byProvider: FinancialOverviewMetrics['depositsByProvider'] = {
      TELEBIRR: { successfulCount: 0, successfulETB: 0, pendingCount: 0, pendingETB: 0, rejectedCount: 0, rejectedETB: 0 },
      CBE: { successfulCount: 0, successfulETB: 0, pendingCount: 0, pendingETB: 0, rejectedCount: 0, rejectedETB: 0 },
    };

    const completedLedgerRows = this.db
      .prepare(
        `SELECT wl.entry_type, wl.direction, wl.amount_minor, wl.reference_type, wl.reference_id,
                td.provider AS deposit_provider
         FROM wallet_ledger wl
         LEFT JOIN telebirr_deposits td
           ON wl.reference_type IN ('verify_et_deposit', 'deposit_manual_review')
          AND td.id = wl.reference_id
         WHERE wl.status = 'COMPLETED' ${ledDateCond}`
      )
      .all(...ledDateParams) as any[];

    let successfulDepositsCount = 0;
    let successfulDepositsMinor = 0;
    let adminDirectDepositsCount = 0;
    let adminDirectDepositsMinor = 0;
    let totalWithdrawalsPaidCount = 0;
    let totalWithdrawalsPaidMinor = 0;
    let totalBingoPrizesCount = 0;
    let totalBingoPrizesMinor = 0;
    let totalRefundsCount = 0;
    let totalRefundsMinor = 0;
    let adjustmentsCount = 0;
    let adjCreditMinor = 0;
    let adjDebitMinor = 0;
    let totalEntryFeesCount = 0;
    let totalEntryFeesMinor = 0;

    for (const row of completedLedgerRows) {
      const amtMinor = Number(row.amount_minor || 0);
      const t = normalizeLedgerEntryType(row.entry_type);
      if (t === 'DEPOSIT') {
        successfulDepositsCount++;
        successfulDepositsMinor += amtMinor;
        if (row.reference_type === 'admin_direct_deposit') {
          adminDirectDepositsCount++;
          adminDirectDepositsMinor += amtMinor;
        } else {
          const prov: DepositProvider = String(row.deposit_provider || '').toUpperCase() === 'CBE' ? 'CBE' : 'TELEBIRR';
          byProvider[prov].successfulCount++;
          byProvider[prov].successfulETB = roundMoney(byProvider[prov].successfulETB + minorToEtb(amtMinor));
        }
      } else if (t === 'WITHDRAWAL' && row.reference_type === 'withdrawal_payout') {
        totalWithdrawalsPaidCount++;
        totalWithdrawalsPaidMinor += amtMinor;
      } else if (t === 'BINGO_PRIZE') {
        totalBingoPrizesCount++;
        totalBingoPrizesMinor += amtMinor;
      } else if (t === 'REFUND') {
        totalRefundsCount++;
        totalRefundsMinor += amtMinor;
      } else if (t === 'ADMIN_ADJUSTMENT') {
        adjustmentsCount++;
        if (row.direction === 'debit') {
          adjDebitMinor += amtMinor;
        } else {
          adjCreditMinor += amtMinor;
        }
      } else if (t === 'ENTRY_FEE') {
        totalEntryFeesCount++;
        totalEntryFeesMinor += amtMinor;
      }
    }

    // 3. Separate Pending & Rejected Deposits (never mixed into completed ledger totals)
    const depDateCond = `${from !== null ? 'AND submitted_at >= ?' : ''} ${to !== null ? 'AND submitted_at <= ?' : ''}`;
    const depDateParams = [...(from !== null ? [from] : []), ...(to !== null ? [to] : [])];

    const nonCompletedDepRows = this.db
      .prepare(
        `SELECT provider, declared_amount_minor, verified_amount_minor, deposit_status, verification_status, processing_status
         FROM telebirr_deposits
         WHERE processing_status != 'credited'
           AND deposit_status != 'VERIFIED'
           AND verification_status != 'verified'
           ${depDateCond}`
      )
      .all(...depDateParams) as any[];

    let pendingDepositsCount = 0;
    let pendingDepositsMinor = 0;
    let rejectedDepositsCount = 0;
    let rejectedDepositsMinor = 0;

    for (const d of nonCompletedDepRows) {
      const prov: DepositProvider = String(d.provider).toUpperCase() === 'CBE' ? 'CBE' : 'TELEBIRR';
      const amtMinor = Number(d.verified_amount_minor || d.declared_amount_minor || 0);
      if (
        ['REJECTED', 'FAILED', 'DUPLICATE', 'RECEIVER_MISMATCH', 'AMOUNT_MISMATCH'].includes(d.deposit_status) ||
        ['rejected', 'failed', 'mismatch', 'duplicate', 'receiver_mismatch', 'amount_mismatch'].includes(d.verification_status) ||
        d.processing_status === 'rejected'
      ) {
        rejectedDepositsCount++;
        rejectedDepositsMinor += amtMinor;
        byProvider[prov].rejectedCount++;
        byProvider[prov].rejectedETB = roundMoney(byProvider[prov].rejectedETB + minorToEtb(amtMinor));
      } else {
        pendingDepositsCount++;
        pendingDepositsMinor += amtMinor;
        byProvider[prov].pendingCount++;
        byProvider[prov].pendingETB = roundMoney(byProvider[prov].pendingETB + minorToEtb(amtMinor));
      }
    }

    // 4. Separate Pending & Rejected Withdrawals
    const wdDateCond = `${from !== null ? 'AND created_at >= ?' : ''} ${to !== null ? 'AND created_at <= ?' : ''}`;
    const wdDateParams = [...(from !== null ? [from] : []), ...(to !== null ? [to] : [])];

    const wdRows = this.db
      .prepare(`SELECT status, amount_minor FROM withdrawal_requests WHERE status != 'PAID' ${wdDateCond}`)
      .all(...wdDateParams) as any[];

    let pendingWithdrawalsCount = 0;
    let pendingWithdrawalsMinor = 0;
    let rejectedWithdrawalsCount = 0;
    let rejectedWithdrawalsMinor = 0;

    for (const w of wdRows) {
      const m = Number(w.amount_minor || 0);
      if (['PENDING', 'UNDER_REVIEW', 'APPROVED', 'PROCESSING_PAYMENT'].includes(w.status)) {
        pendingWithdrawalsCount++;
        pendingWithdrawalsMinor += m;
      } else if (['REJECTED', 'FAILED', 'CANCELLED'].includes(w.status)) {
        rejectedWithdrawalsCount++;
        rejectedWithdrawalsMinor += m;
      }
    }

    const ledgerCntRow = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM wallet_ledger wl WHERE 1=1 ${ledDateCond}`)
      .get(...ledDateParams) as any;

    const totalEntryFeesETB = minorToEtb(totalEntryFeesMinor);
    const totalBingoPrizesETB = minorToEtb(totalBingoPrizesMinor);

    return {
      currency: 'ETB',
      walletCount: Number(liabRow.wallet_cnt ?? 0),
      totalPlayerLiabilitiesETB: roundMoney(totalAvailableETB + totalReservedETB),
      totalAvailableETB,
      totalReservedETB,
      successfulDepositsCount,
      successfulDepositsETB: minorToEtb(successfulDepositsMinor),
      adminDirectDepositsCount,
      adminDirectDepositsETB: minorToEtb(adminDirectDepositsMinor),
      pendingDepositsCount,
      pendingDepositsETB: minorToEtb(pendingDepositsMinor),
      rejectedDepositsCount,
      rejectedDepositsETB: minorToEtb(rejectedDepositsMinor),
      rejectedWithdrawalsCount,
      rejectedWithdrawalsETB: minorToEtb(rejectedWithdrawalsMinor),
      rejectedTransactionsCount: rejectedDepositsCount + rejectedWithdrawalsCount,
      rejectedTransactionsETB: minorToEtb(rejectedDepositsMinor + rejectedWithdrawalsMinor),
      totalWithdrawalsPaidCount,
      totalWithdrawalsPaidETB: minorToEtb(totalWithdrawalsPaidMinor),
      pendingWithdrawalsCount,
      pendingWithdrawalsETB: minorToEtb(pendingWithdrawalsMinor),
      totalBingoPrizesCount,
      totalBingoPrizesETB,
      totalRefundsCount,
      totalRefundsETB: minorToEtb(totalRefundsMinor),
      adjustmentsCount,
      totalAdjustmentCreditsETB: minorToEtb(adjCreditMinor),
      totalAdjustmentDebitsETB: minorToEtb(adjDebitMinor),
      totalNetAdjustmentsETB: minorToEtb(adjCreditMinor - adjDebitMinor),
      totalEntryFeesCount,
      totalEntryFeesETB,
      houseGamingMarginETB: roundMoney(totalEntryFeesETB - totalBingoPrizesETB),
      depositsByProvider: byProvider,
      ledgerEntryCount: Number(ledgerCntRow?.cnt ?? 0),
      generatedAt: Date.now(),
    };
  }

  generateFinancialReport(params: {
    period: FinancialReportPeriod;
    from?: number;
    to?: number;
    transactionType?: WalletTransactionType | 'ALL' | string;
  }): FinancialReportResponse {
    const period: FinancialReportPeriod =
      params.period === 'monthly' || params.period === 'weekly' ? params.period : 'daily';

    const from = params.from && Number.isFinite(params.from) ? params.from : null;
    const to = params.to && Number.isFinite(params.to) ? params.to : null;
    const validTypes = new Set<WalletTransactionType>([
      'DEPOSIT',
      'WITHDRAWAL',
      'WITHDRAWAL_RELEASE',
      'BINGO_PRIZE',
      'REFUND',
      'ADMIN_ADJUSTMENT',
      'ENTRY_FEE',
      'OPENING_BALANCE',
    ]);
    const txTypeFilter: WalletTransactionType | 'ALL' =
      params.transactionType && validTypes.has(params.transactionType as WalletTransactionType)
        ? (params.transactionType as WalletTransactionType)
        : 'ALL';

    const overview = this.getFinancialOverview({ from: from ?? undefined, to: to ?? undefined });

    const bucketsMap = new Map<string, FinancialReportBucket>();
    const ensureBucket = (ts: number) => {
      const meta = getPeriodBucketMeta(ts, period);
      let b = bucketsMap.get(meta.key);
      if (!b) {
        b = {
          periodKey: meta.key,
          label: meta.label,
          startTimestamp: ts,
          endTimestamp: ts,
          depositsCount: 0,
          depositsETB: 0,
          telebirrDepositsETB: 0,
          cbeDepositsETB: 0,
          withdrawalsPaidCount: 0,
          withdrawalsPaidETB: 0,
          bingoPrizesCount: 0,
          bingoPrizesETB: 0,
          entryFeesCount: 0,
          entryFeesETB: 0,
          refundsETB: 0,
          adjustmentCreditsETB: 0,
          adjustmentDebitsETB: 0,
          adjustmentsNetETB: 0,
          netCashflowETB: 0,
          houseGamingMarginETB: 0,
        };
        bucketsMap.set(meta.key, b);
      } else {
        b.startTimestamp = Math.min(b.startTimestamp, ts);
        b.endTimestamp = Math.max(b.endTimestamp, ts);
      }
      return b;
    };

    const ledWhere = `${from !== null ? 'AND wl.created_at >= ?' : ''} ${to !== null ? 'AND wl.created_at <= ?' : ''}`;
    const ledParams = [...(from !== null ? [from] : []), ...(to !== null ? [to] : [])];

    // All completed financial activity strictly sourced from wallet_ledger (status = 'COMPLETED')
    const ledRows = this.db
      .prepare(
        `SELECT wl.entry_type, wl.direction, wl.amount_minor, wl.reference_type, wl.reference_id, wl.created_at,
                td.provider AS deposit_provider
         FROM wallet_ledger wl
         LEFT JOIN telebirr_deposits td
           ON wl.reference_type IN ('verify_et_deposit', 'deposit_manual_review')
          AND td.id = wl.reference_id
         WHERE wl.status = 'COMPLETED' ${ledWhere}`
      )
      .all(...ledParams) as any[];

    for (const l of ledRows) {
      const t = normalizeLedgerEntryType(l.entry_type);
      if (txTypeFilter !== 'ALL' && t !== txTypeFilter) {
        continue;
      }
      // Exclude withdrawal_hold from double-counting against withdrawal_payout
      if (t === 'WITHDRAWAL' && l.reference_type !== 'withdrawal_payout') {
        continue;
      }

      const b = ensureBucket(Number(l.created_at));
      const etb = minorToEtb(l.amount_minor);

      if (t === 'DEPOSIT') {
        b.depositsCount++;
        b.depositsETB = roundMoney(b.depositsETB + etb);
        if (l.reference_type !== 'admin_direct_deposit') {
          if (String(l.deposit_provider || '').toUpperCase() === 'CBE') {
            b.cbeDepositsETB = roundMoney(b.cbeDepositsETB + etb);
          } else {
            b.telebirrDepositsETB = roundMoney(b.telebirrDepositsETB + etb);
          }
        }
      } else if (t === 'WITHDRAWAL') {
        b.withdrawalsPaidCount++;
        b.withdrawalsPaidETB = roundMoney(b.withdrawalsPaidETB + etb);
      } else if (t === 'BINGO_PRIZE') {
        b.bingoPrizesCount++;
        b.bingoPrizesETB = roundMoney(b.bingoPrizesETB + etb);
      } else if (t === 'ENTRY_FEE') {
        b.entryFeesCount = (b.entryFeesCount ?? 0) + 1;
        b.entryFeesETB = roundMoney((b.entryFeesETB ?? 0) + etb);
      } else if (t === 'REFUND') {
        b.refundsETB = roundMoney(b.refundsETB + etb);
      } else if (t === 'ADMIN_ADJUSTMENT') {
        if (l.direction === 'debit') {
          b.adjustmentDebitsETB = roundMoney((b.adjustmentDebitsETB ?? 0) + etb);
          b.adjustmentsNetETB = roundMoney(b.adjustmentsNetETB - etb);
        } else {
          b.adjustmentCreditsETB = roundMoney((b.adjustmentCreditsETB ?? 0) + etb);
          b.adjustmentsNetETB = roundMoney(b.adjustmentsNetETB + etb);
        }
      }
    }

    const buckets = Array.from(bucketsMap.values())
      .map((b) => ({
        ...b,
        netCashflowETB: roundMoney(b.depositsETB - b.withdrawalsPaidETB),
        houseGamingMarginETB: roundMoney((b.entryFeesETB ?? 0) - b.bingoPrizesETB),
      }))
      .sort((a, b) => (a.periodKey < b.periodKey ? 1 : -1));

    const totals = buckets.reduce(
      (acc, b) => ({
        depositsCount: acc.depositsCount + b.depositsCount,
        depositsETB: roundMoney(acc.depositsETB + b.depositsETB),
        telebirrDepositsETB: roundMoney(acc.telebirrDepositsETB + b.telebirrDepositsETB),
        cbeDepositsETB: roundMoney(acc.cbeDepositsETB + b.cbeDepositsETB),
        withdrawalsPaidCount: acc.withdrawalsPaidCount + b.withdrawalsPaidCount,
        withdrawalsPaidETB: roundMoney(acc.withdrawalsPaidETB + b.withdrawalsPaidETB),
        bingoPrizesCount: acc.bingoPrizesCount + b.bingoPrizesCount,
        bingoPrizesETB: roundMoney(acc.bingoPrizesETB + b.bingoPrizesETB),
        entryFeesCount: (acc.entryFeesCount ?? 0) + (b.entryFeesCount ?? 0),
        entryFeesETB: roundMoney((acc.entryFeesETB ?? 0) + (b.entryFeesETB ?? 0)),
        refundsETB: roundMoney(acc.refundsETB + b.refundsETB),
        adjustmentCreditsETB: roundMoney((acc.adjustmentCreditsETB ?? 0) + (b.adjustmentCreditsETB ?? 0)),
        adjustmentDebitsETB: roundMoney((acc.adjustmentDebitsETB ?? 0) + (b.adjustmentDebitsETB ?? 0)),
        adjustmentsNetETB: roundMoney(acc.adjustmentsNetETB + b.adjustmentsNetETB),
        netCashflowETB: roundMoney(acc.netCashflowETB + b.netCashflowETB),
        houseGamingMarginETB: roundMoney((acc.houseGamingMarginETB ?? 0) + (b.houseGamingMarginETB ?? 0)),
      }),
      {
        depositsCount: 0,
        depositsETB: 0,
        telebirrDepositsETB: 0,
        cbeDepositsETB: 0,
        withdrawalsPaidCount: 0,
        withdrawalsPaidETB: 0,
        bingoPrizesCount: 0,
        bingoPrizesETB: 0,
        entryFeesCount: 0,
        entryFeesETB: 0,
        refundsETB: 0,
        adjustmentCreditsETB: 0,
        adjustmentDebitsETB: 0,
        adjustmentsNetETB: 0,
        netCashflowETB: 0,
        houseGamingMarginETB: 0,
      }
    );

    return {
      period,
      transactionType: txTypeFilter,
      currency: 'ETB',
      generatedAt: Date.now(),
      liabilitiesSnapshot: {
        walletCount: overview.walletCount,
        totalAvailableETB: overview.totalAvailableETB,
        totalReservedETB: overview.totalReservedETB,
        totalPlayerLiabilitiesETB: overview.totalPlayerLiabilitiesETB,
      },
      totals,
      buckets,
    };
  }

  /**
   * Read-only wallet & ledger reconciliation.
   * Compares player wallet balances against ledger records, identifies missing entries,
   * duplicate transactions, balance chain inconsistencies, and deposit/withdrawal linkage issues.
   * NEVER modifies wallet balances or ledger entries automatically.
   */
  runFinancialReconciliation(
    checkExternalReservations: boolean = false,
    emitAdminAlert: boolean = false
  ): ReconciliationReport {
    const discrepancies: ReconciliationDiscrepancy[] = [];

    // 1. Wallets vs Ledger: verify SUM(credits) - SUM(non-settlement debits) equals balance_minor
    const users = this.db
      .prepare('SELECT id, username, balance_minor, COALESCE(reserved_balance_minor, 0) AS reserved_balance_minor FROM users')
      .all() as any[];

    for (const u of users) {
      const availLed = this.db
        .prepare(
          `SELECT
             COUNT(*) AS row_cnt,
             COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount_minor ELSE 0 END), 0) AS cr,
             COALESCE(SUM(CASE WHEN direction = 'debit' AND reference_type != 'withdrawal_payout' THEN amount_minor ELSE 0 END), 0) AS dr
           FROM wallet_ledger
           WHERE user_id = ? AND status IN ('COMPLETED', 'PENDING', 'REVERSED')`
        )
        .get(u.id) as { row_cnt: number; cr: number; dr: number };

      const expectedAvail = Number(availLed.cr) - Number(availLed.dr);
      const actualAvail = Number(u.balance_minor);
      const actualRes = Number(u.reserved_balance_minor);

      if (actualAvail < 0 || actualRes < 0) {
        discrepancies.push({
          id: `disc-neg-${u.id}`,
          category: 'WALLET_LEDGER',
          severity: 'critical',
          code: 'NEGATIVE_BALANCE_DETECTED',
          entityType: 'wallet',
          entityId: `wal-${u.id}`,
          userId: u.id,
          expected: '>= 0.00 ETB',
          actual: `Avail ${minorToEtb(actualAvail).toFixed(2)} ETB / Res ${minorToEtb(actualRes).toFixed(2)} ETB`,
          description: `Wallet for @${u.username} has a negative balance (balances are never auto-modified).`,
          recommendedAction: 'Audit negative balance source and apply an audited corrective adjustment.',
        });
      }

      if (expectedAvail !== actualAvail) {
        const noLedger = Number(availLed.row_cnt) === 0;
        discrepancies.push({
          id: `disc-wal-${u.id}`,
          category: 'WALLET_LEDGER',
          severity: 'critical',
          code: noLedger ? 'MISSING_LEDGER_ENTRIES' : 'BALANCE_LEDGER_MISMATCH',
          entityType: 'wallet',
          entityId: `wal-${u.id}`,
          userId: u.id,
          expected: `${minorToEtb(expectedAvail).toFixed(2)} ETB`,
          actual: `${minorToEtb(actualAvail).toFixed(2)} ETB`,
          description: noLedger
            ? `Wallet for @${u.username} holds ${minorToEtb(actualAvail).toFixed(2)} ETB with zero wallet_ledger entries.`
            : `Available balance for @${u.username} differs from immutable ledger net total.`,
          recommendedAction: 'Investigate wallet_ledger history for missing or unposted transactions (read-only audit).',
        });
      }

      // Running ledger chain integrity check
      const orderedLedger = this.db
        .prepare(
          `SELECT id, direction, amount_minor, balance_before_minor, balance_after_minor,
                  previous_reserved_minor, new_reserved_minor, reference_type, status
           FROM wallet_ledger
           WHERE user_id = ?
           ORDER BY created_at ASC, rowid ASC`
        )
        .all(u.id) as any[];

      let expectedChainAvail: number | null = null;
      for (const row of orderedLedger) {
        const beforeAvail: number = Number(row.balance_before_minor);
        const afterAvail: number = Number(row.balance_after_minor);
        const amt: number = Number(row.amount_minor);
        if (expectedChainAvail !== null && beforeAvail !== expectedChainAvail) {
          discrepancies.push({
            id: `disc-chain-${row.id}`,
            category: 'WALLET_LEDGER',
            severity: 'warning',
            code: 'LEDGER_BALANCE_CHAIN_MISMATCH',
            entityType: 'ledger',
            entityId: row.id,
            userId: u.id,
            expected: `${minorToEtb(expectedChainAvail).toFixed(2)} ETB`,
            actual: `${minorToEtb(beforeAvail).toFixed(2)} ETB`,
            description: `Ledger chain gap on entry ${row.id} for @${u.username}: previous balance does not match prior entry's ending balance.`,
            recommendedAction: 'Inspect adjacent wallet_ledger rows for out-of-order or missing records.',
          });
        }
        if (row.reference_type !== 'withdrawal_payout') {
          const calcAfter: number = row.direction === 'debit' ? beforeAvail - amt : beforeAvail + amt;
          if (calcAfter !== afterAvail && row.status !== 'FAILED') {
            discrepancies.push({
              id: `disc-math-${row.id}`,
              category: 'WALLET_LEDGER',
              severity: 'critical',
              code: 'LEDGER_ENTRY_MATH_MISMATCH',
              entityType: 'ledger',
              entityId: row.id,
              userId: u.id,
              expected: `${minorToEtb(calcAfter).toFixed(2)} ETB`,
              actual: `${minorToEtb(afterAvail).toFixed(2)} ETB`,
              description: `Ledger row ${row.id} for @${u.username} has inconsistent before/amount/after arithmetic.`,
              recommendedAction: 'Audit this ledger entry immediately.',
            });
          }
        }
        expectedChainAvail = afterAvail;
      }
    }

    // 1b. Duplicate ledger transactions check (external references, deposit credits, withdrawal payouts)
    const dupExtRows = this.db
      .prepare(
        `SELECT UPPER(TRIM(external_reference)) AS ext_key, COUNT(*) AS cnt, GROUP_CONCAT(id) AS ids
         FROM wallet_ledger
         WHERE external_reference IS NOT NULL AND TRIM(external_reference) != '' AND status = 'COMPLETED'
         GROUP BY UPPER(TRIM(external_reference))
         HAVING COUNT(*) > 1`
      )
      .all() as any[];

    for (const d of dupExtRows) {
      discrepancies.push({
        id: `disc-dup-ext-${d.ext_key}`,
        category: 'WALLET_LEDGER',
        severity: 'critical',
        code: 'DUPLICATE_EXTERNAL_REFERENCE',
        entityType: 'ledger',
        entityId: String(d.ids || d.ext_key),
        expected: '1 ledger entry per external reference',
        actual: `${d.cnt} entries (${d.ext_key})`,
        description: `Duplicate completed ledger entries share external reference ${d.ext_key}.`,
        recommendedAction: 'Audit duplicate reference entries and issue manual debit/reversal if over-credited.',
      });
    }

    const dupDepLedRows = this.db
      .prepare(
        `SELECT reference_id, COUNT(*) AS cnt, GROUP_CONCAT(id) AS ids
         FROM wallet_ledger
         WHERE reference_type IN ('verify_et_deposit', 'deposit_manual_review') AND status = 'COMPLETED'
         GROUP BY reference_id
         HAVING COUNT(*) > 1`
      )
      .all() as any[];

    for (const d of dupDepLedRows) {
      discrepancies.push({
        id: `disc-dup-dep-${d.reference_id}`,
        category: 'DEPOSIT_RESERVATION',
        severity: 'critical',
        code: 'DUPLICATE_DEPOSIT_CREDIT',
        entityType: 'deposit',
        entityId: d.reference_id,
        expected: '1 credit entry per deposit',
        actual: `${d.cnt} entries`,
        description: `Deposit ${d.reference_id} has multiple COMPLETED credit entries in wallet_ledger.`,
        recommendedAction: 'Audit deposit ledger entries and correct duplicate balance credit.',
      });
    }

    // 2. Withdrawals vs Reserved balance & Ledger consistency
    const activeWithdrawals = this.db
      .prepare(
        `SELECT user_id, COALESCE(SUM(amount_minor), 0) AS active_minor, COUNT(*) AS cnt
         FROM withdrawal_requests
         WHERE status IN ('PENDING', 'UNDER_REVIEW', 'APPROVED', 'PROCESSING_PAYMENT')
         GROUP BY user_id`
      )
      .all() as any[];

    const activeByUser = new Map<string, number>();
    for (const row of activeWithdrawals) {
      activeByUser.set(row.user_id, Number(row.active_minor));
    }

    let wdChecked = 0;
    for (const u of users) {
      const expectedRes = activeByUser.get(u.id) || 0;
      const actualRes = Number(u.reserved_balance_minor);
      wdChecked++;
      if (expectedRes !== actualRes) {
        discrepancies.push({
          id: `disc-wd-${u.id}`,
          category: 'WITHDRAWAL_SETTLEMENT',
          severity: 'critical',
          code: 'RESERVED_WITHDRAWAL_MISMATCH',
          entityType: 'withdrawal',
          entityId: u.id,
          userId: u.id,
          expected: `${minorToEtb(expectedRes).toFixed(2)} ETB`,
          actual: `${minorToEtb(actualRes).toFixed(2)} ETB`,
          description: `Reserved balance for @${u.username} does not match open withdrawal holds.`,
          recommendedAction: 'Inspect open withdrawal holds and release entries.',
        });
      }
    }

    const allWithdrawals = this.db
      .prepare('SELECT id, user_id, status, hold_transaction_id, settlement_transaction_id FROM withdrawal_requests')
      .all() as any[];
    for (const w of allWithdrawals) {
      wdChecked++;
      if (w.status === 'PAID') {
        const settleLed = w.settlement_transaction_id
          ? this.db
              .prepare("SELECT id FROM wallet_ledger WHERE id = ? AND status = 'COMPLETED'")
              .get(w.settlement_transaction_id)
          : null;
        if (!settleLed) {
          discrepancies.push({
            id: `disc-wd-settle-${w.id}`,
            category: 'WITHDRAWAL_SETTLEMENT',
            severity: 'critical',
            code: 'MISSING_WITHDRAWAL_LEDGER',
            entityType: 'withdrawal',
            entityId: w.id,
            userId: w.user_id,
            expected: 'Completed withdrawal_payout ledger row',
            actual: String(w.settlement_transaction_id || 'NULL'),
            description: `Paid withdrawal ${w.id} is missing a completed settlement ledger transaction.`,
            recommendedAction: 'Audit withdrawal settlement ledger link.',
          });
        }
      } else if (['REJECTED', 'FAILED', 'CANCELLED'].includes(w.status)) {
        const relLed = w.settlement_transaction_id
          ? this.db
              .prepare("SELECT id FROM wallet_ledger WHERE id = ? AND entry_type = 'WITHDRAWAL_RELEASE' AND status = 'COMPLETED'")
              .get(w.settlement_transaction_id)
          : null;
        if (!relLed) {
          discrepancies.push({
            id: `disc-wd-rel-${w.id}`,
            category: 'WITHDRAWAL_SETTLEMENT',
            severity: 'critical',
            code: 'MISSING_WITHDRAWAL_RELEASE',
            entityType: 'withdrawal',
            entityId: w.id,
            userId: w.user_id,
            expected: 'Completed WITHDRAWAL_RELEASE ledger row',
            actual: String(w.settlement_transaction_id || 'NULL'),
            description: `${w.status} withdrawal ${w.id} is missing its reserved-balance release ledger entry.`,
            recommendedAction: 'Inspect reserved balance release history.',
          });
        }
      }
    }

    // 3. Deposits vs Ledger & Phase 1 integrity checks
    const deposits = this.db
      .prepare(
        `SELECT id, player_id, deposit_status, processing_status, verification_status,
                wallet_ledger_id, declared_amount_minor, verified_amount_minor,
                settlement_matched, settlement_ambiguous, manual_review_status
         FROM telebirr_deposits`
      )
      .all() as any[];
    for (const d of deposits) {
      if (d.processing_status === 'credited') {
        const ledExists = d.wallet_ledger_id
          ? this.db.prepare("SELECT id FROM wallet_ledger WHERE id = ? AND status = 'COMPLETED'").get(d.wallet_ledger_id)
          : null;
        if (!d.wallet_ledger_id || !ledExists) {
          discrepancies.push({
            id: `disc-dep-${d.id}`,
            category: 'DEPOSIT_RESERVATION',
            severity: 'critical',
            code: 'CREDITED_DEPOSIT_MISSING_LEDGER',
            entityType: 'deposit',
            entityId: d.id,
            userId: d.player_id,
            expected: 'Linked COMPLETED wallet_ledger row',
            actual: String(d.wallet_ledger_id || 'NULL'),
            description: `Deposit ${d.id} marked credited without a valid linked ledger entry.`,
            recommendedAction: 'Reconcile deposit against wallet_ledger.',
          });
        }
      }
      if (d.processing_status === 'credited' && d.manual_review_status !== 'AUDITED_EXCEPTION_APPROVED') {
        if (d.deposit_status && d.deposit_status !== 'VERIFIED') {
          discrepancies.push({
            id: `disc-dep-stat-${d.id}`,
            category: 'DEPOSIT_RESERVATION',
            severity: 'critical',
            code: 'NON_VERIFIED_DEPOSIT_CREDITED',
            entityType: 'deposit',
            entityId: d.id,
            userId: d.player_id,
            expected: 'VERIFIED',
            actual: String(d.deposit_status),
            description: `Deposit ${d.id} was credited despite non-VERIFIED status (${d.deposit_status}).`,
            recommendedAction: 'Audit deposit credit immediately.',
          });
        }
        if (
          d.verified_amount_minor !== null &&
          Number(d.verified_amount_minor) !== Number(d.declared_amount_minor)
        ) {
          discrepancies.push({
            id: `disc-dep-amt-${d.id}`,
            category: 'DEPOSIT_RESERVATION',
            severity: 'critical',
            code: 'MISMATCHED_AMOUNT_CREDITED',
            entityType: 'deposit',
            entityId: d.id,
            userId: d.player_id,
            expected: String(d.declared_amount_minor),
            actual: String(d.verified_amount_minor),
            description: `Deposit ${d.id} was credited despite declared vs verified amount mismatch.`,
            recommendedAction: 'Audit mismatched deposit credit.',
          });
        }
      }
    }

    // 4. Bingo Prizes vs Ledger duplicate check
    const dupPrizeRows = this.db
      .prepare(
        `SELECT reference_id, COUNT(*) AS cnt
         FROM wallet_ledger
         WHERE entry_type IN ('BINGO_PRIZE', 'prize_payout') AND status = 'COMPLETED'
         GROUP BY reference_id
         HAVING COUNT(*) > 1`
      )
      .all() as any[];

    for (const p of dupPrizeRows) {
      discrepancies.push({
        id: `disc-dup-prize-${p.reference_id}`,
        category: 'BINGO_PRIZE',
        severity: 'critical',
        code: 'DUPLICATE_PRIZE_PAYOUT',
        entityType: 'prize',
        entityId: p.reference_id,
        expected: '1 payout per winnerId',
        actual: `${p.cnt} payouts`,
        description: `Winner ${p.reference_id} received ${p.cnt} duplicate Bingo prize ledger credits.`,
        recommendedAction: 'Audit duplicate Bingo prize credits immediately.',
      });
    }

    const prizesCount = (this.db.prepare("SELECT COUNT(*) AS cnt FROM wallet_ledger WHERE entry_type IN ('BINGO_PRIZE', 'prize_payout')").get() as any)?.cnt ?? 0;

    const countByCat = (cat: ReconciliationDiscrepancy['category']) =>
      discrepancies.filter((d) => d.category === cat).length;

    const criticalCount = discrepancies.filter((d) => d.severity === 'critical').length;
    const warningCount = discrepancies.filter((d) => d.severity === 'warning').length;

    const report: ReconciliationReport = {
      id: `rec-${Date.now()}`,
      generatedAt: Date.now(),
      checkedExternalReservations: checkExternalReservations,
      overallStatus: discrepancies.length === 0 ? 'CLEAN' : 'DISCREPANCIES_FOUND',
      totalDiscrepancies: discrepancies.length,
      criticalCount,
      warningCount,
      domains: {
        walletsVsLedger: {
          checkedCount: users.length,
          discrepancyCount: countByCat('WALLET_LEDGER'),
          status: countByCat('WALLET_LEDGER') === 0 ? 'CLEAN' : 'DISCREPANCIES_FOUND',
        },
        depositsVsReservations: {
          checkedCount: deposits.length,
          discrepancyCount: countByCat('DEPOSIT_RESERVATION'),
          status: countByCat('DEPOSIT_RESERVATION') === 0 ? 'CLEAN' : 'DISCREPANCIES_FOUND',
        },
        prizesVsLedger: {
          checkedCount: Number(prizesCount),
          discrepancyCount: countByCat('BINGO_PRIZE'),
          status: countByCat('BINGO_PRIZE') === 0 ? 'CLEAN' : 'DISCREPANCIES_FOUND',
        },
        withdrawalsVsReserved: {
          checkedCount: wdChecked,
          discrepancyCount: countByCat('WITHDRAWAL_SETTLEMENT'),
          status: countByCat('WITHDRAWAL_SETTLEMENT') === 0 ? 'CLEAN' : 'DISCREPANCIES_FOUND',
        },
      },
      discrepancies,
    };

    if (emitAdminAlert && report.overallStatus === 'DISCREPANCIES_FOUND') {
      safeEmitFinancialNotification({
        audience: 'admin',
        category: 'RECONCILIATION',
        eventType: 'ADMIN_RECONCILIATION_DISCREPANCY',
        severity: report.criticalCount > 0 ? 'critical' : 'warning',
        title: `Reconciliation detected ${report.totalDiscrepancies} discrepancy(ies)`,
        message: `Financial reconciliation ${report.id} found ${report.totalDiscrepancies} discrepancy(ies) (${report.criticalCount} critical, ${report.warningCount} warning). Wallet balances remain unmodified for manual audit.`,
        relatedEntityType: 'reconciliation',
        relatedEntityId: report.id,
        referenceId: report.id,
        metadata: {
          totalDiscrepancies: report.totalDiscrepancies,
          criticalCount: report.criticalCount,
          warningCount: report.warningCount,
        },
        dedupeKey: `admin:recon:${report.id}`,
      });
    }

    return report;
  }

  listFinancialAuditLogs(
    options?:
      | number
      | {
          limit?: number;
          search?: string;
          severity?: string;
          action?: string;
          from?: number;
          to?: number;
        }
  ) {
    const opts = typeof options === 'number' ? { limit: options } : options || {};
    const limit = Math.min(1000, Math.max(1, Number(opts.limit || 250)));

    const where: string[] = [];
    const params: unknown[] = [];

    if (opts.from && Number.isFinite(opts.from)) {
      where.push('pae.created_at >= ?');
      params.push(opts.from);
    }
    if (opts.to && Number.isFinite(opts.to)) {
      where.push('pae.created_at <= ?');
      params.push(opts.to);
    }
    if (opts.action && opts.action !== 'ALL') {
      where.push('pae.event_type = ?');
      params.push(opts.action);
    }
    if (opts.search && opts.search.trim()) {
      const q = `%${opts.search.trim()}%`;
      where.push(
        '(pae.event_type LIKE ? OR pae.details LIKE ? OR COALESCE(pae.actor_id, \'\') LIKE ? OR COALESCE(u.display_name, \'\') LIKE ? OR COALESCE(pae.deposit_id, \'\') LIKE ? OR COALESCE(pae.metadata, \'\') LIKE ?)'
      );
      params.push(q, q, q, q, q, q);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const rows = this.db
      .prepare(
        `SELECT pae.*, COALESCE(u.display_name, pae.actor_id, 'System') AS actor_name,
                td.player_id AS dep_player_id,
                td.declared_amount_minor AS dep_declared_minor,
                td.verified_amount_minor AS dep_verified_minor,
                td.transaction_reference AS dep_ref
         FROM payment_audit_events pae
         LEFT JOIN users u ON u.id = pae.actor_id
         LEFT JOIN telebirr_deposits td ON td.id = pae.deposit_id
         ${whereSql}
         ORDER BY pae.created_at DESC
         LIMIT ?`
      )
      .all(...params, limit) as any[];

    const userLookup = new Map<string, { displayName: string; username: string }>();
    const userRows = this.db.prepare('SELECT id, username, display_name FROM users').all() as Array<{
      id: string;
      username: string;
      display_name: string;
    }>;
    for (const u of userRows) {
      userLookup.set(u.id, { displayName: u.display_name, username: u.username });
    }

    const mapped = rows.map((r) => {
      const meta = parseJsonSafe<Record<string, unknown>>(r.metadata, {});
      const isCrit =
        r.event_type.includes('EXCEPTION') ||
        r.event_type.includes('MISMATCH') ||
        r.event_type.includes('CRITICAL') ||
        r.event_type.includes('MANIPULATED') ||
        r.event_type.includes('ESCALAT');
      const isWarn =
        r.event_type.includes('REJECT') ||
        r.event_type.includes('FAIL') ||
        r.event_type.includes('ADJUST') ||
        r.event_type.includes('STATUS_UPDATED') ||
        r.event_type.includes('RESTRICTION') ||
        r.event_type.includes('SETTINGS_UPDATED') ||
        r.event_type.includes('FLAG');

      const affectedPlayerId =
        (typeof meta?.userId === 'string' && meta.userId) ||
        (typeof meta?.playerId === 'string' && meta.playerId) ||
        (typeof r.dep_player_id === 'string' && r.dep_player_id) ||
        (r.actor_role === 'player' && r.actor_id ? String(r.actor_id) : undefined);

      const affectedUser = affectedPlayerId ? userLookup.get(affectedPlayerId) : undefined;
      const amountETBRaw =
        meta?.amountETB ??
        meta?.verifiedAmountETB ??
        meta?.declaredAmountETB ??
        (r.dep_verified_minor != null
          ? minorToEtb(r.dep_verified_minor)
          : r.dep_declared_minor != null
          ? minorToEtb(r.dep_declared_minor)
          : undefined);
      const amountETB =
        typeof amountETBRaw === 'number' && Number.isFinite(amountETBRaw)
          ? amountETBRaw
          : typeof amountETBRaw === 'string' && Number.isFinite(Number(amountETBRaw))
          ? Number(amountETBRaw)
          : undefined;

      const numOrUndef = (v: unknown) =>
        typeof v === 'number' && Number.isFinite(v)
          ? v
          : typeof v === 'string' && v !== '' && Number.isFinite(Number(v))
          ? Number(v)
          : undefined;

      const reason =
        (typeof meta?.reason === 'string' && meta.reason) ||
        (typeof r.details === 'string' ? r.details : undefined);

      const referenceId =
        (typeof meta?.referenceId === 'string' && meta.referenceId) ||
        (typeof meta?.outgoingPaymentRef === 'string' && meta.outgoingPaymentRef) ||
        (typeof r.dep_ref === 'string' && r.dep_ref) ||
        r.deposit_id ||
        (meta?.withdrawalId as string) ||
        undefined;

      const severity = (isCrit ? 'critical' : isWarn ? 'warning' : 'info') as 'info' | 'warning' | 'critical';

      return {
        id: r.id,
        timestamp: Number(r.created_at),
        actorId: r.actor_id || 'system',
        actorName: r.actor_name || 'System',
        actorRole: (r.actor_role === 'admin' || r.actor_role === 'player' ? r.actor_role : 'system') as
          | 'admin'
          | 'host'
          | 'system'
          | 'player',
        action: r.event_type,
        entityType: r.deposit_id ? 'deposit' : String(meta?.withdrawalId ? 'withdrawal' : 'wallet'),
        entityId: r.deposit_id || (meta?.withdrawalId as string) || affectedPlayerId || undefined,
        affectedPlayerId: affectedPlayerId || undefined,
        affectedPlayerName: affectedUser?.displayName || undefined,
        affectedPlayerUsername: affectedUser?.username || undefined,
        amountETB,
        reason,
        previousBalanceETB: numOrUndef(meta?.previousBalance),
        newBalanceETB: numOrUndef(meta?.newBalance),
        previousReservedETB: numOrUndef(meta?.previousReserved),
        newReservedETB: numOrUndef(meta?.newReserved),
        referenceId,
        details: r.details,
        severity,
      };
    });

    if (opts.severity && opts.severity !== 'ALL') {
      return mapped.filter((m) => m.severity === opts.severity);
    }
    return mapped;
  }

  // =========================================================================
  // PHASE 2 & 6: FRAUD DETECTION, RATE LIMITS & TEMPORARY FINANCIAL RESTRICTIONS
  // =========================================================================

  private resolveAndExpireRestrictionInTx(userRow: any, now: number = Date.now()): PlayerRiskRestrictionInfo {
    const validScopes: FinancialRestrictionScope[] = ['NONE', 'DEPOSIT', 'WITHDRAWAL', 'BOTH'];
    let scope: FinancialRestrictionScope = validScopes.includes(userRow?.restriction_scope)
      ? userRow.restriction_scope
      : 'NONE';

    if (scope === 'NONE' && userRow?.deposit_cooldown_until) {
      scope = 'DEPOSIT';
    }

    let expiresAt: number | null = null;
    if (scope !== 'NONE') {
      if (userRow?.restriction_until !== null && userRow?.restriction_until !== undefined) {
        expiresAt = Number(userRow.restriction_until);
      } else if (
        (scope === 'DEPOSIT' || scope === 'BOTH') &&
        userRow?.deposit_cooldown_until !== null &&
        userRow?.deposit_cooldown_until !== undefined
      ) {
        expiresAt = Number(userRow.deposit_cooldown_until);
      }
    }

    const reason: string | undefined =
      userRow?.restriction_reason || userRow?.deposit_cooldown_reason || undefined;

    if (scope !== 'NONE' && expiresAt !== null && Number.isFinite(expiresAt) && expiresAt <= now) {
      this.db
        .prepare(
          `UPDATE users
           SET restriction_scope = 'NONE',
               restriction_until = NULL,
               restriction_reason = NULL,
               restriction_updated_at = ?,
               deposit_cooldown_until = NULL,
               deposit_cooldown_reason = NULL,
               updated_at = ?
           WHERE id = ?`
        )
        .run(now, now, userRow.id);

      recordPaymentAuditEvent({
        actorId: userRow.restriction_by || 'system',
        actorRole: 'system',
        eventType: 'PLAYER_RESTRICTION_EXPIRED',
        details: `Temporary ${scope} restriction expired automatically for @${userRow.username || userRow.id}.`,
        metadata: {
          userId: userRow.id,
          previousScope: scope,
          previousReason: reason || null,
          expiredAt: expiresAt,
          reason: 'Temporary financial restriction expired automatically',
        },
        severity: 'info',
      });

      scope = 'NONE';
      expiresAt = null;
    }

    return {
      scope,
      reason: scope === 'NONE' ? undefined : reason,
      expiresAt: scope === 'NONE' ? null : expiresAt,
      appliedBy: scope === 'NONE' ? undefined : userRow?.restriction_by || undefined,
      updatedAt: userRow?.restriction_updated_at ? Number(userRow.restriction_updated_at) : undefined,
      isEscalated: Boolean(userRow?.risk_escalated),
      escalationReason: userRow?.risk_escalated ? userRow?.risk_escalation_reason || undefined : undefined,
      escalatedAt: userRow?.risk_escalated && userRow?.risk_escalated_at ? Number(userRow.risk_escalated_at) : undefined,
      escalatedBy: userRow?.risk_escalated ? userRow?.risk_escalated_by || undefined : undefined,
    };
  }

  getPlayerRiskRestriction(userId: string): PlayerRiskRestrictionInfo {
    const row = this.db
      .prepare(
        `SELECT id, username, deposit_cooldown_until, deposit_cooldown_reason,
                restriction_scope, restriction_until, restriction_reason, restriction_by, restriction_updated_at,
                risk_escalated, risk_escalation_reason, risk_escalated_by, risk_escalated_at
         FROM users WHERE id = ?`
      )
      .get(userId) as any;
    if (!row) {
      return { scope: 'NONE', expiresAt: null, isEscalated: false };
    }
    return this.resolveAndExpireRestrictionInTx(row, Date.now());
  }

  getPlayerDepositAllowance(userId: string) {
    const settings = this.getPaymentSettings();
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const startOfDayMs = startOfDay.getTime();

    const completedTodayRow = this.db
      .prepare(
        `SELECT COALESCE(SUM(amount_minor), 0) AS total_minor
         FROM wallet_ledger
         WHERE user_id = ? AND entry_type IN ('DEPOSIT', 'telebirr_deposit') AND status = 'COMPLETED' AND created_at >= ?`
      )
      .get(userId, startOfDayMs) as { total_minor: number };

    const pendingTodayRow = this.db
      .prepare(
        `SELECT COALESCE(SUM(declared_amount_minor), 0) AS total_minor
         FROM telebirr_deposits
         WHERE player_id = ?
           AND deposit_status = 'PENDING'
           AND processing_status != 'credited'
           AND wallet_ledger_id IS NULL
           AND submitted_at >= ?`
      )
      .get(userId, startOfDayMs) as { total_minor: number };

    const completedEtb = minorToEtb(Number(completedTodayRow?.total_minor ?? 0));
    const pendingEtb = minorToEtb(Number(pendingTodayRow?.total_minor ?? 0));
    const dailyUsedETB = roundMoney(completedEtb + pendingEtb);
    const dailyRemainingETB = roundMoney(Math.max(0, settings.dailyDepositLimitETB - dailyUsedETB));
    const restriction = this.getPlayerRiskRestriction(userId);

    return {
      depositsEnabled: settings.depositsEnabled,
      telebirrEnabled: settings.telebirrEnabled,
      cbeEnabled: settings.cbeEnabled,
      minDepositETB: settings.minDepositETB,
      maxDepositETB: settings.maxDepositETB,
      dailyLimitETB: settings.dailyDepositLimitETB,
      dailyUsedETB,
      dailyRemainingETB,
      pendingDepositsETB: roundMoney(pendingEtb),
      restriction,
    };
  }

  getPlayerWithdrawalAllowance(userId: string) {
    const settings = this.getPaymentSettings();
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const startOfDayMs = startOfDay.getTime();

    const dailyRow = this.db
      .prepare(
        `SELECT COALESCE(SUM(amount_minor), 0) AS total_minor
         FROM withdrawal_requests
         WHERE user_id = ? AND created_at >= ? AND status NOT IN ('REJECTED', 'FAILED', 'CANCELLED')`
      )
      .get(userId, startOfDayMs) as { total_minor: number };

    const pendingRow = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt, COALESCE(SUM(amount_minor), 0) AS total_minor
         FROM withdrawal_requests
         WHERE user_id = ? AND status IN ('PENDING', 'UNDER_REVIEW', 'APPROVED', 'PROCESSING_PAYMENT')`
      )
      .get(userId) as { cnt: number; total_minor: number };

    const dailyUsedETB = roundMoney(minorToEtb(Number(dailyRow?.total_minor ?? 0)));
    const dailyRemainingETB = roundMoney(Math.max(0, settings.dailyWithdrawalLimitETB - dailyUsedETB));
    const restriction = this.getPlayerRiskRestriction(userId);

    return {
      withdrawalsEnabled: settings.withdrawalsEnabled,
      minWithdrawalETB: settings.minWithdrawalETB,
      maxWithdrawalETB: settings.maxWithdrawalETB,
      dailyLimitETB: settings.dailyWithdrawalLimitETB,
      dailyUsedETB,
      dailyRemainingETB,
      pendingWithdrawalsCount: Number(pendingRow?.cnt ?? 0),
      pendingWithdrawalsETB: minorToEtb(pendingRow?.total_minor ?? 0),
      restriction,
    };
  }

  getPlayerDepositCooldown(userId: string): {
    restricted: boolean;
    cooldownUntil: number | null;
    reason: string | null;
    remainingSeconds: number;
  } {
    const restriction = this.getPlayerRiskRestriction(userId);
    const now = Date.now();
    if (restriction.scope === 'DEPOSIT' || restriction.scope === 'BOTH') {
      const until = restriction.expiresAt ?? null;
      return {
        restricted: true,
        cooldownUntil: until,
        reason: restriction.reason || null,
        remainingSeconds: until && until > now ? Math.max(1, Math.ceil((until - now) / 1000)) : 0,
      };
    }
    return { restricted: false, cooldownUntil: null, reason: null, remainingSeconds: 0 };
  }

  recordFraudAlert(params: {
    playerId?: string | null;
    depositId?: string | null;
    provider?: string | null;
    transactionReference?: string | null;
    alertType: FraudAlertType;
    severity: FraudAlertSeverity;
    riskScore: number;
    reason: string;
    metadata?: Record<string, unknown>;
  }): FraudAlertRecord {
    const now = Date.now();
    const id = `frd-${crypto.randomUUID()}`;
    const provNorm = params.provider ? (String(params.provider).toUpperCase() === 'CBE' ? 'CBE' : 'TELEBIRR') : null;
    const score = Math.max(0, Math.min(100, Math.round(params.riskScore)));

    this.db
      .prepare(
        `INSERT INTO fraud_alerts (
          id, player_id, deposit_id, provider, transaction_reference,
          alert_type, severity, status, risk_score, reason, metadata_json,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        params.playerId ?? null,
        params.depositId ?? null,
        provNorm,
        params.transactionReference ?? null,
        params.alertType,
        params.severity,
        score,
        params.reason,
        params.metadata ? JSON.stringify(params.metadata) : null,
        now,
        now
      );

    if (params.playerId && (params.severity === 'high' || params.severity === 'critical')) {
      this.db
        .prepare('UPDATE users SET deposit_risk_flag = 1, updated_at = ? WHERE id = ?')
        .run(now, params.playerId);
    }

    const alertTitleMap: Record<FraudAlertType, string> = {
      REPEATED_INVALID_REF: 'Repeated invalid or failed deposit references',
      CROSS_ACCOUNT_DUPLICATE: 'Cross-account duplicate transaction reference',
      RATE_LIMIT_EXCEEDED: 'Deposit verification rate limit exceeded',
      RECEIVER_MISMATCH: 'Deposit receiver account mismatch',
      AMOUNT_MISMATCH: 'Deposit amount mismatch detected',
      UNUSUAL_PATTERN: 'Unusual financial activity detected',
      HIGH_FREQUENCY: 'High-frequency transaction burst detected',
      SUSPICIOUS_WITHDRAWAL_PATTERN: 'Suspicious rapid deposit-to-withdrawal pattern',
      MANIPULATED_REQUEST: 'Suspicious or unauthorized request blocked',
    };

    safeEmitFinancialNotification({
      audience: 'admin',
      category: 'FRAUD_ALERT',
      eventType: `ADMIN_FRAUD_${params.alertType}`,
      severity:
        params.severity === 'critical' || params.severity === 'high' ? 'critical' : 'warning',
      title: alertTitleMap[params.alertType] || `Fraud alert: ${params.alertType}`,
      message: `${params.reason}${params.playerId ? ` (Player: ${params.playerId})` : ''}${params.transactionReference ? ` [Ref: ${params.transactionReference}]` : ''}`,
      relatedEntityType: params.depositId ? 'deposit' : 'fraud_alert',
      relatedEntityId: params.depositId || id,
      referenceId: params.transactionReference || id,
      metadata: {
        alertId: id,
        alertType: params.alertType,
        riskScore: score,
        playerId: params.playerId ?? null,
        provider: provNorm,
      },
      dedupeKey: `admin:fraud:${id}`,
    });

    return {
      id,
      playerId: params.playerId || undefined,
      depositId: params.depositId || undefined,
      provider: provNorm || undefined,
      transactionReference: params.transactionReference || undefined,
      alertType: params.alertType,
      severity: params.severity,
      status: 'OPEN',
      riskScore: score,
      reason: params.reason,
      metadata: params.metadata,
      createdAt: now,
      updatedAt: now,
    };
  }

  recordManipulatedRequestAlert(params: {
    playerId?: string | null;
    provider?: string | null;
    transactionReference?: string | null;
    endpoint: string;
    reason: string;
    metadata?: Record<string, unknown>;
  }): FraudAlertRecord {
    const alert = this.recordFraudAlert({
      playerId: params.playerId ?? null,
      provider: params.provider ?? null,
      transactionReference: params.transactionReference ?? null,
      alertType: 'MANIPULATED_REQUEST',
      severity: 'critical',
      riskScore: 90,
      reason: `[${params.endpoint}] ${params.reason}`,
      metadata: { endpoint: params.endpoint, ...(params.metadata || {}) },
    });

    recordPaymentAuditEvent({
      actorId: params.playerId ?? 'anonymous',
      actorRole: params.playerId ? 'player' : 'system',
      eventType: 'MANIPULATED_REQUEST_BLOCKED',
      details: `[${params.endpoint}] ${params.reason}`,
      metadata: { alertId: alert.id, ...(params.metadata || {}) },
      severity: 'critical',
    });

    return alert;
  }

  private evaluateFraudSignalsForAttempt(params: {
    depositRow: any;
    depositStatus: Phase1DepositStatus;
    failureReason: string | null;
    duplicateOwnerId?: string | null;
  }): void {
    const dep = params.depositRow;
    if (!dep) return;

    const now = Date.now();
    const hourAgo = now - 3_600_000;
    const settings = this.getPaymentSettings();
    const invalidThreshold = Number(settings.invalidRefThreshold ?? 4);
    const mismatchThreshold = Number(settings.mismatchThreshold ?? 3);
    const unusualAmountMinor = etbToMinor(Number(settings.unusualAmountThresholdETB ?? 10000));
    const cooldownMin = Number(settings.tempRestrictionMinutes ?? 15);
    const providerUpper = String(dep.provider || '').toUpperCase() === 'CBE' ? 'CBE' : 'TELEBIRR';

    if (params.depositStatus === 'DUPLICATE' && params.duplicateOwnerId && params.duplicateOwnerId !== dep.player_id) {
      this.recordFraudAlert({
        playerId: dep.player_id,
        depositId: dep.id,
        provider: providerUpper,
        transactionReference: dep.transaction_reference,
        alertType: 'CROSS_ACCOUNT_DUPLICATE',
        severity: 'high',
        riskScore: 85,
        reason: `Cross-account duplicate detected during verification: reference '${dep.transaction_reference}' belongs to ${params.duplicateOwnerId}.`,
        metadata: { existingOwnerId: params.duplicateOwnerId },
      });
    } else if (params.depositStatus === 'AMOUNT_MISMATCH') {
      const mmRow = this.db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM telebirr_deposits
           WHERE player_id = ? AND deposit_status IN ('AMOUNT_MISMATCH', 'RECEIVER_MISMATCH') AND submitted_at >= ?`
        )
        .get(dep.player_id, hourAgo) as { cnt: number };
      const cnt = Number(mmRow?.cnt ?? 1);
      this.recordFraudAlert({
        playerId: dep.player_id,
        depositId: dep.id,
        provider: providerUpper,
        transactionReference: dep.transaction_reference,
        alertType: 'AMOUNT_MISMATCH',
        severity: cnt >= mismatchThreshold ? 'high' : 'low',
        riskScore: cnt >= mismatchThreshold ? 70 : 30,
        reason: params.failureReason || `Amount mismatch for ${providerUpper} ref ${dep.transaction_reference}.`,
        metadata: {
          declaredAmountETB: minorToEtb(dep.declared_amount_minor),
          verifiedAmountETB: dep.verified_amount_minor ? minorToEtb(dep.verified_amount_minor) : null,
          mismatchesLast1h: cnt,
        },
      });
      if (cnt >= mismatchThreshold) {
        const until = now + cooldownMin * 60_000;
        const cooldownReason = `Repeated amount/receiver mismatches (${cnt} in 1h)`;
        this.db
          .prepare(
            `UPDATE users
             SET deposit_cooldown_until = ?,
                 deposit_cooldown_reason = ?,
                 restriction_scope = CASE WHEN restriction_scope = 'WITHDRAWAL' THEN 'BOTH' ELSE 'DEPOSIT' END,
                 restriction_until = ?,
                 restriction_reason = ?,
                 restriction_by = 'system',
                 restriction_updated_at = ?,
                 deposit_risk_flag = 1,
                 updated_at = ?
             WHERE id = ?`
          )
          .run(until, cooldownReason, until, cooldownReason, now, now, dep.player_id);
      }
    } else if (params.depositStatus === 'RECEIVER_MISMATCH') {
      const mmRow = this.db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM telebirr_deposits
           WHERE player_id = ? AND deposit_status IN ('AMOUNT_MISMATCH', 'RECEIVER_MISMATCH') AND submitted_at >= ?`
        )
        .get(dep.player_id, hourAgo) as { cnt: number };
      const cnt = Number(mmRow?.cnt ?? 1);
      this.recordFraudAlert({
        playerId: dep.player_id,
        depositId: dep.id,
        provider: providerUpper,
        transactionReference: dep.transaction_reference,
        alertType: 'RECEIVER_MISMATCH',
        severity: cnt >= mismatchThreshold ? 'high' : 'medium',
        riskScore: cnt >= mismatchThreshold ? 80 : 55,
        reason: params.failureReason || `Receiving account mismatch for ${providerUpper} ref ${dep.transaction_reference}.`,
        metadata: {
          expectedReceivingAccount: dep.receiving_account_number,
          verifiedReceiverAccount: dep.receiver_account,
          mismatchesLast1h: cnt,
        },
      });
      if (cnt >= mismatchThreshold) {
        const until = now + cooldownMin * 60_000;
        const cooldownReason = `Repeated receiver/amount mismatches (${cnt} in 1h)`;
        this.db
          .prepare(
            `UPDATE users
             SET deposit_cooldown_until = ?,
                 deposit_cooldown_reason = ?,
                 restriction_scope = CASE WHEN restriction_scope = 'WITHDRAWAL' THEN 'BOTH' ELSE 'DEPOSIT' END,
                 restriction_until = ?,
                 restriction_reason = ?,
                 restriction_by = 'system',
                 restriction_updated_at = ?,
                 deposit_risk_flag = 1,
                 updated_at = ?
             WHERE id = ?`
          )
          .run(until, cooldownReason, until, cooldownReason, now, now, dep.player_id);
      }
    } else if (params.depositStatus === 'FAILED' || params.depositStatus === 'REJECTED') {
      const failRow = this.db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM telebirr_deposits
           WHERE player_id = ? AND deposit_status IN ('FAILED', 'REJECTED') AND submitted_at >= ?`
        )
        .get(dep.player_id, hourAgo) as { cnt: number };
      const failCnt = Number(failRow?.cnt ?? 1);
      if (failCnt >= invalidThreshold) {
        const until = now + cooldownMin * 60_000;
        const cooldownReason = `Repeated invalid/failed transaction references (${failCnt} in 1h)`;
        this.db
          .prepare(
            `UPDATE users
             SET deposit_cooldown_until = ?,
                 deposit_cooldown_reason = ?,
                 restriction_scope = CASE WHEN restriction_scope = 'WITHDRAWAL' THEN 'BOTH' ELSE 'DEPOSIT' END,
                 restriction_until = ?,
                 restriction_reason = ?,
                 restriction_by = 'system',
                 restriction_updated_at = ?,
                 deposit_risk_flag = 1,
                 updated_at = ?
             WHERE id = ?`
          )
          .run(until, cooldownReason, until, cooldownReason, now, now, dep.player_id);
        this.recordFraudAlert({
          playerId: dep.player_id,
          depositId: dep.id,
          provider: providerUpper,
          transactionReference: dep.transaction_reference,
          alertType: 'REPEATED_INVALID_REF',
          severity: 'high',
          riskScore: 75,
          reason: `Player accumulated ${failCnt} invalid or failed verification attempts within 1 hour; ${cooldownMin}m temporary deposit restriction applied.`,
          metadata: {
            failedAttemptsLast1h: failCnt,
            threshold: invalidThreshold,
            cooldownUntil: until,
          },
        });
      }
    }

    // Unusual deposit pattern detection (unusually large amount or rapid burst)
    const declaredMinor = Number(dep.declared_amount_minor || 0);
    const burstRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM telebirr_deposits WHERE player_id = ? AND submitted_at >= ?')
      .get(dep.player_id, now - 10 * 60_000) as { cnt: number };
    const burstCnt = Number(burstRow?.cnt ?? 0);

    if (declaredMinor >= unusualAmountMinor || burstCnt >= 5) {
      const reasonParts: string[] = [];
      if (declaredMinor >= unusualAmountMinor) {
        reasonParts.push(
          `High-value deposit attempt (${minorToEtb(declaredMinor).toFixed(2)} ETB >= threshold ${minorToEtb(unusualAmountMinor).toFixed(2)} ETB)`
        );
      }
      if (burstCnt >= 5) {
        reasonParts.push(`Rapid deposit velocity spike (${burstCnt} attempts in 10 minutes)`);
      }
      this.recordFraudAlert({
        playerId: dep.player_id,
        depositId: dep.id,
        provider: providerUpper,
        transactionReference: dep.transaction_reference,
        alertType: 'UNUSUAL_PATTERN',
        severity: burstCnt >= 5 ? 'high' : 'medium',
        riskScore: burstCnt >= 5 ? 65 : 45,
        reason: reasonParts.join(' · '),
        metadata: {
          declaredAmountETB: minorToEtb(declaredMinor),
          attempts10m: burstCnt,
          depositStatus: params.depositStatus,
        },
      });
    }
  }

  applyPlayerFinancialRestriction(params: {
    userId: string;
    scope: 'DEPOSIT' | 'WITHDRAWAL' | 'BOTH';
    reason: string;
    expiresAt?: number | string | null;
    durationMinutes?: number | null;
    confirmAction?: boolean;
    admin: WalletActor;
  }) {
    if (params.confirmAction !== true) {
      throw new AdminWalletError('Explicit admin confirmation is required to restrict player financial actions.', 400, 'CONFIRMATION_REQUIRED');
    }
    const scope = String(params.scope || '').toUpperCase() as 'DEPOSIT' | 'WITHDRAWAL' | 'BOTH';
    if (!['DEPOSIT', 'WITHDRAWAL', 'BOTH'].includes(scope)) {
      throw new AdminWalletError('Restriction scope must be DEPOSIT, WITHDRAWAL, or BOTH.', 400, 'INVALID_RESTRICTION_SCOPE');
    }
    const cleanReason = String(params.reason || '').trim();
    if (cleanReason.length < 3) {
      throw new AdminWalletError('A mandatory reason (at least 3 characters) is required.', 400, 'REASON_REQUIRED');
    }

    const user = this.db.prepare('SELECT * FROM users WHERE id = ?').get(params.userId) as any;
    if (!user) {
      throw new AdminWalletError(`Player '${params.userId}' not found.`, 404, 'USER_NOT_FOUND');
    }

    const now = Date.now();
    let until: number | null = null;
    if (params.expiresAt !== undefined && params.expiresAt !== null && params.expiresAt !== '') {
      const parsed = typeof params.expiresAt === 'number' ? params.expiresAt : Number(params.expiresAt);
      if (!Number.isFinite(parsed) || parsed <= now) {
        throw new AdminWalletError('Expiration timestamp must be a valid future date/time.', 400, 'INVALID_EXPIRATION');
      }
      until = Math.round(parsed);
    } else if (params.durationMinutes !== undefined && params.durationMinutes !== null) {
      const mins = Math.round(Number(params.durationMinutes));
      if (!Number.isFinite(mins) || mins < 1 || mins > 43200) {
        throw new AdminWalletError('Duration minutes must be between 1 and 43200 (30 days), or omitted for manual removal.', 400, 'INVALID_EXPIRATION');
      }
      until = now + mins * 60_000;
    }

    const includesDeposit = scope === 'DEPOSIT' || scope === 'BOTH';

    this.db
      .prepare(
        `UPDATE users
         SET restriction_scope = ?,
             restriction_until = ?,
             restriction_reason = ?,
             restriction_by = ?,
             restriction_updated_at = ?,
             deposit_cooldown_until = ?,
             deposit_cooldown_reason = ?,
             deposit_risk_flag = 1,
             updated_at = ?
         WHERE id = ?`
      )
      .run(
        scope,
        until,
        cleanReason,
        params.admin.id,
        now,
        includesDeposit ? until : null,
        includesDeposit ? cleanReason : null,
        now,
        user.id
      );

    const expiryLabel = until ? `until ${new Date(until).toISOString()}` : 'until removed by an administrator';

    recordPaymentAuditEvent({
      actorId: params.admin.id,
      actorName: params.admin.displayName,
      actorRole: 'admin',
      eventType: 'PLAYER_RESTRICTION_APPLIED',
      details: `Applied temporary ${scope} restriction on @${user.username} (${expiryLabel}): ${cleanReason}`,
      metadata: {
        userId: user.id,
        scope,
        expiresAt: until,
        reason: cleanReason,
      },
      severity: 'warning',
    });

    safeEmitFinancialNotification({
      audience: 'player',
      recipientUserId: user.id,
      category: 'SYSTEM',
      eventType: 'PLAYER_FINANCIAL_RESTRICTION_APPLIED',
      severity: 'warning',
      title: `Temporary ${scope === 'BOTH' ? 'Deposit & Withdrawal' : scope === 'DEPOSIT' ? 'Deposit' : 'Withdrawal'} Restriction`,
      message: `Your account ${scope === 'BOTH' ? 'deposits and withdrawals' : scope === 'DEPOSIT' ? 'deposits' : 'withdrawals'} have been temporarily restricted ${expiryLabel}. Reason: ${cleanReason}`,
      relatedEntityType: 'wallet',
      relatedEntityId: user.id,
      metadata: { scope, expiresAt: until, reason: cleanReason },
      dedupeKey: `player:restrict:${user.id}:${now}`,
    });

    return this.listAdminWallets().find((w) => w.userId === user.id)!;
  }

  clearPlayerFinancialRestriction(params: {
    userId: string;
    reason: string;
    confirmAction?: boolean;
    admin: WalletActor;
  }) {
    if (params.confirmAction !== true) {
      throw new AdminWalletError('Explicit admin confirmation is required to remove a financial restriction.', 400, 'CONFIRMATION_REQUIRED');
    }
    const cleanReason = String(params.reason || '').trim();
    if (cleanReason.length < 3) {
      throw new AdminWalletError('A mandatory reason (at least 3 characters) is required.', 400, 'REASON_REQUIRED');
    }

    const user = this.db.prepare('SELECT * FROM users WHERE id = ?').get(params.userId) as any;
    if (!user) {
      throw new AdminWalletError(`Player '${params.userId}' not found.`, 404, 'USER_NOT_FOUND');
    }

    const now = Date.now();
    const prevScope = user.restriction_scope || (user.deposit_cooldown_until ? 'DEPOSIT' : 'NONE');
    const openAlertsRow = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM fraud_alerts WHERE player_id = ? AND status IN ('OPEN', 'UNDER_REVIEW', 'ESCALATED')")
      .get(user.id) as { cnt: number };
    const keepFlag = Number(openAlertsRow?.cnt ?? 0) > 0 || Boolean(user.risk_escalated) ? 1 : 0;

    this.db
      .prepare(
        `UPDATE users
         SET restriction_scope = 'NONE',
             restriction_until = NULL,
             restriction_reason = NULL,
             restriction_by = ?,
             restriction_updated_at = ?,
             deposit_cooldown_until = NULL,
             deposit_cooldown_reason = NULL,
             deposit_risk_flag = ?,
             updated_at = ?
         WHERE id = ?`
      )
      .run(params.admin.id, now, keepFlag, now, user.id);

    recordPaymentAuditEvent({
      actorId: params.admin.id,
      actorName: params.admin.displayName,
      actorRole: 'admin',
      eventType: 'PLAYER_RESTRICTION_REMOVED',
      details: `Removed ${prevScope} restriction on @${user.username}: ${cleanReason}`,
      metadata: {
        userId: user.id,
        previousScope: prevScope,
        reason: cleanReason,
      },
      severity: 'info',
    });

    safeEmitFinancialNotification({
      audience: 'player',
      recipientUserId: user.id,
      category: 'SYSTEM',
      eventType: 'PLAYER_FINANCIAL_RESTRICTION_REMOVED',
      severity: 'info',
      title: 'Financial Restriction Removed',
      message: `Your temporary financial restriction has been lifted by an administrator. Note: ${cleanReason}`,
      relatedEntityType: 'wallet',
      relatedEntityId: user.id,
      metadata: { previousScope: prevScope, reason: cleanReason },
      dedupeKey: `player:unrestrict:${user.id}:${now}`,
    });

    return this.listAdminWallets().find((w) => w.userId === user.id)!;
  }

  escalatePlayerRisk(params: {
    userId: string;
    reason: string;
    confirmAction?: boolean;
    alertId?: string;
    applyTempRestrictionScope?: 'DEPOSIT' | 'WITHDRAWAL' | 'BOTH';
    durationMinutes?: number | null;
    admin: WalletActor;
  }) {
    if (params.confirmAction !== true) {
      throw new AdminWalletError('Explicit admin confirmation is required to escalate a player account for manual risk review.', 400, 'CONFIRMATION_REQUIRED');
    }
    const cleanReason = String(params.reason || '').trim();
    if (cleanReason.length < 3) {
      throw new AdminWalletError('A mandatory escalation reason (at least 3 characters) is required.', 400, 'REASON_REQUIRED');
    }

    const user = this.db.prepare('SELECT * FROM users WHERE id = ?').get(params.userId) as any;
    if (!user) {
      throw new AdminWalletError(`Player '${params.userId}' not found.`, 404, 'USER_NOT_FOUND');
    }

    const now = Date.now();
    // Mark risk escalation without permanently banning the account
    this.db
      .prepare(
        `UPDATE users
         SET risk_escalated = 1,
             risk_escalation_reason = ?,
             risk_escalated_by = ?,
             risk_escalated_at = ?,
             deposit_risk_flag = 1,
             updated_at = ?
         WHERE id = ?`
      )
      .run(cleanReason, params.admin.id, now, now, user.id);

    if (params.alertId) {
      this.db
        .prepare(
          `UPDATE fraud_alerts
           SET status = 'ESCALATED', reviewed_by = ?, reviewed_at = ?, review_note = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(params.admin.id, now, cleanReason, now, params.alertId);
    }

    if (
      params.applyTempRestrictionScope &&
      ['DEPOSIT', 'WITHDRAWAL', 'BOTH'].includes(params.applyTempRestrictionScope)
    ) {
      this.applyPlayerFinancialRestriction({
        userId: user.id,
        scope: params.applyTempRestrictionScope,
        reason: `Escalation hold: ${cleanReason}`,
        durationMinutes: params.durationMinutes ?? 60,
        confirmAction: true,
        admin: params.admin,
      });
    }

    recordPaymentAuditEvent({
      actorId: params.admin.id,
      actorName: params.admin.displayName,
      actorRole: 'admin',
      eventType: 'PLAYER_RISK_ESCALATED',
      details: `Escalated @${user.username} for senior compliance review: ${cleanReason}`,
      metadata: {
        userId: user.id,
        alertId: params.alertId || null,
        reason: cleanReason,
      },
      severity: 'critical',
    });

    safeEmitFinancialNotification({
      audience: 'admin',
      category: 'FRAUD_ALERT',
      eventType: 'ADMIN_PLAYER_RISK_ESCALATED',
      severity: 'critical',
      title: `Risk Escalation: @${user.username}`,
      message: `${params.admin.displayName} escalated @${user.username} for compliance review. Reason: ${cleanReason}`,
      relatedEntityType: 'wallet',
      relatedEntityId: user.id,
      metadata: { userId: user.id, alertId: params.alertId || null, reason: cleanReason },
      dedupeKey: `admin:escalate:${user.id}:${now}`,
    });

    return this.listAdminWallets().find((w) => w.userId === user.id)!;
  }

  setPlayerDepositCooldown(params: {
    userId: string;
    minutes: number;
    reason?: string;
    admin: WalletActor;
  }) {
    const mins = Math.round(Number(params.minutes));
    if (!Number.isInteger(mins) || mins < 0 || mins > 43200) {
      throw new AdminWalletError('Cooldown minutes must be between 0 (clear) and 43200 (30 days).', 400);
    }
    if (mins === 0) {
      return this.clearPlayerFinancialRestriction({
        userId: params.userId,
        reason: (params.reason || '').trim() || 'Cleared temporary deposit restriction',
        confirmAction: true,
        admin: params.admin,
      });
    }
    return this.applyPlayerFinancialRestriction({
      userId: params.userId,
      scope: 'DEPOSIT',
      durationMinutes: mins,
      reason: (params.reason || '').trim() || `Administrator applied ${mins}-minute temporary deposit restriction`,
      confirmAction: true,
      admin: params.admin,
    });
  }

  reviewFraudAlert(params: {
    alertId: string;
    action: 'review' | 'escalate' | 'resolve' | 'dismiss';
    note?: string;
    confirmAction?: boolean;
    admin: WalletActor;
  }): FraudAlertRecord {
    const row = this.db.prepare('SELECT * FROM fraud_alerts WHERE id = ?').get(params.alertId) as any;
    if (!row) {
      throw new AdminWalletError(`Fraud alert '${params.alertId}' not found.`, 404);
    }
    if (params.action === 'escalate') {
      if (params.confirmAction !== true) {
        throw new AdminWalletError('Explicit confirmation is required to escalate a risk alert.', 400, 'CONFIRMATION_REQUIRED');
      }
      if ((params.note || '').trim().length < 3) {
        throw new AdminWalletError('A mandatory reason (at least 3 characters) is required when escalating an alert.', 400, 'REASON_REQUIRED');
      }
    }
    const nextStatus: FraudAlertStatus =
      params.action === 'resolve'
        ? 'RESOLVED'
        : params.action === 'dismiss'
        ? 'DISMISSED'
        : params.action === 'escalate'
        ? 'ESCALATED'
        : 'UNDER_REVIEW';
    const now = Date.now();
    const cleanNote = (params.note || '').trim() || `Marked ${nextStatus} by ${params.admin.displayName}`;

    this.db
      .prepare(
        `UPDATE fraud_alerts
         SET status = ?, reviewed_by = ?, reviewed_at = ?, review_note = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(nextStatus, params.admin.id, now, cleanNote, now, row.id);

    if (row.player_id && nextStatus === 'ESCALATED') {
      this.db
        .prepare(
          `UPDATE users
           SET risk_escalated = 1,
               risk_escalation_reason = ?,
               risk_escalated_by = ?,
               risk_escalated_at = ?,
               deposit_risk_flag = 1,
               updated_at = ?
           WHERE id = ?`
        )
        .run(cleanNote, params.admin.id, now, now, row.player_id);

      safeEmitFinancialNotification({
        audience: 'admin',
        category: 'FRAUD_ALERT',
        eventType: 'ADMIN_FRAUD_ALERT_ESCALATED',
        severity: 'critical',
        title: `Risk Alert Escalated (${row.alert_type})`,
        message: `${params.admin.displayName} escalated alert ${row.id} for player ${row.player_id}: ${cleanNote}`,
        relatedEntityType: 'fraud_alert',
        relatedEntityId: row.id,
        referenceId: row.transaction_reference || row.id,
        metadata: { alertId: row.id, playerId: row.player_id, reason: cleanNote },
        dedupeKey: `admin:fraud_escalated:${row.id}:${now}`,
      });
    } else if (row.player_id && (nextStatus === 'RESOLVED' || nextStatus === 'DISMISSED')) {
      const remainingOpen = (
        this.db
          .prepare("SELECT COUNT(*) AS cnt FROM fraud_alerts WHERE player_id = ? AND status IN ('OPEN', 'UNDER_REVIEW', 'ESCALATED')")
          .get(row.player_id) as { cnt: number }
      )?.cnt;
      if (Number(remainingOpen ?? 0) === 0) {
        this.db
          .prepare(
            `UPDATE users
             SET deposit_risk_flag = 0,
                 risk_escalated = 0,
                 risk_escalation_reason = NULL,
                 updated_at = ?
             WHERE id = ?`
          )
          .run(now, row.player_id);
      }
    }

    recordPaymentAuditEvent({
      depositId: row.deposit_id || null,
      actorId: params.admin.id,
      actorName: params.admin.displayName,
      actorRole: 'admin',
      eventType: `FRAUD_ALERT_${nextStatus}`,
      details: `Fraud alert ${row.id} (${row.alert_type}) marked ${nextStatus}: ${cleanNote}`,
      metadata: {
        alertId: row.id,
        playerId: row.player_id,
        userId: row.player_id,
        alertType: row.alert_type,
        reason: cleanNote,
      },
      severity: nextStatus === 'ESCALATED' ? 'critical' : 'info',
    });

    const updated = this.db
      .prepare(
        `SELECT fa.*, u.username AS player_username, u.display_name AS player_display_name
         FROM fraud_alerts fa
         LEFT JOIN users u ON u.id = fa.player_id
         WHERE fa.id = ?`
      )
      .get(row.id) as any;

    return {
      id: updated.id,
      playerId: updated.player_id || undefined,
      playerUsername: updated.player_username || undefined,
      playerDisplayName: updated.player_display_name || undefined,
      depositId: updated.deposit_id || undefined,
      provider: updated.provider || undefined,
      transactionReference: updated.transaction_reference || undefined,
      alertType: updated.alert_type as FraudAlertType,
      severity: updated.severity as FraudAlertSeverity,
      status: updated.status as FraudAlertStatus,
      riskScore: Number(updated.risk_score ?? 0),
      reason: updated.reason,
      metadata: parseJsonSafe<Record<string, unknown>>(updated.metadata_json, {}),
      reviewedBy: updated.reviewed_by || undefined,
      reviewedAt: updated.reviewed_at ? Number(updated.reviewed_at) : undefined,
      reviewNote: updated.review_note || undefined,
      createdAt: Number(updated.created_at),
      updatedAt: Number(updated.updated_at),
    };
  }

  listFraudMonitoringData(filters?: {
    status?: string;
    alertType?: string;
    search?: string;
    limit?: number;
  }): FraudMonitoringSummary {
    const now = Date.now();
    const dayAgo = now - 24 * 3_600_000;
    const settings = this.getPaymentSettings();

    const where: string[] = [];
    const params: unknown[] = [];
    if (filters?.status && filters.status !== 'ALL') {
      where.push('fa.status = ?');
      params.push(filters.status);
    }
    if (filters?.alertType && filters.alertType !== 'ALL') {
      where.push('fa.alert_type = ?');
      params.push(filters.alertType);
    }
    if (filters?.search && filters.search.trim()) {
      const q = `%${filters.search.trim()}%`;
      where.push(
        "(fa.id LIKE ? OR COALESCE(fa.transaction_reference, '') LIKE ? OR COALESCE(fa.reason, '') LIKE ? OR COALESCE(u.username, '') LIKE ? OR COALESCE(u.display_name, '') LIKE ?)"
      );
      params.push(q, q, q, q, q);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const limit = Math.min(500, Math.max(1, Number(filters?.limit) || 250));

    const alertRows = this.db
      .prepare(
        `SELECT fa.*, u.username AS player_username, u.display_name AS player_display_name
         FROM fraud_alerts fa
         LEFT JOIN users u ON u.id = fa.player_id
         ${whereSql}
         ORDER BY
           CASE fa.status WHEN 'OPEN' THEN 0 WHEN 'UNDER_REVIEW' THEN 1 WHEN 'ESCALATED' THEN 2 ELSE 3 END,
           fa.created_at DESC
         LIMIT ?`
      )
      .all(...params, limit) as any[];

    const alerts: FraudAlertRecord[] = alertRows.map((r) => ({
      id: r.id,
      playerId: r.player_id || undefined,
      playerUsername: r.player_username || undefined,
      playerDisplayName: r.player_display_name || undefined,
      depositId: r.deposit_id || undefined,
      provider: r.provider || undefined,
      transactionReference: r.transaction_reference || undefined,
      alertType: r.alert_type as FraudAlertType,
      severity: r.severity as FraudAlertSeverity,
      status: r.status as FraudAlertStatus,
      riskScore: Number(r.risk_score ?? 0),
      reason: r.reason,
      metadata: parseJsonSafe<Record<string, unknown>>(r.metadata_json, {}),
      reviewedBy: r.reviewed_by || undefined,
      reviewedAt: r.reviewed_at ? Number(r.reviewed_at) : undefined,
      reviewNote: r.review_note || undefined,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    }));

    const countsRow = this.db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN status IN ('OPEN', 'UNDER_REVIEW', 'ESCALATED') THEN 1 ELSE 0 END), 0) AS open_cnt,
           COALESCE(SUM(CASE WHEN status IN ('OPEN', 'UNDER_REVIEW', 'ESCALATED') AND severity IN ('high', 'critical') THEN 1 ELSE 0 END), 0) AS crit_cnt,
           COALESCE(SUM(CASE WHEN alert_type = 'CROSS_ACCOUNT_DUPLICATE' THEN 1 ELSE 0 END), 0) AS dup_cnt,
           COALESCE(SUM(CASE WHEN alert_type IN ('AMOUNT_MISMATCH', 'RECEIVER_MISMATCH') THEN 1 ELSE 0 END), 0) AS mm_cnt,
           COALESCE(SUM(CASE WHEN alert_type = 'MANIPULATED_REQUEST' THEN 1 ELSE 0 END), 0) AS manip_cnt
         FROM fraud_alerts`
      )
      .get() as any;

    const failedDepRow = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM telebirr_deposits WHERE deposit_status IN ('FAILED', 'REJECTED', 'AMOUNT_MISMATCH', 'RECEIVER_MISMATCH', 'DUPLICATE')`
      )
      .get() as { cnt: number };

    const dupAuditRow = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM payment_audit_events WHERE event_type = 'DEPOSIT_DUPLICATE_REJECTED'")
      .get() as { cnt: number };

    const riskUsers = this.db
      .prepare(
        `SELECT
           u.id, u.username, u.display_name, COALESCE(u.account_status, 'active') AS account_status,
           u.deposit_cooldown_until, u.deposit_cooldown_reason,
           u.restriction_scope, u.restriction_until, u.restriction_reason, u.restriction_by, u.restriction_updated_at,
           COALESCE(u.risk_escalated, 0) AS risk_escalated, u.risk_escalation_reason, u.risk_escalated_by, u.risk_escalated_at,
           COALESCE(u.deposit_risk_flag, 0) AS deposit_risk_flag,
           COALESCE((SELECT COUNT(*) FROM fraud_alerts fa WHERE fa.player_id = u.id AND fa.status IN ('OPEN', 'UNDER_REVIEW', 'ESCALATED')), 0) AS open_alerts,
           COALESCE((SELECT COUNT(*) FROM fraud_alerts fa WHERE fa.player_id = u.id), 0) AS total_alerts,
           COALESCE((SELECT MAX(fa.risk_score) FROM fraud_alerts fa WHERE fa.player_id = u.id), 0) AS max_score,
           (SELECT MAX(fa.created_at) FROM fraud_alerts fa WHERE fa.player_id = u.id) AS last_alert_at,
           COALESCE((SELECT COUNT(*) FROM telebirr_deposits d WHERE d.player_id = u.id AND d.deposit_status IN ('FAILED', 'REJECTED') AND d.submitted_at >= ?), 0) AS failed_24h,
           COALESCE((SELECT COUNT(*) FROM telebirr_deposits d WHERE d.player_id = u.id AND d.deposit_status IN ('AMOUNT_MISMATCH', 'RECEIVER_MISMATCH') AND d.submitted_at >= ?), 0) AS mismatch_24h,
           COALESCE((SELECT COUNT(*) FROM payment_audit_events pae WHERE pae.actor_id = u.id AND pae.event_type = 'DEPOSIT_DUPLICATE_REJECTED' AND pae.created_at >= ?), 0) AS dup_24h,
           COALESCE((SELECT COUNT(*) FROM fraud_alerts fa WHERE fa.player_id = u.id AND fa.alert_type = 'MANIPULATED_REQUEST' AND fa.created_at >= ?), 0) AS manip_24h
         FROM users u
         WHERE (
           u.deposit_cooldown_until > ?
           OR (u.restriction_scope IN ('DEPOSIT', 'WITHDRAWAL', 'BOTH'))
           OR COALESCE(u.risk_escalated, 0) = 1
           OR COALESCE(u.deposit_risk_flag, 0) = 1
           OR EXISTS (SELECT 1 FROM fraud_alerts fa WHERE fa.player_id = u.id)
           OR EXISTS (SELECT 1 FROM telebirr_deposits d WHERE d.player_id = u.id AND d.deposit_status IN ('FAILED', 'REJECTED', 'AMOUNT_MISMATCH', 'RECEIVER_MISMATCH') AND d.submitted_at >= ?)
         )
         ORDER BY risk_escalated DESC, open_alerts DESC, max_score DESC`
      )
      .all(dayAgo, dayAgo, dayAgo, dayAgo, now, dayAgo) as any[];

    const sevRank: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 };
    const playerRisks: PlayerFraudRiskProfile[] = riskUsers.map((u) => {
      const resolved = this.resolveAndExpireRestrictionInTx(u, now);
      const userAlerts = alerts.filter((a) => a.playerId === u.id);
      let highestSeverity: FraudAlertSeverity | 'none' = 'none';
      for (const a of userAlerts) {
        if (highestSeverity === 'none' || sevRank[a.severity] > sevRank[highestSeverity]) {
          highestSeverity = a.severity;
        }
      }
      return {
        userId: u.id,
        username: u.username,
        displayName: u.display_name,
        accountStatus: (u.account_status || 'active') as 'active' | 'suspended' | 'frozen',
        depositCooldownUntil:
          resolved.scope === 'DEPOSIT' || resolved.scope === 'BOTH'
            ? resolved.expiresAt ?? undefined
            : undefined,
        depositCooldownReason:
          resolved.scope === 'DEPOSIT' || resolved.scope === 'BOTH'
            ? resolved.reason
            : undefined,
        restrictionScope: resolved.scope,
        restrictionUntil: resolved.expiresAt ?? null,
        restrictionReason: resolved.reason,
        restrictionBy: resolved.appliedBy,
        restrictionUpdatedAt: resolved.updatedAt,
        riskEscalated: resolved.isEscalated,
        riskEscalationReason: resolved.escalationReason,
        escalatedAt: resolved.escalatedAt,
        escalatedBy: resolved.escalatedBy,
        depositRiskFlag: Boolean(u.deposit_risk_flag),
        openAlertsCount: Number(u.open_alerts ?? 0),
        totalAlertsCount: Number(u.total_alerts ?? 0),
        failedAttempts24h: Number(u.failed_24h ?? 0),
        mismatchAttempts24h: Number(u.mismatch_24h ?? 0),
        duplicateAttempts24h: Number(u.dup_24h ?? 0),
        manipulatedAttempts24h: Number(u.manip_24h ?? 0),
        highestSeverity,
        maxRiskScore: Number(u.max_score ?? 0),
        lastAlertAt: u.last_alert_at ? Number(u.last_alert_at) : undefined,
      };
    });

    const rateLimitConfig: FraudRateLimitConfig = {
      verifyRateLimitPerMin: Number(settings.verifyRateLimitPerMin ?? 6),
      verifyRateLimitPerHour: Number(settings.verifyRateLimitPerHour ?? 25),
      invalidRefThreshold: Number(settings.invalidRefThreshold ?? 4),
      mismatchThreshold: Number(settings.mismatchThreshold ?? 3),
      unusualAmountThresholdETB: Number(settings.unusualAmountThresholdETB ?? 10000),
      tempRestrictionMinutes: Number(settings.tempRestrictionMinutes ?? 15),
    };

    const suspiciousDepRows = this.db
      .prepare(
        `SELECT d.*, u.username AS player_username, u.display_name AS player_display_name
         FROM telebirr_deposits d
         LEFT JOIN users u ON u.id = d.player_id
         WHERE d.deposit_status IN ('FAILED', 'REJECTED', 'DUPLICATE', 'AMOUNT_MISMATCH', 'RECEIVER_MISMATCH', 'MANUAL_REVIEW')
            OR EXISTS (SELECT 1 FROM fraud_alerts fa WHERE fa.deposit_id = d.id)
         ORDER BY d.submitted_at DESC
         LIMIT 100`
      )
      .all() as any[];

    const suspiciousDeposits: FraudSuspiciousDepositRecord[] = suspiciousDepRows.map((d) => ({
      id: d.id,
      playerId: d.player_id,
      playerUsername: d.player_username || undefined,
      playerDisplayName: d.player_display_name || undefined,
      provider: String(d.provider || '').toUpperCase() === 'CBE' ? 'CBE' : 'TELEBIRR',
      transactionReference: d.transaction_reference,
      declaredAmountETB: minorToEtb(d.declared_amount_minor),
      verifiedAmountETB:
        d.verified_amount_minor !== null && d.verified_amount_minor !== undefined
          ? minorToEtb(d.verified_amount_minor)
          : undefined,
      depositStatus: d.deposit_status,
      receivingAccountNumber: d.receiving_account_number || undefined,
      verifiedReceiverAccount: d.receiver_account || undefined,
      failureReason: d.failure_reason || d.receiving_account_match_reason || undefined,
      submittedAt: Number(d.submitted_at ?? d.created_at),
    }));

    return {
      openAlertsCount: Number(countsRow?.open_cnt ?? 0),
      criticalAlertsCount: Number(countsRow?.crit_cnt ?? 0),
      restrictedPlayersCount: playerRisks.filter(
        (p) => (p.restrictionScope && p.restrictionScope !== 'NONE') || Boolean(p.depositCooldownUntil)
      ).length,
      duplicateAttemptsCount: Math.max(Number(countsRow?.dup_cnt ?? 0), Number(dupAuditRow?.cnt ?? 0)),
      mismatchesCount: Number(countsRow?.mm_cnt ?? 0),
      failedVerificationsCount: Number(failedDepRow?.cnt ?? 0),
      manipulatedRequestsCount: Number(countsRow?.manip_cnt ?? 0),
      alerts,
      suspiciousDeposits,
      playerRisks,
      rateLimitConfig,
      generatedAt: now,
    };
  }

  getPlayerFraudHistory(userId: string): PlayerFraudHistoryResponse {
    const now = Date.now();
    const dayAgo = now - 24 * 3_600_000;
    const u = this.db
      .prepare(
        `SELECT
           u.*,
           COALESCE((SELECT COUNT(*) FROM fraud_alerts fa WHERE fa.player_id = u.id AND fa.status IN ('OPEN', 'UNDER_REVIEW', 'ESCALATED')), 0) AS open_alerts,
           COALESCE((SELECT COUNT(*) FROM fraud_alerts fa WHERE fa.player_id = u.id), 0) AS total_alerts,
           COALESCE((SELECT MAX(fa.risk_score) FROM fraud_alerts fa WHERE fa.player_id = u.id), 0) AS max_score,
           (SELECT MAX(fa.created_at) FROM fraud_alerts fa WHERE fa.player_id = u.id) AS last_alert_at,
           COALESCE((SELECT COUNT(*) FROM telebirr_deposits d WHERE d.player_id = u.id AND d.deposit_status IN ('FAILED', 'REJECTED') AND d.submitted_at >= ?), 0) AS failed_24h,
           COALESCE((SELECT COUNT(*) FROM telebirr_deposits d WHERE d.player_id = u.id AND d.deposit_status IN ('AMOUNT_MISMATCH', 'RECEIVER_MISMATCH') AND d.submitted_at >= ?), 0) AS mismatch_24h,
           COALESCE((SELECT COUNT(*) FROM payment_audit_events pae WHERE pae.actor_id = u.id AND pae.event_type = 'DEPOSIT_DUPLICATE_REJECTED' AND pae.created_at >= ?), 0) AS dup_24h,
           COALESCE((SELECT COUNT(*) FROM fraud_alerts fa WHERE fa.player_id = u.id AND fa.alert_type = 'MANIPULATED_REQUEST' AND fa.created_at >= ?), 0) AS manip_24h
         FROM users u
         WHERE u.id = ?`
      )
      .get(dayAgo, dayAgo, dayAgo, dayAgo, userId) as any;

    if (!u) {
      throw new AdminWalletError(`Player '${userId}' not found.`, 404);
    }

    const resolved = this.resolveAndExpireRestrictionInTx(u, now);

    const depRows = this.db
      .prepare(
        `SELECT * FROM telebirr_deposits
         WHERE player_id = ?
         ORDER BY submitted_at DESC
         LIMIT 50`
      )
      .all(userId) as any[];

    const alertRows = this.db
      .prepare(
        `SELECT * FROM fraud_alerts
         WHERE player_id = ?
         ORDER BY created_at DESC
         LIMIT 50`
      )
      .all(userId) as any[];

    const auditRows = this.db
      .prepare(
        `SELECT pae.id, pae.event_type, pae.actor_role, pae.details, pae.created_at,
                COALESCE(au.display_name, pae.actor_id, 'System') AS actor_name
         FROM payment_audit_events pae
         LEFT JOIN users au ON au.id = pae.actor_id
         WHERE pae.actor_id = ?
            OR pae.deposit_id IN (SELECT id FROM telebirr_deposits WHERE player_id = ?)
            OR pae.details LIKE ?
         ORDER BY pae.created_at DESC
         LIMIT 50`
      )
      .all(userId, userId, `%${u.username}%`) as any[];

    const sevRank: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 };
    let highestSeverity: FraudAlertSeverity | 'none' = 'none';
    for (const r of alertRows) {
      if (highestSeverity === 'none' || sevRank[r.severity] > sevRank[highestSeverity]) {
        highestSeverity = r.severity as FraudAlertSeverity;
      }
    }

    return {
      profile: {
        userId: u.id,
        username: u.username,
        displayName: u.display_name,
        email: u.email || undefined,
        balanceETB: minorToEtb(u.balance_minor ?? 0),
        accountStatus: (u.account_status || 'active') as 'active' | 'suspended' | 'frozen',
        depositCooldownUntil:
          resolved.scope === 'DEPOSIT' || resolved.scope === 'BOTH'
            ? resolved.expiresAt ?? undefined
            : undefined,
        depositCooldownReason:
          resolved.scope === 'DEPOSIT' || resolved.scope === 'BOTH'
            ? resolved.reason
            : undefined,
        restrictionScope: resolved.scope,
        restrictionUntil: resolved.expiresAt ?? null,
        restrictionReason: resolved.reason,
        restrictionBy: resolved.appliedBy,
        restrictionUpdatedAt: resolved.updatedAt,
        riskEscalated: resolved.isEscalated,
        riskEscalationReason: resolved.escalationReason,
        escalatedAt: resolved.escalatedAt,
        escalatedBy: resolved.escalatedBy,
        depositRiskFlag: Boolean(u.deposit_risk_flag),
        openAlertsCount: Number(u.open_alerts ?? 0),
        totalAlertsCount: Number(u.total_alerts ?? 0),
        failedAttempts24h: Number(u.failed_24h ?? 0),
        mismatchAttempts24h: Number(u.mismatch_24h ?? 0),
        duplicateAttempts24h: Number(u.dup_24h ?? 0),
        manipulatedAttempts24h: Number(u.manip_24h ?? 0),
        highestSeverity,
        maxRiskScore: Number(u.max_score ?? 0),
        lastAlertAt: u.last_alert_at ? Number(u.last_alert_at) : undefined,
      },
      deposits: depRows.map((d) => ({
        id: d.id,
        playerId: d.player_id,
        playerUsername: u.username,
        playerDisplayName: u.display_name,
        provider: String(d.provider || '').toUpperCase() === 'CBE' ? 'CBE' : 'TELEBIRR',
        transactionReference: d.transaction_reference,
        declaredAmountETB: minorToEtb(d.declared_amount_minor),
        verifiedAmountETB:
          d.verified_amount_minor !== null && d.verified_amount_minor !== undefined
            ? minorToEtb(d.verified_amount_minor)
            : undefined,
        depositStatus: d.deposit_status,
        receivingAccountNumber: d.receiving_account_number || undefined,
        verifiedReceiverAccount: d.receiver_account || undefined,
        failureReason: d.failure_reason || d.receiving_account_match_reason || undefined,
        submittedAt: Number(d.submitted_at ?? d.created_at),
      })),
      alerts: alertRows.map((r) => ({
        id: r.id,
        playerId: r.player_id || undefined,
        playerUsername: u.username,
        playerDisplayName: u.display_name,
        depositId: r.deposit_id || undefined,
        provider: r.provider || undefined,
        transactionReference: r.transaction_reference || undefined,
        alertType: r.alert_type as FraudAlertType,
        severity: r.severity as FraudAlertSeverity,
        status: r.status as FraudAlertStatus,
        riskScore: Number(r.risk_score ?? 0),
        reason: r.reason,
        metadata: parseJsonSafe<Record<string, unknown>>(r.metadata_json, {}),
        reviewedBy: r.reviewed_by || undefined,
        reviewedAt: r.reviewed_at ? Number(r.reviewed_at) : undefined,
        reviewNote: r.review_note || undefined,
        createdAt: Number(r.created_at),
        updatedAt: Number(r.updated_at),
      })),
      auditEvents: auditRows.map((a) => {
        const ev = String(a.event_type || '');
        const derivedSeverity =
          ev.includes('CRITICAL') || ev.includes('MISMATCH') || ev.includes('MANIPULATED') || ev.includes('ESCALAT')
            ? 'critical'
            : ev.includes('REJECT') || ev.includes('FAIL') || ev.includes('COOLDOWN') || ev.includes('LIMIT') || ev.includes('RESTRICTION')
            ? 'warning'
            : 'info';
        return {
          id: a.id,
          eventType: ev,
          actorName: a.actor_name || 'System',
          actorRole: a.actor_role,
          details: a.details,
          severity: derivedSeverity,
          createdAt: Number(a.created_at),
        };
      }),
    };
  }
}

export const adminWalletService = new AdminWalletService(defaultDb);
