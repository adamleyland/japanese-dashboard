import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// In-memory LRU MP3 cache for instant playback
const VOICE_CACHE = new Map();
const MAX_CACHE_ENTRIES = 240;

// Optional ElevenLabs multilingual v2 voice IDs if ELEVENLABS_API_KEY is configured in Vercel
const ELEVEN_VOICES = {
  chef: "pNInz6obpgDQGcFmaJgB",
  salaryman: "ErXwobaYiN019PkySvjV",
  shiba: "EXAVITQu4vr4xnSDxMaL",
  gamer: "MF3mGyEYCl7XYWbV9V6O",
  granny: "ThT5KcBeYPX3keUQqHPh",
  sumo: "VR6AewLTigWG4xSOukaG",
  vip: "onwK4e9ZLuTAKqWW03F9",
  word: "21m00Tcm4TlvDq8ikWAM",
};

function cacheSet(key, value) {
  if (VOICE_CACHE.size >= MAX_CACHE_ENTRIES) {
    const firstKey = VOICE_CACHE.keys().next().value;
    if (firstKey) VOICE_CACHE.delete(firstKey);
  }
  VOICE_CACHE.set(key, value);
}

async function fetchElevenLabsMp3(text, persona, apiKey) {
  const voiceId = ELEVEN_VOICES[persona] || ELEVEN_VOICES.word;
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
    method: "POST",
    headers: {
      "xi-api-key": apiKey,
      "Content-Type": "application/json",
      Accept: "audio/mpeg",
    },
    body: JSON.stringify({
      text,
      model_id: "eleven_multilingual_v2",
      voice_settings: { stability: 0.45, similarity_boost: 0.78 },
    }),
  });
  if (!res.ok) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  return buf.byteLength > 200 ? buf : null;
}

async function fetchGoogleJapaneseMp3(text) {
  const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=ja&client=tw-ob&q=${encodeURIComponent(text)}`;
  const res = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      Referer: "https://translate.google.com/",
    },
  });
  if (!res.ok) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  return buf.byteLength > 200 ? buf : null;
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const text = String(body?.text || "").trim().slice(0, 140);
    const persona = String(body?.persona || "word").toLowerCase();

    if (!text) {
      return NextResponse.json({ error: "Missing text" }, { status: 400 });
    }

    const elevenKey = process.env.ELEVENLABS_API_KEY || "";
    const cacheKey = `${elevenKey ? persona : "ja"}::${text}`;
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

    let mp3 = null;
    if (elevenKey) {
      try {
        mp3 = await fetchElevenLabsMp3(text, persona, elevenKey);
      } catch {}
    }
    if (!mp3) {
      mp3 = await fetchGoogleJapaneseMp3(text);
    }

    if (mp3) {
      cacheSet(cacheKey, mp3);
      return new NextResponse(mp3, {
        status: 200,
        headers: {
          "Content-Type": "audio/mpeg",
          "Cache-Control": "public, max-age=86400",
        },
      });
    }

    return NextResponse.json({ fallback: true }, { status: 200 });
  } catch (err) {
    console.error("[Voice API] error:", err?.message || err);
    return NextResponse.json({ fallback: true }, { status: 200 });
  }
}
