import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Bell, History, Trophy, User as UserIcon, Wallet, X } from 'lucide-react-native';

import { AuthProvider, useAuth } from './src/context/AuthContext';
import { GameProvider, useGame } from './src/context/GameContext';
import { LanguageProvider, useLanguage } from './src/context/LanguageContext';
import { AuthScreen } from './src/screens/AuthScreen';
import { PlayScreen } from './src/screens/PlayScreen';
import { HistoryScreen } from './src/screens/HistoryScreen';
import { WalletScreen } from './src/screens/WalletScreen';
import { NotificationsScreen } from './src/screens/NotificationsScreen';
import { AccountScreen } from './src/screens/AccountScreen';
import { COLORS, RADII } from './src/theme/tokens';

const Tab = createBottomTabNavigator();

function AuthenticatedTabs() {
  const { t } = useLanguage();
  const { unreadNotificationsCount, latestToast, dismissToast } = useGame();

  return (
    <View style={styles.flexOne}>
      <NavigationContainer>
        <Tab.Navigator
          screenOptions={{
            headerStyle: { backgroundColor: COLORS.navy },
            headerTintColor: COLORS.white,
            headerTitleStyle: { fontWeight: '800', fontSize: 16 },
            tabBarActiveTintColor: COLORS.navy,
            tabBarInactiveTintColor: COLORS.textSubtle,
            tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
            tabBarStyle: {
              backgroundColor: COLORS.surface,
              borderTopColor: COLORS.border,
              height: 60,
              paddingBottom: 6,
              paddingTop: 4,
            },
          }}
        >
          <Tab.Screen
            name="Play"
            component={PlayScreen}
            options={{
              title: t.appName,
              tabBarLabel: t.homeGame.split('/')[0].trim(),
              tabBarIcon: ({ color, size }) => <Trophy color={color} size={size} />,
            }}
          />
          <Tab.Screen
            name="History"
            component={HistoryScreen}
            options={{
              title: t.gameHistory,
              tabBarLabel: t.gameHistory,
              tabBarIcon: ({ color, size }) => <History color={color} size={size} />,
            }}
          />
          <Tab.Screen
            name="Wallet"
            component={WalletScreen}
            options={{
              title: t.walletTitle,
              tabBarLabel: t.walletTitle,
              tabBarIcon: ({ color, size }) => <Wallet color={color} size={size} />,
            }}
          />
          <Tab.Screen
            name="Alerts"
            component={NotificationsScreen}
            options={{
              title: t.notifications,
              tabBarLabel: t.notifications,
              tabBarBadge: unreadNotificationsCount > 0 ? unreadNotificationsCount : undefined,
              tabBarIcon: ({ color, size }) => <Bell color={color} size={size} />,
            }}
          />
          <Tab.Screen
            name="Account"
            component={AccountScreen}
            options={{
              title: t.profile,
              tabBarLabel: t.profile,
              tabBarIcon: ({ color, size }) => <UserIcon color={color} size={size} />,
            }}
          />
        </Tab.Navigator>
      </NavigationContainer>

      {latestToast && (
        <View style={styles.toast}>
          <View style={{ flex: 1 }}>
            <Text style={styles.toastTitle} numberOfLines={1}>
              {latestToast.title}
            </Text>
            <Text style={styles.toastBody} numberOfLines={2}>
              {latestToast.message}
            </Text>
          </View>
          <TouchableOpacity onPress={dismissToast} style={styles.toastClose}>
            <X size={16} color={COLORS.white} />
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
        <Trophy size={40} color={COLORS.teal} />
        <Text style={styles.splashTitle}>MY Bingo</Text>
        <ActivityIndicator size="large" color={COLORS.teal} style={{ marginTop: 12 }} />
      </View>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  return (
    <GameProvider>
      <AuthenticatedTabs />
    </GameProvider>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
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
    backgroundColor: COLORS.navy,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  splashTitle: {
    color: COLORS.white,
    fontSize: 26,
    fontWeight: '900',
  },
  toast: {
    position: 'absolute',
    top: 52,
    left: 14,
    right: 14,
    backgroundColor: COLORS.navyDark,
    borderWidth: 1,
    borderColor: COLORS.teal,
    borderRadius: RADII.lg,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  toastTitle: {
    color: COLORS.teal,
    fontSize: 13,
    fontWeight: '800',
  },
  toastBody: {
    color: COLORS.white,
    fontSize: 12,
    marginTop: 2,
  },
  toastClose: {
    padding: 4,
  },
});
