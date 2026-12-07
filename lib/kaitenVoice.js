// Client-side multi-voice Japanese character speech player
// Calls /api/japanese/voice (OpenRouter multi-voice TTS) with Blob caching + instant Web Speech fallback

import { speakJapanese } from "@/components/v2/TappableText";

const BLOB_CACHE = new Map();
let activeAudio = null;

export function stopCharacterVoice() {
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.src = "";
    } catch {}
    activeAudio = null;
  }
}

export async function speakCharacterLine(text, persona = "word", { muted = false, rate = 1.0 } = {}) {
  if (muted || !text || typeof window === "undefined") return;
  const key = `${persona}::${text}`;

  const playUrl = (url) => {
    stopCharacterVoice();
    const audio = new Audio(url);
    audio.playbackRate = rate;
    activeAudio = audio;
    audio.play().catch(() => {
      speakJapanese(text, rate);
    });
  };

  if (BLOB_CACHE.has(key)) {
    playUrl(BLOB_CACHE.get(key));
    return;
  }

  try {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 2800);
    const res = await fetch("/api/japanese/voice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, persona }),
      signal: controller.signal,
    });
    window.clearTimeout(timeout);

    const contentType = res.headers.get("content-type") || "";
    if (res.ok && contentType.includes("audio")) {
      const blob = await res.blob();
      if (blob.size > 200) {
        const url = URL.createObjectURL(blob);
        if (BLOB_CACHE.size > 100) {
          const firstKey = BLOB_CACHE.keys().next().value;
          const oldUrl = BLOB_CACHE.get(firstKey);
          if (oldUrl) URL.revokeObjectURL(oldUrl);
          BLOB_CACHE.delete(firstKey);
        }
        BLOB_CACHE.set(key, url);
        playUrl(url);
        return;
      }
    }
  } catch {
    // Fallback cleanly to native Web Speech API
  }

  speakJapanese(text, rate);
}
