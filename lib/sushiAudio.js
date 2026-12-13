// Warm, tactile, indie-studio Web Audio foley + pre-baked Japanese voice engine for KaitenKotoba
// Combines decoded zero-latency MP3 voice clips with layered foley SFX (shoji slide, hinoki knife,
// ceramic clink, metal bin clatter, coin cascade, taiko drum) and a cozy Rhodes + bamboo BGM groove.

let audioCtx = null;
let sfxMuted = false;
let bgmMuted = false;
let bgmTimer = null;
let bgmStep = 0;
let bgmFever = false;
let bgmUrgent = false;

const VOICE_BUFFER_CACHE = new Map();
const VOICE_PENDING_CACHE = new Map();
let activeVoiceSource = null;
let activeHtmlVoice = null;
let voicePlaySeq = 0;

export const BAKED_VOICE_MANIFEST = [
  { id: "chef-irasshaimase", line: "いらっしゃいませ！", speaker: "Chef (OpenRouter Ash)", rate: 1.0 },
  { id: "chef-omachi", line: "へい、お待ち！", speaker: "Chef (OpenRouter Ash)", rate: 1.0 },
  { id: "chef-yosha", line: "よっしゃ！", speaker: "Chef (OpenRouter Ash)", rate: 1.0 },
  { id: "chef-fever", line: "フィーバータイムだ！行くぞ！", speaker: "Chef (OpenRouter Ash)", rate: 1.0 },
  { id: "chef-last-order", line: "ラストオーダー！急げ！", speaker: "Chef (OpenRouter Ash)", rate: 1.0 },
  { id: "chef-mottainai", line: "しまった！もったいない！", speaker: "Chef (OpenRouter Ash)", rate: 1.0 },
  { id: "chef-levelup", line: "おっ、腕が上がったな！", speaker: "Chef (OpenRouter Ash)", rate: 1.0 },
  { id: "cust-umai", line: "うまいっ！", speaker: "Sumo (OpenRouter Onyx)", rate: 1.0 },
  { id: "cust-oishii", line: "わぁ、おいしい！", speaker: "Gamer (OpenRouter Shimmer)", rate: 1.0 },
  { id: "cust-saikou", line: "最高ですね！", speaker: "VIP (OpenRouter Ballad)", rate: 1.0 },
  { id: "cust-arigatou", line: "ありがとう、おいしいわ！", speaker: "Granny (OpenRouter Sage)", rate: 1.0 },
  { id: "cust-eh", line: "えぇっ、違うよ！", speaker: "Shiba (OpenRouter Coral)", rate: 1.0 },
  { id: "cust-hayaku", line: "まだかなあ？", speaker: "Customer (OpenRouter Shimmer)", rate: 1.0 },
];

const DEFAULT_RATE_BY_ID = Object.fromEntries(BAKED_VOICE_MANIFEST.map((v) => [v.id, v.rate]));

function getCtx() {
  if (typeof window === "undefined") return null;
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    audioCtx = new AudioContextClass();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function setSfxMuted(muted) {
  sfxMuted = Boolean(muted);
}

export function setBgmMuted(muted) {
  bgmMuted = Boolean(muted);
  if (bgmMuted) stopIzakayaBgm();
}

export function unlockAudio() {
  return getCtx();
}

async function fetchClipArrayBuffer(clipId) {
  for (const ext of ["m4a", "mp3"]) {
    try {
      const res = await fetch(`/audio/kaiten/voices/${clipId}.${ext}`);
      if (res.ok) {
        const arr = await res.arrayBuffer();
        if (arr && arr.byteLength > 400) return arr;
      }
    } catch {}
  }
  return null;
}

async function loadVoiceBuffer(clipId) {
  if (VOICE_BUFFER_CACHE.has(clipId)) return VOICE_BUFFER_CACHE.get(clipId);
  if (VOICE_PENDING_CACHE.has(clipId)) return VOICE_PENDING_CACHE.get(clipId);
  const ctx = getCtx();
  if (!ctx) return null;

  const p = fetchClipArrayBuffer(clipId)
    .then((arr) => (arr ? ctx.decodeAudioData(arr.slice(0)) : null))
    .then((buf) => {
      if (buf) VOICE_BUFFER_CACHE.set(clipId, buf);
      VOICE_PENDING_CACHE.delete(clipId);
      return buf;
    })
    .catch(() => {
      VOICE_PENDING_CACHE.delete(clipId);
      return null;
    });

  VOICE_PENDING_CACHE.set(clipId, p);
  return p;
}

export function preloadBakedVoices() {
  if (typeof window === "undefined") return;
  for (const item of BAKED_VOICE_MANIFEST) {
    void loadVoiceBuffer(item.id);
  }
}

export function stopBakedVoices() {
  voicePlaySeq += 1;
  if (activeVoiceSource) {
    try {
      activeVoiceSource.stop();
    } catch {}
    activeVoiceSource = null;
  }
  if (activeHtmlVoice) {
    try {
      activeHtmlVoice.pause();
      activeHtmlVoice.currentTime = 0;
    } catch {}
    activeHtmlVoice = null;
  }
}

export async function playBakedVoice(clipId, { rate = null, volume = 0.88 } = {}) {
  if (sfxMuted || typeof window === "undefined" || !clipId) return;
  // ALWAYS stop any previous voice clip so characters NEVER overlap!
  stopBakedVoices();
  const seq = voicePlaySeq;

  const ctx = getCtx();
  const playbackRate = rate ?? DEFAULT_RATE_BY_ID[clipId] ?? 1.0;

  if (ctx) {
    const buf = await loadVoiceBuffer(clipId);
    if (seq !== voicePlaySeq) return; // A newer voice request superseded this one!
    if (buf) {
      try {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = playbackRate;
        const gainNode = ctx.createGain();
        gainNode.gain.value = volume;
        src.connect(gainNode);
        gainNode.connect(ctx.destination);
        activeVoiceSource = src;
        src.onended = () => {
          if (activeVoiceSource === src) activeVoiceSource = null;
        };
        src.start(0);
        return;
      } catch {}
    }
  }

  if (seq !== voicePlaySeq) return;
  // Fallback HTML5 Audio
  try {
    const audio = new Audio(`/audio/kaiten/voices/${clipId}.m4a`);
    audio.volume = Math.min(1, volume);
    audio.playbackRate = playbackRate;
    activeHtmlVoice = audio;
    audio.onended = () => {
      if (activeHtmlVoice === audio) activeHtmlVoice = null;
    };
    await audio.play();
  } catch {
    try {
      const audio = new Audio(`/audio/kaiten/voices/${clipId}.mp3`);
      audio.volume = Math.min(1, volume);
      audio.playbackRate = playbackRate;
      activeHtmlVoice = audio;
      audio.onended = () => {
        if (activeHtmlVoice === audio) activeHtmlVoice = null;
      };
      await audio.play();
    } catch {}
  }
}

export function playCustomerReactionVoice(charId, kind = "happy") {
  if (kind === "spoil") {
    void playBakedVoice("cust-eh", { volume: 0.85 });
    return;
  }
  if (kind === "impatient") {
    void playBakedVoice("cust-hayaku", { volume: 0.72 });
    return;
  }
  if (charId === "granny") {
    void playBakedVoice("cust-arigatou", { volume: 0.88 });
  } else if (charId === "vip" || charId === "salaryman") {
    void playBakedVoice("cust-saikou", { volume: 0.88 });
  } else if (charId === "shiba" || charId === "gamer") {
    void playBakedVoice(Math.random() > 0.45 ? "cust-oishii" : "cust-umai", { volume: 0.88 });
  } else {
    void playBakedVoice("cust-umai", { volume: 0.88 });
  }
}

function playWarmTone({
  freq = 440,
  endFreq = null,
  duration = 0.18,
  type = "sine",
  gain = 0.11,
  delay = 0,
  filterFreq = 2200,
  isBgm = false,
}) {
  if (isBgm ? bgmMuted : sfxMuted) return;
  const ctx = getCtx();
  if (!ctx) return;

  const startTime = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const vol = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, startTime);
  if (endFreq && endFreq > 0) {
    osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration);
  }

  filter.type = "lowpass";
  filter.frequency.setValueAtTime(filterFreq, startTime);

  vol.gain.setValueAtTime(0.0001, startTime);
  vol.gain.linearRampToValueAtTime(gain, startTime + 0.012);
  vol.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(filter);
  filter.connect(vol);
  vol.connect(ctx.destination);
  osc.start(startTime);
  osc.stop(startTime + duration + 0.03);
}

function playFilteredNoise({
  duration = 0.045,
  gain = 0.1,
  delay = 0,
  filterFreq = 1600,
  endFilterFreq = null,
  q = 2.5,
  decay = 0.25,
  isBgm = false,
}) {
  if (isBgm ? bgmMuted : sfxMuted) return;
  const ctx = getCtx();
  if (!ctx) return;

  const startTime = ctx.currentTime + delay;
  const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i += 1) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleCount * decay));
  }

  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.Q.setValueAtTime(q, startTime);
  filter.frequency.setValueAtTime(filterFreq, startTime);
  if (endFilterFreq && endFilterFreq > 0) {
    filter.frequency.exponentialRampToValueAtTime(endFilterFreq, startTime + duration);
  }

  const vol = ctx.createGain();
  vol.gain.setValueAtTime(gain, startTime);
  vol.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  source.connect(filter);
  filter.connect(vol);
  vol.connect(ctx.destination);
  source.start(startTime);
}

// ===== COZY MIDNIGHT LO-FI ELECTRIC PIANO + BAMBOO + TAIKO GROOVE =====
const BGM_BASS = [146.83, 0, 0, 146.83, 196.0, 0, 0, 196.0, 130.81, 0, 0, 130.81, 110.0, 0, 130.81, 0];
const BGM_CHORDS = [
  [293.66, 349.23, 440.0, 523.25], // Dm7
  [246.94, 329.63, 392.0, 493.88], // G6
  [261.63, 329.63, 392.0, 493.88], // Cmaj7
  [220.0, 261.63, 329.63, 392.0], // Am7
];
const BGM_PLUCKS = [0, 587.33, 0, 659.25, 0, 783.99, 659.25, 0, 0, 523.25, 0, 587.33, 0, 659.25, 0, 523.25];

export function setBgmFever(isFever) {
  bgmFever = Boolean(isFever);
}

export function setBgmUrgent(isUrgent) {
  bgmUrgent = Boolean(isUrgent);
}

export function startIzakayaBgm() {
  if (bgmMuted || typeof window === "undefined") return;
  if (bgmTimer) return;
  getCtx();

  const tick = () => {
    if (bgmMuted) {
      stopIzakayaBgm();
      return;
    }
    const step = bgmStep % 16;

    // Soft upright bass
    const bassFreq = BGM_BASS[step];
    if (bassFreq) {
      playWarmTone({ freq: bassFreq, duration: 0.34, type: "sine", gain: 0.045, filterFreq: 420, isBgm: true });
    }

    // Warm Rhodes chord pad on beats 0, 4, 8, 12
    if (step % 4 === 0) {
      const chord = BGM_CHORDS[Math.floor(step / 4) % BGM_CHORDS.length];
      chord.forEach((f, idx) => {
        playWarmTone({
          freq: f,
          duration: 0.85,
          type: "sine",
          gain: 0.018,
          delay: idx * 0.018,
          filterFreq: 1100,
          isBgm: true,
        });
      });
    }

    // Gentle wooden marimba pluck
    const pluck = BGM_PLUCKS[step];
    if (pluck) {
      playWarmTone({
        freq: bgmFever ? pluck * 1.25 : pluck,
        duration: 0.22,
        type: "triangle",
        gain: bgmFever ? 0.028 : 0.021,
        filterFreq: 1650,
        isBgm: true,
      });
    }

    // Taiko festival pulse during Fever or Last Order!
    if ((bgmFever || bgmUrgent) && (step % 4 === 0 || step === 14)) {
      playWarmTone({
        freq: 118,
        endFreq: 54,
        duration: 0.19,
        type: "sine",
        gain: 0.065,
        filterFreq: 260,
        isBgm: true,
      });
    }

    // Soft brushed shaker
    if (step % 2 === 1) {
      playFilteredNoise({
        duration: 0.022,
        gain: bgmFever || bgmUrgent ? 0.024 : 0.012,
        filterFreq: 3800,
        isBgm: true,
      });
    }

    bgmStep += 1;
    const tempoMs = bgmUrgent ? 185 : bgmFever ? 210 : 300;
    bgmTimer = window.setTimeout(tick, tempoMs);
  };

  tick();
}

export function stopIzakayaBgm() {
  if (bgmTimer) {
    window.clearTimeout(bgmTimer);
    bgmTimer = null;
  }
  bgmUrgent = false;
}

// ===== LAYERED FOLEY & TACTILE COZY GAME SFX =====

// Wooden shoji door sliding open along cedar track + soft latch
export function playShojiDoorSfx() {
  playFilteredNoise({ duration: 0.34, gain: 0.14, filterFreq: 680, endFilterFreq: 1200, q: 1.4, decay: 0.65 });
  playFilteredNoise({ duration: 0.05, gain: 0.16, delay: 0.31, filterFreq: 950, q: 3.0, decay: 0.2 });
  playWarmTone({ freq: 880, duration: 0.28, type: "sine", gain: 0.08, delay: 0.08, filterFreq: 2400 });
  playWarmTone({ freq: 1318.5, duration: 0.36, type: "sine", gain: 0.07, delay: 0.17, filterFreq: 2600 });
}

// Crisp hinoki cutting-board chops + subtle yanagiba blade shimmer
export function playKnifeChop() {
  const jitter = 0.96 + Math.random() * 0.08;
  playFilteredNoise({ duration: 0.036, gain: 0.15, filterFreq: 1850 * jitter });
  playFilteredNoise({ duration: 0.032, gain: 0.12, delay: 0.055, filterFreq: 2250 * jitter });
  playWarmTone({ freq: 3200 * jitter, endFreq: 2400, duration: 0.08, type: "sine", gain: 0.035, delay: 0.02, filterFreq: 4200 });
}

// Porcelain sushi plate setting down & gliding onto the conveyor belt
export function playPlateSlideSfx() {
  playWarmTone({ freq: 2350, endFreq: 2150, duration: 0.07, type: "sine", gain: 0.06, filterFreq: 3800 });
  playFilteredNoise({ duration: 0.14, gain: 0.06, delay: 0.03, filterFreq: 1100, endFilterFreq: 1800, q: 2.0, decay: 0.45 });
}

// Shimmering coin cascade when ¥ hits the HUD
export function playCoinCascadeSfx(isVip = false) {
  const notes = isVip ? [1318.5, 1567.98, 2093, 2637] : [1318.5, 1760, 2093];
  notes.forEach((f, i) => {
    playWarmTone({
      freq: f,
      duration: 0.14,
      type: "sine",
      gain: isVip ? 0.065 : 0.045,
      delay: 0.14 + i * 0.045,
      filterFreq: 4000,
    });
  });
}

// Warm harp/marimba serve chime + knife chop + ceramic plate clink + coin shimmer
export function playServeChime(combo = 1, isVip = false, isFast = false) {
  const pentatonic = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5, 1567.98];
  const idx = Math.min(pentatonic.length - 2, Math.max(0, combo - 1));
  const root = pentatonic[idx];
  const fifth = pentatonic[idx + 1];

  playKnifeChop();
  playPlateSlideSfx();
  playWarmTone({ freq: root, duration: 0.24, type: "sine", gain: 0.145, delay: 0.035, filterFreq: 2900 });
  playWarmTone({ freq: fifth, duration: 0.3, type: "triangle", gain: 0.12, delay: 0.1, filterFreq: 2600 });
  playWarmTone({ freq: fifth * 2, duration: 0.16, type: "sine", gain: 0.055, delay: 0.16, filterFreq: 3800 });
  if (isFast) {
    // Extra bright crystalline speed-bonus sparkle!
    playWarmTone({ freq: 1760, duration: 0.14, type: "sine", gain: 0.075, delay: 0.12, filterFreq: 4800 });
    playWarmTone({ freq: 2349.32, duration: 0.18, type: "sine", gain: 0.065, delay: 0.18, filterFreq: 5200 });
  }
  playCoinCascadeSfx(isVip);
}

// Celebratory Japanese shamisen strum + golden bell chord on 5x / 10x / 15x combo milestones!
export function playComboMilestoneSfx(combo = 5) {
  playTaikoDrumSfx(false);
  const scale = combo >= 10 ? [659.25, 783.99, 987.77, 1318.5, 1567.98] : [523.25, 659.25, 783.99, 1046.5, 1318.5];
  scale.forEach((f, i) => {
    playWarmTone({
      freq: f,
      duration: 0.28,
      type: i % 2 === 0 ? "triangle" : "sine",
      gain: 0.11,
      delay: 0.04 + i * 0.045,
      filterFreq: 3400,
    });
  });
}

// Warm heart-up harp glissando when a regular customer gains a friendship heart!
export function playHeartUpSfx() {
  [523.25, 659.25, 783.99, 987.77, 1046.5].forEach((f, i) => {
    playWarmTone({
      freq: f,
      duration: 0.32,
      type: "sine",
      gain: 0.095,
      delay: i * 0.055,
      filterFreq: 3600,
    });
  });
}

// Crisp arcade bounty / reward claim jingle!
export function playBountyClaimSfx() {
  [783.99, 987.77, 1174.66, 1567.98].forEach((f, i) => {
    playWarmTone({
      freq: f,
      duration: 0.24,
      type: "triangle",
      gain: 0.1,
      delay: i * 0.05,
      filterFreq: 3800,
    });
  });
}

// Sparkling ascending Japanese bell chime when a Voice Quest objective is accomplished (rises pitch step 1 -> 2 -> 3 -> 4!)
export function playQuestObjectiveChime(stepNumber = 1) {
  const baseScale =
    stepNumber >= 4
      ? [783.99, 1046.5, 1318.5, 1760]
      : stepNumber === 3
        ? [659.25, 880, 1174.66, 1567.98]
        : stepNumber === 2
          ? [587.33, 880, 1174.66]
          : [523.25, 783.99, 1046.5];
  baseScale.forEach((f, i) => {
    playWarmTone({
      freq: f,
      duration: 0.34,
      type: "sine",
      gain: 0.13,
      delay: i * 0.065,
      filterFreq: 4200,
    });
  });
}

// Joyful, warm ascending Japanese pentatonic celebration fanfare for completing the Daily Circuit!
export function playCircuitCompleteFanfare() {
  unlockAudio();
  // Sparkling 5-note C-major pentatonic rise (C5 -> D5 -> E5 -> G5 -> C6)
  const melody = [
    { freq: 523.25, delay: 0.0, dur: 0.28, gain: 0.13 },
    { freq: 587.33, delay: 0.075, dur: 0.28, gain: 0.13 },
    { freq: 659.25, delay: 0.15, dur: 0.32, gain: 0.14 },
    { freq: 783.99, delay: 0.23, dur: 0.36, gain: 0.15 },
    { freq: 1046.5, delay: 0.33, dur: 0.65, gain: 0.17 },
  ];
  melody.forEach((n) => {
    playWarmTone({
      freq: n.freq,
      duration: n.dur,
      type: "sine",
      gain: n.gain,
      delay: n.delay,
      filterFreq: 4600,
    });
  });
  // Warm supporting harmonic chord bloom at peak (E5 + G5 + C6 shimmer)
  [659.25, 783.99, 1318.5].forEach((f) => {
    playWarmTone({
      freq: f,
      duration: 0.72,
      type: "triangle",
      gain: 0.055,
      delay: 0.34,
      filterFreq: 3200,
    });
  });
}

// Short unmistakable low double-buzz when hands-free voice hears a wrong word (gives another attempt!)
export function playVoiceWrongBuzzSfx() {
  playWarmTone({ freq: 175, endFreq: 138, duration: 0.085, type: "sawtooth", gain: 0.09, delay: 0, filterFreq: 520 });
  playWarmTone({ freq: 150, endFreq: 118, duration: 0.11, type: "sawtooth", gain: 0.085, delay: 0.095, filterFreq: 480 });
}

// Comedic arc whoosh + metal trash-bin lid clank + dull thud on wrong answer / spoil
export function playSpoilSfx() {
  // Arc whoosh
  playFilteredNoise({ duration: 0.14, gain: 0.12, filterFreq: 1400, endFilterFreq: 480, q: 1.8, decay: 0.5 });
  // Metal bin clatter
  playWarmTone({ freq: 520, endFreq: 310, duration: 0.09, type: "triangle", gain: 0.11, delay: 0.14, filterFreq: 1600 });
  playFilteredNoise({ duration: 0.07, gain: 0.18, delay: 0.14, filterFreq: 1950, q: 3.2, decay: 0.22 });
  // Low comedic thud
  playWarmTone({ freq: 195, endFreq: 88, duration: 0.18, type: "sine", gain: 0.13, delay: 0.15, filterFreq: 450 });
}

// Deep resonant Japanese taiko drum boom (Fever, Last Order, Omakase Rush)
export function playTaikoDrumSfx(doubleHit = false) {
  playWarmTone({ freq: 145, endFreq: 58, duration: 0.32, type: "sine", gain: 0.2, filterFreq: 340 });
  playFilteredNoise({ duration: 0.04, gain: 0.14, filterFreq: 900, q: 1.5, decay: 0.2 });
  if (doubleHit) {
    playWarmTone({ freq: 155, endFreq: 62, duration: 0.34, type: "sine", gain: 0.22, delay: 0.14, filterFreq: 380 });
    playFilteredNoise({ duration: 0.045, gain: 0.15, delay: 0.14, filterFreq: 1050, q: 1.5, decay: 0.2 });
  }
}

// Soft wood-block key tap when typing kana
export function playKeyTapSfx() {
  playFilteredNoise({ duration: 0.018, gain: 0.045, filterFreq: 2100 + Math.random() * 300, q: 3.0, decay: 0.18 });
}

// Subtle sweat-drop pop when customer patience drops below 30%
export function playImpatientSfx() {
  playWarmTone({ freq: 420, endFreq: 680, duration: 0.09, type: "sine", gain: 0.07, filterFreq: 1800 });
}

// Warm izakaya wooden door bell
export function playVipBell() {
  playWarmTone({ freq: 880, duration: 0.34, type: "sine", gain: 0.11, filterFreq: 2600 });
  playWarmTone({ freq: 1318.5, duration: 0.42, type: "sine", gain: 0.09, delay: 0.1, filterFreq: 2800 });
}

// Cozy uplifting Fever chord arpeggio + taiko boom
export function playFeverFanfare() {
  playTaikoDrumSfx(true);
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
    playWarmTone({ freq: f, duration: 0.28, type: "triangle", gain: 0.095, delay: i * 0.06, filterFreq: 2400 });
  });
}

export function playBoostSfx() {
  playWarmTone({ freq: 587.33, endFreq: 880, duration: 0.18, type: "sine", gain: 0.11 });
  playWarmTone({ freq: 880, endFreq: 1174.66, duration: 0.2, type: "sine", gain: 0.09, delay: 0.07 });
}

export function playPurchaseSfx() {
  playWarmTone({ freq: 1046.5, duration: 0.12, type: "sine", gain: 0.11 });
  playWarmTone({ freq: 1567.98, duration: 0.24, type: "sine", gain: 0.11, delay: 0.08 });
  playCoinCascadeSfx(true);
}

export function playLevelUpSfx() {
  playTaikoDrumSfx(false);
  [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
    playWarmTone({
      freq: f,
      duration: i === 4 ? 0.52 : 0.18,
      type: "sine",
      gain: 0.13,
      delay: i * 0.085,
      filterFreq: 2800,
    });
  });
}

// Cute synthesized Tokyo tabby cat meow + soft purr for Standby Storefront tap!
export function playCatMeowSfx() {
  playWarmTone({ freq: 540, endFreq: 880, duration: 0.16, type: "triangle", gain: 0.11, delay: 0, filterFreq: 2400 });
  playWarmTone({ freq: 860, endFreq: 590, duration: 0.22, type: "sine", gain: 0.1, delay: 0.12, filterFreq: 2100 });
  playWarmTone({ freq: 1120, endFreq: 760, duration: 0.14, type: "sine", gain: 0.04, delay: 0.1, filterFreq: 3200 });
}

// Authentic Japanese vending machine button beep + heavy chute clunk + can bounce!
export function playVendingClunkSfx() {
  playWarmTone({ freq: 1318.5, duration: 0.06, type: "sine", gain: 0.09, delay: 0, filterFreq: 3600 });
  playFilteredNoise({ duration: 0.09, gain: 0.16, delay: 0.1, filterFreq: 950, endFilterFreq: 360, q: 2.2, decay: 0.35 });
  playWarmTone({ freq: 220, endFreq: 95, duration: 0.13, type: "triangle", gain: 0.15, delay: 0.11, filterFreq: 680 });
  playFilteredNoise({ duration: 0.06, gain: 0.12, delay: 0.23, filterFreq: 1650, q: 3.4, decay: 0.2 });
  playWarmTone({ freq: 440, endFreq: 310, duration: 0.07, type: "sine", gain: 0.08, delay: 0.23, filterFreq: 1800 });
}

// Bright Japanese mamachari bicycle bell (chirin-chirin!)
export function playBikeBellSfx() {
  [0, 0.12].forEach((d) => {
    playWarmTone({ freq: 2093, duration: 0.22, type: "sine", gain: 0.09, delay: d, filterFreq: 5400 });
    playWarmTone({ freq: 2793.8, duration: 0.18, type: "sine", gain: 0.065, delay: d + 0.015, filterFreq: 5800 });
  });
}

// Dramatic Chef Moreau Omakase Critique Boss Wave entrance (Taiko roll + resonant brass gong!)
export function playOmakaseWaveSfx() {
  playTaikoDrumSfx(true);
  playWarmTone({ freq: 110, endFreq: 82, duration: 0.72, type: "triangle", gain: 0.17, delay: 0.24, filterFreq: 520 });
  playWarmTone({ freq: 329.63, duration: 0.55, type: "sine", gain: 0.11, delay: 0.26, filterFreq: 1800 });
  playWarmTone({ freq: 493.88, duration: 0.55, type: "sine", gain: 0.09, delay: 0.32, filterFreq: 2400 });
  playWarmTone({ freq: 659.25, duration: 0.65, type: "triangle", gain: 0.1, delay: 0.38, filterFreq: 3200 });
}

// Massive 5x Omakase Platter Clear Michelin Fanfare!
export function playOmakasePerfectSfx() {
  playTaikoDrumSfx(true);
  [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98].forEach((f, i) => {
    playWarmTone({
      freq: f,
      duration: i === 5 ? 0.65 : 0.24,
      type: i % 2 === 0 ? "triangle" : "sine",
      gain: 0.13,
      delay: 0.06 + i * 0.065,
      filterFreq: 4200,
    });
  });
  playCoinCascadeSfx(true);
  window.setTimeout(() => playCoinCascadeSfx(true), 220);
}
