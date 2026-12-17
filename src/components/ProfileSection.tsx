import { useEffect, useState } from 'react';
import JSZip from 'jszip';
import {
  Bell,
  Briefcase,
  ChevronRight,
  Code2,
  Download,
  FileText,
  GraduationCap,
  HardDriveDownload,
  LogIn,
  PenSquare,
  Settings,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import type { DeliverableFile, UserProfileData } from '../types/blog';
import { authorizedServerFetch } from '../lib/firebase';
import {
  downloadWordPressPluginPhp,
  downloadWordPressPluginZip,
} from '../lib/wpPluginDownload';

export type ProfileSubScreen =
  | 'cms'
  | 'notifications'
  | 'offline'
  | 'settings'
  | 'auth'
  | 'see_results'
  | 'neb_results'
  | 'jobs';

interface ProfileSectionProps {
  userProfile: UserProfileData | null;
  bookmarksCount: number;
  offlineCount: number;
  unreadNotifCount: number;
  onNavigateSubScreen: (screen: ProfileSubScreen) => void;
}

export function ProfileSection({
  userProfile,
  bookmarksCount,
  offlineCount,
  unreadNotifCount,
  onNavigateSubScreen,
}: ProfileSectionProps) {
  const [deliverables, setDeliverables] = useState<DeliverableFile[]>([]);
  const [selectedFile, setSelectedFile] = useState<DeliverableFile | null>(null);
  const [downloadingZip, setDownloadingZip] = useState(false);

  const isAdmin =
    Boolean(userProfile) &&
    userProfile?.cwmUserStatus !== 'suspended' &&
    userProfile?.wpRole === 'administrator';

  useEffect(() => {
    if (!isAdmin) {
      setDeliverables([]);
      setSelectedFile(null);
      return;
    }
    let cancelled = false;
    authorizedServerFetch('/api/deliverables')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data?.files) {
          setDeliverables(data.files);
          const readme = data.files.find((f: DeliverableFile) => f.path === 'README.md');
          setSelectedFile(readme || data.files[0] || null);
        }
      })
      .catch(() => {
        // ignore
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin, userProfile?.uid]);

  async function handleDownloadZip() {
    if (deliverables.length === 0) return;
    setDownloadingZip(true);
    try {
      const zip = new JSZip();
      for (const file of deliverables) {
        zip.file(`shiva_blog_flutter/${file.path}`, file.content);
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'shiva-blog-flutter-source-and-docs.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingZip(false);
    }
  }

  return (
    <section className="space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
          User Profile & Hub
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          {isAdmin
            ? 'Manage your account, notifications, offline reading library, exam portals, and mobile source deliverables.'
            : 'Manage your account, notifications, offline reading library, and exam portals.'}
        </p>
      </div>

      {/* Account Summary Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
        <div className="flex items-center gap-4">
          {userProfile?.photoURL ? (
            <img
              src={userProfile.photoURL}
              alt={userProfile.displayName}
              referrerPolicy="no-referrer"
              className="w-14 h-14 rounded-2xl object-cover border border-slate-200 dark:border-slate-700"
            />
          ) : (
            <div className="w-14 h-14 rounded-2xl bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-400 flex items-center justify-center shrink-0">
              <UserIcon className="w-7 h-7" />
            </div>
          )}
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
              {userProfile ? userProfile.displayName : 'Guest Reader Mode'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              {userProfile
                ? `${userProfile.email}${userProfile.wpRoleLabel ? ` · ${userProfile.wpRoleLabel}` : ''} · ${bookmarksCount} bookmarks`
                : `Reading locally · ${bookmarksCount} saved bookmarks`}
            </p>
            {userProfile?.bio && (
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-2">
                {userProfile.bio}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigateSubScreen('auth')}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <LogIn className="w-4 h-4" />
          <span>{userProfile ? 'Manage Account' : 'Login / Register'}</span>
        </button>
      </div>

      {/* Quick Navigation Menu Grid (Dedicated Screens) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {[
          {
            id: 'cms' as const,
            title:
              userProfile &&
              ['administrator', 'content_writer_manager', 'editor', 'author', 'content_writer'].includes(
                userProfile.wpRole || ''
              )
                ? 'CMS Studio (Write, Review & Publish)'
                : userProfile
                  ? 'CMS Studio (Apply to Become a Content Writer)'
                  : 'CMS Studio (Write, Review & Publish)',
            subtitle:
              userProfile &&
              !['administrator', 'content_writer_manager', 'editor', 'author', 'content_writer'].includes(
                userProfile.wpRole || ''
              )
                ? 'Apply as a Content Writer · Shiva Blog CMS opens after approval'
                : 'Rich text editor, SEO & social meta, media library, offline drafts & cloud sync',
            icon: PenSquare,
          },
          {
            id: 'notifications' as const,
            title: 'Notifications & Topic Alerts',
            subtitle: `${unreadNotifCount} unread alerts · Manage FCM topics`,
            icon: Bell,
          },
          {
            id: 'offline' as const,
            title: 'Offline Articles & Cache',
            subtitle: `${offlineCount} articles available offline`,
            icon: HardDriveDownload,
          },
          {
            id: 'settings' as const,
            title: 'App Settings & Dark Mode',
            subtitle: 'Light, Dark, System theme · Auto-refresh · Cache',
            icon: Settings,
          },
          {
            id: 'jobs' as const,
            title: 'Lok Sewa & Career Vacancies',
            subtitle: 'Public service, banking, and government jobs',
            icon: Briefcase,
          },
          {
            id: 'see_results' as const,
            title: 'SEE Results (Class 10)',
            subtitle: 'Symbol number helper, SMS 1600, official portals',
            icon: GraduationCap,
          },
          {
            id: 'neb_results' as const,
            title: 'NEB Results (Class 11 & 12)',
            subtitle: 'NEB symbol checker, gradesheet & exam notices',
            icon: GraduationCap,
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigateSubScreen(item.id)}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 text-left hover:border-orange-400 dark:hover:border-orange-700 transition-colors flex items-center justify-between gap-4"
            >
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-orange-50 dark:bg-orange-950/50 text-orange-700 dark:text-orange-400 flex items-center justify-center shrink-0">
                  <Icon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                    {item.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {item.subtitle}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
            </button>
          );
        })}
      </div>

      {/* Flutter Source Code & Engineering Deliverables Explorer (Administrator Only) */}
      {isAdmin && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Code2 className="w-5 h-5 text-orange-600 dark:text-orange-400" />
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  Flutter Mobile Source, CMS Connector Plugin & Security Docs
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Includes Flutter CMS + Keystore/Keychain storage, shiva-blog-cms-connector plugin, and security docs.</span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto shrink-0">
              <button
                type="button"
                onClick={() => downloadWordPressPluginZip()}
                disabled={deliverables.length === 0}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] disabled:opacity-50 text-slate-950 text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                <span>Download CMS Connector (.zip)</span>
              </button>

              <button
                type="button"
                onClick={() => downloadWordPressPluginPhp()}
                disabled={deliverables.length === 0}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-[#d1881f] disabled:opacity-50 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap"
              >
                <FileText className="w-4 h-4" />
                <span>shiva-blog-cms-connector.php</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadZip}
                disabled={deliverables.length === 0 || downloadingZip}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                <span>
                  {downloadingZip
                    ? 'Packaging ZIP...'
                    : `All Deliverables (${deliverables.length} files)`}
                </span>
              </button>
            </div>
          </div>

          {deliverables.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 border-t border-slate-100 dark:border-slate-800 pt-5">
              <div className="lg:col-span-4 max-h-80 overflow-y-auto space-y-1 pr-1">
                {deliverables.map((file) => {
                  const active = selectedFile?.path === file.path;
                  return (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => setSelectedFile(file)}
                      className={`w-full min-h-[40px] px-3 py-2 rounded-xl text-left text-xs font-mono-num flex items-center gap-2 transition-colors ${
                        active
                          ? 'bg-[#d1881f] text-slate-950 font-bold'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{file.path}</span>
                    </button>
                  );
                })}
              </div>

              <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-100 p-4 max-h-80 overflow-auto">
                <div className="text-xs font-mono-num text-[#d1881f] mb-2 pb-2 border-b border-slate-800">
                  {selectedFile?.path}
                </div>
                <pre className="text-xs font-mono-num leading-relaxed whitespace-pre-wrap break-words">
                  {selectedFile?.content}
                </pre>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
