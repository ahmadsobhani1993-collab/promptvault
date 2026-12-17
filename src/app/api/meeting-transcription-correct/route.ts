import { NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/auth'
import { generateText } from '@/lib/gemini'

export const runtime = 'nodejs'
export const maxDuration = 110

const requestSchema = z.object({
  segments: z.array(z.object({
    id: z.string().min(1).max(80),
    text: z.string().min(1).max(2000),
  }).strict()).min(1).max(160),
}).strict()

const responseSchema = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      id: { type: 'STRING' },
      text: { type: 'STRING' },
    },
    required: ['id', 'text'],
  },
}

export async function POST(request: Request) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'ابتدا وارد حساب کاربری شوید.' }, { status: 401 })
  }

  const contentLength = Number(request.headers.get('content-length') || 0)
  if (contentLength > 128_000) {
    return NextResponse.json({ error: 'درخواست اصلاح متن بیش از حد بزرگ است.' }, { status: 413 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'درخواست اصلاح متن معتبر نیست.' }, { status: 400 })
  }

  const parsedRequest = requestSchema.safeParse(body)
  if (!parsedRequest.success) {
    return NextResponse.json({ error: 'فهرست بخش‌های گفتگو معتبر نیست یا بیش از حد طولانی است.' }, { status: 400 })
  }
  const segments = parsedRequest.data.segments
  if (segments.reduce((total, segment) => total + segment.text.length, 0) > 50000) {
    return NextResponse.json({ error: 'متن گفتگو برای یک درخواست بیش از حد طولانی است.' }, { status: 413 })
  }
  if (new Set(segments.map((segment) => segment.id)).size !== segments.length) {
    return NextResponse.json({ error: 'شناسهٔ بخش‌های گفتگو باید یکتا باشد.' }, { status: 400 })
  }

  try {
    const { text } = await generateText({
      instruction: `You are a conservative Persian transcript proofreader.
For each supplied segment, correct only clear Persian spelling mistakes and half-space usage.
Keep the meaning, wording, word order, language, and punctuation unchanged as much as possible.
Do not translate, summarize, paraphrase, add, remove, combine, or split any segment.
Return a JSON array with exactly one object for each input id, in the same order, with only "id" and corrected "text" fields. Preserve every id exactly.
Input segments: ${JSON.stringify(segments)}`,
      expectJson: true,
      responseSchema,
      temperature: 0.1,
      timeoutMs: 45000,
      totalTimeoutMs: 100000,
    })

    const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
    const corrections: unknown = JSON.parse(cleaned)
    const validatedCorrections = z.array(z.object({
      id: z.string(),
      text: z.string().min(1),
    }).strict()).safeParse(corrections)
    if (!validatedCorrections.success || validatedCorrections.data.length !== segments.length) {
      throw new Error('پاسخ اصلاح املا با قالب مورد انتظار مطابقت ندارد.')
    }

    const expectedIds = new Set(segments.map((segment) => segment.id))
    const seenIds = new Set<string>()
    for (const correction of validatedCorrections.data) {
      if (!expectedIds.has(correction.id) || seenIds.has(correction.id)) {
        throw new Error('شناسه‌های پاسخ اصلاح املا با ورودی مطابقت ندارند.')
      }
      seenIds.add(correction.id)
    }

    return NextResponse.json({
      corrections: validatedCorrections.data,
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'اصلاح املا انجام نشد.'
    return NextResponse.json({ error: message }, { status: 502 })
  }
}
