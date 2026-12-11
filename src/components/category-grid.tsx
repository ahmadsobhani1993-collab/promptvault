'use client'

import Link from 'next/link'
import CategoryIcon from '@/components/category-icon'
import type { Locale } from '@/lib/i18n'
import { localizedPath } from '@/lib/locale-path'

export default function CategoryGrid({
  items,
  locale,
}: {
  items: { slug: string; icon: string; label: string }[]
  locale: Locale
}) {
  return (
    <div className="mt-10 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
      {items.map((c) => (
        <Link
          key={c.slug}
          href={localizedPath(locale, '/categories/' + c.slug)}
          className="category-tile flex flex-col items-center gap-3 rounded-2xl py-7"
        >
          <div className="category-tile-icon">
            <CategoryIcon name={c.icon} />
          </div>
          <span className="text-sm font-bold">{c.label}</span>
        </Link>
      ))}
    </div>
  )
}
