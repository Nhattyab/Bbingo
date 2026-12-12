import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { KeyRound, Lock, Server, ShieldCheck, UserPlus } from 'lucide-react-native';
import { useAuth } from '../context/AuthContext';
import { BrandMark } from '../components/BrandMark';
import { LIGHT_THEME, RADII, SHADOWS } from '../theme/tokens';

type AuthMode = 'login' | 'register' | 'reset';

export const AuthScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const palette = LIGHT_THEME;
  const {
    login,
    register,
    requestPasswordReset,
    confirmPasswordReset,
    authNotice,
    clearAuthNotice,
    serverUrl,
    updateServerUrl,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');

  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetRequested, setResetRequested] = useState(false);

  const [showServerBox, setShowServerBox] = useState(false);
  const [serverDraft, setServerDraft] = useState(serverUrl);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleLogin = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    clearAuthNotice();
    if (!username.trim() || !password) {
      setErrorMsg('Please enter your username or email and password.');
      return;
    }
    setBusy(true);
    const res = await login(username, password);
    setBusy(false);
    if (!res.success) {
      setErrorMsg(res.error || 'Unable to sign in.');
    }
  };

  const handleRegister = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!username.trim() || !email.trim() || !password) {
      setErrorMsg('Username, email, and password are required.');
      return;
    }
    setBusy(true);
    const res = await register({
      username,
      email,
      displayName: displayName || username,
      password,
    });
    setBusy(false);
    if (!res.success) {
      setErrorMsg(res.error || 'Unable to create account.');
    }
  };

  const handleRequestReset = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!resetIdentifier.trim()) {
      setErrorMsg('Please enter your username or email.');
      return;
    }
    setBusy(true);
    const res = await requestPasswordReset(resetIdentifier);
    setBusy(false);
    if (!res.success) {
      setErrorMsg(res.error || 'Unable to submit password reset request.');
    } else {
      setResetRequested(true);
      setSuccessMsg(res.message || 'Reset request recorded.');
    }
  };

  const handleConfirmReset = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!resetIdentifier.trim() || !resetToken.trim() || !resetNewPassword) {
      setErrorMsg('Username/email, one-time reset code, and new password are required.');
      return;
    }
    setBusy(true);
    const res = await confirmPasswordReset({
      usernameOrEmail: resetIdentifier,
      resetToken,
      newPassword: resetNewPassword,
    });
    setBusy(false);
    if (!res.success) {
      setErrorMsg(res.error || 'Invalid or expired reset code.');
    } else {
      setSuccessMsg(res.message || 'Password updated! Please sign in.');
      setMode('login');
      setUsername(resetIdentifier.trim());
      setPassword('');
    }
  };

  const handleSaveServerUrl = async () => {
    setErrorMsg(null);
    try {
      await updateServerUrl(serverDraft.trim() ? serverDraft.trim() : null);
      setShowServerBox(false);
      setSuccessMsg('Server API URL updated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid server URL.');
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Svg
        width="100%"
        height="100%"
        preserveAspectRatio="none"
        viewBox="0 0 360 720"
        style={StyleSheet.absoluteFillObject}
      >
        <Defs>
          <LinearGradient id="authBg" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0%" stopColor="#0F172A" />
            <Stop offset="50%" stopColor="#172554" />
            <Stop offset="100%" stopColor="#4C1D95" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="360" height="720" fill="url(#authBg)" />
        <Circle cx="310" cy="90" r="85" fill="rgba(20, 184, 166, 0.14)" />
        <Circle cx="40" cy="610" r="110" fill="rgba(124, 58, 237, 0.18)" />
      </Svg>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: Math.max(24, insets.top + 16),
            paddingBottom: Math.max(24, insets.bottom + 16),
          },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {/* 10:20 Bingo Brand Header */}
        <View style={styles.brandHeader}>
          <BrandMark size={52} showWordmark={false} themeMode="dark" />
          <Text style={styles.brandTitle}>10:20 Bingo</Text>
          <Text style={styles.brandSub}>
            Championship Mobile · Shared Live Wallet & Gameplay
          </Text>
        </View>

        {/* Auth Card */}
        <View style={[styles.card, SHADOWS.floating, { backgroundColor: palette.surface }]}>
          <View style={[styles.tabRow, { backgroundColor: palette.surfaceAlt }]}>
            <TouchableOpacity
              onPress={() => {
                setMode('login');
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              style={[
                styles.tabBtn,
                mode === 'login' && { backgroundColor: palette.surface },
              ]}
            >
              <Text
                style={[
                  styles.tabText,
                  { color: mode === 'login' ? palette.royal : palette.textSubtle },
                ]}
              >
                Sign In
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setMode('register');
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              style={[
                styles.tabBtn,
                mode === 'register' && { backgroundColor: palette.surface },
              ]}
            >
              <Text
                style={[
                  styles.tabText,
                  { color: mode === 'register' ? palette.royal : palette.textSubtle },
                ]}
              >
                Register
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setMode('reset');
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              style={[
                styles.tabBtn,
                mode === 'reset' && { backgroundColor: palette.surface },
              ]}
            >
              <Text
                style={[
                  styles.tabText,
                  { color: mode === 'reset' ? palette.royal : palette.textSubtle },
                ]}
              >
                Recover
              </Text>
            </TouchableOpacity>
          </View>

          {authNotice && (
            <View
              style={[
                styles.warningBanner,
                { backgroundColor: palette.warningTint, borderColor: palette.warningBorder },
              ]}
            >
              <Text style={[styles.warningText, { color: palette.warning }]}>{authNotice}</Text>
            </View>
          )}
          {errorMsg && (
            <View
              style={[
                styles.errorBanner,
                { backgroundColor: palette.dangerTint, borderColor: palette.dangerBorder },
              ]}
            >
              <Text style={[styles.errorText, { color: palette.danger }]}>{errorMsg}</Text>
            </View>
          )}
          {successMsg && (
            <View
              style={[
                styles.successBanner,
                { backgroundColor: palette.successTint, borderColor: palette.successBorder },
              ]}
            >
              <Text style={[styles.successText, { color: palette.success }]}>{successMsg}</Text>
            </View>
          )}

          {mode === 'login' && (
            <View style={styles.formGap}>
              <View>
                <Text style={[styles.label, { color: palette.textMuted }]}>Username or Email</Text>
                <TextInput
                  style={[
                    styles.input,
                    {
                      backgroundColor: palette.surfaceAlt,
                      borderColor: palette.borderStrong,
                      color: palette.text,
                    },
                  ]}
                  value={username}
                  onChangeText={setUsername}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="e.g. lucky_player"
                  placeholderTextColor={palette.textSubtle}
                />
              </View>
              <View>
                <Text style={[styles.label, { color: palette.textMuted }]}>Password</Text>
                <TextInput
                  style={[
                    styles.input,
                    {
                      backgroundColor: palette.surfaceAlt,
                      borderColor: palette.borderStrong,
                      color: palette.text,
                    },
                  ]}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  placeholder="Enter password"
                  placeholderTextColor={palette.textSubtle}
                />
              </View>

              <TouchableOpacity
                onPress={() => void handleLogin()}
                disabled={busy}
                style={[
                  styles.submitBtn,
                  { backgroundColor: palette.royal },
                  busy && styles.submitBtnDisabled,
                ]}
              >
                {busy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <>
                    <Lock size={16} color="#FFFFFF" />
                    <Text style={styles.submitBtnText}>Sign In to Play</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}

          {mode === 'register' && (
            <View style={styles.formGap}>
              <View>
                <Text style={[styles.label, { color: palette.textMuted }]}>Username</Text>
                <TextInput
                  style={[
                    styles.input,
                    {
                      backgroundColor: palette.surfaceAlt,
                      borderColor: palette.borderStrong,
                      color: palette.text,
                    },
                  ]}
                  value={username}
                  onChangeText={setUsername}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="letters, numbers, _ . -"
                  placeholderTextColor={palette.textSubtle}
                />
              </View>
              <View>
                <Text style={[styles.label, { color: palette.textMuted }]}>Email</Text>
                <TextInput
                  style={[
                    styles.input,
                    {
                      backgroundColor: palette.surfaceAlt,
                      borderColor: palette.borderStrong,
                      color: palette.text,
                    },
                  ]}
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder="you@example.com"
                  placeholderTextColor={palette.textSubtle}
                />
              </View>
              <View>
                <Text style={[styles.label, { color: palette.textMuted }]}>
                  Display Name (optional)
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    {
                      backgroundColor: palette.surfaceAlt,
                      borderColor: palette.borderStrong,
                      color: palette.text,
                    },
                  ]}
                  value={displayName}
                  onChangeText={setDisplayName}
                  placeholder="How you appear on Winners Board"
                  placeholderTextColor={palette.textSubtle}
                />
              </View>
              <View>
                <Text style={[styles.label, { color: palette.textMuted }]}>
                  Password (min 6 chars)
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    {
                      backgroundColor: palette.surfaceAlt,
                      borderColor: palette.borderStrong,
                      color: palette.text,
                    },
                  ]}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  placeholder="Create a strong password"
                  placeholderTextColor={palette.textSubtle}
                />
              </View>

              <TouchableOpacity
                onPress={() => void handleRegister()}
                disabled={busy}
                style={[
                  styles.submitBtn,
                  { backgroundColor: palette.violet },
                  busy && styles.submitBtnDisabled,
                ]}
              >
                {busy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <>
                    <UserPlus size={16} color="#FFFFFF" />
                    <Text style={styles.submitBtnText}>Create Player Account</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}

          {mode === 'reset' && (
            <View style={styles.formGap}>
              <Text style={[styles.helperCopy, { color: palette.textMuted }]}>
                Request a password reset below, then enter the one-time reset code issued by an
                administrator.
              </Text>
              <View>
                <Text style={[styles.label, { color: palette.textMuted }]}>Username or Email</Text>
                <TextInput
                  style={[
                    styles.input,
                    {
                      backgroundColor: palette.surfaceAlt,
                      borderColor: palette.borderStrong,
                      color: palette.text,
                    },
                  ]}
                  value={resetIdentifier}
                  onChangeText={setResetIdentifier}
                  autoCapitalize="none"
                  placeholder="Username or email"
                  placeholderTextColor={palette.textSubtle}
                />
              </View>

              <TouchableOpacity
                onPress={() => void handleRequestReset()}
                disabled={busy}
                style={[
                  styles.secondaryBtn,
                  { backgroundColor: palette.surfaceAlt, borderColor: palette.borderStrong },
                ]}
              >
                <Text style={[styles.secondaryBtnText, { color: palette.royal }]}>
                  Request Reset Code
                </Text>
              </TouchableOpacity>

              <View style={[styles.divider, { backgroundColor: palette.border }]} />

              <View>
                <Text style={[styles.label, { color: palette.textMuted }]}>
                  One-Time Reset Code
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    {
                      backgroundColor: palette.surfaceAlt,
                      borderColor: palette.borderStrong,
                      color: palette.text,
                    },
                  ]}
                  value={resetToken}
                  onChangeText={setResetToken}
                  autoCapitalize="none"
                  placeholder="Paste reset code"
                  placeholderTextColor={palette.textSubtle}
                />
              </View>
              <View>
                <Text style={[styles.label, { color: palette.textMuted }]}>New Password</Text>
                <TextInput
                  style={[
                    styles.input,
                    {
                      backgroundColor: palette.surfaceAlt,
                      borderColor: palette.borderStrong,
                      color: palette.text,
                    },
                  ]}
                  value={resetNewPassword}
                  onChangeText={setResetNewPassword}
                  secureTextEntry
                  placeholder="Min 6 characters"
                  placeholderTextColor={palette.textSubtle}
                />
              </View>

              <TouchableOpacity
                onPress={() => void handleConfirmReset()}
                disabled={busy}
                style={[
                  styles.submitBtn,
                  { backgroundColor: palette.royal },
                  busy && styles.submitBtnDisabled,
                ]}
              >
                {busy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <>
                    <KeyRound size={16} color="#FFFFFF" />
                    <Text style={styles.submitBtnText}>
                      {resetRequested ? 'Confirm New Password' : 'Reset With Code'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}

          <View style={styles.securityNote}>
            <ShieldCheck size={14} color={palette.tealDark} />
            <Text style={[styles.securityText, { color: palette.textSubtle }]}>
              Sessions are stored encrypted on device via Keychain / Keystore.
            </Text>
          </View>
        </View>

        {/* Optional Server Connection Override */}
        <TouchableOpacity
          onPress={() => {
            setServerDraft(serverUrl);
            setShowServerBox((v) => !v);
          }}
          style={styles.serverToggle}
        >
          <Server size={14} color="#93C5FD" />
          <Text style={styles.serverToggleText}>API Server: {serverUrl}</Text>
        </TouchableOpacity>

        {showServerBox && (
          <View style={[styles.serverCard, { backgroundColor: palette.surface }]}>
            <Text style={[styles.label, { color: palette.textMuted }]}>Backend Server URL</Text>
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
              placeholder="http://10.0.2.2:3000 or https://..."
              placeholderTextColor={palette.textSubtle}
            />
            <View style={styles.serverActions}>
              <TouchableOpacity
                onPress={() => {
                  setServerDraft('');
                  void updateServerUrl(null).then(() => setShowServerBox(false));
                }}
                style={[
                  styles.secondaryBtn,
                  { backgroundColor: palette.surfaceAlt, borderColor: palette.borderStrong },
                ]}
              >
                <Text style={[styles.secondaryBtnText, { color: palette.text }]}>Use Default</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => void handleSaveServerUrl()}
                style={[styles.submitBtn, { paddingHorizontal: 18, backgroundColor: palette.royal }]}
              >
                <Text style={styles.submitBtnText}>Save URL</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#172554',
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    gap: 16,
  },
  brandHeader: {
    alignItems: 'center',
    gap: 8,
  },
  brandTitle: {
    fontSize: 28,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: -0.4,
  },
  brandSub: {
    fontSize: 12.5,
    color: '#CBD5E1',
    textAlign: 'center',
  },
  card: {
    borderRadius: RADII.xxl,
    padding: 18,
    gap: 14,
  },
  tabRow: {
    flexDirection: 'row',
    borderRadius: RADII.full,
    padding: 4,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: RADII.full,
    alignItems: 'center',
  },
  tabText: {
    fontSize: 13,
    fontWeight: '800',
  },
  formGap: {
    gap: 12,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 5,
  },
  input: {
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
  },
  submitBtn: {
    borderRadius: RADII.lg,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  submitBtnDisabled: {
    opacity: 0.65,
  },
  submitBtnText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 14.5,
  },
  secondaryBtn: {
    borderWidth: 1,
    borderRadius: RADII.lg,
    paddingVertical: 11,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  secondaryBtnText: {
    fontWeight: '800',
    fontSize: 13,
  },
  helperCopy: {
    fontSize: 12,
    lineHeight: 17,
  },
  divider: {
    height: 1,
  },
  errorBanner: {
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: 10,
  },
  errorText: {
    fontSize: 12,
    fontWeight: '600',
  },
  warningBanner: {
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: 10,
  },
  warningText: {
    fontSize: 12,
    fontWeight: '600',
  },
  successBanner: {
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: 10,
  },
  successText: {
    fontSize: 12,
    fontWeight: '600',
  },
  securityNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 4,
  },
  securityText: {
    flex: 1,
    fontSize: 11,
  },
  serverToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
  },
  serverToggleText: {
    color: '#BFDBFE',
    fontSize: 11,
    fontWeight: '600',
  },
  serverCard: {
    borderRadius: RADII.xl,
    padding: 14,
    gap: 10,
  },
  serverActions: {
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'flex-end',
  },
});
