import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const AUTH_TOKEN_KEY = 'mybingo_auth_token_v1';
const LANGUAGE_KEY = 'mybingo_language_v1';
const PREFERENCES_KEY = 'mybingo_preferences_v1';
const API_URL_KEY = 'mybingo_api_url_v1';

export type BoardColumnsPref = 2 | 3 | 4 | null;
export type CardSortPref = 'default' | 'registered' | 'marked';

export interface MobilePreferences {
  soundEnabled: boolean;
  voiceCallerEnabled: boolean;
  vibrationEnabled: boolean;
  notificationsEnabled: boolean;
  autoCompleteEnabled: boolean;
  themeMode: 'light' | 'dark';
  boardColumns: BoardColumnsPref;
  sortCards: CardSortPref;
  hideUnregistered: boolean;
}

export const DEFAULT_MOBILE_PREFERENCES: MobilePreferences = {
  soundEnabled: true,
  voiceCallerEnabled: true,
  vibrationEnabled: true,
  notificationsEnabled: true,
  autoCompleteEnabled: false,
  themeMode: 'light',
  boardColumns: null,
  sortCards: 'default',
  hideUnregistered: false,
};

async function setItem(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      globalThis.localStorage?.setItem(key, value);
    } catch {
      // Ignore storage failures in restricted web context
    }
    return;
  }
  await SecureStore.setItemAsync(key, value, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

async function getItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      return globalThis.localStorage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }
  return SecureStore.getItemAsync(key);
}

async function deleteItem(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      globalThis.localStorage?.removeItem(key);
    } catch {
      // Ignore
    }
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export async function saveAuthToken(token: string): Promise<void> {
  await setItem(AUTH_TOKEN_KEY, token.trim());
}

export async function loadAuthToken(): Promise<string | null> {
  const token = await getItem(AUTH_TOKEN_KEY);
  return token && token.trim().length > 0 ? token.trim() : null;
}

export async function clearAuthToken(): Promise<void> {
  await deleteItem(AUTH_TOKEN_KEY);
}

export async function saveLanguagePref(lang: 'en' | 'am'): Promise<void> {
  await setItem(LANGUAGE_KEY, lang);
}

export async function loadLanguagePref(): Promise<'en' | 'am'> {
  const val = await getItem(LANGUAGE_KEY);
  return val === 'am' ? 'am' : 'en';
}

export async function saveMobilePreferences(prefs: MobilePreferences): Promise<void> {
  await setItem(PREFERENCES_KEY, JSON.stringify(prefs));
}

export async function loadMobilePreferences(): Promise<MobilePreferences> {
  try {
    const raw = await getItem(PREFERENCES_KEY);
    if (!raw) return DEFAULT_MOBILE_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<MobilePreferences>;
    const boardCols =
      parsed.boardColumns === 2 || parsed.boardColumns === 3 || parsed.boardColumns === 4
        ? parsed.boardColumns
        : null;
    const sortCards =
      parsed.sortCards === 'registered' || parsed.sortCards === 'marked'
        ? parsed.sortCards
        : 'default';
    return {
      soundEnabled: parsed.soundEnabled ?? true,
      voiceCallerEnabled: parsed.voiceCallerEnabled ?? true,
      vibrationEnabled: parsed.vibrationEnabled ?? true,
      notificationsEnabled: parsed.notificationsEnabled ?? true,
      autoCompleteEnabled: parsed.autoCompleteEnabled ?? false,
      themeMode: parsed.themeMode === 'dark' ? 'dark' : 'light',
      boardColumns: boardCols,
      sortCards,
      hideUnregistered: Boolean(parsed.hideUnregistered),
    };
  } catch {
    return DEFAULT_MOBILE_PREFERENCES;
  }
}

export async function saveCustomApiUrl(url: string | null): Promise<void> {
  if (!url || !url.trim()) {
    await deleteItem(API_URL_KEY);
    return;
  }
  await setItem(API_URL_KEY, url.trim().replace(/\/+$/, ''));
}

export async function loadCustomApiUrl(): Promise<string | null> {
  return getItem(API_URL_KEY);
}
