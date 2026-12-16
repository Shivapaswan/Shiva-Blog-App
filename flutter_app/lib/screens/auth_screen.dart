import 'dart:io';
import 'package:cached_network_image/cached_network_image.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';
import '../cms/models/cms_models.dart';
import '../cms/services/cms_api_service.dart';
import '../services/secure_storage_service.dart';

enum _AuthMode { login, register, forgot }

class AuthScreen extends StatefulWidget {
  const AuthScreen({super.key});

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  final SecureStorageService _secureStorage = SecureStorageService();
  late final CmsApiService _cmsApi = CmsApiService(_secureStorage);

  _AuthMode _mode = _AuthMode.login;
  bool _loading = false;
  bool _savingProfile = false;
  bool _uploadingAvatar = false;
  bool _obscurePassword = true;
  String? _error;
  String? _info;
  String? _wpRoleLabel;
  String? _wpDisplayName;
  String? _wpUsername;
  String? _wpEmail;
  String? _wpPhotoUrl;
  bool _hasLocalPassword = true;

  // 2FA login challenge state (Email+Password only)
  TwoFactorChallengeException? _twoFactorChallenge;
  final _twoFactorCodeController = TextEditingController();

  // Security panels inside Manage Account
  List<DeviceSessionInfo> _devices = [];
  bool _loadingDevices = false;
  String? _revokingSid;
  bool _revokingOthers = false;
  bool _revokingAll = false;

  bool _changingPassword = false;
  bool _revokeOthersOnPwChange = true;
  final _currentPwController = TextEditingController();
  final _newPwController = TextEditingController();
  final _confirmPwController = TextEditingController();

  bool _twoFactorEnabled = false;
  String _twoFactorMethod = 'totp';
  String? _twoFactorEmailMasked;
  bool _loadingTwoFactor = false;
  bool _resendingTwoFactor = false;
  TwoFactorSetupInfo? _twoFactorSetup;
  bool _showDisableTwoFactor = false;
  final _twoFactorSetupCodeController = TextEditingController();
  final _twoFactorDisableController = TextEditingController();

  List<LoginHistoryEntry> _loginHistory = [];
  bool _loadingHistory = false;

  final _formKey = GlobalKey<FormState>();
  final _profileFormKey = GlobalKey<FormState>();
  final _usernameController = TextEditingController();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();

  final _displayNameController = TextEditingController();
  final _firstNameController = TextEditingController();
  final _lastNameController = TextEditingController();
  final _bioController = TextEditingController();

  @override
  void initState() {
    super.initState();
    _loadAccountSession();
  }

  Future<void> _loadAccountSession() async {
    final session = await _secureStorage.readWpCmsSession();
    if (!mounted) return;
    if (session.authHeader != null) {
      setState(() {
        _wpRoleLabel = formatCmsRoleLabel(parseCmsRole(session.role));
        _wpDisplayName = session.displayName;
        _wpUsername = session.username;
        _wpEmail = session.email;
        _wpPhotoUrl = session.photoUrl;
        _displayNameController.text = session.displayName ?? '';
        _firstNameController.text = session.firstName ?? '';
        _lastNameController.text = session.lastName ?? '';
        _bioController.text = session.bio ?? '';
      });
      try {
        final fresh = await _cmsApi.fetchCurrentUserProfile();
        if (!mounted) return;
        setState(() {
          _wpRoleLabel = fresh.wpRoleLabel;
          _wpDisplayName = fresh.displayName;
          _wpUsername = fresh.username;
          _wpEmail = fresh.email;
          _hasLocalPassword = fresh.hasLocalPassword;
          _twoFactorEnabled = fresh.twoFactorEnabled;
          _twoFactorMethod = fresh.twoFactorMethod;
          if (fresh.photoUrl.isNotEmpty) _wpPhotoUrl = fresh.photoUrl;
          _displayNameController.text = fresh.displayName;
          _firstNameController.text = fresh.firstName;
          _lastNameController.text = fresh.lastName;
          _bioController.text = fresh.bio;
        });
        _refreshSecurityPanels();
      } catch (_) {}
    }
  }

  Future<void> _refreshSecurityPanels() async {
    await Future.wait([
      _loadDevices(),
      _loadTwoFactorStatus(),
      _loadLoginHistory(),
    ]);
  }

  Future<void> _loadDevices() async {
    if (mounted) setState(() => _loadingDevices = true);
    try {
      final res = await _cmsApi.fetchDeviceSessions();
      if (mounted) {
        setState(() => _devices = res.sessions);
      }
    } catch (_) {
      // ignore silently if offline
    } finally {
      if (mounted) setState(() => _loadingDevices = false);
    }
  }

  Future<void> _loadTwoFactorStatus() async {
    if (mounted) setState(() => _loadingTwoFactor = true);
    try {
      final status = await _cmsApi.getTwoFactorStatus();
      if (mounted) {
        setState(() {
          _twoFactorEnabled = status.enabled;
          _twoFactorMethod = status.method;
          _twoFactorEmailMasked = status.emailMasked;
        });
      }
    } catch (_) {
      // ignore silently if offline
    } finally {
      if (mounted) setState(() => _loadingTwoFactor = false);
    }
  }

  Future<void> _loadLoginHistory() async {
    if (mounted) setState(() => _loadingHistory = true);
    try {
      final history = await _cmsApi.fetchLoginHistory();
      if (mounted) {
        setState(() => _loginHistory = history);
      }
    } catch (_) {
      // ignore silently if offline
    } finally {
      if (mounted) setState(() => _loadingHistory = false);
    }
  }

  @override
  void dispose() {
    _usernameController.dispose();
    _emailController.dispose();
    _passwordController.dispose();
    _displayNameController.dispose();
    _firstNameController.dispose();
    _lastNameController.dispose();
    _bioController.dispose();
    _twoFactorCodeController.dispose();
    _currentPwController.dispose();
    _newPwController.dispose();
    _confirmPwController.dispose();
    _twoFactorSetupCodeController.dispose();
    _twoFactorDisableController.dispose();
    super.dispose();
  }

  String _mapAuthError(FirebaseAuthException e) {
    switch (e.code) {
      case 'email-already-in-use':
        return 'An account with this email already exists. Switch to Login.';
      case 'invalid-email':
        return 'Please enter a valid email address.';
      case 'weak-password':
        return 'Password is too weak. Use at least 6 characters.';
      case 'user-not-found':
      case 'wrong-password':
      case 'invalid-credential':
        return 'Incorrect email or password. Please try again.';
      case 'too-many-requests':
        return 'Too many attempts. Please wait a moment and try again.';
      case 'operation-not-allowed':
        return 'Email/Password sign-in is not enabled right now.';
      default:
        return e.message ?? 'Authentication failed. Please try again.';
    }
  }

  Future<void> _ensureUserProfileDoc(
    User user, {
    String? overrideName,
    String? overridePhotoUrl,
    String role = 'subscriber',
  }) async {
    final name = (overrideName ?? user.displayName ?? 'Shiva Blog Reader').trim();
    final photo = (overridePhotoUrl != null && overridePhotoUrl.trim().startsWith('https://'))
        ? overridePhotoUrl.trim()
        : (user.photoURL ?? '');
    final ref = FirebaseFirestore.instance.collection('users').doc(user.uid);
    final snap = await ref.get();
    if (!snap.exists) {
      await ref.set({
        'uid': user.uid,
        'displayName': name.isEmpty ? 'Shiva Blog Reader' : name,
        'email': user.email ?? '',
        if (photo.isNotEmpty) 'photoURL': photo,
        'role': role,
        'themePreference': 'system',
        'notifyNewPosts': true,
        'notifyVacancies': true,
        'notifyResults': true,
        'notifyExamRoutines': true,
        'createdAt': FieldValue.serverTimestamp(),
        'updatedAt': FieldValue.serverTimestamp(),
      });
    } else if (overridePhotoUrl != null && overridePhotoUrl.trim().startsWith('https://')) {
      await ref.set({
        'photoURL': overridePhotoUrl.trim(),
        'updatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));
    }
  }

  Future<void> _submit() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() {
      _loading = true;
      _error = null;
      _info = null;
    });

    if (_mode == _AuthMode.forgot) {
      await _sendPasswordReset();
      return;
    }

    final emailLower = _emailController.text.trim().toLowerCase();
    final password = _passwordController.text;
    final username = _usernameController.text.trim();

    try {
      if (_mode == _AuthMode.register) {
        await _cmsApi.registerSubscriberAccount(
          username: username,
          email: emailLower,
          password: password,
        );

        try {
          final cred = await FirebaseAuth.instance.createUserWithEmailAndPassword(
            email: emailLower,
            password: password,
          );
          await cred.user?.updateDisplayName(username);
          await cred.user?.reload();
          if (cred.user != null) {
            await _ensureUserProfileDoc(
              cred.user!,
              overrideName: username,
              role: 'subscriber',
            );
            cred.user!.sendEmailVerification().catchError((_) {});
          }
        } catch (_) {}

        if (mounted) Navigator.of(context).pop(true);
      } else {
        try {
          await _cmsApi.loginWithEmailPassword(
            email: emailLower,
            password: password,
          );
          final existingFb = FirebaseAuth.instance.currentUser;
          if (existingFb != null &&
              existingFb.email != null &&
              existingFb.email!.toLowerCase() != emailLower) {
            await FirebaseAuth.instance.signOut().catchError((_) {});
          }
        } on TwoFactorChallengeException catch (challenge) {
          if (mounted) {
            setState(() {
              _twoFactorChallenge = challenge;
              _twoFactorCodeController.clear();
              _info = challenge.message;
              _loading = false;
            });
          }
          return;
        } catch (err) {
          final msg = err.toString().replaceFirst('Exception: ', '');
          final lower = msg.toLowerCase();
          if (lower.contains('suspend') || lower.contains('too many')) {
            rethrow;
          }
          UserCredential? cred;
          try {
            cred = await FirebaseAuth.instance.signInWithEmailAndPassword(
              email: emailLower,
              password: password,
            );
          } catch (_) {
            throw err;
          }
          final idToken = await cred.user?.getIdToken();
          if (idToken == null || idToken.trim().isEmpty) {
            throw err;
          }
          try {
            await _cmsApi.syncGoogleOrFirebaseUser(idToken);
          } catch (_) {
            await _secureStorage.clearWpCmsSession();
            await FirebaseAuth.instance.signOut().catchError((_) {});
            rethrow;
          }
        }

        if (mounted) {
          Navigator.of(context).pop(true);
        }
      }
    } on FirebaseAuthException catch (e) {
      setState(() => _error = _mapAuthError(e));
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _verifyTwoFactorChallenge() async {
    final challenge = _twoFactorChallenge;
    if (challenge == null) return;
    final code = _twoFactorCodeController.text.trim();
    if (!RegExp(r'^\d{6}$').hasMatch(code)) {
      setState(() => _error = challenge.method == 'email'
          ? 'Enter the 6-digit verification code sent to your email.'
          : 'Enter the 6-digit verification code from your authenticator app.');
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
      _info = null;
    });
    try {
      await _cmsApi.verifyTwoFactorLogin(
        challengeToken: challenge.challengeToken,
        code: code,
      );
      if (mounted) {
        Navigator.of(context).pop(true);
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _resendLoginTwoFactorCode() async {
    final challenge = _twoFactorChallenge;
    if (challenge == null || _resendingTwoFactor) return;
    setState(() {
      _resendingTwoFactor = true;
      _error = null;
      _info = null;
    });
    try {
      final res = await _cmsApi.sendTwoFactorCode(
        challengeToken: challenge.challengeToken,
        purpose: 'login',
      );
      if (mounted) {
        setState(() => _info = res.message);
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _resendingTwoFactor = false);
    }
  }

  Future<void> _signInWithGoogle() async {
    setState(() {
      _loading = true;
      _error = null;
      _info = null;
      _twoFactorChallenge = null;
    });
    try {
      final googleUser = await GoogleSignIn(scopes: const ['email', 'profile']).signIn();
      if (googleUser == null) {
        if (mounted) setState(() => _loading = false);
        return;
      }

      final googleAuth = await googleUser.authentication;
      final credential = GoogleAuthProvider.credential(
        accessToken: googleAuth.accessToken,
        idToken: googleAuth.idToken,
      );
      final userCred = await FirebaseAuth.instance.signInWithCredential(credential);
      final firebaseUser = userCred.user;
      final idToken = (await firebaseUser?.getIdToken()) ?? googleAuth.idToken ?? '';
      if (idToken.isEmpty) {
        throw Exception('Google sign-in did not return an ID token.');
      }

      // Google login skips 2FA automatically and returns a verified session
      final profile = await _cmsApi.syncGoogleOrFirebaseUser(idToken);
      if (firebaseUser != null) {
        try {
          await _ensureUserProfileDoc(
            firebaseUser,
            overrideName: profile.displayName,
            overridePhotoUrl: profile.photoUrl,
            role: cmsRoleToWire(profile.role),
          );
        } catch (_) {}
      }

      if (mounted) {
        Navigator.of(context).pop(true);
      }
    } on FirebaseAuthException catch (e) {
      await _secureStorage.clearWpCmsSession();
      if (mounted) setState(() => _error = _mapAuthError(e));
    } catch (e) {
      await _secureStorage.clearWpCmsSession();
      try {
        await GoogleSignIn().signOut();
      } catch (_) {}
      await FirebaseAuth.instance.signOut().catchError((_) {});
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _sendPasswordReset() async {
    final email = _emailController.text.trim().toLowerCase();
    if (!email.contains('@') || !email.contains('.')) {
      setState(() {
        _loading = false;
        _error = 'Please enter a valid email address first.';
      });
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
      _info = null;
    });
    try {
      final message = await _cmsApi.forgotPassword(email);
      if (mounted) {
        setState(() => _info = message);
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _pickAndUploadAvatar() async {
    final picker = ImagePicker();
    final picked = await picker.pickImage(
      source: ImageSource.gallery,
      maxWidth: 1200,
      imageQuality: 85,
    );
    if (picked == null) return;

    setState(() {
      _uploadingAvatar = true;
      _error = null;
      _info = null;
    });
    try {
      final updated = await _cmsApi.uploadProfileAvatar(File(picked.path));
      final fbUser = FirebaseAuth.instance.currentUser;
      if (fbUser != null && updated.photoUrl.startsWith('https://')) {
        await fbUser.updatePhotoURL(updated.photoUrl).catchError((_) {});
        await FirebaseFirestore.instance.collection('users').doc(fbUser.uid).set({
          'photoURL': updated.photoUrl,
          'updatedAt': FieldValue.serverTimestamp(),
        }, SetOptions(merge: true)).catchError((_) {});
      }
      if (mounted) {
        setState(() {
          _wpPhotoUrl = updated.photoUrl;
          _info = 'Profile photo updated.';
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _uploadingAvatar = false);
    }
  }

  Future<void> _saveProfileChanges() async {
    if (!(_profileFormKey.currentState?.validate() ?? false)) return;
    setState(() {
      _savingProfile = true;
      _error = null;
      _info = null;
    });
    try {
      final updated = await _cmsApi.updateUserProfile(
        displayName: _displayNameController.text.trim(),
        firstName: _firstNameController.text.trim(),
        lastName: _lastNameController.text.trim(),
        bio: _bioController.text.trim(),
      );
      final fbUser = FirebaseAuth.instance.currentUser;
      if (fbUser != null) {
        await fbUser.updateDisplayName(updated.displayName).catchError((_) {});
        await FirebaseFirestore.instance.collection('users').doc(fbUser.uid).set({
          'displayName': updated.displayName,
          'updatedAt': FieldValue.serverTimestamp(),
        }, SetOptions(merge: true)).catchError((_) {});
      }
      if (mounted) {
        setState(() {
          _wpDisplayName = updated.displayName;
          _wpRoleLabel = updated.wpRoleLabel;
          if (updated.photoUrl.isNotEmpty) _wpPhotoUrl = updated.photoUrl;
          _info = 'Profile updated and synced.';
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _savingProfile = false);
    }
  }

  Future<void> _handleChangePassword() async {
    final currentPw = _currentPwController.text;
    final newPw = _newPwController.text;
    final confirmPw = _confirmPwController.text;

    if (_hasLocalPassword && currentPw.isEmpty) {
      setState(() => _error = 'Please enter your current password.');
      return;
    }
    if (newPw.length < 6 || newPw.length > 128) {
      setState(() => _error = 'New password must be between 6 and 128 characters.');
      return;
    }
    if (newPw != confirmPw) {
      setState(() => _error = 'New password and confirmation do not match.');
      return;
    }

    setState(() {
      _changingPassword = true;
      _error = null;
      _info = null;
    });
    try {
      final msg = await _cmsApi.changePassword(
        currentPassword: currentPw,
        newPassword: newPw,
        revokeOtherDevices: _revokeOthersOnPwChange,
      );
      if (mounted) {
        setState(() {
          _hasLocalPassword = true;
          _currentPwController.clear();
          _newPwController.clear();
          _confirmPwController.clear();
          _info = msg;
        });
      }
      await _loadDevices();
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _changingPassword = false);
    }
  }

  Future<void> _startTwoFactorSetup(String method) async {
    setState(() {
      _loadingTwoFactor = true;
      _error = null;
      _info = null;
      _showDisableTwoFactor = false;
    });
    try {
      final setup = await _cmsApi.setupTwoFactor(method: method);
      if (mounted) {
        setState(() {
          _twoFactorSetup = setup;
          _twoFactorSetupCodeController.clear();
          if (setup.method == 'email' && setup.message.isNotEmpty) {
            _info = setup.message;
          }
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _loadingTwoFactor = false);
    }
  }

  Future<void> _resendSetupEmailCode() async {
    if (_resendingTwoFactor) return;
    setState(() {
      _resendingTwoFactor = true;
      _error = null;
      _info = null;
    });
    try {
      final res = await _cmsApi.sendTwoFactorCode(purpose: 'setup');
      if (mounted) {
        setState(() => _info = res.message);
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _resendingTwoFactor = false);
    }
  }

  Future<void> _confirmEnableTwoFactor() async {
    final code = _twoFactorSetupCodeController.text.trim();
    final pendingMethod = _twoFactorSetup?.method ?? 'totp';
    if (!RegExp(r'^\d{6}$').hasMatch(code)) {
      setState(() => _error = pendingMethod == 'email'
          ? 'Enter the 6-digit code sent to your email.'
          : 'Enter the 6-digit code from your authenticator app.');
      return;
    }
    setState(() {
      _loadingTwoFactor = true;
      _error = null;
      _info = null;
    });
    try {
      final msg = await _cmsApi.enableTwoFactor(code, method: pendingMethod);
      if (mounted) {
        setState(() {
          _twoFactorEnabled = true;
          _twoFactorMethod = pendingMethod;
          _twoFactorSetup = null;
          _twoFactorSetupCodeController.clear();
          _info = msg;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _loadingTwoFactor = false);
    }
  }

  Future<void> _sendDisableEmailCode() async {
    if (_resendingTwoFactor) return;
    setState(() {
      _resendingTwoFactor = true;
      _error = null;
      _info = null;
    });
    try {
      final res = await _cmsApi.sendTwoFactorCode(purpose: 'disable');
      if (mounted) {
        setState(() => _info = res.message);
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _resendingTwoFactor = false);
    }
  }

  Future<void> _confirmDisableTwoFactor() async {
    final input = _twoFactorDisableController.text.trim();
    if (input.isEmpty) {
      setState(() => _error = _twoFactorMethod == 'email'
          ? 'Enter the 6-digit email verification code or your current password.'
          : 'Enter your 6-digit authenticator code or current password.');
      return;
    }
    setState(() {
      _loadingTwoFactor = true;
      _error = null;
      _info = null;
    });
    try {
      final isCode = RegExp(r'^\d{6}$').hasMatch(input);
      final msg = await _cmsApi.disableTwoFactor(
        code: isCode ? input : null,
        password: isCode ? null : _twoFactorDisableController.text,
      );
      if (mounted) {
        setState(() {
          _twoFactorEnabled = false;
          _showDisableTwoFactor = false;
          _twoFactorDisableController.clear();
          _info = msg;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _loadingTwoFactor = false);
    }
  }

  Future<void> _revokeDevice(DeviceSessionInfo device) async {
    if (device.isCurrent) {
      await _signOutThisDevice();
      return;
    }
    setState(() {
      _revokingSid = device.sid;
      _error = null;
    });
    try {
      final res = await _cmsApi.revokeDeviceSession(sid: device.sid);
      if (mounted) {
        setState(() {
          _devices = res.sessions;
          _info = 'Signed out ${device.deviceName}.';
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _revokingSid = null);
    }
  }

  Future<void> _revokeOtherDevices() async {
    setState(() {
      _revokingOthers = true;
      _error = null;
    });
    try {
      final res = await _cmsApi.revokeDeviceSession(allOthers: true);
      if (mounted) {
        setState(() {
          _devices = res.sessions;
          _info = 'Signed out all other logged-in devices.';
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _revokingOthers = false);
    }
  }

  Future<void> _signOutThisDevice() async {
    setState(() => _loading = true);
    try {
      await _cmsApi.signOutWordPress(all: false);
      try {
        await GoogleSignIn().signOut();
      } catch (_) {}
      await FirebaseAuth.instance.signOut();
      if (mounted) {
        setState(() {
          _wpRoleLabel = null;
          _wpDisplayName = null;
          _wpUsername = null;
          _wpEmail = null;
          _wpPhotoUrl = null;
          _devices = [];
          _loginHistory = [];
          _twoFactorEnabled = false;
          _twoFactorMethod = 'totp';
          _twoFactorSetup = null;
        });
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _signOutAllDevices() async {
    setState(() {
      _revokingAll = true;
      _loading = true;
      _error = null;
    });
    try {
      await _cmsApi.signOutWordPress(all: true);
      try {
        await GoogleSignIn().signOut();
      } catch (_) {}
      await FirebaseAuth.instance.signOut();
      if (mounted) {
        setState(() {
          _wpRoleLabel = null;
          _wpDisplayName = null;
          _wpUsername = null;
          _wpEmail = null;
          _wpPhotoUrl = null;
          _devices = [];
          _loginHistory = [];
          _twoFactorEnabled = false;
          _twoFactorMethod = 'totp';
          _twoFactorSetup = null;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) {
        setState(() {
          _revokingAll = false;
          _loading = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = FirebaseAuth.instance.currentUser;
    final hasActiveSession = (user != null && !user.isAnonymous) || _wpRoleLabel != null;
    const brandGold = Color(0xFFD1881F);
    final activePhoto = (_wpPhotoUrl != null && _wpPhotoUrl!.startsWith('https://'))
        ? _wpPhotoUrl!
        : (user?.photoURL ?? '');

    return Scaffold(
      appBar: AppBar(title: Text(hasActiveSession ? 'Manage Account' : 'Login & Register')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (hasActiveSession) ...[
            if (_error != null)
              Card(
                color: Colors.red.shade50,
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Text(_error!, style: TextStyle(color: Colors.red.shade900)),
                ),
              ),
            if (_info != null)
              Card(
                color: Colors.green.shade50,
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Text(_info!, style: TextStyle(color: Colors.green.shade900)),
                ),
              ),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Row(
                  children: [
                    CircleAvatar(
                      radius: 30,
                      backgroundColor: brandGold,
                      backgroundImage: activePhoto.startsWith('https://')
                          ? CachedNetworkImageProvider(activePhoto)
                          : null,
                      child: activePhoto.startsWith('https://')
                          ? null
                          : const Icon(Icons.person, size: 30, color: Color(0xFF0F172A)),
                    ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            _wpDisplayName?.isNotEmpty == true
                                ? _wpDisplayName!
                                : (user?.displayName?.isNotEmpty == true
                                    ? user!.displayName!
                                    : 'Shiva Blog Reader'),
                            style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            '${_wpEmail ?? user?.email ?? ''}${_wpUsername?.isNotEmpty == true ? ' · @$_wpUsername' : ''}',
                            style: TextStyle(fontSize: 12.5, color: Colors.grey.shade600),
                          ),
                          if (_wpRoleLabel != null) ...[
                            const SizedBox(height: 3),
                            Text(
                              'Role: $_wpRoleLabel',
                              style: const TextStyle(
                                fontSize: 12.5,
                                fontWeight: FontWeight.w700,
                                color: brandGold,
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                    OutlinedButton.icon(
                      onPressed: _uploadingAvatar ? null : _pickAndUploadAvatar,
                      icon: _uploadingAvatar
                          ? const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Icon(Icons.photo_camera_outlined, size: 18),
                      label: Text(_uploadingAvatar ? 'Uploading' : 'Photo'),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            Form(
              key: _profileFormKey,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  TextFormField(
                    controller: _displayNameController,
                    textInputAction: TextInputAction.next,
                    decoration: const InputDecoration(
                      labelText: 'Display Name *',
                      prefixIcon: Icon(Icons.badge_outlined),
                      border: OutlineInputBorder(),
                    ),
                    validator: (v) {
                      final clean = (v ?? '').trim();
                      if (clean.length < 2 || clean.length > 80) {
                        return 'Display name must be between 2 and 80 characters.';
                      }
                      return null;
                    },
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: TextFormField(
                          controller: _firstNameController,
                          textInputAction: TextInputAction.next,
                          decoration: const InputDecoration(
                            labelText: 'First Name',
                            border: OutlineInputBorder(),
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: TextFormField(
                          controller: _lastNameController,
                          textInputAction: TextInputAction.next,
                          decoration: const InputDecoration(
                            labelText: 'Last Name',
                            border: OutlineInputBorder(),
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _bioController,
                    maxLines: 3,
                    maxLength: 600,
                    decoration: const InputDecoration(
                      labelText: 'Bio / About',
                      alignLabelWithHint: true,
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  FilledButton.icon(
                    onPressed: (_savingProfile || _uploadingAvatar) ? null : _saveProfileChanges,
                    style: FilledButton.styleFrom(
                      backgroundColor: brandGold,
                      foregroundColor: const Color(0xFF0F172A),
                      minimumSize: const Size.fromHeight(48),
                    ),
                    icon: _savingProfile
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.save_outlined),
                    label: Text(
                      _savingProfile ? 'Saving Profile...' : 'Save Profile Changes',
                      style: const TextStyle(fontWeight: FontWeight.bold),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        const Icon(Icons.lock_reset, color: brandGold),
                        const SizedBox(width: 8),
                        Text(
                          _hasLocalPassword ? 'Change Password' : 'Set Account Password',
                          style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    if (_hasLocalPassword) ...[
                      TextField(
                        controller: _currentPwController,
                        obscureText: true,
                        decoration: const InputDecoration(
                          labelText: 'Current Password',
                          border: OutlineInputBorder(),
                        ),
                      ),
                      const SizedBox(height: 10),
                    ],
                    TextField(
                      controller: _newPwController,
                      obscureText: true,
                      decoration: const InputDecoration(
                        labelText: 'New Password (min 6 chars)',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _confirmPwController,
                      obscureText: true,
                      decoration: const InputDecoration(
                        labelText: 'Confirm New Password',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    CheckboxListTile(
                      contentPadding: EdgeInsets.zero,
                      value: _revokeOthersOnPwChange,
                      onChanged: (v) => setState(() => _revokeOthersOnPwChange = v ?? true),
                      title: const Text(
                        'Sign out all other logged-in devices',
                        style: TextStyle(fontSize: 13),
                      ),
                    ),
                    FilledButton(
                      onPressed: _changingPassword ? null : _handleChangePassword,
                      style: FilledButton.styleFrom(
                        backgroundColor: brandGold,
                        foregroundColor: const Color(0xFF0F172A),
                      ),
                      child: Text(
                        _changingPassword
                            ? 'Updating Password...'
                            : (_hasLocalPassword ? 'Update Password' : 'Set Password'),
                        style: const TextStyle(fontWeight: FontWeight.bold),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        const Icon(Icons.verified_user_outlined, color: brandGold),
                        const SizedBox(width: 8),
                        const Expanded(
                          child: Text(
                            'Two-Factor Authentication (Optional)',
                            style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                          ),
                        ),
                        Chip(
                          label: Text(
                            _twoFactorEnabled
                                ? (_twoFactorMethod == 'email' ? 'ON · Email' : 'ON · App')
                                : 'OFF',
                            style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 11),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'Choose Email Verification Code or Authenticator App. Applies only to Email & Password logins (website and app). Google Sign-In skips 2FA automatically.',
                      style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
                    ),
                    const SizedBox(height: 12),
                    if (!_twoFactorEnabled && _twoFactorSetup == null)
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          OutlinedButton.icon(
                            onPressed: _loadingTwoFactor ? null : () => _startTwoFactorSetup('totp'),
                            icon: const Icon(Icons.qr_code_2),
                            label: Text(_loadingTwoFactor ? 'Loading...' : 'Use Authenticator App'),
                          ),
                          OutlinedButton.icon(
                            onPressed: _loadingTwoFactor ? null : () => _startTwoFactorSetup('email'),
                            icon: const Icon(Icons.mark_email_read_outlined),
                            label: Text(_loadingTwoFactor ? 'Sending...' : 'Use Email Code'),
                          ),
                        ],
                      ),
                    if (_twoFactorSetup != null) ...[
                      if (_twoFactorSetup!.method == 'email') ...[
                        Text(
                          'Enter the 6-digit verification code sent to ${_twoFactorSetup!.emailMasked ?? _wpEmail ?? 'your email'}:',
                          style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                        ),
                        const SizedBox(height: 8),
                        Align(
                          alignment: Alignment.centerLeft,
                          child: OutlinedButton.icon(
                            onPressed: _resendingTwoFactor ? null : _resendSetupEmailCode,
                            icon: const Icon(Icons.refresh, size: 16),
                            label: Text(_resendingTwoFactor ? 'Sending...' : 'Resend Email Code'),
                          ),
                        ),
                      ] else ...[
                        const Text(
                          '1. Add this key in Google Authenticator / Authy, then enter the 6-digit code:',
                          style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                        ),
                        const SizedBox(height: 8),
                        SelectableText(
                          _twoFactorSetup!.secret,
                          style: const TextStyle(fontFamily: 'monospace', fontWeight: FontWeight.bold, fontSize: 14),
                        ),
                        const SizedBox(height: 8),
                        Wrap(
                          spacing: 8,
                          children: [
                            OutlinedButton.icon(
                              onPressed: () {
                                Clipboard.setData(ClipboardData(text: _twoFactorSetup!.secret));
                                ScaffoldMessenger.of(context).showSnackBar(
                                  const SnackBar(content: Text('Setup key copied.')),
                                );
                              },
                              icon: const Icon(Icons.copy, size: 16),
                              label: const Text('Copy Key'),
                            ),
                            OutlinedButton.icon(
                              onPressed: () => launchUrl(
                                Uri.parse(_twoFactorSetup!.otpauthUrl),
                                mode: LaunchMode.externalApplication,
                              ),
                              icon: const Icon(Icons.open_in_new, size: 16),
                              label: const Text('Open Authenticator'),
                            ),
                          ],
                        ),
                      ],
                      const SizedBox(height: 10),
                      TextField(
                        controller: _twoFactorSetupCodeController,
                        keyboardType: TextInputType.number,
                        maxLength: 6,
                        decoration: InputDecoration(
                          labelText: _twoFactorSetup!.method == 'email'
                              ? '6-digit email verification code'
                              : '6-digit authenticator code',
                          border: const OutlineInputBorder(),
                        ),
                      ),
                      Row(
                        children: [
                          TextButton(
                            onPressed: () => setState(() => _twoFactorSetup = null),
                            child: const Text('Cancel'),
                          ),
                          const Spacer(),
                          FilledButton(
                            onPressed: _loadingTwoFactor ? null : _confirmEnableTwoFactor,
                            style: FilledButton.styleFrom(
                              backgroundColor: brandGold,
                              foregroundColor: const Color(0xFF0F172A),
                            ),
                            child: const Text('Verify & Turn On'),
                          ),
                        ],
                      ),
                    ],
                    if (_twoFactorEnabled && _twoFactorSetup == null && !_showDisableTwoFactor) ...[
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          OutlinedButton.icon(
                            onPressed: _loadingTwoFactor
                                ? null
                                : () => _startTwoFactorSetup(_twoFactorMethod == 'email' ? 'totp' : 'email'),
                            icon: Icon(
                              _twoFactorMethod == 'email' ? Icons.qr_code_2 : Icons.mark_email_read_outlined,
                            ),
                            label: Text(
                              _twoFactorMethod == 'email'
                                  ? 'Switch to Authenticator App'
                                  : 'Switch to Email Code',
                            ),
                          ),
                          OutlinedButton.icon(
                            onPressed: () => setState(() => _showDisableTwoFactor = true),
                            icon: const Icon(Icons.lock_open),
                            label: const Text('Turn Off 2FA'),
                          ),
                        ],
                      ),
                    ],
                    if (_twoFactorEnabled && _showDisableTwoFactor) ...[
                      if (_twoFactorMethod == 'email') ...[
                        Align(
                          alignment: Alignment.centerLeft,
                          child: OutlinedButton.icon(
                            onPressed: _resendingTwoFactor ? null : _sendDisableEmailCode,
                            icon: const Icon(Icons.email_outlined, size: 16),
                            label: Text(_resendingTwoFactor
                                ? 'Sending Code...'
                                : 'Send Code to ${_twoFactorEmailMasked ?? 'Email'}'),
                          ),
                        ),
                        const SizedBox(height: 8),
                      ],
                      TextField(
                        controller: _twoFactorDisableController,
                        obscureText: true,
                        decoration: InputDecoration(
                          labelText: _twoFactorMethod == 'email'
                              ? 'Enter 6-digit email code or current password'
                              : 'Enter 6-digit code or current password',
                          border: const OutlineInputBorder(),
                        ),
                      ),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          TextButton(
                            onPressed: () => setState(() => _showDisableTwoFactor = false),
                            child: const Text('Cancel'),
                          ),
                          const Spacer(),
                          FilledButton(
                            onPressed: _loadingTwoFactor ? null : _confirmDisableTwoFactor,
                            child: const Text('Confirm Turn Off'),
                          ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        const Icon(Icons.devices, color: brandGold),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Logged-In Devices (${_devices.isEmpty ? 1 : _devices.length})',
                                style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                              ),
                              Text(
                                'Signed in on ${_devices.isEmpty ? 1 : _devices.length} ${(_devices.isEmpty ? 1 : _devices.length) == 1 ? 'device' : 'devices'} across website & app',
                                style: TextStyle(fontSize: 11.5, color: Colors.grey.shade600),
                              ),
                            ],
                          ),
                        ),
                        IconButton(
                          tooltip: 'Refresh Devices',
                          onPressed: _loadingDevices ? null : _loadDevices,
                          icon: const Icon(Icons.refresh, size: 20),
                        ),
                      ],
                    ),
                    Wrap(
                      alignment: WrapAlignment.end,
                      spacing: 8,
                      children: [
                        if (_devices.length > 1)
                          TextButton(
                            onPressed: (_revokingOthers || _revokingAll) ? null : _revokeOtherDevices,
                            child: Text(_revokingOthers ? 'Signing out...' : 'Sign Out Others'),
                          ),
                        TextButton(
                          onPressed: _revokingAll ? null : _signOutAllDevices,
                          style: TextButton.styleFrom(foregroundColor: Colors.red.shade700),
                          child: Text(_revokingAll ? 'Signing out all...' : 'Sign Out All Devices'),
                        ),
                      ],
                    ),
                    if (_loadingDevices && _devices.isEmpty)
                      const Padding(
                        padding: EdgeInsets.all(12),
                        child: Center(child: CircularProgressIndicator()),
                      )
                    else if (_devices.isEmpty)
                      const Padding(
                        padding: EdgeInsets.symmetric(vertical: 8),
                        child: Text('Active session verified on this device.'),
                      )
                    else
                      ..._devices.map(
                        (d) => ListTile(
                          contentPadding: EdgeInsets.zero,
                          leading: Icon(
                            (d.source == 'web' || d.platform == 'web')
                                ? Icons.language
                                : Icons.smartphone,
                          ),
                          title: Row(
                            children: [
                              Expanded(
                                child: Text(
                                  d.deviceName,
                                  style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5),
                                ),
                              ),
                              Container(
                                margin: const EdgeInsets.only(right: 6),
                                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                                decoration: BoxDecoration(
                                  color: (d.source == 'web' ? Colors.blue : Colors.teal)
                                      .withValues(alpha: 0.14),
                                  borderRadius: BorderRadius.circular(10),
                                ),
                                child: Text(
                                  d.source == 'web' ? 'Website' : 'App',
                                  style: TextStyle(
                                    fontSize: 10,
                                    fontWeight: FontWeight.bold,
                                    color: d.source == 'web' ? Colors.blue.shade800 : Colors.teal.shade800,
                                  ),
                                ),
                              ),
                              if (d.isCurrent)
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                                  decoration: BoxDecoration(
                                    color: brandGold.withValues(alpha: 0.2),
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                  child: const Text(
                                    'This device',
                                    style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.bold),
                                  ),
                                ),
                            ],
                          ),
                          subtitle: Text(
                            '${d.authMethod == 'google' ? 'Google Sign-In' : 'Email & Password'} · IP ${d.ipMasked}\nLast active: ${d.lastActiveAt.split("T").first}',
                            style: const TextStyle(fontSize: 11.5),
                          ),
                          trailing: TextButton(
                            onPressed: _revokingSid == d.sid ? null : () => _revokeDevice(d),
                            child: Text(_revokingSid == d.sid ? '...' : 'Sign Out'),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        const Icon(Icons.history, color: brandGold),
                        const SizedBox(width: 8),
                        const Expanded(
                          child: Text(
                            'Recent Login History',
                            style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                          ),
                        ),
                        IconButton(
                          tooltip: 'Refresh History',
                          onPressed: _loadingHistory ? null : _loadLoginHistory,
                          icon: const Icon(Icons.refresh, size: 20),
                        ),
                      ],
                    ),
                    if (_loadingHistory && _loginHistory.isEmpty)
                      const Padding(
                        padding: EdgeInsets.all(12),
                        child: Center(child: CircularProgressIndicator()),
                      )
                    else if (_loginHistory.isEmpty)
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 8),
                        child: Text(
                          'No recent sign-in activity recorded yet.',
                          style: TextStyle(fontSize: 12.5, color: Colors.grey.shade600),
                        ),
                      )
                    else
                      ..._loginHistory.take(15).map(
                        (entry) => ListTile(
                          contentPadding: EdgeInsets.zero,
                          dense: true,
                          leading: Icon(
                            entry.source == 'web' ? Icons.language : Icons.smartphone,
                            size: 20,
                          ),
                          title: Row(
                            children: [
                              Expanded(
                                child: Text(
                                  entry.device,
                                  style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
                                ),
                              ),
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                decoration: BoxDecoration(
                                  color: (entry.source == 'web' ? Colors.blue : Colors.teal)
                                      .withValues(alpha: 0.14),
                                  borderRadius: BorderRadius.circular(8),
                                ),
                                child: Text(
                                  entry.source == 'web' ? 'Website' : 'App',
                                  style: TextStyle(
                                    fontSize: 10,
                                    fontWeight: FontWeight.bold,
                                    color: entry.source == 'web'
                                        ? Colors.blue.shade800
                                        : Colors.teal.shade800,
                                  ),
                                ),
                              ),
                              if (entry.newDevice) ...[
                                const SizedBox(width: 6),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                  decoration: BoxDecoration(
                                    color: Colors.amber.withValues(alpha: 0.25),
                                    borderRadius: BorderRadius.circular(8),
                                  ),
                                  child: const Text(
                                    'New device',
                                    style: TextStyle(fontSize: 10, fontWeight: FontWeight.bold),
                                  ),
                                ),
                              ],
                            ],
                          ),
                          subtitle: Text(
                            '${entry.timeLabel} · ${entry.authMethod == 'google' ? 'Google Sign-In' : 'Email & Password'} · IP ${entry.ipMasked}',
                            style: const TextStyle(fontSize: 11),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: _loading ? null : _signOutThisDevice,
                    icon: const Icon(Icons.logout),
                    label: const Text('Sign Out Device'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: _loading ? null : _signOutAllDevices,
                    style: OutlinedButton.styleFrom(
                      foregroundColor: Colors.red.shade700,
                      side: BorderSide(color: Colors.red.shade300),
                    ),
                    icon: const Icon(Icons.devices_other),
                    label: Text(_revokingAll ? 'Signing Out...' : 'Sign Out All Devices'),
                  ),
                ),
              ],
            ),
          ] else if (_twoFactorChallenge != null) ...[
            Card(
              color: Colors.amber.shade50,
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Text(
                  _twoFactorChallenge!.method == 'email'
                      ? 'Two-Factor Verification required for ${_twoFactorChallenge!.emailMasked ?? _twoFactorChallenge!.email}. Enter the 6-digit code sent to your email.'
                      : 'Two-Factor Verification required for ${_twoFactorChallenge!.email}. Enter the 6-digit code from your authenticator app.',
                  style: const TextStyle(fontSize: 13, color: Color(0xFF78350F)),
                ),
              ),
            ),
            const SizedBox(height: 12),
            if (_error != null)
              Card(
                color: Colors.red.shade50,
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Text(_error!, style: TextStyle(color: Colors.red.shade900)),
                ),
              ),
            if (_info != null)
              Card(
                color: Colors.green.shade50,
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Text(_info!, style: TextStyle(color: Colors.green.shade900)),
                ),
              ),
            const SizedBox(height: 8),
            TextField(
              controller: _twoFactorCodeController,
              keyboardType: TextInputType.number,
              maxLength: 6,
              decoration: InputDecoration(
                labelText: _twoFactorChallenge!.method == 'email'
                    ? '6-digit Email Verification Code'
                    : '6-digit Verification Code',
                prefixIcon: const Icon(Icons.pin_outlined),
                border: const OutlineInputBorder(),
              ),
            ),
            if (_twoFactorChallenge!.method == 'email') ...[
              Align(
                alignment: Alignment.centerRight,
                child: TextButton.icon(
                  onPressed: (_loading || _resendingTwoFactor) ? null : _resendLoginTwoFactorCode,
                  icon: const Icon(Icons.refresh, size: 16),
                  label: Text(_resendingTwoFactor ? 'Sending...' : 'Resend Email Code'),
                ),
              ),
            ],
            const SizedBox(height: 12),
            FilledButton(
              onPressed: _loading ? null : _verifyTwoFactorChallenge,
              style: FilledButton.styleFrom(
                backgroundColor: brandGold,
                foregroundColor: const Color(0xFF0F172A),
                minimumSize: const Size.fromHeight(48),
              ),
              child: _loading
                  ? const SizedBox(
                      height: 20,
                      width: 20,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Text('Verify & Login', style: TextStyle(fontWeight: FontWeight.bold)),
            ),
            TextButton(
              onPressed: _loading
                  ? null
                  : () => setState(() {
                        _twoFactorChallenge = null;
                        _twoFactorCodeController.clear();
                        _error = null;
                        _info = null;
                      }),
              child: const Text('Back to Login'),
            ),
          ] else ...[
            SegmentedButton<_AuthMode>(
              segments: const [
                ButtonSegment(value: _AuthMode.login, label: Text('Login'), icon: Icon(Icons.login)),
                ButtonSegment(value: _AuthMode.register, label: Text('Register'), icon: Icon(Icons.person_add)),
              ],
              selected: {_mode == _AuthMode.forgot ? _AuthMode.login : _mode},
              onSelectionChanged: (v) => setState(() {
                _mode = v.first;
                _error = null;
                _info = null;
              }),
            ),
            const SizedBox(height: 12),
            if (_mode == _AuthMode.register)
              Card(
                color: Colors.amber.shade50,
                child: const Padding(
                  padding: EdgeInsets.all(12),
                  child: Text(
                    'New accounts start with the Subscriber role. Apply via Writer Apply in CMS Studio to request Content Writer access.',
                    style: TextStyle(fontSize: 12.5, color: Color(0xFF78350F)),
                  ),
                ),
              ),
            if (_mode == _AuthMode.forgot)
              Card(
                color: Colors.amber.shade50,
                child: const Padding(
                  padding: EdgeInsets.all(12),
                  child: Text(
                    'Enter your registered email address below to receive a password reset link.',
                    style: TextStyle(fontSize: 12.5, color: Color(0xFF78350F)),
                  ),
                ),
              ),
            if (_error != null)
              Card(
                color: Colors.red.shade50,
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(_error!, style: TextStyle(color: Colors.red.shade900)),
                      if (_mode == _AuthMode.login) ...[
                        const SizedBox(height: 6),
                        Text(
                          'Tip: If you originally signed up with Google, tap Continue with Google or use Forgot password? to set a password.',
                          style: TextStyle(fontSize: 11.5, color: Colors.red.shade800),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            if (_info != null)
              Card(
                color: Colors.green.shade50,
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Text(_info!, style: TextStyle(color: Colors.green.shade900)),
                ),
              ),
            const SizedBox(height: 8),
            Form(
              key: _formKey,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (_mode == _AuthMode.register) ...[
                    TextFormField(
                      controller: _usernameController,
                      textInputAction: TextInputAction.next,
                      decoration: const InputDecoration(
                        labelText: 'Username',
                        prefixIcon: Icon(Icons.person_outline),
                        border: OutlineInputBorder(),
                      ),
                      validator: (v) {
                        final clean = (v ?? '').trim();
                        if (clean.length < 2 || clean.length > 40) {
                          return 'Username must be between 2 and 40 characters.';
                        }
                        return null;
                      },
                    ),
                    const SizedBox(height: 12),
                  ],
                  TextFormField(
                    controller: _emailController,
                    keyboardType: TextInputType.emailAddress,
                    textInputAction:
                        _mode == _AuthMode.forgot ? TextInputAction.done : TextInputAction.next,
                    decoration: const InputDecoration(
                      labelText: 'Email Address',
                      prefixIcon: Icon(Icons.email_outlined),
                      border: OutlineInputBorder(),
                    ),
                    validator: (v) {
                      final clean = (v ?? '').trim();
                      if (clean.isEmpty || !clean.contains('@') || !clean.contains('.')) {
                        return 'Please enter a valid email address.';
                      }
                      return null;
                    },
                  ),
                  if (_mode != _AuthMode.forgot) ...[
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _passwordController,
                      obscureText: _obscurePassword,
                      textInputAction: TextInputAction.done,
                      decoration: InputDecoration(
                        labelText: 'Password',
                        prefixIcon: const Icon(Icons.lock_outline),
                        border: const OutlineInputBorder(),
                        suffixIcon: IconButton(
                          icon: Icon(_obscurePassword ? Icons.visibility : Icons.visibility_off),
                          onPressed: () => setState(() => _obscurePassword = !_obscurePassword),
                        ),
                      ),
                      validator: (v) {
                        if (_mode == _AuthMode.register) {
                          if ((v ?? '').length < 6) {
                            return 'Password must be at least 6 characters.';
                          }
                        } else if ((v ?? '').isEmpty) {
                          return 'Please enter your password.';
                        }
                        return null;
                      },
                    ),
                  ],
                  if (_mode == _AuthMode.login)
                    Align(
                      alignment: Alignment.centerRight,
                      child: TextButton(
                        onPressed: _loading
                            ? null
                            : () => setState(() {
                                  _mode = _AuthMode.forgot;
                                  _error = null;
                                  _info = null;
                                }),
                        child: const Text('Forgot password?'),
                      ),
                    )
                  else
                    const SizedBox(height: 12),
                  FilledButton(
                    onPressed: _loading ? null : _submit,
                    style: FilledButton.styleFrom(
                      backgroundColor: brandGold,
                      foregroundColor: const Color(0xFF0F172A),
                      minimumSize: const Size.fromHeight(48),
                    ),
                    child: _loading
                        ? const SizedBox(
                            height: 20,
                            width: 20,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : Text(
                            _mode == _AuthMode.register
                                ? 'Create Account'
                                : _mode == _AuthMode.forgot
                                    ? 'Send Reset Link'
                                    : 'Login',
                            style: const TextStyle(fontWeight: FontWeight.bold),
                          ),
                  ),
                  if (_mode == _AuthMode.forgot) ...[
                    const SizedBox(height: 8),
                    TextButton(
                      onPressed: _loading
                          ? null
                          : () => setState(() {
                                _mode = _AuthMode.login;
                                _error = null;
                                _info = null;
                              }),
                      child: const Text('Back to Login'),
                    ),
                  ],
                  const SizedBox(height: 16),
                  Row(
                    children: [
                      const Expanded(child: Divider()),
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 10),
                        child: Text(
                          'OR',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: Colors.grey.shade600,
                          ),
                        ),
                      ),
                      const Expanded(child: Divider()),
                    ],
                  ),
                  const SizedBox(height: 16),
                  OutlinedButton.icon(
                    onPressed: _loading ? null : _signInWithGoogle,
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size.fromHeight(48),
                    ),
                    icon: const Icon(Icons.login, color: brandGold),
                    label: const Text(
                      'Continue with Google',
                      style: TextStyle(fontWeight: FontWeight.bold),
                    ),
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    'Google sign-in signs into your matching account or creates a new Subscriber account automatically without 2FA prompts.',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 12, color: Colors.grey),
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}
