import 'dart:convert';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'local_database_service.dart';
import 'secure_storage_service.dart';

class NotificationService {
  final FirebaseMessaging _fcm = FirebaseMessaging.instance;
  final LocalDatabaseService _localDb;
  final SecureStorageService _secureStorage;

  NotificationService(this._localDb, [SecureStorageService? secureStorage])
      : _secureStorage = secureStorage ?? SecureStorageService();

  static const Map<String, String> topics = {
    'notify_new_posts': 'new_posts',
    'notify_vacancies': 'vacancies',
    'notify_results': 'see_neb_results',
    'notify_routines': 'exam_routines',
  };

  Future<void> initialize({required void Function(int postId) onDeepLink}) async {
    final settings = await _fcm.requestPermission(alert: true, badge: true, sound: true);
    if (settings.authorizationStatus == AuthorizationStatus.authorized ||
        settings.authorizationStatus == AuthorizationStatus.provisional) {
      final token = await _fcm.getToken();
      if (token != null) {
        await _secureStorage.saveFcmToken(token);
        await registerDeviceWithBackend(token);
      }
      _fcm.onTokenRefresh.listen((newToken) async {
        await _secureStorage.saveFcmToken(newToken);
        await registerDeviceWithBackend(newToken);
      });
      await syncTopicSubscriptions();
    }

    FirebaseMessaging.onMessage.listen((RemoteMessage message) async {
      final notification = message.notification;
      if (notification != null) {
        await _localDb.recordNotification(
          id: message.messageId ?? DateTime.now().millisecondsSinceEpoch.toString(),
          title: notification.title ?? 'Shiva Blog Update',
          body: notification.body ?? '',
          topic: (message.data['topic'] as String?) ?? 'new_posts',
          postId: int.tryParse((message.data['post_id'] as String?) ?? ''),
        );
      }
    });

    FirebaseMessaging.onMessageOpenedApp.listen((RemoteMessage message) {
      final postId = int.tryParse((message.data['post_id'] as String?) ?? '');
      if (postId != null && postId > 0) {
        onDeepLink(postId);
      }
    });
  }

  Future<void> registerDeviceWithBackend(String fcmToken) async {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) return;
    final idToken = await user.getIdToken();
    const backendOrigin = String.fromEnvironment('SHIVA_API_BASE_URL');
    if (backendOrigin.isEmpty || !backendOrigin.startsWith('https://')) return;

    await http.post(
      Uri.parse('$backendOrigin/api/notifications/register-device'),
      headers: {
        'Authorization': 'Bearer $idToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode({
        'token': fcmToken,
        'platform': 'android',
        'topics': topics.values.toList(),
      }),
    );
  }

  Future<void> syncTopicSubscriptions() async {
    final prefs = await SharedPreferences.getInstance();
    for (final entry in topics.entries) {
      final enabled = prefs.getBool(entry.key) ?? true;
      if (enabled) {
        await _fcm.subscribeToTopic(entry.value);
      } else {
        await _fcm.unsubscribeFromTopic(entry.value);
      }
    }
  }
}
