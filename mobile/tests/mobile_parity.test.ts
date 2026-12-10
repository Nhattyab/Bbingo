import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');

const TEST_PORT = 3100;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEST_SQLITE = '/tmp/mobile_parity_test.sqlite';
const TEST_LEGACY = '/tmp/mobile_parity_test.json';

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
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Isolated mobile parity test server did not become ready in time.');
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

    // 1. Register new mobile player + test /api/auth/me + change-password + session revocation
    const uniqueSuffix = Date.now().toString().slice(-6);
    const mobileUsername = `mobplayer_${uniqueSuffix}`;
    const reg = await apiJson('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: mobileUsername,
        email: `${mobileUsername}@bingo.app`,
        displayName: `Mobile Player ${uniqueSuffix}`,
        password: 'password123',
      }),
    });
    assert.equal(reg.status, 201, `Expected 201 on register, got ${reg.status}: ${JSON.stringify(reg.data)}`);
    assert.ok(reg.data.token);
    const token1 = reg.data.token as string;
    const playerId = reg.data.user.id as string;

    const meRes = await apiJson('/api/auth/me', {}, token1);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.data.id, playerId);

    const chgRes = await apiJson(
      '/api/auth/change-password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: 'password123',
          newPassword: 'password456',
        }),
      },
      token1
    );
    assert.equal(chgRes.status, 200);
    assert.ok(chgRes.data.token);
    const token2 = chgRes.data.token as string;

    // Verify previous session token was revoked
    const staleMe = await apiJson('/api/auth/me', {}, token1);
    assert.equal(staleMe.status, 401);

    // 2. Push notification token validation & registration
    const badPush = await apiJson(
      '/api/notifications/push-token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expoPushToken: 'invalid-token', platform: 'android' }),
      },
      token2
    );
    assert.equal(badPush.status, 400);

    const testPushToken = `ExponentPushToken[test_mobile_${uniqueSuffix}]`;
    const regPush = await apiJson(
      '/api/notifications/push-token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expoPushToken: testPushToken,
          platform: 'android',
          deviceName: 'Pixel 8',
          appVersion: '1.0.0',
        }),
      },
      token2
    );
    assert.equal(regPush.status, 201);
    assert.equal(regPush.data.token.expoPushToken, testPushToken);

    const delPush = await apiJson(
      '/api/notifications/push-token',
      {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expoPushToken: testPushToken }),
      },
      token2
    );
    assert.equal(delPush.status, 200);
    assert.equal(delPush.data.removed, 1);

    // 3. Shared Web + Mobile Gameplay & SSE synchronization
    const hostLogin = await apiJson('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin_bob', password: 'admin123' }),
    });
    assert.equal(hostLogin.status, 200);
    const adminToken = hostLogin.data.token as string;

    // Setup free-entry 200 ETB prize round with horizontal_line rule
    const setupRes = await apiJson(
      '/api/game/setup',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Mobile Parity Championship',
          gameCode: `MOB-${uniqueSuffix}`,
          activeWinningRule: 'horizontal_line',
          entryPrice: 0,
          totalPrizePool: 200,
          individualPrize: 200,
        }),
      },
      adminToken
    );
    assert.equal(setupRes.status, 200, `Expected 200 on setup, got ${setupRes.status}: ${JSON.stringify(setupRes.data)}`);

    const openRes = await apiJson('/api/game/registration/open', { method: 'POST' }, adminToken);
    assert.equal(openRes.status, 200);

    // Connect SSE stream with signed SSE ticket as mobile client
    const ticketRes = await apiJson('/api/auth/sse-ticket', {}, token2);
    assert.equal(ticketRes.status, 200);
    assert.ok(ticketRes.data.ticket);

    const sseController = new AbortController();
    const sseRes = await fetch(
      `${BASE_URL}/api/game/events?ticket=${encodeURIComponent(ticketRes.data.ticket)}`,
      { signal: sseController.signal }
    );
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body!.getReader();
    let sseReceivedText = '';
    const readChunkPromise = (async () => {
      for (let i = 0; i < 6; i++) {
        const { value, done } = await reader.read();
        if (done) break;
        sseReceivedText += Buffer.from(value).toString('utf8');
        if (sseReceivedText.includes('event: INIT')) break;
      }
    })();
    await readChunkPromise;
    assert.ok(sseReceivedText.includes('event: INIT'));

    // Generate & register card on mobile
    const genRes = await apiJson(
      '/api/game/cards/generate',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ count: 1 }),
      },
      token2
    );
    assert.equal(genRes.status, 200);
    const mobileCard = genRes.data.cards[0];
    assert.ok(mobileCard?.id);

    const regCardRes = await apiJson(
      '/api/game/cards/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardId: mobileCard.id }),
      },
      token2
    );
    assert.equal(regCardRes.status, 200);

    // Close registration & force start immediately into running state?
    // /api/game/start enters 15s countdown, so let's close registration + wait/call or use existing player balance test
    const closeRes = await apiJson('/api/game/registration/close', { method: 'POST' }, adminToken);
    assert.equal(closeRes.status, 200);

    // Batch mark simulation on row 0
    const batchRes = await apiJson(
      '/api/game/cards/mark-batch',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          updates: [0, 1, 2, 3, 4].map((col) => ({
            cardId: mobileCard.id,
            row: 0,
            col,
            marked: true,
          })),
        }),
      },
      token2
    );
    assert.equal(batchRes.status, 200);
    assert.equal(batchRes.data.appliedCount, 5);

    sseController.abort();

    // 4. Shared Account Wallet, SMS Extract, Withdrawal Idempotency & Cancellation
    // Login as seeded lucky_player (shared web & mobile account with 100 ETB initial balance)
    const seededLogin = await apiJson('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'lucky_player', password: 'player123' }),
    });
    assert.equal(seededLogin.status, 200);
    const luckyToken = seededLogin.data.token as string;

    const walletRes = await apiJson('/api/wallet', {}, luckyToken);
    assert.equal(walletRes.status, 200);
    const startAvail = Number(walletRes.data.wallet.availableBalance);
    assert.ok(startAvail >= 50, `Expected seeded player balance >= 50 ETB, got ${startAvail}`);

    const smsRes = await apiJson(
      '/api/wallet/deposit/extract-sms',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawSmsText: 'You have transferred ETB 250.00 via Telebirr Ref BL99XY1234.',
        }),
      },
      luckyToken
    );
    assert.equal(smsRes.status, 200);
    assert.equal(smsRes.data.extracted.providerDetected, 'TELEBIRR');
    assert.equal(smsRes.data.extracted.amount, 250);
    assert.ok(
      Array.isArray(smsRes.data.extracted.candidateReferences) &&
        smsRes.data.extracted.candidateReferences.includes('BL99XY1234')
    );

    const depCfgRes = await apiJson('/api/wallet/deposit-config', {}, luckyToken);
    assert.equal(depCfgRes.status, 200);

    const wdCfgRes = await apiJson('/api/wallet/withdrawal-config', {}, luckyToken);
    assert.equal(wdCfgRes.status, 200);
    const minWd = Number(wdCfgRes.data.limits.minWithdrawalETB || 10);
    const wdTestAmount = Math.min(startAvail, Math.max(minWd, 20));

    const wdIdemp = `test-mob-wd-${uniqueSuffix}`;
    const wdRes1 = await apiJson(
      '/api/wallet/withdraw',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': wdIdemp,
        },
        body: JSON.stringify({
          provider: 'TELEBIRR',
          destinationAccount: '0911223344',
          accountHolderName: 'Lucky Player',
          amount: wdTestAmount,
        }),
      },
      luckyToken
    );
    assert.equal(wdRes1.status, 201);
    const withdrawalId = wdRes1.data.withdrawal.id as string;
    assert.equal(Number(wdRes1.data.wallet.availableBalance), Number((startAvail - wdTestAmount).toFixed(2)));
    assert.equal(Number(wdRes1.data.wallet.reservedBalance), wdTestAmount);

    // Replay same Idempotency-Key -> must NOT double-reserve
    const wdRes2 = await apiJson(
      '/api/wallet/withdraw',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': wdIdemp,
        },
        body: JSON.stringify({
          provider: 'TELEBIRR',
          destinationAccount: '0911223344',
          accountHolderName: 'Lucky Player',
          amount: wdTestAmount,
        }),
      },
      luckyToken
    );
    assert.equal(wdRes2.status, 200);
    assert.equal(wdRes2.data.alreadyApplied, true);
    assert.equal(Number(wdRes2.data.wallet.availableBalance), Number((startAvail - wdTestAmount).toFixed(2)));

    // Cancel pending withdrawal -> funds released back to available balance
    const cancelRes = await apiJson(
      `/api/wallet/withdrawals/${encodeURIComponent(withdrawalId)}/cancel`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Mobile parity test cancel' }),
      },
      luckyToken
    );
    assert.equal(cancelRes.status, 200);
    assert.equal(Number(cancelRes.data.wallet.availableBalance), startAvail);
    assert.equal(Number(cancelRes.data.wallet.reservedBalance), 0);

    // Notifications & Game history endpoints
    const ntfRes = await apiJson('/api/notifications?limit=20', {}, luckyToken);
    assert.equal(ntfRes.status, 200);
    assert.ok(Array.isArray(ntfRes.data.notifications));

    const readAllRes = await apiJson('/api/notifications/read-all', { method: 'POST' }, luckyToken);
    assert.equal(readAllRes.status, 200);

    const histRes = await apiJson('/api/game/history', {}, luckyToken);
    assert.equal(histRes.status, 200);
    assert.ok(Array.isArray(histRes.data));

    // Logout revokes token cleanly
    const logoutRes = await apiJson('/api/auth/logout', { method: 'POST' }, token2);
    assert.equal(logoutRes.status, 200);
    const postLogoutMe = await apiJson('/api/auth/me', {}, token2);
    assert.equal(postLogoutMe.status, 401);

    console.log(
      JSON.stringify(
        {
          status: 'PASSED',
          checks: [
            'auth.register_login_me_change_password_logout_revocation',
            'notifications.push_token_register_reject_invalid_delete',
            'realtime.sse_ticket_and_init_stream',
            'gameplay.card_generate_register_mark_batch',
            'wallet.sms_extract_withdraw_idempotency_cancel_restore',
            'notifications_and_history_endpoints',
          ],
        },
        null,
        2
      )
    );
  } catch (err) {
    console.error('Mobile parity test failure:', err);
    console.error('Server logs:\n', serverLogs);
    process.exitCode = 1;
  } finally {
    serverProc.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 400));
    cleanupTempFiles();
  }
}

void run();
