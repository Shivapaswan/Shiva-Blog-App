# Shiva Blog CMS — Installation, Architecture & Security Verification Report

## 1. Architecture Overview
- **Flutter Mobile Client (`flutter_app/lib/cms/`)**:
  - `models/cms_models.dart`: RBAC roles, capabilities, articles, media items, categories, editorial comments, submission history events, 7 notification types, conflict exception, and client HTML sanitizer.
  - `services/cms_api_service.dart`: HTTPS-only WordPress REST API (`wp/v2`) and connector (`shiva-cms/v1`) client with `SharedPreferences` 15-minute category caching, conflict detection (`HTTP 409`), image compression/upload, and editorial comments.
  - `services/cms_draft_sync_service.dart`: SQLite offline draft store with 2.5s auto-save debounce and automatic connectivity-triggered synchronization.
  - `services/cms_notification_service.dart`: Fetches server editorial notifications and merges local stale-draft reminders (`>24h`).
  - `widgets/`: `article_preview_dialog.dart`, `submission_history_sheet.dart`, `conflict_resolution_dialog.dart`, and `cms_notifications_tab.dart`.
  - `screens/cms_hub_screen.dart`, `screens/writer_apply_screen.dart`, `screens/cwm_users_screen.dart`: Material 3 (`#d1881f` orange + white branding and paired dark-mode surface tokens).
- **Web CMS & Proxy Server (`src/components/cms/`, `server.ts`)**:
  - Material 3 responsive editorial dashboard with block editor, live preview, search/filter/sort/pagination, submission history & comment thread, conflict resolution modal, and notification center.
- **WordPress Backend**:
  - HTTPS-only REST communication (`https://www.shivapaswan.com.np/wp-json/wp/v2` & `/wp-json/shiva-cms/v1`).
  - `xmlrpc_enabled => false` enforced by both the live server (`403 Forbidden`) and the connector plugin.

---

## 2. WordPress Connector Plugin (`shiva-blog-cms-connector` v2.8.0)
1. Zip the folder `flutter_app/wordpress_plugin/shiva-blog-cms-connector/` (containing `shiva-blog-cms-connector.php`).
2. In WordPress Admin (`https://www.shivapaswan.com.np/wp-admin`), go to **Plugins -> Add New -> Upload Plugin** and upload `shiva-blog-cms-connector.zip`.
3. Click **Activate Plugin**.
4. Core & Custom Authenticated Endpoints:
   - **WordPress Core REST Endpoints**:
     - `GET/POST /wp-json/wp/v2/posts` & `GET/POST /wp-json/wp/v2/posts/{id}`
     - `GET /wp-json/wp/v2/categories` & `GET /wp-json/wp/v2/tags`
     - `POST /wp-json/wp/v2/media`
     - `GET /wp-json/wp/v2/users/me`
   - **Authenticated Shiva CMS Connector Endpoints (`shiva-cms/v1`)**:
     - Auth & Session: `/auth/login`, `/auth/google`, `/auth/logout`, `/auth/forgot-password`, `/register`, `/me`, `/profile`, `/profile/avatar`
     - Writer & CWM RBAC: `/writer-apply`, `/cwm/users`, `/cwm/users/{id}/action`
     - Articles, History & Comments: `/articles`, `/articles/{id}`, `/articles/{id}/review`, `/articles/{id}/comments`
     - Notifications & Reminders: `/notifications`, `/notifications/{id}/read`, `/notifications/draft-reminders`
     - Media & Audit Logs: `/media`, `/audit-logs`
   - Every endpoint verifies authentication, server-side role capability, and object-level post authorship.

---

## 3. Security Architecture
- **HTTPS-Only API Communication**: All WordPress REST and proxy calls enforce `https://` scheme validation before dispatch.
- **Secure Token Storage**:
  - **Flutter**: `flutter_secure_storage` backed by **Android Keystore (`EncryptedSharedPreferences`)** and **iOS Keychain** (`lib/services/secure_storage_service.dart`). No credentials or admin secrets are stored in `SharedPreferences` or source code.
  - **Web**: Signed `scms1.` session tokens verified server-side with `AES-256-GCM` / `HMAC` and tracked in memory rather than exposed in client-side localStorage.
- **Token Expiration & Revocation**: Tokens carry expiry metadata and per-user token version revocation (`shiva_cms_token_version` / logout invalidation).
- **Server-Side RBAC & Ownership Checks**: Client UI checks are purely ergonomic; WordPress PHP, `server.ts`, and `firestore.rules` enforce role permissions and post ownership on every mutation.
- **CSRF & Origin Protection**: State-changing `/api/*` requests (`POST`, `PUT`, `PATCH`, `DELETE`) verify `Origin` against allowed app hosts (`HTTP 403` on cross-origin mismatch).
- **Input Validation & Output Sanitization**: `wp_kses_post`, server `sanitizeCmsRichHtml`, and client `sanitizeClientHtml` strip `<script>`, `<iframe>`, `<object>`, `<embed>`, inline `on*=` handlers, and `javascript:` URIs.
- **Secure Image Uploads**: Client compression (`<canvas>` / `flutter_image_compress`) + server `finfo` magic-byte inspection (`JPEG/PNG/WebP/GIF <= 5 MB`). Non-image binaries are rejected (`HTTP 415`).
- **Rate Limiting & Brute-Force Lockout**: Auth and comment/sync endpoints apply sliding-window rate limits and brute-force lockouts (`HTTP 429`).
- **Audit Logs & Safe Errors**: Immutable audit log records track auth events, role changes, submissions, reviews, comments, and media uploads without leaking stack traces.

---

## 4. Notifications, Offline Draft Auto-Save & Search Workflows
- **7 Editorial Notification Triggers**:
  1. `submitted` — Author submits article for review.
  2. `approved` — Reviewer approves article.
  3. `rejected` — Reviewer rejects article with reason.
  4. `published` — Article goes live.
  5. `needs_revision` — Reviewer requests author revisions.
  6. `editorial_comment` — Author or reviewer posts a comment on the article thread.
  7. `draft_reminder` — Automatic reminder for drafts untouched for over 24 hours (both server WP drafts and local offline SQLite/IndexedDB drafts).
- **Draft Auto-Save & Conflict Resolution**:
  - Debounced auto-save (~2.5s) to IndexedDB (Web) / SQLite (Flutter), last-saved timestamp indicator, automatic background sync when connectivity returns, unsaved-changes leave guards (`beforeunload` / `PopScope`), and revision conflict comparison (`HTTP 409`: Keep My Version & Overwrite vs Load Server Version).
- **Search & Article Management**:
  - Search by title/excerpt/tags, filter by status & category, sort by date (newest/oldest) & title (A–Z / Z–A), pagination, full sanitized **Article Preview**, and chronological **Submission History & Editorial Comments**.

---

## 5. Android & iOS Build Commands
Run these commands on a workstation with the **Flutter SDK**, **Android Studio / Android SDK**, and **Xcode** (for iOS):

```bash
cd flutter_app
flutter pub get
flutter analyze

# Android Release App Bundle (Google Play)
flutter build appbundle --release

# Android Release APK
flutter build apk --release --split-per-abi

# iOS Release Archive (macOS + Xcode)
cd ios && pod install && cd ..
flutter build ipa --release
```
