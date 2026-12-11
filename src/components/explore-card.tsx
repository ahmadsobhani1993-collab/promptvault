import Link from 'next/link'
import SafeImg from '@/components/safe-img'
import { getImageUrl } from '@/lib/image-utils'
import type { Locale } from '@/lib/i18n'
import { L } from '@/lib/data'
import { localizedPath } from '@/lib/locale-path'

type P = {
  slug: string
  titleFa: string
  titleEn: string
  img: string
  model: string
  type: string
  tagsFa: string[]
  tagsEn: string[]
  likes: number
  saves: number
  views: number
  stars: number
}

// فیکس: undefined/NaN → 0
const fmt = (n: number) => {
  const v = Number.isFinite(n) ? n : 0
  return v >= 1000 ? (v / 1000).toFixed(1).replace('.0', '') + 'K' : String(v)
}

export default function ExploreCard({ item, locale, bookmark }: { item: P; locale: Locale; bookmark: React.ReactNode }) {
  return (
    <article className="content-card group relative flex flex-col overflow-hidden rounded-xl bg-elevated">
      <div className="group relative aspect-square">
        <Link href={localizedPath(locale, '/prompts/' + item.slug)} className="block h-full overflow-hidden">
          <SafeImg
            src={getImageUrl(item.img)}
            alt={L(locale, item.titleFa, item.titleEn)}
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, (max-width: 1280px) 33vw, 25vw"
          />
        </Link>
        <div
          className={`absolute top-1/2 z-10 -translate-y-1/2 transition-all duration-300 ease-out max-md:translate-x-0 max-md:opacity-100 ${
            locale === 'en'
              ? 'left-2 -translate-x-3 opacity-0 group-hover:translate-x-0 group-hover:opacity-100 group-focus-within:translate-x-0 group-focus-within:opacity-100'
              : 'right-2 translate-x-3 opacity-0 group-hover:translate-x-0 group-hover:opacity-100 group-focus-within:translate-x-0 group-focus-within:opacity-100'
          }`}
        >
          {bookmark}
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-2 p-3">
        <Link href={localizedPath(locale, '/prompts/' + item.slug)}>
          <h3 className="line-clamp-2 text-sm font-semibold leading-snug text-ink transition-colors group-hover:text-gold-bright">
            {L(locale, item.titleFa, item.titleEn)}
          </h3>
        </Link>
        <span className="text-[10px] font-medium uppercase tracking-wider text-ink-faint">{item.model}</span>
      </div>

      <div className="flex items-center gap-3 border-t border-line px-3 py-2 text-[10px] text-ink-muted">
        <span title={L(locale, 'بازدید', 'Views')}>👤 {fmt(item.views)}</span>
        <span title={L(locale, 'پسند', 'Likes')}>♡ {fmt(item.likes)}</span>
        <span title={L(locale, 'ذخیره', 'Saves')}>⌂ {fmt(item.saves)}</span>
      </div>
    </article>
  )
}
