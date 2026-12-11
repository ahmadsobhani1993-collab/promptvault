'use client'

import { useRef, useState, type ChangeEvent } from 'react'
import { saveAs } from 'file-saver'
import ToolAuthGuard from './ToolAuthGuard'
import { useLocale } from '@/lib/use-locale'
import { PDF_TO_WORD_MAX_BYTES, PDF_TO_WORD_MAX_PAGES } from '@/lib/pdf2word/constants'

type OcrMode = 'auto' | 'force' | 'off' | 'server'
type OcrLang = 'fas+eng' | 'fas' | 'eng'
type OcrQuality = 'fast' | 'normal' | 'high'

const SELECT_CLASS = 'rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm disabled:opacity-60'
const SERVER_MAX_MB = 40
const OCR_BASE = process.env.NEXT_PUBLIC_OCR_URL || ''

interface ServerConversion {
  markdown: string
  docx: Blob
}

function formatEta(seconds: number, isEn: boolean): string {
  if (seconds < 60) return isEn ? `about ${Math.ceil(seconds)} sec left` : `حدود ${Math.ceil(seconds)} ثانیه باقی‌مانده`
  const minutes = Math.ceil(seconds / 60)
  return isEn ? `about ${minutes} min left` : `حدود ${minutes} دقیقه باقی‌مانده`
}

async function convertOnServer(
  file: File, first: string, last: string, signal: AbortSignal, onStatus: (s: string) => void,
): Promise<ServerConversion> {
  const tokRes = await fetch('/api/ocr-token', { method: 'POST' })
  if (!tokRes.ok) throw new Error('برای استفاده از OCR دقیق باید وارد حساب کاربری شوید.')
  const { token } = await tokRes.json()

  const fd = new FormData()
  fd.append('file', file)
  if (first) fd.append('first', first)
  if (last) fd.append('last', last)

  onStatus('در حال ارسال فایل به سرور…')
  const res = await fetch(`${OCR_BASE}/jobs`, {
    method: 'POST', body: fd, headers: { Authorization: `Bearer ${token}` }, signal,
  })
  if (!res.ok) {
    throw new Error(
      res.status === 429 ? 'سرور مشغول است؛ چند دقیقه دیگر تلاش کنید.'
      : res.status === 413 ? 'حجم فایل برای سرور زیاد است.'
      : `ارسال ناموفق بود (${res.status})`,
    )
  }
  const { id } = await res.json()

  for (;;) {
    await new Promise((r) => setTimeout(r, 3000))
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
    const j = await (await fetch(`${OCR_BASE}/jobs/${id}`, { signal })).json()
    if (j.status === 'done') {
      if (typeof j.md !== 'string') throw new Error('خروجی Markdown سرور معتبر نیست.')
      const docxRes = await fetch(`${OCR_BASE}/jobs/${id}/docx`, { signal })
      if (!docxRes.ok) throw new Error(`دریافت فایل Word سرور ناموفق بود (${docxRes.status}).`)
      return { markdown: j.md, docx: await docxRes.blob() }
    }
    if (j.status === 'error') throw new Error(j.error || 'خطا در پردازش سرور')
    onStatus(j.status === 'queued' ? 'در صف سرور…' : 'OCR روی سرور در حال انجام است (ممکن است چند دقیقه طول بکشد)…')
  }
}

export default function PdfToWordConverter() {
  const isEn = useLocale() === 'en'
  const [file, setFile] = useState<File | null>(null)
  const [ocrMode, setOcrMode] = useState<OcrMode>('auto')
  const [ocrLang, setOcrLang] = useState<OcrLang>('fas+eng')
  const [quality, setQuality] = useState<OcrQuality>('normal')
  const [firstPage, setFirstPage] = useState('')
  const [lastPage, setLastPage] = useState('')
  const [markdown, setMarkdown] = useState('')
  const [nativeDocx, setNativeDocx] = useState<Blob | null>(null)
  const [loading, setLoading] = useState(false)
  const [creatingDocx, setCreatingDocx] = useState(false)
  const [progress, setProgress] = useState(0)
  const [statusText, setStatusText] = useState('')
  const [errorDetails, setErrorDetails] = useState<string | null>(null)
  const abortControllerRef = useRef<AbortController | null>(null)
  const ocrStartedAtRef = useRef<number | null>(null)
  const maxFileSizeMb = PDF_TO_WORD_MAX_BYTES / (1024 * 1024)
  const baseName = (file?.name || 'document').replace(/\.pdf$/i, '')

  const normalizePageInput = (value: string) => value
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/\D/g, '')

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0] ?? null
    setMarkdown('')
    setNativeDocx(null)
    setProgress(0)
    setStatusText('')
    setErrorDetails(null)

    if (!selected) {
      setFile(null)
      return
    }

    if (selected.type !== 'application/pdf' && !selected.name.toLowerCase().endsWith('.pdf')) {
      setFile(null)
      setErrorDetails(isEn ? 'Please choose a valid PDF file.' : 'لطفاً یک فایل PDF معتبر انتخاب کنید.')
      return
    }

    setFile(selected)
    const selectedLimitMb = ocrMode === 'server' ? SERVER_MAX_MB : maxFileSizeMb
    if (selected.size > selectedLimitMb * 1024 * 1024) {
      setErrorDetails(
        isEn
          ? `The maximum file size is ${selectedLimitMb} MB.`
          : `حداکثر حجم فایل ${selectedLimitMb} مگابایت است.`,
      )
    }
  }

  const convert = async () => {
    if (!file) return
    const maxFileSizeBytes = ocrMode === 'server'
      ? SERVER_MAX_MB * 1024 * 1024
      : PDF_TO_WORD_MAX_BYTES
    if (file.size > maxFileSizeBytes) {
      setErrorDetails(
        isEn
          ? `The maximum file size is ${ocrMode === 'server' ? SERVER_MAX_MB : maxFileSizeMb} MB.`
          : `حداکثر حجم فایل ${ocrMode === 'server' ? SERVER_MAX_MB : maxFileSizeMb} مگابایت است.`,
      )
      return
    }
    if (ocrMode === 'server' && !OCR_BASE) {
      setErrorDetails(isEn ? 'The OCR server URL is not configured.' : 'آدرس سرور OCR تنظیم نشده است.')
      return
    }

    const first = firstPage ? Number(firstPage) : undefined
    const last = lastPage ? Number(lastPage) : undefined
    if (
      (first !== undefined && (!Number.isSafeInteger(first) || first < 1))
      || (last !== undefined && (!Number.isSafeInteger(last) || last < 1))
      || (first !== undefined && last !== undefined && first > last)
    ) {
      setErrorDetails(isEn ? 'Enter a valid page range.' : 'بازهٔ صفحه را به‌درستی وارد کنید.')
      return
    }

    setLoading(true)
    setMarkdown('')
    setNativeDocx(null)
    setProgress(0)
    setErrorDetails(null)
    setStatusText(
      ocrMode === 'server'
        ? (isEn ? 'Preparing server OCR...' : 'در حال آماده‌سازی OCR سرور...')
        : (isEn ? 'Preparing the PDF in your browser...' : 'در حال آماده‌سازی PDF در مرورگر شما...'),
    )
    ocrStartedAtRef.current = null
    const controller = new AbortController()
    abortControllerRef.current = controller

    try {
      let result: string
      let generatedDocx: Blob | null = null
      if (ocrMode === 'server') {
        setProgress(30)
        const serverResult = await convertOnServer(
          file,
          firstPage,
          lastPage,
          controller.signal,
          setStatusText,
        )
        result = serverResult.markdown
        generatedDocx = serverResult.docx
      } else {
        const { pdfToMarkdown } = await import('@/lib/pdf2word/extract')
        result = await pdfToMarkdown(file, {
          ocr: ocrMode,
          lang: ocrLang,
          quality,
          firstPage: first,
          lastPage: last,
          signal: controller.signal,
          onProgress: ({ phase, done, total, note }) => {
            if (phase === 'text') {
              setProgress(Math.round((done / total) * 10))
              setStatusText(
                isEn
                  ? `Reading text: ${done} of ${total} pages`
                  : `خواندن متن: ${done} از ${total} صفحه`,
              )
              return
            }

            if (done === 0) {
              ocrStartedAtRef.current = null
              setProgress(10)
              setStatusText(note || (isEn ? 'Starting OCR...' : 'در حال آماده‌سازی OCR...'))
              return
            }

            const startedAt = ocrStartedAtRef.current ?? Date.now()
            ocrStartedAtRef.current = startedAt
            const elapsedSeconds = (Date.now() - startedAt) / 1000
            const secondsPerPage = elapsedSeconds / done
            const remainingSeconds = secondsPerPage * (total - done)
            setProgress(10 + Math.round((done / total) * 90))
            setStatusText(
              `${isEn ? `OCR: ${done} of ${total} pages` : `OCR: ${done} از ${total} صفحه`} · ${formatEta(remainingSeconds, isEn)}`,
            )
          },
        })
      }
      setMarkdown(result)
      setNativeDocx(generatedDocx)
      setProgress(100)
      setStatusText(
        isEn
          ? 'Conversion complete. Review the extracted text, then download the Word file.'
          : 'تبدیل انجام شد. متن استخراج‌شده را بررسی کنید و سپس فایل Word را بگیرید.',
      )
    } catch (error: unknown) {
      console.error('[PDF to Word]', error)
      const cancelled = controller.signal.aborted
        || (error instanceof DOMException && error.name === 'AbortError')
      setErrorDetails(
        cancelled
          ? (isEn ? 'Conversion cancelled.' : 'تبدیل لغو شد.')
          : (error instanceof Error
            ? error.message
            : (isEn ? 'Could not process this PDF.' : 'پردازش این فایل PDF انجام نشد.')),
      )
      setStatusText(isEn ? 'Process stopped.' : 'فرآیند متوقف شد.')
    } finally {
      if (abortControllerRef.current === controller) abortControllerRef.current = null
      setLoading(false)
    }
  }

  const downloadDocx = async () => {
    if (!markdown.trim()) return
    setCreatingDocx(true)
    setErrorDetails(null)
    try {
      let blob = nativeDocx
      if (!blob) {
        const { markdownToDocxBlob } = await import('@/lib/pdf2word/markdown-to-docx')
        blob = await markdownToDocxBlob(markdown)
      }
      saveAs(blob, `${baseName}.docx`)
    } catch (error: unknown) {
      console.error('[PDF to Word DOCX export]', error)
      setErrorDetails(
        error instanceof Error
          ? error.message
          : (isEn ? 'Could not create the Word document.' : 'ساخت فایل Word انجام نشد.'),
      )
    } finally {
      setCreatingDocx(false)
    }
  }

  const downloadMarkdown = () => {
    if (!markdown.trim()) return
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
    saveAs(blob, `${baseName}.md`)
  }

  return (
    <ToolAuthGuard
      toolName={isEn ? 'browser-based PDF to Word converter' : 'تبدیل PDF به Word در مرورگر'}
      description={isEn
        ? 'Browser modes keep your PDF on your device. Server OCR temporarily uploads it for processing.'
        : 'در حالت‌های مرورگر فایل روی دستگاه شما می‌ماند؛ OCR سرور فایل را موقتاً برای پردازش ارسال می‌کند.'}
    >
      <div className="mx-auto max-w-3xl rounded-2xl border border-white/10 bg-zinc-950 p-5 text-white shadow-xl sm:p-6">
        <h1 className="mb-2 text-2xl font-black text-amber-400">
          {isEn ? 'Convert PDF to Word in your browser' : 'تبدیل PDF به Word در مرورگر'}
        </h1>
        <p className="mb-5 text-sm leading-7 text-zinc-400">
          {isEn
            ? `The PDF stays on your device. Scanned pages use Persian and English OCR. Limit: ${maxFileSizeMb} MB and ${PDF_TO_WORD_MAX_PAGES} pages. Images and exact page layout are not preserved.`
            : `فایل PDF روی دستگاه شما می‌ماند. صفحات اسکن‌شده با OCR فارسی و انگلیسی پردازش می‌شوند. سقف: ${maxFileSizeMb} مگابایت و ${PDF_TO_WORD_MAX_PAGES} صفحه. تصویرها و صفحه‌آرایی دقیق منتقل نمی‌شوند.`}
        </p>
        <p className="mb-5 text-sm leading-7 text-zinc-400">
          {isEn
            ? 'In “Precise OCR (server)” mode, the file is temporarily sent to our server for processing and deleted afterward; in browser modes, the file is not sent anywhere.'
            : 'در حالت «OCR دقیق (سرور)» فایل موقتاً برای پردازش به سرور ما ارسال و پس از اتمام پاک می‌شود؛ در حالت‌های مرورگر فایل به جایی ارسال نمی‌شود.'}
        </p>

        <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5">
          <label className="block">
            <span className="mb-2 block text-sm font-medium text-zinc-200">
              {isEn ? 'Choose a PDF file' : 'انتخاب فایل PDF'}
            </span>
            <input
              type="file"
              accept=".pdf,application/pdf"
              onChange={handleFileChange}
              disabled={loading}
              className="block w-full text-sm text-zinc-300 file:ml-3 file:rounded-lg file:border-0 file:bg-amber-500 file:px-4 file:py-2 file:font-bold file:text-black"
            />
          </label>

          {file && (
            <p className="break-all text-xs text-zinc-400">
              {file.name} · {(file.size / (1024 * 1024)).toFixed(1)} MB
            </p>
          )}

          <div className="grid gap-3 text-sm sm:grid-cols-2">
            <label className="flex flex-wrap items-center justify-between gap-2 text-zinc-200">
              <span>{isEn ? 'Scanned-page OCR:' : 'OCR صفحات اسکن‌شده:'}</span>
              <select
                value={ocrMode}
                onChange={(event) => {
                  const nextMode = event.target.value as OcrMode
                  setOcrMode(nextMode)
                  const limit = nextMode === 'server' ? SERVER_MAX_MB : maxFileSizeMb
                  if (file && file.size > limit * 1024 * 1024) {
                    setErrorDetails(
                      isEn
                        ? `The maximum file size is ${limit} MB.`
                        : `حداکثر حجم فایل ${limit} مگابایت است.`,
                    )
                  }
                }}
                disabled={loading}
                className={SELECT_CLASS}
              >
                <option value="auto">{isEn ? 'Automatic' : 'خودکار'}</option>
                <option value="force">{isEn ? 'OCR every page' : 'OCR همهٔ صفحه‌ها'}</option>
                <option value="off">{isEn ? 'Do not use OCR' : 'بدون OCR'}</option>
                <option value="server">OCR دقیق فارسی (سرور) — برای اسکن کتاب</option>
              </select>
            </label>

            <label className="flex flex-wrap items-center justify-between gap-2 text-zinc-200">
              <span>{isEn ? 'OCR language:' : 'زبان OCR:'}</span>
              <select
                value={ocrLang}
                onChange={(event) => setOcrLang(event.target.value as OcrLang)}
                disabled={loading || ocrMode === 'server'}
                className={SELECT_CLASS}
              >
                <option value="fas+eng">{isEn ? 'Persian + English' : 'فارسی + انگلیسی'}</option>
                <option value="fas">{isEn ? 'Persian only (faster)' : 'فقط فارسی (سریع‌تر)'}</option>
                <option value="eng">{isEn ? 'English only' : 'فقط انگلیسی'}</option>
              </select>
            </label>

            <label className="flex flex-wrap items-center justify-between gap-2 text-zinc-200">
              <span>{isEn ? 'OCR quality:' : 'کیفیت OCR:'}</span>
              <select
                value={quality}
                onChange={(event) => setQuality(event.target.value as OcrQuality)}
                disabled={loading || ocrMode === 'server'}
                className={SELECT_CLASS}
              >
                <option value="fast">{isEn ? 'Fast' : 'سریع'}</option>
                <option value="normal">{isEn ? 'Balanced' : 'متوسط'}</option>
                <option value="high">{isEn ? 'High (slower)' : 'دقیق (کندتر)'}</option>
              </select>
            </label>

            <fieldset className="flex flex-wrap items-center justify-between gap-2 text-zinc-200">
              <legend className="sr-only">{isEn ? 'Page range' : 'بازهٔ صفحه'}</legend>
              <span>{isEn ? 'Page range:' : 'بازهٔ صفحه:'}</span>
              <span className="flex items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label={isEn ? 'First page' : 'صفحهٔ شروع'}
                  placeholder={isEn ? 'From' : 'از'}
                  value={firstPage}
                  onChange={(event) => setFirstPage(normalizePageInput(event.target.value))}
                  disabled={loading}
                  className={`${SELECT_CLASS} w-20 text-center`}
                />
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label={isEn ? 'Last page' : 'صفحهٔ پایان'}
                  placeholder={isEn ? 'To' : 'تا'}
                  value={lastPage}
                  onChange={(event) => setLastPage(normalizePageInput(event.target.value))}
                  disabled={loading}
                  className={`${SELECT_CLASS} w-20 text-center`}
                />
              </span>
            </fieldset>
          </div>
          <p className="text-xs leading-6 text-zinc-500">
            {isEn
              ? 'Try 2–3 pages first to check OCR quality. For speed, choose Fast and a single language.'
              : 'برای سنجش کیفیت، ابتدا ۲ تا ۳ صفحه را امتحان کنید. برای سرعت بیشتر «سریع» و یک زبان را انتخاب کنید.'}
          </p>
          {ocrMode === 'server' && (
            <p className="text-xs leading-6 text-zinc-500">
              {isEn
                ? `Server mode: up to 30 pages per request and ${SERVER_MAX_MB} MB.`
                : `حالت سرور: حداکثر ۳۰ صفحه در هر درخواست و ${SERVER_MAX_MB} مگابایت.`}
            </p>
          )}

          {(loading || statusText) && (
            <div aria-live="polite">
              <div className="mb-1 flex justify-between gap-3 text-xs text-zinc-400">
                <span>{statusText}</span>
                <span className="shrink-0">{progress}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                <div className="h-full bg-amber-500 transition-all" style={{ width: `${progress}%` }} />
              </div>
            </div>
          )}

          {errorDetails && (
            <div role="alert" className="break-words rounded-xl border border-red-500/30 bg-red-950/40 p-3 text-sm text-red-300">
              {errorDetails}
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={
                !file
                || loading
                || file.size > (ocrMode === 'server' ? SERVER_MAX_MB * 1024 * 1024 : PDF_TO_WORD_MAX_BYTES)
              }
              onClick={convert}
              className="rounded-xl bg-amber-500 px-5 py-3 font-bold text-black transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading
                ? (isEn
                  ? (ocrMode === 'server' ? 'Converting on server...' : 'Converting in browser...')
                  : (ocrMode === 'server' ? 'در حال تبدیل روی سرور...' : 'در حال تبدیل در مرورگر...'))
                : (isEn ? 'Extract text' : 'استخراج متن')}
            </button>
            {loading && (
              <button
                type="button"
                onClick={() => abortControllerRef.current?.abort()}
                className="rounded-xl border border-zinc-700 px-5 py-3 text-sm text-zinc-200 transition hover:border-zinc-500"
              >
                {isEn ? 'Cancel' : 'لغو'}
              </button>
            )}
          </div>
        </div>

        {markdown && (
          <section className="mt-6 space-y-3">
            <label htmlFor="pdf-word-markdown" className="block text-sm font-bold text-zinc-200">
              {isEn ? 'Extracted Markdown source (editable)' : 'متن Markdown استخراج‌شده (قابل ویرایش)'}
            </label>
            <textarea
              id="pdf-word-markdown"
              dir="auto"
              value={markdown}
              onChange={(event) => {
                setMarkdown(event.target.value)
                setNativeDocx(null)
              }}
              spellCheck={false}
              className="h-[420px] w-full rounded-xl border border-zinc-700 bg-zinc-950 p-4 text-sm leading-7 text-zinc-100"
            />
            <button
              type="button"
              disabled={creatingDocx}
              onClick={downloadDocx}
              className="rounded-xl bg-amber-500 px-5 py-3 font-bold text-black transition hover:bg-amber-400 disabled:opacity-50"
            >
              {creatingDocx
                ? (isEn ? 'Creating Word file...' : 'در حال ساخت فایل Word...')
                : (isEn ? 'Download Word (.docx)' : 'دانلود Word (.docx)')}
            </button>
            <button
              type="button"
              onClick={downloadMarkdown}
              className="rounded-xl border border-zinc-700 px-5 py-3 font-bold text-white transition hover:bg-zinc-800"
            >
              {isEn ? 'Download Markdown (.md)' : 'دانلود Markdown (.md)'}
            </button>
          </section>
        )}
      </div>
    </ToolAuthGuard>
  )
}
