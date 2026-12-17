'use client'

import { useEffect, useRef, useState } from 'react'
import { saveAs } from 'file-saver'
import {
  parseMeetingTranscript,
  type MeetingOutputSelection,
  type MeetingSegment,
  type MeetingSpeaker,
} from '@/lib/meeting-transcription'
import { loadFFmpeg, setFFmpegProgressCallback } from '@/lib/video-extract'
import { markdownToDocxBlob } from '@/lib/pdf2word/markdown-to-docx'

const MAX_SOURCE_BYTES = 20 * 1024 * 1024
const MAX_WORKER_BYTES = 8 * 1024 * 1024
const MAX_MEETING_SECONDS = 30 * 60
const WORKER_URL = process.env.NEXT_PUBLIC_MEETING_TRANSCRIBE_URL?.trim() || ''

type Props = {
  file: File
  outputs: MeetingOutputSelection
  onChooseAnotherFile: () => void
}

type Insights = {
  summary: string | null
  decisions: string[]
  tasks: { title: string; owner: string | null; due: string | null; source_time: number | null }[]
  open_questions: string[]
}

type TokenResponse = { token?: string; error?: string }
type ApiResponse = { error?: string }
type CorrectionResponse = {
  corrections?: { id: string; text: string }[]
  error?: string
}

type ResultTab = 'transcript' | 'diarization' | 'summary' | 'tasks'

function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const remainder = (seconds - minutes * 60).toFixed(1).padStart(4, '0')
  return `${minutes}:${remainder}`
}

function readAudioDuration(file: Blob): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const audio = new Audio()
    let resolved = false
    const finish = (duration: number | null) => {
      if (resolved) return
      resolved = true
      audio.onloadedmetadata = null
      audio.onerror = null
      audio.removeAttribute('src')
      audio.load()
      URL.revokeObjectURL(url)
      resolve(duration)
    }
    audio.preload = 'metadata'
    audio.onloadedmetadata = () => finish(Number.isFinite(audio.duration) ? audio.duration : null)
    audio.onerror = () => finish(null)
    audio.src = url
  })
}

async function encodeMeetingMp3(file: File): Promise<Blob> {
  const ffmpeg = await loadFFmpeg()
  const extension = file.name.match(/\.[^.]+$/)?.[0] || '.media'
  const inputName = `meeting-input-${Date.now()}${extension}`
  const outputName = `meeting-audio-${Date.now()}.mp3`
  try {
    await ffmpeg.writeFile(inputName, new Uint8Array(await file.arrayBuffer()))
    await ffmpeg.exec([
      '-i', inputName,
      '-vn',
      '-map', '0:a:0',
      '-ac', '1',
      '-ar', '16000',
      '-c:a', 'libmp3lame',
      '-b:a', '32k',
      '-f', 'mp3',
      outputName,
    ])
    const data = await ffmpeg.readFile(outputName)
    const bytes = data instanceof Uint8Array ? data.slice().buffer as ArrayBuffer : data
    return new Blob([bytes], { type: 'audio/mpeg' })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (/out of memory|memory access out of bounds|allocation failed|arraybuffer/i.test(message)) {
      throw new Error('حافظهٔ دستگاه برای آماده‌سازی این فایل کافی نیست؛ فایل کوتاه‌تر یا کم‌حجم‌تری انتخاب کنید و برنامه‌های دیگر را ببندید.')
    }
    if (/invalid data|unsupported|could not.*(open|find)|unknown format|codec/i.test(message)) {
      throw new Error('قالب فایل صوتی پشتیبانی نمی‌شود یا فایل آسیب‌دیده است؛ یک فایل صوتی دیگر انتخاب کنید.')
    }
    throw new Error(`آماده‌سازی صدا در مرورگر ناموفق بود: ${message}`)
  } finally {
    await ffmpeg.deleteFile(inputName).catch(() => {})
    await ffmpeg.deleteFile(outputName).catch(() => {})
  }
}

export default function MeetingCompanion({ file, outputs, onChooseAnotherFile }: Props) {
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [audioUrl, setAudioUrl] = useState('')
  const [durationSeconds, setDurationSeconds] = useState(0)
  const [segments, setSegments] = useState<MeetingSegment[]>([])
  const [speakers, setSpeakers] = useState<MeetingSpeaker[]>([])
  const [insights, setInsights] = useState<Insights | null>(null)
  const [insightsStale, setInsightsStale] = useState(false)
  const [insightsBusy, setInsightsBusy] = useState(false)
  const [correcting, setCorrecting] = useState(false)
  const [activeTab, setActiveTab] = useState<ResultTab>('transcript')
  const [mergeTargets, setMergeTargets] = useState<Record<string, string>>({})
  const audioRef = useRef<HTMLAudioElement>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const cancelledRef = useRef(false)
  const audioUrlRef = useRef('')
  const speakerSampleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const needsInsights = outputs.summary || outputs.tasks

  useEffect(() => () => {
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current)
    if (speakerSampleTimerRef.current) clearTimeout(speakerSampleTimerRef.current)
    controllerRef.current?.abort()
    setFFmpegProgressCallback(null)
  }, [])

  function setLocalAudio(blob: Blob) {
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current)
    const url = URL.createObjectURL(blob)
    audioUrlRef.current = url
    setAudioUrl(url)
  }

  async function transcribeMeeting() {
    if (busy) return
    if (!WORKER_URL) {
      setStatus('آدرس Worker جلسه در تنظیمات محیطی NEXT_PUBLIC_MEETING_TRANSCRIBE_URL تنظیم نشده است.')
      return
    }
    if (file.size > MAX_SOURCE_BYTES) {
      setStatus('حجم فایل ورودی نباید بیشتر از ۲۰ مگابایت باشد.')
      return
    }

    setBusy(true)
    setProgress(0)
    setStatus('در حال بررسی مدت و آماده‌سازی صدا در مرورگر…')
    setSegments([])
    setSpeakers([])
    setInsights(null)
    setInsightsStale(false)
    cancelledRef.current = false
    const controller = new AbortController()
    controllerRef.current = controller

    try {
      const sourceDuration = await readAudioDuration(file)
      if (sourceDuration !== null && sourceDuration > MAX_MEETING_SECONDS) {
        throw new Error('فعلاً فایل جلسه نباید بیشتر از ۳۰ دقیقه باشد. پشتیبانی از فایل‌های طولانی‌تر هنوز آماده نیست.')
      }

      setFFmpegProgressCallback((percent) => setProgress(Math.min(35, Math.round(percent * 0.35))))
      const mp3 = await encodeMeetingMp3(file)
      setFFmpegProgressCallback(null)
      if (cancelledRef.current) {
        setStatus('پردازش متوقف شد.')
        return
      }
      if (mp3.size > MAX_WORKER_BYTES) {
        throw new Error('حجم صدای فشرده‌شده از سقف ۸ مگابایت بیشتر است؛ فایل کوتاه‌تر یا کم‌حجم‌تری انتخاب کنید.')
      }

      const duration = await readAudioDuration(mp3) ?? sourceDuration
      if (duration === null || !Number.isFinite(duration) || duration <= 0) {
        throw new Error('مدت فایل صوتی تشخیص داده نشد؛ فایل صوتی دیگری با قالب پشتیبانی‌شده انتخاب کنید.')
      }
      if (duration > MAX_MEETING_SECONDS) {
        throw new Error('فعلاً فایل جلسه نباید بیشتر از ۳۰ دقیقه باشد. پشتیبانی از فایل‌های طولانی‌تر هنوز آماده نیست.')
      }
      setDurationSeconds(duration)
      setLocalAudio(file)

      setProgress(40)
      setStatus('در حال گرفتن مجوز کوتاه‌عمر از سرور…')
      const tokenResponse = await fetch('/api/meeting-transcription-token', {
        method: 'POST',
        cache: 'no-store',
        signal: controller.signal,
      })
      const ticket = await tokenResponse.json() as TokenResponse
      if (!tokenResponse.ok || !ticket.token) {
        throw new Error(ticket.error || 'صدور مجوز موقت ناموفق بود.')
      }

      setProgress(45)
      setStatus('در حال ارسال فایل یک‌بار به Worker امن…')
      const response = await fetch(WORKER_URL, {
        method: 'POST',
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${ticket.token}`,
          'Content-Type': 'audio/mpeg',
          'X-Audio-Duration': String(duration),
        },
        body: mp3,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(6 * 60 * 1000)]),
      })
      const responseText = await response.text()
      let responseBody: unknown
      try {
        responseBody = JSON.parse(responseText)
      } catch {
        throw new Error('پاسخ سرویس رونویسی قالب معتبر نداشت.')
      }
      if (!response.ok) {
        const errorBody = responseBody as ApiResponse & { details?: string }
        if (errorBody.details?.includes('User location is not supported')) {
          throw new Error('سرویس Gemini این درخواست را نپذیرفت. تنظیمات منطقهٔ Worker یا دسترسی API را بررسی کنید.')
        }
        throw new Error(errorBody.error || `رونویسی ناموفق بود (HTTP ${response.status}).`)
      }

      const transcript = parseMeetingTranscript(responseBody)
      setSegments(transcript.segments)
      setSpeakers(transcript.speakers)
      setMergeTargets(Object.fromEntries(
        transcript.speakers.slice(0, -1).map((speaker, index) => [
          speaker.id,
          transcript.speakers[index + 1].id,
        ])
      ))
      const firstTab: ResultTab = outputs.transcript
        ? 'transcript'
        : outputs.diarization
          ? 'diarization'
          : outputs.summary
            ? 'summary'
            : 'tasks'
      setActiveTab(firstTab)
      setProgress(100)
      setStatus(`رونویسی تمام شد؛ ${transcript.segments.length} بخش آمادهٔ بازبینی است.`)
    } catch (error) {
      if (cancelledRef.current) {
        setStatus('پردازش متوقف شد.')
      } else {
        setStatus(error instanceof Error ? error.message : String(error))
      }
    } finally {
      setFFmpegProgressCallback(null)
      controllerRef.current = null
      setBusy(false)
    }
  }

  function markTranscriptChanged() {
    if (insights) setInsightsStale(true)
  }

  async function correctSpelling() {
    if (!segments.length || correcting) return
    setCorrecting(true)
    setStatus('در حال اصلاح املا و نیم‌فاصله از مسیر مدل متنی…')
    try {
      const response = await fetch('/api/meeting-transcription-correct', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          segments: segments.map(({ id, text }) => ({ id, text })),
        }),
      })
      const result = await response.json() as CorrectionResponse
      if (!response.ok || !Array.isArray(result.corrections)) {
        throw new Error(result.error || 'اصلاح املا انجام نشد.')
      }
      const corrections = new Map(result.corrections.map(({ id, text }) => [id, text]))
      if (
        corrections.size !== segments.length ||
        segments.some((segment) => !corrections.has(segment.id))
      ) {
        throw new Error('پاسخ اصلاح متن با بخش‌های گفتگو مطابقت ندارد؛ تغییری اعمال نشد.')
      }
      setSegments((current) => current.map((segment) => ({
        ...segment,
        text: corrections.get(segment.id) || segment.text,
      })))
      markTranscriptChanged()
      setStatus('اصلاح املا انجام شد؛ شناسه‌ها، زمان‌ها و گوینده‌ها بدون تغییر ماندند.')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'اصلاح املا انجام نشد.')
    } finally {
      setCorrecting(false)
    }
  }

  function renameSpeaker(speakerId: string, name: string) {
    setSpeakers((current) => current.map((speaker) =>
      speaker.id === speakerId ? { ...speaker, name } : speaker
    ))
    markTranscriptChanged()
  }

  function mergeSpeaker(sourceId: string) {
    const targetId = mergeTargets[sourceId]
    if (!targetId || sourceId === targetId) return
    setSegments((current) => current.map((segment) =>
      segment.speakerId === sourceId ? { ...segment, speakerId: targetId } : segment
    ))
    setSpeakers((current) => current.filter((speaker) => speaker.id !== sourceId))
    setMergeTargets((current) => {
      const next = { ...current }
      delete next[sourceId]
      for (const [id, target] of Object.entries(next)) {
        if (target === sourceId) next[id] = targetId
      }
      return next
    })
    markTranscriptChanged()
  }

  function playAt(seconds: number | null) {
    const audio = audioRef.current
    if (seconds === null || !audio) return
    audio.currentTime = Math.max(0, Math.min(durationSeconds, seconds))
    void audio.play().catch((error: unknown) => {
      setStatus(error instanceof Error ? `پخش فایل ممکن نشد: ${error.message}` : 'پخش فایل ممکن نشد.')
    })
  }

  function playSpeakerSample(speakerId: string) {
    const segment = segments.find((item) => item.speakerId === speakerId)
    const audio = audioRef.current
    if (!segment || !audio) return
    if (speakerSampleTimerRef.current) clearTimeout(speakerSampleTimerRef.current)
    audio.currentTime = Math.max(0, Math.min(durationSeconds, segment.start))
    void audio.play().then(() => {
      speakerSampleTimerRef.current = setTimeout(() => {
        audio.pause()
        speakerSampleTimerRef.current = null
      }, Math.min(4000, Math.max(500, (segment.end - segment.start) * 1000)))
    }).catch((error: unknown) => {
      setStatus(error instanceof Error ? `پخش نمونه ممکن نشد: ${error.message}` : 'پخش نمونه ممکن نشد.')
    })
  }

  function dialogueText(): string {
    return segments.map((segment) => {
      const speaker = speakers.find((item) => item.id === segment.speakerId)?.name || 'گوینده نامشخص'
      const simultaneous = segment.simultaneous ? ' — هم‌زمان' : ''
      return `${formatTime(segment.start)}–${formatTime(segment.end)} ${speaker}${simultaneous}: ${segment.text}`
    }).join('\n')
  }

  function analysisTranscript(): string {
    return segments.map((segment) => {
      const speaker = speakers.find((item) => item.id === segment.speakerId)?.name || 'گوینده نامشخص'
      const simultaneous = segment.simultaneous ? ' — هم‌زمان' : ''
      return `${segment.start.toFixed(2)}–${segment.end.toFixed(2)} ثانیه ${speaker}${simultaneous}: ${segment.text}`
    }).join('\n')
  }

  function currentTabText(tab: ResultTab): string {
    if (tab === 'transcript') return segments.map((segment) => segment.text).join(' ')
    if (tab === 'diarization') return dialogueText()
    if (tab === 'summary') {
      return [
        insights?.summary || '',
        ...(insights?.open_questions.map((item) => `- ${item}`) || []),
      ].filter(Boolean).join('\n\n')
    }
    return [
      ...(insights?.decisions.map((item) => `تصمیم: ${item}`) || []),
      ...(insights?.tasks.map((task) =>
        `- ${task.title} | مسئول: ${task.owner || 'نامشخص'} | موعد: ${task.due || 'نامشخص'} | زمان: ${task.source_time === null ? 'نامشخص' : formatTime(task.source_time)}`
      ) || []),
      ...(!outputs.summary ? (insights?.open_questions.map((item) => `پرسش باز: ${item}`) || []) : []),
    ].join('\n')
  }

  function reportText(): string {
    const sections: string[] = []
    if (outputs.transcript) sections.push(`# متن\n\n${currentTabText('transcript')}`)
    if (outputs.diarization) sections.push(`# گفت‌وگو با تفکیک گوینده\n\n${currentTabText('diarization')}`)
    if (outputs.summary && insights) sections.push(`# خلاصه\n\n${currentTabText('summary')}`)
    if (outputs.tasks && insights) sections.push(`# تسک‌ها و تصمیم‌ها\n\n${currentTabText('tasks')}`)
    return sections.join('\n\n')
  }

  async function generateInsights() {
    if (!segments.length || !needsInsights || insightsBusy || correcting) return
    setInsightsBusy(true)
    setStatus('در حال ساخت خروجی‌های انتخاب‌شده از متن بازبینی‌شده…')
    try {
      const response = await fetch('/api/meeting-transcription-insights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          transcript: analysisTranscript(),
          durationSeconds,
          includeSummary: outputs.summary,
          includeTasks: outputs.tasks,
        }),
      })
      const result = await response.json() as Insights & ApiResponse
      if (!response.ok) throw new Error(result.error || 'ساخت خروجی‌های جلسه ناموفق بود.')
      if (
        (outputs.summary && typeof result.summary !== 'string') ||
        (!outputs.summary && result.summary !== null) ||
        !Array.isArray(result.decisions) ||
        !Array.isArray(result.tasks) ||
        !Array.isArray(result.open_questions)
      ) {
        throw new Error('پاسخ تحلیل جلسه با قالب مورد انتظار مطابقت ندارد.')
      }
      setInsights(result)
      setInsightsStale(false)
      setStatus('خروجی‌های انتخاب‌شده آماده شد.')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'ساخت خروجی‌های جلسه ناموفق بود.')
    } finally {
      setInsightsBusy(false)
    }
  }

  async function copyCurrentTab() {
    try {
      await navigator.clipboard.writeText(currentTabText(activeTab))
      setStatus('نتیجه کپی شد.')
    } catch (error) {
      setStatus(error instanceof Error ? `کپی انجام نشد: ${error.message}` : 'کپی انجام نشد.')
    }
  }

  async function exportDocx() {
    try {
      const blob = await markdownToDocxBlob(reportText())
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'جلسه'
      saveAs(blob, `${baseName}-meeting.docx`)
      setStatus('فایل Word آماده شد.')
    } catch (error) {
      setStatus(error instanceof Error ? `ساخت فایل Word ناموفق بود: ${error.message}` : 'ساخت فایل Word ناموفق بود.')
    }
  }

  const tabs: { id: ResultTab; label: string }[] = [
    ...(outputs.transcript ? [{ id: 'transcript' as const, label: 'متن' }] : []),
    ...(outputs.diarization ? [{ id: 'diarization' as const, label: 'گفت‌وگو' }] : []),
    ...(outputs.summary ? [{ id: 'summary' as const, label: 'خلاصه' }] : []),
    ...(outputs.tasks ? [{ id: 'tasks' as const, label: 'تسک‌ها و تصمیم‌ها' }] : []),
  ]
  const canExport = !correcting && (!needsInsights || Boolean(insights && !insightsStale))

  return (
    <section className="space-y-5 rounded-2xl border border-white/10 bg-zinc-900/70 p-4 text-white lg:p-5" dir="rtl">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-amber-300">همراه جلسه</h2>
          <p className="mt-1 text-xs text-white/55">{file.name}</p>
        </div>
        <button
          type="button"
          onClick={onChooseAnotherFile}
          disabled={busy || insightsBusy}
          className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white/70 hover:border-amber-400/50 disabled:opacity-50"
        >
          بازگشت به انتخاب خروجی
        </button>
      </header>

      {!segments.length && (
        <div className="space-y-4 rounded-xl border border-white/10 bg-black/20 p-4">
          <p className="text-sm leading-7 text-white/75">
            فایل جلسه در مرورگر به MP3 مونو ۱۶ کیلوهرتز فشرده می‌شود و یک‌بار مستقیم به Worker جلسه فرستاده می‌شود. فایل بیشتر از ۳۰ دقیقه پذیرفته نمی‌شود.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void transcribeMeeting()}
              disabled={busy}
              className="rounded-lg bg-amber-400 px-5 py-2.5 text-sm font-bold text-black disabled:opacity-50"
            >
              {busy ? 'در حال پردازش…' : 'شروع رونویسی جلسه'}
            </button>
            {busy && (
              <button
                type="button"
                onClick={() => {
                  cancelledRef.current = true
                  controllerRef.current?.abort()
                }}
                className="rounded-lg border border-red-400/40 px-4 py-2 text-sm text-red-300"
              >
                لغو
              </button>
            )}
          </div>
          {busy && <progress className="h-2 w-full accent-amber-400" max={100} value={progress} />}
          {status && <p role="status" className="whitespace-pre-wrap text-sm text-white/70">{status}</p>}
        </div>
      )}

      {segments.length > 0 && (
        <>
          {audioUrl && (
            <audio ref={audioRef} src={audioUrl} controls preload="metadata" className="w-full" />
          )}

          <div className="space-y-3 rounded-xl border border-white/10 bg-black/20 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-white/80">بازبینی و مدیریت گوینده‌ها</h3>
              <button
                type="button"
                onClick={() => void correctSpelling()}
                disabled={correcting || insightsBusy}
                className="rounded-lg border border-amber-400/40 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-400/10 disabled:opacity-50"
              >
                {correcting ? 'در حال اصلاح…' : 'اصلاح املا و نیم‌فاصله'}
              </button>
            </div>
            {speakers.map((speaker) => (
              <div key={speaker.id} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center">
                <div className="flex gap-2">
                  <input
                    value={speaker.name}
                    onChange={(event) => renameSpeaker(speaker.id, event.target.value)}
                    disabled={correcting || insightsBusy}
                    aria-label={`نام ${speaker.name}`}
                    className="min-w-0 flex-1 rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-sm text-white"
                  />
                  <button
                    type="button"
                    onClick={() => playSpeakerSample(speaker.id)}
                    className="shrink-0 rounded-lg border border-white/10 px-3 py-2 text-xs text-white/75 hover:border-amber-400/50"
                  >
                    پخش نمونه
                  </button>
                </div>
                {speakers.length > 1 && (
                  <>
                    <select
                      aria-label={`ادغام ${speaker.name} در گوینده`}
                      value={mergeTargets[speaker.id] || speakers.find((item) => item.id !== speaker.id)?.id || ''}
                      disabled={correcting || insightsBusy}
                      onChange={(event) => setMergeTargets((current) => ({
                        ...current,
                        [speaker.id]: event.target.value,
                      }))}
                      className="rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-sm text-white"
                    >
                      {speakers.filter((item) => item.id !== speaker.id).map((target) => (
                        <option key={target.id} value={target.id}>{target.name}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => mergeSpeaker(speaker.id)}
                      disabled={correcting || insightsBusy}
                      className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white/75 hover:border-amber-400/50"
                    >
                      ادغام
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>

          <div className="space-y-3 rounded-xl border border-white/10 bg-black/20 p-4">
            <h3 className="text-sm font-bold text-white/80">بازبینی متن دیالوگ</h3>
            <ol className="max-h-[34rem] space-y-3 overflow-y-auto">
              {segments.map((segment) => {
                const speaker = speakers.find((item) => item.id === segment.speakerId)
                return (
                  <li key={segment.id} className="rounded-lg border border-white/5 bg-white/[0.03] p-3">
                    <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => playAt(segment.start)}
                        className="font-mono text-amber-300 hover:underline"
                      >
                        {formatTime(segment.start)}–{formatTime(segment.end)} ▶
                      </button>
                      {speakers.length > 1 ? (
                        <select
                          aria-label="تغییر گویندهٔ این بخش"
                          value={segment.speakerId}
                          disabled={correcting || insightsBusy}
                          onChange={(event) => {
                            setSegments((current) => current.map((item) =>
                              item.id === segment.id ? { ...item, speakerId: event.target.value } : item
                            ))
                            markTranscriptChanged()
                          }}
                          className="rounded-md border border-white/10 bg-zinc-950 px-2 py-1 text-xs text-white/80"
                        >
                          {speakers.map((item) => (
                            <option key={item.id} value={item.id}>{item.name}</option>
                          ))}
                        </select>
                      ) : (
                        <span className="rounded-md bg-white/5 px-2 py-1 text-white/65">{speaker?.name || 'گوینده نامشخص'}</span>
                      )}
                      {segment.simultaneous && (
                        <span className="rounded-md bg-amber-400/15 px-2 py-1 text-amber-200">هم‌زمان</span>
                      )}
                    </div>
                    <textarea
                      value={segment.text}
                      disabled={correcting || insightsBusy}
                      onChange={(event) => {
                        setSegments((current) => current.map((item) =>
                          item.id === segment.id ? { ...item, text: event.target.value } : item
                        ))
                        markTranscriptChanged()
                      }}
                      rows={Math.min(4, Math.max(1, Math.ceil(segment.text.length / 90)))}
                      aria-label={`متن ${speaker?.name || 'گوینده'}`}
                      className="w-full resize-y rounded-lg border border-transparent bg-transparent p-1 text-sm leading-7 text-white/90 outline-none focus:border-white/15 focus:bg-black/20"
                    />
                  </li>
                )
              })}
            </ol>
          </div>

          {needsInsights && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void generateInsights()}
                disabled={insightsBusy || correcting}
                className="rounded-lg bg-amber-400 px-4 py-2.5 text-sm font-bold text-black disabled:opacity-50"
              >
                {insightsBusy
                  ? 'در حال ساخت…'
                  : insightsStale
                    ? 'بازسازی خلاصه و تسک‌ها با تغییرات فعلی'
                    : insights
                      ? 'بازسازی خلاصه و تسک‌ها'
                      : 'ساخت خلاصه و تسک‌های انتخاب‌شده'}
              </button>
              {insightsStale && (
                <p className="text-xs text-amber-200">گوینده‌ها یا متن تغییر کرده‌اند؛ برای به‌روزرسانی نتیجه، دوباره بسازید.</p>
              )}
            </div>
          )}

          {status && <p role="status" className="whitespace-pre-wrap text-sm text-white/70">{status}</p>}

          <div className="space-y-4 rounded-xl border border-white/10 bg-black/20 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <nav className="flex flex-wrap gap-2" aria-label="نتایج جلسه">
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    aria-current={activeTab === tab.id ? 'page' : undefined}
                    className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                      activeTab === tab.id
                        ? 'bg-amber-400 text-black'
                        : 'border border-white/10 text-white/65 hover:border-amber-400/40'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </nav>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void copyCurrentTab()}
                  disabled={!canExport || insightsBusy}
                  className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white/75 hover:border-amber-400/40 disabled:opacity-40"
                >
                  کپی
                </button>
                <button
                  type="button"
                  onClick={() => void exportDocx()}
                  disabled={!canExport || insightsBusy}
                  className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white/75 hover:border-amber-400/40 disabled:opacity-40"
                >
                  خروجی Word
                </button>
              </div>
            </div>

            {insightsStale && needsInsights && (
              <p className="rounded-lg bg-amber-400/10 p-3 text-xs text-amber-200">
                این تحلیل بر پایهٔ نسخهٔ قبلی متن و گوینده‌هاست و تا بازسازی، کپی/خروجی Word غیرفعال است.
              </p>
            )}

            {activeTab === 'transcript' && outputs.transcript && (
              <p className="whitespace-pre-wrap text-sm leading-8 text-white/85">
                {segments.map((segment) => segment.text).join(' ')}
              </p>
            )}
            {activeTab === 'diarization' && outputs.diarization && (
              <div className="space-y-3">
                {segments.map((segment) => (
                  <button
                    key={segment.id}
                    type="button"
                    onClick={() => playAt(segment.start)}
                    className="block w-full rounded-lg p-2 text-right hover:bg-white/5"
                  >
                    <span className="ml-2 font-mono text-xs text-amber-300">{formatTime(segment.start)}</span>
                    <span className="ml-2 text-xs font-bold text-white/65">
                      {speakers.find((item) => item.id === segment.speakerId)?.name || 'گوینده نامشخص'}
                    </span>
                    {segment.simultaneous && <span className="ml-2 text-xs text-amber-200">هم‌زمان</span>}
                    <span className="block text-sm leading-7 text-white/85">{segment.text}</span>
                  </button>
                ))}
              </div>
            )}
            {activeTab === 'summary' && outputs.summary && (
              insights ? (
                <div className="space-y-4 text-sm leading-8 text-white/85">
                  <p className="whitespace-pre-wrap">{insights.summary}</p>
                  {insights.open_questions.length > 0 && (
                    <div>
                      <h3 className="font-bold text-amber-200">پرسش‌های باز</h3>
                      <ul className="list-inside list-disc">
                        {insights.open_questions.map((question, index) => <li key={index}>{question}</li>)}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-sm text-white/55">پس از بازبینی متن و گوینده‌ها، خلاصه را بسازید.</p>
              )
            )}
            {activeTab === 'tasks' && outputs.tasks && (
              insights ? (
                <div className="space-y-4">
                  {insights.decisions.length > 0 && (
                    <div>
                      <h3 className="mb-2 text-sm font-bold text-amber-200">تصمیم‌ها</h3>
                      <ul className="list-inside list-disc space-y-1 text-sm leading-7 text-white/85">
                        {insights.decisions.map((decision, index) => <li key={index}>{decision}</li>)}
                      </ul>
                    </div>
                  )}
                  {insights.tasks.length > 0 ? (
                    <ol className="space-y-2">
                      {insights.tasks.map((task, index) => (
                        <li key={index}>
                          <button
                            type="button"
                            onClick={() => playAt(task.source_time)}
                            disabled={task.source_time === null}
                            className="w-full rounded-lg border border-white/5 p-3 text-right hover:border-amber-400/30 disabled:cursor-default disabled:opacity-80"
                          >
                            <span className="block text-sm font-semibold text-white/90">{task.title}</span>
                            <span className="mt-1 block text-xs leading-6 text-white/55">
                              مسئول: {task.owner || 'نامشخص'} · موعد: {task.due || 'نامشخص'} · منبع: {task.source_time === null ? 'نامشخص' : formatTime(task.source_time)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="text-sm text-white/55">تسکی در متن جلسه به‌طور صریح مشخص نشد.</p>
                  )}
                  {!outputs.summary && insights.open_questions.length > 0 && (
                    <div>
                      <h3 className="mb-2 text-sm font-bold text-amber-200">پرسش‌های باز</h3>
                      <ul className="list-inside list-disc text-sm leading-7 text-white/85">
                        {insights.open_questions.map((question, index) => <li key={index}>{question}</li>)}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-sm text-white/55">پس از بازبینی متن و گوینده‌ها، تسک‌ها و تصمیم‌ها را بسازید.</p>
              )
            )}
          </div>
        </>
      )}
    </section>
  )
}
