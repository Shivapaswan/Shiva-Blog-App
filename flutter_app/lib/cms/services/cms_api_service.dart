import 'dart:convert';
import 'dart:io';
import 'package:flutter_image_compress/flutter_image_compress.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import '../../services/secure_storage_service.dart';
import '../models/cms_models.dart';

/// HTTPS-only WordPress REST API & Shiva CMS Connector client.
/// Never enables XML-RPC and stores credentials exclusively in SecureStorageService.
class CmsApiService {
  static const String _wpV2 = 'https://www.shivapaswan.com.np/wp-json/wp/v2';
  static const String _shivaCms = 'https://www.shivapaswan.com.np/wp-json/shiva-cms/v1';
  static const String _rankMath = 'https://www.shivapaswan.com.np/wp-json/rankmath/v1';
  static const int maxUploadBytes = 5 * 1024 * 1024;
  static const String _categoriesCacheKey = 'shiva_cms_wp_categories_v1';
  static const String _categoriesCacheTsKey = 'shiva_cms_wp_categories_ts_v1';

  final SecureStorageService _secureStorage;
  CmsApiService(this._secureStorage);

  void _assertHttps(Uri uri) {
    if (uri.scheme.toLowerCase() != 'https') {
      throw Exception('Security violation: HTTPS is mandatory.');
    }
  }

  String _extractErrorMessage(String body, String fallback) {
    try {
      final decoded = jsonDecode(body);
      if (decoded is Map<String, dynamic>) {
        final msg = decoded['message'] ?? decoded['error'];
        if (msg != null && msg.toString().trim().isNotEmpty) {
          return msg.toString();
        }
      }
    } catch (_) {}
    return fallback;
  }

  Map<String, String> _deviceHeaders([Map<String, String>? extra]) {
    final platform = Platform.isIOS
        ? 'ios'
        : (Platform.isAndroid ? 'android' : Platform.operatingSystem);
    final deviceLabel = Platform.isIOS
        ? 'Shiva Blog iOS App'
        : (Platform.isAndroid ? 'Shiva Blog Android App' : 'Shiva Blog Mobile App');
    return {
      'Accept': 'application/json',
      'X-Device-Name': deviceLabel,
      'X-Device-Platform': platform,
      if (extra != null) ...extra,
    };
  }

  Future<CmsUserProfile> _storeSessionFromMePayload(
    Map<String, dynamic> data,
    String authHeader,
  ) async {
    final profile = CmsUserProfile.fromJson(data);
    if (profile.isSuspended) {
      await _secureStorage.clearWpCmsSession();
      throw Exception('This account is suspended under Content Writer Manager rules.');
    }
    await _secureStorage.saveWpCmsSession(
      authorizationHeader: authHeader,
      role: cmsRoleToWire(profile.role),
      displayName: profile.displayName,
      username: profile.username,
      email: profile.email,
      firstName: profile.firstName,
      lastName: profile.lastName,
      bio: profile.bio,
      photoUrl: profile.photoUrl,
      currentSid: profile.currentSid,
    );
    return profile;
  }

  Future<CmsUserProfile> loginWithEmailPassword({
    required String email,
    required String password,
  }) async {
    final cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail.contains('@') || !cleanEmail.contains('.')) {
      throw Exception('Please enter a valid email address.');
    }
    final uri = Uri.parse('$_shivaCms/auth/login');
    _assertHttps(uri);

    final res = await http
        .post(
          uri,
          headers: _deviceHeaders({'Content-Type': 'application/json'}),
          body: jsonEncode({
            'email': cleanEmail,
            'password': password,
          }),
        )
        .timeout(const Duration(seconds: 15));

    if (res.statusCode == 429) {
      throw Exception('Too many login attempts. Locked temporarily for protection.');
    }
    if (res.statusCode >= 200 && res.statusCode < 300) {
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      if (data['twoFactorRequired'] == true &&
          (data['challengeToken'] ?? '').toString().trim().isNotEmpty) {
        final method = (data['method'] ?? 'totp').toString().toLowerCase() == 'email'
            ? 'email'
            : 'totp';
        final emailMasked = data['emailMasked']?.toString();
        throw TwoFactorChallengeException(
          challengeToken: (data['challengeToken'] ?? '').toString().trim(),
          email: (data['email'] ?? cleanEmail).toString(),
          method: method,
          emailMasked: emailMasked,
          message: (data['message'] ??
                  (method == 'email'
                      ? 'We sent a 6-digit verification code to ${emailMasked ?? cleanEmail}.'
                      : 'Enter the 6-digit verification code from your authenticator app.'))
              .toString(),
        );
      }
      final token = (data['token'] ?? '').toString().trim();
      if (token.isEmpty) {
        throw Exception('Authentication server did not return a valid session token.');
      }
      return _storeSessionFromMePayload(data, 'Bearer $token');
    }

    final primaryErr = _extractErrorMessage(
      res.body,
      'Invalid email address or password.',
    );
    if (res.statusCode == 403) {
      await _secureStorage.clearWpCmsSession();
      throw Exception(
        primaryErr.toLowerCase().contains('suspend')
            ? primaryErr
            : 'This account is suspended under Content Writer Manager rules.',
      );
    }
    throw Exception(primaryErr);
  }

  Future<CmsUserProfile> verifyTwoFactorLogin({
    required String challengeToken,
    required String code,
  }) async {
    final uri = Uri.parse('$_shivaCms/auth/2fa/verify-login');
    _assertHttps(uri);

    final res = await http
        .post(
          uri,
          headers: _deviceHeaders({'Content-Type': 'application/json'}),
          body: jsonEncode({
            'challengeToken': challengeToken.trim(),
            'code': code.trim(),
          }),
        )
        .timeout(const Duration(seconds: 15));

    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception(
        _extractErrorMessage(res.body, 'Invalid 6-digit authentication code.'),
      );
    }

    final data = jsonDecode(res.body) as Map<String, dynamic>;
    final token = (data['token'] ?? '').toString().trim();
    if (token.isEmpty) {
      throw Exception('Authentication server did not return a valid session token.');
    }
    return _storeSessionFromMePayload(data, 'Bearer $token');
  }

  Future<CmsUserProfile> syncGoogleOrFirebaseUser(String idToken) async {
    final uri = Uri.parse('$_shivaCms/auth/google');
    _assertHttps(uri);

    final res = await http
        .post(
          uri,
          headers: _deviceHeaders({'Content-Type': 'application/json'}),
          body: jsonEncode({'idToken': idToken.trim()}),
        )
        .timeout(const Duration(seconds: 15));

    if (res.statusCode == 429) {
      throw Exception('Too many authentication attempts. Try again later.');
    }
    if (res.statusCode < 200 || res.statusCode >= 300) {
      if (res.statusCode == 403) {
        await _secureStorage.clearWpCmsSession();
      }
      throw Exception(_extractErrorMessage(res.body, 'Account sync failed (HTTP ${res.statusCode}).'));
    }

    final data = jsonDecode(res.body) as Map<String, dynamic>;
    final token = (data['token'] ?? '').toString().trim();
    if (token.isEmpty) {
      throw Exception('Authentication server did not return a session token.');
    }
    return _storeSessionFromMePayload(data, 'Bearer $token');
  }

  Future<CmsUserProfile> registerSubscriberAccount({
    required String username,
    required String email,
    required String password,
  }) async {
    final uri = Uri.parse('$_shivaCms/register');
    _assertHttps(uri);

    final res = await http
        .post(
          uri,
          headers: _deviceHeaders({'Content-Type': 'application/json'}),
          body: jsonEncode({
            'username': username.trim(),
            'email': email.trim().toLowerCase(),
            'password': password,
          }),
        )
        .timeout(const Duration(seconds: 15));

    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception(_extractErrorMessage(res.body, 'Registration rejected (HTTP ${res.statusCode}).'));
    }

    final data = jsonDecode(res.body) as Map<String, dynamic>;
    final token = (data['token'] ?? '').toString().trim();
    if (token.isEmpty) {
      throw Exception('Registration succeeded without a session token.');
    }
    return _storeSessionFromMePayload(data, 'Bearer $token');
  }

  Future<String> forgotPassword(String email) async {
    final cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail.contains('@') || !cleanEmail.contains('.')) {
      throw Exception('Please enter a valid email address.');
    }
    final uri = Uri.parse('$_shivaCms/auth/forgot-password');
    _assertHttps(uri);

    final res = await http
        .post(
          uri,
          headers: _deviceHeaders({'Content-Type': 'application/json'}),
          body: jsonEncode({'email': cleanEmail}),
        )
        .timeout(const Duration(seconds: 15));

    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception(_extractErrorMessage(res.body, 'Password reset request failed (HTTP ${res.statusCode}).'));
    }

    final data = jsonDecode(res.body) as Map<String, dynamic>;
    return (data['message'] ?? 'If a matching account exists for this email address, a password reset link has been sent.').toString();
  }

  Future<({List<DeviceSessionInfo> sessions, String? currentSid, int activeCount})>
      fetchDeviceSessions() async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) {
      throw Exception('Sign in first.');
    }
    final uri = Uri.parse('$_shivaCms/auth/sessions');
    _assertHttps(uri);
    final res = await http
        .get(
          uri,
          headers: _deviceHeaders({'Authorization': session.authHeader!}),
        )
        .timeout(const Duration(seconds: 12));
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception(_extractErrorMessage(res.body, 'Unable to load logged-in devices.'));
    }
    final decoded = jsonDecode(res.body) as Map<String, dynamic>;
    final list = (decoded['sessions'] as List<dynamic>? ?? [])
        .whereType<Map<String, dynamic>>()
        .map(DeviceSessionInfo.fromJson)
        .toList();
    return (
      sessions: list,
      currentSid: decoded['currentSid']?.toString(),
      activeCount: (decoded['activeCount'] as num?)?.toInt() ?? list.length,
    );
  }

  Future<({List<DeviceSessionInfo> sessions, String? currentSid, int activeCount})>
      revokeDeviceSession({String? sid, bool allOthers = false, bool all = false}) async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) {
      throw Exception('Sign in first.');
    }
    final uri = Uri.parse('$_shivaCms/auth/sessions/revoke');
    _assertHttps(uri);
    final res = await http
        .post(
          uri,
          headers: _deviceHeaders({
            'Authorization': session.authHeader!,
            'Content-Type': 'application/json',
          }),
          body: jsonEncode({
            if (sid != null && sid.isNotEmpty) 'sid': sid,
            if (allOthers) 'allOthers': true,
            if (all) 'all': true,
          }),
        )
        .timeout(const Duration(seconds: 12));
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception(_extractErrorMessage(res.body, 'Unable to sign out device.'));
    }
    if (all) {
      await _secureStorage.clearWpCmsSession();
      return (sessions: <DeviceSessionInfo>[], currentSid: null, activeCount: 0);
    }
    final decoded = jsonDecode(res.body) as Map<String, dynamic>;
    final list = (decoded['sessions'] as List<dynamic>? ?? [])
        .whereType<Map<String, dynamic>>()
        .map(DeviceSessionInfo.fromJson)
        .toList();
    return (
      sessions: list,
      currentSid: decoded['currentSid']?.toString(),
      activeCount: (decoded['activeCount'] as num?)?.toInt() ?? list.length,
    );
  }

  Future<String> changePassword({
    required String currentPassword,
    required String newPassword,
    bool revokeOtherDevices = true,
  }) async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) {
      throw Exception('Sign in first.');
    }
    final uri = Uri.parse('$_shivaCms/auth/change-password');
    _assertHttps(uri);
    final res = await http
        .post(
          uri,
          headers: _deviceHeaders({
            'Authorization': session.authHeader!,
            'Content-Type': 'application/json',
          }),
          body: jsonEncode({
            'currentPassword': currentPassword,
            'newPassword': newPassword,
            'revokeOtherDevices': revokeOtherDevices,
          }),
        )
        .timeout(const Duration(seconds: 15));
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception(_extractErrorMessage(res.body, 'Password change failed.'));
    }
    final decoded = jsonDecode(res.body) as Map<String, dynamic>;
    return (decoded['message'] ?? 'Password updated successfully.').toString();
  }

  Future<List<LoginHistoryEntry>> fetchLoginHistory() async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) {
      throw Exception('Sign in first.');
    }
    final uri = Uri.parse('$_shivaCms/auth/login-history');
    _assertHttps(uri);
    final res = await http
        .get(
          uri,
          headers: _deviceHeaders({'Authorization': session.authHeader!}),
        )
        .timeout(const Duration(seconds: 12));
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception(_extractErrorMessage(res.body, 'Unable to load login history.'));
    }
    final decoded = jsonDecode(res.body) as Map<String, dynamic>;
    final list = (decoded['history'] as List<dynamic>? ?? []);
    return list
        .whereType<Map<String, dynamic>>()
        .map(LoginHistoryEntry.fromJson)
        .toList();
  }

  Future<({String message, String? emailMasked})> sendTwoFactorCode({
    String? challengeToken,
    String purpose = 'login',
  }) async {
    final uri = Uri.parse('$_shivaCms/auth/2fa/send-code');
    _assertHttps(uri);
    final headers = <String, String>{'Content-Type': 'application/json'};
    final body = <String, dynamic>{};

    if (challengeToken != null && challengeToken.trim().isNotEmpty) {
      body['challengeToken'] = challengeToken.trim();
    } else {
      final session = await _secureStorage.readWpCmsSession();
      if (session.authHeader == null) {
        throw Exception('Sign in first.');
      }
      headers['Authorization'] = session.authHeader!;
      body['purpose'] = purpose;
    }

    final res = await http
        .post(
          uri,
          headers: _deviceHeaders(headers),
          body: jsonEncode(body),
        )
        .timeout(const Duration(seconds: 15));

    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception(_extractErrorMessage(res.body, 'Unable to send verification code.'));
    }
    final decoded = jsonDecode(res.body) as Map<String, dynamic>;
    return (
      message: (decoded['message'] ?? 'Verification code sent to your email.').toString(),
      emailMasked: decoded['emailMasked']?.toString(),
    );
  }

  Future<TwoFactorStatus> getTwoFactorStatus() async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) {
      throw Exception('Sign in first.');
    }
    final uri = Uri.parse('$_shivaCms/auth/2fa/status');
    _assertHttps(uri);
    final res = await http
        .get(uri, headers: _deviceHeaders({'Authorization': session.authHeader!}))
        .timeout(const Duration(seconds: 12));
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception(_extractErrorMessage(res.body, 'Unable to check two-factor status.'));
    }
    return TwoFactorStatus.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<TwoFactorSetupInfo> setupTwoFactor({String method = 'totp'}) async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) {
      throw Exception('Sign in first.');
    }
    final cleanMethod = method == 'email' ? 'email' : 'totp';
    final uri = Uri.parse('$_shivaCms/auth/2fa/setup');
    _assertHttps(uri);
    final res = await http
        .post(
          uri,
          headers: _deviceHeaders({
            'Authorization': session.authHeader!,
            'Content-Type': 'application/json',
          }),
          body: jsonEncode({'method': cleanMethod}),
        )
        .timeout(const Duration(seconds: 15));
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception(_extractErrorMessage(res.body, 'Unable to initialize two-factor setup.'));
    }
    return TwoFactorSetupInfo.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  Future<String> enableTwoFactor(String code, {String? method}) async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) {
      throw Exception('Sign in first.');
    }
    final uri = Uri.parse('$_shivaCms/auth/2fa/enable');
    _assertHttps(uri);
    final res = await http
        .post(
          uri,
          headers: _deviceHeaders({
            'Authorization': session.authHeader!,
            'Content-Type': 'application/json',
          }),
          body: jsonEncode({
            'code': code.trim(),
            if (method != null && method.isNotEmpty) 'method': method,
          }),
        )
        .timeout(const Duration(seconds: 12));
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception(_extractErrorMessage(res.body, 'Invalid 6-digit code.'));
    }
    final decoded = jsonDecode(res.body) as Map<String, dynamic>;
    return (decoded['message'] ?? 'Two-factor authentication is now ON.').toString();
  }

  Future<String> disableTwoFactor({String? password, String? code}) async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) {
      throw Exception('Sign in first.');
    }
    final uri = Uri.parse('$_shivaCms/auth/2fa/disable');
    _assertHttps(uri);
    final res = await http
        .post(
          uri,
          headers: _deviceHeaders({
            'Authorization': session.authHeader!,
            'Content-Type': 'application/json',
          }),
          body: jsonEncode({
            if (password != null && password.isNotEmpty) ...{
              'password': password,
              'currentPassword': password,
            },
            if (code != null && code.trim().isNotEmpty) 'code': code.trim(),
          }),
        )
        .timeout(const Duration(seconds: 12));
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception(_extractErrorMessage(res.body, 'Unable to disable two-factor authentication.'));
    }
    final decoded = jsonDecode(res.body) as Map<String, dynamic>;
    return (decoded['message'] ?? 'Two-factor authentication turned OFF.').toString();
  }

  Future<CmsUserProfile> signInWithAppPassword({
    required String username,
    required String applicationPassword,
  }) async {
    final header = 'Basic ${base64Encode(utf8.encode('${username.trim()}:${applicationPassword.trim()}'))}';
    return _verifyAndStoreHeader(header);
  }

  Future<CmsUserProfile> signInWithJwt(String token) async {
    return _verifyAndStoreHeader('Bearer ${token.trim()}');
  }

  Future<CmsUserProfile> fetchCurrentUserProfile() async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) {
      throw Exception('Not signed in.');
    }
    return _verifyAndStoreHeader(session.authHeader!);
  }

  Future<CmsUserProfile> _verifyAndStoreHeader(String authHeader) async {
    final meUri = Uri.parse('$_shivaCms/me');
    _assertHttps(meUri);

    final meRes = await http
        .get(
          meUri,
          headers: _deviceHeaders({'Authorization': authHeader}),
        )
        .timeout(const Duration(seconds: 12));

    if (meRes.statusCode == 429) {
      throw Exception('Too many login attempts. Locked temporarily for protection.');
    }
    if (meRes.statusCode == 200) {
      final data = jsonDecode(meRes.body) as Map<String, dynamic>;
      return _storeSessionFromMePayload(data, authHeader);
    }
    if (meRes.statusCode == 403) {
      await _secureStorage.clearWpCmsSession();
      final msg = _extractErrorMessage(
        meRes.body,
        'This account is suspended under Content Writer Manager rules.',
      );
      throw Exception(
        msg.toLowerCase().contains('suspend')
            ? msg
            : 'This account is suspended under Content Writer Manager rules.',
      );
    }

    // Fallback to standard wp/v2/users/me?context=edit if connector plugin is outdated
    final v2Uri = Uri.parse('$_wpV2/users/me?context=edit');
    final res = await http
        .get(
          v2Uri,
          headers: {'Authorization': authHeader, 'Accept': 'application/json'},
        )
        .timeout(const Duration(seconds: 12));

    if (res.statusCode == 429) {
      throw Exception('Too many login attempts. Locked temporarily for protection.');
    }
    if (res.statusCode != 200) {
      throw Exception(_extractErrorMessage(res.body, 'Authentication rejected (HTTP ${res.statusCode}).'));
    }

    final data = jsonDecode(res.body) as Map<String, dynamic>;
    final rawRoles = (data['roles'] as List<dynamic>? ?? []).map((r) => r.toString()).toList();

    CmsRole resolved = CmsRole.subscriber;
    for (final candidate in rawRoles) {
      final parsed = parseCmsRole(candidate);
      if (parsed == CmsRole.administrator) {
        resolved = CmsRole.administrator;
        break;
      }
      if (parsed == CmsRole.contentWriterManager) {
        resolved = CmsRole.contentWriterManager;
        break;
      }
      if (parsed == CmsRole.editor) {
        resolved = CmsRole.editor;
        break;
      }
      if (parsed == CmsRole.author) {
        resolved = CmsRole.author;
        break;
      }
      if (parsed == CmsRole.contentWriter) {
        resolved = CmsRole.contentWriter;
        break;
      }
      if (parsed == CmsRole.contributor) {
        resolved = CmsRole.contributor;
      }
    }

    final roleWire = cmsRoleToWire(resolved);
    final avatars = data['avatar_urls'] is Map ? data['avatar_urls'] as Map : null;
    final synthetic = <String, dynamic>{
      'id': data['id'] ?? 0,
      'username': data['slug'] ?? data['username'] ?? '',
      'displayName': data['name'] ?? 'Shiva Blog User',
      'firstName': data['first_name'] ?? '',
      'lastName': data['last_name'] ?? '',
      'bio': data['description'] ?? '',
      'photoURL': avatars?['96'] ?? avatars?['48'] ?? '',
      'email': data['email'] ?? '',
      'role': roleWire,
      'wpRoleRaw': rawRoles.isNotEmpty ? rawRoles.first : roleWire,
      'wpRoleLabel': formatCmsRoleLabel(resolved),
      'cwmWriterStatus': 'none',
      'cwmUserStatus': 'active',
    };
    return _storeSessionFromMePayload(synthetic, authHeader);
  }

  Future<CmsUserProfile> updateUserProfile({
    required String displayName,
    String firstName = '',
    String lastName = '',
    String bio = '',
  }) async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) {
      throw Exception('Sign in first.');
    }

    final cleanDisplay = displayName.trim();
    if (cleanDisplay.length < 2) {
      throw Exception('Display name must be at least 2 characters.');
    }

    final res = await http
        .post(
          Uri.parse('$_shivaCms/profile'),
          headers: {
            'Authorization': session.authHeader!,
            'Content-Type': 'application/json',
            'Accept': 'application/json',
          },
          body: jsonEncode({
            'displayName': cleanDisplay,
            'firstName': firstName.trim(),
            'lastName': lastName.trim(),
            'bio': bio.trim(),
          }),
        )
        .timeout(const Duration(seconds: 15));

    if (res.statusCode >= 200 && res.statusCode < 300) {
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      return _storeSessionFromMePayload(data, session.authHeader!);
    }

    if (res.statusCode == 403 || res.statusCode == 400) {
      throw Exception(_extractErrorMessage(res.body, 'Unable to update profile (HTTP ${res.statusCode}).'));
    }

    // Fallback to standard wp/v2/users/me
    final fallbackRes = await http
        .post(
          Uri.parse('$_wpV2/users/me'),
          headers: {
            'Authorization': session.authHeader!,
            'Content-Type': 'application/json',
            'Accept': 'application/json',
          },
          body: jsonEncode({
            'name': cleanDisplay,
            'first_name': firstName.trim(),
            'last_name': lastName.trim(),
            'description': bio.trim(),
          }),
        )
        .timeout(const Duration(seconds: 15));

    if (fallbackRes.statusCode < 200 || fallbackRes.statusCode >= 300) {
      throw Exception(_extractErrorMessage(fallbackRes.body, 'Profile update failed (HTTP ${fallbackRes.statusCode}).'));
    }

    return fetchCurrentUserProfile();
  }

  Future<CmsUserProfile> uploadProfileAvatar(File file) async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) {
      throw Exception('Sign in first.');
    }

    final compressedBytes = await FlutterImageCompress.compressWithFile(
      file.absolute.path,
      minWidth: 800,
      minHeight: 800,
      quality: 85,
    );
    final bytes = compressedBytes ?? await file.readAsBytes();
    if (bytes.isEmpty || bytes.length > maxUploadBytes) {
      throw Exception('Profile photo must be between 1 byte and 5 MB.');
    }

    final request = http.MultipartRequest('POST', Uri.parse('$_shivaCms/profile/avatar'));
    request.headers['Authorization'] = session.authHeader!;
    request.headers['Accept'] = 'application/json';
    request.files.add(
      http.MultipartFile.fromBytes(
        'file',
        bytes,
        filename: 'avatar_${DateTime.now().millisecondsSinceEpoch}.jpg',
      ),
    );

    final streamed = await request.send().timeout(const Duration(seconds: 20));
    final body = await streamed.stream.bytesToString();
    if (streamed.statusCode < 200 || streamed.statusCode >= 300) {
      throw Exception(_extractErrorMessage(body, 'Profile photo upload failed (HTTP ${streamed.statusCode}).'));
    }

    final decoded = jsonDecode(body) as Map<String, dynamic>;
    final uploadedUrl = (decoded['photoURL'] ?? decoded['avatarUrl'] ?? '').toString();
    await _secureStorage.saveWpCmsSession(
      authorizationHeader: session.authHeader!,
      role: session.role,
      displayName: session.displayName ?? 'Shiva Blog User',
      username: session.username,
      email: session.email,
      firstName: session.firstName,
      lastName: session.lastName,
      bio: session.bio,
      photoUrl: uploadedUrl.isNotEmpty ? uploadedUrl : session.photoUrl,
      currentSid: session.currentSid,
    );
    return fetchCurrentUserProfile();
  }

  Future<void> signOutWordPress({bool all = false}) async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader != null && session.authHeader!.startsWith('Bearer scms1.')) {
      try {
        await http
            .post(
              Uri.parse('$_shivaCms/auth/logout'),
              headers: _deviceHeaders({
                'Authorization': session.authHeader!,
                'Content-Type': 'application/json',
              }),
              body: jsonEncode({'all': all}),
            )
            .timeout(const Duration(seconds: 6));
      } catch (_) {}
    }
    await _secureStorage.clearWpCmsSession();
  }

  Future<WriterApplicationState> getWriterApplyState() async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) {
      throw Exception('Sign in first.');
    }
    final res = await http
        .get(
          Uri.parse('$_shivaCms/writer-apply'),
          headers: {'Authorization': session.authHeader!, 'Accept': 'application/json'},
        )
        .timeout(const Duration(seconds: 12));

    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception(_extractErrorMessage(res.body, 'Unable to load writer application status (HTTP ${res.statusCode}).'));
    }
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    return WriterApplicationState.fromJson(data);
  }

  Future<String> submitWriterApplication({
    required String fullName,
    required String phone,
    required String location,
    required String articlesPerWeek,
    required String workingHours,
    required String employmentType,
    required String experience,
    String samples = '',
  }) async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) {
      throw Exception('Sign in first.');
    }
    final res = await http
        .post(
          Uri.parse('$_shivaCms/writer-apply'),
          headers: {
            'Authorization': session.authHeader!,
            'Content-Type': 'application/json',
            'Accept': 'application/json',
          },
          body: jsonEncode({
            'full_name': fullName.trim(),
            'phone': phone.trim(),
            'location': location.trim(),
            'articles_per_week': articlesPerWeek,
            'working_hours': workingHours,
            'employment_type': employmentType,
            'experience': experience.trim(),
            'samples': samples.trim(),
          }),
        )
        .timeout(const Duration(seconds: 15));

    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception(_extractErrorMessage(res.body, 'Writer application rejected (HTTP ${res.statusCode}).'));
    }
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    return (data['message'] ?? 'Writer application submitted and awaiting review.').toString();
  }

  Future<List<CwmUserRecord>> fetchCwmUsers() async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) {
      throw Exception('Sign in first.');
    }
    final res = await http
        .get(
          Uri.parse('$_shivaCms/cwm/users'),
          headers: {'Authorization': session.authHeader!, 'Accept': 'application/json'},
        )
        .timeout(const Duration(seconds: 15));

    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception(_extractErrorMessage(res.body, 'Unable to load CWM users (HTTP ${res.statusCode}).'));
    }
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    final raw = (data['users'] as List<dynamic>? ?? []);
    return raw.whereType<Map<String, dynamic>>().map(CwmUserRecord.fromJson).toList();
  }

  Future<void> performCwmUserAction({
    required int userId,
    required String action,
    String? targetRole,
    String? customNote,
    String? reason,
    String? rejectionType,
    int? rejectionDays,
    String? sid,
  }) async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) {
      throw Exception('Sign in first.');
    }
    final res = await http
        .post(
          Uri.parse('$_shivaCms/cwm/users/$userId/action'),
          headers: {
            'Authorization': session.authHeader!,
            'Content-Type': 'application/json',
            'Accept': 'application/json',
          },
          body: jsonEncode({
            'action': action,
            if (targetRole != null) 'target_role': targetRole,
            if (customNote != null) 'custom_note': customNote,
            if (reason != null) 'reason': reason,
            if (rejectionType != null) 'rejection_type': rejectionType,
            if (rejectionDays != null) 'rejection_days': rejectionDays,
            if (sid != null && sid.isNotEmpty) 'sid': sid,
          }),
        )
        .timeout(const Duration(seconds: 15));

    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception(_extractErrorMessage(res.body, 'CWM user action failed (HTTP ${res.statusCode}).'));
    }
  }

  CmsArticle _parseShivaCmsArticle(Map<String, dynamic> item) {
    final rev = (item['revision'] as num?)?.toInt() ?? 1;
    final rawComments = (item['editorialComments'] as List<dynamic>? ?? []);
    final rawHistory = (item['submissionHistory'] as List<dynamic>? ?? []);
    return CmsArticle(
      localId: 'wp_${item['id']}',
      wpPostId: (item['id'] as num?)?.toInt(),
      authorId: (item['authorId'] as num?)?.toInt(),
      authorName: item['authorName']?.toString(),
      title: (item['title'] ?? '').toString(),
      contentHtml: (item['contentHtml'] ?? '').toString(),
      excerpt: (item['excerpt'] ?? '').toString(),
      status: parseArticleStatus((item['status'] ?? 'draft').toString()),
      scheduledAt: item['scheduledAt']?.toString(),
      featuredMediaId: (item['featuredMediaId'] as num?)?.toInt(),
      featuredImageUrl: item['featuredImageUrl']?.toString(),
      categoryIds: (item['categoryIds'] as List<dynamic>? ?? [])
          .map((e) => (e as num?)?.toInt() ?? 0)
          .where((id) => id > 0)
          .toList(),
      tagNames: (item['tagNames'] as List<dynamic>? ?? [])
          .map((e) => e.toString().trim())
          .where((t) => t.isNotEmpty)
          .toList(),
      seoTitle: (item['seoTitle'] ?? '').toString(),
      seoDescription: (item['seoDescription'] ?? '').toString(),
      focusKeyword: (item['focusKeyword'] ?? '').toString(),
      canonicalUrl: (item['canonicalUrl'] ?? '').toString(),
      ogTitle: (item['ogTitle'] ?? '').toString(),
      ogDescription: (item['ogDescription'] ?? '').toString(),
      ogImageUrl: (item['ogImageUrl'] ?? '').toString(),
      rejectionReason: item['rejectionReason']?.toString(),
      editorialComments: rawComments
          .whereType<Map<String, dynamic>>()
          .map(EditorialComment.fromJson)
          .toList(),
      submissionHistory: rawHistory
          .whereType<Map<String, dynamic>>()
          .map(SubmissionHistoryEvent.fromJson)
          .toList(),
      revision: rev,
      baseRevision: rev,
      pendingSync: false,
      createdAt: (item['createdAt'] ?? item['modified'] ?? '').toString(),
      updatedAt: (item['modified'] ?? item['updatedAt'] ?? DateTime.now().toIso8601String()).toString(),
    );
  }

  CmsArticle _parseWpV2Post(Map<String, dynamic> p) {
    final embedded = p['_embedded'] is Map<String, dynamic>
        ? p['_embedded'] as Map<String, dynamic>
        : null;
    final embeddedAuthor = (embedded?['author'] as List<dynamic>?)
        ?.whereType<Map<String, dynamic>>()
        .firstOrNull;
    final embeddedMedia = (embedded?['wp:featuredmedia'] as List<dynamic>?)
        ?.whereType<Map<String, dynamic>>()
        .firstOrNull;
    return CmsArticle(
      localId: 'wp_${p['id']}',
      wpPostId: (p['id'] as num?)?.toInt(),
      authorId: (p['author'] as num?)?.toInt(),
      authorName: embeddedAuthor?['name']?.toString(),
      title: ((p['title'] as Map?)?['rendered'] ?? '').toString(),
      contentHtml: ((p['content'] as Map?)?['rendered'] ?? '').toString(),
      excerpt: ((p['excerpt'] as Map?)?['rendered'] ?? '').toString(),
      status: parseArticleStatus((p['status'] ?? 'draft').toString()),
      featuredMediaId: (p['featured_media'] as num?)?.toInt(),
      featuredImageUrl: embeddedMedia?['source_url']?.toString(),
      categoryIds: (p['categories'] as List<dynamic>? ?? [])
          .map((e) => (e as num?)?.toInt() ?? 0)
          .where((id) => id > 0)
          .toList(),
      revision: 1,
      baseRevision: 1,
      createdAt: (p['date_gmt'] ?? '').toString(),
      updatedAt: (p['modified_gmt'] ?? DateTime.now().toIso8601String()).toString(),
    );
  }

  Future<List<WpCategoryItem>> fetchCategories({bool forceRefresh = false}) async {
    final prefs = await SharedPreferences.getInstance();
    if (!forceRefresh) {
      final cachedRaw = prefs.getString(_categoriesCacheKey);
      final cachedTs = prefs.getInt(_categoriesCacheTsKey) ?? 0;
      final ageMs = DateTime.now().millisecondsSinceEpoch - cachedTs;
      if (cachedRaw != null && ageMs < const Duration(minutes: 15).inMilliseconds) {
        try {
          final rows = jsonDecode(cachedRaw) as List<dynamic>;
          final parsed = rows
              .whereType<Map<String, dynamic>>()
              .map(WpCategoryItem.fromJson)
              .where((c) => c.id > 0 && c.name.isNotEmpty)
              .toList();
          if (parsed.isNotEmpty) return parsed;
        } catch (_) {}
      }
    }

    final uri = Uri.parse('$_wpV2/categories').replace(queryParameters: {
      'per_page': '100',
      'orderby': 'count',
      'order': 'desc',
    });
    _assertHttps(uri);
    final res = await http
        .get(uri, headers: const {'Accept': 'application/json'})
        .timeout(const Duration(seconds: 12));
    if (res.statusCode != 200) {
      return const [];
    }
    final rows = jsonDecode(res.body);
    if (rows is! List) return const [];
    final items = rows
        .whereType<Map<String, dynamic>>()
        .map(WpCategoryItem.fromJson)
        .where((c) => c.id > 0 && c.name.isNotEmpty)
        .toList();
    if (items.isNotEmpty) {
      await prefs.setString(
        _categoriesCacheKey,
        jsonEncode(items.map((c) => c.toJson()).toList()),
      );
      await prefs.setInt(_categoriesCacheTsKey, DateTime.now().millisecondsSinceEpoch);
    }
    return items;
  }

  Future<CmsArticle> fetchArticleById(int wpPostId) async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) {
      throw Exception('Sign in to CMS Studio first.');
    }

    final customUri = Uri.parse('$_shivaCms/articles/$wpPostId');
    _assertHttps(customUri);
    final res = await http
        .get(
          customUri,
          headers: {'Authorization': session.authHeader!, 'Accept': 'application/json'},
        )
        .timeout(const Duration(seconds: 15));

    if (res.statusCode == 200) {
      final decoded = jsonDecode(res.body) as Map<String, dynamic>;
      final raw = decoded['article'] is Map<String, dynamic>
          ? decoded['article'] as Map<String, dynamic>
          : decoded;
      return _parseShivaCmsArticle(raw);
    }

    if (res.statusCode == 401 || res.statusCode == 403) {
      throw Exception(_extractErrorMessage(res.body, 'You do not have permission to view this article.'));
    }

    final v2Uri = Uri.parse('$_wpV2/posts/$wpPostId').replace(queryParameters: {
      'context': 'edit',
      '_embed': '1',
    });
    _assertHttps(v2Uri);
    final fallbackRes = await http
        .get(
          v2Uri,
          headers: {'Authorization': session.authHeader!, 'Accept': 'application/json'},
        )
        .timeout(const Duration(seconds: 15));
    if (fallbackRes.statusCode != 200) {
      throw Exception(_extractErrorMessage(fallbackRes.body, 'Unable to load article (HTTP ${fallbackRes.statusCode}).'));
    }
    return _parseWpV2Post(jsonDecode(fallbackRes.body) as Map<String, dynamic>);
  }

  Future<({EditorialComment comment, List<EditorialComment> comments, List<SubmissionHistoryEvent> history})>
      postEditorialComment(int wpPostId, String message) async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) {
      throw Exception('Sign in to CMS Studio first.');
    }
    final cleanMsg = message.trim();
    if (cleanMsg.isEmpty) {
      throw Exception('Comment cannot be empty.');
    }
    final uri = Uri.parse('$_shivaCms/articles/$wpPostId/comments');
    _assertHttps(uri);
    final res = await http
        .post(
          uri,
          headers: {
            'Authorization': session.authHeader!,
            'Content-Type': 'application/json',
            'Accept': 'application/json',
          },
          body: jsonEncode({'message': cleanMsg}),
        )
        .timeout(const Duration(seconds: 15));

    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception(_extractErrorMessage(res.body, 'Unable to post editorial comment (HTTP ${res.statusCode}).'));
    }
    final decoded = jsonDecode(res.body) as Map<String, dynamic>;
    final rawComment = decoded['comment'] is Map<String, dynamic>
        ? decoded['comment'] as Map<String, dynamic>
        : <String, dynamic>{
            'id': 'cmt_${DateTime.now().millisecondsSinceEpoch}',
            'authorName': session.displayName ?? 'Writer',
            'authorRole': session.role,
            'message': cleanMsg,
            'createdAt': DateTime.now().toIso8601String(),
          };
    final comments = (decoded['editorialComments'] as List<dynamic>? ?? [])
        .whereType<Map<String, dynamic>>()
        .map(EditorialComment.fromJson)
        .toList();
    final history = (decoded['submissionHistory'] as List<dynamic>? ?? [])
        .whereType<Map<String, dynamic>>()
        .map(SubmissionHistoryEvent.fromJson)
        .toList();
    return (
      comment: EditorialComment.fromJson(rawComment),
      comments: comments,
      history: history,
    );
  }

  Future<({List<CmsArticle> articles, int total, int totalPages})> fetchManagedArticles({
    int page = 1,
    int perPage = 100,
    int? authorId,
    String? status,
    int? categoryId,
    String? search,
    String orderBy = 'modified',
    String order = 'DESC',
  }) async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) {
      throw Exception('Sign in to CMS Studio first.');
    }

    final queryParams = <String, String>{
      'page': page.toString(),
      'per_page': perPage.clamp(1, 100).toString(),
      'orderby': orderBy,
      'order': order,
    };
    if (authorId != null && authorId > 0) {
      queryParams['author'] = authorId.toString();
    }
    if (status != null && status.isNotEmpty && status != 'all') {
      queryParams['status'] = status;
    }
    if (categoryId != null && categoryId > 0) {
      queryParams['categories'] = categoryId.toString();
    }
    if (search != null && search.trim().isNotEmpty) {
      queryParams['search'] = search.trim();
    }

    final customUri = Uri.parse('$_shivaCms/articles').replace(queryParameters: queryParams);
    _assertHttps(customUri);
    final res = await http
        .get(
          customUri,
          headers: {'Authorization': session.authHeader!, 'Accept': 'application/json'},
        )
        .timeout(const Duration(seconds: 15));

    if (res.statusCode == 200) {
      final decoded = jsonDecode(res.body) as Map<String, dynamic>;
      final list = (decoded['articles'] as List<dynamic>? ?? []);
      final items = list
          .whereType<Map<String, dynamic>>()
          .map(_parseShivaCmsArticle)
          .toList();
      return (
        articles: items,
        total: (decoded['total'] as num?)?.toInt() ?? items.length,
        totalPages: (decoded['totalPages'] as num?)?.toInt() ?? 1,
      );
    }

    if (res.statusCode == 401 || res.statusCode == 403) {
      throw Exception(_extractErrorMessage(res.body, 'Your current role does not have article authoring permission.'));
    }

    // Fallback to standard wp/v2/posts if connector plugin endpoint is unavailable
    final allowedStatuses = (status != null && status.isNotEmpty && status != 'all')
        ? (status == 'published' ? 'publish' : status)
        : 'publish,draft,pending,future';
    final v2OrderBy = (orderBy == 'title' || orderBy == 'date' || orderBy == 'modified') ? orderBy : 'modified';
    final v2Uri = Uri.parse('$_wpV2/posts').replace(queryParameters: {
      'status': allowedStatuses,
      'context': 'edit',
      'page': page.toString(),
      'per_page': perPage.clamp(1, 100).toString(),
      'orderby': v2OrderBy,
      'order': order.toLowerCase(),
      '_embed': '1',
      if (authorId != null && authorId > 0) 'author': authorId.toString(),
      if (categoryId != null && categoryId > 0) 'categories': categoryId.toString(),
      if (search != null && search.trim().isNotEmpty) 'search': search.trim(),
    });
    _assertHttps(v2Uri);
    var fallbackRes = await http
        .get(
          v2Uri,
          headers: {'Authorization': session.authHeader!, 'Accept': 'application/json'},
        )
        .timeout(const Duration(seconds: 15));
    if (fallbackRes.statusCode == 400 || fallbackRes.statusCode == 403) {
      final publicUri = Uri.parse('$_wpV2/posts').replace(queryParameters: {
        'page': page.toString(),
        'per_page': perPage.clamp(1, 100).toString(),
        'orderby': v2OrderBy,
        'order': order.toLowerCase(),
        '_embed': '1',
        if (authorId != null && authorId > 0) 'author': authorId.toString(),
        if (categoryId != null && categoryId > 0) 'categories': categoryId.toString(),
        if (search != null && search.trim().isNotEmpty) 'search': search.trim(),
      });
      _assertHttps(publicUri);
      fallbackRes = await http
          .get(
            publicUri,
            headers: {'Authorization': session.authHeader!, 'Accept': 'application/json'},
          )
          .timeout(const Duration(seconds: 15));
    }
    if (fallbackRes.statusCode != 200) {
      throw Exception(
        _extractErrorMessage(fallbackRes.body, 'Unable to fetch CMS articles (HTTP ${fallbackRes.statusCode}).'),
      );
    }
    final rows = jsonDecode(fallbackRes.body) as List<dynamic>;
    final items = rows.whereType<Map<String, dynamic>>().map(_parseWpV2Post).toList();
    return (
      articles: items,
      total: int.tryParse(fallbackRes.headers['x-wp-total'] ?? '') ?? items.length,
      totalPages: int.tryParse(fallbackRes.headers['x-wp-totalpages'] ?? '') ?? 1,
    );
  }

  Future<({List<CmsMediaItem> media, int total, int totalPages})> fetchManagedMedia({
    int page = 1,
    int perPage = 100,
    int? authorId,
    String? search,
  }) async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) {
      throw Exception('Sign in to CMS Studio first.');
    }

    final queryParams = <String, String>{
      'page': page.toString(),
      'per_page': perPage.clamp(1, 100).toString(),
    };
    if (authorId != null && authorId > 0) {
      queryParams['author'] = authorId.toString();
    }
    if (search != null && search.trim().isNotEmpty) {
      queryParams['search'] = search.trim();
    }

    final customUri = Uri.parse('$_shivaCms/media').replace(queryParameters: queryParams);
    final res = await http
        .get(
          customUri,
          headers: {'Authorization': session.authHeader!, 'Accept': 'application/json'},
        )
        .timeout(const Duration(seconds: 15));

    if (res.statusCode == 200) {
      final decoded = jsonDecode(res.body) as Map<String, dynamic>;
      final list = (decoded['media'] as List<dynamic>? ?? []);
      final items = list
          .whereType<Map<String, dynamic>>()
          .map(CmsMediaItem.fromJson)
          .where((m) => m.url.isNotEmpty)
          .toList();
      return (
        media: items,
        total: (decoded['total'] as num?)?.toInt() ?? items.length,
        totalPages: (decoded['totalPages'] as num?)?.toInt() ?? 1,
      );
    }

    if (res.statusCode == 401 || res.statusCode == 403) {
      throw Exception(_extractErrorMessage(res.body, 'Your current role does not have media access permission.'));
    }

    final v2Uri = Uri.parse('$_wpV2/media').replace(queryParameters: {
      'page': page.toString(),
      'per_page': perPage.clamp(1, 100).toString(),
      'media_type': 'image',
      '_embed': '1',
      if (authorId != null && authorId > 0) 'author': authorId.toString(),
      if (search != null && search.trim().isNotEmpty) 'search': search.trim(),
    });
    final fallbackRes = await http
        .get(
          v2Uri,
          headers: {'Authorization': session.authHeader!, 'Accept': 'application/json'},
        )
        .timeout(const Duration(seconds: 15));
    if (fallbackRes.statusCode != 200) {
      throw Exception('Unable to fetch CMS media (HTTP ${fallbackRes.statusCode}).');
    }
    final rows = jsonDecode(fallbackRes.body) as List<dynamic>;
    final items = rows
        .whereType<Map<String, dynamic>>()
        .map(CmsMediaItem.fromJson)
        .where((m) => m.url.isNotEmpty)
        .toList();
    return (
      media: items,
      total: int.tryParse(fallbackRes.headers['x-wp-total'] ?? '') ?? items.length,
      totalPages: int.tryParse(fallbackRes.headers['x-wp-totalpages'] ?? '') ?? 1,
    );
  }

  Future<List<({int id, String name, int count})>> fetchPopularTags() async {
    final uri = Uri.parse('$_wpV2/tags').replace(queryParameters: {
      'orderby': 'count',
      'order': 'desc',
      'per_page': '15',
    });
    final res = await http
        .get(uri, headers: const {'Accept': 'application/json'})
        .timeout(const Duration(seconds: 12));
    if (res.statusCode != 200) {
      return const [];
    }
    final rows = jsonDecode(res.body);
    if (rows is! List) return const [];
    return rows
        .whereType<Map<String, dynamic>>()
        .map((t) => (
              id: (t['id'] as num?)?.toInt() ?? 0,
              name: (t['name'] ?? '').toString().trim(),
              count: (t['count'] as num?)?.toInt() ?? 0,
            ))
        .where((t) => t.id > 0 && t.name.isNotEmpty)
        .toList();
  }

  Future<CmsArticle> saveOrSubmitArticle(
    CmsArticle article, {
    bool forceOverwrite = false,
  }) async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) throw Exception('Not authenticated.');

    final role = parseCmsRole(session.role);
    if (!canAuthorRole(role)) {
      throw Exception('Subscriber accounts cannot create CMS articles. Submit a Writer Application first.');
    }

    var safeStatus = article.status;
    if (!canPublishDirectlyRole(role) && safeStatus != CmsArticleStatus.draft) {
      safeStatus = CmsArticleStatus.pending;
    }

    final uri = Uri.parse(
      article.wpPostId != null
          ? '$_shivaCms/articles/${article.wpPostId}'
          : '$_shivaCms/articles',
    );
    _assertHttps(uri);
    final res = await http
        .post(
          uri,
          headers: {
            'Authorization': session.authHeader!,
            'Content-Type': 'application/json',
            'Accept': 'application/json',
          },
          body: jsonEncode({
            'title': article.title,
            'contentHtml': article.contentHtml,
            'excerpt': article.excerpt,
            'status': statusToWire(safeStatus),
            'scheduledAt': article.scheduledAt,
            'categoryIds': article.categoryIds,
            'tagNames': article.tagNames,
            'featuredMediaId': article.featuredMediaId,
            'seoTitle': article.seoTitle,
            'seoDescription': article.seoDescription,
            'focusKeyword': article.focusKeyword,
            'canonicalUrl': article.canonicalUrl,
            'ogTitle': article.ogTitle,
            'ogDescription': article.ogDescription,
            'ogImageUrl': article.ogImageUrl,
            'expectedRevision': (!forceOverwrite && article.baseRevision > 0) ? article.baseRevision : null,
          }),
        )
        .timeout(const Duration(seconds: 20));

    if (res.statusCode == 409) {
      CmsArticle? serverArticle;
      try {
        final decoded = jsonDecode(res.body);
        if (decoded is Map<String, dynamic> && decoded['serverArticle'] is Map<String, dynamic>) {
          serverArticle = _parseShivaCmsArticle(decoded['serverArticle'] as Map<String, dynamic>);
        }
      } catch (_) {}
      if (serverArticle == null && article.wpPostId != null) {
        try {
          serverArticle = await fetchArticleById(article.wpPostId!);
        } catch (_) {}
      }
      throw CmsConflictException(
        _extractErrorMessage(
          res.body,
          'Another edit was saved on the server since you opened this draft. Choose which version to keep.',
        ),
        serverArticle,
      );
    }
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception(_extractErrorMessage(res.body, 'Article save failed (HTTP ${res.statusCode}).'));
    }

    final json = jsonDecode(res.body) as Map<String, dynamic>;
    final postId = (json['id'] as num?)?.toInt() ?? article.wpPostId;
    final nextRev = (json['revision'] as num?)?.toInt() ?? (article.revision + 1);

    if (postId != null &&
        (article.seoTitle.isNotEmpty ||
            article.seoDescription.isNotEmpty ||
            article.focusKeyword.isNotEmpty)) {
      try {
        final rmUri = Uri.parse('$_rankMath/updateMeta');
        _assertHttps(rmUri);
        await http
            .post(
              rmUri,
              headers: {
                'Authorization': session.authHeader!,
                'Content-Type': 'application/json',
              },
              body: jsonEncode({
                'objectID': postId,
                'objectType': 'post',
                'meta': {
                  'rank_math_title': article.seoTitle,
                  'rank_math_description': article.seoDescription,
                  'rank_math_focus_keyword': article.focusKeyword,
                  'rank_math_canonical_url': article.canonicalUrl,
                },
              }),
            )
            .timeout(const Duration(seconds: 10));
      } catch (_) {}
    }

    if (json['article'] is Map<String, dynamic>) {
      return _parseShivaCmsArticle(json['article'] as Map<String, dynamic>);
    }

    final rawHistory = (json['submissionHistory'] as List<dynamic>? ?? []);
    return article.copyWith(
      wpPostId: postId,
      status: safeStatus,
      revision: nextRev,
      baseRevision: nextRev,
      pendingSync: false,
      submissionHistory: rawHistory.isNotEmpty
          ? rawHistory.whereType<Map<String, dynamic>>().map(SubmissionHistoryEvent.fromJson).toList()
          : article.submissionHistory,
      updatedAt: (json['modified'] ?? DateTime.now().toIso8601String()).toString(),
    );
  }

  Future<CmsMediaItem> uploadCompressedImage({
    required File file,
    required String title,
    required String altText,
    required String caption,
  }) async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) throw Exception('Not authenticated.');

    final role = parseCmsRole(session.role);
    if (!canUploadMediaRole(role)) {
      throw Exception('Your current account role does not have file upload permission.');
    }

    final compressedBytes = await FlutterImageCompress.compressWithFile(
      file.absolute.path,
      minWidth: 1400,
      minHeight: 1400,
      quality: 84,
    );
    final bytes = compressedBytes ?? await file.readAsBytes();
    if (bytes.length > maxUploadBytes) {
      throw Exception('Compressed image still exceeds 5 MB security cap.');
    }

    String normalizeMediaUrl(String raw) {
      return raw.trim().replaceFirst(
            RegExp(r'^http://(www\.)?shivapaswan\.com\.np', caseSensitive: false),
            'https://www.shivapaswan.com.np',
          );
    }

    final uri = Uri.parse('$_wpV2/media');
    final res = await http.post(
      uri,
      headers: {
        'Authorization': session.authHeader!,
        'Content-Type': 'image/jpeg',
        'Content-Disposition': 'attachment; filename="shiva_${DateTime.now().millisecondsSinceEpoch}.jpg"',
      },
      body: bytes,
    );
    if (res.statusCode >= 200 && res.statusCode < 300) {
      final mediaJson = jsonDecode(res.body) as Map<String, dynamic>;
      final id = mediaJson['id'] as int;
      await http.post(
        Uri.parse('$_wpV2/media/$id'),
        headers: {
          'Authorization': session.authHeader!,
          'Content-Type': 'application/json',
        },
        body: jsonEncode({
          'title': title,
          'alt_text': altText,
          'caption': caption,
        }),
      );

      return CmsMediaItem(
        id: id,
        authorId: (mediaJson['author'] as num?)?.toInt(),
        authorName: session.displayName,
        url: normalizeMediaUrl((mediaJson['source_url'] ?? '').toString()),
        title: title,
        altText: altText,
        caption: caption,
      );
    }

    // Fallback to shiva-cms/v1/media multipart endpoint
    final req = http.MultipartRequest('POST', Uri.parse('$_shivaCms/media'))
      ..headers['Authorization'] = session.authHeader!
      ..fields['title'] = title
      ..fields['altText'] = altText
      ..fields['caption'] = caption
      ..files.add(
        http.MultipartFile.fromBytes(
          'file',
          bytes,
          filename: 'shiva_${DateTime.now().millisecondsSinceEpoch}.jpg',
        ),
      );
    final streamed = await req.send().timeout(const Duration(seconds: 25));
    final fallbackBody = await streamed.stream.bytesToString();
    if (streamed.statusCode < 200 || streamed.statusCode >= 300) {
      throw Exception(_extractErrorMessage(
        fallbackBody,
        _extractErrorMessage(res.body, 'Media upload failed (HTTP ${res.statusCode}).'),
      ));
    }
    final fallbackJson = jsonDecode(fallbackBody) as Map<String, dynamic>;
    return CmsMediaItem(
      id: (fallbackJson['id'] as num?)?.toInt() ?? 0,
      authorId: (fallbackJson['authorId'] as num?)?.toInt(),
      authorName: (fallbackJson['authorName'] ?? session.displayName).toString(),
      url: normalizeMediaUrl((fallbackJson['url'] ?? '').toString()),
      title: title,
      altText: altText,
      caption: caption,
    );
  }

  Future<void> trashArticle(int wpPostId, String currentStatus) async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) throw Exception('Not authenticated.');

    final res = await http.delete(
      Uri.parse('$_wpV2/posts/$wpPostId'),
      headers: {'Authorization': session.authHeader!, 'Accept': 'application/json'},
    );
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception(_extractErrorMessage(res.body, 'Unable to trash post (HTTP ${res.statusCode}).'));
    }
  }

  Future<void> reviewArticle({
    required int wpPostId,
    required String decision,
    String? reason,
  }) async {
    final session = await _secureStorage.readWpCmsSession();
    if (session.authHeader == null) throw Exception('Not authenticated.');

    final res = await http.post(
      Uri.parse('$_shivaCms/articles/$wpPostId/review'),
      headers: {
        'Authorization': session.authHeader!,
        'Content-Type': 'application/json',
      },
      body: jsonEncode({'decision': decision, 'reason': reason ?? ''}),
    );
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception(_extractErrorMessage(res.body, 'Review action rejected (HTTP ${res.statusCode}).'));
    }
  }
}
