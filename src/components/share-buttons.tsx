'use client'

import { useState } from 'react'

export default function ShareButtons({
  title,
  desc,
  locale = 'fa',
  vertical = false,
  showLabels = false,
}: {
  title: string
  desc: string
  locale?: 'fa' | 'en'
  vertical?: boolean
  showLabels?: boolean
}) {
  const [copied, setCopied] = useState(false)

  const share = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title, text: desc, url: window.location.href })
      } catch {}
    } else {
      copy()
    }
  }

  const copy = () => {
    if (typeof navigator !== 'undefined') {
      navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  return (
    <div className={`flex items-center gap-2 ${vertical ? 'flex-col' : ''}`}>
      <button
        type="button"
        onClick={share}
        aria-label={locale === 'en' ? 'Share' : 'اشتراک‌گذاری'}
        title={locale === 'en' ? 'Share' : 'اشتراک‌گذاری'}
        className={`group ${showLabels ? 'inline-flex min-h-11 items-center gap-2 rounded-xl px-3' : 'grid h-11 w-11 place-items-center rounded-full'} border border-[var(--line)] bg-[#110e0b] text-[var(--bronze-text)] transition-colors hover:border-[var(--bronze-soft)] hover:bg-[rgba(184,151,90,0.1)] active:scale-[0.98]`}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5 transition-transform duration-200 group-hover:scale-110">
          <circle cx="18" cy="5" r="3" />
          <circle cx="6" cy="12" r="3" />
          <circle cx="18" cy="19" r="3" />
          <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
          <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
        </svg>
        {showLabels && <span className="text-sm font-medium">{locale === 'en' ? 'Share' : 'اشتراک‌گذاری'}</span>}
      </button>

      <button
        type="button"
        onClick={copy}
        aria-label={locale === 'en' ? 'Copy link' : 'کپی لینک'}
        title={copied ? (locale === 'en' ? 'Copied' : 'کپی شد') : (locale === 'en' ? 'Copy link' : 'کپی لینک')}
        className={`group ${showLabels ? 'inline-flex min-h-11 items-center gap-2 rounded-xl px-3' : 'grid h-11 w-11 place-items-center rounded-full'} border border-[var(--line)] bg-[#110e0b] text-[var(--bronze-text)] transition-colors hover:border-[var(--bronze-soft)] hover:bg-[rgba(184,151,90,0.1)] active:scale-[0.98]`}
      >
        {copied ? (
          <span className="text-base font-extrabold">✓</span>
        ) : (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5 transition-transform duration-200 group-hover:scale-110">
            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
            <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
          </svg>
        )}
        {showLabels && <span className="text-sm font-medium">{copied ? (locale === 'en' ? 'Copied' : 'کپی شد') : (locale === 'en' ? 'Copy link' : 'کپی لینک')}</span>}
      </button>
    </div>
  )
}