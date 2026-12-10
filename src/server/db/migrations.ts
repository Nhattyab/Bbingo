import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface MigrationRunSummary {
  appliedVersions: number[];
  skippedVersions: number[];
  backupCreated: { sqliteBackupPath: string | null; legacyBackupPath: string | null } | null;
  importedLegacyUsers: number;
  existingUsersPreserved: number;
  openingLedgerEntriesCreated: number;
}

interface MigrationContext {
  db: Database.Database;
  dbPath: string;
  hashPassword: (password: string) => string;
  stats: {
    importedLegacyUsers: number;
    existingUsersPreserved: number;
    openingLedgerEntriesCreated: number;
  };
}

interface MigrationDefinition {
  version: number;
  name: string;
  up: (ctx: MigrationContext) => void;
}

function getColumnNames(db: Database.Database, tableName: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>;
  return new Set(rows.map((r) => r.name));
}

function tableExists(db: Database.Database, tableName: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName) as { name: string } | undefined;
  return Boolean(row);
}

const MIGRATIONS: MigrationDefinition[] = [
  {
    version: 1,
    name: '001_initial_financial_schema',
    up: ({ db }) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          username TEXT NOT NULL UNIQUE COLLATE NOCASE,
          display_name TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE COLLATE NOCASE,
          role TEXT NOT NULL CHECK (role IN ('player', 'host', 'admin')),
          password_hash TEXT NOT NULL,
          balance REAL NOT NULL DEFAULT 0 CHECK (balance >= 0),
          balance_minor INTEGER NOT NULL DEFAULT 0 CHECK (balance_minor >= 0),
          games_played INTEGER NOT NULL DEFAULT 0,
          bingos_won INTEGER NOT NULL DEFAULT 0,
          cards_played INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS wallet_ledger (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          entry_type TEXT NOT NULL CHECK (entry_type IN ('telebirr_deposit', 'admin_credit', 'admin_debit', 'prize_payout', 'entry_fee', 'opening_balance')),
          direction TEXT NOT NULL CHECK (direction IN ('credit', 'debit')),
          amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
          currency TEXT NOT NULL DEFAULT 'ETB',
          balance_before_minor INTEGER NOT NULL CHECK (balance_before_minor >= 0),
          balance_after_minor INTEGER NOT NULL CHECK (balance_after_minor >= 0),
          reference_type TEXT NOT NULL,
          reference_id TEXT NOT NULL,
          idempotency_key TEXT NOT NULL UNIQUE,
          actor_id TEXT,
          description TEXT,
          created_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_wallet_ledger_user_created
          ON wallet_ledger (user_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS telebirr_deposits (
          id TEXT PRIMARY KEY,
          player_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          provider TEXT NOT NULL DEFAULT 'telebirr',
          transaction_reference TEXT NOT NULL,
          declared_amount_minor INTEGER NOT NULL CHECK (declared_amount_minor > 0),
          verified_amount_minor INTEGER,
          currency TEXT NOT NULL DEFAULT 'ETB',
          verification_status TEXT NOT NULL CHECK (verification_status IN ('pending', 'verified', 'mismatch', 'failed', 'rejected')) DEFAULT 'pending',
          processing_status TEXT NOT NULL CHECK (processing_status IN ('initiated', 'submitted_to_provider', 'queued', 'completed', 'credited', 'failed')) DEFAULT 'initiated',
          verify_et_request_id TEXT UNIQUE,
          receiver_account TEXT,
          receiver_name TEXT,
          payer_account TEXT,
          payer_name TEXT,
          provider_transaction_status TEXT,
          failure_reason TEXT,
          wallet_ledger_id TEXT UNIQUE REFERENCES wallet_ledger(id),
          raw_payment_sms TEXT,
          provider_raw_payload TEXT,
          submitted_at INTEGER NOT NULL,
          verified_at INTEGER,
          credited_at INTEGER,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          UNIQUE (provider, transaction_reference)
        );

        CREATE INDEX IF NOT EXISTS idx_telebirr_deposits_player_created
          ON telebirr_deposits (player_id, created_at DESC);

        CREATE INDEX IF NOT EXISTS idx_telebirr_deposits_status
          ON telebirr_deposits (verification_status, processing_status, created_at DESC);

        CREATE TABLE IF NOT EXISTS payment_audit_events (
          id TEXT PRIMARY KEY,
          deposit_id TEXT REFERENCES telebirr_deposits(id) ON DELETE SET NULL,
          actor_id TEXT,
          actor_role TEXT NOT NULL,
          event_type TEXT NOT NULL,
          details TEXT NOT NULL,
          metadata TEXT,
          created_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_payment_audit_deposit_created
          ON payment_audit_events (deposit_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS deposit_status_history (
          id TEXT PRIMARY KEY,
          deposit_id TEXT NOT NULL REFERENCES telebirr_deposits(id) ON DELETE CASCADE,
          previous_verification_status TEXT,
          new_verification_status TEXT NOT NULL,
          previous_processing_status TEXT,
          new_processing_status TEXT NOT NULL,
          reason TEXT,
          actor_id TEXT,
          created_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_deposit_status_history_deposit_created
          ON deposit_status_history (deposit_id, created_at DESC);
      `);
    },
  },
  {
    version: 2,
    name: '002_upgrade_legacy_v1_tables_to_minor_units',
    up: ({ db }) => {
      // 1. Upgrade users table if balance_minor does not exist yet
      if (tableExists(db, 'users')) {
        const userCols = getColumnNames(db, 'users');
        if (!userCols.has('balance_minor')) {
          db.exec(`
            ALTER TABLE users ADD COLUMN balance_minor INTEGER NOT NULL DEFAULT 0 CHECK (balance_minor >= 0);
            UPDATE users
            SET balance_minor = CAST(ROUND(COALESCE(balance, 0) * 100.0) AS INTEGER),
                balance = ROUND(COALESCE(balance, 0), 2);
          `);
        }
      }

      // 2. Rebuild wallet_ledger if v1 decimal columns exist instead of *_minor
      if (tableExists(db, 'wallet_ledger')) {
        const ledgerCols = getColumnNames(db, 'wallet_ledger');
        if (!ledgerCols.has('amount_minor')) {
          db.exec(`
            CREATE TABLE wallet_ledger_v2 (
              id TEXT PRIMARY KEY,
              user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              entry_type TEXT NOT NULL CHECK (entry_type IN ('telebirr_deposit', 'admin_credit', 'admin_debit', 'prize_payout', 'entry_fee', 'opening_balance')),
              direction TEXT NOT NULL CHECK (direction IN ('credit', 'debit')),
              amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
              currency TEXT NOT NULL DEFAULT 'ETB',
              balance_before_minor INTEGER NOT NULL CHECK (balance_before_minor >= 0),
              balance_after_minor INTEGER NOT NULL CHECK (balance_after_minor >= 0),
              reference_type TEXT NOT NULL,
              reference_id TEXT NOT NULL,
              idempotency_key TEXT NOT NULL UNIQUE,
              actor_id TEXT,
              description TEXT,
              created_at INTEGER NOT NULL
            );

            INSERT INTO wallet_ledger_v2 (
              id, user_id, entry_type, direction, amount_minor, currency,
              balance_before_minor, balance_after_minor, reference_type, reference_id,
              idempotency_key, actor_id, description, created_at
            )
            SELECT
              id,
              user_id,
              entry_type,
              direction,
              CAST(ROUND(amount * 100.0) AS INTEGER),
              COALESCE(currency, 'ETB'),
              CAST(ROUND(balance_before * 100.0) AS INTEGER),
              CAST(ROUND(balance_after * 100.0) AS INTEGER),
              reference_type,
              reference_id,
              idempotency_key,
              actor_id,
              note,
              created_at
            FROM wallet_ledger;

            DROP TABLE wallet_ledger;
            ALTER TABLE wallet_ledger_v2 RENAME TO wallet_ledger;

            CREATE INDEX IF NOT EXISTS idx_wallet_ledger_user_created
              ON wallet_ledger (user_id, created_at DESC);
          `);
        }
      }

      // 3. Rebuild telebirr_deposits if v1 decimal/legacy columns exist
      if (tableExists(db, 'telebirr_deposits')) {
        const depCols = getColumnNames(db, 'telebirr_deposits');
        if (!depCols.has('declared_amount_minor')) {
          db.exec(`
            CREATE TABLE telebirr_deposits_v2 (
              id TEXT PRIMARY KEY,
              player_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              provider TEXT NOT NULL DEFAULT 'telebirr',
              transaction_reference TEXT NOT NULL,
              declared_amount_minor INTEGER NOT NULL CHECK (declared_amount_minor > 0),
              verified_amount_minor INTEGER,
              currency TEXT NOT NULL DEFAULT 'ETB',
              verification_status TEXT NOT NULL CHECK (verification_status IN ('pending', 'verified', 'mismatch', 'failed', 'rejected')) DEFAULT 'pending',
              processing_status TEXT NOT NULL CHECK (processing_status IN ('initiated', 'submitted_to_provider', 'queued', 'completed', 'credited', 'failed')) DEFAULT 'initiated',
              verify_et_request_id TEXT UNIQUE,
              receiver_account TEXT,
              receiver_name TEXT,
              payer_account TEXT,
              payer_name TEXT,
              provider_transaction_status TEXT,
              failure_reason TEXT,
              wallet_ledger_id TEXT UNIQUE REFERENCES wallet_ledger(id),
              raw_payment_sms TEXT,
              provider_raw_payload TEXT,
              submitted_at INTEGER NOT NULL,
              verified_at INTEGER,
              credited_at INTEGER,
              created_at INTEGER NOT NULL,
              updated_at INTEGER NOT NULL,
              UNIQUE (provider, transaction_reference)
            );

            INSERT INTO telebirr_deposits_v2 (
              id, player_id, provider, transaction_reference,
              declared_amount_minor, verified_amount_minor, currency,
              verification_status, processing_status, verify_et_request_id,
              receiver_account, receiver_name, payer_account, payer_name,
              provider_transaction_status, failure_reason, wallet_ledger_id,
              raw_payment_sms, provider_raw_payload,
              submitted_at, verified_at, credited_at, created_at, updated_at
            )
            SELECT
              id,
              player_id,
              COALESCE(provider, 'telebirr'),
              transaction_reference,
              CAST(ROUND(declared_amount * 100.0) AS INTEGER),
              CASE WHEN verified_amount IS NOT NULL THEN CAST(ROUND(verified_amount * 100.0) AS INTEGER) ELSE NULL END,
              COALESCE(currency, 'ETB'),
              verification_status,
              processing_status,
              verify_et_request_id,
              verified_receiver_account,
              verified_receiver_name,
              verified_payer_account,
              verified_payer_name,
              provider_transaction_status,
              failure_reason,
              ledger_entry_id,
              raw_payment_sms,
              provider_raw_payload,
              created_at,
              verification_timestamp,
              wallet_credit_timestamp,
              created_at,
              updated_at
            FROM telebirr_deposits;

            DROP TABLE telebirr_deposits;
            ALTER TABLE telebirr_deposits_v2 RENAME TO telebirr_deposits;

            CREATE INDEX IF NOT EXISTS idx_telebirr_deposits_player_created
              ON telebirr_deposits (player_id, created_at DESC);

            CREATE INDEX IF NOT EXISTS idx_telebirr_deposits_status
              ON telebirr_deposits (verification_status, processing_status, created_at DESC);
          `);
        }
      }

      // 4. Ensure deposit_status_history exists
      db.exec(`
        CREATE TABLE IF NOT EXISTS deposit_status_history (
          id TEXT PRIMARY KEY,
          deposit_id TEXT NOT NULL REFERENCES telebirr_deposits(id) ON DELETE CASCADE,
          previous_verification_status TEXT,
          new_verification_status TEXT NOT NULL,
          previous_processing_status TEXT,
          new_processing_status TEXT NOT NULL,
          reason TEXT,
          actor_id TEXT,
          created_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_deposit_status_history_deposit_created
          ON deposit_status_history (deposit_id, created_at DESC);
      `);
    },
  },
  {
    version: 3,
    name: '003_migrate_legacy_users_and_opening_balances',
    up: ({ db, hashPassword, stats }) => {
      const now = Date.now();
      const existingCountBefore = (
        db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number }
      ).cnt;
      stats.existingUsersPreserved = existingCountBefore;

      const insertUserStmt = db.prepare(`
        INSERT OR IGNORE INTO users (
          id, username, display_name, email, role, password_hash, balance, balance_minor,
          games_played, bingos_won, cards_played, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      // 1. Import any existing users from legacy JSON persistence safely (never overwrite existing DB users)
      const legacyUsersFile = (
        process.env.LEGACY_JSON_DB_PATH || path.join('/tmp', 'bingo_db.json')
      ).trim();

      let legacyUsers: Array<any> = [];
      try {
        if (fs.existsSync(legacyUsersFile)) {
          const parsed = JSON.parse(fs.readFileSync(legacyUsersFile, 'utf-8'));
          if (Array.isArray(parsed?.users)) {
            legacyUsers = parsed.users;
          }
        }
      } catch {
        // Ignore malformed legacy JSON
      }

      const defaultSeedPasswords: Record<string, string> = {
        'usr-player-1': 'player123',
        'usr-player-2': 'champ123',
        'usr-host-1': 'host123',
        'usr-admin-1': 'admin123',
      };

      for (const lu of legacyUsers) {
        if (!lu?.id || !lu?.username) continue;
        const id = String(lu.id);
        const username = String(lu.username).trim();
        const role =
          lu.role === 'admin' || lu.role === 'host' ? lu.role : 'player';
        const balanceMinor = Math.max(0, Math.round((Number(lu.balance) || 0) * 100));
        const balanceEtb = balanceMinor / 100;
        const passwordHash =
          typeof lu.passwordHash === 'string' && lu.passwordHash.includes(':')
            ? lu.passwordHash
            : hashPassword(
                defaultSeedPasswords[id] || crypto.randomBytes(24).toString('hex')
              );

        const info = insertUserStmt.run(
          id,
          username,
          String(lu.displayName || lu.display_name || username),
          String(lu.email || `${username.toLowerCase()}@bingo.app`),
          role,
          passwordHash,
          balanceEtb,
          balanceMinor,
          Number(lu.stats?.gamesPlayed ?? lu.games_played) || 0,
          Number(lu.stats?.bingosWon ?? lu.bingos_won) || 0,
          Number(lu.stats?.cardsPlayed ?? lu.cards_played) || 0,
          Number(lu.createdAt ?? lu.created_at) || now,
          now
        );
        if (info.changes > 0) {
          stats.importedLegacyUsers += 1;
        }
      }

      // 2. Seed baseline application accounts only if missing (INSERT OR IGNORE never alters existing users)
      const baselineAccounts: Array<{
        id: string;
        username: string;
        displayName: string;
        email: string;
        role: 'player' | 'host' | 'admin';
        password: string;
        balanceMinor: number;
        stats: { gamesPlayed: number; bingosWon: number; cardsPlayed: number };
      }> = [
        {
          id: 'usr-player-1',
          username: 'lucky_player',
          displayName: 'Lucky Player',
          email: 'player@bingo.app',
          role: 'player',
          password: 'player123',
          balanceMinor: 10000,
          stats: { gamesPlayed: 12, bingosWon: 3, cardsPlayed: 28 },
        },
        {
          id: 'usr-player-2',
          username: 'bingo_champ',
          displayName: 'Bingo Champ',
          email: 'champ@bingo.app',
          role: 'player',
          password: 'champ123',
          balanceMinor: 15000,
          stats: { gamesPlayed: 20, bingosWon: 5, cardsPlayed: 45 },
        },
        {
          id: 'usr-host-1',
          username: 'host_alice',
          displayName: 'Host Alice',
          email: 'alice@bingo.app',
          role: 'host',
          password: 'host123',
          balanceMinor: 50000,
          stats: { gamesPlayed: 45, bingosWon: 0, cardsPlayed: 0 },
        },
        {
          id: 'usr-admin-1',
          username: 'admin_bob',
          displayName: 'Admin Bob',
          email: 'admin@bingo.app',
          role: 'admin',
          password: 'admin123',
          balanceMinor: 100000,
          stats: { gamesPlayed: 100, bingosWon: 0, cardsPlayed: 0 },
        },
      ];

      for (const acc of baselineAccounts) {
        insertUserStmt.run(
          acc.id,
          acc.username,
          acc.displayName,
          acc.email,
          acc.role,
          hashPassword(acc.password),
          acc.balanceMinor / 100,
          acc.balanceMinor,
          acc.stats.gamesPlayed,
          acc.stats.bingosWon,
          acc.stats.cardsPlayed,
          now,
          now
        );
      }

      // 3. Synchronize balance_minor <-> balance safely without resetting any balances
      db.exec(`
        UPDATE users
        SET balance_minor = CAST(ROUND(balance * 100.0) AS INTEGER),
            balance = ROUND(balance, 2)
        WHERE balance_minor = 0 AND balance > 0;
      `);

      // 4. Create idempotent opening balance ledger entries for migrated users that have no ledger history yet
      const users = db
        .prepare('SELECT id, balance_minor FROM users')
        .all() as Array<{ id: string; balance_minor: number }>;

      const countLedgerStmt = db.prepare(
        'SELECT COUNT(*) AS cnt FROM wallet_ledger WHERE user_id = ?'
      );
      const insertOpeningStmt = db.prepare(`
        INSERT OR IGNORE INTO wallet_ledger (
          id, user_id, entry_type, direction, amount_minor, currency,
          balance_before_minor, balance_after_minor, reference_type, reference_id,
          idempotency_key, actor_id, description, created_at
        ) VALUES (?, ?, 'opening_balance', 'credit', ?, 'ETB', 0, ?, 'migration', '003_migrate_legacy_users_and_opening_balances', ?, 'system_migration', ?, ?)
      `);

      for (const user of users) {
        if (user.balance_minor <= 0) continue;
        const { cnt } = countLedgerStmt.get(user.id) as { cnt: number };
        if (cnt > 0) continue;
        const info = insertOpeningStmt.run(
          `led-open-${user.id}`,
          user.id,
          user.balance_minor,
          user.balance_minor,
          `opening_balance:${user.id}`,
          'Opening wallet balance preserved during SQLite financial migration',
          now
        );
        if (info.changes > 0) {
          stats.openingLedgerEntriesCreated += 1;
        }
      }
    },
  },
  {
    version: 4,
    name: '004_wallet_management_withdrawals_and_unified_ledger',
    up: ({ db }) => {
      // 1. Add reserved_balance_minor, phone_number, account_status to users if missing
      const userCols = getColumnNames(db, 'users');
      if (!userCols.has('reserved_balance_minor')) {
        db.exec(`ALTER TABLE users ADD COLUMN reserved_balance_minor INTEGER NOT NULL DEFAULT 0 CHECK (reserved_balance_minor >= 0);`);
      }
      if (!userCols.has('phone_number')) {
        db.exec(`ALTER TABLE users ADD COLUMN phone_number TEXT;`);
      }
      if (!userCols.has('account_status')) {
        db.exec(`ALTER TABLE users ADD COLUMN account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended', 'frozen'));`);
      }

      // 2. Rebuild wallet_ledger with expanded entry types, reserved balance tracking, external_reference, status, metadata_json
      if (tableExists(db, 'wallet_ledger')) {
        const ledgerCols = getColumnNames(db, 'wallet_ledger');
        if (!ledgerCols.has('previous_reserved_minor')) {
          db.exec(`
            CREATE TABLE wallet_ledger_v4 (
              id TEXT PRIMARY KEY,
              user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              entry_type TEXT NOT NULL CHECK (entry_type IN (
                'DEPOSIT', 'WITHDRAWAL', 'WITHDRAWAL_RELEASE', 'BINGO_PRIZE', 'REFUND', 'ADMIN_ADJUSTMENT',
                'telebirr_deposit', 'admin_credit', 'admin_debit', 'prize_payout', 'entry_fee', 'opening_balance'
              )),
              direction TEXT NOT NULL CHECK (direction IN ('credit', 'debit')),
              amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
              currency TEXT NOT NULL DEFAULT 'ETB',
              balance_before_minor INTEGER NOT NULL CHECK (balance_before_minor >= 0),
              balance_after_minor INTEGER NOT NULL CHECK (balance_after_minor >= 0),
              previous_reserved_minor INTEGER NOT NULL DEFAULT 0 CHECK (previous_reserved_minor >= 0),
              new_reserved_minor INTEGER NOT NULL DEFAULT 0 CHECK (new_reserved_minor >= 0),
              reference_type TEXT NOT NULL,
              reference_id TEXT NOT NULL,
              external_reference TEXT,
              status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('PENDING', 'COMPLETED', 'FAILED', 'REVERSED')),
              idempotency_key TEXT NOT NULL UNIQUE,
              actor_id TEXT,
              description TEXT,
              metadata_json TEXT,
              created_at INTEGER NOT NULL
            );

            INSERT INTO wallet_ledger_v4 (
              id, user_id, entry_type, direction, amount_minor, currency,
              balance_before_minor, balance_after_minor, previous_reserved_minor, new_reserved_minor,
              reference_type, reference_id, external_reference, status,
              idempotency_key, actor_id, description, metadata_json, created_at
            )
            SELECT
              id, user_id, entry_type, direction, amount_minor, currency,
              balance_before_minor, balance_after_minor, 0, 0,
              reference_type, reference_id, NULL, 'COMPLETED',
              idempotency_key, actor_id, description, NULL, created_at
            FROM wallet_ledger;

            DROP TABLE wallet_ledger;
            ALTER TABLE wallet_ledger_v4 RENAME TO wallet_ledger;

            CREATE INDEX IF NOT EXISTS idx_wallet_ledger_user_created
              ON wallet_ledger (user_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_wallet_ledger_type_created
              ON wallet_ledger (entry_type, created_at DESC);
            CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_ledger_ext_ref
              ON wallet_ledger (external_reference)
              WHERE external_reference IS NOT NULL AND external_reference != '';
          `);
        }
      }

      // 3. Upgrade telebirr_deposits to support Telebirr & CBE, Verify.ET diagnostics & audited manual review
      if (tableExists(db, 'telebirr_deposits')) {
        const depCols = getColumnNames(db, 'telebirr_deposits');
        if (!depCols.has('receiving_account_id')) {
          db.exec(`
            CREATE TABLE telebirr_deposits_v4 (
              id TEXT PRIMARY KEY,
              player_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              provider TEXT NOT NULL DEFAULT 'telebirr',
              transaction_reference TEXT NOT NULL,
              declared_amount_minor INTEGER NOT NULL CHECK (declared_amount_minor > 0),
              verified_amount_minor INTEGER,
              currency TEXT NOT NULL DEFAULT 'ETB',
              verification_status TEXT NOT NULL CHECK (verification_status IN ('pending', 'verified', 'mismatch', 'failed', 'rejected', 'requires_review')) DEFAULT 'pending',
              processing_status TEXT NOT NULL CHECK (processing_status IN ('initiated', 'submitted_to_provider', 'queued', 'verifying', 'completed', 'credited', 'failed', 'rejected', 'requires_review')) DEFAULT 'initiated',
              verify_et_request_id TEXT UNIQUE,
              receiving_account_id TEXT,
              receiving_account_number TEXT,
              receiving_account_holder_name TEXT,
              receiving_account_label TEXT,
              receiver_account TEXT,
              receiver_name TEXT,
              payer_account TEXT,
              payer_name TEXT,
              settlement_matched INTEGER,
              settlement_ambiguous INTEGER,
              amount_matched INTEGER,
              provider_transaction_status TEXT,
              failure_reason TEXT,
              manual_review_status TEXT,
              manual_review_note TEXT,
              reviewed_by TEXT,
              reviewed_at INTEGER,
              verify_attempt_count INTEGER NOT NULL DEFAULT 0,
              last_verify_attempt_at INTEGER,
              wallet_ledger_id TEXT UNIQUE REFERENCES wallet_ledger(id),
              raw_payment_sms TEXT,
              provider_raw_payload TEXT,
              submitted_at INTEGER NOT NULL,
              verified_at INTEGER,
              credited_at INTEGER,
              created_at INTEGER NOT NULL,
              updated_at INTEGER NOT NULL,
              UNIQUE (provider, transaction_reference)
            );

            INSERT INTO telebirr_deposits_v4 (
              id, player_id, provider, transaction_reference,
              declared_amount_minor, verified_amount_minor, currency,
              verification_status, processing_status, verify_et_request_id,
              receiver_account, receiver_name, payer_account, payer_name,
              provider_transaction_status, failure_reason, wallet_ledger_id,
              raw_payment_sms, provider_raw_payload,
              submitted_at, verified_at, credited_at, created_at, updated_at
            )
            SELECT
              id, player_id, provider, transaction_reference,
              declared_amount_minor, verified_amount_minor, currency,
              verification_status, processing_status, verify_et_request_id,
              receiver_account, receiver_name, payer_account, payer_name,
              provider_transaction_status, failure_reason, wallet_ledger_id,
              raw_payment_sms, provider_raw_payload,
              submitted_at, verified_at, credited_at, created_at, updated_at
            FROM telebirr_deposits;

            DROP TABLE telebirr_deposits;
            ALTER TABLE telebirr_deposits_v4 RENAME TO telebirr_deposits;

            CREATE INDEX IF NOT EXISTS idx_telebirr_deposits_player_created
              ON telebirr_deposits (player_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_telebirr_deposits_status
              ON telebirr_deposits (verification_status, processing_status, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_telebirr_deposits_created
              ON telebirr_deposits (created_at DESC);
          `);
        }
      }

      // 4. Create withdrawal_requests table (Telebirr & CBE manual payouts with reserve/release/unique ref)
      db.exec(`
        CREATE TABLE IF NOT EXISTS withdrawal_requests (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          provider TEXT NOT NULL CHECK (provider IN ('TELEBIRR', 'CBE')) DEFAULT 'TELEBIRR',
          amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
          currency TEXT NOT NULL DEFAULT 'ETB',
          destination_account TEXT NOT NULL,
          account_holder_name TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('PENDING','UNDER_REVIEW','APPROVED','PROCESSING_PAYMENT','PAID','REJECTED','FAILED','CANCELLED')) DEFAULT 'PENDING',
          hold_transaction_id TEXT NOT NULL,
          settlement_transaction_id TEXT,
          outgoing_payment_ref TEXT UNIQUE,
          reviewed_by TEXT,
          reviewed_at INTEGER,
          review_note TEXT,
          approved_by TEXT,
          approved_at INTEGER,
          processing_by TEXT,
          processing_at INTEGER,
          paid_by TEXT,
          paid_at INTEGER,
          rejected_by TEXT,
          rejected_at INTEGER,
          rejection_reason TEXT,
          failed_by TEXT,
          failed_at INTEGER,
          failure_reason TEXT,
          status_history_json TEXT,
          idempotency_key TEXT UNIQUE,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_withdrawal_requests_user_created
          ON withdrawal_requests (user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_withdrawal_requests_status_created
          ON withdrawal_requests (status, created_at DESC);

        CREATE TABLE IF NOT EXISTS receiving_accounts (
          id TEXT PRIMARY KEY,
          provider TEXT NOT NULL CHECK (provider IN ('TELEBIRR', 'CBE')),
          account_number TEXT NOT NULL,
          account_holder_name TEXT NOT NULL,
          account_label TEXT,
          currency TEXT NOT NULL DEFAULT 'ETB',
          is_active INTEGER NOT NULL DEFAULT 1,
          is_authorized INTEGER NOT NULL DEFAULT 1,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS payment_settings_config (
          id TEXT PRIMARY KEY DEFAULT 'default',
          deposits_enabled INTEGER NOT NULL DEFAULT 1,
          withdrawals_enabled INTEGER NOT NULL DEFAULT 1,
          telebirr_enabled INTEGER NOT NULL DEFAULT 1,
          cbe_enabled INTEGER NOT NULL DEFAULT 1,
          min_deposit_minor INTEGER NOT NULL DEFAULT 1000,
          max_deposit_minor INTEGER NOT NULL DEFAULT 5000000,
          daily_deposit_limit_minor INTEGER NOT NULL DEFAULT 10000000,
          min_withdrawal_minor INTEGER NOT NULL DEFAULT 5000,
          max_withdrawal_minor INTEGER NOT NULL DEFAULT 5000000,
          daily_withdrawal_limit_minor INTEGER NOT NULL DEFAULT 10000000,
          deposit_instructions_json TEXT,
          telebirr_instructions TEXT,
          cbe_instructions TEXT,
          updated_by TEXT,
          updated_at INTEGER NOT NULL
        );
      `);
    },
  },
  {
    version: 5,
    name: '005_phase1_secure_deposit_verification',
    up: ({ db }) => {
      if (tableExists(db, 'telebirr_deposits')) {
        const depCols = getColumnNames(db, 'telebirr_deposits');
        if (!depCols.has('deposit_status')) {
          db.exec(`
            CREATE TABLE telebirr_deposits_v5 (
              id TEXT PRIMARY KEY,
              player_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              provider TEXT NOT NULL DEFAULT 'telebirr',
              transaction_reference TEXT NOT NULL,
              declared_amount_minor INTEGER NOT NULL CHECK (declared_amount_minor > 0),
              verified_amount_minor INTEGER,
              currency TEXT NOT NULL DEFAULT 'ETB',
              verified_currency TEXT,
              deposit_status TEXT NOT NULL CHECK (deposit_status IN (
                'PENDING', 'VERIFIED', 'REJECTED', 'DUPLICATE',
                'RECEIVER_MISMATCH', 'AMOUNT_MISMATCH', 'FAILED', 'MANUAL_REVIEW'
              )) DEFAULT 'PENDING',
              verification_status TEXT NOT NULL CHECK (verification_status IN (
                'pending', 'verified', 'mismatch', 'receiver_mismatch', 'amount_mismatch',
                'duplicate', 'failed', 'rejected', 'requires_review', 'manual_review'
              )) DEFAULT 'pending',
              processing_status TEXT NOT NULL CHECK (processing_status IN (
                'initiated', 'submitted_to_provider', 'queued', 'verifying',
                'completed', 'credited', 'failed', 'rejected', 'requires_review',
                'duplicate', 'manual_review'
              )) DEFAULT 'initiated',
              idempotency_key TEXT UNIQUE,
              verify_et_request_id TEXT UNIQUE,
              receiving_account_id TEXT,
              receiving_account_number TEXT,
              receiving_account_holder_name TEXT,
              receiving_account_label TEXT,
              receiving_account_match_reason TEXT,
              receiver_account TEXT,
              receiver_name TEXT,
              payer_account TEXT,
              payer_name TEXT,
              settlement_matched INTEGER,
              settlement_ambiguous INTEGER,
              amount_matched INTEGER,
              provider_transaction_status TEXT,
              failure_reason TEXT,
              manual_review_status TEXT,
              manual_review_note TEXT,
              reviewed_by TEXT,
              reviewed_at INTEGER,
              verify_attempt_count INTEGER NOT NULL DEFAULT 0,
              last_verify_attempt_at INTEGER,
              wallet_ledger_id TEXT UNIQUE REFERENCES wallet_ledger(id),
              raw_payment_sms TEXT,
              provider_raw_payload TEXT,
              submitted_at INTEGER NOT NULL,
              verified_at INTEGER,
              credited_at INTEGER,
              created_at INTEGER NOT NULL,
              updated_at INTEGER NOT NULL,
              UNIQUE (provider, transaction_reference)
            );

            INSERT INTO telebirr_deposits_v5 (
              id, player_id, provider, transaction_reference,
              declared_amount_minor, verified_amount_minor, currency, verified_currency,
              deposit_status, verification_status, processing_status,
              verify_et_request_id, receiving_account_id, receiving_account_number,
              receiving_account_holder_name, receiving_account_label,
              receiver_account, receiver_name, payer_account, payer_name,
              settlement_matched, settlement_ambiguous, amount_matched,
              provider_transaction_status, failure_reason,
              manual_review_status, manual_review_note, reviewed_by, reviewed_at,
              verify_attempt_count, last_verify_attempt_at,
              wallet_ledger_id, raw_payment_sms, provider_raw_payload,
              submitted_at, verified_at, credited_at, created_at, updated_at
            )
            SELECT
              id,
              player_id,
              LOWER(COALESCE(provider, 'telebirr')),
              TRIM(transaction_reference),
              declared_amount_minor,
              verified_amount_minor,
              COALESCE(currency, 'ETB'),
              CASE WHEN verified_amount_minor IS NOT NULL THEN COALESCE(currency, 'ETB') ELSE NULL END,
              CASE
                WHEN processing_status = 'credited' OR verification_status = 'verified' THEN 'VERIFIED'
                WHEN verification_status = 'mismatch' OR amount_matched = 0 THEN 'AMOUNT_MISMATCH'
                WHEN settlement_matched = 0 OR settlement_ambiguous = 1 THEN 'RECEIVER_MISMATCH'
                WHEN verification_status = 'requires_review' OR processing_status = 'requires_review' THEN 'MANUAL_REVIEW'
                WHEN verification_status = 'rejected' OR processing_status = 'rejected' THEN 'REJECTED'
                WHEN verification_status = 'failed' OR processing_status = 'failed' THEN 'FAILED'
                ELSE 'PENDING'
              END,
              verification_status,
              processing_status,
              verify_et_request_id,
              receiving_account_id,
              receiving_account_number,
              receiving_account_holder_name,
              receiving_account_label,
              receiver_account,
              receiver_name,
              payer_account,
              payer_name,
              settlement_matched,
              settlement_ambiguous,
              amount_matched,
              provider_transaction_status,
              failure_reason,
              manual_review_status,
              manual_review_note,
              reviewed_by,
              reviewed_at,
              verify_attempt_count,
              last_verify_attempt_at,
              wallet_ledger_id,
              raw_payment_sms,
              provider_raw_payload,
              submitted_at,
              verified_at,
              credited_at,
              created_at,
              updated_at
            FROM telebirr_deposits;

            DROP TABLE telebirr_deposits;
            ALTER TABLE telebirr_deposits_v5 RENAME TO telebirr_deposits;
          `);

          // Deduplicate any legacy case-variant collisions before creating strict CI unique index
          const allRows = db
            .prepare(
              `SELECT id, provider, transaction_reference, processing_status, submitted_at
               FROM telebirr_deposits
               ORDER BY CASE WHEN processing_status = 'credited' THEN 0 ELSE 1 END, submitted_at ASC`
            )
            .all() as Array<{
              id: string;
              provider: string;
              transaction_reference: string;
              processing_status: string;
              submitted_at: number;
            }>;
          const seenKeys = new Set<string>();
          const markDupStmt = db.prepare(
            `UPDATE telebirr_deposits
             SET transaction_reference = ?,
                 deposit_status = 'DUPLICATE',
                 verification_status = 'duplicate',
                 processing_status = 'duplicate',
                 failure_reason = COALESCE(failure_reason, 'Legacy case-insensitive duplicate reference disambiguated during v5 migration')
             WHERE id = ?`
          );
          for (const row of allRows) {
            const key = `${String(row.provider).toLowerCase()}::${String(row.transaction_reference).trim().toUpperCase()}`;
            if (seenKeys.has(key)) {
              markDupStmt.run(`${row.transaction_reference}-DUP-${row.id.slice(-6)}`, row.id);
            } else {
              seenKeys.add(key);
            }
          }

          db.exec(`
            CREATE UNIQUE INDEX IF NOT EXISTS idx_telebirr_deposits_provider_ref_ci
              ON telebirr_deposits (LOWER(provider), UPPER(TRIM(transaction_reference)));
            CREATE INDEX IF NOT EXISTS idx_telebirr_deposits_deposit_status
              ON telebirr_deposits (deposit_status, submitted_at DESC);
            CREATE INDEX IF NOT EXISTS idx_telebirr_deposits_player_created
              ON telebirr_deposits (player_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_telebirr_deposits_status
              ON telebirr_deposits (verification_status, processing_status, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_telebirr_deposits_created
              ON telebirr_deposits (created_at DESC);
          `);
        }
      }
    },
  },
  {
    version: 6,
    name: '006_phase2_fraud_and_partial_unique_ref',
    up: ({ db }) => {
      // 1. Rebuild telebirr_deposits without table-level UNIQUE(provider, transaction_reference)
      //    so failed / AMOUNT_MISMATCH / RECEIVER_MISMATCH attempts do not permanently lock retry,
      //    and replace with partial unique index covering ONLY active PENDING or VERIFIED/credited rows.
      if (tableExists(db, 'telebirr_deposits')) {
        db.exec(`
          DROP INDEX IF EXISTS idx_telebirr_deposits_provider_ref_ci;
          DROP INDEX IF EXISTS idx_telebirr_deposits_active_or_credited_ref;
          DROP INDEX IF EXISTS idx_telebirr_deposits_deposit_status;
          DROP INDEX IF EXISTS idx_telebirr_deposits_player_created;
          DROP INDEX IF EXISTS idx_telebirr_deposits_status;
          DROP INDEX IF EXISTS idx_telebirr_deposits_created;
          DROP TABLE IF EXISTS telebirr_deposits_v6;

          CREATE TABLE telebirr_deposits_v6 (
            id TEXT PRIMARY KEY,
            player_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            provider TEXT NOT NULL DEFAULT 'telebirr',
            transaction_reference TEXT NOT NULL,
            declared_amount_minor INTEGER NOT NULL CHECK (declared_amount_minor > 0),
            verified_amount_minor INTEGER,
            currency TEXT NOT NULL DEFAULT 'ETB',
            verified_currency TEXT,
            deposit_status TEXT NOT NULL CHECK (deposit_status IN (
              'PENDING', 'VERIFIED', 'REJECTED', 'DUPLICATE',
              'RECEIVER_MISMATCH', 'AMOUNT_MISMATCH', 'FAILED', 'MANUAL_REVIEW'
            )) DEFAULT 'PENDING',
            verification_status TEXT NOT NULL CHECK (verification_status IN (
              'pending', 'verified', 'mismatch', 'receiver_mismatch', 'amount_mismatch',
              'duplicate', 'failed', 'rejected', 'requires_review', 'manual_review'
            )) DEFAULT 'pending',
            processing_status TEXT NOT NULL CHECK (processing_status IN (
              'initiated', 'submitted_to_provider', 'queued', 'verifying',
              'completed', 'credited', 'failed', 'rejected', 'requires_review',
              'duplicate', 'manual_review'
            )) DEFAULT 'initiated',
            idempotency_key TEXT UNIQUE,
            verify_et_request_id TEXT,
            receiving_account_id TEXT,
            receiving_account_number TEXT,
            receiving_account_holder_name TEXT,
            receiving_account_label TEXT,
            receiving_account_match_reason TEXT,
            receiver_account TEXT,
            receiver_name TEXT,
            payer_account TEXT,
            payer_name TEXT,
            settlement_matched INTEGER,
            settlement_ambiguous INTEGER,
            amount_matched INTEGER,
            provider_transaction_status TEXT,
            failure_reason TEXT,
            manual_review_status TEXT,
            manual_review_note TEXT,
            reviewed_by TEXT,
            reviewed_at INTEGER,
            verify_attempt_count INTEGER NOT NULL DEFAULT 0,
            last_verify_attempt_at INTEGER,
            wallet_ledger_id TEXT UNIQUE REFERENCES wallet_ledger(id),
            raw_payment_sms TEXT,
            provider_raw_payload TEXT,
            submitted_at INTEGER NOT NULL,
            verified_at INTEGER,
            credited_at INTEGER,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
          );

          INSERT INTO telebirr_deposits_v6 (
            id, player_id, provider, transaction_reference,
            declared_amount_minor, verified_amount_minor, currency, verified_currency,
            deposit_status, verification_status, processing_status,
            idempotency_key, verify_et_request_id,
            receiving_account_id, receiving_account_number,
            receiving_account_holder_name, receiving_account_label,
            receiving_account_match_reason,
            receiver_account, receiver_name, payer_account, payer_name,
            settlement_matched, settlement_ambiguous, amount_matched,
            provider_transaction_status, failure_reason,
            manual_review_status, manual_review_note, reviewed_by, reviewed_at,
            verify_attempt_count, last_verify_attempt_at,
            wallet_ledger_id, raw_payment_sms, provider_raw_payload,
            submitted_at, verified_at, credited_at, created_at, updated_at
          )
          SELECT
            id, player_id, provider, transaction_reference,
            declared_amount_minor, verified_amount_minor, currency, verified_currency,
            deposit_status, verification_status, processing_status,
            idempotency_key, verify_et_request_id,
            receiving_account_id, receiving_account_number,
            receiving_account_holder_name, receiving_account_label,
            receiving_account_match_reason,
            receiver_account, receiver_name, payer_account, payer_name,
            settlement_matched, settlement_ambiguous, amount_matched,
            provider_transaction_status, failure_reason,
            manual_review_status, manual_review_note, reviewed_by, reviewed_at,
            verify_attempt_count, last_verify_attempt_at,
            wallet_ledger_id, raw_payment_sms, provider_raw_payload,
            submitted_at, verified_at, credited_at, created_at, updated_at
          FROM telebirr_deposits;

          DROP TABLE telebirr_deposits;
          ALTER TABLE telebirr_deposits_v6 RENAME TO telebirr_deposits;

          CREATE UNIQUE INDEX IF NOT EXISTS idx_telebirr_deposits_active_or_credited_ref
            ON telebirr_deposits (LOWER(provider), UPPER(TRIM(transaction_reference)))
            WHERE deposit_status IN ('PENDING', 'VERIFIED') OR processing_status = 'credited';
          CREATE INDEX IF NOT EXISTS idx_telebirr_deposits_provider_ref_lookup
            ON telebirr_deposits (LOWER(provider), UPPER(TRIM(transaction_reference)));
          CREATE INDEX IF NOT EXISTS idx_telebirr_deposits_request_id
            ON telebirr_deposits (verify_et_request_id);
          CREATE INDEX IF NOT EXISTS idx_telebirr_deposits_deposit_status
            ON telebirr_deposits (deposit_status, submitted_at DESC);
          CREATE INDEX IF NOT EXISTS idx_telebirr_deposits_player_created
            ON telebirr_deposits (player_id, created_at DESC);
          CREATE INDEX IF NOT EXISTS idx_telebirr_deposits_status
            ON telebirr_deposits (verification_status, processing_status, created_at DESC);
          CREATE INDEX IF NOT EXISTS idx_telebirr_deposits_created
            ON telebirr_deposits (created_at DESC);
        `);
      }

      // 2. Temporary deposit cooldown / risk flag columns on users (never auto-permanent-ban)
      if (tableExists(db, 'users')) {
        const userCols = getColumnNames(db, 'users');
        if (!userCols.has('deposit_cooldown_until')) {
          db.exec('ALTER TABLE users ADD COLUMN deposit_cooldown_until INTEGER');
        }
        if (!userCols.has('deposit_cooldown_reason')) {
          db.exec('ALTER TABLE users ADD COLUMN deposit_cooldown_reason TEXT');
        }
        if (!userCols.has('deposit_risk_flag')) {
          db.exec('ALTER TABLE users ADD COLUMN deposit_risk_flag INTEGER NOT NULL DEFAULT 0');
        }
      }

      // 3. Configurable rate-limit and fraud thresholds on payment_settings_config
      if (tableExists(db, 'payment_settings_config')) {
        const cfgCols = getColumnNames(db, 'payment_settings_config');
        if (!cfgCols.has('verify_rate_limit_per_min')) {
          db.exec('ALTER TABLE payment_settings_config ADD COLUMN verify_rate_limit_per_min INTEGER NOT NULL DEFAULT 6');
        }
        if (!cfgCols.has('verify_rate_limit_per_hour')) {
          db.exec('ALTER TABLE payment_settings_config ADD COLUMN verify_rate_limit_per_hour INTEGER NOT NULL DEFAULT 25');
        }
        if (!cfgCols.has('invalid_ref_threshold')) {
          db.exec('ALTER TABLE payment_settings_config ADD COLUMN invalid_ref_threshold INTEGER NOT NULL DEFAULT 4');
        }
        if (!cfgCols.has('mismatch_threshold')) {
          db.exec('ALTER TABLE payment_settings_config ADD COLUMN mismatch_threshold INTEGER NOT NULL DEFAULT 3');
        }
        if (!cfgCols.has('unusual_amount_threshold_minor')) {
          db.exec('ALTER TABLE payment_settings_config ADD COLUMN unusual_amount_threshold_minor INTEGER NOT NULL DEFAULT 1000000');
        }
        if (!cfgCols.has('temp_restriction_minutes')) {
          db.exec('ALTER TABLE payment_settings_config ADD COLUMN temp_restriction_minutes INTEGER NOT NULL DEFAULT 15');
        }
      }

      // 4. Fraud & Security Alerts Table
      db.exec(`
        CREATE TABLE IF NOT EXISTS fraud_alerts (
          id TEXT PRIMARY KEY,
          player_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          deposit_id TEXT REFERENCES telebirr_deposits(id) ON DELETE SET NULL,
          provider TEXT,
          transaction_reference TEXT,
          alert_type TEXT NOT NULL CHECK (alert_type IN (
            'REPEATED_INVALID_REF',
            'CROSS_ACCOUNT_DUPLICATE',
            'RATE_LIMIT_EXCEEDED',
            'RECEIVER_MISMATCH',
            'AMOUNT_MISMATCH',
            'UNUSUAL_PATTERN',
            'MANIPULATED_REQUEST'
          )),
          severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')) DEFAULT 'medium',
          status TEXT NOT NULL CHECK (status IN ('OPEN', 'UNDER_REVIEW', 'RESOLVED', 'DISMISSED')) DEFAULT 'OPEN',
          risk_score INTEGER NOT NULL DEFAULT 25,
          reason TEXT NOT NULL,
          metadata_json TEXT,
          reviewed_by TEXT,
          reviewed_at INTEGER,
          review_note TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_fraud_alerts_status_created ON fraud_alerts (status, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_fraud_alerts_player_created ON fraud_alerts (player_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_fraud_alerts_type_created ON fraud_alerts (alert_type, created_at DESC);
      `);
    },
  },
  {
    version: 7,
    name: '007_phase3_withdrawal_hardening',
    up: ({ db }) => {
      db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_withdrawal_requests_outgoing_ref_ci
          ON withdrawal_requests (UPPER(TRIM(outgoing_payment_ref)))
          WHERE outgoing_payment_ref IS NOT NULL AND TRIM(outgoing_payment_ref) != '';

        CREATE INDEX IF NOT EXISTS idx_withdrawal_requests_user_status_created
          ON withdrawal_requests (user_id, status, created_at DESC);

        CREATE TABLE IF NOT EXISTS admin_action_idempotency (
          idempotency_key TEXT PRIMARY KEY,
          action TEXT NOT NULL,
          target_id TEXT NOT NULL,
          actor_id TEXT NOT NULL,
          response_json TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
      `);
    },
  },
  {
    version: 8,
    name: '008_phase5_notifications',
    up: ({ db }) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS notifications (
          id TEXT PRIMARY KEY,
          audience TEXT NOT NULL CHECK (audience IN ('player', 'admin')),
          recipient_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
          category TEXT NOT NULL CHECK (category IN (
            'DEPOSIT',
            'WITHDRAWAL',
            'PRIZE',
            'ADJUSTMENT',
            'FRAUD_ALERT',
            'RECONCILIATION',
            'SYSTEM'
          )),
          event_type TEXT NOT NULL,
          severity TEXT NOT NULL CHECK (severity IN ('info', 'success', 'warning', 'critical')) DEFAULT 'info',
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          amount_etb REAL,
          currency TEXT NOT NULL DEFAULT 'ETB',
          related_entity_type TEXT,
          related_entity_id TEXT,
          reference_id TEXT,
          metadata_json TEXT,
          dedupe_key TEXT UNIQUE,
          is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
          read_at INTEGER,
          read_by TEXT,
          created_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_notifications_player_created
          ON notifications (recipient_user_id, created_at DESC)
          WHERE audience = 'player';

        CREATE INDEX IF NOT EXISTS idx_notifications_admin_created
          ON notifications (audience, created_at DESC)
          WHERE audience = 'admin';

        CREATE INDEX IF NOT EXISTS idx_notifications_unread
          ON notifications (audience, recipient_user_id, is_read, created_at DESC);
      `);
    },
  },
  {
    version: 9,
    name: '009_phase6_risk_controls',
    up: ({ db }) => {
      // 1. Add scoped financial restriction & escalation fields to users
      if (tableExists(db, 'users')) {
        const userCols = getColumnNames(db, 'users');
        if (!userCols.has('restriction_scope')) {
          db.exec("ALTER TABLE users ADD COLUMN restriction_scope TEXT NOT NULL DEFAULT 'NONE'");
        }
        if (!userCols.has('restriction_until')) {
          db.exec('ALTER TABLE users ADD COLUMN restriction_until INTEGER');
        }
        if (!userCols.has('restriction_reason')) {
          db.exec('ALTER TABLE users ADD COLUMN restriction_reason TEXT');
        }
        if (!userCols.has('restriction_by')) {
          db.exec('ALTER TABLE users ADD COLUMN restriction_by TEXT');
        }
        if (!userCols.has('restriction_updated_at')) {
          db.exec('ALTER TABLE users ADD COLUMN restriction_updated_at INTEGER');
        }
        if (!userCols.has('risk_escalated')) {
          db.exec('ALTER TABLE users ADD COLUMN risk_escalated INTEGER NOT NULL DEFAULT 0');
        }
        if (!userCols.has('risk_escalation_reason')) {
          db.exec('ALTER TABLE users ADD COLUMN risk_escalation_reason TEXT');
        }
        if (!userCols.has('risk_escalated_by')) {
          db.exec('ALTER TABLE users ADD COLUMN risk_escalated_by TEXT');
        }
        if (!userCols.has('risk_escalated_at')) {
          db.exec('ALTER TABLE users ADD COLUMN risk_escalated_at INTEGER');
        }

        // Backfill active deposit cooldowns into unified restriction columns
        const now = Date.now();
        db.prepare(
          `UPDATE users
           SET restriction_scope = 'DEPOSIT',
               restriction_until = deposit_cooldown_until,
               restriction_reason = COALESCE(deposit_cooldown_reason, 'Temporary deposit restriction'),
               restriction_updated_at = COALESCE(updated_at, ?)
           WHERE deposit_cooldown_until IS NOT NULL
             AND deposit_cooldown_until > ?
             AND (restriction_scope IS NULL OR restriction_scope = 'NONE')`
        ).run(now, now);
      }

      // 2. Rebuild fraud_alerts to allow 'ESCALATED' status and 'HIGH_FREQUENCY', 'SUSPICIOUS_WITHDRAWAL_PATTERN' alert types
      if (tableExists(db, 'fraud_alerts')) {
        db.exec(`
          DROP INDEX IF EXISTS idx_fraud_alerts_status_created;
          DROP INDEX IF EXISTS idx_fraud_alerts_player_created;
          DROP INDEX IF EXISTS idx_fraud_alerts_type_created;
          DROP TABLE IF EXISTS fraud_alerts_v9;

          CREATE TABLE fraud_alerts_v9 (
            id TEXT PRIMARY KEY,
            player_id TEXT REFERENCES users(id) ON DELETE SET NULL,
            deposit_id TEXT REFERENCES telebirr_deposits(id) ON DELETE SET NULL,
            provider TEXT,
            transaction_reference TEXT,
            alert_type TEXT NOT NULL CHECK (alert_type IN (
              'REPEATED_INVALID_REF',
              'CROSS_ACCOUNT_DUPLICATE',
              'RATE_LIMIT_EXCEEDED',
              'RECEIVER_MISMATCH',
              'AMOUNT_MISMATCH',
              'UNUSUAL_PATTERN',
              'HIGH_FREQUENCY',
              'SUSPICIOUS_WITHDRAWAL_PATTERN',
              'MANIPULATED_REQUEST'
            )),
            severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')) DEFAULT 'medium',
            status TEXT NOT NULL CHECK (status IN ('OPEN', 'UNDER_REVIEW', 'ESCALATED', 'RESOLVED', 'DISMISSED')) DEFAULT 'OPEN',
            risk_score INTEGER NOT NULL DEFAULT 25,
            reason TEXT NOT NULL,
            metadata_json TEXT,
            reviewed_by TEXT,
            reviewed_at INTEGER,
            review_note TEXT,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
          );

          INSERT INTO fraud_alerts_v9 (
            id, player_id, deposit_id, provider, transaction_reference,
            alert_type, severity, status, risk_score, reason, metadata_json,
            reviewed_by, reviewed_at, review_note, created_at, updated_at
          )
          SELECT
            id, player_id, deposit_id, provider, transaction_reference,
            alert_type, severity, status, risk_score, reason, metadata_json,
            reviewed_by, reviewed_at, review_note, created_at, updated_at
          FROM fraud_alerts;

          DROP TABLE fraud_alerts;
          ALTER TABLE fraud_alerts_v9 RENAME TO fraud_alerts;

          CREATE INDEX IF NOT EXISTS idx_fraud_alerts_status_created ON fraud_alerts (status, created_at DESC);
          CREATE INDEX IF NOT EXISTS idx_fraud_alerts_player_created ON fraud_alerts (player_id, created_at DESC);
          CREATE INDEX IF NOT EXISTS idx_fraud_alerts_type_created ON fraud_alerts (alert_type, created_at DESC);
        `);
      }
    },
  },
  {
    version: 10,
    name: '010_phase7_auth_sessions_and_security',
    up: ({ db, hashPassword }) => {
      if (tableExists(db, 'users')) {
        const userCols = getColumnNames(db, 'users');
        if (!userCols.has('password_changed_at')) {
          db.exec('ALTER TABLE users ADD COLUMN password_changed_at INTEGER NOT NULL DEFAULT 0');
        }
        if (!userCols.has('failed_login_attempts')) {
          db.exec('ALTER TABLE users ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0');
        }
        if (!userCols.has('locked_until')) {
          db.exec('ALTER TABLE users ADD COLUMN locked_until INTEGER');
        }

        // Ensure seeded demo accounts always have valid scrypt hashes without overwriting existing valid hashes
        const defaultSeeds: Array<[string, string]> = [
          ['usr-player-1', 'player123'],
          ['usr-player-2', 'champ123'],
          ['usr-host-1', 'host123'],
          ['usr-admin-1', 'admin123'],
        ];
        for (const [uid, pwd] of defaultSeeds) {
          const row = db
            .prepare('SELECT id, password_hash FROM users WHERE id = ?')
            .get(uid) as { id: string; password_hash: string } | undefined;
          if (row && (!row.password_hash || !/^[a-f0-9]{32}:[a-f0-9]{128}$/i.test(row.password_hash))) {
            db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
              hashPassword(pwd),
              Date.now(),
              uid
            );
          }
        }
      }

      db.exec(`
        CREATE TABLE IF NOT EXISTS auth_sessions (
          jti TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          role TEXT NOT NULL CHECK (role IN ('player', 'host', 'admin')),
          issued_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL,
          revoked_at INTEGER,
          revoke_reason TEXT,
          ip_address TEXT,
          user_agent TEXT,
          last_seen_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_active
          ON auth_sessions (user_id, revoked_at, expires_at);

        CREATE TABLE IF NOT EXISTS password_reset_tokens (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          token_hash TEXT NOT NULL UNIQUE,
          expires_at INTEGER NOT NULL,
          used_at INTEGER,
          requested_by TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_password_reset_user
          ON password_reset_tokens (user_id, expires_at DESC);
      `);
    },
  },
  {
    version: 11,
    name: '011_performance_indexes',
    up: ({ db }) => {
      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires
          ON auth_sessions (expires_at);

        CREATE INDEX IF NOT EXISTS idx_wallet_ledger_ref
          ON wallet_ledger (reference_type, reference_id);

        CREATE INDEX IF NOT EXISTS idx_users_role
          ON users (role);

        CREATE INDEX IF NOT EXISTS idx_notifications_dedupe
          ON notifications (dedupe_key)
          WHERE dedupe_key IS NOT NULL;
      `);
    },
  },
  {
    version: 12,
    name: '012_mobile_push_tokens',
    up: ({ db }) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS mobile_push_tokens (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          expo_push_token TEXT NOT NULL UNIQUE,
          platform TEXT NOT NULL CHECK (platform IN ('ios', 'android', 'web', 'unknown')),
          device_name TEXT,
          app_version TEXT,
          enabled INTEGER NOT NULL DEFAULT 1,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          last_used_at INTEGER
        );

        CREATE INDEX IF NOT EXISTS idx_mobile_push_tokens_user
          ON mobile_push_tokens (user_id, enabled);
      `);
    },
  },
];

export function runMigrations(
  db: Database.Database,
  dbPath: string,
  helpers: {
    createBackup: (reason: string) => { sqliteBackupPath: string | null; legacyBackupPath: string | null };
    hashPassword: (password: string) => string;
  }
): MigrationRunSummary {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      version INTEGER NOT NULL UNIQUE,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);

  const appliedRows = db
    .prepare('SELECT version FROM schema_migrations ORDER BY version ASC')
    .all() as Array<{ version: number }>;
  const appliedSet = new Set(appliedRows.map((r) => r.version));

  const pending = MIGRATIONS.filter((m) => !appliedSet.has(m.version));
  const skippedVersions = MIGRATIONS.filter((m) => appliedSet.has(m.version)).map((m) => m.version);

  const stats = {
    importedLegacyUsers: 0,
    existingUsersPreserved: 0,
    openingLedgerEntriesCreated: 0,
  };

  let backupCreated: { sqliteBackupPath: string | null; legacyBackupPath: string | null } | null =
    null;

  if (pending.length > 0) {
    backupCreated = helpers.createBackup(`pre_mig_v${pending[0].version}`);
  }

  const insertMigrationStmt = db.prepare(`
    INSERT INTO schema_migrations (id, version, name, applied_at)
    VALUES (?, ?, ?, ?)
  `);

  const appliedVersions: number[] = [];

  for (const migration of pending) {
    const needsFkDisable =
      migration.version === 2 ||
      migration.version === 4 ||
      migration.version === 5 ||
      migration.version === 6 ||
      migration.version === 9;
    if (needsFkDisable) {
      db.pragma('foreign_keys = OFF');
    }

    try {
      const tx = db.transaction(() => {
        migration.up({
          db,
          dbPath,
          hashPassword: helpers.hashPassword,
          stats,
        });
        insertMigrationStmt.run(
          `mig-${migration.version}`,
          migration.version,
          migration.name,
          Date.now()
        );
      });
      tx.immediate();
      appliedVersions.push(migration.version);
    } finally {
      if (needsFkDisable) {
        db.pragma('foreign_keys = ON');
      }
    }

    const fkErrors = db.pragma('foreign_key_check') as Array<unknown>;
    if (fkErrors.length > 0) {
      throw new Error(
        `Foreign key integrity check failed after migration ${migration.name}: ${JSON.stringify(fkErrors)}`
      );
    }
  }

  return {
    appliedVersions,
    skippedVersions,
    backupCreated,
    importedLegacyUsers: stats.importedLegacyUsers,
    existingUsersPreserved: stats.existingUsersPreserved,
    openingLedgerEntriesCreated: stats.openingLedgerEntriesCreated,
  };
}
