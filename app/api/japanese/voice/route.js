import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// In-memory LRU audio cache for instant replay
const VOICE_CACHE = new Map();
const MAX_CACHE_ENTRIES = 240;

const OPENROUTER_PERSONAS = {
  chef: {
    voice: "ash",
    style: "Hearty, charismatic, warm Tokyo sushi counter master (板前・大将). Natural energetic native Japanese.",
  },
  salaryman: {
    voice: "echo",
    style: "Friendly, warm Japanese salaryman enjoying late-night sushi. Natural conversational native Japanese.",
  },
  shiba: {
    voice: "coral",
    style: "Bright, cheerful, playful young Japanese character voice. Expressive native Japanese.",
  },
  gamer: {
    voice: "shimmer",
    style: "Lively, enthusiastic, upbeat young Tokyo female voice. Natural expressive native Japanese.",
  },
  granny: {
    voice: "sage",
    style: "Gentle, warm, affectionate elderly Japanese grandmother voice. Soft natural native Japanese.",
  },
  sumo: {
    voice: "onyx",
    style: "Deep, booming, jolly, hearty male Japanese voice. Energetic native Japanese.",
  },
  vip: {
    voice: "ballad",
    style: "Refined, eloquent, poised food connoisseur speaking crisp polite native Japanese.",
  },
  word: {
    voice: "coral",
    style: "Clear, natural native Tokyo Japanese pronunciation with standard pitch accent.",
  },
};

function cacheSet(key, value) {
  if (VOICE_CACHE.size >= MAX_CACHE_ENTRIES) {
    const firstKey = VOICE_CACHE.keys().next().value;
    if (firstKey) VOICE_CACHE.delete(firstKey);
  }
  VOICE_CACHE.set(key, value);
}

function trimPcm16Silence(pcmBuf, sampleRate = 24000, threshold = 260) {
  const sampleCount = Math.floor(pcmBuf.length / 2);
  if (sampleCount < 400) return pcmBuf;
  let start = 0;
  let end = sampleCount - 1;
  while (start < sampleCount && Math.abs(pcmBuf.readInt16LE(start * 2)) < threshold) start += 1;
  while (end > start && Math.abs(pcmBuf.readInt16LE(end * 2)) < threshold) end -= 1;
  if (start >= end) return pcmBuf;
  const padStart = Math.max(0, start - Math.round(sampleRate * 0.025));
  const padEnd = Math.min(sampleCount - 1, end + Math.round(sampleRate * 0.14));
  return pcmBuf.subarray(padStart * 2, (padEnd + 1) * 2);
}

// Wrap 24kHz 16-bit mono PCM16 bytes from OpenRouter gpt-audio into a standard playable WAV buffer
function wrapPcm16AsWav(pcmBuf, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const trimmed = trimPcm16Silence(pcmBuf, sampleRate, 260);
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + trimmed.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // PCM fmt chunk size
  header.writeUInt16LE(1, 20); // PCM audio format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(trimmed.length, 40);
  return Buffer.concat([header, trimmed]);
}

async function fetchOpenRouterAudioWav(text, persona, apiKey, customDirection = "", preferredModel = "") {
  const profile = OPENROUTER_PERSONAS[persona] || OPENROUTER_PERSONAS.word;
  const voice = profile.voice;
  const actingDirection = customDirection ? `${profile.style} ${customDirection}` : profile.style;

  const models = [
    preferredModel,
    process.env.OPENROUTER_TTS_MODEL,
    "openai/gpt-audio-mini",
  ].filter(Boolean);

  for (const model of models) {
    try {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://www.jpdashboard.app",
          "X-Title": "Kotonoha KaitenKotoba Voice",
        },
        body: JSON.stringify({
          model,
          modalities: ["text", "audio"],
          audio: {
            voice,
            format: "pcm16",
          },
          max_tokens: 160,
          stream: true,
          temperature: 0.4,
          messages: [
            {
              role: "system",
              content:
                `You are a native Japanese voice actor recording a short game/study voice clip. ` +
                `Voice direction: ${actingDirection} ` +
                `CRITICAL: Speak ONLY the exact Japanese phrase provided by the user, verbatim, with natural native Japanese intonation and emotion. ` +
                `Do NOT add any extra words, greetings, translations, explanations, or English.`,
            },
            {
              role: "user",
              content: `Speak this exact Japanese line now:\n${text}`,
            },
          ],
        }),
      });

      if (!res.ok || !res.body) {
        const errText = await res.text().catch(() => "");
        console.error(`[Voice API] OpenRouter ${model} error:`, res.status, errText.slice(0, 200));
        continue;
      }

      const rawText = await res.text();
      const pcmChunks = [];
      for (const line of rawText.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payloadStr = trimmed.slice(5).trim();
        if (!payloadStr || payloadStr === "[DONE]") continue;
        try {
          const parsed = JSON.parse(payloadStr);
          const audioDelta = parsed?.choices?.[0]?.delta?.audio;
          if (audioDelta?.data) {
            pcmChunks.push(Buffer.from(audioDelta.data, "base64"));
          }
          const audioMsg = parsed?.choices?.[0]?.message?.audio;
          if (audioMsg?.data) {
            pcmChunks.push(Buffer.from(audioMsg.data, "base64"));
          }
        } catch {}
      }

      if (pcmChunks.length > 0) {
        const pcmBuf = Buffer.concat(pcmChunks);
        if (pcmBuf.byteLength > 800) {
          return {
            buf: wrapPcm16AsWav(pcmBuf, 24000, 1, 16),
            contentType: "audio/wav",
            model,
          };
        }
      }
    } catch (err) {
      console.error(`[Voice API] OpenRouter ${model} exception:`, err?.message || err);
    }
  }
  return null;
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
  return buf.byteLength > 200 ? { buf, contentType: "audio/mpeg", model: "google-tts" } : null;
}

export async function POST(request) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;
    const body = await request.json().catch(() => ({}));
    const text = String(body?.text || "").trim().slice(0, 140);
    const persona = String(body?.persona || "word").toLowerCase();
    const direction = String(body?.direction || "").trim().slice(0, 220);
    const preferredModel = String(body?.model || "").trim().slice(0, 80);

    if (!text) {
      return NextResponse.json({ error: "Missing text" }, { status: 400 });
    }

    const openRouterKey = process.env.OPENROUTER_API_KEY || "";
    const cacheKey = `${openRouterKey ? `${persona}:${direction}:${preferredModel}` : "ja"}::${text}`;
    const cached = VOICE_CACHE.get(cacheKey);
    if (cached) {
      return new NextResponse(cached.buf, {
        status: 200,
        headers: {
          "Content-Type": cached.contentType,
          "X-Voice-Model": cached.model || "cache",
          "Cache-Control": "public, max-age=86400",
        },
      });
    }

    let audioResult = null;
    // Default single-word / shadowing lookups use FREE native Japanese MP3 (zero OpenRouter spend!).
    // Only call OpenRouter audio model when explicitly requested (e.g. offline baking script with `model`).
    if (openRouterKey && preferredModel) {
      audioResult = await fetchOpenRouterAudioWav(text, persona, openRouterKey, direction, preferredModel);
    }
    if (!audioResult) {
      audioResult = await fetchGoogleJapaneseMp3(text);
    }

    if (audioResult?.buf) {
      cacheSet(cacheKey, audioResult);
      return new NextResponse(audioResult.buf, {
        status: 200,
        headers: {
          "Content-Type": audioResult.contentType,
          "X-Voice-Model": audioResult.model,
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
