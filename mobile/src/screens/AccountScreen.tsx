import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import {
  Globe,
  KeyRound,
  LogOut,
  Moon,
  Server,
  Sun,
  Trash2,
  User as UserIcon,
} from 'lucide-react-native';
import { useAuth } from '../context/AuthContext';
import { useGame } from '../context/GameContext';
import { useLanguage } from '../context/LanguageContext';
import { getThemePalette, RADII, SHADOWS } from '../theme/tokens';
import { Badge } from '../components/Badge';
import { SubScreenHeader } from '../components/SubScreenHeader';

export const AccountScreen: React.FC = () => {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { user, logout, changePassword, serverUrl, updateServerUrl } = useAuth();
  const { preferences, updatePreferences, clearAllMarks } = useGame();
  const { t, language, setLanguage } = useLanguage();

  const themeMode = preferences.themeMode;
  const palette = getThemePalette(themeMode);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdMsg, setPwdMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const [serverDraft, setServerDraft] = useState(serverUrl);
  const [serverMsg, setServerMsg] = useState<string | null>(null);

  const handleChangePassword = async () => {
    setPwdMsg(null);
    if (!currentPassword || !newPassword) {
      setPwdMsg({ tone: 'error', text: 'Enter both your current and new password.' });
      return;
    }
    setPwdBusy(true);
    const res = await changePassword(currentPassword, newPassword);
    setPwdBusy(false);
    if (res.success) {
      setCurrentPassword('');
      setNewPassword('');
      setPwdMsg({ tone: 'success', text: res.message || 'Password updated.' });
    } else {
      setPwdMsg({ tone: 'error', text: res.error || 'Unable to change password.' });
    }
  };

  const handleClearMarks = () => {
    Alert.alert(t.clearMarks, t.clearMarksDesc, [
      { text: t.cancel, style: 'cancel' },
      {
        text: t.clearMarks,
        style: 'destructive',
        onPress: () => void clearAllMarks(),
      },
    ]);
  };

  const handleSaveServer = async () => {
    setServerMsg(null);
    try {
      await updateServerUrl(serverDraft.trim() || null);
      setServerMsg('API server URL saved.');
    } catch (err) {
      setServerMsg(err instanceof Error ? err.message : 'Invalid URL.');
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: palette.bg }]}>
      <SubScreenHeader
        title="Account & Security"
        subtitle={`@${user?.username || 'player'}`}
        themeMode={themeMode}
        onBack={() => navigation.goBack()}
      />

      <ScrollView
        style={styles.flexOne}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(32, insets.bottom + 20) },
        ]}
      >
        {/* Gradient Profile Summary */}
        <View style={[styles.profileCard, SHADOWS.card]}>
          <Svg
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            viewBox="0 0 340 160"
            style={StyleSheet.absoluteFillObject}
          >
            <Defs>
              <LinearGradient id="profGrad" x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0%" stopColor="#172554" />
                <Stop offset="55%" stopColor="#1E3A8A" />
                <Stop offset="100%" stopColor="#6D28D9" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="340" height="160" fill="url(#profGrad)" />
            <Circle cx="300" cy="24" r="46" fill="rgba(20, 184, 166, 0.16)" />
          </Svg>

          <View style={styles.profileRow}>
            <View style={styles.avatar}>
              <UserIcon size={24} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{user?.displayName || 'Player'}</Text>
              <Text style={styles.sub}>
                @{user?.username} · {user?.email}
              </Text>
            </View>
            <Badge
              label={(user?.role || 'player').toUpperCase()}
              tone="accent"
              themeMode="dark"
            />
          </View>

          <View style={styles.statsRow}>
            <View style={styles.statBox}>
              <Text style={styles.statVal}>{user?.stats?.gamesPlayed ?? 0}</Text>
              <Text style={styles.statLabel}>Games</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statVal}>{user?.stats?.bingosWon ?? 0}</Text>
              <Text style={styles.statLabel}>Bingos</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statVal}>{user?.stats?.cardsPlayed ?? 0}</Text>
              <Text style={styles.statLabel}>Cards</Text>
            </View>
          </View>
        </View>

        {/* Theme, Language & Preferences */}
        <View
          style={[
            styles.card,
            SHADOWS.card,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.heading, { color: palette.text }]}>Appearance & Language</Text>

          {/* Theme Switcher */}
          <View style={styles.langRow}>
            {(['light', 'dark'] as const).map((mode) => {
              const active = themeMode === mode;
              return (
                <TouchableOpacity
                  key={mode}
                  onPress={() => updatePreferences({ themeMode: mode })}
                  style={[
                    styles.langBtn,
                    {
                      backgroundColor: active ? palette.violet : palette.surfaceAlt,
                      borderColor: active ? palette.violet : palette.borderStrong,
                    },
                  ]}
                >
                  {mode === 'light' ? (
                    <Sun size={15} color={active ? '#FFFFFF' : palette.text} />
                  ) : (
                    <Moon size={15} color={active ? '#FFFFFF' : palette.text} />
                  )}
                  <Text
                    style={[
                      styles.langText,
                      { color: active ? '#FFFFFF' : palette.text },
                    ]}
                  >
                    {mode === 'light' ? 'Light Theme' : 'Dark Theme'}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.langRow}>
            <TouchableOpacity
              onPress={() => setLanguage('en')}
              style={[
                styles.langBtn,
                {
                  backgroundColor: language === 'en' ? palette.royal : palette.surfaceAlt,
                  borderColor: language === 'en' ? palette.royal : palette.borderStrong,
                },
              ]}
            >
              <Globe size={15} color={language === 'en' ? '#FFFFFF' : palette.text} />
              <Text
                style={[
                  styles.langText,
                  { color: language === 'en' ? '#FFFFFF' : palette.text },
                ]}
              >
                {t.englishOption}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setLanguage('am')}
              style={[
                styles.langBtn,
                {
                  backgroundColor: language === 'am' ? palette.royal : palette.surfaceAlt,
                  borderColor: language === 'am' ? palette.royal : palette.borderStrong,
                },
              ]}
            >
              <Globe size={15} color={language === 'am' ? '#FFFFFF' : palette.text} />
              <Text
                style={[
                  styles.langText,
                  { color: language === 'am' ? '#FFFFFF' : palette.text },
                ]}
              >
                {t.amharicOption}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.switchRow}>
            <Text style={[styles.switchLabel, { color: palette.text }]}>{t.soundEffects}</Text>
            <Switch
              value={preferences.soundEnabled}
              onValueChange={(v) => updatePreferences({ soundEnabled: v })}
              trackColor={{ false: palette.borderStrong, true: palette.teal }}
              thumbColor="#FFFFFF"
            />
          </View>
          <View style={styles.switchRow}>
            <Text style={[styles.switchLabel, { color: palette.text }]}>{t.voiceCaller}</Text>
            <Switch
              value={preferences.voiceCallerEnabled}
              onValueChange={(v) => updatePreferences({ voiceCallerEnabled: v })}
              trackColor={{ false: palette.borderStrong, true: palette.teal }}
              thumbColor="#FFFFFF"
            />
          </View>
          <View style={styles.switchRow}>
            <Text style={[styles.switchLabel, { color: palette.text }]}>{t.vibration}</Text>
            <Switch
              value={preferences.vibrationEnabled}
              onValueChange={(v) => updatePreferences({ vibrationEnabled: v })}
              trackColor={{ false: palette.borderStrong, true: palette.teal }}
              thumbColor="#FFFFFF"
            />
          </View>
          <View style={styles.switchRow}>
            <Text style={[styles.switchLabel, { color: palette.text }]}>{t.notifications}</Text>
            <Switch
              value={preferences.notificationsEnabled}
              onValueChange={(v) => updatePreferences({ notificationsEnabled: v })}
              trackColor={{ false: palette.borderStrong, true: palette.teal }}
              thumbColor="#FFFFFF"
            />
          </View>

          <TouchableOpacity
            onPress={handleClearMarks}
            style={[
              styles.dangerOutlineBtn,
              { backgroundColor: palette.dangerTint, borderColor: palette.dangerBorder },
            ]}
          >
            <Trash2 size={15} color={palette.danger} />
            <Text style={[styles.dangerOutlineText, { color: palette.danger }]}>
              {t.clearMarks}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Change Password */}
        <View
          style={[
            styles.card,
            SHADOWS.card,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <View style={styles.iconHeading}>
            <KeyRound size={16} color={palette.royal} />
            <Text style={[styles.heading, { color: palette.text }]}>Change Password</Text>
          </View>
          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: palette.surfaceAlt,
                borderColor: palette.borderStrong,
                color: palette.text,
              },
            ]}
            secureTextEntry
            value={currentPassword}
            onChangeText={setCurrentPassword}
            placeholder="Current password"
            placeholderTextColor={palette.textSubtle}
          />
          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: palette.surfaceAlt,
                borderColor: palette.borderStrong,
                color: palette.text,
              },
            ]}
            secureTextEntry
            value={newPassword}
            onChangeText={setNewPassword}
            placeholder="New password (min 6 chars)"
            placeholderTextColor={palette.textSubtle}
          />
          {pwdMsg && (
            <Text
              style={{
                fontSize: 12,
                fontWeight: '700',
                color: pwdMsg.tone === 'success' ? palette.success : palette.danger,
              }}
            >
              {pwdMsg.text}
            </Text>
          )}
          <TouchableOpacity
            onPress={() => void handleChangePassword()}
            disabled={pwdBusy}
            style={[styles.primaryBtn, { backgroundColor: palette.royal }]}
          >
            {pwdBusy ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryBtnText}>Update Password</Text>
            )}
          </TouchableOpacity>
        </View>

        {/* Server Connection */}
        <View
          style={[
            styles.card,
            SHADOWS.card,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <View style={styles.iconHeading}>
            <Server size={16} color={palette.violet} />
            <Text style={[styles.heading, { color: palette.text }]}>Backend Server Endpoint</Text>
          </View>
          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: palette.surfaceAlt,
                borderColor: palette.borderStrong,
                color: palette.text,
              },
            ]}
            value={serverDraft}
            onChangeText={setServerDraft}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="http://10.0.2.2:3000"
            placeholderTextColor={palette.textSubtle}
          />
          {serverMsg && (
            <Text style={[styles.metaText, { color: palette.tealDark }]}>{serverMsg}</Text>
          )}
          <TouchableOpacity
            onPress={() => void handleSaveServer()}
            style={[
              styles.secondaryBtn,
              { backgroundColor: palette.surfaceAlt, borderColor: palette.borderStrong },
            ]}
          >
            <Text style={[styles.secondaryBtnText, { color: palette.text }]}>Apply Server URL</Text>
          </TouchableOpacity>
        </View>

        {/* Sign Out */}
        <TouchableOpacity
          onPress={() => void logout()}
          style={[styles.logoutBtn, { backgroundColor: palette.danger }]}
        >
          <LogOut size={16} color="#FFFFFF" />
          <Text style={styles.primaryBtnText}>{t.signOut}</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  flexOne: { flex: 1 },
  content: { padding: 12, gap: 12 },
  profileCard: {
    borderRadius: RADII.xl,
    overflow: 'hidden',
    padding: 16,
    gap: 14,
  },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { fontSize: 17, fontWeight: '900', color: '#FFFFFF' },
  sub: { fontSize: 12, color: '#BFDBFE', marginTop: 1 },
  statsRow: { flexDirection: 'row', gap: 8 },
  statBox: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderRadius: RADII.md,
    padding: 10,
    alignItems: 'center',
  },
  statVal: { fontSize: 16, fontWeight: '900', color: '#FFFFFF', fontVariant: ['tabular-nums'] },
  statLabel: { fontSize: 11, color: '#CBD5E1', marginTop: 2 },
  card: {
    borderRadius: RADII.xl,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  iconHeading: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  heading: { fontSize: 15, fontWeight: '800' },
  langRow: { flexDirection: 'row', gap: 8 },
  langBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: RADII.full,
    borderWidth: 1,
  },
  langText: { fontSize: 12.5, fontWeight: '800' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  switchLabel: { fontSize: 13.5, fontWeight: '600' },
  dangerOutlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: RADII.lg,
    borderWidth: 1,
    marginTop: 4,
  },
  dangerOutlineText: { fontSize: 13, fontWeight: '800' },
  input: {
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  primaryBtn: {
    borderRadius: RADII.lg,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '800' },
  secondaryBtn: {
    borderWidth: 1,
    borderRadius: RADII.lg,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: { fontSize: 13, fontWeight: '800' },
  metaText: { fontSize: 12, fontWeight: '600' },
  logoutBtn: {
    borderRadius: RADII.lg,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
});
