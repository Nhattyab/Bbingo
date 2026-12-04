import type { Request, Response, NextFunction } from 'express';
import {
  mapDbUserToPublic,
  type PublicUser,
  validateAuthSession,
  verifyAuthToken,
} from './authService.ts';

export interface AuthenticatedRequest extends Request {
  authUser?: PublicUser;
  authJti?: string;
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  return null;
}

export function authenticateRequest(req: Request): {
  authenticated: boolean;
  statusCode?: number;
  user?: PublicUser;
  jti?: string;
  error?: string;
} {
  const token = extractBearerToken(req);
  if (!token) {
    return {
      authenticated: false,
      statusCode: 401,
      error: 'Authentication required. Please sign in.',
    };
  }
  const payload = verifyAuthToken(token);
  if (!payload) {
    return {
      authenticated: false,
      statusCode: 401,
      error: 'Invalid or expired session token. Please sign in again.',
    };
  }
  const sessionCheck = validateAuthSession(payload);
  if (!sessionCheck.valid || !sessionCheck.userRow) {
    return {
      authenticated: false,
      statusCode: sessionCheck.statusCode || 401,
      error: sessionCheck.error || 'Invalid or revoked session.',
    };
  }
  return {
    authenticated: true,
    user: mapDbUserToPublic(sessionCheck.userRow),
    jti: payload.jti,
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
