import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Stores sensitive session metadata, device tokens, and CMS REST
/// authorization credentials using Android Keystore (EncryptedSharedPreferences)
/// and iOS Keychain.
class SecureStorageService {
  static const _storage = FlutterSecureStorage(
    aOptions: AndroidOptions(encryptedSharedPreferences: true),
    iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock),
  );

  static const _fcmTokenKey = 'shiva_blog_fcm_token';
  static const _lastAuthEpochKey = 'shiva_blog_last_auth_epoch';
  static const _wpAuthHeaderKey = 'shiva_blog_wp_auth_header';
  static const _wpRoleKey = 'shiva_blog_wp_role';
  static const _wpUserNameKey = 'shiva_blog_wp_display_name';
  static const _wpUsernameKey = 'shiva_blog_wp_username';
  static const _wpEmailKey = 'shiva_blog_wp_email';
  static const _wpFirstNameKey = 'shiva_blog_wp_first_name';
  static const _wpLastNameKey = 'shiva_blog_wp_last_name';
  static const _wpBioKey = 'shiva_blog_wp_bio';
  static const _wpPhotoUrlKey = 'shiva_blog_wp_photo_url';
  static const _currentSidKey = 'shiva_blog_current_sid';

  Future<void> saveFcmToken(String token) async {
    await _storage.write(key: _fcmTokenKey, value: token);
  }

  Future<String?> readFcmToken() async {
    return _storage.read(key: _fcmTokenKey);
  }

  Future<void> saveSessionEpoch(int epochSeconds) async {
    await _storage.write(key: _lastAuthEpochKey, value: epochSeconds.toString());
  }

  Future<bool> isSessionExpired({int maxAgeSeconds = 7 * 24 * 60 * 60}) async {
    final raw = await _storage.read(key: _lastAuthEpochKey);
    if (raw == null) return false;
    final epoch = int.tryParse(raw);
    if (epoch == null) return true;
    final now = DateTime.now().millisecondsSinceEpoch ~/ 1000;
    return (now - epoch) > maxAgeSeconds;
  }

  Future<void> saveWpCmsSession({
    required String authorizationHeader,
    required String role,
    required String displayName,
    String? username,
    String? email,
    String? firstName,
    String? lastName,
    String? bio,
    String? photoUrl,
    String? currentSid,
  }) async {
    await _storage.write(key: _wpAuthHeaderKey, value: authorizationHeader);
    await _storage.write(key: _wpRoleKey, value: role);
    await _storage.write(key: _wpUserNameKey, value: displayName);
    if (username != null) {
      await _storage.write(key: _wpUsernameKey, value: username);
    }
    if (email != null) {
      await _storage.write(key: _wpEmailKey, value: email);
    }
    if (firstName != null) {
      await _storage.write(key: _wpFirstNameKey, value: firstName);
    }
    if (lastName != null) {
      await _storage.write(key: _wpLastNameKey, value: lastName);
    }
    if (bio != null) {
      await _storage.write(key: _wpBioKey, value: bio);
    }
    if (photoUrl != null) {
      await _storage.write(key: _wpPhotoUrlKey, value: photoUrl);
    }
    if (currentSid != null && currentSid.isNotEmpty) {
      await _storage.write(key: _currentSidKey, value: currentSid);
    }
    await saveSessionEpoch(DateTime.now().millisecondsSinceEpoch ~/ 1000);
  }

  Future<({
    String? authHeader,
    String role,
    String? displayName,
    String? username,
    String? email,
    String? firstName,
    String? lastName,
    String? bio,
    String? photoUrl,
    String? currentSid,
  })> readWpCmsSession() async {
    final authHeader = await _storage.read(key: _wpAuthHeaderKey);
    final role = (await _storage.read(key: _wpRoleKey)) ?? 'subscriber';
    final displayName = await _storage.read(key: _wpUserNameKey);
    final username = await _storage.read(key: _wpUsernameKey);
    final email = await _storage.read(key: _wpEmailKey);
    final firstName = await _storage.read(key: _wpFirstNameKey);
    final lastName = await _storage.read(key: _wpLastNameKey);
    final bio = await _storage.read(key: _wpBioKey);
    final photoUrl = await _storage.read(key: _wpPhotoUrlKey);
    final currentSid = await _storage.read(key: _currentSidKey);
    return (
      authHeader: authHeader,
      role: role,
      displayName: displayName,
      username: username,
      email: email,
      firstName: firstName,
      lastName: lastName,
      bio: bio,
      photoUrl: photoUrl,
      currentSid: currentSid,
    );
  }

  Future<void> clearWpCmsSession() async {
    await _storage.delete(key: _wpAuthHeaderKey);
    await _storage.delete(key: _wpRoleKey);
    await _storage.delete(key: _wpUserNameKey);
    await _storage.delete(key: _wpUsernameKey);
    await _storage.delete(key: _wpEmailKey);
    await _storage.delete(key: _wpFirstNameKey);
    await _storage.delete(key: _wpLastNameKey);
    await _storage.delete(key: _wpBioKey);
    await _storage.delete(key: _wpPhotoUrlKey);
    await _storage.delete(key: _currentSidKey);
  }

  Future<void> clearAll() async {
    await _storage.deleteAll();
  }
}
