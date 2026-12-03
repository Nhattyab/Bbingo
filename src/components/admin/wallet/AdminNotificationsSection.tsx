import React, { useMemo, useState } from 'react';
import {
  Bell,
  Check,
  CheckCheck,
  RefreshCw,
  Search,
  ShieldAlert,
  ArrowDownLeft,
  ArrowUpRight,
  Scale,
  AlertTriangle,
  ExternalLink,
} from 'lucide-react';
import type { FinancialNotification, NotificationCategory } from '../../../types/wallet';
import { Badge, Button, Card, Input, Select } from '../../ui';

export type WalletAlertTargetSubTab =
  | 'overview'
  | 'deposits'
  | 'withdrawals'
  | 'fraud';

interface AdminNotificationsSectionProps {
  notifications: FinancialNotification[];
  unreadCount: number;
  loading?: boolean;
  onRefresh: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onNavigateWalletSubTab?: (subTab: WalletAlertTargetSubTab) => void;
}

function formatDateTime(ts: number): string {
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

function categoryConfig(category: NotificationCategory) {
  switch (category) {
    case 'DEPOSIT':
      return {
        label: 'Deposit',
        icon: ArrowDownLeft,
        iconCls: 'bg-[#f0fdf4] text-[#15803d] border-[#bbf7d0]',
        targetSubTab: 'deposits' as WalletAlertTargetSubTab,
        actionLabel: 'Inspect Deposits',
      };
    case 'WITHDRAWAL':
      return {
        label: 'Withdrawal',
        icon: ArrowUpRight,
        iconCls: 'bg-[#faf6e8] text-[#8a6e0b] border-[#e5d8a7]',
        targetSubTab: 'withdrawals' as WalletAlertTargetSubTab,
        actionLabel: 'Inspect Withdrawals',
      };
    case 'FRAUD_ALERT':
      return {
        label: 'Fraud / Risk',
        icon: ShieldAlert,
        iconCls: 'bg-[#fef2f2] text-[#dc2626] border-[#fecaca]',
        targetSubTab: 'fraud' as WalletAlertTargetSubTab,
        actionLabel: 'Open Fraud Center',
      };
    case 'RECONCILIATION':
      return {
        label: 'Reconciliation',
        icon: Scale,
        iconCls: 'bg-[#fffbeb] text-[#b45309] border-[#fde68a]',
        targetSubTab: 'overview' as WalletAlertTargetSubTab,
        actionLabel: 'View Reconciliation',
      };
    default:
      return {
        label: 'System Alert',
        icon: AlertTriangle,
        iconCls: 'bg-[#ededed] text-[#525250] border-[#d4d4d4]',
        targetSubTab: 'overview' as WalletAlertTargetSubTab,
        actionLabel: 'View Overview',
      };
  }
}

function severityBadge(severity: FinancialNotification['severity']): {
  label: string;
  variant: 'danger' | 'warning' | 'success' | 'neutral';
} {
  switch (severity) {
    case 'critical':
      return { label: 'Critical', variant: 'danger' };
    case 'warning':
      return { label: 'Warning', variant: 'warning' };
    case 'success':
      return { label: 'Confirmed', variant: 'success' };
    default:
      return { label: 'Notice', variant: 'neutral' };
  }
}

export const AdminNotificationsSection: React.FC<AdminNotificationsSectionProps> = ({
  notifications,
  unreadCount,
  loading = false,
  onRefresh,
  onMarkRead,
  onMarkAllRead,
  onNavigateWalletSubTab,
}) => {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | NotificationCategory>('ALL');
  const [severityFilter, setSeverityFilter] = useState<'ALL' | 'critical' | 'warning' | 'info'>('ALL');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notifications.filter((n) => {
      if (unreadOnly && n.isRead) return false;
      if (categoryFilter !== 'ALL' && n.category !== categoryFilter) return false;
      if (severityFilter !== 'ALL' && n.severity !== severityFilter) return false;
      if (q) {
        const hay = `${n.title} ${n.message} ${n.eventType} ${n.referenceId || ''} ${n.relatedEntityId || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [notifications, unreadOnly, categoryFilter, severityFilter, search]);

  const criticalUnreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead && n.severity === 'critical').length,
    [notifications]
  );

  return (
    <div className="space-y-4">
      <Card padding="sm" className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-lg bg-[#faf6e8] border border-[#e5d8a7] text-[#8a6e0b] flex items-center justify-center shrink-0">
            <Bell className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-sm sm:text-base font-bold text-[#171717]">
                Financial Alerts &amp; Operations Feed
              </h3>
              <Badge variant="neutral">{unreadCount} unread</Badge>
              {criticalUnreadCount > 0 && (
                <Badge variant="danger">{criticalUnreadCount} critical</Badge>
              )}
            </div>
            <p className="text-xs text-[#525250] mt-0.5">
              Deposit verification failures, duplicate reference attempts, new withdrawals, payment errors, and reconciliation alerts
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="neutral"
            size="xs"
            onClick={onRefresh}
            leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
          >
            Refresh
          </Button>
          <Button
            variant="primary"
            size="xs"
            onClick={onMarkAllRead}
            disabled={unreadCount === 0}
            leftIcon={<CheckCheck className="w-3.5 h-3.5" />}
          >
            Mark all read
          </Button>
        </div>
      </Card>

      <Card padding="sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-center">
          <div className="lg:col-span-2">
            <Input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reference, player ID, deposit, withdrawal..."
              leftAddon={<Search className="w-4 h-4" />}
            />
          </div>

          <Select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | NotificationCategory)}
            aria-label="Filter notifications by category"
            options={[
              { value: 'ALL', label: 'All Categories' },
              { value: 'DEPOSIT', label: 'Deposits' },
              { value: 'WITHDRAWAL', label: 'Withdrawals' },
              { value: 'FRAUD_ALERT', label: 'Fraud & Suspicious' },
              { value: 'RECONCILIATION', label: 'Reconciliation' },
            ]}
          />

          <Select
            value={severityFilter}
            onChange={(e) =>
              setSeverityFilter(e.target.value as 'ALL' | 'critical' | 'warning' | 'info')
            }
            aria-label="Filter notifications by severity"
            options={[
              { value: 'ALL', label: 'All Severities' },
              { value: 'critical', label: 'Critical' },
              { value: 'warning', label: 'Warning' },
              { value: 'info', label: 'Notice' },
            ]}
          />

          <Button
            variant={unreadOnly ? 'primary' : 'outline'}
            size="sm"
            fullWidth
            onClick={() => setUnreadOnly((v) => !v)}
          >
            Unread Only ({unreadCount})
          </Button>
        </div>
      </Card>

      <div className="space-y-2.5">
        {loading && notifications.length === 0 ? (
          <Card padding="lg" className="text-center text-xs font-semibold text-[#525250]">
            Loading financial alerts...
          </Card>
        ) : filtered.length === 0 ? (
          <Card padding="lg" className="text-center space-y-1.5">
            <p className="font-display text-sm font-bold text-[#171717]">No matching financial alerts</p>
            <p className="text-xs text-[#525250]">
              {unreadOnly
                ? 'No unread alerts right now.'
                : 'New deposits, verification failures, fraud alerts, withdrawals, and reconciliation discrepancies appear here automatically.'}
            </p>
          </Card>
        ) : (
          filtered.map((alert) => {
            const cat = categoryConfig(alert.category);
            const sev = severityBadge(alert.severity);
            const Icon = cat.icon;
            return (
              <Card
                key={alert.id}
                padding="sm"
                className={
                  alert.isRead
                    ? 'bg-white border-[#e5e5e3]'
                    : 'bg-[#faf6e8]/55 border-[#e5d8a7]'
                }
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${cat.iconCls}`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-display text-xs sm:text-sm font-bold text-[#171717]">
                          {alert.title}
                        </span>
                        <Badge variant={sev.variant}>{sev.label}</Badge>
                        <Badge variant="neutral">{cat.label}</Badge>
                        {!alert.isRead && <Badge variant="primary">Unread</Badge>}
                      </div>

                      <p className="text-xs text-[#525250] leading-relaxed break-words">
                        {alert.message}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#737370]">
                        <span className="font-mono tabular-nums">{formatDateTime(alert.createdAt)}</span>
                        {alert.referenceId && (
                          <span className="font-mono bg-[#ededed] px-1.5 py-0.5 rounded text-[#171717] text-[10px]">
                            Ref: {alert.referenceId}
                          </span>
                        )}
                        {alert.relatedEntityId && alert.relatedEntityId !== alert.referenceId && (
                          <span className="font-mono text-[10px] text-[#737370]">
                            ID: {alert.relatedEntityId}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#e5e5e3]">
                    {alert.amountETB !== null && alert.amountETB !== undefined && (
                      <span className="font-mono tabular-nums text-xs sm:text-sm font-bold text-[#171717]">
                        {alert.amountETB.toFixed(2)} ETB
                      </span>
                    )}
                    <div className="flex items-center gap-1.5">
                      {onNavigateWalletSubTab && (
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => onNavigateWalletSubTab(cat.targetSubTab)}
                          rightIcon={<ExternalLink className="w-3 h-3" />}
                        >
                          {cat.actionLabel}
                        </Button>
                      )}
                      {!alert.isRead ? (
                        <Button
                          variant="primary"
                          size="xs"
                          onClick={() => onMarkRead(alert.id)}
                          leftIcon={<Check className="w-3 h-3" />}
                        >
                          Mark read
                        </Button>
                      ) : (
                        <span className="text-[11px] font-medium text-[#737370] px-1.5">Read</span>
                      )}
                    </div>
                  </div>
                </div>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
};
