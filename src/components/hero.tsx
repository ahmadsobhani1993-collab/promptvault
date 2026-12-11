import Link from 'next/link'
import type { Locale } from '@/lib/i18n'
import { localizedPath } from '@/lib/locale-path'
import HeroSearchPlaceholder from '@/components/hero-search-placeholder'
import HeroParallax from '@/components/hero-parallax'

export default function Hero({
  locale,
  label,
  title,
  placeholder,
  chips,
}: {
  locale: Locale
  label: string
  title: string
  placeholder: string
  chips: { fa: string; en: string; href: string }[]
}) {
  return (
    <HeroParallax className="hero-stage relative flex min-h-[75vh] items-center justify-center overflow-hidden px-4 py-20 md:min-h-[85vh] md:py-24">
      <div aria-hidden="true" className="hero-wordmark hero-depth-far">پرامپت</div>
      <svg
        aria-hidden="true"
        className="hero-orbits hero-depth-far"
        viewBox="0 0 1200 760"
        fill="none"
        preserveAspectRatio="xMidYMid meet"
      >
        <g transform="rotate(-16 600 380)">
          <ellipse cx="600" cy="380" rx="300" ry="155" stroke="var(--bronze)" strokeOpacity=".16" />
          <ellipse cx="600" cy="380" rx="430" ry="225" stroke="var(--bronze)" strokeOpacity=".19" strokeDasharray="2 8" />
          <ellipse cx="600" cy="380" rx="565" ry="295" stroke="var(--bronze)" strokeOpacity=".22" />
          <circle r="2" fill="var(--ink)" className="hero-orbit-dot">
            <animateMotion
              dur="70s"
              repeatCount="indefinite"
              path="M 300 380 a 300 155 0 1 0 600 0 a 300 155 0 1 0 -600 0"
            />
          </circle>
          <circle r="1.8" fill="var(--ink)" className="hero-orbit-dot">
            <animateMotion
              dur="110s"
              repeatCount="indefinite"
              path="M 35 380 a 565 295 0 1 1 1130 0 a 565 295 0 1 1 -1130 0"
            />
          </circle>
        </g>
      </svg>

      <div aria-hidden="true" className="hero-ruler hero-ruler-left" />
      <div aria-hidden="true" className="hero-ruler hero-ruler-right" />
      <span aria-hidden="true" className="hero-micro-label hero-micro-top-left">PROMPT / 01</span>
      <span aria-hidden="true" className="hero-micro-label hero-micro-top-right">IDEAS → OUTPUT</span>
      <span aria-hidden="true" className="hero-micro-label hero-micro-bottom-left">AI / STUDIO</span>
      <span aria-hidden="true" className="hero-micro-label hero-micro-bottom-right">CURATED / LIBRARY</span>
      <div aria-hidden="true" className="hero-horizon hero-depth-near" />

      <div className="container-app relative z-10 text-center">
        <p className="mx-auto w-fit rounded-full border border-[var(--bronze-soft)] bg-black/40 px-4 py-2 text-xs font-medium text-[var(--bronze)] anim-fade-up">{label}</p>
        <h1 className="title-solid anim-fade-up mx-auto mt-6 max-w-4xl font-display text-3xl font-extrabold leading-[1.65] tracking-tight sm:text-5xl md:text-6xl" style={{ animationDelay: '120ms' }}>
          {title}
        </h1>
        <form action={localizedPath(locale, '/explore')} className="anim-fade-up mx-auto mt-8 w-full max-w-2xl" style={{ animationDelay: '240ms' }}>
          <div className="hero-search-glass relative flex items-center gap-2 rounded-2xl border p-2 backdrop-blur-[10px] transition sm:rounded-full sm:p-2.5">
            <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="ms-2 h-5 w-5 shrink-0 text-[var(--bronze)]">
              <circle cx="11" cy="11" r="7.5" />
              <path d="m16.5 16.5 4 4" />
            </svg>
            <HeroSearchPlaceholder
              locale={locale}
              fallback={placeholder}
              ariaLabel={locale === 'fa' ? 'جستجوی پرامپت' : 'Search prompts'}
              className="min-w-0 flex-1 bg-transparent px-1 py-3 text-sm text-stone-100 outline-none placeholder:text-stone-400 sm:text-base"
            />
            <button type="submit" className="shrink-0 rounded-xl bg-[var(--bronze)] px-5 py-3 text-sm font-bold text-[#15110b] transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bronze-soft)] sm:rounded-full sm:px-7">
              {locale === 'fa' ? 'جستجو' : 'Search'}
            </button>
          </div>
        </form>

        <div className="hero-category-scroll anim-fade-up mt-6 flex snap-x snap-mandatory justify-start gap-2 overflow-x-auto px-1 pb-2 sm:flex-wrap sm:justify-center sm:overflow-visible" style={{ animationDelay: '360ms' }}>
          {chips.map((c) => (
            <Link
              key={c.href}
              href={localizedPath(locale, c.href)}
              className="shrink-0 snap-start rounded-full border border-[var(--line)] bg-white/[0.035] px-3 py-1.5 text-xs text-stone-200 transition-all hover:border-[var(--bronze-soft)] hover:bg-white/[0.07] sm:px-4"
            >
              {locale === 'fa' ? c.fa : c.en}
            </Link>
          ))}
        </div>
      </div>
      <a href="#trending" aria-label={locale === 'fa' ? 'رفتن به پرامپت‌های داغ' : 'Scroll to trending prompts'} className="hero-scroll-cue absolute bottom-5 left-1/2 z-10 grid h-10 w-10 -translate-x-1/2 place-items-center text-[var(--bronze)]/75 transition hover:text-[var(--bronze)]">
        <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-6 w-6">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </a>
    </HeroParallax>
  )
}
