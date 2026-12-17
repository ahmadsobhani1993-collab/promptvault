import { createHmac, randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { auth } from '@/auth'

export const runtime = 'nodejs'

function base64url(value: string): string {
  return Buffer.from(value).toString('base64url')
}

function allowedOrigins(): string[] {
  return (process.env.MEETING_ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
}

export async function POST(request: Request) {
  const origin = request.headers.get('origin') || ''
  if (!origin || !allowedOrigins().includes(origin)) {
    return NextResponse.json({ error: 'Origin مجاز نیست.' }, { status: 403 })
  }

  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'برای استفاده از آزمون وارد حساب شوید.' }, { status: 401 })
  }

  const secret = process.env.MEETING_TOKEN_SECRET
  if (!secret || secret.length < 32) {
    return NextResponse.json({ error: 'تنظیم توکن موقت آزمون کامل نیست.' }, { status: 503 })
  }

  const now = Math.floor(Date.now() / 1000)
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const payload = base64url(JSON.stringify({
    iss: 'promptvault-arvan',
    aud: 'promptvault-meeting-transcription',
    sub: session.user.id,
    origin,
    iat: now,
    exp: now + 180,
    jti: randomUUID(),
  }))
  const unsigned = `${header}.${payload}`
  const signature = createHmac('sha256', secret).update(unsigned).digest('base64url')

  return NextResponse.json(
    { token: `${unsigned}.${signature}`, expiresInSeconds: 180 },
    { headers: { 'Cache-Control': 'no-store', Pragma: 'no-cache' } }
  )
}
