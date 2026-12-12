import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Bell, X } from 'lucide-react-native';

import type { RootStackParamList } from './src/navigation/types';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { GameProvider, useGame } from './src/context/GameContext';
import { LanguageProvider } from './src/context/LanguageContext';
import { AuthScreen } from './src/screens/AuthScreen';
import { PlayScreen } from './src/screens/PlayScreen';
import { HistoryScreen } from './src/screens/HistoryScreen';
import { WalletScreen } from './src/screens/WalletScreen';
import { NotificationsScreen } from './src/screens/NotificationsScreen';
import { AccountScreen } from './src/screens/AccountScreen';
import { BrandMark } from './src/components/BrandMark';
import { DARK_THEME, getThemePalette, RADII, SHADOWS } from './src/theme/tokens';

const Stack = createNativeStackNavigator<RootStackParamList>();

function AuthenticatedStack() {
  const insets = useSafeAreaInsets();
  const { preferences, latestToast, dismissToast } = useGame();
  const palette = getThemePalette(preferences.themeMode);

  return (
    <View style={[styles.flexOne, { backgroundColor: palette.bg }]}>
      <StatusBar style={preferences.themeMode === 'dark' ? 'light' : 'dark'} />
      <NavigationContainer>
        <Stack.Navigator
          initialRouteName="Home"
          screenOptions={{
            headerShown: false,
            animation: 'slide_from_right',
            contentStyle: { backgroundColor: palette.bg },
          }}
        >
          <Stack.Screen name="Home" component={PlayScreen} />
          <Stack.Screen name="Wallet" component={WalletScreen} />
          <Stack.Screen name="History" component={HistoryScreen} />
          <Stack.Screen name="Notifications" component={NotificationsScreen} />
          <Stack.Screen name="Account" component={AccountScreen} />
        </Stack.Navigator>
      </NavigationContainer>

      {latestToast && (
        <View
          style={[
            styles.toast,
            SHADOWS.floating,
            {
              top: Math.max(12, insets.top + 8),
              backgroundColor: palette.navy,
              borderColor: palette.teal,
            },
          ]}
        >
          <View style={[styles.toastIcon, { backgroundColor: 'rgba(20, 184, 166, 0.2)' }]}>
            <Bell size={16} color={palette.teal} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.toastTitle, { color: palette.teal }]} numberOfLines={1}>
              {latestToast.title}
            </Text>
            <Text style={styles.toastBody} numberOfLines={2}>
              {latestToast.message}
            </Text>
          </View>
          <TouchableOpacity onPress={dismissToast} style={styles.toastClose}>
            <X size={16} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

function RootRouter() {
  const { user, bootstrapping } = useAuth();

  if (bootstrapping) {
    return (
      <View style={styles.splash}>
        <StatusBar style="light" />
        <BrandMark size={52} showWordmark themeMode="dark" />
        <ActivityIndicator size="large" color={DARK_THEME.teal} style={{ marginTop: 14 }} />
      </View>
    );
  }

  if (!user) {
    return (
      <>
        <StatusBar style="light" />
        <AuthScreen />
      </>
    );
  }

  return (
    <GameProvider>
      <AuthenticatedStack />
    </GameProvider>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <LanguageProvider>
        <AuthProvider>
          <RootRouter />
        </AuthProvider>
      </LanguageProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  flexOne: { flex: 1 },
  splash: {
    flex: 1,
    backgroundColor: DARK_THEME.navyDark,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  toast: {
    position: 'absolute',
    left: 14,
    right: 14,
    borderWidth: 1,
    borderRadius: RADII.lg,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  toastIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toastTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  toastBody: {
    color: '#FFFFFF',
    fontSize: 12,
    marginTop: 2,
  },
  toastClose: {
    padding: 4,
  },
});
