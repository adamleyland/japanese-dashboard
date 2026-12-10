"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

// 60fps Cohesive Pixel-Art Sushi Bar Simulation (256x160 native 1:1 match to interior-day/night-bg.png)
// True 5-layer depth:
//   1. Back wall + shoji window + Lv.5 Neon Sign + Lv.10 Koi Aquarium + lantern glow
//   2. Transparent 16-frame Chef standing BEHIND the hinoki counter (action-synced: chop / roll / serve / toss)
//   3. Real hinoki counter lip + live moving conveyor belt + grounded counter props & bouncing trash bin
//   4. Sliding right-hand entrance door + 4 wooden bar stools + chibi guests walking in, facing counter & reacting
//   5. Flying served sushi plates, parabolic spoiled-sushi bin tosses, knife slashes, coin arcs & pixel hearts

const LOGICAL_W = 256;
const LOGICAL_H = 160;
const CHIBI_FRAME = 48;
const CHEF_FRAME = 64;

// Exact x-centers of the 4 painted wooden bar stools in interior-day-bg.png & interior-night-bg.png
// Stool seat cushions sit at y=124..130; floor walkway at y=152; dining counter top at y=108..116
const SEATS = [
  { id: 0, x: 24, y: 152, seatY: 128, beltX: 24 },
  { id: 1, x: 80, y: 152, seatY: 128, beltX: 80 },
  { id: 2, x: 132, y: 152, seatY: 128, beltX: 132 },
  { id: 3, x: 188, y: 152, seatY: 128, beltX: 188 },
];

// Exact pixel bounds of the back-wall shoji window panes in interior-day/night-bg.png
const WINDOW_LEFT = { x: 104, y: 29, w: 35, h: 42 };
const WINDOW_OPEN = { x: 141, y: 29, w: 38, h: 42 };

// Right-hand wooden shoji entrance door bounds in interior-day/night-bg.png
const DOOR_RECT = { x: 223, y: 28, w: 33, h: 100 };
const DOOR_ENTRY = { x: 238, y: 152 };
const TRASH_POS = { x: 15, y: 78 };
const CHEF_HOME = { x: 132, y: 80 };
const CHAR_IDS = ["salaryman", "shiba", "gamer", "granny", "sumo", "vip"];

const INTERIOR_LANTERNS = [
  { x: 3, y: 20, r: 22, color: "249, 115, 22" },
  { x: 70, y: 20, r: 24, color: "251, 191, 36" },
  { x: 128, y: 20, r: 24, color: "239, 68, 68" },
  { x: 190, y: 20, r: 24, color: "251, 191, 36" },
];

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function getChefFormTier(lv = 1) {
  if (lv >= 50) return 8;
  if (lv >= 40) return 7;
  if (lv >= 30) return 6;
  if (lv >= 22) return 5;
  if (lv >= 16) return 4;
  if (lv >= 10) return 3;
  if (lv >= 5) return 2;
  return 1;
}

// Pixel-exact palette recipes for all 8 Chef Evolution Forms (zero extra image assets, 100% crisp pixel art!)
const CHEF_PALETTES = {
  1: { headHi: [236, 232, 224], headMid: [204, 198, 188], headLo: [152, 146, 138], apron: [92, 96, 112], coat: null, tailColor: null },
  2: { headHi: [59, 130, 246], headMid: [37, 99, 235], headLo: [29, 78, 216], apron: [37, 99, 235], coat: null, tailColor: "#60a5fa" },
  3: { headHi: [220, 38, 38], headMid: [185, 28, 28], headLo: [127, 29, 29], apron: [53, 52, 79], coat: null, tailColor: "#ef4444" },
  4: { headHi: [225, 29, 72], headMid: [159, 18, 57], headLo: [76, 5, 25], apron: [127, 29, 29], coat: [241, 245, 249], tailColor: "#fb7185" },
  5: { headHi: [245, 158, 11], headMid: [217, 119, 6], headLo: [146, 64, 14], apron: [67, 56, 202], coat: [255, 251, 235], tailColor: "#fbbf24" },
  6: { headHi: [16, 185, 129], headMid: [5, 150, 105], headLo: [6, 95, 70], apron: [6, 95, 70], coat: [254, 243, 199], tailColor: "#34d399" },
  7: { headHi: [250, 204, 21], headMid: [234, 179, 8], headLo: [161, 98, 7], apron: [153, 27, 27], coat: [36, 30, 52], tailColor: "#fde047" },
  8: { headHi: [254, 240, 138], headMid: [244, 63, 94], headLo: [190, 18, 60], apron: [49, 46, 129], coat: [255, 247, 237], tailColor: "#fef08a" },
};

function buildRecoloredChefSheet(sourceImg, tier) {
  if (!sourceImg || typeof document === "undefined") return sourceImg;
  const pal = CHEF_PALETTES[tier] || CHEF_PALETTES[1];
  const off = document.createElement("canvas");
  off.width = sourceImg.width;
  off.height = sourceImg.height;
  const octx = off.getContext("2d");
  if (!octx) return sourceImg;
  octx.drawImage(sourceImg, 0, 0);
  try {
    const imgData = octx.getImageData(0, 0, off.width, off.height);
    const d = imgData.data;
    const w = off.width;
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3];
      if (a < 60) continue;
      const pxIdx = i / 4;
      const localY = Math.floor(pxIdx / w) % CHEF_FRAME;
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];

      // 1. Headband pixels (crimson shades in top 18px of each 64x64 frame)
      if (localY <= 17 && r > g + 22 && r > b + 14) {
        const target = r >= 135 ? pal.headHi : r >= 100 ? pal.headMid : pal.headLo;
        d[i] = target[0];
        d[i + 1] = target[1];
        d[i + 2] = target[2];
        continue;
      }

      // 2. Apron / Happi body pixels (cool dark indigo/slate in torso band y=32..47)
      if (localY >= 32 && localY <= 47 && b >= r + 8 && r < 115 && g < 115 && b > 55) {
        const lum = (r + g + b) / (53 + 52 + 79);
        d[i] = Math.min(255, Math.round(pal.apron[0] * lum));
        d[i + 1] = Math.min(255, Math.round(pal.apron[1] * lum));
        d[i + 2] = Math.min(255, Math.round(pal.apron[2] * lum));
        continue;
      }

      // 3. Chef jacket upper collar/shoulders (bright white pixels in y=27..44 for upper tiers)
      if (pal.coat && localY >= 27 && localY <= 44 && r > 205 && g > 205 && b > 205) {
        const scale = r / 252;
        d[i] = Math.min(255, Math.round(pal.coat[0] * scale));
        d[i + 1] = Math.min(255, Math.round(pal.coat[1] * scale));
        d[i + 2] = Math.min(255, Math.round(pal.coat[2] * scale));
      }
    }
    octx.putImageData(imgData, 0, 0);
    return off;
  } catch {
    return sourceImg;
  }
}

export default function KaitenCanvas({
  activeCharId = "shiba",
  orderProgress = 100,
  feverActive = false,
  lastOrderActive = false,
  omakaseActive = false,
  timeMode = "day",
  season = "summer",
  isPlaying = false,
  chefLevel = 1,
  upgrades = {},
  typingPulse = 0,
  activeOrder = null,
  eventSignal = null,
}) {
  const canvasRef = useRef(null);
  const propsRef = useRef({
    activeCharId,
    orderProgress,
    feverActive,
    lastOrderActive,
    omakaseActive,
    timeMode,
    season,
    isPlaying,
    chefLevel,
    upgrades,
    typingPulse,
    activeOrder,
  });
  const lastSignalIdRef = useRef(null);
  const lastTypingPulseRef = useRef(0);
  const simRef = useRef(null);
  const [domPopups, setDomPopups] = useState([]);
  const popupTimersRef = useRef([]);

  useEffect(
    () => () => {
      popupTimersRef.current.forEach((id) => window.clearTimeout(id));
      popupTimersRef.current = [];
    },
    [],
  );

  const spawnDomPopup = (seat, text, color, { isBig = false, durationMs = 1250 } = {}) => {
    if (!text) return;
    const id = `pop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const leftPct = Math.max(18, Math.min(82, ((seat?.x ?? 128) / LOGICAL_W) * 100));
    const topPct = Math.max(22, (((seat?.seatY ?? 128) - 38) / LOGICAL_H) * 100);
    setDomPopups((prev) => [...prev.slice(-4), { id, leftPct, topPct, text, color, isBig, durationMs }]);
    const t = window.setTimeout(() => {
      setDomPopups((prev) => prev.filter((p) => p.id !== id));
    }, durationMs);
    popupTimersRef.current.push(t);
  };

  useEffect(() => {
    propsRef.current = {
      activeCharId,
      orderProgress,
      feverActive,
      lastOrderActive,
      omakaseActive,
      timeMode,
      season,
      isPlaying,
      chefLevel,
      upgrades,
      typingPulse,
      activeOrder,
    };
    const sim = simRef.current;
    if (sim && typingPulse !== lastTypingPulseRef.current) {
      lastTypingPulseRef.current = typingPulse;
      // Boost chef's chopping speed briefly every time player enters kana!
      sim.chef.chopBoost = 0.45;
    }
  }, [
    activeCharId,
    orderProgress,
    feverActive,
    lastOrderActive,
    omakaseActive,
    timeMode,
    season,
    isPlaying,
    chefLevel,
    upgrades,
    typingPulse,
    activeOrder,
  ]);

  useEffect(() => {
    if (!eventSignal || eventSignal.id === lastSignalIdRef.current) return;
    lastSignalIdRef.current = eventSignal.id;
    const sim = simRef.current;
    if (!sim) return;

    const targetSeat = sim.activeSeatIndex ?? 1;
    const seat = SEATS[targetSeat] || SEATS[1];

    if (eventSignal.type === "serve") {
      sim.chef.state = "serving";
      sim.chef.stateTimer = 0.72;
      sim.chef.targetX = Math.max(54, Math.min(176, seat.x));
      if (eventSignal.isVip || propsRef.current.feverActive) {
        sim.shakeTimer = 0.24;
        sim.hitStopTimer = 0.045; // crisp 45ms indie-game hit-stop!
      }

      // Twin crisp knife-slash flashes on Chef's cutting board
      sim.slashes.push({ x: sim.chef.x, y: 74, life: 0.34, angle: -0.35 });
      sim.slashes.push({ x: sim.chef.x + 5, y: 78, life: 0.26, angle: 0.25 });

      // Launch freshly made sushi plate from Chef's board onto the belt right to the guest!
      sim.deliveryPlates.push({
        startX: sim.chef.x,
        startY: 79,
        targetX: seat.beltX,
        targetY: 94,
        progress: 0,
        sushiIndex: eventSignal.sushiIndex || 0,
        isVip: Boolean(eventSignal.isVip),
        seatIndex: targetSeat,
        spoiled: false,
      });

      if (eventSignal.text) {
        spawnDomPopup(
          seat,
          eventSignal.text,
          eventSignal.isVip || propsRef.current.feverActive ? "#fde047" : "#4ade80",
          { isBig: Boolean(eventSignal.isVip || propsRef.current.feverActive), durationMs: 1250 },
        );
      }
    } else if (eventSignal.type === "omakase_step") {
      // Mid-platter golden slash + rising plate!
      sim.chef.state = "serving";
      sim.chef.stateTimer = 0.52;
      sim.chef.targetX = Math.max(54, Math.min(176, seat.x));
      sim.shakeTimer = 0.16;
      sim.slashes.push({ x: sim.chef.x, y: 74, life: 0.36, angle: -0.4 });
      sim.slashes.push({ x: sim.chef.x + 6, y: 77, life: 0.3, angle: 0.3 });
      sim.deliveryPlates.push({
        startX: sim.chef.x,
        startY: 79,
        targetX: seat.beltX,
        targetY: 94,
        progress: 0,
        sushiIndex: eventSignal.sushiIndex || 0,
        isVip: true,
        seatIndex: targetSeat,
        spoiled: false,
      });
      if (eventSignal.text) {
        spawnDomPopup(seat, eventSignal.text, "#fde047", { isBig: true, durationMs: 1200 });
      }
    } else if (eventSignal.type === "omakase_clear") {
      // MASSIVE OMAKASE PLATTER FINALE: triple golden sushi + 12-coin fountain + Michelin burst!
      sim.chef.state = "serving";
      sim.chef.stateTimer = 1.05;
      sim.chef.targetX = Math.max(54, Math.min(176, seat.x));
      sim.shakeTimer = 0.36;
      sim.hitStopTimer = 0.065;
      sim.slashes.push({ x: sim.chef.x - 4, y: 72, life: 0.42, angle: -0.45 });
      sim.slashes.push({ x: sim.chef.x + 4, y: 76, life: 0.42, angle: 0.35 });
      sim.slashes.push({ x: sim.chef.x, y: 80, life: 0.42, angle: 0.0 });
      for (let k = -1; k <= 1; k += 1) {
        sim.deliveryPlates.push({
          startX: sim.chef.x + k * 8,
          startY: 78,
          targetX: seat.beltX + k * 10,
          targetY: 94,
          progress: -Math.abs(k) * 0.14,
          sushiIndex: (eventSignal.sushiIndex || 0) + Math.abs(k),
          isVip: true,
          seatIndex: targetSeat,
          spoiled: false,
        });
      }
      for (let c = 0; c < 12; c += 1) {
        sim.coins.push({
          startX: seat.x + (Math.random() - 0.5) * 26,
          startY: seat.seatY - 18,
          targetX: 224 + (Math.random() - 0.5) * 14,
          targetY: 8,
          progress: -c * 0.055,
        });
      }
      if (eventSignal.text) {
        spawnDomPopup(seat, eventSignal.text, "#fef08a", { isBig: true, durationMs: 1650 });
      }
    } else if (eventSignal.type === "spoil") {
      sim.chef.state = "shock";
      sim.chef.stateTimer = 0.9;
      sim.shakeTimer = 0.26;

      // Chef literally hurls the spoiled green sushi in a high parabolic arc into the left Trash Bin!
      sim.deliveryPlates.push({
        startX: sim.chef.x,
        startY: 76,
        targetX: TRASH_POS.x + 2,
        targetY: TRASH_POS.y - 2,
        progress: 0,
        sushiIndex: 0,
        isVip: false,
        seatIndex: targetSeat,
        spoiled: true,
      });

      const guest = sim.guests.find((g) => g.seatIndex === targetSeat && g.state !== "leaving");
      if (guest) {
        guest.mood = "angry";
        guest.moodTimer = 1.45;
        guest.spoilsHere = (guest.spoilsHere || 0) + 1;
      }

      spawnDomPopup(seat, "MISS!", "#fb7185", { isBig: false, durationMs: 950 });
    }
  }, [eventSignal]);

  useEffect(() => {
    const sim = simRef.current;
    if (!sim || !activeCharId) return;

    const existing = sim.guests.find((g) => g.charId === activeCharId && g.state !== "leaving");
    if (existing) {
      sim.activeSeatIndex = existing.seatIndex;
      sim.chef.targetX = Math.max(54, Math.min(176, SEATS[existing.seatIndex].x));
      return;
    }

    const nextSeat = (sim.activeSeatIndex + 1) % SEATS.length;
    sim.guests = sim.guests.map((g) =>
      g.seatIndex === nextSeat && g.state !== "leaving" ? { ...g, state: "leaving" } : g,
    );

    sim.activeSeatIndex = nextSeat;
    sim.chef.targetX = Math.max(54, Math.min(176, SEATS[nextSeat].x));
    sim.guests.push({
      id: `g_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      charId: activeCharId,
      seatIndex: nextSeat,
      x: DOOR_ENTRY.x,
      y: DOOR_ENTRY.y,
      dirRow: 3, // walking LEFT from right-hand entrance door
      walkTimer: 0,
      state: "entering",
      mood: "idle",
      moodTimer: 0,
      eatTimer: 0,
      platesEaten: 0,
      spoilsHere: 0,
    });
  }, [activeCharId]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;

    let cancelled = false;
    let rafId = 0;

    const sim = {
      time: 0,
      shakeTimer: 0,
      hitStopTimer: 0,
      doorOpenAmt: 0,
      binBounce: 0,
      activeSeatIndex: 1,
      beltOffset: 0,
      steamTimer: 0,
      sparkleTimer: 0,
      chef: {
        x: CHEF_HOME.x,
        y: CHEF_HOME.y,
        targetX: CHEF_HOME.x,
        state: "chopping",
        stateTimer: 0,
        chopPhase: 0,
        chopBoost: 0,
      },
      guests: [
        { id: "g0", charId: "salaryman", seatIndex: 0, x: SEATS[0].x, y: SEATS[0].seatY, dirRow: 0, walkTimer: 0, state: "seated", mood: "idle", moodTimer: 0, eatTimer: 0, platesEaten: 1, spoilsHere: 0 },
        { id: "g1", charId: propsRef.current.activeCharId || "shiba", seatIndex: 1, x: SEATS[1].x, y: SEATS[1].seatY, dirRow: 0, walkTimer: 0, state: "seated", mood: "idle", moodTimer: 0, eatTimer: 0, platesEaten: 0, spoilsHere: 0 },
        { id: "g2", charId: "gamer", seatIndex: 2, x: SEATS[2].x, y: SEATS[2].seatY, dirRow: 0, walkTimer: 0, state: "seated", mood: "idle", moodTimer: 0, eatTimer: 0, platesEaten: 2, spoilsHere: 0 },
      ],
      ambientPlates: [
        { x: 18, sushiIndex: 0 },
        { x: 64, sushiIndex: 2 },
        { x: 112, sushiIndex: 4 },
        { x: 158, sushiIndex: 1 },
      ],
      deliveryPlates: [],
      particles: [],
      coins: [],
      hearts: [],
      steam: [],
      slashes: [],
      popups: [],
    };
    simRef.current = sim;

    const imgs = {
      bgNight: null,
      bgDay: null,
      chefCook: null,
      chefFail: null,
      chefCookVariants: new Map(),
      chefFailVariants: new Map(),
      chars: {},
      seatedChars: {},
      sushi: [],
      sushiVip: null,
      sushiSpoiled: null,
      bin: null,
      shopCat: null,
      shopKettle: null,
      shopKnife: null,
      koiTank: null,
      neonSign: null,
    };

    Promise.all([
      loadImage("/sprites/kaiten/interior-night-bg.png").then((i) => { imgs.bgNight = i; }),
      loadImage("/sprites/kaiten/interior-day-bg.png").then((i) => { imgs.bgDay = i; }),
      loadImage("/sprites/kaiten/chibi/chef-cook-alpha.png").then((i) => { imgs.chefCook = i; }),
      loadImage("/sprites/kaiten/chibi/chef-fail-alpha.png").then((i) => { imgs.chefFail = i; }),
      ...CHAR_IDS.map((id) =>
        loadImage(`/sprites/kaiten/chibi/${id}-sheet.png`).then((i) => { imgs.chars[id] = i; }),
      ),
      ...CHAR_IDS.map((id) =>
        loadImage(`/sprites/kaiten/chibi/seated-${id}.png`).then((i) => { imgs.seatedChars[id] = i; }),
      ),
      ...[0, 1, 2, 3, 4, 5].map((idx) =>
        loadImage(`/sprites/kaiten/sushi-${idx}.png`).then((i) => { imgs.sushi[idx] = i; }),
      ),
      loadImage("/sprites/kaiten/sushi-vip.png").then((i) => { imgs.sushiVip = i; }),
      loadImage("/sprites/kaiten/sushi-spoiled.png").then((i) => { imgs.sushiSpoiled = i; }),
      loadImage("/sprites/kaiten/trash-bin.png").then((i) => { imgs.bin = i; }),
      loadImage("/sprites/kaiten/shop-cat.png").then((i) => { imgs.shopCat = i; }),
      loadImage("/sprites/kaiten/shop-kettle.png").then((i) => { imgs.shopKettle = i; }),
      loadImage("/sprites/kaiten/shop-knife.png").then((i) => { imgs.shopKnife = i; }),
      loadImage("/sprites/kaiten/upgrade-koi-tank.png").then((i) => { imgs.koiTank = i; }),
      loadImage("/sprites/kaiten/upgrade-neon-sign.png").then((i) => { imgs.neonSign = i; }),
    ]).catch(() => {});

    let lastTs = performance.now();

    function spawnParticles(x, y, color, count = 8) {
      for (let i = 0; i < count; i += 1) {
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
        const speed = 18 + Math.random() * 34;
        sim.particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 18,
          color,
          size: Math.random() > 0.5 ? 2 : 1.5,
          life: 0.6 + Math.random() * 0.35,
        });
      }
    }

    function drawPixelHeart(x, y, alpha) {
      const rx = Math.round(x);
      const ry = Math.round(y);
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.fillStyle = "#fb7185";
      ctx.fillRect(rx - 3, ry - 2, 2, 2);
      ctx.fillRect(rx + 1, ry - 2, 2, 2);
      ctx.fillRect(rx - 3, ry, 6, 2);
      ctx.fillRect(rx - 2, ry + 2, 4, 1);
      ctx.fillRect(rx - 1, ry + 3, 2, 1);
      ctx.fillStyle = "#fecdd3";
      ctx.fillRect(rx - 2, ry - 1, 1, 1);
      ctx.restore();
    }

    function drawChibiFrame(sheet, col, row, x, y, drawSize = 44, seated = false) {
      if (!sheet) return;
      const sx = col * CHIBI_FRAME;
      const sy = row * CHIBI_FRAME;

      if (seated) {
        // TRUE SEATED INTEGRATION ON BAR STOOL (seat oval at y=124..131, legs & footrest rung at y=132..145):
        // 1. Contact shadow pressed directly onto the wooden stool top (leaving left/right wooden rim visible!)
        const rx = Math.round(x);
        const ry = Math.round(y);
        ctx.fillStyle = "rgba(18, 9, 4, 0.45)";
        ctx.beginPath();
        ctx.ellipse(rx, ry, 7.5, 2.5, 0, 0, Math.PI * 2);
        ctx.fill();

        // 2. Bent tucked legs & boots resting cleanly on the stool's side footrests (leaving the center wooden stool post 100% visible!)
        ctx.fillStyle = "#1e293b";
        ctx.fillRect(rx - 7, ry + 2, 3, 7);
        ctx.fillRect(rx + 4, ry + 2, 3, 7);
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(rx - 8, ry + 8, 4, 3);
        ctx.fillRect(rx + 4, ry + 8, 4, 3);

        // 3. Upper torso & head clipped cleanly to a rounded seated hip curve flush with the stool cushion (y=128)
        const seatSize = 44;
        const dx = Math.round(x - seatSize / 2);
        const scale = seatSize / CHIBI_FRAME;
        const torsoSrcH = 33;
        const torsoDstH = Math.round(torsoSrcH * scale);
        const torsoDstY = Math.round(ry - torsoDstH + 1);
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(dx, torsoDstY - 2, seatSize, torsoDstH + 2, [0, 0, 9, 9]);
        ctx.clip();
        ctx.drawImage(sheet, sx, sy, CHIBI_FRAME, torsoSrcH, dx, torsoDstY, seatSize, torsoDstH);
        ctx.restore();
        return;
      }

      // Standing / walking on the wooden floor (feet anchored cleanly at y)
      const dx = Math.round(x - drawSize / 2);
      const dy = Math.round(y - drawSize + 6);
      ctx.drawImage(sheet, sx, sy, CHIBI_FRAME, CHIBI_FRAME, dx, dy, drawSize, drawSize);
    }

    function step(now) {
      if (cancelled) return;
      const rawDt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      // Crisp hit-stop freeze frame on VIP/Fever hits!
      if (sim.hitStopTimer > 0) {
        sim.hitStopTimer = Math.max(0, sim.hitStopTimer - rawDt);
        rafId = window.requestAnimationFrame(step);
        return;
      }

      const dt = rawDt;
      sim.time += dt;
      if (sim.shakeTimer > 0) sim.shakeTimer = Math.max(0, sim.shakeTimer - dt);
      if (sim.binBounce > 0) sim.binBounce = Math.max(0, sim.binBounce - dt * 3.5);

      const {
        feverActive: isFever,
        lastOrderActive: isLastOrder,
        omakaseActive: isOmakase,
        orderProgress: progress,
        timeMode: mode,
        season: activeSeason,
        isPlaying: playing,
        chefLevel: lv,
        upgrades: upg,
      } = propsRef.current;
      const isNight = mode === "night";
      const season = activeSeason || "summer";
      const hasCat = Number(upg?.cat || 0) > 0;
      const hasKettle = Number(upg?.kettle || 0) > 0;
      const hasKnife = Number(upg?.knife || 0) > 0;
      const hasGoldBelt = Number(upg?.belt || 0) > 0;

      const beltSpeed = isLastOrder ? 48 : isFever ? 38 : 20;
      sim.beltOffset = (sim.beltOffset + beltSpeed * dt) % 16;

      // Glide ambient conveyor sushi plates continuously along the track
      for (const ap of sim.ambientPlates) {
        ap.x += beltSpeed * dt;
        if (ap.x > 196) {
          ap.x = -8;
          ap.sushiIndex = (ap.sushiIndex + 1) % 6;
        }
      }

      // Slide the right-hand entrance door open whenever a guest is near it!
      const guestNearDoor = sim.guests.some((g) => (g.state === "entering" || g.state === "leaving") && g.x > 200);
      if (guestNearDoor) {
        sim.doorOpenAmt = Math.min(1, sim.doorOpenAmt + dt * 4.5);
      } else {
        sim.doorOpenAmt = Math.max(0, sim.doorOpenAmt - dt * 3.0);
      }

      // Ambient steam puffs from Matcha Kettle
      if (hasKettle) {
        sim.steamTimer -= dt;
        if (sim.steamTimer <= 0) {
          sim.steamTimer = 0.5;
          sim.steam.push({
            x: 185 + (Math.random() - 0.5) * 3,
            y: 72,
            vy: -12 - Math.random() * 6,
            life: 1.0,
          });
        }
      }

      // Ambient golden sparkles during Fever or Tier 4 Golden Omakase (Lv.35+)
      if (isFever || lv >= 35) {
        sim.sparkleTimer -= dt;
        if (sim.sparkleTimer <= 0) {
          sim.sparkleTimer = isFever ? 0.14 : 0.42;
          sim.particles.push({
            x: 40 + Math.random() * 170,
            y: 86,
            vx: (Math.random() - 0.5) * 12,
            vy: -22 - Math.random() * 14,
            color: "#fde047",
            size: 2,
            life: 0.85,
          });
        }
      }

      // Chef animation & lateral glide behind the counter
      const chef = sim.chef;
      if (chef.chopBoost > 0) chef.chopBoost = Math.max(0, chef.chopBoost - dt);
      const chopRate = (isFever ? 13 : isLastOrder ? 12 : 6.5) + (chef.chopBoost > 0 ? 7.5 : 0);
      chef.chopPhase += dt * chopRate;
      if (chef.stateTimer > 0) {
        chef.stateTimer -= dt;
        if (chef.stateTimer <= 0) chef.state = "chopping";
      }

      const dxChef = chef.targetX - chef.x;
      if (Math.abs(dxChef) > 2) {
        chef.x += Math.sign(dxChef) * Math.min(Math.abs(dxChef), 88 * dt);
      }

      // Delivery & spoiled-toss plates
      for (let i = sim.deliveryPlates.length - 1; i >= 0; i -= 1) {
        const dp = sim.deliveryPlates[i];
        dp.progress += dt * (dp.spoiled ? 1.85 : 2.35);
        if (dp.progress >= 1) {
          if (!dp.spoiled) {
            const guest = sim.guests.find((g) => g.seatIndex === dp.seatIndex && g.state !== "leaving");
            if (guest) {
              const targetSeatObj = SEATS[guest.seatIndex] || SEATS[1];
              // Never freeze a walking guest mid-aisle — seat them cleanly on their assigned stool first!
              guest.x = targetSeatObj.x;
              guest.y = targetSeatObj.seatY;
              guest.dirRow = 0;
              guest.state = "eating";
              guest.eatTimer = 1.5;
              guest.mood = "happy";
              guest.platesEaten = Math.min(7, (guest.platesEaten || 0) + 1);
              spawnParticles(guest.x, guest.seatY - 18, "#fde047", 9);
              spawnParticles(guest.x, guest.seatY - 20, "#fb7185", 5);
              sim.hearts.push({ x: guest.x - 6, y: guest.seatY - 26, vy: -15, life: 1.1 });
              sim.hearts.push({ x: guest.x + 6, y: guest.seatY - 23, vy: -19, life: 1.0 });

              // Launch gold coins arcing up toward the HUD ¥ counter!
              const coinCount = dp.isVip ? 6 : 3;
              for (let c = 0; c < coinCount; c += 1) {
                sim.coins.push({
                  startX: guest.x + (Math.random() - 0.5) * 10,
                  startY: guest.seatY - 16,
                  targetX: 224 + (Math.random() - 0.5) * 12,
                  targetY: 8,
                  progress: -c * 0.08,
                });
              }
            }
          } else {
            // Splashed into the trash bin!
            sim.binBounce = 1.0;
            spawnParticles(TRASH_POS.x + 2, TRASH_POS.y - 4, "#84cc16", 10);
            spawnParticles(TRASH_POS.x + 2, TRASH_POS.y - 6, "#a3e635", 5);
          }
          sim.deliveryPlates.splice(i, 1);
        }
      }

      // Update guests walking in from right-hand shoji door, sitting facing bar, reacting, and leaving
      for (let i = sim.guests.length - 1; i >= 0; i -= 1) {
        const g = sim.guests[i];
        const seat = SEATS[g.seatIndex] || SEATS[1];

        if (g.state === "entering") {
          g.walkTimer += dt * 7.5;
          const dx = seat.x - g.x;
          const dy = seat.seatY - g.y;
          if (Math.abs(dx) > 2.5) {
            g.x += Math.sign(dx) * Math.min(Math.abs(dx), 84 * dt);
            g.dirRow = dx > 0 ? 1 : 3;
          } else if (Math.abs(dy) > 2.5) {
            g.y += Math.sign(dy) * Math.min(Math.abs(dy), 72 * dt);
            g.dirRow = dy > 0 ? 2 : 0;
          } else {
            g.x = seat.x;
            g.y = seat.seatY;
            g.dirRow = 0; // Face UP toward the sushi belt & chef!
            g.state = "seated";
          }
        } else if (g.state === "eating") {
          g.x = seat.x;
          g.y = seat.seatY;
          g.eatTimer -= dt;
          g.dirRow = 0;
          if (g.eatTimer <= 0) {
            g.state = "seated";
            g.mood = "idle";
          }
        } else if (g.state === "leaving") {
          g.walkTimer += dt * 7.5;
          const dx = DOOR_ENTRY.x - g.x;
          const dy = DOOR_ENTRY.y - g.y;
          if (Math.abs(dy) > 2.5) {
            g.y += Math.sign(dy) * Math.min(Math.abs(dy), 74 * dt);
            g.dirRow = dy > 0 ? 2 : 0;
          } else if (Math.abs(dx) > 2.5) {
            g.x += Math.sign(dx) * Math.min(Math.abs(dx), 88 * dt);
            g.dirRow = dx > 0 ? 1 : 3;
          } else {
            sim.guests.splice(i, 1);
            continue;
          }
        } else {
          g.x = seat.x;
          g.y = seat.seatY;
          g.dirRow = 0; // Seated facing the conveyor belt
        }

        if (g.moodTimer > 0) {
          g.moodTimer -= dt;
          if (g.moodTimer <= 0 && g.state === "seated") g.mood = "idle";
        }
      }

      // Update FX arrays
      for (let i = sim.particles.length - 1; i >= 0; i -= 1) {
        const p = sim.particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 46 * dt;
        p.life -= dt;
        if (p.life <= 0) sim.particles.splice(i, 1);
      }
      for (let i = sim.coins.length - 1; i >= 0; i -= 1) {
        sim.coins[i].progress += dt * 2.2;
        if (sim.coins[i].progress >= 1) sim.coins.splice(i, 1);
      }
      for (let i = sim.hearts.length - 1; i >= 0; i -= 1) {
        const h = sim.hearts[i];
        h.y += h.vy * dt;
        h.x += Math.sin(sim.time * 6 + i) * 6 * dt;
        h.life -= dt;
        if (h.life <= 0) sim.hearts.splice(i, 1);
      }
      for (let i = sim.steam.length - 1; i >= 0; i -= 1) {
        const s = sim.steam[i];
        s.y += s.vy * dt;
        s.x += Math.sin(sim.time * 4 + i) * 4 * dt;
        s.life -= dt;
        if (s.life <= 0) sim.steam.splice(i, 1);
      }
      for (let i = sim.slashes.length - 1; i >= 0; i -= 1) {
        sim.slashes[i].life -= dt;
        if (sim.slashes[i].life <= 0) sim.slashes.splice(i, 1);
      }
      for (let i = sim.popups.length - 1; i >= 0; i -= 1) {
        sim.popups[i].y -= 18 * dt;
        sim.popups[i].life -= dt;
        if (sim.popups[i].life <= 0) sim.popups.splice(i, 1);
      }

      // ================== 5-LAYER COHESIVE RENDER ==================
      ctx.imageSmoothingEnabled = false;
      ctx.save();
      if (sim.shakeTimer > 0) {
        const mag = sim.shakeTimer * 8;
        ctx.translate(Math.round((Math.random() - 0.5) * mag), Math.round((Math.random() - 0.5) * mag));
      }

      const bg = isNight ? imgs.bgNight || imgs.bgDay : imgs.bgDay || imgs.bgNight;

      // LAYER 1: Back Wall + Shoji Window (y: 0..84)
      if (bg) {
        ctx.drawImage(bg, 0, 0, bg.width, bg.height, 0, 0, LOGICAL_W, LOGICAL_H);
      } else {
        ctx.fillStyle = isNight ? "#1a1210" : "#3a2518";
        ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
      }

      // LIVE SEASON & WEATHER MATCHING THE OUTSIDE STOREFRONT THROUGH THE SHOJI WINDOW!
      {
        const wx = WINDOW_OPEN.x;
        const wy = WINDOW_OPEN.y;
        const ww = WINDOW_OPEN.w;
        const wh = WINDOW_OPEN.h;
        ctx.save();
        ctx.beginPath();
        ctx.rect(wx, wy, ww, wh);
        ctx.clip();

        // Seasonal Day/Night Sky Gradient
        const sky = ctx.createLinearGradient(wx, wy, wx, wy + wh);
        if (isNight) {
          if (season === "winter") {
            sky.addColorStop(0, "#0f172a");
            sky.addColorStop(1, "#334155");
          } else if (season === "spring") {
            sky.addColorStop(0, "#1e1b4b");
            sky.addColorStop(1, "#4c1d95");
          } else if (season === "autumn") {
            sky.addColorStop(0, "#1c1917");
            sky.addColorStop(1, "#7c2d12");
          } else {
            sky.addColorStop(0, "#0b1120");
            sky.addColorStop(1, "#1e3a5f");
          }
        } else if (season === "winter") {
          sky.addColorStop(0, "#94a3b8");
          sky.addColorStop(1, "#e2e8f0");
        } else if (season === "spring") {
          sky.addColorStop(0, "#7dd3fc");
          sky.addColorStop(1, "#fce7f3");
        } else if (season === "autumn") {
          sky.addColorStop(0, "#ea580c");
          sky.addColorStop(1, "#fde68a");
        } else {
          sky.addColorStop(0, "#38bdf8");
          sky.addColorStop(1, "#bae6fd");
        }
        ctx.fillStyle = sky;
        ctx.fillRect(wx, wy, ww, wh);

        // Moon / Twinkling Stars (Night) or Drifting Soft Clouds (Day)
        if (isNight) {
          ctx.fillStyle = "#fef9c3";
          ctx.fillRect(wx + 27, wy + 5, 5, 5);
          ctx.fillStyle = season === "winter" ? "#0f172a" : "#1e1b4b";
          ctx.fillRect(wx + 29, wy + 5, 3, 3);
          for (const [sx, sy, ph] of [[wx + 6, wy + 6, 0], [wx + 15, wy + 10, 1.8], [wx + 22, wy + 4, 3.1]]) {
            const a = 0.4 + Math.sin(sim.time * 2.5 + ph) * 0.4;
            ctx.fillStyle = `rgba(254, 249, 195, ${a})`;
            ctx.fillRect(sx, sy, 1, 1);
          }
        } else {
          const cloudShift = Math.floor((sim.time * 2.2) % (ww + 16)) - 12;
          ctx.fillStyle = season === "winter" ? "rgba(241,245,249,0.75)" : "rgba(255,255,255,0.82)";
          ctx.fillRect(wx + cloudShift, wy + 6, 12, 3);
          ctx.fillRect(wx + cloudShift + 2, wy + 4, 7, 2);
        }

        // Distant Tokyo Skyline Silhouettes matching season + snow-capped winter roofs!
        const bldColor = isNight
          ? "#1e293b"
          : season === "winter"
            ? "#64748b"
            : season === "autumn"
              ? "#9a3412"
              : "#94a3b8";
        const bldLight = isNight
          ? "#334155"
          : season === "winter"
            ? "#cbd5e1"
            : season === "autumn"
              ? "#c2410c"
              : "#cbd5e1";
        const buildings = [
          { x: wx + 1, y: wy + 22, w: 10, h: 20, col: bldColor },
          { x: wx + 12, y: wy + 29, w: 7, h: 13, col: bldLight },
          { x: wx + 20, y: wy + 25, w: 9, h: 17, col: bldColor },
          { x: wx + 29, y: wy + 18, w: 9, h: 24, col: bldLight },
        ];
        for (const b of buildings) {
          ctx.fillStyle = b.col;
          ctx.fillRect(b.x, b.y, b.w, b.h);
          if (season === "winter") {
            ctx.fillStyle = "#f8fafc";
            ctx.fillRect(b.x, b.y, b.w, 2);
          }
          if (isNight) {
            ctx.fillStyle = "rgba(253, 224, 71, 0.72)";
            ctx.fillRect(b.x + 2, b.y + 4, 2, 2);
            ctx.fillRect(b.x + 5, b.y + 8, 2, 2);
          }
        }

        // Live Animated Seasonal Weather Particles inside the window!
        for (let i = 0; i < 12; i += 1) {
          if (season === "winter") {
            const px = wx + ((i * 7 + Math.sin(sim.time * 1.4 + i) * 3 - sim.time * 4) % ww + ww) % ww;
            const py = wy + ((i * 9 + sim.time * (11 + (i % 4) * 3)) % wh);
            ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
            ctx.fillRect(Math.round(px), Math.round(py), i % 3 === 0 ? 2 : 1, i % 3 === 0 ? 2 : 1);
          } else if (season === "spring") {
            const px = wx + ((i * 8 - sim.time * 8 + Math.sin(sim.time * 2.5 + i) * 4) % ww + ww) % ww;
            const py = wy + ((i * 7 + sim.time * (8 + (i % 3) * 2)) % wh);
            ctx.fillStyle = i % 2 === 0 ? "#f9a8d4" : "#fbcfe8";
            ctx.fillRect(Math.round(px), Math.round(py), 2, 1);
          } else if (season === "autumn") {
            const px = wx + ((i * 9 - sim.time * 7 + Math.cos(sim.time * 2 + i) * 3) % ww + ww) % ww;
            const py = wy + ((i * 8 + sim.time * (9 + (i % 3) * 2)) % wh);
            ctx.fillStyle = i % 2 === 0 ? "#ea580c" : "#fbbf24";
            ctx.fillRect(Math.round(px), Math.round(py), 2, 2);
          } else if (isNight) {
            const px = wx + ((i * 11 + Math.sin(sim.time * 1.6 + i) * 5) % ww + ww) % ww;
            const py = wy + 12 + ((i * 7 + Math.cos(sim.time * 1.3 + i) * 5) % (wh - 16));
            const glow = 0.35 + Math.sin(sim.time * 3 + i) * 0.35;
            ctx.fillStyle = `rgba(253, 224, 71, ${glow})`;
            ctx.fillRect(Math.round(px), Math.round(py), 2, 2);
          }
        }

        // Crisp winter snow ledge on window sill
        if (season === "winter") {
          ctx.fillStyle = "rgba(248, 250, 252, 0.92)";
          ctx.fillRect(wx, wy + wh - 2, ww, 2);
        }
        ctx.restore();

        // Subtle matching seasonal ambient light tint over the frosted left shoji glass pane
        const leftTint = isNight
          ? season === "winter"
            ? "rgba(56, 189, 248, 0.14)"
            : season === "spring"
              ? "rgba(244, 114, 182, 0.12)"
              : season === "autumn"
                ? "rgba(234, 88, 12, 0.14)"
                : "rgba(30, 58, 138, 0.12)"
          : season === "winter"
            ? "rgba(186, 230, 253, 0.28)"
            : season === "spring"
              ? "rgba(251, 207, 232, 0.22)"
              : season === "autumn"
                ? "rgba(251, 146, 60, 0.24)"
                : "rgba(254, 243, 199, 0.06)";
        ctx.fillStyle = leftTint;
        ctx.fillRect(WINDOW_LEFT.x, WINDOW_LEFT.y, WINDOW_LEFT.w, WINDOW_LEFT.h);
      }

      // Living Lantern Glow Pulses on the REAL painted lanterns (night & fever)
      if (isNight || isFever) {
        for (let i = 0; i < INTERIOR_LANTERNS.length; i += 1) {
          const l = INTERIOR_LANTERNS[i];
          const pulse = (isFever ? 0.28 : 0.16) + Math.sin(sim.time * 2.8 + i * 1.2) * 0.05;
          const g = ctx.createRadialGradient(l.x, l.y, 2, l.x, l.y, l.r);
          g.addColorStop(0, `rgba(${l.color}, ${pulse})`);
          g.addColorStop(1, `rgba(${l.color}, 0)`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // VISUAL RESTAURANT UPGRADES (6 Dramatically Distinct Tiers matching Standby Exterior!)
      const shopTier = lv >= 42 ? 6 : lv >= 30 ? 5 : lv >= 20 ? 4 : lv >= 12 ? 3 : lv >= 6 ? 2 : 1;

      // TIER 2 (Lv.6+ · Lantern Izakaya): Festive izakaya bunting along upper ceiling beams
      if (shopTier >= 2) {
        for (let bx = 18; bx <= 206; bx += 18) {
          ctx.fillStyle = (bx / 18) % 2 === 0 ? "#dc2626" : "#fbbf24";
          ctx.fillRect(bx, 2, 10, 5);
          ctx.fillStyle = "#fef3c7";
          ctx.fillRect(bx + 2, 7, 6, 2);
        }
      }

      // TIER 3 (Lv.12+ · Neon Sushi Bar): Glowing kanji neon sign + warm amber halo!
      if (shopTier >= 3 && imgs.neonSign) {
        const glow = 0.86 + Math.sin(sim.time * 3.5) * 0.14;
        ctx.save();
        const ng = ctx.createRadialGradient(140, 14, 4, 140, 14, 34);
        ng.addColorStop(0, "rgba(251, 146, 60, 0.36)");
        ng.addColorStop(1, "rgba(251, 146, 60, 0)");
        ctx.fillStyle = ng;
        ctx.fillRect(102, 0, 76, 36);

        ctx.fillStyle = "#2b160c";
        ctx.fillRect(114, 3, 52, 20);
        ctx.strokeStyle = "#f59e0b";
        ctx.lineWidth = 1;
        ctx.strokeRect(114.5, 3.5, 51, 19);
        ctx.globalAlpha = glow;
        ctx.drawImage(imgs.neonSign, 121, 3, 38, 20);
        ctx.restore();
      }

      // TIER 4 (Lv.20+ · Koi Aquarium Bar): Glowing recessed blue Koi Aquarium Tank + bubbles!
      if (shopTier >= 4 && imgs.koiTank) {
        const kg = ctx.createRadialGradient(60, 48, 6, 60, 48, 38);
        kg.addColorStop(0, "rgba(56, 189, 248, 0.34)");
        kg.addColorStop(1, "rgba(56, 189, 248, 0)");
        ctx.fillStyle = kg;
        ctx.fillRect(22, 16, 78, 62);

        ctx.drawImage(imgs.koiTank, 30, 30, 60, 34);
        const bubbleY = 58 - ((sim.time * 12) % 20);
        ctx.fillStyle = "rgba(224, 242, 254, 0.85)";
        ctx.fillRect(44, Math.round(bubbleY), 2, 2);
        ctx.fillRect(74, Math.round(59 - ((sim.time * 10 + 9) % 20)), 1, 1);
      }

      // TIER 5 (Lv.30+ · Ginza Flagship): Blooming sakura branch vase + gold shoji window trim!
      if (shopTier >= 5) {
        ctx.strokeStyle = "#fbbf24";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(100, 24, 80, 49);
        // Blooming pink cherry-blossom branch vase on right counter shelf!
        ctx.fillStyle = "#1e3a8a";
        ctx.fillRect(202, 56, 7, 10);
        ctx.fillStyle = "#78350f";
        ctx.fillRect(205, 42, 2, 14);
        ctx.fillRect(200, 45, 5, 2);
        ctx.fillRect(207, 47, 5, 2);
        ctx.fillStyle = "#f9a8d4";
        ctx.fillRect(198, 42, 5, 4);
        ctx.fillRect(204, 38, 6, 4);
        ctx.fillRect(209, 44, 5, 4);
        ctx.fillStyle = "#fdf2f8";
        ctx.fillRect(200, 43, 2, 2);
        ctx.fillRect(206, 39, 2, 2);
      }

      // TIER 6 (Lv.42+ · Three-Star Omakase): Double ornate gold frame + 3 Michelin Gold Stars!
      if (shopTier >= 6) {
        ctx.strokeStyle = "#fef08a";
        ctx.lineWidth = 1;
        ctx.strokeRect(98.5, 22.5, 83, 52);
        for (const sx of [190, 199, 208]) {
          ctx.fillStyle = "#fde047";
          ctx.fillRect(sx - 1, 20, 2, 5);
          ctx.fillRect(sx - 2, 22, 4, 1);
        }
      }

      // LAYER 2: Real-Time Evolved Bancho Chef standing BEHIND the hinoki counter!
      const chefTier = getChefFormTier(lv);
      const chefPal = CHEF_PALETTES[chefTier] || CHEF_PALETTES[1];
      const chefDrawSize = 52;
      const chefX = Math.round(chef.x - chefDrawSize / 2);
      const chefY = Math.round(chef.y - chefDrawSize + 15);
      const chefBounce =
        chef.state === "shock"
          ? Math.round(Math.sin(sim.time * 36) * 2)
          : chef.state === "serving"
            ? -2
            : 0;

      // High-rank Master Aura Halo behind Chef (Lv.40+ Kaiten Shogun Gold / Lv.50 Kaiten Myth Celestial!)
      if (chefTier >= 7 || isOmakase) {
        const auraPulse = 0.24 + Math.sin(sim.time * 5.2) * 0.09;
        const auraR = chefTier >= 8 ? 30 : 25;
        const ag = ctx.createRadialGradient(chef.x, chefY + 24, 4, chef.x, chefY + 24, auraR);
        ag.addColorStop(0, chefTier >= 8 ? `rgba(254, 240, 138, ${auraPulse + 0.14})` : `rgba(251, 191, 36, ${auraPulse})`);
        ag.addColorStop(0.55, chefTier >= 8 ? `rgba(244, 63, 94, ${auraPulse * 0.55})` : `rgba(245, 158, 11, ${auraPulse * 0.45})`);
        ag.addColorStop(1, "rgba(251, 191, 36, 0)");
        ctx.fillStyle = ag;
        ctx.beginPath();
        ctx.arc(chef.x, chefY + 24, auraR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Animated fluttering hachimaki headband tails behind head for Lv.5+ evolved forms!
      if (chefPal.tailColor) {
        const wave1 = Math.round(Math.sin(sim.time * 9) * 1.5);
        const wave2 = Math.round(Math.cos(sim.time * 9.5) * 1.5);
        const tx = Math.round(chef.x - 16);
        const ty = Math.round(chefY + 10 + chefBounce);
        ctx.fillStyle = chefPal.tailColor;
        ctx.fillRect(tx - 3, ty + wave1, 4, 2);
        ctx.fillRect(tx - 6, ty + 2 + wave2, 4, 2);
        if (chefTier >= 5) {
          ctx.fillStyle = "#fef08a";
          ctx.fillRect(tx - 7, ty + 3 + wave2, 2, 1);
        }
      }

      // Resolve cached pixel-recolored sprite sheet matching current Chef Evolution Form!
      const getChefSheet = (baseImg, cacheMap) => {
        if (!baseImg) return null;
        if (!cacheMap.has(chefTier)) {
          cacheMap.set(chefTier, buildRecoloredChefSheet(baseImg, chefTier));
        }
        return cacheMap.get(chefTier);
      };

      const activeChefFail = getChefSheet(imgs.chefFail, imgs.chefFailVariants);
      const activeChefCook = getChefSheet(imgs.chefCook, imgs.chefCookVariants);

      if (chef.state === "shock" && activeChefFail && activeChefFail.width >= 64) {
        const failCols = Math.max(1, Math.floor(activeChefFail.width / 64));
        const failRows = Math.max(1, Math.floor(activeChefFail.height / 64));
        const totalFailFrames = failCols * failRows;
        const failProgress = Math.min(0.99, Math.max(0, 1 - chef.stateTimer / 0.9));
        const failIdx = Math.floor(failProgress * totalFailFrames);
        const fc = failIdx % failCols;
        const fr = Math.floor(failIdx / failCols);
        ctx.drawImage(
          activeChefFail,
          fc * 64,
          fr * 64,
          64,
          64,
          chefX,
          chefY + chefBounce,
          chefDrawSize,
          chefDrawSize,
        );
      } else if (activeChefCook) {
        let frameIdx = Math.floor(chef.chopPhase) % 12; // Frames 0..11: real chopping, slicing, shaping rice, rolling!
        if (chef.state === "serving") {
          frameIdx = chef.stateTimer > 0.35 ? 12 : 13; // Proud hands-up nigiri presentation!
        } else if (chef.state === "shock") {
          frameIdx = 15; // Startled knife-up!
        }
        const fCol = frameIdx % 4;
        const fRow = Math.floor(frameIdx / 4);
        ctx.drawImage(
          activeChefCook,
          fCol * CHEF_FRAME,
          fRow * CHEF_FRAME,
          CHEF_FRAME,
          CHEF_FRAME,
          chefX,
          chefY + chefBounce,
          chefDrawSize,
          chefDrawSize,
        );
      }

      // Golden Shogun Forehead Crest (Lv.40+) & Orbiting Mythic Stars (Lv.50)
      if (chefTier >= 7) {
        const cxHead = Math.round(chef.x);
        const cyHead = Math.round(chefY + 9 + chefBounce);
        ctx.fillStyle = "#fde047";
        ctx.fillRect(cxHead - 1, cyHead - 1, 3, 3);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(cxHead, cyHead, 1, 1);
      }
      if (chefTier >= 8) {
        for (let s = 0; s < 3; s += 1) {
          const ang = sim.time * 2.8 + (s * Math.PI * 2) / 3;
          const sx = Math.round(chef.x + Math.cos(ang) * 20);
          const sy = Math.round(chefY + 18 + Math.sin(ang) * 7);
          ctx.fillStyle = s % 2 === 0 ? "#fef08a" : "#fda4af";
          ctx.fillRect(sx, sy, 2, 2);
        }
      }

      // Chef reaction emote badge on shock!
      if (chef.state === "shock") {
        ctx.fillStyle = "#ef4444";
        ctx.fillRect(Math.round(chef.x + 12), chefY + 2, 7, 9);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(Math.round(chef.x + 15), chefY + 4, 2, 3);
        ctx.fillRect(Math.round(chef.x + 15), chefY + 8, 2, 2);
      }

      // LAYER 3: Real Hinoki Counter Ledge + Animated Conveyor Belt + Grounded Props (y: 80..116)
      // Redraw the real hinoki counter lip OVER the chef's lower waist so he's genuinely BEHIND the bar!
      if (bg) {
        const sy = bg.height / LOGICAL_H;
        const sx = bg.width / LOGICAL_W;
        // Upper hinoki prep counter rail (y: 80..88)
        ctx.drawImage(bg, 0, 80 * sy, 204 * sx, 8 * sy, 0, 80, 204, 8);
      }

      // Animated conveyor belt track inside the recessed channel (y: 88..100, x: 0..198)
      const goldenTrack = hasGoldBelt || isFever || shopTier >= 4;
      ctx.fillStyle = goldenTrack ? "#451a03" : "#1e293b";
      ctx.fillRect(0, 88, 198, 11);
      ctx.fillStyle = goldenTrack ? "#d97706" : "#475569";
      ctx.fillRect(0, 88, 198, 1);
      ctx.fillRect(0, 98, 198, 1);
      ctx.fillStyle = goldenTrack ? "#fbbf24" : "#64748b";
      for (let x = -16 + Math.floor(sim.beltOffset); x < 198; x += 16) {
        ctx.fillRect(x, 91, 8, 2);
        ctx.fillRect(x + 2, 95, 4, 1);
      }

      // Ambient sushi plates gliding continuously along the conveyor belt!
      for (const ap of sim.ambientPlates) {
        const sp = imgs.sushi[ap.sushiIndex];
        if (sp) {
          ctx.drawImage(sp, Math.round(ap.x - 8), 84, 16, 16);
        }
      }

      // Redraw real dining counter front + soy sauce bottles IN FRONT of conveyor track (y: 99..117)
      if (bg) {
        const sy = bg.height / LOGICAL_H;
        const sx = bg.width / LOGICAL_W;
        ctx.drawImage(bg, 0, 99 * sy, 218 * sx, 18 * sy, 0, 99, 218, 18);
      }

      // Grounded Trash Bin on far-left behind counter (bounces open when spoiled sushi lands!)
      if (imgs.bin) {
        const binTilt = sim.binBounce > 0 ? Math.sin(sim.binBounce * Math.PI * 3) * 0.18 : 0;
        const binJump = sim.binBounce > 0 ? Math.sin(sim.binBounce * Math.PI) * 3 : 0;
        ctx.save();
        ctx.translate(TRASH_POS.x, TRASH_POS.y - binJump);
        ctx.rotate(binTilt);
        ctx.drawImage(imgs.bin, -10, -10, 20, 20);
        ctx.restore();
      }

      // Grounded Shop Props on the counter!
      if (hasKnife && imgs.shopKnife) {
        ctx.drawImage(imgs.shopKnife, 42, 68, 18, 18);
      }
      if (hasKettle && imgs.shopKettle) {
        ctx.drawImage(imgs.shopKettle, 174, 67, 18, 18);
        for (const s of sim.steam) {
          ctx.fillStyle = `rgba(255,255,255,${Math.max(0, s.life * 0.55)})`;
          ctx.fillRect(Math.round(s.x), Math.round(s.y), 2, 2);
        }
      }
      if (hasCat && imgs.shopCat) {
        const catBob = Math.sin(sim.time * 4.5) > 0 ? -1 : 0;
        ctx.drawImage(imgs.shopCat, 196, 80 + catBob, 18, 18);
      }

      // Stacked eaten plates neatly sitting on the dining counter in front of happy guests!
      const plateColors = ["#ef4444", "#3b82f6", "#f59e0b", "#10b981", "#a855f7"];
      for (const g of sim.guests) {
        if (g.state === "leaving" || !g.platesEaten) continue;
        const seat = SEATS[g.seatIndex];
        if (!seat) continue;
        const px = seat.x + 15;
        for (let p = 0; p < Math.min(6, g.platesEaten); p += 1) {
          const py = 109 - p * 2;
          ctx.fillStyle = plateColors[p % plateColors.length];
          ctx.fillRect(px - 4, py, 8, 2);
          ctx.fillStyle = "#f8fafc";
          ctx.fillRect(px - 3, py, 6, 1);
        }
      }

      // LAYER 4: Sliding Right-Hand Entrance Door + Foreground Guests Seated on the 4 Bar Stools!
      if (bg && sim.doorOpenAmt > 0.01) {
        const sx = bg.width / LOGICAL_W;
        const sy = bg.height / LOGICAL_H;
        const slidePx = Math.round(sim.doorOpenAmt * 20);
        ctx.save();
        ctx.beginPath();
        ctx.rect(DOOR_RECT.x, DOOR_RECT.y, DOOR_RECT.w, DOOR_RECT.h);
        ctx.clip();
        // Outside street peek behind open door
        ctx.fillStyle = isNight ? "#0f172a" : "#7dd3fc";
        ctx.fillRect(DOOR_RECT.x, DOOR_RECT.y, DOOR_RECT.w, DOOR_RECT.h);
        ctx.fillStyle = isNight ? "#1e293b" : "#bae6fd";
        ctx.fillRect(DOOR_RECT.x + 2, DOOR_RECT.y + 4, DOOR_RECT.w - 4, 42);
        // Slide the real shoji door panel right
        ctx.drawImage(
          bg,
          DOOR_RECT.x * sx,
          DOOR_RECT.y * sy,
          DOOR_RECT.w * sx,
          DOOR_RECT.h * sy,
          DOOR_RECT.x + slidePx,
          DOOR_RECT.y,
          DOOR_RECT.w,
          DOOR_RECT.h,
        );
        ctx.restore();
      }

      // Tier 6 (Lv.42+) Crimson Velvet Stool Cushions + Gold Counter Trim!
      if (shopTier >= 6) {
        ctx.fillStyle = "#fbbf24";
        ctx.fillRect(0, 114, 218, 2);
        for (const s of SEATS) {
          ctx.fillStyle = "#be123c";
          ctx.fillRect(s.x - 10, 123, 20, 6);
          ctx.fillStyle = "#fbbf24";
          ctx.fillRect(s.x - 10, 128, 20, 1);
        }
      }

      // Active ordering guest subtle warm floor spotlight
      const activeSeat = SEATS[sim.activeSeatIndex];
      if (activeSeat && playing) {
        ctx.fillStyle = isFever ? "rgba(250, 204, 21, 0.24)" : "rgba(251, 191, 36, 0.16)";
        ctx.beginPath();
        ctx.ellipse(activeSeat.x, 152, 18, 6, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Pass 4A: Seam-free local background stool erase BEFORE drawing ANY guests
      // (Samples the adjacent lit/shadowed wood immediately beside EACH individual stool so there are zero dark boxes or guest clipping!)
      if (bg) {
        const sx = bg.width / LOGICAL_W;
        const sy = bg.height / LOGICAL_H;
        const maskedSeats = new Set();
        for (const g of sim.guests) {
          const isWalking = g.state === "entering" || g.state === "leaving";
          if (isWalking || !imgs.seatedChars[g.charId]) continue;
          const seat = SEATS[g.seatIndex];
          if (!seat || maskedSeats.has(seat.id)) continue;
          maskedSeats.add(seat.id);

          // Sample a clean 10px wood strip immediately adjacent to THIS exact stool to match local sunlight/shadow
          const leftSampleX = Math.max(0, seat.x - 21);
          const rightSampleX = Math.min(206, seat.x + 12);
          const leftHalfX = Math.round(seat.x - 11);
          const rightHalfX = Math.round(seat.x);
          // Mask tight stool area (y=122..155) using left & right local strips so lighting gradient stays 100% seamless
          ctx.drawImage(bg, leftSampleX * sx, 122 * sy, 10 * sx, 33 * sy, leftHalfX, 122, 11, 33);
          ctx.drawImage(bg, rightSampleX * sx, 122 * sy, 10 * sx, 33 * sy, rightHalfX, 122, 11, 33);
        }
      }

      // Pass 4B: Draw Guests (sorted back-to-front by Y so walking aisle guests pass cleanly in front of seated guests)
      const sortedGuests = [...sim.guests].sort((a, b) => a.y - b.y);
      for (const g of sortedGuests) {
        const sheet = imgs.chars[g.charId];
        const seatedSprite = imgs.seatedChars[g.charId];
        if (!sheet && !seatedSprite) continue;
        const isWalking = g.state === "entering" || g.state === "leaving";
        const isSeated = !isWalking;
        const isActiveSeated = g.seatIndex === sim.activeSeatIndex && g.state === "seated" && playing;
        const isImpatient = isActiveSeated && progress < 32;
        const col = isWalking ? Math.floor(g.walkTimer) % 4 : 1;
        const hopY =
          g.state === "eating"
            ? Math.abs(Math.sin(sim.time * 13)) * 2.2
            : isImpatient
              ? Math.abs(Math.sin(sim.time * 11)) * 1.1
              : 0;
        const angryShakeX = g.mood === "angry" ? Math.round(Math.sin(sim.time * 42) * 1.6) : 0;

        // Ground shadow on wooden floor when walking
        if (isWalking) {
          ctx.fillStyle = "rgba(10, 6, 4, 0.42)";
          ctx.beginPath();
          ctx.ellipse(Math.round(g.x), Math.round(g.y + 1), 10, 3.5, 0, 0, Math.PI * 2);
          ctx.fill();
        }

        // Mini sushi plate sitting on the dining counter IN FRONT of eating guest (drawn before seated head!)
        if (g.state === "eating") {
          const sp = imgs.sushi[0];
          if (sp) ctx.drawImage(sp, Math.round(g.x - 8), 101, 16, 16);
        }

        if (isSeated && seatedSprite) {
          // Floor shadow under the real bar stool legs
          ctx.fillStyle = "rgba(10, 6, 4, 0.34)";
          ctx.beginPath();
          ctx.ellipse(Math.round(g.x), 154, 11, 3, 0, 0, Math.PI * 2);
          ctx.fill();
          // Draw the custom Retro Diffusion seated-on-stool sprite anchored cleanly to floor y=155!
          const seatedSize = 58;
          ctx.drawImage(
            seatedSprite,
            Math.round(g.x - seatedSize / 2 + angryShakeX),
            Math.round(156 - seatedSize - hopY),
            seatedSize,
            seatedSize,
          );
        } else if (sheet) {
          drawChibiFrame(sheet, col, g.dirRow, g.x + angryShakeX, g.y - hopY, 46, isSeated);
        }

        // Emote Bubbles above Guest Head!
        const headY = Math.round((isSeated ? 98 : g.y - 42) - hopY);
        if (g.mood === "angry") {
          // Red pixel anger mark 💢
          ctx.fillStyle = "#ef4444";
          ctx.fillRect(Math.round(g.x + 8), headY, 6, 6);
          ctx.fillStyle = "#fef2f2";
          ctx.fillRect(Math.round(g.x + 10), headY + 1, 2, 4);
          ctx.fillRect(Math.round(g.x + 9), headY + 2, 4, 2);
        } else if (isImpatient) {
          // Blue pixel sweat drop 💧
          const dropOff = Math.round((sim.time * 14) % 4);
          ctx.fillStyle = "#38bdf8";
          ctx.fillRect(Math.round(g.x + 10), headY + dropOff, 3, 4);
          ctx.fillStyle = "#e0f2fe";
          ctx.fillRect(Math.round(g.x + 11), headY + 1 + dropOff, 1, 1);
        } else if (isActiveSeated && g.mood === "idle") {
          // Crisp tiny golden pointer arrow showing who's currently ordering!
          const bob = Math.round(Math.sin(sim.time * 6) * 1.5);
          ctx.fillStyle = "#fde047";
          ctx.fillRect(Math.round(g.x - 3), headY - 4 + bob, 6, 2);
          ctx.fillRect(Math.round(g.x - 2), headY - 2 + bob, 4, 1);
          ctx.fillRect(Math.round(g.x - 1), headY - 1 + bob, 2, 1);
        }
      }

      // LAYER 5: Flying Delivery Plates, Spoiled Bin Tosses, Knife Slashes, Coins & Popups!
      for (const dp of sim.deliveryPlates) {
        const t = easeOutCubic(Math.min(1, dp.progress));
        const arcHeight = dp.spoiled ? 36 : 16;
        const px = dp.startX + (dp.targetX - dp.startX) * t;
        const py = dp.startY + (dp.targetY - dp.startY) * t - Math.sin(t * Math.PI) * arcHeight;
        const sprite = dp.spoiled
          ? imgs.sushiSpoiled
          : dp.isVip
            ? imgs.sushiVip
            : imgs.sushi[dp.sushiIndex % 6];
        if (sprite) {
          ctx.save();
          ctx.translate(Math.round(px), Math.round(py));
          if (dp.spoiled) ctx.rotate(t * Math.PI * 3.5);
          ctx.drawImage(sprite, -10, -10, 20, 20);
          ctx.restore();
        }
      }

      // Crisp knife-slash arcs
      for (const sl of sim.slashes) {
        ctx.save();
        ctx.translate(sl.x, sl.y);
        ctx.rotate(sl.angle);
        ctx.strokeStyle = `rgba(255, 255, 255, ${Math.min(1, sl.life * 3.2)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-14, 0);
        ctx.lineTo(14, 0);
        ctx.stroke();
        ctx.strokeStyle = `rgba(253, 224, 71, ${Math.min(1, sl.life * 2.4)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-11, -2);
        ctx.lineTo(11, -2);
        ctx.stroke();
        ctx.restore();
      }

      // Pixel particles
      for (const p of sim.particles) {
        ctx.fillStyle = p.color;
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      }
      ctx.globalAlpha = 1;

      // Flying gold ¥ coins arcing up into HUD!
      for (const c of sim.coins) {
        if (c.progress < 0) continue;
        const t = easeOutCubic(Math.min(1, c.progress));
        const cx = c.startX + (c.targetX - c.startX) * t;
        const cy = c.startY + (c.targetY - c.startY) * t - Math.sin(t * Math.PI) * 18;
        ctx.fillStyle = "#f59e0b";
        ctx.fillRect(Math.round(cx - 2), Math.round(cy - 2), 4, 4);
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(Math.round(cx - 1), Math.round(cy - 1), 2, 2);
      }

      // Floating pixel hearts
      for (const h of sim.hearts) {
        drawPixelHeart(h.x, h.y, h.life);
      }

      // OMAKASE CRITIQUE BOSS WAVE: Dramatic golden theatrical spotlight cone on Chef Moreau & Chef!
      if (isOmakase && playing) {
        ctx.save();
        // Subtle theatrical side dimming so the golden cone pops
        ctx.fillStyle = "rgba(8, 6, 18, 0.24)";
        ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

        const spotX = activeSeat ? activeSeat.x : 132;
        const coneGrad = ctx.createLinearGradient(spotX, 0, spotX, LOGICAL_H);
        coneGrad.addColorStop(0, "rgba(254, 240, 138, 0.38)");
        coneGrad.addColorStop(0.6, "rgba(251, 191, 36, 0.20)");
        coneGrad.addColorStop(1, "rgba(245, 158, 11, 0.06)");
        ctx.fillStyle = coneGrad;
        ctx.beginPath();
        ctx.moveTo(spotX - 16, 0);
        ctx.lineTo(spotX + 16, 0);
        ctx.lineTo(spotX + 54, LOGICAL_H);
        ctx.lineTo(spotX - 54, LOGICAL_H);
        ctx.closePath();
        ctx.fill();

        // Warm pulsing golden stage border
        ctx.strokeStyle = `rgba(253, 224, 71, ${0.65 + Math.sin(sim.time * 11) * 0.28})`;
        ctx.lineWidth = 3;
        ctx.strokeRect(1.5, 1.5, LOGICAL_W - 3, LOGICAL_H - 3);
        ctx.restore();
      } else if (isFever) {
        ctx.strokeStyle = `rgba(250, 204, 21, ${0.48 + Math.sin(sim.time * 10) * 0.25})`;
        ctx.lineWidth = 3;
        ctx.strokeRect(1.5, 1.5, LOGICAL_W - 3, LOGICAL_H - 3);
      } else if (isLastOrder) {
        ctx.strokeStyle = `rgba(244, 63, 94, ${0.42 + Math.sin(sim.time * 12) * 0.28})`;
        ctx.lineWidth = 3;
        ctx.strokeRect(1.5, 1.5, LOGICAL_W - 3, LOGICAL_H - 3);
      }

      ctx.restore();
      rafId = window.requestAnimationFrame(step);
    }

    rafId = window.requestAnimationFrame(step);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden", background: "#120d0a" }}>
      <canvas
        ref={canvasRef}
        width={LOGICAL_W}
        height={LOGICAL_H}
        style={{
          width: "100%",
          height: "100%",
          display: "block",
          imageRendering: "pixelated",
          objectFit: "contain",
          background: "#120d0a",
        }}
      />

      {/* Razor-Sharp Retina DOM Payout & Feedback Popups (Zero low-res canvas blur!) */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
          overflow: "hidden",
          zIndex: 3,
        }}
      >
        <AnimatePresence>
          {domPopups.map((pop) => (
            <div
              key={pop.id}
              style={{
                position: "absolute",
                left: `${pop.leftPct}%`,
                top: `${pop.topPct}%`,
                transform: "translate(-50%, -50%)",
              }}
            >
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.82 }}
                animate={{ opacity: [0, 1, 1, 0], y: -30, scale: [0.82, 1.06, 1, 0.96] }}
                exit={{ opacity: 0 }}
                transition={{ duration: pop.durationMs / 1000, ease: "easeOut" }}
                style={{
                  padding: pop.isBig ? "4px 11px" : "3px 9px",
                  borderRadius: "999px",
                  background: "rgba(9, 13, 22, 0.86)",
                  border: `1.5px solid ${pop.color}`,
                  color: pop.color,
                  fontSize: pop.isBig ? "14px" : "12.5px",
                  fontWeight: 900,
                  fontVariantNumeric: "tabular-nums",
                  letterSpacing: "0.02em",
                  lineHeight: 1.15,
                  whiteSpace: "nowrap",
                  boxShadow: "0 4px 14px rgba(0, 0, 0, 0.45)",
                  textShadow: "0 1px 2px rgba(0, 0, 0, 0.65)",
                }}
              >
                {pop.text}
              </motion.div>
            </div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
