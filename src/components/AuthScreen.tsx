import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Laptop,
  Lock,
  LogIn,
  LogOut,
  Mail,
  PenSquare,
  RefreshCw,
  Save,
  Shield,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  User,
  UserPlus,
} from 'lucide-react';
import { authorizedServerFetch } from '../lib/firebase';
import type {
  DeviceSessionInfo,
  LoginHistoryEntry,
  TwoFactorChallenge,
  TwoFactorSetupData,
  TwoFactorStatus,
  UserProfileData,
} from '../types/blog';

interface AuthScreenProps {
  userProfile: UserProfileData | null;
  authLoading: boolean;
  authError: string | null;
  twoFactorChallenge?: TwoFactorChallenge | null;
  onClearError?: () => void;
  onBack: () => void;
  onSignIn: () => void;
  onEmailLogin: (email: string, password: string) => Promise<void>;
  onVerifyTwoFactorLogin?: (code: string) => Promise<void>;
  onResendTwoFactorCode?: () => Promise<string | void>;
  onCancelTwoFactor?: () => void;
  onEmailRegister: (email: string, username: string, password: string) => Promise<void>;
  onPasswordReset: (email: string) => Promise<string | void>;
  onUpdateProfile: (updates: {
    displayName: string;
    firstName: string;
    lastName: string;
    bio: string;
  }) => Promise<void>;
  onUploadAvatar: (file: File) => Promise<void>;
  onProfilePatch?: (partial: Partial<UserProfileData>) => void;
  onOpenCms?: () => void;
  onSignOut: () => void;
  onSignOutAllDevices?: () => Promise<void> | void;
  onContinueAsGuest: () => void;
}

const ALLOWED_AVATAR_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function formatRelativeUnix(tsSeconds: number): string {
  if (!tsSeconds || tsSeconds <= 0) return 'Recently active';
  const diffSec = Math.max(0, Math.floor(Date.now() / 1000) - tsSeconds);
  if (diffSec < 60) return 'Active just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(tsSeconds * 1000).toLocaleDateString();
}

export function AuthScreen({
  userProfile,
  authLoading,
  authError,
  twoFactorChallenge = null,
  onClearError,
  onBack,
  onSignIn,
  onEmailLogin,
  onVerifyTwoFactorLogin,
  onResendTwoFactorCode,
  onCancelTwoFactor,
  onEmailRegister,
  onPasswordReset,
  onUpdateProfile,
  onUploadAvatar,
  onProfilePatch,
  onOpenCms,
  onSignOut,
  onSignOutAllDevices,
  onContinueAsGuest,
}: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [totpLoginCode, setTotpLoginCode] = useState('');
  const [localMessage, setLocalMessage] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  // Manage Account profile editor state
  const [displayNameInput, setDisplayNameInput] = useState(userProfile?.displayName || '');
  const [firstNameInput, setFirstNameInput] = useState(userProfile?.firstName || '');
  const [lastNameInput, setLastNameInput] = useState(userProfile?.lastName || '');
  const [bioInput, setBioInput] = useState(userProfile?.bio || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarImgFailed, setAvatarImgFailed] = useState(false);
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);

  // Logged-in devices & login history state
  const [devices, setDevices] = useState<DeviceSessionInfo[]>([]);
  const [loginHistory, setLoginHistory] = useState<LoginHistoryEntry[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [revokingSid, setRevokingSid] = useState<string | null>(null);

  // Change / Set Password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [revokeOtherDevices, setRevokeOtherDevices] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  // Optional 2FA state (Authenticator App 'totp' or Email Code 'email')
  const [twoFactorStatus, setTwoFactorStatus] = useState<TwoFactorStatus>({
    enabled: Boolean(userProfile?.twoFactorEnabled),
    hasPendingSetup: false,
    method: userProfile?.twoFactorMethod || 'totp',
    availableMethods: ['totp', 'email'],
    hasLocalPassword: userProfile?.hasLocalPassword ?? true,
    googleSkipsTwoFactor: true,
  });
  const [twoFactorSetup, setTwoFactorSetup] = useState<TwoFactorSetupData | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [twoFactorDisablePassword, setTwoFactorDisablePassword] = useState('');
  const [twoFactorDisableMode, setTwoFactorDisableMode] = useState(false);
  const [twoFactorBusy, setTwoFactorBusy] = useState(false);
  const [resendingLoginCode, setResendingLoginCode] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);

  useEffect(() => {
    setDisplayNameInput(userProfile?.displayName || '');
    setFirstNameInput(userProfile?.firstName || '');
    setLastNameInput(userProfile?.lastName || '');
    setBioInput(userProfile?.bio || '');
    setAvatarImgFailed(false);
  }, [
    userProfile?.uid,
    userProfile?.displayName,
    userProfile?.firstName,
    userProfile?.lastName,
    userProfile?.bio,
    userProfile?.photoURL,
  ]);

  useEffect(() => {
    if (twoFactorChallenge) {
      setTotpLoginCode('');
      setLocalError(null);
      setLocalMessage(null);
    }
  }, [twoFactorChallenge]);

  const loadAccountSecurity = useCallback(async () => {
    if (!userProfile || !navigator.onLine) return;
    setLoadingDevices(true);
    try {
      const [sessRes, tfaRes, histRes, profRes] = await Promise.all([
        authorizedServerFetch('/api/auth/sessions').catch(() => null),
        authorizedServerFetch('/api/auth/2fa/status').catch(() => null),
        authorizedServerFetch('/api/auth/login-history').catch(() => null),
        authorizedServerFetch('/api/profile').catch(() => null),
      ]);
      if (profRes?.ok) {
        const profJson = (await profRes.json().catch(() => null)) as {
          userProfile?: Partial<UserProfileData>;
        } | null;
        if (profJson?.userProfile) {
          onProfilePatch?.(profJson.userProfile);
        }
      }
      if (sessRes?.ok) {
        const sessJson = (await sessRes.json().catch(() => null)) as {
          totalDevices?: number;
          devices?: DeviceSessionInfo[];
        } | null;
        if (sessJson && Array.isArray(sessJson.devices)) {
          setDevices(sessJson.devices);
          onProfilePatch?.({ activeDevicesCount: sessJson.totalDevices ?? sessJson.devices.length });
        }
      }
      if (tfaRes?.ok) {
        const tfaJson = (await tfaRes.json().catch(() => null)) as TwoFactorStatus | null;
        if (tfaJson) {
          setTwoFactorStatus(tfaJson);
          onProfilePatch?.({
            twoFactorEnabled: tfaJson.enabled,
            twoFactorMethod: tfaJson.method,
            hasLocalPassword: tfaJson.hasLocalPassword,
          });
        }
      }
      if (histRes?.ok) {
        const histJson = (await histRes.json().catch(() => null)) as {
          history?: LoginHistoryEntry[];
        } | null;
        if (histJson && Array.isArray(histJson.history)) {
          setLoginHistory(histJson.history);
        }
      }
    } finally {
      setLoadingDevices(false);
    }
  }, [userProfile?.uid, onProfilePatch]);

  useEffect(() => {
    if (userProfile) {
      loadAccountSecurity();
    } else {
      setDevices([]);
      setLoginHistory([]);
      setTwoFactorSetup(null);
      setTwoFactorDisableMode(false);
    }
  }, [userProfile?.uid, loadAccountSecurity]);

  const displayedError = localError || authError;

  function switchMode(nextMode: 'login' | 'register' | 'forgot') {
    setMode(nextMode);
    setLocalError(null);
    setLocalMessage(null);
    onClearError?.();
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    setLocalMessage(null);

    const cleanEmail = email.trim().toLowerCase();
    if (mode === 'forgot') {
      await handleForgotPassword();
      return;
    }

    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      setLocalError('Please enter a valid email address.');
      return;
    }

    if (mode === 'register') {
      const cleanUser = username.trim().replace(/\s+/g, ' ');
      if (cleanUser.length < 2 || cleanUser.length > 40) {
        setLocalError('Full name must be between 2 and 40 characters.');
        return;
      }
      if (password.length < 6) {
        setLocalError('Password must be at least 6 characters.');
        return;
      }
      try {
        await onEmailRegister(cleanEmail, cleanUser, password);
      } catch (err) {
        setLocalError(err instanceof Error ? err.message : 'Unable to register account.');
      }
      return;
    }

    if (!password) {
      setLocalError('Please enter your password.');
      return;
    }

    try {
      await onEmailLogin(cleanEmail, password);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to log in.');
    }
  }

  async function handleTwoFactorLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    setLocalMessage(null);
    const cleanCode = totpLoginCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleanCode)) {
      setLocalError(
        twoFactorChallenge?.method === 'email'
          ? 'Enter the 6-digit verification code sent to your email.'
          : 'Enter the 6-digit verification code from your authenticator app.'
      );
      return;
    }
    try {
      await onVerifyTwoFactorLogin?.(cleanCode);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Invalid verification code.');
    }
  }

  async function handleResendChallengeCode() {
    if (!onResendTwoFactorCode) return;
    setLocalError(null);
    setLocalMessage(null);
    setResendingLoginCode(true);
    try {
      const msg = await onResendTwoFactorCode();
      setLocalMessage(typeof msg === 'string' && msg ? msg : 'A new 6-digit code was sent to your email.');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to resend email verification code.');
    } finally {
      setResendingLoginCode(false);
    }
  }

  async function handleForgotPassword() {
    setLocalError(null);
    setLocalMessage(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      setLocalError('Please enter a valid email address.');
      return;
    }
    try {
      const msg = await onPasswordReset(cleanEmail);
      setLocalMessage(
        typeof msg === 'string' && msg.trim()
          ? msg
          : 'Password reset link requested. Check your inbox and spam folder.'
      );
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to send reset email.');
    }
  }

  async function handleProfileSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    setLocalMessage(null);

    const cleanDisplayName = displayNameInput.trim().replace(/\s+/g, ' ');
    if (cleanDisplayName.length < 2 || cleanDisplayName.length > 80) {
      setLocalError('Display name must be between 2 and 80 characters.');
      return;
    }

    setSavingProfile(true);
    try {
      await onUpdateProfile({
        displayName: cleanDisplayName,
        firstName: firstNameInput.trim().slice(0, 60),
        lastName: lastNameInput.trim().slice(0, 60),
        bio: bioInput.trim().slice(0, 600),
      });
      setLocalMessage('Profile updated successfully.');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to save profile changes.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleAvatarFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setLocalError(null);
    setLocalMessage(null);

    if (!ALLOWED_AVATAR_MIME.has(file.type.toLowerCase())) {
      setLocalError('Please select a JPEG, PNG, WebP, or GIF image.');
      return;
    }
    if (file.size <= 0 || file.size > MAX_AVATAR_BYTES) {
      setLocalError('Profile photo must be 5 MB or smaller.');
      return;
    }

    setUploadingAvatar(true);
    try {
      await onUploadAvatar(file);
      setAvatarImgFailed(false);
      setLocalMessage('Profile photo uploaded and updated.');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to upload profile photo.');
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleChangePasswordSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    setLocalMessage(null);

    if (twoFactorStatus.hasLocalPassword && !currentPassword) {
      setLocalError('Enter your current password.');
      return;
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      setLocalError('New password must be between 6 and 128 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setLocalError('New password and confirmation do not match.');
      return;
    }

    setSavingPassword(true);
    try {
      const res = await authorizedServerFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword,
          newPassword,
          revokeOtherDevices,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
        activeDevicesCount?: number;
      };
      if (!res.ok) {
        throw new Error(data.error || `Unable to update password (HTTP ${res.status}).`);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setTwoFactorStatus((prev) => ({ ...prev, hasLocalPassword: true }));
      onProfilePatch?.({
        hasLocalPassword: true,
        activeDevicesCount: data.activeDevicesCount,
      });
      setLocalMessage(data.message || 'Password updated successfully.');
      if (revokeOtherDevices) {
        await loadAccountSecurity();
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleStartTwoFactorSetup(method: 'totp' | 'email' = 'totp') {
    setLocalError(null);
    setLocalMessage(null);
    setTwoFactorBusy(true);
    try {
      const res = await authorizedServerFetch('/api/auth/2fa/setup', {
        method: 'POST',
        body: JSON.stringify({ method }),
      });
      const data = (await res.json().catch(() => ({}))) as TwoFactorSetupData & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Unable to start two-factor setup.');
      }
      if (method === 'totp' && !data.secret) {
        throw new Error(data.error || 'Unable to initialize authenticator setup key.');
      }
      setTwoFactorSetup({ ...data, method });
      setTwoFactorCode('');
      setTwoFactorDisableMode(false);
      if (method === 'email' && data.message) {
        setLocalMessage(data.message);
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to start two-factor setup.');
    } finally {
      setTwoFactorBusy(false);
    }
  }

  async function handleEnableTwoFactor(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    setLocalMessage(null);
    const cleanCode = twoFactorCode.replace(/\s+/g, '');
    const method: 'totp' | 'email' = twoFactorSetup?.method === 'email' ? 'email' : 'totp';
    if (!/^\d{6}$/.test(cleanCode)) {
      setLocalError(
        method === 'email'
          ? 'Enter the 6-digit verification code sent to your email.'
          : 'Enter the 6-digit verification code from your authenticator app.'
      );
      return;
    }
    setTwoFactorBusy(true);
    try {
      const res = await authorizedServerFetch('/api/auth/2fa/enable', {
        method: 'POST',
        body: JSON.stringify({ code: cleanCode, method }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
        method?: 'totp' | 'email';
      };
      if (!res.ok) {
        throw new Error(data.error || 'Invalid verification code.');
      }
      const activeMethod: 'totp' | 'email' = data.method === 'email' ? 'email' : method;
      setTwoFactorStatus((prev) => ({
        ...prev,
        enabled: true,
        hasPendingSetup: false,
        method: activeMethod,
      }));
      setTwoFactorSetup(null);
      setTwoFactorCode('');
      onProfilePatch?.({ twoFactorEnabled: true, twoFactorMethod: activeMethod });
      setLocalMessage(
        data.message || 'Two-factor authentication enabled for email and password sign-ins.'
      );
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to enable two-factor authentication.');
    } finally {
      setTwoFactorBusy(false);
    }
  }

  async function handleSendDisableEmailCode() {
    setLocalError(null);
    setLocalMessage(null);
    setTwoFactorBusy(true);
    try {
      const res = await authorizedServerFetch('/api/auth/2fa/send-code', {
        method: 'POST',
        body: JSON.stringify({ purpose: 'disable' }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Unable to send email verification code.');
      }
      setLocalMessage(data.message || 'Verification code sent to your email.');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to send email verification code.');
    } finally {
      setTwoFactorBusy(false);
    }
  }

  async function handleDisableTwoFactor(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    setLocalMessage(null);
    const cleanCode = twoFactorCode.replace(/\s+/g, '');
    if (!twoFactorDisablePassword && !/^\d{6}$/.test(cleanCode)) {
      setLocalError('Enter your password or a 6-digit verification code to turn off 2FA.');
      return;
    }
    setTwoFactorBusy(true);
    try {
      const res = await authorizedServerFetch('/api/auth/2fa/disable', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: twoFactorDisablePassword,
          code: cleanCode,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Unable to turn off two-factor authentication.');
      }
      setTwoFactorStatus((prev) => ({ ...prev, enabled: false, method: 'totp' }));
      setTwoFactorDisableMode(false);
      setTwoFactorDisablePassword('');
      setTwoFactorCode('');
      onProfilePatch?.({ twoFactorEnabled: false, twoFactorMethod: 'totp' });
      setLocalMessage(data.message || 'Two-factor authentication is now off.');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to turn off two-factor authentication.');
    } finally {
      setTwoFactorBusy(false);
    }
  }

  async function handleRevokeDevice(sid?: string, allOthers = false, revokeAll = false) {
    setLocalError(null);
    setLocalMessage(null);
    setRevokingSid(revokeAll ? 'revoke_all' : allOthers ? 'all' : sid || '');
    try {
      if (revokeAll && onSignOutAllDevices) {
        await onSignOutAllDevices();
        setDevices([]);
        return;
      }
      const res = await authorizedServerFetch('/api/auth/sessions/revoke', {
        method: 'POST',
        body: JSON.stringify(revokeAll ? { all: true } : { sid, allOthers }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        totalDevices?: number;
        devices?: DeviceSessionInfo[];
      };
      if (!res.ok) {
        throw new Error(data.error || 'Unable to sign out device.');
      }
      if (revokeAll) {
        setDevices([]);
        onProfilePatch?.({ activeDevicesCount: 0 });
        onSignOut();
        return;
      }
      if (Array.isArray(data.devices)) {
        setDevices(data.devices);
        onProfilePatch?.({ activeDevicesCount: data.totalDevices ?? data.devices.length });
      } else {
        await loadAccountSecurity();
      }
      setLocalMessage(allOthers ? 'Signed out all other devices.' : 'Device signed out.');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to sign out device.');
    } finally {
      setRevokingSid(null);
    }
  }

  const avatarInitials = (userProfile?.displayName || userProfile?.email || 'U')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <section className="space-y-6 max-w-xl mx-auto">
      <button
        type="button"
        onClick={onBack}
        className="min-h-[40px] -ml-2 px-2 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-orange-700"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back</span>
      </button>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-4">
          <img
            src="/assets/aistudio/Shiva_Blog_Official_Logo_896483b4.png"
            alt="Shiva Blog logo"
            referrerPolicy="no-referrer"
            className="w-14 h-14 rounded-full object-contain bg-white shrink-0"
          />
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              {userProfile ? 'Manage Account' : twoFactorChallenge ? 'Two-Factor Verification' : 'Login & Register'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              {userProfile
                ? 'Manage your profile, password, two-factor authentication, and signed-in devices.'
                : twoFactorChallenge
                  ? twoFactorChallenge.method === 'email'
                    ? 'Enter the 6-digit verification code sent to your email to finish signing in.'
                    : 'Enter the 6-digit code from your authenticator app to finish signing in.'
                  : 'Sign in with email & password, create a new account, or continue with Google.'}
            </p>
          </div>
        </div>

        {displayedError && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-3.5 text-xs font-medium text-red-700 dark:text-red-300 space-y-1.5"
          >
            <p>{displayedError}</p>
            {!userProfile && !twoFactorChallenge && mode === 'login' && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] text-red-700/90 dark:text-red-300/90">
                <span>Forgot your password or created your account via Google?</span>
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="underline font-bold"
                >
                  Forgot password?
                </button>
                <span>·</span>
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={authLoading}
                  className="underline font-bold"
                >
                  Continue with Google
                </button>
              </div>
            )}
          </div>
        )}

        {localMessage && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 p-3.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            {localMessage}
          </div>
        )}

        {userProfile ? (
          <div className="space-y-6">
            {/* Avatar + Role Summary */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                {userProfile.photoURL && !avatarImgFailed ? (
                  <img
                    src={userProfile.photoURL}
                    alt={userProfile.displayName}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarImgFailed(true)}
                    className="w-16 h-16 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 bg-white shrink-0"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-2xl bg-orange-100 dark:bg-orange-950/70 text-orange-800 dark:text-orange-300 font-extrabold text-lg flex items-center justify-center shrink-0 border border-orange-200 dark:border-orange-900/50">
                    {avatarInitials || <User className="w-7 h-7" />}
                  </div>
                )}
                <div className="min-w-0 space-y-1">
                  <p className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                    {userProfile.displayName}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
                    {userProfile.email}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    {userProfile.wpRoleLabel && (
                      <span className="font-bold text-orange-700 dark:text-[#d1881f]">
                        Account Role: {userProfile.wpRoleLabel}
                      </span>
                    )}
                    <span className="text-slate-500 dark:text-slate-400">
                      Signed-in Devices: {devices.length || userProfile.activeDevicesCount || 1}
                    </span>
                  </div>
                </div>
              </div>

              <div className="shrink-0">
                <input
                  ref={avatarFileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={handleAvatarFileSelected}
                  className="hidden"
                  aria-label="Choose profile photo"
                />
                <button
                  type="button"
                  onClick={() => avatarFileInputRef.current?.click()}
                  disabled={uploadingAvatar}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-[#d1881f] text-xs font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  <Camera className="w-4 h-4 text-[#d1881f]" />
                  <span>{uploadingAvatar ? 'Uploading...' : 'Upload Photo'}</span>
                </button>
              </div>
            </div>

            {/* Editable Profile Details Form */}
            <form onSubmit={handleProfileSubmit} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <label
                  htmlFor="profile-display-name"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                >
                  Display Name *
                </label>
                <input
                  id="profile-display-name"
                  type="text"
                  value={displayNameInput}
                  onChange={(e) => setDisplayNameInput(e.target.value)}
                  placeholder="Your public display name"
                  maxLength={80}
                  required
                  className="w-full min-h-[46px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#d1881f]/50 focus:border-[#d1881f]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="profile-first-name"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    First Name
                  </label>
                  <input
                    id="profile-first-name"
                    type="text"
                    value={firstNameInput}
                    onChange={(e) => setFirstNameInput(e.target.value)}
                    placeholder="First name"
                    maxLength={60}
                    className="w-full min-h-[46px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#d1881f]/50 focus:border-[#d1881f]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="profile-last-name"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Last Name
                  </label>
                  <input
                    id="profile-last-name"
                    type="text"
                    value={lastNameInput}
                    onChange={(e) => setLastNameInput(e.target.value)}
                    placeholder="Last name"
                    maxLength={60}
                    className="w-full min-h-[46px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#d1881f]/50 focus:border-[#d1881f]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="profile-bio"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Bio / About
                  </label>
                  <span className="text-[11px] font-mono-num text-slate-400">
                    {bioInput.length}/600
                  </span>
                </div>
                <textarea
                  id="profile-bio"
                  rows={3}
                  value={bioInput}
                  onChange={(e) => setBioInput(e.target.value)}
                  placeholder="Write a short bio or writer introduction..."
                  maxLength={600}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#d1881f]/50 focus:border-[#d1881f]"
                />
              </div>

              <button
                type="submit"
                disabled={savingProfile || uploadingAvatar}
                className="w-full min-h-[48px] px-5 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] disabled:opacity-50 text-slate-950 text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Save className="w-4 h-4" />
                <span>{savingProfile ? 'Saving Profile...' : 'Save Profile Changes'}</span>
              </button>
            </form>

            {/* Change / Set Password Section */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#d1881f]" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  {twoFactorStatus.hasLocalPassword ? 'Change Password' : 'Set Account Password'}
                </h2>
              </div>
              {!twoFactorStatus.hasLocalPassword && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  You signed up with Google. Add a password if you also want to sign in with email and password.
                </p>
              )}
              <form onSubmit={handleChangePasswordSubmit} className="space-y-3">
                {twoFactorStatus.hasLocalPassword && (
                  <input
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Current password"
                    autoComplete="current-password"
                    className="w-full min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#d1881f]/50"
                  />
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password (min 6 chars)"
                    autoComplete="new-password"
                    minLength={6}
                    maxLength={128}
                    className="w-full min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#d1881f]/50"
                  />
                  <input
                    type="password"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    placeholder="Confirm new password"
                    autoComplete="new-password"
                    minLength={6}
                    maxLength={128}
                    className="w-full min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#d1881f]/50"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={revokeOtherDevices}
                    onChange={(e) => setRevokeOtherDevices(e.target.checked)}
                    className="rounded border-slate-300 text-[#d1881f] focus:ring-[#d1881f]"
                  />
                  <span>Sign out all other signed-in devices</span>
                </label>
                <button
                  type="submit"
                  disabled={savingPassword}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-[#d1881f] text-xs font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-2 disabled:opacity-50"
                >
                  <Lock className="w-4 h-4 text-[#d1881f]" />
                  <span>
                    {savingPassword
                      ? 'Updating...'
                      : twoFactorStatus.hasLocalPassword
                        ? 'Update Password'
                        : 'Save Password'}
                  </span>
                </button>
              </form>
            </div>

            {/* Optional Two-Factor Authentication Section (Authenticator App OR Email Code) */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {twoFactorStatus.enabled ? (
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <ShieldOff className="w-4 h-4 text-slate-400" />
                  )}
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Two-Factor Authentication (Optional)
                  </h2>
                </div>
                <span
                  className={`text-[11px] font-bold px-2.5 py-0.5 rounded-lg ${
                    twoFactorStatus.enabled
                      ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {twoFactorStatus.enabled
                    ? twoFactorStatus.method === 'email'
                      ? 'ON · Email Code'
                      : 'ON · Authenticator App'
                    : 'OFF'}
                </span>
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                Choose either an <strong>Authenticator App</strong> or <strong>Email Code</strong> for email and password sign-ins across the website and apps. Google Sign-In never asks for 2FA.
              </p>

              {!twoFactorSetup && (
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleStartTwoFactorSetup('totp')}
                    disabled={twoFactorBusy}
                    className="min-h-[42px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-[#d1881f] text-xs font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-2 disabled:opacity-50"
                  >
                    <Shield className="w-4 h-4 text-[#d1881f]" />
                    <span>
                      {twoFactorBusy
                        ? 'Preparing...'
                        : twoFactorStatus.enabled
                          ? 'Switch to / Reset Authenticator App'
                          : 'Use Authenticator App'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleStartTwoFactorSetup('email')}
                    disabled={twoFactorBusy}
                    className="min-h-[42px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-[#d1881f] text-xs font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-2 disabled:opacity-50"
                  >
                    <Mail className="w-4 h-4 text-[#d1881f]" />
                    <span>
                      {twoFactorBusy
                        ? 'Sending...'
                        : twoFactorStatus.enabled && twoFactorStatus.method === 'email'
                          ? 'Re-verify Email Code 2FA'
                          : 'Use Email Verification Code'}
                    </span>
                  </button>
                </div>
              )}

              {twoFactorSetup && (
                <form
                  onSubmit={handleEnableTwoFactor}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-4 space-y-3"
                >
                  {twoFactorSetup.method === 'email' ? (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {twoFactorSetup.message ||
                          `Enter the 6-digit verification code sent to ${twoFactorSetup.emailMasked || userProfile.email}.`}
                      </p>
                      <button
                        type="button"
                        onClick={() => handleStartTwoFactorSetup('email')}
                        disabled={twoFactorBusy}
                        className="text-xs font-bold text-orange-700 dark:text-[#d1881f] hover:underline disabled:opacity-50"
                      >
                        Resend Email Code
                      </button>
                    </div>
                  ) : (
                    <>
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Scan this QR code or copy the setup key into Google Authenticator / Authy, then enter the 6-digit code.
                      </p>
                      <div className="flex flex-col sm:flex-row items-center gap-4">
                        <img
                          src={`https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(
                            twoFactorSetup.otpauthUrl || ''
                          )}`}
                          alt="Authenticator QR code"
                          className="w-36 h-36 rounded-xl bg-white p-2 border border-slate-200 shrink-0"
                        />
                        <div className="w-full space-y-2">
                          <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                            Setup Key
                          </p>
                          <div className="flex items-center gap-2">
                            <code className="flex-1 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono-num break-all text-slate-900 dark:text-slate-100">
                              {twoFactorSetup.secret}
                            </code>
                            <button
                              type="button"
                              onClick={() => {
                                if (twoFactorSetup.secret) {
                                  navigator.clipboard?.writeText(twoFactorSetup.secret).catch(() => {});
                                  setCopiedSecret(true);
                                  setTimeout(() => setCopiedSecret(false), 1800);
                                }
                              }}
                              className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold inline-flex items-center gap-1"
                            >
                              {copiedSecret ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                              <span>{copiedSecret ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                  <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="\d{6}"
                      maxLength={6}
                      value={twoFactorCode}
                      onChange={(e) => setTwoFactorCode(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
                      placeholder="6-digit code"
                      className="flex-1 min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono-num tracking-widest text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="submit"
                      disabled={twoFactorBusy}
                      className="min-h-[42px] px-4 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs font-bold disabled:opacity-50"
                    >
                      {twoFactorBusy ? 'Verifying...' : 'Verify & Turn On'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTwoFactorSetup(null);
                        setTwoFactorCode('');
                      }}
                      className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {twoFactorStatus.enabled && !twoFactorDisableMode && (
                <button
                  type="button"
                  onClick={() => {
                    setTwoFactorDisableMode(true);
                    setTwoFactorCode('');
                    setTwoFactorDisablePassword('');
                  }}
                  className="min-h-[40px] px-4 rounded-xl border border-red-300 dark:border-red-900 text-xs font-bold text-red-700 dark:text-red-300"
                >
                  Turn Off Two-Factor Authentication
                </button>
              )}

              {twoFactorStatus.enabled && twoFactorDisableMode && (
                <form
                  onSubmit={handleDisableTwoFactor}
                  className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/50 dark:bg-red-950/20 p-4 space-y-3"
                >
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {twoFactorStatus.method === 'email'
                      ? 'Confirm with your current password or a 6-digit email verification code to turn off 2FA.'
                      : 'Confirm with your current password or a 6-digit authenticator code to turn off 2FA.'}
                  </p>
                  {twoFactorStatus.method === 'email' && (
                    <button
                      type="button"
                      onClick={handleSendDisableEmailCode}
                      disabled={twoFactorBusy}
                      className="min-h-[34px] px-3 rounded-lg border border-red-200 dark:border-red-800 bg-white dark:bg-slate-900 text-xs font-semibold text-red-700 dark:text-red-300 disabled:opacity-50"
                    >
                      Send Email Verification Code
                    </button>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {twoFactorStatus.hasLocalPassword && (
                      <input
                        type="password"
                        value={twoFactorDisablePassword}
                        onChange={(e) => setTwoFactorDisablePassword(e.target.value)}
                        placeholder="Current password"
                        className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                    )}
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={twoFactorCode}
                      onChange={(e) => setTwoFactorCode(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
                      placeholder="Or 6-digit code"
                      className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono-num"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={twoFactorBusy}
                      className="min-h-[40px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold disabled:opacity-50"
                    >
                      {twoFactorBusy ? 'Turning Off...' : 'Confirm Turn Off'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTwoFactorDisableMode(false)}
                      className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Logged-In Devices Section */}
            {(() => {
              const activeDeviceCount =
                devices.length > 0 ? devices.length : userProfile.activeDevicesCount || 1;
              return (
                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Laptop className="w-4 h-4 text-[#d1881f]" />
                      <div>
                        <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                          Logged-In Devices ({activeDeviceCount})
                        </h2>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Signed in on {activeDeviceCount}{' '}
                          {activeDeviceCount === 1 ? 'device' : 'devices'}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={loadAccountSecurity}
                        disabled={loadingDevices}
                        aria-label="Refresh signed-in devices"
                        className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${loadingDevices ? 'animate-spin' : ''}`} />
                        <span>Refresh</span>
                      </button>
                      {devices.some((d) => !d.isCurrent) && (
                        <button
                          type="button"
                          onClick={() => handleRevokeDevice(undefined, true, false)}
                          disabled={revokingSid === 'all' || revokingSid === 'revoke_all'}
                          className="min-h-[34px] px-2.5 rounded-lg border border-amber-300 dark:border-amber-800 text-xs font-bold text-amber-800 dark:text-amber-300"
                        >
                          {revokingSid === 'all' ? 'Signing out...' : 'Sign Out Others'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRevokeDevice(undefined, false, true)}
                        disabled={revokingSid === 'revoke_all'}
                        className="min-h-[34px] px-2.5 rounded-lg border border-red-300 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-xs font-bold text-red-700 dark:text-red-300"
                      >
                        {revokingSid === 'revoke_all' ? 'Signing out all...' : 'Sign Out All Devices'}
                      </button>
                    </div>
                  </div>

                  {loadingDevices && devices.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">Loading active devices...</p>
                  ) : devices.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Only this current device session is active.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {devices.map((dev) => {
                        const isMobile = /android|ios|mobile/i.test(dev.platform);
                        return (
                          <li
                            key={dev.sid}
                            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 px-3.5 py-2.5 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                                {isMobile ? (
                                  <Smartphone className="w-4 h-4 text-[#d1881f]" />
                                ) : (
                                  <Laptop className="w-4 h-4 text-[#d1881f]" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                                  {dev.deviceName}
                                  {dev.isCurrent && (
                                    <span className="ml-2 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                                      (Current)
                                    </span>
                                  )}
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  {dev.source === 'web' ? 'Website' : 'App'}
                                  {' · '}
                                  {dev.authMethod === 'google'
                                    ? 'Google Sign-In'
                                    : dev.authMethod === 'web_browser'
                                      ? 'Browser Login'
                                      : 'Email & Password'}
                                  {dev.ipMasked ? ` · ${dev.ipMasked}` : ''}
                                  {` · ${formatRelativeUnix(dev.lastActiveAt)}`}
                                </p>
                              </div>
                            </div>
                            {!dev.isCurrent && (
                              <button
                                type="button"
                                onClick={() => handleRevokeDevice(dev.sid, false, false)}
                                disabled={revokingSid === dev.sid}
                                className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-red-400 text-xs font-semibold text-slate-700 dark:text-slate-200 shrink-0 disabled:opacity-50"
                              >
                                {revokingSid === dev.sid ? 'Signing out...' : 'Sign Out'}
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })()}

            {/* Recent Login History Section */}
            {loginHistory.length > 0 && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Recent Login History ({loginHistory.length})
                  </h2>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Website &amp; App Activity
                  </span>
                </div>
                <ul className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {loginHistory.slice(0, 12).map((entry, idx) => (
                    <li
                      key={`${entry.time}-${idx}`}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {entry.device}
                          {entry.newDevice && (
                            <span className="ml-2 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                              (New Device)
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {entry.source === 'web' ? 'Website' : 'App'}
                          {entry.ipMasked ? ` · ${entry.ipMasked}` : ''}
                          {' · '}
                          {entry.timeLabel || (entry.time ? new Date(entry.time).toLocaleString() : 'Recent')}
                        </p>
                      </div>
                      <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 shrink-0">
                        {entry.status === 'success' ? 'Verified' : entry.status}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row gap-3">
              {onOpenCms && (
                <button
                  type="button"
                  onClick={onOpenCms}
                  className="flex-1 min-h-[46px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-[#d1881f] text-sm font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <PenSquare className="w-4 h-4 text-[#d1881f]" />
                  <span>
                    {['administrator', 'content_writer_manager', 'editor', 'author', 'content_writer'].includes(
                      userProfile.wpRole || ''
                    )
                      ? 'Open CMS Studio'
                      : 'Apply to Become a Content Writer'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={onSignOut}
                className="flex-1 min-h-[46px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:border-red-400 inline-flex items-center justify-center gap-2 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out This Device</span>
              </button>

              <button
                type="button"
                onClick={() => handleRevokeDevice(undefined, false, true)}
                disabled={revokingSid === 'revoke_all'}
                className="flex-1 min-h-[46px] px-4 rounded-xl border border-red-300 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-sm font-semibold text-red-700 dark:text-red-300 hover:border-red-500 inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <LogOut className="w-4 h-4" />
                <span>{revokingSid === 'revoke_all' ? 'Signing Out All...' : 'Sign Out All Devices'}</span>
              </button>
            </div>
          </div>
        ) : twoFactorChallenge ? (
          <form onSubmit={handleTwoFactorLoginSubmit} className="space-y-4">
            <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 text-xs text-slate-700 dark:text-slate-300 space-y-1">
              <p className="font-bold text-slate-900 dark:text-slate-100">
                Verification required for {twoFactorChallenge.email}
              </p>
              <p>{twoFactorChallenge.message}</p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="auth-2fa-code"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300"
              >
                {twoFactorChallenge.method === 'email'
                  ? '6-Digit Email Verification Code'
                  : '6-Digit Authenticator Code'}
              </label>
              <input
                id="auth-2fa-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={totpLoginCode}
                onChange={(e) => setTotpLoginCode(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
                placeholder="000000"
                required
                className="w-full min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-center text-lg font-mono-num tracking-[0.35em] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#d1881f]/50 focus:border-[#d1881f]"
              />
            </div>

            <button
              type="submit"
              disabled={authLoading}
              className="w-full min-h-[48px] px-5 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] disabled:opacity-50 text-slate-950 text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{authLoading ? 'Verifying...' : 'Verify & Sign In'}</span>
            </button>

            {twoFactorChallenge.method === 'email' && onResendTwoFactorCode && (
              <button
                type="button"
                onClick={handleResendChallengeCode}
                disabled={resendingLoginCode || authLoading}
                className="w-full min-h-[42px] px-4 rounded-xl border border-amber-300 dark:border-amber-800 text-xs font-bold text-amber-800 dark:text-amber-300 hover:border-[#d1881f] disabled:opacity-50"
              >
                {resendingLoginCode ? 'Sending Code...' : 'Resend Email Verification Code'}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setTotpLoginCode('');
                setLocalError(null);
                onCancelTwoFactor?.();
              }}
              className="w-full min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:border-[#d1881f]"
            >
              Back to Login
            </button>
          </form>
        ) : (
          <div className="space-y-5">
            {/* Login / Register Switcher Only (no Reset tab) */}
            {mode !== 'forgot' && (
              <div
                role="tablist"
                aria-label="Account mode"
                className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'login'}
                  onClick={() => switchMode('login')}
                  className={`min-h-[42px] px-2 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    mode === 'login'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <LogIn className="w-4 h-4 shrink-0" />
                  <span>Login</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'register'}
                  onClick={() => switchMode('register')}
                  className={`min-h-[42px] px-2 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    mode === 'register'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <UserPlus className="w-4 h-4 shrink-0" />
                  <span>Register</span>
                </button>
              </div>
            )}

            {/* Email-Only Login, Registration & Forgot Password Form */}
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              {mode === 'forgot' && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 text-xs text-slate-700 dark:text-slate-300">
                  Enter your registered email address. We will send a password reset link from{' '}
                  <strong>shivapaswan.com.np</strong>.
                </div>
              )}

              {mode === 'register' && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="auth-username"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Full Name
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-username"
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="e.g. Shiva Paswan"
                      autoComplete="name"
                      maxLength={40}
                      required
                      className="w-full min-h-[46px] pl-10 pr-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#d1881f]/50 focus:border-[#d1881f]"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                >
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    maxLength={160}
                    required
                    className="w-full min-h-[46px] pl-10 pr-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#d1881f]/50 focus:border-[#d1881f]"
                  />
                </div>
              </div>

              {mode !== 'forgot' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="auth-password"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                    >
                      Password
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        disabled={authLoading}
                        className="text-xs font-semibold text-orange-700 dark:text-[#d1881f] hover:underline disabled:opacity-50"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'register' ? 'At least 6 characters' : 'Enter your password'}
                      autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                      minLength={6}
                      maxLength={128}
                      required
                      className="w-full min-h-[46px] pl-10 pr-12 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#d1881f]/50 focus:border-[#d1881f]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="w-full min-h-[48px] px-5 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] disabled:opacity-50 text-slate-950 text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
              >
                {mode === 'login' ? (
                  <>
                    <LogIn className="w-4 h-4" />
                    <span>{authLoading ? 'Logging in...' : 'Login'}</span>
                  </>
                ) : mode === 'register' ? (
                  <>
                    <UserPlus className="w-4 h-4" />
                    <span>{authLoading ? 'Creating account...' : 'Create Account'}</span>
                  </>
                ) : (
                  <>
                    <KeyRound className="w-4 h-4" />
                    <span>{authLoading ? 'Sending reset link...' : 'Send Reset Link'}</span>
                  </>
                )}
              </button>

              {mode === 'forgot' && (
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="w-full min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:border-[#d1881f]"
                >
                  Back to Login
                </button>
              )}
            </form>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
              <span className="shrink mx-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Or continue with
              </span>
              <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
            </div>

            <button
              type="button"
              onClick={onSignIn}
              disabled={authLoading}
              className="w-full min-h-[46px] px-5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#d1881f] disabled:opacity-50 text-slate-900 dark:text-slate-100 text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <LogIn className="w-4 h-4 text-[#d1881f]" />
              <span>{authLoading ? 'Signing in...' : 'Continue with Google'}</span>
            </button>

            <ul className="space-y-2 pt-1 text-xs text-slate-600 dark:text-slate-400">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
                <span>New accounts start as Subscriber; apply inside CMS Studio to become a Content Writer.</span>
              </li>
              <li className="flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>Protected with per-device session tracking and optional two-factor authentication.</span>
              </li>
            </ul>

            <button
              type="button"
              onClick={onContinueAsGuest}
              className="w-full min-h-[44px] px-5 rounded-xl border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 hover:border-orange-400"
            >
              Continue in Guest Mode (No Login Required)
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
