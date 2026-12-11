import { HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { Readable } from 'node:stream'

const REPO = 'iw4p/ketab-ocr'
const REVISION = 'be242846e44186d500231c10f3ec3f9a5e43c535'
const BUCKET = process.env.ARVAN_BUCKET || 'promptfa'
const ENDPOINT = process.env.ARVAN_ENDPOINT || 'https://s3.eu-west1.arvanstorage.ir'
const MODELS = [
  { path: 'models/v9.onnx', size: 23_339_549 },
  { path: 'book/lines.onnx', size: 4_826_590 },
  { path: 'book/layout.onnx', size: 171_722_087 },
  { path: 'book/couplets.onnx', size: 7_651_657 },
  { path: 'book/english.onnx', size: 7_851_242 },
  { path: 'book/tables.onnx', size: 7_758_305 },
]

if (!process.env.ARVAN_ACCESS_KEY || !process.env.ARVAN_SECRET_KEY) {
  throw new Error('ARVAN_ACCESS_KEY and ARVAN_SECRET_KEY must be configured.')
}
if (BUCKET !== 'promptfa') {
  throw new Error('This sync is approved only for the promptfa bucket.')
}

const s3 = new S3Client({
  region: 'default',
  endpoint: ENDPOINT,
  credentials: {
    accessKeyId: process.env.ARVAN_ACCESS_KEY,
    secretAccessKey: process.env.ARVAN_SECRET_KEY,
  },
})

async function existsAtCurrentRevision(key, size) {
  try {
    const object = await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }))
    return object.ContentLength === size && object.Metadata?.['ketab-revision'] === REVISION
  } catch (error) {
    if (error?.$metadata?.httpStatusCode === 404 || error?.name === 'NotFound') return false
    throw error
  }
}

for (const model of MODELS) {
  const key = `ketab-ocr/${model.path}`
  if (await existsAtCurrentRevision(key, model.size)) {
    console.log(`Already current: ${model.path}`)
    continue
  }

  const url = `https://huggingface.co/${REPO}/resolve/${REVISION}/${model.path}`
  console.log(`Downloading and uploading ${model.path} (${(model.size / 1_000_000).toFixed(1)} MB)`)
  const response = await fetch(url, { signal: AbortSignal.timeout(15 * 60 * 1000) })
  if (!response.ok) throw new Error(`Model download failed for ${model.path}: HTTP ${response.status}`)
  if (!response.body) throw new Error(`Model download returned no body for ${model.path}`)

  const contentLength = Number(response.headers.get('content-length'))
  if (Number.isFinite(contentLength) && contentLength > 0 && contentLength !== model.size) {
    throw new Error(`Unexpected size for ${model.path}: expected ${model.size}, got ${contentLength}`)
  }

  await s3.send(new PutObjectCommand({
    Bucket: BUCKET,
    Key: key,
    Body: Readable.fromWeb(response.body),
    ContentLength: model.size,
    ContentType: 'application/octet-stream',
    CacheControl: 'public, max-age=31536000, immutable',
    ACL: 'public-read',
    Metadata: { 'ketab-revision': REVISION },
  }))
  console.log(`Uploaded: ${key}`)
}

console.log('All Ketab OCR model files are synchronized.')
