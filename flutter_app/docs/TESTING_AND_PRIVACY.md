# Testing Documentation, Privacy Policy & Permissions

## 1. Testing Verification Matrix

| Area | Verification Case | Expected Outcome |
|---|---|---|
| WordPress REST API | Fetch `/wp-json/wp/v2/posts?_embed=1` over HTTPS | Returns valid JSON list; rejects any `http://` URL; never calls `xmlrpc.php` |
| Categories | Tap Lok Sewa (`8`), Bank Job (`4`), NEB (`505`), SEE (`564`) | Filters feed accurately and resets pagination |
| Search | Search `Lok Sewa` or `SEE` | Queries WP search endpoint online; falls back to SQLite/IndexedDB offline |
| Offline Reading | Toggle Airplane Mode, open Saved tab & cached articles | Saved HTML and cached images render cleanly without network errors |
| Online Re-sync | Save/remove bookmark offline, restore network | Pending queue flushes automatically to Firestore |
| Theme Persistence | Switch Light / Dark / System, restart app | Selected theme restores immediately on launch |
| Auth & Guest Mode | Browse as Guest, then Sign In with Google | Guest mode works without login; authenticated users sync `/users/{uid}/bookmarks` |
| Security Rules | Attempt cross-user read or unverified write to Firestore | Rejected with `PERMISSION_DENIED` |

### Automated Checks
- Run `flutter test` for Dart unit/widget verification.
- Run `npx eslint firestore.rules` to audit Firestore security rules.
- Run `npm run lint` and `npm run build` on the companion web runtime.

---

## 2. Privacy Policy Summary (Shiva Blog)
- **Data Collected**:
  - *Guest Mode*: Zero personal data leaves your device. Bookmarks, theme choices, and cached articles are stored locally on your device.
  - *Optional Authenticated Mode*: If you choose to sign in, your display name, verified email address, saved bookmarks, theme preference, and notification topic preferences are stored in your private owner-isolated Firebase Firestore document (`/users/{uid}`).
- **Data Sharing**: Shiva Blog does not sell, rent, or share user data with third-party ad networks or data brokers.
- **Data Deletion**: Authenticated users can remove individual bookmarks anytime or request full account deletion by contacting `info@shivapaswan.com.np`.

## 3. App Permissions Documentation

### Android (`AndroidManifest.xml`)
- `android.permission.INTERNET`: Required to fetch news, job notices, and exam updates from `https://www.shivapaswan.com.np` over HTTPS.
- `android.permission.ACCESS_NETWORK_STATE`: Detects online/offline transitions to switch between live API fetches and local cached reading seamlessly.
- `android.permission.POST_NOTIFICATIONS` (Android 13+): Requested only if the user enables push alerts for new posts, job vacancies, SEE/NEB results, or exam routines.

### iOS (`Info.plist`)
- `NSAppTransportSecurity` (`NSAllowsArbitraryLoads = false`): Enforces TLS/HTTPS on all network requests.
- `UIBackgroundModes -> remote-notification`: Allows Firebase Cloud Messaging alerts for exam notices and vacancies when granted by the user.
