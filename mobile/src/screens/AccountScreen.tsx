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
import { Globe, KeyRound, LogOut, Server, Trash2, User as UserIcon } from 'lucide-react-native';
import { useAuth } from '../context/AuthContext';
import { useGame } from '../context/GameContext';
import { useLanguage } from '../context/LanguageContext';
import { COLORS, RADII } from '../theme/tokens';
import { Badge } from '../components/Badge';

export const AccountScreen: React.FC = () => {
  const { user, logout, changePassword, serverUrl, updateServerUrl } = useAuth();
  const { preferences, updatePreferences, clearAllMarks } = useGame();
  const { t, language, setLanguage } = useLanguage();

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
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      {/* Profile Summary */}
      <View style={styles.profileCard}>
        <View style={styles.profileRow}>
          <View style={styles.avatar}>
            <UserIcon size={24} color={COLORS.white} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{user?.displayName || 'Player'}</Text>
            <Text style={styles.sub}>
              @{user?.username} · {user?.email}
            </Text>
          </View>
          <Badge label={(user?.role || 'player').toUpperCase()} tone="accent" />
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

      {/* Language & Preferences */}
      <View style={styles.card}>
        <Text style={styles.heading}>{t.languageSetting}</Text>
        <View style={styles.langRow}>
          <TouchableOpacity
            onPress={() => setLanguage('en')}
            style={[styles.langBtn, language === 'en' && styles.langBtnActive]}
          >
            <Globe size={15} color={language === 'en' ? COLORS.white : COLORS.navy} />
            <Text style={[styles.langText, language === 'en' && styles.langTextActive]}>
              {t.englishOption}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setLanguage('am')}
            style={[styles.langBtn, language === 'am' && styles.langBtnActive]}
          >
            <Globe size={15} color={language === 'am' ? COLORS.white : COLORS.navy} />
            <Text style={[styles.langText, language === 'am' && styles.langTextActive]}>
              {t.amharicOption}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>{t.soundEffects}</Text>
          <Switch
            value={preferences.soundEnabled}
            onValueChange={(v) => updatePreferences({ soundEnabled: v })}
            trackColor={{ false: COLORS.borderStrong, true: COLORS.teal }}
            thumbColor={COLORS.white}
          />
        </View>
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>{t.voiceCaller}</Text>
          <Switch
            value={preferences.voiceCallerEnabled}
            onValueChange={(v) => updatePreferences({ voiceCallerEnabled: v })}
            trackColor={{ false: COLORS.borderStrong, true: COLORS.teal }}
            thumbColor={COLORS.white}
          />
        </View>
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>{t.vibration}</Text>
          <Switch
            value={preferences.vibrationEnabled}
            onValueChange={(v) => updatePreferences({ vibrationEnabled: v })}
            trackColor={{ false: COLORS.borderStrong, true: COLORS.teal }}
            thumbColor={COLORS.white}
          />
        </View>
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>{t.notifications}</Text>
          <Switch
            value={preferences.notificationsEnabled}
            onValueChange={(v) => updatePreferences({ notificationsEnabled: v })}
            trackColor={{ false: COLORS.borderStrong, true: COLORS.teal }}
            thumbColor={COLORS.white}
          />
        </View>

        <TouchableOpacity onPress={handleClearMarks} style={styles.dangerOutlineBtn}>
          <Trash2 size={15} color={COLORS.danger} />
          <Text style={styles.dangerOutlineText}>{t.clearMarks}</Text>
        </TouchableOpacity>
      </View>

      {/* Change Password */}
      <View style={styles.card}>
        <View style={styles.iconHeading}>
          <KeyRound size={16} color={COLORS.navy} />
          <Text style={styles.heading}>Change Password</Text>
        </View>
        <TextInput
          style={styles.input}
          secureTextEntry
          value={currentPassword}
          onChangeText={setCurrentPassword}
          placeholder="Current password"
          placeholderTextColor={COLORS.textSubtle}
        />
        <TextInput
          style={styles.input}
          secureTextEntry
          value={newPassword}
          onChangeText={setNewPassword}
          placeholder="New password (min 6 chars)"
          placeholderTextColor={COLORS.textSubtle}
        />
        {pwdMsg && (
          <Text
            style={{
              fontSize: 12,
              fontWeight: '600',
              color: pwdMsg.tone === 'success' ? COLORS.success : COLORS.danger,
            }}
          >
            {pwdMsg.text}
          </Text>
        )}
        <TouchableOpacity
          onPress={handleChangePassword}
          disabled={pwdBusy}
          style={styles.primaryBtn}
        >
          {pwdBusy ? (
            <ActivityIndicator color={COLORS.white} />
          ) : (
            <Text style={styles.primaryBtnText}>Update Password</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* Server Connection */}
      <View style={styles.card}>
        <View style={styles.iconHeading}>
          <Server size={16} color={COLORS.navy} />
          <Text style={styles.heading}>Backend Server Endpoint</Text>
        </View>
        <TextInput
          style={styles.input}
          value={serverDraft}
          onChangeText={setServerDraft}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="http://10.0.2.2:3000"
          placeholderTextColor={COLORS.textSubtle}
        />
        {serverMsg && <Text style={styles.metaText}>{serverMsg}</Text>}
        <TouchableOpacity onPress={handleSaveServer} style={styles.secondaryBtn}>
          <Text style={styles.secondaryBtnText}>Apply Server URL</Text>
        </TouchableOpacity>
      </View>

      {/* Sign Out */}
      <TouchableOpacity onPress={() => void logout()} style={styles.logoutBtn}>
        <LogOut size={16} color={COLORS.white} />
        <Text style={styles.primaryBtnText}>{t.signOut}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 12, gap: 12, paddingBottom: 32 },
  profileCard: {
    backgroundColor: COLORS.navy,
    borderRadius: RADII.xl,
    padding: 16,
    gap: 14,
  },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: COLORS.navySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { fontSize: 17, fontWeight: '900', color: COLORS.white },
  sub: { fontSize: 12, color: '#BFDBFE', marginTop: 1 },
  statsRow: { flexDirection: 'row', gap: 8 },
  statBox: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderRadius: RADII.md,
    padding: 10,
    alignItems: 'center',
  },
  statVal: { fontSize: 16, fontWeight: '900', color: COLORS.white },
  statLabel: { fontSize: 11, color: '#CBD5E1', marginTop: 2 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 10,
  },
  iconHeading: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  heading: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  langRow: { flexDirection: 'row', gap: 8 },
  langBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.bg,
  },
  langBtnActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  langText: { fontSize: 13, fontWeight: '700', color: COLORS.navy },
  langTextActive: { color: COLORS.white },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  switchLabel: { fontSize: 13, fontWeight: '600', color: COLORS.text },
  dangerOutlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
    backgroundColor: COLORS.dangerTint,
    marginTop: 4,
  },
  dangerOutlineText: { color: COLORS.danger, fontSize: 13, fontWeight: '800' },
  input: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.bg,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.text,
  },
  primaryBtn: {
    backgroundColor: COLORS.navy,
    borderRadius: RADII.md,
    paddingVertical: 12,
    alignItems: 'center',
  },
  primaryBtnText: { color: COLORS.white, fontSize: 14, fontWeight: '800' },
  secondaryBtn: {
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADII.md,
    paddingVertical: 11,
    alignItems: 'center',
  },
  secondaryBtnText: { color: COLORS.navy, fontSize: 13, fontWeight: '700' },
  metaText: { fontSize: 12, color: COLORS.tealDark, fontWeight: '600' },
  logoutBtn: {
    backgroundColor: COLORS.danger,
    borderRadius: RADII.md,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
});
