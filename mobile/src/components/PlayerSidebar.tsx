import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  ChevronRight,
  FileText,
  Gamepad2,
  Globe,
  LogOut,
  Mail,
  Moon,
  Phone,
  ReceiptText,
  RefreshCw,
  Send,
  ShieldCheck,
  Sun,
  Trophy,
  Video,
  Volume2,
  X,
} from 'lucide-react-native';
import type { RootStackParamList } from '../navigation/types';
import { useAuth } from '../context/AuthContext';
import { useGame } from '../context/GameContext';
import { useLanguage } from '../context/LanguageContext';
import { getThemePalette, RADII, SHADOWS } from '../theme/tokens';

interface PlayerSidebarProps {
  visible: boolean;
  onClose: () => void;
  onNavigate: <T extends keyof RootStackParamList>(
    screen: T,
    params?: RootStackParamList[T]
  ) => void;
}

export const PlayerSidebar: React.FC<PlayerSidebarProps> = ({
  visible,
  onClose,
  onNavigate,
}) => {
  const { width: screenWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const drawerWidth = Math.min(370, Math.max(296, Math.round(screenWidth * 0.86)));

  const { user, refreshUser, logout } = useAuth();
  const {
    game,
    wallet,
    preferences,
    unreadNotificationsCount,
    updatePreferences,
    refreshWallet,
  } = useGame();
  const { t, language, setLanguage, getRuleName } = useLanguage();

  const palette = getThemePalette(preferences.themeMode);
  const isDark = preferences.themeMode === 'dark';

  const [refreshingBal, setRefreshingBal] = useState(false);
  const [termsVisible, setTermsVisible] = useState(false);
  const [supportVisible, setSupportVisible] = useState(false);

  const slideAnim = useRef(new Animated.Value(drawerWidth)).current;

  useEffect(() => {
    if (visible) {
      slideAnim.setValue(drawerWidth);
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 240,
        useNativeDriver: true,
      }).start();
    }
  }, [visible, drawerWidth, slideAnim]);

  const handleClose = () => {
    Animated.timing(slideAnim, {
      toValue: drawerWidth,
      duration: 180,
      useNativeDriver: true,
    }).start(() => {
      onClose();
    });
  };

  const navigateAndClose = <T extends keyof RootStackParamList>(
    screen: T,
    params?: RootStackParamList[T]
  ) => {
    onClose();
    onNavigate(screen, params);
  };

  const handleRefreshBalance = async () => {
    setRefreshingBal(true);
    await Promise.all([refreshUser(), refreshWallet()]);
    setRefreshingBal(false);
  };

  const handleOpenExternal = async (url: string, label: string) => {
    try {
      const supported = await Linking.canOpenURL(url);
      if (supported) {
        await Linking.openURL(url);
      } else {
        Alert.alert(label, `Visit ${url} to connect with 10:20 Bingo support.`);
      }
    } catch {
      Alert.alert(label, `Unable to open ${url} on this device.`);
    }
  };

  const handleConfirmLogout = () => {
    Alert.alert(t.signOut, 'Are you sure you want to log out of your 10:20 Bingo account?', [
      { text: t.cancel, style: 'cancel' },
      {
        text: t.signOut,
        style: 'destructive',
        onPress: () => {
          onClose();
          void logout();
        },
      },
    ]);
  };

  const withdrawableBalance = wallet?.availableBalance ?? user?.balance ?? 0;
  const reservedBalance = wallet?.reservedBalance ?? 0;
  const totalBalance = withdrawableBalance + reservedBalance;
  const initials = (user?.displayName || user?.username || 'P')
    .slice(0, 2)
    .toUpperCase();

  return (
    <>
      <Modal
        visible={visible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={handleClose}
      >
        <View style={styles.overlay}>
          <Pressable
            style={[styles.backdrop, { backgroundColor: palette.backdrop }]}
            onPress={handleClose}
          />

          <Animated.View
            style={[
              styles.drawer,
              {
                width: drawerWidth,
                backgroundColor: palette.bg,
                transform: [{ translateX: slideAnim }],
                paddingTop: Math.max(12, insets.top + 6),
                paddingBottom: Math.max(16, insets.bottom + 8),
              },
            ]}
          >
            {/* Top Drawer Close Row */}
            <View style={styles.drawerTopBar}>
              <Text style={[styles.drawerTitle, { color: palette.text }]}>
                {language === 'am' ? 'የተጫዋች ሜኑ' : 'Player Menu'}
              </Text>
              <TouchableOpacity
                onPress={handleClose}
                style={[styles.closeCircleBtn, { backgroundColor: palette.surface, borderColor: palette.border }]}
                accessibilityLabel="Close menu"
              >
                <X size={18} color={palette.text} />
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.scrollContent}
            >
              {/* 1. Gradient Account Balance Card */}
              <View style={[styles.accountCard, SHADOWS.card]}>
                <Svg
                  width="100%"
                  height="100%"
                  preserveAspectRatio="none"
                  viewBox="0 0 320 156"
                  style={StyleSheet.absoluteFillObject}
                >
                  <Defs>
                    <LinearGradient id="acctGrad" x1="0" y1="0" x2="1" y2="1">
                      <Stop offset="0%" stopColor="#172554" />
                      <Stop offset="55%" stopColor="#1E3A8A" />
                      <Stop offset="100%" stopColor="#4C1D95" />
                    </LinearGradient>
                  </Defs>
                  <Rect x="0" y="0" width="320" height="156" fill="url(#acctGrad)" />
                  <Circle cx="288" cy="24" r="54" fill="rgba(20, 184, 166, 0.14)" />
                  <Circle cx="36" cy="144" r="44" fill="rgba(124, 58, 237, 0.22)" />
                </Svg>

                <View style={styles.acctTopRow}>
                  <View style={styles.acctIdentity}>
                    <View style={styles.avatarBadge}>
                      <Text style={styles.avatarText}>{initials}</Text>
                    </View>
                    <View style={{ flexShrink: 1 }}>
                      <Text style={styles.acctSmallLabel}>Account</Text>
                      <Text style={styles.acctName} numberOfLines={1}>
                        {user?.displayName || user?.username || 'Player'}
                      </Text>
                      <Text style={styles.acctUsername} numberOfLines={1}>
                        @{user?.username}
                      </Text>
                    </View>
                  </View>

                  <TouchableOpacity
                    onPress={() => void handleRefreshBalance()}
                    disabled={refreshingBal}
                    style={styles.refreshBalBtn}
                    accessibilityLabel="Refresh balance"
                  >
                    {refreshingBal ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <RefreshCw size={16} color="#FFFFFF" />
                    )}
                  </TouchableOpacity>
                </View>

                <View style={styles.balanceRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.balanceSubLabel}>Total Balance</Text>
                    <Text style={styles.totalBalanceValue} numberOfLines={1} adjustsFontSizeToFit>
                      {totalBalance.toFixed(2)} ETB
                    </Text>
                  </View>

                  <View style={styles.withdrawablePill}>
                    <Text style={styles.withdrawableLabel}>Withdrawable</Text>
                    <Text style={styles.withdrawableValue}>
                      {withdrawableBalance.toFixed(2)} ETB
                    </Text>
                  </View>
                </View>
              </View>

              {/* 2. Live Championship Promo / Status Card */}
              <View style={[styles.promoCard, SHADOWS.card]}>
                <Svg
                  width="100%"
                  height="100%"
                  preserveAspectRatio="none"
                  viewBox="0 0 320 98"
                  style={StyleSheet.absoluteFillObject}
                >
                  <Defs>
                    <LinearGradient id="promoGrad" x1="0" y1="0" x2="1" y2="0.6">
                      <Stop offset="0%" stopColor="#0F172A" />
                      <Stop offset="55%" stopColor="#312E81" />
                      <Stop offset="100%" stopColor="#6D28D9" />
                    </LinearGradient>
                  </Defs>
                  <Rect x="0" y="0" width="320" height="98" fill="url(#promoGrad)" />
                  <Circle cx="285" cy="78" r="40" fill="rgba(255,255,255,0.08)" />
                </Svg>

                <View style={styles.promoInner}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <View style={styles.promoBadgeRow}>
                      <Trophy size={13} color="#5EEAD4" />
                      <Text style={styles.promoEyebrow}>
                        {game?.gameCode ? `LIVE ROUND #${game.gameCode}` : '10:20 CHAMPIONSHIP'}
                      </Text>
                    </View>
                    <Text style={styles.promoTitle} numberOfLines={1}>
                      {game ? getRuleName(game.activeWinningRule) : 'Championship Bingo'}
                    </Text>
                    <Text style={styles.promoSub} numberOfLines={1}>
                      Pool {(game?.totalPrizePool ?? 0).toFixed(2)} ETB ·{' '}
                      {game?.entryPrice && game.entryPrice > 0
                        ? `Entry ${game.entryPrice.toFixed(0)} ETB`
                        : 'Free Entry'}
                    </Text>
                  </View>

                  <TouchableOpacity
                    onPress={handleClose}
                    activeOpacity={0.85}
                    style={styles.playNowPill}
                  >
                    <Text style={styles.playNowText}>PLAY NOW</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* 3. 4 Shortcut Action Tiles */}
              <View style={styles.shortcutsGrid}>
                <TouchableOpacity
                  onPress={() => navigateAndClose('Wallet', { initialTab: 'deposit' })}
                  activeOpacity={0.8}
                  style={[
                    styles.shortcutTile,
                    { backgroundColor: palette.surface, borderColor: palette.border },
                  ]}
                >
                  <View style={[styles.shortcutIconCircle, { backgroundColor: palette.tealTint }]}>
                    <ArrowDownLeft size={18} color={palette.tealDark} />
                  </View>
                  <Text style={[styles.shortcutLabel, { color: palette.text }]}>
                    {t.depositTab}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => navigateAndClose('Wallet', { initialTab: 'withdraw' })}
                  activeOpacity={0.8}
                  style={[
                    styles.shortcutTile,
                    { backgroundColor: palette.surface, borderColor: palette.border },
                  ]}
                >
                  <View style={[styles.shortcutIconCircle, { backgroundColor: palette.violetTint }]}>
                    <ArrowUpRight size={18} color={palette.violet} />
                  </View>
                  <Text style={[styles.shortcutLabel, { color: palette.text }]}>
                    {t.withdrawTab}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => navigateAndClose('Wallet', { initialTab: 'ledger' })}
                  activeOpacity={0.8}
                  style={[
                    styles.shortcutTile,
                    { backgroundColor: palette.surface, borderColor: palette.border },
                  ]}
                >
                  <View style={[styles.shortcutIconCircle, { backgroundColor: palette.royalTint }]}>
                    <ReceiptText size={18} color={palette.royal} />
                  </View>
                  <Text style={[styles.shortcutLabel, { color: palette.text }]} numberOfLines={2}>
                    {language === 'am' ? 'የገንዘብ ታሪክ' : 'Transaction History'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => navigateAndClose('History')}
                  activeOpacity={0.8}
                  style={[
                    styles.shortcutTile,
                    { backgroundColor: palette.surface, borderColor: palette.border },
                  ]}
                >
                  <View style={[styles.shortcutIconCircle, { backgroundColor: palette.warningTint }]}>
                    <Gamepad2 size={18} color={palette.warning} />
                  </View>
                  <Text style={[styles.shortcutLabel, { color: palette.text }]} numberOfLines={2}>
                    {t.gameHistory}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* 4. Messages / Notifications Card Row */}
              <TouchableOpacity
                onPress={() => navigateAndClose('Notifications')}
                activeOpacity={0.8}
                style={[
                  styles.menuCard,
                  styles.singleMenuRow,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <View style={styles.menuRowLeft}>
                  <View style={[styles.menuIconBox, { backgroundColor: palette.royalTint }]}>
                    <Mail size={16} color={palette.royal} />
                  </View>
                  <Text style={[styles.menuRowTitle, { color: palette.text }]}>
                    {language === 'am' ? 'መልዕክቶች እና ማሳወቂያዎች' : 'Messages & Notifications'}
                  </Text>
                </View>

                <View style={styles.menuRowRight}>
                  {unreadNotificationsCount > 0 && (
                    <View style={[styles.unreadBadge, { backgroundColor: palette.violet }]}>
                      <Text style={styles.unreadBadgeText}>{unreadNotificationsCount}</Text>
                    </View>
                  )}
                  <ChevronRight size={17} color={palette.textSubtle} />
                </View>
              </TouchableOpacity>

              {/* 5. Settings Section */}
              <Text style={[styles.sectionHeader, { color: palette.textSubtle }]}>SETTINGS</Text>
              <View
                style={[
                  styles.menuCard,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                {/* Theme Selector */}
                <View style={[styles.settingRow, { borderBottomColor: palette.border }]}>
                  <View style={styles.menuRowLeft}>
                    <View style={[styles.menuIconBox, { backgroundColor: palette.violetTint }]}>
                      {isDark ? (
                        <Moon size={16} color={palette.violet} />
                      ) : (
                        <Sun size={16} color={palette.violet} />
                      )}
                    </View>
                    <Text style={[styles.menuRowTitle, { color: palette.text }]}>Theme</Text>
                  </View>

                  <View
                    style={[
                      styles.segmentGroup,
                      { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
                    ]}
                  >
                    {(['light', 'dark'] as const).map((mode) => {
                      const active = preferences.themeMode === mode;
                      return (
                        <TouchableOpacity
                          key={mode}
                          onPress={() => updatePreferences({ themeMode: mode })}
                          style={[
                            styles.segmentPill,
                            active && { backgroundColor: palette.violet },
                          ]}
                        >
                          <Text
                            style={[
                              styles.segmentText,
                              { color: active ? '#FFFFFF' : palette.textMuted },
                            ]}
                          >
                            {mode === 'light' ? 'Light' : 'Dark'}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* Sound Toggle */}
                <View style={[styles.settingRow, { borderBottomColor: palette.border }]}>
                  <View style={styles.menuRowLeft}>
                    <View style={[styles.menuIconBox, { backgroundColor: palette.tealTint }]}>
                      <Volume2 size={16} color={palette.tealDark} />
                    </View>
                    <Text style={[styles.menuRowTitle, { color: palette.text }]}>
                      {t.soundEffects}
                    </Text>
                  </View>
                  <Switch
                    value={preferences.soundEnabled}
                    onValueChange={(v) => updatePreferences({ soundEnabled: v })}
                    trackColor={{ false: palette.borderStrong, true: palette.teal }}
                    thumbColor="#FFFFFF"
                  />
                </View>

                {/* Language Selector */}
                <View style={[styles.settingRow, { borderBottomColor: palette.border }]}>
                  <View style={styles.menuRowLeft}>
                    <View style={[styles.menuIconBox, { backgroundColor: palette.royalTint }]}>
                      <Globe size={16} color={palette.royal} />
                    </View>
                    <Text style={[styles.menuRowTitle, { color: palette.text }]}>Language</Text>
                  </View>

                  <View
                    style={[
                      styles.segmentGroup,
                      { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
                    ]}
                  >
                    {(['en', 'am'] as const).map((langCode) => {
                      const active = language === langCode;
                      return (
                        <TouchableOpacity
                          key={langCode}
                          onPress={() => setLanguage(langCode)}
                          style={[
                            styles.segmentPill,
                            active && { backgroundColor: palette.royal },
                          ]}
                        >
                          <Text
                            style={[
                              styles.segmentText,
                              { color: active ? '#FFFFFF' : palette.textMuted },
                            ]}
                          >
                            {langCode === 'en' ? 'English' : 'አማርኛ'}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* Notifications Active/Muted */}
                <View style={[styles.settingRow, { borderBottomColor: palette.border }]}>
                  <View style={styles.menuRowLeft}>
                    <View style={[styles.menuIconBox, { backgroundColor: palette.successTint }]}>
                      <Bell size={16} color={palette.success} />
                    </View>
                    <Text style={[styles.menuRowTitle, { color: palette.text }]}>
                      {t.notifications}
                    </Text>
                  </View>

                  <TouchableOpacity
                    onPress={() =>
                      updatePreferences({
                        notificationsEnabled: !preferences.notificationsEnabled,
                      })
                    }
                    style={[
                      styles.statusToggleChip,
                      {
                        backgroundColor: preferences.notificationsEnabled
                          ? palette.tealTint
                          : palette.surfaceAlt,
                        borderColor: preferences.notificationsEnabled
                          ? palette.tealBorder
                          : palette.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusToggleText,
                        {
                          color: preferences.notificationsEnabled
                            ? palette.tealDark
                            : palette.textSubtle,
                        },
                      ]}
                    >
                      {preferences.notificationsEnabled ? 'Active' : 'Muted'}
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Account & Security */}
                <TouchableOpacity
                  onPress={() => navigateAndClose('Account')}
                  style={[styles.settingRow, { borderBottomWidth: 0 }]}
                >
                  <View style={styles.menuRowLeft}>
                    <View style={[styles.menuIconBox, { backgroundColor: palette.blueTint }]}>
                      <ShieldCheck size={16} color={palette.royal} />
                    </View>
                    <Text style={[styles.menuRowTitle, { color: palette.text }]}>
                      Account & Security
                    </Text>
                  </View>
                  <ChevronRight size={17} color={palette.textSubtle} />
                </TouchableOpacity>
              </View>

              {/* 6. Contact & Support Section */}
              <Text style={[styles.sectionHeader, { color: palette.textSubtle }]}>
                CONTACT & INFO
              </Text>
              <View
                style={[
                  styles.menuCard,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <TouchableOpacity
                  onPress={() =>
                    void handleOpenExternal('https://t.me/mybingochampionship', 'Telegram')
                  }
                  style={[styles.settingRow, { borderBottomColor: palette.border }]}
                >
                  <View style={styles.menuRowLeft}>
                    <View style={[styles.menuIconBox, { backgroundColor: palette.royalTint }]}>
                      <Send size={15} color={palette.royal} />
                    </View>
                    <Text style={[styles.menuRowTitle, { color: palette.text }]}>Telegram</Text>
                  </View>
                  <ChevronRight size={17} color={palette.textSubtle} />
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => void handleOpenExternal('https://www.tiktok.com', 'TikTok')}
                  style={[styles.settingRow, { borderBottomColor: palette.border }]}
                >
                  <View style={styles.menuRowLeft}>
                    <View style={[styles.menuIconBox, { backgroundColor: palette.violetTint }]}>
                      <Video size={15} color={palette.violet} />
                    </View>
                    <Text style={[styles.menuRowTitle, { color: palette.text }]}>TikTok</Text>
                  </View>
                  <ChevronRight size={17} color={palette.textSubtle} />
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setTermsVisible(true)}
                  style={[styles.settingRow, { borderBottomColor: palette.border }]}
                >
                  <View style={styles.menuRowLeft}>
                    <View style={[styles.menuIconBox, { backgroundColor: palette.tealTint }]}>
                      <FileText size={15} color={palette.tealDark} />
                    </View>
                    <Text style={[styles.menuRowTitle, { color: palette.text }]}>
                      Terms and Conditions
                    </Text>
                  </View>
                  <ChevronRight size={17} color={palette.textSubtle} />
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setSupportVisible(true)}
                  style={[styles.settingRow, { borderBottomWidth: 0 }]}
                >
                  <View style={styles.menuRowLeft}>
                    <View style={[styles.menuIconBox, { backgroundColor: palette.warningTint }]}>
                      <Phone size={15} color={palette.warning} />
                    </View>
                    <Text style={[styles.menuRowTitle, { color: palette.text }]}>
                      Player Support Info
                    </Text>
                  </View>
                  <ChevronRight size={17} color={palette.textSubtle} />
                </TouchableOpacity>
              </View>

              {/* 7. Logout Button */}
              <TouchableOpacity
                onPress={handleConfirmLogout}
                activeOpacity={0.85}
                style={[
                  styles.logoutBtn,
                  {
                    backgroundColor: palette.dangerTint,
                    borderColor: palette.dangerBorder,
                  },
                ]}
              >
                <LogOut size={17} color={palette.danger} />
                <Text style={[styles.logoutText, { color: palette.danger }]}>Logout</Text>
              </TouchableOpacity>
            </ScrollView>
          </Animated.View>
        </View>
      </Modal>

      {/* Terms and Conditions Modal */}
      <Modal
        visible={termsVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setTermsVisible(false)}
      >
        <View style={[styles.infoBackdrop, { backgroundColor: palette.backdrop }]}>
          <View
            style={[
              styles.infoSheet,
              {
                backgroundColor: palette.surface,
                paddingBottom: Math.max(20, insets.bottom + 12),
              },
            ]}
          >
            <View style={styles.infoHeader}>
              <Text style={[styles.infoTitle, { color: palette.text }]}>
                10:20 Bingo Terms & Fair Play
              </Text>
              <TouchableOpacity
                onPress={() => setTermsVisible(false)}
                style={[styles.closeCircleBtn, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}
              >
                <X size={18} color={palette.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={{ gap: 10 }}>
              <Text style={[styles.infoPara, { color: palette.textMuted }]}>
                1. Card Registration: Each player may hold up to 10 cards per round. Only
                registered cards participate in the prize pool when registration closes.
              </Text>
              <Text style={[styles.infoPara, { color: palette.textMuted }]}>
                2. Bingo Claims & 15s Window: Winning patterns must match the active tournament rule
                for the round. Submitting a false Bingo claim blocks the offending card for the
                current round.
              </Text>
              <Text style={[styles.infoPara, { color: palette.textMuted }]}>
                3. Deposits & Verify.ET: Deposits via Telebirr or CBE are verified through Verify.ET
                against your assigned receiving account and credited once confirmed.
              </Text>
              <Text style={[styles.infoPara, { color: palette.textMuted }]}>
                4. Withdrawals: Requested withdrawal funds are reserved immediately from your
                withdrawable balance until processed or cancelled.
              </Text>
            </ScrollView>
            <TouchableOpacity
              onPress={() => setTermsVisible(false)}
              style={[styles.infoCloseBtn, { backgroundColor: palette.royal }]}
            >
              <Text style={styles.infoCloseBtnText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Player Support Info Modal */}
      <Modal
        visible={supportVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setSupportVisible(false)}
      >
        <View style={[styles.infoBackdrop, { backgroundColor: palette.backdrop }]}>
          <View
            style={[
              styles.infoSheet,
              {
                backgroundColor: palette.surface,
                paddingBottom: Math.max(20, insets.bottom + 12),
              },
            ]}
          >
            <View style={styles.infoHeader}>
              <Text style={[styles.infoTitle, { color: palette.text }]}>Player Support</Text>
              <TouchableOpacity
                onPress={() => setSupportVisible(false)}
                style={[styles.closeCircleBtn, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}
              >
                <X size={18} color={palette.textMuted} />
              </TouchableOpacity>
            </View>
            <Text style={[styles.infoPara, { color: palette.textMuted }]}>
              For deposit verification checks, password recovery reset codes, or withdrawal
              updates, reach our tournament hosts via our official Telegram community or check your
              Messages & Notifications feed for live status alerts.
            </Text>
            <TouchableOpacity
              onPress={() => {
                setSupportVisible(false);
                navigateAndClose('Notifications');
              }}
              style={[styles.infoCloseBtn, { backgroundColor: palette.violet }]}
            >
              <Text style={styles.infoCloseBtnText}>Open Messages & Alerts</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setSupportVisible(false)}
              style={[
                styles.infoSecondaryBtn,
                { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
              ]}
            >
              <Text style={[styles.infoSecondaryText, { color: palette.text }]}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  drawer: {
    height: '100%',
    borderTopLeftRadius: 24,
    borderBottomLeftRadius: 24,
    overflow: 'hidden',
  },
  drawerTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  drawerTitle: {
    fontSize: 17,
    fontWeight: '900',
  },
  closeCircleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingBottom: 20,
    gap: 12,
  },
  accountCard: {
    borderRadius: RADII.xl,
    overflow: 'hidden',
    padding: 15,
    gap: 14,
  },
  acctTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  acctIdentity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  avatarBadge: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '900',
  },
  acctSmallLabel: {
    color: '#93C5FD',
    fontSize: 10.5,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  acctName: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '900',
  },
  acctUsername: {
    color: '#CBD5E1',
    fontSize: 11.5,
    fontWeight: '600',
  },
  refreshBalBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  balanceRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 8,
  },
  balanceSubLabel: {
    color: '#BFDBFE',
    fontSize: 11,
    fontWeight: '600',
  },
  totalBalanceValue: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  withdrawablePill: {
    backgroundColor: 'rgba(20, 184, 166, 0.22)',
    borderWidth: 1,
    borderColor: 'rgba(94, 234, 212, 0.45)',
    borderRadius: RADII.md,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignItems: 'flex-end',
  },
  withdrawableLabel: {
    color: '#99F6E4',
    fontSize: 10,
    fontWeight: '700',
  },
  withdrawableValue: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  promoCard: {
    borderRadius: RADII.lg,
    overflow: 'hidden',
    padding: 13,
  },
  promoInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  promoBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  promoEyebrow: {
    color: '#5EEAD4',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  promoTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '900',
  },
  promoSub: {
    color: '#DDD6FE',
    fontSize: 11,
    fontWeight: '600',
  },
  playNowPill: {
    backgroundColor: '#14B8A6',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADII.full,
  },
  playNowText: {
    color: '#0F172A',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  shortcutsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  shortcutTile: {
    width: '48.4%',
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  shortcutIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shortcutLabel: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '800',
  },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    marginTop: 2,
    marginLeft: 4,
  },
  menuCard: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  singleMenuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
    gap: 8,
  },
  menuRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  menuIconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuRowTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  menuRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  unreadBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '900',
  },
  segmentGroup: {
    flexDirection: 'row',
    borderRadius: RADII.full,
    borderWidth: 1,
    padding: 2,
    gap: 2,
  },
  segmentPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.full,
  },
  segmentText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  statusToggleChip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: RADII.full,
    borderWidth: 1,
  },
  statusToggleText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  logoutBtn: {
    marginTop: 4,
    borderRadius: RADII.lg,
    borderWidth: 1,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  logoutText: {
    fontSize: 14,
    fontWeight: '800',
  },
  infoBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  infoSheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 18,
    paddingTop: 16,
    gap: 12,
  },
  infoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  infoTitle: {
    fontSize: 17,
    fontWeight: '900',
    flex: 1,
  },
  infoPara: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '500',
  },
  infoCloseBtn: {
    minHeight: 46,
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoCloseBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  infoSecondaryBtn: {
    minHeight: 44,
    borderRadius: RADII.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoSecondaryText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
