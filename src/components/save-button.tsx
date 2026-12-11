'use client'

import { useEffect, useState } from 'react'
import { useLocale } from '@/lib/use-locale'
import { localizedPath } from '@/lib/locale-path'

export default function SaveButton({
  promptId,
  initialSaved = false,
  label = 'Save',
  showLabel = false,
  requireLogin = 'لطفا ابتدا وارد شوید',
}: {
  promptId: string
  initialSaved?: boolean
  initialCount?: number
  label?: string
  showLabel?: boolean
  requireLogin?: string
}) {
  const locale = useLocale()
  const [saved, setSaved] = useState(initialSaved)

  useEffect(() => {
    setSaved(initialSaved)
  }, [initialSaved])

  const toggle = async (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const next = !saved
    setSaved(next)
    const res = await fetch('/api/saves', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ promptId, action: next ? 'save' : 'unsave' }),
    })
    if (res.status === 401) {
      alert(requireLogin)
      setSaved(!next)
      window.location.href = localizedPath(locale, '/login')
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={locale === 'en' ? 'Save prompt' : 'ذخیره پرامپت'}
      title={locale === 'en' ? 'Save prompt' : 'ذخیره پرامپت'}
      className={`group ${showLabel ? 'inline-flex min-h-11 items-center gap-2 rounded-xl px-3' : 'grid h-11 w-11 place-items-center rounded-full'} border text-[var(--bronze-text)] transition-colors hover:border-[var(--bronze-soft)] hover:bg-[rgba(184,151,90,0.1)] active:scale-[0.98] ${
        saved
          ? 'border-[var(--bronze-soft)] bg-[rgba(184,151,90,0.1)]'
          : 'border-[var(--line)] bg-[#110e0b]'
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        fill={saved ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="2"
        className="h-5 w-5 transition-transform duration-200 group-hover:scale-110"
      >
        <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
      </svg>
      {showLabel && <span className="text-sm font-medium">{label}</span>}
    </button>
  )
}