import Constants from 'expo-constants';
import { Platform } from 'react-native';

function getDefaultHostUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (envUrl) {
    return envUrl.replace(/\/+$/, '');
  }
  const extraUrl =
    typeof Constants.expoConfig?.extra?.apiUrl === 'string'
      ? Constants.expoConfig.extra.apiUrl.trim()
      : '';
  if (extraUrl && extraUrl !== 'http://localhost:3000') {
    return extraUrl.replace(/\/+$/, '');
  }
  // Android emulator maps host loopback to 10.0.2.2
  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:3000';
  }
  return 'http://localhost:3000';
}

let activeApiBaseUrl = getDefaultHostUrl();

export function getApiBaseUrl(): string {
  return activeApiBaseUrl;
}

export function setApiBaseUrl(nextUrl: string | null): string {
  const cleaned = (nextUrl || '').trim().replace(/\/+$/, '');
  if (!cleaned) {
    activeApiBaseUrl = getDefaultHostUrl();
    return activeApiBaseUrl;
  }
  if (!/^https?:\/\/.+/i.test(cleaned)) {
    throw new Error('Server URL must begin with http:// or https://');
  }
  activeApiBaseUrl = cleaned;
  return activeApiBaseUrl;
}

export function buildApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${activeApiBaseUrl}${normalized}`;
}

export function getDefaultApiBaseUrl(): string {
  return getDefaultHostUrl();
}
