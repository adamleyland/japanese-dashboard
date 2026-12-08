/**
 * Pre-bake studio-quality, expressive Japanese anime/game character voice clips for KaitenKotoba
 * using VOICEVOX (青山龍星 Chef, 剣崎雌雄 VIP, 玄野武宏 Salaryman, 春日部つむぎ Gamer, もち子 Granny)
 * saved as static MP3s in public/audio/kaiten/voices/.
 *
 * Usage:
 *   node scripts/generate-kaiten-voices.mjs
 *   node scripts/generate-kaiten-voices.mjs --only=chef-irasshaimase
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "public", "audio", "kaiten", "voices");

export const KAITEN_VOICE_CLIPS = [
  // Bancho Chef — 青山龍星 (Aoyama Ryusei: deep, warm, commanding Tokyo master!)
  { id: "chef-irasshaimase", speaker: 13, line: "いらっしゃいませ！" },
  { id: "chef-omachi", speaker: 13, line: "へい、お待ち！" },
  { id: "chef-yosha", speaker: 81, fallbackSpeaker: 13, line: "よっしゃ！" },
  { id: "chef-fever", speaker: 81, fallbackSpeaker: 13, line: "フィーバータイムだ！行くぞ！" },
  { id: "chef-last-order", speaker: 81, fallbackSpeaker: 13, line: "ラストオーダー！急げ！" },
  { id: "chef-mottainai", speaker: 82, fallbackSpeaker: 13, line: "しまった！もったいない！" },
  { id: "chef-levelup", speaker: 13, line: "おっ、腕が上がったな！" },

  // Customers — Distinct studio VOICEVOX Japanese voice actors!
  { id: "cust-umai", speaker: 11, line: "うまいっ！" }, // 玄野武宏 (energetic male)
  { id: "cust-oishii", speaker: 8, line: "わぁ、おいしい！" }, // 春日部つむぎ (bright & cheerful)
  { id: "cust-saikou", speaker: 21, line: "最高ですね！" }, // 剣崎雌雄 (refined VIP / Salaryman)
  { id: "cust-arigatou", speaker: 20, line: "ありがとう、おいしいわ！" }, // もち子さん (warm gentle)
  { id: "cust-eh", speaker: 8, line: "えぇっ、違うよ！" }, // 春日部つむぎ (expressive dismay)
  { id: "cust-hayaku", speaker: 2, line: "まだかなあ？" }, // 四国めたん (playful impatient)
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function synthVoicevox(line, speakerId) {
  const url = `https://api.tts.quest/v3/voicevox/synthesis?text=${encodeURIComponent(line)}&speaker=${speakerId}`;
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!data?.success || !data?.mp3DownloadUrl) {
    throw new Error(`VOICEVOX init failed (speaker=${speakerId}): ${JSON.stringify(data).slice(0, 200)}`);
  }

  // Poll audioStatusUrl until ready (usually 1-3 seconds)
  for (let i = 0; i < 20; i += 1) {
    const stRes = await fetch(data.audioStatusUrl);
    const st = await stRes.json().catch(() => ({}));
    if (st?.isAudioReady) break;
    if (st?.isAudioError) throw new Error("VOICEVOX audio synthesis error");
    await sleep(600);
  }

  const mp3Res = await fetch(data.mp3DownloadUrl);
  if (!mp3Res.ok) throw new Error(`MP3 download failed HTTP ${mp3Res.status}`);
  const buf = Buffer.from(await mp3Res.arrayBuffer());
  if (buf.byteLength < 500) throw new Error("MP3 too small");
  return { buf, speakerName: data.speakerName || `speaker-${speakerId}` };
}

async function main() {
  const onlyArg = process.argv.slice(2).find((a) => a.startsWith("--only="))?.slice(7) || "";
  const targets = KAITEN_VOICE_CLIPS.filter((c) => !onlyArg || c.id === onlyArg);
  fs.mkdirSync(OUT_DIR, { recursive: true });

  for (const clip of targets) {
    const dest = path.join(OUT_DIR, `${clip.id}.mp3`);
    console.log(`[VOICEVOX] Baking ${clip.id} (${clip.line})...`);
    let result = null;
    try {
      result = await synthVoicevox(clip.line, clip.speaker);
    } catch (err) {
      if (clip.fallbackSpeaker) {
        console.warn(`  Retrying ${clip.id} with fallback speaker ${clip.fallbackSpeaker}...`);
        await sleep(1000);
        result = await synthVoicevox(clip.line, clip.fallbackSpeaker);
      } else {
        throw err;
      }
    }
    fs.writeFileSync(dest, result.buf);
    console.log(`[OK] ${clip.id}.mp3 (${Math.round(result.buf.length / 1024)}KB · ${result.speakerName})`);
    await sleep(1100);
  }
  console.log("All 13 studio VOICEVOX Japanese voice clips baked!");
}

await main();
