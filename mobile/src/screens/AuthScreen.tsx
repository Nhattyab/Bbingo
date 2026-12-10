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
import { KeyRound, Lock, Server, ShieldCheck, Trophy, UserPlus } from 'lucide-react-native';
import { useAuth } from '../context/AuthContext';
import { COLORS, RADII } from '../theme/tokens';

type AuthMode = 'login' | 'register' | 'reset';

export const AuthScreen: React.FC = () => {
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
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {/* Brand Header */}
        <View style={styles.brandHeader}>
          <View style={styles.logoCircle}>
            <Trophy size={28} color={COLORS.teal} />
          </View>
          <Text style={styles.brandTitle}>MY Bingo</Text>
          <Text style={styles.brandSub}>
            Championship Mobile · Shared Live Wallet & Gameplay
          </Text>
        </View>

        {/* Auth Card */}
        <View style={styles.card}>
          {/* Mode Tabs */}
          <View style={styles.tabRow}>
            <TouchableOpacity
              onPress={() => {
                setMode('login');
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              style={[styles.tabBtn, mode === 'login' && styles.tabBtnActive]}
            >
              <Text style={[styles.tabText, mode === 'login' && styles.tabTextActive]}>
                Sign In
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setMode('register');
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              style={[styles.tabBtn, mode === 'register' && styles.tabBtnActive]}
            >
              <Text style={[styles.tabText, mode === 'register' && styles.tabTextActive]}>
                Register
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setMode('reset');
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              style={[styles.tabBtn, mode === 'reset' && styles.tabBtnActive]}
            >
              <Text style={[styles.tabText, mode === 'reset' && styles.tabTextActive]}>
                Recover
              </Text>
            </TouchableOpacity>
          </View>

          {authNotice && (
            <View style={styles.warningBanner}>
              <Text style={styles.warningText}>{authNotice}</Text>
            </View>
          )}
          {errorMsg && (
            <View style={styles.errorBanner}>
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          )}
          {successMsg && (
            <View style={styles.successBanner}>
              <Text style={styles.successText}>{successMsg}</Text>
            </View>
          )}

          {mode === 'login' && (
            <View style={styles.formGap}>
              <View>
                <Text style={styles.label}>Username or Email</Text>
                <TextInput
                  style={styles.input}
                  value={username}
                  onChangeText={setUsername}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="e.g. lucky_player"
                  placeholderTextColor={COLORS.textSubtle}
                />
              </View>
              <View>
                <Text style={styles.label}>Password</Text>
                <TextInput
                  style={styles.input}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  placeholder="Enter password"
                  placeholderTextColor={COLORS.textSubtle}
                />
              </View>

              <TouchableOpacity
                onPress={handleLogin}
                disabled={busy}
                style={[styles.submitBtn, busy && styles.submitBtnDisabled]}
              >
                {busy ? (
                  <ActivityIndicator color={COLORS.white} />
                ) : (
                  <>
                    <Lock size={16} color={COLORS.white} />
                    <Text style={styles.submitBtnText}>Sign In to Play</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}

          {mode === 'register' && (
            <View style={styles.formGap}>
              <View>
                <Text style={styles.label}>Username</Text>
                <TextInput
                  style={styles.input}
                  value={username}
                  onChangeText={setUsername}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="letters, numbers, _ . -"
                  placeholderTextColor={COLORS.textSubtle}
                />
              </View>
              <View>
                <Text style={styles.label}>Email</Text>
                <TextInput
                  style={styles.input}
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder="you@example.com"
                  placeholderTextColor={COLORS.textSubtle}
                />
              </View>
              <View>
                <Text style={styles.label}>Display Name (optional)</Text>
                <TextInput
                  style={styles.input}
                  value={displayName}
                  onChangeText={setDisplayName}
                  placeholder="How you appear on Winners Board"
                  placeholderTextColor={COLORS.textSubtle}
                />
              </View>
              <View>
                <Text style={styles.label}>Password (min 6 chars)</Text>
                <TextInput
                  style={styles.input}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  placeholder="Create a strong password"
                  placeholderTextColor={COLORS.textSubtle}
                />
              </View>

              <TouchableOpacity
                onPress={handleRegister}
                disabled={busy}
                style={[styles.submitBtn, busy && styles.submitBtnDisabled]}
              >
                {busy ? (
                  <ActivityIndicator color={COLORS.white} />
                ) : (
                  <>
                    <UserPlus size={16} color={COLORS.white} />
                    <Text style={styles.submitBtnText}>Create Player Account</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}

          {mode === 'reset' && (
            <View style={styles.formGap}>
              <Text style={styles.helperCopy}>
                Request a password reset below, then enter the one-time reset code issued by an administrator.
              </Text>
              <View>
                <Text style={styles.label}>Username or Email</Text>
                <TextInput
                  style={styles.input}
                  value={resetIdentifier}
                  onChangeText={setResetIdentifier}
                  autoCapitalize="none"
                  placeholder="Username or email"
                  placeholderTextColor={COLORS.textSubtle}
                />
              </View>

              <TouchableOpacity
                onPress={handleRequestReset}
                disabled={busy}
                style={styles.secondaryBtn}
              >
                <Text style={styles.secondaryBtnText}>Request Reset Code</Text>
              </TouchableOpacity>

              <View style={styles.divider} />

              <View>
                <Text style={styles.label}>One-Time Reset Code</Text>
                <TextInput
                  style={styles.input}
                  value={resetToken}
                  onChangeText={setResetToken}
                  autoCapitalize="none"
                  placeholder="Paste reset code"
                  placeholderTextColor={COLORS.textSubtle}
                />
              </View>
              <View>
                <Text style={styles.label}>New Password</Text>
                <TextInput
                  style={styles.input}
                  value={resetNewPassword}
                  onChangeText={setResetNewPassword}
                  secureTextEntry
                  placeholder="Min 6 characters"
                  placeholderTextColor={COLORS.textSubtle}
                />
              </View>

              <TouchableOpacity
                onPress={handleConfirmReset}
                disabled={busy}
                style={[styles.submitBtn, busy && styles.submitBtnDisabled]}
              >
                {busy ? (
                  <ActivityIndicator color={COLORS.white} />
                ) : (
                  <>
                    <KeyRound size={16} color={COLORS.white} />
                    <Text style={styles.submitBtnText}>
                      {resetRequested ? 'Confirm New Password' : 'Reset With Code'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}

          <View style={styles.securityNote}>
            <ShieldCheck size={14} color={COLORS.tealDark} />
            <Text style={styles.securityText}>
              Sessions are stored encrypted on device via Keychain / Keystore.
            </Text>
          </View>
        </View>

        {/* Optional Server Connection Override for LAN / Emulator testing */}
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
          <View style={styles.serverCard}>
            <Text style={styles.label}>Backend Server URL</Text>
            <TextInput
              style={styles.input}
              value={serverDraft}
              onChangeText={setServerDraft}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="http://10.0.2.2:3000 or https://..."
              placeholderTextColor={COLORS.textSubtle}
            />
            <View style={styles.serverActions}>
              <TouchableOpacity
                onPress={() => {
                  setServerDraft('');
                  void updateServerUrl(null).then(() => setShowServerBox(false));
                }}
                style={styles.secondaryBtn}
              >
                <Text style={styles.secondaryBtnText}>Use Default</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleSaveServerUrl} style={styles.submitBtn}>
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
    backgroundColor: COLORS.navy,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
    gap: 16,
  },
  brandHeader: {
    alignItems: 'center',
    gap: 6,
  },
  logoCircle: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: COLORS.navySoft,
    borderWidth: 1,
    borderColor: '#3B82F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitle: {
    fontSize: 26,
    fontWeight: '900',
    color: COLORS.white,
  },
  brandSub: {
    fontSize: 12,
    color: '#CBD5E1',
    textAlign: 'center',
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    padding: 18,
    gap: 14,
  },
  tabRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: RADII.md,
    padding: 4,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: RADII.sm,
    alignItems: 'center',
  },
  tabBtnActive: {
    backgroundColor: COLORS.white,
  },
  tabText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSubtle,
  },
  tabTextActive: {
    color: COLORS.navy,
  },
  formGap: {
    gap: 12,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textMuted,
    marginBottom: 5,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.bg,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
    color: COLORS.text,
  },
  submitBtn: {
    backgroundColor: COLORS.navy,
    borderRadius: RADII.md,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  submitBtnDisabled: {
    opacity: 0.65,
  },
  submitBtnText: {
    color: COLORS.white,
    fontWeight: '800',
    fontSize: 14,
  },
  secondaryBtn: {
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADII.md,
    paddingVertical: 11,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  secondaryBtnText: {
    color: COLORS.navy,
    fontWeight: '700',
    fontSize: 13,
  },
  helperCopy: {
    fontSize: 12,
    color: COLORS.textMuted,
    lineHeight: 17,
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.border,
  },
  errorBanner: {
    backgroundColor: COLORS.dangerTint,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
    borderRadius: RADII.md,
    padding: 10,
  },
  errorText: {
    color: COLORS.danger,
    fontSize: 12,
    fontWeight: '600',
  },
  warningBanner: {
    backgroundColor: COLORS.warningTint,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    borderRadius: RADII.md,
    padding: 10,
  },
  warningText: {
    color: COLORS.warning,
    fontSize: 12,
    fontWeight: '600',
  },
  successBanner: {
    backgroundColor: COLORS.successTint,
    borderWidth: 1,
    borderColor: COLORS.successBorder,
    borderRadius: RADII.md,
    padding: 10,
  },
  successText: {
    color: COLORS.success,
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
    color: COLORS.textSubtle,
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
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    padding: 14,
    gap: 10,
  },
  serverActions: {
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'flex-end',
  },
});
