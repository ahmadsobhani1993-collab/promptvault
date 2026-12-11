'use client'

import Link from 'next/link'
import { L } from '@/lib/l'
import { useLocale } from '@/lib/use-locale'
import PWAInstallButton from '@/components/pwa-install-button'
import { localizedPath } from '@/lib/locale-path'

export default function Footer() {
  const locale = useLocale()

  return (
    <footer className="divider-top bg-[#0a0805] text-ink">
      <div className="container-app py-12">
        <div className="grid gap-10 md:grid-cols-4">
          <div className="space-y-4">
            <h3 className="font-display text-xl font-extrabold text-gold-bright tracking-wide">PromptsFA</h3>
            <p className="text-sm text-ink-muted leading-relaxed">
              {L(locale, 'هزاران پرامپت حرفه‌ای هوش مصنوعی به فارسی و انگلیسی همراه با ابزارهای تولید محتوا.', 'Thousands of professional AI prompts in Persian and English with creative workflows.')}
            </p>
            <div className="pt-2">
              <a href="https://finsoph.ir" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-xl border border-gold/40 bg-gold/5 px-3 py-2 text-xs font-medium text-gold transition-colors hover:border-gold hover:bg-gold/15">
                <span>🌐 {L(locale, 'به وبسایت فینسوف هم سر بزنید', 'Visit Finsoph Website')}</span>
                <span className="text-[10px] opacity-70">finsoph.ir</span>
              </a>
            </div>
          </div>
          <div>
            <h4 className="font-display text-sm font-bold text-ink">{L(locale, 'لینک‌های سریع', 'Quick Links')}</h4>
            <nav className="mt-4 flex flex-col gap-2.5 text-sm text-ink-muted">
              <Link href={localizedPath(locale, '/explore')} prefetch={false} className="transition-colors hover:text-gold-bright">{L(locale, 'کاوش پرامپت‌ها', 'Explore')}</Link>
              <Link href={localizedPath(locale, '/categories')} prefetch={false} className="transition-colors hover:text-gold-bright">{L(locale, 'دسته‌بندی‌ها', 'Categories')}</Link>
              <Link href={localizedPath(locale, '/blog')} prefetch={false} className="transition-colors hover:text-gold-bright">{L(locale, 'وبلاگ و آموزش', 'Blog')}</Link>
              <Link href={localizedPath(locale, '/news')} prefetch={false} className="transition-colors hover:text-gold-bright">{L(locale, 'اخبار هوش مصنوعی', 'AI news')}</Link>
              <Link href={localizedPath(locale, '/subtitle')} prefetch={false} className="transition-colors hover:text-gold-bright">{L(locale, 'استودیو زیرنویس', 'Subtitle Studio')}</Link>
            </nav>
          </div>
          <div>
            <h4 className="font-display text-sm font-bold text-ink">{L(locale, 'ارتباط با ما', 'Community')}</h4>
            <div className="mt-4 flex flex-col gap-2.5 text-sm">
              <a href="https://t.me/prompts_fa" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-ink-muted transition-colors hover:text-gold-bright">
                <span className="text-gold">✈️</span>
                <span>{L(locale, 'کانال تلگرام', 'Telegram')}: <span dir="ltr" className="font-mono text-xs text-gold">@prompts_fa</span></span>
              </a>
              <a href="https://instagram.com/prompts_fa" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-ink-muted transition-colors hover:text-gold-bright">
                <span className="text-gold">📸</span>
                <span>{L(locale, 'اینستاگرام', 'Instagram')}: <span dir="ltr" className="font-mono text-xs text-gold">@prompts_fa</span></span>
              </a>
            </div>
          </div>
          <div>
            <h4 className="font-display text-sm font-bold text-ink">{L(locale, 'نصب اپلیکیشن', 'Install App')}</h4>
            <p className="mt-4 text-sm text-ink-muted leading-relaxed">{L(locale, 'برای دسترسی سریع‌تر و تجربه کاربری روان‌تر، اپلیکیشن را نصب کنید.', 'Install the web app for faster access and optimized experience.')}</p>
            <div className="mt-4"><PWAInstallButton /></div>
          </div>
        </div>
        <div className="mt-10 flex flex-wrap items-center justify-between gap-4 pt-6 text-xs text-ink-muted">
          <p>© {new Date().getFullYear()} PromptsFA. {L(locale, 'تمامی حقوق محفوظ است.', 'All rights reserved.')}</p>
          <button
            type="button"
            aria-label={L(locale, 'بازگشت به بالا', 'Back to top')}
            onClick={() => window.scrollTo({
              top: 0,
              behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
            })}
            className="grid h-10 w-10 place-items-center rounded-full border border-[var(--bronze-soft)] text-[var(--bronze-text)] transition-colors hover:bg-[rgba(184,151,90,0.1)]"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
              <path d="m6 14 6-6 6 6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </div>
    </footer>
  )
}