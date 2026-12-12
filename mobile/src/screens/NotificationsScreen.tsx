import React, { useMemo, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bell, BellRing, CheckCheck } from 'lucide-react-native';
import { useGame } from '../context/GameContext';
import { useLanguage } from '../context/LanguageContext';
import { registerDevicePushTokenWithBackend } from '../services/pushNotifications';
import { getThemePalette, RADII, SHADOWS } from '../theme/tokens';
import { Badge, type BadgeTone } from '../components/Badge';
import { SubScreenHeader } from '../components/SubScreenHeader';

export const NotificationsScreen: React.FC = () => {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { t } = useLanguage();
  const {
    notifications,
    unreadNotificationsCount,
    preferences,
    markNotificationRead,
    markAllNotificationsRead,
    refreshNotifications,
  } = useGame();

  const themeMode = preferences.themeMode;
  const palette = getThemePalette(themeMode);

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
    <View style={[styles.root, { backgroundColor: palette.bg }]}>
      <SubScreenHeader
        title={t.notifications}
        subtitle={`${unreadNotificationsCount} unread alerts`}
        themeMode={themeMode}
        onBack={() => navigation.goBack()}
      />

      <ScrollView
        style={styles.flexOne}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(28, insets.bottom + 20) },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={palette.royal}
          />
        }
      >
        {/* Top Action Bar */}
        <View style={styles.toolbar}>
          <View style={styles.filterGroup}>
            <TouchableOpacity
              onPress={() => setUnreadOnly(false)}
              style={[
                styles.pill,
                {
                  backgroundColor: !unreadOnly ? palette.royal : palette.surface,
                  borderColor: !unreadOnly ? palette.royal : palette.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.pillText,
                  { color: !unreadOnly ? '#FFFFFF' : palette.textMuted },
                ]}
              >
                All ({notifications.length})
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setUnreadOnly(true)}
              style={[
                styles.pill,
                {
                  backgroundColor: unreadOnly ? palette.royal : palette.surface,
                  borderColor: unreadOnly ? palette.royal : palette.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.pillText,
                  { color: unreadOnly ? '#FFFFFF' : palette.textMuted },
                ]}
              >
                Unread ({unreadNotificationsCount})
              </Text>
            </TouchableOpacity>
          </View>

          {unreadNotificationsCount > 0 && (
            <TouchableOpacity
              onPress={() => void markAllNotificationsRead()}
              style={[
                styles.markAllBtn,
                { backgroundColor: palette.violetTint, borderColor: palette.violetBorder },
              ]}
            >
              <CheckCheck size={14} color={palette.violet} />
              <Text style={[styles.markAllText, { color: palette.violet }]}>Mark All Read</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Push Notifications Setup Card */}
        <View
          style={[
            styles.pushBanner,
            { backgroundColor: palette.tealTint, borderColor: palette.tealBorder },
          ]}
        >
          <View style={styles.pushLeft}>
            <BellRing size={18} color={palette.tealDark} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.pushTitle, { color: palette.text }]}>
                Real-Time Mobile Alerts
              </Text>
              <Text style={[styles.pushSub, { color: palette.tealDark }]}>
                {pushStatus ||
                  'Receive instant alerts for deposits, withdrawals, game starts, and Bingo wins.'}
              </Text>
            </View>
          </View>
          <TouchableOpacity
            onPress={() => void handleEnablePush()}
            style={[styles.pushBtn, { backgroundColor: palette.royal }]}
          >
            <Text style={styles.pushBtnText}>Enable</Text>
          </TouchableOpacity>
        </View>

        {visibleList.length === 0 ? (
          <View
            style={[
              styles.emptyBox,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Bell size={26} color={palette.textSubtle} />
            <Text style={[styles.emptyTitle, { color: palette.text }]}>
              {unreadOnly ? 'No Unread Notifications' : 'No Notifications Yet'}
            </Text>
            <Text style={[styles.emptySub, { color: palette.textSubtle }]}>
              Financial updates and live Bingo events will appear here automatically.
            </Text>
          </View>
        ) : (
          visibleList.map((ntf) => (
            <TouchableOpacity
              key={ntf.id}
              activeOpacity={0.78}
              onPress={() => {
                if (!ntf.isRead) void markNotificationRead(ntf.id);
              }}
              style={[
                styles.card,
                SHADOWS.card,
                {
                  backgroundColor: !ntf.isRead ? palette.tealTint : palette.surface,
                  borderColor: !ntf.isRead ? palette.teal : palette.border,
                },
              ]}
            >
              <View style={styles.cardHeader}>
                <Badge
                  label={ntf.category}
                  tone={severityTone(ntf.severity)}
                  themeMode={themeMode}
                />
                <Text style={[styles.timeText, { color: palette.textSubtle }]}>
                  {new Date(ntf.createdAt).toLocaleString([], {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </Text>
              </View>
              <Text style={[styles.title, { color: palette.text }]}>{ntf.title}</Text>
              <Text style={[styles.body, { color: palette.textMuted }]}>{ntf.message}</Text>
              {typeof ntf.amountETB === 'number' && (
                <Text style={[styles.amount, { color: palette.tealDark }]}>
                  {ntf.amountETB.toFixed(2)} ETB
                </Text>
              )}
            </TouchableOpacity>
          ))
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  flexOne: { flex: 1 },
  content: { padding: 12, gap: 10 },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  filterGroup: { flexDirection: 'row', gap: 6 },
  pill: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: RADII.full,
    borderWidth: 1,
  },
  pillText: { fontSize: 12, fontWeight: '800' },
  markAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: RADII.full,
    borderWidth: 1,
  },
  markAllText: { fontSize: 11.5, fontWeight: '800' },
  pushBanner: {
    borderWidth: 1,
    borderRadius: RADII.xl,
    padding: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  pushLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  pushTitle: { fontSize: 13.5, fontWeight: '800' },
  pushSub: { fontSize: 11.5, marginTop: 2, lineHeight: 16 },
  pushBtn: {
    borderRadius: RADII.full,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  pushBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  emptyBox: {
    borderRadius: RADII.xl,
    borderWidth: 1,
    padding: 28,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: { fontSize: 15, fontWeight: '800' },
  emptySub: { fontSize: 12, textAlign: 'center' },
  card: {
    borderRadius: RADII.xl,
    borderWidth: 1,
    padding: 13,
    gap: 6,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  timeText: { fontSize: 11 },
  title: { fontSize: 14.5, fontWeight: '800' },
  body: { fontSize: 12.5, lineHeight: 18 },
  amount: { fontSize: 13.5, fontWeight: '900', fontVariant: ['tabular-nums'] },
});
