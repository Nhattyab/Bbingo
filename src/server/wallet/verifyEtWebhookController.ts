import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { db } from '../db/sqlite.ts';
import { recordPaymentAuditEvent } from './paymentAuditService.ts';
import { processVerificationOutcome } from './verificationProcessor.ts';
import type { TelebirrDepositRow } from './walletService.ts';
import type { VerifyEtData } from './verifyEtClient.ts';

const MAX_WEBHOOK_SKEW_MS = 5 * 60 * 1000;

function parseTimestampMs(rawTimestamp: string): number | null {
  const num = Number(rawTimestamp);
  if (Number.isFinite(num) && num > 0) {
    // Distinguish Unix seconds (10 digits) vs milliseconds (13 digits)
    return num < 1e12 ? num * 1000 : num;
  }
  const parsed = Date.parse(rawTimestamp);
  return Number.isFinite(parsed) ? parsed : null;
}

export function verifyEtWebhookHandler(req: Request, res: Response) {
  const secret = (process.env.VERIFY_ET_WEBHOOK_SECRET || '').trim();
  if (!secret) {
    return res.status(503).json({ error: 'Webhook verification secret is not configured.' });
  }

  const timestamp = req.header('X-Webhook-Timestamp') || '';
  const rawSignature = req.header('X-Webhook-Signature') || '';
  const eventHeader = req.header('X-Webhook-Event') || '';

  if (!timestamp || !rawSignature) {
    return res.status(400).json({ error: 'Missing webhook signature headers.' });
  }

  const tsMs = parseTimestampMs(timestamp);
  if (tsMs === null || Math.abs(Date.now() - tsMs) > MAX_WEBHOOK_SKEW_MS) {
    return res.status(400).json({ error: 'Expired or invalid webhook timestamp.' });
  }

  const rawBody = Buffer.isBuffer(req.body)
    ? req.body.toString('utf8')
    : typeof req.body === 'string'
    ? req.body
    : JSON.stringify(req.body || {});

  const signature = rawSignature.startsWith('sha256=')
    ? rawSignature.slice(7).trim()
    : rawSignature.trim();

  const expectedSignature = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expectedBuf = Buffer.from(expectedSignature, 'utf8');

  if (
    sigBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expectedBuf)
  ) {
    recordPaymentAuditEvent({
      actorId: 'verify-et-webhook',
      actorRole: 'webhook',
      eventType: 'WEBHOOK_INVALID_SIGNATURE',
      details: 'Rejected Verify.ET webhook due to invalid HMAC-SHA256 signature.',
      severity: 'critical',
    });
    return res.status(400).json({ error: 'Invalid webhook signature.' });
  }

  let event: any;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return res.status(400).json({ error: 'Malformed webhook JSON payload.' });
  }

  const eventType = event?.type || eventHeader;
  const payload = event?.payload || event;

  if (eventType === 'verification.completed' || payload?.requestId) {
    const requestId = payload?.requestId ? String(payload.requestId) : null;
    const status = String(payload?.status || payload?.data?.processingStatus || '');
    const data = payload?.data as VerifyEtData | undefined;

    if (requestId) {
      const deposit = db
        .prepare('SELECT * FROM telebirr_deposits WHERE verify_et_request_id = ?')
        .get(requestId) as TelebirrDepositRow | undefined;

      if (deposit) {
        try {
          processVerificationOutcome({
            depositId: deposit.id,
            providerStatus: status,
            data,
            failureMessage: payload?.message || payload?.error,
            source: 'webhook',
          });
        } catch (err: any) {
          recordPaymentAuditEvent({
            depositId: deposit.id,
            actorId: 'verify-et-webhook',
            actorRole: 'webhook',
            eventType: 'WEBHOOK_PROCESSING_ERROR',
            details: err instanceof Error ? err.message : 'Failed to process webhook payload.',
            severity: 'critical',
          });
        }
      } else {
        recordPaymentAuditEvent({
          actorId: 'verify-et-webhook',
          actorRole: 'webhook',
          eventType: 'WEBHOOK_UNMATCHED_REQUEST',
          details: `Received Verify.ET webhook for unknown requestId '${requestId}'.`,
          severity: 'warning',
        });
      }
    }
  }

  return res.status(204).send();
}
