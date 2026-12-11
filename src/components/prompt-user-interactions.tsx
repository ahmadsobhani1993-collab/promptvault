'use client'

import PromptReveal from '@/components/prompt-reveal'
import { L } from '@/lib/l'
import type { Locale } from '@/lib/i18n'

export default function PromptUserInteractions({
  slug,
  locale,
}: {
  slug: string
  locale: Locale
}) {
  return (
    <PromptReveal
      slug={slug}
      copyLabel={L(locale, 'کپی پرامپت', 'Copy Prompt')}
      copiedLabel={L(locale, 'کپی شد ✓', 'Copied ✓')}
      hint={L(locale, 'متن پرامپت پس از کپی نمایش داده می‌شود.', 'The prompt appears after you copy it.')}
      locale={locale}
    />
  )
}
