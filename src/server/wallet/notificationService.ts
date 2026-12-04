import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { db } from '../db/sqlite.ts';
import type {
  FinancialNotification,
  NotificationAudience,
  NotificationCategory,
  NotificationListResponse,
  NotificationSeverity,
} from '../../types/wallet.ts';

export interface CreateNotificationInput {
  audience: NotificationAudience;
  recipientUserId?: string | null;
  category: NotificationCategory;
  eventType: string;
  severity: NotificationSeverity;
  title: string;
  message: string;
  amountETB?: number | null;
  currency?: 'ETB';
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  referenceId?: string | null;
  metadata?: Record<string, unknown>;
  dedupeKey?: string | null;
  createdAt?: number;
}

type NotificationBroadcaster = (notification: FinancialNotification) => void;
let registeredBroadcaster: NotificationBroadcaster | null = null;

export function setNotificationBroadcaster(broadcaster: NotificationBroadcaster | null): void {
  registeredBroadcaster = broadcaster;
}

function parseMetadata(raw: string | null | undefined): Record<string, unknown> | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

function mapNotificationRow(row: any): FinancialNotification {
  return {
    id: String(row.id),
    audience: row.audience === 'admin' ? 'admin' : 'player',
    recipientUserId: row.recipient_user_id ?? null,
    category: row.category as NotificationCategory,
    eventType: String(row.event_type),
    severity: (row.severity || 'info') as NotificationSeverity,
    title: String(row.title),
    message: String(row.message),
    amountETB: row.amount_etb !== null && row.amount_etb !== undefined ? Number(row.amount_etb) : null,
    currency: 'ETB',
    relatedEntityType: row.related_entity_type ?? null,
    relatedEntityId: row.related_entity_id ?? null,
    referenceId: row.reference_id ?? null,
    metadata: parseMetadata(row.metadata_json),
    isRead: Number(row.is_read) === 1,
    readAt: row.read_at !== null && row.read_at !== undefined ? Number(row.read_at) : null,
    readBy: row.read_by ?? null,
    createdAt: Number(row.created_at),
  };
}

interface CachedNotificationStmts {
  checkUser: Database.Statement;
  insertNotification: Database.Statement;
  selectById: Database.Statement;
  unreadPlayerCount: Database.Statement;
  unreadAdminCount: Database.Statement;
  selectPlayerById: Database.Statement;
  markPlayerRead: Database.Statement;
  markAllPlayerRead: Database.Statement;
  selectAdminById: Database.Statement;
  markAdminRead: Database.Statement;
  markAllAdminRead: Database.Statement;
}

let cachedNotificationDb: Database.Database | null = null;
let cachedNotificationStmts: CachedNotificationStmts | null = null;

function getNotificationStmts(): CachedNotificationStmts {
  if (cachedNotificationStmts && cachedNotificationDb === db) {
    return cachedNotificationStmts;
  }
  cachedNotificationDb = db;
  cachedNotificationStmts = {
    checkUser: db.prepare('SELECT id FROM users WHERE id = ?'),
    insertNotification: db.prepare(
      `INSERT OR IGNORE INTO notifications (
        id, audience, recipient_user_id, category, event_type, severity,
        title, message, amount_etb, currency, related_entity_type, related_entity_id,
        reference_id, metadata_json, dedupe_key, is_read, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
    ),
    selectById: db.prepare('SELECT * FROM notifications WHERE id = ?'),
    unreadPlayerCount: db.prepare(
      `SELECT COUNT(*) AS cnt FROM notifications
       WHERE audience = 'player' AND recipient_user_id = ? AND is_read = 0`
    ),
    unreadAdminCount: db.prepare(
      `SELECT COUNT(*) AS cnt FROM notifications
       WHERE audience = 'admin' AND is_read = 0`
    ),
    selectPlayerById: db.prepare(
      `SELECT * FROM notifications
       WHERE id = ? AND audience = 'player' AND recipient_user_id = ?`
    ),
    markPlayerRead: db.prepare(
      `UPDATE notifications
       SET is_read = 1, read_at = ?, read_by = ?
       WHERE id = ? AND audience = 'player' AND recipient_user_id = ?`
    ),
    markAllPlayerRead: db.prepare(
      `UPDATE notifications
       SET is_read = 1, read_at = ?, read_by = ?
       WHERE audience = 'player' AND recipient_user_id = ? AND is_read = 0`
    ),
    selectAdminById: db.prepare("SELECT * FROM notifications WHERE id = ? AND audience = 'admin'"),
    markAdminRead: db.prepare(
      `UPDATE notifications
       SET is_read = 1, read_at = ?, read_by = ?
       WHERE id = ? AND audience = 'admin'`
    ),
    markAllAdminRead: db.prepare(
      `UPDATE notifications
       SET is_read = 1, read_at = ?, read_by = ?
       WHERE audience = 'admin' AND is_read = 0`
    ),
  };
  return cachedNotificationStmts;
}

export function createFinancialNotification(
  input: CreateNotificationInput
): { created: boolean; notification: FinancialNotification | null } {
  const audience: NotificationAudience = input.audience === 'admin' ? 'admin' : 'player';
  const recipientUserId = audience === 'player' ? (input.recipientUserId || '').trim() : null;
  if (audience === 'player' && !recipientUserId) {
    return { created: false, notification: null };
  }

  const stmts = getNotificationStmts();

  // Ensure recipient exists before inserting FK-constrained player notification
  if (audience === 'player' && recipientUserId) {
    const exists = stmts.checkUser.get(recipientUserId);
    if (!exists) {
      return { created: false, notification: null };
    }
  }

  const now = typeof input.createdAt === 'number' && Number.isFinite(input.createdAt) ? input.createdAt : Date.now();
  const id = `ntf-${crypto.randomUUID()}`;
  const cleanDedupeKey = input.dedupeKey?.trim() || null;
  const amountVal =
    input.amountETB !== null && input.amountETB !== undefined && Number.isFinite(Number(input.amountETB))
      ? Math.round(Number(input.amountETB) * 100) / 100
      : null;

  const info = stmts.insertNotification.run(
    id,
    audience,
    recipientUserId,
    input.category,
    input.eventType,
    input.severity,
    input.title.trim(),
    input.message.trim(),
    amountVal,
    input.currency || 'ETB',
    input.relatedEntityType ?? null,
    input.relatedEntityId ?? null,
    input.referenceId ?? null,
    input.metadata ? JSON.stringify(input.metadata) : null,
    cleanDedupeKey,
    now
  );

  if (info.changes === 0) {
    // Deduplicated — do not re-broadcast duplicate notification
    return { created: false, notification: null };
  }

  const row = stmts.selectById.get(id);
  if (!row) {
    return { created: false, notification: null };
  }

  const mapped = mapNotificationRow(row);
  if (registeredBroadcaster) {
    try {
      registeredBroadcaster(mapped);
    } catch {
      // Never allow SSE broadcast errors to disrupt committed financial state
    }
  }
  return { created: true, notification: mapped };
}

export function safeEmitFinancialNotification(input: CreateNotificationInput): void {
  try {
    createFinancialNotification(input);
  } catch (err) {
    console.error('Notification emission error:', err);
  }
}

export function listPlayerNotifications(
  userId: string,
  options?: {
    unreadOnly?: boolean;
    category?: string;
    limit?: number;
    offset?: number;
  }
): NotificationListResponse {
  const limit = Math.min(200, Math.max(1, Math.floor(Number(options?.limit ?? 80))));
  const offset = Math.max(0, Math.floor(Number(options?.offset ?? 0)));

  const whereParts = ["audience = 'player'", 'recipient_user_id = ?'];
  const params: any[] = [userId];

  if (options?.unreadOnly) {
    whereParts.push('is_read = 0');
  }
  if (options?.category && options.category !== 'ALL') {
    whereParts.push('category = ?');
    params.push(options.category.toUpperCase());
  }

  const whereSql = whereParts.join(' AND ');
  const rows = db
    .prepare(
      `SELECT * FROM notifications
       WHERE ${whereSql}
       ORDER BY created_at DESC, rowid DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset) as any[];

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM notifications WHERE ${whereSql}`)
    .get(...params) as { cnt: number };

  const unreadRow = getNotificationStmts().unreadPlayerCount.get(userId) as { cnt: number };

  return {
    notifications: rows.map(mapNotificationRow),
    unreadCount: Number(unreadRow?.cnt ?? 0),
    total: Number(totalRow?.cnt ?? 0),
  };
}

export function markPlayerNotificationRead(
  userId: string,
  notificationId: string
): { found: boolean; notification: FinancialNotification | null; unreadCount: number } {
  const stmts = getNotificationStmts();
  const existing = stmts.selectPlayerById.get(notificationId, userId) as any;

  if (!existing) {
    const unreadRow = stmts.unreadPlayerCount.get(userId) as { cnt: number };
    return {
      found: false,
      notification: null,
      unreadCount: Number(unreadRow?.cnt ?? 0),
    };
  }

  if (Number(existing.is_read) === 0) {
    const now = Date.now();
    stmts.markPlayerRead.run(now, userId, notificationId, userId);
  }

  const updated = stmts.selectById.get(notificationId);
  const unreadRow = stmts.unreadPlayerCount.get(userId) as { cnt: number };

  return {
    found: true,
    notification: updated ? mapNotificationRow(updated) : null,
    unreadCount: Number(unreadRow?.cnt ?? 0),
  };
}

export function markAllPlayerNotificationsRead(userId: string): { updatedCount: number; unreadCount: number } {
  const now = Date.now();
  const info = getNotificationStmts().markAllPlayerRead.run(now, userId, userId);

  return {
    updatedCount: Number(info.changes ?? 0),
    unreadCount: 0,
  };
}

export function listAdminNotifications(options?: {
  unreadOnly?: boolean;
  category?: string;
  severity?: string;
  search?: string;
  limit?: number;
  offset?: number;
}): NotificationListResponse {
  const limit = Math.min(250, Math.max(1, Math.floor(Number(options?.limit ?? 100))));
  const offset = Math.max(0, Math.floor(Number(options?.offset ?? 0)));

  const whereParts = ["audience = 'admin'"];
  const params: any[] = [];

  if (options?.unreadOnly) {
    whereParts.push('is_read = 0');
  }
  if (options?.category && options.category !== 'ALL') {
    whereParts.push('category = ?');
    params.push(options.category.toUpperCase());
  }
  if (options?.severity && options.severity !== 'ALL') {
    whereParts.push('severity = ?');
    params.push(options.severity.toLowerCase());
  }
  if (options?.search && options.search.trim()) {
    const q = `%${options.search.trim()}%`;
    whereParts.push(
      '(title LIKE ? OR message LIKE ? OR event_type LIKE ? OR COALESCE(reference_id, \'\') LIKE ? OR COALESCE(related_entity_id, \'\') LIKE ?)'
    );
    params.push(q, q, q, q, q);
  }

  const whereSql = whereParts.join(' AND ');
  const rows = db
    .prepare(
      `SELECT * FROM notifications
       WHERE ${whereSql}
       ORDER BY created_at DESC, rowid DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset) as any[];

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM notifications WHERE ${whereSql}`)
    .get(...params) as { cnt: number };

  const unreadRow = getNotificationStmts().unreadAdminCount.get() as { cnt: number };

  return {
    notifications: rows.map(mapNotificationRow),
    unreadCount: Number(unreadRow?.cnt ?? 0),
    total: Number(totalRow?.cnt ?? 0),
  };
}

export function markAdminNotificationRead(
  adminId: string,
  notificationId: string
): { found: boolean; notification: FinancialNotification | null; unreadCount: number } {
  const stmts = getNotificationStmts();
  const existing = stmts.selectAdminById.get(notificationId) as any;

  if (!existing) {
    const unreadRow = stmts.unreadAdminCount.get() as { cnt: number };
    return {
      found: false,
      notification: null,
      unreadCount: Number(unreadRow?.cnt ?? 0),
    };
  }

  if (Number(existing.is_read) === 0) {
    const now = Date.now();
    stmts.markAdminRead.run(now, adminId, notificationId);
  }

  const updated = stmts.selectById.get(notificationId);
  const unreadRow = stmts.unreadAdminCount.get() as { cnt: number };

  return {
    found: true,
    notification: updated ? mapNotificationRow(updated) : null,
    unreadCount: Number(unreadRow?.cnt ?? 0),
  };
}

export function markAllAdminNotificationsRead(adminId: string): { updatedCount: number; unreadCount: number } {
  const now = Date.now();
  const info = getNotificationStmts().markAllAdminRead.run(now, adminId);

  return {
    updatedCount: Number(info.changes ?? 0),
    unreadCount: 0,
  };
}
