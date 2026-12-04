import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { db, type DbUserRow, hashPassword, hashPasswordAsync, minorToEtb, roundMoney } from '../db/sqlite.ts';

const configuredSecret = (process.env.AUTH_TOKEN_SECRET || '').trim();
const isProdEnv = process.env.NODE_ENV === 'production';

if (configuredSecret.length < 16) {
  if (isProdEnv) {
    console.warn(
      '[Auth] WARNING: AUTH_TOKEN_SECRET is missing or shorter than 16 characters in production. Using an ephemeral runtime secret; configure AUTH_TOKEN_SECRET for multi-restart token continuity.'
    );
  }
}

const TOKEN_SECRET =
  configuredSecret.length >= 16 ? configuredSecret : crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours
const SSE_TICKET_TTL_MS = 1000 * 90; // 90 seconds
const PASSWORD_RESET_TTL_MS = 1000 * 60 * 15; // 15 minutes

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
  role: 'player' | 'host' | 'admin';
  balance: number;
  phoneNumber?: string;
  accountStatus?: 'active' | 'suspended' | 'frozen';
  stats: {
    gamesPlayed: number;
    bingosWon: number;
    cardsPlayed: number;
  };
}

export interface TokenPayload {
  sub: string;
  role: 'player' | 'host' | 'admin';
  jti: string;
  iat: number;
  exp: number;
}

export interface SseTicketPayload {
  type: 'sse';
  sub: string;
  role: 'player' | 'host' | 'admin';
  iat: number;
  exp: number;
}

export function mapDbUserToPublic(row: DbUserRow): PublicUser {
  const authoritativeBalance =
    typeof row.balance_minor === 'number' && Number.isFinite(row.balance_minor)
      ? minorToEtb(row.balance_minor)
      : roundMoney(Number(row.balance) || 0);

  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    email: row.email,
    role: row.role,
    balance: authoritativeBalance,
    phoneNumber: row.phone_number || undefined,
    accountStatus: (row.account_status || 'active') as 'active' | 'suspended' | 'frozen',
    stats: {
      gamesPlayed: Number(row.games_played) || 0,
      bingosWon: Number(row.bingos_won) || 0,
      cardsPlayed: Number(row.cards_played) || 0,
    },
  };
}

interface CachedAuthStatements {
  getUserById: Database.Statement;
  getUserByIdentifier: Database.Statement;
  listAllUsers: Database.Statement;
  insertSession: Database.Statement;
  getSessionByJti: Database.Statement;
  touchSession: Database.Statement;
  revokeSessionByJti: Database.Statement;
  revokeAllUserSessions: Database.Statement;
  updateFailedAttempts: Database.Statement;
  resetFailedAttempts: Database.Statement;
  countActiveSessions: Database.Statement;
  pruneExpiredSessions: Database.Statement;
}

let cachedAuthDb: Database.Database | null = null;
let cachedAuthStmts: CachedAuthStatements | null = null;

function getAuthStmts(): CachedAuthStatements {
  if (cachedAuthStmts && cachedAuthDb === db) {
    return cachedAuthStmts;
  }
  cachedAuthDb = db;
  cachedAuthStmts = {
    getUserById: db.prepare('SELECT * FROM users WHERE id = ?'),
    getUserByIdentifier: db.prepare(
      'SELECT * FROM users WHERE id = ? COLLATE NOCASE OR username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE LIMIT 1'
    ),
    listAllUsers: db.prepare('SELECT * FROM users ORDER BY created_at ASC'),
    insertSession: db.prepare(
      `INSERT INTO auth_sessions (
        jti, user_id, role, issued_at, expires_at, revoked_at, revoke_reason, ip_address, user_agent, last_seen_at
      ) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)`
    ),
    getSessionByJti: db.prepare(
      'SELECT jti, user_id, role, issued_at, expires_at, revoked_at, last_seen_at FROM auth_sessions WHERE jti = ?'
    ),
    touchSession: db.prepare('UPDATE auth_sessions SET last_seen_at = ? WHERE jti = ?'),
    revokeSessionByJti: db.prepare(
      'UPDATE auth_sessions SET revoked_at = COALESCE(revoked_at, ?), revoke_reason = COALESCE(revoke_reason, ?) WHERE jti = ?'
    ),
    revokeAllUserSessions: db.prepare(
      'UPDATE auth_sessions SET revoked_at = COALESCE(revoked_at, ?), revoke_reason = COALESCE(revoke_reason, ?) WHERE user_id = ? AND revoked_at IS NULL'
    ),
    updateFailedAttempts: db.prepare(
      'UPDATE users SET failed_login_attempts = ?, locked_until = COALESCE(?, locked_until), updated_at = ? WHERE id = ?'
    ),
    resetFailedAttempts: db.prepare(
      'UPDATE users SET failed_login_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?'
    ),
    countActiveSessions: db.prepare(
      'SELECT COUNT(*) AS cnt FROM auth_sessions WHERE revoked_at IS NULL AND expires_at > ?'
    ),
    pruneExpiredSessions: db.prepare(
      'DELETE FROM auth_sessions WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)'
    ),
  };
  return cachedAuthStmts;
}

export function getUserById(userId: string): DbUserRow | undefined {
  return getAuthStmts().getUserById.get(userId) as DbUserRow | undefined;
}

export function getUserByIdentifier(identifier: string): DbUserRow | undefined {
  return getAuthStmts().getUserByIdentifier.get(identifier, identifier, identifier) as DbUserRow | undefined;
}

export function listAllDbUsers(): PublicUser[] {
  const rows = getAuthStmts().listAllUsers.all() as DbUserRow[];
  return rows.map(mapDbUserToPublic);
}

export function getActiveSessionCount(): number {
  const row = getAuthStmts().countActiveSessions.get(Date.now()) as { cnt: number } | undefined;
  return Number(row?.cnt || 0);
}

export function cleanupExpiredSessions(retentionMs: number = 1000 * 60 * 60 * 24 * 7): number {
  const cutoff = Date.now() - retentionMs;
  const info = getAuthStmts().pruneExpiredSessions.run(cutoff, cutoff);
  return Number(info.changes || 0);
}

export function issueAuthToken(
  user: Pick<DbUserRow, 'id' | 'role'>,
  meta?: { ipAddress?: string; userAgent?: string }
): { token: string; jti: string; expiresAt: number } {
  const now = Date.now();
  const expiresAt = now + TOKEN_TTL_MS;
  const jti = `sess-${crypto.randomUUID()}`;

  getAuthStmts().insertSession.run(
    jti,
    user.id,
    user.role,
    now,
    expiresAt,
    meta?.ipAddress ? meta.ipAddress.slice(0, 120) : null,
    meta?.userAgent ? meta.userAgent.slice(0, 240) : null,
    now
  );

  const payload: TokenPayload = {
    sub: user.id,
    role: user.role,
    jti,
    iat: now,
    exp: expiresAt,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(payloadB64).digest('base64url');
  return { token: `${payloadB64}.${sig}`, jti, expiresAt };
}

export function verifyAuthToken(token: string): TokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed?.sub || !parsed?.jti || !parsed?.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function validateAuthSession(payload: TokenPayload): {
  valid: boolean;
  statusCode?: number;
  userRow?: DbUserRow;
  error?: string;
} {
  const now = Date.now();
  const stmts = getAuthStmts();
  const sess = stmts.getSessionByJti.get(payload.jti) as
    | {
        jti: string;
        user_id: string;
        role: string;
        issued_at: number;
        expires_at: number;
        revoked_at: number | null;
        last_seen_at: number;
      }
    | undefined;

  if (!sess) {
    return {
      valid: false,
      statusCode: 401,
      error: 'Session not found or expired. Please sign in again.',
    };
  }
  if (sess.revoked_at !== null) {
    return {
      valid: false,
      statusCode: 401,
      error: 'Session has been revoked. Please sign in again.',
    };
  }
  if (now > sess.expires_at || sess.user_id !== payload.sub) {
    return {
      valid: false,
      statusCode: 401,
      error: 'Session expired. Please sign in again.',
    };
  }

  const userRow = getUserById(payload.sub);
  if (!userRow) {
    return {
      valid: false,
      statusCode: 401,
      error: 'Authenticated account no longer exists.',
    };
  }

  const pwdChangedAt = Number(userRow.password_changed_at || 0);
  if (pwdChangedAt > 0 && payload.iat < pwdChangedAt) {
    return {
      valid: false,
      statusCode: 401,
      error: 'Session invalidated after password update. Please sign in again.',
    };
  }

  if (userRow.role !== payload.role) {
    return {
      valid: false,
      statusCode: 401,
      error: 'Session permissions changed. Please sign in again.',
    };
  }

  const accountStatus = userRow.account_status || 'active';
  if (accountStatus !== 'active') {
    return {
      valid: false,
      statusCode: 403,
      error: `Account is currently ${accountStatus}. Contact an administrator for assistance.`,
    };
  }

  if (now - Number(sess.last_seen_at || 0) > 60_000) {
    try {
      stmts.touchSession.run(now, payload.jti);
    } catch {
      // Non-fatal touch error
    }
  }

  return { valid: true, userRow };
}

export function revokeSessionByJti(jti: string, reason: string = 'logout'): void {
  getAuthStmts().revokeSessionByJti.run(Date.now(), reason, jti);
}

export function revokeAllUserSessions(userId: string, reason: string = 'security_reset'): void {
  getAuthStmts().revokeAllUserSessions.run(Date.now(), reason, userId);
}

export function recordFailedLoginAttempt(userId: string): {
  attempts: number;
  lockedUntil: number | null;
} {
  const row = getUserById(userId);
  const current = Number(row?.failed_login_attempts || 0);
  const next = current + 1;
  const now = Date.now();
  const lockedUntil = next >= 5 ? now + 5 * 60 * 1000 : null;
  getAuthStmts().updateFailedAttempts.run(next, lockedUntil, now, userId);
  return { attempts: next, lockedUntil };
}

export function resetFailedLoginAttempts(userId: string): void {
  getAuthStmts().resetFailedAttempts.run(Date.now(), userId);
}

export function updateUserPasswordAndRevokeSessions(
  userId: string,
  newPlainPassword: string,
  revokeReason: string = 'password_changed'
): void {
  const now = Date.now();
  const newHash = hashPassword(newPlainPassword);
  db.transaction(() => {
    db.prepare(
      `UPDATE users
       SET password_hash = ?, password_changed_at = ?, failed_login_attempts = 0, locked_until = NULL, updated_at = ?
       WHERE id = ?`
    ).run(newHash, now, now, userId);
    db.prepare(
      `UPDATE auth_sessions
       SET revoked_at = COALESCE(revoked_at, ?), revoke_reason = COALESCE(revoke_reason, ?)
       WHERE user_id = ? AND revoked_at IS NULL`
    ).run(now, revokeReason, userId);
  }).immediate();
}

export async function updateUserPasswordAndRevokeSessionsAsync(
  userId: string,
  newPlainPassword: string,
  revokeReason: string = 'password_changed'
): Promise<void> {
  const now = Date.now();
  const newHash = await hashPasswordAsync(newPlainPassword);
  db.transaction(() => {
    db.prepare(
      `UPDATE users
       SET password_hash = ?, password_changed_at = ?, failed_login_attempts = 0, locked_until = NULL, updated_at = ?
       WHERE id = ?`
    ).run(newHash, now, now, userId);
    db.prepare(
      `UPDATE auth_sessions
       SET revoked_at = COALESCE(revoked_at, ?), revoke_reason = COALESCE(revoke_reason, ?)
       WHERE user_id = ? AND revoked_at IS NULL`
    ).run(now, revokeReason, userId);
  }).immediate();
}

export function createPasswordResetToken(
  userId: string,
  requestedBy: string
): { resetToken: string; expiresAt: number } {
  const now = Date.now();
  const expiresAt = now + PASSWORD_RESET_TTL_MS;
  const rawToken = crypto.randomBytes(24).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

  db.transaction(() => {
    db.prepare('UPDATE password_reset_tokens SET used_at = COALESCE(used_at, ?) WHERE user_id = ? AND used_at IS NULL').run(
      now,
      userId
    );
    db.prepare(
      `INSERT INTO password_reset_tokens (
        id, user_id, token_hash, expires_at, used_at, requested_by, created_at
      ) VALUES (?, ?, ?, ?, NULL, ?, ?)`
    ).run(`prt-${crypto.randomUUID()}`, userId, tokenHash, expiresAt, requestedBy, now);
  }).immediate();

  return { resetToken: rawToken, expiresAt };
}

export function consumePasswordResetToken(
  userId: string,
  rawToken: string,
  newPlainPassword: string
): { success: boolean; error?: string } {
  const cleanToken = typeof rawToken === 'string' ? rawToken.trim() : '';
  if (!cleanToken || cleanToken.length < 16) {
    return { success: false, error: 'Invalid or expired password reset token.' };
  }
  const tokenHash = crypto.createHash('sha256').update(cleanToken).digest('hex');
  const now = Date.now();

  const row = db
    .prepare(
      'SELECT * FROM password_reset_tokens WHERE user_id = ? AND token_hash = ? LIMIT 1'
    )
    .get(userId, tokenHash) as
    | { id: string; user_id: string; expires_at: number; used_at: number | null }
    | undefined;

  if (!row || row.used_at !== null || now > row.expires_at) {
    return { success: false, error: 'Invalid or expired password reset token.' };
  }

  const newHash = hashPassword(newPlainPassword);
  db.transaction(() => {
    db.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?').run(now, row.id);
    db.prepare(
      `UPDATE users
       SET password_hash = ?, password_changed_at = ?, failed_login_attempts = 0, locked_until = NULL, updated_at = ?
       WHERE id = ?`
    ).run(newHash, now, now, userId);
    db.prepare(
      `UPDATE auth_sessions
       SET revoked_at = COALESCE(revoked_at, ?), revoke_reason = COALESCE(revoke_reason, 'password_reset')
       WHERE user_id = ? AND revoked_at IS NULL`
    ).run(now, userId);
  }).immediate();

  return { success: true };
}

export function issueSseTicket(userId: string, role: 'player' | 'host' | 'admin'): {
  ticket: string;
  expiresAt: number;
} {
  const now = Date.now();
  const expiresAt = now + SSE_TICKET_TTL_MS;
  const payload: SseTicketPayload = {
    type: 'sse',
    sub: userId,
    role,
    iat: now,
    exp: expiresAt,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(`sse:${payloadB64}`).digest('base64url');
  return { ticket: `${payloadB64}.${sig}`, expiresAt };
}

export function verifySseTicket(ticket: string): { userId: string; role: 'player' | 'host' | 'admin' } | null {
  if (!ticket || typeof ticket !== 'string') return null;
  const parts = ticket.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(`sse:${payloadB64}`)
    .digest('base64url');

  const sigBuf = Buffer.from(sigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as SseTicketPayload;
    if (parsed?.type !== 'sse' || !parsed?.sub || !parsed?.exp || Date.now() > parsed.exp) {
      return null;
    }
    const user = getUserById(parsed.sub);
    if (!user || (user.account_status || 'active') !== 'active') return null;
    return { userId: user.id, role: user.role };
  } catch {
    return null;
  }
}
