import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { authFetch } from './apiClient';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

let registeredExpoToken: string | null = null;

export async function initializeNotificationChannel(): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('bingo-alerts', {
      name: 'Bingo & Wallet Alerts',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 200, 120, 200],
      lightColor: '#14B8A6',
      sound: 'default',
    });
  }
}

export async function registerDevicePushTokenWithBackend(): Promise<{
  granted: boolean;
  expoPushToken: string | null;
  reason?: string;
}> {
  if (Platform.OS === 'web') {
    return { granted: false, expoPushToken: null, reason: 'Push tokens are native iOS/Android only.' };
  }

  await initializeNotificationChannel();

  const existing = await Notifications.getPermissionsAsync();
  let finalStatus = existing.status;
  if (finalStatus !== 'granted') {
    const requested = await Notifications.requestPermissionsAsync();
    finalStatus = requested.status;
  }

  if (finalStatus !== 'granted') {
    return { granted: false, expoPushToken: null, reason: 'Notification permission denied.' };
  }

  if (!Device.isDevice) {
    // Emulators/simulators can still display local notifications cleanly
    return {
      granted: true,
      expoPushToken: null,
      reason: 'Simulator/emulator granted local notifications (remote push requires a physical device).',
    };
  }

  try {
    const projectId =
      process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim() ||
      (Constants.expoConfig?.extra?.eas?.projectId as string | undefined) ||
      Constants.easConfig?.projectId;

    if (!projectId) {
      return {
        granted: true,
        expoPushToken: null,
        reason: 'Local notifications ready (configure EXPO_PUBLIC_EAS_PROJECT_ID for remote push).',
      };
    }

    const tokenResult = await Notifications.getExpoPushTokenAsync({ projectId });
    const expoPushToken = tokenResult.data;
    if (expoPushToken) {
      registeredExpoToken = expoPushToken;
      await authFetch('/api/notifications/push-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expoPushToken,
          platform: Platform.OS,
          deviceName: Device.modelName || Device.deviceName || 'Mobile Device',
          appVersion: Constants.expoConfig?.version || '1.0.0',
        }),
      });
    }
    return { granted: true, expoPushToken: expoPushToken || null };
  } catch (err) {
    return {
      granted: true,
      expoPushToken: null,
      reason: err instanceof Error ? err.message : 'Unable to fetch remote push token.',
    };
  }
}

export async function unregisterDevicePushToken(): Promise<void> {
  if (!registeredExpoToken) return;
  const tokenToRemove = registeredExpoToken;
  registeredExpoToken = null;
  try {
    await authFetch('/api/notifications/push-token', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expoPushToken: tokenToRemove }),
    });
  } catch {
    // Best-effort cleanup
  }
}

export async function triggerLocalPushAlert(
  title: string,
  body: string,
  data?: Record<string, unknown>
): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const perms = await Notifications.getPermissionsAsync();
    if (perms.status !== 'granted') return;
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data: data || {},
        sound: 'default',
      },
      trigger: null,
    });
  } catch {
    // Ignore notification scheduling error
  }
}
