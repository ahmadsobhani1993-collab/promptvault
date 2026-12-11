import { notFound } from 'next/navigation'
import { type Locale } from '@/lib/i18n'
import type { Prisma } from '@prisma/client'
import { getCategories, L } from '@/lib/data'
import { getRequestLocale } from '@/lib/request-locale'
import { prisma } from '@/lib/db'
import ExploreClient from '@/components/explore/ExploreClient'
import CategoryIcon from '@/components/category-icon'
import { TAG_VOCAB } from '@/lib/tag-vocabulary'

export const dynamic = 'force-dynamic'
const PAGE_SIZE = 20

export default async function CategoryDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | undefined>>
}) {
  const { slug } = await params
  const sp = await searchParams
  const locale: Locale = await getRequestLocale()

  const categories = await getCategories()
  const cat = categories.find((c) => c.slug === slug)
  if (!cat) notFound()

  const where: any = { status: 'PUBLISHED', category: { slug } }
  if (['IMAGE', 'VIDEO', 'TEXT', 'CODE', 'AUDIO'].includes(sp.type ?? '')) {
    where.type = sp.type
  }
  if (sp.sub) where.sub = { slug: sp.sub }
  if (sp.model) where.model = sp.model
  const tags = (sp.tags ?? '').split(',').filter(Boolean)
  if (tags.length) where.tagsFa = { hasSome: tags }
  if (sp.q) {
    where.OR = [
      { titleFa: { contains: sp.q, mode: 'insensitive' } },
      { titleEn: { contains: sp.q, mode: 'insensitive' } },
    ]
  }

  const sort = sp.sort === 'likes' ? 'likes' : sp.sort === 'views' ? 'views' : 'newest'
  const orderBy: Prisma.PromptOrderByWithRelationInput =
    sort === 'likes' ? { likes: 'desc' } : sort === 'views' ? { views: 'desc' } : { createdAt: 'desc' }

  const [rows, total, models, tagRows] = await Promise.all([
    prisma.prompt.findMany({ where, orderBy, take: PAGE_SIZE, include: { sub: true } }),
    prisma.prompt.count({ where }),
    prisma.prompt.findMany({ where: { status: 'PUBLISHED', category: { slug } }, select: { model: true }, distinct: ['model'] }),
    prisma.prompt.findMany({ where: { status: 'PUBLISHED', category: { slug } }, select: { tagsFa: true } }),
  ])

  const freq: Record<string, number> = {}
  for (const r of tagRows) for (const t of r.tagsFa) freq[t] = (freq[t] ?? 0) + 1
  const tagList = Object.entries(freq).sort((a, b) => b[1] - a[1]).map(([tag, count]) => ({
    tag: locale === 'en' ? TAG_VOCAB.find((item) => item.fa === tag)?.en ?? tag : tag,
    value: tag,
    count,
  }))

  return (
    <>
      <section className="container-app pt-10">
        <div className="flex items-center gap-5">
          <div className="category-tile-icon grid shrink-0 place-items-center rounded-2xl border border-[var(--line)] bg-white/[0.025] p-4">
            <CategoryIcon name={cat.icon} />
          </div>
          <div>
            <h1 className="font-display text-3xl font-extrabold tracking-tight">{L(locale, cat.nameFa, cat.nameEn)}</h1>
            <p className="mt-2 text-sm text-ink-muted">{L(locale, cat.descFa, cat.descEn)}</p>
          </div>
        </div>
      </section>
      <ExploreClient
        initial={rows}
        initialTotal={total}
        locale={locale}
        basePath={process.env.NEXT_PUBLIC_APP_URL ?? ''}
        initialActive={{ q: sp.q ?? '', type: sp.type ?? '', sub: sp.sub ?? '', model: sp.model ?? '', tags, sort }}
        categorySlug={slug}
        filters={{ subs: cat.subs, models: models.map((m) => m.model), tags: tagList }}
      />
    </>
  )
}
