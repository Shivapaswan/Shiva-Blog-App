import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  GraduationCap,
  Info,
  SearchCheck,
} from 'lucide-react';
import type { BlogArticle } from '../types/blog';
import { ArticleCard, ArticleSkeletonCard } from './ArticleCard';

interface ResultsSectionProps {
  initialBoard?: 'SEE' | 'NEB';
  onBack?: () => void;
  onOpenArticle: (article: BlogArticle) => void;
  bookmarkedIds: Set<number>;
  onToggleBookmark: (article: BlogArticle) => void;
  isOffline: boolean;
  cachedArticles: BlogArticle[];
}

const OFFICIAL_PORTALS = {
  SEE: [
    {
      name: 'OCE / SEE Official Portal',
      url: 'https://see.gov.np',
      desc: 'Office of the Controller of Examinations Grade Sheet',
    },
    {
      name: 'Nepal Telecom SEE Portal',
      url: 'https://see.ntc.net.np',
      desc: 'Enter Symbol No. and Date of Birth (YYYY-MM-DD B.S.)',
    },
  ],
  NEB: [
    {
      name: 'NEB Official Website',
      url: 'https://www.neb.gov.np',
      desc: 'National Examinations Board Class 11 & 12 Notices',
    },
    {
      name: 'Nepal Telecom NEB Portal',
      url: 'https://neb.ntc.net.np',
      desc: 'Official Grade 12 & 11 Result Lookup Mirror',
    },
  ],
};

export function ResultsSection({
  initialBoard = 'SEE',
  onBack,
  onOpenArticle,
  bookmarkedIds,
  onToggleBookmark,
  isOffline,
  cachedArticles,
}: ResultsSectionProps) {
  const [board, setBoard] = useState<'SEE' | 'NEB'>(initialBoard);
  const [symbolNumber, setSymbolNumber] = useState('');
  const [dobInput, setDobInput] = useState('');
  const [copiedCmd, setCopiedCmd] = useState(false);

  const [articles, setArticles] = useState<BlogArticle[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setBoard(initialBoard);
  }, [initialBoard]);

  useEffect(() => {
    async function loadResults() {
      setLoading(true);
      const catIds = board === 'SEE' ? '564,11,7' : '505,11,7';
      if (isOffline) {
        const resultIds = new Set(catIds.split(',').map(Number));
        setArticles(
          cachedArticles.filter((a) => a.categories.some((c) => resultIds.has(c.id)))
        );
        setLoading(false);
        return;
      }
      try {
        const res = await fetch(`/api/wp/posts?category=${catIds}&per_page=12`);
        if (res.ok) {
          const data = await res.json();
          setArticles(data.articles || []);
        }
      } catch {
        // fallback handled by empty state
      } finally {
        setLoading(false);
      }
    }
    loadResults();
  }, [board, isOffline, cachedArticles]);

  const cleanSymbol = symbolNumber.replace(/\s+/g, '').toUpperCase();
  const isSymbolValid = /^[0-9]{6,10}[A-Z]?$/.test(cleanSymbol);
  const smsCommand = `${board} ${cleanSymbol || '02104512'}`;

  async function handleCopySms() {
    try {
      await navigator.clipboard.writeText(smsCommand);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 2000);
    } catch {
      // ignore
    }
  }

  return (
    <section className="space-y-8">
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
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
          {board === 'SEE' ? 'SEE Results (Class 10)' : 'NEB Results (Class 11 & 12)'}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Validate your symbol number, generate SMS 1600 commands, and open official HTTPS portals.
        </p>
      </div>

      {/* Symbol Number Helper & Official Links Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
              <SearchCheck className="w-5 h-5 text-orange-600 dark:text-orange-400" />
              <span>Symbol Number Checker & SMS Helper</span>
            </div>

            <div className="inline-flex rounded-xl p-1 bg-slate-100 dark:bg-slate-800">
              {(['SEE', 'NEB'] as const).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setBoard(b)}
                  className={`min-h-[36px] px-4 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                    board === b
                      ? 'bg-[#d1881f] text-slate-950 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {b} Results
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {board} Symbol Number
              </span>
              <input
                type="text"
                value={symbolNumber}
                onChange={(e) => setSymbolNumber(e.target.value)}
                placeholder={board === 'SEE' ? 'e.g. 02104512A' : 'e.g. 21501420'}
                maxLength={14}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono-num text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Date of Birth (B.S. optional)
              </span>
              <input
                type="text"
                value={dobInput}
                onChange={(e) => setDobInput(e.target.value)}
                placeholder="YYYY-MM-DD (e.g. 2065-04-12)"
                maxLength={12}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono-num text-sm focus:outline-none focus:ring-2 focus:ring-orange-600"
              />
            </label>
          </div>

          {cleanSymbol.length > 0 && (
            <div
              className={`rounded-xl px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
                isSymbolValid
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                  : 'bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300'
              }`}
            >
              <span>
                {isSymbolValid
                  ? `Valid ${board} symbol format (${cleanSymbol}). Ready for official portal or 1600 SMS.`
                  : 'Enter 6–10 digits (plus optional trailing letter for SEE) without spaces.'}
              </span>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                SMS Verification Format (Send to <strong>1600</strong>)
              </p>
              <p className="font-mono-num text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                {smsCommand}
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopySms}
              className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:border-orange-500 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {copiedCmd ? (
                <>
                  <Check className="w-4 h-4 text-emerald-600" />
                  <span>Copied SMS</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>Copy SMS Text</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Official Result Websites & Instructions */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
              <GraduationCap className="w-5 h-5 text-orange-600 dark:text-orange-400" />
              <span>Official {board} Result Portals</span>
            </div>

            <div className="space-y-3">
              {OFFICIAL_PORTALS[board].map((portal) => (
                <a
                  key={portal.url}
                  href={portal.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 hover:border-orange-500 dark:hover:border-orange-700 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {portal.name}
                    </span>
                    <ExternalLink className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0" />
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {portal.desc}
                  </p>
                </a>
              ))}
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3.5 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400">
            <Info className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" />
            <span>
              Gradesheets with subject-wise GPA require both your Symbol Number and B.S. Date of Birth on the official board website.
            </span>
          </div>
        </div>
      </div>

      {/* Latest Result & Exam Articles */}
      <div className="space-y-4">
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          {board} Notices, Exam Routines & Updates
        </h2>
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[0, 1, 2].map((i) => (
              <ArticleSkeletonCard key={i} />
            ))}
          </div>
        ) : articles.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No cached {board} notices available offline. Connect to load the latest updates from shivapaswan.com.np.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {articles.map((article, i) => (
              <ArticleCard
                key={article.id}
                article={article}
                isBookmarked={bookmarkedIds.has(article.id)}
                onOpen={onOpenArticle}
                onToggleBookmark={onToggleBookmark}
                index={i}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
