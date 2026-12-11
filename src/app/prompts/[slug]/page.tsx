export const dynamic = "force-dynamic";
import Link from 'next/link'
import { getImageUrl } from '@/lib/image-utils'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { type Locale } from '@/lib/i18n'
import { getPromptForPage, getRelatedPrompts, getPromptTypeLabel } from '@/lib/data'
import { L } from '@/lib/l'
import { buildSeoTitle, generatePromptMetadata } from '@/lib/prompt-seo'
import { getRequestLocale } from '@/lib/request-locale'
import { prisma } from '@/lib/db'
import PromptCard from '@/components/prompt-card'
import SafeImg from '@/components/safe-img'
import RealCommentBox from '@/components/real-comment-box'
import PromptUserInteractions from '@/components/prompt-user-interactions'
import PromptActionButtons from '@/components/prompt-action-buttons'
import { localizedPath } from '@/lib/locale-path'

// ISR: rendered once, served from the CDN, regenerated at most once per day.
export const revalidate = 86400
export const dynamicParams = true


export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  return generatePromptMetadata(params, 'fa')
}

async function loadComments(promptId: string): Promise<any[]> {
  try {
    const raw = await prisma.comment.findMany({
      where: { promptId },
      orderBy: { createdAt: 'desc' },
      take: 20,
      // Only public fields: never ship the full user row (email etc.) to the client
      include: { user: { select: { id: true, name: true, image: true } } },
    })
    return raw.map((c: any) => {
      const { user, ...rest } = c
      return {
        ...rest,
        userId: rest.userId ?? user?.id ?? null,
        name: rest.name ?? user?.name ?? 'کاربر',
        image: rest.image ?? user?.image ?? null,
        createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : null,
        updatedAt: c.updatedAt ? new Date(c.updatedAt).toISOString() : null,
      }
    })
  } catch {
    return []
  }
}

export default async function PromptDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const locale: Locale = await getRequestLocale()

  if (!slug || typeof slug !== 'string') {
    return (
      <section className="container-app py-16 text-center">
        <h1 className="text-2xl font-bold text-red-500">{L(locale, 'پرامپت یافت نشد', 'Prompt not found')}</h1>
        <p className="mt-4 text-ink-muted">{L(locale, 'آدرس وارد شده معتبر نمی‌باشد.', 'The requested URL is invalid.')}</p>
        <Link href={localizedPath(locale, '/explore')} prefetch={false} className="btn-primary mt-6 inline-flex">{L(locale, 'بازگشت به کاوش', 'Back to Explore')}</Link>
      </section>
    )
  }

  const item = await getPromptForPage(slug)
  if (!item) notFound()

  const safeTagsFa = Array.isArray(item.tagsFa) ? item.tagsFa : []

  const [relatedAll, serializedComments] = await Promise.all([
    getRelatedPrompts(item.categoryId || '', slug, safeTagsFa).catch(() => []),
    loadComments(item.id),
  ])
  const related = Array.isArray(relatedAll) ? relatedAll.slice(0, 4) : []

  const desc = locale === 'en' ? item.descEn ?? '' : item.descFa ?? ''
  const usage = locale === 'en' ? item.usageEn ?? '' : item.usageFa ?? ''
  const pageHeading = locale === 'fa'
    ? buildSeoTitle(item.titleFa || '')
    : `${item.titleEn || 'AI prompt'} | PromptsFA`
  const categoryName = L(locale, item.category?.nameFa ?? '', item.category?.nameEn ?? '')
  const categorySlug = item.category?.slug
  const finalImgUrl = getImageUrl(item.img)

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    headline: pageHeading,
    // Prompt text is fetched on demand, so keep it out of page metadata.
    description: desc || pageHeading,
    image: finalImgUrl,
    datePublished: item.createdAt ? new Date(item.createdAt).toISOString() : undefined,
    author: { '@type': 'Organization', name: 'PromptsFA', url: 'https://promptsfa.ir' },
    publisher: {
      '@type': 'Organization',
      name: 'PromptsFA',
      logo: { '@type': 'ImageObject', url: 'https://promptsfa.ir/favicon.ico' },
    },
    inLanguage: locale === 'fa' ? 'fa-IR' : 'en-US',
    keywords: safeTagsFa.join(', '),
  }).replace(/</g, '\\u003c')

  return (
    <section className="container-app pb-28 pt-8 md:pb-12 md:pt-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />

      <nav aria-label={L(locale, 'مسیر صفحه', 'Breadcrumb')} className="mb-6 flex items-center gap-2 text-xs text-ink-muted">
        <Link href={localizedPath(locale, '/explore')} className="transition-colors hover:text-[var(--bronze-text)]">
          {L(locale, 'کاوش', 'Explore')}
        </Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page" className="line-clamp-1 text-[var(--ink)]">{pageHeading}</span>
      </nav>

      <div className="grid gap-8 lg:grid-cols-2 lg:gap-10">
        <figure className="relative aspect-[3/4] overflow-hidden rounded-2xl border border-line bg-[#14110d] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
          <SafeImg
            src={finalImgUrl}
            isDetail={true}
            alt={pageHeading}
            className="h-full w-full object-cover"
            fill
            sizes="(max-width: 1023px) calc(100vw - 2rem), (max-width: 1280px) 55vw, 640px"
            priority
          />
        </figure>

        <div className="min-w-0">
          <h1 className="font-display text-3xl font-extrabold leading-tight tracking-tight md:text-4xl">
            {pageHeading}
          </h1>

          <div className="flex flex-wrap items-center gap-2">
            {categoryName.trim() && categorySlug && (
              <Link href={localizedPath(locale, '/categories/' + categorySlug)} prefetch={false} className="gold-badge transition-colors hover:bg-gold/20">
                {categoryName}
              </Link>
            )}
            {item.sub && categorySlug && (
              <Link href={localizedPath(locale, '/categories/' + categorySlug + '?sub=' + item.sub.slug)} prefetch={false} className="badge transition-colors hover:border-gold/60 hover:text-gold-bright">
                {L(locale, item.sub.fa, item.sub.en)}
              </Link>
            )}
            <span className="badge">{getPromptTypeLabel(item.type, locale)}</span>
            {item.model?.trim() && <span className="badge">{item.model}</span>}
          </div>

          {item.user?.name && (
            <div className="mt-5 flex items-center gap-3">
              {item.user.image ? (
                <img src={item.user.image} alt="" className="h-8 w-8 rounded-full" />
              ) : (
                <span className="grid h-8 w-8 place-items-center rounded-full border border-line bg-[#14110d] text-[10px] font-bold text-[var(--bronze-text)]">{item.user.name.charAt(0)}</span>
              )}
              <div className="text-xs">
                <p className="font-bold">{item.user.name}</p>
                <p className="text-ink-faint">{L(locale, 'منتشرکننده', 'Creator')}</p>
              </div>
            </div>
          )}

          <div className="mt-6 grid grid-cols-2 gap-3">
            <div className="flex items-center gap-3 rounded-xl border border-line bg-[#110e0b] px-4 py-3">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-5 w-5 text-[var(--bronze-text)]">
                <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                <circle cx="12" cy="12" r="2.5" />
              </svg>
              <div>
                <p className="text-xs text-ink-muted">{L(locale, 'بازدید', 'Views')}</p>
                <p className="mt-1 font-mono text-sm font-semibold text-ink">{Number(item.views) || 0}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-xl border border-line bg-[#110e0b] px-4 py-3">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-5 w-5 text-[var(--bronze-text)]">
                <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8Z" />
              </svg>
              <div>
                <p className="text-xs text-ink-muted">{L(locale, 'پسند', 'Likes')}</p>
                <p className="mt-1 font-mono text-sm font-semibold text-ink">{Number(item.likes) || 0}</p>
              </div>
            </div>
          </div>

          {desc.trim() && (
            <p className="mt-5 text-sm leading-7 text-ink-muted">{desc}</p>
          )}

          <div className="mt-5">
            <PromptActionButtons
              promptId={item.id}
              slug={item.slug}
              initialLikes={Number(item.likes) || 0}
              initialSaves={Number(item.saves) || 0}
              pageHeading={pageHeading}
              desc={desc}
              locale={locale}
              variant="inline"
            />
          </div>

          <PromptUserInteractions slug={item.slug} locale={locale} />

          {usage && (
            <div className="mt-6 rounded-2xl border border-line bg-[#14110d] p-5">
              <h2 className="text-sm font-bold text-[var(--bronze-text)]">
                {L(locale, '📖 راهنمای استفاده', '📖 How to use')}
              </h2>
              <p className="mt-3 text-sm leading-7 text-ink-muted">{usage}</p>
            </div>
          )}
        </div>
      </div>

      <div className="mt-16">
        <RealCommentBox targetId={item.id} initial={serializedComments} locale={locale} />
      </div>

      {related.length > 0 && (
        <div className="section-divider mt-20 pt-10">
          <h2 className="mb-6 text-xl font-bold text-[var(--bronze-text)]">{L(locale, 'پرامپت‌های مرتبط', 'Related prompts')}</h2>
          <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-4 gap-4">
            {related.map((rel: any) => (
              <PromptCard key={rel.id} prompt={rel} locale={locale} hideStats />
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
