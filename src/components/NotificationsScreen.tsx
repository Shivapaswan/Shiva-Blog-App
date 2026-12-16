import { useState } from 'react';
import { ArrowLeft, Bell, CheckCheck, ShieldCheck } from 'lucide-react';
import { authorizedServerFetch } from '../lib/firebase';
import type { NotificationItem, NotificationPreferences } from '../types/blog';
import { formatNepaliFriendlyDate } from './ArticleCard';

interface NotificationsScreenProps {
  isSignedIn: boolean;
  notifPrefs: NotificationPreferences;
  notifications: NotificationItem[];
  onBack: () => void;
  onUpdateNotifPrefs: (prefs: NotificationPreferences) => void;
  onMarkNotificationRead: (id: string) => void;
  onMarkAllNotificationsRead: () => void;
  onOpenArticleById: (postId: number) => void;
}

export function NotificationsScreen({
  isSignedIn,
  notifPrefs,
  notifications,
  onBack,
  onUpdateNotifPrefs,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onOpenArticleById,
}: NotificationsScreenProps) {
  const [browserPermission, setBrowserPermission] = useState<NotificationPermission | 'unsupported'>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  async function handleEnableAlerts() {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setBrowserPermission(perm);

    if (perm === 'granted' && isSignedIn) {
      try {
        await authorizedServerFetch('/api/notifications/preferences', {
          method: 'PUT',
          body: JSON.stringify(notifPrefs),
        });
        setSyncMsg('Alert preferences synced with server.');
      } catch {
        // local preference remains active
      }
    }
  }

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <section className="space-y-6">
      <div className="space-y-2">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[40px] -ml-2 px-2 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-orange-700"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
              Notifications & Alerts
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Manage topic subscriptions and tap any alert to jump straight to the article or notice.
            </p>
          </div>
          {browserPermission === 'default' && (
            <button
              type="button"
              onClick={handleEnableAlerts}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs font-bold inline-flex items-center gap-2 self-start sm:self-auto"
            >
              <Bell className="w-4 h-4" />
              <span>Allow Push Notifications</span>
            </button>
          )}
        </div>
      </div>

      {syncMsg && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>{syncMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Topic Subscriptions
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {[
              {
                key: 'notifyNewPosts' as const,
                title: 'New Articles (new_posts)',
                desc: 'Education news and career guidance articles',
              },
              {
                key: 'notifyVacancies' as const,
                title: 'Lok Sewa & Banking Jobs (vacancies)',
                desc: 'Public service, bank, and government vacancy alerts',
              },
              {
                key: 'notifyResults' as const,
                title: 'SEE & NEB Notices (see_neb_results)',
                desc: 'Board result announcements and gradesheet portals',
              },
              {
                key: 'notifyExamRoutines' as const,
                title: 'Exam Routines (exam_routines)',
                desc: 'Official exam schedules and syllabus updates',
              },
            ].map((item) => (
              <label
                key={item.key}
                className="py-3.5 flex items-center justify-between gap-4 cursor-pointer"
              >
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {item.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{item.desc}</p>
                </div>
                <input
                  type="checkbox"
                  checked={notifPrefs[item.key]}
                  onChange={(e) =>
                    onUpdateNotifPrefs({ ...notifPrefs, [item.key]: e.target.checked })
                  }
                  className="w-5 h-5 accent-[#d1881f] rounded cursor-pointer shrink-0"
                />
              </label>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Notification History
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {unreadCount} unread alerts
              </p>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllNotificationsRead}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-orange-500 inline-flex items-center gap-1.5"
              >
                <CheckCheck className="w-4 h-4" />
                <span>Mark All Read</span>
              </button>
            )}
          </div>

          {notifications.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
              Enable at least one topic subscription to see recent alerts.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[460px] overflow-y-auto pr-1">
              {notifications.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    onMarkNotificationRead(n.id);
                    onOpenArticleById(n.postId);
                  }}
                  className={`w-full py-3.5 px-3 text-left rounded-xl transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                    n.read ? 'opacity-75' : ''
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-orange-700 dark:text-orange-400 capitalize">
                      {n.type}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{formatNepaliFriendlyDate(n.timestamp)}</span>
                    {!n.read && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          New
                        </span>
                      </>
                    )}
                  </div>
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1 line-clamp-1">
                    {n.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                    {n.summary}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
