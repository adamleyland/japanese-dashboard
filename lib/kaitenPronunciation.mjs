import { unlockAudio } from "./sushiAudio.js";

const base = "/audio/kaiten/words/";
const clips = new Map();
let manifest;
let generation = 0;
let active;
let quietUntil = 0;

async function loadClip(reading) {
  const ctx = unlockAudio();
  if (!ctx) return null;
  manifest ??= fetch(base + "index.json").then(res => {
    if (!res.ok) throw Error("Missing pronunciation index");
    return res.json();
  }).catch(() => {
    manifest = null;
    return {};
  });
  const id = (await manifest)[reading];
  if (typeof id !== "string") return null;
  const res = await fetch(base + id + ".mp3");
  if (!res.ok) return null;
  return ctx.decodeAudioData(await res.arrayBuffer());
}

export function preloadReading(reading) {
  if (!reading) return;
  if (!clips.has(reading)) {
    if (clips.size >= 32) clips.delete(clips.keys().next().value);
    const pending = loadClip(reading).catch(() => null).then(buffer => {
      if (!buffer && clips.get(reading) === pending) clips.delete(reading);
      return buffer;
    });
    clips.set(reading, pending);
  }
  return clips.get(reading);
}

export function readingIsPlaying() {
  return Boolean(active) || performance.now() < quietUntil;
}

export function stopReading() {
  generation++;
  if (active) {
    active.stop();
    active = null;
    quietUntil = performance.now() + 150;
  }
}

export async function playReading(reading, automatic = false) {
  if (!reading) return;
  stopReading();
  const token = generation;
  const start = performance.now();
  const ctx = unlockAudio();
  const buffer = await preloadReading(reading);
  if (token !== generation || (automatic && performance.now() - start > 700)) return;
  function ended() {
    if (generation !== token) return;
    active = null;
    quietUntil = performance.now() + 150;
  }
  if (buffer && ctx) {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.onended = ended;
    active = source;
    source.start();
  } else if (window.speechSynthesis && window.SpeechSynthesisUtterance) {
    // Personal vocabulary can include readings outside the bundled dictionary.
    const voice = new window.SpeechSynthesisUtterance(reading);
    voice.lang = "ja-JP";
    voice.onend = voice.onerror = ended;
    const timeout = setTimeout(ended, 4000);
    active = { stop() {
      clearTimeout(timeout);
      window.speechSynthesis.cancel();
    } };
    window.speechSynthesis.speak(voice);
  }
}
