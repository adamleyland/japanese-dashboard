// Warm, tactile, cozy Dave-the-Diver / Stardew-inspired Web Audio sound design
// Pure filtered sine/triangle marimba, bamboo woodblocks & warm lo-fi Rhodes chords (zero harsh square/saw buzzes!)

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
  vol.gain.linearRampToValueAtTime(gain, startTime + 0.015);
  vol.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(filter);
  filter.connect(vol);
  vol.connect(ctx.destination);
  osc.start(startTime);
  osc.stop(startTime + duration + 0.03);
}

function playWoodTap({ duration = 0.045, gain = 0.1, delay = 0, filterFreq = 1600, isBgm = false }) {
  if (isBgm ? bgmMuted : sfxMuted) return;
  const ctx = getCtx();
  if (!ctx) return;

  const startTime = ctx.currentTime + delay;
  const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i += 1) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleCount * 0.25));
  }

  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.Q.setValueAtTime(2.5, startTime);
  filter.frequency.setValueAtTime(filterFreq, startTime);

  const vol = ctx.createGain();
  vol.gain.setValueAtTime(gain, startTime);
  vol.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  source.connect(filter);
  filter.connect(vol);
  vol.connect(ctx.destination);
  source.start(startTime);
}

// ===== COZY MIDNIGHT LO-FI ELECTRIC PIANO + BAMBOO GROOVE =====
const BGM_BASS = [146.83, 0, 0, 146.83, 196.0, 0, 0, 196.0, 130.81, 0, 0, 130.81, 110.0, 0, 130.81, 0];
const BGM_CHORDS = [
  [293.66, 349.23, 440.0, 523.25], // Dm7
  [246.94, 329.63, 392.0, 493.88], // G6
  [261.63, 329.63, 392.0, 493.88], // Cmaj7
  [220.0, 261.63, 329.63, 392.0],  // Am7
];
const BGM_PLUCKS = [0, 587.33, 0, 659.25, 0, 783.99, 659.25, 0, 0, 523.25, 0, 587.33, 0, 659.25, 0, 523.25];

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
        gain: 0.022,
        filterFreq: 1600,
        isBgm: true,
      });
    }

    // Soft brushed shaker
    if (step % 2 === 1) {
      playWoodTap({ duration: 0.02, gain: bgmFever ? 0.022 : 0.012, filterFreq: 3800, isBgm: true });
    }

    bgmStep += 1;
    bgmTimer = window.setTimeout(tick, bgmFever ? 210 : 300);
  };

  tick();
}

export function stopIzakayaBgm() {
  if (bgmTimer) {
    window.clearTimeout(bgmTimer);
    bgmTimer = null;
  }
}

// ===== TACTILE COZY GAME SFX =====
export function playKnifeChop() {
  playWoodTap({ duration: 0.04, gain: 0.14, filterFreq: 1900 });
  playWoodTap({ duration: 0.035, gain: 0.11, delay: 0.06, filterFreq: 2200 });
}

// Warm harp/marimba serve chime + glass coin sparkle
export function playServeChime(combo = 1) {
  const pentatonic = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66];
  const idx = Math.min(pentatonic.length - 2, Math.max(0, combo - 1));
  const root = pentatonic[idx];
  const fifth = pentatonic[idx + 1];

  playKnifeChop();
  playWarmTone({ freq: root, duration: 0.22, type: "sine", gain: 0.13, delay: 0.04, filterFreq: 2600 });
  playWarmTone({ freq: fifth, duration: 0.28, type: "triangle", gain: 0.11, delay: 0.11, filterFreq: 2400 });
  playWarmTone({ freq: fifth * 2, duration: 0.14, type: "sine", gain: 0.045, delay: 0.17, filterFreq: 3400 });
}

// Crisp comedic knife-chop + muffled thud on wrong answer
export function playSpoilSfx() {
  playWoodTap({ duration: 0.045, gain: 0.2, filterFreq: 2100 });
  playWoodTap({ duration: 0.055, gain: 0.17, delay: 0.065, filterFreq: 1150 });
  playWarmTone({ freq: 210, endFreq: 120, duration: 0.14, type: "triangle", gain: 0.1, delay: 0.05, filterFreq: 680 });
}

// Warm izakaya wooden door bell
export function playVipBell() {
  playWarmTone({ freq: 880, duration: 0.34, type: "sine", gain: 0.11, filterFreq: 2600 });
  playWarmTone({ freq: 1318.5, duration: 0.42, type: "sine", gain: 0.09, delay: 0.1, filterFreq: 2800 });
}

// Cozy uplifting Fever chord arpeggio
export function playFeverFanfare() {
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
    playWarmTone({ freq: f, duration: 0.28, type: "triangle", gain: 0.09, delay: i * 0.06, filterFreq: 2400 });
  });
}

export function playBoostSfx() {
  playWarmTone({ freq: 587.33, endFreq: 880, duration: 0.18, type: "sine", gain: 0.11 });
  playWarmTone({ freq: 880, endFreq: 1174.66, duration: 0.2, type: "sine", gain: 0.09, delay: 0.07 });
}

export function playPurchaseSfx() {
  playWarmTone({ freq: 1046.5, duration: 0.12, type: "sine", gain: 0.11 });
  playWarmTone({ freq: 1567.98, duration: 0.24, type: "sine", gain: 0.11, delay: 0.08 });
}

export function playLevelUpSfx() {
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
    playWarmTone({
      freq: f,
      duration: i === 3 ? 0.48 : 0.18,
      type: "sine",
      gain: 0.13,
      delay: i * 0.095,
      filterFreq: 2800,
    });
  });
}
