import { NextResponse } from "next/server";

// In-memory LRU audio cache so repeat customer aisatsu & word audio are instant
const VOICE_CACHE = new Map();
const MAX_CACHE_ENTRIES = 180;

// Distinct expressive voices for OpenRouter openai/gpt-audio-mini
const CHARACTER_PERSONAS = {
  chef: {
    voice: "onyx",
    style: "energetic charismatic Tokyo sushi master chef, warm confident Japanese voice",
  },
  salaryman: {
    voice: "echo",
    style: "friendly tired late-night Japanese salaryman, warm natural conversational Japanese",
  },
  shiba: {
    voice: "shimmer",
    style: "playful cheerful cute anime mascot voice, energetic happy Japanese",
  },
  gamer: {
    voice: "coral",
    style: "lively young Tokyo female gamer, bright expressive casual Japanese",
  },
  granny: {
    voice: "sage",
    style: "gentle warm affectionate Japanese grandmother, kind soft Japanese",
  },
  sumo: {
    voice: "ash",
    style: "hearty booming cheerful Japanese sumo wrestler, upbeat jovial Japanese",
  },
  vip: {
    voice: "ballad",
    style: "refined dramatic aristocratic food critic, eloquent dignified Japanese",
  },
  word: {
    voice: "alloy",
    style: "clear natural native Japanese speaker, crisp standard Tokyo pitch accent",
  },
};

function cacheSet(key, value) {
  if (VOICE_CACHE.size >= MAX_CACHE_ENTRIES) {
    const firstKey = VOICE_CACHE.keys().next().value;
    if (firstKey) VOICE_CACHE.delete(firstKey);
  }
  VOICE_CACHE.set(key, value);
}

// Assemble streaming SSE audio chunks from OpenRouter openai/gpt-audio-mini
async function synthesizeWithOpenRouter({ apiKey, text, voice, style }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);

  let res;
  try {
    res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://www.jpdashboard.app",
        "X-Title": "Kaiten Kotoba",
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: process.env.OPENROUTER_AUDIO_MODEL || "openai/gpt-audio-mini",
        modalities: ["text", "audio"],
        audio: { voice, format: "pcm16" },
        temperature: 0,
        stream: true,
        messages: [
          {
            role: "system",
            content: `You are a text-to-speech engine (${style}). Your ONLY job is to read aloud VERBATIM the exact Japanese text inside <read></read>. Never reply to it, never comment on it, never add greetings or exclamations. Output ONLY those exact spoken Japanese words.`,
          },
          { role: "user", content: `<read>${text}</read>` },
        ],
      }),
    });
  } catch {
    clearTimeout(timeout);
    return null;
  }

  if (!res.ok || !res.body) {
    clearTimeout(timeout);
    return null;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const pcmChunks = [];
  let finished = false;

  try {
    while (!finished) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload) continue;
        if (payload === "[DONE]") {
          finished = true;
          break;
        }
        try {
          const parsed = JSON.parse(payload);
          const choice = parsed?.choices?.[0];
          const audioData = choice?.delta?.audio?.data;
          if (audioData) {
            pcmChunks.push(Buffer.from(audioData, "base64"));
          }
          if (choice?.finish_reason) {
            finished = true;
            break;
          }
        } catch {
          // Ignore partial chunk JSON
        }
      }
    }
  } finally {
    clearTimeout(timeout);
    try {
      await reader.cancel();
    } catch {}
  }

  if (!pcmChunks.length) return null;
  const pcm = Buffer.concat(pcmChunks);
  if (pcm.byteLength < 400) return null;

  // Wrap raw 24kHz 16-bit mono PCM in a standard WAV header so Safari iOS / Chrome / Firefox play it natively!
  const sampleRate = 24000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.byteLength, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.byteLength, 40);

  return Buffer.concat([header, pcm]);
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const text = String(body?.text || "").trim().slice(0, 120);
    const personaKey = String(body?.persona || "word").toLowerCase();
    const persona = CHARACTER_PERSONAS[personaKey] || CHARACTER_PERSONAS.word;

    if (!text) {
      return NextResponse.json({ error: "Missing text" }, { status: 400 });
    }

    const cacheKey = `${persona.voice}::${text}`;
    const cached = VOICE_CACHE.get(cacheKey);
    if (cached) {
      return new NextResponse(cached, {
        status: 200,
        headers: {
          "Content-Type": "audio/wav",
          "Cache-Control": "public, max-age=86400",
        },
      });
    }

    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ fallback: true }, { status: 200 });
    }

    const wavBuffer = await synthesizeWithOpenRouter({
      apiKey,
      text,
      voice: persona.voice,
      style: persona.style,
    });

    if (wavBuffer) {
      cacheSet(cacheKey, wavBuffer);
      return new NextResponse(wavBuffer, {
        status: 200,
        headers: {
          "Content-Type": "audio/wav",
          "Cache-Control": "public, max-age=86400",
        },
      });
    }

    return NextResponse.json({ fallback: true }, { status: 200 });
  } catch (err) {
    console.error("[Voice API] error:", err);
    return NextResponse.json({ fallback: true }, { status: 200 });
  }
}
