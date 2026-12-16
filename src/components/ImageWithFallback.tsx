import { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';

interface ImageWithFallbackProps {
  src?: string;
  cachedSrc?: string;
  alt: string;
  className?: string;
  fallbackIndex?: number;
}

const FALLBACK_ASSETS = [
  '/src/assets/images/nepal_exam_desk_1797110298336.jpg',
  '/src/assets/images/kathmandu_campus_banner_1797110298644.jpg',
  '/src/assets/images/banking_career_editorial_1797110299145.jpg',
];

function toProxiedWpImage(url?: string): string {
  if (!url) return '';
  if (/^https:\/\/(www\.)?shivapaswan\.com\.np\/wp-content\//i.test(url)) {
    return `/api/media-proxy?url=${encodeURIComponent(url)}`;
  }
  return url;
}

export function ImageWithFallback({
  src,
  cachedSrc,
  alt,
  className = 'w-full h-full object-cover',
  fallbackIndex = 0,
}: ImageWithFallbackProps) {
  const [failedPrimary, setFailedPrimary] = useState(false);
  const [failedSecondary, setFailedSecondary] = useState(false);

  const primary = cachedSrc || toProxiedWpImage(src);

  useEffect(() => {
    setFailedPrimary(false);
    setFailedSecondary(false);
  }, [primary]);

  const fallbackAsset = FALLBACK_ASSETS[Math.abs(fallbackIndex) % FALLBACK_ASSETS.length];

  if (!primary && failedSecondary) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-orange-50 via-slate-100 to-orange-100 dark:from-slate-900 dark:via-slate-800 dark:to-orange-950/40 text-orange-700 dark:text-orange-400 p-4 text-center">
        <BookOpen className="w-8 h-8 mb-2 opacity-80" />
        <span className="text-xs font-medium text-slate-600 dark:text-slate-300 line-clamp-2 max-w-[16rem]">
          {alt}
        </span>
      </div>
    );
  }

  if (primary && !failedPrimary) {
    return (
      <img
        src={primary}
        alt={alt}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailedPrimary(true)}
        className={className}
      />
    );
  }

  if (!failedSecondary) {
    return (
      <img
        src={fallbackAsset}
        alt={alt}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailedSecondary(true)}
        className={className}
      />
    );
  }

  return (
    <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-orange-50 via-slate-100 to-orange-100 dark:from-slate-900 dark:via-slate-800 dark:to-orange-950/40 text-orange-700 dark:text-orange-400 p-4 text-center">
      <BookOpen className="w-8 h-8 mb-2 opacity-80" />
      <span className="text-xs font-medium text-slate-600 dark:text-slate-300 line-clamp-2 max-w-[16rem]">
        {alt}
      </span>
    </div>
  );
}
