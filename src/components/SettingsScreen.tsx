import { ArrowLeft, Monitor, Moon, RefreshCw, RotateCcw, ShieldCheck, Sun, Trash2 } from 'lucide-react';
import type { ThemeMode } from '../types/blog';

interface SettingsScreenProps {
  theme: ThemeMode;
  autoRefresh: boolean;
  onBack: () => void;
  onChangeTheme: (mode: ThemeMode) => void;
  onToggleAutoRefresh: (enabled: boolean) => void;
  onClearCache: () => void;
  onReplayOnboarding: () => void;
}

export function SettingsScreen({
  theme,
  autoRefresh,
  onBack,
  onChangeTheme,
  onToggleAutoRefresh,
  onClearCache,
  onReplayOnboarding,
}: SettingsScreenProps) {
  return (
    <section className="space-y-6 max-w-3xl">
      <div className="space-y-2">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[40px] -ml-2 px-2 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-orange-700"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
          App Settings & Dark Mode
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Customize appearance, automatic refresh behavior, offline storage, and security controls.
        </p>
      </div>

      {/* Dark Mode Appearance */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Dark Mode & Theme
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Switch between Light, Dark, or follow your device system setting.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-3">
          {[
            { id: 'light' as const, label: 'Light Mode', icon: Sun },
            { id: 'dark' as const, label: 'Dark Mode', icon: Moon },
            { id: 'system' as const, label: 'System Default', icon: Monitor },
          ].map((opt) => {
            const Icon = opt.icon;
            const active = theme === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeTheme(opt.id)}
                className={`min-h-[54px] px-3 py-3 rounded-xl border text-xs flex flex-col items-center justify-center gap-1.5 transition-colors ${
                  active
                    ? 'bg-[#d1881f] border-[#d1881f] text-slate-950 font-bold shadow-sm'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 font-semibold hover:border-[#d1881f]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="truncate max-w-full">{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Sync & Cache Controls */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 divide-y divide-slate-100 dark:divide-slate-800">
        <label className="pb-4 flex items-center justify-between gap-4 cursor-pointer">
          <div className="flex items-start gap-3">
            <RefreshCw className="w-5 h-5 text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Automatic Background Refresh
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Automatically refresh latest news and notices every 5 minutes while online.
              </p>
            </div>
          </div>
          <input
            type="checkbox"
            checked={autoRefresh}
            onChange={(e) => onToggleAutoRefresh(e.target.checked)}
            className="w-5 h-5 accent-[#d1881f] rounded cursor-pointer shrink-0"
          />
        </label>

        <div className="py-4 flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Trash2 className="w-5 h-5 text-slate-500 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Clear Cached Feed Articles
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Removes temporary feed cache while keeping your pinned bookmarks intact.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClearCache}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-red-400 whitespace-nowrap shrink-0"
          >
            Clear Cache
          </button>
        </div>

        <div className="pt-4 flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <RotateCcw className="w-5 h-5 text-slate-500 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Replay Splash & Onboarding
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Preview the first-launch welcome experience again.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onReplayOnboarding}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-orange-500 whitespace-nowrap shrink-0"
          >
            Replay Intro
          </button>
        </div>
      </div>

      {/* Security Summary Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex items-start gap-3 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
        <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-bold text-slate-900 dark:text-slate-100">
            Verified Security Architecture
          </p>
          <p>
            All API communication uses HTTPS only with XML-RPC disabled, strict input/HTML sanitization, rate-limited endpoints, and zero embedded administrator or service account secrets.
          </p>
        </div>
      </div>
    </section>
  );
}
