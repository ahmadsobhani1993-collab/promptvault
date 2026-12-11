import Link from 'next/link'
import { type Locale } from '@/lib/i18n'
import { getArticles, L } from '@/lib/data'
import { getRequestLocale } from '@/lib/request-locale'
import { localizedPath } from '@/lib/locale-path'
import SafeImg from '@/components/safe-img'
import { getArticleCardImageUrl, shouldOptimizeArticleCardImage } from '@/lib/image-utils'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const locale = await getRequestLocale()
  return {
    title: L(locale, 'وبلاگ و آموزش هوش مصنوعی | PromptsFA', 'AI blog and guides | PromptsFA'),
    description: L(locale, 'راهنماها و آموزش‌های کاربردی هوش مصنوعی', 'Practical artificial intelligence guides and tutorials'),
  }
}

export default async function BlogPage() {
  const locale: Locale = await getRequestLocale()
  const articles = await getArticles({ excludeTagFa: 'اخبار' })

  return (
    <section className="container-app py-10 md:py-14">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--bronze-text)]">{L(locale, 'دانشنامه PromptsFA', 'PromptsFA journal')}</p>
          <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight md:text-4xl">{L(locale, 'وبلاگ و آموزش', 'Blog and guides')}</h1>
        </div>
        <Link href={localizedPath(locale, '/news')} className="secondary-action rounded-xl border px-[18px] py-2 text-xs transition-colors">
          {L(locale, 'آخرین اخبار هوش مصنوعی', 'Latest AI news')} →
        </Link>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {articles.map((a) => (
          <Link key={a.id} href={localizedPath(locale, '/blog/' + a.slug)} className="content-card group block overflow-hidden rounded-2xl bg-[#14110d]">
            <div className="relative overflow-hidden">
              <SafeImg
                src={getArticleCardImageUrl(a.img, 600)}
                alt={L(locale, a.titleFa, a.titleEn)}
                width={600}
                height={338}
                sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                quality={70}
                unoptimized={!shouldOptimizeArticleCardImage(getArticleCardImageUrl(a.img, 600))}
                loading="lazy"
                className="aspect-[16/9] w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
              />
            </div>
            <div className="flex min-h-40 flex-col p-4">
              {!!L(locale, a.tagFa, a.tagEn).trim() && (
                <span className="gold-badge self-start text-[10px]">{L(locale, a.tagFa, a.tagEn)}</span>
              )}
              <h2 className="mt-3 line-clamp-2 font-display text-sm font-bold leading-6 md:text-[15px]">{L(locale, a.titleFa, a.titleEn)}</h2>
              <p className="mt-2 line-clamp-2 text-xs leading-5 text-ink-muted">{L(locale, a.descFa, a.descEn)}</p>
              <span className="mt-auto inline-flex items-center gap-1 pt-3 text-[11px] font-medium text-[var(--bronze-text)]">
                {L(locale, 'ادامه مطلب', 'Read article')}
                <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className={`h-3 w-3 ${locale === 'fa' ? 'rotate-180' : ''}`}>
                  <path d="M3 8h10M8 3l5 5-5 5" />
                </svg>
              </span>
            </div>
          </Link>
        ))}
      </div>
      {articles.length === 0 && <p className="mt-10 text-sm text-ink-muted">{L(locale, 'هنوز مقاله‌ای منتشر نشده است.', 'No articles have been published yet.')}</p>}
    </section>
  )
}
