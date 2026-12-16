# Build & Installation Instructions (Android APK, AAB & iOS Xcode)

> **Environment Note:** Because Android APK/AAB signing requires the Android SDK/Gradle and iOS IPA archives require macOS + Xcode, binary artifacts (`.apk`, `.aab`, `.ipa`) must be compiled on your build workstation using the steps below.

## Prerequisites
- Flutter SDK `>= 3.22.0` (Dart `>= 3.4.0`)
- Android Studio / Android SDK (API Level 35) + Java 17
- macOS with Xcode 15+ and CocoaPods (`sudo gem install cocoapods`) for iOS builds
- Firebase config files (`android/app/google-services.json` and `ios/Runner/GoogleService-Info.plist`)

## 1. Initialize & Fetch Dependencies
```bash
flutter create . --org np.com.shivapaswan --project-name shiva_blog
flutter pub get
```

## 2. Android Release APK Build
1. Generate a release keystore (store safely outside Git):
   ```bash
   keytool -genkey -v -keystore release-keystore.jks -keyalg RSA -keysize 2048 -validity 10000 -alias shiva_blog
   ```
2. Export signing environment variables:
   ```bash
   export ANDROID_KEYSTORE_PATH="/secure/path/release-keystore.jks"
   export ANDROID_KEYSTORE_PASSWORD="YOUR_STORE_PASSWORD"
   export ANDROID_KEY_PASSWORD="YOUR_KEY_PASSWORD"
   export ANDROID_KEY_ALIAS="shiva_blog"
   ```
3. Build release APK:
   ```bash
   flutter build apk --release --split-per-abi
   ```
   Output: `build/app/outputs/flutter-apk/app-arm64-v8a-release.apk`

## 3. Android App Bundle (Google Play Store `.aab`)
```bash
flutter build appbundle --release
```
Output: `build/app/outputs/bundle/release/app-release.aab`

## 4. iOS Xcode Project & App Store Archive
1. Install iOS CocoaPods dependencies:
   ```bash
   cd ios && pod install && cd ..
   ```
2. Build iOS release bundle:
   ```bash
   flutter build ios --release --no-codesign
   ```
3. Open `ios/Runner.xcworkspace` in Xcode, select your Apple Developer Team under **Signing & Capabilities**, enable **Push Notifications** and **Background Modes -> Remote notifications**, then run **Product -> Archive** to distribute to TestFlight / App Store Connect.
