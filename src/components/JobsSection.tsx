import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Briefcase,
  Building2,
  CalendarClock,
  ExternalLink,
  GraduationCap,
  RefreshCw,
} from 'lucide-react';
import type { BlogArticle } from '../types/blog';
import { formatNepaliFriendlyDate, ArticleSkeletonCard } from './ArticleCard';

interface JobsSectionProps {
  onBack?: () => void;
  onOpenJobDetail: (job: BlogArticle) => void;
  isOffline: boolean;
  cachedArticles: BlogArticle[];
}

const JOB_FILTERS = [
  { id: '8,4,12,9,3', label: 'All Vacancies' },
  { id: '8', label: 'Lok Sewa' },
  { id: '4', label: 'Bank Jobs' },
  { id: '12', label: 'Government Jobs' },
  { id: '9', label: 'NGO / INGO' },
  { id: '3', label: 'Foreign Jobs' },
];

export function JobsSection({
  onBack,
  onOpenJobDetail,
  isOffline,
  cachedArticles,
}: JobsSectionProps) {
  const [selectedFilter, setSelectedFilter] = useState(JOB_FILTERS[0].id);
  const [jobs, setJobs] = useState<BlogArticle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadJobs(catIds: string, refresh = false) {
    setLoading(true);
    setError(null);

    if (isOffline) {
      const catArr = catIds.split(',').map(Number);
      const localJobs = cachedArticles.filter((a) =>
        a.categories.some((c) => catArr.includes(c.id))
      );
      setJobs(localJobs);
      setLoading(false);
      return;
    }

    try {
      const res = await fetch(
        `/api/wp/posts?category=${encodeURIComponent(catIds)}&per_page=15${refresh ? '&refresh=1' : ''}`
      );
      if (!res.ok) throw new Error('Unable to load job notices');
      const data = await res.json();
      setJobs(data.articles || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch vacancies');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadJobs(selectedFilter);
  }, [selectedFilter, isOffline]);

  return (
    <section className="space-y-6">
      <div className="space-y-2">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="min-h-[40px] -ml-2 px-2 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-orange-700"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
        )}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
              Lok Sewa & Job Vacancies
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Public service, banking, and government vacancies with deadlines, eligibility, and official links.
            </p>
          </div>

          <button
            type="button"
            onClick={() => loadJobs(selectedFilter, true)}
            disabled={loading || isOffline}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-orange-400 inline-flex items-center gap-2 self-start sm:self-auto whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Notices</span>
          </button>
        </div>
      </div>

      {/* Category Filter Buttons */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {JOB_FILTERS.map((f) => {
          const active = selectedFilter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setSelectedFilter(f.id)}
              className={`min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#d1881f] text-slate-950 font-bold shadow-sm'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 font-semibold hover:border-[#d1881f]'
              }`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {[0, 1, 2, 3].map((i) => (
            <ArticleSkeletonCard key={i} />
          ))}
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-6 text-center space-y-3">
          <p className="text-sm font-semibold text-red-800 dark:text-red-300">{error}</p>
          <button
            type="button"
            onClick={() => loadJobs(selectedFilter, true)}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-sm font-bold"
          >
            Try Again
          </button>
        </div>
      ) : jobs.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
          <Briefcase className="w-8 h-8 mx-auto text-slate-400" />
          <p className="text-base font-bold text-slate-900 dark:text-slate-100">
            No vacancies matched locally
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Reconnect to the internet or select another category to view notices.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {jobs.map((job) => {
            const v = job.vacancy;
            const primaryCat = job.categories[0]?.name || 'Notice';

            return (
              <article
                key={job.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4 hover:border-orange-300 dark:hover:border-orange-800 transition-colors"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <span className="text-orange-700 dark:text-orange-400 font-semibold">
                      {primaryCat}
                      {v?.postsCount ? ` · ${v.postsCount}` : ''}
                    </span>
                    <time dateTime={job.date} className="font-mono-num">
                      {formatNepaliFriendlyDate(job.date)}
                    </time>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenJobDetail(job)}
                    className="text-left block w-full"
                  >
                    <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 hover:text-orange-700 dark:hover:text-orange-400 transition-colors leading-snug">
                      {job.title}
                    </h2>
                  </button>

                  {v ? (
                    <div className="grid grid-cols-1 gap-2 pt-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                      <div className="flex items-start gap-2">
                        <Building2 className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                        <span>
                          <strong className="text-slate-800 dark:text-slate-200">Organization:</strong>{' '}
                          {v.organization}
                        </span>
                      </div>
                      <div className="flex items-start gap-2">
                        <CalendarClock className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" />
                        <span>
                          <strong className="text-slate-800 dark:text-slate-200">Deadline:</strong>{' '}
                          <span className="font-mono-num">{v.deadline}</span>
                        </span>
                      </div>
                      <div className="flex items-start gap-2">
                        <GraduationCap className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                        <span>
                          <strong className="text-slate-800 dark:text-slate-200">Qualification:</strong>{' '}
                          {v.qualification}
                        </span>
                      </div>
                    </div>
                  ) : (
                    job.excerpt && (
                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 line-clamp-3 leading-relaxed">
                        {job.excerpt}
                      </p>
                    )
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenJobDetail(job)}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 transition-colors whitespace-nowrap shrink-0"
                  >
                    {v ? 'Job Details' : 'Read Notice'}
                  </button>

                  {v?.officialLinks[0] && (
                    <a
                      href={v.officialLinks[0].url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>Apply Now</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
