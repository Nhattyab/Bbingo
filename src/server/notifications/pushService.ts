import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { db } from '../db/sqlite.ts';

export type MobilePlatform = 'ios' | 'android' | 'web' | 'unknown';

export interface MobilePushTokenRecord {
  id: string;
  userId: string;
  expoPushToken: string;
  platform: MobilePlatform;
  deviceName: string | null;
  appVersion: string | null;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface PushDispatchPayload {
  title: string;
  body: string;
  data?: Record<string, unknown>;
  sound?: 'default' | null;
  priority?: 'default' | 'normal' | 'high';
}

const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';

export function isValidExpoPushToken(token: string): boolean {
  const trimmed = token.trim();
  return (
    /^ExponentPushToken\[[A-Za-z0-9._-]{8,200}\]$/.test(trimmed) ||
    /^ExpoPushToken\[[A-Za-z0-9._-]{8,200}\]$/.test(trimmed)
  );
}

interface CachedPushStmts {
  upsertToken: Database.Statement;
  disableTokenForUser: Database.Statement;
  disableTokenGlobal: Database.Statement;
  listUserActiveTokens: Database.Statement;
  listAllActiveTokens: Database.Statement;
  touchTokenUsed: Database.Statement;
}

let cachedDb: Database.Database | null = null;
let cachedStmts: CachedPushStmts | null = null;

function getPushStmts(): CachedPushStmts {
  if (cachedStmts && cachedDb === db) return cachedStmts;
  cachedDb = db;
  cachedStmts = {
    upsertToken: db.prepare(`
      INSERT INTO mobile_push_tokens (
        id, user_id, expo_push_token, platform, device_name, app_version,
        enabled, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT(expo_push_token) DO UPDATE SET
        user_id = excluded.user_id,
        platform = excluded.platform,
        device_name = excluded.device_name,
        app_version = excluded.app_version,
        enabled = 1,
        updated_at = excluded.updated_at
    `),
    disableTokenForUser: db.prepare(`
      UPDATE mobile_push_tokens
      SET enabled = 0, updated_at = ?
      WHERE user_id = ? AND expo_push_token = ?
    `),
    disableTokenGlobal: db.prepare(`
      UPDATE mobile_push_tokens
      SET enabled = 0, updated_at = ?
      WHERE expo_push_token = ?
    `),
    listUserActiveTokens: db.prepare(`
      SELECT expo_push_token FROM mobile_push_tokens
      WHERE user_id = ? AND enabled = 1
      ORDER BY updated_at DESC
      LIMIT 15
    `),
    listAllActiveTokens: db.prepare(`
      SELECT expo_push_token FROM mobile_push_tokens
      WHERE enabled = 1
      ORDER BY updated_at DESC
      LIMIT 500
    `),
    touchTokenUsed: db.prepare(`
      UPDATE mobile_push_tokens
      SET last_used_at = ?
      WHERE expo_push_token = ?
    `),
  };
  return cachedStmts;
}

export function registerMobilePushToken(input: {
  userId: string;
  expoPushToken: string;
  platform?: string;
  deviceName?: string | null;
  appVersion?: string | null;
}): MobilePushTokenRecord {
  const token = input.expoPushToken.trim();
  if (!isValidExpoPushToken(token)) {
    throw new Error('Invalid Expo push token format.');
  }
  const rawPlatform = String(input.platform || 'unknown').trim().toLowerCase();
  const platform: MobilePlatform =
    rawPlatform === 'ios' || rawPlatform === 'android' || rawPlatform === 'web'
      ? rawPlatform
      : 'unknown';

  const now = Date.now();
  const id = `mpt-${crypto.randomUUID().slice(0, 12)}`;
  const deviceName = input.deviceName ? String(input.deviceName).trim().slice(0, 80) : null;
  const appVersion = input.appVersion ? String(input.appVersion).trim().slice(0, 32) : null;

  getPushStmts().upsertToken.run(
    id,
    input.userId,
    token,
    platform,
    deviceName,
    appVersion,
    now,
    now
  );

  return {
    id,
    userId: input.userId,
    expoPushToken: token,
    platform,
    deviceName,
    appVersion,
    enabled: true,
    createdAt: now,
    updatedAt: now,
  };
}

export function unregisterMobilePushToken(userId: string, expoPushToken: string): number {
  const info = getPushStmts().disableTokenForUser.run(Date.now(), userId, expoPushToken.trim());
  return info.changes;
}

export function listActivePushTokensForUser(userId: string): string[] {
  const rows = getPushStmts().listUserActiveTokens.all(userId) as Array<{ expo_push_token: string }>;
  return rows.map((r) => r.expo_push_token);
}

async function sendExpoMessages(tokens: string[], payload: PushDispatchPayload): Promise<void> {
  if (tokens.length === 0) return;
  if (process.env.EXPO_PUSH_DISABLED === '1' || process.env.NODE_ENV === 'test') {
    return;
  }

  const stmts = getPushStmts();
  const batchSize = 100;
  for (let i = 0; i < tokens.length; i += batchSize) {
    const chunk = tokens.slice(i, i + batchSize);
    const messages = chunk.map((to) => ({
      to,
      title: payload.title,
      body: payload.body,
      data: payload.data || {},
      sound: payload.sound === null ? undefined : payload.sound || 'default',
      priority: payload.priority || 'high',
    }));

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(EXPO_PUSH_ENDPOINT, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(messages),
        signal: controller.signal,
      });
      if (res.ok) {
        const json = (await res.json().catch(() => null)) as {
          data?: Array<{ status?: string; details?: { error?: string } }>;
        } | null;
        const now = Date.now();
        if (Array.isArray(json?.data)) {
          json.data.forEach((ticket, idx) => {
            const targetToken = chunk[idx];
            if (!targetToken) return;
            if (ticket?.status === 'ok') {
              stmts.touchTokenUsed.run(now, targetToken);
            } else if (ticket?.details?.error === 'DeviceNotRegistered') {
              stmts.disableTokenGlobal.run(now, targetToken);
            }
          });
        }
      }
    } catch {
      // Push delivery is best-effort and must never affect financial or game flows
    } finally {
      clearTimeout(timer);
    }
  }
}

export function dispatchPushNotificationToUser(
  userId: string,
  payload: PushDispatchPayload
): void {
  try {
    const tokens = listActivePushTokensForUser(userId);
    if (tokens.length === 0) return;
    void sendExpoMessages(tokens, payload);
  } catch {
    // Non-blocking best-effort
  }
}

export function dispatchPushNotificationBroadcast(payload: PushDispatchPayload): void {
  try {
    const rows = getPushStmts().listAllActiveTokens.all() as Array<{ expo_push_token: string }>;
    const tokens = rows.map((r) => r.expo_push_token);
    if (tokens.length === 0) return;
    void sendExpoMessages(tokens, payload);
  } catch {
    // Non-blocking best-effort
  }
}
