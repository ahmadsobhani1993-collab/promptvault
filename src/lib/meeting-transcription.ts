export type MeetingSpeaker = {
  id: string
  name: string
}

export type MeetingSegment = {
  id: string
  speakerId: string
  start: number
  end: number
  text: string
  simultaneous: boolean
}

export type MeetingTranscript = {
  speakers: MeetingSpeaker[]
  segments: MeetingSegment[]
}

export type MeetingOutputSelection = {
  transcript: boolean
  diarization: boolean
  summary: boolean
  tasks: boolean
}

export function usesMeetingTranscription(outputs: MeetingOutputSelection): boolean {
  return outputs.diarization || outputs.summary || outputs.tasks
}

type WordAnnotation = {
  text: string
  speaker: string
  start_offset: string | number
  end_offset: string | number
  type?: string
}

function offsetSeconds(value: string | number): number {
  const seconds = typeof value === 'number'
    ? value
    : Number(value.trim().replace(/s$/i, ''))
  if (!Number.isFinite(seconds) || seconds < 0) {
    throw new Error('زمان یکی از کلمات در پاسخ Gemini معتبر نیست.')
  }
  return seconds
}

function collectAnnotations(response: unknown): WordAnnotation[] {
  if (!response || typeof response !== 'object') {
    throw new Error('قالب پاسخ رونویسی Gemini معتبر نیست.')
  }

  const root = response as {
    steps?: Array<{ content?: Array<{ annotations?: unknown }> }>
  }
  const annotations: WordAnnotation[] = []

  for (const step of root.steps ?? []) {
    for (const content of step.content ?? []) {
      if (!Array.isArray(content.annotations)) continue
      for (const item of content.annotations) {
        if (!item || typeof item !== 'object') {
          throw new Error('یکی از annotationهای پاسخ Gemini معتبر نیست.')
        }
        const annotation = item as Partial<WordAnnotation>
        if (annotation.type && annotation.type !== 'word_info') continue
        if (
          typeof annotation.text !== 'string' ||
          !annotation.text.trim() ||
          typeof annotation.speaker !== 'string' ||
          !annotation.speaker.trim() ||
          (typeof annotation.start_offset !== 'string' && typeof annotation.start_offset !== 'number') ||
          (typeof annotation.end_offset !== 'string' && typeof annotation.end_offset !== 'number')
        ) {
          throw new Error('اطلاعات متن، گوینده یا زمان یکی از کلمات در پاسخ Gemini ناقص است.')
        }
        annotations.push(annotation as WordAnnotation)
      }
    }
  }

  if (!annotations.length) {
    throw new Error('در پاسخ Gemini اطلاعات زمان‌بندی‌شدهٔ کلمات پیدا نشد.')
  }
  return annotations
}

function normalizedText(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim().toLocaleLowerCase()
}

export function parseMeetingTranscript(response: unknown): MeetingTranscript {
  const annotations = collectAnnotations(response)
  const grouped: Array<MeetingSegment & { order: number }> = []

  for (const annotation of annotations) {
    const start = offsetSeconds(annotation.start_offset)
    const end = offsetSeconds(annotation.end_offset)
    if (end < start) throw new Error('زمان پایان یکی از کلمات قبل از زمان شروع آن است.')

    const previous = grouped[grouped.length - 1]
    if (
      previous &&
      previous.speakerId === annotation.speaker &&
      start - previous.end <= 1.5
    ) {
      previous.end = Math.max(previous.end, end)
      previous.start = Math.min(previous.start, start)
      previous.text = `${previous.text} ${annotation.text.trim()}`.trim()
      continue
    }

    grouped.push({
      id: `segment-${grouped.length + 1}`,
      speakerId: annotation.speaker,
      start,
      end,
      text: annotation.text.trim(),
      simultaneous: false,
      order: grouped.length,
    })
  }

  const segments = grouped
    .sort((a, b) => a.start - b.start || a.order - b.order)
    .map(({ order: _order, ...segment }) => segment)

  for (let left = 0; left < segments.length; left++) {
    for (let right = left + 1; right < segments.length; right++) {
      if (segments[right].start >= segments[left].end) break
      const overlaps = segments[left].start < segments[right].end &&
        segments[right].start < segments[left].end
      if (overlaps && normalizedText(segments[left].text) === normalizedText(segments[right].text)) {
        segments[left].simultaneous = true
        segments[right].simultaneous = true
      }
    }
  }

  const firstSeen = new Map<string, { start: number; order: number }>()
  for (const [order, segment] of segments.entries()) {
    const existing = firstSeen.get(segment.speakerId)
    if (!existing || segment.start < existing.start) {
      firstSeen.set(segment.speakerId, { start: segment.start, order })
    }
  }
  const speakers = [...firstSeen.entries()]
    .sort(([, a], [, b]) => a.start - b.start || a.order - b.order)
    .map(([id], index) => ({
      id,
      name: `گوینده ${new Intl.NumberFormat('fa-IR').format(index + 1)}`,
    }))

  return { speakers, segments }
}
