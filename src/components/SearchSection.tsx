import { useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { BlogArticle, WpCategory } from '../types/blog';
import { ArticleCard, ArticleSkeletonCard } from './ArticleCard';

interface SearchSectionProps {
  categories: WpCategory[];
  cachedArticles: BlogArticle[];
  bookmarkedIds: Set<number>;
  isOffline: boolean;
  onOpenArticle: (article: BlogArticle) => void;
  onToggleBookmark: (article: BlogArticle) => void;
  onSelectCategory: (cat: WpCategory) => void;
}

const SCOPES = [
  { id: 'all', label: 'All Articles', catParam: '' },
  { id: 'jobs', label: 'Lok Sewa & Jobs', catParam: '8,4,12,9' },
  { id: 'results', label: 'SEE & NEB Results', catParam: '11,505,564,7' },
  { id: 'guidance', label: 'Career & Education', catParam: '331,513,388' },
];

export function SearchSection({
  categories,
  cachedArticles,
  bookmarkedIds,
  isOffline,
  onOpenArticle,
  onToggleBookmark,
  onSelectCategory,
}: SearchSectionProps) {
  const [queryText, setQueryText] = useState('');
  const [scope, setScope] = useState(SCOPES[0].id);
  const [results, setResults] = useState<BlogArticle[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const q = queryText.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      if (isOffline) {
        const lower = q.toLowerCase();
        setResults(
          cachedArticles.filter(
            (a) =>
              a.title.toLowerCase().includes(lower) ||
              a.excerpt.toLowerCase().includes(lower) ||
              a.categories.some((c) => c.name.toLowerCase().includes(lower))
          )
        );
        return;
      }

      setLoading(true);
      try {
        const activeScope = SCOPES.find((s) => s.id === scope);
        const catQuery = activeScope?.catParam ? `&category=${activeScope.catParam}` : '';
        const res = await fetch(
          `/api/wp/posts?search=${encodeURIComponent(q)}&per_page=15${catQuery}`
        );
        if (res.ok) {
          const data = await res.json();
          setResults(data.articles || []);
        }
      } catch {
        // handled by empty state
      } finally {
        setLoading(false);
      }
    }, 280);

    return () => clearTimeout(timer);
  }, [queryText, scope, isOffline, cachedArticles]);

  const matchingCategories = queryText.trim()
    ? categories.filter((c) =>
        c.name.toLowerCase().includes(queryText.trim().toLowerCase())
      )
    : categories.slice(0, 10);

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
          Search Shiva Blog
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Find news articles, Lok Sewa vacancies, banking jobs, SEE/NEB notices, and categories.
        </p>
      </div>

      {/* Search Input Bar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex items-center gap-3">
          <Search className="w-5 h-5 text-orange-600 dark:text-orange-400 shrink-0" />
          <input
            type="search"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Search posts, Lok Sewa, bank job, NEB, SEE..."
            className="flex-1 min-h-[44px] bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 text-sm sm:text-base focus:outline-none"
          />
          {queryText && (
            <button
              type="button"
              onClick={() => setQueryText('')}
              aria-label="Clear search query"
              className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1">
          {SCOPES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setScope(s.id)}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs whitespace-nowrap shrink-0 transition-colors ${
                scope === s.id
                  ? 'bg-[#d1881f] text-slate-950 font-bold'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* Quick Suggestions / Matching Categories */}
      {matchingCategories.length > 0 && (
        <div className="space-y-2.5">
          <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Browse by Category
          </h2>
          <div className="flex flex-wrap gap-2">
            {matchingCategories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => onSelectCategory(cat)}
                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-orange-500 text-xs font-semibold text-slate-800 dark:text-slate-200 transition-colors"
              >
                {cat.name} ({cat.count})
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Results Area */}
      {queryText.trim().length < 2 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          Enter at least 2 characters to search across shivapaswan.com.np posts{isOffline ? ' (searching offline cache)' : ''}.
        </div>
      ) : loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[0, 1, 2].map((i) => (
            <ArticleSkeletonCard key={i} />
          ))}
        </div>
      ) : results.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
          <p className="text-base font-bold text-slate-900 dark:text-slate-100">
            No matching results for “{queryText}”
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Try another keyword or switch your search filter above.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 font-mono-num">
            {results.length} matching articles
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {results.map((item, idx) => (
              <ArticleCard
                key={item.id}
                article={item}
                isBookmarked={bookmarkedIds.has(item.id)}
                onOpen={onOpenArticle}
                onToggleBookmark={onToggleBookmark}
                index={idx}
              />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
