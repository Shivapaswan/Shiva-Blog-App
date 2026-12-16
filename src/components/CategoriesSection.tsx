import { ArrowRight, FolderOpen } from 'lucide-react';
import type { WpCategory } from '../types/blog';

interface CategoriesSectionProps {
  categories: WpCategory[];
  onSelectCategory: (cat: WpCategory) => void;
}

const FEATURED_CATEGORY_IDS = new Set([8, 4, 12, 505, 564, 513, 7, 11, 10, 331]);

export function CategoriesSection({
  categories,
  onSelectCategory,
}: CategoriesSectionProps) {
  const sorted = [...categories].sort((a, b) => {
    const aFeat = FEATURED_CATEGORY_IDS.has(a.id) ? 0 : 1;
    const bFeat = FEATURED_CATEGORY_IDS.has(b.id) ? 0 : 1;
    if (aFeat !== bFeat) return aFeat - bFeat;
    return b.count - a.count;
  });

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
          Categories
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Browse live topics synced directly from shivapaswan.com.np.
        </p>
      </div>

      {sorted.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
          <FolderOpen className="w-8 h-8 mx-auto text-slate-400" />
          <p className="text-base font-bold text-slate-900 dark:text-slate-100">
            Categories unavailable offline
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Connect to the internet to fetch the latest category directory.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {sorted.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => onSelectCategory(cat)}
              className="group rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 text-left hover:border-orange-400 dark:hover:border-orange-700 transition-colors flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-mono-num text-orange-700 dark:text-orange-400 font-semibold">
                    {cat.count} posts
                  </span>
                  <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-orange-600 transition-colors shrink-0" />
                </div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 group-hover:text-orange-700 dark:group-hover:text-orange-400 transition-colors">
                  {cat.name}
                </h2>
                {cat.description && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                    {cat.description}
                  </p>
                )}
              </div>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
