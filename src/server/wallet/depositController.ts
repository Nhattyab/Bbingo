import { Router, type Response } from 'express';
import {
  type AuthenticatedRequest,
  requireAdminAuth,
  requireAuth,
} from '../auth/index.ts';
import {
  createAndSubmitTelebirrDeposit,
  DepositServiceError,
  getWalletSummaryForPlayer,
  listAdminLedger,
  listAllDepositsForAdmin,
  listPlayerDeposits,
  refreshDepositStatus,
} from './depositService.ts';

// Sliding-window per-player rate limit for deposit submissions
const depositSubmissionWindows = new Map<string, number[]>();
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 10;

function checkDepositRateLimit(userId: string): boolean {
  const now = Date.now();
  const timestamps = (depositSubmissionWindows.get(userId) || []).filter(
    (ts) => now - ts < RATE_LIMIT_WINDOW_MS
  );
  if (timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    depositSubmissionWindows.set(userId, timestamps);
    return false;
  }
  timestamps.push(now);
  depositSubmissionWindows.set(userId, timestamps);
  return true;
}

export function createWalletRouter(): Router {
  const router = Router();

  // Player wallet summary (balance, Telebirr instructions, recent deposits, ledger)
  router.get('/wallet/summary', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const summary = getWalletSummaryForPlayer(req.authUser!);
      return res.json(summary);
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to load wallet summary.' });
    }
  });

  // List authenticated player's Telebirr deposits
  router.get('/deposits/telebirr', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const deposits = listPlayerDeposits(req.authUser!.id);
      return res.json({ deposits });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to load deposits.' });
    }
  });

  // Get/poll single Telebirr deposit status for authenticated owner
  router.get(
    '/deposits/telebirr/:id',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await refreshDepositStatus(req.params.id, req.authUser!, false);
        return res.json(result);
      } catch (err: any) {
        if (err instanceof DepositServiceError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: err?.message || 'Failed to fetch deposit status.' });
      }
    }
  );

  // Submit manual Telebirr deposit for backend Verify.ET verification
  router.post(
    '/deposits/telebirr',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      if (!checkDepositRateLimit(req.authUser!.id)) {
        return res.status(429).json({
          error: 'Too many deposit verification attempts. Please wait a minute before trying again.',
        });
      }

      try {
        const { amount, transactionNumber, transactionReference, paymentSms } = req.body || {};
        const refInput = transactionNumber ?? transactionReference;
        const result = await createAndSubmitTelebirrDeposit({
          player: req.authUser!,
          amount,
          transactionReference: refInput,
          paymentSms,
        });

        const statusCode =
          result.deposit.processingStatus === 'queued' ? 202 : 200;

        return res.status(statusCode).json({
          success:
            result.deposit.processingStatus === 'credited' ||
            result.deposit.processingStatus === 'queued',
          ...result,
        });
      } catch (err: any) {
        if (err instanceof DepositServiceError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: err?.message || 'Failed to process deposit.' });
      }
    }
  );

  // Admin: List all Telebirr deposits with filtering
  router.get('/admin/deposits', requireAdminAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const status = typeof req.query.status === 'string' ? req.query.status : 'all';
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const limit = typeof req.query.limit === 'string' ? parseInt(req.query.limit, 10) : 100;
      const deposits = listAllDepositsForAdmin({ status, search, limit });
      return res.json({ deposits });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to load deposits.' });
    }
  });

  // Admin: Inspect single deposit + audit events
  router.get(
    '/admin/deposits/:id',
    requireAdminAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await refreshDepositStatus(req.params.id, req.authUser!, true);
        return res.json(result);
      } catch (err: any) {
        if (err instanceof DepositServiceError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: err?.message || 'Failed to load deposit.' });
      }
    }
  );

  // Admin: Trigger Verify.ET re-verification for queued/failed deposits
  router.post(
    '/admin/deposits/:id/reverify',
    requireAdminAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await refreshDepositStatus(req.params.id, req.authUser!, true);
        return res.json({ success: true, ...result });
      } catch (err: any) {
        if (err instanceof DepositServiceError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: err?.message || 'Failed to reverify deposit.' });
      }
    }
  );

  // Admin: Unified wallet ledger across all users
  router.get(
    '/admin/wallet/ledger',
    requireAdminAuth,
    (req: AuthenticatedRequest, res: Response) => {
      try {
        const limit = typeof req.query.limit === 'string' ? parseInt(req.query.limit, 10) : 100;
        const ledger = listAdminLedger(Number.isFinite(limit) ? limit : 100);
        return res.json({ ledger });
      } catch (err: any) {
        return res.status(500).json({ error: err?.message || 'Failed to load wallet ledger.' });
      }
    }
  );

  return router;
}
