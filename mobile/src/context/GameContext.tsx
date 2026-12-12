import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import type {
  BingoBall,
  BingoCard,
  GameSession,
  Winner,
} from '../shared/types/bingo';
import type {
  FinancialNotification,
  NotificationListResponse,
  Wallet as PlayerWallet,
} from '../shared/types/wallet';
import {
  authFetch,
  fetchWithRetry,
  getApiAuthToken,
  parseApiError,
  parseApiJson,
} from '../services/apiClient';
import {
  DEFAULT_MOBILE_PREFERENCES,
  loadMobilePreferences,
  saveMobilePreferences,
  type MobilePreferences,
} from '../services/secureStorage';
import { MobileSSEClient, type SSEConnectionStatus } from '../services/sseClient';
import { mobileSoundManager } from '../services/soundManager';
import { triggerLocalPushAlert } from '../services/pushNotifications';
import { useAuth } from './AuthContext';

export interface UndoAction {
  cardId: string;
  row: number;
  col: number;
  prevMarked: boolean;
  newMarked: boolean;
}

export interface ClaimFeedback {
  type: 'success' | 'error' | 'info';
  title: string;
  message: string;
  winningCoordinates?: [number, number][];
}

interface GameContextType {
  game: GameSession | null;
  cards: BingoCard[];
  loading: boolean;
  sseStatus: SSEConnectionStatus;
  countdownSeconds: number;
  claimWindowSeconds: number;
  completionSeconds: number;
  preferences: MobilePreferences;
  wallet: PlayerWallet | null;
  notifications: FinancialNotification[];
  unreadNotificationsCount: number;
  latestToast: FinancialNotification | null;
  celebrationWinner: Winner | null;
  claimFeedback: ClaimFeedback | null;
  canUndo: boolean;
  canRedo: boolean;
  dismissToast: () => void;
  dismissCelebration: () => void;
  dismissClaimFeedback: () => void;
  updatePreferences: (patch: Partial<MobilePreferences>) => void;
  refreshAll: () => Promise<void>;
  refreshWallet: () => Promise<void>;
  reconnectRealtime: () => void;
  generateCards: (quantity: number) => Promise<{ success: boolean; error?: string; count?: number }>;
  registerCard: (cardId: string) => Promise<{ success: boolean; error?: string }>;
  registerAllCards: () => Promise<{ success: boolean; registered: number; error?: string }>;
  deleteCard: (cardId: string) => Promise<{ success: boolean; error?: string }>;
  restoreSavedCard: (cardId: string) => Promise<{ success: boolean; error?: string }>;
  toggleMarkCell: (cardId: string, row: number, col: number) => Promise<void>;
  clearAllMarks: () => Promise<void>;
  undoLastMark: () => Promise<void>;
  redoLastMark: () => Promise<void>;
  submitBingoClaim: (cardId: string) => Promise<{ success: boolean; error?: string }>;
  markNotificationRead: (notificationId: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
}

const GameContext = createContext<GameContextType | undefined>(undefined);

export const GameProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, refreshUser, updateBalanceLocally, serverUrl } = useAuth();
  const [game, setGame] = useState<GameSession | null>(null);
  const [cards, setCards] = useState<BingoCard[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [sseStatus, setSseStatus] = useState<SSEConnectionStatus>('connecting');
  const [preferences, setPreferences] = useState<MobilePreferences>(DEFAULT_MOBILE_PREFERENCES);
  const [wallet, setWallet] = useState<PlayerWallet | null>(null);
  const [notifications, setNotifications] = useState<FinancialNotification[]>([]);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState<number>(0);
  const [latestToast, setLatestToast] = useState<FinancialNotification | null>(null);
  const [celebrationWinner, setCelebrationWinner] = useState<Winner | null>(null);
  const [claimFeedback, setClaimFeedback] = useState<ClaimFeedback | null>(null);

  const [countdownSeconds, setCountdownSeconds] = useState<number>(0);
  const [claimWindowSeconds, setClaimWindowSeconds] = useState<number>(0);
  const [completionSeconds, setCompletionSeconds] = useState<number>(0);

  const [undoStack, setUndoStack] = useState<UndoAction[]>([]);
  const [redoStack, setRedoStack] = useState<UndoAction[]>([]);

  const sseClientRef = useRef<MobileSSEClient | null>(null);
  const prevBallCountRef = useRef<number>(0);
  const prevStatusRef = useRef<string>('');
  const prevClaimWindowRef = useRef<boolean>(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cardsRef = useRef<BingoCard[]>([]);
  const prefsRef = useRef<MobilePreferences>(preferences);
  const userRef = useRef(user);

  cardsRef.current = cards;
  prefsRef.current = preferences;
  userRef.current = user;

  useEffect(() => {
    void loadMobilePreferences().then((saved) => {
      setPreferences(saved);
      mobileSoundManager.setPreferences(
        saved.soundEnabled,
        saved.voiceCallerEnabled,
        saved.vibrationEnabled
      );
    });
  }, []);

  const updatePreferences = useCallback((patch: Partial<MobilePreferences>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...patch };
      mobileSoundManager.setPreferences(
        next.soundEnabled,
        next.voiceCallerEnabled,
        next.vibrationEnabled
      );
      void saveMobilePreferences(next);
      return next;
    });
  }, []);

  const applyGameUpdate = useCallback((updatedGame: GameSession) => {
    if (!updatedGame) return;
    setGame(updatedGame);

    const newCount = updatedGame.calledNumbers?.length || 0;
    if (newCount > prevBallCountRef.current && prevBallCountRef.current > 0) {
      const latest: BingoBall | undefined = updatedGame.calledNumbers[newCount - 1];
      if (latest) {
        mobileSoundManager.triggerTapHaptic();
        mobileSoundManager.speakBall(latest.letter, latest.number);
      }
    }
    prevBallCountRef.current = newCount;

    if (
      (updatedGame.status === 'starting_countdown' ||
        updatedGame.status === 'pre_game_countdown') &&
      prevStatusRef.current !== 'starting_countdown' &&
      prevStatusRef.current !== 'pre_game_countdown'
    ) {
      mobileSoundManager.triggerWarningHaptic();
      mobileSoundManager.speakAnnouncement('Game is starting soon');
    }

    if (updatedGame.claimWindowActive && !prevClaimWindowRef.current) {
      mobileSoundManager.triggerSuccessHaptic();
      if (prefsRef.current.notificationsEnabled) {
        void triggerLocalPushAlert(
          'Bingo Claim Window Open!',
          'A Bingo claim was submitted. Claim window closes in 15 seconds.',
          { type: 'CLAIM_WINDOW_STARTED', gameId: updatedGame.id }
        );
      }
    }

    prevStatusRef.current = updatedGame.status;
    prevClaimWindowRef.current = Boolean(updatedGame.claimWindowActive);
  }, []);

  const refreshNotifications = useCallback(async () => {
    if (!userRef.current?.id || !getApiAuthToken()) {
      setNotifications([]);
      setUnreadNotificationsCount(0);
      return;
    }
    try {
      const res = await authFetch('/api/notifications?limit=100');
      if (!res.ok) return;
      const data = await parseApiJson<NotificationListResponse>(res);
      if (data) {
        setNotifications(Array.isArray(data.notifications) ? data.notifications : []);
        setUnreadNotificationsCount(Number(data.unreadCount ?? 0));
      }
    } catch {
      // Ignore transient failure
    }
  }, []);

  const refreshWallet = useCallback(async () => {
    if (!userRef.current?.id || !getApiAuthToken()) {
      setWallet(null);
      return;
    }
    try {
      const res = await authFetch('/api/wallet');
      if (!res.ok) return;
      const data = await parseApiJson<{ wallet?: PlayerWallet }>(res);
      if (data?.wallet) {
        setWallet(data.wallet);
      }
    } catch {
      // Ignore transient failure
    }
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const gameRes = await fetchWithRetry('/api/game/current');
      if (gameRes.ok) {
        const gameData = await parseApiJson<GameSession>(gameRes);
        if (gameData) applyGameUpdate(gameData);
      }

      if (userRef.current?.id && getApiAuthToken()) {
        const [cardsRes] = await Promise.all([
          authFetch('/api/game/cards'),
          refreshUser(),
          refreshNotifications(),
          refreshWallet(),
        ]);
        if (cardsRes.ok) {
          const cardsData = await parseApiJson<BingoCard[]>(cardsRes);
          if (Array.isArray(cardsData)) {
            setCards((prevCards) => {
              if (!prevCards.length) return cardsData;
              const prevMap = new Map(prevCards.map((c) => [c.id, c]));
              return cardsData.map((nc) => {
                const prev = prevMap.get(nc.id);
                if (!prev) return nc;
                const mergedMarked = nc.marked.map((row, r) =>
                  row.map((cell, c) => prev.marked?.[r]?.[c] ?? cell)
                );
                return { ...nc, marked: mergedMarked };
              });
            });
          }
        }
      } else {
        setCards([]);
        setWallet(null);
      }
    } catch {
      // Transient fetch errors will retry via SSE or user pull-to-refresh
    } finally {
      setLoading(false);
    }
  }, [applyGameUpdate, refreshNotifications, refreshUser, refreshWallet]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll, user?.id, serverUrl]);

  // Countdown tick timer matching server deadlines
  useEffect(() => {
    const tick = () => {
      const now = Date.now();
      setCountdownSeconds(
        game?.countdownDeadline ? Math.max(0, Math.ceil((game.countdownDeadline - now) / 1000)) : 0
      );
      setClaimWindowSeconds(
        game?.claimWindowDeadline && game.claimWindowActive
          ? Math.max(0, Math.ceil((game.claimWindowDeadline - now) / 1000))
          : 0
      );
      setCompletionSeconds(
        game?.completionDeadline ? Math.max(0, Math.ceil((game.completionDeadline - now) / 1000)) : 0
      );
    };
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [
    game?.countdownDeadline,
    game?.claimWindowDeadline,
    game?.claimWindowActive,
    game?.completionDeadline,
  ]);

  // Auto-Complete sync against server when called numbers update
  useEffect(() => {
    if (!preferences.autoCompleteEnabled || !game || !user?.id || !getApiAuthToken()) return;
    if (game.status !== 'running' && game.status !== 'in_progress') return;
    const calledSet = new Set(game.calledNumbers.map((b) => b.number));
    if (calledSet.size === 0) return;

    const batchUpdates: Array<{ cardId: string; row: number; col: number; marked: boolean }> = [];
    let changed = false;

    const updatedCards = cardsRef.current.map((card) => {
      if (!card.isRegistered || card.isBlocked) return card;
      let cardChanged = false;
      const nextMarked = card.marked.map((row, r) =>
        row.map((cell, c) => {
          if (r === 2 && c === 2) return true;
          const val = card.matrix[r][c];
          if (!cell && typeof val === 'number' && calledSet.has(val)) {
            cardChanged = true;
            changed = true;
            batchUpdates.push({ cardId: card.id, row: r, col: c, marked: true });
            return true;
          }
          return cell;
        })
      );
      return cardChanged ? { ...card, marked: nextMarked } : card;
    });

    if (changed) {
      setCards(updatedCards);
      void authFetch('/api/game/cards/mark-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updates: batchUpdates }),
      }).catch(() => {});
    }
  }, [game?.calledNumbers, game?.status, preferences.autoCompleteEnabled, user?.id]);

  // Live SSE Client Lifecycle & AppState Foreground Recovery
  useEffect(() => {
    const client = new MobileSSEClient({
      onStatusChange: (status) => setSseStatus(status),
      onEvent: (eventType, payload: any) => {
        if (eventType === 'INIT' || eventType === 'GAME_UPDATED') {
          if (payload) applyGameUpdate(payload as GameSession);
          return;
        }
        if (eventType === 'NUMBER_CALLED') {
          if (payload?.game) {
            applyGameUpdate(payload.game);
          } else if (payload?.ball) {
            const ball: BingoBall = payload.ball;
            let added = false;
            setGame((prev) => {
              if (!prev) return prev;
              if (prev.calledNumbers.some((b) => b.number === ball.number)) return prev;
              added = true;
              const nextCalled = [...prev.calledNumbers, ball];
              prevBallCountRef.current = nextCalled.length;
              return {
                ...prev,
                status: payload.status || prev.status,
                calledNumbers: nextCalled,
                currentNumber: ball,
              };
            });
            if (added) {
              mobileSoundManager.triggerTapHaptic();
              mobileSoundManager.speakBall(ball.letter, ball.number);
            }
          }
          return;
        }
        if (
          eventType === 'PRE_GAME_COUNTDOWN' ||
          eventType === 'GAME_STARTED' ||
          eventType === 'CLAIM_WINDOW_STARTED' ||
          eventType === 'WINNER_VERIFIED_IN_WINDOW' ||
          eventType === 'GAME_COMPLETED'
        ) {
          if (payload?.game) applyGameUpdate(payload.game);
          return;
        }
        if (eventType === 'GAME_STOPPED' || eventType === 'GAME_RESUMED') {
          if (payload) applyGameUpdate(payload as GameSession);
          return;
        }
        if (eventType === 'GAME_RESET' || eventType === 'GAME_TRANSITION_NEXT') {
          if (payload) applyGameUpdate(payload as GameSession);
          setUndoStack([]);
          setRedoStack([]);
          void refreshAll();
          return;
        }
        if (eventType === 'BINGO_SERVICE_STOPPED') {
          setGame((prev) => (prev ? { ...prev, isServiceSuspended: true } : prev));
          return;
        }
        if (eventType === 'BINGO_SERVICE_STARTED') {
          setGame((prev) => (prev ? { ...prev, isServiceSuspended: false } : prev));
          void refreshAll();
          return;
        }
        if (eventType === 'CARD_REGISTERED' && payload?.cardId) {
          setCards((prev) =>
            prev.map((c) => (c.id === payload.cardId ? { ...c, isRegistered: true } : c))
          );
          return;
        }
        if (eventType === 'CARD_DELETED' && payload?.cardId) {
          setCards((prev) => prev.filter((c) => c.id !== payload.cardId));
          return;
        }
        if (eventType === 'CARD_BLOCKED') {
          const targetCardId = payload?.cardId || payload?.blockedCard?.cardId;
          const blockReason = payload?.reason || payload?.blockedCard?.reason || 'Card is blocked.';
          if (targetCardId) {
            setCards((prev) =>
              prev.map((c) =>
                c.id === targetCardId ? { ...c, isBlocked: true, blockReason } : c
              )
            );
          }
          if (payload?.game) applyGameUpdate(payload.game);
          return;
        }
        if (eventType === 'WINNER_CONFIRMED' && payload) {
          const winner = payload as Winner;
          mobileSoundManager.triggerSuccessHaptic();
          if (userRef.current && winner.userId === userRef.current.id) {
            setCelebrationWinner(winner);
            if (prefsRef.current.notificationsEnabled) {
              void triggerLocalPushAlert(
                'Bingo Winner Confirmed!',
                `Card #${winner.cardId} won +${winner.prizeAmount.toFixed(2)} ETB!`,
                { type: 'WINNER_CONFIRMED', winnerId: winner.id }
              );
            }
          }
          void refreshUser();
          void refreshWallet();
          return;
        }
        if (eventType === 'WALLET_UPDATED' && payload) {
          if (payload.wallet) {
            setWallet(payload.wallet as PlayerWallet);
          }
          if (typeof payload.availableBalance === 'number') {
            updateBalanceLocally(payload.availableBalance);
          } else {
            void refreshUser();
            void refreshWallet();
          }
          return;
        }
        if (eventType === 'FINANCIAL_NOTIFICATION' && payload?.id) {
          const ntf = payload as FinancialNotification;
          setNotifications((prev) => {
            if (prev.some((existing) => existing.id === ntf.id)) return prev;
            setUnreadNotificationsCount((c) => c + (ntf.isRead ? 0 : 1));
            return [ntf, ...prev].slice(0, 100);
          });
          if (prefsRef.current.notificationsEnabled) {
            setLatestToast(ntf);
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
            toastTimerRef.current = setTimeout(() => setLatestToast(null), 6500);
            void triggerLocalPushAlert(ntf.title, ntf.message, {
              type: 'FINANCIAL_NOTIFICATION',
              notificationId: ntf.id,
            });
          }
          void refreshUser();
          void refreshWallet();
        }
      },
    });

    sseClientRef.current = client;
    client.start();

    const appSub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        client.reconnectNow();
        void refreshAll();
      }
    });

    return () => {
      appSub.remove();
      client.stop();
      sseClientRef.current = null;
    };
  }, [applyGameUpdate, refreshAll, refreshUser, refreshWallet, updateBalanceLocally, user?.id, serverUrl]);

  // Fallback notification poll when SSE isn't connected
  useEffect(() => {
    if (!user?.id) return;
    const timer = setInterval(() => {
      if (sseStatus !== 'connected') {
        void refreshNotifications();
      }
    }, 20000);
    return () => clearInterval(timer);
  }, [user?.id, sseStatus, refreshNotifications]);

  const generateCards = useCallback(
    async (quantity: number) => {
      if (!user?.id) return { success: false, error: 'Please sign in first.' };
      try {
        const res = await authFetch('/api/game/cards/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ count: quantity }),
        });
        const data = await parseApiJson<{ cards?: BingoCard[]; error?: string }>(res);
        if (!res.ok || !Array.isArray(data?.cards)) {
          return {
            success: false,
            error: data?.error || (await parseApiError(res, 'Failed to generate cards.')),
          };
        }
        setCards((prev) => [...prev, ...data.cards!]);
        mobileSoundManager.triggerSuccessHaptic();
        return { success: true, count: data.cards.length };
      } catch {
        return { success: false, error: 'Network error generating cards.' };
      }
    },
    [user?.id]
  );

  const registerCard = useCallback(
    async (cardId: string) => {
      if (!user?.id) return { success: false, error: 'Please sign in first.' };
      try {
        const res = await authFetch('/api/game/cards/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cardId }),
        });
        const data = await parseApiJson<{
          card?: BingoCard;
          error?: string;
          registeredPlayersCount?: number;
          balance?: number;
          wallet?: PlayerWallet;
        }>(res);
        if (data?.wallet) {
          setWallet(data.wallet);
          updateBalanceLocally(data.wallet.availableBalance);
        } else if (typeof data?.balance === 'number' && Number.isFinite(data.balance)) {
          updateBalanceLocally(data.balance);
        }
        if (!res.ok) {
          return { success: false, error: data?.error || 'Registration failed.' };
        }
        setCards((prev) =>
          prev.map((c) => (c.id === cardId ? data?.card || { ...c, isRegistered: true } : c))
        );
        if (typeof data?.registeredPlayersCount === 'number') {
          setGame((prev) =>
            prev ? { ...prev, registeredPlayersCount: data.registeredPlayersCount! } : prev
          );
        }
        mobileSoundManager.triggerSuccessHaptic();
        return { success: true };
      } catch {
        return { success: false, error: 'Network error registering card.' };
      }
    },
    [updateBalanceLocally, user?.id]
  );

  const registerAllCards = useCallback(async () => {
    const unregistered = cardsRef.current.filter((c) => !c.isRegistered && !c.isBlocked);
    if (unregistered.length === 0) {
      return { success: false, registered: 0, error: 'No unregistered cards available.' };
    }
    let registered = 0;
    let lastError: string | undefined;
    for (const c of unregistered) {
      const r = await registerCard(c.id);
      if (r.success) {
        registered += 1;
      } else {
        lastError = r.error;
        break;
      }
    }
    return { success: registered > 0, registered, error: lastError };
  }, [registerCard]);

  const deleteCard = useCallback(async (cardId: string) => {
    try {
      const res = await authFetch(`/api/game/cards/${encodeURIComponent(cardId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        return { success: false, error: await parseApiError(res, 'Unable to delete card.') };
      }
      setCards((prev) => prev.filter((c) => c.id !== cardId));
      return { success: true };
    } catch {
      return { success: false, error: 'Network error deleting card.' };
    }
  }, []);

  const restoreSavedCard = useCallback(async (cardId: string) => {
    try {
      const res = await authFetch('/api/game/cards/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardId }),
      });
      const data = await parseApiJson<{ card?: BingoCard; error?: string }>(res);
      if (!res.ok || !data?.card) {
        return { success: false, error: data?.error || 'Unable to restore card.' };
      }
      setCards((prev) =>
        prev.some((c) => c.id === data.card!.id) ? prev : [...prev, data.card!]
      );
      return { success: true };
    } catch {
      return { success: false, error: 'Network error restoring card.' };
    }
  }, []);

  const persistMarkCell = useCallback(
    async (cardId: string, row: number, col: number, marked: boolean) => {
      try {
        const res = await authFetch('/api/game/cards/mark', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            cardId,
            row,
            col,
            marked,
            autoComplete: prefsRef.current.autoCompleteEnabled,
          }),
        });
        if (res.ok) {
          const data = await parseApiJson<{ card?: BingoCard; syncedCards?: BingoCard[] }>(res);
          if (data?.syncedCards?.length) {
            const syncMap = new Map(data.syncedCards.map((sc) => [sc.id, sc]));
            setCards((prev) => prev.map((c) => syncMap.get(c.id) || c));
          }
        }
      } catch {
        // Optimistic mark remains; claim reconciles clientMarked authoritatively
      }
    },
    []
  );

  const toggleMarkCell = useCallback(
    async (cardId: string, row: number, col: number) => {
      if (row === 2 && col === 2) return;
      const target = cardsRef.current.find((c) => c.id === cardId);
      if (!target || target.isBlocked) return;

      const prevMarked = Boolean(target.marked?.[row]?.[col]);
      const newMarked = !prevMarked;
      const cellNumber = target.matrix?.[row]?.[col];

      mobileSoundManager.triggerTapHaptic();
      setUndoStack((prev) => [...prev.slice(-29), { cardId, row, col, prevMarked, newMarked }]);
      setRedoStack([]);

      setCards((prev) =>
        prev.map((c) => {
          if (c.id === cardId) {
            const nextMarked = c.marked.map((rArr, rIdx) =>
              rIdx === row ? rArr.map((val, cIdx) => (cIdx === col ? newMarked : val)) : rArr
            );
            return { ...c, marked: nextMarked };
          }
          if (
            prefsRef.current.autoCompleteEnabled &&
            typeof cellNumber === 'number' &&
            c.isRegistered &&
            !c.isBlocked
          ) {
            const nextMarked = c.marked.map((rArr, rIdx) =>
              rArr.map((val, cIdx) => (c.matrix[rIdx][cIdx] === cellNumber ? newMarked : val))
            );
            return { ...c, marked: nextMarked };
          }
          return c;
        })
      );

      await persistMarkCell(cardId, row, col, newMarked);
    },
    [persistMarkCell]
  );

  const undoLastMark = useCallback(async () => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, last]);
    setCards((prev) =>
      prev.map((c) =>
        c.id === last.cardId
          ? {
              ...c,
              marked: c.marked.map((rArr, rIdx) =>
                rIdx === last.row
                  ? rArr.map((val, cIdx) => (cIdx === last.col ? last.prevMarked : val))
                  : rArr
              ),
            }
          : c
      )
    );
    await persistMarkCell(last.cardId, last.row, last.col, last.prevMarked);
  }, [undoStack, persistMarkCell]);

  const redoLastMark = useCallback(async () => {
    const next = redoStack[redoStack.length - 1];
    if (!next) return;
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, next]);
    setCards((prev) =>
      prev.map((c) =>
        c.id === next.cardId
          ? {
              ...c,
              marked: c.marked.map((rArr, rIdx) =>
                rIdx === next.row
                  ? rArr.map((val, cIdx) => (cIdx === next.col ? next.newMarked : val))
                  : rArr
              ),
            }
          : c
      )
    );
    await persistMarkCell(next.cardId, next.row, next.col, next.newMarked);
  }, [redoStack, persistMarkCell]);

  const clearAllMarks = useCallback(async () => {
    setCards((prev) =>
      prev.map((c) => ({
        ...c,
        marked: c.marked.map((row, r) => row.map((_, col) => r === 2 && col === 2)),
      }))
    );
    setUndoStack([]);
    setRedoStack([]);
    try {
      await authFetch('/api/game/cards/clear-marks', { method: 'POST' });
    } catch {
      // Ignore transient error
    }
  }, []);

  const submitBingoClaim = useCallback(
    async (cardId: string) => {
      const target = cardsRef.current.find((c) => c.id === cardId);
      if (!target) return { success: false, error: 'Card not found.' };

      try {
        const res = await authFetch('/api/game/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            cardId,
            autoComplete: prefsRef.current.autoCompleteEnabled,
            clientMarked: target.marked,
          }),
        });
        const data = await parseApiJson<{
          success?: boolean;
          message?: string;
          reason?: string;
          error?: string;
          isBlocked?: boolean;
          autoVerification?: { winningCoordinates?: [number, number][] };
        }>(res);

        if (!res.ok || !data?.success) {
          const reason = data?.reason || data?.error || 'Claim rejected.';
          if (data?.isBlocked) {
            setCards((prev) =>
              prev.map((c) => (c.id === cardId ? { ...c, isBlocked: true, blockReason: reason } : c))
            );
          }
          mobileSoundManager.triggerWarningHaptic();
          setClaimFeedback({
            type: 'error',
            title: data?.isBlocked ? 'Card Blocked — False Bingo' : 'Bingo Claim Rejected',
            message: reason,
          });
          return { success: false, error: reason };
        }

        mobileSoundManager.triggerSuccessHaptic();
        setClaimFeedback({
          type: 'success',
          title: 'Bingo Claim Submitted!',
          message:
            data.message ||
            'System verification passed! Waiting for tournament host confirmation.',
          winningCoordinates: data.autoVerification?.winningCoordinates,
        });
        return { success: true };
      } catch {
        const err = 'Network error while submitting Bingo claim. Please retry.';
        setClaimFeedback({ type: 'error', title: 'Claim Error', message: err });
        return { success: false, error: err };
      }
    },
    []
  );

  const markNotificationRead = useCallback(async (notificationId: string) => {
    try {
      const res = await authFetch(
        `/api/notifications/${encodeURIComponent(notificationId)}/read`,
        { method: 'POST' }
      );
      if (res.ok) {
        const data = await parseApiJson<{ unreadCount?: number }>(res);
        setNotifications((prev) =>
          prev.map((n) =>
            n.id === notificationId ? { ...n, isRead: true, readAt: n.readAt ?? Date.now() } : n
          )
        );
        if (typeof data?.unreadCount === 'number') {
          setUnreadNotificationsCount(data.unreadCount);
        } else {
          setUnreadNotificationsCount((c) => Math.max(0, c - 1));
        }
      }
    } catch {
      // Ignore
    }
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    try {
      const res = await authFetch('/api/notifications/read-all', { method: 'POST' });
      if (res.ok) {
        const now = Date.now();
        setNotifications((prev) =>
          prev.map((n) => ({ ...n, isRead: true, readAt: n.readAt ?? now }))
        );
        setUnreadNotificationsCount(0);
      }
    } catch {
      // Ignore
    }
  }, []);

  return (
    <GameContext.Provider
      value={{
        game,
        cards,
        loading,
        sseStatus,
        countdownSeconds,
        claimWindowSeconds,
        completionSeconds,
        preferences,
        wallet,
        notifications,
        unreadNotificationsCount,
        latestToast,
        celebrationWinner,
        claimFeedback,
        canUndo: undoStack.length > 0,
        canRedo: redoStack.length > 0,
        dismissToast: () => setLatestToast(null),
        dismissCelebration: () => setCelebrationWinner(null),
        dismissClaimFeedback: () => setClaimFeedback(null),
        updatePreferences,
        refreshAll,
        refreshWallet,
        reconnectRealtime: () => sseClientRef.current?.reconnectNow(),
        generateCards,
        registerCard,
        registerAllCards,
        deleteCard,
        restoreSavedCard,
        toggleMarkCell,
        clearAllMarks,
        undoLastMark,
        redoLastMark,
        submitBingoClaim,
        markNotificationRead,
        markAllNotificationsRead,
        refreshNotifications,
      }}
    >
      {children}
    </GameContext.Provider>
  );
};

export const useGame = (): GameContextType => {
  const ctx = useContext(GameContext);
  if (!ctx) throw new Error('useGame must be used within a GameProvider');
  return ctx;
};
