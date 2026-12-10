# MY Bingo Championship — Mobile App (Android & iOS)

Expo React Native client sharing the existing MY Bingo Node.js/Express/SQLite backend, user accounts, wallets, Verify.ET deposits, withdrawals, game history, notifications, and live Bingo SSE gameplay.

## Architecture Overview
- **Framework:** React Native + Expo SDK 52 (`mobile/`), strictly isolated from the root Vite React web app so existing web builds and Render deployments remain untouched.
- **Shared Domain Logic:** `mobile/scripts/sync-shared.mjs` mirrors canonical `src/types/bingo.ts`, `src/types/wallet.ts`, `src/utils/bingoRules.ts`, and `src/utils/translations.ts` into `mobile/src/shared/` so mobile and web enforce identical types, B-I-N-G-O rules, and English/Amharic copy while remaining self-contained for EAS Cloud builds.
- **Security:** Session Bearer tokens and user preferences are stored encrypted via `expo-secure-store` (iOS Keychain / Android EncryptedSharedPreferences). Financial calculations, Verify.ET deposit verification, withdrawal holds, and Bingo winner verification run exclusively on the backend server.
- **Real-Time Sync:** `MobileSSEClient` connects to `/api/auth/sse-ticket` and `/api/game/events?ticket=...` using incremental `XMLHttpRequest` streaming with heartbeat watchdogs, exponential backoff reconnection, and automatic foreground `AppState` resync.
- **Notifications:** Combines SSE `FINANCIAL_NOTIFICATION` / game events + local `expo-notifications` banners + backend push token registration (`/api/notifications/push-token`) stored in SQLite (`mobile_push_tokens`).

## Local Development
```bash
npm --prefix mobile install
npm --prefix mobile run sync:shared
npm --prefix mobile run typecheck
npm --prefix mobile run start
```

Configure `mobile/.env` from `mobile/.env.example`:
- **Android Emulator:** `EXPO_PUBLIC_API_URL=http://10.0.2.2:3000`
- **iOS Simulator:** `EXPO_PUBLIC_API_URL=http://localhost:3000`
- **Physical Device / Production:** `EXPO_PUBLIC_API_URL=https://your-bingo-server.example.com`

## Production Builds (EAS Build)
1. Install EAS CLI & sign in:
   ```bash
   npm install -g eas-cli
   eas login
   cd mobile
   eas init
   ```
2. Set `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_EAS_PROJECT_ID` in EAS Secrets / `eas.json` env.
3. Build Android & iOS production binaries:
   - **Android Internal APK:** `eas build --platform android --profile preview`
   - **Android Play Store AAB:** `eas build --platform android --profile production`
   - **iOS App Store IPA:** `eas build --platform ios --profile production`
4. Submit to stores:
   - `eas submit --platform android --profile production`
   - `eas submit --platform ios --profile production`

## Store Submission Checklist
- **Google Play Console:** App Bundle (`.aab`), Play App Signing enabled, Privacy Policy URL, Data Safety declaration (account credentials, financial ledger, device push token), `POST_NOTIFICATIONS` permission rationale, store screenshots & feature graphic.
- **Apple App Store Connect:** Bundle ID `et.mybingo.championship`, distribution certificate & provisioning profile, `ITSAppUsesNonExemptEncryption=false` set in `app.json`, Privacy Policy URL, Push Notifications capability enabled in Apple Developer Portal, review demo credentials.
