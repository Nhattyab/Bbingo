import type { Request, Response, NextFunction } from 'express';
import {
  mapDbUserToPublic,
  type PublicUser,
  validateAuthSession,
  verifyAuthToken,
} from './authService.ts';

export const SESSION_COOKIE_NAME = 'mybingo_session';
const SESSION_COOKIE_TTL_SECONDS = 60 * 60 * 24; // 24 hours (matches authService TOKEN_TTL_MS)

export interface AuthenticatedRequest extends Request {
  authUser?: PublicUser;
  authJti?: string;
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') {
    return cookies;
  }
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    if (!key) continue;
    const rawVal = part.slice(eqIndex + 1).trim();
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

export function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (forwardedProto === 'https') return true;
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim().toLowerCase() : '';
  if (origin.startsWith('https://')) return true;
  const referer = typeof req.headers.referer === 'string' ? req.headers.referer.trim().toLowerCase() : '';
  if (referer.startsWith('https://')) return true;
  return false;
}

function formatSessionCookieHeader(req: Request, value: string, maxAgeSeconds: number): string {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ];
  if (isHttpsRequest(req)) {
    attrs.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  return attrs.join('; ');
}

export function setSessionCookie(
  req: Request,
  res: Response,
  token: string,
  ttlSeconds: number = SESSION_COOKIE_TTL_SECONDS
): void {
  res.append('Set-Cookie', formatSessionCookieHeader(req, token, ttlSeconds));
}

export function clearSessionCookie(req: Request, res: Response): void {
  res.append('Set-Cookie', formatSessionCookieHeader(req, '', 0));
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  return null;
}

export function extractCookieToken(req: Request): string | null {
  const cookies = parseCookies(req.headers.cookie);
  const raw = cookies[SESSION_COOKIE_NAME];
  return raw && raw.trim().length > 0 ? raw.trim() : null;
}

function getRequestHost(req: Request): string {
  return String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
}

function isSameOriginOrAllowedOrigin(originOrReferer: string, req: Request): boolean {
  try {
    const parsed = new URL(originOrReferer);
    const reqHost = getRequestHost(req);
    if (reqHost && parsed.host.toLowerCase() === reqHost) {
      return true;
    }
    const envOrigins = [
      process.env.APP_URL,
      ...(process.env.CORS_ALLOWED_ORIGINS || '').split(','),
    ]
      .map((s) => (s || '').trim())
      .filter(Boolean);
    for (const candidate of envOrigins) {
      try {
        if (new URL(candidate).origin === parsed.origin) return true;
      } catch {
        // Ignore invalid URL
      }
    }
  } catch {
    // Ignore parse failure
  }
  return false;
}

export function isCookieMutationCsrfValid(req: Request): boolean {
  const method = (req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const referer = typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';

  if (origin && !isSameOriginOrAllowedOrigin(origin, req)) {
    return false;
  }
  if (!origin && referer && !isSameOriginOrAllowedOrigin(referer, req)) {
    return false;
  }
  const xRequestedWith = String(req.headers['x-requested-with'] || '').trim();
  if (xRequestedWith.length > 0) {
    return true;
  }
  if (origin && isSameOriginOrAllowedOrigin(origin, req)) {
    return true;
  }
  if (referer && isSameOriginOrAllowedOrigin(referer, req)) {
    return true;
  }
  return false;
}

export function authenticateRequest(req: Request): {
  authenticated: boolean;
  statusCode?: number;
  user?: PublicUser;
  jti?: string;
  authSource?: 'bearer' | 'cookie';
  error?: string;
} {
  const bearerToken = extractBearerToken(req);
  const cookieToken = bearerToken ? null : extractCookieToken(req);
  const authSource: 'bearer' | 'cookie' | undefined = bearerToken
    ? 'bearer'
    : cookieToken
      ? 'cookie'
      : undefined;
  const token = bearerToken || cookieToken;

  if (!token || !authSource) {
    return {
      authenticated: false,
      statusCode: 401,
      error: 'Authentication required. Please sign in.',
    };
  }

  if (authSource === 'cookie' && !isCookieMutationCsrfValid(req)) {
    return {
      authenticated: false,
      statusCode: 403,
      authSource,
      error: 'Cross-site request verification failed.',
    };
  }

  const payload = verifyAuthToken(token);
  if (!payload) {
    return {
      authenticated: false,
      statusCode: 401,
      authSource,
      error: 'Invalid or expired session token. Please sign in again.',
    };
  }
  const sessionCheck = validateAuthSession(payload);
  if (!sessionCheck.valid || !sessionCheck.userRow) {
    return {
      authenticated: false,
      statusCode: sessionCheck.statusCode || 401,
      authSource,
      error: sessionCheck.error || 'Invalid or revoked session.',
    };
  }
  return {
    authenticated: true,
    user: mapDbUserToPublic(sessionCheck.userRow),
    jti: payload.jti,
    authSource,
  };
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const result = authenticateRequest(req);
  if (!result.authenticated || !result.user) {
    return res.status(result.statusCode || 401).json({ error: result.error || 'Authentication required.' });
  }
  req.authUser = result.user;
  req.authJti = result.jti;
  return next();
}

export function requireAdminAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const result = authenticateRequest(req);
  if (!result.authenticated || !result.user) {
    return res.status(result.statusCode || 401).json({ error: result.error || 'Authentication required.' });
  }
  if (result.user.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator permission required.' });
  }
  req.authUser = result.user;
  req.authJti = result.jti;
  return next();
}

export function requireHostOrAdminAuth(req: Request): {
  authorized: boolean;
  statusCode?: number;
  caller?: PublicUser;
  jti?: string;
  error?: string;
} {
  const result = authenticateRequest(req);
  if (!result.authenticated || !result.user) {
    return {
      authorized: false,
      statusCode: result.statusCode || 401,
      error: result.error || 'Authentication required. Please log in.',
    };
  }
  if (result.user.role !== 'host' && result.user.role !== 'admin') {
    return {
      authorized: false,
      statusCode: 403,
      caller: result.user,
      jti: result.jti,
      error: `Access denied. Account '${result.user.displayName}' has player role. Only authorized hosts or administrators can perform this action.`,
    };
  }
  return { authorized: true, caller: result.user, jti: result.jti };
}
