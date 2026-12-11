'use client'

import { useState } from 'react'

export default function CopyButton({ 
  text, 
  label, 
  copiedLabel 
}: { 
  text: string
  label: string
  copiedLabel: string
}) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      
      // فعال‌سازی لرزش فیدبک لمسی روی موبایل
      if (typeof window !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate([18, 30, 24])
      }

      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Fallback در صورت مسدود بودن کلیپ‌بورد مدرن
      const textarea = document.createElement('textarea')
      textarea.value = text
      document.body.appendChild(textarea)
      textarea.select()
      document.execCommand('copy')
      document.body.removeChild(textarea)

      if (typeof window !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(25)
      }

      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  return (
    <button
      onClick={handleCopy}
      type="button"
      className={`relative inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold tracking-wide transition-colors ${
        copied
          ? 'border border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
          : 'border border-line bg-[#14110d] text-[var(--bronze-text)] hover:border-[var(--bronze-soft)] hover:bg-[rgba(184,151,90,0.1)]'
      }`}
    >
      <span className="text-sm">{copied ? '✓' : '📋'}</span>
      <span>{copied ? copiedLabel : label}</span>
    </button>
  )
}
