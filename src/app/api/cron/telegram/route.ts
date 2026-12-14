export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { tgSendPhoto, tgSendText } from '@/lib/telegram'
import { isCronAuthorized } from '@/lib/cron-auth'
import { getImageUrl } from '@/lib/image-utils'

const TG_ID = '@Prompts_fa'
const APP = () => process.env.NEXT_PUBLIC_APP_URL ?? 'https://promptsfa.ir'

async function getSetting(key: string, def: string) {
  const s = await prisma.setting.findUnique({ where: { key } })
  return s?.value ?? def
}

async function setSetting(key: string, value: string) {
  await prisma.setting.upsert({ where: { key }, update: { value }, create: { key, value } })
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function firstParagraph(article: { contentFa: string[]; descFa: string }) {
  const html = article.contentFa.join('\n')
  const paragraphHtml = html.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1]
  const toText = (value: string) => value
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
  return (toText(paragraphHtml ?? '') || toText(article.descFa)).slice(0, 1200)
}

type DailyNewsDispatch =
  | { status: 'already-sent' | 'no-news' }
  | { status: 'failed'; articleId?: string; error?: string }
  | { status: 'sent'; articleId: string; slug: string }

async function dispatchDailyNews(date: string, hour: number, channel: string): Promise<DailyNewsDispatch> {
  const sentDate = await getSetting('tg_news_sent_date', '')
  const sentHour = await getSetting('tg_news_sent_hour', '-1')
  if (sentDate === date && sentHour === String(hour)) {
    return { status: 'already-sent' as const }
  }

  const lastSentAtValue = await getSetting('tg_news_last_article_at', '')
  const lastSentAt = lastSentAtValue ? new Date(lastSentAtValue) : null
  if (lastSentAt && !Number.isFinite(lastSentAt.getTime())) {
    throw new Error('Invalid last sent news timestamp')
  }

  const article = await prisma.article.findFirst({
    where: {
      status: 'PUBLISHED',
      tagFa: 'اخبار',
      ...(lastSentAt ? { createdAt: { gt: lastSentAt } } : {}),
    },
    orderBy: { createdAt: lastSentAt ? 'asc' : 'desc' },
    select: { id: true, slug: true, titleFa: true, descFa: true, contentFa: true, createdAt: true },
  })
  if (!article) return { status: 'no-news' as const }

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? 'https://promptsfa.ir').replace(/\/$/, '')
  const articleUrl = `${appUrl}/blog/${encodeURIComponent(article.slug)}`
  const paragraph = escapeHtml(firstParagraph(article))
  const message = `📰 <b>${escapeHtml(article.titleFa)}</b>\n\n${paragraph}\n\n🔗 <a href="${articleUrl}">مشاهده خبر</a>`
  const sent = await tgSendText(channel, message, 'HTML')

  if (!sent) {
    console.error('[Telegram news] Failed to send article:', article.id)
    return { status: 'failed' as const, articleId: article.id }
  }

  await setSetting('tg_news_sent_date', date)
  await setSetting('tg_news_sent_hour', String(hour))
  await setSetting('tg_news_last_article_at', article.createdAt.toISOString())
  return { status: 'sent' as const, articleId: article.id, slug: article.slug }
}

function tehranNow() {
  const now = new Date()
  const hour = parseInt(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tehran', hour: 'numeric', hour12: false }).format(now), 10)
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' }).format(now)
  return { hour, date }
}

export async function GET(req: Request) {
  const url = new URL(req.url)
  const isForceTest = url.searchParams.get('force') === 'true'

  if (!isCronAuthorized(req)) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }

  const outChannel = process.env.TELEGRAM_OUTPUT || TG_ID

  const { hour, date } = tehranNow()
  const isDispatchHour = [0, 6, 12, 18].includes(hour)
  let news: Awaited<ReturnType<typeof dispatchDailyNews>> = { status: 'no-news' }
  if (isDispatchHour) {
    try {
      news = await dispatchDailyNews(date, hour, outChannel)
    } catch (error) {
      console.error('[Telegram news] Dispatch failed:', error)
      news = { status: 'failed', error: String(error) }
    }
  }
  const sentDate = await getSetting('tg_sent_date', '')
  const sentHour = await getSetting('tg_sent_hour', '-1')

  if (!isForceTest && (!isDispatchHour || (sentDate === date && sentHour === String(hour)))) {
    return NextResponse.json({
      ok: true,
      skipped: true,
      reason: 'ساعت ارسال فرا نرسیده یا در این بازه قبلاً ارسال شده است.',
      tehranHour: hour,
      news,
    })
  }

  try {
    const totalCount = await prisma.prompt.count({
      where: {
        status: 'PUBLISHED',
        type: 'IMAGE',
        img: { not: '' },
      },
    })

    if (totalCount === 0) {
      return NextResponse.json({ ok: false, error: 'هیچ پرامپت معتبری یافت نشد' }, { status: 404 })
    }

    const skip = Math.floor(Math.random() * totalCount)
    const prompt = await prisma.prompt.findFirst({
      where: {
        status: 'PUBLISHED',
        type: 'IMAGE',
        img: { not: '' },
      },
      skip,
      include: { category: true },
    })

    if (!prompt) {
      return NextResponse.json({ ok: false, error: 'خطا در لود پرامپت تصادفی' }, { status: 404 })
    }

    let finalPhotoUrl = getImageUrl(prompt.img)
    if (finalPhotoUrl.includes('media.promptsfa.ir')) {
      finalPhotoUrl = finalPhotoUrl.replace('media.promptsfa.ir', 'promptfa.s3.eu-west1.arvanstorage.ir')
    }

    const promptUrl = `${APP()}/prompts/${prompt.slug}`

    const cleanTitle = (prompt.titleFa || 'پرامپت جدید هوش مصنوعی')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .trim()

    const caption = 
`✨ <b>${cleanTitle}</b>

🔗 <a href="${promptUrl}">دیدن و کپی پرامپت در سایت</a>

🆔 ${TG_ID}`

    const sent = await tgSendPhoto(outChannel, finalPhotoUrl, caption, 'HTML')

    if (sent && !isForceTest) {
      await setSetting('tg_sent_date', date)
      await setSetting('tg_sent_hour', String(hour))
    }
    if (!sent) console.error('[Telegram prompts] Failed to send prompt:', prompt.id)

    return NextResponse.json({
      ok: sent,
      sentSuccessfully: sent,
      news,
      prompt: {
        id: prompt.id,
        slug: prompt.slug,
        title: prompt.titleFa,
        img: finalPhotoUrl,
        url: promptUrl,
      },
    }, { status: sent ? 200 : 502 })
  } catch (err: any) {
    console.error('Telegram dispatch error:', err)
    return NextResponse.json({ ok: false, error: String(err?.message ?? err) }, { status: 500 })
  }
}