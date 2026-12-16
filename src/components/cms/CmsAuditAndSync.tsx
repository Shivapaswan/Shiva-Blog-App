import { useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  Bell,
  CheckCircle2,
  Download,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import {
  downloadWordPressPluginPhp,
  downloadWordPressPluginZip,
} from '../../lib/wpPluginDownload';
import type {
  CmsAuditLog,
  CmsNotification,
  CmsRoleAssignment,
  WpConnectorStatus,
} from '../../types/cms';
import { authorizedServerFetch } from '../../lib/firebase';
import { formatNepaliFriendlyDate } from '../ArticleCard';
import {
  appendCmsAuditLog,
  fetchCmsAuditLogs,
  formatCmsRoleLabel,
  isCwmManagerRole,
  markCmsNotificationRead,
} from '../../lib/cmsFirebase';

interface CmsAuditAndSyncProps {
  actor: CmsRoleAssignment;
  wpStatus: WpConnectorStatus;
  notifications: CmsNotification[];
  isOffline: boolean;
  onWpStatusChange: (status: WpConnectorStatus) => void;
  onNotificationRead: (id: string) => void;
  onCheckDraftReminders?: () => Promise<void>;
}

interface InspectInfo {
  httpsOnly: boolean;
  xmlRpcDisabled: boolean;
  seoPluginDetected: string;
  customPluginActive: boolean;
  namespacesCount: number;
}

type WpAuthMode = 'password' | 'register' | 'app_password' | 'jwt';

export function CmsAuditAndSync({
  actor,
  wpStatus,
  notifications,
  isOffline,
  onWpStatusChange,
  onNotificationRead,
  onCheckDraftReminders,
}: CmsAuditAndSyncProps) {
  const [checkingDrafts, setCheckingDrafts] = useState(false);
  const [inspect, setInspect] = useState<InspectInfo | null>(null);
  const [inspecting, setInspecting] = useState(false);

  const [authMethod, setAuthMethod] = useState<WpAuthMode>('password');
  const [wpUsername, setWpUsername] = useState('');
  const [wpEmail, setWpEmail] = useState('');
  const [wpPassword, setWpPassword] = useState('');
  const [wpAppPassword, setWpAppPassword] = useState('');
  const [wpJwtToken, setWpJwtToken] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [connectSuccess, setConnectSuccess] = useState<string | null>(null);

  const [cloudAuditLogs, setCloudAuditLogs] = useState<CmsAuditLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const isManager = isCwmManagerRole(actor.role, wpStatus.capabilities);
  const isAdmin =
    actor.role === 'administrator' || Boolean(wpStatus.capabilities?.canManageOptions);

  async function runWpInspect() {
    if (isOffline || !isAdmin) return;
    setInspecting(true);
    try {
      const res = await authorizedServerFetch('/api/cms/wp/inspect');
      if (res.ok) {
        setInspect((await res.json()) as InspectInfo);
      }
    } catch {
      // ignore
    } finally {
      setInspecting(false);
    }
  }

  useEffect(() => {
    if (isAdmin && !isOffline) {
      runWpInspect();
    } else {
      setInspect(null);
    }
    if (isManager && !isOffline) {
      setLoadingLogs(true);
      fetchCmsAuditLogs()
        .then(setCloudAuditLogs)
        .catch(() => {})
        .finally(() => setLoadingLogs(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, isManager, isOffline]);

  async function handleConnectWp(e: FormEvent) {
    e.preventDefault();
    setConnectError(null);
    setConnectSuccess(null);
    setConnecting(true);
    try {
      if (authMethod === 'register') {
        const res = await authorizedServerFetch('/api/cms/wp/register', {
          method: 'POST',
          body: JSON.stringify({
            username: wpUsername.trim(),
            email: wpEmail.trim(),
            password: wpPassword,
          }),
        });
        const json = (await res.json().catch(() => ({}))) as WpConnectorStatus & { error?: string };
        if (!res.ok || !json.connected) {
          throw new Error(json.error || `Registration failed (HTTP ${res.status})`);
        }
        onWpStatusChange(json);
        setWpPassword('');
        setConnectSuccess(
          `Registered and connected as ${json.wpDisplayName} (${formatCmsRoleLabel(
            json.wpRole || 'subscriber',
            json.wpRoleLabel
          )}).`
        );
        return;
      }

      const payload =
        authMethod === 'jwt'
          ? { jwtToken: wpJwtToken.trim() }
          : authMethod === 'app_password'
            ? { username: wpUsername.trim(), appPassword: wpAppPassword.trim() }
            : { username: wpUsername.trim(), password: wpPassword };

      const res = await authorizedServerFetch('/api/cms/wp/connect', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as WpConnectorStatus & { error?: string };
      if (!res.ok || !json.connected) {
        throw new Error(json.error || `Connection failed (HTTP ${res.status})`);
      }
      onWpStatusChange(json);
      setWpPassword('');
      setWpAppPassword('');
      setWpJwtToken('');
      setConnectSuccess(
        `Connected cleanly as ${json.wpDisplayName} (${formatCmsRoleLabel(
          json.wpRole || 'subscriber',
          json.wpRoleLabel
        )}).`
      );
      await appendCmsAuditLog(
        actor,
        'wp_connect',
        'wp_connection',
        String(json.wpUserId || 'wp'),
        `Authenticated CMS session (${json.wpRole})`
      ).catch(() => {});
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : 'Unable to connect CMS session.');
    } finally {
      setConnecting(false);
    }
  }

  async function handleWpForgotPassword() {
    setConnectError(null);
    setConnectSuccess(null);
    const identifier = (wpEmail.trim() || wpUsername.trim()).toLowerCase();
    if (!identifier || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier)) {
      setConnectError('Enter your registered email address above to send a reset link.');
      return;
    }
    setConnecting(true);
    try {
      const res = await fetch('/api/cms/wp/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: identifier, identifier }),
      });
      const json = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        throw new Error(json.error || json.message || 'Unable to process password reset.');
      }
      setConnectSuccess(
        json.message || 'Password reset link requested. Check your registered email inbox.'
      );
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : 'Unable to send password reset.');
    } finally {
      setConnecting(false);
    }
  }

  async function handleDisconnectWp() {
    setConnectError(null);
    setConnectSuccess(null);
    try {
      await authorizedServerFetch('/api/cms/wp/disconnect', { method: 'POST' });
      onWpStatusChange({ connected: false, xmlRpcDisabled: true });
      setConnectSuccess('CMS session disconnected cleanly.');
    } catch {
      setConnectError('Unable to disconnect session right now.');
    }
  }

  return (
    <div className="space-y-6">
      {/* Live WordPress Security & Capability Inspection (Administrator Only) */}
      {isAdmin && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                  REST Security &amp; SEO Status
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Live probe of https://www.shivapaswan.com.np
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => downloadWordPressPluginZip()}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download CMS Plugin (.zip)</span>
              </button>
              <button
                type="button"
                onClick={() => downloadWordPressPluginPhp()}
                className="min-h-[38px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>.php File</span>
              </button>
              <button
                type="button"
                disabled={inspecting || isOffline}
                onClick={runWpInspect}
                className="min-h-[38px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${inspecting ? 'animate-spin' : ''}`} />
                <span>Re-verify Live Site</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 space-y-1">
              <span className="text-slate-500">Transport Layer</span>
              <p className="font-bold text-emerald-700 dark:text-emerald-400">HTTPS REST API Only</p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 space-y-1">
              <span className="text-slate-500">XML-RPC Protection</span>
              <p className="font-bold text-emerald-700 dark:text-emerald-400">
                {inspect ? (inspect.xmlRpcDisabled ? 'Disabled (Blocked)' : 'Check server config') : 'Checking...'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 space-y-1">
              <span className="text-slate-500">SEO Integration</span>
              <p className="font-bold text-orange-700 dark:text-[#d1881f]">
                {inspect?.seoPluginDetected === 'rank_math'
                  ? 'Advanced SEO (Active)'
                  : inspect
                    ? 'Standard SEO Meta'
                    : 'Checking...'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 space-y-1">
              <span className="text-slate-500">Shiva CMS Connector Plugin</span>
              <p className="font-bold text-slate-800 dark:text-slate-200">
                {inspect
                  ? inspect.customPluginActive
                    ? 'Active (shiva-cms/v1)'
                    : 'Install ZIP from Deliverables'
                  : 'Checking...'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Account Login / Register / Token Authentication */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <KeyRound className="w-5 h-5 text-orange-700 dark:text-[#d1881f]" />
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Account &amp; Content Writer Manager Role Sync
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Connect using your account email &amp; password, create a new Subscriber account, or use an Application Password. Live roles are verified directly from the server.
            </p>
          </div>
        </div>

        {wpStatus.connected ? (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs sm:text-sm">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <div>
                <p className="font-bold text-emerald-900 dark:text-emerald-200">
                  Connected as {wpStatus.wpDisplayName} · Role:{' '}
                  {formatCmsRoleLabel(wpStatus.wpRole || 'subscriber', wpStatus.wpRoleLabel)}
                </p>
                <p className="text-xs text-emerald-800 dark:text-emerald-300">
                  CWM Writer Status: {wpStatus.cwmWriterStatus || 'none'} · Account Status:{' '}
                  {wpStatus.cwmUserStatus || 'active'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleDisconnectWp}
              className="min-h-[40px] px-4 rounded-xl border border-emerald-300 dark:border-emerald-800 text-xs font-bold inline-flex items-center gap-1.5 self-start sm:self-auto"
            >
              <LogOut className="w-4 h-4" />
              <span>Disconnect</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleConnectWp} className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setAuthMethod('password')}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold ${
                  authMethod === 'password'
                    ? 'bg-[#d1881f] text-slate-950'
                    : 'border border-slate-300 dark:border-slate-700'
                }`}
              >
                Login (Email)
              </button>
              <button
                type="button"
                onClick={() => setAuthMethod('register')}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold ${
                  authMethod === 'register'
                    ? 'bg-[#d1881f] text-slate-950'
                    : 'border border-slate-300 dark:border-slate-700'
                }`}
              >
                Register (Subscriber)
              </button>
              <button
                type="button"
                onClick={() => setAuthMethod('app_password')}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold ${
                  authMethod === 'app_password'
                    ? 'bg-[#d1881f] text-slate-950'
                    : 'border border-slate-300 dark:border-slate-700'
                }`}
              >
                Application Password
              </button>
              <button
                type="button"
                onClick={() => setAuthMethod('jwt')}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold ${
                  authMethod === 'jwt'
                    ? 'bg-[#d1881f] text-slate-950'
                    : 'border border-slate-300 dark:border-slate-700'
                }`}
              >
                Bearer Token
              </button>
            </div>

            {authMethod === 'password' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="email"
                    required
                    value={wpUsername}
                    onChange={(e) => setWpUsername(e.target.value)}
                    placeholder="Email Address"
                    className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
                  />
                  <input
                    type="password"
                    required
                    value={wpPassword}
                    onChange={(e) => setWpPassword(e.target.value)}
                    placeholder="Password"
                    className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleWpForgotPassword}
                  disabled={connecting || isOffline}
                  className="text-xs font-semibold text-orange-700 dark:text-[#d1881f] hover:underline"
                >
                  Forgot password?
                </button>
              </div>
            )}

            {authMethod === 'register' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={wpUsername}
                  onChange={(e) => setWpUsername(e.target.value)}
                  placeholder="Full Name"
                  className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
                />
                <input
                  type="email"
                  required
                  value={wpEmail}
                  onChange={(e) => setWpEmail(e.target.value)}
                  placeholder="Email Address"
                  className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={wpPassword}
                  onChange={(e) => setWpPassword(e.target.value)}
                  placeholder="Password (min 6 chars)"
                  className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
                />
              </div>
            )}

            {authMethod === 'app_password' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="email"
                  required
                  value={wpUsername}
                  onChange={(e) => setWpUsername(e.target.value)}
                  placeholder="Account Email"
                  className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
                />
                <input
                  type="password"
                  required
                  value={wpAppPassword}
                  onChange={(e) => setWpAppPassword(e.target.value)}
                  placeholder="Application Password (e.g. xxxx xxxx ...)"
                  className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
                />
              </div>
            )}

            {authMethod === 'jwt' && (
              <input
                type="password"
                required
                value={wpJwtToken}
                onChange={(e) => setWpJwtToken(e.target.value)}
                placeholder="Paste Connector Bearer Token"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
              />
            )}

            <button
              type="submit"
              disabled={connecting || isOffline}
              className="min-h-[44px] px-5 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs sm:text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50"
            >
              {connecting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : authMethod === 'register' ? (
                <UserPlus className="w-4 h-4" />
              ) : (
                <Link2 className="w-4 h-4" />
              )}
              <span>
                {authMethod === 'register'
                  ? 'Register Subscriber Account'
                  : 'Verify & Connect Account'}
              </span>
            </button>
          </form>
        )}

        {connectError && (
          <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300">
            {connectError}
          </div>
        )}
        {connectSuccess && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
            {connectSuccess}
          </div>
        )}
      </div>

      {/* Editorial Workflow Notifications */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="w-5 h-5 text-orange-700 dark:text-[#d1881f]" />
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Editorial Workflow Alerts ({notifications.filter((n) => !n.read).length} unread)
            </h3>
          </div>
          {onCheckDraftReminders && (
            <button
              type="button"
              disabled={checkingDrafts || isOffline}
              onClick={async () => {
                setCheckingDrafts(true);
                try {
                  await onCheckDraftReminders();
                } finally {
                  setCheckingDrafts(false);
                }
              }}
              className="min-h-[34px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-[#d1881f] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingDrafts ? 'animate-spin' : ''}`} />
              <span>Check Draft Reminders (&gt;24h)</span>
            </button>
          )}
        </div>

        {notifications.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">
            Submission, approval, rejection, and draft reminder alerts will appear here.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
            {notifications.map((n) => (
              <div
                key={n.id}
                className={`py-3 flex items-start justify-between gap-3 ${n.read ? 'opacity-70' : ''}`}
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-bold uppercase text-orange-700 dark:text-[#d1881f]">
                      {n.type.replace('_', ' ')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num text-slate-400">
                      {formatNepaliFriendlyDate(n.createdAt)}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                    {n.articleTitle}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{n.message}</p>
                </div>
                {!n.read && (
                  <button
                    type="button"
                    onClick={async () => {
                      await markCmsNotificationRead(n);
                      onNotificationRead(n.id);
                    }}
                    className="min-h-[34px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold shrink-0"
                  >
                    Mark Read
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Administrator & Content Writer Manager Immutable Audit Trail */}
      {isManager && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-orange-700 dark:text-[#d1881f]" />
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                CMS Security & Publishing Audit Log (Admin & CWM Manager)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Append-only record of role updates, uploads, approvals, deletions, and CMS connections.
              </p>
            </div>
          </div>

          {loadingLogs ? (
            <p className="text-xs text-slate-500">Loading audit trail...</p>
          ) : cloudAuditLogs.length === 0 ? (
            <p className="text-xs text-slate-500">No audit entries recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto text-xs">
              {cloudAuditLogs.map((log) => (
                <div key={log.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <div>
                    <span className="font-bold text-orange-700 dark:text-[#d1881f] uppercase mr-2">
                      {log.action}
                    </span>
                    <span className="text-slate-800 dark:text-slate-200">{log.summary}</span>
                    <span className="text-slate-500 ml-2">({log.actorEmail})</span>
                  </div>
                  <span className="font-mono-num text-slate-400 shrink-0">
                    {new Date(log.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
