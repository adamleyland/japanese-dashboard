import { NextResponse } from "next/server";

// In-memory LRU audio cache so repeat customer aisatsu & word audio are instant & zero extra cost
const VOICE_CACHE = new Map();
const MAX_CACHE_ENTRIES = 160;

const CHARACTER_VOICES = {
  chef: "onyx",
  salaryman: "echo",
  shiba: "shimmer",
  gamer: "coral",
  granny: "sage",
  sumo: "ash",
  vip: "ballad",
  word: "alloy",
};

function cacheSet(key, value) {
  if (VOICE_CACHE.size >= MAX_CACHE_ENTRIES) {
    const firstKey = VOICE_CACHE.keys().next().value;
    if (firstKey) VOICE_CACHE.delete(firstKey);
  }
  VOICE_CACHE.set(key, value);
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const text = String(body?.text || "").trim().slice(0, 140);
    const persona = String(body?.persona || "word").toLowerCase();
    const voice = CHARACTER_VOICES[persona] || "alloy";

    if (!text) {
      return NextResponse.json({ error: "Missing text" }, { status: 400 });
    }

    const cacheKey = `${voice}::${text}`;
    const cached = VOICE_CACHE.get(cacheKey);
    if (cached) {
      return new NextResponse(cached, {
        status: 200,
        headers: {
          "Content-Type": "audio/mpeg",
          "Cache-Control": "public, max-age=86400",
        },
      });
    }

    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ fallback: true }, { status: 200 });
    }

    // 1. Try OpenRouter OpenAI-compatible TTS endpoint first (fast & natural Japanese!)
    try {
      const ttsRes = await fetch("https://openrouter.ai/api/v1/audio/speech", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://www.jpdashboard.app",
          "X-Title": "Kaiten Kotoba",
        },
        body: JSON.stringify({
          model: process.env.OPENROUTER_TTS_MODEL || "openai/gpt-4o-mini-tts",
          input: text,
          voice,
          response_format: "mp3",
        }),
      });

      if (ttsRes.ok) {
        const contentType = ttsRes.headers.get("content-type") || "";
        if (contentType.includes("audio")) {
          const buf = Buffer.from(await ttsRes.arrayBuffer());
          if (buf.byteLength > 200) {
            cacheSet(cacheKey, buf);
            return new NextResponse(buf, {
              status: 200,
              headers: {
                "Content-Type": "audio/mpeg",
                "Cache-Control": "public, max-age=86400",
              },
            });
          }
        }
      }
    } catch {
      // Fallback to gpt-4o-audio-preview chat completions below
    }

    // 2. Fallback: OpenRouter Chat Completions with native audio modality
    try {
      const chatRes = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://www.jpdashboard.app",
          "X-Title": "Kaiten Kotoba",
        },
        body: JSON.stringify({
          model: "openai/gpt-4o-audio-preview",
          modalities: ["text", "audio"],
          audio: { voice, format: "mp3" },
          messages: [
            {
              role: "system",
              content:
                "You are a native Japanese voice actor in a cozy Tokyo sushi bar. Read the exact Japanese line aloud with expressive natural emotion. Do not add extra words.",
            },
            { role: "user", content: text },
          ],
        }),
      });

      if (chatRes.ok) {
        const data = await chatRes.json();
        const b64 = data?.choices?.[0]?.message?.audio?.data;
        if (b64) {
          const buf = Buffer.from(b64, "base64");
          cacheSet(cacheKey, buf);
          return new NextResponse(buf, {
            status: 200,
            headers: {
              "Content-Type": "audio/mpeg",
              "Cache-Control": "public, max-age=86400",
            },
          });
        }
      }
    } catch {
      // Client cleanly falls back to Web Speech API
    }

    return NextResponse.json({ fallback: true }, { status: 200 });
  } catch {
    return NextResponse.json({ fallback: true }, { status: 200 });
  }
}
