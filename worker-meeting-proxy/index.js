const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
const MAX_AUDIO_SECONDS = 30 * 60;
const MODEL = "gemini-3.5-transcribe";

function allowedOrigins(env) {
  return (env.MEETING_ALLOWED_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, content-type, x-audio-duration",
    "Access-Control-Max-Age": "600",
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
}

function jsonResponse(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
  });
}

function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

async function verifyToken(token, origin, env) {
  const secret = env.MEETING_TOKEN_SECRET;
  if (!secret || secret.length < 32) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  try {
    const header = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));
    const claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1])));
    if (header.alg !== "HS256" || header.typ !== "JWT") return null;

    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      decodeBase64Url(parts[2]),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
    );
    const now = Math.floor(Date.now() / 1000);
    if (
      !valid ||
      claims.iss !== "promptvault-arvan" ||
      claims.aud !== "promptvault-meeting-transcription" ||
      typeof claims.sub !== "string" ||
      !claims.sub ||
      claims.origin !== origin ||
      !Number.isInteger(claims.iat) ||
      !Number.isInteger(claims.exp) ||
      claims.iat > now + 30 ||
      claims.exp <= now ||
      claims.exp - claims.iat > 180 ||
      typeof claims.jti !== "string"
    ) return null;
    return claims;
  } catch {
    return null;
  }
}

async function readLimitedBody(request) {
  if (!request.body) throw new Error("Missing audio body");
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_AUDIO_BYTES) {
        await reader.cancel();
        throw new RangeError("Audio exceeds the 8 MiB meeting limit");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function getGeminiApiKey(env) {
  const numberedKeys = Object.entries(env)
    .filter(([name, value]) => /^GEMINI_API_KEY_\d+$/.test(name) && typeof value === "string")
    .sort(([a], [b]) => Number(a.match(/\d+$/)[0]) - Number(b.match(/\d+$/)[0]))
    .map(([, value]) => value);
  return [
    ...(env.GEMINI_API_KEYS || "").split(","),
    env.GEMINI_API_KEY || "",
    ...numberedKeys,
  ].map((key) => key.trim()).find(Boolean) || "";
}

async function handleMeetingTranscribe(request, env, origin) {
  const authHeader = request.headers.get("Authorization") || "";
  const tokenMatch = authHeader.match(/^Bearer ([A-Za-z0-9._-]+)$/);
  const claims = tokenMatch ? await verifyToken(tokenMatch[1], origin, env) : null;
  if (!claims) return jsonResponse({ error: "Invalid or expired token" }, 401, origin);

  if (!env.MEETING_RATE_LIMITER) {
    return jsonResponse({ error: "Meeting rate limiter is not configured" }, 503, origin);
  }
  try {
    const limit = await env.MEETING_RATE_LIMITER.limit({ key: claims.sub });
    if (!limit.success) return jsonResponse({ error: "Rate limit exceeded" }, 429, origin);
  } catch {
    return jsonResponse({ error: "Meeting rate limiter is unavailable" }, 503, origin);
  }

  const declaredLengthHeader = request.headers.get("Content-Length");
  const declaredLength = declaredLengthHeader === null ? 0 : Number(declaredLengthHeader);
  if (!Number.isFinite(declaredLength) || declaredLength > MAX_AUDIO_BYTES) {
    return jsonResponse({ error: "Audio exceeds the 8 MiB meeting limit" }, 413, origin);
  }
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "audio/mpeg") {
    return jsonResponse({ error: "Audio must be a mono 16 kHz MP3 file" }, 415, origin);
  }
  const durationSeconds = Number(request.headers.get("X-Audio-Duration"));
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > MAX_AUDIO_SECONDS) {
    return jsonResponse({ error: "Audio duration must be over 0 and no more than 30 minutes" }, 400, origin);
  }

  let audioBytes;
  try {
    audioBytes = await readLimitedBody(request);
  } catch (error) {
    const tooLarge = error instanceof RangeError;
    return jsonResponse({
      error: tooLarge ? error.message : "Could not read the audio request",
    }, tooLarge ? 413 : 400, origin);
  }
  if (!audioBytes.length) return jsonResponse({ error: "Audio body is empty" }, 400, origin);

  const apiKey = getGeminiApiKey(env);
  if (!apiKey) return jsonResponse({ error: "Gemini API key is not configured" }, 503, origin);

  let fileId = null;
  let upstreamStatus = 502;
  let upstreamBody = JSON.stringify({ error: "Gemini request failed" });
  let upstreamContentType = "application/json";
  let cleanupFailed = false;

  try {
    const timeoutSignal = (milliseconds) => AbortSignal.any([
      request.signal,
      AbortSignal.timeout(milliseconds),
    ]);
    const uploadStartUrl = new URL("https://generativelanguage.googleapis.com/upload/v1beta/files");
    uploadStartUrl.searchParams.set("key", apiKey);
    const uploadStart = await fetch(uploadStartUrl, {
      method: "POST",
      headers: {
        "X-Goog-Upload-Protocol": "resumable",
        "X-Goog-Upload-Command": "start",
        "X-Goog-Upload-Header-Content-Length": String(audioBytes.length),
        "X-Goog-Upload-Header-Content-Type": "audio/mpeg",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ file: { display_name: "meeting-audio.mp3" } }),
      signal: timeoutSignal(30000),
    });
    if (!uploadStart.ok) {
      upstreamStatus = uploadStart.status;
      upstreamBody = await uploadStart.text();
      return jsonResponse({ error: "Gemini file upload initialization failed", details: upstreamBody }, upstreamStatus, origin);
    }

    const uploadUrl = uploadStart.headers.get("X-Goog-Upload-URL");
    if (!uploadUrl) throw new Error("Gemini upload URL missing");
    const parsedUploadUrl = new URL(uploadUrl);
    if (parsedUploadUrl.protocol !== "https:" || parsedUploadUrl.hostname !== "generativelanguage.googleapis.com") {
      throw new Error("Unexpected Gemini upload URL");
    }

    const uploadResponse = await fetch(parsedUploadUrl, {
      method: "POST",
      headers: {
        "Content-Type": "audio/mpeg",
        "X-Goog-Upload-Offset": "0",
        "X-Goog-Upload-Command": "upload, finalize",
      },
      body: audioBytes,
      signal: timeoutSignal(60000),
    });
    const uploadBody = await uploadResponse.text();
    if (!uploadResponse.ok) {
      upstreamStatus = uploadResponse.status;
      upstreamBody = uploadBody;
      return jsonResponse({ error: "Gemini audio upload failed", details: uploadBody }, upstreamStatus, origin);
    }

    let uploadedFile;
    try {
      uploadedFile = JSON.parse(uploadBody).file;
    } catch {
      throw new Error("Invalid Gemini upload response");
    }
    if (typeof uploadedFile?.name !== "string" || typeof uploadedFile?.uri !== "string") {
      throw new Error("Gemini file metadata is missing");
    }
    const fileNameParts = uploadedFile.name.split("/");
    fileId = fileNameParts[fileNameParts.length - 1];
    if (!fileId || !/^[a-zA-Z0-9-]+$/.test(fileId)) throw new Error("Invalid Gemini file identifier");

    const interaction = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        model: MODEL,
        input: [{ type: "audio", uri: uploadedFile.uri, mime_type: "audio/mpeg" }],
        generation_config: {
          transcription_config: {
            language_codes: ["fa-IR"],
            mode: {
              type: "verbatim",
              diarization_mode: "speaker",
              timestamp_granularities: ["word"],
            },
          },
        },
        store: false,
      }),
      signal: timeoutSignal(300000),
    });
    upstreamStatus = interaction.status;
    upstreamBody = await interaction.text();
    upstreamContentType = interaction.headers.get("Content-Type") || "application/json";
  } catch {
    upstreamStatus = 502;
    upstreamBody = JSON.stringify({ error: "Gemini transcription request failed" });
  } finally {
    if (fileId) {
      try {
        const deleteUrl = new URL(
          `https://generativelanguage.googleapis.com/v1beta/files/${encodeURIComponent(fileId)}`
        );
        deleteUrl.searchParams.set("key", apiKey);
        const deletion = await fetch(deleteUrl, {
          method: "DELETE",
          signal: AbortSignal.timeout(15000),
        });
        cleanupFailed = !deletion.ok;
      } catch {
        cleanupFailed = true;
      }
    }
  }

  if (cleanupFailed) {
    return jsonResponse({
      error: "Gemini returned a response, but temporary audio cleanup could not be confirmed",
      rawResponse: upstreamBody,
    }, 502, origin);
  }
  return new Response(upstreamBody, {
    status: upstreamStatus,
    headers: {
      ...corsHeaders(origin),
      "Content-Type": upstreamContentType,
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/meeting-transcribe") {
      return new Response("Not found", { status: 404 });
    }

    const origin = request.headers.get("Origin") || "";
    if (!origin || !allowedOrigins(env).includes(origin)) {
      return new Response(JSON.stringify({ error: "Origin is not allowed" }), {
        status: 403,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method !== "POST") return jsonResponse({ error: "Use POST" }, 405, origin);
    return handleMeetingTranscribe(request, env, origin);
  },
};
