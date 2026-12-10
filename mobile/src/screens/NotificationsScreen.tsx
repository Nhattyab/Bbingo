import React, { useMemo, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Bell, BellRing, CheckCheck } from 'lucide-react-native';
import { useGame } from '../context/GameContext';
import { registerDevicePushTokenWithBackend } from '../services/pushNotifications';
import { COLORS, RADII } from '../theme/tokens';
import { Badge, type BadgeTone } from '../components/Badge';

export const NotificationsScreen: React.FC = () => {
  const {
    notifications,
    unreadNotificationsCount,
    markNotificationRead,
    markAllNotificationsRead,
    refreshNotifications,
  } = useGame();

  const [unreadOnly, setUnreadOnly] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [pushStatus, setPushStatus] = useState<string | null>(null);

  const visibleList = useMemo(() => {
    if (!unreadOnly) return notifications;
    return notifications.filter((n) => !n.isRead);
  }, [notifications, unreadOnly]);

  const onRefresh = async () => {
    setRefreshing(true);
    await refreshNotifications();
    setRefreshing(false);
  };

  const handleEnablePush = async () => {
    const res = await registerDevicePushTokenWithBackend();
    if (res.expoPushToken) {
      setPushStatus('Remote push notifications enabled on this device.');
    } else if (res.granted) {
      setPushStatus(res.reason || 'Local alerts enabled.');
    } else {
      setPushStatus(res.reason || 'Notification permission declined.');
    }
  };

  const severityTone = (sev: string): BadgeTone => {
    if (sev === 'success') return 'success';
    if (sev === 'warning') return 'warning';
    if (sev === 'error') return 'danger';
    return 'primary';
  };

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.navy} />
      }
    >
      {/* Top Action Bar */}
      <View style={styles.toolbar}>
        <View style={styles.filterGroup}>
          <TouchableOpacity
            onPress={() => setUnreadOnly(false)}
            style={[styles.pill, !unreadOnly && styles.pillActive]}
          >
            <Text style={[styles.pillText, !unreadOnly && styles.pillTextActive]}>
              All ({notifications.length})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setUnreadOnly(true)}
            style={[styles.pill, unreadOnly && styles.pillActive]}
          >
            <Text style={[styles.pillText, unreadOnly && styles.pillTextActive]}>
              Unread ({unreadNotificationsCount})
            </Text>
          </TouchableOpacity>
        </View>

        {unreadNotificationsCount > 0 && (
          <TouchableOpacity
            onPress={() => void markAllNotificationsRead()}
            style={styles.markAllBtn}
          >
            <CheckCheck size={14} color={COLORS.navy} />
            <Text style={styles.markAllText}>Mark All Read</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Push Notifications Setup Card */}
      <View style={styles.pushBanner}>
        <View style={styles.pushLeft}>
          <BellRing size={18} color={COLORS.tealDark} />
          <View style={{ flex: 1 }}>
            <Text style={styles.pushTitle}>Real-Time Mobile Alerts</Text>
            <Text style={styles.pushSub}>
              {pushStatus ||
                'Receive instant alerts for deposits, withdrawals, game starts, and Bingo wins.'}
            </Text>
          </View>
        </View>
        <TouchableOpacity onPress={() => void handleEnablePush()} style={styles.pushBtn}>
          <Text style={styles.pushBtnText}>Enable</Text>
        </TouchableOpacity>
      </View>

      {visibleList.length === 0 ? (
        <View style={styles.emptyBox}>
          <Bell size={26} color={COLORS.textSubtle} />
          <Text style={styles.emptyTitle}>
            {unreadOnly ? 'No Unread Notifications' : 'No Notifications Yet'}
          </Text>
          <Text style={styles.emptySub}>
            Financial updates and live Bingo events will appear here automatically.
          </Text>
        </View>
      ) : (
        visibleList.map((ntf) => (
          <TouchableOpacity
            key={ntf.id}
            activeOpacity={0.75}
            onPress={() => {
              if (!ntf.isRead) void markNotificationRead(ntf.id);
            }}
            style={[styles.card, !ntf.isRead && styles.cardUnread]}
          >
            <View style={styles.cardHeader}>
              <Badge label={ntf.category} tone={severityTone(ntf.severity)} />
              <Text style={styles.timeText}>
                {new Date(ntf.createdAt).toLocaleString([], {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </Text>
            </View>
            <Text style={styles.title}>{ntf.title}</Text>
            <Text style={styles.body}>{ntf.message}</Text>
            {typeof ntf.amountETB === 'number' && (
              <Text style={styles.amount}>{ntf.amountETB.toFixed(2)} ETB</Text>
            )}
          </TouchableOpacity>
        ))
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 12, gap: 10, paddingBottom: 28 },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  filterGroup: { flexDirection: 'row', gap: 6 },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  pillActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  pillText: { fontSize: 12, fontWeight: '700', color: COLORS.textMuted },
  pillTextActive: { color: COLORS.white },
  markAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: RADII.md,
    backgroundColor: COLORS.blueTint,
    borderWidth: 1,
    borderColor: COLORS.blueBorder,
  },
  markAllText: { fontSize: 11, fontWeight: '800', color: COLORS.navy },
  pushBanner: {
    backgroundColor: COLORS.tealTint,
    borderWidth: 1,
    borderColor: COLORS.tealBorder,
    borderRadius: RADII.lg,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  pushLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  pushTitle: { fontSize: 13, fontWeight: '800', color: COLORS.navy },
  pushSub: { fontSize: 11, color: COLORS.tealDark, marginTop: 2 },
  pushBtn: {
    backgroundColor: COLORS.navy,
    borderRadius: RADII.sm,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  pushBtnText: { color: COLORS.white, fontSize: 12, fontWeight: '800' },
  emptyBox: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 28,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  emptySub: { fontSize: 12, color: COLORS.textSubtle, textAlign: 'center' },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    gap: 6,
  },
  cardUnread: {
    borderColor: COLORS.teal,
    backgroundColor: '#FAFFFE',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  timeText: { fontSize: 11, color: COLORS.textSubtle },
  title: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  body: { fontSize: 12, color: COLORS.textMuted, lineHeight: 17 },
  amount: { fontSize: 13, fontWeight: '800', color: COLORS.tealDark },
});
