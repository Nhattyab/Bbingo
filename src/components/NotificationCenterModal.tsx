import React, { useMemo, useState } from 'react';
import {
  Bell,
  Check,
  CheckCheck,
  RefreshCw,
  ArrowDownLeft,
  ArrowUpRight,
  Trophy,
  SlidersHorizontal,
  ShieldAlert,
  Wallet,
} from 'lucide-react';
import type { FinancialNotification, NotificationCategory } from '../types/wallet';
import { Badge, Button, Dialog, DialogBody } from './ui';
import type { BadgeRole } from '../design-system/tokens';

interface NotificationCenterModalProps {
  isOpen: boolean;
  onClose: () => void;
  notifications: FinancialNotification[];
  unreadCount: number;
  loading?: boolean;
  error?: string | null;
  onRefresh: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onOpenWallet?: () => void;
}

type PlayerFilterTab = 'ALL' | 'UNREAD' | NotificationCategory;

function formatTimestamp(ts: number): string {
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function getCategoryMeta(category: NotificationCategory) {
  switch (category) {
    case 'DEPOSIT':
      return {
        label: 'Deposit',
        icon: ArrowDownLeft,
        cls: 'bg-[#F0FDF4] text-[#166534] border-[#BBF7D0]',
      };
    case 'WITHDRAWAL':
      return {
        label: 'Withdrawal',
        icon: ArrowUpRight,
        cls: 'bg-[#eff6ff] text-[#172554] border-[#bfdbfe]',
      };
    case 'PRIZE':
      return {
        label: 'Prize Payout',
        icon: Trophy,
        cls: 'bg-[#f0fdfa] text-[#0f766e] border-[#99f6e4]',
      };
    case 'ADJUSTMENT':
      return {
        label: 'Adjustment',
        icon: SlidersHorizontal,
        cls: 'bg-[#f5f3ff] text-[#5b21b6] border-[#ddd6fe]',
      };
    default:
      return {
        label: 'Account',
        icon: ShieldAlert,
        cls: 'bg-[#F1F5F9] text-[#0F172A] border-[#CBD5E1]',
      };
  }
}

function getSeverityBadge(severity: FinancialNotification['severity']): {
  label: string;
  variant: BadgeRole;
} {
  switch (severity) {
    case 'success':
      return { label: 'Completed', variant: 'success' };
    case 'warning':
      return { label: 'Attention', variant: 'warning' };
    case 'critical':
      return { label: 'Action Required', variant: 'danger' };
    default:
      return { label: 'Update', variant: 'neutral' };
  }
}

export const NotificationCenterModal: React.FC<NotificationCenterModalProps> = ({
  isOpen,
  onClose,
  notifications,
  unreadCount,
  loading = false,
  error = null,
  onRefresh,
  onMarkRead,
  onMarkAllRead,
  onOpenWallet,
}) => {
  const [activeFilter, setActiveFilter] = useState<PlayerFilterTab>('ALL');

  const filtered = useMemo(() => {
    return notifications.filter((n) => {
      if (activeFilter === 'UNREAD') return !n.isRead;
      if (activeFilter === 'ALL') return true;
      return n.category === activeFilter;
    });
  }, [notifications, activeFilter]);

  const filterTabs: Array<{ id: PlayerFilterTab; label: string }> = [
    { id: 'ALL', label: `All (${notifications.length})` },
    { id: 'UNREAD', label: `Unread (${unreadCount})` },
    { id: 'DEPOSIT', label: 'Deposits' },
    { id: 'WITHDRAWAL', label: 'Withdrawals' },
    { id: 'PRIZE', label: 'Prizes' },
    { id: 'ADJUSTMENT', label: 'Adjustments' },
  ];

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      title={
        <span className="inline-flex items-center gap-2">
          <span>Notifications & Wallet Alerts</span>
          {unreadCount > 0 && (
            <Badge variant="secondary" size="sm">
              {unreadCount} unread
            </Badge>
          )}
        </span>
      }
      subtitle="Deposit, withdrawal, prize payout, and wallet balance updates"
      headerIcon={<Bell className="w-4 h-4" />}
    >
      {/* Toolbar */}
      <div className="px-4 sm:px-5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {filterTabs.map((tab) => {
            const active = activeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveFilter(tab.id)}
                className={`min-h-[30px] px-2.5 py-1 rounded-md text-xs font-display font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#172554] text-white'
                    : 'bg-white text-[#475569] border border-[#E2E8F0] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="xs"
            onClick={onRefresh}
            title="Refresh notifications"
            aria-label="Refresh notifications"
            className="!px-2"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </Button>
          {onOpenWallet && (
            <Button
              variant="neutral"
              size="xs"
              leftIcon={<Wallet className="w-3.5 h-3.5 text-[#14B8A6]" />}
              onClick={() => {
                onClose();
                onOpenWallet();
              }}
            >
              Wallet
            </Button>
          )}
          <Button
            variant="primary"
            size="xs"
            disabled={unreadCount === 0}
            onClick={onMarkAllRead}
            leftIcon={<CheckCheck className="w-3.5 h-3.5" />}
          >
            Mark all read
          </Button>
        </div>
      </div>

      {error && (
        <div className="mx-4 mt-3 p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-xs font-medium">
          {error}
        </div>
      )}

      <DialogBody className="space-y-2.5 bg-[#F8FAFC]">
        {loading && notifications.length === 0 ? (
          <div className="py-12 text-center text-xs font-medium text-[#64748B]">
            Loading your notifications...
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <div className="w-11 h-11 rounded-xl bg-[#F1F5F9] text-[#64748B] flex items-center justify-center mx-auto">
              <Bell className="w-5 h-5" />
            </div>
            <p className="font-display text-sm font-bold text-[#0F172A]">
              {activeFilter === 'UNREAD' ? 'All caught up!' : 'No notifications yet'}
            </p>
            <p className="text-xs text-[#64748B] max-w-sm mx-auto">
              Deposits, withdrawal updates, Bingo prize payouts, and balance adjustments will appear here automatically.
            </p>
          </div>
        ) : (
          filtered.map((item) => {
            const cat = getCategoryMeta(item.category);
            const sev = getSeverityBadge(item.severity);
            const Icon = cat.icon;
            return (
              <div
                key={item.id}
                onClick={() => {
                  if (!item.isRead) onMarkRead(item.id);
                }}
                className={`p-3.5 rounded-xl border transition-colors ${
                  item.isRead
                    ? 'bg-white border-[#E2E8F0]'
                    : 'bg-[#f5f3ff] border-[#ddd6fe] cursor-pointer'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${cat.cls}`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-display text-xs font-bold text-[#0F172A]">
                          {item.title}
                        </span>
                        <Badge variant={sev.variant} size="sm">
                          {sev.label}
                        </Badge>
                        {!item.isRead && (
                          <Badge variant="secondary" size="sm">
                            Unread
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-[#475569] leading-relaxed break-words">
                        {item.message}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#64748B]">
                        <span>{formatTimestamp(item.createdAt)}</span>
                        <span className="font-medium text-[#475569]">{cat.label}</span>
                        {item.referenceId && (
                          <span className="font-mono text-[10px] bg-[#F1F5F9] px-1.5 py-0.5 rounded text-[#0F172A]">
                            Ref: {item.referenceId}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    {item.amountETB !== null && item.amountETB !== undefined && (
                      <span className="font-mono tabular-nums text-xs font-bold text-[#0F172A]">
                        {item.amountETB.toFixed(2)} ETB
                      </span>
                    )}
                    {!item.isRead ? (
                      <Button
                        variant="outline"
                        size="xs"
                        leftIcon={<Check className="w-3 h-3" />}
                        onClick={(e) => {
                          e.stopPropagation();
                          onMarkRead(item.id);
                        }}
                      >
                        Mark read
                      </Button>
                    ) : (
                      <span className="text-[10px] font-medium text-[#64748B]">Read</span>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </DialogBody>
    </Dialog>
  );
};
