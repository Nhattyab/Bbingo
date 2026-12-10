import React, { Suspense, lazy, useState, useEffect, useRef, useCallback } from 'react';
import {
  LayoutDashboard,
  Settings,
  PlaySquare,
  Users,
  AlertTriangle,
  Trophy,
  History,
  Shield,
  FileText,
  Menu,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Power,
  AlertOctagon,
  LogOut,
  UserCog,
  Landmark,
  Wallet,
  Bell,
} from 'lucide-react';
import {
  GameSession,
  User,
  BingoCard,
  BingoClaim,
  Winner,
  AuditLogEntry,
  HistoricalGame,
  SystemSettings,
  AdminNavigationTab,
} from '../../types/bingo';
import type { WalletAdminSubTab } from './WalletManagementTab';
import type { FinancialNotification, NotificationListResponse } from '../../types/wallet';
import { authFetch, hasActiveSession, isTransientNetworkError } from '../../utils/apiClient';
import { Badge, Button, Dialog, NavItem } from '../ui';

const OverviewTab = lazy(() => import('./OverviewTab').then((m) => ({ default: m.OverviewTab })));
const GameSetupTab = lazy(() => import('./GameSetupTab').then((m) => ({ default: m.GameSetupTab })));
const LiveGameControlTab = lazy(() => import('./LiveGameControlTab').then((m) => ({ default: m.LiveGameControlTab })));
const UserManagementTab = lazy(() => import('./UserManagementTab').then((m) => ({ default: m.UserManagementTab })));
const PlayersCardsTab = lazy(() => import('./PlayersCardsTab').then((m) => ({ default: m.PlayersCardsTab })));
const ClaimsMonitoringTab = lazy(() => import('./ClaimsMonitoringTab').then((m) => ({ default: m.ClaimsMonitoringTab })));
const WinnersResultsTab = lazy(() => import('./WinnersResultsTab').then((m) => ({ default: m.WinnersResultsTab })));
const GameHistoryTab = lazy(() => import('./GameHistoryTab').then((m) => ({ default: m.GameHistoryTab })));
const SettingsPermissionsTab = lazy(() => import('./SettingsPermissionsTab').then((m) => ({ default: m.SettingsPermissionsTab })));
const PaymentSettingsTab = lazy(() => import('./PaymentSettingsTab').then((m) => ({ default: m.PaymentSettingsTab })));
const WalletManagementTab = lazy(() => import('./WalletManagementTab').then((m) => ({ default: m.WalletManagementTab })));
const AdminNotificationsSection = lazy(() => import('./wallet/AdminNotificationsSection').then((m) => ({ default: m.AdminNotificationsSection })));
const AuditLogsTab = lazy(() => import('./AuditLogsTab').then((m) => ({ default: m.AuditLogsTab })));
const CardInspectModal = lazy(() => import('./CardInspectModal').then((m) => ({ default: m.CardInspectModal })));
const BlockCardModal = lazy(() => import('./BlockCardModal').then((m) => ({ default: m.BlockCardModal })));
const GameRecapModal = lazy(() => import('./GameRecapModal').then((m) => ({ default: m.GameRecapModal })));
const CertificateExportModal = lazy(() => import('./CertificateExportModal').then((m) => ({ default: m.CertificateExportModal })));
const WinnerCardModal = lazy(() => import('../WinnerCardModal').then((m) => ({ default: m.WinnerCardModal })));

interface AdminDashboardProps {
  currentUser: User | null;
  game: GameSession | null;
  countdownSeconds: number;
  claimWindowSeconds: number;
  onReturnToPlayerApp: () => void;
  onRefreshGame: () => void;
  onLogout?: () => void;
}

export function AdminDashboard({
  currentUser,
  game,
  countdownSeconds,
  claimWindowSeconds,
  onReturnToPlayerApp,
  onRefreshGame,
  onLogout,
}: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminNavigationTab>('overview');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [serviceActionLoading, setServiceActionLoading] = useState(false);
  const [actionBanner, setActionBanner] = useState<{ text: string; type: 'error' | 'success' } | null>(null);

  const showActionBanner = (text: string, type: 'error' | 'success' = 'error') => {
    setActionBanner({ text, type });
  };

  // Data Collections for Admin
  const [cards, setCards] = useState<
    (BingoCard & {
      ownerName?: string;
      ownerUsername?: string;
      markedCount?: number;
      markedPercentage?: number;
    })[]
  >([]);
  const [players, setPlayers] = useState<
    (User & {
      cardsCount?: number;
      registeredCardsCount?: number;
      blockedCardsCount?: number;
    })[]
  >([]);
  const [claims, setClaims] = useState<
    (BingoClaim & {
      cardMatrix?: (number | 'FREE')[][];
      cardMarked?: boolean[][];
      isCardBlocked?: boolean;
    })[]
  >([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [history, setHistory] = useState<HistoricalGame[]>([]);
  const [systemSettings, setSystemSettings] = useState<SystemSettings>({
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
  });

  // Active Modals
  const [inspectingCard, setInspectingCard] = useState<BingoCard | null>(null);
  const [blockingCardId, setBlockingCardId] = useState<string | null>(null);
  const [recapGame, setRecapGame] = useState<HistoricalGame | null>(null);
  const [certWinner, setCertWinner] = useState<Winner | null>(null);
  const [inspectingWinner, setInspectingWinner] = useState<Winner | null>(null);

  // Admin Financial Notifications (strictly admin role)
  const [adminAlerts, setAdminAlerts] = useState<FinancialNotification[]>([]);
  const [adminAlertsUnreadCount, setAdminAlertsUnreadCount] = useState<number>(0);
  const [adminAlertsLoading, setAdminAlertsLoading] = useState<boolean>(false);
  const [isAdminAlertsModalOpen, setIsAdminAlertsModalOpen] = useState<boolean>(false);
  const [walletRequestedSubTab, setWalletRequestedSubTab] = useState<WalletAdminSubTab | null>(null);

  const isAdminUser = currentUser?.role === 'admin';

  const fetchAdminNotifications = async () => {
    if (!currentUser?.id || !isAdminUser || !hasActiveSession()) return;
    setAdminAlertsLoading(true);
    try {
      const res = await authFetch('/api/admin/notifications?limit=100');
      if (res.ok) {
        const data: NotificationListResponse = await res.json();
        setAdminAlerts(Array.isArray(data.notifications) ? data.notifications : []);
        setAdminAlertsUnreadCount(Number(data.unreadCount ?? 0));
      }
    } catch {
      // Ignore transient poll errors
    } finally {
      setAdminAlertsLoading(false);
    }
  };

  const handleMarkAdminAlertRead = async (notificationId: string) => {
    if (!currentUser?.id || !isAdminUser) return;
    try {
      const res = await authFetch(`/api/admin/notifications/${encodeURIComponent(notificationId)}/read`, {
        method: 'POST',
      });
      if (res.ok) {
        const data = await res.json();
        setAdminAlerts((prev) =>
          prev.map((a) =>
            a.id === notificationId ? { ...a, isRead: true, readAt: data.notification?.readAt || Date.now() } : a
          )
        );
        if (typeof data.unreadCount === 'number') {
          setAdminAlertsUnreadCount(data.unreadCount);
        }
      }
    } catch {}
  };

  const handleMarkAllAdminAlertsRead = async () => {
    if (!currentUser?.id || !isAdminUser) return;
    try {
      const res = await authFetch('/api/admin/notifications/read-all', {
        method: 'POST',
      });
      if (res.ok) {
        const now = Date.now();
        setAdminAlerts((prev) => prev.map((a) => ({ ...a, isRead: true, readAt: a.readAt ?? now })));
        setAdminAlertsUnreadCount(0);
      }
    } catch {}
  };

  // Fetch admin resources
  const fetchAllAdminData = useCallback(async () => {
    if (!currentUser?.id || !hasActiveSession()) return;
    try {
      const [cardsRes, playersRes, claimsRes, logsRes, histRes, settingsRes] = await Promise.all([
        authFetch('/api/admin/cards'),
        authFetch('/api/admin/users'),
        authFetch('/api/admin/claims'),
        authFetch('/api/admin/audit-logs'),
        authFetch('/api/admin/history'),
        authFetch('/api/admin/settings'),
      ]);

      if (cardsRes.ok) setCards(await cardsRes.json());
      if (playersRes.ok) setPlayers(await playersRes.json());
      if (claimsRes.ok) setClaims(await claimsRes.json());
      if (logsRes.ok) setAuditLogs(await logsRes.json());
      if (histRes.ok) setHistory(await histRes.json());
      if (settingsRes.ok) setSystemSettings(await settingsRes.json());
    } catch (err) {
      if (!isTransientNetworkError(err)) {
        console.error('Error fetching admin data:', err);
      }
    }
  }, [currentUser?.id]);

  const adminSseConnectedRef = useRef<boolean>(false);

  useEffect(() => {
    void fetchAllAdminData();
    const interval = setInterval(() => {
      // When SSE pushes live state changes, reconcile less aggressively
      if (!adminSseConnectedRef.current || activeTab === 'players-cards' || activeTab === 'claims' || activeTab === 'overview') {
        void fetchAllAdminData();
      }
    }, adminSseConnectedRef.current ? 15000 : 10000);
    return () => clearInterval(interval);
  }, [fetchAllAdminData, activeTab]);

  // Real-time ticketed SSE + fallback polling for Admin Alerts & live claim/card refreshes
  useEffect(() => {
    if (!currentUser?.id || !hasActiveSession()) {
      setAdminAlerts([]);
      setAdminAlertsUnreadCount(0);
      return;
    }

    if (isAdminUser) {
      void fetchAdminNotifications();
    }
    const poll = setInterval(() => {
      if (isAdminUser && !adminSseConnectedRef.current) {
        void fetchAdminNotifications();
      }
    }, 25000);

    let sse: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    let backoffMs = 2000;

    const connectAdminAlertsSse = async () => {
      try {
        const ticketRes = await authFetch('/api/auth/sse-ticket');
        if (!ticketRes.ok || cancelled) return;
        const ticketData = await ticketRes.json().catch(() => ({}));
        if (!ticketData?.ticket || cancelled) return;

        sse = new EventSource(`/api/game/events?ticket=${encodeURIComponent(ticketData.ticket)}`);
        sse.onopen = () => {
          adminSseConnectedRef.current = true;
          backoffMs = 2000;
        };
        if (isAdminUser) {
          sse.addEventListener('ADMIN_FINANCIAL_ALERT', (e: MessageEvent) => {
            try {
              const alertData: FinancialNotification = JSON.parse(e.data);
              if (!alertData || !alertData.id) return;
              setAdminAlerts((prev) => {
                if (prev.some((existing) => existing.id === alertData.id)) return prev;
                setAdminAlertsUnreadCount((c) => c + (alertData.isRead ? 0 : 1));
                return [alertData, ...prev].slice(0, 120);
              });
            } catch {}
          });
        }
        const refreshOnAdminEvent = () => {
          void fetchAllAdminData();
        };
        sse.addEventListener('CLAIM_SUBMITTED', refreshOnAdminEvent);
        sse.addEventListener('CLAIM_UPDATED', refreshOnAdminEvent);
        sse.addEventListener('CARD_REGISTERED', refreshOnAdminEvent);
        sse.addEventListener('CARD_DELETED', refreshOnAdminEvent);
        sse.addEventListener('CARD_BLOCKED', refreshOnAdminEvent);
        sse.addEventListener('WINNER_CONFIRMED', refreshOnAdminEvent);
        sse.onerror = () => {
          adminSseConnectedRef.current = false;
          if (sse) sse.close();
          if (!reconnectTimer && !cancelled) {
            const wait = backoffMs;
            backoffMs = Math.min(15000, backoffMs * 2);
            reconnectTimer = setTimeout(() => {
              reconnectTimer = null;
              void connectAdminAlertsSse();
            }, wait);
          }
        };
      } catch {
        adminSseConnectedRef.current = false;
      }
    };

    void connectAdminAlertsSse();

    return () => {
      cancelled = true;
      adminSseConnectedRef.current = false;
      clearInterval(poll);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (sse) sse.close();
    };
  }, [currentUser?.id, isAdminUser, fetchAllAdminData]);

  // REQUIREMENT 7: Global Stop Bingo Action (Header Big Button)
  const handleStopBingoService = async () => {
    setServiceActionLoading(true);
    try {
      const headers = {
        'Content-Type': 'application/json',
      };
      await Promise.all([
        authFetch('/api/admin/service/stop', { method: 'POST', headers }),
        authFetch('/api/game/stop', { method: 'POST', headers }),
      ]);
      onRefreshGame();
      fetchAllAdminData();
    } catch (err) {
      console.error('Failed to stop service:', err);
    } finally {
      setServiceActionLoading(false);
    }
  };

  // REQUIREMENT 7: Global Start Bingo Action
  const handleStartBingoService = async () => {
    setServiceActionLoading(true);
    try {
      const res = await authFetch('/api/admin/service/start', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      if (res.ok) {
        setActiveTab('setup');
        onRefreshGame();
        fetchAllAdminData();
      } else {
        const err = await res.json().catch(() => ({}));
        showActionBanner(err.error || 'Failed to resume Bingo service.');
      }
    } catch (err) {
      console.error('Failed to start service:', err);
      showActionBanner('Network failure starting Bingo service.');
    } finally {
      setServiceActionLoading(false);
    }
  };

  // Standard Game Lifecycle Handlers
  const handleStartGame = async () => {
    try {
      const res = await authFetch('/api/game/start', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ forceRestart: true }),
      });
      if (res.ok) {
        onRefreshGame();
        fetchAllAdminData();
      } else {
        const err = await res.json().catch(() => ({}));
        showActionBanner(err.error || 'Failed to start game.');
      }
    } catch {
      showActionBanner('Network failure starting game.');
    }
  };

  const handlePauseGame = async () => {
    try {
      const res = await authFetch('/api/game/pause', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      if (res.ok) {
        onRefreshGame();
        fetchAllAdminData();
      } else {
        const err = await res.json().catch(() => ({}));
        showActionBanner(err.error || 'Failed to pause game.');
      }
    } catch {
      showActionBanner('Network failure pausing game.');
    }
  };

  const handleResumeGame = async () => {
    try {
      const res = await authFetch('/api/game/resume', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      if (res.ok) {
        onRefreshGame();
        fetchAllAdminData();
      } else {
        const err = await res.json().catch(() => ({}));
        showActionBanner(err.error || 'Failed to resume game.');
      }
    } catch {
      showActionBanner('Network failure resuming game.');
    }
  };

  const handleCallNumber = async (num?: number) => {
    try {
      const res = await authFetch('/api/game/call-number', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ number: num }),
      });
      if (res.ok) {
        onRefreshGame();
        fetchAllAdminData();
      } else {
        const err = await res.json().catch(() => ({}));
        showActionBanner(err.error || 'Failed to call number.');
      }
    } catch {
      showActionBanner('Network error calling number.');
    }
  };

  const handleToggleAutoCall = async (active: boolean) => {
    try {
      const res = await authFetch('/api/game/auto-call', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ active, intervalSeconds: game?.autoCallIntervalSeconds || 7 }),
      });
      if (res.ok) {
        onRefreshGame();
        fetchAllAdminData();
      } else {
        const err = await res.json().catch(() => ({}));
        showActionBanner(err.error || 'Failed to toggle auto caller.');
      }
    } catch {
      showActionBanner('Failed to toggle auto caller.');
    }
  };

  const handleOpenRegistration = async () => {
    const res = await authFetch('/api/game/registration/open', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to open registration.');
    }
    onRefreshGame();
    fetchAllAdminData();
  };

  const handleCloseRegistration = async () => {
    const res = await authFetch('/api/game/registration/close', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to close registration.');
    }
    onRefreshGame();
    fetchAllAdminData();
  };

  const handleStopGameRound = async () => {
    try {
      const res = await authFetch('/api/game/stop', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      if (res.ok) {
        onRefreshGame();
        fetchAllAdminData();
      } else {
        const err = await res.json().catch(() => ({}));
        showActionBanner(err.error || 'Failed to stop game round.');
      }
    } catch {
      showActionBanner('Network failure stopping game round.');
    }
  };

  const handleToggleRegistration = async (open: boolean) => {
    if (open) {
      await handleOpenRegistration();
    } else {
      await handleCloseRegistration();
    }
  };

  const handleCancelGame = async () => {
    try {
      const res = await authFetch('/api/game/cancel', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      if (res.ok) {
        onRefreshGame();
        fetchAllAdminData();
      } else {
        const err = await res.json().catch(() => ({}));
        showActionBanner(err.error || 'Failed to cancel game.');
      }
    } catch {
      showActionBanner('Failed to cancel game.');
    }
  };

  const handleResetGame = async (config?: any) => {
    const res = await authFetch('/api/game/reset', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(config || {}),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to reset game.');
    }
    onRefreshGame();
    fetchAllAdminData();
  };

  const handleSaveSetup = async (params: any) => {
    const res = await authFetch('/api/game/setup', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(params),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to save setup.');
    }
    onRefreshGame();
    fetchAllAdminData();
  };

  const handleBlockCard = async (cardId: string, reason: string) => {
    const res = await authFetch('/api/game/block-card', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ cardId, reason }),
    });
    if (res.ok) {
      onRefreshGame();
      fetchAllAdminData();
    }
  };

  const handleUnblockCard = async (cardId: string) => {
    const res = await authFetch('/api/game/unblock-card', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ cardId }),
    });
    if (res.ok) {
      onRefreshGame();
      fetchAllAdminData();
    }
  };

  const handleApproveClaim = async (claimId: string) => {
    try {
      const res = await authFetch('/api/admin/claims/approve', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ claimId }),
      });
      if (res.ok) {
        onRefreshGame();
        fetchAllAdminData();
      } else {
        const err = await res.json().catch(() => ({}));
        showActionBanner(err.error || 'Failed to approve claim.');
      }
    } catch {
      showActionBanner('Network failure approving claim.');
    }
  };

  const handleRejectClaim = async (claimId: string, reason: string, blockCard?: boolean) => {
    try {
      const res = await authFetch('/api/admin/claims/reject', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ claimId, reason, blockCard }),
      });
      if (res.ok) {
        onRefreshGame();
        fetchAllAdminData();
      } else {
        const err = await res.json().catch(() => ({}));
        showActionBanner(err.error || 'Failed to reject claim.');
      }
    } catch {
      showActionBanner('Network failure rejecting claim.');
    }
  };

  const handleConfirmWinner = async (claimId: string) => {
    try {
      const res = await authFetch('/api/admin/claims/confirm-winner', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ claimId }),
      });
      if (res.ok) {
        onRefreshGame();
        fetchAllAdminData();
      } else {
        const err = await res.json().catch(() => ({}));
        showActionBanner(err.error || 'Failed to confirm winner.');
      }
    } catch {
      showActionBanner('Network failure confirming winner.');
    }
  };

  const handleFinalizeGame = async () => {
    try {
      const res = await authFetch('/api/admin/game/finalize-winners', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      if (res.ok) {
        onRefreshGame();
        fetchAllAdminData();
      } else {
        const err = await res.json().catch(() => ({}));
        showActionBanner(err.error || 'Failed to finalize game.');
      }
    } catch {
      showActionBanner('Network failure finalizing game.');
    }
  };

  const handleResolveClaim = async (claimId: string, action: 'confirm' | 'reject' | 'approve', reason?: string, blockCard?: boolean) => {
    const res = await authFetch('/api/admin/claims/resolve', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ claimId, action, reason, blockCard }),
    });
    if (res.ok) {
      onRefreshGame();
      fetchAllAdminData();
    }
  };

  const handleUpdateSettings = async (newSettings: Partial<SystemSettings>) => {
    const res = await authFetch('/api/admin/settings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(newSettings),
    });
    if (res.ok) {
      fetchAllAdminData();
    }
  };

  const isSuspended = Boolean(game?.isServiceSuspended);
  const pendingClaimsCount = claims.filter(
    (c) => c.status === 'pending' || c.status === 'approved' || c.status === 'submitted' || c.status === 'under_verification'
  ).length;

  // Registered cards strictly linked to the current game's code, including blocked cards
  const blockedCardIdsInCurrentGame = new Set((game?.blockedCards || []).map((b) => b.cardId));
  const currentGameRegisteredCards = cards.filter((c) => {
    const isCurrentGame =
      (game?.gameCode && c.gameCode === game.gameCode) ||
      (game?.id && c.gameId === game.id);
    const isBlocked = blockedCardIdsInCurrentGame.has(c.id) || Boolean(c.isBlocked && isCurrentGame);
    return isCurrentGame && (c.isRegistered || isBlocked);
  });
  const registeredCardsCount = currentGameRegisteredCards.length;

  const currentGameTotalCards = cards.filter(
    (c) => (game?.gameCode && c.gameCode === game.gameCode) || (game?.id && c.gameId === game.id)
  );
  const totalCardsCount = currentGameTotalCards.length > 0 ? currentGameTotalCards.length : cards.length;

  const navigationItems = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'setup', label: 'Game Setup', icon: Settings },
    { id: 'live-control', label: 'Live Game Control', icon: PlaySquare, isLive: game?.status === 'in_progress' },
    { id: 'players-cards', label: 'Players & Cards', icon: Users, badge: cards.length },
    { id: 'claims', label: 'Claims & Monitoring', icon: AlertTriangle, alertBadge: pendingClaimsCount },
    { id: 'winners', label: 'Winners & Results', icon: Trophy, badge: game?.winners?.length || 0 },
    { id: 'history', label: 'Game History & Reports', icon: History },
  ];

  const adminNavItems = [
    { id: 'users', label: 'User Management', icon: UserCog, badge: players.length },
    ...(currentUser?.role === 'admin'
      ? [
          {
            id: 'wallet',
            label: 'Wallet Management',
            icon: Wallet,
            badge: adminAlertsUnreadCount > 0 ? adminAlertsUnreadCount : undefined,
            isAlertBadge: adminAlertsUnreadCount > 0,
          },
          { id: 'payment-settings', label: 'Payment Settings', icon: Landmark },
        ]
      : []),
    { id: 'settings', label: 'Settings & Host Permissions', icon: Shield },
    { id: 'audit-logs', label: 'Audit Logs', icon: FileText },
  ];

  const renderNavContent = () => (
    <div className="flex flex-col h-full bg-[#171717] text-neutral-300">
      {/* Brand Header */}
      <div className="h-16 px-4 border-b border-neutral-800 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-[#8a6e0b] text-white flex items-center justify-center font-display font-bold text-base shrink-0">
            B
          </div>
          {!isSidebarCollapsed && (
            <div className="min-w-0">
              <h1 className="font-display font-bold text-white text-sm tracking-tight leading-tight truncate">
                10:20 BINGO
              </h1>
              <span className="text-[11px] text-neutral-400 font-medium block truncate">
                Control Panel
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Navigation List */}
      <div className="flex-1 overflow-y-auto admin-scrollbar p-3 space-y-5">
        <div>
          {!isSidebarCollapsed && (
            <span className="text-[11px] font-display font-semibold text-neutral-400 px-3 mb-1.5 block">
              Operations
            </span>
          )}
          <nav className="space-y-1">
            {navigationItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <NavItem
                  key={item.id}
                  surface="dark"
                  active={isActive}
                  collapsed={isSidebarCollapsed}
                  icon={<Icon className="w-4 h-4" />}
                  title={item.label}
                  onClick={() => {
                    setActiveTab(item.id as AdminNavigationTab);
                    setIsMobileSidebarOpen(false);
                  }}
                  trailing={
                    <span className="flex items-center gap-1.5">
                      {item.isLive && (
                        <span className="text-[10px] font-mono font-semibold text-emerald-400">
                          LIVE
                        </span>
                      )}
                      {item.alertBadge !== undefined && item.alertBadge > 0 && (
                        <Badge variant="warning" size="sm">
                          {item.alertBadge}
                        </Badge>
                      )}
                      {item.badge !== undefined && item.badge > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-neutral-800 text-neutral-300 font-mono font-semibold text-[11px] tabular-nums">
                          {item.badge}
                        </span>
                      )}
                    </span>
                  }
                >
                  {item.label}
                </NavItem>
              );
            })}
          </nav>
        </div>

        <div>
          {!isSidebarCollapsed && (
            <span className="text-[11px] font-display font-semibold text-neutral-400 px-3 mb-1.5 block">
              Administration
            </span>
          )}
          <nav className="space-y-1">
            {adminNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <NavItem
                  key={item.id}
                  surface="dark"
                  active={isActive}
                  collapsed={isSidebarCollapsed}
                  icon={<Icon className="w-4 h-4" />}
                  title={item.label}
                  onClick={() => {
                    setActiveTab(item.id as AdminNavigationTab);
                    setIsMobileSidebarOpen(false);
                  }}
                  trailing={
                    item.badge !== undefined && item.badge > 0 ? (
                      (item as any).isAlertBadge ? (
                        <Badge variant="secondary" size="sm">
                          {item.badge}
                        </Badge>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded bg-neutral-800 text-neutral-300 font-mono font-semibold text-[11px] tabular-nums">
                          {item.badge}
                        </span>
                      )
                    ) : undefined
                  }
                >
                  {item.label}
                </NavItem>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Switch to Player App and Logout Buttons */}
      <div className="p-3 border-t border-neutral-800 space-y-2">
        <Button
          variant="neutral"
          size="sm"
          fullWidth
          onClick={onReturnToPlayerApp}
          leftIcon={<ExternalLink className="w-3.5 h-3.5" />}
          className="bg-neutral-800 border-neutral-700 text-white hover:bg-neutral-700"
        >
          {!isSidebarCollapsed ? 'View Player App' : undefined}
        </Button>
        {onLogout && (
          <Button
            variant="danger"
            size="sm"
            fullWidth
            onClick={onLogout}
            leftIcon={<LogOut className="w-3.5 h-3.5" />}
            title="Sign out of administrative account"
          >
            {!isSidebarCollapsed ? 'Sign Out' : undefined}
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] flex flex-col antialiased text-[var(--text-primary)]">
      {/* Mobile Sidebar Overlay */}
      {isMobileSidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#171717]/55 backdrop-blur-[2px]"
            onClick={() => setIsMobileSidebarOpen(false)}
          />
          <div className="relative w-64 max-w-xs h-full z-10 shadow-[var(--shadow-modal)]">
            {renderNavContent()}
          </div>
        </div>
      )}

      <div className="flex flex-1 overflow-hidden">
        {/* Desktop Collapsible Sidebar */}
        <aside
          className={`hidden lg:flex flex-col shrink-0 transition-all duration-150 border-r border-neutral-800 z-20 ${
            isSidebarCollapsed ? 'w-16' : 'w-64'
          }`}
        >
          {renderNavContent()}
        </aside>

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {/* Top Navigation Bar with Global Start/Stop Bingo Controls */}
          <header className="h-14 sm:h-16 bg-white border-b border-[#e5e5e3] px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 z-10 shrink-0 min-w-0">
            {/* Left: Mobile Toggle & Active Page Title / Breadcrumbs */}
            <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setIsMobileSidebarOpen(true)}
                aria-label="Open admin menu"
                className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center text-[#525250] hover:text-[#171717] hover:bg-[#ededed] rounded-lg cursor-pointer shrink-0 touch-manipulation"
              >
                <Menu className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
                aria-label={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                className="hidden lg:flex p-1.5 text-[#525250] hover:text-[#171717] rounded-lg hover:bg-[#ededed] transition-colors cursor-pointer shrink-0"
                title={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              >
                {isSidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
              </button>

              <span className="sm:hidden font-display font-bold text-xs text-[#171717] truncate capitalize">
                {activeTab.replace(/-/g, ' ')}
              </span>

              <div className="hidden sm:flex items-center gap-2 text-xs whitespace-nowrap min-w-0">
                <span className="text-[#737370]">Admin Console</span>
                <span className="text-[#d1d1ce]">/</span>
                <span className="font-display font-semibold text-[#171717] capitalize truncate">
                  {activeTab.replace(/-/g, ' ')}
                </span>
              </div>
            </div>

            {/* Right: Service Toggle, Status, Alerts, Return to Player App & Sign Out */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {isSuspended ? (
                <Button
                  variant="success"
                  size="xs"
                  loading={serviceActionLoading}
                  onClick={handleStartBingoService}
                  leftIcon={<Power className="w-3.5 h-3.5" />}
                  title="Restore Bingo platform services"
                  className="min-h-[36px] sm:min-h-[34px] sm:px-3 sm:text-xs"
                >
                  <span className="sm:hidden">Start</span>
                  <span className="hidden sm:inline">Start Bingo</span>
                </Button>
              ) : (
                <Button
                  variant="danger"
                  size="xs"
                  loading={serviceActionLoading}
                  onClick={handleStopBingoService}
                  leftIcon={<Power className="w-3.5 h-3.5" />}
                  title="Suspend Bingo platform activities"
                  className="min-h-[36px] sm:min-h-[34px] sm:px-3 sm:text-xs"
                >
                  <span className="sm:hidden">Stop</span>
                  <span className="hidden sm:inline">Stop Bingo</span>
                </Button>
              )}

              <Badge
                variant={isSuspended ? 'danger' : game?.status === 'in_progress' ? 'success' : 'neutral'}
                size="md"
                className="hidden lg:inline-flex capitalize"
              >
                {isSuspended ? 'Service Suspended' : game?.status?.replace(/_/g, ' ') || 'Ready'}
              </Badge>

              {isAdminUser && (
                <button
                  type="button"
                  onClick={() => {
                    setIsAdminAlertsModalOpen(true);
                    void fetchAdminNotifications();
                  }}
                  title="Financial Alerts & Admin Notifications"
                  aria-label="Financial Alerts"
                  className="relative min-h-[36px] sm:min-h-[34px] min-w-[36px] px-2 sm:px-3 rounded-lg bg-[#ededed] hover:bg-[#e5e5e3] border border-[#d1d1ce] text-[#171717] text-xs font-display font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 touch-manipulation"
                >
                  <Bell className="w-4 h-4 text-[#525250] shrink-0" />
                  <span className="hidden md:inline">Alerts</span>
                  {adminAlertsUnreadCount > 0 && (
                    <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#ba2961] text-white text-[10px] font-mono font-bold tabular-nums inline-flex items-center justify-center">
                      {adminAlertsUnreadCount > 99 ? '99+' : adminAlertsUnreadCount}
                    </span>
                  )}
                </button>
              )}

              <Button
                variant="primary"
                size="xs"
                onClick={onReturnToPlayerApp}
                aria-label="View Player App"
                title="View Player App"
                leftIcon={<ExternalLink className="w-3.5 h-3.5" />}
                className="min-h-[36px] sm:min-h-[34px] !px-2.5 sm:!px-3 sm:text-xs"
              >
                <span className="hidden md:inline">Player View</span>
              </Button>

              {onLogout && (
                <Button
                  variant="outline"
                  size="xs"
                  onClick={onLogout}
                  leftIcon={<LogOut className="w-3.5 h-3.5 text-[#dc2626]" />}
                  aria-label="Sign Out"
                  title="Sign out of administrative account"
                  className="hidden sm:inline-flex min-h-[34px] sm:px-3 sm:text-xs text-[#991b1b] border-[#fecaca] bg-[#fef2f2] hover:bg-[#fee2e2]"
                >
                  <span className="hidden md:inline">Sign Out</span>
                </Button>
              )}
            </div>
          </header>

          {/* Suspended Warning Banner */}
          {isSuspended && (
            <div className="bg-[#dc2626] text-white px-4 py-2 text-xs font-medium flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertOctagon className="w-4 h-4 shrink-0" />
                <span>Bingo Platform Suspended: No gameplay, registrations, or claims are currently permitted.</span>
              </div>
              <Button
                variant="outline"
                size="xs"
                onClick={handleStartBingoService}
                className="bg-white text-[#991b1b] border-transparent hover:bg-[#fef2f2]"
              >
                Resume Service
              </Button>
            </div>
          )}

          {actionBanner && (
            <div
              role="alert"
              className={`px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-2 border-b ${
                actionBanner.type === 'error'
                  ? 'bg-[#fef2f2] border-[#fecaca] text-[#991b1b]'
                  : 'bg-[#f0fdf4] border-[#bbf7d0] text-[#166534]'
              }`}
            >
              <span>{actionBanner.text}</span>
              <button
                type="button"
                onClick={() => setActionBanner(null)}
                className="px-2 py-0.5 rounded hover:bg-black/5 cursor-pointer font-semibold"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Tab Viewport */}
          <main className="flex-1 overflow-y-auto admin-scrollbar p-4 sm:p-6 lg:p-8">
            <Suspense
              fallback={
                <div className="p-8 text-center text-xs text-[#737370] bg-white rounded-xl border border-[#e5e5e3]">
                  Loading module...
                </div>
              }
            >
              {activeTab === 'overview' && (
                <OverviewTab
                  game={game}
                  auditLogs={auditLogs}
                  registeredCardsCount={registeredCardsCount}
                  totalCardsCount={totalCardsCount}
                  pendingClaimsCount={pendingClaimsCount}
                  onNavigate={(t) => setActiveTab(t)}
                  onStartGame={handleStartGame}
                  onPauseGame={handlePauseGame}
                  onResumeGame={handleResumeGame}
                  onStopGameRound={handleStopGameRound}
                  onOpenRegistration={handleOpenRegistration}
                  onCloseRegistration={handleCloseRegistration}
                  onCallNumber={() => handleCallNumber()}
                  onToggleAutoCall={handleToggleAutoCall}
                  onToggleRegistration={handleToggleRegistration}
                  onResetGame={() => handleResetGame()}
                  countdownSeconds={countdownSeconds}
                  claimWindowSeconds={claimWindowSeconds}
                />
              )}

              {activeTab === 'setup' && (
                <GameSetupTab
                  game={game}
                  onSaveSetup={handleSaveSetup}
                  onResetGame={handleResetGame}
                  onOpenRegistration={handleOpenRegistration}
                  onCloseRegistration={handleCloseRegistration}
                />
              )}

              {activeTab === 'live-control' && (
                <LiveGameControlTab
                  game={game}
                  countdownSeconds={countdownSeconds}
                  claimWindowSeconds={claimWindowSeconds}
                  onStartGame={handleStartGame}
                  onPauseGame={handlePauseGame}
                  onResumeGame={handleResumeGame}
                  onStopGameRound={handleStopGameRound}
                  onOpenRegistration={handleOpenRegistration}
                  onCloseRegistration={handleCloseRegistration}
                  onCallNumber={handleCallNumber}
                  onToggleAutoCall={handleToggleAutoCall}
                  onCancelGame={handleCancelGame}
                  onResetGame={handleResetGame}
                />
              )}

              {activeTab === 'users' && (
                <UserManagementTab
                  users={players}
                  currentUser={currentUser}
                  onRefresh={fetchAllAdminData}
                />
              )}

              {activeTab === 'players-cards' && (
                <PlayersCardsTab
                  players={players}
                  cards={cards}
                  onInspectCard={(card) => setInspectingCard(card)}
                  onBlockCard={(cardId) => setBlockingCardId(cardId)}
                  onUnblockCard={handleUnblockCard}
                  onRefresh={fetchAllAdminData}
                />
              )}

              {activeTab === 'claims' && (
                <ClaimsMonitoringTab
                  claims={claims}
                  game={game}
                  onApproveClaim={handleApproveClaim}
                  onRejectClaim={handleRejectClaim}
                  onConfirmWinner={handleConfirmWinner}
                  onFinalizeGame={handleFinalizeGame}
                  onResolveClaim={handleResolveClaim}
                  claimWindowSeconds={claimWindowSeconds}
                  onInspectCard={(cardId) => {
                    const card = cards.find((c) => c.id === cardId);
                    if (card) setInspectingCard(card);
                  }}
                />
              )}

              {activeTab === 'winners' && (
                <WinnersResultsTab
                  winners={game?.winners || []}
                  totalPrizePool={game?.totalPrizePool || 0}
                  onInspectWinnerCard={(w) => setInspectingWinner(w)}
                  onExportCertificate={(w) => setCertWinner(w)}
                />
              )}

              {activeTab === 'history' && (
                <GameHistoryTab
                  history={history}
                  onViewRecap={(h) => setRecapGame(h)}
                />
              )}

              {activeTab === 'wallet' && currentUser?.role === 'admin' && (
                <WalletManagementTab
                  currentUser={currentUser}
                  onRefreshParent={() => {
                    fetchAllAdminData();
                    onRefreshGame();
                    void fetchAdminNotifications();
                  }}
                  adminNotifications={adminAlerts}
                  adminUnreadCount={adminAlertsUnreadCount}
                  adminNotificationsLoading={adminAlertsLoading}
                  onRefreshNotifications={() => void fetchAdminNotifications()}
                  onMarkNotificationRead={(id) => void handleMarkAdminAlertRead(id)}
                  onMarkAllNotificationsRead={() => void handleMarkAllAdminAlertsRead()}
                  requestedSubTab={walletRequestedSubTab}
                  onClearRequestedSubTab={() => setWalletRequestedSubTab(null)}
                />
              )}

              {activeTab === 'payment-settings' && (
                <PaymentSettingsTab currentUser={currentUser} />
              )}

              {activeTab === 'settings' && (
                <SettingsPermissionsTab
                  settings={systemSettings}
                  onUpdateSettings={handleUpdateSettings}
                  currentUser={currentUser}
                />
              )}

              {activeTab === 'audit-logs' && (
                <AuditLogsTab logs={auditLogs} />
              )}
            </Suspense>
          </main>
        </div>
      </div>

      {/* Admin Modals (Lazily loaded when triggered) */}
      <Suspense fallback={null}>
        {inspectingCard && (
          <CardInspectModal
            card={inspectingCard}
            calledNumbers={game?.calledNumbers || []}
            onClose={() => setInspectingCard(null)}
            onBlockCard={(cardId) => handleBlockCard(cardId, 'Administrative action')}
            onUnblockCard={(cardId) => handleUnblockCard(cardId)}
          />
        )}

        {blockingCardId && (
          <BlockCardModal
            cardId={blockingCardId}
            isOpen={Boolean(blockingCardId)}
            onClose={() => setBlockingCardId(null)}
            onConfirmBlock={(cardId, reason) => {
              handleBlockCard(cardId, reason);
              setBlockingCardId(null);
            }}
          />
        )}

        {recapGame && (
          <GameRecapModal
            game={recapGame}
            isOpen={Boolean(recapGame)}
            onClose={() => setRecapGame(null)}
          />
        )}

        {certWinner && (
          <CertificateExportModal
            winner={certWinner}
            isOpen={Boolean(certWinner)}
            onClose={() => setCertWinner(null)}
          />
        )}

        {inspectingWinner && (
          <WinnerCardModal
            winner={inspectingWinner}
            onClose={() => setInspectingWinner(null)}
          />
        )}
      </Suspense>

      {/* Admin Financial Alerts Notification Center Modal */}
      {isAdminUser && isAdminAlertsModalOpen && (
        <Dialog
          isOpen={isAdminAlertsModalOpen}
          onClose={() => setIsAdminAlertsModalOpen(false)}
          size="xl"
          title="Admin Financial Alerts Center"
          headerIcon={<Bell className="w-4 h-4" />}
        >
          <div className="p-4 sm:p-5 bg-[var(--bg-canvas)]">
            <Suspense fallback={<div className="p-6 text-center text-xs text-[#737370]">Loading alerts...</div>}>
              <AdminNotificationsSection
                notifications={adminAlerts}
                unreadCount={adminAlertsUnreadCount}
                loading={adminAlertsLoading}
                onRefresh={() => void fetchAdminNotifications()}
                onMarkRead={(id) => void handleMarkAdminAlertRead(id)}
                onMarkAllRead={() => void handleMarkAllAdminAlertsRead()}
                onNavigateWalletSubTab={(target) => {
                  setIsAdminAlertsModalOpen(false);
                  setActiveTab('wallet');
                  setWalletRequestedSubTab(target);
                }}
              />
            </Suspense>
          </div>
        </Dialog>
      )}
    </div>
  );
}
