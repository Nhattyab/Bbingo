import crypto from 'node:crypto';
import { db } from '../db/sqlite.ts';

export interface PaymentAuditEventRow {
  id: string;
  deposit_id: string | null;
  actor_id: string | null;
  actor_role: string;
  event_type: string;
  details: string;
  metadata: string | null;
  created_at: number;
}

type GlobalAuditCallback = (
  actorId: string,
  actorName: string,
  actorRole: 'admin' | 'host' | 'system' | 'player',
  action: string,
  entityType: 'game' | 'card' | 'claim' | 'winner' | 'player' | 'settings',
  entityId: string | undefined,
  details: string,
  severity?: 'info' | 'warning' | 'critical'
) => void;

let globalAuditHook: GlobalAuditCallback | null = null;

export function registerGlobalAuditHook(cb: GlobalAuditCallback): void {
  globalAuditHook = cb;
}

export function recordPaymentAuditEvent(params: {
  depositId?: string | null;
  actorId?: string | null;
  actorName?: string;
  actorRole: 'player' | 'admin' | 'system' | 'webhook';
  eventType: string;
  details: string;
  metadata?: Record<string, unknown>;
  severity?: 'info' | 'warning' | 'critical';
}): PaymentAuditEventRow {
  const id = `paudit-${crypto.randomUUID()}`;
  const createdAt = Date.now();
  const metadataJson = params.metadata ? JSON.stringify(params.metadata) : null;

  db.prepare(`
    INSERT INTO payment_audit_events (
      id, deposit_id, actor_id, actor_role, event_type, details, metadata, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.depositId ?? null,
    params.actorId ?? null,
    params.actorRole,
    params.eventType,
    params.details,
    metadataJson,
    createdAt
  );

  if (globalAuditHook) {
    const mappedRole =
      params.actorRole === 'webhook' ? 'system' : params.actorRole;
    globalAuditHook(
      params.actorId || 'system',
      params.actorName || (params.actorRole === 'webhook' ? 'Verify.ET Webhook' : 'Payment Engine'),
      mappedRole,
      params.eventType,
      'player',
      params.depositId || params.actorId || undefined,
      params.details,
      params.severity || 'info'
    );
  }

  return {
    id,
    deposit_id: params.depositId ?? null,
    actor_id: params.actorId ?? null,
    actor_role: params.actorRole,
    event_type: params.eventType,
    details: params.details,
    metadata: metadataJson,
    created_at: createdAt,
  };
}

export function listPaymentAuditEventsForDeposit(depositId: string): PaymentAuditEventRow[] {
  return db
    .prepare('SELECT * FROM payment_audit_events WHERE deposit_id = ? ORDER BY created_at DESC')
    .all(depositId) as PaymentAuditEventRow[];
}
