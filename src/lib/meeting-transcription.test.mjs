import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('./meeting-transcription.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { parseMeetingTranscript, usesMeetingTranscription } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`
)
const sampleResponse = JSON.parse(
  await readFile(new URL('./__fixtures__/gemini-meeting-response.json', import.meta.url), 'utf8')
)

test('routes all output combinations through the unchanged text flow or meeting flow', () => {
  for (let mask = 0; mask < 16; mask++) {
    const outputs = {
      transcript: Boolean(mask & 1),
      diarization: Boolean(mask & 2),
      summary: Boolean(mask & 4),
      tasks: Boolean(mask & 8),
    }
    assert.equal(
      usesMeetingTranscription(outputs),
      outputs.diarization || outputs.summary || outputs.tasks
    )
  }
})

test('parses the saved Gemini response using annotation text and offsets', () => {
  const result = parseMeetingTranscript(sampleResponse)

  assert.deepEqual(result.speakers, [
    { id: 'spk:2', name: 'گوینده ۱' },
    { id: 'spk:0', name: 'گوینده ۲' },
    { id: 'spk:1', name: 'گوینده ۳' },
  ])
  assert.deepEqual(result.segments.map(({ speakerId, start, end, text }) => ({
    speakerId, start, end, text,
  })), [
    { speakerId: 'spk:2', start: 0.2, end: 1, text: 'سلام دنیا' },
    { speakerId: 'spk:0', start: 2.6, end: 3.2, text: 'این یک' },
    { speakerId: 'spk:0', start: 4.8, end: 5.4, text: 'آزمون' },
    { speakerId: 'spk:1', start: 5, end: 5.5, text: 'آزمون' },
  ])
  assert.equal(result.segments[2].simultaneous, true)
  assert.equal(result.segments[3].simultaneous, true)
})

test('uses annotation text even when start and end indices do not address the text string', () => {
  const response = structuredClone(sampleResponse)
  response.steps[0].content[0].annotations[0].start_index = 9000
  response.steps[0].content[0].annotations[0].end_index = 9010

  assert.equal(parseMeetingTranscript(response).segments[0].text, 'سلام دنیا')
})

test('starts a new segment when a same-speaker pause exceeds 1.5 seconds', () => {
  const response = structuredClone(sampleResponse)
  const annotations = response.steps[0].content[0].annotations
  annotations[3].start_offset = '4.8s'
  annotations[3].end_offset = '5.0s'

  const segments = parseMeetingTranscript(response).segments
  assert.equal(segments.find((segment) => segment.text.startsWith('این'))?.text, 'این')
  assert.equal(segments.find((segment) => segment.text === 'یک آزمون')?.text, 'یک آزمون')
})

test('sorts the grouped segments by timestamp after preserving annotation grouping order', () => {
  const response = structuredClone(sampleResponse)
  const annotations = response.steps[0].content[0].annotations
  ;[annotations[4], annotations[5]] = [annotations[5], annotations[4]]

  const segments = parseMeetingTranscript(response).segments
  assert.deepEqual(segments.slice(-2).map((segment) => segment.speakerId), ['spk:0', 'spk:1'])
  assert.deepEqual(segments.slice(-2).map((segment) => segment.start), [4.8, 5])
})

test('rejects responses without timestamped word annotations', () => {
  assert.throws(
    () => parseMeetingTranscript({ steps: [{ content: [{ text: 'متن بدون annotation' }] }] }),
    /اطلاعات زمان‌بندی‌شده/
  )
})
