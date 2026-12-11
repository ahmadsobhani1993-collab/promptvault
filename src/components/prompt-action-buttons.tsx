'use client'

import { useEffect, useState } from 'react'
import RealLikeButton from '@/components/real-like-button'
import SaveButton from '@/components/save-button'
import ShareButtons from '@/components/share-buttons'
import { L } from '@/lib/l'
import { hasLoginHint } from '@/lib/login-hint'
import type { Locale } from '@/lib/i18n'

interface PromptActionButtonsProps {
  promptId: string
  slug: string
  initialLikes: number
  initialSaves: number
  pageHeading: string
  desc: string
  locale: Locale
  variant?: 'icon' | 'inline'
}

export default function PromptActionButtons({
  promptId,
  slug,
  initialLikes,
  initialSaves,
  pageHeading,
  desc,
  locale,
  variant = 'icon',
}: PromptActionButtonsProps) {
  const [liked, setLiked] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (!hasLoginHint()) return

    let isMounted = true
    async function checkUserStatus() {
      try {
        const res = await fetch(`/api/prompts/${slug}/user-status`)
        if (!res.ok) {
          throw new Error(`Could not load prompt status (${res.status})`)
        }
        const data = await res.json()
        if (isMounted) {
          setLiked(data.liked)
          setSaved(data.saved)
        }
      } catch (error) {
        console.error('Error fetching user status:', error)
      }
    }

    void checkUserStatus()
    return () => {
      isMounted = false
    }
  }, [slug])

  return (
    <div className={variant === 'inline' ? 'flex flex-wrap gap-2' : 'flex flex-col items-center gap-2 rounded-2xl border border-line bg-[#110e0b] p-2'}>
      <RealLikeButton
        promptId={promptId}
        initialLiked={liked}
        initialCount={initialLikes}
        label={L(locale, 'پسند', 'likes')}
        showLabel={variant === 'inline'}
        requireLogin={L(locale, 'برای لایک کردن ابتدا وارد شو', 'Login to like')}
      />
      <SaveButton
        promptId={promptId}
        initialSaved={saved}
        initialCount={initialSaves}
        label={L(locale, 'ذخیره', 'saves')}
        showLabel={variant === 'inline'}
        requireLogin={L(locale, 'برای ذخیره کردن ابتدا وارد شو', 'Login to save')}
      />
      {variant === 'icon' && <span className="my-0.5 h-px w-7 bg-line" aria-hidden="true" />}
      <ShareButtons title={pageHeading} desc={desc} locale={locale} vertical={variant === 'icon'} showLabels={variant === 'inline'} />
    </div>
  )
}
