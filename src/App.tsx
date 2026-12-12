import React, { Suspense, lazy, useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  GameSession,
  BingoCard,
  User,
  UserPreferences,
  LocalUndoAction,
  Winner,
} from './types/bingo';
import { soundManager } from './utils/audio';
import { Header } from './components/Header';
import { CollapsibleGameInfo } from './components/CollapsibleGameInfo';
import { CalledNumbersHistory } from './components/CalledNumbersHistory';
import { LiveAnnouncements } from './components/LiveAnnouncements';
import { BingoCardView } from './components/BingoCardView';
import { SplashScreen } from './components/SplashScreen';
import { useLanguage } from './context/LanguageContext';
import type { FinancialNotification, NotificationListResponse } from './types/wallet';
import { Bell } from 'lucide-react';
import {
  authFetch,
  clearAuthSession,
  fetchWithRetry,
  hasActiveSession,
  isTransientNetworkError,
  setAuthToken,
  setCookieSessionActive,
  setUnauthorizedHandler,
} from './utils/apiClient';

const CardGenerationModal = lazy(() => import('./components/CardGenerationModal').then((m) => ({ default: m.CardGenerationModal })));
const DeleteCardModal = lazy(() => import('./components/DeleteCardModal').then((m) => ({ default: m.DeleteCardModal })));
const CardInspectModal = lazy(() => import('./components/CardInspectModal').then((m) => ({ default: m.CardInspectModal })));
const WinnerCardModal = lazy(() => import('./components/WinnerCardModal').then((m) => ({ default: m.WinnerCardModal })));
const SettingsModal = lazy(() => import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal })));
const NavigationDrawer = lazy(() => import('./components/NavigationDrawer').then((m) => ({ default: m.NavigationDrawer })));
const GameRulesModal = lazy(() => import('./components/GameRulesModal').then((m) => ({ default: m.GameRulesModal })));
const GameHistoryModal = lazy(() => import('./components/GameHistoryModal').then((m) => ({ default: m.GameHistoryModal })));
const SavedCardsModal = lazy(() => import('./components/SavedCardsModal').then((m) => ({ default: m.SavedCardsModal })));
const ProfileModal = lazy(() => import('./components/ProfileModal').then((m) => ({ default: m.ProfileModal })));
const AuthModal = lazy(() => import('./components/AuthModal').then((m) => ({ default: m.AuthModal })));
const ClaimCelebrationModal = lazy(() => import('./components/ClaimCelebrationModal').then((m) => ({ default: m.ClaimCelebrationModal })));
const NumberDetailModal = lazy(() => import('./components/NumberDetailModal').then((m) => ({ default: m.NumberDetailModal })));
const WalletsModal = lazy(() => import('./components/WalletsModal').then((m) => ({ default: m.WalletsModal })));
const NotificationCenterModal = lazy(() => import('./components/NotificationCenterModal').then((m) => ({ default: m.NotificationCenterModal })));
const AdminDashboard = lazy(() => import('./components/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));

export default function App() {
  const { t, language } = useLanguage();
  const [loading, setLoading] = useState<boolean>(true);
  const [sessionRestored, setSessionRestored] = useState<boolean>(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [game, setGame] = useState<GameSession | null>(null);
  const [cards, setCards] = useState<BingoCard[]>([]);
  const [activeNavTab, setActiveNavTab] = useState<string>('game');
  const [showAdminPanel, setShowAdminPanel] = useState<boolean>(false);

  // Timers
  const [countdownSeconds, setCountdownSeconds] = useState<number>(0);
  const [claimWindowSeconds, setClaimWindowSeconds] = useState<number>(0);
  const [completionSeconds, setCompletionSeconds] = useState<number>(0);
  const [claimFeedback, setClaimFeedback] = useState<{ message: string; type: 'info' | 'success' | 'warning' } | null>(null);

  // Card operation states
  const [registeringCardId, setRegisteringCardId] = useState<string | null>(null);
  const [claimingCardId, setClaimingCardId] = useState<string | null>(null);
  const [registrationConflictError, setRegistrationConflictError] = useState<string | null>(null);

  // Undo / Redo stacks
  const [undoStack, setUndoStack] = useState<LocalUndoAction[]>([]);
  const [redoStack, setRedoStack] = useState<LocalUndoAction[]>([]);

  // Preferences
  const [userPreferences, setUserPreferences] = useState<UserPreferences>({
    soundEnabled: true,
    voiceCallerEnabled: true,
    vibrationEnabled: true,
    theme: 'light',
    customAppName: 'MY Bingo',
    autoComplete: true, // Cross-card marking synchronization
    gridColumns: 2,
    sortBy: 'id',
    notificationsEnabled: true,
  });

  // Modal Dialogs
  const [isGenerateOpen, setIsGenerateOpen] = useState<boolean>(false);
  const [cardToDelete, setCardToDelete] = useState<BingoCard | null>(null);
  const [isDeletingCard, setIsDeletingCard] = useState<boolean>(false);
  const [inspectingCard, setInspectingCard] = useState<BingoCard | null>(null);
  const [selectedWinner, setSelectedWinner] = useState<Winner | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isMenuOpen, setIsMenuOpen] = useState<boolean>(false);
  const [isRulesOpen, setIsRulesOpen] = useState<boolean>(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState<boolean>(false);
  const [isSavedCardsOpen, setIsSavedCardsOpen] = useState<boolean>(false);
  const [isProfileOpen, setIsProfileOpen] = useState<boolean>(false);
  const [isWalletsOpen, setIsWalletsOpen] = useState<boolean>(false);
  const [walletInitialTab, setWalletInitialTab] = useState<'deposit' | 'withdraw' | 'history'>('deposit');
  const [isNotificationsOpen, setIsNotificationsOpen] = useState<boolean>(false);
  const [notifications, setNotifications] = useState<FinancialNotification[]>([]);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState<number>(0);
  const [notificationsLoading, setNotificationsLoading] = useState<boolean>(false);
  const [notificationsError, setNotificationsError] = useState<string | null>(null);
  const [latestNotificationToast, setLatestNotificationToast] = useState<FinancialNotification | null>(null);
  const [isAuthOpen, setIsAuthOpen] = useState<boolean>(false);
  const [celebrationWinner, setCelebrationWinner] = useState<Winner | null>(null);
  const [selectedBallNumber, setSelectedBallNumber] = useState<number | null>(null);

  const prevBallCountRef = useRef<number>(0);
  const prevStatusRef = useRef<string>('');
  const prevClaimWindowRef = useRef<boolean>(false);
  const sseConnectedRef = useRef<boolean>(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resetClientSessionState = (noticeMessage: string | null = null) => {
    clearAuthSession();
    setCurrentUser(null);
    setCards([]);
    setNotifications([]);
    setUnreadNotificationsCount(0);
    setLatestNotificationToast(null);
    setShowAdminPanel(false);
    setIsMenuOpen(false);
    setIsSettingsOpen(false);
    setIsProfileOpen(false);
    setIsWalletsOpen(false);
    setIsNotificationsOpen(false);
    setIsSavedCardsOpen(false);
    setIsHistoryOpen(false);
    setActiveNavTab('game');
    setAuthNotice(noticeMessage);
    setIsAuthOpen(true);
  };

  useEffect(() => {
    setUnauthorizedHandler(() => {
      resetClientSessionState('Your session expired or was revoked. Please sign in again.');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  // Restore session from HttpOnly cookie across browser page refreshes
  useEffect(() => {
    let cancelled = false;
    const restoreSession = async () => {
      try {
        const res = await fetchWithRetry('/api/auth/me', {
          credentials: 'include',
          headers: { 'X-Requested-With': 'XMLHttpRequest' },
        });
        if (cancelled) return;
        if (res.ok) {
          const user: User = await res.json();
          setCookieSessionActive(true);
          setAuthNotice(null);
          setCurrentUser(user);
          setIsAuthOpen(false);
          if (user.role === 'admin' || user.role === 'host') {
            setShowAdminPanel(true);
          } else {
            setShowAdminPanel(false);
          }
        } else {
          clearAuthSession();
          setCurrentUser(null);
          setIsAuthOpen(true);
        }
      } catch {
        if (!cancelled) {
          clearAuthSession();
          setCurrentUser(null);
          setIsAuthOpen(true);
        }
      } finally {
        if (!cancelled) {
          setSessionRestored(true);
        }
      }
    };
    void restoreSession();
    return () => {
      cancelled = true;
    };
  }, []);

  // Centralized sign out handler (revokes server session token and clears HttpOnly cookie before clearing memory)
  const handleLogout = () => {
    if (hasActiveSession()) {
      void authFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    }
    resetClientSessionState(null);
  };

  // Centralized sign in / switch account handler
  const handleLoginSuccess = (user: User, token: string) => {
    setAuthToken(token);
    setCookieSessionActive(true);
    setAuthNotice(null);
    setCurrentUser(user);
    setIsAuthOpen(false);
    if (user.role === 'admin' || user.role === 'host') {
      setShowAdminPanel(true);
    } else {
      setShowAdminPanel(false);
    }
  };

  // Lightweight balance refresh on financial notifications without re-fetching cards
  const refreshUserBalance = useCallback(async () => {
    if (!currentUser?.id || !hasActiveSession()) return;
    try {
      const res = await authFetch('/api/auth/me');
      if (res.ok) {
        const freshUser: User = await res.json();
        setCurrentUser((prev) => {
          if (!prev || prev.id !== freshUser.id) return prev;
          return freshUser;
        });
      }
    } catch {
      // Ignore transient refresh failure
    }
  }, [currentUser?.id]);

  // Fetch initial game state and cards
  const fetchGameAndCards = useCallback(async () => {
    try {
      const gameRes = await fetchWithRetry('/api/game/current');
      if (gameRes.ok) {
        const gameData: GameSession = await gameRes.json();
        setGame(gameData);

        // Sound trigger for newly called balls
        const newBallCount = gameData.calledNumbers?.length || 0;
        if (newBallCount > prevBallCountRef.current && prevBallCountRef.current > 0) {
          const latest = gameData.calledNumbers[newBallCount - 1];
          if (latest) {
            soundManager.playBallPop();
            soundManager.speakCall(latest.letter, latest.number);
          }
        }
        prevBallCountRef.current = newBallCount;

        // Audio alerts for game starting and claim window
        if (
          (gameData.status === 'starting_countdown' || gameData.status === 'pre_game_countdown') &&
          prevStatusRef.current !== 'starting_countdown' &&
          prevStatusRef.current !== 'pre_game_countdown'
        ) {
          soundManager.playGameStartingAlert();
        }
        if (gameData.claimWindowActive && !prevClaimWindowRef.current) {
          soundManager.playBingoClaimedAlert();
        }
        prevStatusRef.current = gameData.status;
        prevClaimWindowRef.current = Boolean(gameData.claimWindowActive);
      }

      if (currentUser?.id && hasActiveSession()) {
        const [cardsResult, meResult] = await Promise.allSettled([
          authFetch('/api/game/cards'),
          authFetch('/api/auth/me'),
        ]);

        if (meResult.status === 'fulfilled' && meResult.value.ok) {
          const freshUser: User = await meResult.value.json();
          setCurrentUser((prev) => {
            if (!prev || prev.id !== freshUser.id) return prev;
            return freshUser;
          });
        }

        if (cardsResult.status === 'fulfilled' && cardsResult.value.ok) {
          const cardsData: BingoCard[] = await cardsResult.value.json();
          setCards((prevCards) => {
            if (!prevCards || prevCards.length === 0) return cardsData;
            const prevMap = new Map(prevCards.map((c) => [c.id, c]));
            return cardsData.map((newCard) => {
              const prev = prevMap.get(newCard.id);
              if (!prev) return newCard;
              // Preserve client-marked numbers so changing settings never unmarks cells
              const mergedMarked = newCard.marked.map((row, r) =>
                row.map((cell, c) => (prev.marked?.[r]?.[c] ?? cell))
              );
              return { ...newCard, marked: mergedMarked };
            });
          });
        }
      } else {
        setCards([]);
      }
    } catch (err) {
      if (!isTransientNetworkError(err)) {
        console.error('Error fetching game/cards:', err);
      }
    } finally {
      setLoading(false);
    }
  }, [currentUser?.id]);

  // Refetch after initial session restoration and whenever authenticated user ID changes
  useEffect(() => {
    if (!sessionRestored) return;
    void fetchGameAndCards();
  }, [fetchGameAndCards, sessionRestored]);

  // Fetch player notifications & fallback poll every 20s
  const fetchPlayerNotifications = async () => {
    if (!currentUser?.id || !hasActiveSession()) return;
    setNotificationsLoading(true);
    try {
      const res = await authFetch('/api/notifications?limit=100');
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Unable to load notifications.');
      }
      const data: NotificationListResponse = await res.json();
      setNotifications(Array.isArray(data.notifications) ? data.notifications : []);
      setUnreadNotificationsCount(Number(data.unreadCount ?? 0));
      setNotificationsError(null);
    } catch (err) {
      setNotificationsError(err instanceof Error ? err.message : 'Unable to load notifications.');
    } finally {
      setNotificationsLoading(false);
    }
  };

  const handleMarkNotificationRead = async (notificationId: string) => {
    if (!currentUser?.id || !hasActiveSession()) return;
    try {
      const res = await authFetch(`/api/notifications/${encodeURIComponent(notificationId)}/read`, {
        method: 'POST',
      });
      if (res.ok) {
        const data = await res.json();
        setNotifications((prev) =>
          prev.map((n) =>
            n.id === notificationId ? { ...n, isRead: true, readAt: data.notification?.readAt || Date.now() } : n
          )
        );
        if (typeof data.unreadCount === 'number') {
          setUnreadNotificationsCount(data.unreadCount);
        }
      }
    } catch {
      // Ignore transient network error
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    if (!currentUser?.id || !hasActiveSession()) return;
    try {
      const res = await authFetch('/api/notifications/read-all', {
        method: 'POST',
      });
      if (res.ok) {
        const now = Date.now();
        setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true, readAt: n.readAt ?? now })));
        setUnreadNotificationsCount(0);
      }
    } catch {
      // Ignore transient network error
    }
  };

  useEffect(() => {
    if (!currentUser?.id) {
      setNotifications([]);
      setUnreadNotificationsCount(0);
      return;
    }
    void fetchPlayerNotifications();
    const timer = setInterval(() => {
      // Skip aggressive polling when SSE pushes real-time FINANCIAL_NOTIFICATION events
      if (!sseConnectedRef.current) {
        void fetchPlayerNotifications();
      }
    }, 20000);
    return () => clearInterval(timer);
  }, [currentUser?.id]);

  // Synchronize audio preferences without refetching cards or wiping local marks
  useEffect(() => {
    soundManager.setPreferences(
      userPreferences.soundEnabled,
      userPreferences.voiceCallerEnabled,
      userPreferences.vibrationEnabled
    );
  }, [userPreferences.soundEnabled, userPreferences.voiceCallerEnabled, userPreferences.vibrationEnabled]);

  // Server-Sent Events (SSE) Listener for Real-Time Updates
  useEffect(() => {
    if (!sessionRestored) return;
    let sse: EventSource | null = null;
    let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    let reconnectDelayMs = 1500;

    const scheduleReconnect = () => {
      sseConnectedRef.current = false;
      if (sse) sse.close();
      if (!reconnectTimeout && !cancelled) {
        const wait = reconnectDelayMs + Math.floor(Math.random() * 500);
        reconnectDelayMs = Math.min(15000, reconnectDelayMs * 2);
        reconnectTimeout = setTimeout(() => {
          reconnectTimeout = null;
          void setupSSE();
        }, wait);
      }
    };

    const setupSSE = async () => {
      try {
        let url = '/api/game/events';
        if (currentUser?.id && hasActiveSession()) {
          const ticketRes = await authFetch('/api/auth/sse-ticket');
          if (cancelled) return;
          if (ticketRes.ok) {
            const ticketData = await ticketRes.json().catch(() => ({}));
            if (ticketData.ticket) {
              url = `/api/game/events?ticket=${encodeURIComponent(ticketData.ticket)}`;
            }
          }
        }
        if (cancelled) return;
        sse = new EventSource(url);

        sse.onopen = () => {
          sseConnectedRef.current = true;
          reconnectDelayMs = 1500;
        };

        const handleGameUpdate = (updatedGame: GameSession) => {
          if (!updatedGame) return;
          setGame(updatedGame);

          const newCount = updatedGame.calledNumbers?.length || 0;
          if (newCount > prevBallCountRef.current && prevBallCountRef.current > 0) {
            const latest = updatedGame.calledNumbers[newCount - 1];
            if (latest) {
              soundManager.playBallPop();
              soundManager.speakCall(latest.letter, latest.number);
            }
          }
          prevBallCountRef.current = newCount;

          // Audio alerts for game starting and claim window
          if (
            (updatedGame.status === 'starting_countdown' || updatedGame.status === 'pre_game_countdown') &&
            prevStatusRef.current !== 'starting_countdown' &&
            prevStatusRef.current !== 'pre_game_countdown'
          ) {
            soundManager.playGameStartingAlert();
          }
          if (updatedGame.claimWindowActive && !prevClaimWindowRef.current) {
            soundManager.playBingoClaimedAlert();
          }
          prevStatusRef.current = updatedGame.status;
          prevClaimWindowRef.current = Boolean(updatedGame.claimWindowActive);
        };

        sse.addEventListener('INIT', (e: MessageEvent) => {
          try {
            sseConnectedRef.current = true;
            const data: GameSession = JSON.parse(e.data);
            handleGameUpdate(data);
          } catch {}
        });

        sse.addEventListener('GAME_UPDATED', (e: MessageEvent) => {
          try {
            const data: GameSession = JSON.parse(e.data);
            handleGameUpdate(data);
          } catch (err) {
            console.error('SSE GAME_UPDATED parse error:', err);
          }
        });

        sse.addEventListener('NUMBER_CALLED', (e: MessageEvent) => {
          try {
            const data = JSON.parse(e.data);
            if (data.game) {
              handleGameUpdate(data.game);
            } else if (data.ball) {
              let newlyAdded = false;
              setGame((prev) => {
                if (!prev) return prev;
                const exists = prev.calledNumbers.some((b) => b.number === data.ball.number);
                if (exists) return prev;
                newlyAdded = true;
                const nextCalled = [...prev.calledNumbers, data.ball];
                prevBallCountRef.current = nextCalled.length;
                return {
                  ...prev,
                  status: data.status || prev.status,
                  calledNumbers: nextCalled,
                  currentNumber: data.ball,
                };
              });
              if (newlyAdded) {
                soundManager.playBallPop();
                soundManager.speakCall(data.ball.letter, data.ball.number);
              }
            }
          } catch (err) {
            console.error('SSE NUMBER_CALLED parse error:', err);
          }
        });

        sse.addEventListener('PRE_GAME_COUNTDOWN', (e: MessageEvent) => {
          try {
            soundManager.playGameStartingAlert();
            const data = JSON.parse(e.data);
            if (data.game) handleGameUpdate(data.game);
          } catch {}
        });

        sse.addEventListener('GAME_STARTED', (e: MessageEvent) => {
          try {
            const data = JSON.parse(e.data);
            if (data.game) handleGameUpdate(data.game);
          } catch {}
        });

        sse.addEventListener('GAME_STOPPED', (e: MessageEvent) => {
          try {
            const data = JSON.parse(e.data);
            handleGameUpdate(data);
          } catch {}
        });

        sse.addEventListener('GAME_RESUMED', (e: MessageEvent) => {
          try {
            const data = JSON.parse(e.data);
            handleGameUpdate(data);
          } catch {}
        });

        sse.addEventListener('GAME_RESET', (e: MessageEvent) => {
          try {
            const data = JSON.parse(e.data);
            handleGameUpdate(data);
            fetchGameAndCards();
          } catch {}
        });

        sse.addEventListener('GAME_TRANSITION_NEXT', (e: MessageEvent) => {
          try {
            const data = JSON.parse(e.data);
            handleGameUpdate(data);
            fetchGameAndCards();
          } catch {}
        });

        sse.addEventListener('CLAIM_WINDOW_STARTED', (e: MessageEvent) => {
          try {
            soundManager.playBingoClaimedAlert();
            const data = JSON.parse(e.data);
            if (data.game) handleGameUpdate(data.game);
          } catch {}
        });

        sse.addEventListener('WINNER_VERIFIED_IN_WINDOW', (e: MessageEvent) => {
          try {
            const data = JSON.parse(e.data);
            if (data.game) handleGameUpdate(data.game);
          } catch {}
        });

        sse.addEventListener('GAME_COMPLETED', (e: MessageEvent) => {
          try {
            const data = JSON.parse(e.data);
            if (data.game) handleGameUpdate(data.game);
          } catch {}
        });

        sse.addEventListener('BINGO_SERVICE_STOPPED', () => {
          setGame((prev) => (prev ? { ...prev, isServiceSuspended: true } : prev));
        });

        sse.addEventListener('BINGO_SERVICE_STARTED', () => {
          setGame((prev) => (prev ? { ...prev, isServiceSuspended: false } : prev));
          fetchGameAndCards();
        });

        sse.addEventListener('CARD_REGISTERED', (e: MessageEvent) => {
          try {
            const reg = JSON.parse(e.data);
            setCards((prev) =>
              prev.map((c) => (c.id === reg.cardId ? { ...c, isRegistered: true } : c))
            );
          } catch {}
        });

        sse.addEventListener('CARD_DELETED', (e: MessageEvent) => {
          try {
            const del = JSON.parse(e.data);
            if (del.cardId) {
              setCards((prev) => prev.filter((c) => c.id !== del.cardId));
            }
          } catch {}
        });

        sse.addEventListener('CARD_BLOCKED', (e: MessageEvent) => {
          try {
            const data = JSON.parse(e.data);
            const blockedCard = data.blockedCard || data;
            const targetCardId = data.cardId || blockedCard.cardId;
            const blockReason = data.reason || blockedCard.reason || 'Card is blocked.';
            if (targetCardId) {
              setCards((prev) =>
                prev.map((c) =>
                  c.id === targetCardId ? { ...c, isBlocked: true, blockReason } : c
                )
              );
              setGame((prev) => {
                if (!prev) return prev;
                const newBlocked = [
                  ...(prev.blockedCards || []).filter((b) => b.cardId !== targetCardId),
                  {
                    cardId: targetCardId,
                    gameId: prev.id,
                    reason: blockReason,
                    status: 'blocked' as const,
                    blockedAt: Date.now(),
                    blockedBy: blockedCard.blockedBy || 'System',
                  },
                ];
                return { ...prev, blockedCards: newBlocked };
              });
            }
            if (data.game) {
              handleGameUpdate(data.game);
            }
          } catch {}
        });

        sse.addEventListener('WINNER_CONFIRMED', (e: MessageEvent) => {
          try {
            const winner: Winner = JSON.parse(e.data);
            soundManager.playWinFanfare();
            if (currentUser && winner.userId === currentUser.id) {
              setCelebrationWinner(winner);
              void refreshUserBalance();
            }
          } catch {}
        });

        sse.addEventListener('WALLET_UPDATED', (e: MessageEvent) => {
          try {
            const data = JSON.parse(e.data);
            if (typeof data?.availableBalance === 'number' && Number.isFinite(data.availableBalance)) {
              setCurrentUser((prev) =>
                prev && (!data.userId || prev.id === data.userId)
                  ? { ...prev, balance: data.availableBalance }
                  : prev
              );
            } else {
              void refreshUserBalance();
            }
          } catch {}
        });

        sse.addEventListener('FINANCIAL_NOTIFICATION', (e: MessageEvent) => {
          try {
            const ntf: FinancialNotification = JSON.parse(e.data);
            if (!ntf || !ntf.id) return;
            setNotifications((prev) => {
              if (prev.some((existing) => existing.id === ntf.id)) return prev;
              setUnreadNotificationsCount((c) => c + (ntf.isRead ? 0 : 1));
              return [ntf, ...prev].slice(0, 100);
            });
            if (userPreferences.notificationsEnabled) {
              setLatestNotificationToast(ntf);
              if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
              toastTimerRef.current = setTimeout(() => {
                setLatestNotificationToast(null);
              }, 7000);
            }
            void refreshUserBalance();
          } catch {}
        });

        sse.onerror = () => {
          scheduleReconnect();
        };
      } catch (err) {
        if (!isTransientNetworkError(err)) {
          console.error('SSE initialization error:', err);
        }
        scheduleReconnect();
      }
    };

    void setupSSE();

    return () => {
      cancelled = true;
      sseConnectedRef.current = false;
      if (sse) sse.close();
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
    };
  }, [currentUser?.id, fetchGameAndCards, refreshUserBalance, sessionRestored]);

  // Timers countdown calculation (only runs an active interval while a deadline is active)
  useEffect(() => {
    const hasCountdown =
      (game?.status === 'starting_countdown' || game?.status === 'pre_game_countdown') &&
      Boolean(game?.countdownDeadline);
    const hasClaimWindow = Boolean(game?.claimWindowActive && game?.claimWindowDeadline);
    const hasCompletion = game?.status === 'game_completed' && Boolean(game?.completionDeadline);

    const updateRemaining = () => {
      const now = Date.now();
      const nextCountdown = hasCountdown && game?.countdownDeadline
        ? Math.max(0, Math.ceil((game.countdownDeadline - now) / 1000))
        : 0;
      const nextClaim = hasClaimWindow && game?.claimWindowDeadline
        ? Math.max(0, Math.ceil((game.claimWindowDeadline - now) / 1000))
        : 0;
      const nextCompletion = hasCompletion && game?.completionDeadline
        ? Math.max(0, Math.ceil((game.completionDeadline - now) / 1000))
        : 0;

      setCountdownSeconds((prev) => (prev === nextCountdown ? prev : nextCountdown));
      setClaimWindowSeconds((prev) => (prev === nextClaim ? prev : nextClaim));
      setCompletionSeconds((prev) => (prev === nextCompletion ? prev : nextCompletion));
    };

    updateRemaining();
    if (!hasCountdown && !hasClaimWindow && !hasCompletion) {
      return;
    }

    const timer = setInterval(updateRemaining, 250);
    return () => clearInterval(timer);
  }, [
    game?.status,
    game?.countdownDeadline,
    game?.claimWindowActive,
    game?.claimWindowDeadline,
    game?.completionDeadline,
  ]);

  // SSE-aware Fallback Polling Sync: slow safety reconciliation when SSE is open, fast recovery when disconnected
  useEffect(() => {
    const isLiveActive =
      game?.status === 'starting_countdown' ||
      game?.status === 'pre_game_countdown' ||
      game?.status === 'running' ||
      game?.status === 'in_progress' ||
      game?.status === 'claim_review' ||
      game?.status === 'checking_winners';

    const intervalTime = isLiveActive ? 2500 : 6000;
    let lastReconcileAt = Date.now();

    const interval = setInterval(async () => {
      const now = Date.now();
      if (sseConnectedRef.current && now - lastReconcileAt < 15000) {
        return;
      }
      lastReconcileAt = now;
      try {
        const res = await fetch('/api/game/current');
        if (res.ok) {
          const latestGame: GameSession = await res.json();
          setGame((prev) => {
            if (!prev) return latestGame;
            const ballsChanged = prev.calledNumbers?.length !== latestGame.calledNumbers?.length;
            const statusChanged = prev.status !== latestGame.status;
            const countdownChanged = prev.countdownDeadline !== latestGame.countdownDeadline;
            const claimChanged = prev.claimWindowActive !== latestGame.claimWindowActive;
            const winnersChanged = prev.winners?.length !== latestGame.winners?.length;
            const regChanged = prev.registrationOpen !== latestGame.registrationOpen;

            if (ballsChanged || statusChanged || countdownChanged || claimChanged || winnersChanged || regChanged) {
              const newCount = latestGame.calledNumbers?.length || 0;
              if (newCount > prevBallCountRef.current && prevBallCountRef.current > 0) {
                const latest = latestGame.calledNumbers[newCount - 1];
                if (latest) {
                  soundManager.playBallPop();
                  soundManager.speakCall(latest.letter, latest.number);
                }
              }
              prevBallCountRef.current = newCount;
              return latestGame;
            }
            return prev;
          });
        }
      } catch {
        // Silently ignore network hiccup
      }
    }, intervalTime);

    return () => clearInterval(interval);
  }, [game?.status]);

  // REQUIREMENT 3: Delete Bingo Card handler
  const handleConfirmDeleteCard = async (cardId: string) => {
    setIsDeletingCard(true);
    try {
      const res = await authFetch(`/api/game/cards/${encodeURIComponent(cardId)}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
        },
      });

      if (res.ok) {
        // Immediately remove card from current collection
        setCards((prev) => prev.filter((c) => c.id !== cardId));
        // Remove from undo/redo stacks
        setUndoStack((prev) => prev.filter((act) => act.cardId !== cardId));
        setRedoStack((prev) => prev.filter((act) => act.cardId !== cardId));
        setCardToDelete(null);
      } else {
        const err = await res.json().catch(() => ({}));
        setClaimFeedback({
          message: err.error || 'Failed to delete card.',
          type: 'warning',
        });
        setTimeout(() => setClaimFeedback(null), 5000);
      }
    } catch {
      setClaimFeedback({
        message: 'Network failure while deleting card.',
        type: 'warning',
      });
      setTimeout(() => setClaimFeedback(null), 5000);
    } finally {
      setIsDeletingCard(false);
    }
  };

  const persistCellMarks = useCallback(async (cells: Array<{ cardId: string; row: number; col: number; marked: boolean }>) => {
    if (cells.length === 0) return;
    try {
      if (cells.length === 1) {
        const c = cells[0];
        await authFetch('/api/game/cards/mark', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            cardId: c.cardId,
            row: c.row,
            col: c.col,
            marked: c.marked,
          }),
        });
      } else {
        await authFetch('/api/game/cards/mark-batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ updates: cells }),
        });
      }
    } catch (e) {
      if (!isTransientNetworkError(e)) {
        console.error('Failed to persist mark:', e);
      }
    }
  }, []);

  // REQUIREMENT 4 & Auto Complete (Cross-Card Marking Synchronization)
  const handleToggleMark = useCallback(async (
    cardId: string,
    row: number,
    col: number,
    currentMarked: boolean
  ) => {
    if (game?.isServiceSuspended) return;

    const targetCard = cards.find((c) => c.id === cardId);
    if (!targetCard || targetCard.isBlocked) return;

    const cellValue = targetCard.matrix[row][col];
    if (cellValue === 'FREE') return;

    const nextMarked = !currentMarked;
    const isNumberCalled =
      typeof cellValue === 'number' &&
      (game?.calledNumbers || []).some((b) => b.number === cellValue);

    soundManager.playDaub(nextMarked);

    const targetCardsToUpdate: { cardId: string; row: number; col: number }[] = [
      { cardId, row, col },
    ];

    if (userPreferences.autoComplete && nextMarked && isNumberCalled && typeof cellValue === 'number') {
      cards.forEach((otherCard) => {
        if (otherCard.id !== cardId && otherCard.userId === currentUser?.id && !otherCard.isBlocked) {
          for (let r = 0; r < 5; r++) {
            for (let c = 0; c < 5; c++) {
              if (otherCard.matrix[r][c] === cellValue && !otherCard.marked[r][c]) {
                targetCardsToUpdate.push({ cardId: otherCard.id, row: r, col: c });
              }
            }
          }
        }
      });
    }

    setCards((prev) =>
      prev.map((card) => {
        const updates = targetCardsToUpdate.filter((u) => u.cardId === card.id);
        if (updates.length === 0) return card;

        const updatedMarked = card.marked.map((rArr) => [...rArr]);
        updates.forEach((u) => {
          updatedMarked[u.row][u.col] = nextMarked;
        });
        return { ...card, marked: updatedMarked };
      })
    );

    const undoAction: LocalUndoAction = {
      type: nextMarked ? 'MARK_CELL' : 'UNMARK_CELL',
      cardId,
      row,
      col,
      syncedCells: targetCardsToUpdate.slice(1).map((u) => ({
        cardId: u.cardId,
        row: u.row,
        col: u.col,
      })),
      number: typeof cellValue === 'number' ? cellValue : undefined,
      timestamp: Date.now(),
    };
    setUndoStack((prev) => [...prev, undoAction]);
    setRedoStack([]);

    void persistCellMarks(
      targetCardsToUpdate.map((u) => ({
        cardId: u.cardId,
        row: u.row,
        col: u.col,
        marked: nextMarked,
      }))
    );
  }, [cards, currentUser?.id, game?.calledNumbers, game?.isServiceSuspended, persistCellMarks, userPreferences.autoComplete]);

  // Undo Handler
  const handleUndo = useCallback(async () => {
    if (undoStack.length === 0) return;
    const lastAction = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));

    const revertedMarked = lastAction.type !== 'MARK_CELL';
    const allCells = [
      { cardId: lastAction.cardId, row: lastAction.row, col: lastAction.col },
      ...(lastAction.syncedCells || []),
    ];

    setCards((prev) =>
      prev.map((card) => {
        const matched = allCells.filter((c) => c.cardId === card.id);
        if (matched.length === 0) return card;

        const updatedMarked = card.marked.map((rArr) => [...rArr]);
        matched.forEach((c) => {
          updatedMarked[c.row][c.col] = revertedMarked;
        });
        return { ...card, marked: updatedMarked };
      })
    );

    setRedoStack((prev) => [...prev, lastAction]);
    void persistCellMarks(allCells.map((c) => ({ ...c, marked: revertedMarked })));
  }, [persistCellMarks, undoStack]);

  // Redo Handler
  const handleRedo = useCallback(async () => {
    if (redoStack.length === 0) return;
    const actionToRedo = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));

    const redoMarked = actionToRedo.type === 'MARK_CELL';
    const allCells = [
      { cardId: actionToRedo.cardId, row: actionToRedo.row, col: actionToRedo.col },
      ...(actionToRedo.syncedCells || []),
    ];

    setCards((prev) =>
      prev.map((card) => {
        const matched = allCells.filter((c) => c.cardId === card.id);
        if (matched.length === 0) return card;

        const updatedMarked = card.marked.map((rArr) => [...rArr]);
        matched.forEach((c) => {
          updatedMarked[c.row][c.col] = redoMarked;
        });
        return { ...card, marked: updatedMarked };
      })
    );

    setUndoStack((prev) => [...prev, actionToRedo]);
    void persistCellMarks(allCells.map((c) => ({ ...c, marked: redoMarked })));
  }, [persistCellMarks, redoStack]);

  // Register Card Handler
  const handleRegisterCard = useCallback(async (cardId: string): Promise<boolean> => {
    if (!game || !currentUser) return false;
    setRegisteringCardId(cardId);
    setRegistrationConflictError(null);

    try {
      const res = await authFetch('/api/game/cards/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cardId,
          gameId: game.id,
        }),
      });

      const data = await res.json();
      const serverBalance =
        typeof data?.wallet?.availableBalance === 'number'
          ? data.wallet.availableBalance
          : typeof data?.balance === 'number'
          ? data.balance
          : undefined;
      if (typeof serverBalance === 'number' && Number.isFinite(serverBalance)) {
        setCurrentUser((prev) => (prev ? { ...prev, balance: serverBalance } : prev));
      }

      if (res.ok && data.success) {
        setCards((prev) =>
          prev.map((c) => (c.id === cardId ? { ...c, isRegistered: true } : c))
        );
        return true;
      } else {
        setRegistrationConflictError(data.error || 'Failed to register card.');
        return false;
      }
    } catch {
      setRegistrationConflictError('Network failure registering card.');
      return false;
    } finally {
      setRegisteringCardId(null);
    }
  }, [currentUser, game]);

  // Register All Cards Handler
  const handleRegisterAllCards = useCallback(async () => {
    if (!game || !currentUser) return;
    const unregisteredCards = cards.filter((c) => !c.isRegistered && !c.isBlocked);
    for (const card of unregisteredCards) {
      const ok = await handleRegisterCard(card.id);
      if (!ok) break;
    }
  }, [cards, currentUser, game, handleRegisterCard]);

  // REQUIREMENT 11: Claim Bingo Handler (with clientMarked synchronicity to avoid race conditions)
  const handleClaimBingo = useCallback(async (cardId: string) => {
    if (!game || !currentUser) return;
    const targetCard = cards.find((c) => c.id === cardId);
    if (!targetCard) return;

    setClaimingCardId(cardId);

    try {
      const res = await authFetch('/api/game/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cardId,
          clientMarked: targetCard.marked, // Atomic marks passed to avoid marking lag race conditions
        }),
      });

      const data = await res.json();

      if (res.ok && data.success) {
        if (data.winner) {
          soundManager.playWinFanfare();
          setCelebrationWinner(data.winner);
        } else {
          setClaimFeedback({
            message: data.message || 'Bingo claim received! System automatic verification completed. Awaiting administrator review and confirmation.',
            type: 'success',
          });
          setTimeout(() => setClaimFeedback(null), 8000);
        }
      } else {
        const reasonText = data.reason || data.error || 'False Bingo claim! Card has been blocked.';

        setCards((prev) =>
          prev.map((c) =>
            c.id === cardId
              ? { ...c, isBlocked: true, blockReason: reasonText }
              : c
          )
        );

        setGame((prev) => {
          if (!prev) return prev;
          const newBlocked = [
            ...(prev.blockedCards || []).filter((b) => b.cardId !== cardId),
            {
              cardId,
              gameId: prev.id,
              userId: currentUser.id,
              reason: reasonText,
              status: 'blocked' as const,
              blockedAt: Date.now(),
              blockedBy: 'System Auto-Verification',
            },
          ];
          return { ...prev, blockedCards: newBlocked };
        });

        setClaimFeedback({
          message: reasonText,
          type: 'warning',
        });
        setTimeout(() => setClaimFeedback(null), 8000);

        void fetchGameAndCards();
      }
    } catch {
      setClaimFeedback({
        message: 'Network failure submitting claim. Please retry.',
        type: 'warning',
      });
      setTimeout(() => setClaimFeedback(null), 6000);
    } finally {
      setClaimingCardId(null);
    }
  }, [cards, currentUser, fetchGameAndCards, game]);

  // Generate Cards Handler
  const handleGenerateCards = useCallback(async (count: number): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      const res = await authFetch('/api/game/cards/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          count,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success && Array.isArray(data.cards)) {
        setCards((prev) => [...prev, ...data.cards]);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, [currentUser]);

  // Clear marked numbers
  const handleClearMarkedNumbers = useCallback(() => {
    setCards((prev) =>
      prev.map((card) => {
        const clearedMarked = card.marked.map((row, r) =>
          row.map((val, c) => (r === 2 && c === 2 ? true : false))
        );
        return { ...card, marked: clearedMarked };
      })
    );
  }, []);

  const gameCalledNumbers = useMemo(() => game?.calledNumbers || [], [game?.calledNumbers]);
  const calledNumberValues = useMemo(
    () => gameCalledNumbers.map((b) => b.number),
    [gameCalledNumbers]
  );
  const gameBlockedCards = useMemo(() => game?.blockedCards || [], [game?.blockedCards]);
  const gameAnnouncements = useMemo(() => game?.announcements || [], [game?.announcements]);

  const handleOpenSettings = useCallback(() => setIsSettingsOpen(true), []);
  const handleOpenMenu = useCallback(() => setIsMenuOpen(true), []);
  const handleOpenHostControls = useCallback(() => setShowAdminPanel(true), []);
  const handleOpenAuth = useCallback(() => setIsAuthOpen(true), []);
  const handleOpenGenerateCards = useCallback(() => setIsGenerateOpen(true), []);
  const handleToggleAutoComplete = useCallback(
    () => setUserPreferences((prev) => ({ ...prev, autoComplete: !prev.autoComplete })),
    []
  );
  const handleSetSortBy = useCallback(
    (sortBy: 'id' | 'recent' | 'registration' | 'marked') =>
      setUserPreferences((prev) => ({ ...prev, sortBy })),
    []
  );
  const handleSetGridColumns = useCallback(
    (gridColumns: 1 | 2 | 3) => setUserPreferences((prev) => ({ ...prev, gridColumns })),
    []
  );
  const handleSelectBallNumber = useCallback((num: number) => setSelectedBallNumber(num), []);
  const handleSelectBall = useCallback((ball: { number: number }) => setSelectedBallNumber(ball.number), []);
  const handleSelectWinnerCard = useCallback((winner: Winner) => setSelectedWinner(winner), []);
  const handleSelectBlockedCardId = useCallback(
    (cardId: string) => {
      const card = cards.find((c) => c.id === cardId);
      if (card) {
        setInspectingCard(card);
      } else {
        setInspectingCard({
          id: cardId,
          gameId: game?.id || 'game-active',
          userId: 'player',
          matrix: [
            [1, 16, 31, 46, 61],
            [2, 17, 32, 47, 62],
            [3, 18, 'FREE', 48, 63],
            [4, 19, 34, 49, 64],
            [5, 20, 35, 50, 65],
          ],
          marked: Array(5).fill(Array(5).fill(false)),
          isRegistered: true,
          isBlocked: true,
          createdAt: Date.now(),
          cardDateString: new Date().toISOString().split('T')[0],
        });
      }
    },
    [cards, game?.id]
  );

  if (loading) {
    return <SplashScreen />;
  }

  // REQUIREMENT 6 & 7: Admin Panel Toggle for authorized host/admin
  const isHostOrAdmin = currentUser?.role === 'host' || currentUser?.role === 'admin';

  if (showAdminPanel && isHostOrAdmin) {
    return (
      <Suspense fallback={<SplashScreen />}>
        <AdminDashboard
          currentUser={currentUser}
          game={game}
          countdownSeconds={countdownSeconds}
          claimWindowSeconds={claimWindowSeconds}
          onReturnToPlayerApp={() => setShowAdminPanel(false)}
          onRefreshGame={fetchGameAndCards}
          onLogout={handleLogout}
        />
      </Suspense>
    );
  }

  return (
    <div className="min-h-screen bg-[#1E293B] flex flex-col antialiased text-[#334155]">
      {/* Sticky Header */}
      <Header
        appName={userPreferences.customAppName}
        user={currentUser}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onOpenSettings={handleOpenSettings}
        onOpenMenu={handleOpenMenu}
        onOpenHostControls={handleOpenHostControls}
        onOpenAuth={handleOpenAuth}
      />

      {/* Main Player View Content */}
      <main className="max-w-7xl mx-auto w-full px-3 py-3 sm:px-5 sm:py-5 space-y-3 sm:space-y-4 flex-1 pb-6 sm:pb-8 overflow-x-clip">
        {/* Real-time Financial Notification Toast */}
        {latestNotificationToast && (
          <div className="bg-white text-[#334155] p-3.5 rounded-xl shadow-[var(--shadow-xs)] border border-[#E2E8F0] flex items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#f5f3ff] border border-[#ddd6fe] text-[#7C3AED] flex items-center justify-center shrink-0">
                <Bell className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="font-display text-xs font-bold text-[#0F172A]">
                  {latestNotificationToast.title}
                </div>
                <p className="text-xs text-[#475569] line-clamp-2">
                  {latestNotificationToast.message}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setIsNotificationsOpen(true);
                  setLatestNotificationToast(null);
                }}
                className="min-h-[36px] px-3 py-1 rounded-md bg-[#172554] hover:bg-[#1e3a8a] text-white text-xs font-display font-semibold cursor-pointer transition-colors"
              >
                View
              </button>
              <button
                type="button"
                onClick={() => setLatestNotificationToast(null)}
                aria-label="Dismiss notification"
                className="min-h-[36px] min-w-[36px] text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] text-xs font-bold rounded-md cursor-pointer transition-colors"
              >
                ✕
              </button>
            </div>
          </div>
        )}

        {/* Claim Submission Feedback Toast */}
        {claimFeedback && (
          <div
            className={`p-3.5 rounded-xl shadow-[var(--shadow-xs)] border flex items-center justify-between gap-3 ${
              claimFeedback.type === 'warning'
                ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                : 'bg-[#f0fdfa] border-[#99f6e4] text-[#0f766e]'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="text-xs font-display font-semibold">
                {claimFeedback.message}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setClaimFeedback(null)}
              aria-label="Dismiss message"
              className="min-h-[36px] min-w-[36px] hover:bg-white/70 text-xs font-bold px-2 py-1 rounded-md cursor-pointer transition-colors shrink-0"
            >
              ✕
            </button>
          </div>
        )}

        {/* Responsive 12-Col Dashboard Grid: Stacks cleanly on mobile/tablet, 2-col workspace on desktop */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-start">
          {/* Left Column: Active Status / Countdown / Announcements + Game Info */}
          <div className="lg:col-span-5 space-y-3 min-w-0">
            <LiveAnnouncements
              announcements={gameAnnouncements}
              isServiceSuspended={game?.isServiceSuspended}
              game={game}
              countdownSeconds={countdownSeconds}
              claimWindowSeconds={claimWindowSeconds}
              completionSeconds={completionSeconds}
            />

            <CollapsibleGameInfo
              game={game}
              calledNumbers={gameCalledNumbers}
              latestBall={game?.currentNumber || null}
              countdownSeconds={countdownSeconds}
              completionSeconds={completionSeconds}
              onNumberClick={handleSelectBallNumber}
              isHost={isHostOrAdmin}
              onSelectWinnerCard={handleSelectWinnerCard}
              onSelectBlockedCardId={handleSelectBlockedCardId}
            />
          </div>

          {/* Right Column: Called Numbers Stream & Player Bingo Cards */}
          <div className="lg:col-span-7 space-y-3 min-w-0">
            <CalledNumbersHistory
              calledNumbers={gameCalledNumbers}
              selectedNumber={selectedBallNumber}
              onSelectBall={handleSelectBall}
            />

            <BingoCardView
              cards={cards}
              calledNumbers={calledNumberValues}
              gameStatus={game?.status || 'setup'}
              registrationOpen={Boolean(game?.registrationOpen)}
              claimWindowActive={Boolean(game?.claimWindowActive)}
              claimWindowSeconds={claimWindowSeconds}
              blockedCards={gameBlockedCards}
              gridColumns={userPreferences.gridColumns}
              sortBy={userPreferences.sortBy}
              autoComplete={userPreferences.autoComplete}
              onToggleAutoComplete={handleToggleAutoComplete}
              onSetSortBy={handleSetSortBy}
              onToggleMark={handleToggleMark}
              onRegisterCard={handleRegisterCard}
              onRegisterAllCards={handleRegisterAllCards}
              onClaimBingo={handleClaimBingo}
              onPromptDeleteCard={setCardToDelete}
              onInspectCard={setInspectingCard}
              onSetGridColumns={handleSetGridColumns}
              onOpenGenerateCards={handleOpenGenerateCards}
              canUndo={undoStack.length > 0}
              canRedo={redoStack.length > 0}
              onUndo={handleUndo}
              onRedo={handleRedo}
              registeringCardId={registeringCardId}
              claimingCardId={claimingCardId}
              registrationConflictError={registrationConflictError}
            />
          </div>
        </div>
      </main>

      {/* Lazily Loaded Modals & Drawers */}
      <Suspense fallback={null}>
        {cardToDelete && (
          <DeleteCardModal
            card={cardToDelete}
            isOpen={Boolean(cardToDelete)}
            onClose={() => setCardToDelete(null)}
            onConfirm={handleConfirmDeleteCard}
            isDeleting={isDeletingCard}
          />
        )}

        {isGenerateOpen && (
          <CardGenerationModal
            isOpen={isGenerateOpen}
            onClose={() => setIsGenerateOpen(false)}
            onGenerate={handleGenerateCards}
            currentCardCount={cards.length}
            maxCards={game?.maxCardsPerPlayer || 10}
            entryPrice={game?.entryPrice || 0}
          />
        )}

        {inspectingCard && (
          <CardInspectModal
            card={inspectingCard}
            calledNumbers={gameCalledNumbers}
            onClose={() => setInspectingCard(null)}
          />
        )}

        {selectedWinner && (
          <WinnerCardModal
            winner={selectedWinner}
            onClose={() => setSelectedWinner(null)}
          />
        )}

        {celebrationWinner && (
          <ClaimCelebrationModal
            winner={celebrationWinner}
            onClose={() => setCelebrationWinner(null)}
            onViewWallet={() => {
              setActiveNavTab('wallets');
              setWalletInitialTab('deposit');
              setIsWalletsOpen(true);
            }}
          />
        )}

        {selectedBallNumber !== null && (
          <NumberDetailModal
            number={selectedBallNumber}
            ball={
              gameCalledNumbers.find((b) => b.number === selectedBallNumber) || null
            }
            isCalled={gameCalledNumbers.some((b) => b.number === selectedBallNumber)}
            onClose={() => setSelectedBallNumber(null)}
          />
        )}

        {isSettingsOpen && (
          <SettingsModal
            isOpen={isSettingsOpen}
            onClose={() => {
              setIsSettingsOpen(false);
              setActiveNavTab('game');
            }}
            preferences={userPreferences}
            onUpdatePreferences={(newPrefs) =>
              setUserPreferences((prev) => ({ ...prev, ...newPrefs }))
            }
            onClearMarkedNumbers={handleClearMarkedNumbers}
            onLogout={handleLogout}
          />
        )}

        {isMenuOpen && (
          <NavigationDrawer
            isOpen={isMenuOpen}
            onClose={() => setIsMenuOpen(false)}
            activeItem={activeNavTab}
            onNavigate={(tab) => {
              setActiveNavTab(tab);
              if (tab === 'wallets') {
                setWalletInitialTab('deposit');
                setIsWalletsOpen(true);
              }
              if (tab === 'transactions') {
                setWalletInitialTab('history');
                setIsWalletsOpen(true);
              }
              if (tab === 'notifications') {
                setIsNotificationsOpen(true);
                void fetchPlayerNotifications();
              }
              if (tab === 'rules') setIsRulesOpen(true);
              if (tab === 'history') setIsHistoryOpen(true);
              if (tab === 'profile') setIsProfileOpen(true);
              if (tab === 'settings') setIsSettingsOpen(true);
            }}
            user={currentUser}
            onLogout={handleLogout}
            onOpenSavedCards={() => setIsSavedCardsOpen(true)}
            onOpenHostDashboard={isHostOrAdmin ? () => setShowAdminPanel(true) : undefined}
            onOpenAuth={() => setIsAuthOpen(true)}
            unreadNotificationsCount={unreadNotificationsCount}
          />
        )}

        {isNotificationsOpen && (
          <NotificationCenterModal
            isOpen={isNotificationsOpen}
            onClose={() => {
              setIsNotificationsOpen(false);
              setActiveNavTab('game');
            }}
            notifications={notifications}
            unreadCount={unreadNotificationsCount}
            loading={notificationsLoading}
            error={notificationsError}
            onRefresh={() => void fetchPlayerNotifications()}
            onMarkRead={(id) => void handleMarkNotificationRead(id)}
            onMarkAllRead={() => void handleMarkAllNotificationsRead()}
            onOpenWallet={() => {
              setActiveNavTab('wallets');
              setWalletInitialTab('deposit');
              setIsWalletsOpen(true);
            }}
          />
        )}

        {isWalletsOpen && (
          <WalletsModal
            isOpen={isWalletsOpen}
            onClose={() => {
              setIsWalletsOpen(false);
              setActiveNavTab('game');
            }}
            user={currentUser}
            initialTab={walletInitialTab}
            onOpenAuth={() => setIsAuthOpen(true)}
            onBalanceUpdated={(newBalanceETB) => {
              if (typeof newBalanceETB === 'number' && Number.isFinite(newBalanceETB)) {
                setCurrentUser((prev) => (prev ? { ...prev, balance: newBalanceETB } : prev));
              }
              void refreshUserBalance();
              void fetchPlayerNotifications();
            }}
          />
        )}

        {isRulesOpen && (
          <GameRulesModal
            isOpen={isRulesOpen}
            onClose={() => {
              setIsRulesOpen(false);
              setActiveNavTab('game');
            }}
          />
        )}

        {isHistoryOpen && (
          <GameHistoryModal
            isOpen={isHistoryOpen}
            onClose={() => {
              setIsHistoryOpen(false);
              setActiveNavTab('game');
            }}
            currentUser={currentUser}
          />
        )}

        {isSavedCardsOpen && (
          <SavedCardsModal
            isOpen={isSavedCardsOpen}
            onClose={() => {
              setIsSavedCardsOpen(false);
              setActiveNavTab('game');
            }}
            userId={currentUser?.id || ''}
            onCardRestored={(card) => setCards((prev) => [...prev, card])}
          />
        )}

        {isProfileOpen && (
          <ProfileModal
            isOpen={isProfileOpen}
            onClose={() => {
              setIsProfileOpen(false);
              setActiveNavTab('game');
            }}
            user={currentUser}
            onOpenWallets={() => {
              setActiveNavTab('wallets');
              setWalletInitialTab('deposit');
              setIsWalletsOpen(true);
            }}
          />
        )}

        {(isAuthOpen || (!currentUser && sessionRestored)) && (
          <AuthModal
            isOpen={isAuthOpen || (!currentUser && sessionRestored)}
            onClose={() => {
              if (currentUser) {
                setIsAuthOpen(false);
                setAuthNotice(null);
              }
            }}
            onSuccess={handleLoginSuccess}
            canClose={Boolean(currentUser)}
            notice={authNotice}
          />
        )}
      </Suspense>
    </div>
  );
}
