import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

const TEST_PORT = 3101;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEST_SQLITE = '/tmp/wallet_rules_test.sqlite';
const TEST_LEGACY = '/tmp/wallet_rules_test.json';
const WEBHOOK_SECRET = 'wallet_rules_test_webhook_secret_2026';

function cleanupTempFiles() {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      if (fs.existsSync(TEST_SQLITE + suffix)) fs.unlinkSync(TEST_SQLITE + suffix);
    } catch {}
  }
  try {
    if (fs.existsSync(TEST_LEGACY)) fs.unlinkSync(TEST_LEGACY);
  } catch {}
}

async function waitForServerReady(timeoutMs = 15000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Isolated wallet rules test server did not become ready in time.');
}

async function apiJson(
  urlPath: string,
  options: RequestInit = {},
  token?: string
): Promise<{ status: number; data: any }> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${urlPath}`, { ...options, headers });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

function signVerifyEtWebhook(payload: Record<string, unknown>): string {
  return crypto
    .createHmac('sha256', WEBHOOK_SECRET)
    .update(JSON.stringify(payload))
    .digest('hex');
}

async function sendSignedWebhook(payload: Record<string, unknown>) {
  return apiJson('/api/verify-et/webhook', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-verify-et-signature': signVerifyEtWebhook(payload),
    },
    body: JSON.stringify(payload),
  });
}

async function registerFreshPlayer(tag: string) {
  const suffix = `${Date.now().toString().slice(-6)}_${tag}`;
  const username = `wplayer_${suffix}`;
  const res = await apiJson('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username,
      email: `${username}@bingo.app`,
      displayName: `Wallet Player ${tag}`,
      password: 'password123',
    }),
  });
  assert.equal(res.status, 201, `Failed registering player ${tag}: ${JSON.stringify(res.data)}`);
  return {
    token: res.data.token as string,
    user: res.data.user as { id: string; username: string; displayName: string; balance: number },
  };
}

async function run() {
  cleanupTempFiles();

  const serverProc = spawn(
    'node',
    ['--experimental-strip-types', 'server.ts', '--port', String(TEST_PORT)],
    {
      cwd: repoRoot,
      env: {
        ...process.env,
        PORT: String(TEST_PORT),
        NODE_ENV: 'production',
        EXPO_PUSH_DISABLED: '1',
        SQLITE_DATABASE_PATH: TEST_SQLITE,
        LEGACY_JSON_DB_PATH: TEST_LEGACY,
        VERIFY_ET_API_KEY: '',
        VERIFY_ET_WEBHOOK_SECRET: WEBHOOK_SECRET,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  let serverLogs = '';
  serverProc.stdout?.on('data', (d) => {
    serverLogs += d.toString();
  });
  serverProc.stderr?.on('data', (d) => {
    serverLogs += d.toString();
  });

  try {
    await waitForServerReady();

    // Sign in as admin (admin_bob has role 'admin', authorized for host + admin wallet routes)
    const adminLogin = await apiJson('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin_bob', password: 'admin123' }),
    });
    assert.equal(adminLogin.status, 200, `Admin login failed: ${JSON.stringify(adminLogin.data)}`);
    const adminToken = adminLogin.data.token as string;

    // Ensure an active authorized Telebirr receiving account exists for deposit verification tests
    const recvAcctNumber = '0911998877';
    const recvAcctRes = await apiJson(
      '/api/admin/wallet/receiving-accounts',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'TELEBIRR',
          accountNumber: recvAcctNumber,
          accountHolderName: '10:20 Bingo Settlement',
          accountLabel: 'Test Telebirr',
          isActive: true,
          isAuthorized: true,
        }),
      },
      adminToken
    );
    assert.equal(recvAcctRes.status, 201, `Creating receiving account failed: ${JSON.stringify(recvAcctRes.data)}`);
    const recvAcctId = recvAcctRes.data.account.id as string;

    // =========================================================================
    // TEST 1: CARD REGISTRATION – BALANCE DEDUCTION, INSUFFICIENT FUNDS, REPLAY & CONCURRENCY
    // =========================================================================
    const player1 = await registerFreshPlayer('p1');
    const player2 = await registerFreshPlayer('p2');

    // Fund Player 1 with exactly 25 ETB via admin direct deposit
    const fundP1 = await apiJson(
      `/api/admin/wallet/${encodeURIComponent(player1.user.id)}/deposit`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `fund-p1-25-${Date.now()}` },
        body: JSON.stringify({
          amount: 25,
          externalReference: `ADM-SEED-P1-${Date.now()}`,
          description: 'Initial test funding 25 ETB',
        }),
      },
      adminToken
    );
    assert.equal(fundP1.status, 200);
    assert.equal(Number(fundP1.data.newBalance), 25);

    // Setup paid Bingo game (10 ETB entry fee, 100 ETB prize pool, horizontal_line rule)
    const gameCode = `WR-${Date.now().toString().slice(-5)}`;
    const setupRes = await apiJson(
      '/api/game/setup',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Wallet Rules Championship',
          gameCode,
          activeWinningRule: 'horizontal_line',
          entryPrice: 10,
          totalPrizePool: 100,
          individualPrize: 100,
        }),
      },
      adminToken
    );
    assert.equal(setupRes.status, 200, `Game setup failed: ${JSON.stringify(setupRes.data)}`);
    assert.equal(Number(setupRes.data.game.entryPrice), 10);

    // Attempt registering a card BEFORE registration opens -> must fail with 0 deduction
    const p1GenRes = await apiJson(
      '/api/game/cards/generate',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ count: 5 }),
      },
      player1.token
    );
    assert.equal(p1GenRes.status, 200);
    const p1Cards = p1GenRes.data.cards as Array<{ id: string; cardNumber: number; matrix: (number | string)[][] }>;
    assert.equal(p1Cards.length, 5);

    const closedRegAttempt = await apiJson(
      '/api/game/cards/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardId: p1Cards[0].id }),
      },
      player1.token
    );
    assert.equal(closedRegAttempt.status, 400);
    const p1WalletAfterClosed = await apiJson('/api/wallet', {}, player1.token);
    assert.equal(Number(p1WalletAfterClosed.data.wallet.availableBalance), 25);

    // Open registration
    const openRes = await apiJson('/api/game/registration/open', { method: 'POST' }, adminToken);
    assert.equal(openRes.status, 200);

    // Attempt registering another player's card -> rejected, 0 deduction
    const spoofCardReg = await apiJson(
      '/api/game/cards/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardId: p1Cards[0].id }),
      },
      player2.token
    );
    assert.equal(spoofCardReg.status, 403);

    // Register Card 1 successfully -> deducts 10 ETB (25 -> 15)
    const regCard1 = await apiJson(
      '/api/game/cards/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardId: p1Cards[0].id }),
      },
      player1.token
    );
    assert.equal(regCard1.status, 200, `Card 1 register failed: ${JSON.stringify(regCard1.data)}`);
    assert.equal(Number(regCard1.data.entryFeeCharged), 10);
    assert.equal(Number(regCard1.data.balance), 15);
    assert.equal(Number(regCard1.data.wallet.availableBalance), 15);

    // Re-submit registration for Card 1 -> alreadyRegistered, NO duplicate deduction
    const regCard1Repeat = await apiJson(
      '/api/game/cards/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardId: p1Cards[0].id }),
      },
      player1.token
    );
    assert.equal(regCard1Repeat.status, 200);
    assert.equal(regCard1Repeat.data.alreadyRegistered, true);
    assert.equal(Number(regCard1Repeat.data.wallet.availableBalance), 15);

    // Deleting an already-registered paid card must be rejected; unregistered card can still be deleted
    const delPaidReg = await apiJson(`/api/game/cards/${encodeURIComponent(p1Cards[0].id)}`, { method: 'DELETE' }, player1.token);
    assert.equal(delPaidReg.status, 400);

    // Concurrent duplicate submission for Card 2 (15 -> 5, NEVER double-deducted)
    const [c2a, c2b, c2c] = await Promise.all([
      apiJson(
        '/api/game/cards/register',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cardId: p1Cards[1].id }) },
        player1.token
      ),
      apiJson(
        '/api/game/cards/register',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cardId: p1Cards[1].id }) },
        player1.token
      ),
      apiJson(
        '/api/game/cards/register',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cardId: p1Cards[1].id }) },
        player1.token
      ),
    ]);
    assert.ok([c2a, c2b, c2c].some((r) => r.status === 200));
    const p1WalletAfterC2 = await apiJson('/api/wallet', {}, player1.token);
    assert.equal(Number(p1WalletAfterC2.data.wallet.availableBalance), 5);

    // Insufficient balance check for Card 3 (balance is 5 ETB, entryPrice is 10 ETB) -> rejected, balance stays 5
    const regCard3Insufficient = await apiJson(
      '/api/game/cards/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardId: p1Cards[2].id }),
      },
      player1.token
    );
    assert.equal(regCard3Insufficient.status, 400);
    assert.equal(regCard3Insufficient.data.code, 'INSUFFICIENT_BALANCE');
    assert.equal(Number(regCard3Insufficient.data.balance), 5);

    // Top up 5 ETB -> balance 10 ETB, then concurrently attempt to register TWO different cards (Card 3 & Card 4)
    // Only ONE card can succeed (10 -> 0); the other MUST fail with INSUFFICIENT_BALANCE, NEVER negative!
    const topUp5 = await apiJson(
      `/api/admin/wallet/${encodeURIComponent(player1.user.id)}/deposit`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `fund-p1-topup5-${Date.now()}` },
        body: JSON.stringify({
          amount: 5,
          externalReference: `ADM-TOPUP5-P1-${Date.now()}`,
          description: 'Top up 5 ETB for concurrency race test',
        }),
      },
      adminToken
    );
    assert.equal(topUp5.status, 200);
    assert.equal(Number(topUp5.data.newBalance), 10);

    const [raceA, raceB] = await Promise.all([
      apiJson(
        '/api/game/cards/register',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cardId: p1Cards[2].id }) },
        player1.token
      ),
      apiJson(
        '/api/game/cards/register',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cardId: p1Cards[3].id }) },
        player1.token
      ),
    ]);
    const raceStatuses = [raceA.status, raceB.status].sort();
    assert.deepEqual(raceStatuses, [200, 400], `Expected exactly one 200 and one 400, got ${JSON.stringify({ raceA, raceB })}`);

    const p1WalletAfterRace = await apiJson('/api/wallet', {}, player1.token);
    assert.equal(Number(p1WalletAfterRace.data.wallet.availableBalance), 0);

    // Verify deleting unregistered Card 5 succeeds with 0 side effects
    const delUnreg = await apiJson(`/api/game/cards/${encodeURIComponent(p1Cards[4].id)}`, { method: 'DELETE' }, player1.token);
    assert.equal(delUnreg.status, 200);

    // Verify ENTRY_FEE ledger entries exist and are exactly 3 debits (Card 1, Card 2, and one of Card 3/4)
    const entryFeeLedger = await apiJson('/api/wallet/transactions?type=ENTRY_FEE', {}, player1.token);
    assert.equal(entryFeeLedger.status, 200);
    assert.equal(entryFeeLedger.data.transactions.length, 3);
    assert.ok(entryFeeLedger.data.transactions.every((t: any) => t.type === 'ENTRY_FEE' && Number(t.amount) === 10 && t.direction === 'debit'));

    // =========================================================================
    // TEST 2: WINNER PRIZE CREDIT – ONLY AFTER FINAL ADMIN CONFIRMATION (NEVER ON CLAIM OR APPROVE)
    // =========================================================================
    const closeReg = await apiJson('/api/game/registration/close', { method: 'POST' }, adminToken);
    assert.equal(closeReg.status, 200);

    const startRes = await apiJson('/api/game/start', { method: 'POST' }, adminToken);
    assert.equal(startRes.status, 200);

    // Call row 0 numbers of Card 1 deterministically (also skips countdown immediately into running)
    const card1Row0Nums = p1Cards[0].matrix[0].filter((n): n is number => typeof n === 'number');
    assert.equal(card1Row0Nums.length, 5);
    for (const num of card1Row0Nums) {
      const callRes = await apiJson(
        '/api/game/call-number',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ number: num }),
        },
        adminToken
      );
      assert.equal(callRes.status, 200);
    }

    // Mark row 0 on Card 1 and submit Bingo claim
    const markRow0 = await apiJson(
      '/api/game/cards/mark-batch',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          updates: [0, 1, 2, 3, 4].map((col) => ({
            cardId: p1Cards[0].id,
            row: 0,
            col,
            marked: true,
          })),
        }),
      },
      player1.token
    );
    assert.equal(markRow0.status, 200);

    const claimRes = await apiJson(
      '/api/game/claim',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardId: p1Cards[0].id }),
      },
      player1.token
    );
    assert.equal(claimRes.status, 200, `Claim submit failed: ${JSON.stringify(claimRes.data)}`);
    const claimId = claimRes.data.claim.id as string;

    // Balance MUST still be 0 after player submits claim!
    const p1WalletAfterClaim = await apiJson('/api/wallet', {}, player1.token);
    assert.equal(Number(p1WalletAfterClaim.data.wallet.availableBalance), 0);

    // Intermediate admin 'approve' review step MUST NOT credit wallet yet!
    const approveClaimRes = await apiJson(
      '/api/admin/claims/resolve',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ claimId, action: 'approve' }),
      },
      adminToken
    );
    assert.equal(approveClaimRes.status, 200);
    const p1WalletAfterApprove = await apiJson('/api/wallet', {}, player1.token);
    assert.equal(Number(p1WalletAfterApprove.data.wallet.availableBalance), 0);

    // Final admin confirmation via confirm-winner -> credits 100 ETB ONCE!
    // Also test concurrent/duplicate confirmation calls -> NEVER double-credits!
    const [confA, confB] = await Promise.all([
      apiJson(
        '/api/admin/claims/confirm-winner',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ claimId }),
        },
        adminToken
      ),
      apiJson(
        '/api/admin/claims/confirm-winner',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ claimId }),
        },
        adminToken
      ),
    ]);
    assert.ok([confA, confB].some((r) => r.status === 200));

    // Sequential repeat via legacy resolve { action: 'confirm' } -> also idempotent, NO double payout!
    const confRepeat = await apiJson(
      '/api/admin/claims/resolve',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ claimId, action: 'confirm' }),
      },
      adminToken
    );
    assert.equal(confRepeat.status, 200);
    assert.equal(confRepeat.data.alreadyConfirmed, true);

    const p1WalletAfterWin = await apiJson('/api/wallet', {}, player1.token);
    assert.equal(Number(p1WalletAfterWin.data.wallet.availableBalance), 100);

    const prizeLedger = await apiJson('/api/wallet/transactions?type=BINGO_PRIZE', {}, player1.token);
    assert.equal(prizeLedger.status, 200);
    assert.equal(prizeLedger.data.transactions.length, 1);
    assert.equal(Number(prizeLedger.data.transactions[0].amount), 100);

    // =========================================================================
    // TEST 3: DEPOSITS – VERIFIED CREDIT ONLY, GUARD PENDING/FAILED/MISMATCH & DUPLICATE REFERENCES
    // =========================================================================
    // 3.0 Live POST /api/wallet/deposit-requests with non-existent ref must NOT credit balance
    const liveFailRef = `TB${Date.now().toString().slice(-8)}LIVE`;
    const liveDepAttempt = await apiJson(
      '/api/wallet/deposit-requests',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'TELEBIRR',
          reference: liveFailRef,
          amount: 100,
          currency: 'ETB',
          receivingAccountId: recvAcctId,
        }),
      },
      player2.token
    );
    assert.ok([201, 202].includes(liveDepAttempt.status), `Unexpected deposit attempt status: ${JSON.stringify(liveDepAttempt.data)}`);
    assert.equal(liveDepAttempt.data.credited, false);
    assert.equal(Number((await apiJson('/api/wallet', {}, player2.token)).data.wallet.availableBalance), 0);

    const sqliteConn = new Database(TEST_SQLITE);
    const insertPendingDeposit = (params: {
      playerId: string;
      reference: string;
      amountEtb: number;
      requestId: string;
    }) => {
      const depId = `dep-${crypto.randomUUID()}`;
      const now = Date.now();
      sqliteConn
        .prepare(
          `INSERT INTO telebirr_deposits (
            id, player_id, provider, transaction_reference, declared_amount_minor,
            currency, deposit_status, verification_status, processing_status,
            verify_et_request_id, receiving_account_id, receiving_account_number,
            receiving_account_holder_name, receiving_account_label,
            verify_attempt_count, last_verify_attempt_at, submitted_at, created_at, updated_at
          ) VALUES (?, ?, 'telebirr', ?, ?, 'ETB', 'PENDING', 'pending', 'queued', ?, ?, ?, '10:20 Bingo Settlement', 'Test Telebirr', 1, ?, ?, ?, ?)`
        )
        .run(
          depId,
          params.playerId,
          params.reference,
          Math.round(params.amountEtb * 100),
          params.requestId,
          recvAcctId,
          recvAcctNumber,
          now,
          now,
          now,
          now
        );
      return depId;
    };

    try {
      const refSuccess = `TB${Date.now().toString().slice(-8)}OK`;
      const reqIdSuccess = `ver_req_ok_${Date.now()}`;
      insertPendingDeposit({
        playerId: player1.user.id,
        reference: refSuccess,
        amountEtb: 150,
        requestId: reqIdSuccess,
      });

      // 3A. Pending webhook -> must NOT credit
      const whPending = await sendSignedWebhook({
        requestId: reqIdSuccess,
        bank: 'telebirr',
        processingStatus: 'processing',
        verified: false,
      });
      assert.equal(whPending.status, 200);
      assert.equal(whPending.data.credited, false);
      assert.equal(whPending.data.depositStatus, 'PENDING');
      assert.equal(Number((await apiJson('/api/wallet', {}, player1.token)).data.wallet.availableBalance), 100);

      // 3B. Duplicate pending submission for same ref -> 409 DUPLICATE_REFERENCE
      const depDupWhilePending = await apiJson(
        '/api/wallet/deposit-requests',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: 'TELEBIRR',
            reference: refSuccess,
            amount: 150,
            currency: 'ETB',
            receivingAccountId: recvAcctId,
          }),
        },
        player1.token
      );
      assert.equal(depDupWhilePending.status, 409);
      assert.equal(depDupWhilePending.data.code, 'DUPLICATE_REFERENCE');

      // 3C. Verified webhook with exact ETB amount & active receiver match -> credits 150 ETB (100 -> 250)
      const verifiedWebhookBody = {
        requestId: reqIdSuccess,
        bank: 'telebirr',
        processingStatus: 'completed',
        verified: true,
        transactionStatus: 'Completed',
        amount: 150,
        currency: 'ETB',
        referenceNumber: refSuccess,
        receiverAccount: recvAcctNumber,
        receiverName: '10:20 Bingo Settlement',
        senderAccount: '0911000001',
        senderName: 'Wallet Player p1',
        settlementAccountMatch: {
          matched: true,
          ambiguous: false,
          matchedSettlementAccount: recvAcctNumber,
          receiverAccount: recvAcctNumber,
          reason: 'Exact settlement account match',
        },
      };

      // Send concurrent duplicate webhooks -> MUST credit ONLY ONCE (100 -> 250)
      const [whOk1, whOk2] = await Promise.all([
        sendSignedWebhook(verifiedWebhookBody),
        sendSignedWebhook(verifiedWebhookBody),
      ]);
      assert.equal(whOk1.status, 200);
      assert.equal(whOk2.status, 200);
      assert.equal(whOk1.data.credited, true);
      assert.equal(whOk2.data.credited, true);
      assert.ok([whOk1.data.alreadyApplied, whOk2.data.alreadyApplied].some(Boolean));

      const p1WalletAfterDep = await apiJson('/api/wallet', {}, player1.token);
      assert.equal(Number(p1WalletAfterDep.data.wallet.availableBalance), 250);

      // 3D. Cross-account or same-account reuse of already-credited reference -> 409 DUPLICATE_REFERENCE
      const depDupCrossUser = await apiJson(
        '/api/wallet/deposit-requests',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: 'TELEBIRR',
            reference: refSuccess.toLowerCase(),
            amount: 150,
            currency: 'ETB',
            receivingAccountId: recvAcctId,
          }),
        },
        player2.token
      );
      assert.equal(depDupCrossUser.status, 409);
      assert.equal(depDupCrossUser.data.code, 'DUPLICATE_REFERENCE');

      // 3E. Failed & Mismatched deposits on Player 2 must NOT credit balance (stays 0)
      const refFail = `TB${Date.now().toString().slice(-8)}FL`;
      const reqIdFail = `ver_req_fail_${Date.now()}`;
      insertPendingDeposit({
        playerId: player2.user.id,
        reference: refFail,
        amountEtb: 100,
        requestId: reqIdFail,
      });

      const whFail = await sendSignedWebhook({
        requestId: reqIdFail,
        bank: 'telebirr',
        processingStatus: 'failed',
        transactionStatus: 'not_found',
        verified: false,
        message: 'Transaction not found',
      });
      assert.equal(whFail.status, 200);
      assert.equal(whFail.data.credited, false);
      assert.equal(whFail.data.depositStatus, 'FAILED');

      // Amount mismatch deposit -> AMOUNT_MISMATCH, NOT credited
      const refMismatch = `TB${Date.now().toString().slice(-8)}MM`;
      const reqIdMismatch = `ver_req_mm_${Date.now()}`;
      insertPendingDeposit({
        playerId: player2.user.id,
        reference: refMismatch,
        amountEtb: 200,
        requestId: reqIdMismatch,
      });

      const whMm = await sendSignedWebhook({
        requestId: reqIdMismatch,
        bank: 'telebirr',
        processingStatus: 'completed',
        verified: true,
        transactionStatus: 'Completed',
        amount: 120,
        currency: 'ETB',
        referenceNumber: refMismatch,
        receiverAccount: recvAcctNumber,
        settlementAccountMatch: {
          matched: true,
          ambiguous: false,
          matchedSettlementAccount: recvAcctNumber,
        },
      });
      assert.equal(whMm.status, 200);
      assert.equal(whMm.data.credited, false);
      assert.equal(whMm.data.depositStatus, 'AMOUNT_MISMATCH');

      // Receiver mismatch deposit -> RECEIVER_MISMATCH, NOT credited
      const refRecvMm = `TB${Date.now().toString().slice(-8)}RM`;
      const reqIdRecvMm = `ver_req_rm_${Date.now()}`;
      insertPendingDeposit({
        playerId: player2.user.id,
        reference: refRecvMm,
        amountEtb: 100,
        requestId: reqIdRecvMm,
      });

      const whRm = await sendSignedWebhook({
        requestId: reqIdRecvMm,
        bank: 'telebirr',
        processingStatus: 'completed',
        verified: true,
        transactionStatus: 'Completed',
        amount: 100,
        currency: 'ETB',
        referenceNumber: refRecvMm,
        receiverAccount: '0999999999',
        settlementAccountMatch: {
          matched: false,
          ambiguous: false,
          reason: 'Different receiver account',
        },
      });
      assert.equal(whRm.status, 200);
      assert.equal(whRm.data.credited, false);
      assert.equal(whRm.data.depositStatus, 'RECEIVER_MISMATCH');

      const p2WalletEnd = await apiJson('/api/wallet', {}, player2.token);
      assert.equal(Number(p2WalletEnd.data.wallet.availableBalance), 0);
    } finally {
      sqliteConn.close();
    }

    // =========================================================================
    // TEST 4: WITHDRAWALS – VALIDATE BALANCE, RESERVE/HOLD, REJECT RELEASE, FINAL PAID DEDUCTION & CONCURRENCY
    // =========================================================================
    // Player 1 currently has 250 ETB available, 0 reserved
    // 4A. Insufficient withdrawal (300 > 250) -> rejected, no hold/deduction
    const wdTooBig = await apiJson(
      '/api/wallet/withdraw',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `wd-big-${Date.now()}` },
        body: JSON.stringify({
          provider: 'TELEBIRR',
          destinationAccount: '0911223344',
          accountHolderName: 'Wallet Player One',
          amount: 300,
        }),
      },
      player1.token
    );
    assert.equal(wdTooBig.status, 400);
    assert.equal(wdTooBig.data.code, 'INSUFFICIENT_BALANCE');

    // 4B. Create 80 ETB withdrawal -> available 170, reserved 80; then admin REJECTS -> released back to 250 available, 0 reserved
    const wdRejectIdem = `wd-reject-${Date.now()}`;
    const wdCreate1 = await apiJson(
      '/api/wallet/withdraw',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': wdRejectIdem },
        body: JSON.stringify({
          provider: 'TELEBIRR',
          destinationAccount: '0911223344',
          accountHolderName: 'Wallet Player One',
          amount: 80,
        }),
      },
      player1.token
    );
    assert.equal(wdCreate1.status, 201);
    assert.equal(Number(wdCreate1.data.wallet.availableBalance), 170);
    assert.equal(Number(wdCreate1.data.wallet.reservedBalance), 80);
    const wd1Id = wdCreate1.data.withdrawal.id as string;

    const wdRejectRes = await apiJson(
      `/api/admin/wallet/withdrawals/${encodeURIComponent(wd1Id)}/reject`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Invalid payout destination test' }),
      },
      adminToken
    );
    assert.equal(wdRejectRes.status, 200);
    assert.equal(wdRejectRes.data.withdrawal.status, 'REJECTED');
    assert.equal(Number(wdRejectRes.data.availableBalance), 250);
    assert.equal(Number(wdRejectRes.data.reservedBalance), 0);

    // 4C. Concurrent withdrawal race: balance is 250 ETB, launch two concurrent 150 ETB withdrawals
    // Only ONE can succeed (250 -> 100 avail, 150 reserved); the other MUST fail with INSUFFICIENT_BALANCE!
    const [wdRaceA, wdRaceB] = await Promise.all([
      apiJson(
        '/api/wallet/withdraw',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `wd-race-a-${Date.now()}` },
          body: JSON.stringify({
            provider: 'TELEBIRR',
            destinationAccount: '0911223344',
            accountHolderName: 'Wallet Player One',
            amount: 150,
          }),
        },
        player1.token
      ),
      apiJson(
        '/api/wallet/withdraw',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `wd-race-b-${Date.now()}` },
          body: JSON.stringify({
            provider: 'TELEBIRR',
            destinationAccount: '0911223344',
            accountHolderName: 'Wallet Player One',
            amount: 150,
          }),
        },
        player1.token
      ),
    ]);
    assert.deepEqual(
      [wdRaceA.status, wdRaceB.status].sort(),
      [201, 400],
      `Expected one 201 and one 400 on concurrent withdrawals, got ${JSON.stringify({ wdRaceA, wdRaceB })}`
    );
    const winningWd = wdRaceA.status === 201 ? wdRaceA.data.withdrawal : wdRaceB.data.withdrawal;
    const winningWdId = winningWd.id as string;

    const p1WalletMidWd = await apiJson('/api/wallet', {}, player1.token);
    assert.equal(Number(p1WalletMidWd.data.wallet.availableBalance), 100);
    assert.equal(Number(p1WalletMidWd.data.wallet.reservedBalance), 150);

    // Approve -> Complete (PAID) withdrawal -> permanently settles reserved funds, balance ends at 100 avail, 0 reserved
    const wdApprove = await apiJson(
      `/api/admin/wallet/withdrawals/${encodeURIComponent(winningWdId)}/approve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: 'Approved for payout' }),
      },
      adminToken
    );
    assert.equal(wdApprove.status, 200);

    const payoutRef = `PAYOUT-${Date.now()}`;
    const [wdCompA, wdCompB] = await Promise.all([
      apiJson(
        `/api/admin/wallet/withdrawals/${encodeURIComponent(winningWdId)}/complete`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ outgoingPaymentRef: payoutRef }),
        },
        adminToken
      ),
      apiJson(
        `/api/admin/wallet/withdrawals/${encodeURIComponent(winningWdId)}/complete`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ outgoingPaymentRef: payoutRef }),
        },
        adminToken
      ),
    ]);
    assert.deepEqual(
      [wdCompA.status, wdCompB.status].sort(),
      [200, 409],
      `Expected one 200 and one 409 on concurrent complete, got ${JSON.stringify({ wdCompA, wdCompB })}`
    );

    const p1WalletFinal = await apiJson('/api/wallet', {}, player1.token);
    assert.equal(Number(p1WalletFinal.data.wallet.availableBalance), 100);
    assert.equal(Number(p1WalletFinal.data.wallet.reservedBalance), 0);

    // =========================================================================
    // TEST 5: COMPLETE LEDGER HISTORY & FINANCIAL RECONCILIATION
    // =========================================================================
    const allLedger = await apiJson('/api/wallet/transactions', {}, player1.token);
    assert.equal(allLedger.status, 200);
    const txTypes = new Set(allLedger.data.transactions.map((t: any) => t.type));
    assert.ok(txTypes.has('ENTRY_FEE'), 'Missing ENTRY_FEE transaction in history');
    assert.ok(txTypes.has('BINGO_PRIZE'), 'Missing BINGO_PRIZE transaction in history');
    assert.ok(txTypes.has('DEPOSIT'), 'Missing DEPOSIT transaction in history');
    assert.ok(txTypes.has('WITHDRAWAL'), 'Missing WITHDRAWAL transaction in history');
    assert.ok(txTypes.has('WITHDRAWAL_RELEASE'), 'Missing WITHDRAWAL_RELEASE transaction in history');

    for (const tx of allLedger.data.transactions) {
      assert.ok(tx.type && typeof tx.amount === 'number' && tx.status && tx.createdAt);
    }

    const reconRes = await apiJson('/api/admin/wallet/reconciliation', {}, adminToken);
    assert.equal(reconRes.status, 200, `Reconciliation check failed: ${JSON.stringify(reconRes.data)}`);
    assert.equal(
      reconRes.data.report.overallStatus,
      'CLEAN',
      `Expected CLEAN reconciliation report, got: ${JSON.stringify(reconRes.data.report)}`
    );
    assert.equal(reconRes.data.report.totalDiscrepancies, 0);

    console.log(
      JSON.stringify(
        {
          status: 'PASSED',
          checks: [
            'card_registration.deducts_entry_fee_and_rejects_insufficient_or_duplicate',
            'card_registration.concurrent_race_prevents_double_deduction_and_negative_balance',
            'winner_credit.only_on_final_admin_confirm_never_on_claim_or_approve_or_repeat',
            'deposit.verify_et_webhook_verified_only_guards_pending_failed_mismatch_and_duplicates',
            'withdrawal.validates_reserves_releases_on_reject_and_deducts_once_on_paid',
            'ledger_and_financial_reconciliation_clean',
          ],
          finalPlayer1AvailableBalance: p1WalletFinal.data.wallet.availableBalance,
          reconciliationStatus: reconRes.data.report.overallStatus,
        },
        null,
        2
      )
    );
  } catch (err) {
    console.error('Wallet rules test failure:', err);
    console.error('Server logs:\n', serverLogs);
    process.exitCode = 1;
  } finally {
    serverProc.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 400));
    cleanupTempFiles();
  }
}

void run();
