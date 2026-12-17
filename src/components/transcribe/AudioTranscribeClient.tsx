'use client'

import Link from 'next/link'
import { useRef, useState } from 'react'
import type { TranscriptSegment } from '@/lib/live-transcribe'
import { encodePcm16kWav, extractAudioWav16k, MAX_AUDIO_MB, readPcm16kMonoWav } from '@/lib/audio'
import { toSrt, toTxt } from '@/lib/subtitle'
import { useAuth } from '@/lib/use-auth'
import AuthGate from './AuthGate'
import { useLocale } from '@/lib/use-locale'
import { localizedPath } from '@/lib/locale-path'
import MeetingCompanion from './MeetingCompanion'
import { usesMeetingTranscription, type MeetingOutputSelection } from '@/lib/meeting-transcription'

const fmt = (t: number) => {
  const m = Math.floor(t / 60)
  const s = Math.floor(t % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

function getNonOverlappingChunk(previous: string, next: string): string {
  const previousTokens = previous.trim().split(/\s+/).filter(Boolean)
  const nextTokens = next.trim().split(/\s+/).filter(Boolean)
  if (!previousTokens.length) return nextTokens.join(' ')
  const normalize = (token: string) => token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLocaleLowerCase()
  const previousNormalized = previousTokens.map(normalize)
  const nextNormalized = nextTokens.map(normalize)
  const maxOverlap = Math.min(12, previousTokens.length, nextTokens.length)
  for (let count = maxOverlap; count > 0; count--) {
    if (previousNormalized.slice(-count).join(' ') === nextNormalized.slice(0, count).join(' ')) {
      return nextTokens.slice(count).join(' ')
    }
  }
  return nextTokens.join(' ')
}

export default function AudioTranscribeClient() {
  const isEn = useLocale() === 'en'
  const auth = useAuth()

  const [status, setStatus] = useState('')
  const [segments, setSegments] = useState<TranscriptSegment[]>([])
  const [fileName, setFileName] = useState('')
  const [progress, setProgress] = useState(0)
  const [busy, setBusy] = useState(false)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [activeMeeting, setActiveMeeting] = useState<{ file: File; outputs: MeetingOutputSelection } | null>(null)
  const [outputs, setOutputs] = useState<MeetingOutputSelection>({
    transcript: true,
    diarization: false,
    summary: false,
    tasks: false,
  })
  const [consent, setConsent] = useState(false)
  const stopRef = useRef(false)
  const activeRequestRef = useRef<AbortController | null>(null)

  const baseName = fileName.replace(/\.[^.]+$/, '') || 'transcript'

  const dl = (name: string, content: string, mime = 'text/plain') => {
    const blob = new Blob(['\uFEFF' + content], { type: mime + ';charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  }

  const selectFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setFileName(file.name)
    setSegments([])
    setProgress(0)
    setActiveMeeting(null)
    setConsent(false)
    setOutputs({ transcript: true, diarization: false, summary: false, tasks: false })

    if (!file.type.startsWith('audio/')) {
      setSelectedFile(null)
      setStatus(isEn ? '❌ Audio files only — use the subtitle studio for video.' : '❌ فقط فایل صوتی — برای ویدیو به استودیو زیرنویس برو')
      return
    }
    if (file.size > MAX_AUDIO_MB * 1024 * 1024) {
      setSelectedFile(null)
      setStatus(isEn ? `❌ File exceeds ${MAX_AUDIO_MB}MB.` : `❌ فایل بزرگ‌تر از ${MAX_AUDIO_MB}MB است`)
      return
    }

    setSelectedFile(file)
    setStatus('')
  }

  const runTextTranscription = async (file: File) => {
    setSegments([])
    setProgress(0)
    setBusy(true)
    stopRef.current = false

    try {
      setStatus(isEn ? '1. Preparing audio in your browser…' : '۱. آماده‌سازی صدا در مرورگر…')
      const wav = await extractAudioWav16k(file)
      const samples = await readPcm16kMonoWav(wav)
      if (stopRef.current) {
        setStatus(isEn ? '⏹ Stopped.' : '⏹ متوقف شد.')
        return
      }
      if (samples.length < 8000) {
        throw new Error(isEn ? 'No usable audio was found in the file.' : 'صدای قابل پردازشی در فایل پیدا نشد.')
      }
      let totalAmplitude = 0
      const sampleStep = Math.max(1, Math.floor(samples.length / 20000))
      for (let i = 0; i < samples.length; i += sampleStep) totalAmplitude += Math.abs(samples[i])
      const averageAmplitude = totalAmplitude / Math.ceil(samples.length / sampleStep)
      if (averageAmplitude < 1) {
        setStatus(isEn ? '❌ This file contains no usable audio (silence).' : '❌ این فایل صدای قابل استفاده ندارد (سکوت)')
        setBusy(false)
        return
      }

      const chunkSamples = 16000 * 30
      const strideSamples = 16000 * 29
      const chunkCount = Math.max(1, Math.ceil(Math.max(0, samples.length - chunkSamples) / strideSamples) + 1)
      const failedChunks: { number: number; reason: string }[] = []
      let transcriptSoFar = ''
      for (let index = 0, startSample = 0; startSample < samples.length; index++, startSample += strideSamples) {
        if (stopRef.current) break
        const endSample = Math.min(samples.length, startSample + chunkSamples)
        const audio = encodePcm16kWav(samples, startSample, endSample)
        let chunkText = ''
        let lastError: Error | null = null

        for (let attempt = 0; attempt < 2; attempt++) {
          if (stopRef.current) break
          const controller = new AbortController()
          activeRequestRef.current = controller
          const formData = new FormData()
          formData.append('audio', audio, `audio-${index + 1}.wav`)
          formData.append('language', 'auto')
          try {
            setStatus(isEn
              ? `Transcribing part ${index + 1} of ${chunkCount} through the app server…`
              : `در حال ارسال بخش ${index + 1} از ${chunkCount} به سرویس رونویسی…`)
            const response = await fetch('/api/transcribe-audio', {
              method: 'POST',
              body: formData,
              headers: { 'x-transcription-request-id': crypto.randomUUID() },
              signal: AbortSignal.any([controller.signal, AbortSignal.timeout(100000)]),
            })
            const result = await response.json() as { text?: unknown; error?: unknown }
            if (!response.ok) {
              throw new Error(typeof result.error === 'string' ? result.error : `HTTP ${response.status}`)
            }
            if (typeof result.text !== 'string') throw new Error(isEn ? 'The transcription service returned an invalid response.' : 'پاسخ سرویس رونویسی معتبر نیست.')
            chunkText = result.text.trim()
            lastError = null
            break
          } catch (error) {
            if (controller.signal.aborted && stopRef.current) break
            lastError = error instanceof Error ? error : new Error(String(error))
          } finally {
            if (activeRequestRef.current === controller) activeRequestRef.current = null
          }
        }

        if (stopRef.current) break
        if (lastError) failedChunks.push({ number: index + 1, reason: lastError.message })
        if (chunkText) {
          const uniqueText = getNonOverlappingChunk(transcriptSoFar, chunkText)
          transcriptSoFar = `${transcriptSoFar} ${uniqueText}`.trim()
          if (!uniqueText) {
            setProgress(Math.round(((index + 1) / chunkCount) * 100))
            continue
          }
          setSegments((previous) => [...previous, {
            text: uniqueText,
            start: startSample / 16000,
            end: endSample / 16000,
          }])
        }
        setProgress(Math.round(((index + 1) / chunkCount) * 100))
      }
      if (stopRef.current) setStatus(isEn ? '⏹ Stopped.' : '⏹ متوقف شد.')
      else if (failedChunks.length) setStatus(isEn
        ? `⚠️ Parts ${failedChunks.map(({ number, reason }) => `${number}: ${reason}`).join(' | ')}`
        : `⚠️ ${failedChunks.map(({ number, reason }) => `بخش ${number}: ${reason}`).join(' | ')}`)
      else setStatus(isEn ? '✅ Done — edit the transcript and export it.' : '✅ تمام شد — متن را ادیت و خروجی بگیر')
    } catch (err: any) {
      setStatus('❌ ' + (err?.message || String(err)))
    } finally {
      activeRequestRef.current = null
      setBusy(false)
    }
  }

  const startSelectedFlow = () => {
    if (!selectedFile) return
    const hasOutput = Object.values(outputs).some(Boolean)
    if (!hasOutput) {
      setStatus(isEn ? 'Select at least one output.' : 'حداقل یکی از خروجی‌ها را انتخاب کنید.')
      return
    }

    const meetingSelected = usesMeetingTranscription(outputs)
    if (meetingSelected && !consent) {
      setStatus('برای پردازش جلسه ابتدا تأیید کنید که شرکت‌کننده‌ها مطلع هستند.')
      return
    }
    setStatus('')
    if (meetingSelected) {
      setSegments([])
      setActiveMeeting({ file: selectedFile, outputs })
      return
    }
    void runTextTranscription(selectedFile)
  }

  if (auth === 'checking') return <div className="p-10 text-center text-sm text-white/40">{isEn ? 'Checking sign-in…' : 'در حال بررسی…'}</div>
  if (auth === 'no') return <AuthGate />

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 lg:p-6" dir={isEn ? 'ltr' : 'rtl'}>
      {/* ─── Top Bar ─── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-extrabold text-white lg:text-xl">{isEn ? '🎙️ Audio transcription' : '🎙️ تبدیل فایل صوتی به متن'}</h2>
          <p className="mt-0.5 max-w-[60vw] truncate text-[11px] text-white/40" title={fileName}>
            {fileName || (isEn ? `MP3 / WAV / M4A — up to ${MAX_AUDIO_MB}MB` : 'MP3 / WAV / M4A — تا ' + MAX_AUDIO_MB + 'MB')}
          </p>
        </div>
        <Link href={localizedPath(isEn ? 'en' : 'fa', '/subtitle')} className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white/70 transition hover:border-amber-500/40 hover:text-amber-300">
          {isEn ? '🎬 Video subtitle studio' : '🎬 استودیو زیرنویس ویدیو'}
        </Link>
      </div>

      {/* ─── Import / Status strip ─── */}
      <div className="rounded-2xl border border-white/10 bg-zinc-900/60 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="cursor-pointer rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-black transition hover:bg-amber-400">
            {isEn ? '📥 Choose audio file' : '📥 وارد کردن فایل صوتی'}
            <input type="file" accept="audio/*" disabled={busy || Boolean(activeMeeting)} onChange={selectFile} className="hidden" />
          </label>

          {busy && (
            <button
              onClick={() => { stopRef.current = true; activeRequestRef.current?.abort() }}
              className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs text-red-400 transition hover:bg-red-500/20"
            >
              {isEn ? '⏹ Stop' : '⏹ توقف'}
            </button>
          )}

          {segments.length > 0 && (
            <span className="ms-auto rounded-md bg-white/5 px-2 py-1 text-[11px] text-white/40">{segments.length} {isEn ? 'segments' : 'سگمنت'}</span>
          )}
        </div>

        {busy && (
          <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-amber-500 transition-all" style={{ width: `${progress}%` }} />
          </div>
        )}

        {status && (
          <div
            className={`mt-3 rounded-lg px-3 py-2 text-xs ${
              status.startsWith('✅')
                ? 'bg-emerald-500/10 text-emerald-400'
                : status.startsWith('❌')
                ? 'bg-red-500/10 text-red-400'
                : status.startsWith('⚠️')
                ? 'bg-amber-500/10 text-amber-400'
                : 'bg-white/5 text-white/60'
            }`}
          >
            {status}
          </div>
        )}
      </div>

      {selectedFile && !activeMeeting && (
        <section className="space-y-4 rounded-2xl border border-white/10 bg-zinc-900/60 p-4" aria-labelledby="transcription-options-title">
          <div>
            <h3 id="transcription-options-title" className="text-sm font-bold text-amber-200">
              {isEn ? 'Choose outputs' : 'خروجی‌های موردنیاز را انتخاب کنید'}
            </h3>
            <p className="mt-1 text-xs text-white/50">
              {isEn ? 'Select at least one output.' : 'حداقل یک گزینه باید انتخاب شده باشد.'}
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {([
              ['transcript', 'تبدیل به متن', 'Transcribe'],
              ['diarization', 'تفکیک گوینده‌ها (متن جلسه به‌صورت دیالوگ)', 'Separate speakers (dialogue)'],
              ['summary', 'خلاصه جلسه', 'Meeting summary'],
              ['tasks', 'استخراج تسک‌ها و تصمیم‌ها', 'Extract tasks and decisions'],
            ] as const).map(([key, faLabel, enLabel]) => (
              <label key={key} className="flex items-start gap-3 rounded-xl border border-white/10 bg-black/20 p-3 text-sm text-white/80">
                <input
                  type="checkbox"
                  checked={outputs[key]}
                  disabled={busy}
                  onChange={(event) => setOutputs((current) => ({ ...current, [key]: event.target.checked }))}
                  className="mt-1 accent-amber-400"
                />
                <span>{isEn ? enLabel : faLabel}</span>
              </label>
            ))}
          </div>

          {(outputs.diarization || outputs.summary || outputs.tasks) && (
            <label className="flex items-start gap-3 rounded-xl border border-amber-400/20 bg-amber-400/5 p-3 text-sm leading-6 text-white/80">
              <input
                type="checkbox"
                checked={consent}
                disabled={busy}
                onChange={(event) => setConsent(event.target.checked)}
                className="mt-1 accent-amber-400"
              />
              <span>شرکت‌کننده‌ها از ضبط و پردازش صدا اطلاع دارند</span>
            </label>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={startSelectedFlow}
              disabled={
                busy ||
                !Object.values(outputs).some(Boolean) ||
                ((outputs.diarization || outputs.summary || outputs.tasks) && !consent)
              }
              className="rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-bold text-black transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {outputs.diarization || outputs.summary || outputs.tasks
                ? (isEn ? 'Continue to meeting transcription' : 'شروع پردازش جلسه')
                : (isEn ? 'Start transcription' : 'شروع تبدیل به متن')}
            </button>
            {outputs.diarization || outputs.summary || outputs.tasks ? (
              <p className="text-xs leading-5 text-white/45">
                {isEn
                  ? 'Meeting audio is sent once to the secured Cloudflare Worker. Summary and tasks are generated after you review the transcript.'
                  : 'صدای جلسه یک‌بار به Worker امن Cloudflare فرستاده می‌شود. خلاصه و تسک‌ها پس از بازبینی متن ساخته می‌شوند.'}
              </p>
            ) : null}
          </div>
        </section>
      )}

      {activeMeeting && (
        <MeetingCompanion
          file={activeMeeting.file}
          outputs={activeMeeting.outputs}
          onChooseAnotherFile={() => setActiveMeeting(null)}
        />
      )}

      {/* ─── Empty State ─── */}
      {!busy && segments.length === 0 && !selectedFile && !activeMeeting && (
        <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border-2 border-dashed border-white/10 bg-zinc-900/30 py-20 text-center">
          <div className="text-4xl">🎙️</div>
          <div>
            <p className="text-sm font-bold text-white/80">{isEn ? 'Choose an audio file' : 'فایل صوتی را وارد کن'}</p>
            <p className="mt-1 text-xs text-white/40">{isEn ? 'Browser audio processing → secure server transcription → edit → export TXT / SRT' : 'پردازش صدا در مرورگر → ارسال امن به سرویس رونویسی → ویرایش و خروجی TXT / SRT'}</p>
          </div>
        </div>
      )}

      {/* ─── Transcript + Output ─── */}
      {!activeMeeting && segments.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <div className="flex h-full flex-col rounded-2xl border border-white/10 bg-zinc-900/60">
              <div className="border-b border-line p-3 text-xs">
                <strong className="text-white/80">{isEn ? `Edit transcript (${segments.length} segments)` : `ویرایش متن (${segments.length} سگمنت)`}</strong>
              </div>
              <div className="max-h-[30rem] flex-1 space-y-1 overflow-y-auto p-2">
                {segments.map((s, i) => (
                  <div key={i} className="rounded-xl border-r-2 border-transparent p-2.5 transition hover:bg-white/5">
                    <span className="font-mono text-[10px] text-white/40">{fmt(s.start)}</span>
                    <textarea
                      value={s.text}
                      rows={1}
                      onChange={(e) => setSegments(segments.map((x, idx) => (idx === i ? { ...x, text: e.target.value } : x)))}
                      className="mt-1 w-full resize-y bg-transparent text-sm leading-6 text-white/90 outline-none"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <div className="rounded-2xl border border-white/10 bg-zinc-900/60 p-4">
              <strong className="mb-3 block text-sm text-white/80">{isEn ? 'Export' : 'خروجی'}</strong>
              <button
                onClick={() => dl(`${baseName}.txt`, toTxt(segments))}
                className="mb-2 block w-full rounded-xl bg-amber-500 px-4 py-3 text-sm font-bold text-black shadow-lg shadow-amber-500/20 transition hover:bg-amber-400"
              >
                {isEn ? '⬇ Download TXT' : '⬇ دانلود TXT'}
              </button>
              <button
                onClick={() => dl(`${baseName}.srt`, toSrt(segments))}
                className="block w-full rounded-lg border border-white/10 bg-white/5 px-4 py-2 text-xs text-white/70 transition hover:border-amber-500/40 hover:text-amber-300"
              >
                {isEn ? '⬇ Download SRT' : '⬇ دانلود SRT'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
