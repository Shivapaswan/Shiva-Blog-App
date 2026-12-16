import type { BlogArticle } from '../types/blog';

const STORAGE_KEY = 'shiva_blog_reading_interests_v1';

interface InterestProfile {
  categories: Record<string, number>;
  keywords: Record<string, number>;
  updatedAt: number;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were',
  'have', 'has', 'had', 'not', 'but', 'you', 'your', 'all', 'can', 'will',
  'into', 'about', 'new', 'news', 'notice', 'update', 'nepal', 'online',
  'how', 'what', 'when', 'where', 'which', 'who', 'why', '2025', '2026', '2081', '2082', '2083',
]);

function readInterestProfile(): InterestProfile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { categories: {}, keywords: {}, updatedAt: Date.now() };
    const parsed = JSON.parse(raw) as Partial<InterestProfile>;
    return {
      categories: parsed.categories && typeof parsed.categories === 'object' ? parsed.categories : {},
      keywords: parsed.keywords && typeof parsed.keywords === 'object' ? parsed.keywords : {},
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return { categories: {}, keywords: {}, updatedAt: Date.now() };
  }
}

function writeInterestProfile(profile: InterestProfile): void {
  try {
    const trimTop = (record: Record<string, number>, maxEntries: number) => {
      const sorted = Object.entries(record)
        .filter(([, score]) => Number.isFinite(score) && score > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, maxEntries);
      return Object.fromEntries(sorted);
    };
    const compact: InterestProfile = {
      categories: trimTop(profile.categories, 30),
      keywords: trimTop(profile.keywords, 60),
      updatedAt: Date.now(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore storage quota errors
  }
}

function extractTitleTokens(title: string): string[] {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
}

export function recordArticleInterest(article: BlogArticle, weight = 1): void {
  const profile = readInterestProfile();
  const safeWeight = Math.max(1, Math.min(5, weight));

  for (const cat of article.categories || []) {
    if (cat?.id > 0) {
      const key = String(cat.id);
      profile.categories[key] = (profile.categories[key] || 0) + safeWeight * 2;
    }
  }

  for (const token of extractTitleTokens(article.title || '').slice(0, 8)) {
    profile.keywords[token] = (profile.keywords[token] || 0) + safeWeight;
  }

  writeInterestProfile(profile);
}

export function rankRelatedByInterests(
  target: BlogArticle,
  candidates: BlogArticle[]
): BlogArticle[] {
  const profile = readInterestProfile();
  const targetCatIds = new Set((target.categories || []).map((c) => c.id));
  const targetTokens = new Set(extractTitleTokens(target.title || ''));
  const nowMs = Date.now();

  const seen = new Set<number>();
  const unique = candidates.filter((c) => {
    if (!c || c.id === target.id || seen.has(c.id)) return false;
    seen.add(c.id);
    return true;
  });

  return unique
    .map((candidate) => {
      let score = 0;

      // 1. Direct category similarity with the currently viewed content
      for (const cat of candidate.categories || []) {
        if (targetCatIds.has(cat.id)) {
          score += 22;
        }
        // 2. Accumulated user interest in this category
        const interestCatScore = profile.categories[String(cat.id)] || 0;
        score += Math.min(35, interestCatScore * 2.5);
      }

      // 3. Title keyword match with current article & user interest history
      const tokens = extractTitleTokens(candidate.title || '');
      for (const tok of tokens) {
        if (targetTokens.has(tok)) score += 6;
        const interestTok = profile.keywords[tok] || 0;
        if (interestTok > 0) score += Math.min(12, interestTok * 1.5);
      }

      // 4. Recency gentle boost (articles from last 30 days)
      const pubMs = Date.parse(candidate.date || '');
      if (!Number.isNaN(pubMs)) {
        const ageDays = Math.max(0, (nowMs - pubMs) / (1000 * 60 * 60 * 24));
        score += Math.max(0, 8 - ageDays * 0.25);
      }

      return { candidate, score };
    })
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.candidate);
}
