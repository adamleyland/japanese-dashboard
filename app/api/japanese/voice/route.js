import { NextResponse } from "next/server";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 20;

// In-memory LRU MP3 cache so repeat words & clues play instantly
const VOICE_CACHE = new Map();
const MAX_CACHE_ENTRIES = 220;

// 7 Distinct Studio-Quality Microsoft Neural Japanese Voices (zero hallucination, native Tokyo pitch accent!)
const EDGE_JAPANESE_VOICES = {
  chef: "ja-JP-DaichiNeural",
  salaryman: "ja-JP-KeitaNeural",
  shiba: "ja-JP-AoiNeural",
  gamer: "ja-JP-MayuNeural",
  granny: "ja-JP-ShioriNeural",
  sumo: "ja-JP-NaokiNeural",
  vip: "ja-JP-DaichiNeural",
  word: "ja-JP-NanamiNeural",
};

function cacheSet(key, value) {
  if (VOICE_CACHE.size >= MAX_CACHE_ENTRIES) {
    const firstKey = VOICE_CACHE.keys().next().value;
    if (firstKey) VOICE_CACHE.delete(firstKey);
  }
  VOICE_CACHE.set(key, value);
}

async function synthesizeEdgeNeuralMp3(text, voiceName) {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
  const { audioStream } = tts.toStream(text);

  return new Promise((resolve, reject) => {
    const chunks = [];
    const timer = setTimeout(() => {
      try {
        audioStream.destroy();
      } catch {}
      reject(new Error("Edge TTS timed out"));
    }, 6500);

    audioStream.on("data", (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    audioStream.on("end", () => {
      clearTimeout(timer);
      const buf = Buffer.concat(chunks);
      resolve(buf.byteLength > 200 ? buf : null);
    });
    audioStream.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const text = String(body?.text || "").trim().slice(0, 140);
    const persona = String(body?.persona || "word").toLowerCase();
    const voiceName = EDGE_JAPANESE_VOICES[persona] || EDGE_JAPANESE_VOICES.word;

    if (!text) {
      return NextResponse.json({ error: "Missing text" }, { status: 400 });
    }

    const cacheKey = `${voiceName}::${text}`;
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

    const mp3Buffer = await synthesizeEdgeNeuralMp3(text, voiceName);
    if (mp3Buffer) {
      cacheSet(cacheKey, mp3Buffer);
      return new NextResponse(mp3Buffer, {
        status: 200,
        headers: {
          "Content-Type": "audio/mpeg",
          "Cache-Control": "public, max-age=86400",
        },
      });
    }

    return NextResponse.json({ fallback: true }, { status: 200 });
  } catch (err) {
    console.error("[Voice API] Edge TTS error:", err?.message || err);
    return NextResponse.json({ fallback: true }, { status: 200 });
  }
}
