import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  db as defaultDb,
  type DbUserRow,
  etbToMinor,
  minorToEtb,
} from '../db/sqlite.ts';
import { recordPaymentAuditEvent } from './paymentAuditService.ts';

export type LedgerEntryType =
  | 'telebirr_deposit'
  | 'admin_credit'
  | 'admin_debit'
  | 'prize_payout'
  | 'entry_fee'
  | 'opening_balance';

export type LedgerDirection = 'credit' | 'debit';

export interface WalletLedgerRow {
  id: string;
  user_id: string;
  entry_type: LedgerEntryType;
  direction: LedgerDirection;
  amount_minor: number;
  currency: string;
  balance_before_minor: number;
  balance_after_minor: number;
  reference_type: string;
  reference_id: string;
  idempotency_key: string;
  actor_id: string | null;
  description: string | null;
  created_at: number;
}

export interface SerializedLedgerEntry extends WalletLedgerRow {
  username?: string;
  display_name?: string;
  amount: number;
  balance_before: number;
  balance_after: number;
  note: string | null;
}

export interface TelebirrDepositRow {
  id: string;
  player_id: string;
  provider: string;
  transaction_reference: string;
  declared_amount_minor: number;
  verified_amount_minor: number | null;
  currency: string;
  verification_status: 'pending' | 'verified' | 'mismatch' | 'failed' | 'rejected';
  processing_status:
    | 'initiated'
    | 'submitted_to_provider'
    | 'queued'
    | 'completed'
    | 'credited'
    | 'failed';
  verify_et_request_id: string | null;
  receiver_account: string | null;
  receiver_name: string | null;
  payer_account: string | null;
  payer_name: string | null;
  provider_transaction_status: string | null;
  failure_reason: string | null;
  wallet_ledger_id: string | null;
  raw_payment_sms: string | null;
  provider_raw_payload: string | null;
  submitted_at: number;
  verified_at: number | null;
  credited_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface DepositStatusHistoryRow {
  id: string;
  deposit_id: string;
  previous_verification_status: string | null;
  new_verification_status: string;
  previous_processing_status: string | null;
  new_processing_status: string;
  reason: string | null;
  actor_id: string | null;
  created_at: number;
}

export class WalletError extends Error {
  statusCode: number;
  code: string;
  constructor(message: string, statusCode: number = 400, code: string = 'WALLET_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class InsufficientBalanceError extends WalletError {
  constructor(availableMinor: number, requestedMinor: number) {
    super(
      `Insufficient balance. Available: ${minorToEtb(availableMinor).toFixed(2)} ETB, requested debit: ${minorToEtb(requestedMinor).toFixed(2)} ETB.`,
      400,
      'INSUFFICIENT_BALANCE'
    );
  }
}

export class WalletValidationError extends WalletError {
  constructor(message: string) {
    super(message, 400, 'WALLET_VALIDATION_ERROR');
  }
}

export class WalletNotFoundError extends WalletError {
  constructor(message: string) {
    super(message, 404, 'WALLET_NOT_FOUND');
  }
}

export type WalletUpdateHook = (payload: {
  userId: string;
  newBalance: number;
  newBalanceMinor: number;
  deposit?: TelebirrDepositRow;
  ledgerEntry?: SerializedLedgerEntry;
}) => void;

export function serializeLedgerEntry(
  row: WalletLedgerRow & { username?: string; display_name?: string }
): SerializedLedgerEntry {
  return {
    ...row,
    amount: minorToEtb(row.amount_minor),
    balance_before: minorToEtb(row.balance_before_minor),
    balance_after: minorToEtb(row.balance_after_minor),
    note: row.description,
  };
}

export interface WalletMutationParams {
  userId: string;
  amountEtb?: number;
  amountMinor?: number;
  entryType: LedgerEntryType;
  referenceType: string;
  referenceId: string;
  idempotencyKey: string;
  actorId?: string | null;
  description?: string | null;
  currency?: string;
}

export interface WalletMutationResult {
  alreadyApplied: boolean;
  previousBalanceMinor: number;
  newBalanceMinor: number;
  previousBalance: number;
  newBalance: number;
  ledgerEntry: SerializedLedgerEntry;
}

export class WalletService {
  private readonly db: Database.Database;
  private walletUpdateHook: WalletUpdateHook | null = null;

  constructor(database: Database.Database = defaultDb) {
    this.db = database;
  }

  registerWalletUpdateHook(cb: WalletUpdateHook): void {
    this.walletUpdateHook = cb;
  }

  private resolveAmountMinor(params: { amountEtb?: number; amountMinor?: number }): number {
    if (params.amountMinor !== undefined) {
      if (!Number.isInteger(params.amountMinor) || params.amountMinor <= 0) {
        throw new WalletValidationError(
          'Transaction amount in minor units (ETB cents) must be a positive integer.'
        );
      }
      return params.amountMinor;
    }
    if (params.amountEtb === undefined || !Number.isFinite(Number(params.amountEtb))) {
      throw new WalletValidationError('Transaction amount must be a valid finite number.');
    }
    const minor = etbToMinor(Number(params.amountEtb));
    if (!Number.isInteger(minor) || minor <= 0) {
      throw new WalletValidationError('Transaction amount must be greater than zero.');
    }
    return minor;
  }

  getBalanceMinor(userId: string): number {
    const row = this.db
      .prepare('SELECT balance_minor, balance FROM users WHERE id = ?')
      .get(userId) as { balance_minor: number; balance: number } | undefined;
    if (!row) {
      throw new WalletNotFoundError(`User '${userId}' not found.`);
    }
    return typeof row.balance_minor === 'number'
      ? row.balance_minor
      : etbToMinor(row.balance);
  }

  getBalance(userId: string): number {
    return minorToEtb(this.getBalanceMinor(userId));
  }

  validateBalance(userId: string, requiredAmountEtb: number): {
    sufficient: boolean;
    availableMinor: number;
    requiredMinor: number;
  } {
    const requiredMinor = this.resolveAmountMinor({ amountEtb: requiredAmountEtb });
    const availableMinor = this.getBalanceMinor(userId);
    return {
      sufficient: availableMinor >= requiredMinor,
      availableMinor,
      requiredMinor,
    };
  }

  credit(params: WalletMutationParams): WalletMutationResult {
    return this.executeMutation('credit', params);
  }

  debit(params: WalletMutationParams): WalletMutationResult {
    return this.executeMutation('debit', params);
  }

  adjustBalance(
    params: WalletMutationParams & { direction: LedgerDirection }
  ): WalletMutationResult {
    return this.executeMutation(params.direction, params);
  }

  private executeMutation(
    direction: LedgerDirection,
    params: WalletMutationParams
  ): WalletMutationResult {
    if (!params.userId || !params.userId.trim()) {
      throw new WalletValidationError('userId is required for wallet operations.');
    }
    if (!params.idempotencyKey || !params.idempotencyKey.trim()) {
      throw new WalletValidationError('idempotencyKey is required for wallet ledger operations.');
    }
    if (!params.referenceType || !params.referenceId) {
      throw new WalletValidationError('referenceType and referenceId are required.');
    }

    const amountMinor = this.resolveAmountMinor(params);
    const currency = (params.currency || 'ETB').toUpperCase();

    const txResult = this.db
      .transaction(() => {
        const existing = this.db
          .prepare('SELECT * FROM wallet_ledger WHERE idempotency_key = ?')
          .get(params.idempotencyKey) as WalletLedgerRow | undefined;

        if (existing) {
          if (existing.user_id !== params.userId) {
            throw new WalletValidationError(
              `Idempotency key '${params.idempotencyKey}' is already bound to a different user.`
            );
          }
          const currentUser = this.db
            .prepare('SELECT balance_minor FROM users WHERE id = ?')
            .get(params.userId) as { balance_minor: number } | undefined;
          const currentMinor =
            currentUser?.balance_minor ?? existing.balance_after_minor;

          return {
            alreadyApplied: true,
            previousBalanceMinor: existing.balance_before_minor,
            newBalanceMinor: currentMinor,
            previousBalance: minorToEtb(existing.balance_before_minor),
            newBalance: minorToEtb(currentMinor),
            ledgerEntry: serializeLedgerEntry(existing),
          };
        }

        const user = this.db
          .prepare('SELECT * FROM users WHERE id = ?')
          .get(params.userId) as DbUserRow | undefined;

        if (!user) {
          throw new WalletNotFoundError(`User '${params.userId}' not found.`);
        }

        const balanceBeforeMinor =
          typeof user.balance_minor === 'number'
            ? user.balance_minor
            : etbToMinor(user.balance);

        if (direction === 'debit' && balanceBeforeMinor < amountMinor) {
          throw new InsufficientBalanceError(balanceBeforeMinor, amountMinor);
        }

        const balanceAfterMinor =
          direction === 'credit'
            ? balanceBeforeMinor + amountMinor
            : balanceBeforeMinor - amountMinor;

        if (balanceAfterMinor < 0) {
          throw new InsufficientBalanceError(balanceBeforeMinor, amountMinor);
        }

        const now = Date.now();
        const ledgerId = `led-${crypto.randomUUID()}`;

        this.db
          .prepare(`
            INSERT INTO wallet_ledger (
              id, user_id, entry_type, direction, amount_minor, currency,
              balance_before_minor, balance_after_minor, reference_type, reference_id,
              idempotency_key, actor_id, description, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            ledgerId,
            params.userId,
            params.entryType,
            direction,
            amountMinor,
            currency,
            balanceBeforeMinor,
            balanceAfterMinor,
            params.referenceType,
            params.referenceId,
            params.idempotencyKey,
            params.actorId || 'system',
            params.description || null,
            now
          );

        this.db
          .prepare('UPDATE users SET balance_minor = ?, balance = ?, updated_at = ? WHERE id = ?')
          .run(balanceAfterMinor, minorToEtb(balanceAfterMinor), now, params.userId);

        const insertedRow = this.db
          .prepare('SELECT * FROM wallet_ledger WHERE id = ?')
          .get(ledgerId) as WalletLedgerRow;

        return {
          alreadyApplied: false,
          previousBalanceMinor: balanceBeforeMinor,
          newBalanceMinor: balanceAfterMinor,
          previousBalance: minorToEtb(balanceBeforeMinor),
          newBalance: minorToEtb(balanceAfterMinor),
          ledgerEntry: serializeLedgerEntry(insertedRow),
        };
      })
      .immediate();

    if (!txResult.alreadyApplied && this.walletUpdateHook) {
      this.walletUpdateHook({
        userId: params.userId,
        newBalance: txResult.newBalance,
        newBalanceMinor: txResult.newBalanceMinor,
        ledgerEntry: txResult.ledgerEntry,
      });
    }

    return txResult;
  }

  recordDepositStatusTransition(params: {
    depositId: string;
    previousVerificationStatus: string | null;
    newVerificationStatus: string;
    previousProcessingStatus: string | null;
    newProcessingStatus: string;
    reason?: string | null;
    actorId?: string | null;
    createdAt?: number;
  }): DepositStatusHistoryRow {
    const id = `dhist-${crypto.randomUUID()}`;
    const createdAt = params.createdAt ?? Date.now();
    this.db
      .prepare(`
        INSERT INTO deposit_status_history (
          id, deposit_id, previous_verification_status, new_verification_status,
          previous_processing_status, new_processing_status, reason, actor_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        params.depositId,
        params.previousVerificationStatus,
        params.newVerificationStatus,
        params.previousProcessingStatus,
        params.newProcessingStatus,
        params.reason ?? null,
        params.actorId ?? 'system',
        createdAt
      );

    return {
      id,
      deposit_id: params.depositId,
      previous_verification_status: params.previousVerificationStatus,
      new_verification_status: params.newVerificationStatus,
      previous_processing_status: params.previousProcessingStatus,
      new_processing_status: params.newProcessingStatus,
      reason: params.reason ?? null,
      actor_id: params.actorId ?? 'system',
      created_at: createdAt,
    };
  }

  creditVerifiedDeposit(
    depositId: string,
    actorId?: string | null
  ): {
    alreadyCredited: boolean;
    deposit: TelebirrDepositRow;
    ledgerEntry: SerializedLedgerEntry;
    newBalance: number;
    newBalanceMinor: number;
  } {
    const txResult = this.db
      .transaction(() => {
        const deposit = this.db
          .prepare('SELECT * FROM telebirr_deposits WHERE id = ?')
          .get(depositId) as TelebirrDepositRow | undefined;

        if (!deposit) {
          throw new WalletNotFoundError(`Deposit '${depositId}' not found.`);
        }

        if (deposit.processing_status === 'credited' && deposit.wallet_ledger_id) {
          const existingLedger = this.db
            .prepare('SELECT * FROM wallet_ledger WHERE id = ?')
            .get(deposit.wallet_ledger_id) as WalletLedgerRow;
          const userRow = this.db
            .prepare('SELECT balance_minor FROM users WHERE id = ?')
            .get(deposit.player_id) as { balance_minor: number };
          const currentMinor = Number(userRow?.balance_minor ?? 0);
          return {
            alreadyCredited: true,
            deposit,
            ledgerEntry: serializeLedgerEntry(existingLedger),
            newBalance: minorToEtb(currentMinor),
            newBalanceMinor: currentMinor,
          };
        }

        if (deposit.verification_status !== 'verified') {
          throw new WalletValidationError(
            `Cannot credit deposit '${depositId}' because verification_status is '${deposit.verification_status}'.`
          );
        }

        const verifiedMinor = Number(deposit.verified_amount_minor ?? 0);
        const declaredMinor = Number(deposit.declared_amount_minor ?? 0);

        if (!Number.isInteger(verifiedMinor) || verifiedMinor <= 0) {
          throw new WalletValidationError(
            `Invalid verified_amount_minor for deposit '${depositId}'.`
          );
        }

        if (verifiedMinor !== declaredMinor) {
          throw new WalletValidationError(
            `Amount mismatch invariant violated for deposit '${depositId}': declared ${declaredMinor} minor, verified ${verifiedMinor} minor.`
          );
        }

        const user = this.db
          .prepare('SELECT * FROM users WHERE id = ?')
          .get(deposit.player_id) as DbUserRow | undefined;

        if (!user) {
          throw new WalletNotFoundError(`Player '${deposit.player_id}' not found.`);
        }

        const now = Date.now();
        const balanceBeforeMinor =
          typeof user.balance_minor === 'number'
            ? user.balance_minor
            : etbToMinor(user.balance);
        const balanceAfterMinor = balanceBeforeMinor + verifiedMinor;
        const ledgerId = `led-${crypto.randomUUID()}`;
        const idempotencyKey = `deposit_credit:${deposit.id}`;

        this.db
          .prepare(`
            INSERT INTO wallet_ledger (
              id, user_id, entry_type, direction, amount_minor, currency,
              balance_before_minor, balance_after_minor, reference_type, reference_id,
              idempotency_key, actor_id, description, created_at
            ) VALUES (?, ?, 'telebirr_deposit', 'credit', ?, ?, ?, ?, 'telebirr_deposit', ?, ?, ?, ?, ?)
          `)
          .run(
            ledgerId,
            deposit.player_id,
            verifiedMinor,
            deposit.currency || 'ETB',
            balanceBeforeMinor,
            balanceAfterMinor,
            deposit.id,
            idempotencyKey,
            actorId || 'system',
            `Telebirr deposit verified (${deposit.transaction_reference})`,
            now
          );

        this.db
          .prepare('UPDATE users SET balance_minor = ?, balance = ?, updated_at = ? WHERE id = ?')
          .run(balanceAfterMinor, minorToEtb(balanceAfterMinor), now, deposit.player_id);

        this.db
          .prepare(`
            UPDATE telebirr_deposits
            SET processing_status = 'credited',
                credited_at = ?,
                wallet_ledger_id = ?,
                updated_at = ?
            WHERE id = ?
          `)
          .run(now, ledgerId, now, deposit.id);

        this.recordDepositStatusTransition({
          depositId: deposit.id,
          previousVerificationStatus: deposit.verification_status,
          newVerificationStatus: deposit.verification_status,
          previousProcessingStatus: deposit.processing_status,
          newProcessingStatus: 'credited',
          reason: `Credited ${minorToEtb(verifiedMinor).toFixed(2)} ETB to player wallet`,
          actorId: actorId || 'system',
          createdAt: now,
        });

        const updatedDeposit = this.db
          .prepare('SELECT * FROM telebirr_deposits WHERE id = ?')
          .get(deposit.id) as TelebirrDepositRow;

        const ledgerRow = this.db
          .prepare('SELECT * FROM wallet_ledger WHERE id = ?')
          .get(ledgerId) as WalletLedgerRow;

        return {
          alreadyCredited: false,
          deposit: updatedDeposit,
          ledgerEntry: serializeLedgerEntry(ledgerRow),
          newBalance: minorToEtb(balanceAfterMinor),
          newBalanceMinor: balanceAfterMinor,
        };
      })
      .immediate();

    if (!txResult.alreadyCredited) {
      const creditedEtb = minorToEtb(txResult.deposit.verified_amount_minor || 0);
      recordPaymentAuditEvent({
        depositId: txResult.deposit.id,
        actorId: actorId || 'system',
        actorRole: actorId ? 'admin' : 'system',
        eventType: 'WALLET_CREDITED',
        details: `Credited ${creditedEtb.toFixed(2)} ETB to player ${txResult.deposit.player_id} for Telebirr ref ${txResult.deposit.transaction_reference}. New balance: ${txResult.newBalance.toFixed(2)} ETB.`,
        metadata: {
          ledgerEntryId: txResult.ledgerEntry.id,
          balanceBeforeMinor: txResult.ledgerEntry.balance_before_minor,
          balanceAfterMinor: txResult.newBalanceMinor,
        },
        severity: 'info',
      });

      if (this.walletUpdateHook) {
        this.walletUpdateHook({
          userId: txResult.deposit.player_id,
          newBalance: txResult.newBalance,
          newBalanceMinor: txResult.newBalanceMinor,
          deposit: txResult.deposit,
          ledgerEntry: txResult.ledgerEntry,
        });
      }
    }

    return txResult;
  }

  listUserLedger(userId: string, limit: number = 50): SerializedLedgerEntry[] {
    const rows = this.db
      .prepare('SELECT * FROM wallet_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(userId, limit) as WalletLedgerRow[];
    return rows.map(serializeLedgerEntry);
  }

  listAllLedger(limit: number = 100): SerializedLedgerEntry[] {
    const rows = this.db
      .prepare(`
        SELECT wl.*, u.username, u.display_name
        FROM wallet_ledger wl
        LEFT JOIN users u ON u.id = wl.user_id
        ORDER BY wl.created_at DESC
        LIMIT ?
      `)
      .all(limit) as Array<WalletLedgerRow & { username?: string; display_name?: string }>;
    return rows.map(serializeLedgerEntry);
  }

  getDepositStatusHistory(depositId: string): DepositStatusHistoryRow[] {
    return this.db
      .prepare('SELECT * FROM deposit_status_history WHERE deposit_id = ? ORDER BY created_at DESC')
      .all(depositId) as DepositStatusHistoryRow[];
  }
}

export const walletService = new WalletService(defaultDb);
