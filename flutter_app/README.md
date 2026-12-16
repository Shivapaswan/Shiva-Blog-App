# Shiva Blog Mobile Application (Flutter + Companion Web Preview)

Official mobile experience for **https://www.shivapaswan.com.np** — delivering Nepal Education News, SEE & NEB Results, Lok Sewa & Banking Vacancies, Offline Reading, Dark Mode, Push Notification Topics, and Optional Account Bookmark Sync.

## Directory Contents
- `pubspec.yaml` — Flutter 3 & Material 3 dependency manifest
- `lib/main.dart` — Material 3 Orange & White shell, 5-tab navigation, theme persistence
- `lib/models/article.dart` — WordPress REST v2 model + SQLite serializer + HTML sanitizer
- `lib/services/wordpress_api_service.dart` — HTTPS-only WordPress REST client (XML-RPC disabled)
- `lib/services/local_database_service.dart` — `sqflite` offline article, image, and sync queue manager
- `lib/services/notification_service.dart` — Firebase Cloud Messaging topic subscriptions
- `lib/screens/article_detail_screen.dart` — Full article reader with offline images, share, and original website launcher
- `android/` & `ios/` — Release build Gradle, Manifest, and Info.plist configurations
- `docs/` — Firebase setup, APK/AAB/Xcode build guide, testing matrix, privacy policy, and permissions docs

## External Credentials Required Before Store Release
1. `android/app/google-services.json` and `ios/Runner/GoogleService-Info.plist` from Firebase Console.
2. Android release keystore (`release-keystore.jks`) for APK/AAB signing.
3. Apple Developer Signing Team + APNs `.p8` key for iOS distribution and push delivery.
