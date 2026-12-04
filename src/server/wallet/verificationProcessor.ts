import { db, etbToMinor, minorToEtb, roundMoney } from '../db/sqlite.ts';
import { recordPaymentAuditEvent } from './paymentAuditService.ts';
import {
  type TelebirrDepositRow,
  walletService,
} from './walletService.ts';
import type { VerifyEtData } from './verifyEtClient.ts';

export function parseTelebirrAmount(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? roundMoney(raw) : null;
  }
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/,/g, '')
    .replace(/\b(birr|etb)\b/gi, '')
    .trim();
  const match = cleaned.match(/^([0-9]+(?:\.[0-9]{1,4})?)$/);
  if (!match) {
    const looseMatch = cleaned.match(/([0-9]+(?:\.[0-9]{1,4})?)/);
    if (!looseMatch) return null;
    const val = parseFloat(looseMatch[1]);
    return Number.isFinite(val) && val > 0 ? roundMoney(val) : null;
  }
  const val = parseFloat(match[1]);
  return Number.isFinite(val) && val > 0 ? roundMoney(val) : null;
}

function normalizePhoneDigits(value: string): string {
  const digits = value.replace(/[^0-9*]/g, '');
  if (digits.startsWith('251')) return digits.slice(3);
  if (digits.startsWith('0')) return digits.slice(1);
  return digits;
}

function matchesConfiguredReceiver(
  verifiedAccount?: string | null,
  verifiedName?: string | null
): { ok: boolean; reason?: string } {
  const expectedAccount = (process.env.TELEBIRR_RECEIVING_ACCOUNT || '').trim();
  const expectedName = (process.env.TELEBIRR_RECEIVING_NAME || '').trim();

  if (expectedAccount) {
    if (!verifiedAccount) {
      return {
        ok: false,
        reason: 'Telebirr receipt did not include a credited receiver account number.',
      };
    }
    const expNorm = normalizePhoneDigits(expectedAccount);
    const actNorm = normalizePhoneDigits(verifiedAccount);

    if (!actNorm.includes('*')) {
      if (expNorm !== actNorm) {
        return {
          ok: false,
          reason: `Receiver account mismatch: expected ${expectedAccount}, got ${verifiedAccount}.`,
        };
      }
    } else {
      const regexPattern =
        '^' +
        actNorm
          .split('*')
          .map((seg) => seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('.*') +
        '$';
      const re = new RegExp(regexPattern);
      if (!re.test(expNorm)) {
        return {
          ok: false,
          reason: `Receiver masked account mismatch: expected ${expectedAccount}, got ${verifiedAccount}.`,
        };
      }
    }
  }

  if (expectedName) {
    if (!verifiedName) {
      return {
        ok: false,
        reason: 'Telebirr receipt did not include a credited receiver name.',
      };
    }
    const normExpName = expectedName.toLowerCase().replace(/\s+/g, ' ').trim();
    const normActName = verifiedName.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!normActName.includes(normExpName) && !normExpName.includes(normActName)) {
      return {
        ok: false,
        reason: `Receiver name mismatch: expected "${expectedName}", got "${verifiedName}".`,
      };
    }
  }

  return { ok: true };
}

export function processVerificationOutcome(params: {
  depositId: string;
  providerStatus: 'verified' | 'failed' | 'pending' | string;
  data?: VerifyEtData;
  failureMessage?: string;
  actorId?: string | null;
  source: 'sync' | 'poll' | 'webhook' | 'admin_reverify';
}): {
  deposit: TelebirrDepositRow;
  credited: boolean;
  newBalance?: number;
} {
  const deposit = db
    .prepare('SELECT * FROM telebirr_deposits WHERE id = ?')
    .get(params.depositId) as TelebirrDepositRow | undefined;

  if (!deposit) {
    throw new Error(`Deposit '${params.depositId}' not found.`);
  }

  // Idempotent guard: already finalized & credited
  if (deposit.processing_status === 'credited' && deposit.wallet_ledger_id) {
    const userRow = db
      .prepare('SELECT balance_minor FROM users WHERE id = ?')
      .get(deposit.player_id) as { balance_minor: number } | undefined;
    return {
      deposit,
      credited: false,
      newBalance: minorToEtb(Number(userRow?.balance_minor ?? 0)),
    };
  }

  const now = Date.now();
  const data = params.data;
  const processingStatus = String(data?.processingStatus || params.providerStatus || '').toLowerCase();

  // Still queued / pending on Verify.ET
  if (
    processingStatus === 'pending' ||
    processingStatus === 'queued' ||
    processingStatus === 'processing'
  ) {
    db.transaction(() => {
      db.prepare(`
        UPDATE telebirr_deposits
        SET processing_status = 'queued',
            updated_at = ?
        WHERE id = ? AND processing_status != 'credited'
      `).run(now, deposit.id);

      if (deposit.processing_status !== 'queued') {
        walletService.recordDepositStatusTransition({
          depositId: deposit.id,
          previousVerificationStatus: deposit.verification_status,
          newVerificationStatus: deposit.verification_status,
          previousProcessingStatus: deposit.processing_status,
          newProcessingStatus: 'queued',
          reason: `Verification queued (${params.source})`,
          actorId: params.actorId || 'system',
          createdAt: now,
        });
      }
    }).immediate();

    const updated = db
      .prepare('SELECT * FROM telebirr_deposits WHERE id = ?')
      .get(deposit.id) as TelebirrDepositRow;
    return { deposit: updated, credited: false };
  }

  const rawJson = data ? JSON.stringify(data) : null;

  // Failed on Verify.ET
  if (
    params.providerStatus === 'failed' ||
    params.providerStatus === 'not_found' ||
    processingStatus === 'failed' ||
    !data
  ) {
    const reason =
      params.failureMessage ||
      (typeof data?.error === 'string' && data.error) ||
      (typeof data?.message === 'string' && data.message) ||
      'Telebirr transaction could not be verified by Verify.ET.';

    db.transaction(() => {
      db.prepare(`
        UPDATE telebirr_deposits
        SET verification_status = 'failed',
            processing_status = 'failed',
            provider_transaction_status = ?,
            provider_raw_payload = ?,
            verified_at = ?,
            failure_reason = ?,
            updated_at = ?
        WHERE id = ? AND processing_status != 'credited'
      `).run(
        typeof data?.transactionStatus === 'string' ? data.transactionStatus : null,
        rawJson,
        now,
        reason,
        now,
        deposit.id
      );

      walletService.recordDepositStatusTransition({
        depositId: deposit.id,
        previousVerificationStatus: deposit.verification_status,
        newVerificationStatus: 'failed',
        previousProcessingStatus: deposit.processing_status,
        newProcessingStatus: 'failed',
        reason,
        actorId: params.actorId || 'system',
        createdAt: now,
      });
    }).immediate();

    recordPaymentAuditEvent({
      depositId: deposit.id,
      actorId: params.actorId || 'system',
      actorRole: params.source === 'webhook' ? 'webhook' : params.actorId ? 'admin' : 'system',
      eventType: 'DEPOSIT_VERIFICATION_FAILED',
      details: `Verification failed (${params.source}) for ref ${deposit.transaction_reference}: ${reason}`,
      metadata: { source: params.source },
      severity: 'warning',
    });

    const updated = db
      .prepare('SELECT * FROM telebirr_deposits WHERE id = ?')
      .get(deposit.id) as TelebirrDepositRow;
    return { deposit: updated, credited: false };
  }

  // Check Telebirr receipt transactionStatus
  const txStatus = String(data.transactionStatus || '').trim();
  const isCompletedTx =
    txStatus.toLowerCase() === 'completed' ||
    txStatus.toLowerCase() === 'success' ||
    txStatus.toLowerCase() === 'paid';

  if (!isCompletedTx) {
    const reason = `Telebirr transaction status is '${txStatus || 'unknown'}' (not Completed).`;
    db.transaction(() => {
      db.prepare(`
        UPDATE telebirr_deposits
        SET verification_status = 'rejected',
            processing_status = 'failed',
            provider_transaction_status = ?,
            provider_raw_payload = ?,
            verified_at = ?,
            failure_reason = ?,
            updated_at = ?
        WHERE id = ? AND processing_status != 'credited'
      `).run(txStatus || null, rawJson, now, reason, now, deposit.id);

      walletService.recordDepositStatusTransition({
        depositId: deposit.id,
        previousVerificationStatus: deposit.verification_status,
        newVerificationStatus: 'rejected',
        previousProcessingStatus: deposit.processing_status,
        newProcessingStatus: 'failed',
        reason,
        actorId: params.actorId || 'system',
        createdAt: now,
      });
    }).immediate();

    recordPaymentAuditEvent({
      depositId: deposit.id,
      actorId: params.actorId || 'system',
      actorRole: params.source === 'webhook' ? 'webhook' : 'system',
      eventType: 'DEPOSIT_REJECTED_STATUS',
      details: reason,
      severity: 'warning',
    });

    const updated = db
      .prepare('SELECT * FROM telebirr_deposits WHERE id = ?')
      .get(deposit.id) as TelebirrDepositRow;
    return { deposit: updated, credited: false };
  }

  // Check receipt number consistency if returned
  if (
    typeof data.receiptNo === 'string' &&
    data.receiptNo.trim().toUpperCase() !== deposit.transaction_reference.toUpperCase()
  ) {
    const reason = `Receipt reference mismatch: submitted '${deposit.transaction_reference}', Verify.ET returned '${data.receiptNo}'.`;
    db.transaction(() => {
      db.prepare(`
        UPDATE telebirr_deposits
        SET verification_status = 'rejected',
            processing_status = 'failed',
            provider_transaction_status = ?,
            provider_raw_payload = ?,
            verified_at = ?,
            failure_reason = ?,
            updated_at = ?
        WHERE id = ? AND processing_status != 'credited'
      `).run(txStatus, rawJson, now, reason, now, deposit.id);

      walletService.recordDepositStatusTransition({
        depositId: deposit.id,
        previousVerificationStatus: deposit.verification_status,
        newVerificationStatus: 'rejected',
        previousProcessingStatus: deposit.processing_status,
        newProcessingStatus: 'failed',
        reason,
        actorId: params.actorId || 'system',
        createdAt: now,
      });
    }).immediate();

    recordPaymentAuditEvent({
      depositId: deposit.id,
      actorId: params.actorId || 'system',
      actorRole: params.source === 'webhook' ? 'webhook' : 'system',
      eventType: 'DEPOSIT_REFERENCE_MISMATCH',
      details: reason,
      severity: 'critical',
    });

    const updated = db
      .prepare('SELECT * FROM telebirr_deposits WHERE id = ?')
      .get(deposit.id) as TelebirrDepositRow;
    return { deposit: updated, credited: false };
  }

  // Parse settledAmount (never trust player-declared amount as proof!)
  const verifiedAmountEtb = parseTelebirrAmount(data.settledAmount);
  if (verifiedAmountEtb === null) {
    const reason = `Could not parse valid settledAmount from Verify.ET response (${String(data.settledAmount ?? 'missing')}).`;
    db.transaction(() => {
      db.prepare(`
        UPDATE telebirr_deposits
        SET verification_status = 'failed',
            processing_status = 'failed',
            provider_transaction_status = ?,
            provider_raw_payload = ?,
            verified_at = ?,
            failure_reason = ?,
            updated_at = ?
        WHERE id = ? AND processing_status != 'credited'
      `).run(txStatus, rawJson, now, reason, now, deposit.id);

      walletService.recordDepositStatusTransition({
        depositId: deposit.id,
        previousVerificationStatus: deposit.verification_status,
        newVerificationStatus: 'failed',
        previousProcessingStatus: deposit.processing_status,
        newProcessingStatus: 'failed',
        reason,
        actorId: params.actorId || 'system',
        createdAt: now,
      });
    }).immediate();

    recordPaymentAuditEvent({
      depositId: deposit.id,
      actorId: params.actorId || 'system',
      actorRole: params.source === 'webhook' ? 'webhook' : 'system',
      eventType: 'DEPOSIT_AMOUNT_UNPARSEABLE',
      details: reason,
      severity: 'warning',
    });

    const updated = db
      .prepare('SELECT * FROM telebirr_deposits WHERE id = ?')
      .get(deposit.id) as TelebirrDepositRow;
    return { deposit: updated, credited: false };
  }

  const verifiedAmountMinor = etbToMinor(verifiedAmountEtb);
  const receiverAccount =
    typeof data.creditedPartyAccountNo === 'string' ? data.creditedPartyAccountNo : null;
  const receiverName =
    typeof data.creditedPartyName === 'string' ? data.creditedPartyName : null;
  const payerAccount =
    typeof data.payerTelebirrNo === 'string' ? data.payerTelebirrNo : null;
  const payerName = typeof data.payerName === 'string' ? data.payerName : null;

  // Validate receiver account/name if configured
  const receiverCheck = matchesConfiguredReceiver(receiverAccount, receiverName);
  if (!receiverCheck.ok) {
    const reason = receiverCheck.reason || 'Receiver validation failed.';
    db.transaction(() => {
      db.prepare(`
        UPDATE telebirr_deposits
        SET verification_status = 'rejected',
            processing_status = 'failed',
            verified_amount_minor = ?,
            receiver_account = ?,
            receiver_name = ?,
            payer_account = ?,
            payer_name = ?,
            provider_transaction_status = ?,
            provider_raw_payload = ?,
            verified_at = ?,
            failure_reason = ?,
            updated_at = ?
        WHERE id = ? AND processing_status != 'credited'
      `).run(
        verifiedAmountMinor,
        receiverAccount,
        receiverName,
        payerAccount,
        payerName,
        txStatus,
        rawJson,
        now,
        reason,
        now,
        deposit.id
      );

      walletService.recordDepositStatusTransition({
        depositId: deposit.id,
        previousVerificationStatus: deposit.verification_status,
        newVerificationStatus: 'rejected',
        previousProcessingStatus: deposit.processing_status,
        newProcessingStatus: 'failed',
        reason,
        actorId: params.actorId || 'system',
        createdAt: now,
      });
    }).immediate();

    recordPaymentAuditEvent({
      depositId: deposit.id,
      actorId: params.actorId || 'system',
      actorRole: params.source === 'webhook' ? 'webhook' : 'system',
      eventType: 'DEPOSIT_RECEIVER_MISMATCH',
      details: reason,
      severity: 'critical',
    });

    const updated = db
      .prepare('SELECT * FROM telebirr_deposits WHERE id = ?')
      .get(deposit.id) as TelebirrDepositRow;
    return { deposit: updated, credited: false };
  }

  // STRICT AMOUNT MISMATCH POLICY: Reject & flag if verified_amount_minor != declared_amount_minor
  const declaredEtb = minorToEtb(deposit.declared_amount_minor);
  if (deposit.declared_amount_minor !== verifiedAmountMinor) {
    const reason = `Amount mismatch: declared ${declaredEtb.toFixed(2)} ETB, but Telebirr receipt verified ${verifiedAmountEtb.toFixed(2)} ETB. Deposit flagged and strictly rejected.`;
    db.transaction(() => {
      db.prepare(`
        UPDATE telebirr_deposits
        SET verification_status = 'mismatch',
            processing_status = 'failed',
            verified_amount_minor = ?,
            receiver_account = ?,
            receiver_name = ?,
            payer_account = ?,
            payer_name = ?,
            provider_transaction_status = ?,
            provider_raw_payload = ?,
            verified_at = ?,
            failure_reason = ?,
            updated_at = ?
        WHERE id = ? AND processing_status != 'credited'
      `).run(
        verifiedAmountMinor,
        receiverAccount,
        receiverName,
        payerAccount,
        payerName,
        txStatus,
        rawJson,
        now,
        reason,
        now,
        deposit.id
      );

      walletService.recordDepositStatusTransition({
        depositId: deposit.id,
        previousVerificationStatus: deposit.verification_status,
        newVerificationStatus: 'mismatch',
        previousProcessingStatus: deposit.processing_status,
        newProcessingStatus: 'failed',
        reason,
        actorId: params.actorId || 'system',
        createdAt: now,
      });
    }).immediate();

    recordPaymentAuditEvent({
      depositId: deposit.id,
      actorId: params.actorId || 'system',
      actorRole: params.source === 'webhook' ? 'webhook' : 'system',
      eventType: 'DEPOSIT_AMOUNT_MISMATCH',
      details: reason,
      metadata: {
        declaredAmount: declaredEtb,
        declaredAmountMinor: deposit.declared_amount_minor,
        verifiedAmount: verifiedAmountEtb,
        verifiedAmountMinor,
        transactionReference: deposit.transaction_reference,
      },
      severity: 'critical',
    });

    const updated = db
      .prepare('SELECT * FROM telebirr_deposits WHERE id = ?')
      .get(deposit.id) as TelebirrDepositRow;
    return { deposit: updated, credited: false };
  }

  // Verified and exact match! Persist verified details then credit atomically via WalletService.
  db.transaction(() => {
    db.prepare(`
      UPDATE telebirr_deposits
      SET verification_status = 'verified',
          processing_status = 'completed',
          verified_amount_minor = ?,
          receiver_account = ?,
          receiver_name = ?,
          payer_account = ?,
          payer_name = ?,
          provider_transaction_status = ?,
          provider_raw_payload = ?,
          verified_at = ?,
          failure_reason = NULL,
          updated_at = ?
      WHERE id = ? AND processing_status != 'credited'
    `).run(
      verifiedAmountMinor,
      receiverAccount,
      receiverName,
      payerAccount,
      payerName,
      txStatus,
      rawJson,
      now,
      now,
      deposit.id
    );

    walletService.recordDepositStatusTransition({
      depositId: deposit.id,
      previousVerificationStatus: deposit.verification_status,
      newVerificationStatus: 'verified',
      previousProcessingStatus: deposit.processing_status,
      newProcessingStatus: 'completed',
      reason: `Verified ${verifiedAmountEtb.toFixed(2)} ETB via Verify.ET (${params.source})`,
      actorId: params.actorId || 'system',
      createdAt: now,
    });
  }).immediate();

  recordPaymentAuditEvent({
    depositId: deposit.id,
    actorId: params.actorId || 'system',
    actorRole: params.source === 'webhook' ? 'webhook' : 'system',
    eventType: 'DEPOSIT_VERIFIED',
    details: `Verify.ET confirmed ${verifiedAmountEtb.toFixed(2)} ETB for Telebirr ref ${deposit.transaction_reference} (${params.source}).`,
    metadata: {
      verifiedAmount: verifiedAmountEtb,
      verifiedAmountMinor,
      receiverAccount,
      payerAccount,
      source: params.source,
    },
    severity: 'info',
  });

  const creditResult = walletService.creditVerifiedDeposit(deposit.id, params.actorId);
  return {
    deposit: creditResult.deposit,
    credited: !creditResult.alreadyCredited,
    newBalance: creditResult.newBalance,
  };
}
