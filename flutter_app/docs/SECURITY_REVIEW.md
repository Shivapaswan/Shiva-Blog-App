# Shiva Blog Security Review (Flutter & WordPress Server)

## 1. WordPress Server & API Controls
1. **XML-RPC Disabled**: All app and proxy requests target `/wp-json/wp/v2` exclusively. Block `/xmlrpc.php` at the web server / Cloudflare WAF (`location = /xmlrpc.php { deny all; }`).
2. **HTTPS Only**: `AndroidManifest.xml` (`usesCleartextTraffic="false"`), iOS `Info.plist` (`NSAllowsArbitraryLoads = false`), and `server.ts` reject all non-HTTPS URLs.
3. **No Embedded WordPress Credentials**: Zero administrator usernames, passwords, or WordPress Application Passwords exist in Flutter or web client code.
4. **API Response Validation & Sanitization**: Both `server.ts` and `article.dart` verify JSON schemas, upgrade `http://` links on `shivapaswan.com.np` to `https://`, and iteratively strip `<script>`, `<iframe>`, `<svg>`, `<style>`, `on*` attributes, and unsafe URL schemes.
5. **Rate Limiting**: Express API applies 90 req/min general rate limiting and 12 req/min strict rate limiting on notification dispatch; Cloudflare/Nginx rate limiting is recommended upstream on `/wp-json/wp/v2/*`.

## 2. Flutter Mobile & Firebase Security Controls
6. **Keystore & Keychain Storage**: `SecureStorageService` stores FCM token metadata and session timestamps in Android Keystore (`EncryptedSharedPreferences`) and iOS Keychain (`KeychainAccessibility.first_unlock`).
7. **Token & Session Lifecycle**: `server.ts` verifies Firebase ID tokens via `verifyIdToken()`, enforces a 7-day `auth_time` maximum session age, rejects expired tokens (`TOKEN_EXPIRED`), and enforces sign-out revocation (`POST /api/auth/revoke`). Note: Global Firebase Auth token revocation checking (`verifyIdToken(token, true)`) requires a user-owned Firebase project with `roles/firebaseauth.viewer` IAM.
8. **Server-Side Notification Protection**: User notification endpoints require verified `Authorization: Bearer <idToken>`. Webhook dispatch requires `X-Webhook-Secret` verified in constant time via `crypto.timingSafeEqual` against `process.env.WP_NOTIFICATION_WEBHOOK_SECRET`, and Firebase Admin SDK FCM dispatching lives exclusively in server code (`server_notification_service/fcm_dispatcher.ts`).
9. **Bookmark Sync Authorization**: `firestore.rules` enforces owner-only reads/writes (`request.auth.uid == userId`), verified email (`email_verified == true`), Master Gate parent profile checks, strict `hasOnly()` key validation, and HTTPS domain regex checks on bookmark URLs. Client-side authorization is never trusted alone.
10. **Privacy-Friendly Logging**: Server logs mask UIDs and device tokens with truncated SHA-256 digests and never emit emails, raw IPs, JWTs, or FCM device tokens.
