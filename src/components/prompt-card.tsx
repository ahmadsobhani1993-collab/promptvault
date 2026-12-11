import Link from 'next/link'
import { getImageUrl } from '@/lib/image-utils'
import type { Locale } from '@/lib/i18n'
import { getPromptTypeLabel } from '@/lib/data'
import { L } from '@/lib/l'
import { localizedPath } from '@/lib/locale-path'
import SafeImg from '@/components/safe-img'
import { localizePromptTags } from '@/lib/tag-vocabulary'

type PromptItem = {
  slug: string
  titleFa: string
  titleEn: string
  img: string
  model: string
  type: string
  tagsFa?: string[]
  tagsEn?: string[]
  likes?: number
  saves?: number
  views?: number
  stars?: number
}

function fmt(n: number) {
  if (n >= 1000) return (n / 1000).toFixed(1).replace('.0', '') + 'K'
  return String(n)
}

export default function PromptCard(props: {
  item?: PromptItem
  prompt?: PromptItem
  locale?: Locale
  cornerTags?: string[]
  isNew?: boolean
  hideStats?: boolean
}) {
  const item = props?.item || props?.prompt || ({} as PromptItem)
  const locale: Locale = props?.locale || 'fa'
  const tags = localizePromptTags(item.tagsFa, item.tagsEn, locale)

  return (
    <article className="content-card rounded-2xl bg-[#14110d] p-3">
      <Link href={localizedPath(locale, '/prompts/' + (item.slug || ''))} prefetch={false} className="block">
        <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-surface/60">
          <SafeImg
            src={getImageUrl(item.img)}
            alt={L(locale, item.titleFa || '', item.titleEn || '')}
            className="h-full w-full object-cover"
            loading="lazy"
            sizes="(max-width: 640px) 50vw, (max-width: 768px) 45vw, (max-width: 1280px) 30vw, 240px"
          />
          <span className="absolute right-2 top-2 rounded-full bg-[var(--bronze)] px-2.5 py-0.5 text-[10px] font-bold text-[#15110b]">
            {item.model || 'AI'}
          </span>
          {props.isNew && (
            <span className="absolute left-2 top-2 rounded-full bg-[#a8473a] px-2 py-0.5 text-[10px] font-bold text-[#fff8f2]">
              NEW
            </span>
          )}
        </div>

        <div className="mt-3">
          <h3 className="line-clamp-1 text-sm font-bold text-zinc-100 hover:text-[var(--bronze-text)] transition-colors">
            {L(locale, item.titleFa || 'بدون عنوان', item.titleEn || 'Untitled')}
          </h3>
          <p className="mt-1 line-clamp-1 text-xs text-zinc-400">
            {tags.length > 0
              ? tags.slice(0, 3).join(' • ')
              : L(locale, 'هوش مصنوعی', 'AI')}
          </p>
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-line/40 pt-2 text-[11px] text-zinc-400 font-mono">
          <span className="font-sans text-zinc-400">{getPromptTypeLabel(item.type, locale)}</span>
          {!props.hideStats && (
            <div className="flex items-center gap-2">
              <span>👁 {fmt(Number(item.views) || 0)}</span>
              <span>❤ {fmt(Number(item.likes) || 0)}</span>
            </div>
          )}
        </div>
      </Link>
    </article>
  )
}