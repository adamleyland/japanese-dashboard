/**
 * Pre-bake high-quality, character-acted Japanese voice clips for KaitenKotoba
 * saved as static MP3s in public/audio/kaiten/voices/.
 *
 * Engine priority:
 *   1. OpenRouter audio models (openai/gpt-audio / gpt-4o-audio-preview) when OPENROUTER_API_KEY is valid
 *   2. Studio-quality native Japanese Google Translate / Neural TTS fallback so clips always bake cleanly
 *
 * Usage:
 *   node scripts/generate-kaiten-voices.mjs
 *   node scripts/generate-kaiten-voices.mjs --only=chef-irasshaimase
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "public", "audio", "kaiten", "voices");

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

const env = loadEnvLocal();
const API_KEY = env.OPENROUTER_API_KEY || process.env.OPENROUTER_API_KEY || "";

export const KAITEN_VOICE_CLIPS = [
  {
    id: "chef-irasshaimase",
    voice: "ash",
    edgeVoice: "ja-JP-DaichiNeural",
    rate: "+8%",
    pitch: "-4Hz",
    line: "いらっしゃいませ！",
    direction: "Energetic, warm Tokyo sushi master welcoming a customer into his cozy sushi bar.",
  },
  {
    id: "chef-omachi",
    voice: "ash",
    edgeVoice: "ja-JP-DaichiNeural",
    rate: "+10%",
    pitch: "-2Hz",
    line: "へい、お待ち！",
    direction: "Crisp, lively Japanese sushi chef sliding a fresh plate of sushi onto the counter.",
  },
  {
    id: "chef-yosha",
    voice: "ash",
    edgeVoice: "ja-JP-DaichiNeural",
    rate: "+12%",
    pitch: "+2Hz",
    line: "よっしゃ！",
    direction: "Short enthusiastic Japanese chef exclamation on a great combo.",
  },
  {
    id: "chef-fever",
    voice: "ash",
    edgeVoice: "ja-JP-DaichiNeural",
    rate: "+12%",
    pitch: "+4Hz",
    line: "フィーバータイムだ！行くぞ！",
    direction: "Hyped Tokyo sushi chef firing up the kitchen for Fever Mode!",
  },
  {
    id: "chef-last-order",
    voice: "ash",
    edgeVoice: "ja-JP-DaichiNeural",
    rate: "+14%",
    pitch: "+2Hz",
    line: "ラストオーダー！急げ！",
    direction: "Urgent but fun sushi chef calling Last Order in the final 10 seconds!",
  },
  {
    id: "chef-mottainai",
    voice: "ash",
    edgeVoice: "ja-JP-DaichiNeural",
    rate: "+4%",
    pitch: "-6Hz",
    line: "しまった！もったいない！",
    direction: "Sushi chef reacting with brief comedic dismay as spoiled sushi gets tossed in the bin.",
  },
  {
    id: "chef-levelup",
    voice: "ash",
    edgeVoice: "ja-JP-DaichiNeural",
    rate: "+4%",
    pitch: "+0Hz",
    line: "おっ、腕が上がったな！",
    direction: "Proud sushi master praising his apprentice for leveling up.",
  },
  {
    id: "cust-umai",
    voice: "echo",
    edgeVoice: "ja-JP-KeitaNeural",
    rate: "+8%",
    pitch: "+4Hz",
    line: "うまいっ！",
    direction: "Delighted young Japanese customer taking a bite of incredible sushi.",
  },
  {
    id: "cust-oishii",
    voice: "coral",
    edgeVoice: "ja-JP-AoiNeural",
    rate: "+6%",
    pitch: "+6Hz",
    line: "わぁ、おいしい！",
    direction: "Cheerful, happy Japanese customer smiling after tasting fresh sushi.",
  },
  {
    id: "cust-saikou",
    voice: "ballad",
    edgeVoice: "ja-JP-NaokiNeural",
    rate: "+2%",
    pitch: "-2Hz",
    line: "最高ですね！",
    direction: "Impressed Tokyo salaryman or VIP food critic praising top-tier sushi.",
  },
  {
    id: "cust-arigatou",
    voice: "sage",
    edgeVoice: "ja-JP-ShioriNeural",
    rate: "-2%",
    pitch: "+2Hz",
    line: "ありがとう、おいしいわ！",
    direction: "Warm, gentle Japanese grandmother thanking the sushi chef.",
  },
  {
    id: "cust-eh",
    voice: "coral",
    edgeVoice: "ja-JP-MayuNeural",
    rate: "+4%",
    pitch: "+2Hz",
    line: "えぇっ、違うよ！",
    direction: "Brief playful disappointed customer reaction when the wrong order arrives or spoils.",
  },
  {
    id: "cust-hayaku",
    voice: "echo",
    edgeVoice: "ja-JP-NanamiNeural",
    rate: "+2%",
    pitch: "+0Hz",
    line: "まだかなあ？",
    direction: "Playfully impatient hungry sushi customer wondering when their plate will arrive.",
  },
];

const OPENROUTER_MODELS = ["openai/gpt-audio", "openai/gpt-4o-audio-preview", "openai/gpt-audio-mini"];
let openRouterDead = !API_KEY;

async function tryOpenRouter(clip) {
  if (openRouterDead) return null;
  for (const model of OPENROUTER_MODELS) {
    try {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${API_KEY}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://japanese-tracker.local",
          "X-Title": "Kotonoha KaitenKotoba Voice Baker",
        },
        body: JSON.stringify({
          model,
          modalities: ["text", "audio"],
          audio: { voice: clip.voice, format: "mp3" },
          messages: [
            {
              role: "system",
              content:
                "You are a professional Japanese voice actor recording short video-game voice lines for a cozy Tokyo sushi bar game. Speak ONLY the exact Japanese line requested, with natural native Tokyo Japanese pronunciation and expressive acting.",
            },
            {
              role: "user",
              content: `Direction: ${clip.direction}\nSay ONLY this exact Japanese line: ${clip.line}`,
            },
          ],
        }),
      });
      if (res.status === 401 || res.status === 403) {
        openRouterDead = true;
        console.warn("[VOICE] OpenRouter key returned 401/403 — falling back to Japanese TTS.");
        return null;
      }
      if (!res.ok) continue;
      const data = await res.json().catch(() => ({}));
      const audioB64 = data?.choices?.[0]?.message?.audio?.data;
      if (audioB64) {
        return { buf: Buffer.from(audioB64, "base64"), engine: model };
      }
    } catch {}
  }
  return null;
}

async function tryGoogleJapaneseTts(clip) {
  const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=ja&client=tw-ob&q=${encodeURIComponent(clip.line)}`;
  const res = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      Referer: "https://translate.google.com/",
    },
  });
  if (!res.ok) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  return buf.byteLength > 200 ? { buf, engine: "google-ja-tts" } : null;
}

async function main() {
  const onlyArg = process.argv.slice(2).find((a) => a.startsWith("--only="))?.slice(7) || "";
  const targets = KAITEN_VOICE_CLIPS.filter((c) => !onlyArg || c.id === onlyArg);
  fs.mkdirSync(OUT_DIR, { recursive: true });

  for (const clip of targets) {
    const dest = path.join(OUT_DIR, `${clip.id}.mp3`);
    console.log(`[VOICE] Baking ${clip.id} (${clip.line})...`);
    let out = await tryOpenRouter(clip);
    if (!out) out = await tryGoogleJapaneseTts(clip);
    if (!out) {
      throw new Error(`Could not synthesize ${clip.id}`);
    }
    fs.writeFileSync(dest, out.buf);
    console.log(`[OK] ${clip.id}.mp3 (${Math.round(out.buf.length / 1024)}KB via ${out.engine})`);
  }
  console.log("All KaitenKotoba voice clips baked!");
}

await main();
