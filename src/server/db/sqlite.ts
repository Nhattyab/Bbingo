import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { runMigrations, type MigrationRunSummary } from './migrations.ts';

const scryptAsync = promisify(crypto.scrypt);

export interface DbUserRow {
  id: string;
  username: string;
  display_name: string;
  email: string;
  role: 'player' | 'host' | 'admin';
  password_hash: string;
  balance: number;
  balance_minor: number;
  reserved_balance_minor?: number;
  phone_number?: string | null;
  account_status?: 'active' | 'suspended' | 'frozen';
  deposit_cooldown_until?: number | null;
  deposit_cooldown_reason?: string | null;
  deposit_risk_flag?: number;
  restriction_scope?: 'NONE' | 'DEPOSIT' | 'WITHDRAWAL' | 'BOTH' | null;
  restriction_until?: number | null;
  restriction_reason?: string | null;
  restriction_by?: string | null;
  restriction_updated_at?: number | null;
  risk_escalated?: number;
  risk_escalation_reason?: string | null;
  risk_escalated_by?: string | null;
  risk_escalated_at?: number | null;
  password_changed_at?: number;
  failed_login_attempts?: number;
  locked_until?: number | null;
  games_played: number;
  bingos_won: number;
  cards_played: number;
  created_at: number;
  updated_at: number;
}

export function etbToMinor(amountEtb: number): number {
  const num = Number(amountEtb);
  if (!Number.isFinite(num)) {
    throw new Error('Invalid monetary amount.');
  }
  return Math.round(num * 100 + Number.EPSILON * (num >= 0 ? 1 : -1));
}

export function minorToEtb(amountMinor: number): number {
  const num = Number(amountMinor);
  if (!Number.isFinite(num)) {
    throw new Error('Invalid minor currency units.');
  }
  return Math.round(num) / 100;
}

export function roundMoney(val: number): number {
  return minorToEtb(etbToMinor(val));
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export async function hashPasswordAsync(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${salt}:${derived.toString('hex')}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex || !/^[a-f0-9]+$/i.test(originalHex)) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const original = Buffer.from(originalHex, 'hex');
    if (derived.length !== original.length) return false;
    return crypto.timingSafeEqual(derived, original);
  } catch {
    return false;
  }
}

export async function verifyPasswordAsync(password: string, storedHash: string): Promise<boolean> {
  if (!password || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex || !/^[a-f0-9]+$/i.test(originalHex)) return false;
  try {
    const derived = (await scryptAsync(password, salt, 64)) as Buffer;
    const original = Buffer.from(originalHex, 'hex');
    if (derived.length !== original.length) return false;
    return crypto.timingSafeEqual(derived, original);
  } catch {
    return false;
  }
}

export function resolveDatabasePath(): string {
  const rawPath = (
    process.env.SQLITE_DATABASE_PATH ||
    process.env.SQLITE_DB_PATH ||
    ''
  ).trim();
  return rawPath
    ? path.resolve(rawPath)
    : path.join(process.cwd(), 'data', 'bingo.sqlite');
}

export function resolveBackupDirectory(dbPath: string = resolveDatabasePath()): string {
  const configured = (process.env.DB_BACKUP_DIR || '').trim();
  return configured ? path.resolve(configured) : path.join(path.dirname(dbPath), 'backups');
}

export function openSqliteConnection(dbPath: string): Database.Database {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const conn = new Database(dbPath);
  conn.pragma('journal_mode = WAL');
  conn.pragma('synchronous = NORMAL');
  conn.pragma('foreign_keys = ON');
  conn.pragma('busy_timeout = 5000');
  conn.pragma('cache_size = -16000');
  conn.pragma('temp_store = MEMORY');
  conn.pragma('mmap_size = 67108864');
  return conn;
}

export function createDatabaseBackup(
  targetDb: Database.Database,
  dbPath: string,
  reason: string
): { sqliteBackupPath: string | null; legacyBackupPath: string | null } {
  const backupDir = resolveBackupDirectory(dbPath);
  const safeReason = reason.replace(/[^a-zA-Z0-9_-]/g, '_');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  let sqliteBackupPath: string | null = null;
  let legacyBackupPath: string | null = null;

  const hasSqliteData = fs.existsSync(dbPath) && fs.statSync(dbPath).size > 0;
  const legacyFile = (process.env.LEGACY_JSON_DB_PATH || path.join('/tmp', 'bingo_db.json')).trim();
  const hasLegacyData = fs.existsSync(legacyFile) && fs.statSync(legacyFile).size > 0;

  if (!hasSqliteData && !hasLegacyData) {
    return { sqliteBackupPath, legacyBackupPath };
  }

  fs.mkdirSync(backupDir, { recursive: true });

  if (hasSqliteData) {
    try {
      targetDb.pragma('wal_checkpoint(TRUNCATE)');
    } catch {
      // Ignore checkpoint error on fresh/readonly handles
    }
    const targetName = `${path.basename(dbPath)}.bak-${stamp}-${safeReason}`;
    sqliteBackupPath = path.join(backupDir, targetName);
    fs.copyFileSync(dbPath, sqliteBackupPath);
  }

  if (hasLegacyData) {
    const legacyName = `legacy_bingo_db.json.bak-${stamp}-${safeReason}`;
    legacyBackupPath = path.join(backupDir, legacyName);
    fs.copyFileSync(legacyFile, legacyBackupPath);
  }

  return { sqliteBackupPath, legacyBackupPath };
}

export function listDatabaseBackups(
  dbPath: string = resolvedDbPath
): Array<{ fileName: string; path: string; sizeBytes: number; createdAt: number }> {
  const backupDir = resolveBackupDirectory(dbPath);
  if (!fs.existsSync(backupDir)) return [];
  const entries = fs.readdirSync(backupDir);
  return entries
    .filter((name) => name.includes('.bak-'))
    .map((name) => {
      const fullPath = path.join(backupDir, name);
      const stat = fs.statSync(fullPath);
      return {
        fileName: name,
        path: fullPath,
        sizeBytes: stat.size,
        createdAt: Math.round(stat.mtimeMs),
      };
    })
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 50);
}

export function verifyDatabaseIntegrity(targetDb: Database.Database = db): {
  ok: boolean;
  integrityCheck: string;
  foreignKeyErrors: unknown[];
  checkedAt: number;
} {
  const integrityRow = targetDb.pragma('integrity_check', { simple: true }) as string;
  const fkErrors = targetDb.pragma('foreign_key_check') as unknown[];
  return {
    ok: integrityRow === 'ok' && fkErrors.length === 0,
    integrityCheck: String(integrityRow),
    foreignKeyErrors: fkErrors,
    checkedAt: Date.now(),
  };
}

const resolvedDbPath = resolveDatabasePath();
export const db: Database.Database = openSqliteConnection(resolvedDbPath);

let lastMigrationSummary: MigrationRunSummary | null = null;

export function initDatabase(
  targetDb: Database.Database = db,
  targetDbPath: string = resolvedDbPath
): MigrationRunSummary {
  const summary = runMigrations(targetDb, targetDbPath, {
    createBackup: (reason) => createDatabaseBackup(targetDb, targetDbPath, reason),
    hashPassword,
  });
  if (targetDb === db) {
    lastMigrationSummary = summary;
  }
  return summary;
}

export function getDatabaseMetadata() {
  const journalMode = db.pragma('journal_mode', { simple: true });
  const foreignKeys = db.pragma('foreign_keys', { simple: true });
  const busyTimeout = db.pragma('busy_timeout', { simple: true });
  return {
    dbPath: resolvedDbPath,
    backupDir: resolveBackupDirectory(resolvedDbPath),
    journalMode,
    foreignKeys,
    busyTimeout,
    lastMigrationSummary,
  };
}
