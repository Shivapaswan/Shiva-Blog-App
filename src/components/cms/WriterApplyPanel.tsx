import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  KeyRound,
  Loader2,
  PenTool,
  RefreshCw,
  Send,
} from 'lucide-react';
import type {
  CmsRoleAssignment,
  WpConnectorStatus,
  WriterApplicationState,
} from '../../types/cms';
import { authorizedServerFetch } from '../../lib/firebase';
import { formatCmsRoleLabel } from '../../lib/cmsFirebase';

interface WriterApplyPanelProps {
  actor: CmsRoleAssignment;
  wpStatus: WpConnectorStatus;
  isOffline: boolean;
  onOpenSyncTab: () => void;
  onApplicationSubmitted: () => void;
}

export function WriterApplyPanel({
  actor,
  wpStatus,
  isOffline,
  onOpenSyncTab,
  onApplicationSubmitted,
}: WriterApplyPanelProps) {
  const [state, setState] = useState<WriterApplicationState | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [fullName, setFullName] = useState(actor.displayName || '');
  const [phone, setPhone] = useState('');
  const [location, setLocation] = useState('');
  const [articlesPerWeek, setArticlesPerWeek] = useState('3-5');
  const [workingHours, setWorkingHours] = useState('2-4 hours/day');
  const [employmentType, setEmploymentType] = useState('Freelance');
  const [experience, setExperience] = useState('');
  const [samples, setSamples] = useState('');

  const loadState = useCallback(async () => {
    if (!wpStatus.connected || isOffline) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await authorizedServerFetch('/api/cms/wp/writer-apply');
      const json = (await res.json().catch(() => ({}))) as WriterApplicationState & {
        error?: string;
        message?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || json.message || `Failed to load writer-apply status (HTTP ${res.status})`);
      }
      setState(json);
      if (json.application?.full_name) setFullName(json.application.full_name);
      if (json.application?.phone) setPhone(json.application.phone);
      if (json.application?.location) setLocation(json.application.location);
      if (json.application?.articles_per_week) setArticlesPerWeek(json.application.articles_per_week);
      if (json.application?.working_hours) setWorkingHours(json.application.working_hours);
      if (json.application?.employment_type) setEmploymentType(json.application.employment_type);
      if (json.application?.experience) setExperience(json.application.experience);
      if (json.application?.samples) setSamples(json.application.samples);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load writer-apply status.');
    } finally {
      setLoading(false);
    }
  }, [wpStatus.connected, isOffline]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!fullName.trim() || !phone.trim() || !location.trim() || !experience.trim()) {
      setErrorMsg('Please fill out Full Name, Phone, Location, and Writing Experience.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await authorizedServerFetch('/api/cms/wp/writer-apply', {
        method: 'POST',
        body: JSON.stringify({
          full_name: fullName.trim(),
          phone: phone.trim(),
          location: location.trim(),
          articles_per_week: articlesPerWeek,
          working_hours: workingHours,
          employment_type: employmentType,
          experience: experience.trim(),
          samples: samples.trim(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        submitted?: boolean;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || json.message || `Submission failed (HTTP ${res.status})`);
      }
      setSuccessMsg(
        json.message || 'Writer application submitted! An Administrator or Content Writer Manager will review it soon.'
      );
      await loadState();
      onApplicationSubmitted();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit writer application.');
    } finally {
      setSubmitting(false);
    }
  }

  const effectiveRoleLabel = formatCmsRoleLabel(
    state?.role || wpStatus.wpRole || actor.role,
    wpStatus.wpRoleLabel
  );
  const writerStatus = state?.cwmWriterStatus || wpStatus.cwmWriterStatus || 'none';
  const userStatus = state?.cwmUserStatus || wpStatus.cwmUserStatus || 'active';
  const rejType = state?.rejectionType ?? wpStatus.cwmRejectionType;
  const rejExpires = state?.rejectionExpires ?? wpStatus.cwmRejectionExpires;
  const rejReason = state?.rejectionReason ?? wpStatus.cwmRejectionReason;
  const approvalNote = state?.approvalNote ?? wpStatus.cwmApprovalNote;

  const daysRemaining =
    rejExpires && rejExpires * 1000 > Date.now()
      ? Math.max(1, Math.ceil((rejExpires * 1000 - Date.now()) / (24 * 60 * 60 * 1000)))
      : 0;

  if (!wpStatus.connected) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-4">
        <div className="flex items-start gap-3">
          <KeyRound className="w-6 h-6 text-[#d1881f] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-50">
              Writer Application (writer-apply)
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              Sign in first so we can check your Content Writer Manager eligibility and submit your application directly to shivapaswan.com.np.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenSyncTab}
          className="min-h-[44px] px-5 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs sm:text-sm font-bold inline-flex items-center gap-2"
        >
          <KeyRound className="w-4 h-4" />
          <span>Sign In / Connect Account</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Current Status */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-wider text-orange-700 dark:text-[#d1881f]">
            <PenTool className="w-4 h-4" />
            <span>Content Writer Application · writer-apply</span>
          </div>
          <h2 className="text-xl font-extrabold text-slate-900 dark:text-slate-50">
            Apply to Become a Content Writer
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            Account Role: <strong className="text-slate-900 dark:text-slate-100">{effectiveRoleLabel}</strong>
            <span className="mx-2" aria-hidden="true">·</span>
            Application Status: <strong className="uppercase">{writerStatus}</strong>
            <span className="mx-2" aria-hidden="true">·</span>
            Account: <strong className="uppercase">{userStatus}</strong>
          </p>
        </div>

        <button
          type="button"
          onClick={async () => {
            await loadState();
            onApplicationSubmitted();
          }}
          disabled={loading || isOffline}
          className="min-h-[40px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Status</span>
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs sm:text-sm font-semibold text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 text-xs sm:text-sm font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {loading && !state ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-5 h-5 animate-spin text-[#d1881f]" />
          <span>Checking Content Writer Manager eligibility...</span>
        </div>
      ) : userStatus === 'suspended' ? (
        <div className="rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-6 space-y-2">
          <div className="flex items-center gap-2 text-red-700 dark:text-red-300 font-bold text-sm">
            <Ban className="w-5 h-5" />
            <span>Account Suspended</span>
          </div>
          <p className="text-xs sm:text-sm text-red-800 dark:text-red-200">
            Your account is currently suspended under Content Writer Manager rules and cannot submit writer applications.
          </p>
        </div>
      ) : writerStatus === 'approved' ||
        ['administrator', 'content_writer_manager', 'editor', 'author', 'content_writer'].includes(
          state?.role || wpStatus.wpRole || actor.role
        ) ? (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-6 space-y-2">
          <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-bold text-base">
            <CheckCircle2 className="w-5 h-5" />
            <span>Writer Access Active ({effectiveRoleLabel})</span>
          </div>
          <p className="text-xs sm:text-sm text-emerald-900 dark:text-emerald-100">
            Your account has publishing permissions in Shiva Blog CMS. Use Write Article and My Articles tabs to draft and submit posts.
          </p>
          {approvalNote && (
            <p className="text-xs text-emerald-800 dark:text-emerald-200 pt-1">
              <strong>Editorial Note:</strong> {approvalNote}
            </p>
          )}
        </div>
      ) : writerStatus === 'pending' ? (
        <div className="rounded-2xl border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 p-6 space-y-4">
          <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-bold text-base">
            <Clock className="w-5 h-5" />
            <span>Application Under Review</span>
          </div>
          <p className="text-xs sm:text-sm text-amber-900 dark:text-amber-100">
            Your Content Writer application was received and is waiting for approval by the Administrator or Content Writer Manager.
          </p>
          {state?.application && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-amber-200/70 dark:border-amber-900 text-xs text-slate-800 dark:text-slate-200">
              <p><strong>Full Name:</strong> {state.application.full_name}</p>
              <p><strong>Phone:</strong> {state.application.phone}</p>
              <p><strong>Location:</strong> {state.application.location}</p>
              <p><strong>Schedule:</strong> {state.application.articles_per_week} · {state.application.working_hours} ({state.application.employment_type})</p>
              {state.application.application_date && (
                <p><strong>Submitted On:</strong> {state.application.application_date}</p>
              )}
              <p className="sm:col-span-2"><strong>Experience:</strong> {state.application.experience}</p>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {writerStatus === 'rejected' && (
            <div className="rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-5 space-y-1.5">
              <div className="flex items-center gap-2 text-red-700 dark:text-red-300 font-bold text-sm">
                <AlertTriangle className="w-4 h-4" />
                <span>
                  Previous Application Rejected ({rejType === 'permanent' ? 'Permanent' : 'Temporary Cooldown'})
                </span>
              </div>
              {rejReason && (
                <p className="text-xs sm:text-sm text-red-800 dark:text-red-200">
                  <strong>Reason:</strong> {rejReason}
                </p>
              )}
              {rejType === 'permanent' ? (
                <p className="text-xs text-red-700 dark:text-red-300">
                  Per Content Writer Manager rules, permanently rejected accounts cannot re-apply.
                </p>
              ) : daysRemaining > 0 ? (
                <p className="text-xs text-red-700 dark:text-red-300">
                  You can submit a new application after <strong>{daysRemaining} day(s)</strong>.
                </p>
              ) : (
                <p className="text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
                  Your cooldown period has ended. You may submit an updated application below.
                </p>
              )}
            </div>
          )}

          {writerStatus === 'removed' && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
              Your previous writer role was removed by Content Writer Manager and reset to Subscriber. You may submit a new writer application below.
            </div>
          )}

          {(state?.canApply ?? (rejType !== 'permanent' && daysRemaining === 0)) && (
            <form
              onSubmit={handleSubmit}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Shiva Paswan"
                    className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Phone / WhatsApp *
                  </label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+977 98XXXXXXXX"
                    className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Location (City / District) *
                  </label>
                  <input
                    type="text"
                    required
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="e.g. Kathmandu, Nepal"
                    className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Articles Per Week *
                  </label>
                  <select
                    value={articlesPerWeek}
                    onChange={(e) => setArticlesPerWeek(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm font-semibold"
                  >
                    <option value="1-2">1-2 articles / week</option>
                    <option value="3-5">3-5 articles / week</option>
                    <option value="5-10">5-10 articles / week</option>
                    <option value="10+">10+ articles / week</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Working Hours *
                  </label>
                  <select
                    value={workingHours}
                    onChange={(e) => setWorkingHours(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm font-semibold"
                  >
                    <option value="1-2 hours/day">1-2 hours/day</option>
                    <option value="2-4 hours/day">2-4 hours/day</option>
                    <option value="4-6 hours/day">4-6 hours/day</option>
                    <option value="Full-time">Full-time</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Engagement Type *
                  </label>
                  <select
                    value={employmentType}
                    onChange={(e) => setEmploymentType(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm font-semibold"
                  >
                    <option value="Freelance">Freelance</option>
                    <option value="Part-time">Part-time</option>
                    <option value="Full-time">Full-time</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Writing Experience & Topics (English / Nepali) *
                </label>
                <textarea
                  required
                  rows={4}
                  value={experience}
                  onChange={(e) => setExperience(e.target.value)}
                  placeholder="Describe your background writing education news, SEE/NEB notices, Lok Sewa guides, or career articles..."
                  className="w-full p-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Sample Links or Portfolio (Optional)
                </label>
                <textarea
                  rows={2}
                  value={samples}
                  onChange={(e) => setSamples(e.target.value)}
                  placeholder="Paste URLs to previously published work..."
                  className="w-full p-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || isOffline}
                className="min-h-[46px] px-6 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] disabled:opacity-50 text-slate-950 text-xs sm:text-sm font-bold inline-flex items-center gap-2"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span>{submitting ? 'Submitting Application...' : 'Submit Writer Application'}</span>
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
