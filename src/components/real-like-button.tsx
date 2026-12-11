'use client'

import { useEffect, useState, useTransition } from 'react'
import { useLocale } from '@/lib/use-locale'
import { localizedPath } from '@/lib/locale-path'

export default function RealLikeButton({
  promptId,
  initialLiked = false,
  initialCount = 0,
  label = 'Like',
  showLabel = false,
  requireLogin = 'لطفاً وارد شوید',
}: {
  promptId: string
  initialLiked?: boolean
  initialCount?: number
  label?: string
  showLabel?: boolean
  requireLogin?: string
}) {
  const locale = useLocale()
  const [liked, setLiked] = useState(initialLiked)
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    setLiked(initialLiked)
  }, [initialLiked])

  const toggle = async () => {
    const next = !liked
    setLiked(next)
    try {
      const res = await fetch('/api/likes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ promptId, action: next ? 'like' : 'unlike' }),
      })
      if (res.status === 401) {
        alert(requireLogin)
        setLiked(!next)
        window.location.href = localizedPath(locale, '/login')
      }
    } catch {
      setLiked(!next)
    }
  }

  return (
    <button
      type="button"
      onClick={() => startTransition(toggle)}
      disabled={pending}
      aria-label={locale === 'en' ? 'Like prompt' : 'پسندیدن پرامپت'}
      title={locale === 'en' ? 'Like' : 'پسندیدن'}
      className={`group ${showLabel ? 'inline-flex min-h-11 items-center gap-2 rounded-xl px-3' : 'grid h-11 w-11 place-items-center rounded-full'} border text-[var(--bronze-text)] transition-colors hover:border-[var(--bronze-soft)] hover:bg-[rgba(184,151,90,0.1)] active:scale-[0.98] disabled:opacity-60 ${
        liked
          ? 'border-[var(--bronze-soft)] bg-[rgba(184,151,90,0.1)]'
          : 'border-[var(--line)] bg-[#110e0b]'
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        fill={liked ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="2"
        className="h-5 w-5 transition-transform duration-200 group-hover:scale-110"
      >
        <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
      </svg>
      {showLabel && <span className="text-sm font-medium">{label}</span>}
    </button>
  )
}