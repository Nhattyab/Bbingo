import dotenv from 'dotenv';
dotenv.config({ override: true });
import express from 'express';
import type { Request, Response } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import zlib from 'node:zlib';
import crypto from 'crypto';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'url';
import {
  initDatabase,
  db as sqliteDb,
  minorToEtb,
  roundMoney,
  hashPassword,
  hashPasswordAsync,
  verifyPassword,
  verifyPasswordAsync,
  createDatabaseBackup,
  verifyDatabaseIntegrity,
  listDatabaseBackups,
  getDatabaseMetadata,
  resolveDatabasePath,
} from './src/server/db/sqlite.ts';
import {
  authenticateRequest,
  clearSessionCookie,
  extractBearerToken,
  extractCookieToken,
  isCookieMutationCsrfValid,
  requireHostOrAdminAuth,
  setSessionCookie,
} from './src/server/auth/middleware.ts';
import {
  getUserByIdentifier,
  getUserById,
  issueAuthToken,
  revokeSessionByJti,
  revokeAllUserSessions,
  recordFailedLoginAttempt,
  resetFailedLoginAttempts,
  updateUserPasswordAndRevokeSessions,
  updateUserPasswordAndRevokeSessionsAsync,
  createPasswordResetToken,
  consumePasswordResetToken,
  issueSseTicket,
  verifySseTicket,
  getActiveSessionCount,
  cleanupExpiredSessions,
} from './src/server/auth/authService.ts';
import {
  adminWalletService,
  AdminWalletError,
  validateWithdrawalDestination,
} from './src/server/wallet/adminWalletService.ts';
import { recordPaymentAuditEvent } from './src/server/wallet/paymentAuditService.ts';
import {
  listAdminNotifications,
  listPlayerNotifications,
  markAdminNotificationRead,
  markAllAdminNotificationsRead,
  markAllPlayerNotificationsRead,
  markPlayerNotificationRead,
  safeEmitFinancialNotification,
  setNotificationBroadcaster,
} from './src/server/wallet/notificationService.ts';
import {
  decrementActiveRequests,
  getMetricsSnapshot,
  incrementActiveRequests,
  measureDbOp,
  recordDiskCoalesce,
  recordDiskFlush,
  recordHttpRequest,
  recordSseBroadcast,
  recordSseConnect,
  recordSseDrop,
} from './src/server/monitoring/metrics.ts';
import {
  dispatchPushNotificationBroadcast,
  dispatchPushNotificationToUser,
  isValidExpoPushToken,
  registerMobilePushToken,
  unregisterMobilePushToken,
} from './src/server/notifications/pushService.ts';
import type { DepositProvider, FinancialNotification, FinancialReportPeriod } from './src/types/wallet.ts';
export type BingoColumn = 'B' | 'I' | 'N' | 'G' | 'O';

export interface BingoBall {
  letter: BingoColumn;
  number: number;
  color: string;
  calledAt: number;
  sequence: number;
}

export type WinningPattern =
  | 'not_set'
  | 'horizontal_line'
  | 'vertical_line'
  | 'diagonal_line'
  | 'four_corners'
  | 'blackout';

export type GameStatus =
  | 'next_game'
  | 'setup'
  | 'registration_open'
  | 'registration_closed'
  | 'starting_countdown'
  | 'running'
  | 'paused'
  | 'stopped'
  | 'claim_review'
  | 'game_completed'
  | 'cancelled'
  | 'ready_to_start'
  | 'pre_game_countdown'
  | 'in_progress'
  | 'checking_winners'
  | 'winner_confirmed'
  | 'completed';

export interface BingoCard {
  id: string;
  gameId: string;
  gameCode?: string;
  userId: string;
  matrix: (number | 'FREE')[][];
  marked: boolean[][];
  isRegistered: boolean;
  registeredAt?: number;
  isBlocked: boolean;
  blockReason?: string;
  createdAt: number;
  cardDateString: string;
  isArchived?: boolean;
}

export interface CardRegistration {
  id: string;
  gameId: string;
  gameCode: string;
  cardId: string;
  userId: string;
  registeredAt: number;
}

export interface BlockedCard {
  cardId: string;
  gameId: string;
  userId?: string;
  reason: string;
  status: 'blocked' | 'under_review';
  blockedAt: number;
  blockedBy: string;
}

export interface Winner {
  id: string;
  gameId: string;
  claimId: string;
  cardId: string;
  userId: string;
  displayName: string;
  winningPattern: string;
  prizeCategory: string;
  prizeAmount: number;
  confirmedAt: number;
  cardMatrix?: (number | 'FREE')[][];
  calledNumbersAtWin?: number[];
  winningCoordinates?: [number, number][];
}

export interface BingoClaim {
  id: string;
  gameId: string;
  gameCode?: string;
  cardId: string;
  userId: string;
  userName: string;
  pattern: WinningPattern;
  status: 'pending' | 'approved' | 'confirmed' | 'rejected' | 'submitted' | 'under_verification';
  prizeCategory: string;
  prizeAmount: number;
  submittedAt: number;
  verifiedAt?: number;
  approvedAt?: number;
  approvedBy?: string;
  rejectionReason?: string;
  cardMatrix?: (number | 'FREE')[][];
  cardMarked?: boolean[][];
  calledNumbersAtClaim?: number[];
  autoVerification?: {
    valid: boolean;
    reason: string;
    diagnostics?: string;
    winningPatternName?: string;
    winningCoordinates?: [number, number][];
  };
}

export interface PrizeTier {
  category: string;
  amount: number;
  pattern: WinningPattern;
}

export interface GameSession {
  id: string;
  gameCode: string;
  title: string;
  gameType: string;
  status: GameStatus;
  activeWinningRule: WinningPattern;
  isRuleLocked: boolean;
  registrationOpen: boolean;
  startTime: string;
  entryPrice: number;
  individualPrize: number;
  totalPrizePool: number;
  prizes: PrizeTier[];
  registeredPlayersCount: number;
  hostName: string;
  hostId: string;
  announcements: string[];
  calledNumbers: BingoBall[];
  currentNumber: BingoBall | null;
  blockedCards: BlockedCard[];
  winners: Winner[];
  autoCallActive: boolean;
  autoCallIntervalSeconds: number;
  maxCardsPerPlayer: number;
  countdownDeadline?: number;
  numberCallingStartTimestamp?: number;
  claimWindowDeadline?: number;
  claimWindowActive?: boolean;
  completionDeadline?: number;
  isServiceSuspended?: boolean;
}

export interface User {
  id: string;
  username: string;
  displayName: string;
  email: string;
  role: 'player' | 'host' | 'admin';
  balance: number;
  stats: {
    gamesPlayed: number;
    bingosWon: number;
    cardsPlayed: number;
  };
}

export interface AuditLogEntry {
  id: string;
  timestamp: number;
  actorId: string;
  actorName: string;
  actorRole: 'admin' | 'host' | 'system' | 'player';
  action: string;
  entityType: 'game' | 'card' | 'claim' | 'winner' | 'player' | 'settings';
  entityId?: string;
  details: string;
  severity?: 'info' | 'warning' | 'critical';
}

export interface HistoricalGame {
  id: string;
  gameCode: string;
  title: string;
  completedAt: number;
  durationMinutes: number;
  winningRule: WinningPattern;
  ballsCalledCount: number;
  registeredPlayersCount: number;
  totalCardsCount: number;
  individualPrize?: number;
  prizePool: number;
  status: 'completed' | 'cancelled';
  winners: Winner[];
  ballSequence: BingoBall[];
  blockedCards?: BlockedCard[];
  winningBall?: BingoBall | null;
  participantCards?: BingoCard[];
}

export interface SystemSettings {
  defaultAutoCallInterval: number;
  maxCardsPerPlayer: number;
  claimWindowDurationSeconds: number;
  countdownDurationSeconds: number;
  autoCallInitialDelaySeconds: number;
  defaultPrizeAmount: number;
  defaultEntryPrice: number;
  requireManualClaimVerification: boolean;
  autoBlockFalseClaims: boolean;
  announcementsEnabled: boolean;
  maintenanceMode: boolean;
}

export const COLUMN_RANGES: Record<BingoColumn, { min: number; max: number }> = {
  B: { min: 1, max: 15 },
  I: { min: 16, max: 30 },
  N: { min: 31, max: 45 },
  G: { min: 46, max: 60 },
  O: { min: 61, max: 75 },
};

export const COLUMN_COLORS: Record<BingoColumn, { bg: string; text: string; border: string; hex: string }> = {
  B: { bg: 'bg-blue-600', text: 'text-blue-600', border: 'border-blue-600', hex: '#2563eb' },
  I: { bg: 'bg-rose-600', text: 'text-rose-600', border: 'border-rose-600', hex: '#e11d48' },
  N: { bg: 'bg-emerald-600', text: 'text-emerald-600', border: 'border-emerald-600', hex: '#059669' },
  G: { bg: 'bg-purple-600', text: 'text-purple-600', border: 'border-purple-600', hex: '#9333ea' },
  O: { bg: 'bg-amber-500', text: 'text-amber-500', border: 'border-amber-500', hex: '#d97706' },
};

export const WINNING_RULE_LABELS: Record<WinningPattern, string> = {
  not_set: 'Not Set',
  horizontal_line: 'Horizontal Line (Any complete row)',
  vertical_line: 'Vertical Line (Any complete column)',
  diagonal_line: 'Diagonal Line (Corner to corner)',
  four_corners: 'Four Corners (All 4 outer corners)',
  blackout: 'Full Card / Blackout (All 25 squares)',
};

export function getLetterForNumber(num: number): BingoColumn {
  if (num >= 1 && num <= 15) return 'B';
  if (num >= 16 && num <= 30) return 'I';
  if (num >= 31 && num <= 45) return 'N';
  if (num >= 46 && num <= 60) return 'G';
  if (num >= 61 && num <= 75) return 'O';
  throw new Error(`Invalid bingo number: ${num}. Must be 1-75.`);
}

export function createBall(num: number, sequence: number = 1): BingoBall {
  const letter = getLetterForNumber(num);
  return {
    letter,
    number: num,
    color: COLUMN_COLORS[letter].hex,
    calledAt: Date.now(),
    sequence,
  };
}

function getRandomInts(min: number, max: number, count: number): number[] {
  const pool: number[] = [];
  for (let i = min; i <= max; i++) pool.push(i);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

export function generateGameCode(): string {
  const chars = '0123456789abcdefghijklmnopqrstuvwxyz';
  let rand = '';
  for (let i = 0; i < 5; i++) {
    rand += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `bg00${rand}`;
}

export function getDisplayCardNumber(cardId?: string): string {
  if (!cardId) return '';
  const digits = cardId.replace(/[^0-9]/g, '');
  return digits || cardId;
}

export function generateBingoCard(
  gameId: string,
  userId: string,
  cardIndex: number,
  isRegistered: boolean = false
): BingoCard {
  // Purely numeric card ID (no 'CARD' prefix)
  const cardId = Math.floor(100000 + Math.random() * 900000).toString();

  const colB = getRandomInts(1, 15, 5);
  const colI = getRandomInts(16, 30, 5);
  const colN = getRandomInts(31, 45, 5);
  const colG = getRandomInts(46, 60, 5);
  const colO = getRandomInts(61, 75, 5);

  const matrix: (number | 'FREE')[][] = [];
  const marked: boolean[][] = [];

  for (let r = 0; r < 5; r++) {
    const rowNumbers: (number | 'FREE')[] = [
      colB[r],
      colI[r],
      r === 2 ? 'FREE' : colN[r],
      colG[r],
      colO[r],
    ];
    matrix.push(rowNumbers);
    marked.push([false, false, r === 2, false, false]);
  }

  const now = new Date();
  const cardDateString = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;

  return {
    id: cardId,
    gameId,
    userId,
    matrix,
    marked,
    isRegistered,
    registeredAt: isRegistered ? Date.now() : undefined,
    isBlocked: false,
    createdAt: Date.now(),
    cardDateString,
    isArchived: false,
  };
}

export interface PatternCheckResult {
  isWon: boolean;
  patternName: string;
  winningCoordinates: [number, number][];
}

export function checkWinningPattern(
  marked: boolean[][],
  pattern: WinningPattern
): PatternCheckResult {
  const isMarked = (r: number, c: number) => (r === 2 && c === 2) || !!marked[r]?.[c];

  const horizontalWins: [number, number][][] = [];
  for (let r = 0; r < 5; r++) {
    let rowWon = true;
    const coords: [number, number][] = [];
    for (let c = 0; c < 5; c++) {
      if (!isMarked(r, c)) {
        rowWon = false;
        break;
      }
      coords.push([r, c]);
    }
    if (rowWon) horizontalWins.push(coords);
  }

  const verticalWins: [number, number][][] = [];
  for (let c = 0; c < 5; c++) {
    let colWon = true;
    const coords: [number, number][] = [];
    for (let r = 0; r < 5; r++) {
      if (!isMarked(r, c)) {
        colWon = false;
        break;
      }
      coords.push([r, c]);
    }
    if (colWon) verticalWins.push(coords);
  }

  const diag1Coords: [number, number][] = [];
  let diag1Won = true;
  for (let i = 0; i < 5; i++) {
    if (!isMarked(i, i)) {
      diag1Won = false;
      break;
    }
    diag1Coords.push([i, i]);
  }

  const diag2Coords: [number, number][] = [];
  let diag2Won = true;
  for (let i = 0; i < 5; i++) {
    if (!isMarked(i, 4 - i)) {
      diag2Won = false;
      break;
    }
    diag2Coords.push([i, 4 - i]);
  }

  const fourCornersCoords: [number, number][] = [
    [0, 0],
    [0, 4],
    [4, 0],
    [4, 4],
  ];
  const fourCornersWon = fourCornersCoords.every(([r, c]) => isMarked(r, c));

  const blackoutCoords: [number, number][] = [];
  let blackoutWon = true;
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      if (!isMarked(r, c)) {
        blackoutWon = false;
      }
      blackoutCoords.push([r, c]);
    }
  }

  switch (pattern) {
    case 'horizontal_line':
      return {
        isWon: horizontalWins.length > 0,
        patternName: 'Horizontal Line',
        winningCoordinates: horizontalWins[0] || [],
      };
    case 'vertical_line':
      return {
        isWon: verticalWins.length > 0,
        patternName: 'Vertical Line',
        winningCoordinates: verticalWins[0] || [],
      };
    case 'diagonal_line':
      return {
        isWon: diag1Won || diag2Won,
        patternName: 'Diagonal Line',
        winningCoordinates: diag1Won ? diag1Coords : diag2Coords,
      };
    case 'four_corners':
      return {
        isWon: fourCornersWon,
        patternName: 'Four Corners',
        winningCoordinates: fourCornersWon ? fourCornersCoords : [],
      };
    case 'blackout':
      return {
        isWon: blackoutWon,
        patternName: 'Full Card / Blackout',
        winningCoordinates: blackoutWon ? blackoutCoords : [],
      };
    default:
      return { isWon: false, patternName: 'Unknown Pattern', winningCoordinates: [] };
  }
}

export function verifyClaimAuthoritative(
  card: BingoCard,
  officialCalledNumbers: number[],
  requiredPattern: WinningPattern,
  autoCompleteEnabled: boolean = false,
  clientMarked?: boolean[][]
): {
  valid: boolean;
  reason: string;
  diagnostics?: string;
  winningPatternName?: string;
  winningCoordinates?: [number, number][];
} {
  if (card.isBlocked) {
    return { valid: false, reason: 'Card is blocked.', diagnostics: 'Card was already flagged as blocked.' };
  }

  if (!card.isRegistered) {
    return { valid: false, reason: 'Card is blocked.', diagnostics: 'Card is not registered for the active game session.' };
  }

  const calledSet = new Set(officialCalledNumbers);

  const verifiedMarked: boolean[][] = [];
  const uncalledMarkedDetails: string[] = [];

  for (let r = 0; r < 5; r++) {
    const rowMarked: boolean[] = [];
    for (let c = 0; c < 5; c++) {
      const val = card.matrix[r][c];
      const isCenter = (r === 2 && c === 2) || val === 'FREE';
      if (isCenter) {
        rowMarked.push(true);
      } else {
        const isCalled = typeof val === 'number' && calledSet.has(val);
        const isPlayerMarked = Boolean(card.marked?.[r]?.[c] || clientMarked?.[r]?.[c]);
        const cellCovered = isCalled && isPlayerMarked;
        rowMarked.push(cellCovered);

        if (isPlayerMarked && !isCalled) {
          uncalledMarkedDetails.push(`Cell [${r},${c}] (#${val}) marked but NOT called`);
        }
      }
    }
    verifiedMarked.push(rowMarked);
  }

  const patternResult = checkWinningPattern(verifiedMarked, requiredPattern);
  if (!patternResult.isWon) {
    const diagnosticMsg = `Pattern '${requiredPattern}' not satisfied. Officially called count: ${officialCalledNumbers.length}. ${
      uncalledMarkedDetails.length > 0 ? `Uncalled marks: ${uncalledMarkedDetails.join(', ')}. ` : ''
    }Required coordinates for pattern incomplete.`;

    return {
      valid: false,
      reason: 'Pattern requirements not satisfied with official called numbers.',
      diagnostics: diagnosticMsg,
    };
  }

  return {
    valid: true,
    reason: 'Valid Bingo claim confirmed.',
    winningPatternName: patternResult.patternName,
    winningCoordinates: patternResult.winningCoordinates,
  };
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;
const args = process.argv.slice(2);
const portIndex = args.indexOf('--port');
const cliPort = portIndex !== -1 && args[portIndex + 1] ? parseInt(args[portIndex + 1], 10) : null;
const hostIndex = args.indexOf('--host');
const HOST = hostIndex !== -1 && args[hostIndex + 1] ? args[hostIndex + 1] : '0.0.0.0';

const isProd = process.env.NODE_ENV === 'production';
const PORT = cliPort || (!isProd ? 3000 : (process.env.PORT ? parseInt(process.env.PORT, 10) : 3000));

app.set('trust proxy', 1);
app.disable('x-powered-by');

function isOriginAllowed(originHeader: string, req: Request): boolean {
  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(originHeader);
  } catch {
    return false;
  }

  const allowedSet = new Set<string>();
  const envOrigins = [
    process.env.APP_URL,
    ...(process.env.CORS_ALLOWED_ORIGINS || '').split(','),
  ]
    .map((s) => (s || '').trim())
    .filter(Boolean);

  for (const candidate of envOrigins) {
    try {
      allowedSet.add(new URL(candidate).origin);
    } catch {
      // Ignore malformed env origin
    }
  }

  const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (reqHost) {
    allowedSet.add(`https://${reqHost}`);
    allowedSet.add(`http://${reqHost}`);
  }

  if (allowedSet.has(parsedOrigin.origin)) {
    return true;
  }

  if (
    !isProd &&
    (parsedOrigin.hostname === 'localhost' || parsedOrigin.hostname === '127.0.0.1')
  ) {
    return true;
  }

  return false;
}

// Security headers & origin-validated CORS (never sets X-Frame-Options because app runs inside AI Studio iFrame)
app.use((req: Request, res: Response, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  if (req.path.startsWith('/api/') && req.path !== '/api/game/stream' && req.path !== '/api/game/events') {
    res.setHeader('Cache-Control', 'no-store');
  }

  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (origin) {
    if (isOriginAllowed(origin, req)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Idempotency-Key, X-Requested-With');
      res.setHeader('Access-Control-Max-Age', '86400');
      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }
    } else if (req.path.startsWith('/api/')) {
      return res.status(403).json({ error: 'Cross-origin request blocked by CORS policy.' });
    }
  } else if (req.method === 'OPTIONS' && req.path.startsWith('/api/')) {
    return res.status(204).end();
  }

  // Enforce CSRF protection uniformly for cookie-authenticated state-changing /api/ requests
  if (
    req.path.startsWith('/api/') &&
    req.method !== 'GET' &&
    req.method !== 'HEAD' &&
    req.method !== 'OPTIONS' &&
    req.path !== '/api/auth/login' &&
    req.path !== '/api/auth/register' &&
    !req.path.startsWith('/api/auth/password-reset/') &&
    !extractBearerToken(req) &&
    extractCookieToken(req) &&
    !isCookieMutationCsrfValid(req)
  ) {
    return res.status(403).json({ error: 'Cross-site request verification failed.' });
  }

  return next();
});

// Lightweight performance timing middleware for all API endpoints (skips long-lived SSE streams)
app.use('/api/', (req: Request, res: Response, next) => {
  if (req.path === '/game/stream' || req.path === '/game/events') {
    return next();
  }
  const startNs = performance.now();
  incrementActiveRequests();
  let finalized = false;
  const finalize = () => {
    if (finalized) return;
    finalized = true;
    decrementActiveRequests();
    const durationMs = performance.now() - startNs;
    recordHttpRequest(req.method, req.originalUrl || req.path, res.statusCode, durationMs);
  };
  res.on('finish', finalize);
  res.on('close', finalize);
  return next();
});

// Zero-dependency gzip compression for text/JSON/JS/CSS responses >= 1KB (skips SSE & binary)
app.use((req: Request, res: Response, next) => {
  if (req.path === '/api/game/stream' || req.path === '/api/game/events' || req.method === 'HEAD') {
    return next();
  }
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (!/\bgzip\b/i.test(acceptEncoding)) {
    return next();
  }

  const origSend = res.send.bind(res);
  res.send = ((body?: any) => {
    if (res.headersSent || res.getHeader('Content-Encoding') || res.statusCode === 204 || res.statusCode === 304) {
      return origSend(body);
    }
    const contentType = String(res.getHeader('Content-Type') || '');
    const buf =
      typeof body === 'string'
        ? Buffer.from(body, 'utf8')
        : Buffer.isBuffer(body)
        ? body
        : body !== null && body !== undefined && typeof body === 'object'
        ? Buffer.from(JSON.stringify(body), 'utf8')
        : null;

    if (!buf || buf.length < 1024) {
      return origSend(body);
    }

    const isCompressible =
      !contentType ||
      /^(text\/|application\/(json|javascript|xml|x-javascript))/i.test(contentType) ||
      /\+(json|xml|svg)/i.test(contentType);
    if (!isCompressible) {
      return origSend(body);
    }

    try {
      const compressed = zlib.gzipSync(buf, { level: 6 });
      if (!contentType && body !== null && typeof body === 'object' && !Buffer.isBuffer(body)) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
      }
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.removeHeader('Content-Length');
      return origSend(compressed);
    } catch {
      return origSend(body);
    }
  }) as typeof res.send;

  return next();
});

app.use(express.json({ limit: '256kb' }));

// In-memory sliding-window rate limiters for auth & sensitive API routes
function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  message: string;
}) {
  const buckets = new Map<string, number[]>();
  const timer = setInterval(() => {
    const cutoff = Date.now() - options.windowMs;
    for (const [key, stamps] of buckets.entries()) {
      const active = stamps.filter((t) => t > cutoff);
      if (active.length === 0) {
        buckets.delete(key);
      } else {
        buckets.set(key, active);
      }
    }
  }, Math.min(options.windowMs, 60_000));
  timer.unref?.();

  return (req: Request, res: Response, next: express.NextFunction) => {
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const clientIp = forwarded || req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${options.keyPrefix}:${clientIp}`;
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const active = (buckets.get(key) || []).filter((t) => t > cutoff);

    if (active.length >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((active[0] + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: options.message,
        retryAfterSeconds: retryAfterSec,
      });
    }

    active.push(now);
    buckets.set(key, active);
    return next();
  };
}

const authRateLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  maxRequests: Math.max(10, parseInt(process.env.AUTH_RATE_LIMIT_MAX || '25', 10) || 25),
  keyPrefix: 'auth',
  message: 'Too many authentication attempts. Please wait a few minutes before retrying.',
});

const sensitiveApiRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: Math.max(60, parseInt(process.env.API_RATE_LIMIT_MAX || '120', 10) || 120),
  keyPrefix: 'api-mut',
  message: 'Too many requests in a short period. Please slow down and try again.',
});

app.use('/api/', (req: Request, res: Response, next) => {
  if (
    req.method !== 'GET' &&
    req.method !== 'HEAD' &&
    req.method !== 'OPTIONS' &&
    req.path !== '/verify-et/webhook'
  ) {
    return sensitiveApiRateLimiter(req, res, next);
  }
  return next();
});

// Persistent State Storage File
const DB_FILE = (process.env.LEGACY_JSON_DB_PATH || '').trim()
  ? path.resolve(String(process.env.LEGACY_JSON_DB_PATH).trim())
  : path.join('/tmp', 'bingo_db.json');

// Helper to get local date string YYYY-MM-DD
function getLocalDateString(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// In-Memory Database State with strict role definitions
const users: Map<string, User> = new Map([
  [
    'usr-player-1',
    {
      id: 'usr-player-1',
      username: 'lucky_player',
      displayName: 'Lucky Player',
      email: 'player@bingo.app',
      role: 'player', // Standard Player
      balance: 100.0,
      stats: { gamesPlayed: 12, bingosWon: 3, cardsPlayed: 28 },
    },
  ],
  [
    'usr-player-2',
    {
      id: 'usr-player-2',
      username: 'bingo_champ',
      displayName: 'Bingo Champ',
      email: 'champ@bingo.app',
      role: 'player', // Standard Player
      balance: 150.0,
      stats: { gamesPlayed: 20, bingosWon: 5, cardsPlayed: 45 },
    },
  ],
  [
    'usr-host-1',
    {
      id: 'usr-host-1',
      username: 'host_alice',
      displayName: 'Host Alice',
      email: 'alice@bingo.app',
      role: 'host', // Authorized Game Host
      balance: 500.0,
      stats: { gamesPlayed: 45, bingosWon: 0, cardsPlayed: 0 },
    },
  ],
  [
    'usr-admin-1',
    {
      id: 'usr-admin-1',
      username: 'admin_bob',
      displayName: 'Admin Bob',
      email: 'admin@bingo.app',
      role: 'admin', // Authorized Administrator
      balance: 1000.0,
      stats: { gamesPlayed: 100, bingosWon: 0, cardsPlayed: 0 },
    },
  ],
]);

// Single Shared Active Game across entire application (Initial Stage 1: Next Game unconfigured)
let currentGame: GameSession = {
  id: 'game-1020-shared',
  gameCode: generateGameCode(),
  title: '75-Ball Bingo',
  gameType: '75-Ball Classic',
  status: 'next_game',
  activeWinningRule: 'not_set',
  isRuleLocked: false,
  registrationOpen: false,
  startTime: 'TBD',
  entryPrice: 1.0,
  individualPrize: 0,
  totalPrizePool: 0,
  prizes: [],
  registeredPlayersCount: 0,
  hostName: 'Host Alice',
  hostId: 'usr-host-1',
  announcements: [
    'Next game',
  ],
  calledNumbers: [],
  currentNumber: null,
  blockedCards: [],
  winners: [],
  autoCallActive: false,
  autoCallIntervalSeconds: 7,
  maxCardsPerPlayer: 10,
  countdownDeadline: undefined,
  numberCallingStartTimestamp: undefined,
  claimWindowDeadline: undefined,
  claimWindowActive: false,
  completionDeadline: undefined,
  isServiceSuspended: false,
};

// Global Service Suspension Flag (persisted across restarts)
let isBingoSuspended = false;

// Game-Scoped Registration Key Helper
const getRegKey = (gameId: string, cardId: string) => `${gameId}:${cardId}`;

// Store cards: cardId -> BingoCard and secondary index userId -> Set<cardId>
const cardsMap: Map<string, BingoCard> = new Map();
const userCardIds: Map<string, Set<string>> = new Map();

function addCardToStore(card: BingoCard) {
  cardsMap.set(card.id, card);
  let set = userCardIds.get(card.userId);
  if (!set) {
    set = new Set<string>();
    userCardIds.set(card.userId, set);
  }
  set.add(card.id);
}

function removeCardFromStore(cardId: string) {
  const existing = cardsMap.get(cardId);
  if (existing) {
    const set = userCardIds.get(existing.userId);
    if (set) {
      set.delete(cardId);
      if (set.size === 0) userCardIds.delete(existing.userId);
    }
    cardsMap.delete(cardId);
  }
}

function getUserCardsList(userId: string): BingoCard[] {
  const ids = userCardIds.get(userId);
  if (!ids || ids.size === 0) return [];
  const result: BingoCard[] = [];
  ids.forEach((id) => {
    const card = cardsMap.get(id);
    if (card) result.push(card);
  });
  return result;
}

// Concurrency guards for card registration, bingo claims, and winner confirmation
const inFlightCardRegistrations = new Set<string>();
const inFlightCardClaims = new Set<string>();
const inFlightWinnerConfirmations = new Set<string>();

// Confirmed registrations: "gameId:cardId" -> CardRegistration
const registrationsMap: Map<string, CardRegistration> = new Map();

// Claims log
const claims: BingoClaim[] = [];

// Audit Trail Log
const auditLogs: AuditLogEntry[] = [
  {
    id: 'audit-init-1',
    timestamp: Date.now() - 3600000 * 4,
    actorId: 'usr-admin-1',
    actorName: 'Admin Bob',
    actorRole: 'admin',
    action: 'SYSTEM_INITIALIZED',
    entityType: 'settings',
    entityId: 'global',
    details: 'System initialized with single authoritative game engine and 75-ball matrix.',
    severity: 'info',
  },
  {
    id: 'audit-init-2',
    timestamp: Date.now() - 3600000 * 2,
    actorId: 'usr-host-1',
    actorName: 'Host Alice',
    actorRole: 'host',
    action: 'GAME_SETUP',
    entityType: 'game',
    entityId: currentGame.id,
    details: 'Configured 10:20 BINGO Championship with Horizontal Line rule ($150 prize pool).',
    severity: 'info',
  },
  {
    id: 'audit-init-3',
    timestamp: Date.now() - 3600000,
    actorId: 'usr-host-1',
    actorName: 'Host Alice',
    actorRole: 'host',
    action: 'REGISTRATION_OPENED',
    entityType: 'game',
    entityId: currentGame.id,
    details: 'Card registration opened for all authenticated players.',
    severity: 'info',
  },
];

// Historical Games Archive
// Sample Historical Cards
const sampleHistCard1 = generateBingoCard('usr-player-1', 'game-hist-101');
sampleHistCard1.id = '102401';
sampleHistCard1.marked[0] = [true, true, true, true, true];

const sampleHistCard2 = generateBingoCard('usr-player-1', 'game-hist-101');
sampleHistCard2.id = '108842';

const sampleHistBlockedCard = generateBingoCard('usr-player-4', 'game-hist-101');
sampleHistBlockedCard.id = '394105';
sampleHistBlockedCard.isBlocked = true;
sampleHistBlockedCard.blockReason = 'False claim: pattern not met';

const sampleHistCard3 = generateBingoCard('usr-player-2', 'game-hist-102');
sampleHistCard3.id = '208801';
sampleHistCard3.marked[0][0] = true;
sampleHistCard3.marked[0][4] = true;
sampleHistCard3.marked[4][0] = true;
sampleHistCard3.marked[4][4] = true;

// Historical Games Archive
const historicalGames: HistoricalGame[] = [
  {
    id: 'game-hist-101',
    gameCode: 'bg00842a',
    title: 'Sunday Championship #42',
    completedAt: Date.now() - 3600000 * 5,
    durationMinutes: 14,
    winningRule: 'horizontal_line',
    ballsCalledCount: 22,
    registeredPlayersCount: 8,
    totalCardsCount: 18,
    entryPrice: 5.0,
    individualPrize: 150.0,
    prizePool: 150.0,
    status: 'completed',
    winners: [
      {
        id: 'win-hist-1',
        gameId: 'game-hist-101',
        claimId: 'claim-hist-1',
        cardId: '102401',
        userId: 'usr-player-1',
        displayName: 'Lucky Player',
        winningPattern: 'Horizontal Line (Row 1)',
        prizeCategory: 'Championship Prize',
        prizeAmount: 150.0,
        confirmedAt: Date.now() - 3600000 * 5,
        winningCoordinates: [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]],
      },
    ],
    winningBall: createBall(25, 22),
    blockedCards: [
      {
        cardId: '394105',
        userId: 'usr-player-4',
        blockedAt: Date.now() - 3600000 * 5,
        reason: 'False claim: pattern not met',
        claimId: 'claim-hist-bad-1',
      },
    ],
    participantCards: [sampleHistCard1, sampleHistCard2, sampleHistBlockedCard],
    ballSequence: [
      createBall(7, 1),
      createBall(22, 2),
      createBall(35, 3),
      createBall(51, 4),
      createBall(68, 5),
      createBall(12, 6),
      createBall(19, 7),
      createBall(44, 8),
      createBall(58, 9),
      createBall(63, 10),
      createBall(3, 11),
      createBall(27, 12),
      createBall(31, 13),
      createBall(49, 14),
      createBall(75, 15),
      createBall(14, 16),
      createBall(29, 17),
      createBall(40, 18),
      createBall(55, 19),
      createBall(61, 20),
      createBall(9, 21),
      createBall(25, 22),
    ],
  },
  {
    id: 'game-hist-102',
    gameCode: 'bg00791b',
    title: 'Saturday Night Fever #41',
    completedAt: Date.now() - 3600000 * 28,
    durationMinutes: 19,
    winningRule: 'four_corners',
    ballsCalledCount: 28,
    registeredPlayersCount: 12,
    totalCardsCount: 29,
    individualPrize: 200.0,
    prizePool: 200.0,
    status: 'completed',
    winners: [
      {
        id: 'win-hist-2',
        gameId: 'game-hist-102',
        claimId: 'claim-hist-2',
        cardId: '208801',
        userId: 'usr-player-2',
        displayName: 'Bingo Champ',
        winningPattern: 'Four Corners',
        prizeCategory: 'Grand Prize',
        prizeAmount: 200.0,
        confirmedAt: Date.now() - 3600000 * 28,
        winningCoordinates: [[0, 0], [0, 4], [4, 0], [4, 4]],
      },
    ],
    winningBall: createBall(66, 10),
    blockedCards: [],
    participantCards: [sampleHistCard3],
    ballSequence: [
      createBall(5, 1),
      createBall(18, 2),
      createBall(33, 3),
      createBall(48, 4),
      createBall(70, 5),
      createBall(11, 6),
      createBall(26, 7),
      createBall(41, 8),
      createBall(57, 9),
      createBall(66, 10),
    ],
  },
];

// System Settings
let systemSettings: SystemSettings = {
  defaultAutoCallInterval: 7,
  maxCardsPerPlayer: 10,
  claimWindowDurationSeconds: 15,
  countdownDurationSeconds: 15,
  autoCallInitialDelaySeconds: 5,
  defaultPrizeAmount: 150.0,
  defaultEntryPrice: 1.0,
  requireManualClaimVerification: false,
  autoBlockFalseClaims: true,
  announcementsEnabled: true,
  maintenanceMode: false,
};

interface ReceivingAccountConfig {
  id: string;
  method: 'telebirr' | 'cbe';
  accountNumber: string;
  accountName: string;
  isActive: boolean;
  createdAt: number;
  updatedAt?: number;
}

interface PaymentMethodSettingsMap {
  telebirr: { enabled: boolean; updatedAt?: number };
  cbe: { enabled: boolean; updatedAt?: number };
}

let receivingAccounts: ReceivingAccountConfig[] = [];
let paymentMethodSettings: PaymentMethodSettingsMap = {
  telebirr: { enabled: true },
  cbe: { enabled: true },
};

function logAuditEvent(
  actorId: string,
  actorName: string,
  actorRole: 'admin' | 'host' | 'system' | 'player',
  action: string,
  entityType: 'game' | 'card' | 'claim' | 'winner' | 'player' | 'settings',
  entityId: string | undefined,
  details: string,
  severity: 'info' | 'warning' | 'critical' = 'info'
) {
  const entry: AuditLogEntry = {
    id: `audit-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    timestamp: Date.now(),
    actorId,
    actorName,
    actorRole,
    action,
    entityType,
    entityId,
    details,
    severity,
  };
  auditLogs.unshift(entry);
  if (auditLogs.length > 500) auditLogs.pop();
  broadcastEvent('AUDIT_LOG_ADDED', entry);
}

// Timers
let countdownTimer: NodeJS.Timeout | null = null;
let postCountdownDelayTimer: NodeJS.Timeout | null = null;
let autoCallTimer: NodeJS.Timeout | null = null;
let claimWindowTimer: NodeJS.Timeout | null = null;
let completionTimer: NodeJS.Timeout | null = null;

interface SettlementAccountSnapshot {
  id: string;
  accountNumber: string;
  accountName: string;
}

interface PendingVerificationMeta {
  requestId: string;
  userId: string;
  method: VerifyEtMethod;
  referenceKey?: string;
  depositAmount: number;
  settlementAccountSnapshot: SettlementAccountSnapshot;
  createdAt: number;
}

const inFlightVerifications = new Set<string>();
const pendingVerificationMeta = new Map<string, PendingVerificationMeta>();

// Load persisted DB if available
function loadPersistedState() {
  try {
    if (fs.existsSync(DB_FILE)) {
      const data = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
      if (data.currentGame) {
        currentGame = data.currentGame;
        if (currentGame.individualPrize === undefined) {
          currentGame.individualPrize = currentGame.totalPrizePool || 0;
        }
        if (!currentGame.gameCode || !currentGame.gameCode.startsWith('bg00')) {
          currentGame.gameCode = generateGameCode();
        }
        currentGame.title = '75-Ball Bingo';
        if (isBingoSuspended || currentGame.isServiceSuspended) {
          currentGame.announcements = ['Game suspended by administrator'];
        } else if (currentGame.status === 'stopped') {
          currentGame.announcements = ['Game stopped'];
        } else if (currentGame.status === 'paused') {
          currentGame.announcements = ['Game paused'];
        } else if (currentGame.status === 'registration_open') {
          currentGame.announcements = ['registration opened'];
        } else if (currentGame.status === 'registration_closed') {
          currentGame.announcements = ['registration closed'];
        } else if (currentGame.status === 'starting_countdown' || currentGame.status === 'pre_game_countdown') {
          currentGame.announcements = ['Game is starting ..'];
        } else if (currentGame.status === 'running' || currentGame.status === 'in_progress') {
          currentGame.announcements = ['Game is playing'];
        } else if (currentGame.status === 'game_completed' || currentGame.status === 'winner_confirmed' || currentGame.status === 'completed') {
          currentGame.announcements = ['game completed, ready for the next game'];
        } else {
          currentGame.announcements = ['Next game'];
        }
      }
      if (data.isBingoSuspended !== undefined) {
        isBingoSuspended = Boolean(data.isBingoSuspended);
        currentGame.isServiceSuspended = isBingoSuspended;
      }
      if (data.cards) {
        cardsMap.clear();
        userCardIds.clear();
        data.cards.forEach((c: BingoCard) => {
          addCardToStore(c);
        });
      }
      if (data.registrations) {
        registrationsMap.clear();
        data.registrations.forEach((r: CardRegistration) => {
          const key = r.gameId ? getRegKey(r.gameId, r.cardId) : r.cardId;
          registrationsMap.set(key, r);
        });
      }
      if (data.users && Array.isArray(data.users)) {
        data.users.forEach((u: User) => {
          users.set(u.id, u);
        });
      }
      if (Array.isArray(data.receivingAccounts)) {
        receivingAccounts = data.receivingAccounts
          .filter(
            (acc: unknown): acc is ReceivingAccountConfig =>
              Boolean(
                acc &&
                  typeof acc === 'object' &&
                  (acc as ReceivingAccountConfig).id &&
                  (acc as ReceivingAccountConfig).accountNumber
              )
          )
          .map((acc) => ({
            ...acc,
            accountName: acc.accountName || '',
          }));
      }
      if (data.paymentMethodSettings && typeof data.paymentMethodSettings === 'object') {
        const pm = data.paymentMethodSettings as Partial<PaymentMethodSettingsMap>;
        paymentMethodSettings = {
          telebirr: {
            enabled: pm.telebirr?.enabled !== undefined ? Boolean(pm.telebirr.enabled) : true,
            updatedAt: pm.telebirr?.updatedAt,
          },
          cbe: {
            enabled: pm.cbe?.enabled !== undefined ? Boolean(pm.cbe.enabled) : true,
            updatedAt: pm.cbe?.updatedAt,
          },
        };
      }
      if (Array.isArray(data.pendingVerificationMeta)) {
        const cutoff = Date.now() - 24 * 60 * 60 * 1000;
        pendingVerificationMeta.clear();
        for (const item of data.pendingVerificationMeta) {
          if (
            item &&
            typeof item === 'object' &&
            typeof item.requestId === 'string' &&
            typeof item.createdAt === 'number' &&
            item.createdAt >= cutoff &&
            item.settlementAccountSnapshot?.accountNumber
          ) {
            pendingVerificationMeta.set(item.requestId, item as PendingVerificationMeta);
          }
        }
      }
      if (Array.isArray(data.auditLogs) && data.auditLogs.length > 0) {
        auditLogs.splice(0, auditLogs.length, ...data.auditLogs.slice(0, 500));
      }
    }
  } catch (err) {
    console.warn('Could not load persisted db:', err);
  }
}

function buildStateSnapshotJson(): string {
  return JSON.stringify({
    currentGame,
    cards: Array.from(cardsMap.values()),
    registrations: Array.from(registrationsMap.values()),
    users: Array.from(users.values()),
    isBingoSuspended,
    receivingAccounts,
    paymentMethodSettings,
    pendingVerificationMeta: Array.from(pendingVerificationMeta.values()),
    auditLogs: auditLogs.slice(0, 200),
  });
}

let pendingDiskFlushTimer: NodeJS.Timeout | null = null;
let diskFlushInProgress = false;
let diskFlushQueued = false;

async function executeAsyncDiskFlush(): Promise<void> {
  if (diskFlushInProgress) {
    diskFlushQueued = true;
    return;
  }
  diskFlushInProgress = true;
  const startedAt = performance.now();
  try {
    const serialized = buildStateSnapshotJson();
    const tmpPath = `${DB_FILE}.tmp`;
    await fs.promises.writeFile(tmpPath, serialized, 'utf8');
    await fs.promises.rename(tmpPath, DB_FILE);
    recordDiskFlush(performance.now() - startedAt, null);
  } catch (err) {
    recordDiskFlush(
      performance.now() - startedAt,
      err instanceof Error ? err.message : 'Disk flush failed'
    );
  } finally {
    diskFlushInProgress = false;
    if (diskFlushQueued) {
      diskFlushQueued = false;
      void executeAsyncDiskFlush();
    }
  }
}

function saveStateToDisk() {
  recordDiskCoalesce();
  if (pendingDiskFlushTimer) {
    return;
  }
  pendingDiskFlushTimer = setTimeout(() => {
    pendingDiskFlushTimer = null;
    void executeAsyncDiskFlush();
  }, 150);
  pendingDiskFlushTimer.unref?.();
}

function flushStateToDiskSync() {
  if (pendingDiskFlushTimer) {
    clearTimeout(pendingDiskFlushTimer);
    pendingDiskFlushTimer = null;
  }
  const startedAt = performance.now();
  try {
    const tmpPath = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmpPath, buildStateSnapshotJson(), 'utf8');
    fs.renameSync(tmpPath, DB_FILE);
    recordDiskFlush(performance.now() - startedAt, null);
  } catch (err) {
    recordDiskFlush(
      performance.now() - startedAt,
      err instanceof Error ? err.message : 'Sync disk flush failed'
    );
  }
}

loadPersistedState();

let cachedSyncUserStmt: ReturnType<typeof sqliteDb.prepare> | null = null;

function syncUserBalanceFromDb(userId: string): User | null {
  try {
    if (!cachedSyncUserStmt) {
      cachedSyncUserStmt = sqliteDb.prepare(
        'SELECT id, username, display_name, email, role, balance_minor, phone_number, account_status, games_played, bingos_won, cards_played FROM users WHERE id = ?'
      );
    }
    const row = measureDbOp('syncUserBalanceFromDb', () => cachedSyncUserStmt!.get(userId)) as any;
    if (!row) return users.get(userId) || null;
    const existing = users.get(userId);
    const updated: User = existing
      ? {
          ...existing,
          balance: minorToEtb(row.balance_minor),
          phoneNumber: row.phone_number || existing.phoneNumber,
          accountStatus: (row.account_status || 'active') as 'active' | 'suspended' | 'frozen',
        }
      : {
          id: row.id,
          username: row.username,
          displayName: row.display_name,
          email: row.email,
          phoneNumber: row.phone_number || undefined,
          accountStatus: (row.account_status || 'active') as 'active' | 'suspended' | 'frozen',
          role: row.role,
          balance: minorToEtb(row.balance_minor),
          stats: {
            gamesPlayed: Number(row.games_played || 0),
            bingosWon: Number(row.bingos_won || 0),
            cardsPlayed: Number(row.cards_played || 0),
          },
        };
    users.set(userId, updated);
    return updated;
  } catch {
    return users.get(userId) || null;
  }
}

function syncReceivingAccountToSqlite(acc: ReceivingAccountConfig, isAuthorized: boolean = true) {
  try {
    adminWalletService.upsertReceivingAccount({
      id: acc.id,
      provider: acc.method === 'cbe' ? 'CBE' : 'TELEBIRR',
      accountNumber: acc.accountNumber,
      accountHolderName: acc.accountName,
      isActive: acc.isActive,
      isAuthorized,
      createdAt: acc.createdAt,
      updatedAt: acc.updatedAt ?? Date.now(),
    });
  } catch (err) {
    console.warn('[Wallet] Failed syncing receiving account to SQLite:', err);
  }
}

function initAuthoritativeWalletStore() {
  initDatabase();
  for (const [id, u] of Array.from(users.entries())) {
    const dbRow = adminWalletService.syncUserRecord(u);
    if (dbRow.id !== id) {
      users.delete(id);
      continue;
    }
    u.balance = minorToEtb(dbRow.balance_minor);
    u.phoneNumber = dbRow.phone_number || u.phoneNumber;
    u.accountStatus = (dbRow.account_status || 'active') as 'active' | 'suspended' | 'frozen';
  }
  const allDbUsers = sqliteDb.prepare('SELECT id FROM users').all() as Array<{ id: string }>;
  for (const row of allDbUsers) {
    syncUserBalanceFromDb(row.id);
  }
  // Sync receiving accounts bidirectionally
  for (const acc of receivingAccounts) {
    syncReceivingAccountToSqlite(acc, true);
  }
  const dbAccounts = adminWalletService.listReceivingAccounts();
  for (const dbAcc of dbAccounts) {
    const method: VerifyEtMethod = dbAcc.provider === 'CBE' ? 'cbe' : 'telebirr';
    const existing = receivingAccounts.find((a) => a.id === dbAcc.id);
    if (!existing) {
      receivingAccounts.push({
        id: dbAcc.id,
        method,
        accountNumber: dbAcc.accountNumber,
        accountName: dbAcc.accountHolderName,
        isActive: dbAcc.isActive && dbAcc.isAuthorized,
        createdAt: dbAcc.createdAt,
        updatedAt: dbAcc.updatedAt,
      });
    }
  }
  const persistedSettings = adminWalletService.getPaymentSettings();
  paymentMethodSettings = {
    telebirr: {
      enabled: persistedSettings.telebirrEnabled,
      updatedAt: persistedSettings.updatedAt,
    },
    cbe: {
      enabled: persistedSettings.cbeEnabled,
      updatedAt: persistedSettings.updatedAt,
    },
  };
}

initAuthoritativeWalletStore();

// SSE (Server-Sent Events) clients with O(1) user & admin indexing
interface SSEClient {
  id: string;
  res: Response;
  userId?: string;
  role?: 'player' | 'host' | 'admin';
}
const MAX_SSE_CLIENTS = 2000;
const sseClients = new Map<string, SSEClient>();
const sseClientsByUser = new Map<string, Set<SSEClient>>();
const adminSseClients = new Set<SSEClient>();

function addSseClient(client: SSEClient) {
  sseClients.set(client.id, client);
  if (client.userId) {
    let set = sseClientsByUser.get(client.userId);
    if (!set) {
      set = new Set<SSEClient>();
      sseClientsByUser.set(client.userId, set);
    }
    set.add(client);
  }
  if (client.role === 'admin') {
    adminSseClients.add(client);
  }
}

function removeSseClient(clientId: string) {
  const client = sseClients.get(clientId);
  if (!client) return;
  sseClients.delete(clientId);
  if (client.userId) {
    const set = sseClientsByUser.get(client.userId);
    if (set) {
      set.delete(client);
      if (set.size === 0) sseClientsByUser.delete(client.userId);
    }
  }
  if (client.role === 'admin') {
    adminSseClients.delete(client);
  }
}

function writeSseChunk(client: SSEClient, payload: string): boolean {
  try {
    if (client.res.writableEnded || client.res.destroyed) {
      removeSseClient(client.id);
      return false;
    }
    client.res.write(payload);
    return true;
  } catch {
    removeSseClient(client.id);
    return false;
  }
}

function broadcastEvent(eventType: string, data: unknown) {
  if (sseClients.size === 0) return;
  const payload = `event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`;
  let delivered = 0;
  let dropped = 0;
  for (const client of Array.from(sseClients.values())) {
    if (writeSseChunk(client, payload)) {
      delivered += 1;
    } else {
      dropped += 1;
    }
  }
  recordSseBroadcast(delivered, dropped);
}

// Scoped financial notification push over SSE (never leaks private player notifications or admin alerts)
setNotificationBroadcaster((notification: FinancialNotification) => {
  const eventType =
    notification.audience === 'admin' ? 'ADMIN_FINANCIAL_ALERT' : 'FINANCIAL_NOTIFICATION';
  const payload = `event: ${eventType}\ndata: ${JSON.stringify(notification)}\n\n`;
  if (notification.audience === 'admin') {
    for (const client of Array.from(adminSseClients)) {
      if (!writeSseChunk(client, payload)) recordSseDrop(1);
    }
  } else if (notification.recipientUserId) {
    dispatchPushNotificationToUser(notification.recipientUserId, {
      title: notification.title,
      body: notification.message,
      data: {
        type: 'FINANCIAL_NOTIFICATION',
        notificationId: notification.id,
        category: notification.category,
        eventType: notification.eventType,
        amountETB: notification.amountETB ?? null,
      },
    });
    const targets = sseClientsByUser.get(notification.recipientUserId);
    if (!targets || targets.size === 0) return;
    for (const client of Array.from(targets)) {
      if (!writeSseChunk(client, payload)) recordSseDrop(1);
    }
  }
});

function emitWalletUpdatedToUser(
  userId: string,
  reason: string,
  walletOverride?: {
    id?: string;
    userId?: string;
    availableBalance: number;
    reservedBalance: number;
    currency?: string;
  }
) {
  const targets = sseClientsByUser.get(userId);
  if (!targets || targets.size === 0) return;
  try {
    const wallet =
      walletOverride ?? adminWalletService.getPlayerWalletSummary(userId).wallet;
    const payload = `event: WALLET_UPDATED\ndata: ${JSON.stringify({
      userId,
      reason,
      availableBalance: wallet.availableBalance,
      reservedBalance: wallet.reservedBalance,
      totalBalance: roundMoney(wallet.availableBalance + wallet.reservedBalance),
      wallet,
      timestamp: Date.now(),
    })}\n\n`;
    for (const client of Array.from(targets)) {
      if (!writeSseChunk(client, payload)) recordSseDrop(1);
    }
  } catch {
    // Ignore transient SSE wallet emission error
  }
}

// 15-second heartbeat ping to prevent connection drops across proxies / load balancers
const sseKeepaliveTimer = setInterval(() => {
  if (sseClients.size === 0) return;
  for (const client of Array.from(sseClients.values())) {
    if (!writeSseChunk(client, ': keepalive\n\n')) {
      recordSseDrop(1);
    }
  }
}, 15000);
sseKeepaliveTimer.unref?.();

// Periodic session cleanup every 30 minutes
const sessionCleanupTimer = setInterval(() => {
  try {
    cleanupExpiredSessions();
  } catch {
    // Ignore cleanup errors
  }
}, 30 * 60 * 1000);
sessionCleanupTimer.unref?.();

function clearAllGameTimers() {
  if (countdownTimer) {
    clearTimeout(countdownTimer);
    countdownTimer = null;
  }
  if (postCountdownDelayTimer) {
    clearTimeout(postCountdownDelayTimer);
    postCountdownDelayTimer = null;
  }
  if (autoCallTimer) {
    clearInterval(autoCallTimer);
    autoCallTimer = null;
  }
  if (claimWindowTimer) {
    clearTimeout(claimWindowTimer);
    claimWindowTimer = null;
  }
  if (completionTimer) {
    clearTimeout(completionTimer);
    completionTimer = null;
  }
}

// Stage 9: Automatic Transition to Next Game Helper
function transitionToNextGame() {
  clearAllGameTimers();

  // Archive completed game session into historical games if it was played or had winners
  if (currentGame.winners.length > 0 || currentGame.calledNumbers.length > 0) {
    const currentRegisteredCards = Array.from(cardsMap.values()).filter(
      (c) => c.gameId === currentGame.id || c.isRegistered
    );
    const histGame: HistoricalGame = {
      id: currentGame.id,
      gameCode: currentGame.gameCode,
      title: currentGame.title,
      completedAt: Date.now(),
      durationMinutes: Math.max(1, Math.round((currentGame.calledNumbers.length * (currentGame.autoCallIntervalSeconds || 7)) / 60)),
      winningRule: currentGame.activeWinningRule,
      ballsCalledCount: currentGame.calledNumbers.length,
      registeredPlayersCount: currentGame.registeredPlayersCount,
      totalCardsCount: Array.from(registrationsMap.values()).filter((r) => r.gameId === currentGame.id).length || currentRegisteredCards.length,
      entryPrice: currentGame.entryPrice || 1.0,
      individualPrize: currentGame.individualPrize,
      prizePool: currentGame.totalPrizePool,
      status: 'completed',
      winners: [...currentGame.winners],
      ballSequence: [...currentGame.calledNumbers],
      blockedCards: [...(currentGame.blockedCards || [])],
      winningBall: currentGame.winners.length > 0 && currentGame.calledNumbers.length > 0
        ? currentGame.calledNumbers[currentGame.calledNumbers.length - 1]
        : (currentGame.calledNumbers.length > 0 ? currentGame.calledNumbers[currentGame.calledNumbers.length - 1] : null),
      participantCards: currentRegisteredCards.map((c) => JSON.parse(JSON.stringify(c))),
    };
    historicalGames.unshift(histGame);
    if (historicalGames.length > 100) historicalGames.pop();
  }

  // Clear active card registrations for previous game
  registrationsMap.clear();
  cardsMap.forEach((c) => {
    c.isRegistered = false;
    c.isBlocked = false;
    delete c.blockReason;
    delete c.gameId;
    delete c.gameCode;
  });

  // Reset to Stage 1: Next Game (Unconfigured)
  const nextGameCode = generateGameCode();
  currentGame = {
    id: `game-${Date.now()}`,
    gameCode: nextGameCode,
    title: '75-Ball Bingo',
    gameType: '75-Ball Classic',
    status: 'next_game',
    activeWinningRule: 'not_set',
    isRuleLocked: false,
    registrationOpen: false,
    startTime: 'TBD',
    entryPrice: 1.0,
    individualPrize: 0,
    totalPrizePool: 0,
    prizes: [],
    registeredPlayersCount: 0,
    hostName: 'Host Alice',
    hostId: 'usr-host-1',
    announcements: [
      'Next game',
    ],
    calledNumbers: [],
    currentNumber: null,
    blockedCards: [],
    winners: [],
    autoCallActive: false,
    autoCallIntervalSeconds: 7,
    maxCardsPerPlayer: 10,
    countdownDeadline: undefined,
    numberCallingStartTimestamp: undefined,
    claimWindowDeadline: undefined,
    claimWindowActive: false,
    completionDeadline: undefined,
    isServiceSuspended: isBingoSuspended,
  };

  saveStateToDisk();
  broadcastEvent('GAME_TRANSITION_NEXT', currentGame);
  broadcastEvent('GAME_RESET', currentGame);
  broadcastEvent('GAME_UPDATED', currentGame);
}

function callNextAuthoritativeNumber(): BingoBall | null {
  if (currentGame.status !== 'in_progress' && currentGame.status !== 'running') {
    return null;
  }

  const calledSet = new Set(currentGame.calledNumbers.map((b) => b.number));
  const available: number[] = [];
  for (let i = 1; i <= 75; i++) {
    if (!calledSet.has(i)) available.push(i);
  }

  if (available.length === 0) {
    currentGame.status = 'game_completed';
    const completionDeadline = Date.now() + 30000;
    currentGame.completionDeadline = completionDeadline;
    currentGame.announcements = ['game completed, ready for the next game'];
    stopAutoCaller();
    broadcastEvent('GAME_COMPLETED', { game: currentGame, completionDeadline });
    broadcastEvent('GAME_UPDATED', currentGame);

    if (completionTimer) clearTimeout(completionTimer);
    completionTimer = setTimeout(() => {
      completionTimer = null;
      transitionToNextGame();
    }, 30000);
    return null;
  }

  // Cryptographically safe random selection
  const randomIndex = crypto.randomInt(0, available.length);
  const nextNum = available[randomIndex];
  const ball = createBall(nextNum, currentGame.calledNumbers.length + 1);

  currentGame.calledNumbers.push(ball);
  currentGame.currentNumber = ball;

  saveStateToDisk();
  broadcastEvent('NUMBER_CALLED', {
    ball,
    gameId: currentGame.id,
    status: currentGame.status,
    calledCount: currentGame.calledNumbers.length,
    currentNumber: ball,
  });
  return ball;
}

function startAutoCaller(intervalSeconds: number = 7) {
  if (autoCallTimer) {
    clearInterval(autoCallTimer);
    autoCallTimer = null;
  }
  currentGame.autoCallActive = true;
  currentGame.autoCallIntervalSeconds = intervalSeconds;
  autoCallTimer = setInterval(() => {
    if (currentGame.status === 'in_progress' || currentGame.status === 'running') {
      const ball = callNextAuthoritativeNumber();
      if (!ball) {
        stopAutoCaller();
      }
    }
  }, intervalSeconds * 1000);
  broadcastEvent('GAME_UPDATED', currentGame);
}

function stopAutoCaller() {
  if (autoCallTimer) {
    clearInterval(autoCallTimer);
    autoCallTimer = null;
  }
  currentGame.autoCallActive = false;
}

// Recalculate registered players count for active game (including blocked cards)
function updateRegisteredPlayersCount() {
  const uniqueUsers = new Set<string>();
  registrationsMap.forEach((reg) => {
    if (reg.gameId === currentGame.id) {
      uniqueUsers.add(reg.userId);
    }
  });
  currentGame.blockedCards.forEach((b) => {
    if (b.gameId === currentGame.id) {
      uniqueUsers.add(b.userId);
    }
  });
  currentGame.registeredPlayersCount = uniqueUsers.size;
}

// Check host or admin authorization helper (cryptographically verified Bearer token + active DB session)
function verifyHostAuthorization(req: Request): {
  authorized: boolean;
  status?: number;
  caller?: User;
  jti?: string;
  error?: string;
} {
  const result = requireHostOrAdminAuth(req);
  if (!result.authorized || !result.caller) {
    return {
      authorized: false,
      status: result.statusCode || 401,
      error: result.error,
    };
  }
  const syncedCaller = syncUserBalanceFromDb(result.caller.id) || (result.caller as User);
  return {
    authorized: true,
    caller: syncedCaller,
    jti: result.jti,
  };
}

// --- API Endpoints ---

// Health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', serverTime: Date.now() });
});

// Get current single active game session
app.get('/api/game/current', (_req: Request, res: Response) => {
  res.json(currentGame);
});

// SSE Stream for Real-time Game Synchronization (uses signed short-lived SSE ticket for scoped alerts)
const handleSSEStream = (req: Request, res: Response) => {
  const rawTicket = typeof req.query.ticket === 'string' ? req.query.ticket.trim() : '';
  const verifiedTicket = rawTicket ? verifySseTicket(rawTicket) : null;
  if (rawTicket && !verifiedTicket) {
    return res.status(401).json({ error: 'Invalid or expired SSE authentication ticket.' });
  }
  if (typeof req.query.userId === 'string' && !verifiedTicket) {
    return res.status(401).json({ error: 'Signed SSE ticket required for user-scoped stream.' });
  }
  if (sseClients.size >= MAX_SSE_CLIENTS) {
    return res.status(503).json({ error: 'Realtime stream capacity reached. Please retry shortly.' });
  }

  req.socket.setNoDelay(true);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const clientId = `client-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  const client: SSEClient = {
    id: clientId,
    res,
    userId: verifiedTicket?.userId,
    role: verifiedTicket?.role,
  };
  addSseClient(client);
  recordSseConnect();

  res.write(`event: INIT\ndata: ${JSON.stringify(currentGame)}\n\n`);
  res.write(`event: GAME_UPDATED\ndata: ${JSON.stringify(currentGame)}\n\n`);

  const cleanup = () => {
    removeSseClient(clientId);
  };
  req.on('close', cleanup);
  req.on('error', cleanup);
};

app.get('/api/game/stream', handleSSEStream);
app.get('/api/game/events', handleSSEStream);

// PART 1: USER ACCOUNT ISOLATION AND CARD PERSISTENCE
// Get cards strictly for the authenticated user, scoped to current game
app.get('/api/game/cards', (req: Request, res: Response) => {
  const session = authenticateRequest(req);
  if (!session.authenticated || !session.user) {
    return res.status(session.statusCode || 401).json({ error: session.error || 'Authentication required to access cards.' });
  }
  const userId = session.user.id;

  const todayStr = getLocalDateString();
  const includeHistory = req.query.includeHistory === 'true';

  // Filter cards strictly owned by this authenticated user via O(user_cards) index
  const blockedByCardId = new Map(currentGame.blockedCards.map((b) => [b.cardId, b]));
  const userCards = getUserCardsList(userId)
    .filter((card) => {
      if (includeHistory) return true;
      return card.cardDateString === todayStr && !card.isArchived;
    })
    .map((card) => {
      const regKey = getRegKey(currentGame.id, card.id);
      const isReg = registrationsMap.has(regKey);
      const blockedRecord = blockedByCardId.get(card.id);
      const isBlockedInCurrentGame = card.isBlocked || Boolean(blockedRecord);
      return {
        ...card,
        gameId: currentGame.id,
        isRegistered: isReg,
        isBlocked: isBlockedInCurrentGame,
        blockReason: blockedRecord?.reason || card.blockReason || (isBlockedInCurrentGame ? 'Card is blocked.' : undefined),
      };
    });

  res.json(userCards);
});

// Single Card Inspection Endpoint (owner, host, or admin only)
app.get('/api/game/cards/:id', (req: Request, res: Response) => {
  const session = authenticateRequest(req);
  if (!session.authenticated || !session.user) {
    return res.status(session.statusCode || 401).json({ error: session.error || 'Authentication required to inspect cards.' });
  }
  const cardId = req.params.id;
  const card = cardsMap.get(cardId);
  if (!card) {
    return res.status(404).json({ error: 'Card not found.' });
  }
  if (card.userId !== session.user.id && session.user.role !== 'host' && session.user.role !== 'admin') {
    return res.status(403).json({ error: 'Unauthorized. You cannot inspect another player’s card.' });
  }
  const regKey = getRegKey(currentGame.id, card.id);
  const isReg = registrationsMap.has(regKey);
  const blockedRecord = currentGame.blockedCards.find((b) => b.cardId === card.id);
  const isBlockedInCurrentGame = card.isBlocked || Boolean(blockedRecord);
  res.json({
    ...card,
    gameId: currentGame.id,
    isRegistered: isReg,
    isBlocked: isBlockedInCurrentGame,
    blockReason: blockedRecord?.reason || card.blockReason || (isBlockedInCurrentGame ? 'Card is blocked.' : undefined),
  });
});

// PART 3 (Delete Card): Small X Button Deletion with Owner Auth & Registration Guard
app.delete('/api/game/cards/:id', (req: Request, res: Response) => {
  const session = authenticateRequest(req);
  if (!session.authenticated || !session.user) {
    return res.status(session.statusCode || 401).json({ error: session.error || 'User authentication required to delete a card.' });
  }
  const userId = session.user.id;
  const cardId = req.params.id;

  const card = cardsMap.get(cardId);
  if (!card) {
    return res.status(404).json({ error: 'Card not found.' });
  }
  if (card.userId !== userId) {
    return res.status(403).json({ error: 'Unauthorized. You cannot delete a card owned by another player.' });
  }

  const regKey = getRegKey(currentGame.id, card.id);
  const isReg = registrationsMap.has(regKey);
  const activeStatuses = [
    'in_progress',
    'running',
    'starting_countdown',
    'pre_game_countdown',
    'checking_winners',
    'claim_review',
  ];
  if (isReg && activeStatuses.includes(currentGame.status)) {
    return res.status(400).json({
      error: 'Cannot delete a registered card while the championship game is starting or in progress.',
    });
  }
  if (isReg && (Number(currentGame.entryPrice) || 0) > 0) {
    return res.status(400).json({
      error: 'Cannot delete a card that is already registered for the current paid game round.',
    });
  }

  registrationsMap.delete(regKey);
  removeCardFromStore(cardId);

  updateRegisteredPlayersCount();
  saveStateToDisk();

  broadcastEvent('CARD_DELETED', { cardId, gameId: currentGame.id, userId });
  broadcastEvent('GAME_UPDATED', currentGame);

  res.json({ success: true, message: `Card ${cardId} deleted successfully.`, cardId });
});

app.post('/api/game/cards/delete', (req: Request, res: Response) => {
  const session = authenticateRequest(req);
  if (!session.authenticated || !session.user) {
    return res.status(session.statusCode || 401).json({ error: session.error || 'Authentication required.' });
  }
  const { cardId, userId: requestedUserId } = req.body || {};
  if (requestedUserId && String(requestedUserId) !== session.user.id) {
    return res.status(403).json({ error: 'Unauthorized user ID spoofing rejected.' });
  }
  const effectiveUserId = session.user.id;
  if (!cardId) {
    return res.status(400).json({ error: 'Card ID is required.' });
  }

  const card = cardsMap.get(cardId);
  if (!card) {
    return res.status(404).json({ error: 'Card not found.' });
  }
  if (card.userId !== effectiveUserId) {
    return res.status(403).json({ error: 'Unauthorized. You cannot delete a card owned by another player.' });
  }

  const regKey = getRegKey(currentGame.id, card.id);
  const isReg = registrationsMap.has(regKey);
  const activeStatuses = [
    'in_progress',
    'running',
    'starting_countdown',
    'pre_game_countdown',
    'checking_winners',
    'claim_review',
  ];
  if (isReg && activeStatuses.includes(currentGame.status)) {
    return res.status(400).json({
      error: 'Cannot delete a registered card while the championship game is starting or in progress.',
    });
  }
  if (isReg && (Number(currentGame.entryPrice) || 0) > 0) {
    return res.status(400).json({
      error: 'Cannot delete a card that is already registered for the current paid game round.',
    });
  }

  registrationsMap.delete(regKey);
  removeCardFromStore(cardId);

  updateRegisteredPlayersCount();
  saveStateToDisk();

  broadcastEvent('CARD_DELETED', { cardId, gameId: currentGame.id, userId: effectiveUserId });
  broadcastEvent('GAME_UPDATED', currentGame);

  res.json({ success: true, message: `Card ${cardId} deleted successfully.`, cardId });
});

// Get user's saved card history (previous days / archived cards)
app.get('/api/game/cards/history', (req: Request, res: Response) => {
  const session = authenticateRequest(req);
  if (!session.authenticated || !session.user) {
    return res.status(session.statusCode || 401).json({ error: session.error || 'Authentication required to access card history.' });
  }
  const userId = session.user.id;

  const todayStr = getLocalDateString();
  const historyCards = getUserCardsList(userId).filter(
    (card) => card.cardDateString !== todayStr || card.isArchived
  );

  res.json(historyCards);
});

// Restore a saved card to today's active session (does NOT automatically register it)
app.post('/api/game/cards/restore', (req: Request, res: Response) => {
  const session = authenticateRequest(req);
  if (!session.authenticated || !session.user) {
    return res.status(session.statusCode || 401).json({ error: session.error || 'Authentication required.' });
  }
  const { cardId, userId: requestedUserId } = req.body || {};
  if (requestedUserId && String(requestedUserId) !== session.user.id) {
    return res.status(403).json({ error: 'Unauthorized user ID spoofing rejected.' });
  }
  const card = cardsMap.get(cardId);
  if (!card) {
    return res.status(404).json({ error: 'Card not found.' });
  }
  if (card.userId !== session.user.id) {
    return res.status(403).json({ error: 'Unauthorized. You do not own this card.' });
  }

  card.isArchived = false;
  card.cardDateString = getLocalDateString();
  card.gameId = currentGame.id;

  saveStateToDisk();
  res.json({ success: true, message: 'Card restored to today’s session as unregistered.', card });
});

// PART 1 (3): Generate cards (strictly unregistered)
app.post('/api/game/cards/generate', (req: Request, res: Response) => {
  const session = authenticateRequest(req);
  if (!session.authenticated || !session.user) {
    return res.status(session.statusCode || 401).json({ error: session.error || 'User authentication required.' });
  }
  if (req.body?.userId && String(req.body.userId) !== session.user.id) {
    return res.status(403).json({ error: 'Unauthorized user ID spoofing rejected.' });
  }
  const userId = session.user.id;
  const count = req.body?.count ?? req.body?.quantity;
  const numCount = parseInt(count, 10);

  if (isNaN(numCount) || numCount < 1 || numCount > 10) {
    return res.status(400).json({ error: 'Card quantity must be between 1 and 10.' });
  }

  const todayStr = getLocalDateString();
  const existingActiveCards = getUserCardsList(userId).filter(
    (c) => c.cardDateString === todayStr && !c.isArchived
  );

  if (existingActiveCards.length + numCount > currentGame.maxCardsPerPlayer) {
    return res.status(400).json({
      error: `Maximum cards allowed per player is ${currentGame.maxCardsPerPlayer}. You already have ${existingActiveCards.length} cards.`,
    });
  }

  const newCards: BingoCard[] = [];

  for (let i = 0; i < numCount; i++) {
    const cardIndex = existingActiveCards.length + i + 1;
    const card = generateBingoCard(currentGame.id, userId, cardIndex, false);
    addCardToStore(card);
    newCards.push(card);
  }

  saveStateToDisk();

  res.json({
    success: true,
    message: `Generated ${newCards.length} card(s). Each card is unregistered until you click "Register Card".`,
    cards: newCards,
    totalCards: existingActiveCards.length + newCards.length,
  });
});

// Register Card (Atomic, explicit action with wallet deduction & duplicate-submission guard)
app.post('/api/game/cards/register', (req: Request, res: Response) => {
  const session = authenticateRequest(req);
  if (!session.authenticated || !session.user) {
    return res.status(session.statusCode || 401).json({ error: session.error || 'Authentication required.' });
  }
  const { cardId: rawCardId, userId: requestedUserId } = req.body || {};
  if (requestedUserId && String(requestedUserId) !== session.user.id) {
    return res.status(403).json({ error: 'Unauthorized user ID spoofing rejected.' });
  }
  const userId = session.user.id;
  const cardId = typeof rawCardId === 'string' ? rawCardId.trim() : '';

  if (!cardId) {
    return res.status(400).json({ error: 'Card ID is required.' });
  }

  if (isBingoSuspended) {
    return res.status(503).json({
      error: 'Bingo games are currently suspended by the administrator.',
    });
  }

  if (
    !currentGame.registrationOpen ||
    currentGame.status !== 'registration_open'
  ) {
    return res.status(400).json({
      error: 'Card registration is closed. Cards can only be registered while registration is open.',
    });
  }

  const regKey = getRegKey(currentGame.id, cardId);
  if (inFlightCardRegistrations.has(regKey)) {
    return res.status(409).json({
      error: 'Registration for this card is already being processed.',
    });
  }

  inFlightCardRegistrations.add(regKey);
  try {
    const card = cardsMap.get(cardId);
    if (!card) {
      return res.status(404).json({ error: 'Card not found in active session.' });
    }
    if (card.userId !== userId) {
      return res.status(403).json({ error: 'Unauthorized. You do not own this card.' });
    }

    const isBlockedInCurrentGame =
      card.isBlocked || currentGame.blockedCards.some((b) => b.cardId === cardId);
    if (isBlockedInCurrentGame) {
      return res.status(403).json({ error: 'Cannot register a blocked card.' });
    }

    adminWalletService.syncUserRecord(session.user);

    const existingReg = registrationsMap.get(regKey);
    if (existingReg) {
      if (existingReg.userId !== userId) {
        return res.status(409).json({
          conflict: true,
          error: 'This card is already registered by another player. Please choose another card.',
          message: 'This card is already registered by another player. Please choose another card.',
        });
      }
      const synced = syncUserBalanceFromDb(userId);
      const walletSummary = adminWalletService.getPlayerWalletSummary(userId);
      return res.json({
        success: true,
        alreadyRegistered: true,
        message: 'This card is already registered to your account.',
        card: { ...card, isRegistered: true, isBlocked: false, gameCode: currentGame.gameCode },
        registeredPlayersCount: currentGame.registeredPlayersCount,
        balance: synced?.balance ?? walletSummary.wallet.availableBalance,
        wallet: walletSummary.wallet,
      });
    }

    const userRegisteredCount = Array.from(registrationsMap.values()).filter(
      (r) => r.gameId === currentGame.id && r.userId === userId
    ).length;
    if (userRegisteredCount >= currentGame.maxCardsPerPlayer) {
      return res.status(400).json({
        error: `Maximum ${currentGame.maxCardsPerPlayer} registered card(s) allowed per player for this game.`,
      });
    }

    const entryPriceEtb = Math.max(0, roundMoney(Number(currentGame.entryPrice) || 0));
    let chargeResult: ReturnType<typeof adminWalletService.chargeCardRegistrationFee> | null = null;

    if (entryPriceEtb > 0) {
      try {
        chargeResult = adminWalletService.chargeCardRegistrationFee({
          userId,
          amountEtb: entryPriceEtb,
          gameId: currentGame.id,
          gameCode: currentGame.gameCode,
          cardId,
          cardNumber: card.cardNumber,
          actor: {
            id: userId,
            displayName: session.user.displayName,
            role: session.user.role,
          },
        });
      } catch (err) {
        if (err instanceof AdminWalletError) {
          const synced = syncUserBalanceFromDb(userId);
          const walletSummary = adminWalletService.getPlayerWalletSummary(userId);
          return res.status(err.statusCode).json({
            error: err.message,
            code: err.code,
            balance: synced?.balance ?? walletSummary.wallet.availableBalance,
            wallet: walletSummary.wallet,
          });
        }
        return res.status(500).json({ error: 'Unable to process card registration payment.' });
      }
    }

    const newRegistration: CardRegistration = {
      id: `reg-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      gameId: currentGame.id,
      gameCode: currentGame.gameCode,
      cardId,
      userId,
      registeredAt: Date.now(),
    };

    registrationsMap.set(regKey, newRegistration);
    card.isRegistered = true;
    card.gameId = currentGame.id;
    card.gameCode = currentGame.gameCode;
    card.userId = userId;
    card.registeredAt = newRegistration.registeredAt;

    const synced = syncUserBalanceFromDb(userId);
    const walletSummary = adminWalletService.getPlayerWalletSummary(userId);

    updateRegisteredPlayersCount();
    saveStateToDisk();

    if (chargeResult && !chargeResult.alreadyApplied) {
      emitWalletUpdatedToUser(userId, 'CARD_REGISTERED', walletSummary.wallet);
    }

    broadcastEvent('CARD_REGISTERED', {
      cardId,
      gameId: currentGame.id,
      registeredPlayersCount: currentGame.registeredPlayersCount,
    });

    return res.json({
      success: true,
      message:
        entryPriceEtb > 0
          ? `Card registered! ${entryPriceEtb.toFixed(2)} ETB deducted from your wallet.`
          : 'Card successfully registered for the active game!',
      card: { ...card, isRegistered: true, isBlocked: false },
      registeredPlayersCount: currentGame.registeredPlayersCount,
      entryFeeCharged: chargeResult ? chargeResult.amountETB : 0,
      balance: synced?.balance ?? walletSummary.wallet.availableBalance,
      wallet: walletSummary.wallet,
    });
  } finally {
    inFlightCardRegistrations.delete(regKey);
  }
});

// PART 5: Manual marking & cross-card synchronization
app.post('/api/game/cards/mark', (req: Request, res: Response) => {
  const session = authenticateRequest(req);
  if (!session.authenticated || !session.user) {
    return res.status(session.statusCode || 401).json({ error: session.error || 'Authentication required to mark cards.' });
  }
  const { cardId, userId: requestedUserId, row, col, marked, autoComplete } = req.body || {};
  if (requestedUserId && String(requestedUserId) !== session.user.id) {
    return res.status(403).json({ error: 'Unauthorized user ID spoofing rejected.' });
  }
  const effectiveUserId = session.user.id;

  const card = cardsMap.get(cardId);
  if (!card) {
    return res.status(404).json({ error: 'Card not found.' });
  }

  if (card.userId !== effectiveUserId) {
    return res.status(403).json({ error: 'Unauthorized to mark another user’s card.' });
  }

  if (card.isBlocked) {
    return res.status(403).json({ error: 'Cannot mark or unmark a blocked card.' });
  }

  if (row === 2 && col === 2) {
    card.marked[2][2] = true;
    return res.json({ success: true, card, syncedCards: [] });
  }

  const syncedCards: BingoCard[] = [];

  if (row >= 0 && row < 5 && col >= 0 && col < 5) {
    const num = card.matrix[row][col];
    card.marked[row][col] = Boolean(marked);

    if (autoComplete && typeof num === 'number') {
      const todayStr = getLocalDateString();
      for (const otherCard of getUserCardsList(card.userId)) {
        if (
          otherCard.id !== card.id &&
          otherCard.gameId === currentGame.id &&
          otherCard.isRegistered &&
          !otherCard.isBlocked &&
          !otherCard.isArchived &&
          otherCard.cardDateString === todayStr
        ) {
          let cardModified = false;
          for (let r = 0; r < 5; r++) {
            for (let c = 0; c < 5; c++) {
              if (otherCard.matrix[r][c] === num) {
                otherCard.marked[r][c] = Boolean(marked);
                cardModified = true;
              }
            }
          }
          if (cardModified) {
            syncedCards.push(otherCard);
          }
        }
      }
    }
  }

  saveStateToDisk();

  res.json({
    success: true,
    card,
    syncedCards,
    markedNumber: card.matrix[row]?.[col],
    isMarked: Boolean(marked),
  });
});

// Batched card cell mark endpoint (reduces per-cell HTTP bursts when Auto-Complete marks multiple cards)
app.post('/api/game/cards/mark-batch', (req: Request, res: Response) => {
  const session = authenticateRequest(req);
  if (!session.authenticated || !session.user) {
    return res.status(session.statusCode || 401).json({ error: session.error || 'Authentication required to mark cards.' });
  }
  const updates = Array.isArray(req.body?.updates) ? req.body.updates : null;
  if (!updates || updates.length === 0) {
    return res.status(400).json({ error: 'updates array is required.' });
  }
  if (updates.length > 250) {
    return res.status(400).json({ error: 'Batch update limit exceeded (max 250 cells per batch).' });
  }

  const effectiveUserId = session.user.id;
  const touchedCards = new Map<string, BingoCard>();
  let appliedCount = 0;

  for (const item of updates) {
    if (!item || typeof item !== 'object') continue;
    const cardId = typeof item.cardId === 'string' ? item.cardId : '';
    const row = Number(item.row);
    const col = Number(item.col);
    const marked = Boolean(item.marked);
    if (!cardId || !Number.isInteger(row) || !Number.isInteger(col) || row < 0 || row >= 5 || col < 0 || col >= 5) {
      continue;
    }
    const card = cardsMap.get(cardId);
    if (!card || card.userId !== effectiveUserId || card.isBlocked) {
      continue;
    }
    if (row === 2 && col === 2) {
      card.marked[2][2] = true;
    } else {
      card.marked[row][col] = marked;
    }
    touchedCards.set(card.id, card);
    appliedCount += 1;
  }

  if (appliedCount > 0) {
    saveStateToDisk();
  }

  return res.json({
    success: true,
    appliedCount,
    cards: Array.from(touchedCards.values()),
  });
});

// PART 6 (A): Clear player's marked numbers on their own cards
app.post('/api/game/cards/clear-marks', (req: Request, res: Response) => {
  const session = authenticateRequest(req);
  if (!session.authenticated || !session.user) {
    return res.status(session.statusCode || 401).json({ error: session.error || 'Authentication required.' });
  }
  if (req.body?.userId && String(req.body.userId) !== session.user.id) {
    return res.status(403).json({ error: 'Unauthorized user ID spoofing rejected.' });
  }
  const userId = session.user.id;

  let clearedCount = 0;
  for (const card of getUserCardsList(userId)) {
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        card.marked[r][c] = r === 2 && c === 2;
      }
    }
    clearedCount++;
  }

  saveStateToDisk();
  res.json({ success: true, message: `Cleared markings on ${clearedCount} card(s).` });
});

// Stage 1: Host Game Setup (RBAC Protected, Strict Validation, Locked when Registration Opens)
app.post('/api/game/setup', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  // Reject configuration if setup is locked or if game is not in setup/next_game state
  if (currentGame.isRuleLocked || (currentGame.status !== 'next_game' && currentGame.status !== 'setup')) {
    return res.status(400).json({
      error: 'Game setup is locked because registration has opened.',
    });
  }

  const {
    title,
    gameCode,
    activeWinningRule,
    individualPrize,
    totalPrizePool,
    entryPrice,
    autoCallIntervalSeconds,
  } = req.body;

  const validRules: WinningPattern[] = [
    'horizontal_line',
    'vertical_line',
    'diagonal_line',
    'four_corners',
    'blackout',
  ];

  if (!activeWinningRule || activeWinningRule === 'not_set' || !validRules.includes(activeWinningRule)) {
    return res.status(400).json({
      error: `A valid winning rule must be selected: ${validRules.join(', ')}`,
    });
  }

  if (!title || !String(title).trim()) {
    return res.status(400).json({ error: 'Championship game title is required.' });
  }

  if (!gameCode || !String(gameCode).trim()) {
    return res.status(400).json({ error: 'Unique game code is required.' });
  }

  const totalPrizeNum = parseFloat(totalPrizePool);
  if (isNaN(totalPrizeNum) || totalPrizeNum < 0) {
    return res.status(400).json({ error: 'Total prize pool must be a valid number (0 or greater).' });
  }

  const individualPrizeNum =
    individualPrize !== undefined && !isNaN(parseFloat(individualPrize))
      ? parseFloat(individualPrize)
      : totalPrizeNum;

  currentGame.title = String(title).trim();
  currentGame.gameCode = String(gameCode).trim().toUpperCase();
  currentGame.activeWinningRule = activeWinningRule;
  currentGame.individualPrize = individualPrizeNum;
  currentGame.totalPrizePool = totalPrizeNum;
  if (entryPrice !== undefined) {
    const parsedEntry = Number(entryPrice);
    if (!Number.isFinite(parsedEntry) || parsedEntry < 0) {
      return res.status(400).json({ error: 'Entry price must be a valid non-negative number.' });
    }
    currentGame.entryPrice = roundMoney(parsedEntry);
  }
  if (autoCallIntervalSeconds) {
    const sec = parseInt(autoCallIntervalSeconds, 10);
    if (sec >= 5 && sec <= 15) {
      currentGame.autoCallIntervalSeconds = sec;
    }
  }

  currentGame.prizes = [
    {
      category: WINNING_RULE_LABELS[activeWinningRule] || 'Championship Prize',
      amount: totalPrizeNum,
      pattern: activeWinningRule,
    },
  ];

  currentGame.status = 'setup';
  currentGame.isRuleLocked = false;
  currentGame.registrationOpen = false;

  logAuditEvent(
    auth.caller!.id,
    auth.caller!.displayName,
    auth.caller!.role,
    'GAME_CONFIGURED',
    'game',
    currentGame.id,
    `Configured ${currentGame.title} (${currentGame.gameCode}) with ${WINNING_RULE_LABELS[activeWinningRule]} rule. Total prize: $${totalPrizeNum}, Individual prize: $${individualPrizeNum}`,
    'info'
  );

  saveStateToDisk();
  broadcastEvent('GAME_UPDATED', currentGame);
  res.json({ success: true, game: currentGame });
});

// Stage 2: Open Registration (Locks configuration & enables card registrations)
app.post('/api/game/registration/open', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  // Prevent opening registration while countdown, gameplay, or winner review is underway
  const activePlayStatuses = [
    'starting_countdown',
    'pre_game_countdown',
    'running',
    'in_progress',
    'paused',
    'claim_review',
    'checking_winners',
  ];
  if (activePlayStatuses.includes(currentGame.status)) {
    return res.status(400).json({
      error: 'Cannot open registration while game countdown, gameplay, or winner verification is active.',
    });
  }

  // If previous game was stopped or completed, reset session state cleanly for new round
  if (
    currentGame.status === 'stopped' ||
    currentGame.status === 'game_completed' ||
    currentGame.status === 'completed'
  ) {
    clearAllGameTimers();
    stopAutoCaller();
    currentGame.calledNumbers = [];
    currentGame.currentNumber = null;
    currentGame.winners = [];
    currentGame.blockedCards = [];
    currentGame.claimWindowActive = false;
    currentGame.claimWindowDeadline = undefined;
    currentGame.countdownDeadline = undefined;
    currentGame.numberCallingStartTimestamp = undefined;
    registrationsMap.clear();
  }

  // If setup payload was provided in request, apply it immediately
  if (req.body && (req.body.title || req.body.activeWinningRule || req.body.totalPrizePool !== undefined)) {
    const { title, gameCode, activeWinningRule, individualPrize, totalPrizePool, entryPrice, autoCallIntervalSeconds } = req.body;
    if (title) currentGame.title = String(title).trim();
    if (gameCode) currentGame.gameCode = String(gameCode).trim().toUpperCase();
    if (activeWinningRule && activeWinningRule !== 'not_set') currentGame.activeWinningRule = activeWinningRule;
    if (totalPrizePool !== undefined) {
      const parsedPool = parseFloat(totalPrizePool);
      if (!isNaN(parsedPool) && parsedPool >= 0) {
        currentGame.totalPrizePool = parsedPool;
        currentGame.individualPrize = parsedPool;
      }
    }
    if (individualPrize !== undefined) {
      const parsedInd = parseFloat(individualPrize);
      if (!isNaN(parsedInd) && parsedInd >= 0) {
        currentGame.individualPrize = parsedInd;
      }
    }
    if (entryPrice !== undefined) {
      const parsedEntry = Number(entryPrice);
      if (Number.isFinite(parsedEntry) && parsedEntry >= 0) {
        currentGame.entryPrice = roundMoney(parsedEntry);
      }
    }
    if (autoCallIntervalSeconds) currentGame.autoCallIntervalSeconds = parseInt(autoCallIntervalSeconds, 10) || 7;
  }

  // Supply safe defaults if somehow still not set (Never override host's configured prize pool)
  if (!currentGame.title) currentGame.title = '75-Ball Bingo';
  if (!currentGame.gameCode) currentGame.gameCode = generateGameCode();
  if (!currentGame.activeWinningRule || currentGame.activeWinningRule === 'not_set') currentGame.activeWinningRule = 'horizontal_line';
  if (currentGame.totalPrizePool === undefined || isNaN(currentGame.totalPrizePool) || currentGame.totalPrizePool < 0) {
    currentGame.totalPrizePool = 0;
  }
  currentGame.individualPrize = currentGame.totalPrizePool;

  currentGame.status = 'registration_open';
  currentGame.registrationOpen = true;
  currentGame.isRuleLocked = true; // Lock setup modifications once registration opens!

  currentGame.announcements = ['registration opened'];

  logAuditEvent(
    auth.caller!.id,
    auth.caller!.displayName,
    auth.caller!.role,
    'REGISTRATION_OPENED',
    'game',
    currentGame.id,
    `Card registration opened for ${currentGame.gameCode}. Setup locked.`,
    'info'
  );

  saveStateToDisk();
  broadcastEvent('GAME_UPDATED', currentGame);
  res.json({ success: true, status: currentGame.status, registrationOpen: true, game: currentGame });
});

// Stage 4: Close Registration (Transitions to registration_closed, rejects new registrations)
app.post('/api/game/registration/close', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  currentGame.status = 'registration_closed';
  currentGame.registrationOpen = false;

  currentGame.announcements = ['registration closed'];

  logAuditEvent(
    auth.caller!.id,
    auth.caller!.displayName,
    auth.caller!.role,
    'REGISTRATION_CLOSED',
    'game',
    currentGame.id,
    `Card registration closed for ${currentGame.gameCode}.`,
    'info'
  );

  saveStateToDisk();
  broadcastEvent('GAME_UPDATED', currentGame);
  res.json({ success: true, status: currentGame.status, registrationOpen: false, game: currentGame });
});

// Legacy Toggle Registration for backward compatibility
app.post('/api/game/registration/toggle', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  const { open } = req.body;
  if (open) {
    if (currentGame.activeWinningRule === 'not_set' || !currentGame.title || !currentGame.gameCode) {
      return res.status(400).json({ error: 'Cannot open registration: Game setup incomplete.' });
    }
    currentGame.status = 'registration_open';
    currentGame.registrationOpen = true;
    currentGame.isRuleLocked = true;
  } else {
    currentGame.status = 'registration_closed';
    currentGame.registrationOpen = false;
  }

  currentGame.announcements.unshift(
    currentGame.registrationOpen ? 'Registration is now OPEN.' : 'Registration is now CLOSED.'
  );

  saveStateToDisk();
  broadcastEvent('GAME_UPDATED', currentGame);
  res.json({ success: true, registrationOpen: currentGame.registrationOpen, status: currentGame.status });
});

// Stage 5: Start Game (Available only when configured AND registration is closed)
app.post('/api/game/start', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  // State prerequisite validations
  if (currentGame.status === 'starting_countdown' || currentGame.status === 'pre_game_countdown') {
    return res.status(400).json({ error: 'Pre-game 15-second countdown is already underway.' });
  }

  const { forceRestart } = req.body || {};
  if ((currentGame.status === 'running' || currentGame.status === 'in_progress') && !forceRestart) {
    return res.status(400).json({
      error: 'Game is already in progress. If you wish to restart the round, please click Reset Game or use Force Restart.',
    });
  }

  if (currentGame.status !== 'registration_closed' && !forceRestart) {
    if (currentGame.status === 'registration_open') {
      return res.status(400).json({
        error: 'Registration must be closed before starting the game. Please click Close Registration first.',
      });
    }
    if (currentGame.status === 'next_game' || currentGame.activeWinningRule === 'not_set') {
      return res.status(400).json({
        error: 'Cannot start game. Please configure the game and complete registration first.',
      });
    }
  }

  clearAllGameTimers();

  // Reset round state
  currentGame.calledNumbers = [];
  currentGame.currentNumber = null;
  currentGame.winners = [];
  currentGame.blockedCards = [];
  currentGame.claimWindowActive = false;
  currentGame.claimWindowDeadline = undefined;
  currentGame.completionDeadline = undefined;

  // Atomically change to starting_countdown
  currentGame.status = 'starting_countdown';
  currentGame.registrationOpen = false;
  currentGame.isRuleLocked = true;
  const countdownDeadline = Date.now() + 15000;
  currentGame.countdownDeadline = countdownDeadline;

  currentGame.announcements = ['Game is starting ..'];

  logAuditEvent(
    auth.caller!.id,
    auth.caller!.displayName,
    auth.caller!.role,
    'GAME_STARTING_COUNTDOWN',
    'game',
    currentGame.id,
    `15-second countdown started for ${currentGame.gameCode}.`,
    'info'
  );

  saveStateToDisk();

  broadcastEvent('PRE_GAME_COUNTDOWN', {
    countdownDeadline,
    game: currentGame,
  });
  broadcastEvent('GAME_UPDATED', currentGame);

  // 15-Second Server-Side Countdown
  countdownTimer = setTimeout(() => {
    countdownTimer = null;
    currentGame.countdownDeadline = undefined;
    currentGame.status = 'running';
    currentGame.startTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    currentGame.numberCallingStartTimestamp = Date.now() + 5000;

    currentGame.announcements = ['Game is starting ..'];

    broadcastEvent('GAME_STARTED', {
      numberCallingStartTimestamp: currentGame.numberCallingStartTimestamp,
      game: currentGame,
    });
    broadcastEvent('GAME_UPDATED', currentGame);
    dispatchPushNotificationBroadcast({
      title: `Bingo Round ${currentGame.gameCode} Started`,
      body: `Number calling begins in 5 seconds!`,
      data: { type: 'GAME_STARTED', gameId: currentGame.id, gameCode: currentGame.gameCode },
    });

    // 5-Second Delay before first number call
    postCountdownDelayTimer = setTimeout(() => {
      postCountdownDelayTimer = null;
      currentGame.numberCallingStartTimestamp = undefined;

      // Start automatic caller
      startAutoCaller(currentGame.autoCallIntervalSeconds || 7);
      currentGame.announcements = ['Game is playing'];
      broadcastEvent('GAME_UPDATED', currentGame);
      // Immediately call first number
      callNextAuthoritativeNumber();
    }, 5000);
  }, 15000);

  res.json({
    success: true,
    message: 'The game is starting in 15 seconds, get ready!',
    countdownDeadline,
    game: currentGame,
  });
});

// Dedicated Round-Level Stop Bingo (Halts gameplay, stops calling timers, preserves cards & claims)
app.post('/api/game/stop', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  clearAllGameTimers();
  stopAutoCaller();

  currentGame.status = 'stopped';
  currentGame.autoCallActive = false;
  currentGame.countdownDeadline = undefined;
  currentGame.numberCallingStartTimestamp = undefined;
  currentGame.claimWindowActive = false;
  currentGame.claimWindowDeadline = undefined;
  currentGame.announcements = ['Game stopped'];

  logAuditEvent(
    auth.caller!.id,
    auth.caller!.displayName,
    auth.caller!.role,
    'GAME_STOPPED',
    'game',
    currentGame.id,
    'Active game round stopped by host. Calling halted.',
    'warning'
  );

  saveStateToDisk();
  broadcastEvent('GAME_STOPPED', currentGame);
  broadcastEvent('GAME_UPDATED', currentGame);
  res.json({ success: true, status: 'stopped', game: currentGame });
});

// Dedicated Round-Level Resume Bingo
app.post('/api/game/resume', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  if (isBingoSuspended) {
    return res.status(503).json({ error: 'Bingo games are currently suspended by the administrator. Start Bingo to resume service.' });
  }

  if (currentGame.status !== 'paused' && currentGame.status !== 'stopped') {
    return res.status(400).json({ error: 'Only paused or stopped games can be resumed.' });
  }

  currentGame.status = 'running';
  currentGame.announcements = ['Game resumed'];

  logAuditEvent(
    auth.caller!.id,
    auth.caller!.displayName,
    auth.caller!.role,
    'GAME_RESUMED',
    'game',
    currentGame.id,
    'Game gameplay resumed by host.',
    'info'
  );

  // Resume auto-calling
  startAutoCaller(currentGame.autoCallIntervalSeconds || 7);

  saveStateToDisk();
  broadcastEvent('GAME_RESUMED', currentGame);
  broadcastEvent('GAME_UPDATED', currentGame);
  res.json({ success: true, game: currentGame });
});

// Cancel countdown or active game (Host only)
app.post('/api/game/cancel', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  clearAllGameTimers();
  currentGame.status = 'cancelled';
  currentGame.registrationOpen = false;
  currentGame.countdownDeadline = undefined;
  currentGame.claimWindowActive = false;
  currentGame.claimWindowDeadline = undefined;
  currentGame.announcements.unshift('Game was cancelled by the host.');

  broadcastEvent('GAME_UPDATED', currentGame);
  res.json({ success: true, game: currentGame });
});

// Host: Manual call 1 number
app.post('/api/game/call-number', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  if (currentGame.status === 'starting_countdown' || currentGame.status === 'pre_game_countdown') {
    if (countdownTimer) {
      clearTimeout(countdownTimer);
      countdownTimer = null;
    }
    if (postCountdownDelayTimer) {
      clearTimeout(postCountdownDelayTimer);
      postCountdownDelayTimer = null;
    }
    currentGame.countdownDeadline = undefined;
    currentGame.numberCallingStartTimestamp = undefined;
    currentGame.status = 'running';
    currentGame.startTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  if (currentGame.status !== 'in_progress' && currentGame.status !== 'running') {
    return res.status(400).json({ error: 'Cannot call number. Game is not in progress.' });
  }

  let ball: BingoBall | null = null;
  const specifiedNum = parseInt(req.body?.number, 10);
  if (!isNaN(specifiedNum) && specifiedNum >= 1 && specifiedNum <= 75) {
    const calledSet = new Set(currentGame.calledNumbers.map((b) => b.number));
    if (!calledSet.has(specifiedNum)) {
      ball = createBall(specifiedNum, currentGame.calledNumbers.length + 1);
      currentGame.calledNumbers.push(ball);
      currentGame.currentNumber = ball;
      saveStateToDisk();
      broadcastEvent('NUMBER_CALLED', {
        ball,
        gameId: currentGame.id,
        status: currentGame.status,
        calledCount: currentGame.calledNumbers.length,
        currentNumber: ball,
      });
    }
  }

  if (!ball) {
    ball = callNextAuthoritativeNumber();
  }

  if (!ball) {
    return res.status(400).json({ error: 'Cannot call number. No remaining balls or game completed.' });
  }
  res.json({ success: true, ball, game: currentGame });
});

// Host: Auto-caller toggle
app.post('/api/game/auto-call', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  const { active, intervalSeconds } = req.body;
  if (active) {
    if (currentGame.status === 'starting_countdown' || currentGame.status === 'pre_game_countdown') {
      if (countdownTimer) {
        clearTimeout(countdownTimer);
        countdownTimer = null;
      }
      if (postCountdownDelayTimer) {
        clearTimeout(postCountdownDelayTimer);
        postCountdownDelayTimer = null;
      }
      currentGame.countdownDeadline = undefined;
      currentGame.numberCallingStartTimestamp = undefined;
      currentGame.status = 'running';
      currentGame.startTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    startAutoCaller(intervalSeconds || currentGame.autoCallIntervalSeconds || 7);
  } else {
    stopAutoCaller();
    broadcastEvent('GAME_UPDATED', currentGame);
  }
  res.json({ success: true, autoCallActive: currentGame.autoCallActive });
});

// PART 4: 15-SECOND WINNER CLAIM WINDOW & MULTIPLE WINNERS
app.post('/api/game/claim', (req: Request, res: Response) => {
  const session = authenticateRequest(req);
  if (!session.authenticated || !session.user) {
    return res.status(session.statusCode || 401).json({
      success: false,
      reason: session.error || 'Authentication required to submit a Bingo claim.',
    });
  }
  const { cardId, userId: requestedUserId, autoComplete, clientMarked } = req.body || {};
  if (requestedUserId && String(requestedUserId) !== session.user.id) {
    return res.status(403).json({ success: false, reason: 'Unauthorized user ID spoofing rejected.' });
  }
  const userId = session.user.id;
  const userName = session.user.displayName;

  // 0. Check global service suspension
  if (isBingoSuspended) {
    return res.status(503).json({
      success: false,
      reason: 'Bingo games are currently suspended by the administrator.',
      message: 'Bingo games are currently suspended by the administrator.',
    });
  }

  // 1. Confirm game is in progress or in claim window
  const activePlayStatuses = ['in_progress', 'running', 'checking_winners', 'claim_review'];
  if (!activePlayStatuses.includes(currentGame.status)) {
    return res.status(400).json({
      success: false,
      retryable: true,
      reason: 'Bingo claims can only be submitted while the game is active or during the 15-second claim window.',
    });
  }

  const claimLockKey = `${currentGame.id}:${String(cardId)}`;
  if (inFlightCardClaims.has(claimLockKey)) {
    return res.status(409).json({
      success: false,
      reason: 'A Bingo claim for this card is already being processed.',
    });
  }
  inFlightCardClaims.add(claimLockKey);
  try {
    // 2. Fetch and authenticate card
    const card = cardsMap.get(cardId);
    if (!card) {
      return res.status(404).json({ success: false, reason: 'Card not found in active game session.' });
    }
    if (card.userId !== userId) {
      return res.status(403).json({ success: false, reason: 'You cannot claim Bingo with another player’s card.' });
    }

    // 3. Check registration for the CURRENT game
    const regKey = getRegKey(currentGame.id, cardId);
    const isRegisteredForCurrentGame = registrationsMap.has(regKey);
    if (!isRegisteredForCurrentGame) {
      return res.status(403).json({
        success: false,
        reason: 'This card was never registered for this game session and is not eligible to claim Bingo.',
      });
    }

    // 4. Confirm card is not blocked in the current game
    const isBlockedInCurrentGame = currentGame.blockedCards.some((b) => b.cardId === cardId);
    if (isBlockedInCurrentGame) {
      return res.status(403).json({
        success: false,
        reason: 'Card is blocked.',
        message: 'Card is blocked.',
      });
    }

    // 5. Prevent duplicate winning submissions for the same card in this game
    const alreadyWon = currentGame.winners.some((w) => w.cardId === cardId);
    if (alreadyWon) {
      return res.json({
        success: true,
        alreadyConfirmed: true,
        message: `Card ${cardId} has already been verified and recorded as an official winner.`,
      });
    }

  // 6. Root-cause fix for marking persistence lag & race condition:
  // Authoritatively reconcile client marks with official called numbers
  const officialNums = currentGame.calledNumbers.map((b) => b.number);
  const calledSet = new Set(officialNums);

  if (Array.isArray(clientMarked) && clientMarked.length === 5) {
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        if (r === 2 && c === 2) {
          card.marked[r][c] = true;
        } else if (clientMarked[r]?.[c]) {
          const val = card.matrix[r][c];
          if (typeof val === 'number' && calledSet.has(val)) {
            card.marked[r][c] = true;
          }
        }
      }
    }
  }

  // In Auto Complete mode, ensure any called numbers on the card that player marked on any card are synced
  if (autoComplete) {
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        const val = card.matrix[r][c];
        if (r === 2 && c === 2) {
          card.marked[r][c] = true;
        } else if (typeof val === 'number' && calledSet.has(val) && clientMarked?.[r]?.[c]) {
          card.marked[r][c] = true;
        }
      }
    }
  }

  // Ensure center FREE space is always marked
  card.marked[2][2] = true;

  // 7. Authoritative automated validation
  const activeRule = currentGame.activeWinningRule;
  const isAutoComplete = Boolean(autoComplete);

  const verification = verifyClaimAuthoritative(card, officialNums, activeRule, isAutoComplete, clientMarked);

  // If the card fails automatic verification (false claim):
  // Do NOT start checking winning cards, do NOT halt calling, do NOT open claim window.
  // Instead, block the card for false Bingo claim.
  if (!verification.valid) {
    card.isBlocked = true;
    card.blockReason = verification.reason || 'False Bingo claim';

    const blockedRecord: BlockedCard = {
      cardId: card.id,
      gameId: currentGame.id,
      userId: card.userId,
      reason: card.blockReason,
      status: 'blocked',
      blockedAt: Date.now(),
      blockedBy: 'System Auto-Verification',
    };

    currentGame.blockedCards = currentGame.blockedCards.filter((b) => b.cardId !== card.id);
    currentGame.blockedCards.push(blockedRecord);

    const falseClaimRecord: BingoClaim = {
      id: `claim-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      gameId: currentGame.id,
      gameCode: currentGame.gameCode,
      cardId,
      userId,
      userName: userName || (users.get(userId)?.displayName) || 'Player',
      pattern: activeRule,
      status: 'rejected',
      prizeCategory: WINNING_RULE_LABELS[activeRule] || 'Championship Prize',
      prizeAmount: currentGame.totalPrizePool,
      submittedAt: Date.now(),
      verifiedAt: Date.now(),
      rejectionReason: `False claim blocked: ${verification.reason}`,
      cardMatrix: card.matrix,
      cardMarked: card.marked,
      calledNumbersAtClaim: officialNums,
      autoVerification: {
        valid: false,
        reason: verification.reason,
        diagnostics: verification.diagnostics,
      },
    };
    claims.unshift(falseClaimRecord);

    logAuditEvent(
      userId,
      falseClaimRecord.userName,
      'player',
      'FALSE_CLAIM_BLOCKED',
      'card',
      cardId,
      `False Bingo claim on Card ${cardId}. Card blocked. Reason: ${verification.reason}. Number calling continues uninterrupted.`,
      'warning'
    );

    saveStateToDisk();

    // Broadcast card blocked and claim record to admin, without halting game or starting claim window
    broadcastEvent('CARD_BLOCKED', { cardId: card.id, reason: card.blockReason, blockedCard: blockedRecord, game: currentGame });
    broadcastEvent('CLAIM_UPDATED', { claim: falseClaimRecord, game: currentGame });
    broadcastEvent('GAME_UPDATED', currentGame);

    return res.status(400).json({
      success: false,
      isBlocked: true,
      status: 'blocked',
      error: `False Bingo claim! Card ${card.id} has been blocked. ${verification.reason}`,
      reason: `False Bingo claim! Card ${card.id} has been blocked. ${verification.reason}`,
      autoVerification: {
        valid: false,
        reason: verification.reason,
        diagnostics: verification.diagnostics,
      },
    });
  }

  // Check if this card already has a pending or approved claim in this game
  const existingPendingClaim = claims.find(
    (c) => c.cardId === cardId && c.gameId === currentGame.id && (c.status === 'pending' || c.status === 'approved')
  );
  if (existingPendingClaim) {
    return res.json({
      success: true,
      pending: true,
      message: 'Your Bingo claim for this card is already being reviewed by the tournament host.',
      claim: existingPendingClaim,
      claimWindowDeadline: currentGame.claimWindowDeadline,
    });
  }

  // The card satisfies everything! The checking process proceeds:
  const claimRecord: BingoClaim = {
    id: `claim-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    gameId: currentGame.id,
    gameCode: currentGame.gameCode,
    cardId,
    userId,
    userName: userName || (users.get(userId)?.displayName) || 'Player',
    pattern: activeRule,
    status: 'pending', // Pending Verification by Admin
    prizeCategory: WINNING_RULE_LABELS[activeRule] || 'Championship Prize',
    prizeAmount: currentGame.totalPrizePool,
    submittedAt: Date.now(),
    cardMatrix: card.matrix,
    cardMarked: card.marked,
    calledNumbersAtClaim: officialNums,
    autoVerification: {
      valid: true,
      reason: verification.reason,
      diagnostics: verification.diagnostics,
      winningCoordinates: verification.winningCoordinates,
      winningPatternName: verification.winningPatternName,
    },
  };
  claims.unshift(claimRecord);

  // Halt number calling immediately
  stopAutoCaller();

  // Status changes to checking_winners ("Checking Winning Cards")
  currentGame.status = 'checking_winners';

  // 15-Second Claim Window for other players to submit claims
  if (!currentGame.claimWindowActive) {
    currentGame.claimWindowActive = true;
    const claimDeadline = Date.now() + 15000;
    currentGame.claimWindowDeadline = claimDeadline;

    currentGame.announcements = [
      'Bingo claimed, bingo claim window will be closed in 15 seconds'
    ];

    broadcastEvent('CLAIM_WINDOW_STARTED', {
      claimWindowDeadline: claimDeadline,
      claim: claimRecord,
      game: currentGame,
    });

    if (claimWindowTimer) clearTimeout(claimWindowTimer);
    claimWindowTimer = setTimeout(() => {
      claimWindowTimer = null;
      currentGame.claimWindowActive = false;
      currentGame.claimWindowDeadline = undefined;
      saveStateToDisk();
      broadcastEvent('CLAIM_WINDOW_ENDED', { game: currentGame });
      broadcastEvent('GAME_UPDATED', currentGame);
    }, 15000);
  } else {
    currentGame.announcements = [
      'Bingo claimed, bingo claim window will be closed in 15 seconds'
    ];
  }

  logAuditEvent(
    userId,
    claimRecord.userName,
    'player',
    'CLAIM_SUBMITTED',
    'claim',
    claimRecord.id,
    `Valid claim submitted for Card ${cardId}. Auto-verification: PASSED. Checking winning cards started. Awaiting admin review.`,
    'info'
  );

  saveStateToDisk();

  broadcastEvent('CLAIM_SUBMITTED', { claim: claimRecord, game: currentGame });
  broadcastEvent('GAME_UPDATED', currentGame);

    return res.json({
      success: true,
      message: 'Bingo claim verified! System automatic verification passed. Game status changed to Checking Winning Cards. Awaiting administrator review.',
      claim: claimRecord,
      autoVerification: claimRecord.autoVerification,
      claimWindowDeadline: currentGame.claimWindowDeadline,
    });
  } finally {
    inFlightCardClaims.delete(claimLockKey);
  }
});

// Host: Block card manually
app.post('/api/game/block-card', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  const { cardId, reason, blockedBy } = req.body;
  const card = cardsMap.get(cardId);
  if (!card) {
    return res.status(404).json({ error: 'Card not found.' });
  }

  card.isBlocked = true;
  card.blockReason = reason || 'Administrative action';

  const blockedRecord: BlockedCard = {
    cardId,
    gameId: currentGame.id,
    userId: card.userId,
    reason: card.blockReason || 'Administrative action',
    status: 'blocked',
    blockedAt: Date.now(),
    blockedBy: blockedBy || auth.caller?.displayName || 'Host Alice',
  };

  currentGame.blockedCards = currentGame.blockedCards.filter((b) => b.cardId !== cardId);
  currentGame.blockedCards.push(blockedRecord);

  saveStateToDisk();

  broadcastEvent('CARD_BLOCKED', { blockedCard: blockedRecord, game: currentGame });
  res.json({ success: true, blockedCard: blockedRecord });
});

// Host: Unblock card
app.post('/api/game/unblock-card', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  const { cardId } = req.body;
  const card = cardsMap.get(cardId);
  if (card) {
    card.isBlocked = false;
    delete card.blockReason;
  }

  currentGame.blockedCards = currentGame.blockedCards.filter((b) => b.cardId !== cardId);

  saveStateToDisk();

  broadcastEvent('GAME_UPDATED', currentGame);
  res.json({ success: true, cardId });
});

// Host: Authorized, auditable cancellation or reset process for rule corrections
app.post('/api/game/reset', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  clearAllGameTimers();
  stopAutoCaller();

  const { title, gameCode, activeWinningRule, entryPrice, totalPrizePool, individualPrize, autoCallIntervalSeconds, reason } = req.body || {};
  const isRuleCorrection = Boolean(currentGame.isRuleLocked || currentGame.registrationOpen);

  logAuditEvent(
    auth.caller!.id,
    auth.caller!.displayName,
    auth.caller!.role,
    isRuleCorrection ? 'GAME_RESET_FOR_CORRECTION' : 'GAME_RESET',
    'game',
    currentGame.id,
    `Game configuration was reset by ${auth.caller?.displayName}${reason ? ` (${reason})` : ''}. All registrations cleared and configuration unlocked.`,
    isRuleCorrection ? 'warning' : 'info'
  );

  // Clear active registrations for new game session
  registrationsMap.clear();
  cardsMap.forEach((c) => {
    c.isRegistered = false;
    c.isBlocked = false;
    delete c.blockReason;
    delete c.gameId;
    delete c.gameCode;
  });

  const nextGameCode = gameCode || generateGameCode();
  const hasConfig = Boolean(activeWinningRule && activeWinningRule !== 'not_set');

  currentGame = {
    id: `game-${Date.now()}`,
    gameCode: nextGameCode,
    title: '75-Ball Bingo',
    gameType: '75-Ball Classic',
    status: hasConfig ? 'setup' : 'next_game',
    activeWinningRule: activeWinningRule || 'not_set',
    isRuleLocked: false,
    registrationOpen: false,
    startTime: 'TBD',
    entryPrice:
      entryPrice !== undefined && Number.isFinite(Number(entryPrice)) && Number(entryPrice) >= 0
        ? roundMoney(Number(entryPrice))
        : 1.0,
    individualPrize: individualPrize !== undefined ? parseFloat(individualPrize) || 0 : 0,
    totalPrizePool: totalPrizePool !== undefined ? parseFloat(totalPrizePool) || 0 : 0,
    prizes: hasConfig
      ? [
          {
            category: WINNING_RULE_LABELS[activeWinningRule as WinningPattern] || 'Championship Prize',
            amount: totalPrizePool || 0,
            pattern: activeWinningRule,
          },
        ]
      : [],
    registeredPlayersCount: 0,
    hostName: auth.caller?.displayName || 'Host Alice',
    hostId: auth.caller?.id || 'usr-host-1',
    announcements: [
      'Game reset',
    ],
    calledNumbers: [],
    currentNumber: null,
    blockedCards: [],
    winners: [],
    autoCallActive: false,
    autoCallIntervalSeconds: autoCallIntervalSeconds || 7,
    maxCardsPerPlayer: 10,
    countdownDeadline: undefined,
    claimWindowDeadline: undefined,
    claimWindowActive: false,
  };

  saveStateToDisk();

  broadcastEvent('GAME_RESET', currentGame);
  broadcastEvent('GAME_UPDATED', currentGame);
  res.json({ success: true, game: currentGame });
});

let cachedFindExistingUserStmt: ReturnType<typeof sqliteDb.prepare> | null = null;

// Authentication endpoints (async scrypt password verification + SQLite-backed session tokens + rate limiting)
app.post('/api/auth/login', authRateLimiter, async (req: Request, res: Response) => {
  try {
    const rawIdentifier = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!rawIdentifier || !rawPassword) {
      return res.status(400).json({ error: 'Username/Email and password are required.' });
    }
    if (rawIdentifier.length > 120 || rawPassword.length > 128) {
      return res.status(400).json({ error: 'Invalid credentials format.' });
    }

    const dbUser = measureDbOp('auth.getUserByIdentifier', () => getUserByIdentifier(rawIdentifier));
    if (!dbUser) {
      return res.status(401).json({ error: 'Invalid username/email or password.' });
    }

    const now = Date.now();
    if (dbUser.locked_until && now < Number(dbUser.locked_until)) {
      const retryAfterSec = Math.max(1, Math.ceil((Number(dbUser.locked_until) - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: `Account temporarily locked due to repeated failed sign-in attempts. Try again in ${Math.ceil(retryAfterSec / 60)} minute(s).`,
        retryAfterSeconds: retryAfterSec,
      });
    }

    const accountStatus = dbUser.account_status || 'active';
    if (accountStatus !== 'active') {
      return res.status(403).json({
        error: `Account is currently ${accountStatus}. Contact an administrator for assistance.`,
      });
    }

    const passwordValid = await verifyPasswordAsync(rawPassword, dbUser.password_hash);
    if (!passwordValid) {
      const lockInfo = recordFailedLoginAttempt(dbUser.id);
      if (lockInfo.lockedUntil) {
        return res.status(429).json({
          error: 'Too many failed sign-in attempts. Account temporarily locked for 5 minutes.',
        });
      }
      return res.status(401).json({ error: 'Invalid username/email or password.' });
    }

    resetFailedLoginAttempts(dbUser.id);
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const { token, expiresAt } = measureDbOp('auth.issueAuthToken', () =>
      issueAuthToken(dbUser, {
        ipAddress: forwarded || req.ip || '',
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '',
      })
    );
    const synced = syncUserBalanceFromDb(dbUser.id);
    setSessionCookie(req, res, token);
    return res.json({ success: true, user: synced, token, expiresAt });
  } catch (err) {
    console.error('[Auth] Async login failure:', err);
    return res.status(500).json({ error: 'Authentication service temporarily unavailable.' });
  }
});

app.post('/api/auth/register', authRateLimiter, async (req: Request, res: Response) => {
  try {
    const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const rawDisplayName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!rawUsername || !rawEmail || !rawPassword) {
      return res.status(400).json({ error: 'Username, email, and password are required.' });
    }
    if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(rawUsername)) {
      return res.status(400).json({
        error: 'Username must be 3–32 characters and contain only letters, numbers, underscores, dots, or hyphens.',
      });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) || rawEmail.length > 120) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    if (rawPassword.length < 6 || rawPassword.length > 128) {
      return res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
    }

    if (!cachedFindExistingUserStmt) {
      cachedFindExistingUserStmt = sqliteDb.prepare(
        'SELECT id FROM users WHERE username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE LIMIT 1'
      );
    }
    const existingInDb = measureDbOp('auth.checkDuplicateUser', () =>
      cachedFindExistingUserStmt!.get(rawUsername, rawEmail)
    ) as { id: string } | undefined;
    if (existingInDb) {
      return res.status(409).json({ error: 'A user with this username or email already exists.' });
    }

    const passwordHash = await hashPasswordAsync(rawPassword);
    const newUser: User = {
      id: `usr-${crypto.randomUUID().slice(0, 12)}`,
      username: rawUsername,
      displayName: (rawDisplayName || rawUsername).slice(0, 64),
      email: rawEmail,
      // Public self-registration ALWAYS creates a standard player with zero starting balance
      role: 'player',
      balance: 0,
      stats: { gamesPlayed: 0, bingosWon: 0, cardsPlayed: 0 },
    };

    adminWalletService.syncUserRecord({ ...newUser, passwordHash });
    const synced = syncUserBalanceFromDb(newUser.id) || newUser;
    const dbRow = getUserById(synced.id)!;
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const { token, expiresAt } = issueAuthToken(dbRow, {
      ipAddress: forwarded || req.ip || '',
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '',
    });
    saveStateToDisk();
    setSessionCookie(req, res, token);
    return res.status(201).json({ success: true, user: synced, token, expiresAt });
  } catch (err) {
    console.error('[Auth] Async register failure:', err);
    return res.status(500).json({ error: 'Registration temporarily unavailable.' });
  }
});

app.get('/api/auth/me', (req: Request, res: Response) => {
  const session = authenticateRequest(req);
  if (!session.authenticated || !session.user) {
    if (session.authSource === 'cookie' && session.statusCode === 401) {
      clearSessionCookie(req, res);
    }
    return res.status(session.statusCode || 401).json({ error: session.error || 'Not authenticated' });
  }
  const user = syncUserBalanceFromDb(session.user.id) || session.user;
  return res.json(user);
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  const session = authenticateRequest(req);
  if (session.authenticated && session.jti) {
    revokeSessionByJti(session.jti, 'user_logout');
  }
  clearSessionCookie(req, res);
  return res.json({ success: true, message: 'Signed out securely.' });
});

app.post('/api/auth/change-password', async (req: Request, res: Response) => {
  try {
    const session = authenticateRequest(req);
    if (!session.authenticated || !session.user) {
      return res.status(session.statusCode || 401).json({ error: session.error || 'Authentication required.' });
    }
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current password and new password are required.' });
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({ error: 'New password must be between 6 and 128 characters.' });
    }
    if (currentPassword === newPassword) {
      return res.status(400).json({ error: 'New password must be different from your current password.' });
    }

    const dbUser = getUserById(session.user.id);
    if (!dbUser || !(await verifyPasswordAsync(currentPassword, dbUser.password_hash))) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }

    await updateUserPasswordAndRevokeSessionsAsync(dbUser.id, newPassword, 'user_password_change');
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const { token, expiresAt } = issueAuthToken(dbUser, {
      ipAddress: forwarded || req.ip || '',
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '',
    });
    logAuditEvent(
      dbUser.id,
      dbUser.display_name,
      dbUser.role,
      'PASSWORD_CHANGED',
      'player',
      dbUser.id,
      `User @${dbUser.username} changed their password and rotated active sessions.`,
      'info'
    );
    saveStateToDisk();
    setSessionCookie(req, res, token);
    return res.json({
      success: true,
      message: 'Password updated and previous sessions revoked.',
      token,
      expiresAt,
      user: syncUserBalanceFromDb(dbUser.id) || session.user,
    });
  } catch (err) {
    console.error('[Auth] Async change-password failure:', err);
    return res.status(500).json({ error: 'Unable to update password right now.' });
  }
});

app.post('/api/auth/password-reset/request', authRateLimiter, (req: Request, res: Response) => {
  const identifier = typeof req.body?.usernameOrEmail === 'string' ? req.body.usernameOrEmail.trim() : '';
  if (!identifier) {
    return res.status(400).json({ error: 'Username or email is required.' });
  }
  const dbUser = getUserByIdentifier(identifier);
  if (dbUser) {
    createPasswordResetToken(dbUser.id, 'self_service_request');
    logAuditEvent(
      dbUser.id,
      dbUser.display_name,
      dbUser.role,
      'PASSWORD_RESET_REQUESTED',
      'player',
      dbUser.id,
      `Password reset requested for @${dbUser.username}. Administrator approval or reset code verification required.`,
      'info'
    );
    saveStateToDisk();
  }
  return res.json({
    success: true,
    message:
      'If an account matches that username or email, a password reset request has been recorded. Contact an administrator for your one-time reset code.',
  });
});

app.post('/api/auth/password-reset/confirm', authRateLimiter, (req: Request, res: Response) => {
  const identifier = typeof req.body?.usernameOrEmail === 'string' ? req.body.usernameOrEmail.trim() : '';
  const resetToken = typeof req.body?.resetToken === 'string' ? req.body.resetToken.trim() : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (!identifier || !resetToken || !newPassword) {
    return res.status(400).json({ error: 'Username/email, reset code, and new password are required.' });
  }
  if (newPassword.length < 6 || newPassword.length > 128) {
    return res.status(400).json({ error: 'New password must be between 6 and 128 characters.' });
  }

  const dbUser = getUserByIdentifier(identifier);
  if (!dbUser) {
    return res.status(400).json({ error: 'Invalid or expired password reset token.' });
  }

  const result = consumePasswordResetToken(dbUser.id, resetToken, newPassword);
  if (!result.success) {
    return res.status(400).json({ error: result.error || 'Invalid or expired password reset token.' });
  }

  logAuditEvent(
    dbUser.id,
    dbUser.display_name,
    dbUser.role,
    'PASSWORD_RESET_COMPLETED',
    'player',
    dbUser.id,
    `Password reset completed for @${dbUser.username}; all prior sessions revoked.`,
    'warning'
  );
  saveStateToDisk();
  return res.json({
    success: true,
    message: 'Password reset successfully. Please sign in with your new password.',
  });
});

app.get('/api/auth/sse-ticket', (req: Request, res: Response) => {
  const session = authenticateRequest(req);
  if (!session.authenticated || !session.user) {
    return res.status(session.statusCode || 401).json({ error: session.error || 'Authentication required.' });
  }
  const { ticket, expiresAt } = issueSseTicket(session.user.id, session.user.role);
  return res.json({ ticket, expiresAt });
});

// ==========================================
// ADMIN & HOST CONTROL PANEL API ENDPOINTS
// ==========================================

// Audit Logs Endpoint
app.get('/api/admin/audit-logs', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  const { action, actor, severity, search, limit } = req.query;
  let filtered = [...auditLogs];

  if (action && action !== 'all') {
    filtered = filtered.filter((l) => l.action === action);
  }
  if (actor && actor !== 'all') {
    filtered = filtered.filter((l) => l.actorId === actor || l.actorRole === actor);
  }
  if (severity && severity !== 'all') {
    filtered = filtered.filter((l) => l.severity === severity);
  }
  if (search) {
    const q = String(search).toLowerCase();
    filtered = filtered.filter(
      (l) =>
        l.details.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.actorName.toLowerCase().includes(q) ||
        (l.entityId && l.entityId.toLowerCase().includes(q))
    );
  }

  const max = limit ? Math.min(500, Math.max(1, parseInt(String(limit), 10) || 100)) : 100;
  res.json(filtered.slice(0, max));
});

// Players & Cards Directory for Admin
app.get('/api/admin/players', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  const playerList = Array.from(users.values()).map((u) => {
    const userCards = getUserCardsList(u.id);
    const registeredCount = userCards.filter((c) => c.isRegistered && !c.isBlocked).length;
    const blockedCount = userCards.filter((c) => c.isBlocked).length;
    return {
      ...u,
      cardsCount: userCards.length,
      registeredCardsCount: registeredCount,
      blockedCardsCount: blockedCount,
    };
  });

  res.json(playerList);
});

// Update User Role (Admin only)
app.post('/api/admin/players/update-role', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized || !auth.caller) {
    return res.status(auth.status || 403).json({
      error: auth.error || 'Super Administrator permission required to alter account roles.',
    });
  }

  const { targetUserId, newRole } = req.body || {};
  const validRoles: Array<'player' | 'host' | 'admin'> = ['player', 'host', 'admin'];
  if (!targetUserId || !validRoles.includes(newRole)) {
    return res.status(400).json({ error: 'Valid targetUserId and role (player, host, or admin) are required.' });
  }
  if (targetUserId === auth.caller.id && newRole !== 'admin') {
    return res.status(400).json({ error: 'Cannot remove your own administrator role while signed in.' });
  }

  const targetUser = syncUserBalanceFromDb(targetUserId);
  if (!targetUser) {
    return res.status(404).json({ error: 'Target user not found.' });
  }

  const oldRole = targetUser.role;
  targetUser.role = newRole;
  adminWalletService.syncUserRecord(targetUser);
  if (oldRole !== newRole) {
    revokeAllUserSessions(targetUserId, 'role_updated');
  }
  const syncedTarget = syncUserBalanceFromDb(targetUserId) || targetUser;

  logAuditEvent(
    auth.caller.id,
    auth.caller.displayName,
    auth.caller.role,
    'ROLE_UPDATED',
    'player',
    targetUserId,
    `Changed role for ${syncedTarget.displayName} from ${oldRole} to ${newRole}`,
    'warning'
  );

  saveStateToDisk();
  res.json({ success: true, user: syncedTarget });
});

// ============================================================
// REQUIREMENT: USER MANAGEMENT REST API SUITE
// ============================================================

// List all users with system stats
app.get('/api/admin/users', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  const dbIds = sqliteDb.prepare('SELECT id FROM users ORDER BY created_at ASC').all() as Array<{ id: string }>;
  for (const row of dbIds) {
    syncUserBalanceFromDb(row.id);
  }

  const userList = Array.from(users.values()).map((u) => {
    const userCards = getUserCardsList(u.id);
    const registeredCount = userCards.filter((c) => c.isRegistered && !c.isBlocked).length;
    const blockedCount = userCards.filter((c) => c.isBlocked).length;
    return {
      ...u,
      cardsCount: userCards.length,
      registeredCardsCount: registeredCount,
      blockedCardsCount: blockedCount,
    };
  });

  res.json(userList);
});

// Create new user (Admin only)
app.post('/api/admin/users', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized || !auth.caller) {
    return res.status(auth.status || 403).json({ error: auth.error || 'Super Administrator permission required to create user accounts.' });
  }

  const { username, displayName, email, role, balance, password } = req.body || {};
  if (!username || !String(username).trim()) {
    return res.status(400).json({ error: 'Username is required.' });
  }
  if (!displayName || !String(displayName).trim()) {
    return res.status(400).json({ error: 'Display name is required.' });
  }

  const cleanUsername = String(username).trim().toLowerCase();
  if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(cleanUsername)) {
    return res.status(400).json({ error: 'Username must be 3–32 characters (letters, numbers, _, ., -).' });
  }
  const cleanEmail = email && String(email).trim() ? String(email).trim().toLowerCase() : `${cleanUsername}@bingo.app`;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return res.status(400).json({ error: 'Valid email address is required.' });
  }

  const existingInDb = sqliteDb
    .prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?) LIMIT 1')
    .get(cleanUsername, cleanEmail) as { id: string } | undefined;
  if (existingInDb) {
    return res.status(409).json({ error: `Username "${cleanUsername}" or email "${cleanEmail}" is already taken.` });
  }

  const rawPass = typeof password === 'string' ? password : '';
  if (rawPass && (rawPass.length < 6 || rawPass.length > 128)) {
    return res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
  }
  const effectivePassword = rawPass || crypto.randomBytes(18).toString('base64url');
  const passwordHash = hashPassword(effectivePassword);

  const validRoles: ('player' | 'host' | 'admin')[] = ['player', 'host', 'admin'];
  const userRole = validRoles.includes(role) ? role : 'player';
  const parsedBal = parseFloat(balance);
  const initialBalance = Number.isFinite(parsedBal) && parsedBal >= 0 ? Math.round(parsedBal * 100) / 100 : 0;
  const newUserId = `usr-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;

  const newUser: User = {
    id: newUserId,
    username: cleanUsername,
    displayName: String(displayName).trim().slice(0, 64),
    email: cleanEmail,
    role: userRole,
    balance: initialBalance,
    stats: {
      gamesPlayed: 0,
      bingosWon: 0,
      cardsPlayed: 0,
    },
  };

  adminWalletService.syncUserRecord({ ...newUser, passwordHash });
  const syncedUser = syncUserBalanceFromDb(newUserId) || newUser;

  logAuditEvent(
    auth.caller.id,
    auth.caller.displayName,
    auth.caller.role,
    'USER_CREATED',
    'player',
    newUserId,
    `Created new user account "${syncedUser.displayName}" (@${syncedUser.username}) with role: ${syncedUser.role}, balance: ${syncedUser.balance.toFixed(2)} ETB`,
    'info'
  );

  saveStateToDisk();
  res.status(201).json({ success: true, user: syncedUser });
});

// Update user details & role (Admin only)
app.post('/api/admin/users/:id/update', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized || !auth.caller) {
    return res.status(auth.status || 403).json({ error: auth.error || 'Super Administrator permission required to update user accounts.' });
  }

  const targetUserId = req.params.id;
  const targetUser = syncUserBalanceFromDb(targetUserId);
  if (!targetUser) {
    return res.status(404).json({ error: 'User not found.' });
  }

  const { displayName, email, role, balance } = req.body || {};
  const oldRole = targetUser.role;
  const oldBalance = targetUser.balance;

  if (role && ['player', 'host', 'admin'].includes(role)) {
    if (targetUserId === auth.caller.id && role !== 'admin') {
      return res.status(400).json({ error: 'Cannot demote your own active administrator account.' });
    }
    targetUser.role = role;
  }

  if (displayName && String(displayName).trim()) {
    targetUser.displayName = String(displayName).trim().slice(0, 64);
  }
  if (email && String(email).trim()) {
    const cleanEmail = String(email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    targetUser.email = cleanEmail;
  }

  adminWalletService.syncUserRecord(targetUser);
  if (oldRole !== targetUser.role) {
    revokeAllUserSessions(targetUserId, 'role_updated_by_admin');
  }

  if (balance !== undefined && !isNaN(parseFloat(balance)) && parseFloat(balance) >= 0) {
    const desired = parseFloat(parseFloat(balance).toFixed(2));
    const delta = parseFloat((desired - oldBalance).toFixed(2));
    if (Math.abs(delta) >= 0.01) {
      adminWalletService.adjustBalanceAdmin({
        userId: targetUserId,
        direction: delta >= 0 ? 'credit' : 'debit',
        amountEtb: Math.abs(delta),
        reason: 'Admin direct account balance update',
        admin: {
          id: auth.caller.id,
          displayName: auth.caller.displayName,
          role: 'admin',
        },
        idempotencyKey: `user-update-${targetUserId}-${Date.now()}`,
      });
    }
  }

  const syncedTarget = syncUserBalanceFromDb(targetUserId) || targetUser;

  logAuditEvent(
    auth.caller.id,
    auth.caller.displayName,
    auth.caller.role,
    'USER_UPDATED',
    'player',
    targetUserId,
    `Updated user ${syncedTarget.displayName} (Role: ${oldRole} -> ${syncedTarget.role}, Balance: ${oldBalance.toFixed(2)} -> ${syncedTarget.balance.toFixed(2)} ETB)`,
    'warning'
  );

  saveStateToDisk();
  res.json({ success: true, user: syncedTarget });
});

// Issue one-time password reset token for a user & revoke existing sessions (Admin only)
app.post('/api/admin/users/:id/reset-password', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized || !auth.caller) {
    return res.status(auth.status || 403).json({
      error: auth.error || 'Administrator permission required to issue password resets.',
    });
  }

  const targetUserId = req.params.id;
  const targetDbUser = getUserById(targetUserId);
  if (!targetDbUser) {
    return res.status(404).json({ error: 'User not found.' });
  }

  const { resetToken, expiresAt } = createPasswordResetToken(targetUserId, auth.caller.id);
  revokeAllUserSessions(targetUserId, 'admin_password_reset_issued');

  logAuditEvent(
    auth.caller.id,
    auth.caller.displayName,
    auth.caller.role,
    'ADMIN_PASSWORD_RESET_ISSUED',
    'player',
    targetUserId,
    `Administrator issued one-time password reset token for @${targetDbUser.username} and revoked active sessions.`,
    'warning'
  );
  saveStateToDisk();

  return res.json({
    success: true,
    userId: targetUserId,
    username: targetDbUser.username,
    resetToken,
    expiresAt,
  });
});

// Adjust user wallet balance (Add or Deduct funds)
app.post('/api/admin/users/:id/adjust-balance', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized || !auth.caller) {
    return res.status(auth.status || 403).json({ error: auth.error || 'Super Administrator permission required to adjust balances.' });
  }

  const targetUserId = req.params.id;
  const targetUser = syncUserBalanceFromDb(targetUserId);
  if (!targetUser) {
    return res.status(404).json({ error: 'User not found.' });
  }

  const { amount, type, reason } = req.body || {};
  const numAmount = parseFloat(amount);
  if (isNaN(numAmount) || numAmount <= 0) {
    return res.status(400).json({ error: 'Adjustment amount must be a positive number.' });
  }

  const isDeduct = type === 'deduct';
  try {
    const adjResult = adminWalletService.adjustBalanceAdmin({
      userId: targetUserId,
      direction: isDeduct ? 'debit' : 'credit',
      amountEtb: numAmount,
      reason: String(reason || '').trim() || `Admin ${isDeduct ? 'debit' : 'credit'} balance adjustment`,
      admin: {
        id: auth.caller.id,
        displayName: auth.caller.displayName,
        role: 'admin',
      },
      idempotencyKey:
        (typeof req.headers['idempotency-key'] === 'string' && req.headers['idempotency-key'].trim()) ||
        `legacy-adj-${targetUserId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    });

    const syncedTarget = syncUserBalanceFromDb(targetUserId) || targetUser;

    logAuditEvent(
      auth.caller.id,
      auth.caller.displayName,
      auth.caller.role,
      'BALANCE_ADJUSTED',
      'player',
      targetUserId,
      `${isDeduct ? 'Deducted' : 'Credited'} ${numAmount.toFixed(2)} ETB to ${syncedTarget.displayName} (Balance: ${adjResult.previousBalance.toFixed(2)} -> ${adjResult.newBalance.toFixed(2)} ETB)${reason ? ` - Reason: ${reason}` : ''}`,
      'info'
    );

    saveStateToDisk();
    return res.json({
      success: true,
      user: syncedTarget,
      previousBalance: adjResult.previousBalance,
      newBalance: adjResult.newBalance,
    });
  } catch (err) {
    if (err instanceof AdminWalletError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    return res.status(500).json({ error: 'Failed to adjust balance.' });
  }
});

// Reset user stats
app.post('/api/admin/users/:id/reset-stats', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized || !auth.caller) {
    return res.status(auth.status || 403).json({ error: auth.error || 'Super Administrator permission required to reset stats.' });
  }

  const targetUserId = req.params.id;
  const targetUser = users.get(targetUserId);
  if (!targetUser) {
    return res.status(404).json({ error: 'User not found.' });
  }

  targetUser.stats = {
    gamesPlayed: 0,
    bingosWon: 0,
    cardsPlayed: 0,
  };
  adminWalletService.syncUserRecord(targetUser);

  logAuditEvent(
    auth.caller.id,
    auth.caller.displayName,
    auth.caller.role,
    'USER_STATS_RESET',
    'player',
    targetUserId,
    `Reset tournament gameplay stats for user ${targetUser.displayName} (@${targetUser.username})`,
    'warning'
  );

  saveStateToDisk();
  res.json({ success: true, user: targetUser });
});

// Delete user account (protects financial audit/ledger history)
app.delete('/api/admin/users/:id', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized || !auth.caller) {
    return res.status(auth.status || 403).json({ error: auth.error || 'Super Administrator permission required to delete user accounts.' });
  }

  const targetUserId = req.params.id;
  if (targetUserId === auth.caller.id) {
    return res.status(400).json({ error: 'Cannot delete your own active administrator account.' });
  }

  const targetUser = syncUserBalanceFromDb(targetUserId);
  if (!targetUser) {
    return res.status(404).json({ error: 'User not found.' });
  }

  const ledgerCount = (
    sqliteDb.prepare('SELECT COUNT(*) AS cnt FROM wallet_ledger WHERE user_id = ?').get(targetUserId) as { cnt: number }
  ).cnt;
  const depositCount = (
    sqliteDb.prepare('SELECT COUNT(*) AS cnt FROM telebirr_deposits WHERE player_id = ?').get(targetUserId) as { cnt: number }
  ).cnt;
  const withdrawalCount = (
    sqliteDb.prepare('SELECT COUNT(*) AS cnt FROM withdrawal_requests WHERE user_id = ?').get(targetUserId) as { cnt: number }
  ).cnt;

  if (ledgerCount > 0 || depositCount > 0 || withdrawalCount > 0) {
    return res.status(409).json({
      error:
        'Cannot permanently delete an account that has wallet ledger, deposit, or withdrawal history. Suspend or freeze the account instead to preserve financial audit records.',
    });
  }

  sqliteDb.prepare('DELETE FROM users WHERE id = ?').run(targetUserId);
  users.delete(targetUserId);

  logAuditEvent(
    auth.caller.id,
    auth.caller.displayName,
    auth.caller.role,
    'USER_DELETED',
    'player',
    targetUserId,
    `Permanently deleted user account ${targetUser.displayName} (@${targetUser.username}, role: ${targetUser.role})`,
    'critical'
  );

  saveStateToDisk();
  res.json({ success: true, deletedUserId: targetUserId });
});

app.get('/api/admin/cards', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  const { status, search } = req.query;
  const allCards = Array.from(cardsMap.values()).map((card) => {
    const owner = users.get(card.userId);
    let markedCount = 0;
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        if (card.marked?.[r]?.[c]) markedCount++;
      }
    }
    const regKey = getRegKey(currentGame.id, card.id);
    const reg = registrationsMap.get(regKey);
    const isBlockedInCurrentGame = currentGame.blockedCards.some((b) => b.cardId === card.id) || Boolean(card.isBlocked && (card.gameId === currentGame.id || card.gameCode === currentGame.gameCode));
    const isRegisteredForCurrentGame = Boolean(
      reg ||
      (card.gameId === currentGame.id && (card.isRegistered || isBlockedInCurrentGame)) ||
      (card.gameCode === currentGame.gameCode && (card.isRegistered || isBlockedInCurrentGame))
    );
    const resolvedGameCode = reg?.gameCode || (isRegisteredForCurrentGame ? currentGame.gameCode : (card.gameCode || '—'));

    return {
      ...card,
      isRegistered: isRegisteredForCurrentGame,
      isBlocked: isBlockedInCurrentGame,
      gameCode: resolvedGameCode,
      ownerName: owner?.displayName || card.userId,
      ownerUsername: owner?.username || '',
      markedCount,
      markedPercentage: Math.round((markedCount / 25) * 100),
    };
  });

  let filtered = allCards;
  if (status === 'registered') {
    // Blocked cards were registered first so they are treated as registered cards
    filtered = filtered.filter((c) => c.isRegistered || c.isBlocked);
  } else if (status === 'unregistered') {
    filtered = filtered.filter((c) => !c.isRegistered && !c.isBlocked);
  } else if (status === 'blocked') {
    filtered = filtered.filter((c) => c.isBlocked);
  }

  if (search) {
    const q = String(search).toLowerCase();
    filtered = filtered.filter(
      (c) =>
        c.id.toLowerCase().includes(q) ||
        (c.gameCode && c.gameCode.toLowerCase().includes(q)) ||
        c.ownerName.toLowerCase().includes(q) ||
        c.ownerUsername.toLowerCase().includes(q)
    );
  }

  res.json(filtered);
});

// Claims Management List
app.get('/api/admin/claims', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  const claimsWithDetails = claims.map((cl) => {
    const card = cardsMap.get(cl.cardId);
    return {
      ...cl,
      cardMatrix: card?.matrix,
      cardMarked: card?.marked,
      isCardBlocked: card?.isBlocked || false,
    };
  });

  res.json(claimsWithDetails);
});

// Stage 5 & 6: Approve Claim (Admin reviews & marks claim as approved)
app.post('/api/admin/claims/approve', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  const { claimId } = req.body;
  const claim = claims.find((c) => c.id === claimId);
  if (!claim) {
    return res.status(404).json({ error: 'Claim not found.' });
  }
  if (claim.status === 'confirmed' || claim.status === 'rejected') {
    return res.status(409).json({ error: `Cannot approve a claim that is already ${claim.status}.` });
  }

  claim.status = 'approved';
  claim.approvedAt = Date.now();
  claim.approvedBy = auth.caller?.displayName || 'Host Alice';
  claim.verifiedAt = Date.now();
  delete claim.rejectionReason;

  logAuditEvent(
    auth.caller!.id,
    auth.caller!.displayName,
    auth.caller!.role,
    'CLAIM_APPROVED',
    'claim',
    claim.id,
    `Admin approved claim for ${claim.userName} (${claim.cardId}) - pattern ${WINNING_RULE_LABELS[claim.pattern] || claim.pattern}. Ready to confirm winner.`,
    'info'
  );

  saveStateToDisk();
  broadcastEvent('CLAIM_UPDATED', { claim, game: currentGame });
  broadcastEvent('GAME_UPDATED', currentGame);

  res.json({ success: true, claim, game: currentGame });
});

// Stage 5: Reject Claim (Admin rejects claim with recorded reason. Technical errors do NOT auto-block cards unless requested)
app.post('/api/admin/claims/reject', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  const { claimId, reason, blockCard } = req.body;
  const claim = claims.find((c) => c.id === claimId);
  if (!claim) {
    return res.status(404).json({ error: 'Claim not found.' });
  }
  if (claim.status === 'confirmed') {
    return res.status(409).json({ error: 'Cannot reject a claim that has already been confirmed and paid.' });
  }

  const rejectionReason = (reason && String(reason).trim()) || 'Claim rejected by administrator review.';
  claim.status = 'rejected';
  claim.rejectionReason = rejectionReason;
  claim.verifiedAt = Date.now();

  const card = cardsMap.get(claim.cardId);

  if (blockCard && card) {
    card.isBlocked = true;
    card.blockReason = rejectionReason;
    const blockedRecord: BlockedCard = {
      cardId: card.id,
      gameId: currentGame.id,
      userId: card.userId,
      reason: rejectionReason,
      status: 'blocked',
      blockedAt: Date.now(),
      blockedBy: auth.caller?.displayName || 'Host Alice',
    };
    currentGame.blockedCards = currentGame.blockedCards.filter((b) => b.cardId !== card.id);
    currentGame.blockedCards.push(blockedRecord);
    broadcastEvent('CARD_BLOCKED', { blockedCard: blockedRecord, game: currentGame });
  }

  logAuditEvent(
    auth.caller!.id,
    auth.caller!.displayName,
    auth.caller!.role,
    'CLAIM_REJECTED',
    'claim',
    claim.id,
    `Admin rejected claim for ${claim.userName} (${claim.cardId}): ${rejectionReason}${blockCard ? ' (Card blocked)' : ' (Card remained active)'}`,
    'warning'
  );

  saveStateToDisk();
  broadcastEvent('CLAIM_UPDATED', { claim, game: currentGame });
  broadcastEvent('GAME_UPDATED', currentGame);

  res.json({ success: true, claim, game: currentGame });
});

// Stage 6: Confirm Winner (Admin officially confirms winner after verification)
app.post('/api/admin/claims/confirm-winner', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  const { claimId } = req.body || {};
  const claim = claims.find((c) => c.id === claimId);
  if (!claim) {
    return res.status(404).json({ error: 'Claim not found.' });
  }
  if (claim.status === 'rejected') {
    return res.status(409).json({ error: 'Cannot confirm a rejected claim as winner.' });
  }

  const winnerLockKey = `${currentGame.id}:${claim.cardId}`;
  if (inFlightWinnerConfirmations.has(winnerLockKey)) {
    return res.status(409).json({ error: 'Winner confirmation for this card is already in progress.' });
  }
  inFlightWinnerConfirmations.add(winnerLockKey);
  try {
    const alreadyConfirmedWinner = currentGame.winners.find((w) => w.claimId === claimId || w.cardId === claim.cardId);
    if (claim.status === 'confirmed' && alreadyConfirmedWinner) {
      return res.json({
        success: true,
        alreadyConfirmed: true,
        claim,
        winner: alreadyConfirmedWinner,
        winners: currentGame.winners,
        game: currentGame,
      });
    }

    const card = cardsMap.get(claim.cardId);
    claim.status = 'confirmed';
    claim.verifiedAt = Date.now();
    delete claim.rejectionReason;

    if (card) {
      card.isBlocked = false;
      delete card.blockReason;
      currentGame.blockedCards = currentGame.blockedCards.filter((b) => b.cardId !== card.id);
    }

    let winner = alreadyConfirmedWinner;
    if (!winner) {
      winner = {
        id: `win-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        gameId: currentGame.id,
        claimId: claim.id,
        cardId: claim.cardId,
        userId: claim.userId,
        displayName: claim.userName,
        winningPattern: WINNING_RULE_LABELS[claim.pattern] || claim.pattern,
        prizeCategory: claim.prizeCategory,
        prizeAmount: currentGame.totalPrizePool,
        confirmedAt: Date.now(),
        cardMatrix: claim.cardMatrix || card?.matrix,
        winningCoordinates: claim.autoVerification?.winningCoordinates,
        calledNumbersAtWin: currentGame.calledNumbers.map((b) => b.number),
      };
      currentGame.winners.push(winner);
    }

    const winnerCount = Math.max(1, currentGame.winners.length);
    const splitPrize = parseFloat((currentGame.totalPrizePool / winnerCount).toFixed(2));
    currentGame.winners.forEach((w) => {
      w.prizeAmount = splitPrize;
    });

    const winnerUser = syncUserBalanceFromDb(claim.userId) || users.get(claim.userId);
    if (winnerUser) {
      const prizeCredit = adminWalletService.recordBingoPrizeCredit({
        userId: claim.userId,
        amountEtb: splitPrize,
        gameId: currentGame.id,
        gameCode: currentGame.gameCode,
        winnerId: winner.id,
        claimId: claim.id,
        cardId: claim.cardId,
        winningPattern: winner.winningPattern,
        winnerCount,
        actorId: auth.caller!.id,
      });
      if (prizeCredit && !prizeCredit.alreadyApplied) {
        winnerUser.balance = prizeCredit.newBalance;
        winnerUser.stats.bingosWon += 1;
        adminWalletService.syncUserRecord(winnerUser);
        emitWalletUpdatedToUser(claim.userId, 'WINNER_CONFIRMED');
      } else if (prizeCredit) {
        winnerUser.balance = prizeCredit.newBalance;
      }
    }

    stopAutoCaller();

    logAuditEvent(
      auth.caller!.id,
      auth.caller!.displayName,
      auth.caller!.role,
      'WINNER_OFFICIALLY_CONFIRMED',
      'winner',
      winner.id,
      `Admin officially confirmed winner ${claim.userName} (${claim.cardId}). Prize: ${splitPrize.toFixed(2)} ETB`,
      'info'
    );

    saveStateToDisk();
    broadcastEvent('WINNER_CONFIRMED', winner);
    broadcastEvent('CLAIM_UPDATED', { claim, game: currentGame });
    broadcastEvent('GAME_UPDATED', currentGame);
    dispatchPushNotificationToUser(claim.userId, {
      title: 'Bingo Winner Confirmed!',
      body: `Congratulations ${winner.displayName}! Card #${winner.cardId} won +${winner.prizeAmount.toFixed(2)} ETB.`,
      data: {
        type: 'WINNER_CONFIRMED',
        winnerId: winner.id,
        cardId: winner.cardId,
        prizeAmount: winner.prizeAmount,
      },
    });

    return res.json({ success: true, claim, winner, winners: currentGame.winners, game: currentGame });
  } finally {
    inFlightWinnerConfirmations.delete(winnerLockKey);
  }
});

// Stage 7: Finalize Game & Display Winners (30-second completion countdown before Next Game)
app.post('/api/admin/game/finalize-winners', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  stopAutoCaller();
  clearAllGameTimers();

  currentGame.status = 'game_completed';
  const completionDeadline = Date.now() + 30000;
  currentGame.completionDeadline = completionDeadline;
  currentGame.claimWindowActive = false;
  currentGame.claimWindowDeadline = undefined;

  currentGame.announcements = [
    'game completed, ready for the next game'
  ];

  logAuditEvent(
    auth.caller!.id,
    auth.caller!.displayName,
    auth.caller!.role,
    'GAME_COMPLETED',
    'game',
    currentGame.id,
    `Game finalized with ${currentGame.winners.length} winner(s). 30-second countdown started.`,
    'info'
  );

  saveStateToDisk();

  broadcastEvent('GAME_COMPLETED', {
    winners: currentGame.winners,
    game: currentGame,
    completionDeadline,
  });
  broadcastEvent('GAME_UPDATED', currentGame);

  if (completionTimer) clearTimeout(completionTimer);
  completionTimer = setTimeout(() => {
    completionTimer = null;
    transitionToNextGame();
  }, 30000);

  res.json({ success: true, game: currentGame, completionDeadline });
});

// Legacy resolve claim endpoint (maintained for backwards compatibility)
app.post('/api/admin/claims/resolve', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  const { claimId, action, reason, blockCard } = req.body;
  const claim = claims.find((c) => c.id === claimId);
  if (!claim) {
    return res.status(404).json({ error: 'Claim not found.' });
  }

  const card = cardsMap.get(claim.cardId);

  if (action === 'approve') {
    if (claim.status === 'confirmed' || claim.status === 'rejected') {
      return res.status(409).json({ error: `Cannot approve a claim that is already ${claim.status}.` });
    }
    claim.status = 'approved';
    claim.verifiedAt = Date.now();
    delete claim.rejectionReason;
    saveStateToDisk();
    broadcastEvent('CLAIM_UPDATED', { claim, game: currentGame });
    broadcastEvent('GAME_UPDATED', currentGame);
    return res.json({ success: true, claim, game: currentGame });
  }

  if (action === 'confirm') {
    if (claim.status === 'rejected') {
      return res.status(409).json({ error: 'Cannot confirm a rejected claim.' });
    }
    const winnerLockKey = `${currentGame.id}:${claim.cardId}`;
    if (inFlightWinnerConfirmations.has(winnerLockKey)) {
      return res.status(409).json({ error: 'Winner confirmation for this card is already in progress.' });
    }
    inFlightWinnerConfirmations.add(winnerLockKey);
    try {
      const existingWin = currentGame.winners.find((w) => w.claimId === claimId || w.cardId === claim.cardId);
      if (claim.status === 'confirmed' && existingWin) {
        return res.json({ success: true, alreadyConfirmed: true, claim, game: currentGame });
      }

      claim.status = 'confirmed';
      claim.verifiedAt = Date.now();
      delete claim.rejectionReason;

      if (card) {
        card.isBlocked = false;
        delete card.blockReason;
        currentGame.blockedCards = currentGame.blockedCards.filter((b) => b.cardId !== card.id);
      }

      let winner = existingWin;
      if (!winner) {
        winner = {
          id: `win-manual-${Date.now()}`,
          gameId: currentGame.id,
          claimId: claim.id,
          cardId: claim.cardId,
          userId: claim.userId,
          displayName: claim.userName,
          winningPattern: WINNING_RULE_LABELS[claim.pattern] || 'Horizontal Line',
          prizeCategory: claim.prizeCategory,
          prizeAmount: currentGame.totalPrizePool,
          confirmedAt: Date.now(),
          cardMatrix: card?.matrix,
          winningCoordinates: claim.autoVerification?.winningCoordinates,
          calledNumbersAtWin: currentGame.calledNumbers.map((b) => b.number),
        };
        currentGame.winners.push(winner);
      }

      const winnerCount = Math.max(1, currentGame.winners.length);
      const splitPrize = parseFloat((currentGame.totalPrizePool / winnerCount).toFixed(2));
      currentGame.winners.forEach((w) => {
        w.prizeAmount = splitPrize;
      });

      const winnerUser = syncUserBalanceFromDb(claim.userId) || users.get(claim.userId);
      if (winnerUser) {
        const prizeCredit = adminWalletService.recordBingoPrizeCredit({
          userId: claim.userId,
          amountEtb: splitPrize,
          gameId: currentGame.id,
          gameCode: currentGame.gameCode,
          winnerId: winner.id,
          claimId: claim.id,
          cardId: claim.cardId,
          winningPattern: winner.winningPattern,
          winnerCount,
          actorId: auth.caller!.id,
        });
        if (prizeCredit && !prizeCredit.alreadyApplied) {
          winnerUser.balance = prizeCredit.newBalance;
          winnerUser.stats.bingosWon += 1;
          adminWalletService.syncUserRecord(winnerUser);
          emitWalletUpdatedToUser(claim.userId, 'WINNER_CONFIRMED');
        } else if (prizeCredit) {
          winnerUser.balance = prizeCredit.newBalance;
        }
      }

      stopAutoCaller();
      clearAllGameTimers();

      currentGame.status = 'game_completed';
      const completionDeadline = Date.now() + 30000;
      currentGame.completionDeadline = completionDeadline;

      const winnerNames = currentGame.winners.map((w) => `${w.displayName} (${w.cardId})`).join(', ');
      currentGame.announcements.unshift(
        `🏆 GAME COMPLETED! Winner Confirmed by Host: ${winnerNames}. Displaying Game Completed for 30 seconds.`
      );

      logAuditEvent(
        auth.caller!.id,
        auth.caller!.displayName,
        auth.caller!.role,
        'CLAIM_MANUALLY_CONFIRMED',
        'claim',
        claim.id,
        `Host manually confirmed claim for ${claim.userName} (${claim.cardId}): ${reason || 'Host review approved'}`,
        'info'
      );

      saveStateToDisk();

      broadcastEvent('GAME_COMPLETED', {
        winners: currentGame.winners,
        game: currentGame,
        completionDeadline,
      });
      broadcastEvent('GAME_UPDATED', currentGame);

      if (completionTimer) clearTimeout(completionTimer);
      completionTimer = setTimeout(() => {
        completionTimer = null;
        transitionToNextGame();
      }, 30000);

      return res.json({ success: true, claim, game: currentGame });
    } finally {
      inFlightWinnerConfirmations.delete(winnerLockKey);
    }
  } else {
    if (claim.status === 'confirmed') {
      return res.status(409).json({ error: 'Cannot reject a claim that has already been confirmed.' });
    }
    claim.status = 'rejected';
    claim.verifiedAt = Date.now();
    claim.rejectionReason = reason || 'Host rejected claim';

    if (blockCard && card) {
      card.isBlocked = true;
      card.blockReason = claim.rejectionReason;
    }

    logAuditEvent(
      auth.caller!.id,
      auth.caller!.displayName,
      auth.caller!.role,
      'CLAIM_MANUALLY_REJECTED',
      'claim',
      claim.id,
      `Host rejected claim for ${claim.userName} (${claim.cardId}): ${claim.rejectionReason}`,
      'warning'
    );

    saveStateToDisk();
    broadcastEvent('GAME_UPDATED', currentGame);
    return res.json({ success: true, claim });
  }
});

// CSV cell neutralizer for formula injection protection
function sanitizeHistoryCsvCell(val: string | number | undefined | null): string {
  if (val === undefined || val === null) return '';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '';
  let str = String(val);
  if (/^[=+\-@\t\r]/.test(str) && !/^-?\d+(?:\.\d+)?$/.test(str.trim())) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

// Player-scoped Game History (authenticated user sees only games they participated in, other players' cards redacted)
app.get('/api/game/history', (req: Request, res: Response) => {
  const session = authenticateRequest(req);
  if (!session.authenticated || !session.user) {
    return res.status(session.statusCode || 401).json({ error: session.error || 'Authentication required.' });
  }
  const uid = session.user.id;
  const scoped = historicalGames
    .filter((g) => {
      const hasUserCard = g.participantCards?.some((c) => c.userId === uid);
      const hasWon = g.winners?.some((w) => w.userId === uid);
      const hasBlocked = g.blockedCards?.some((b) => b.userId === uid);
      return hasUserCard || hasWon || hasBlocked;
    })
    .map((g) => ({
      ...g,
      participantCards: (g.participantCards || []).filter((c) => c.userId === uid),
    }));
  res.json(scoped);
});

// Admin Game History & Reports (Host/Admin only)
app.get('/api/admin/history', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }
  res.json(historicalGames);
});

app.get('/api/admin/history/:id', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }
  const game = historicalGames.find((g) => g.id === req.params.id);
  if (!game) {
    return res.status(404).json({ error: 'Historical game not found.' });
  }
  res.json(game);
});

app.get('/api/admin/history/:id/export', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }
  const game = historicalGames.find((g) => g.id === req.params.id);
  if (!game) {
    return res.status(404).json({ error: 'Game not found.' });
  }

  const format = req.query.format || 'json';
  if (format === 'csv') {
    let csv = 'GameID,Title,WinningRule,Status,BallsCalled,DurationMinutes,PrizePool,WinnersCount,WinnerNames\n';
    const winnerNames = game.winners.map((w) => `${w.displayName} (${w.cardId})`).join('; ');
    csv += [
      sanitizeHistoryCsvCell(game.id),
      sanitizeHistoryCsvCell(game.title),
      sanitizeHistoryCsvCell(game.winningRule),
      sanitizeHistoryCsvCell(game.status),
      game.ballsCalledCount,
      game.durationMinutes,
      game.prizePool,
      game.winners.length,
      sanitizeHistoryCsvCell(winnerNames),
    ].join(',') + '\n\n';
    csv += 'CallSequence,Letter,Number,CalledTimestamp\n';
    game.ballSequence.forEach((b) => {
      csv += `${b.sequence},${sanitizeHistoryCsvCell(b.letter)},${b.number},${b.calledAt}\n`;
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${game.id.replace(/[^a-zA-Z0-9_-]/g, '')}-report.csv"`);
    return res.send(csv);
  }

  res.json(game);
});

// System Settings
app.get('/api/admin/settings', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }
  res.json(systemSettings);
});

app.post('/api/admin/settings', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const nextSettings: SystemSettings = { ...systemSettings };

  if (body.defaultAutoCallInterval !== undefined) {
    const val = Number(body.defaultAutoCallInterval);
    if (!Number.isFinite(val) || val < 2 || val > 60) {
      return res.status(400).json({ error: 'defaultAutoCallInterval must be between 2 and 60 seconds.' });
    }
    nextSettings.defaultAutoCallInterval = Math.round(val);
    currentGame.autoCallIntervalSeconds = nextSettings.defaultAutoCallInterval;
  }
  if (body.maxCardsPerPlayer !== undefined) {
    const val = Number(body.maxCardsPerPlayer);
    if (!Number.isFinite(val) || val < 1 || val > 50) {
      return res.status(400).json({ error: 'maxCardsPerPlayer must be between 1 and 50.' });
    }
    nextSettings.maxCardsPerPlayer = Math.round(val);
    currentGame.maxCardsPerPlayer = nextSettings.maxCardsPerPlayer;
  }
  if (body.claimWindowDurationSeconds !== undefined) {
    const val = Number(body.claimWindowDurationSeconds);
    if (!Number.isFinite(val) || val < 5 || val > 120) {
      return res.status(400).json({ error: 'claimWindowDurationSeconds must be between 5 and 120.' });
    }
    nextSettings.claimWindowDurationSeconds = Math.round(val);
  }
  if (body.countdownDurationSeconds !== undefined) {
    const val = Number(body.countdownDurationSeconds);
    if (!Number.isFinite(val) || val < 5 || val > 120) {
      return res.status(400).json({ error: 'countdownDurationSeconds must be between 5 and 120.' });
    }
    nextSettings.countdownDurationSeconds = Math.round(val);
  }
  if (body.autoCallInitialDelaySeconds !== undefined) {
    const val = Number(body.autoCallInitialDelaySeconds);
    if (!Number.isFinite(val) || val < 0 || val > 60) {
      return res.status(400).json({ error: 'autoCallInitialDelaySeconds must be between 0 and 60.' });
    }
    nextSettings.autoCallInitialDelaySeconds = Math.round(val);
  }
  if (body.defaultPrizeAmount !== undefined) {
    const val = Number(body.defaultPrizeAmount);
    if (!Number.isFinite(val) || val < 0 || val > 10_000_000) {
      return res.status(400).json({ error: 'defaultPrizeAmount must be non-negative.' });
    }
    nextSettings.defaultPrizeAmount = Math.round(val * 100) / 100;
  }
  if (body.defaultEntryPrice !== undefined) {
    const val = Number(body.defaultEntryPrice);
    if (!Number.isFinite(val) || val < 0 || val > 1_000_000) {
      return res.status(400).json({ error: 'defaultEntryPrice must be non-negative.' });
    }
    nextSettings.defaultEntryPrice = Math.round(val * 100) / 100;
  }
  if (typeof body.requireManualClaimVerification === 'boolean') {
    nextSettings.requireManualClaimVerification = body.requireManualClaimVerification;
  }
  if (typeof body.autoBlockFalseClaims === 'boolean') {
    nextSettings.autoBlockFalseClaims = body.autoBlockFalseClaims;
  }
  if (typeof body.announcementsEnabled === 'boolean') {
    nextSettings.announcementsEnabled = body.announcementsEnabled;
  }
  if (typeof body.maintenanceMode === 'boolean') {
    nextSettings.maintenanceMode = body.maintenanceMode;
  }

  systemSettings = nextSettings;

  logAuditEvent(
    auth.caller!.id,
    auth.caller!.displayName,
    auth.caller!.role,
    'SYSTEM_SETTINGS_UPDATED',
    'settings',
    'global',
    `Updated system settings: defaultInterval=${systemSettings.defaultAutoCallInterval}s, maxCards=${systemSettings.maxCardsPerPlayer}`,
    'info'
  );

  saveStateToDisk();
  broadcastEvent('GAME_UPDATED', currentGame);
  res.json({ success: true, settings: systemSettings });
});

// Pause Gameplay (Host / Admin)
app.post('/api/game/pause', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  const activePlayStatuses = ['in_progress', 'running', 'starting_countdown', 'pre_game_countdown'];
  if (!activePlayStatuses.includes(currentGame.status)) {
    return res.status(400).json({ error: 'Only running or in-progress games can be paused.' });
  }

  clearAllGameTimers();
  stopAutoCaller();
  currentGame.status = 'paused';
  currentGame.countdownDeadline = undefined;
  currentGame.numberCallingStartTimestamp = undefined;
  currentGame.announcements.unshift('Game paused by host.');

  logAuditEvent(
    auth.caller!.id,
    auth.caller!.displayName,
    auth.caller!.role,
    'GAME_PAUSED',
    'game',
    currentGame.id,
    'Game gameplay temporarily paused by host.',
    'warning'
  );

  saveStateToDisk();
  broadcastEvent('GAME_PAUSED', currentGame);
  broadcastEvent('GAME_UPDATED', currentGame);
  res.json({ success: true, game: currentGame });
});

// ==========================================
// REQUIREMENT 7: GLOBAL START & STOP BINGO CONTROLS
// ==========================================

// Check Global Service Status
app.get('/api/game/service-status', (_req: Request, res: Response) => {
  res.json({ isBingoSuspended, isServiceSuspended: isBingoSuspended });
});

// Admin Global Stop Bingo
app.post('/api/admin/service/stop', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  isBingoSuspended = true;
  currentGame.isServiceSuspended = true;

  clearAllGameTimers();
  stopAutoCaller();
  currentGame.status = 'stopped';
  currentGame.registrationOpen = false;
  currentGame.autoCallActive = false;
  currentGame.countdownDeadline = undefined;
  currentGame.numberCallingStartTimestamp = undefined;
  currentGame.claimWindowActive = false;
  const notification = 'Game suspended by administrator';
  currentGame.announcements = [notification];

  logAuditEvent(
    auth.caller!.id,
    auth.caller!.displayName,
    auth.caller!.role,
    'BINGO_SERVICE_STOPPED',
    'settings',
    'global',
    'Global Bingo service suspended by administrator. All games halted.',
    'critical'
  );

  saveStateToDisk();

  broadcastEvent('BINGO_SERVICE_STOPPED', {
    isBingoSuspended: true,
    notification,
    game: currentGame,
  });
  broadcastEvent('GAME_STOPPED', currentGame);
  broadcastEvent('GAME_UPDATED', currentGame);

  res.json({
    success: true,
    isBingoSuspended: true,
    message: 'Bingo service suspended. Notification sent to players.',
    game: currentGame,
  });
});

// Admin Global Start Bingo
app.post('/api/admin/service/start', (req: Request, res: Response) => {
  const auth = verifyHostAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  isBingoSuspended = false;
  currentGame.isServiceSuspended = false;

  registrationsMap.clear();
  cardsMap.forEach((c) => {
    c.isRegistered = false;
    c.isBlocked = false;
    delete c.blockReason;
    delete c.gameId;
    delete c.gameCode;
  });
  currentGame.calledNumbers = [];
  currentGame.currentNumber = null;
  currentGame.winners = [];
  currentGame.blockedCards = [];
  currentGame.claimWindowActive = false;
  currentGame.claimWindowDeadline = undefined;
  currentGame.status = 'setup';
  currentGame.registrationOpen = false;
  currentGame.isRuleLocked = false;
  currentGame.registeredPlayersCount = 0;
  currentGame.countdownDeadline = undefined;
  currentGame.numberCallingStartTimestamp = undefined;

  currentGame.announcements = ['registration closed'];
  const notification = 'Bingo service resumed by administrator';

  logAuditEvent(
    auth.caller!.id,
    auth.caller!.displayName,
    auth.caller!.role,
    'BINGO_SERVICE_STARTED',
    'settings',
    'global',
    'Global Bingo service restored by administrator. Game entered setup mode with registration closed.',
    'info'
  );

  saveStateToDisk();

  broadcastEvent('BINGO_SERVICE_STARTED', {
    isBingoSuspended: false,
    notification,
    game: currentGame,
  });
  broadcastEvent('GAME_RESET', currentGame);
  broadcastEvent('GAME_UPDATED', currentGame);

  res.json({
    success: true,
    isBingoSuspended: false,
    message: 'Bingo service restored. Game is in setup mode (registration closed).',
    game: currentGame,
  });
});

// ==========================================
// VERIFY.ET TRANSACTION VERIFICATION & PAYMENT SETTINGS API
// ==========================================

type VerifyEtMethod = 'telebirr' | 'cbe';

interface VerifyEtSettlementAccountMatch {
  matched: boolean;
  ambiguous: boolean;
  matchType?: string | null;
  matchConfidence?: string | null;
  source?: string | null;
  reason?: string | null;
  receiverAccount?: string | null;
  matchedSettlementAccount?: string | null;
}

interface VerifyEtNormalizedDetails {
  status: string | null;
  senderName: string | null;
  senderAccount: string | null;
  receiverName: string | null;
  receiverAccount: string | null;
  transactionDate: string | null;
  amount: number | string | null;
  currency: string | null;
  referenceNumber: string | null;
}

interface VerifyEtDepositValidation {
  hasAssignedAccounts: boolean;
  receiverMatched: boolean;
  ambiguous?: boolean;
  matchedAccountId?: string | null;
  matchedAccountNumber?: string | null;
  matchedAccountName?: string | null;
  expectedAmount: number | null;
  verifiedAmount: number | null;
  amountMatched: boolean | null;
  canMakeDeposit: boolean;
  message: string;
  settlementAccountMatch?: VerifyEtSettlementAccountMatch | null;
}

function cleanupPendingVerificationMeta() {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  let removed = false;
  for (const [key, value] of pendingVerificationMeta.entries()) {
    if (value.createdAt < cutoff) {
      pendingVerificationMeta.delete(key);
      removed = true;
    }
  }
  if (removed) {
    saveStateToDisk();
  }
}

function findActivePendingByReferenceKey(referenceKey: string): PendingVerificationMeta | null {
  const activeCutoff = Date.now() - 15 * 60 * 1000;
  let latest: PendingVerificationMeta | null = null;
  for (const entry of pendingVerificationMeta.values()) {
    if (entry.referenceKey === referenceKey && entry.createdAt >= activeCutoff) {
      if (!latest || entry.createdAt > latest.createdAt) {
        latest = entry;
      }
    }
  }
  return latest;
}

// Strict server-side administrator-only authorization (Bearer token + DB session verified)
function verifyAdminAuthorization(req: Request): {
  authorized: boolean;
  status?: number;
  caller?: User;
  jti?: string;
  error?: string;
} {
  const session = authenticateRequest(req);
  if (!session.authenticated || !session.user) {
    return {
      authorized: false,
      status: session.statusCode || 401,
      error: session.error || 'Authentication required. Please sign in as an administrator.',
    };
  }
  const caller = syncUserBalanceFromDb(session.user.id) || (session.user as User);
  if (caller.role !== 'admin') {
    if (req.path.startsWith('/api/admin/')) {
      try {
        adminWalletService.recordManipulatedRequestAlert({
          playerId: caller.id,
          endpoint: `${req.method} ${req.path}`,
          reason: `Unauthorized non-admin user @${caller.username} (${caller.role}) attempted admin action.`,
          metadata: { role: caller.role },
        });
        saveStateToDisk();
      } catch {
        // Ignore secondary logging errors on auth rejection
      }
    }
    return {
      authorized: false,
      status: 403,
      caller,
      error: 'Access denied. Only administrators can perform this action.',
    };
  }
  return { authorized: true, caller, jti: session.jti };
}

function detectManipulatedDepositPayload(
  req: Request,
  user: User,
  endpoint: string
): { tampered: boolean; status?: number; reason?: string; code?: string } {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {
      tampered: true,
      status: 400,
      code: 'INVALID_PAYLOAD',
      reason: 'Request body must be a JSON object.',
    };
  }

  const record = body as Record<string, unknown>;
  const providerVal =
    typeof record.method === 'string'
      ? record.method
      : typeof record.provider === 'string'
      ? record.provider
      : null;
  const refVal =
    typeof record.reference === 'string'
      ? record.reference
      : typeof record.confirmedReferenceId === 'string'
      ? record.confirmedReferenceId
      : null;

  if (
    ('userId' in record && record.userId !== undefined && String(record.userId).trim() !== user.id) ||
    ('playerId' in record && record.playerId !== undefined && String(record.playerId).trim() !== user.id)
  ) {
    const reason = 'Attempted userId/playerId spoofing in deposit verification payload.';
    adminWalletService.recordManipulatedRequestAlert({
      playerId: user.id,
      provider: providerVal,
      transactionReference: refVal,
      endpoint,
      reason,
      metadata: {
        submittedUserId: record.userId ?? null,
        submittedPlayerId: record.playerId ?? null,
      },
    });
    saveStateToDisk();
    return { tampered: true, status: 403, code: 'FORBIDDEN_USER_SPOOFING', reason };
  }

  const forbiddenFields = [
    'verified',
    'credited',
    'status',
    'depositStatus',
    'processingStatus',
    'verificationStatus',
    'balance',
    'balanceMinor',
    'verifiedAmount',
    'verifiedAmountMinor',
    'walletLedgerId',
    'alreadyApplied',
  ];
  const injected = forbiddenFields.filter((f) => f in record && record[f] !== undefined);
  if (injected.length > 0) {
    const reason = `Client attempted to inject restricted settlement field(s): ${injected.join(', ')}.`;
    adminWalletService.recordManipulatedRequestAlert({
      playerId: user.id,
      provider: providerVal,
      transactionReference: refVal,
      endpoint,
      reason,
      metadata: { injectedFields: injected },
    });
    saveStateToDisk();
    return { tampered: true, status: 400, code: 'FORBIDDEN_CLIENT_SETTLEMENT_FIELDS', reason };
  }

  if ('currency' in record && record.currency !== undefined) {
    const curr = String(record.currency).trim().toUpperCase();
    if (curr !== 'ETB') {
      const reason = `Tampered deposit currency '${curr}' submitted (only ETB allowed).`;
      adminWalletService.recordManipulatedRequestAlert({
        playerId: user.id,
        provider: providerVal,
        transactionReference: refVal,
        endpoint,
        reason,
        metadata: { currency: curr },
      });
      saveStateToDisk();
      return { tampered: true, status: 400, code: 'INVALID_CURRENCY', reason };
    }
  }

  const acctIdRaw =
    typeof record.selectedReceivingAccountId === 'string'
      ? record.selectedReceivingAccountId.trim()
      : typeof record.receivingAccountId === 'string'
      ? record.receivingAccountId.trim()
      : '';
  if (acctIdRaw) {
    const matchedAcct = adminWalletService
      .listReceivingAccounts()
      .find((a) => a.id === acctIdRaw && a.isActive && a.isAuthorized);
    if (!matchedAcct) {
      const reason = `Attempted deposit verification against inactive, unauthorized, or unknown receiving account '${acctIdRaw}'.`;
      adminWalletService.recordManipulatedRequestAlert({
        playerId: user.id,
        provider: providerVal,
        transactionReference: refVal,
        endpoint,
        reason,
        metadata: { receivingAccountId: acctIdRaw },
      });
      saveStateToDisk();
      return { tampered: true, status: 400, code: 'UNAUTHORIZED_RECEIVING_ACCOUNT', reason };
    }
  }

  return { tampered: false };
}

function detectManipulatedWithdrawalPayload(
  req: Request,
  user: User,
  endpoint: string
): { tampered: boolean; status?: number; reason?: string; code?: string } {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {
      tampered: true,
      status: 400,
      code: 'INVALID_PAYLOAD',
      reason: 'Request body must be a JSON object.',
    };
  }

  const record = body as Record<string, unknown>;
  const providerVal = typeof record.provider === 'string' ? record.provider : null;
  const destVal =
    typeof record.destinationAccount === 'string'
      ? record.destinationAccount
      : typeof record.telebirrPhone === 'string'
      ? record.telebirrPhone
      : null;

  if (
    ('userId' in record && record.userId !== undefined && String(record.userId).trim() !== user.id) ||
    ('playerId' in record && record.playerId !== undefined && String(record.playerId).trim() !== user.id)
  ) {
    const reason = 'Attempted userId/playerId spoofing in withdrawal payload.';
    adminWalletService.recordManipulatedRequestAlert({
      playerId: user.id,
      provider: providerVal,
      transactionReference: destVal,
      endpoint,
      reason,
      metadata: {
        submittedUserId: record.userId ?? null,
        submittedPlayerId: record.playerId ?? null,
      },
    });
    saveStateToDisk();
    return { tampered: true, status: 403, code: 'FORBIDDEN_USER_SPOOFING', reason };
  }

  const forbiddenFields = [
    'status',
    'balance',
    'balanceMinor',
    'reservedBalance',
    'reservedBalanceMinor',
    'availableBalance',
    'holdTransactionId',
    'settlementTransactionId',
    'approvedBy',
    'approvedAt',
    'paidBy',
    'paidAt',
    'outgoingPaymentRef',
    'outgoingTelebirrRef',
    'alreadyApplied',
  ];
  const injected = forbiddenFields.filter((f) => f in record && record[f] !== undefined);
  if (injected.length > 0) {
    const reason = `Client attempted to inject restricted withdrawal settlement field(s): ${injected.join(', ')}.`;
    adminWalletService.recordManipulatedRequestAlert({
      playerId: user.id,
      provider: providerVal,
      transactionReference: destVal,
      endpoint,
      reason,
      metadata: { injectedFields: injected },
    });
    saveStateToDisk();
    return { tampered: true, status: 403, code: 'FORBIDDEN_CLIENT_SETTLEMENT_FIELDS', reason };
  }

  if ('currency' in record && record.currency !== undefined) {
    const curr = String(record.currency).trim().toUpperCase();
    if (curr !== 'ETB') {
      const reason = `Tampered withdrawal currency '${curr}' submitted (only ETB allowed).`;
      adminWalletService.recordManipulatedRequestAlert({
        playerId: user.id,
        provider: providerVal,
        transactionReference: destVal,
        endpoint,
        reason,
        metadata: { currency: curr },
      });
      saveStateToDisk();
      return { tampered: true, status: 400, code: 'INVALID_CURRENCY', reason };
    }
  }

  return { tampered: false };
}

function canonicalAccountKey(method: VerifyEtMethod, raw: string): string {
  const stripped = raw.trim().replace(/[\s\-()]/g, '');
  if (method === 'telebirr') {
    const noPlus = stripped.startsWith('+') ? stripped.slice(1) : stripped;
    if (noPlus.startsWith('251') && noPlus.length === 12) {
      return `0${noPlus.slice(3)}`;
    }
    return noPlus.toLowerCase();
  }
  return stripped.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
}

function validateReceivingAccountInput(
  rawMethod: unknown,
  rawAccountNumber: unknown,
  rawAccountName: unknown
): {
  valid: boolean;
  error?: string;
  method?: VerifyEtMethod;
  accountNumber?: string;
  accountName?: string;
} {
  if (rawMethod !== 'telebirr' && rawMethod !== 'cbe') {
    return { valid: false, error: 'Payment method must be either telebirr or cbe.' };
  }
  if (typeof rawAccountNumber !== 'string' || !rawAccountNumber.trim()) {
    return {
      valid: false,
      error:
        rawMethod === 'telebirr'
          ? 'Telebirr receiving phone number is required.'
          : 'CBE receiving bank account number is required.',
    };
  }

  const trimmedNum = rawAccountNumber.trim();
  const compact = trimmedNum.replace(/[\s\-()]/g, '');

  if (rawMethod === 'telebirr') {
    if (!/^(?:\+?251|0)[79]\d{8}$/.test(compact)) {
      return {
        valid: false,
        error:
          'Invalid Telebirr phone number. Enter a valid Ethiopian phone number (e.g. 0911223344 or +251911223344).',
      };
    }
  } else {
    if (!/^\d{10,16}$/.test(compact)) {
      return {
        valid: false,
        error:
          'Invalid CBE bank account number. Enter a valid 10–16 digit CBE account number (typically 13 digits).',
      };
    }
  }

  const cleanName = typeof rawAccountName === 'string' ? rawAccountName.trim() : '';
  if (cleanName.length < 2 || cleanName.length > 80) {
    return {
      valid: false,
      error: 'Account holder name is required (2–80 characters).',
    };
  }

  return {
    valid: true,
    method: rawMethod,
    accountNumber: compact.startsWith('+') ? compact : compact,
    accountName: cleanName,
  };
}

function parseNumericAmount(rawAmount: number | string | null | undefined): number | null {
  if (typeof rawAmount === 'number') {
    return Number.isFinite(rawAmount) ? rawAmount : null;
  }
  if (typeof rawAmount === 'string') {
    const cleaned = rawAmount.replace(/,/g, '').replace(/[^0-9.\-]/g, '');
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function evaluateDepositMatch(
  normalized: {
    transaction: VerifyEtNormalizedDetails | null;
    settlementAccountMatch?: VerifyEtSettlementAccountMatch | null;
  },
  expectedAmount: number | null,
  snapshot: SettlementAccountSnapshot | null,
  method?: VerifyEtMethod
): VerifyEtDepositValidation & { verifiedCurrency: string; currencyMatched: boolean } {
  const verifiedAmount = parseNumericAmount(normalized.transaction?.amount);
  const rawCurrency = normalized.transaction?.currency;
  const verifiedCurrency =
    typeof rawCurrency === 'string' && rawCurrency.trim().length > 0
      ? rawCurrency.trim().toUpperCase()
      : 'ETB';
  const currencyMatched = verifiedCurrency === 'ETB';

  const expectedMinor =
    expectedAmount !== null && Number.isFinite(expectedAmount) && expectedAmount > 0
      ? Math.round(expectedAmount * 100)
      : null;
  const verifiedMinor =
    verifiedAmount !== null && Number.isFinite(verifiedAmount) && verifiedAmount > 0
      ? Math.round(verifiedAmount * 100)
      : null;
  const amountMatched =
    expectedMinor !== null && verifiedMinor !== null
      ? verifiedMinor === expectedMinor
      : false;

  if (!snapshot) {
    return {
      hasAssignedAccounts: false,
      receiverMatched: false,
      ambiguous: false,
      matchedAccountId: null,
      matchedAccountNumber: null,
      matchedAccountName: null,
      expectedAmount,
      verifiedAmount,
      verifiedCurrency,
      currencyMatched,
      amountMatched,
      canMakeDeposit: false,
      settlementAccountMatch: normalized.settlementAccountMatch ?? null,
      message:
        'The receiving account could not be confirmed because no active receiving account snapshot was associated with this request.',
    };
  }

  const matchInfo = normalized.settlementAccountMatch;
  if (!matchInfo) {
    return {
      hasAssignedAccounts: true,
      receiverMatched: false,
      ambiguous: false,
      matchedAccountId: null,
      matchedAccountNumber: null,
      matchedAccountName: null,
      expectedAmount,
      verifiedAmount,
      verifiedCurrency,
      currencyMatched,
      amountMatched,
      canMakeDeposit: false,
      settlementAccountMatch: null,
      message:
        'The receiving account could not be confirmed because Verify.ET did not return settlementAccountMatch details.',
    };
  }

  if (matchInfo.ambiguous !== false) {
    return {
      hasAssignedAccounts: true,
      receiverMatched: false,
      ambiguous: true,
      matchedAccountId: null,
      matchedAccountNumber: null,
      matchedAccountName: null,
      expectedAmount,
      verifiedAmount,
      verifiedCurrency,
      currencyMatched,
      amountMatched,
      canMakeDeposit: false,
      settlementAccountMatch: matchInfo,
      message:
        matchInfo.reason ||
        'The receiving account could not be confirmed because settlement account matching was ambiguous.',
    };
  }

  if (matchInfo.matched !== true) {
    return {
      hasAssignedAccounts: true,
      receiverMatched: false,
      ambiguous: false,
      matchedAccountId: null,
      matchedAccountNumber: null,
      matchedAccountName: null,
      expectedAmount,
      verifiedAmount,
      verifiedCurrency,
      currencyMatched,
      amountMatched,
      canMakeDeposit: false,
      settlementAccountMatch: matchInfo,
      message:
        matchInfo.reason ||
        'The receiving account could not be confirmed against the configured receiving account.',
    };
  }

  // Verify the matched settlement account (when returned) matches the configured active account
  if (
    method &&
    matchInfo.matchedSettlementAccount &&
    !matchInfo.matchedSettlementAccount.includes('*') &&
    canonicalAccountKey(method, matchInfo.matchedSettlementAccount) !==
      canonicalAccountKey(method, snapshot.accountNumber)
  ) {
    return {
      hasAssignedAccounts: true,
      receiverMatched: false,
      ambiguous: false,
      matchedAccountId: null,
      matchedAccountNumber: null,
      matchedAccountName: null,
      expectedAmount,
      verifiedAmount,
      verifiedCurrency,
      currencyMatched,
      amountMatched,
      canMakeDeposit: false,
      settlementAccountMatch: matchInfo,
      message: `Matched settlement account (${matchInfo.matchedSettlementAccount}) does not match configured receiving account (${snapshot.accountNumber}).`,
    };
  }

  if (!currencyMatched) {
    return {
      hasAssignedAccounts: true,
      receiverMatched: true,
      ambiguous: false,
      matchedAccountId: snapshot.id,
      matchedAccountNumber: snapshot.accountNumber,
      matchedAccountName: snapshot.accountName,
      expectedAmount,
      verifiedAmount,
      verifiedCurrency,
      currencyMatched: false,
      amountMatched: false,
      canMakeDeposit: false,
      settlementAccountMatch: matchInfo,
      message: `Verified transaction currency (${verifiedCurrency}) does not match expected currency (ETB).`,
    };
  }

  if (!amountMatched) {
    return {
      hasAssignedAccounts: true,
      receiverMatched: true,
      ambiguous: false,
      matchedAccountId: snapshot.id,
      matchedAccountNumber: snapshot.accountNumber,
      matchedAccountName: snapshot.accountName,
      expectedAmount,
      verifiedAmount,
      verifiedCurrency,
      currencyMatched,
      amountMatched: false,
      canMakeDeposit: false,
      settlementAccountMatch: matchInfo,
      message:
        verifiedAmount !== null && expectedAmount !== null
          ? `Receiving account confirmed (${snapshot.accountNumber}), but verified amount (${verifiedAmount.toFixed(2)} ETB) does not match your entered deposit amount (${expectedAmount.toFixed(2)} ETB).`
          : 'Receiving account confirmed, but Verify.ET did not provide a valid verified ETB amount.',
    };
  }

  return {
    hasAssignedAccounts: true,
    receiverMatched: true,
    ambiguous: false,
    matchedAccountId: snapshot.id,
    matchedAccountNumber: snapshot.accountNumber,
    matchedAccountName: snapshot.accountName,
    expectedAmount,
    verifiedAmount,
    verifiedCurrency,
    currencyMatched: true,
    amountMatched: true,
    canMakeDeposit: true,
    settlementAccountMatch: matchInfo,
    message: 'Valid transaction — make deposit',
  };
}

function validateDepositAmountInput(rawAmount: unknown): {
  valid: boolean;
  amount?: number;
  error?: string;
} {
  if (rawAmount === undefined || rawAmount === null || rawAmount === '') {
    return { valid: false, error: 'Please enter the deposit amount before verifying.' };
  }
  const num = typeof rawAmount === 'number' ? rawAmount : Number(String(rawAmount).trim());
  if (!Number.isFinite(num) || num <= 0) {
    return { valid: false, error: 'Deposit amount must be a valid positive number.' };
  }
  if (num > 10000000) {
    return { valid: false, error: 'Deposit amount exceeds the maximum allowed limit.' };
  }
  return { valid: true, amount: Math.round(num * 100) / 100 };
}

function getAuthenticatedSessionUser(req: Request): User | null {
  const session = authenticateRequest(req);
  if (!session.authenticated || !session.user) return null;
  return syncUserBalanceFromDb(session.user.id) || (session.user as User);
}

function getSafeVerifyEtBaseUrl(): string {
  const raw = (process.env.VERIFY_ET_BASE_URL || 'https://verify.et').trim();
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'verify.et' || parsed.hostname.endsWith('.verify.et'))
    ) {
      return parsed.origin;
    }
  } catch {
    // Fall back to official Verify.ET production origin
  }
  return 'https://verify.et';
}

function isUrlLikeInput(trimmed: string): boolean {
  const lower = trimmed.toLowerCase();
  return lower.startsWith('http://') || lower.startsWith('https://');
}

function validateVerifyEtRequest(
  rawMethod: unknown,
  rawReference: unknown
): {
  valid: boolean;
  error?: string;
  method?: VerifyEtMethod;
  reference?: string;
  inputType?: 'url' | 'reference';
} {
  if (rawMethod !== 'telebirr' && rawMethod !== 'cbe') {
    return { valid: false, error: 'Payment method must be either telebirr or cbe.' };
  }

  if (typeof rawReference !== 'string') {
    return { valid: false, error: 'Transaction or reference number is required.' };
  }

  // Trim accidental outer whitespace while preserving exact case-sensitive token characters
  const trimmedRef = rawReference.trim();
  if (!trimmedRef) {
    return { valid: false, error: 'Please enter a transaction or reference number.' };
  }

  if (trimmedRef.length > 500) {
    return { valid: false, error: 'Transaction or reference number is too long.' };
  }

  const isUrl = isUrlLikeInput(trimmedRef);

  if (rawMethod === 'telebirr') {
    if (isUrl) {
      try {
        const parsedUrl = new URL(trimmedRef);
        const host = parsedUrl.hostname.toLowerCase();
        if (
          (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') ||
          (host !== 'ethiotelecom.et' && !host.endsWith('.ethiotelecom.et'))
        ) {
          return {
            valid: false,
            error: 'Telebirr receipt links must be valid ethiotelecom.et receipt URLs.',
          };
        }
        return { valid: true, method: 'telebirr', reference: trimmedRef, inputType: 'url' };
      } catch {
        return { valid: false, error: 'Invalid Telebirr receipt URL format.' };
      }
    }

    if (!/^[A-Za-z0-9_.-]{4,128}$/.test(trimmedRef)) {
      return {
        valid: false,
        error:
          'Invalid Telebirr transaction number. Enter a transaction number (4–128 characters, no spaces) or a full Telebirr receipt URL.',
      };
    }
    return { valid: true, method: 'telebirr', reference: trimmedRef, inputType: 'reference' };
  }

  // CBE accepts either a receipt URL (e.g. https://apps.cbe.com.et:100/?id=... or https://mbreciept.cbe.com.et/...) or a Receipt ID / FT reference
  if (isUrl) {
    try {
      const parsedUrl = new URL(trimmedRef);
      const host = parsedUrl.hostname.toLowerCase();
      if (
        (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') ||
        (host !== 'cbe.com.et' && !host.endsWith('.cbe.com.et'))
      ) {
        return {
          valid: false,
          error: 'CBE receipt links must be valid URLs from cbe.com.et.',
        };
      }
      return { valid: true, method: 'cbe', reference: trimmedRef, inputType: 'url' };
    } catch {
      return { valid: false, error: 'Invalid CBE receipt link format.' };
    }
  }

  if (!/^[A-Za-z0-9_./+=:-]{4,160}$/.test(trimmedRef)) {
    return {
      valid: false,
      error:
        'Invalid CBE Receipt ID or reference number. Enter a valid Receipt ID (no spaces) or a full cbe.com.et receipt URL.',
    };
  }

  return {
    valid: true,
    method: 'cbe',
    reference: trimmedRef,
    inputType: 'reference',
  };
}

function extractVerifyEtErrorMessage(
  body: Record<string, unknown> | undefined
): string | null {
  if (!body || typeof body !== 'object') return null;
  const dataObj =
    body.data && typeof body.data === 'object' && !Array.isArray(body.data)
      ? (body.data as Record<string, unknown>)
      : undefined;
  const resultObj =
    dataObj?.result && typeof dataObj.result === 'object' && !Array.isArray(dataObj.result)
      ? (dataObj.result as Record<string, unknown>)
      : undefined;
  const bodyErrObj =
    body.error && typeof body.error === 'object' && !Array.isArray(body.error)
      ? (body.error as Record<string, unknown>)
      : undefined;
  const dataErrObj =
    dataObj?.error && typeof dataObj.error === 'object' && !Array.isArray(dataObj.error)
      ? (dataObj.error as Record<string, unknown>)
      : undefined;
  const resultErrObj =
    resultObj?.error && typeof resultObj.error === 'object' && !Array.isArray(resultObj.error)
      ? (resultObj.error as Record<string, unknown>)
      : undefined;

  return pickFirstString(
    dataErrObj?.message,
    bodyErrObj?.message,
    resultErrObj?.message,
    dataObj?.errorMessage,
    resultObj?.errorMessage,
    body.errorMessage,
    typeof body.error === 'string' ? body.error : null,
    typeof dataObj?.error === 'string' ? dataObj.error : null,
    dataObj?.message,
    resultObj?.message,
    body.message
  );
}

function maskSensitiveLogAccount(val: unknown): string | null {
  if (typeof val !== 'string' && typeof val !== 'number') return null;
  const s = String(val).trim();
  if (!s) return null;
  if (s.length <= 4) return '****';
  return `****${s.slice(-4)}`;
}

function sanitizeVerifyEtPayloadForLog(body: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!body || typeof body !== 'object') return {};
  const dataObj =
    body.data && typeof body.data === 'object' && !Array.isArray(body.data)
      ? (body.data as Record<string, unknown>)
      : undefined;
  const resultObj =
    dataObj?.result && typeof dataObj.result === 'object' && !Array.isArray(dataObj.result)
      ? (dataObj.result as Record<string, unknown>)
      : undefined;
  const linksObj =
    body.links && typeof body.links === 'object' && !Array.isArray(body.links)
      ? (body.links as Record<string, unknown>)
      : undefined;
  const rawMatch =
    (resultObj?.settlementAccountMatch &&
    typeof resultObj.settlementAccountMatch === 'object' &&
    !Array.isArray(resultObj.settlementAccountMatch)
      ? (resultObj.settlementAccountMatch as Record<string, unknown>)
      : undefined) ||
    (dataObj?.settlementAccountMatch &&
    typeof dataObj.settlementAccountMatch === 'object' &&
    !Array.isArray(dataObj.settlementAccountMatch)
      ? (dataObj.settlementAccountMatch as Record<string, unknown>)
      : undefined);

  const dataErrObj =
    dataObj?.error && typeof dataObj.error === 'object' && !Array.isArray(dataObj.error)
      ? (dataObj.error as Record<string, unknown>)
      : undefined;
  const bodyErrObj =
    body.error && typeof body.error === 'object' && !Array.isArray(body.error)
      ? (body.error as Record<string, unknown>)
      : undefined;

  return {
    success: body.success,
    requestId: pickFirstString(body.requestId, dataObj?.requestId, dataObj?.id) || undefined,
    bank: pickFirstString(dataObj?.bank, resultObj?.bank, body.bank) || undefined,
    processingStatus: dataObj?.processingStatus ?? body.processingStatus,
    status: dataObj?.status ?? body.status,
    verified: dataObj?.verified ?? resultObj?.verified,
    providerOutcomeCode: pickFirstString(dataErrObj?.code, bodyErrObj?.code) || undefined,
    providerOutcomeRetryable:
      typeof dataErrObj?.retryable === 'boolean'
        ? dataErrObj.retryable
        : typeof bodyErrObj?.retryable === 'boolean'
        ? bodyErrObj.retryable
        : undefined,
    providerOutcomeDetail:
      pickFirstString(
        dataErrObj?.message,
        dataObj?.errorMessage,
        bodyErrObj?.message,
        body.errorMessage,
        typeof body.error === 'string' ? body.error : null,
        typeof dataObj?.error === 'string' ? dataObj.error : null
      ) || undefined,
    message: dataObj?.message ?? body.message,
    queuedAt: dataObj?.queuedAt,
    startedAt: dataObj?.startedAt,
    completedAt: dataObj?.completedAt,
    links: linksObj
      ? {
          pollAfterMs: linksObj.pollAfterMs,
        }
      : undefined,
    settlementAccountMatch: rawMatch
      ? {
          matched: rawMatch.matched,
          ambiguous: rawMatch.ambiguous,
          matchType: rawMatch.matchType,
          matchConfidence: rawMatch.matchConfidence,
          source: rawMatch.source,
          reason: rawMatch.reason,
          receiverAccount: maskSensitiveLogAccount(rawMatch.receiverAccount),
          matchedSettlementAccount: maskSensitiveLogAccount(rawMatch.matchedSettlementAccount),
        }
      : undefined,
    resultSummary: resultObj
      ? {
          status: resultObj.status ?? resultObj.transactionStatus,
          verified: resultObj.verified,
          amount: resultObj.amount ?? resultObj.settledAmount ?? resultObj.totalPaidAmount,
          currency: resultObj.currency,
          transactionDate: resultObj.transactionDate ?? resultObj.paymentDate,
          hasSenderAccount: Boolean(
            resultObj.payerTelebirrNo ||
              resultObj.senderAccount ||
              resultObj.payerAccount
          ),
          receiverAccount: maskSensitiveLogAccount(
            resultObj.creditedPartyAccountNo ??
              resultObj.receiverAccount ??
              resultObj.receiverAccountNumber ??
              resultObj.toAccount
          ),
        }
      : undefined,
  };
}

function logVerifyEtDiagnostic(
  stage: string,
  httpStatus: number,
  requestId: string | undefined,
  body: Record<string, unknown> | undefined
) {
  if (isProd) return;
  console.log(
    `[Verify.ET Diagnostic] ${stage} (HTTP ${httpStatus})`,
    JSON.stringify({
      requestId: requestId || undefined,
      ...sanitizeVerifyEtPayloadForLog(body),
    })
  );
}

function pickFirstString(...candidates: unknown[]): string | null {
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim().length > 0) {
      return c.trim();
    }
    if (c && typeof c === 'object') {
      const obj = c as Record<string, unknown>;
      if (typeof obj.name === 'string' && obj.name.trim().length > 0) {
        return obj.name.trim();
      }
      if (typeof obj.fullName === 'string' && obj.fullName.trim().length > 0) {
        return obj.fullName.trim();
      }
    }
  }
  return null;
}

function pickNestedAccount(candidate: unknown): string | null {
  if (!candidate || typeof candidate !== 'object') return null;
  const obj = candidate as Record<string, unknown>;
  for (const nestedKey of [
    'accountNumber',
    'accountNo',
    'account',
    'maskedAccount',
    'maskedAccountNumber',
    'accountMasked',
    'walletNumber',
    'wallet',
    'phone',
    'phoneNumber',
    'msisdn',
    'number',
  ]) {
    const val = obj[nestedKey];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
    if (typeof val === 'number' && Number.isFinite(val)) {
      return String(val);
    }
  }
  return null;
}

function pickFirstAccount(...candidates: unknown[]): string | null {
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim().length > 0) {
      return c.trim();
    }
    if (typeof c === 'number' && Number.isFinite(c)) {
      return String(c);
    }
    const nested = pickNestedAccount(c);
    if (nested) return nested;
  }
  return null;
}

function pickAmount(...candidates: unknown[]): number | string | null {
  for (const c of candidates) {
    if (typeof c === 'number' && Number.isFinite(c)) {
      return c;
    }
    if (typeof c === 'string' && c.trim().length > 0) {
      return c.trim();
    }
  }
  return null;
}

function extractSettlementAccountMatch(
  rawBody: Record<string, unknown>,
  rawData: Record<string, unknown>,
  result: Record<string, unknown>
): VerifyEtSettlementAccountMatch | null {
  const candidate =
    (result.settlementAccountMatch &&
    typeof result.settlementAccountMatch === 'object' &&
    !Array.isArray(result.settlementAccountMatch)
      ? (result.settlementAccountMatch as Record<string, unknown>)
      : null) ||
    (rawData.settlementAccountMatch &&
    typeof rawData.settlementAccountMatch === 'object' &&
    !Array.isArray(rawData.settlementAccountMatch)
      ? (rawData.settlementAccountMatch as Record<string, unknown>)
      : null) ||
    (rawBody.settlementAccountMatch &&
    typeof rawBody.settlementAccountMatch === 'object' &&
    !Array.isArray(rawBody.settlementAccountMatch)
      ? (rawBody.settlementAccountMatch as Record<string, unknown>)
      : null);

  if (!candidate) return null;

  return {
    matched: candidate.matched === true,
    ambiguous:
      typeof candidate.ambiguous === 'boolean' ? candidate.ambiguous : true,
    matchType: pickFirstString(candidate.matchType),
    matchConfidence: pickFirstString(candidate.matchConfidence, candidate.confidence),
    source: pickFirstString(candidate.source),
    reason: pickFirstString(candidate.reason, candidate.message),
    receiverAccount: pickFirstAccount(
      candidate.receiverAccount,
      candidate.receiverAccountNumber,
      candidate.maskedReceiverAccount
    ),
    matchedSettlementAccount: pickFirstAccount(
      candidate.matchedSettlementAccount,
      candidate.settlementAccount
    ),
  };
}

function normalizeVerifyEtPayload(
  rawBody: Record<string, unknown>,
  _fallbackReference?: string
): {
  state: 'pending' | 'verified' | 'failed';
  requestId?: string;
  pollAfterMs: number;
  processingStatus?: string;
  transactionStatus?: string | null;
  failureCategory?: 'not_found' | 'transaction_failed';
  errorCode?: string;
  retryable?: boolean;
  message?: string;
  provider?: VerifyEtMethod;
  transaction: VerifyEtNormalizedDetails | null;
  settlementAccountMatch: VerifyEtSettlementAccountMatch | null;
} {
  const rawData =
    rawBody.data && typeof rawBody.data === 'object' && !Array.isArray(rawBody.data)
      ? (rawBody.data as Record<string, unknown>)
      : rawBody.verification && typeof rawBody.verification === 'object' && !Array.isArray(rawBody.verification)
      ? (rawBody.verification as Record<string, unknown>)
      : rawBody;

  const result =
    rawData.result && typeof rawData.result === 'object' && !Array.isArray(rawData.result)
      ? (rawData.result as Record<string, unknown>)
      : rawData.transaction && typeof rawData.transaction === 'object' && !Array.isArray(rawData.transaction)
      ? (rawData.transaction as Record<string, unknown>)
      : rawData;

  const links =
    rawBody.links && typeof rawBody.links === 'object'
      ? (rawBody.links as Record<string, unknown>)
      : undefined;

  const requestId =
    pickFirstString(rawBody.requestId, rawData.requestId, rawData.id) || undefined;
  const rawPollAfter =
    typeof links?.pollAfterMs === 'number' && Number.isFinite(links.pollAfterMs)
      ? links.pollAfterMs
      : typeof rawData.pollAfterMs === 'number' && Number.isFinite(rawData.pollAfterMs)
      ? rawData.pollAfterMs
      : undefined;
  const pollAfterMs =
    rawPollAfter !== undefined ? Math.max(500, Math.min(15000, rawPollAfter)) : 1500;

  const bankRaw = (pickFirstString(rawData.bank, result.bank, rawBody.bank) || '').toLowerCase();
  const provider: VerifyEtMethod | undefined =
    bankRaw === 'telebirr' || bankRaw === 'cbe' ? bankRaw : undefined;

  const processingStatus =
    (pickFirstString(rawData.processingStatus, rawBody.processingStatus) || '').toLowerCase() ||
    undefined;
  const txStatusRaw = pickFirstString(
    result.transactionStatus,
    result.status,
    rawData.status,
    rawData.transactionStatus,
    result.paymentStatus,
    rawData.paymentStatus,
    result.state,
    rawData.state
  );
  const txStatusLower = (txStatusRaw || '').toLowerCase();

  const verifiedExplicit =
    typeof result.verified === 'boolean'
      ? result.verified
      : typeof rawData.verified === 'boolean'
      ? rawData.verified
      : undefined;

  const senderName = pickFirstString(
    result.senderName,
    result.payerName,
    result.payer,
    result.sender,
    result.fromName,
    result.from,
    result.customerName,
    rawData.senderName,
    rawData.payerName,
    rawData.payer,
    rawData.sender,
    rawData.fromName,
    rawData.from
  );
  const senderAccount = pickFirstAccount(
    result.payerTelebirrNo,
    result.senderAccount,
    result.senderAccountNumber,
    result.senderAccountNo,
    result.payerAccount,
    result.payerAccountNumber,
    result.payerAccountNo,
    result.senderWallet,
    result.senderPhone,
    result.payerPhone,
    result.fromAccount,
    result.debitAccount,
    pickNestedAccount(result.payer),
    pickNestedAccount(result.sender),
    rawData.payerTelebirrNo,
    rawData.senderAccount,
    rawData.senderAccountNumber,
    rawData.payerAccount,
    rawData.payerAccountNumber,
    rawData.senderPhone,
    rawData.payerPhone,
    rawData.fromAccount,
    pickNestedAccount(rawData.payer),
    pickNestedAccount(rawData.sender)
  );
  const receiverName = pickFirstString(
    result.receiverName,
    result.receiver,
    result.recipientName,
    result.recipient,
    result.creditedPartyName,
    result.toName,
    result.to,
    result.merchantName,
    rawData.receiverName,
    rawData.receiver,
    rawData.recipientName,
    rawData.recipient,
    rawData.creditedPartyName,
    rawData.merchantName
  );
  const settlementAccountMatch = extractSettlementAccountMatch(
    rawBody,
    rawData,
    result
  );

  const receiverAccount = pickFirstAccount(
    result.creditedPartyAccountNo,
    result.creditedAccount,
    result.creditedAccountNo,
    result.creditedAccountNumber,
    result.destinationAccount,
    result.destinationAccountNumber,
    result.receiverAccount,
    result.receiverAccountNumber,
    result.receiverAccountNo,
    result.receiverAccountMasked,
    result.recipientAccount,
    result.recipientAccountNumber,
    result.recipientAccountNo,
    result.receiverWallet,
    result.receiverPhone,
    result.recipientPhone,
    result.merchantAccount,
    result.toAccount,
    result.creditAccount,
    pickNestedAccount(result.receiver),
    pickNestedAccount(result.recipient),
    rawData.creditedPartyAccountNo,
    rawData.creditedAccount,
    rawData.creditedAccountNo,
    rawData.destinationAccount,
    rawData.receiverAccount,
    rawData.receiverAccountNumber,
    rawData.receiverAccountMasked,
    rawData.recipientAccount,
    rawData.recipientAccountNumber,
    rawData.receiverPhone,
    rawData.toAccount,
    pickNestedAccount(rawData.receiver),
    pickNestedAccount(rawData.recipient),
    rawBody.creditedPartyAccountNo,
    rawBody.receiverAccount,
    rawBody.receiverAccountNumber,
    rawBody.recipientAccount,
    rawBody.toAccount,
    settlementAccountMatch?.receiverAccount,
    settlementAccountMatch?.matched && !settlementAccountMatch?.ambiguous
      ? settlementAccountMatch.matchedSettlementAccount
      : null
  );
  const transactionDate = pickFirstString(
    result.transactionDate,
    result.paymentDate,
    result.dateTime,
    result.date,
    result.paidAt,
    result.completedAt,
    result.timestamp,
    rawData.transactionDate,
    rawData.paymentDate,
    rawData.dateTime,
    rawData.date,
    rawData.paidAt
  );
  const amount = pickAmount(
    result.amount,
    result.settledAmount,
    result.transferredAmount,
    result.totalPaidAmount,
    result.totalAmount,
    result.transactionAmount,
    rawData.amount,
    rawData.settledAmount,
    rawData.totalAmount,
    rawData.transactionAmount
  );
  const currency = pickFirstString(result.currency, rawData.currency);
  const referenceNumber = pickFirstString(
    result.reference,
    result.referenceNumber,
    result.transactionNumber,
    result.transactionId,
    result.receiptNumber,
    result.receiptNo,
    result.refNo,
    result.txId,
    rawData.reference,
    rawData.referenceNumber,
    rawData.transactionNumber,
    rawData.transactionId,
    rawData.receiptNumber
  );

  const hasTransactionDetails = Boolean(
    senderName ||
      senderAccount ||
      receiverName ||
      receiverAccount ||
      amount !== null ||
      transactionDate ||
      txStatusRaw
  );

  let state: 'pending' | 'verified' | 'failed' = 'failed';
  let failureCategory: 'not_found' | 'transaction_failed' | undefined;

  // 1. Official Verify.ET lifecycle check via processingStatus first:
  // Continue while queued/running (even on HTTP 200 with verified: false)
  if (
    processingStatus === 'queued' ||
    processingStatus === 'running' ||
    processingStatus === 'pending' ||
    processingStatus === 'processing'
  ) {
    state = 'pending';
  } else if (processingStatus === 'failed') {
    state = 'failed';
    failureCategory = txStatusLower === 'not_found' ? 'not_found' : 'transaction_failed';
  } else if (processingStatus === 'completed') {
    if (txStatusLower === 'not_found') {
      state = 'failed';
      failureCategory = 'not_found';
    } else if (
      txStatusLower === 'failed' ||
      txStatusLower === 'rejected' ||
      txStatusLower === 'cancelled' ||
      txStatusLower === 'invalid' ||
      verifiedExplicit === false ||
      rawBody.success === false
    ) {
      state = 'failed';
      failureCategory = 'transaction_failed';
    } else if (
      verifiedExplicit === true &&
      (txStatusLower === 'success' ||
        txStatusLower === 'completed' ||
        txStatusLower === 'verified' ||
        txStatusLower === 'paid' ||
        !txStatusLower)
    ) {
      state = 'verified';
    } else if (hasTransactionDetails && txStatusLower === 'success') {
      state = 'verified';
    } else {
      state = 'failed';
      failureCategory = 'transaction_failed';
    }
  } else {
    // Fallback when processingStatus is absent (e.g. legacy/immediate payload)
    if (
      txStatusLower === 'pending' ||
      txStatusLower === 'processing' ||
      txStatusLower === 'queued' ||
      txStatusLower === 'running'
    ) {
      state = 'pending';
    } else if (txStatusLower === 'not_found') {
      state = 'failed';
      failureCategory = 'not_found';
    } else if (
      txStatusLower === 'failed' ||
      txStatusLower === 'rejected' ||
      txStatusLower === 'cancelled' ||
      txStatusLower === 'invalid' ||
      rawBody.success === false ||
      verifiedExplicit === false
    ) {
      state = 'failed';
      failureCategory = 'transaction_failed';
    } else if (
      verifiedExplicit === true ||
      txStatusLower === 'completed' ||
      txStatusLower === 'verified' ||
      txStatusLower === 'success' ||
      txStatusLower === 'paid' ||
      (rawBody.success === true && hasTransactionDetails)
    ) {
      state = 'verified';
    } else if (rawBody.success === true && requestId) {
      state = 'pending';
    } else {
      state = 'failed';
      failureCategory = 'transaction_failed';
    }
  }

  const dataErrorObj =
    rawData.error && typeof rawData.error === 'object'
      ? (rawData.error as Record<string, unknown>)
      : undefined;
  const rawErrorObj =
    rawBody.error && typeof rawBody.error === 'object'
      ? (rawBody.error as Record<string, unknown>)
      : undefined;

  const errorCode =
    pickFirstString(
      dataErrorObj?.code,
      rawErrorObj?.code,
      rawData.errorCode,
      rawBody.code
    ) || undefined;
  const retryable =
    typeof dataErrorObj?.retryable === 'boolean'
      ? dataErrorObj.retryable
      : typeof rawErrorObj?.retryable === 'boolean'
      ? rawErrorObj.retryable
      : undefined;

  const errorText = pickFirstString(
    dataErrorObj?.message,
    rawData.errorMessage,
    result.errorMessage,
    rawErrorObj?.message,
    typeof rawBody.error === 'string' ? rawBody.error : null,
    typeof rawData.error === 'string' ? rawData.error : null
  );

  let message: string | undefined;
  if (state === 'failed') {
    message =
      errorText ||
      pickFirstString(result.message, rawData.message, rawBody.message) ||
      (failureCategory === 'not_found'
        ? 'Transaction was not found on the provider. Please verify the reference number and try again.'
        : 'Transaction verification failed.');
  } else if (state === 'pending') {
    message =
      pickFirstString(rawBody.message, rawData.message, result.message) ||
      (processingStatus === 'running'
        ? 'Verify.ET is currently verifying the transaction with the provider...'
        : 'Verification request is queued on Verify.ET...');
  } else {
    message = pickFirstString(rawBody.message, rawData.message, result.message) || undefined;
  }

  return {
    state,
    requestId,
    pollAfterMs,
    processingStatus,
    transactionStatus: txStatusRaw,
    failureCategory,
    errorCode,
    retryable,
    message,
    provider,
    settlementAccountMatch,
    transaction:
      state === 'verified' && hasTransactionDetails
        ? {
            status: txStatusRaw,
            senderName,
            senderAccount,
            receiverName,
            receiverAccount,
            transactionDate,
            amount,
            currency,
            referenceNumber,
          }
        : null,
  };
}

async function fetchVerifyEtJson(
  url: string,
  options: RequestInit
): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    const text = await response.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = { message: text || `HTTP ${response.status}` };
    }
    return { ok: response.ok, status: response.status, body: parsed };
  } finally {
    clearTimeout(timeout);
  }
}

function getEnabledPlayerPaymentMethods() {
  const settings = adminWalletService.getPaymentSettings();
  if (!settings.depositsEnabled) {
    return [];
  }
  const methods: Array<{
    method: VerifyEtMethod;
    enabled: boolean;
    accounts: ReceivingAccountConfig[];
  }> = [];

  for (const method of ['telebirr', 'cbe'] as const) {
    const enabledInSettings = method === 'telebirr' ? settings.telebirrEnabled : settings.cbeEnabled;
    if (!enabledInSettings || !paymentMethodSettings[method]?.enabled) continue;
    const activeAccounts = receivingAccounts.filter(
      (acc) => acc.method === method && acc.isActive
    );
    if (activeAccounts.length === 0) continue;
    methods.push({
      method,
      enabled: true,
      accounts: activeAccounts.map((acc) => ({
        id: acc.id,
        method: acc.method,
        accountNumber: acc.accountNumber,
        accountName: acc.accountName,
        isActive: acc.isActive,
        createdAt: acc.createdAt,
      })),
    });
  }

  return methods;
}

// GET /api/verify-et/payment-methods - Enabled & properly configured methods for authenticated players
app.get('/api/verify-et/payment-methods', (req: Request, res: Response) => {
  const user = getAuthenticatedSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Please sign in to view available payment methods.' });
  }
  res.json({ methods: getEnabledPlayerPaymentMethods() });
});

// GET /api/verify-et/receiving-accounts - Active receiving numbers for enabled methods (authenticated players only)
app.get('/api/verify-et/receiving-accounts', (req: Request, res: Response) => {
  const user = getAuthenticatedSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Please sign in to view assigned receiving accounts.' });
  }
  const active = getEnabledPlayerPaymentMethods().flatMap((m) => m.accounts);
  res.json({ accounts: active });
});

// Admin Payment Settings API (Strictly Admin role only)
app.get('/api/admin/payment-settings', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }
  res.json({
    methods: paymentMethodSettings,
    accounts: receivingAccounts,
  });
});

app.patch('/api/admin/payment-settings/methods/:method', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  const methodParam = req.params.method;
  if (methodParam !== 'telebirr' && methodParam !== 'cbe') {
    return res.status(400).json({ error: 'Payment method must be telebirr or cbe.' });
  }
  if (typeof req.body?.enabled !== 'boolean') {
    return res.status(400).json({ error: 'Boolean enabled flag is required.' });
  }

  const prevEnabled = paymentMethodSettings[methodParam].enabled;
  paymentMethodSettings[methodParam] = {
    enabled: req.body.enabled,
    updatedAt: Date.now(),
  };

  adminWalletService.savePaymentSettings(
    {
      ...(methodParam === 'telebirr' ? { telebirrEnabled: req.body.enabled } : { cbeEnabled: req.body.enabled }),
      reason:
        typeof req.body?.reason === 'string' && req.body.reason.trim()
          ? req.body.reason.trim()
          : `${methodParam.toUpperCase()} payment method ${req.body.enabled ? 'enabled' : 'disabled'} by admin`,
    },
    { id: auth.caller!.id, displayName: auth.caller!.displayName, role: 'admin' }
  );

  logAuditEvent(
    auth.caller!.id,
    auth.caller!.displayName,
    auth.caller!.role,
    req.body.enabled ? 'PAYMENT_METHOD_ENABLED' : 'PAYMENT_METHOD_DISABLED',
    'settings',
    methodParam,
    `${methodParam.toUpperCase()} payment method changed from ${prevEnabled ? 'enabled' : 'disabled'} to ${req.body.enabled ? 'enabled' : 'disabled'}.`,
    req.body.enabled ? 'info' : 'warning'
  );
  saveStateToDisk();

  res.json({
    success: true,
    methods: paymentMethodSettings,
    accounts: receivingAccounts,
  });
});

function handleCreateReceivingAccount(req: Request, res: Response) {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  const validation = validateReceivingAccountInput(
    req.body?.method,
    req.body?.accountNumber,
    req.body?.accountName
  );
  if (
    !validation.valid ||
    !validation.method ||
    !validation.accountNumber ||
    !validation.accountName
  ) {
    return res.status(400).json({ error: validation.error || 'Invalid receiving account.' });
  }

  const newKey = canonicalAccountKey(validation.method, validation.accountNumber);
  const duplicate = receivingAccounts.some(
    (acc) =>
      acc.method === validation.method &&
      canonicalAccountKey(acc.method, acc.accountNumber) === newKey
  );
  if (duplicate) {
    return res.status(409).json({
      error: `This ${validation.method === 'telebirr' ? 'Telebirr' : 'CBE'} receiving number already exists.`,
    });
  }

  const newAccount: ReceivingAccountConfig = {
    id: `recv-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    method: validation.method,
    accountNumber: validation.accountNumber,
    accountName: validation.accountName,
    isActive: req.body?.isActive !== undefined ? Boolean(req.body.isActive) : true,
    createdAt: Date.now(),
  };

  receivingAccounts.unshift(newAccount);
  syncReceivingAccountToSqlite(newAccount, true);
  logAuditEvent(
    auth.caller!.id,
    auth.caller!.displayName,
    auth.caller!.role,
    'PAYMENT_ACCOUNT_ADDED',
    'settings',
    newAccount.id,
    `Added ${newAccount.method.toUpperCase()} receiving account ${newAccount.accountNumber} (${newAccount.accountName})`,
    'info'
  );
  saveStateToDisk();

  return res.status(201).json({
    success: true,
    account: newAccount,
    methods: paymentMethodSettings,
    accounts: receivingAccounts,
  });
}

function handleUpdateReceivingAccount(req: Request, res: Response) {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  const targetId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  const target = receivingAccounts.find((acc) => acc.id === targetId);
  if (!target) {
    return res.status(404).json({ error: 'Receiving account not found.' });
  }

  const prevNumber = target.accountNumber;
  const prevName = target.accountName;
  const prevActive = target.isActive;

  if (req.body?.accountNumber !== undefined || req.body?.accountName !== undefined) {
    const nextNumber =
      req.body?.accountNumber !== undefined ? req.body.accountNumber : target.accountNumber;
    const nextName =
      req.body?.accountName !== undefined ? req.body.accountName : target.accountName;
    const validation = validateReceivingAccountInput(target.method, nextNumber, nextName);
    if (!validation.valid || !validation.accountNumber || !validation.accountName) {
      return res.status(400).json({ error: validation.error || 'Invalid receiving account.' });
    }
    const nextKey = canonicalAccountKey(target.method, validation.accountNumber);
    const duplicate = receivingAccounts.some(
      (acc) =>
        acc.id !== target.id &&
        acc.method === target.method &&
        canonicalAccountKey(acc.method, acc.accountNumber) === nextKey
    );
    if (duplicate) {
      return res.status(409).json({
        error: `Another ${target.method === 'telebirr' ? 'Telebirr' : 'CBE'} entry already uses this number.`,
      });
    }
    target.accountNumber = validation.accountNumber;
    target.accountName = validation.accountName;
  }

  if (typeof req.body?.isActive === 'boolean') {
    target.isActive = req.body.isActive;
  }
  target.updatedAt = Date.now();
  syncReceivingAccountToSqlite(target, true);

  logAuditEvent(
    auth.caller!.id,
    auth.caller!.displayName,
    auth.caller!.role,
    'PAYMENT_ACCOUNT_UPDATED',
    'settings',
    target.id,
    `Updated ${target.method.toUpperCase()} account: ${prevNumber} (${prevName}, active=${prevActive}) -> ${target.accountNumber} (${target.accountName}, active=${target.isActive})`,
    'info'
  );
  saveStateToDisk();

  return res.json({
    success: true,
    account: target,
    methods: paymentMethodSettings,
    accounts: receivingAccounts,
  });
}

function handleDeleteReceivingAccount(req: Request, res: Response) {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }

  const targetId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  const idx = receivingAccounts.findIndex((acc) => acc.id === targetId);
  if (idx === -1) {
    return res.status(404).json({ error: 'Receiving account not found.' });
  }

  const [removed] = receivingAccounts.splice(idx, 1);
  adminWalletService.deleteReceivingAccountFromDb(removed.id);
  logAuditEvent(
    auth.caller!.id,
    auth.caller!.displayName,
    auth.caller!.role,
    'PAYMENT_ACCOUNT_DELETED',
    'settings',
    removed.id,
    `Removed ${removed.method.toUpperCase()} receiving account ${removed.accountNumber} (${removed.accountName})`,
    'warning'
  );
  saveStateToDisk();

  return res.json({
    success: true,
    methods: paymentMethodSettings,
    accounts: receivingAccounts,
  });
}

app.post('/api/admin/payment-settings/accounts', handleCreateReceivingAccount);
app.patch('/api/admin/payment-settings/accounts/:id', handleUpdateReceivingAccount);
app.delete('/api/admin/payment-settings/accounts/:id', handleDeleteReceivingAccount);

// Legacy admin receiving-accounts endpoints (strictly admin-authorized as well)
app.get('/api/admin/receiving-accounts', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) {
    return res.status(auth.status || 403).json({ error: auth.error });
  }
  res.json({ methods: paymentMethodSettings, accounts: receivingAccounts });
});
app.post('/api/admin/receiving-accounts', handleCreateReceivingAccount);
app.patch('/api/admin/receiving-accounts/:id', handleUpdateReceivingAccount);
app.delete('/api/admin/receiving-accounts/:id', handleDeleteReceivingAccount);

// POST /api/verify-et/verify - Verify Telebirr or CBE transaction via Verify.ET & credit atomically ONLY if verified+matched+exact ETB
app.post('/api/verify-et/verify', async (req: Request, res: Response) => {
  const user = getAuthenticatedSessionUser(req);
  if (!user) {
    return res.status(401).json({
      success: false,
      state: 'failed',
      error: 'Please sign in before verifying a transaction.',
    });
  }

  const tamperCheck = detectManipulatedDepositPayload(req, user, 'POST /api/verify-et/verify');
  if (tamperCheck.tampered) {
    return res.status(tamperCheck.status || 400).json({
      success: false,
      state: 'failed',
      failureCategory: 'validation',
      code: tamperCheck.code,
      error: tamperCheck.reason || 'Invalid deposit verification payload.',
    });
  }

  const amountValidation = validateDepositAmountInput(req.body?.depositAmount);
  if (!amountValidation.valid || amountValidation.amount === undefined) {
    return res.status(400).json({
      success: false,
      state: 'failed',
      failureCategory: 'validation',
      error: amountValidation.error || 'Please enter a valid deposit amount.',
    });
  }

  const validation = validateVerifyEtRequest(
    req.body?.method,
    req.body?.reference
  );
  if (!validation.valid || !validation.method || !validation.reference) {
    return res.status(400).json({
      success: false,
      state: 'failed',
      failureCategory: 'validation',
      error: validation.error || 'Invalid verification input.',
    });
  }

  const methodLabel = validation.method === 'telebirr' ? 'Telebirr' : 'CBE';
  const paySettings = adminWalletService.getPaymentSettings();

  if (!paySettings.depositsEnabled) {
    return res.status(400).json({
      success: false,
      state: 'failed',
      code: 'DEPOSITS_DISABLED',
      provider: validation.method,
      error: 'Deposits are currently disabled by the administrator.',
    });
  }

  const methodEnabledInSettings =
    validation.method === 'telebirr' ? paySettings.telebirrEnabled : paySettings.cbeEnabled;
  if (!methodEnabledInSettings || !paymentMethodSettings[validation.method]?.enabled) {
    return res.status(400).json({
      success: false,
      state: 'failed',
      code: 'PAYMENT_METHOD_DISABLED',
      provider: validation.method,
      error: `${methodLabel} deposits are currently disabled by the administrator.`,
    });
  }

  const activeDbAccounts = adminWalletService
    .listReceivingAccounts()
    .filter(
      (acc) =>
        acc.provider.toLowerCase() === validation.method &&
        acc.isActive &&
        acc.isAuthorized
    );
  const activeMethodAccounts =
    activeDbAccounts.length > 0
      ? activeDbAccounts.map((acc) => ({
          id: acc.id,
          method: validation.method!,
          accountNumber: acc.accountNumber,
          accountName: acc.accountHolderName,
          isActive: acc.isActive,
          createdAt: acc.createdAt,
        }))
      : receivingAccounts.filter(
          (acc) => acc.method === validation.method && acc.isActive
        );

  if (activeMethodAccounts.length === 0) {
    return res.status(400).json({
      success: false,
      state: 'failed',
      provider: validation.method,
      error: `No active ${methodLabel} receiving account is configured by the administrator.`,
    });
  }

  const selectedReceivingAccountId =
    typeof req.body?.selectedReceivingAccountId === 'string'
      ? req.body.selectedReceivingAccountId.trim()
      : undefined;

  const targetAccount =
    (selectedReceivingAccountId &&
      activeMethodAccounts.find((acc) => acc.id === selectedReceivingAccountId)) ||
    activeMethodAccounts[0];

  const settlementAccountSnapshot: SettlementAccountSnapshot = {
    id: targetAccount.id,
    accountNumber: targetAccount.accountNumber,
    accountName: targetAccount.accountName,
  };

  if (amountValidation.amount < paySettings.minDepositETB) {
    return res.status(400).json({
      success: false,
      state: 'failed',
      failureCategory: 'validation',
      code: 'BELOW_MIN_DEPOSIT',
      provider: validation.method,
      error: `Minimum deposit is ${paySettings.minDepositETB.toFixed(2)} ETB.`,
    });
  }
  if (amountValidation.amount > paySettings.maxDepositETB) {
    return res.status(400).json({
      success: false,
      state: 'failed',
      failureCategory: 'validation',
      code: 'ABOVE_MAX_DEPOSIT',
      provider: validation.method,
      error: `Maximum single deposit is ${paySettings.maxDepositETB.toFixed(2)} ETB.`,
    });
  }

  adminWalletService.syncUserRecord(user);
  const preRestriction = adminWalletService.getPlayerRiskRestriction(user.id);
  if (preRestriction.scope === 'DEPOSIT' || preRestriction.scope === 'BOTH') {
    const expiryText = preRestriction.expiresAt
      ? ` (expires ${new Date(preRestriction.expiresAt).toLocaleString()})`
      : ' (until removed by an administrator)';
    return res.status(403).json({
      success: false,
      state: 'failed',
      failureCategory: 'validation',
      code: 'PLAYER_DEPOSIT_RESTRICTED',
      provider: validation.method,
      restriction: preRestriction,
      error: `Your account deposits are temporarily restricted${expiryText}: ${preRestriction.reason || 'Administrative review'}.`,
    });
  }
  const preAllowance = adminWalletService.getPlayerDepositAllowance(user.id);
  if (amountValidation.amount > preAllowance.dailyRemainingETB) {
    return res.status(400).json({
      success: false,
      state: 'failed',
      failureCategory: 'validation',
      code: 'DAILY_DEPOSIT_LIMIT_EXCEEDED',
      provider: validation.method,
      error: `Daily deposit limit (${paySettings.dailyDepositLimitETB.toFixed(2)} ETB) exceeded. Remaining allowance today: ${preAllowance.dailyRemainingETB.toFixed(2)} ETB.`,
    });
  }

  const apiKey = (process.env.VERIFY_ET_API_KEY || '').trim();
  if (!apiKey) {
    return res.status(503).json({
      success: false,
      state: 'failed',
      code: 'VERIFY_ET_NOT_CONFIGURED',
      error:
        'Verify.ET API key (VERIFY_ET_API_KEY) is not configured on the server. Add it in your environment secrets to enable live verification.',
    });
  }

  const idempotencyKey =
    typeof req.headers['idempotency-key'] === 'string' && req.headers['idempotency-key'].trim()
      ? req.headers['idempotency-key'].trim()
      : null;

  let reservedDeposit: any;
  try {
    adminWalletService.syncUserRecord(user);
    const reservation = adminWalletService.reserveDepositAttempt({
      playerId: user.id,
      provider: validation.method,
      reference: validation.reference,
      declaredAmountEtb: amountValidation.amount,
      receivingAccountId: settlementAccountSnapshot.id,
      receivingAccountNumber: settlementAccountSnapshot.accountNumber,
      receivingAccountHolderName: settlementAccountSnapshot.accountName,
      idempotencyKey,
      enforceMinMaxLimits: true,
    });

    if (reservation.outcome === 'DUPLICATE') {
      logAuditEvent(
        user.id,
        user.displayName,
        user.role,
        'DEPOSIT_DUPLICATE_REJECTED',
        'player',
        reservation.existingDepositId || user.id,
        `Duplicate ${methodLabel} reference rejected: ${validation.reference}`,
        'warning'
      );
      saveStateToDisk();
      return res.status(409).json({
        success: false,
        state: 'failed',
        depositStatus: 'DUPLICATE',
        failureCategory: 'duplicate',
        code: 'DUPLICATE_REFERENCE',
        provider: validation.method,
        error: reservation.reason,
      });
    }

    if (reservation.outcome === 'IDEMPOTENT_REPLAY') {
      const existing = reservation.depositRow;
      if (existing.deposit_status !== 'PENDING') {
        const mappedRec = adminWalletService.mapDepositRowToRecord(existing);
        const synced = syncUserBalanceFromDb(user.id);
        const creditedAmt =
          existing.processing_status === 'credited'
            ? existing.verified_amount_minor
              ? minorToEtb(existing.verified_amount_minor)
              : minorToEtb(existing.declared_amount_minor)
            : undefined;
        return res.status(200).json({
          success: existing.deposit_status === 'VERIFIED',
          state: existing.deposit_status === 'VERIFIED' ? 'verified' : 'failed',
          alreadyApplied: true,
          depositId: existing.id,
          depositStatus: existing.deposit_status,
          credited: existing.processing_status === 'credited',
          creditedAmountETB: creditedAmt,
          newBalanceETB: synced?.balance,
          provider: validation.method,
          requestId: existing.verify_et_request_id || undefined,
          message: mappedRec.verification?.reason,
          error: existing.deposit_status === 'VERIFIED' ? undefined : existing.failure_reason || undefined,
        });
      }
      reservedDeposit = existing;
    } else {
      reservedDeposit = reservation.depositRow;
    }
  } catch (reserveErr) {
    if (reserveErr instanceof AdminWalletError) {
      const isRateLimited =
        reserveErr.code === 'RATE_LIMIT_EXCEEDED' ||
        reserveErr.code === 'TEMPORARY_DEPOSIT_RESTRICTION';
      const restriction = adminWalletService.getPlayerRiskRestriction(user.id);
      const cooldown =
        isRateLimited || reserveErr.code === 'PLAYER_DEPOSIT_RESTRICTED'
          ? adminWalletService.getPlayerDepositCooldown(user.id)
          : null;
      return res.status(reserveErr.statusCode).json({
        success: false,
        state: 'failed',
        failureCategory: isRateLimited ? 'rate_limit' : 'validation',
        rateLimited: isRateLimited,
        retryAfterSeconds: cooldown?.remainingSeconds || (isRateLimited ? 60 : undefined),
        depositLockedUntil: cooldown?.cooldownUntil ?? undefined,
        restriction,
        code: reserveErr.code,
        provider: validation.method,
        error: reserveErr.message,
      });
    }
    return res.status(500).json({
      success: false,
      state: 'failed',
      provider: validation.method,
      error: 'Unable to reserve deposit verification request.',
    });
  }

  const dedupeKey = `${user.id}:${validation.method}:${validation.reference.toLowerCase()}`;
  inFlightVerifications.add(dedupeKey);
  cleanupPendingVerificationMeta();

  try {
    const baseUrl = getSafeVerifyEtBaseUrl();

    // If replaying a pending reservation that already has a Verify.ET requestId, poll instead of creating a new one
    if (reservedDeposit.verify_et_request_id) {
      const pollUrl = `${baseUrl}/api/verify/${encodeURIComponent(reservedDeposit.verify_et_request_id)}`;
      const pollRes = await fetchVerifyEtJson(pollUrl, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'x-api-key': apiKey,
        },
      });
      logVerifyEtDiagnostic(
        'GET /api/verify/:requestId (idempotent-replay)',
        pollRes.status,
        reservedDeposit.verify_et_request_id,
        pollRes.body
      );

      if (pollRes.ok || pollRes.status === 202) {
        const normalized = normalizeVerifyEtPayload(pollRes.body, validation.reference);
        const depositValidation =
          normalized.state === 'verified'
            ? evaluateDepositMatch(
                normalized,
                amountValidation.amount,
                settlementAccountSnapshot,
                validation.method
              )
            : null;

        const settlement = adminWalletService.applyVerifyEtVerificationResult({
          depositId: reservedDeposit.id,
          playerId: user.id,
          verifyEtState: normalized.state,
          requestId: normalized.requestId || reservedDeposit.verify_et_request_id,
          transactionStatus: normalized.transactionStatus,
          processingStatus: normalized.processingStatus,
          verifiedAmountEtb: depositValidation?.verifiedAmount ?? parseNumericAmount(normalized.transaction?.amount),
          verifiedCurrency: normalized.transaction?.currency ?? 'ETB',
          providerReference: normalized.transaction?.referenceNumber ?? null,
          receiverAccount:
            normalized.transaction?.receiverAccount ??
            normalized.settlementAccountMatch?.matchedSettlementAccount ??
            null,
          receiverName: normalized.transaction?.receiverName ?? null,
          payerAccount: normalized.transaction?.senderAccount ?? null,
          payerName: normalized.transaction?.senderName ?? null,
          settlementMatched: normalized.settlementAccountMatch?.matched ?? null,
          settlementAmbiguous: normalized.settlementAccountMatch?.ambiguous ?? null,
          matchedSettlementAccount: normalized.settlementAccountMatch?.matchedSettlementAccount ?? null,
          matchReason: depositValidation?.message ?? normalized.settlementAccountMatch?.reason ?? null,
          failureReason:
            normalized.state === 'failed'
              ? normalized.message || 'Verification failed'
              : depositValidation && !depositValidation.canMakeDeposit
              ? depositValidation.message
              : null,
          rawPayload: pollRes.body,
          autoCredit: true,
          actor: { id: user.id, displayName: user.displayName, role: user.role },
        });
        const synced = syncUserBalanceFromDb(user.id);
        saveStateToDisk();
        if (settlement.credited && !settlement.alreadyCredited) {
          emitWalletUpdatedToUser(user.id, 'DEPOSIT_CREDITED');
        }

        if (normalized.state !== 'pending') {
          pendingVerificationMeta.delete(reservedDeposit.verify_et_request_id);
        }

        if (normalized.state === 'failed') {
          return res.status(200).json({
            success: false,
            state: 'failed',
            depositId: reservedDeposit.id,
            depositStatus: settlement.depositStatus,
            credited: false,
            failureCategory: normalized.failureCategory || 'transaction_failed',
            processingStatus: normalized.processingStatus,
            transactionStatus: normalized.transactionStatus,
            errorCode: normalized.errorCode,
            retryable: normalized.retryable,
            provider: validation.method,
            requestId: normalized.requestId || reservedDeposit.verify_et_request_id,
            error: normalized.message || 'Transaction could not be verified by Verify.ET.',
            transaction: normalized.transaction,
            settlementAccountMatch: normalized.settlementAccountMatch,
            depositValidation: null,
          });
        }

        return res.status(normalized.state === 'pending' ? 202 : 200).json({
          success: settlement.depositStatus !== 'DUPLICATE',
          state: normalized.state,
          depositId: reservedDeposit.id,
          depositStatus: settlement.depositStatus,
          credited: settlement.credited,
          creditedAmountETB: settlement.credited
            ? (depositValidation?.verifiedAmount ?? amountValidation.amount)
            : undefined,
          alreadyApplied: settlement.alreadyCredited,
          newBalanceETB: synced?.balance ?? settlement.newBalanceETB,
          provider: validation.method,
          requestId: normalized.requestId || reservedDeposit.verify_et_request_id,
          pollAfterMs: normalized.pollAfterMs,
          processingStatus: normalized.processingStatus,
          transactionStatus: normalized.transactionStatus,
          message: settlement.credited
            ? `Deposit Made Successfully — ${(depositValidation?.verifiedAmount ?? amountValidation.amount).toFixed(2)} ETB credited to your wallet.`
            : normalized.message,
          transaction: normalized.transaction,
          settlementAccountMatch: normalized.settlementAccountMatch,
          depositValidation,
        });
      }
    }

    const endpoint = `${baseUrl}/api/verify?waitMs=8000`;
    const verifyIdempotencyKey = idempotencyKey || `bingo-dep-${reservedDeposit.id}`;

    const verifyPayload: Record<string, string> =
      validation.method === 'telebirr'
        ? {
            bank: 'telebirr',
            transactionNumber: validation.reference,
            settlementAccount: settlementAccountSnapshot.accountNumber,
          }
        : {
            bank: 'cbe',
            reference: validation.reference,
            settlementAccount: settlementAccountSnapshot.accountNumber,
          };

    if (validation.method === 'cbe' && validation.inputType === 'reference') {
      const digits = settlementAccountSnapshot.accountNumber.replace(/\D/g, '');
      if (digits.length === 13) {
        verifyPayload.accountNumber = digits;
      } else if (digits.length >= 8) {
        verifyPayload.accountSuffix = digits.slice(-8);
      }
    }

    const initialResult = await fetchVerifyEtJson(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'x-api-key': apiKey,
        'Idempotency-Key': verifyIdempotencyKey,
      },
      body: JSON.stringify(verifyPayload),
    });

    const initialReqId =
      pickFirstString(
        initialResult.body.requestId,
        (initialResult.body.data as Record<string, unknown> | undefined)?.requestId,
        (initialResult.body.data as Record<string, unknown> | undefined)?.id
      ) || undefined;
    logVerifyEtDiagnostic('POST /api/verify', initialResult.status, initialReqId, initialResult.body);

    if (!initialResult.ok && initialResult.status !== 202) {
      const apiErrMsg =
        extractVerifyEtErrorMessage(initialResult.body) ||
        `Verify.ET returned HTTP ${initialResult.status}.`;

      adminWalletService.applyVerifyEtVerificationResult({
        depositId: reservedDeposit.id,
        playerId: user.id,
        verifyEtState: 'failed',
        requestId: initialReqId ?? null,
        failureReason: apiErrMsg,
        rawPayload: initialResult.body,
        autoCredit: false,
        actor: { id: user.id, displayName: user.displayName, role: user.role },
      });
      saveStateToDisk();

      return res.status(initialResult.status >= 400 && initialResult.status < 600 ? initialResult.status : 502).json({
        success: false,
        state: 'failed',
        depositId: reservedDeposit.id,
        depositStatus: 'FAILED',
        credited: false,
        failureCategory: 'api_error',
        provider: validation.method,
        error: apiErrMsg,
      });
    }

    let normalized = normalizeVerifyEtPayload(initialResult.body, validation.reference);
    let latestBody = initialResult.body;

    if (normalized.requestId && normalized.state === 'pending') {
      pendingVerificationMeta.set(normalized.requestId, {
        requestId: normalized.requestId,
        userId: user.id,
        method: validation.method,
        referenceKey: dedupeKey,
        depositAmount: amountValidation.amount,
        settlementAccountSnapshot,
        createdAt: Date.now(),
      });
      saveStateToDisk();
    }

    if (normalized.state === 'pending' && normalized.requestId) {
      const waitMs = Math.min(normalized.pollAfterMs ?? 1500, 2000);
      await new Promise((resolve) => setTimeout(resolve, waitMs));

      const pollUrl = `${baseUrl}/api/verify/${encodeURIComponent(normalized.requestId)}`;
      try {
        const pollRes = await fetchVerifyEtJson(pollUrl, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'x-api-key': apiKey,
          },
        });
        logVerifyEtDiagnostic(
          'GET /api/verify/:requestId (initial-poll)',
          pollRes.status,
          normalized.requestId,
          pollRes.body
        );

        if (pollRes.ok || pollRes.status === 202) {
          normalized = normalizeVerifyEtPayload(pollRes.body, validation.reference);
          latestBody = pollRes.body;
        } else if (pollRes.status === 401 || pollRes.status === 403 || pollRes.status === 404) {
          const pollErrMsg =
            extractVerifyEtErrorMessage(pollRes.body) ||
            `Verify.ET returned HTTP ${pollRes.status}.`;
          pendingVerificationMeta.delete(normalized.requestId);
          adminWalletService.applyVerifyEtVerificationResult({
            depositId: reservedDeposit.id,
            playerId: user.id,
            verifyEtState: 'failed',
            requestId: normalized.requestId,
            failureReason: pollErrMsg,
            rawPayload: pollRes.body,
            autoCredit: false,
            actor: { id: user.id, displayName: user.displayName, role: user.role },
          });
          saveStateToDisk();
          return res.status(pollRes.status).json({
            success: false,
            state: 'failed',
            depositId: reservedDeposit.id,
            depositStatus: 'FAILED',
            credited: false,
            failureCategory: 'api_error',
            provider: validation.method,
            requestId: normalized.requestId,
            error: pollErrMsg,
          });
        }
      } catch {
        // Preserve pending requestId so client polling continues
      }
    }

    if (normalized.requestId && normalized.state !== 'pending') {
      pendingVerificationMeta.delete(normalized.requestId);
    }

    const depositValidation =
      normalized.state === 'verified'
        ? evaluateDepositMatch(
            normalized,
            amountValidation.amount,
            settlementAccountSnapshot,
            validation.method
          )
        : null;

    if (
      normalized.state === 'verified' &&
      normalized.transaction &&
      !normalized.transaction.receiverAccount &&
      depositValidation?.receiverMatched
    ) {
      normalized.transaction.receiverAccount =
        normalized.settlementAccountMatch?.matchedSettlementAccount ||
        depositValidation.matchedAccountNumber ||
        null;
    }

    const settlement = adminWalletService.applyVerifyEtVerificationResult({
      depositId: reservedDeposit.id,
      playerId: user.id,
      verifyEtState: normalized.state,
      requestId: normalized.requestId ?? null,
      transactionStatus: normalized.transactionStatus ?? null,
      processingStatus: normalized.processingStatus ?? null,
      verifiedAmountEtb: depositValidation?.verifiedAmount ?? parseNumericAmount(normalized.transaction?.amount),
      verifiedCurrency: normalized.transaction?.currency ?? 'ETB',
      providerReference: normalized.transaction?.referenceNumber ?? null,
      receiverAccount:
        normalized.transaction?.receiverAccount ??
        normalized.settlementAccountMatch?.matchedSettlementAccount ??
        null,
      receiverName: normalized.transaction?.receiverName ?? null,
      payerAccount: normalized.transaction?.senderAccount ?? null,
      payerName: normalized.transaction?.senderName ?? null,
      settlementMatched: normalized.settlementAccountMatch?.matched ?? null,
      settlementAmbiguous: normalized.settlementAccountMatch?.ambiguous ?? null,
      matchedSettlementAccount: normalized.settlementAccountMatch?.matchedSettlementAccount ?? null,
      matchReason: depositValidation?.message ?? normalized.settlementAccountMatch?.reason ?? null,
      failureReason:
        normalized.state === 'failed'
          ? normalized.message || 'Verification failed'
          : depositValidation && !depositValidation.canMakeDeposit
          ? depositValidation.message
          : null,
      rawPayload: latestBody,
      autoCredit: true,
      actor: { id: user.id, displayName: user.displayName, role: user.role },
    });

    const synced = syncUserBalanceFromDb(user.id);
    saveStateToDisk();
    if (settlement.credited && !settlement.alreadyCredited) {
      emitWalletUpdatedToUser(user.id, 'DEPOSIT_CREDITED');
    }

    if (settlement.depositStatus === 'DUPLICATE') {
      return res.status(409).json({
        success: false,
        state: 'failed',
        depositId: reservedDeposit.id,
        depositStatus: 'DUPLICATE',
        credited: false,
        failureCategory: 'duplicate',
        code: 'DUPLICATE_REFERENCE',
        provider: validation.method,
        requestId: normalized.requestId,
        error: settlement.matchFailureReason || 'This transaction reference has already been used.',
      });
    }

    if (normalized.state === 'failed') {
      return res.status(200).json({
        success: false,
        state: 'failed',
        depositId: reservedDeposit.id,
        depositStatus: settlement.depositStatus,
        credited: false,
        failureCategory: normalized.failureCategory || 'transaction_failed',
        processingStatus: normalized.processingStatus,
        transactionStatus: normalized.transactionStatus,
        errorCode: normalized.errorCode,
        retryable: normalized.retryable,
        provider: validation.method,
        requestId: normalized.requestId,
        error: normalized.message || 'Transaction could not be verified by Verify.ET.',
        transaction: normalized.transaction,
        settlementAccountMatch: normalized.settlementAccountMatch,
        depositValidation: null,
      });
    }

    return res.status(normalized.state === 'pending' ? 202 : 200).json({
      success: true,
      state: normalized.state,
      depositId: reservedDeposit.id,
      depositStatus: settlement.depositStatus,
      credited: settlement.credited,
      creditedAmountETB: settlement.credited
        ? (depositValidation?.verifiedAmount ?? amountValidation.amount)
        : undefined,
      alreadyApplied: settlement.alreadyCredited,
      newBalanceETB: synced?.balance ?? settlement.newBalanceETB,
      provider: validation.method,
      requestId: normalized.requestId,
      pollAfterMs: normalized.pollAfterMs,
      processingStatus: normalized.processingStatus,
      transactionStatus: normalized.transactionStatus,
      message: settlement.credited
        ? `Deposit Made Successfully — ${(depositValidation?.verifiedAmount ?? amountValidation.amount).toFixed(2)} ETB credited to your wallet.`
        : normalized.message,
      transaction: normalized.transaction,
      settlementAccountMatch: normalized.settlementAccountMatch,
      depositValidation,
    });
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const netMsg = isAbort
      ? 'Verify.ET request timed out. Please try again.'
      : 'Unable to reach Verify.ET verification service. Please try again.';
    try {
      adminWalletService.applyVerifyEtVerificationResult({
        depositId: reservedDeposit.id,
        playerId: user.id,
        verifyEtState: 'failed',
        failureReason: netMsg,
        autoCredit: false,
        actor: { id: user.id, displayName: user.displayName, role: user.role },
      });
      saveStateToDisk();
    } catch {
      // Ignore secondary error
    }
    return res.status(504).json({
      success: false,
      state: 'failed',
      depositId: reservedDeposit.id,
      depositStatus: 'FAILED',
      credited: false,
      failureCategory: 'network_error',
      provider: validation.method,
      error: netMsg,
    });
  } finally {
    inFlightVerifications.delete(dedupeKey);
  }
});

// GET /api/verify-et/status/:requestId - Poll async verification status & credit ONLY if verified+matched+exact ETB
app.get('/api/verify-et/status/:requestId', async (req: Request, res: Response) => {
  const user = getAuthenticatedSessionUser(req);
  if (!user) {
    return res.status(401).json({
      success: false,
      state: 'failed',
      failureCategory: 'validation',
      error: 'Please sign in before checking verification status.',
    });
  }

  const requestId = typeof req.params.requestId === 'string' ? req.params.requestId.trim() : '';
  if (!/^[A-Za-z0-9_-]{4,128}$/.test(requestId)) {
    return res.status(400).json({
      success: false,
      state: 'failed',
      failureCategory: 'validation',
      error: 'Invalid verification request ID.',
    });
  }

  const meta = pendingVerificationMeta.get(requestId);
  const dbDep = adminWalletService.getDepositRequestRawByRequestId(requestId);

  if (meta && meta.userId !== user.id && user.role !== 'admin') {
    adminWalletService.recordManipulatedRequestAlert({
      playerId: user.id,
      endpoint: 'GET /api/verify-et/status/:requestId',
      reason: `User ${user.id} attempted to inspect another player's pending Verify.ET requestId (${requestId}).`,
      metadata: { targetUserId: meta.userId, requestId },
    });
    saveStateToDisk();
    return res.status(403).json({
      success: false,
      state: 'failed',
      failureCategory: 'validation',
      error: 'You are not authorized to view this verification request.',
    });
  }
  if (dbDep && dbDep.player_id !== user.id && user.role !== 'admin') {
    adminWalletService.recordManipulatedRequestAlert({
      playerId: user.id,
      provider: dbDep.provider,
      transactionReference: dbDep.transaction_reference,
      endpoint: 'GET /api/verify-et/status/:requestId',
      reason: `User ${user.id} attempted to access deposit request ${dbDep.id} belonging to ${dbDep.player_id}.`,
      metadata: { targetPlayerId: dbDep.player_id, requestId },
    });
    saveStateToDisk();
    return res.status(403).json({
      success: false,
      state: 'failed',
      failureCategory: 'validation',
      error: 'You are not authorized to view this verification request.',
    });
  }
  if (!meta && !dbDep && user.role !== 'admin') {
    return res.status(404).json({
      success: false,
      state: 'failed',
      failureCategory: 'not_found',
      error: 'Verification request not found for your account.',
    });
  }

  if (dbDep && dbDep.processing_status === 'credited') {
    const synced = syncUserBalanceFromDb(dbDep.player_id);
    const mappedRec = adminWalletService.mapDepositRowToRecord(dbDep);
    const creditedAmt = mappedRec.verifiedAmount ?? mappedRec.requestedAmount;
    return res.status(200).json({
      success: true,
      state: 'verified',
      depositId: dbDep.id,
      depositStatus: 'VERIFIED',
      credited: true,
      creditedAmountETB: creditedAmt,
      alreadyApplied: true,
      newBalanceETB: synced?.balance,
      provider: dbDep.provider,
      requestId,
      message: `Deposit Made Successfully — ${creditedAmt.toFixed(2)} ETB credited to your wallet.`,
      transaction: {
        status: dbDep.provider_transaction_status || 'success',
        senderName: dbDep.payer_name || null,
        senderAccount: dbDep.payer_account || null,
        receiverName: dbDep.receiver_name || null,
        receiverAccount: dbDep.receiver_account || null,
        transactionDate: null,
        amount: creditedAmt,
        currency: dbDep.verified_currency || 'ETB',
        referenceNumber: dbDep.transaction_reference,
      },
      depositValidation: {
        hasAssignedAccounts: true,
        receiverMatched: true,
        ambiguous: false,
        matchedAccountId: dbDep.receiving_account_id,
        matchedAccountNumber: dbDep.receiving_account_number,
        matchedAccountName: dbDep.receiving_account_holder_name,
        expectedAmount: mappedRec.requestedAmount,
        verifiedAmount: creditedAmt,
        verifiedCurrency: dbDep.verified_currency || 'ETB',
        currencyMatched: true,
        amountMatched: true,
        canMakeDeposit: true,
        message: 'Valid transaction — deposit credited',
      },
    });
  }

  const apiKey = (process.env.VERIFY_ET_API_KEY || '').trim();
  if (!apiKey) {
    return res.status(503).json({
      success: false,
      state: 'failed',
      failureCategory: 'api_error',
      code: 'VERIFY_ET_NOT_CONFIGURED',
      error: 'Verify.ET API key (VERIFY_ET_API_KEY) is not configured on the server.',
    });
  }

  try {
    const baseUrl = getSafeVerifyEtBaseUrl();
    const pollUrl = `${baseUrl}/api/verify/${encodeURIComponent(requestId)}`;
    const pollRes = await fetchVerifyEtJson(pollUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'x-api-key': apiKey,
      },
    });

    logVerifyEtDiagnostic('GET /api/verify/:requestId', pollRes.status, requestId, pollRes.body);

    if (!pollRes.ok && pollRes.status !== 202) {
      const apiErrMsg =
        extractVerifyEtErrorMessage(pollRes.body) ||
        `Verify.ET returned HTTP ${pollRes.status}.`;
      if (dbDep) {
        safeEmitFinancialNotification({
          audience: 'admin',
          category: 'DEPOSIT',
          eventType: 'ADMIN_DEPOSIT_VERIFICATION_FAILED',
          severity: 'warning',
          title: 'Verify.ET status poll error',
          message: `Status poll for deposit ${dbDep.id} (Ref: ${dbDep.transaction_reference}) returned HTTP ${pollRes.status}: ${apiErrMsg}`,
          amountETB: minorToEtb(dbDep.declared_amount_minor),
          relatedEntityType: 'deposit',
          relatedEntityId: dbDep.id,
          referenceId: dbDep.transaction_reference,
          dedupeKey: `admin:poll_err:${dbDep.id}:${pollRes.status}`,
        });
      }
      if (pollRes.status === 404 && meta) {
        pendingVerificationMeta.delete(requestId);
        saveStateToDisk();
      }
      return res.status(pollRes.status >= 400 && pollRes.status < 600 ? pollRes.status : 502).json({
        success: false,
        state: 'failed',
        depositId: dbDep?.id,
        failureCategory: 'api_error',
        requestId,
        error: apiErrMsg,
      });
    }

    const normalized = normalizeVerifyEtPayload(pollRes.body);
    const dbSnapshot: SettlementAccountSnapshot | null =
      meta?.settlementAccountSnapshot ||
      (dbDep?.receiving_account_number
        ? {
            id: dbDep.receiving_account_id || 'db-snapshot',
            accountNumber: dbDep.receiving_account_number,
            accountName: dbDep.receiving_account_holder_name || '',
          }
        : null);
    const effectiveMethod: VerifyEtMethod | undefined =
      meta?.method ||
      (dbDep?.provider === 'cbe' || dbDep?.provider === 'telebirr' ? dbDep.provider : undefined) ||
      normalized.provider;
    const effectiveAmount: number | null =
      meta?.depositAmount ??
      (dbDep ? minorToEtb(dbDep.declared_amount_minor) : null);

    if (normalized.state !== 'pending' && meta) {
      pendingVerificationMeta.delete(requestId);
    }

    const depositValidation =
      normalized.state === 'verified'
        ? evaluateDepositMatch(
            normalized,
            effectiveAmount,
            dbSnapshot,
            effectiveMethod
          )
        : null;

    if (
      normalized.state === 'verified' &&
      normalized.transaction &&
      !normalized.transaction.receiverAccount &&
      depositValidation?.receiverMatched
    ) {
      normalized.transaction.receiverAccount =
        normalized.settlementAccountMatch?.matchedSettlementAccount ||
        depositValidation.matchedAccountNumber ||
        null;
    }

    let settlement: ReturnType<typeof adminWalletService.applyVerifyEtVerificationResult> | null = null;
    if (dbDep) {
      settlement = adminWalletService.applyVerifyEtVerificationResult({
        depositId: dbDep.id,
        playerId: dbDep.player_id,
        verifyEtState: normalized.state,
        requestId: normalized.requestId || requestId,
        transactionStatus: normalized.transactionStatus ?? null,
        processingStatus: normalized.processingStatus ?? null,
        verifiedAmountEtb: depositValidation?.verifiedAmount ?? parseNumericAmount(normalized.transaction?.amount),
        verifiedCurrency: normalized.transaction?.currency ?? 'ETB',
        providerReference: normalized.transaction?.referenceNumber ?? null,
        receiverAccount:
          normalized.transaction?.receiverAccount ??
          normalized.settlementAccountMatch?.matchedSettlementAccount ??
          null,
        receiverName: normalized.transaction?.receiverName ?? null,
        payerAccount: normalized.transaction?.senderAccount ?? null,
        payerName: normalized.transaction?.senderName ?? null,
        settlementMatched: normalized.settlementAccountMatch?.matched ?? null,
        settlementAmbiguous: normalized.settlementAccountMatch?.ambiguous ?? null,
        matchedSettlementAccount: normalized.settlementAccountMatch?.matchedSettlementAccount ?? null,
        matchReason: depositValidation?.message ?? normalized.settlementAccountMatch?.reason ?? null,
        failureReason:
          normalized.state === 'failed'
            ? normalized.message || 'Verification failed'
            : depositValidation && !depositValidation.canMakeDeposit
            ? depositValidation.message
            : null,
        rawPayload: pollRes.body,
        autoCredit: true,
        actor: { id: user.id, displayName: user.displayName, role: user.role },
      });
    }

    const synced = dbDep ? syncUserBalanceFromDb(dbDep.player_id) : null;
    saveStateToDisk();
    if (dbDep && settlement?.credited && !settlement.alreadyCredited) {
      emitWalletUpdatedToUser(dbDep.player_id, 'DEPOSIT_CREDITED');
    }

    if (settlement?.depositStatus === 'DUPLICATE') {
      return res.status(409).json({
        success: false,
        state: 'failed',
        depositId: dbDep?.id,
        depositStatus: 'DUPLICATE',
        credited: false,
        failureCategory: 'duplicate',
        code: 'DUPLICATE_REFERENCE',
        provider: effectiveMethod,
        requestId: normalized.requestId || requestId,
        error: settlement.matchFailureReason || 'This transaction reference has already been used.',
      });
    }

    if (normalized.state === 'failed') {
      return res.status(200).json({
        success: false,
        state: 'failed',
        depositId: dbDep?.id,
        depositStatus: settlement?.depositStatus || 'FAILED',
        credited: false,
        failureCategory: normalized.failureCategory || 'transaction_failed',
        processingStatus: normalized.processingStatus,
        transactionStatus: normalized.transactionStatus,
        errorCode: normalized.errorCode,
        retryable: normalized.retryable,
        provider: effectiveMethod,
        requestId: normalized.requestId || requestId,
        error: normalized.message || 'Transaction verification failed.',
        transaction: normalized.transaction,
        settlementAccountMatch: normalized.settlementAccountMatch,
        depositValidation: null,
      });
    }

    return res.status(normalized.state === 'pending' ? 202 : 200).json({
      success: true,
      state: normalized.state,
      depositId: dbDep?.id,
      depositStatus: settlement?.depositStatus || (normalized.state === 'pending' ? 'PENDING' : 'VERIFIED'),
      credited: settlement?.credited ?? false,
      creditedAmountETB: settlement?.credited
        ? (depositValidation?.verifiedAmount ?? effectiveAmount ?? undefined)
        : undefined,
      alreadyApplied: settlement?.alreadyCredited ?? false,
      newBalanceETB: synced?.balance ?? settlement?.newBalanceETB,
      provider: effectiveMethod,
      requestId: normalized.requestId || requestId,
      pollAfterMs: normalized.pollAfterMs,
      processingStatus: normalized.processingStatus,
      transactionStatus: normalized.transactionStatus,
      message: settlement?.credited
        ? `Deposit Made Successfully — ${(depositValidation?.verifiedAmount ?? effectiveAmount ?? 0).toFixed(2)} ETB credited to your wallet.`
        : normalized.message,
      transaction: normalized.transaction,
      settlementAccountMatch: normalized.settlementAccountMatch,
      depositValidation,
    });
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const netMsg = isAbort
      ? 'Status check timed out reaching Verify.ET.'
      : 'Network error checking verification status with Verify.ET.';
    if (dbDep) {
      safeEmitFinancialNotification({
        audience: 'admin',
        category: 'DEPOSIT',
        eventType: 'ADMIN_DEPOSIT_VERIFICATION_FAILED',
        severity: 'warning',
        title: 'Verify.ET status check failed',
        message: `Status check for deposit ${dbDep.id} (Ref: ${dbDep.transaction_reference}) failed: ${netMsg}`,
        amountETB: minorToEtb(dbDep.declared_amount_minor),
        relatedEntityType: 'deposit',
        relatedEntityId: dbDep.id,
        referenceId: dbDep.transaction_reference,
        dedupeKey: `admin:poll_net_err:${dbDep.id}:${Math.floor(Date.now() / 60000)}`,
      });
    }
    return res.status(504).json({
      success: false,
      state: 'failed',
      depositId: dbDep?.id,
      failureCategory: 'network_error',
      requestId,
      error: netMsg,
    });
  }
});

// POST /api/verify-et/webhook - Idempotent Verify.ET webhook handler (never double-credits on retries)
app.post('/api/verify-et/webhook', (req: Request, res: Response) => {
  const secret = (process.env.VERIFY_ET_WEBHOOK_SECRET || '').trim();
  if (!secret) {
    return res.status(503).json({ error: 'Verify.ET webhook secret is not configured.' });
  }
  const providedSig = String(
    req.headers['x-verify-et-signature'] ||
      req.headers['x-webhook-signature'] ||
      req.headers['x-signature'] ||
      ''
  ).trim();
  if (!providedSig) {
    adminWalletService.recordManipulatedRequestAlert({
      endpoint: 'POST /api/verify-et/webhook',
      reason: 'Webhook request rejected: missing HMAC signature header.',
    });
    saveStateToDisk();
    return res.status(401).json({ error: 'Missing webhook signature.' });
  }

  const expectedHmac = crypto
    .createHmac('sha256', secret)
    .update(JSON.stringify(req.body || {}))
    .digest('hex');
  const providedBuf = Buffer.from(providedSig.replace(/^sha256=/i, ''), 'utf8');
  const expectedBuf = Buffer.from(expectedHmac, 'utf8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    adminWalletService.recordManipulatedRequestAlert({
      endpoint: 'POST /api/verify-et/webhook',
      reason: 'Webhook request rejected: invalid HMAC-SHA256 signature.',
    });
    saveStateToDisk();
    return res.status(401).json({ error: 'Invalid webhook signature.' });
  }

  const normalized = normalizeVerifyEtPayload((req.body || {}) as Record<string, unknown>);
  if (!normalized.requestId) {
    return res.status(400).json({ error: 'Webhook payload missing requestId.' });
  }

  const dbDep = adminWalletService.getDepositRequestRawByRequestId(normalized.requestId);
  if (!dbDep) {
    return res.status(404).json({ error: 'Deposit matching webhook requestId not found.' });
  }

  const snapshot: SettlementAccountSnapshot | null = dbDep.receiving_account_number
    ? {
        id: dbDep.receiving_account_id || 'db-snapshot',
        accountNumber: dbDep.receiving_account_number,
        accountName: dbDep.receiving_account_holder_name || '',
      }
    : null;
  const method: VerifyEtMethod = String(dbDep.provider).toLowerCase() === 'cbe' ? 'cbe' : 'telebirr';
  const declaredEtb = minorToEtb(dbDep.declared_amount_minor);
  const depVal =
    normalized.state === 'verified'
      ? evaluateDepositMatch(normalized, declaredEtb, snapshot, method)
      : null;

  const settlement = adminWalletService.applyVerifyEtVerificationResult({
    depositId: dbDep.id,
    playerId: dbDep.player_id,
    verifyEtState: normalized.state,
    requestId: normalized.requestId,
    transactionStatus: normalized.transactionStatus ?? null,
    processingStatus: normalized.processingStatus ?? null,
    verifiedAmountEtb: depVal?.verifiedAmount ?? parseNumericAmount(normalized.transaction?.amount),
    verifiedCurrency: normalized.transaction?.currency ?? 'ETB',
    providerReference: normalized.transaction?.referenceNumber ?? null,
    receiverAccount:
      normalized.transaction?.receiverAccount ??
      normalized.settlementAccountMatch?.matchedSettlementAccount ??
      null,
    receiverName: normalized.transaction?.receiverName ?? null,
    payerAccount: normalized.transaction?.senderAccount ?? null,
    payerName: normalized.transaction?.senderName ?? null,
    settlementMatched: normalized.settlementAccountMatch?.matched ?? null,
    settlementAmbiguous: normalized.settlementAccountMatch?.ambiguous ?? null,
    matchedSettlementAccount: normalized.settlementAccountMatch?.matchedSettlementAccount ?? null,
    matchReason: depVal?.message ?? normalized.settlementAccountMatch?.reason ?? null,
    failureReason:
      normalized.state === 'failed'
        ? normalized.message || 'Verification failed'
        : depVal && !depVal.canMakeDeposit
        ? depVal.message
        : null,
    rawPayload: req.body,
    autoCredit: true,
    actor: { id: 'verify-et-webhook', displayName: 'Verify.ET Webhook', role: 'system' },
  });

  syncUserBalanceFromDb(dbDep.player_id);
  saveStateToDisk();
  if (settlement.credited && !settlement.alreadyCredited) {
    emitWalletUpdatedToUser(dbDep.player_id, 'DEPOSIT_CREDITED');
  }

  return res.json({
    received: true,
    depositId: dbDep.id,
    depositStatus: settlement.depositStatus,
    credited: settlement.credited,
    alreadyApplied: settlement.alreadyCredited,
  });
});

// =========================================================================
// PLAYER WALLET & WITHDRAWAL ENDPOINTS
// =========================================================================

app.get('/api/wallet', (req: Request, res: Response) => {
  const user = getAuthenticatedSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  try {
    adminWalletService.syncUserRecord(user);
    const data = adminWalletService.getPlayerWalletSummary(user.id);
    syncUserBalanceFromDb(user.id);
    res.json(data);
  } catch (err) {
    if (err instanceof AdminWalletError) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    res.status(500).json({ error: 'Unable to load wallet overview.' });
  }
});

app.get('/api/wallet/transactions', (req: Request, res: Response) => {
  const user = getAuthenticatedSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  const result = adminWalletService.queryAdminLedger({
    userId: user.id,
    type: typeof req.query.type === 'string' ? req.query.type : 'ALL',
    status: typeof req.query.status === 'string' ? req.query.status : 'ALL',
    search: typeof req.query.search === 'string' ? req.query.search : '',
    pageSize: typeof req.query.limit === 'string' ? Number(req.query.limit) : 150,
    page: 1,
  });
  res.json(result);
});

app.get('/api/wallet/withdrawal-config', (req: Request, res: Response) => {
  const user = getAuthenticatedSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  const settings = adminWalletService.getPaymentSettings();
  const allowance = adminWalletService.getPlayerWithdrawalAllowance(user.id);
  res.json({
    withdrawalsEnabled: settings.withdrawalsEnabled,
    limits: {
      currency: 'ETB',
      supportedCurrencies: ['ETB'],
      minWithdrawalETB: settings.minWithdrawalETB,
      maxWithdrawalETB: settings.maxWithdrawalETB,
      dailyWithdrawalLimitETB: settings.dailyWithdrawalLimitETB,
      withdrawalsEnabled: settings.withdrawalsEnabled,
      supportedProviders: ['TELEBIRR', 'CBE'],
    },
    allowance,
  });
});

app.get('/api/wallet/withdrawals', (req: Request, res: Response) => {
  const user = getAuthenticatedSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  const withdrawals = adminWalletService.listPlayerWithdrawals(user.id);
  res.json({ withdrawals });
});

app.post('/api/wallet/withdraw', (req: Request, res: Response) => {
  const user = getAuthenticatedSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });

  const tamperCheck = detectManipulatedWithdrawalPayload(req, user, 'POST /api/wallet/withdraw');
  if (tamperCheck.tampered) {
    return res.status(tamperCheck.status || 400).json({
      error: tamperCheck.reason || 'Invalid withdrawal payload.',
      code: tamperCheck.code,
    });
  }

  const rawProvider = String(req.body?.provider ?? 'TELEBIRR').trim().toUpperCase();
  if (rawProvider !== 'TELEBIRR' && rawProvider !== 'CBE') {
    return res.status(400).json({ error: 'Withdrawal provider must be TELEBIRR or CBE.', code: 'INVALID_PROVIDER' });
  }
  const provider: 'TELEBIRR' | 'CBE' = rawProvider;

  const idempotencyKey =
    (typeof req.headers['idempotency-key'] === 'string' && req.headers['idempotency-key'].trim()) ||
    `wd-${user.id}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;

  const destinationAccount = String(
    req.body?.destinationAccount || req.body?.telebirrPhone || req.body?.destination || ''
  );
  const amountEtb = Number(req.body?.amount);
  if (!Number.isFinite(amountEtb) || amountEtb <= 0) {
    return res.status(400).json({ error: 'Withdrawal amount must be a valid positive number in ETB.', code: 'INVALID_AMOUNT' });
  }
  const accountHolderName = String(req.body?.accountHolderName || '');
  const description = typeof req.body?.description === 'string' ? req.body.description : undefined;

  try {
    adminWalletService.syncUserRecord(user);
    const out = adminWalletService.createWithdrawalRequest({
      userId: user.id,
      amountEtb,
      provider,
      destinationAccount,
      accountHolderName,
      description,
      idempotencyKey,
    });
    syncUserBalanceFromDb(user.id);
    const walletData = adminWalletService.getPlayerWalletSummary(user.id);
    saveStateToDisk();
    if (!out.alreadyApplied) {
      emitWalletUpdatedToUser(user.id, 'WITHDRAWAL_REQUESTED', walletData.wallet);
    }
    res.status(out.alreadyApplied ? 200 : 201).json({
      success: true,
      alreadyApplied: out.alreadyApplied,
      withdrawal: out.withdrawal,
      wallet: walletData.wallet,
    });
  } catch (err) {
    if (err instanceof AdminWalletError) {
      const restriction =
        err.code === 'PLAYER_WITHDRAWAL_RESTRICTED'
          ? adminWalletService.getPlayerRiskRestriction(user.id)
          : undefined;
      return res.status(err.statusCode).json({ error: err.message, code: err.code, restriction });
    }
    res.status(500).json({ error: 'Failed to submit withdrawal request.' });
  }
});

app.post('/api/wallet/withdrawals/:id/cancel', (req: Request, res: Response) => {
  const user = getAuthenticatedSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });

  if (req.body && typeof req.body === 'object') {
    const tamperCheck = detectManipulatedWithdrawalPayload(req, user, 'POST /api/wallet/withdrawals/:id/cancel');
    if (tamperCheck.tampered) {
      return res.status(tamperCheck.status || 400).json({
        error: tamperCheck.reason || 'Invalid cancellation payload.',
        code: tamperCheck.code,
      });
    }
  }

  const idempotencyKey =
    typeof req.headers['idempotency-key'] === 'string' && req.headers['idempotency-key'].trim()
      ? req.headers['idempotency-key'].trim()
      : undefined;

  try {
    const out = adminWalletService.transitionWithdrawal({
      withdrawalId: req.params.id,
      action: 'cancel',
      actor: {
        id: user.id,
        displayName: user.displayName,
        role: 'player',
      },
      reason: String(req.body?.reason || 'Cancelled by player'),
      idempotencyKey,
    });
    syncUserBalanceFromDb(user.id);
    const walletData = adminWalletService.getPlayerWalletSummary(user.id);
    saveStateToDisk();
    if (!out.alreadyApplied) {
      emitWalletUpdatedToUser(user.id, 'WITHDRAWAL_CANCELLED', walletData.wallet);
    }
    res.json({ success: true, alreadyApplied: Boolean(out.alreadyApplied), withdrawal: out.withdrawal, wallet: walletData.wallet });
  } catch (err) {
    if (err instanceof AdminWalletError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    res.status(500).json({ error: 'Failed to cancel withdrawal.' });
  }
});

app.get('/api/wallet/deposit-config', (req: Request, res: Response) => {
  const user = getAuthenticatedSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  const settings = adminWalletService.getPaymentSettings();
  const accounts = adminWalletService
    .listReceivingAccounts()
    .filter((a) => a.isActive && a.isAuthorized);
  const allowance = adminWalletService.getPlayerDepositAllowance(user.id);
  const restriction = allowance.restriction;
  res.json({
    depositsEnabled: settings.depositsEnabled,
    telebirrEnabled: settings.telebirrEnabled,
    cbeEnabled: settings.cbeEnabled,
    limits: settings,
    allowance,
    restriction,
    receivingAccounts: accounts,
    accounts,
    verificationServiceConfigured: Boolean((process.env.VERIFY_ET_API_KEY || '').trim()),
    cooldown: adminWalletService.getPlayerDepositCooldown(user.id),
  });
});

app.get('/api/wallet/deposit-requests', (req: Request, res: Response) => {
  const user = getAuthenticatedSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  const depositRequests = adminWalletService.listDepositRequestsAdmin({ playerId: user.id });
  res.json({ depositRequests });
});

// Optional SMS pre-fill helper ONLY (never proof of payment, never modifies balance)
app.post('/api/wallet/deposit/extract-sms', (req: Request, res: Response) => {
  const user = getAuthenticatedSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  const rawSmsText = typeof req.body?.rawSmsText === 'string' ? req.body.rawSmsText.trim() : '';
  if (!rawSmsText || rawSmsText.length > 4000) {
    return res.status(400).json({ error: 'Please paste a valid payment SMS text (max 4000 chars).' });
  }
  const lower = rawSmsText.toLowerCase();
  const providerDetected: 'TELEBIRR' | 'CBE' | 'UNKNOWN' =
    lower.includes('telebirr') || lower.includes('ethiotelecom')
      ? 'TELEBIRR'
      : lower.includes('cbe') || lower.includes('commercial bank') || /\bft[a-z0-9]{6,}/i.test(rawSmsText)
      ? 'CBE'
      : 'UNKNOWN';

  const refMatches = Array.from(
    new Set(
      (rawSmsText.match(/\b(?:FT[A-Z0-9]{6,20}|[A-Z]{2}[A-Z0-9]{6,18})\b/gi) || []).map((m) =>
        m.toUpperCase()
      )
    )
  );
  const amtMatch = rawSmsText.match(/(?:ETB|Br\.?)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)|([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:ETB|Birr)/i);
  const amtRaw = amtMatch ? (amtMatch[1] || amtMatch[2] || '').replace(/,/g, '') : '';
  const parsedAmount = amtRaw && Number.isFinite(Number(amtRaw)) ? Number(amtRaw) : null;

  res.json({
    extracted: {
      providerDetected,
      providerConfidence: providerDetected === 'UNKNOWN' ? 'LOW' : 'HIGH',
      requiresManualProviderSelection: providerDetected === 'UNKNOWN',
      transactionReference: refMatches[0] || null,
      candidateReferences: refMatches,
      hasMultipleReferences: refMatches.length > 1,
      requiresReferenceConfirmation: refMatches.length !== 1,
      amount: parsedAmount,
      currency: parsedAmount !== null ? 'ETB' : null,
      senderName: null,
      senderAccount: null,
      recipientName: null,
      recipientAccount: null,
      transactionDateText: null,
      parseConfidence: refMatches.length > 0 && parsedAmount !== null ? 'PARSED' : 'PARTIAL',
      confidenceLevel: refMatches.length > 0 ? 'MEDIUM' : 'LOW',
      requiresManualCorrection: refMatches.length === 0 || parsedAmount === null,
      warnings: ['SMS extraction is a non-authoritative convenience helper only.'],
    },
    disclaimer:
      'SMS text is optional and assistive only. It is NEVER accepted as proof of payment — only backend Verify.ET confirmation can verify and credit a deposit.',
  });
});

// POST /api/wallet/deposit-requests - Create & independently verify deposit request via Verify.ET
app.post('/api/wallet/deposit-requests', async (req: Request, res: Response) => {
  const user = getAuthenticatedSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });

  const tamperCheck = detectManipulatedDepositPayload(req, user, 'POST /api/wallet/deposit-requests');
  if (tamperCheck.tampered) {
    return res.status(tamperCheck.status || 400).json({
      error: tamperCheck.reason || 'Invalid deposit submission payload.',
      code: tamperCheck.code,
    });
  }

  const providerUpper = String(req.body?.provider || '').trim().toUpperCase();
  const method: VerifyEtMethod | null =
    providerUpper === 'TELEBIRR' ? 'telebirr' : providerUpper === 'CBE' ? 'cbe' : null;
  if (!method) {
    return res.status(400).json({ error: 'Provider must be TELEBIRR or CBE.' });
  }

  const amountVal = validateDepositAmountInput(req.body?.amount);
  if (!amountVal.valid || amountVal.amount === undefined) {
    return res.status(400).json({ error: amountVal.error || 'Invalid deposit amount.' });
  }

  const refInput = req.body?.confirmedReferenceId ?? req.body?.reference;
  const refVal = validateVerifyEtRequest(method, refInput);
  if (!refVal.valid || !refVal.reference) {
    return res.status(400).json({ error: refVal.error || 'Invalid transaction reference.' });
  }

  const currency = String(req.body?.currency || 'ETB').trim().toUpperCase();
  if (currency !== 'ETB') {
    return res.status(400).json({ error: 'Only ETB deposits are supported.' });
  }

  const paySettings = adminWalletService.getPaymentSettings();
  if (!paySettings.depositsEnabled) {
    return res.status(400).json({ error: 'Deposits are currently disabled by an administrator.', code: 'DEPOSITS_DISABLED' });
  }
  const methodEnabled = method === 'telebirr' ? paySettings.telebirrEnabled : paySettings.cbeEnabled;
  if (!methodEnabled || !paymentMethodSettings[method]?.enabled) {
    return res.status(400).json({ error: `${providerUpper} deposits are currently disabled by an administrator.`, code: 'PAYMENT_METHOD_DISABLED' });
  }

  const activeDbAccounts = adminWalletService
    .listReceivingAccounts()
    .filter((a) => a.provider === providerUpper && a.isActive && a.isAuthorized);
  const reqAcctId =
    typeof req.body?.receivingAccountId === 'string' ? req.body.receivingAccountId.trim() : '';
  const targetAccount =
    (reqAcctId && activeDbAccounts.find((a) => a.id === reqAcctId)) || activeDbAccounts[0];
  if (!targetAccount) {
    return res.status(400).json({ error: `No active authorized ${providerUpper} receiving account is configured.` });
  }

  const idempotencyKey =
    typeof req.headers['idempotency-key'] === 'string' && req.headers['idempotency-key'].trim()
      ? req.headers['idempotency-key'].trim()
      : null;

  let reserved: any;
  try {
    adminWalletService.syncUserRecord(user);
    const reservation = adminWalletService.reserveDepositAttempt({
      playerId: user.id,
      provider: method,
      reference: refVal.reference,
      declaredAmountEtb: amountVal.amount,
      receivingAccountId: targetAccount.id,
      receivingAccountNumber: targetAccount.accountNumber,
      receivingAccountHolderName: targetAccount.accountHolderName,
      receivingAccountLabel: targetAccount.accountLabel || null,
      rawPaymentSms: typeof req.body?.rawSmsText === 'string' ? req.body.rawSmsText.slice(0, 4000) : null,
      idempotencyKey,
      enforceMinMaxLimits: true,
    });

    if (reservation.outcome === 'DUPLICATE') {
      logAuditEvent(
        user.id,
        user.displayName,
        user.role,
        'DEPOSIT_DUPLICATE_REJECTED',
        'player',
        reservation.existingDepositId || user.id,
        `Duplicate ${providerUpper} deposit reference rejected: ${refVal.reference}`,
        'warning'
      );
      saveStateToDisk();
      return res.status(409).json({
        error: reservation.reason,
        code: 'DUPLICATE_REFERENCE',
        depositStatus: 'DUPLICATE',
      });
    }

    if (reservation.outcome === 'IDEMPOTENT_REPLAY') {
      const existing = reservation.depositRow;
      const walletSummary = adminWalletService.getPlayerWalletSummary(user.id);
      return res.status(200).json({
        success: existing.deposit_status === 'VERIFIED' || existing.deposit_status === 'PENDING',
        alreadyApplied: true,
        credited: existing.processing_status === 'credited',
        depositRequest: adminWalletService.mapDepositRowToRecord(existing),
        wallet: walletSummary.wallet,
      });
    }
    reserved = reservation.depositRow;
  } catch (err) {
    if (err instanceof AdminWalletError) {
      const isRateLimited =
        err.code === 'RATE_LIMIT_EXCEEDED' || err.code === 'TEMPORARY_DEPOSIT_RESTRICTION';
      const restriction = adminWalletService.getPlayerRiskRestriction(user.id);
      const cooldown =
        isRateLimited || err.code === 'PLAYER_DEPOSIT_RESTRICTED'
          ? adminWalletService.getPlayerDepositCooldown(user.id)
          : null;
      return res.status(err.statusCode).json({
        error: err.message,
        code: err.code,
        rateLimited: isRateLimited,
        retryAfterSeconds: cooldown?.remainingSeconds || (isRateLimited ? 60 : undefined),
        depositLockedUntil: cooldown?.cooldownUntil ?? undefined,
        restriction,
      });
    }
    return res.status(500).json({ error: 'Unable to submit deposit request.' });
  }

  const apiKey = (process.env.VERIFY_ET_API_KEY || '').trim();
  if (!apiKey) {
    saveStateToDisk();
    const walletSummary = adminWalletService.getPlayerWalletSummary(user.id);
    return res.status(202).json({
      success: true,
      credited: false,
      depositRequest: adminWalletService.mapDepositRowToRecord(reserved),
      wallet: walletSummary.wallet,
    });
  }

  try {
    const baseUrl = getSafeVerifyEtBaseUrl();
    const verifyPayload: Record<string, string> =
      method === 'telebirr'
        ? {
            bank: 'telebirr',
            transactionNumber: refVal.reference,
            settlementAccount: targetAccount.accountNumber,
          }
        : {
            bank: 'cbe',
            reference: refVal.reference,
            settlementAccount: targetAccount.accountNumber,
          };
    if (method === 'cbe' && refVal.inputType === 'reference') {
      const digits = targetAccount.accountNumber.replace(/\D/g, '');
      if (digits.length === 13) verifyPayload.accountNumber = digits;
      else if (digits.length >= 8) verifyPayload.accountSuffix = digits.slice(-8);
    }

    const apiRes = await fetchVerifyEtJson(`${baseUrl}/api/verify?waitMs=8000`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'x-api-key': apiKey,
        'Idempotency-Key': idempotencyKey || `bingo-dep-${reserved.id}`,
      },
      body: JSON.stringify(verifyPayload),
    });

    if (apiRes.ok || apiRes.status === 202) {
      const normalized = normalizeVerifyEtPayload(apiRes.body, refVal.reference);
      const snap: SettlementAccountSnapshot = {
        id: targetAccount.id,
        accountNumber: targetAccount.accountNumber,
        accountName: targetAccount.accountHolderName,
      };
      const depVal =
        normalized.state === 'verified'
          ? evaluateDepositMatch(normalized, amountVal.amount, snap, method)
          : null;

      const settlement = adminWalletService.applyVerifyEtVerificationResult({
        depositId: reserved.id,
        playerId: user.id,
        verifyEtState: normalized.state,
        requestId: normalized.requestId ?? null,
        transactionStatus: normalized.transactionStatus ?? null,
        processingStatus: normalized.processingStatus ?? null,
        verifiedAmountEtb: depVal?.verifiedAmount ?? parseNumericAmount(normalized.transaction?.amount),
        verifiedCurrency: normalized.transaction?.currency ?? 'ETB',
        providerReference: normalized.transaction?.referenceNumber ?? null,
        receiverAccount:
          normalized.transaction?.receiverAccount ??
          normalized.settlementAccountMatch?.matchedSettlementAccount ??
          null,
        receiverName: normalized.transaction?.receiverName ?? null,
        payerAccount: normalized.transaction?.senderAccount ?? null,
        payerName: normalized.transaction?.senderName ?? null,
        settlementMatched: normalized.settlementAccountMatch?.matched ?? null,
        settlementAmbiguous: normalized.settlementAccountMatch?.ambiguous ?? null,
        matchedSettlementAccount: normalized.settlementAccountMatch?.matchedSettlementAccount ?? null,
        matchReason: depVal?.message ?? normalized.settlementAccountMatch?.reason ?? null,
        failureReason:
          normalized.state === 'failed'
            ? normalized.message || 'Verification failed'
            : depVal && !depVal.canMakeDeposit
            ? depVal.message
            : null,
        rawPayload: apiRes.body,
        autoCredit: true,
        actor: { id: user.id, displayName: user.displayName, role: user.role },
      });

      syncUserBalanceFromDb(user.id);
      saveStateToDisk();
      const walletSummary = adminWalletService.getPlayerWalletSummary(user.id);
      if (settlement.credited && !settlement.alreadyCredited) {
        emitWalletUpdatedToUser(user.id, 'DEPOSIT_CREDITED', walletSummary.wallet);
      }
      return res.status(settlement.depositStatus === 'PENDING' ? 202 : 201).json({
        success: true,
        credited: settlement.credited,
        depositRequest: adminWalletService.mapDepositRowToRecord(settlement.depositRow),
        wallet: walletSummary.wallet,
      });
    }

    const errMsg = extractVerifyEtErrorMessage(apiRes.body) || `Verify.ET returned HTTP ${apiRes.status}.`;
    const settlement = adminWalletService.applyVerifyEtVerificationResult({
      depositId: reserved.id,
      playerId: user.id,
      verifyEtState: 'failed',
      failureReason: errMsg,
      rawPayload: apiRes.body,
      autoCredit: false,
      actor: { id: user.id, displayName: user.displayName, role: user.role },
    });
    saveStateToDisk();
    const walletSummary = adminWalletService.getPlayerWalletSummary(user.id);
    return res.status(201).json({
      success: true,
      credited: false,
      depositRequest: adminWalletService.mapDepositRowToRecord(settlement.depositRow),
      wallet: walletSummary.wallet,
    });
  } catch {
    saveStateToDisk();
    const walletSummary = adminWalletService.getPlayerWalletSummary(user.id);
    return res.status(202).json({
      success: true,
      credited: false,
      depositRequest: adminWalletService.mapDepositRowToRecord(reserved),
      wallet: walletSummary.wallet,
    });
  }
});

// POST /api/wallet/deposit-requests/:id/verify - Authenticated owner re-checks their own deposit via Verify.ET
app.post('/api/wallet/deposit-requests/:id/verify', async (req: Request, res: Response) => {
  const user = getAuthenticatedSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });

  const dep = adminWalletService.getDepositRequestRawById(req.params.id);
  if (!dep) return res.status(404).json({ error: 'Deposit request not found.' });
  if (dep.player_id !== user.id) {
    adminWalletService.recordManipulatedRequestAlert({
      playerId: user.id,
      provider: dep.provider,
      transactionReference: dep.transaction_reference,
      endpoint: 'POST /api/wallet/deposit-requests/:id/verify',
      reason: `User ${user.id} attempted to trigger verification on another player's deposit (${dep.id}).`,
      metadata: { targetPlayerId: dep.player_id },
    });
    saveStateToDisk();
    return res.status(403).json({ error: 'You are not authorized to verify this deposit request.' });
  }
  if (dep.processing_status === 'credited') {
    const walletSummary = adminWalletService.getPlayerWalletSummary(user.id);
    return res.json({
      success: true,
      credited: true,
      alreadyApplied: true,
      depositRequest: adminWalletService.mapDepositRowToRecord(dep),
      wallet: walletSummary.wallet,
    });
  }
  if (dep.deposit_status === 'DUPLICATE' || dep.deposit_status === 'REJECTED') {
    return res.status(409).json({
      error: dep.failure_reason || `Deposit is ${dep.deposit_status} and cannot be re-verified.`,
      depositRequest: adminWalletService.mapDepositRowToRecord(dep),
    });
  }

  const cooldown = adminWalletService.getPlayerDepositCooldown(user.id);
  if (cooldown.restricted) {
    const minsLeft = Math.max(1, Math.ceil(cooldown.remainingSeconds / 60));
    return res.status(429).json({
      error: `Deposit verification is temporarily paused for ${minsLeft} minute(s): ${
        cooldown.reason || 'rate limit or repeated verification failures'
      }.`,
      code: 'TEMPORARY_DEPOSIT_RESTRICTION',
      rateLimited: true,
      retryAfterSeconds: cooldown.remainingSeconds,
      depositLockedUntil: cooldown.cooldownUntil ?? undefined,
    });
  }

  const apiKey = (process.env.VERIFY_ET_API_KEY || '').trim();
  if (!apiKey) {
    return res.status(503).json({ error: 'Verify.ET verification service is not configured on the backend.' });
  }

  const method: VerifyEtMethod = String(dep.provider).toLowerCase() === 'cbe' ? 'cbe' : 'telebirr';
  const baseUrl = getSafeVerifyEtBaseUrl();
  const declaredEtb = minorToEtb(dep.declared_amount_minor);
  const snap: SettlementAccountSnapshot | null = dep.receiving_account_number
    ? {
        id: dep.receiving_account_id || 'db-snapshot',
        accountNumber: dep.receiving_account_number,
        accountName: dep.receiving_account_holder_name || '',
      }
    : null;

  try {
    let apiRes: { ok: boolean; status: number; body: Record<string, unknown> } | null = null;
    if (dep.verify_et_request_id) {
      apiRes = await fetchVerifyEtJson(
        `${baseUrl}/api/verify/${encodeURIComponent(dep.verify_et_request_id)}`,
        { method: 'GET', headers: { Accept: 'application/json', 'x-api-key': apiKey } }
      );
    }
    if (!apiRes || apiRes.status === 404) {
      const payload: Record<string, string> =
        method === 'telebirr'
          ? {
              bank: 'telebirr',
              transactionNumber: dep.transaction_reference,
              ...(snap ? { settlementAccount: snap.accountNumber } : {}),
            }
          : {
              bank: 'cbe',
              reference: dep.transaction_reference,
              ...(snap ? { settlementAccount: snap.accountNumber } : {}),
            };
      if (method === 'cbe' && snap && !isUrlLikeInput(dep.transaction_reference)) {
        const digits = snap.accountNumber.replace(/\D/g, '');
        if (digits.length === 13) payload.accountNumber = digits;
        else if (digits.length >= 8) payload.accountSuffix = digits.slice(-8);
      }
      apiRes = await fetchVerifyEtJson(`${baseUrl}/api/verify?waitMs=8000`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'x-api-key': apiKey,
          'Idempotency-Key': `player-reverify-${dep.id}-${Date.now()}`,
        },
        body: JSON.stringify(payload),
      });
    }

    if (!apiRes.ok && apiRes.status !== 202) {
      const errMsg = extractVerifyEtErrorMessage(apiRes.body) || `Verify.ET returned HTTP ${apiRes.status}.`;
      return res.status(apiRes.status >= 400 && apiRes.status < 600 ? apiRes.status : 502).json({ error: errMsg });
    }

    const normalized = normalizeVerifyEtPayload(apiRes.body, dep.transaction_reference);
    const depVal =
      normalized.state === 'verified'
        ? evaluateDepositMatch(normalized, declaredEtb, snap, method)
        : null;

    const settlement = adminWalletService.applyVerifyEtVerificationResult({
      depositId: dep.id,
      playerId: user.id,
      verifyEtState: normalized.state,
      requestId: normalized.requestId || dep.verify_et_request_id || null,
      transactionStatus: normalized.transactionStatus ?? null,
      processingStatus: normalized.processingStatus ?? null,
      verifiedAmountEtb: depVal?.verifiedAmount ?? parseNumericAmount(normalized.transaction?.amount),
      verifiedCurrency: normalized.transaction?.currency ?? 'ETB',
      providerReference: normalized.transaction?.referenceNumber ?? null,
      receiverAccount:
        normalized.transaction?.receiverAccount ??
        normalized.settlementAccountMatch?.matchedSettlementAccount ??
        null,
      receiverName: normalized.transaction?.receiverName ?? null,
      payerAccount: normalized.transaction?.senderAccount ?? null,
      payerName: normalized.transaction?.senderName ?? null,
      settlementMatched: normalized.settlementAccountMatch?.matched ?? null,
      settlementAmbiguous: normalized.settlementAccountMatch?.ambiguous ?? null,
      matchedSettlementAccount: normalized.settlementAccountMatch?.matchedSettlementAccount ?? null,
      matchReason: depVal?.message ?? normalized.settlementAccountMatch?.reason ?? null,
      failureReason:
        normalized.state === 'failed'
          ? normalized.message || 'Verification failed'
          : depVal && !depVal.canMakeDeposit
          ? depVal.message
          : null,
      rawPayload: apiRes.body,
      autoCredit: true,
      actor: { id: user.id, displayName: user.displayName, role: user.role },
    });

    syncUserBalanceFromDb(user.id);
    saveStateToDisk();
    const walletSummary = adminWalletService.getPlayerWalletSummary(user.id);
    if (settlement.credited && !settlement.alreadyCredited) {
      emitWalletUpdatedToUser(user.id, 'DEPOSIT_CREDITED', walletSummary.wallet);
    }
    return res.json({
      success: true,
      credited: settlement.credited,
      depositRequest: adminWalletService.mapDepositRowToRecord(settlement.depositRow),
      wallet: walletSummary.wallet,
    });
  } catch (err) {
    if (err instanceof AdminWalletError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    return res.status(502).json({ error: 'Unable to contact Verify.ET verification service.' });
  }
});

// =========================================================================
// ADMIN WALLET MANAGEMENT ENDPOINTS (Strictly Admin Role Only)
// =========================================================================

app.get('/api/admin/wallet/overview', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  const from = typeof req.query.from === 'string' && req.query.from ? Number(req.query.from) : undefined;
  const to = typeof req.query.to === 'string' && req.query.to ? Number(req.query.to) : undefined;
  const overview = adminWalletService.getFinancialOverview({ from, to });
  res.json({ overview });
});

app.get('/api/admin/wallet/wallets', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  const wallets = adminWalletService.listAdminWallets();
  res.json({ wallets });
});

app.get('/api/admin/wallet/wallets/:userId/inspect', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  try {
    const data = adminWalletService.inspectPlayerWallet(req.params.userId);
    res.json(data);
  } catch (err) {
    if (err instanceof AdminWalletError) return res.status(err.statusCode).json({ error: err.message });
    res.status(500).json({ error: 'Unable to inspect player wallet.' });
  }
});

app.patch('/api/admin/wallet/wallets/:userId/status', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  try {
    const updated = adminWalletService.updatePlayerWalletStatus({
      userId: req.params.userId,
      accountStatus: req.body?.accountStatus,
      phoneNumber: typeof req.body?.phoneNumber === 'string' ? req.body.phoneNumber : undefined,
      reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
      admin: { id: auth.caller!.id, displayName: auth.caller!.displayName, role: 'admin' },
    });
    syncUserBalanceFromDb(req.params.userId);
    logAuditEvent(
      auth.caller!.id,
      auth.caller!.displayName,
      'admin',
      'WALLET_STATUS_UPDATED',
      'player',
      req.params.userId,
      `Set wallet account status to ${updated.accountStatus}`,
      updated.accountStatus === 'active' ? 'info' : 'warning'
    );
    saveStateToDisk();
    res.json({ success: true, wallet: updated });
  } catch (err) {
    if (err instanceof AdminWalletError) return res.status(err.statusCode).json({ error: err.message });
    res.status(500).json({ error: 'Unable to update wallet status.' });
  }
});

app.post('/api/admin/wallet/:userId/adjust', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  const idempotencyKey =
    (typeof req.headers['idempotency-key'] === 'string' && req.headers['idempotency-key'].trim()) ||
    `adm-adj-${req.params.userId}-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
  try {
    const direction = req.body?.direction === 'debit' ? 'debit' : 'credit';
    const result = adminWalletService.adjustBalanceAdmin({
      userId: req.params.userId,
      direction,
      amountEtb: Number(req.body?.amount),
      reason: String(req.body?.reason || ''),
      admin: { id: auth.caller!.id, displayName: auth.caller!.displayName, role: 'admin' },
      idempotencyKey,
    });
    syncUserBalanceFromDb(req.params.userId);
    if (!result.alreadyApplied) {
      emitWalletUpdatedToUser(req.params.userId, 'ADMIN_ADJUSTMENT');
      logAuditEvent(
        auth.caller!.id,
        auth.caller!.displayName,
        'admin',
        'BALANCE_ADJUSTED',
        'player',
        req.params.userId,
        `Wallet ${direction.toUpperCase()} ${Number(req.body?.amount).toFixed(2)} ETB (${result.previousBalance.toFixed(2)} -> ${result.newBalance.toFixed(2)} ETB). Reason: ${String(req.body?.reason || '')}`,
        'warning'
      );
    }
    saveStateToDisk();
    res.json({ success: true, ...result });
  } catch (err) {
    if (err instanceof AdminWalletError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    res.status(500).json({ error: 'Unable to adjust wallet balance.' });
  }
});

app.post('/api/admin/wallet/:userId/deposit', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  const idempotencyKey =
    (typeof req.headers['idempotency-key'] === 'string' && req.headers['idempotency-key'].trim()) ||
    `adm-dep-${req.params.userId}-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
  try {
    const result = adminWalletService.recordAdminDirectDeposit({
      userId: req.params.userId,
      amountEtb: Number(req.body?.amount),
      externalReference: typeof req.body?.externalReference === 'string' ? req.body.externalReference : undefined,
      referenceId: typeof req.body?.referenceId === 'string' ? req.body.referenceId : undefined,
      description: String(req.body?.description || ''),
      admin: { id: auth.caller!.id, displayName: auth.caller!.displayName, role: 'admin' },
      idempotencyKey,
    });
    syncUserBalanceFromDb(req.params.userId);
    if (!result.alreadyApplied) {
      emitWalletUpdatedToUser(req.params.userId, 'ADMIN_DIRECT_DEPOSIT');
      logAuditEvent(
        auth.caller!.id,
        auth.caller!.displayName,
        'admin',
        'ADMIN_DIRECT_DEPOSIT',
        'player',
        req.params.userId,
        `Recorded direct deposit ${Number(req.body?.amount).toFixed(2)} ETB (${result.previousBalance.toFixed(2)} -> ${result.newBalance.toFixed(2)} ETB)`,
        'info'
      );
    }
    saveStateToDisk();
    res.json({ success: true, ...result });
  } catch (err) {
    if (err instanceof AdminWalletError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    res.status(500).json({ error: 'Unable to record deposit.' });
  }
});

app.post('/api/admin/wallet/:userId/refund', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  const idempotencyKey =
    (typeof req.headers['idempotency-key'] === 'string' && req.headers['idempotency-key'].trim()) ||
    `adm-ref-${req.params.userId}-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
  try {
    const result = adminWalletService.issueRefundAdmin({
      userId: req.params.userId,
      amountEtb: Number(req.body?.amount),
      referenceId: String(req.body?.referenceId || ''),
      description: String(req.body?.description || ''),
      admin: { id: auth.caller!.id, displayName: auth.caller!.displayName, role: 'admin' },
      idempotencyKey,
    });
    syncUserBalanceFromDb(req.params.userId);
    if (!result.alreadyApplied) {
      emitWalletUpdatedToUser(req.params.userId, 'REFUND_CREDITED');
      logAuditEvent(
        auth.caller!.id,
        auth.caller!.displayName,
        'admin',
        'ADMIN_REFUND_ISSUED',
        'player',
        req.params.userId,
        `Issued refund ${Number(req.body?.amount).toFixed(2)} ETB (Ref: ${String(req.body?.referenceId || '')})`,
        'info'
      );
    }
    saveStateToDisk();
    res.json({ success: true, ...result });
  } catch (err) {
    if (err instanceof AdminWalletError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    res.status(500).json({ error: 'Unable to issue refund.' });
  }
});

app.get('/api/admin/wallet/deposit-requests', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  const from = typeof req.query.from === 'string' && req.query.from ? Number(req.query.from) : undefined;
  const to = typeof req.query.to === 'string' && req.query.to ? Number(req.query.to) : undefined;
  const depositRequests = adminWalletService.listDepositRequestsAdmin({
    provider: typeof req.query.provider === 'string' ? req.query.provider : 'ALL',
    status: typeof req.query.status === 'string' ? req.query.status : 'ALL',
    search: typeof req.query.search === 'string' ? req.query.search : '',
    playerId: typeof req.query.playerId === 'string' && req.query.playerId !== 'ALL' ? req.query.playerId : undefined,
    from,
    to,
  });
  const verificationServiceConfigured = Boolean((process.env.VERIFY_ET_API_KEY || '').trim());
  res.json({ depositRequests, verificationServiceConfigured });
});

app.post('/api/admin/wallet/deposit-requests/:id/verify', async (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });

  const dep = adminWalletService.getDepositRequestRawById(req.params.id);
  if (!dep) {
    return res.status(404).json({ error: 'Deposit request not found.' });
  }
  if (dep.processing_status === 'credited') {
    const refreshed = adminWalletService.listDepositRequestsAdmin({}).find((d) => d.id === dep.id);
    return res.json({ success: true, credited: true, depositRequest: refreshed });
  }
  if (dep.deposit_status === 'DUPLICATE') {
    const refreshed = adminWalletService.listDepositRequestsAdmin({}).find((d) => d.id === dep.id);
    return res.status(409).json({
      error: 'Duplicate deposit reference cannot be verified or credited.',
      depositRequest: refreshed,
    });
  }

  // If already strictly VERIFIED by Verify.ET with matched active receiver & exact ETB amount, settle atomically
  if (
    dep.deposit_status === 'VERIFIED' &&
    dep.verification_status === 'verified' &&
    Number(dep.settlement_matched) === 1 &&
    Number(dep.settlement_ambiguous) !== 1 &&
    Number(dep.amount_matched) === 1
  ) {
    try {
      const creditRes = adminWalletService.creditVerifiedDeposit({
        depositId: dep.id,
        actor: { id: auth.caller!.id, displayName: auth.caller!.displayName, role: 'admin' },
      });
      syncUserBalanceFromDb(dep.player_id);
      if (creditRes.credited) {
        emitWalletUpdatedToUser(dep.player_id, 'DEPOSIT_CREDITED');
      }
      logAuditEvent(
        auth.caller!.id,
        auth.caller!.displayName,
        'admin',
        'ADMIN_DEPOSIT_VERIFIED_CREDIT',
        'player',
        dep.player_id,
        `Admin settled verified deposit ${dep.id} (Ref: ${dep.transaction_reference})`,
        'info'
      );
      saveStateToDisk();
      const refreshed = adminWalletService.listDepositRequestsAdmin({}).find((d) => d.id === dep.id);
      return res.json({ success: true, credited: creditRes.credited, depositRequest: refreshed });
    } catch (err) {
      if (err instanceof AdminWalletError) return res.status(err.statusCode).json({ error: err.message });
    }
  }

  const apiKey = (process.env.VERIFY_ET_API_KEY || '').trim();
  if (!apiKey) {
    return res.status(503).json({ error: 'VERIFY_ET_API_KEY is not configured on the backend.' });
  }

  const method: VerifyEtMethod = String(dep.provider).toLowerCase() === 'cbe' ? 'cbe' : 'telebirr';
  const baseUrl = getSafeVerifyEtBaseUrl();
  const declaredEtb = minorToEtb(dep.declared_amount_minor);
  const snapshot: SettlementAccountSnapshot | null = dep.receiving_account_number
    ? {
        id: dep.receiving_account_id || 'db-snapshot',
        accountNumber: dep.receiving_account_number,
        accountName: dep.receiving_account_holder_name || '',
      }
    : null;

  try {
    let apiRes: { ok: boolean; status: number; body: Record<string, unknown> } | null = null;
    if (dep.verify_et_request_id) {
      apiRes = await fetchVerifyEtJson(`${baseUrl}/api/verify/${encodeURIComponent(dep.verify_et_request_id)}`, {
        method: 'GET',
        headers: { Accept: 'application/json', 'x-api-key': apiKey },
      });
    }
    if (!apiRes || apiRes.status === 404) {
      const payload: Record<string, string> =
        method === 'telebirr'
          ? {
              bank: 'telebirr',
              transactionNumber: dep.transaction_reference,
              ...(snapshot ? { settlementAccount: snapshot.accountNumber } : {}),
            }
          : {
              bank: 'cbe',
              reference: dep.transaction_reference,
              ...(snapshot ? { settlementAccount: snapshot.accountNumber } : {}),
            };
      if (method === 'cbe' && snapshot && !isUrlLikeInput(dep.transaction_reference)) {
        const digits = snapshot.accountNumber.replace(/\D/g, '');
        if (digits.length === 13) payload.accountNumber = digits;
        else if (digits.length >= 8) payload.accountSuffix = digits.slice(-8);
      }
      apiRes = await fetchVerifyEtJson(`${baseUrl}/api/verify?waitMs=8000`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'x-api-key': apiKey,
          'Idempotency-Key': `adm-verify-${dep.id}-${Date.now()}`,
        },
        body: JSON.stringify(payload),
      });
    }

    if (!apiRes.ok && apiRes.status !== 202) {
      const errMsg = extractVerifyEtErrorMessage(apiRes.body) || `Verify.ET returned HTTP ${apiRes.status}.`;
      safeEmitFinancialNotification({
        audience: 'admin',
        category: 'DEPOSIT',
        eventType: 'ADMIN_DEPOSIT_VERIFICATION_FAILED',
        severity: 'warning',
        title: 'Verify.ET check returned error',
        message: `Verify.ET check for deposit ${dep.id} (Ref: ${dep.transaction_reference}) returned HTTP ${apiRes.status}: ${errMsg}`,
        amountETB: minorToEtb(dep.declared_amount_minor),
        relatedEntityType: 'deposit',
        relatedEntityId: dep.id,
        referenceId: dep.transaction_reference,
        dedupeKey: `admin:adm_verify_err:${dep.id}:${apiRes.status}`,
      });
      return res.status(apiRes.status >= 400 && apiRes.status < 600 ? apiRes.status : 502).json({ error: errMsg });
    }

    const normalized = normalizeVerifyEtPayload(apiRes.body, dep.transaction_reference);
    const depVal =
      normalized.state === 'verified'
        ? evaluateDepositMatch(normalized, declaredEtb, snapshot, method)
        : null;

    const settlement = adminWalletService.applyVerifyEtVerificationResult({
      depositId: dep.id,
      verifyEtState: normalized.state,
      requestId: normalized.requestId || dep.verify_et_request_id || null,
      transactionStatus: normalized.transactionStatus ?? null,
      processingStatus: normalized.processingStatus ?? null,
      verifiedAmountEtb: depVal?.verifiedAmount ?? parseNumericAmount(normalized.transaction?.amount),
      verifiedCurrency: normalized.transaction?.currency ?? 'ETB',
      providerReference: normalized.transaction?.referenceNumber ?? null,
      receiverAccount:
        normalized.transaction?.receiverAccount ??
        normalized.settlementAccountMatch?.matchedSettlementAccount ??
        null,
      receiverName: normalized.transaction?.receiverName ?? null,
      payerAccount: normalized.transaction?.senderAccount ?? null,
      payerName: normalized.transaction?.senderName ?? null,
      settlementMatched: normalized.settlementAccountMatch?.matched ?? null,
      settlementAmbiguous: normalized.settlementAccountMatch?.ambiguous ?? null,
      matchedSettlementAccount: normalized.settlementAccountMatch?.matchedSettlementAccount ?? null,
      matchReason: depVal?.message ?? normalized.settlementAccountMatch?.reason ?? null,
      failureReason:
        normalized.state === 'failed'
          ? normalized.message || 'Verification failed'
          : depVal && !depVal.canMakeDeposit
          ? depVal.message
          : null,
      rawPayload: apiRes.body,
      autoCredit: true,
      actor: { id: auth.caller!.id, displayName: auth.caller!.displayName, role: 'admin' },
    });

    if (settlement.credited) {
      syncUserBalanceFromDb(dep.player_id);
      if (!settlement.alreadyCredited) {
        emitWalletUpdatedToUser(dep.player_id, 'DEPOSIT_CREDITED');
      }
    }
    logAuditEvent(
      auth.caller!.id,
      auth.caller!.displayName,
      'admin',
      'ADMIN_DEPOSIT_VERIFY_CHECK',
      'player',
      dep.player_id,
      `Admin ran Verify.ET verification on deposit ${dep.id}: status=${settlement.depositStatus}, credited=${settlement.credited}`,
      settlement.credited ? 'info' : 'warning'
    );
    saveStateToDisk();

    const refreshed = adminWalletService.listDepositRequestsAdmin({}).find((d) => d.id === dep.id);
    res.json({ success: true, credited: settlement.credited, depositRequest: refreshed });
  } catch (err) {
    if (err instanceof AdminWalletError) return res.status(err.statusCode).json({ error: err.message });
    res.status(502).json({ error: 'Unable to contact Verify.ET verification service.' });
  }
});

app.post('/api/admin/wallet/deposit-requests/:id/manual-review', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  const decision = req.body?.decision;
  if (!['reject', 'flag_review', 'approve_exception'].includes(decision)) {
    return res.status(400).json({ error: 'Decision must be reject, flag_review, or approve_exception.' });
  }
  try {
    const out = adminWalletService.manualReviewDeposit({
      depositId: req.params.id,
      decision,
      reason: String(req.body?.reason || ''),
      externalEvidenceRef: typeof req.body?.externalEvidenceRef === 'string' ? req.body.externalEvidenceRef : undefined,
      confirmAuditedOverride: Boolean(req.body?.confirmAuditedOverride),
      admin: { id: auth.caller!.id, displayName: auth.caller!.displayName, role: 'admin' },
    });
    if (out.credited) {
      syncUserBalanceFromDb(out.playerId);
      emitWalletUpdatedToUser(out.playerId, 'DEPOSIT_CREDITED');
    }
    logAuditEvent(
      auth.caller!.id,
      auth.caller!.displayName,
      'admin',
      `DEPOSIT_MANUAL_REVIEW_${String(decision).toUpperCase()}`,
      'player',
      out.playerId,
      `Manual review (${decision}) on deposit ${out.depositId}: ${String(req.body?.reason || '')}`,
      decision === 'approve_exception' ? 'critical' : 'warning'
    );
    saveStateToDisk();
    const refreshed = adminWalletService.listDepositRequestsAdmin({}).find((d) => d.id === out.depositId);
    res.json({ success: true, ...out, depositRequest: refreshed });
  } catch (err) {
    if (err instanceof AdminWalletError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    res.status(500).json({ error: 'Failed to record manual review.' });
  }
});

app.post('/api/admin/wallet/deposits/reconcile', async (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  const apiKey = (process.env.VERIFY_ET_API_KEY || '').trim();
  const baseUrl = getSafeVerifyEtBaseUrl();
  const pendingRows = adminWalletService
    .listDepositRequestsAdmin({})
    .filter((d) => ['PENDING', 'VERIFYING', 'MANUAL_REVIEW', 'REQUIRES_REVIEW'].includes(d.status));

  let processed = 0;
  let completedCount = 0;
  let requiresReviewCount = 0;

  if (apiKey) {
    for (const d of pendingRows.slice(0, 20)) {
      if (!d.verifyEtRequestId) {
        requiresReviewCount++;
        continue;
      }
      try {
        const pollRes = await fetchVerifyEtJson(
          `${baseUrl}/api/verify/${encodeURIComponent(d.verifyEtRequestId)}`,
          { method: 'GET', headers: { Accept: 'application/json', 'x-api-key': apiKey } }
        );
        processed++;
        if (pollRes.ok || pollRes.status === 202) {
          const method: VerifyEtMethod = d.provider === 'CBE' ? 'cbe' : 'telebirr';
          const normalized = normalizeVerifyEtPayload(pollRes.body, d.confirmedReferenceId);
          const snap: SettlementAccountSnapshot | null = d.receivingAccountNumber
            ? { id: d.receivingAccountId, accountNumber: d.receivingAccountNumber, accountName: d.receivingAccountHolderName }
            : null;
          const depVal =
            normalized.state === 'verified'
              ? evaluateDepositMatch(normalized, d.requestedAmount, snap, method)
              : null;

          const settlement = adminWalletService.applyVerifyEtVerificationResult({
            depositId: d.id,
            playerId: d.userId,
            verifyEtState: normalized.state,
            requestId: d.verifyEtRequestId,
            transactionStatus: normalized.transactionStatus ?? null,
            processingStatus: normalized.processingStatus ?? null,
            verifiedAmountEtb: depVal?.verifiedAmount ?? parseNumericAmount(normalized.transaction?.amount),
            verifiedCurrency: normalized.transaction?.currency ?? 'ETB',
            providerReference: normalized.transaction?.referenceNumber ?? null,
            receiverAccount: normalized.transaction?.receiverAccount ?? null,
            receiverName: normalized.transaction?.receiverName ?? null,
            payerAccount: normalized.transaction?.senderAccount ?? null,
            payerName: normalized.transaction?.senderName ?? null,
            settlementMatched: normalized.settlementAccountMatch?.matched ?? null,
            settlementAmbiguous: normalized.settlementAccountMatch?.ambiguous ?? null,
            matchedSettlementAccount: normalized.settlementAccountMatch?.matchedSettlementAccount ?? null,
            matchReason: depVal?.message ?? normalized.settlementAccountMatch?.reason ?? null,
            failureReason:
              normalized.state === 'failed'
                ? normalized.message || 'Verification failed'
                : depVal && !depVal.canMakeDeposit
                ? depVal.message
                : null,
            rawPayload: pollRes.body,
            autoCredit: true,
            actor: { id: auth.caller!.id, displayName: auth.caller!.displayName, role: 'admin' },
          });
          if (settlement.credited) {
            syncUserBalanceFromDb(d.userId);
            if (!settlement.alreadyCredited) {
              emitWalletUpdatedToUser(d.userId, 'DEPOSIT_CREDITED');
            }
          }
          if (settlement.depositStatus === 'VERIFIED') completedCount++;
          else if (settlement.depositStatus !== 'PENDING') requiresReviewCount++;
        }
      } catch {
        requiresReviewCount++;
      }
    }
  }

  logAuditEvent(
    auth.caller!.id,
    auth.caller!.displayName,
    'admin',
    'ADMIN_DEPOSIT_RECONCILE',
    'settings',
    'deposits',
    `Reconciled ${processed} pending deposits (${completedCount} verified, ${requiresReviewCount} flagged/failed).`,
    'info'
  );
  saveStateToDisk();

  res.json({
    success: true,
    summary: {
      scanned: pendingRows.length,
      processed,
      completedCount,
      requiresReviewCount,
    },
  });
});

app.get('/api/admin/wallet/withdrawals', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  const withdrawals = adminWalletService.listAdminWithdrawals({
    status: typeof req.query.status === 'string' ? req.query.status : 'ALL',
    search: typeof req.query.search === 'string' ? req.query.search : '',
    provider: typeof req.query.provider === 'string' ? req.query.provider : 'ALL',
  });
  res.json({ withdrawals });
});

app.post('/api/admin/wallet/withdrawals/:id/:action', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  const action = req.params.action as 'review' | 'approve' | 'processing' | 'complete' | 'reject' | 'fail';
  if (!['review', 'approve', 'processing', 'complete', 'reject', 'fail'].includes(action)) {
    return res.status(400).json({ error: 'Invalid withdrawal transition action.' });
  }
  const idempotencyKey =
    typeof req.headers['idempotency-key'] === 'string' && req.headers['idempotency-key'].trim()
      ? req.headers['idempotency-key'].trim()
      : undefined;

  try {
    const out = adminWalletService.transitionWithdrawal({
      withdrawalId: req.params.id,
      action,
      actor: { id: auth.caller!.id, displayName: auth.caller!.displayName, role: 'admin' },
      outgoingPaymentRef:
        typeof req.body?.outgoingPaymentRef === 'string'
          ? req.body.outgoingPaymentRef
          : typeof req.body?.outgoingTelebirrRef === 'string'
          ? req.body.outgoingTelebirrRef
          : undefined,
      reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
      note: typeof req.body?.note === 'string' ? req.body.note : undefined,
      idempotencyKey,
    });
    syncUserBalanceFromDb(out.withdrawal.userId);
    if (!out.alreadyApplied) {
      emitWalletUpdatedToUser(out.withdrawal.userId, `WITHDRAWAL_${action.toUpperCase()}`);
      logAuditEvent(
        auth.caller!.id,
        auth.caller!.displayName,
        'admin',
        `WITHDRAWAL_${action.toUpperCase()}`,
        'player',
        out.withdrawal.userId,
        `Withdrawal ${out.withdrawal.id} -> ${out.withdrawal.status} (${out.withdrawal.amount.toFixed(2)} ETB)`,
        action === 'reject' || action === 'fail' ? 'warning' : 'info'
      );
      saveStateToDisk();
    }
    res.json({ success: true, ...out });
  } catch (err) {
    if (err instanceof AdminWalletError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    res.status(500).json({ error: 'Unable to transition withdrawal.' });
  }
});

app.get('/api/admin/wallet/transactions', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  const from = typeof req.query.from === 'string' && req.query.from ? Number(req.query.from) : undefined;
  const to = typeof req.query.to === 'string' && req.query.to ? Number(req.query.to) : undefined;
  const page = typeof req.query.page === 'string' && req.query.page ? Number(req.query.page) : 1;
  const pageSize =
    typeof req.query.pageSize === 'string' && req.query.pageSize
      ? Number(req.query.pageSize)
      : typeof req.query.limit === 'string' && req.query.limit
      ? Number(req.query.limit)
      : 50;

  const result = adminWalletService.queryAdminLedger({
    type: typeof req.query.type === 'string' ? req.query.type : 'ALL',
    status: typeof req.query.status === 'string' ? req.query.status : 'ALL',
    direction: typeof req.query.direction === 'string' ? req.query.direction : 'ALL',
    userId: typeof req.query.userId === 'string' ? req.query.userId : 'ALL',
    search: typeof req.query.search === 'string' ? req.query.search : '',
    from,
    to,
    page,
    pageSize,
  });
  res.json(result);
});

app.get('/api/admin/wallet/transactions/:id', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  const tx = adminWalletService.getLedgerTransactionById(req.params.id);
  if (!tx) return res.status(404).json({ error: 'Transaction not found.' });
  res.json({ transaction: tx });
});

app.get('/api/admin/wallet/receiving-accounts', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  res.json({ accounts: adminWalletService.listReceivingAccounts() });
});

app.post('/api/admin/wallet/receiving-accounts', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });

  const provRaw = String(req.body?.provider || '').toUpperCase();
  const provider: DepositProvider = provRaw === 'CBE' ? 'CBE' : 'TELEBIRR';
  const method: VerifyEtMethod = provider === 'CBE' ? 'cbe' : 'telebirr';
  const validation = validateReceivingAccountInput(
    method,
    req.body?.accountNumber,
    req.body?.accountHolderName
  );
  if (!validation.valid || !validation.accountNumber || !validation.accountName) {
    return res.status(400).json({ error: validation.error || 'Invalid receiving account.' });
  }

  const newAccount: ReceivingAccountConfig = {
    id: `recv-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    method,
    accountNumber: validation.accountNumber,
    accountName: validation.accountName,
    isActive: req.body?.isActive !== undefined ? Boolean(req.body.isActive) : true,
    createdAt: Date.now(),
  };

  const isAuthorized = req.body?.isAuthorized !== undefined ? Boolean(req.body.isAuthorized) : true;
  const saved = adminWalletService.upsertReceivingAccount({
    id: newAccount.id,
    provider,
    accountNumber: newAccount.accountNumber,
    accountHolderName: newAccount.accountName,
    accountLabel: typeof req.body?.accountLabel === 'string' ? req.body.accountLabel.trim() : undefined,
    isActive: newAccount.isActive,
    isAuthorized,
    createdAt: newAccount.createdAt,
  });

  receivingAccounts.unshift({ ...newAccount, isActive: saved.isActive && saved.isAuthorized });
  logAuditEvent(
    auth.caller!.id,
    auth.caller!.displayName,
    'admin',
    'PAYMENT_ACCOUNT_ADDED',
    'settings',
    saved.id,
    `Added ${provider} receiving account ${saved.accountNumber} (${saved.accountHolderName})`,
    'info'
  );
  saveStateToDisk();
  res.status(201).json({ success: true, account: saved });
});

app.patch('/api/admin/wallet/receiving-accounts/:id', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });

  const existing = adminWalletService.listReceivingAccounts().find((a) => a.id === req.params.id);
  if (!existing) return res.status(404).json({ error: 'Receiving account not found.' });

  const method: VerifyEtMethod = existing.provider === 'CBE' ? 'cbe' : 'telebirr';
  const nextNumber = req.body?.accountNumber !== undefined ? req.body.accountNumber : existing.accountNumber;
  const nextHolder = req.body?.accountHolderName !== undefined ? req.body.accountHolderName : existing.accountHolderName;
  const validation = validateReceivingAccountInput(method, nextNumber, nextHolder);
  if (!validation.valid || !validation.accountNumber || !validation.accountName) {
    return res.status(400).json({ error: validation.error || 'Invalid receiving account.' });
  }

  const nextActive = typeof req.body?.isActive === 'boolean' ? req.body.isActive : existing.isActive;
  const nextAuth = typeof req.body?.isAuthorized === 'boolean' ? req.body.isAuthorized : existing.isAuthorized;

  const saved = adminWalletService.upsertReceivingAccount({
    id: existing.id,
    provider: existing.provider,
    accountNumber: validation.accountNumber,
    accountHolderName: validation.accountName,
    accountLabel: req.body?.accountLabel !== undefined ? String(req.body.accountLabel || '') : existing.accountLabel,
    isActive: nextActive,
    isAuthorized: nextAuth,
    createdAt: existing.createdAt,
    updatedAt: Date.now(),
  });

  const memIdx = receivingAccounts.findIndex((a) => a.id === existing.id);
  const memItem: ReceivingAccountConfig = {
    id: saved.id,
    method,
    accountNumber: saved.accountNumber,
    accountName: saved.accountHolderName,
    isActive: saved.isActive && saved.isAuthorized,
    createdAt: saved.createdAt,
    updatedAt: saved.updatedAt,
  };
  if (memIdx >= 0) receivingAccounts[memIdx] = memItem;
  else receivingAccounts.unshift(memItem);

  saveStateToDisk();
  res.json({ success: true, account: saved });
});

app.get('/api/admin/wallet/settings', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  res.json({ settings: adminWalletService.getPaymentSettings() });
});

app.post('/api/admin/wallet/settings', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  try {
    const settings = adminWalletService.savePaymentSettings(req.body || {}, {
      id: auth.caller!.id,
      displayName: auth.caller!.displayName,
      role: 'admin',
    });
    paymentMethodSettings.telebirr = {
      enabled: settings.telebirrEnabled,
      updatedAt: settings.updatedAt,
    };
    paymentMethodSettings.cbe = {
      enabled: settings.cbeEnabled,
      updatedAt: settings.updatedAt,
    };
    logAuditEvent(
      auth.caller!.id,
      auth.caller!.displayName,
      'admin',
      'PAYMENT_SETTINGS_UPDATED',
      'settings',
      'default',
      `Updated payment & fraud settings (Deposits=${settings.depositsEnabled}, Telebirr=${settings.telebirrEnabled}, CBE=${settings.cbeEnabled}, Withdrawals=${settings.withdrawalsEnabled}, RateLimit=${settings.verifyRateLimitPerMin}/min ${settings.verifyRateLimitPerHour}/hr)`,
      'info'
    );
    saveStateToDisk();
    res.json({ success: true, settings, methods: paymentMethodSettings });
  } catch (err) {
    if (err instanceof AdminWalletError) return res.status(err.statusCode).json({ error: err.message, code: err.code });
    res.status(500).json({ error: 'Unable to save payment settings.' });
  }
});

app.get('/api/admin/wallet/reports', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  const period =
    req.query.period === 'monthly' || req.query.period === 'weekly'
      ? (req.query.period as FinancialReportPeriod)
      : 'daily';
  const from = typeof req.query.from === 'string' && req.query.from ? Number(req.query.from) : undefined;
  const to = typeof req.query.to === 'string' && req.query.to ? Number(req.query.to) : undefined;
  const transactionType =
    typeof req.query.transactionType === 'string' && req.query.transactionType
      ? req.query.transactionType
      : 'ALL';
  const report = adminWalletService.generateFinancialReport({ period, from, to, transactionType });
  res.json(report);
});

app.get('/api/admin/wallet/reconciliation', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  res.json({ report: adminWalletService.runFinancialReconciliation(false) });
});

app.post('/api/admin/wallet/reconciliation/run', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  const checkExternal = Boolean(req.body?.checkExternalReservations);
  const report = adminWalletService.runFinancialReconciliation(checkExternal, true);
  recordPaymentAuditEvent({
    actorId: auth.caller!.id,
    actorName: auth.caller!.displayName,
    actorRole: 'admin',
    eventType: 'FINANCIAL_RECONCILIATION_RUN',
    details: `Read-only reconciliation completed (${report.overallStatus}): ${report.totalDiscrepancies} discrepancy(ies) (${report.criticalCount} critical, ${report.warningCount} warning). No wallet balances modified.`,
    metadata: {
      reconciliationId: report.id,
      overallStatus: report.overallStatus,
      totalDiscrepancies: report.totalDiscrepancies,
      criticalCount: report.criticalCount,
      warningCount: report.warningCount,
      reason: 'Administrator triggered read-only financial reconciliation',
    },
    severity: report.criticalCount > 0 ? 'critical' : report.warningCount > 0 ? 'warning' : 'info',
  });
  res.json({ report });
});

app.get('/api/admin/wallet/audit-logs', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 250;
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  const severity = typeof req.query.severity === 'string' ? req.query.severity : undefined;
  const action = typeof req.query.action === 'string' ? req.query.action : undefined;
  const from = typeof req.query.from === 'string' && req.query.from ? Number(req.query.from) : undefined;
  const to = typeof req.query.to === 'string' && req.query.to ? Number(req.query.to) : undefined;
  res.json({
    logs: adminWalletService.listFinancialAuditLogs({ limit, search, severity, action, from, to }),
  });
});

app.get('/api/admin/wallet/export', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });

  const escapeCsvCell = (val: string | number | undefined | null): string => {
    if (val === undefined || val === null) return '';
    if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '';
    let str = String(val);
    if (/^[=+\-@\t\r]/.test(str) && !/^-?\d+(?:\.\d+)?$/.test(str.trim())) {
      str = `'${str}`;
    }
    if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const makeCsv = (headers: string[], rows: Array<Array<string | number | undefined | null>>) =>
    [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.map(escapeCsvCell).join(','))].join('\n');

  const dataset = String(req.query.dataset || 'transactions').toLowerCase();
  const from = typeof req.query.from === 'string' && req.query.from ? Number(req.query.from) : undefined;
  const to = typeof req.query.to === 'string' && req.query.to ? Number(req.query.to) : undefined;
  const dateStamp = new Date().toISOString().slice(0, 10);

  let csv = '';
  let filename = `bingo-${dataset}-${dateStamp}.csv`;

  if (dataset === 'reports') {
    const period =
      req.query.period === 'monthly' || req.query.period === 'weekly'
        ? (req.query.period as FinancialReportPeriod)
        : 'daily';
    const transactionType =
      typeof req.query.transactionType === 'string' ? req.query.transactionType : 'ALL';
    const report = adminWalletService.generateFinancialReport({ period, from, to, transactionType });
    filename = `bingo-financial-report-${period}-${transactionType.toLowerCase()}-${dateStamp}.csv`;
    csv = makeCsv(
      [
        'Period Key',
        'Period Label',
        'Transaction Type Filter',
        'Deposits Count',
        'Deposits Total (ETB)',
        'Telebirr Deposits (ETB)',
        'CBE Deposits (ETB)',
        'Withdrawals Paid Count',
        'Withdrawals Paid (ETB)',
        'Bingo Prizes Count',
        'Bingo Prizes (ETB)',
        'Entry Fees Count',
        'Entry Fees (ETB)',
        'Refunds (ETB)',
        'Adjustment Credits (ETB)',
        'Adjustment Debits (ETB)',
        'Net Adjustments (ETB)',
        'Net Cashflow (ETB)',
        'House Gaming Margin (ETB)',
      ],
      report.buckets.map((b) => [
        b.periodKey,
        b.label,
        report.transactionType || 'ALL',
        b.depositsCount,
        b.depositsETB.toFixed(2),
        b.telebirrDepositsETB.toFixed(2),
        b.cbeDepositsETB.toFixed(2),
        b.withdrawalsPaidCount,
        b.withdrawalsPaidETB.toFixed(2),
        b.bingoPrizesCount,
        b.bingoPrizesETB.toFixed(2),
        b.entryFeesCount ?? 0,
        (b.entryFeesETB ?? 0).toFixed(2),
        b.refundsETB.toFixed(2),
        (b.adjustmentCreditsETB ?? 0).toFixed(2),
        (b.adjustmentDebitsETB ?? 0).toFixed(2),
        b.adjustmentsNetETB.toFixed(2),
        b.netCashflowETB.toFixed(2),
        (b.houseGamingMarginETB ?? 0).toFixed(2),
      ])
    );
  } else if (dataset === 'reconciliation') {
    const report = adminWalletService.runFinancialReconciliation(false);
    filename = `bingo-reconciliation-${dateStamp}.csv`;
    csv = makeCsv(
      [
        'Discrepancy ID',
        'Category',
        'Severity',
        'Code',
        'Entity Type',
        'Entity ID',
        'Player ID',
        'Expected',
        'Actual',
        'Description',
        'Recommended Action',
      ],
      report.discrepancies.map((d) => [
        d.id,
        d.category,
        d.severity,
        d.code,
        d.entityType,
        d.entityId,
        d.userId || '',
        d.expected,
        d.actual,
        d.description,
        d.recommendedAction,
      ])
    );
  } else if (dataset === 'audit_logs') {
    const logs = adminWalletService.listFinancialAuditLogs({
      limit: 1000,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      severity: typeof req.query.severity === 'string' ? req.query.severity : undefined,
      action: typeof req.query.action === 'string' ? req.query.action : undefined,
      from,
      to,
    });
    filename = `bingo-financial-audit-logs-${dateStamp}.csv`;
    csv = makeCsv(
      [
        'Audit ID',
        'Timestamp',
        'Actor ID',
        'Actor Name',
        'Actor Role',
        'Severity',
        'Action',
        'Affected Player ID',
        'Affected Player Name',
        'Amount (ETB)',
        'Before Balance (ETB)',
        'After Balance (ETB)',
        'Reference ID',
        'Reason',
        'Details',
      ],
      logs.map((l) => [
        l.id,
        new Date(l.timestamp).toISOString(),
        l.actorId,
        l.actorName,
        l.actorRole,
        l.severity,
        l.action,
        l.affectedPlayerId || '',
        l.affectedPlayerName || '',
        l.amountETB !== undefined ? l.amountETB.toFixed(2) : '',
        l.previousBalanceETB !== undefined ? l.previousBalanceETB.toFixed(2) : '',
        l.newBalanceETB !== undefined ? l.newBalanceETB.toFixed(2) : '',
        l.referenceId || l.entityId || '',
        l.reason || '',
        l.details,
      ])
    );
  } else {
    // Full filtered ledger export (up to 5000 rows, across all pages)
    const ledgerRes = adminWalletService.queryAdminLedger({
      type: typeof req.query.type === 'string' ? req.query.type : 'ALL',
      status: typeof req.query.status === 'string' ? req.query.status : 'ALL',
      direction: typeof req.query.direction === 'string' ? req.query.direction : 'ALL',
      userId: typeof req.query.userId === 'string' ? req.query.userId : 'ALL',
      search: typeof req.query.search === 'string' ? req.query.search : '',
      from,
      to,
      page: 1,
      pageSize: 5000,
    });
    filename = `bingo-transactions-ledger-${dateStamp}.csv`;
    csv = makeCsv(
      [
        'Transaction ID',
        'Timestamp',
        'Player ID',
        'Username',
        'Display Name',
        'Type',
        'Direction',
        'Currency',
        'Status',
        'Amount (ETB)',
        'Previous Available (ETB)',
        'New Available (ETB)',
        'Previous Reserved (ETB)',
        'New Reserved (ETB)',
        'Reference Type',
        'Reference ID',
        'External Reference',
        'Responsible Actor',
        'Description',
      ],
      ledgerRes.transactions.map((tx) => [
        tx.id,
        new Date(tx.createdAt).toISOString(),
        tx.userId,
        tx.username,
        tx.userDisplayName,
        tx.type,
        (tx.direction || 'credit').toUpperCase(),
        tx.currency || 'ETB',
        tx.status,
        tx.amount.toFixed(2),
        tx.previousBalance.toFixed(2),
        tx.newBalance.toFixed(2),
        tx.previousReservedBalance.toFixed(2),
        tx.newReservedBalance.toFixed(2),
        tx.referenceType,
        tx.referenceId,
        tx.externalReference || '',
        tx.actorName || tx.actorId || 'system',
        tx.description,
      ])
    );
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csv);
});

app.get('/api/admin/wallet/fraud-monitoring', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  const summary = adminWalletService.listFraudMonitoringData({
    status: typeof req.query.status === 'string' ? req.query.status : 'ALL',
    alertType: typeof req.query.alertType === 'string' ? req.query.alertType : 'ALL',
    search: typeof req.query.search === 'string' ? req.query.search : '',
    limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : 250,
  });
  res.json({ monitoring: summary });
});

app.post('/api/admin/wallet/fraud-alerts/:id/review', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  const action = req.body?.action;
  if (!['review', 'escalate', 'resolve', 'dismiss'].includes(action)) {
    return res.status(400).json({ error: 'Action must be review, escalate, resolve, or dismiss.' });
  }
  try {
    const alert = adminWalletService.reviewFraudAlert({
      alertId: req.params.id,
      action,
      note: typeof req.body?.note === 'string' ? req.body.note : undefined,
      confirmAction: Boolean(req.body?.confirmAction),
      admin: { id: auth.caller!.id, displayName: auth.caller!.displayName, role: 'admin' },
    });
    logAuditEvent(
      auth.caller!.id,
      auth.caller!.displayName,
      'admin',
      `FRAUD_ALERT_${String(action).toUpperCase()}`,
      'settings',
      alert.id,
      `Admin ${action}ed fraud alert ${alert.id} (${alert.alertType})`,
      action === 'escalate' ? 'critical' : 'info'
    );
    saveStateToDisk();
    res.json({ success: true, alert });
  } catch (err) {
    if (err instanceof AdminWalletError) return res.status(err.statusCode).json({ error: err.message, code: err.code });
    res.status(500).json({ error: 'Unable to update fraud alert.' });
  }
});

app.post('/api/admin/wallet/fraud-players/:userId/cooldown', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  try {
    const minutes = Number(req.body?.minutes ?? 0);
    const wallet = adminWalletService.setPlayerDepositCooldown({
      userId: req.params.userId,
      minutes,
      reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
      admin: { id: auth.caller!.id, displayName: auth.caller!.displayName, role: 'admin' },
    });
    logAuditEvent(
      auth.caller!.id,
      auth.caller!.displayName,
      'admin',
      minutes > 0 ? 'DEPOSIT_COOLDOWN_SET' : 'DEPOSIT_COOLDOWN_CLEARED',
      'player',
      req.params.userId,
      minutes > 0
        ? `Applied ${minutes}-minute temporary deposit restriction`
        : 'Cleared temporary deposit restriction',
      minutes > 0 ? 'warning' : 'info'
    );
    saveStateToDisk();
    res.json({ success: true, wallet });
  } catch (err) {
    if (err instanceof AdminWalletError) return res.status(err.statusCode).json({ error: err.message, code: err.code });
    res.status(500).json({ error: 'Unable to update temporary deposit restriction.' });
  }
});

app.post('/api/admin/wallet/risk/players/:userId/restrict', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  try {
    const wallet = adminWalletService.applyPlayerFinancialRestriction({
      userId: req.params.userId,
      scope: req.body?.scope,
      reason: String(req.body?.reason || ''),
      expiresAt: req.body?.expiresAt ?? null,
      durationMinutes: req.body?.durationMinutes ?? null,
      confirmAction: Boolean(req.body?.confirmAction),
      admin: { id: auth.caller!.id, displayName: auth.caller!.displayName, role: 'admin' },
    });
    saveStateToDisk();
    res.json({ success: true, wallet });
  } catch (err) {
    if (err instanceof AdminWalletError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    res.status(500).json({ error: 'Unable to apply financial restriction.' });
  }
});

app.post('/api/admin/wallet/risk/players/:userId/unrestrict', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  try {
    const wallet = adminWalletService.clearPlayerFinancialRestriction({
      userId: req.params.userId,
      reason: String(req.body?.reason || ''),
      confirmAction: Boolean(req.body?.confirmAction),
      admin: { id: auth.caller!.id, displayName: auth.caller!.displayName, role: 'admin' },
    });
    saveStateToDisk();
    res.json({ success: true, wallet });
  } catch (err) {
    if (err instanceof AdminWalletError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    res.status(500).json({ error: 'Unable to remove financial restriction.' });
  }
});

app.post('/api/admin/wallet/risk/players/:userId/escalate', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  try {
    const wallet = adminWalletService.escalatePlayerRisk({
      userId: req.params.userId,
      reason: String(req.body?.reason || ''),
      confirmAction: Boolean(req.body?.confirmAction),
      alertId: typeof req.body?.alertId === 'string' ? req.body.alertId : undefined,
      applyTempRestrictionScope: req.body?.applyTempRestrictionScope,
      durationMinutes: req.body?.durationMinutes ?? null,
      admin: { id: auth.caller!.id, displayName: auth.caller!.displayName, role: 'admin' },
    });
    saveStateToDisk();
    res.json({ success: true, wallet });
  } catch (err) {
    if (err instanceof AdminWalletError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    res.status(500).json({ error: 'Unable to escalate player risk review.' });
  }
});

app.get('/api/admin/wallet/fraud-players/:userId/history', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  try {
    const history = adminWalletService.getPlayerFraudHistory(req.params.userId);
    res.json({ history });
  } catch (err) {
    if (err instanceof AdminWalletError) return res.status(err.statusCode).json({ error: err.message });
    res.status(500).json({ error: 'Unable to load player fraud history.' });
  }
});

// =========================================================================
// PHASE 5: PLAYER & ADMIN FINANCIAL NOTIFICATIONS ENDPOINTS
// =========================================================================

app.get('/api/notifications', (req: Request, res: Response) => {
  const user = getAuthenticatedSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Authentication required to view notifications.' });
  }
  const unreadOnly = req.query.unreadOnly === 'true' || req.query.unreadOnly === '1';
  const category = typeof req.query.category === 'string' ? req.query.category : 'ALL';
  const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 80;
  const offset = typeof req.query.offset === 'string' ? Number(req.query.offset) : 0;
  const payload = listPlayerNotifications(user.id, { unreadOnly, category, limit, offset });
  res.json(payload);
});

app.post('/api/notifications/read-all', (req: Request, res: Response) => {
  const user = getAuthenticatedSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const result = markAllPlayerNotificationsRead(user.id);
  res.json({ success: true, ...result });
});

app.post('/api/notifications/:id/read', (req: Request, res: Response) => {
  const user = getAuthenticatedSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const result = markPlayerNotificationRead(user.id, req.params.id);
  if (!result.found) {
    return res.status(404).json({ error: 'Notification not found for your account.' });
  }
  res.json({ success: true, ...result });
});

app.post('/api/notifications/push-token', (req: Request, res: Response) => {
  const user = getAuthenticatedSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Authentication required to register push token.' });
  }
  const expoPushToken = typeof req.body?.expoPushToken === 'string' ? req.body.expoPushToken.trim() : '';
  if (!expoPushToken || !isValidExpoPushToken(expoPushToken)) {
    return res.status(400).json({ error: 'Valid Expo push token is required.' });
  }
  try {
    const record = registerMobilePushToken({
      userId: user.id,
      expoPushToken,
      platform: typeof req.body?.platform === 'string' ? req.body.platform : 'unknown',
      deviceName: typeof req.body?.deviceName === 'string' ? req.body.deviceName : null,
      appVersion: typeof req.body?.appVersion === 'string' ? req.body.appVersion : null,
    });
    return res.status(201).json({ success: true, token: record });
  } catch (err) {
    return res.status(400).json({
      error: err instanceof Error ? err.message : 'Unable to register push token.',
    });
  }
});

app.delete('/api/notifications/push-token', (req: Request, res: Response) => {
  const user = getAuthenticatedSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const expoPushToken = typeof req.body?.expoPushToken === 'string' ? req.body.expoPushToken.trim() : '';
  if (!expoPushToken) {
    return res.status(400).json({ error: 'expoPushToken is required.' });
  }
  const removed = unregisterMobilePushToken(user.id, expoPushToken);
  return res.json({ success: true, removed });
});

app.get('/api/admin/notifications', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  const unreadOnly = req.query.unreadOnly === 'true' || req.query.unreadOnly === '1';
  const category = typeof req.query.category === 'string' ? req.query.category : 'ALL';
  const severity = typeof req.query.severity === 'string' ? req.query.severity : 'ALL';
  const search = typeof req.query.search === 'string' ? req.query.search : '';
  const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 100;
  const offset = typeof req.query.offset === 'string' ? Number(req.query.offset) : 0;
  const payload = listAdminNotifications({ unreadOnly, category, severity, search, limit, offset });
  res.json(payload);
});

app.post('/api/admin/notifications/read-all', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  const result = markAllAdminNotificationsRead(auth.caller!.id);
  res.json({ success: true, ...result });
});

app.post('/api/admin/notifications/:id/read', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  const result = markAdminNotificationRead(auth.caller!.id, req.params.id);
  if (!result.found) {
    return res.status(404).json({ error: 'Admin alert notification not found.' });
  }
  res.json({ success: true, ...result });
});

// =========================================================================
// PHASE 7: ADMIN DATABASE HEALTH & BACKUP ENDPOINTS
// =========================================================================

app.get('/api/admin/system/db-health', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  try {
    const metadata = getDatabaseMetadata();
    const integrity = verifyDatabaseIntegrity(sqliteDb);
    const backups = listDatabaseBackups(resolveDatabasePath());
    const reconciliation = adminWalletService.runFinancialReconciliation(false);
    res.json({
      metadata,
      integrity,
      backups,
      reconciliationSummary: {
        overallStatus: reconciliation.overallStatus,
        totalDiscrepancies: reconciliation.totalDiscrepancies,
        criticalCount: reconciliation.criticalCount,
        checkedAt: reconciliation.generatedAt,
      },
    });
  } catch {
    res.status(500).json({ error: 'Unable to inspect database health.' });
  }
});

app.post('/api/admin/system/backup', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  try {
    const rawReason =
      typeof req.body?.reason === 'string' && req.body.reason.trim().length > 0
        ? req.body.reason.trim().slice(0, 48)
        : 'manual_admin';
    const result = createDatabaseBackup(sqliteDb, resolveDatabasePath(), rawReason);
    logAuditEvent(
      auth.caller!.id,
      auth.caller!.displayName,
      'admin',
      'SYSTEM_BACKUP_CREATED',
      'settings',
      'database',
      `Created database backup (${rawReason})`,
      'info'
    );
    const backups = listDatabaseBackups(resolveDatabasePath());
    res.json({
      success: true,
      sqliteBackupPath: result.sqliteBackupPath,
      legacyBackupPath: result.legacyBackupPath,
      backups,
    });
  } catch {
    res.status(500).json({ error: 'Unable to create database backup.' });
  }
});

// PHASE 9: Real-time System Performance & Health Metrics Endpoint (Admin only)
app.get('/api/admin/system/metrics', (req: Request, res: Response) => {
  const auth = verifyAdminAuthorization(req);
  if (!auth.authorized) return res.status(auth.status || 403).json({ error: auth.error });
  try {
    const snapshot = getMetricsSnapshot({
      sqliteDb,
      dbPath: resolveDatabasePath(),
      activeSseClients: sseClients.size,
      activeSessionsCount: getActiveSessionCount(),
      inMemoryCards: cardsMap.size,
      inMemoryRegistrations: registrationsMap.size,
      inMemoryUsers: users.size,
    });
    res.json(snapshot);
  } catch {
    res.status(500).json({ error: 'Unable to collect system performance metrics.' });
  }
});

app.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// --- Vite Integration & Static Hosting ---
async function startServer() {
  const distPath = path.join(__dirname, 'dist');
  const indexPath = path.join(distPath, 'index.html');
  const hasDist = fs.existsSync(indexPath);

  if (isProd && hasDist) {
    app.use(
      express.static(distPath, {
        maxAge: '1y',
        immutable: true,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      if (fs.existsSync(indexPath)) {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Resource not found');
      }
    });
  } else {
    // Development mode OR production fallback if dist was not generated during deployment
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    // HMR is disabled in the hosted preview; serve a WebSocket-free @vite/client module
    // that preserves CSS injection and Vite helper exports without opening a WS connection.
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.type('application/javascript');
      res.send(`
const sheetsMap = new Map();
let lastInsertedStyle;
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return \`\${pathname}?\${queryToInject}\${search ? '&' + search.slice(1) : ''}\${hash || ''}\`;
}
export class ErrorOverlay extends HTMLElement {}
`);
    });
    app.use(vite.middlewares);
  }

  app.use((err: unknown, _req: Request, res: Response, _next: express.NextFunction) => {
    if (
      err instanceof SyntaxError &&
      typeof (err as { status?: number }).status === 'number' &&
      (err as { status?: number }).status === 400 &&
      'body' in (err as object)
    ) {
      return res.status(400).json({ error: 'Malformed JSON request body.' });
    }
    console.error('[Bingo Server] Unhandled request error:', err);
    if (res.headersSent) return;
    res.status(500).json({ error: 'Internal server error.' });
  });

  server.listen(PORT, HOST, () => {
    console.log(`[Bingo Server] Running on http://${HOST}:${PORT} (${isProd ? (hasDist ? 'production:static' : 'production:vite-fallback') : 'development'})`);
  });

  let shuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[Bingo Server] Received ${signal}, flushing state and closing gracefully...`);
    clearAllGameTimers();
    clearInterval(sseKeepaliveTimer);
    clearInterval(sessionCleanupTimer);
    flushStateToDiskSync();
    for (const client of Array.from(sseClients.values())) {
      try {
        client.res.end();
      } catch {
        // Ignore socket close error
      }
      removeSseClient(client.id);
    }
    server.close(() => {
      try {
        sqliteDb.close();
      } catch {
        // Ignore db close error
      }
      process.exit(0);
    });
    setTimeout(() => {
      try {
        sqliteDb.close();
      } catch {
        // Ignore db close error
      }
      process.exit(0);
    }, 3000).unref?.();
  };

  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('[Bingo Server] Startup error:', err);
});
