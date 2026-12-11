import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import type { Worker as TesseractWorker } from 'tesseract.js'
import { classifyScript, countArabic, countLatin, looksReversed, normalizePersian, toLatinDigits } from './text'
import { PDF_TO_WORD_MAX_BYTES, PDF_TO_WORD_MAX_PAGES } from './constants'

type Source = 'text' | 'ocr'

interface Token {
  text: string
  x0: number
  x1: number
  y: number
  size: number
}

interface Line {
  cells: string[]
  text: string
  y: number
  x0: number
  x1: number
  size: number
  rtl: boolean
  source: Source
}

interface PageData {
  lines: Line[]
  height: number
}

export interface ConvertOptions {
  ocr: 'auto' | 'force' | 'off'
  lang?: OcrLang
  quality?: OcrQuality
  firstPage?: number
  lastPage?: number
  onProgress?: (progress: {
    phase: 'text' | 'ocr'
    done: number
    total: number
    note?: string
  }) => void
  signal?: AbortSignal
}

export type OcrLang = 'fas+eng' | 'fas' | 'eng'
export type OcrQuality = 'fast' | 'normal' | 'high'

interface PositionedToken {
  token: Token
  gap: number
  forceSpace: boolean
}

const TERMINAL_PUNCTUATION = /[.!?؟…:؛;»"')\]]$/
const BULLET_LINE = /^[•●▪◦▫■□·\-–—*]\s+(.+)$/
const NUMBERED_LINE = /^([0-9۰-۹٠-٩]{1,3})[.)\-]\s+(.+)$/
const MAX_OCR_CANVAS_PIXELS = 8_000_000
const OCR_TARGET_WIDTH: Record<OcrQuality, number> = {
  fast: 1200,
  normal: 1500,
  high: 2000,
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] || 10
}

function percentile(values: number[], fraction: number): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ?? 0
}

function joinCell(items: PositionedToken[], rtl: boolean, source: Source): string {
  const oppositeScript = rtl ? 'latin' : 'arabic'
  const ordered: PositionedToken[] = []
  let index = 0

  while (index < items.length) {
    if (classifyScript(items[index].token.text) === oppositeScript) {
      let end = index
      while (end < items.length && classifyScript(items[end].token.text) === oppositeScript) end++
      const run = items.slice(index, end)
      if (run.length > 1) {
        run.reverse()
        run.forEach((item, runIndex) => {
          item.forceSpace = runIndex > 0
        })
      }
      ordered.push(...run)
      index = end
    } else {
      ordered.push(items[index])
      index++
    }
  }

  let text = ''
  ordered.forEach((item, itemIndex) => {
    if (
      itemIndex > 0
      && !text.endsWith(' ')
      && !item.token.text.startsWith(' ')
      && (source === 'ocr' || item.forceSpace || item.gap > item.token.size * 0.15)
    ) {
      text += ' '
    }
    text += item.token.text
  })

  return normalizePersian(text).trim()
}

function buildLines(tokens: Token[], source: Source): Line[] {
  if (!tokens.length) return []

  const allText = tokens.map((token) => token.text).join('')
  const pageRtl = countArabic(allText) >= countLatin(allText)
  const sortedByY = [...tokens].sort((a, b) => a.y - b.y)
  const rows: Array<{ y: number; items: Token[] }> = []

  for (const token of sortedByY) {
    const row = rows[rows.length - 1]
    if (row && Math.abs(token.y - row.y) < Math.max(token.size, row.items[0].size) * 0.5) {
      row.items.push(token)
      row.y += (token.y - row.y) / row.items.length
    } else {
      rows.push({ y: token.y, items: [token] })
    }
  }

  const lines: Line[] = []
  for (const { y, items } of rows) {
    const lineText = items.map((item) => item.text).join('')
    const arabicCount = countArabic(lineText)
    const latinCount = countLatin(lineText)
    const rtl = arabicCount + latinCount > 0 ? arabicCount >= latinCount : pageRtl
    items.sort((a, b) => (rtl ? b.x1 - a.x1 : a.x0 - b.x0))

    const size = median(items.map((item) => item.size))
    const cells: PositionedToken[][] = [[]]
    items.forEach((token, index) => {
      const previous = items[index - 1]
      const gap = !previous ? 0 : rtl ? previous.x0 - token.x1 : token.x0 - previous.x1
      if (index > 0 && gap > size * 2.2) cells.push([])
      cells[cells.length - 1].push({ token, gap, forceSpace: false })
    })

    const cellTexts = cells.map((cell) => joinCell(cell, rtl, source)).filter(Boolean)
    if (!cellTexts.length) continue

    lines.push({
      cells: cellTexts,
      text: cellTexts.join(' '),
      y,
      size,
      rtl,
      source,
      x0: Math.min(...items.map((item) => item.x0)),
      x1: Math.max(...items.map((item) => item.x1)),
    })
  }

  return lines
}

async function extractTextTokens(page: PDFPageProxy, pageHeight: number): Promise<Token[]> {
  const content = await page.getTextContent()
  const tokens: Token[] = []

  for (const item of content.items) {
    if (!('str' in item) || !item.str.trim()) continue
    const transform = item.transform
    const size = Math.abs(item.height) || Math.hypot(transform[2], transform[3]) || 10
    tokens.push({
      text: item.str,
      x0: transform[4],
      x1: transform[4] + item.width,
      y: pageHeight - transform[5],
      size,
    })
  }

  return tokens
}

async function createOcrWorker(
  language: OcrLang,
  onProgress: (message: string) => void,
): Promise<TesseractWorker> {
  const { createWorker } = await import('tesseract.js')
  const worker = await createWorker(language.split('+'), 1, {
    corePath: '/pdf-ocr/tesseract-core-lstm.wasm.js',
    workerPath: '/pdf-ocr/worker.min.js',
    langPath: '/tessdata',
    cachePath: 'promptfa-pdf-ocr-v2-fast',
    gzip: true,
    logger: (message) => {
      if (message.status) onProgress(message.status)
    },
  })
  await worker.setParameters({ preserve_interword_spaces: '1' })
  return worker
}

async function renderForOcr(
  page: PDFPageProxy,
  targetWidth: number,
): Promise<{ canvas: HTMLCanvasElement; scale: number; blank: boolean }> {
  const baseViewport = page.getViewport({ scale: 1 })
  const targetScale = Math.min(4, Math.max(1, targetWidth / baseViewport.width))
  const pixelLimitScale = Math.sqrt(
    MAX_OCR_CANVAS_PIXELS / (baseViewport.width * baseViewport.height),
  )
  const scale = Math.min(targetScale, pixelLimitScale)
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new Error('This PDF page has unsupported dimensions.')
  }

  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)

  try {
    const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
    if (!context) throw new Error('Could not allocate a canvas for OCR.')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvasContext: context, viewport }).promise

    const image = context.getImageData(0, 0, canvas.width, canvas.height)
    const pixels = image.data
    const histogram = new Uint32Array(256)
    const pixelCount = canvas.width * canvas.height

    for (let offset = 0; offset < pixels.length; offset += 4) {
      const gray = (pixels[offset] * 77 + pixels[offset + 1] * 151 + pixels[offset + 2] * 28) >> 8
      pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = gray
      histogram[gray]++
    }

    let accumulated = 0
    let low = 0
    let high = 255
    for (let value = 0; value < 256; value++) {
      accumulated += histogram[value]
      if (accumulated >= pixelCount * 0.01) {
        low = value
        break
      }
    }
    accumulated = 0
    for (let value = 255; value >= 0; value--) {
      accumulated += histogram[value]
      if (accumulated >= pixelCount * 0.3) {
        high = value
        break
      }
    }

    const enhanceContrast = high - low >= 32 && low < 230
    let darkPixelCount = 0
    for (let offset = 0; offset < pixels.length; offset += 4) {
      const gray = enhanceContrast
        ? Math.max(0, Math.min(255, ((pixels[offset] - low) * 255) / (high - low)))
        : pixels[offset]
      pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = gray
      if (gray < 110) darkPixelCount++
    }
    context.putImageData(image, 0, 0)
    return { canvas, scale, blank: darkPixelCount < pixelCount * 0.0003 }
  } catch (error) {
    canvas.width = 0
    canvas.height = 0
    throw error
  }
}

async function ocrPage(
  page: PDFPageProxy,
  worker: TesseractWorker,
  targetWidth: number,
): Promise<Token[]> {
  const { canvas, scale, blank } = await renderForOcr(page, targetWidth)
  try {
    if (blank) return []
    const { data } = await worker.recognize(canvas, {}, { blocks: true })
    const tokens: Token[] = []
    const lines = data.blocks?.flatMap((block) =>
      block.paragraphs.flatMap((paragraph) => paragraph.lines),
    ) ?? []

    for (const line of lines) {
      const lineHeight = (line.bbox.y1 - line.bbox.y0) / scale
      const y = (line.bbox.y0 + line.bbox.y1) / 2 / scale
      for (const word of line.words ?? []) {
        if (!word.text.trim() || word.confidence < 20) continue
        tokens.push({
          text: word.text,
          x0: word.bbox.x0 / scale,
          x1: word.bbox.x1 / scale,
          y,
          size: lineHeight * 0.7,
        })
      }
    }

    return tokens
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

function cleanText(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(/^(\s*)[●•]\s*/, '$1- ').trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function findRepeatedHeadersAndFooters(pages: PageData[]): Set<Line> {
  const removed = new Set<Line>()
  const keyFor = (line: Line) => line.text.replace(/[0-9۰-۹٠-٩]+/g, '#').trim()
  const isMarginLine = (page: PageData, line: Line) =>
    line.y < page.height * 0.08 || line.y > page.height * 0.92
  const counts = new Map<string, number>()

  for (const page of pages) {
    const seen = new Set<string>()
    for (const line of page.lines) {
      if (!isMarginLine(page, line)) continue
      const key = keyFor(line)
      if (!seen.has(key)) {
        seen.add(key)
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
    }
  }

  const minimumOccurrences = Math.max(3, Math.ceil(pages.length * 0.4))
  for (const page of pages) {
    for (const line of page.lines) {
      if (!isMarginLine(page, line)) continue
      const key = keyFor(line)
      if (key === '#' || (counts.get(key) ?? 0) >= minimumOccurrences) removed.add(line)
    }
  }
  return removed
}

function mostCommonBodySize(pages: PageData[], source: Source): number {
  const characterCounts = new Map<number, number>()
  for (const page of pages) {
    for (const line of page.lines) {
      if (line.source !== source) continue
      const size = Math.round(line.size * 2) / 2
      characterCounts.set(size, (characterCounts.get(size) ?? 0) + line.text.length)
    }
  }
  return [...characterCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 12
}

function escapeInline(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\*/g, '\\*').replace(/`/g, '\\`')
}

function escapeBlock(text: string): string {
  return escapeInline(text).replace(/^([#>|+-]|\d+[.)]\s)/, '\\$1')
}

function toMarkdownTable(rows: Line[]): string {
  const escapeCell = (text: string) => escapeInline(text).replace(/\|/g, '\\|')
  const formattedRows = rows.map((line) => `| ${line.cells.map(escapeCell).join(' | ')} |`)
  const separator = `| ${rows[0].cells.map(() => '---').join(' | ')} |`
  return [formattedRows[0], separator, ...formattedRows.slice(1)].join('\n')
}

interface CurrentBlock {
  kind: 'heading' | 'paragraph' | 'list'
  level: number
  prefix: string
  text: string
  y: number
  page: number
  lastWidth: number
}

function renderMarkdown(pages: PageData[]): string {
  const removedLines = findRepeatedHeadersAndFooters(pages)
  const bodySizes: Record<Source, number> = {
    text: mostCommonBodySize(pages, 'text'),
    ocr: mostCommonBodySize(pages, 'ocr'),
  }
  const blocks: Array<{ kind: CurrentBlock['kind'] | 'table'; markdown: string }> = []
  let current: CurrentBlock | null = null

  const flush = () => {
    if (current) blocks.push({ kind: current.kind, markdown: current.prefix + escapeBlock(current.text) })
    current = null
  }

  const joinText = (first: string, next: string) =>
    /[A-Za-z]-$/.test(first) && /^[a-z]/.test(next) ? first.slice(0, -1) + next : `${first} ${next}`

  pages.forEach((page, pageIndex) => {
    const lines = page.lines.filter((line) => !removedLines.has(line))
    if (!lines.length) return
    const leftEdge = percentile(lines.map((line) => line.x0), 0.1)
    const rightEdge = percentile(lines.map((line) => line.x1), 0.9)
    const textWidth = Math.max(1, rightEdge - leftEdge)

    let index = 0
    while (index < lines.length) {
      const line = lines[index]

      if (line.cells.length >= 2) {
        let end = index + 1
        while (
          end < lines.length
          && lines[end].cells.length === line.cells.length
          && lines[end].y - lines[end - 1].y < line.size * 4
        ) {
          end++
        }
        if (end - index >= 2) {
          flush()
          blocks.push({ kind: 'table', markdown: toMarkdownTable(lines.slice(index, end)) })
          index = end
          continue
        }
      }
      index++

      const ratio = line.size / bodySizes[line.source]
      const thresholds = line.source === 'text' ? [1.5, 1.25, 1.1] : [1.55, 1.35, 1.2]
      let headingLevel = 0
      if (line.text.length < 140) {
        if (ratio >= thresholds[0]) headingLevel = 1
        else if (ratio >= thresholds[1]) headingLevel = 2
        else if (ratio >= thresholds[2] && line.text.length < 80) headingLevel = 3
      }

      if (headingLevel > 0) {
        if (
          current?.kind === 'heading'
          && current.level === headingLevel
          && current.page === pageIndex
          && line.y - current.y < line.size * 1.8
        ) {
          current.text = joinText(current.text, line.text)
          current.y = line.y
        } else {
          flush()
          current = {
            kind: 'heading',
            level: headingLevel,
            prefix: `${'#'.repeat(headingLevel)} `,
            text: line.text,
            y: line.y,
            page: pageIndex,
            lastWidth: 0,
          }
        }
        continue
      }

      const bullet = line.text.match(BULLET_LINE)
      const numbered = line.text.match(NUMBERED_LINE)
      if (bullet || numbered) {
        flush()
        current = {
          kind: 'list',
          level: 0,
          prefix: numbered ? `${toLatinDigits(numbered[1])}. ` : '- ',
          text: numbered ? numbered[2] : bullet![1],
          y: line.y,
          page: pageIndex,
          lastWidth: line.x1 - line.x0,
        }
        continue
      }

      let isContinuation = false
      if (current && (current.kind === 'paragraph' || current.kind === 'list')) {
        if (current.page === pageIndex) {
          isContinuation = line.y - current.y < line.size * 1.75
          if (isContinuation && current.kind === 'paragraph' && TERMINAL_PUNCTUATION.test(current.text)) {
            const indent = line.rtl ? rightEdge - line.x1 : line.x0 - leftEdge
            if (indent > line.size * 1.2 || current.lastWidth < textWidth * 0.6) {
              isContinuation = false
            }
          }
        } else {
          isContinuation = !TERMINAL_PUNCTUATION.test(current.text)
        }
      }

      if (isContinuation && current) {
        current.text = joinText(current.text, line.text)
        current.y = line.y
        current.page = pageIndex
        current.lastWidth = line.x1 - line.x0
      } else {
        flush()
        current = {
          kind: 'paragraph',
          level: 0,
          prefix: '',
          text: line.text,
          y: line.y,
          page: pageIndex,
          lastWidth: line.x1 - line.x0,
        }
      }
    }
  })

  flush()
  return blocks
    .map((block, index) => {
      const previous = blocks[index - 1]
      const separator = index === 0 ? '' : block.kind === 'list' && previous?.kind === 'list' ? '\n' : '\n\n'
      return separator + block.markdown
    })
    .join('')
    .trim() + '\n'
}

export async function pdfToMarkdown(file: File, options: ConvertOptions): Promise<string> {
  if (file.size > PDF_TO_WORD_MAX_BYTES) {
    throw new Error(`This PDF exceeds the ${PDF_TO_WORD_MAX_BYTES / (1024 * 1024)} MB file limit.`)
  }

  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url,
  ).toString()

  const data = new Uint8Array(await file.arrayBuffer())
  const loadingTask = pdfjs.getDocument({ data, isEvalSupported: false })
  let pdf: PDFDocumentProxy | null = null
  let pdfDestroyPromise: Promise<void> | null = null
  let rejectAbort: ((reason: DOMException) => void) | null = null
  let closed = false
  const pages = new Map<number, PageData>()
  const ocrQueue: number[] = []
  const workers: TesseractWorker[] = []
  const workerTermination = new WeakMap<TesseractWorker, Promise<unknown>>()
  const abortPromise = new Promise<never>((_, reject) => {
    rejectAbort = reject
  })

  const destroyPdf = () => {
    if (!pdfDestroyPromise) {
      pdfDestroyPromise = pdf ? pdf.destroy() : loadingTask.destroy()
    }
    return pdfDestroyPromise
  }
  const terminateWorker = (worker: TesseractWorker) => {
    let termination = workerTermination.get(worker)
    if (!termination) {
      termination = worker.terminate()
      workerTermination.set(worker, termination)
    }
    return termination
  }
  const terminateWorkers = async () => {
    const results = await Promise.allSettled(workers.map(terminateWorker))
    for (const result of results) {
      if (result.status === 'rejected') {
        console.warn('[PDF to Word] Could not terminate an OCR worker:', result.reason)
      }
    }
    workers.length = 0
  }
  const guard = <T,>(promise: Promise<T>) => Promise.race([promise, abortPromise])
  const abortWork = () => {
    closed = true
    rejectAbort?.(new DOMException('Conversion cancelled.', 'AbortError'))
    void terminateWorkers().catch((error: unknown) => {
      console.warn('[PDF to Word] OCR worker cleanup failed:', error)
    })
    void destroyPdf().catch((error: unknown) => {
      console.warn('[PDF to Word] PDF cleanup failed:', error)
    })
  }

  if (options.signal?.aborted) abortWork()
  else options.signal?.addEventListener('abort', abortWork, { once: true })

  try {
    pdf = await guard(loadingTask.promise)
    const pageCount = pdf.numPages
    if (pageCount < 1) throw new Error('The PDF has no pages to convert.')
    if (pageCount > PDF_TO_WORD_MAX_PAGES) {
      throw new Error(`This PDF has ${pageCount} pages; the limit is ${PDF_TO_WORD_MAX_PAGES}.`)
    }

    const firstPage = options.firstPage ?? 1
    const lastPage = options.lastPage ?? pageCount
    if (
      !Number.isSafeInteger(firstPage)
      || !Number.isSafeInteger(lastPage)
      || firstPage < 1
      || lastPage < firstPage
      || lastPage > pageCount
    ) {
      throw new Error(`Choose a page range from 1 to ${pageCount}.`)
    }
    const pageNumbers = Array.from({ length: lastPage - firstPage + 1 }, (_, index) => firstPage + index)
    const language = options.lang ?? 'fas+eng'
    const targetWidth = OCR_TARGET_WIDTH[options.quality ?? 'normal']

    for (let index = 0; index < pageNumbers.length; index++) {
      const pageNumber = pageNumbers[index]
      if (closed) throw new DOMException('Conversion cancelled.', 'AbortError')
      options.onProgress?.({
        phase: 'text',
        done: index + 1,
        total: pageNumbers.length,
      })

      const page = await guard(pdf.getPage(pageNumber))
      try {
        const pageHeight = page.getViewport({ scale: 1 }).height
        let lines = options.ocr === 'force'
          ? []
          : buildLines(await guard(extractTextTokens(page, pageHeight)), 'text')
        const extractedText = lines.map((line) => line.text).join('\n')
        const mustOcr = options.ocr === 'force'
          || (options.ocr === 'auto' && (extractedText.length < 25 || looksReversed(extractedText)))

        if (mustOcr) {
          ocrQueue.push(pageNumber)
          pages.set(pageNumber, { lines: [], height: pageHeight })
        } else {
          pages.set(pageNumber, { lines, height: pageHeight })
        }
      } finally {
        page.cleanup()
      }
    }

    if (ocrQueue.length) {
      const hardwareConcurrency = typeof navigator === 'undefined' ? 2 : navigator.hardwareConcurrency || 2
      const deviceMemory = typeof navigator === 'undefined'
        ? undefined
        : (navigator as Navigator & { deviceMemory?: number }).deviceMemory
      const memoryWorkerLimit = deviceMemory === undefined ? 2 : deviceMemory <= 4 ? 1 : deviceMemory <= 8 ? 2 : 3
      const workerCount = Math.min(
        3,
        Math.max(1, Math.floor(hardwareConcurrency / 2)),
        memoryWorkerLimit,
        ocrQueue.length,
      )

      options.onProgress?.({
        phase: 'ocr',
        done: 0,
        total: ocrQueue.length,
        note: 'Loading OCR models',
      })

      await guard(Promise.all(Array.from({ length: workerCount }, async () => {
        const worker = await createOcrWorker(language, (stage) => {
          options.onProgress?.({
            phase: 'ocr',
            done: 0,
            total: ocrQueue.length,
            note: `OCR: ${stage}`,
          })
        })
        if (closed) await terminateWorker(worker)
        else workers.push(worker)
      })))

      let nextPageIndex = 0
      let completedPages = 0
      await guard(Promise.all(workers.map(async (worker) => {
        while (!closed) {
          const index = nextPageIndex++
          if (index >= ocrQueue.length) return
          const pageNumber = ocrQueue[index]
          const page = await guard(pdf!.getPage(pageNumber))
          try {
            const lines = buildLines(await guard(ocrPage(page, worker, targetWidth)), 'ocr')
            const pageData = pages.get(pageNumber)
            if (!pageData) throw new Error(`Missing page data for page ${pageNumber}.`)
            pageData.lines = lines
          } finally {
            page.cleanup()
          }

          completedPages++
          options.onProgress?.({
            phase: 'ocr',
            done: completedPages,
            total: ocrQueue.length,
          })
        }
      })))
    }

    const markdown = renderMarkdown(pageNumbers.map((pageNumber) => {
      const page = pages.get(pageNumber)
      if (!page) throw new Error(`Missing extracted data for page ${pageNumber}.`)
      return page
    }))
    const result = cleanText(markdown)
    if (!result.trim()) throw new Error('No readable text was found. Try OCR or select a higher quality.')
    return result
  } catch (error) {
    if (options.signal?.aborted) throw new DOMException('Conversion cancelled.', 'AbortError')
    throw error
  } finally {
    closed = true
    options.signal?.removeEventListener('abort', abortWork)
    await terminateWorkers()
    await destroyPdf()
  }
}
