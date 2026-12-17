# promptvault

## Video subtitle transcription

Video subtitles use audio-only Gemini transcription followed by local WhisperX forced alignment. The source video and its frames are never sent to Gemini; only extracted WAV chunks are. The separate Python service only aligns Gemini's transcript to the WAV and does not run Whisper ASR. Setup and environment variables are documented in [services/whisper_api/README.md](services/whisper_api/README.md).

The Cloudflare Worker also needs the Workers AI binding named `AI` to run Whisper alignment. It is declared in `worker-fix/wrangler.toml`; when deploying from the Cloudflare dashboard, add a Workers AI binding with variable name `AI` and deploy the Worker again.

## Arvan server schedules and Gemini proxy

Deploy the updated `worker-fix/index.js` to the existing Cloudflare Worker. The app server sends Gemini requests to Cloudflare; only the Worker calls Google. Configure `GEMINI_API_KEY`, `GEMINI_API_KEYS`, or numbered `GEMINI_API_KEY_1`, `GEMINI_API_KEY_2`, etc. on the Arvan app server. Also set the same long random `GEMINI_PROXY_SECRET` in Arvan's server environment and as a secret in the Worker. This secret authorizes the server-to-Worker request; Gemini API keys are sent only server-to-server and are never exposed to the browser. The browser-based `/gemini-live` route and optional Gemini correction in `/align` use keys configured on the Worker. Gemini text requests use `https://gemini-live-proxy.ahmadsobhani1993.workers.dev/gemini-generate` by default; optionally override it with `GEMINI_TEXT_PROXY_URL`.

General text, captions, and bilingual news use this model fallback order: `gemini-3.1-flash-lite`, `gemini-3.5-flash-lite`, `gemini-2.5-flash`, `gemini-2.5-flash-lite`, `gemini-3-flash-preview`, `gemini-3.6-flash`, `gemini-3.8-flash`. File transcription has its own chain, starting with `gemini-3.5-transcribe` before falling back through audio-capable Flash models. Real-time transcription uses the separate Live API model `gemini-3.5-transcribe-live`; TTS, embedding, robotics, and agent models are not mixed into text generation because they have different tasks/API behavior.

## Browser PDF to Word

The `/pdf-to-word` tool extracts selectable text with PDF.js and uses Persian/English Tesseract.js OCR for scanned or unreadable pages. PDF parsing, OCR, text editing, and DOCX generation run in the user's browser; the PDF is not uploaded to the application server or Gemini. The OCR worker, WASM core, and compressed fast language data are served from `public/pdf-ocr` and `public/tessdata`. The browser caches OCR language data between visits. OCR worker concurrency adapts to available CPU and device memory, up to three workers.

The tool accepts PDFs up to 60 MB and 250 pages. It supports selecting a page range and fast, balanced, or high OCR resolution. It outputs editable text, headings, lists, and heuristically detected tables; it does not preserve embedded images or reproduce the original page layout exactly. OCR quality depends on scan quality, and first use downloads the OCR language data.

The AI news importer is triggered by the Arvan server's scheduler. Configure `NEXT_PUBLIC_APP_URL` and `CRON_SECRET` in the Arvan scheduler environment, then run `npm run cron:ai-daily-news` every 15 minutes.

Telegram prompt and news dispatch runs at 00:00, 06:00, 12:00, and 18:00 Tehran time through the GitHub Actions workflow. Add a repository Actions secret named `CRON_SECRET` matching the Arvan app's secret. If using the Arvan scheduler instead, disable the GitHub Actions schedule and run `npm run cron:telegram` every 15 minutes; the endpoint only sends during those four windows. Use only one Telegram scheduler. Both commands send `CRON_SECRET` in an `Authorization: Bearer` header; do not put the secret in a URL or commit it to the repository.

For a Linux crontab, use an entry like the following and replace the app path and secret. Keep the crontab private (`chmod 600`) or inject the variables from the scheduler's protected environment:

```cron
*/15 * * * * cd /path/to/app && NEXT_PUBLIC_APP_URL=https://promptsfa.ir CRON_SECRET='replace-with-a-long-random-secret' npm run cron:ai-daily-news >> /path/to/app/ai-daily-news-cron.log 2>&1
*/15 * * * * cd /path/to/app && NEXT_PUBLIC_APP_URL=https://promptsfa.ir CRON_SECRET='replace-with-a-long-random-secret' npm run cron:telegram >> /path/to/app/telegram-cron.log 2>&1
```

The API is also available for a manual check:

```sh
curl -fsS -H "Authorization: Bearer $CRON_SECRET" "$NEXT_PUBLIC_APP_URL/api/cron/ai-daily-news"
```

Successful calls return whether an article was imported. Failures are logged by the application as `[AI Daily news import failed]`.

## Persian audio transcription and meeting companion

The `/transcribe` page supports the existing text-only transcription flow and meeting outputs. When diarization, summary, or task extraction is selected, audio is normalized in the browser to mono 16 kHz MP3 and uploaded once to the separate `gemini-meeting-proxy` Cloudflare Worker. Audio never passes through the Arvan application server or the existing `gemini-live-proxy` Worker. The Worker uses the existing `gemini-3.5-transcribe` model in verbatim diarization mode, sets `store: false`, applies a per-user rate limit, and deletes the temporary Gemini Files API object after processing. Meeting files over 30 minutes or over the feature-specific 8 MiB compact-audio limit are rejected.

After transcription, users can review and rename/merge speakers, correct text, and reassign individual segments. Summary and task extraction run only after the user presses the analysis button; the transcript is sent through the existing server-side Gemini text-model path. Results can be copied or exported as Word. Audio and transcripts are not stored or application-logged.

Configure `NEXT_PUBLIC_MEETING_TRANSCRIBE_URL` in the Arvan build environment to `https://gemini-meeting-proxy.ahmadsobhani1993.workers.dev/meeting-transcribe`. The Arvan app must set `MEETING_TOKEN_SECRET` (at least 32 characters) and include its exact public origin in `MEETING_ALLOWED_ORIGINS`. The separate meeting Worker requires the same token secret plus `GEMINI_API_KEY` and an exact allowed-origin list. For local Worker development, place these values in the ignored `worker-meeting-proxy/.dev.vars`, override the URL with `http://localhost:8787/meeting-transcribe`, and run `npm run dev` from `worker-meeting-proxy`.

Before enabling this client in production, deploy `worker-meeting-proxy/index.js`; it expects MP3 and the `X-Audio-Duration` header, so an earlier deployed WAV-only version is not compatible. Verify the Worker URL and CORS allowlist against the production Arvan origin. The meeting Worker has its own `MEETING_RATE_LIMITER` binding in `worker-meeting-proxy/wrangler.toml`; use a unique rate-limit namespace ID for another Cloudflare account. Do not deploy or edit `worker-fix` when updating the meeting feature.