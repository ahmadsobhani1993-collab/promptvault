import crypto from 'crypto'
import { NextResponse } from 'next/server'
import { auth } from '@/auth'

export async function POST() {
  const session = await auth()
  if (!session?.user?.id && !session?.user?.email) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  const secret = process.env.OCR_SECRET
  if (!secret) return NextResponse.json({ error: 'not configured' }, { status: 500 })

  const exp = Math.floor(Date.now() / 1000) + 300
  const sig = crypto.createHmac('sha256', secret).update(String(exp)).digest('hex')
  return NextResponse.json({ token: `${exp}.${sig}` })
}
