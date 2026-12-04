import crypto from 'node:crypto';
import { db, etbToMinor, minorToEtb, roundMoney } from '../db/sqlite.ts';
import { getUserById, type PublicUser } from '../auth/index.ts';
import {
  listPaymentAuditEventsForDeposit,
  recordPaymentAuditEvent,
} from './paymentAuditService.ts';
import {
  fetchVerificationStatus,
  isVerifyEtConfigured,
  submitTelebirrVerification,
} from './verifyEtClient.ts';
import { processVerificationOutcome } from './verificationProcessor.ts';
import {
  type TelebirrDepositRow,
  walletService,
} from './walletService.ts';

export class DepositServiceError extends Error {
  statusCode: number;
  constructor(message: string, statusCode: number = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function getDepositLimits() {
  const min = parseFloat(process.env.TELEBIRR_MIN_DEPOSIT_ETB || '10');
  const max = parseFloat(process.env.TELEBIRR_MAX_DEPOSIT_ETB || '50000');
  return {
    minDepositEtb: Number.isFinite(min) && min > 0 ? min : 10,
    maxDepositEtb: Number.isFinite(max) && max > 0 ? max : 50000,
  };
}

export function getTelebirrInstructions() {
  const limits = getDepositLimits();
  return {
    provider: 'telebirr' as const,
    currency: 'ETB' as const,
    receivingAccount: (process.env.TELEBIRR_RECEIVING_ACCOUNT || '').trim() || 'Not configured',
    receivingName: (process.env.TELEBIRR_RECEIVING_NAME || '').trim() || '10:20 BINGO Merchant',
    minDepositEtb: limits.minDepositEtb,
    maxDepositEtb: limits.maxDepositEtb,
    verificationConfigured: isVerifyEtConfigured(),
  };
}

export function normalizeTransactionReference(input: string): string {
  return input.trim().replace(/\s+/g, '').toUpperCase();
}

export function sanitizeDepositForPlayer(row: TelebirrDepositRow) {
  return {
    id: row.id,
    playerId: row.player_id,
    declaredAmount: minorToEtb(row.declared_amount_minor),
    declaredAmountMinor: row.declared_amount_minor,
    currency: row.currency,
    provider: row.provider,
    transactionReference: row.transaction_reference,
    verifyEtRequestId: row.verify_et_request_id,
    verificationStatus: row.verification_status,
    processingStatus: row.processing_status,
    verifiedAmount:
      row.verified_amount_minor !== null && row.verified_amount_minor !== undefined
        ? minorToEtb(row.verified_amount_minor)
        : null,
    verifiedAmountMinor: row.verified_amount_minor,
    submittedAt: row.submitted_at,
    verificationTimestamp: row.verified_at,
    walletCreditTimestamp: row.credited_at,
    failureReason: row.failure_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function sanitizeDepositForAdmin(
  row: TelebirrDepositRow & { player_username?: string; player_display_name?: string }
) {
  let parsedPayload: unknown = null;
  if (row.provider_raw_payload) {
    try {
      parsedPayload = JSON.parse(row.provider_raw_payload);
    } catch {
      parsedPayload = row.provider_raw_payload;
    }
  }
  return {
    ...sanitizeDepositForPlayer(row),
    playerUsername: row.player_username || null,
    playerDisplayName: row.player_display_name || null,
    rawPaymentSms: row.raw_payment_sms,
    verifiedReceiverAccount: row.receiver_account,
    verifiedReceiverName: row.receiver_name,
    verifiedPayerAccount: row.payer_account,
    verifiedPayerName: row.payer_name,
    providerTransactionStatus: row.provider_transaction_status,
    ledgerEntryId: row.wallet_ledger_id,
    providerRawPayload: parsedPayload,
    statusHistory: walletService.getDepositStatusHistory(row.id),
  };
}

export async function createAndSubmitTelebirrDeposit(params: {
  player: PublicUser;
  amount: unknown;
  transactionReference: unknown;
  paymentSms?: unknown;
}) {
  if (!isVerifyEtConfigured()) {
    throw new DepositServiceError(
      'Telebirr verification service is not configured on the server yet. Please contact the administrator.',
      503
    );
  }

  const parsedAmount = roundMoney(Number(params.amount));
  const { minDepositEtb, maxDepositEtb } = getDepositLimits();
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    throw new DepositServiceError('Please enter a valid positive deposit amount in ETB.', 400);
  }
  if (parsedAmount < minDepositEtb || parsedAmount > maxDepositEtb) {
    throw new DepositServiceError(
      `Deposit amount must be between ${minDepositEtb} ETB and ${maxDepositEtb} ETB.`,
      400
    );
  }
  const declaredAmountMinor = etbToMinor(parsedAmount);

  if (typeof params.transactionReference !== 'string' || !params.transactionReference.trim()) {
    throw new DepositServiceError('Telebirr transaction reference number is required.', 400);
  }

  const normalizedRef = normalizeTransactionReference(params.transactionReference);
  if (!/^[A-Z0-9_-]{6,64}$/.test(normalizedRef)) {
    throw new DepositServiceError(
      'Invalid Telebirr transaction reference format. Use 6–64 alphanumeric characters.',
      400
    );
  }

  let optionalSms: string | null = null;
  if (typeof params.paymentSms === 'string' && params.paymentSms.trim().length > 0) {
    optionalSms = params.paymentSms.trim().slice(0, 2000);
  }

  const depositId = `dep-${crypto.randomUUID()}`;
  const now = Date.now();

  try {
    db.transaction(() => {
      db.prepare(`
        INSERT INTO telebirr_deposits (
          id, player_id, provider, transaction_reference, declared_amount_minor,
          currency, raw_payment_sms, verification_status, processing_status,
          submitted_at, created_at, updated_at
        ) VALUES (?, ?, 'telebirr', ?, ?, 'ETB', ?, 'pending', 'initiated', ?, ?, ?)
      `).run(
        depositId,
        params.player.id,
        normalizedRef,
        declaredAmountMinor,
        optionalSms,
        now,
        now,
        now
      );

      walletService.recordDepositStatusTransition({
        depositId,
        previousVerificationStatus: null,
        newVerificationStatus: 'pending',
        previousProcessingStatus: null,
        newProcessingStatus: 'initiated',
        reason: 'Player submitted manual Telebirr deposit request',
        actorId: params.player.id,
        createdAt: now,
      });
    }).immediate();
  } catch (err: any) {
    if (
      err?.code === 'SQLITE_CONSTRAINT_UNIQUE' ||
      String(err?.message || '').includes('UNIQUE constraint failed')
    ) {
      recordPaymentAuditEvent({
        actorId: params.player.id,
        actorName: params.player.displayName,
        actorRole: 'player',
        eventType: 'DEPOSIT_DUPLICATE_BLOCKED',
        details: `Blocked duplicate Telebirr reference submission '${normalizedRef}' by ${params.player.displayName}.`,
        severity: 'warning',
      });
      throw new DepositServiceError(
        `Transaction reference '${normalizedRef}' has already been submitted.`,
        409
      );
    }
    throw err;
  }

  recordPaymentAuditEvent({
    depositId,
    actorId: params.player.id,
    actorName: params.player.displayName,
    actorRole: 'player',
    eventType: 'DEPOSIT_SUBMITTED',
    details: `Player ${params.player.displayName} submitted Telebirr deposit of ${parsedAmount.toFixed(2)} ETB (ref: ${normalizedRef}).`,
    metadata: { declaredAmount: parsedAmount, declaredAmountMinor, hasSms: Boolean(optionalSms) },
    severity: 'info',
  });

  // Submit to Verify.ET
  let apiResp;
  try {
    apiResp = await submitTelebirrVerification({
      depositId,
      transactionReference: normalizedRef,
      waitMs: 8000,
    });
  } catch (err: any) {
    const errMsg = err instanceof Error ? err.message : 'Verify.ET request failed.';
    const failTs = Date.now();
    db.transaction(() => {
      db.prepare(`
        UPDATE telebirr_deposits
        SET verification_status = 'failed',
            processing_status = 'failed',
            failure_reason = ?,
            updated_at = ?
        WHERE id = ?
      `).run(`Provider communication error: ${errMsg}`, failTs, depositId);

      walletService.recordDepositStatusTransition({
        depositId,
        previousVerificationStatus: 'pending',
        newVerificationStatus: 'failed',
        previousProcessingStatus: 'initiated',
        newProcessingStatus: 'failed',
        reason: `Provider communication error: ${errMsg}`,
        actorId: 'system',
        createdAt: failTs,
      });
    }).immediate();

    recordPaymentAuditEvent({
      depositId,
      actorId: 'system',
      actorRole: 'system',
      eventType: 'VERIFY_ET_ERROR',
      details: `Verify.ET call failed for ref ${normalizedRef}: ${errMsg}`,
      severity: 'warning',
    });

    const failedRow = db
      .prepare('SELECT * FROM telebirr_deposits WHERE id = ?')
      .get(depositId) as TelebirrDepositRow;
    const userRow = getUserById(params.player.id);
    return {
      deposit: sanitizeDepositForPlayer(failedRow),
      credited: false,
      newBalance: userRow ? minorToEtb(userRow.balance_minor) : params.player.balance,
    };
  }

  // Persist Verify.ET requestId & submitted state
  const submitTs = Date.now();
  const nextProcessingStatus = apiResp.queued ? 'queued' : 'submitted_to_provider';
  try {
    db.transaction(() => {
      db.prepare(`
        UPDATE telebirr_deposits
        SET verify_et_request_id = COALESCE(?, verify_et_request_id),
            processing_status = ?,
            updated_at = ?
        WHERE id = ?
      `).run(
        apiResp.requestId || null,
        nextProcessingStatus,
        submitTs,
        depositId
      );

      walletService.recordDepositStatusTransition({
        depositId,
        previousVerificationStatus: 'pending',
        newVerificationStatus: 'pending',
        previousProcessingStatus: 'initiated',
        newProcessingStatus: nextProcessingStatus,
        reason: apiResp.queued
          ? `Verify.ET queued verification (${apiResp.requestId || 'pending'})`
          : 'Submitted verification request to Verify.ET',
        actorId: 'system',
        createdAt: submitTs,
      });
    }).immediate();
  } catch {
    // Ignore rare requestId collision if provider returned same id
  }

  if (apiResp.queued) {
    recordPaymentAuditEvent({
      depositId,
      actorId: 'system',
      actorRole: 'system',
      eventType: 'VERIFY_ET_QUEUED',
      details: `Verify.ET queued Telebirr verification (requestId: ${apiResp.requestId || 'pending'}).`,
      metadata: { requestId: apiResp.requestId },
      severity: 'info',
    });

    const queuedRow = db
      .prepare('SELECT * FROM telebirr_deposits WHERE id = ?')
      .get(depositId) as TelebirrDepositRow;
    const userRow = getUserById(params.player.id);
    return {
      deposit: sanitizeDepositForPlayer(queuedRow),
      credited: false,
      newBalance: userRow ? minorToEtb(userRow.balance_minor) : params.player.balance,
    };
  }

  if (!apiResp.success && !apiResp.data) {
    const outcome = processVerificationOutcome({
      depositId,
      providerStatus: 'failed',
      failureMessage: apiResp.message || `Verify.ET returned HTTP ${apiResp.httpStatus}.`,
      source: 'sync',
    });
    const userRow = getUserById(params.player.id);
    return {
      deposit: sanitizeDepositForPlayer(outcome.deposit),
      credited: false,
      newBalance: userRow ? minorToEtb(userRow.balance_minor) : params.player.balance,
    };
  }

  const outcome = processVerificationOutcome({
    depositId,
    providerStatus: apiResp.status || (apiResp.success ? 'verified' : 'failed'),
    data: apiResp.data,
    failureMessage: apiResp.message,
    source: 'sync',
  });

  const userRow = getUserById(params.player.id);
  return {
    deposit: sanitizeDepositForPlayer(outcome.deposit),
    credited: outcome.credited,
    newBalance:
      outcome.newBalance ??
      (userRow ? minorToEtb(userRow.balance_minor) : params.player.balance),
  };
}

export async function refreshDepositStatus(
  depositId: string,
  requester: PublicUser,
  isAdminAction: boolean = false
) {
  const row = db
    .prepare('SELECT * FROM telebirr_deposits WHERE id = ?')
    .get(depositId) as TelebirrDepositRow | undefined;

  if (!row) {
    throw new DepositServiceError('Deposit record not found.', 404);
  }
  if (!isAdminAction && row.player_id !== requester.id) {
    throw new DepositServiceError('Unauthorized to view this deposit.', 403);
  }

  const shouldQueryProvider =
    isVerifyEtConfigured() &&
    row.processing_status !== 'credited' &&
    (row.processing_status === 'queued' ||
      row.processing_status === 'submitted_to_provider' ||
      (isAdminAction && row.verification_status !== 'verified'));

  if (shouldQueryProvider) {
    try {
      const apiResp = row.verify_et_request_id
        ? await fetchVerificationStatus(row.verify_et_request_id)
        : await submitTelebirrVerification({
            depositId: row.id,
            transactionReference: row.transaction_reference,
            waitMs: 8000,
          });

      if (apiResp.requestId && !row.verify_et_request_id) {
        db.prepare(
          'UPDATE telebirr_deposits SET verify_et_request_id = ?, updated_at = ? WHERE id = ?'
        ).run(apiResp.requestId, Date.now(), row.id);
      }

      if (!apiResp.queued && (apiResp.data || !apiResp.success)) {
        processVerificationOutcome({
          depositId: row.id,
          providerStatus: apiResp.status || (apiResp.success ? 'verified' : 'failed'),
          data: apiResp.data,
          failureMessage: apiResp.message,
          actorId: isAdminAction ? requester.id : null,
          source: isAdminAction ? 'admin_reverify' : 'poll',
        });
      }
    } catch {
      // Return current persisted status if polling fails transiently
    }
  }

  const latestRow = db
    .prepare(`
      SELECT d.*, u.username AS player_username, u.display_name AS player_display_name
      FROM telebirr_deposits d
      LEFT JOIN users u ON u.id = d.player_id
      WHERE d.id = ?
    `)
    .get(depositId) as TelebirrDepositRow & {
    player_username?: string;
    player_display_name?: string;
  };

  const userRow = getUserById(latestRow.player_id);
  return {
    deposit: isAdminAction
      ? sanitizeDepositForAdmin(latestRow)
      : sanitizeDepositForPlayer(latestRow),
    newBalance: userRow ? minorToEtb(userRow.balance_minor) : 0,
    auditEvents: isAdminAction ? listPaymentAuditEventsForDeposit(depositId) : undefined,
  };
}

export function getWalletSummaryForPlayer(user: PublicUser) {
  const freshUser = getUserById(user.id);
  const balance = freshUser ? minorToEtb(freshUser.balance_minor) : roundMoney(user.balance);
  const ledger = walletService.listUserLedger(user.id, 30);
  const recentDeposits = (
    db
      .prepare(
        'SELECT * FROM telebirr_deposits WHERE player_id = ? ORDER BY created_at DESC LIMIT 20'
      )
      .all(user.id) as TelebirrDepositRow[]
  ).map(sanitizeDepositForPlayer);

  return {
    balance,
    currency: 'ETB' as const,
    instructions: getTelebirrInstructions(),
    recentDeposits,
    ledger,
  };
}

export function listPlayerDeposits(playerId: string, limit: number = 50) {
  const rows = db
    .prepare(
      'SELECT * FROM telebirr_deposits WHERE player_id = ? ORDER BY created_at DESC LIMIT ?'
    )
    .all(playerId, limit) as TelebirrDepositRow[];
  return rows.map(sanitizeDepositForPlayer);
}

export function listAllDepositsForAdmin(filters?: {
  status?: string;
  search?: string;
  limit?: number;
}) {
  const limit = Math.min(200, Math.max(1, Number(filters?.limit) || 100));
  const whereClauses: string[] = [];
  const params: unknown[] = [];

  if (filters?.status && filters.status !== 'all') {
    whereClauses.push('(d.verification_status = ? OR d.processing_status = ?)');
    params.push(filters.status, filters.status);
  }

  if (filters?.search && filters.search.trim()) {
    const q = `%${filters.search.trim()}%`;
    whereClauses.push(
      '(d.transaction_reference LIKE ? OR d.id LIKE ? OR d.verify_et_request_id LIKE ? OR u.username LIKE ? OR u.display_name LIKE ?)'
    );
    params.push(q, q, q, q, q);
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
  const rows = db
    .prepare(`
      SELECT d.*, u.username AS player_username, u.display_name AS player_display_name
      FROM telebirr_deposits d
      LEFT JOIN users u ON u.id = d.player_id
      ${whereSql}
      ORDER BY d.created_at DESC
      LIMIT ?
    `)
    .all(...params, limit) as Array<
    TelebirrDepositRow & { player_username?: string; player_display_name?: string }
  >;

  return rows.map(sanitizeDepositForAdmin);
}

export function listAdminLedger(limit: number = 100) {
  return walletService.listAllLedger(limit);
}
