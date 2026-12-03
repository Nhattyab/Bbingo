import React, { useState, useEffect, useRef } from 'react';
import {
  GameSession,
  BingoCard,
  BingoBall,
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
import { CardGenerationModal } from './components/CardGenerationModal';
import { DeleteCardModal } from './components/DeleteCardModal';
import { CardInspectModal } from './components/CardInspectModal';
import { WinnerCardModal } from './components/WinnerCardModal';
import { SettingsModal } from './components/SettingsModal';
import { NavigationDrawer } from './components/NavigationDrawer';
import { GameRulesModal } from './components/GameRulesModal';
import { GameHistoryModal } from './components/GameHistoryModal';
import { SavedCardsModal } from './components/SavedCardsModal';
import { ProfileModal } from './components/ProfileModal';
import { AuthModal } from './components/AuthModal';
import { ClaimCelebrationModal } from './components/ClaimCelebrationModal';
import { NumberDetailModal } from './components/NumberDetailModal';
import { SplashScreen } from './components/SplashScreen';
import { HostControlsModal } from './components/HostControlsModal';
import { WalletsModal } from './components/WalletsModal';
import { NotificationCenterModal } from './components/NotificationCenterModal';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { WINNING_RULE_LABELS } from './utils/bingoRules';
import { useLanguage } from './context/LanguageContext';
import type { FinancialNotification, NotificationListResponse } from './types/wallet';
import { Bell } from 'lucide-react';
import {
  authFetch,
  clearAuthSession,
  fetchWithRetry,
  getAuthToken,
  isTransientNetworkError,
  setAuthToken,
  setUnauthorizedHandler,
} from './utils/apiClient';

export default function App() {
  const { t, language } = useLanguage();
  const [loading, setLoading] = useState<boolean>(true);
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
  const [isHostControlsOpen, setIsHostControlsOpen] = useState<boolean>(false);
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
  const [isAuthOpen, setIsAuthOpen] = useState<boolean>(true);
  const [celebrationWinner, setCelebrationWinner] = useState<Winner | null>(null);
  const [selectedBallNumber, setSelectedBallNumber] = useState<number | null>(null);

  const prevBallCountRef = useRef<number>(0);
  const prevStatusRef = useRef<string>('');
  const prevClaimWindowRef = useRef<boolean>(false);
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

  // Centralized sign out handler (revokes server session token before clearing memory)
  const handleLogout = () => {
    if (getAuthToken()) {
      void authFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    }
    resetClientSessionState(null);
  };

  // Centralized sign in / switch account handler
  const handleLoginSuccess = (user: User, token: string) => {
    setAuthToken(token);
    setAuthNotice(null);
    setCurrentUser(user);
    setIsAuthOpen(false);
    if (user.role === 'admin' || user.role === 'host') {
      setShowAdminPanel(true);
    } else {
      setShowAdminPanel(false);
    }
  };

  // Fetch initial game state and cards
  const fetchGameAndCards = async () => {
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

      if (currentUser?.id && getAuthToken()) {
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
            return cardsData.map((newCard) => {
              const prev = prevCards.find((c) => c.id === newCard.id);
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
  };

  // Refetch when authenticated user ID changes
  useEffect(() => {
    fetchGameAndCards();
  }, [currentUser?.id]);

  // Fetch player notifications & fallback poll every 20s
  const fetchPlayerNotifications = async () => {
    if (!currentUser?.id || !getAuthToken()) return;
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
    if (!currentUser?.id || !getAuthToken()) return;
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
    if (!currentUser?.id || !getAuthToken()) return;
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
      void fetchPlayerNotifications();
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
    let sse: EventSource | null = null;
    let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const setupSSE = async () => {
      try {
        let url = '/api/game/events';
        if (currentUser?.id && getAuthToken()) {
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
              setGame((prev) => {
                if (!prev) return prev;
                const exists = prev.calledNumbers.some((b) => b.number === data.ball.number);
                if (exists) return prev;
                return {
                  ...prev,
                  calledNumbers: [...prev.calledNumbers, data.ball],
                  currentNumber: data.ball,
                };
              });
              soundManager.playBallPop();
              soundManager.speakCall(data.ball.letter, data.ball.number);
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
            void fetchGameAndCards();
          } catch {}
        });

        sse.onerror = () => {
          if (sse) sse.close();
          if (!reconnectTimeout && !cancelled) {
            reconnectTimeout = setTimeout(() => {
              reconnectTimeout = null;
              void setupSSE();
            }, 2500);
          }
        };
      } catch (err) {
        if (!isTransientNetworkError(err)) {
          console.error('SSE initialization error:', err);
        }
        if (!reconnectTimeout && !cancelled) {
          reconnectTimeout = setTimeout(() => {
            reconnectTimeout = null;
            void setupSSE();
          }, 2500);
        }
      }
    };

    void setupSSE();

    return () => {
      cancelled = true;
      if (sse) sse.close();
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
    };
  }, [currentUser?.id]);

  // Timers countdown calculation (ticks every 250ms for smooth live updates)
  useEffect(() => {
    const timer = setInterval(() => {
      if (
        (game?.status === 'starting_countdown' || game?.status === 'pre_game_countdown') &&
        game.countdownDeadline
      ) {
        const remaining = Math.max(0, Math.ceil((game.countdownDeadline - Date.now()) / 1000));
        setCountdownSeconds(remaining);
      } else {
        setCountdownSeconds(0);
      }

      if (game?.claimWindowActive && game.claimWindowDeadline) {
        const remaining = Math.max(0, Math.ceil((game.claimWindowDeadline - Date.now()) / 1000));
        setClaimWindowSeconds(remaining);
      } else {
        setClaimWindowSeconds(0);
      }

      if (game?.status === 'game_completed' && game.completionDeadline) {
        const remaining = Math.max(0, Math.ceil((game.completionDeadline - Date.now()) / 1000));
        setCompletionSeconds(remaining);
      } else {
        setCompletionSeconds(0);
      }
    }, 250);

    return () => clearInterval(timer);
  }, [game]);

  // Fallback Polling Sync: Ensures live updates even if SSE is temporarily delayed
  useEffect(() => {
    const isLiveActive =
      game?.status === 'starting_countdown' ||
      game?.status === 'pre_game_countdown' ||
      game?.status === 'running' ||
      game?.status === 'in_progress' ||
      game?.status === 'claim_review' ||
      game?.status === 'checking_winners';

    const intervalTime = isLiveActive ? 1500 : 5000;

    const interval = setInterval(async () => {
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

  // REQUIREMENT 4 & Auto Complete (Cross-Card Marking Synchronization)
  const handleToggleMark = async (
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

    // List of cards and cell coordinates to modify
    const targetCardsToUpdate: { cardId: string; row: number; col: number }[] = [
      { cardId, row, col },
    ];

    // If Auto Complete is ON, and number has been officially called,
    // find all other eligible cards owned by player with this same number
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

    // Apply updates locally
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

    // Record action in Undo stack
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

    // Persist card mark(s) to server
    for (const update of targetCardsToUpdate) {
      authFetch('/api/game/cards/mark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cardId: update.cardId,
          row: update.row,
          col: update.col,
          isMarked: nextMarked,
        }),
      }).catch((e) => {
        if (!isTransientNetworkError(e)) {
          console.error('Failed to persist mark:', e);
        }
      });
    }
  };

  // Undo Handler
  const handleUndo = async () => {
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

    for (const cell of allCells) {
      authFetch('/api/game/cards/mark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cardId: cell.cardId,
          row: cell.row,
          col: cell.col,
          isMarked: revertedMarked,
        }),
      }).catch(() => {});
    }
  };

  // Redo Handler
  const handleRedo = async () => {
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

    for (const cell of allCells) {
      authFetch('/api/game/cards/mark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cardId: cell.cardId,
          row: cell.row,
          col: cell.col,
          isMarked: redoMarked,
        }),
      }).catch(() => {});
    }
  };

  // Register Card Handler
  const handleRegisterCard = async (cardId: string) => {
    if (!game || !currentUser) return;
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
      if (res.ok && data.success) {
        setCards((prev) =>
          prev.map((c) => (c.id === cardId ? { ...c, isRegistered: true } : c))
        );
      } else {
        setRegistrationConflictError(data.error || 'Failed to register card.');
      }
    } catch {
      setRegistrationConflictError('Network failure registering card.');
    } finally {
      setRegisteringCardId(null);
    }
  };

  // Register All Cards Handler
  const handleRegisterAllCards = async () => {
    if (!game || !currentUser) return;
    const unregisteredCards = cards.filter((c) => !c.isRegistered && !c.isBlocked);
    for (const card of unregisteredCards) {
      await handleRegisterCard(card.id);
    }
  };

  // REQUIREMENT 11: Claim Bingo Handler (with clientMarked synchronicity to avoid race conditions)
  const handleClaimBingo = async (cardId: string) => {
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

        // 1. Immediately update cards in local state so card and BINGO button are instantly blocked
        setCards((prev) =>
          prev.map((c) =>
            c.id === cardId
              ? { ...c, isBlocked: true, blockReason: reasonText }
              : c
          )
        );

        // 2. Immediately update game.blockedCards in local state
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

        // 3. Immediate, non-blocking toast warning banner
        setClaimFeedback({
          message: reasonText,
          type: 'warning',
        });
        setTimeout(() => setClaimFeedback(null), 8000);

        // 4. Authoritatively sync with server
        fetchGameAndCards();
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
  };

  // Generate Cards Handler
  const handleGenerateCards = async (count: number): Promise<boolean> => {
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
  };

  // Clear marked numbers
  const handleClearMarkedNumbers = () => {
    setCards((prev) =>
      prev.map((card) => {
        const clearedMarked = card.marked.map((row, r) =>
          row.map((val, c) => (r === 2 && c === 2 ? true : false))
        );
        return { ...card, marked: clearedMarked };
      })
    );
  };

  if (loading) {
    return <SplashScreen />;
  }

  // REQUIREMENT 6 & 7: Admin Panel Toggle for authorized host/admin
  const isHostOrAdmin = currentUser?.role === 'host' || currentUser?.role === 'admin';

  if (showAdminPanel && isHostOrAdmin) {
    return (
      <AdminDashboard
        currentUser={currentUser}
        game={game}
        countdownSeconds={countdownSeconds}
        claimWindowSeconds={claimWindowSeconds}
        onReturnToPlayerApp={() => setShowAdminPanel(false)}
        onRefreshGame={fetchGameAndCards}
        onLogout={handleLogout}
      />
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
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenMenu={() => setIsMenuOpen(true)}
        onOpenHostControls={() => setShowAdminPanel(true)}
        onOpenAuth={() => setIsAuthOpen(true)}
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
              announcements={game?.announcements || []}
              isServiceSuspended={game?.isServiceSuspended}
              game={game}
              countdownSeconds={countdownSeconds}
              claimWindowSeconds={claimWindowSeconds}
              completionSeconds={completionSeconds}
            />

            <CollapsibleGameInfo
              game={game}
              calledNumbers={game?.calledNumbers || []}
              latestBall={game?.currentNumber || null}
              countdownSeconds={countdownSeconds}
              completionSeconds={completionSeconds}
              onNumberClick={(num) => setSelectedBallNumber(num)}
              isHost={isHostOrAdmin}
              onSelectWinnerCard={(winner) => setSelectedWinner(winner)}
              onSelectBlockedCardId={(cardId) => {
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
              }}
            />
          </div>

          {/* Right Column: Called Numbers Stream & Player Bingo Cards */}
          <div className="lg:col-span-7 space-y-3 min-w-0">
            <CalledNumbersHistory
              calledNumbers={game?.calledNumbers || []}
              selectedNumber={selectedBallNumber}
              onSelectBall={(ball) => setSelectedBallNumber(ball.number)}
            />

            <BingoCardView
              cards={cards}
              calledNumbers={(game?.calledNumbers || []).map((b) => b.number)}
              gameStatus={game?.status || 'setup'}
              registrationOpen={Boolean(game?.registrationOpen)}
              claimWindowActive={Boolean(game?.claimWindowActive)}
              claimWindowSeconds={claimWindowSeconds}
              blockedCards={game?.blockedCards || []}
              gridColumns={userPreferences.gridColumns}
              sortBy={userPreferences.sortBy}
              autoComplete={userPreferences.autoComplete}
              onToggleAutoComplete={() =>
                setUserPreferences((prev) => ({ ...prev, autoComplete: !prev.autoComplete }))
              }
              onSetSortBy={(sortBy) =>
                setUserPreferences((prev) => ({ ...prev, sortBy }))
              }
              onToggleMark={handleToggleMark}
              onRegisterCard={handleRegisterCard}
              onRegisterAllCards={handleRegisterAllCards}
              onClaimBingo={handleClaimBingo}
              onPromptDeleteCard={(card) => setCardToDelete(card)}
              onInspectCard={(card) => setInspectingCard(card)}
              onSetGridColumns={(cols) => setUserPreferences((prev) => ({ ...prev, gridColumns: cols }))}
              onOpenGenerateCards={() => setIsGenerateOpen(true)}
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

      {/* REQUIREMENT 3: Delete Card Confirmation Modal */}
      <DeleteCardModal
        card={cardToDelete}
        isOpen={Boolean(cardToDelete)}
        onClose={() => setCardToDelete(null)}
        onConfirm={handleConfirmDeleteCard}
        isDeleting={isDeletingCard}
      />

      {/* Card Generation Modal */}
      <CardGenerationModal
        isOpen={isGenerateOpen}
        onClose={() => setIsGenerateOpen(false)}
        onGenerate={handleGenerateCards}
        currentCardCount={cards.length}
        maxCards={game?.maxCardsPerPlayer || 10}
        entryPrice={game?.entryPrice || 0}
      />

      {/* Card Inspector Modal (for blocked and user cards) */}
      <CardInspectModal
        card={inspectingCard}
        calledNumbers={game?.calledNumbers || []}
        onClose={() => setInspectingCard(null)}
      />

      {/* Winner Card Modal */}
      <WinnerCardModal
        winner={selectedWinner}
        onClose={() => setSelectedWinner(null)}
      />

      {/* Claim Celebration Modal */}
      <ClaimCelebrationModal
        winner={celebrationWinner}
        onClose={() => setCelebrationWinner(null)}
        onViewWallet={() => {
          setActiveNavTab('wallets');
          setWalletInitialTab('deposit');
          setIsWalletsOpen(true);
        }}
      />

      {/* Ball Detail Modal */}
      <NumberDetailModal
        number={selectedBallNumber}
        ball={
          game?.calledNumbers?.find((b) => b.number === selectedBallNumber) || null
        }
        isCalled={(game?.calledNumbers || []).some((b) => b.number === selectedBallNumber)}
        onClose={() => setSelectedBallNumber(null)}
      />

      {/* Settings Modal */}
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

      {/* Navigation Drawer */}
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

      {/* Player Notification Center Modal */}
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

      {/* Wallets Deposit Verification Portal */}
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
          void fetchGameAndCards();
          void fetchPlayerNotifications();
        }}
      />

      {/* Game Rules Modal */}
      <GameRulesModal
        isOpen={isRulesOpen}
        onClose={() => {
          setIsRulesOpen(false);
          setActiveNavTab('game');
        }}
      />

      {/* Game History Modal */}
      <GameHistoryModal
        isOpen={isHistoryOpen}
        onClose={() => {
          setIsHistoryOpen(false);
          setActiveNavTab('game');
        }}
        currentUser={currentUser}
      />

      {/* Saved Cards Archive Modal */}
      <SavedCardsModal
        isOpen={isSavedCardsOpen}
        onClose={() => {
          setIsSavedCardsOpen(false);
          setActiveNavTab('game');
        }}
        userId={currentUser?.id || ''}
        onCardRestored={(card) => setCards((prev) => [...prev, card])}
      />

      {/* User Profile Modal */}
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

      {/* Authentication Modal */}
      <AuthModal
        isOpen={isAuthOpen || !currentUser}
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
    </div>
  );
}
