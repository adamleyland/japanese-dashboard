// Zero-dependency Web Audio API Chiptune & Cozy Izakaya Lo-Fi BGM + SFX Engine
// Works offline and on iOS Safari PWA (auto-unlocks on first user tap)

let audioCtx = null;
let sfxMuted = false;
let bgmMuted = false;
let bgmTimer = null;
let bgmStep = 0;
let bgmFever = false;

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
  getCtx();
}

function playTone({
  freq = 440,
  endFreq = null,
  duration = 0.12,
  type = "triangle",
  gain = 0.14,
  delay = 0,
  isBgm = false,
}) {
  if (isBgm ? bgmMuted : sfxMuted) return;
  const ctx = getCtx();
  if (!ctx) return;

  const startTime = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const vol = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, startTime);
  if (endFreq && endFreq > 0) {
    osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration);
  }

  vol.gain.setValueAtTime(0.0001, startTime);
  vol.gain.linearRampToValueAtTime(gain, startTime + 0.012);
  vol.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(vol);
  vol.connect(ctx.destination);
  osc.start(startTime);
  osc.stop(startTime + duration + 0.02);
}

function playNoise({ duration = 0.06, gain = 0.12, delay = 0, filterFreq = 1800, isBgm = false }) {
  if (isBgm ? bgmMuted : sfxMuted) return;
  const ctx = getCtx();
  if (!ctx) return;

  const startTime = ctx.currentTime + delay;
  const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i += 1) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleCount * 0.35));
  }

  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(filterFreq, startTime);

  const vol = ctx.createGain();
  vol.gain.setValueAtTime(gain, startTime);
  vol.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  source.connect(filter);
  filter.connect(vol);
  vol.connect(ctx.destination);
  source.start(startTime);
}

// ===== COZY MIDNIGHT IZAKAYA PENTATONIC LO-FI CHIPTUNE BGM =====
// Japanese Yo-scale / Lo-Fi Jazz progression (D minor9 -> G13 -> Cmaj9 -> A7)
const BGM_BASS = [146.83, 0, 146.83, 0, 196.0, 0, 196.0, 0, 130.81, 0, 130.81, 0, 110.0, 0, 130.81, 0];
const BGM_MELODY = [
  587.33, 0, 659.25, 783.99, 0, 659.25, 587.33, 523.25,
  440.0, 0, 523.25, 587.33, 0, 659.25, 783.99, 880.0,
];
const BGM_CHORDS = [
  [293.66, 349.23, 440.0],
  [246.94, 329.63, 392.0],
  [261.63, 329.63, 392.0],
  [220.0, 277.18, 329.63],
];

export function setBgmFever(isFever) {
  bgmFever = Boolean(isFever);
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
    const oct = bgmFever ? 1.5 : 1.0;

    // Warm upright bass pluck
    const bassFreq = BGM_BASS[step];
    if (bassFreq) {
      playTone({ freq: bassFreq, duration: 0.24, type: "triangle", gain: 0.055, isBgm: true });
    }

    // Soft Rhodes-like chord on every bar (steps 0, 4, 8, 12)
    if (step % 4 === 0) {
      const chord = BGM_CHORDS[Math.floor(step / 4) % BGM_CHORDS.length];
      chord.forEach((f) => {
        playTone({ freq: f, duration: 0.65, type: "sine", gain: 0.024, isBgm: true });
      });
    }

    // Shamisen / Marimba pentatonic lead
    const melFreq = BGM_MELODY[step];
    if (melFreq) {
      playTone({
        freq: melFreq * oct,
        duration: bgmFever ? 0.14 : 0.2,
        type: bgmFever ? "square" : "triangle",
        gain: bgmFever ? 0.025 : 0.036,
        isBgm: true,
      });
    }

    // Gentle wooden clack / hi-hat lo-fi groove
    if (step % 2 === 1) {
      playNoise({ duration: 0.025, gain: bgmFever ? 0.038 : 0.02, filterFreq: 4200, isBgm: true });
    }
    if (step % 4 === 2) {
      playNoise({ duration: 0.04, gain: 0.032, filterFreq: 1400, isBgm: true });
    }

    bgmStep += 1;
    const intervalMs = bgmFever ? 175 : 265;
    bgmTimer = window.setTimeout(tick, intervalMs);
  };

  tick();
}

export function stopIzakayaBgm() {
  if (bgmTimer) {
    window.clearTimeout(bgmTimer);
    bgmTimer = null;
  }
}

// ===== ARCADE SFX =====
export function playKnifeChop() {
  playNoise({ duration: 0.055, gain: 0.18, filterFreq: 2400 });
  playTone({ freq: 220, endFreq: 95, duration: 0.05, type: "triangle", gain: 0.1 });
}

export function playServeChime(combo = 1) {
  const pentatonic = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];
  const idx = Math.min(pentatonic.length - 2, Math.max(0, combo - 1));
  const root = pentatonic[idx];
  const fifth = pentatonic[Math.min(pentatonic.length - 1, idx + 1)];

  playKnifeChop();
  playTone({ freq: root, duration: 0.14, type: "triangle", gain: 0.16, delay: 0.03 });
  playTone({ freq: fifth, duration: 0.2, type: "sine", gain: 0.15, delay: 0.1 });
  playTone({ freq: 2093, endFreq: 2637, duration: 0.09, type: "sine", gain: 0.07, delay: 0.15 });
}

export function playSpoilSfx() {
  playTone({ freq: 310, endFreq: 165, duration: 0.16, type: "sawtooth", gain: 0.1 });
  playTone({ freq: 210, endFreq: 110, duration: 0.22, type: "sawtooth", gain: 0.09, delay: 0.12 });
  playNoise({ duration: 0.09, gain: 0.16, delay: 0.18, filterFreq: 750 });
}

export function playVipBell() {
  playTone({ freq: 1046.5, duration: 0.28, type: "sine", gain: 0.14 });
  playTone({ freq: 1567.98, duration: 0.35, type: "triangle", gain: 0.12, delay: 0.09 });
}

export function playFeverFanfare() {
  const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
  notes.forEach((f, i) => {
    playTone({ freq: f, duration: 0.18, type: "square", gain: 0.08, delay: i * 0.065 });
  });
}

export function playBoostSfx() {
  playTone({ freq: 587.33, endFreq: 1174.66, duration: 0.16, type: "sine", gain: 0.14 });
  playTone({ freq: 880, endFreq: 1760, duration: 0.18, type: "triangle", gain: 0.1, delay: 0.07 });
}

export function playPurchaseSfx() {
  playTone({ freq: 1318.5, duration: 0.08, type: "triangle", gain: 0.14 });
  playTone({ freq: 1760, duration: 0.18, type: "sine", gain: 0.15, delay: 0.08 });
}

export function playLevelUpSfx() {
  const seq = [523.25, 659.25, 783.99, 659.25, 1046.5];
  const delays = [0, 0.09, 0.18, 0.27, 0.37];
  seq.forEach((f, i) => {
    playTone({
      freq: f,
      duration: i === seq.length - 1 ? 0.38 : 0.12,
      type: "triangle",
      gain: 0.16,
      delay: delays[i],
    });
  });
}
