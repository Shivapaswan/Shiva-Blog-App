import { useEffect, useState } from 'react';
import { ArrowRight, Bell, BookOpen, Briefcase, CheckCircle2 } from 'lucide-react';

interface SplashOnboardingProps {
  mode: 'splash' | 'onboarding';
  onFinishSplash: () => void;
  onCompleteOnboarding: () => void;
}

const SLIDES = [
  {
    icon: BookOpen,
    title: 'Education News & Exam Alerts',
    description:
      'Stay updated with official SEE, NEB, university schedules, and exam notices directly from shivapaswan.com.np.',
  },
  {
    icon: Briefcase,
    title: 'Lok Sewa & Banking Vacancies',
    description:
      'Browse government, public service, bank, and NGO vacancies with clear deadlines, qualifications, and official application links.',
  },
  {
    icon: Bell,
    title: 'Offline Reading & Instant Alerts',
    description:
      'Save articles with cached images to read without internet, and choose the exact notification topics you care about.',
  },
];

export function SplashOnboarding({
  mode,
  onFinishSplash,
  onCompleteOnboarding,
}: SplashOnboardingProps) {
  const [slideIndex, setSlideIndex] = useState(0);

  useEffect(() => {
    if (mode !== 'splash') return;
    const timer = setTimeout(onFinishSplash, 900);
    return () => clearTimeout(timer);
  }, [mode, onFinishSplash]);

  if (mode === 'splash') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-white dark:bg-slate-950 p-6 text-center">
        <div className="space-y-5 max-w-xs">
          <img
            src="/assets/aistudio/Shiva_Blog_Official_Logo_896483b4.png"
            alt="Shiva Blog logo"
            referrerPolicy="no-referrer"
            className="w-28 h-28 rounded-full mx-auto shadow-lg object-contain bg-white p-0.5"
          />
          <div className="space-y-1">
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Shiva Blog
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Nepal Education, Results & Careers
            </p>
          </div>
          <button
            type="button"
            onClick={onFinishSplash}
            className="min-h-[44px] px-5 py-2 rounded-xl text-xs font-semibold text-orange-700 dark:text-orange-400 hover:underline"
          >
            Continue
          </button>
        </div>
      </div>
    );
  }

  const current = SLIDES[slideIndex];
  const Icon = current.icon;
  const isLast = slideIndex === SLIDES.length - 1;

  return (
    <div className="min-h-screen flex flex-col justify-between bg-white dark:bg-slate-950 p-6 sm:p-10 max-w-xl mx-auto">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <img
            src="/assets/aistudio/Shiva_Blog_Official_Logo_896483b4.png"
            alt="Shiva Blog logo"
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded-full object-contain bg-white"
          />
          <span className="font-bold text-slate-900 dark:text-white">Shiva Blog</span>
        </div>
        <button
          type="button"
          onClick={onCompleteOnboarding}
          className="min-h-[44px] px-3 text-sm font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
        >
          Skip
        </button>
      </div>

      <div className="py-10 text-center space-y-6">
        <div className="w-20 h-20 rounded-3xl bg-orange-50 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-900 text-orange-700 dark:text-orange-400 flex items-center justify-center mx-auto">
          <Icon className="w-10 h-10" />
        </div>
        <div className="space-y-3">
          <h2
            className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight"
            style={{ textWrap: 'balance' }}
          >
            {current.title}
          </h2>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-md mx-auto">
            {current.description}
          </p>
        </div>

        <div className="flex items-center justify-center gap-2 pt-2">
          {SLIDES.map((s, idx) => (
            <button
              key={s.title}
              type="button"
              onClick={() => setSlideIndex(idx)}
              aria-label={`Slide ${idx + 1}`}
              className={`h-2 rounded-full transition-all ${
                idx === slideIndex
                  ? 'w-7 bg-[#d1881f]'
                  : 'w-2 bg-slate-200 dark:bg-slate-800'
              }`}
            />
          ))}
        </div>
      </div>

      <div className="flex items-center gap-3">
        {slideIndex > 0 && (
          <button
            type="button"
            onClick={() => setSlideIndex((i) => Math.max(0, i - 1))}
            className="min-h-[48px] px-5 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-semibold text-slate-700 dark:text-slate-200"
          >
            Back
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            if (isLast) onCompleteOnboarding();
            else setSlideIndex((i) => i + 1);
          }}
          className="flex-1 min-h-[48px] px-6 rounded-xl bg-[#d1881f] hover:bg-[#bc7817] text-slate-950 text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
        >
          <span>{isLast ? 'Get Started' : 'Next'}</span>
          {isLast ? <CheckCircle2 className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
}
