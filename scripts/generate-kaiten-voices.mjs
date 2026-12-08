/**
 * Pre-bake studio-quality Japanese voice clips for KaitenKotoba via OpenRouter (`openai/gpt-audio`)
 * saved as compact static audio files in public/audio/kaiten/voices/ for zero-lag playback.
 *
 * Supports either:
 *   1. Direct OpenRouter API (when OPENROUTER_API_KEY is set in env or .env.local)
 *   2. Deployed app endpoint: node scripts/generate-kaiten-voices.mjs --endpoint=https://www.jpdashboard.app/api/japanese/voice
 *
 * Usage:
 *   node scripts/generate-kaiten-voices.mjs
 *   node scripts/generate-kaiten-voices.mjs --only=chef-irasshaimase
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "public", "audio", "kaiten", "voices");

export const KAITEN_VOICE_CLIPS = [
  // Bancho Chef — Ash (Hearty, warm, commanding Tokyo sushi master)
  { id: "chef-irasshaimase", persona: "chef", voice: "ash", line: "いらっしゃいませ！", direction: "Warm hearty welcoming shout as a customer enters a cozy Tokyo sushi bar!" },
  { id: "chef-omachi", persona: "chef", voice: "ash", line: "へい、お待ち！", direction: "Snappy, proud, energetic sushi counter chef presenting a fresh plate!" },
  { id: "chef-yosha", persona: "chef", voice: "ash", line: "よっしゃ！", direction: "Short punchy triumphant fist-pump cheer!" },
  { id: "chef-fever", persona: "chef", voice: "ash", line: "フィーバータイムだ！行くぞ！", direction: "Hyped, exciting anime arcade fever-time announcement!" },
  { id: "chef-last-order", persona: "chef", voice: "ash", line: "ラストオーダー！急げ！", direction: "Dramatic, energetic last-call kitchen rush!" },
  { id: "chef-mottainai", persona: "chef", voice: "ash", line: "しまった！もったいない！", direction: "Comically dismayed, heartfelt regret over dropping sushi!" },
  { id: "chef-levelup", persona: "chef", voice: "ash", line: "おっ、腕が上がったな！", direction: "Warm, proud mentor praising skill growth!" },

  // Customers — Distinct expressive OpenRouter voices
  { id: "cust-umai", persona: "sumo", voice: "onyx", line: "うまいっ！", direction: "Short, hearty, delighted exclamation of delicious sushi!" },
  { id: "cust-oishii", persona: "gamer", voice: "shimmer", line: "わぁ、おいしい！", direction: "Bright, cheerful, genuinely delighted young female reaction!" },
  { id: "cust-saikou", persona: "vip", voice: "ballad", line: "最高ですね！", direction: "Refined, genuinely impressed connoisseur compliment!" },
  { id: "cust-arigatou", persona: "granny", voice: "sage", line: "ありがとう、おいしいわ！", direction: "Gentle, warm, smiling grandmotherly gratitude!" },
  { id: "cust-eh", persona: "shiba", voice: "coral", line: "えぇっ、違うよ！", direction: "Playful surprised dismay when given the wrong order!" },
  { id: "cust-hayaku", persona: "gamer", voice: "shimmer", line: "まだかなあ？", direction: "Playful, slightly impatient hungry customer wondering when sushi arrives!" },
];

function loadEnvLocal() {
  const envPath = path.join(ROOT, ".env.local");
  if (!fs.existsSync(envPath)) return {};
  const out = {};
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

function wrapPcm16AsWav(pcmBuf, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmBuf.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmBuf.length, 40);
  return Buffer.concat([header, pcmBuf]);
}

async function synthViaOpenRouterDirect(clip, apiKey) {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://www.jpdashboard.app",
      "X-Title": "KaitenKotoba Voice Baker",
    },
    body: JSON.stringify({
      model: process.env.OPENROUTER_TTS_MODEL || "openai/gpt-audio-mini",
      modalities: ["text", "audio"],
      audio: { voice: clip.voice, format: "pcm16" },
      max_tokens: 160,
      stream: true,
      temperature: 0.4,
      messages: [
        {
          role: "system",
          content:
            `You are a native Japanese voice actor recording a short anime sushi-bar game voice clip. ` +
            `Direction: ${clip.direction} ` +
            `CRITICAL: Speak ONLY the exact Japanese line verbatim with natural native Japanese pitch accent and emotion. No extra words.`,
        },
        { role: "user", content: `Speak this exact Japanese line:\n${clip.line}` },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`OpenRouter HTTP ${res.status}: ${(await res.text()).slice(0, 220)}`);
  }
  const rawText = await res.text();
  const chunks = [];
  for (const line of rawText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) continue;
    const str = trimmed.slice(5).trim();
    if (!str || str === "[DONE]") continue;
    try {
      const parsed = JSON.parse(str);
      const data = parsed?.choices?.[0]?.delta?.audio?.data || parsed?.choices?.[0]?.message?.audio?.data;
      if (data) chunks.push(Buffer.from(data, "base64"));
    } catch {}
  }
  if (!chunks.length) throw new Error("No audio chunks returned from OpenRouter");
  return wrapPcm16AsWav(Buffer.concat(chunks), 24000, 1, 16);
}

async function synthViaEndpoint(clip, endpointUrl) {
  const res = await fetch(endpointUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: clip.line,
      persona: clip.persona,
      direction: clip.direction,
      model: process.env.OPENROUTER_TTS_MODEL || "openai/gpt-audio-mini",
    }),
  });
  if (!res.ok) throw new Error(`Endpoint HTTP ${res.status}`);
  const ct = res.headers.get("content-type") || "";
  const model = res.headers.get("x-voice-model") || "unknown";
  if (!ct.includes("audio/")) {
    throw new Error(`Unexpected content-type ${ct}: ${(await res.text()).slice(0, 180)}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  return { buf, contentType: ct, model };
}

// Trim leading & trailing silence on 24kHz 16-bit mono PCM so game voices start with ZERO lag
function trimPcm16Silence(pcmBuf, sampleRate = 24000, threshold = 260) {
  const sampleCount = Math.floor(pcmBuf.length / 2);
  if (sampleCount < 400) return pcmBuf;
  let start = 0;
  let end = sampleCount - 1;
  while (start < sampleCount && Math.abs(pcmBuf.readInt16LE(start * 2)) < threshold) start += 1;
  while (end > start && Math.abs(pcmBuf.readInt16LE(end * 2)) < threshold) end -= 1;
  if (start >= end) return pcmBuf;
  const padStart = Math.max(0, start - Math.round(sampleRate * 0.025)); // 25ms crisp lead-in
  const padEnd = Math.min(sampleCount - 1, end + Math.round(sampleRate * 0.14)); // 140ms natural decay
  return pcmBuf.subarray(padStart * 2, (padEnd + 1) * 2);
}

function trimWavSilence(wavBuf) {
  if (!wavBuf || wavBuf.length <= 44 || wavBuf.subarray(0, 4).toString("ascii") !== "RIFF") {
    return wavBuf;
  }
  const pcm = trimPcm16Silence(wavBuf.subarray(44), 24000, 260);
  return wrapPcm16AsWav(pcm, 24000, 1, 16);
}

function saveCompressedAudio(wavBuf, clipId) {
  const trimmedWav = trimWavSilence(wavBuf);
  const tmpWav = path.join(OUT_DIR, `${clipId}.tmp.wav`);
  const outM4a = path.join(OUT_DIR, `${clipId}.m4a`);
  fs.writeFileSync(tmpWav, trimmedWav);
  try {
    // Use macOS afconvert to encode tiny studio-grade AAC .m4a (~14KB per clip)
    execFileSync("/usr/bin/afconvert", ["-f", "m4af", "-d", "aac", "-b", "64000", tmpWav, outM4a]);
    fs.unlinkSync(tmpWav);
    return outM4a;
  } catch {
    // Fallback to ffmpeg if available, else keep wav
    try {
      const outMp3 = path.join(OUT_DIR, `${clipId}.mp3`);
      execFileSync("ffmpeg", ["-y", "-i", tmpWav, "-codec:a", "libmp3lame", "-b:a", "96k", outMp3], { stdio: "ignore" });
      fs.unlinkSync(tmpWav);
      return outMp3;
    } catch {
      const fallbackWav = path.join(OUT_DIR, `${clipId}.wav`);
      fs.renameSync(tmpWav, fallbackWav);
      return fallbackWav;
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  const onlyArg = args.find((a) => a.startsWith("--only="))?.slice(7) || "";
  const endpointArg = args.find((a) => a.startsWith("--endpoint="))?.slice(11) || "";
  const env = loadEnvLocal();
  const apiKey = process.env.OPENROUTER_API_KEY || env.OPENROUTER_API_KEY || "";

  if (!apiKey && !endpointArg) {
    console.error("Set OPENROUTER_API_KEY or pass --endpoint=https://www.jpdashboard.app/api/japanese/voice");
    process.exit(1);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const targets = KAITEN_VOICE_CLIPS.filter((c) => !onlyArg || c.id === onlyArg);

  for (const clip of targets) {
    console.log(`[OpenRouter Voice] Baking ${clip.id} (${clip.line})...`);
    let wavBuf = null;
    let modelUsed = process.env.OPENROUTER_TTS_MODEL || "openai/gpt-audio-mini";
    if (apiKey) {
      wavBuf = await synthViaOpenRouterDirect(clip, apiKey);
    } else {
      const res = await synthViaEndpoint(clip, endpointArg);
      modelUsed = res.model;
      if (res.contentType.includes("wav")) {
        wavBuf = res.buf;
      } else {
        const dest = path.join(OUT_DIR, `${clip.id}.mp3`);
        fs.writeFileSync(dest, res.buf);
        console.log(`[OK] ${path.basename(dest)} (${Math.round(res.buf.length / 1024)}KB · ${modelUsed})`);
        continue;
      }
    }
    const outFile = saveCompressedAudio(wavBuf, clip.id);
    const sizeKb = Math.round(fs.statSync(outFile).size / 1024);
    console.log(`[OK] ${path.basename(outFile)} (${sizeKb}KB · ${modelUsed})`);
  }
  console.log("All KaitenKotoba OpenRouter voice clips baked!");
}

await main();
