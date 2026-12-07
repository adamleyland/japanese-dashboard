// Lightweight zero-dependency Web Audio API chiptune & izakaya SFX engine
// Works offline and on iOS Safari PWA (auto-unlocks on first user gesture)

let audioCtx = null;
let sfxMuted = false;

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

export function isSfxMuted() {
  return sfxMuted;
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
}) {
  if (sfxMuted) return;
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

function playNoise({ duration = 0.06, gain = 0.12, delay = 0, filterFreq = 1800 }) {
  if (sfxMuted) return;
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

// Crisp wooden chopping board slice
export function playKnifeChop() {
  playNoise({ duration: 0.055, gain: 0.18, filterFreq: 2400 });
  playTone({ freq: 220, endFreq: 95, duration: 0.05, type: "triangle", gain: 0.1 });
}

// Ascending Japanese pentatonic chime that scales with combo!
export function playServeChime(combo = 1) {
  const pentatonic = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];
  const idx = Math.min(pentatonic.length - 2, Math.max(0, combo - 1));
  const root = pentatonic[idx];
  const fifth = pentatonic[Math.min(pentatonic.length - 1, idx + 1)];

  playKnifeChop();
  playTone({ freq: root, duration: 0.14, type: "triangle", gain: 0.16, delay: 0.03 });
  playTone({ freq: fifth, duration: 0.2, type: "sine", gain: 0.15, delay: 0.1 });
  // Coin clink sparkle
  playTone({ freq: 2093, endFreq: 2637, duration: 0.09, type: "sine", gain: 0.07, delay: 0.15 });
}

// Comedic descending spoil + bin clank
export function playSpoilSfx() {
  playTone({ freq: 310, endFreq: 165, duration: 0.16, type: "sawtooth", gain: 0.1 });
  playTone({ freq: 210, endFreq: 110, duration: 0.22, type: "sawtooth", gain: 0.09, delay: 0.12 });
  playNoise({ duration: 0.09, gain: 0.16, delay: 0.18, filterFreq: 750 });
}

// Warm wooden shop bell for VIP Critic arrival
export function playVipBell() {
  playTone({ freq: 1046.5, duration: 0.28, type: "sine", gain: 0.14 });
  playTone({ freq: 1567.98, duration: 0.35, type: "triangle", gain: 0.12, delay: 0.09 });
}

// Fever Time fanfare
export function playFeverFanfare() {
  const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
  notes.forEach((f, i) => {
    playTone({ freq: f, duration: 0.18, type: "square", gain: 0.08, delay: i * 0.065 });
  });
}

// Boost activation (Tea / Wasabi / Hint)
export function playBoostSfx() {
  playTone({ freq: 587.33, endFreq: 1174.66, duration: 0.16, type: "sine", gain: 0.14 });
  playTone({ freq: 880, endFreq: 1760, duration: 0.18, type: "triangle", gain: 0.1, delay: 0.07 });
}

// Shop upgrade purchase cash register
export function playPurchaseSfx() {
  playTone({ freq: 1318.5, duration: 0.08, type: "triangle", gain: 0.14 });
  playTone({ freq: 1760, duration: 0.18, type: "sine", gain: 0.15, delay: 0.08 });
}

// JRPG Level-Up jingle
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
