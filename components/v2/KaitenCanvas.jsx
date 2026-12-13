"use client";

import { chefFrame, diner, emptyStool, seatTop, stoolFloor, garland, prop, sheet, gear, metals } from "./kaitenArt.mjs";
import { getChefPortraitForLevel } from "@/data/kaitenVocab";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

// 60fps Cohesive Pixel-Art Sushi Bar Simulation (256x160 native 1:1 match to interior-day/night-bg.png)
// True 5-layer depth:
//   1. Back wall + shoji window + Lv.5 Neon Sign + Lv.10 Koi Aquarium + lantern glow
//   2. Layered pixel chef standing BEHIND the hinoki counter (action-synced: chop / roll / serve / toss)
//   3. Real hinoki counter lip + live moving conveyor belt + grounded counter props & bouncing trash bin
//   4. Sliding right-hand entrance door + 4 wooden bar stools + chibi guests walking in, facing counter & reacting
//   5. Flying served sushi plates, parabolic spoiled-sushi bin tosses, knife slashes, coin arcs & pixel hearts

const LOGICAL_W = 256;
const LOGICAL_H = 160;

// Keep the aisle separate from the stool foot line.
const SEATS = [24,80,132,188].map((x,id) => ({
  id, x, seatY: stoolFloor - 12, beltX: x, stackX: x + 20,
}));

// Exact pixel bounds of the back-wall shoji window panes in interior-day/night-bg.png
const WINDOW_LEFT = { x: 104, y: 29, w: 35, h: 42 };
const WINDOW_OPEN = { x: 140, y: 29, w: 36, h: 42 };

// Right-hand wooden shoji entrance door bounds in interior-day/night-bg.png
const DOOR_RECT = { x: 223, y: 28, w: 33, h: 100 };
const DOOR_ENTRY = { x: 238, y: 152 };
const TRASH_POS = { x: 15, y: 78 };
const CHEF_HOME = { x: 132, y: 80 };


const INTERIOR_LANTERNS = [
  { x: 3, y: 20, r: 22, color: "249, 115, 22" },
  { x: 70, y: 20, r: 24, color: "251, 191, 36" },
  { x: 128, y: 20, r: 24, color: "239, 68, 68" },
  { x: 190, y: 20, r: 24, color: "251, 191, 36" },
];

const rims = ["#de473b", "#328c91", "#e8a02c", "#5067a2", "#974876"];

// Stepped porcelain profile, with a glazed lip, gold stripe and recessed foot.
function plate(ctx,x,y,rim) {
  const band = (half, dy, height, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(x-half,y+dy,half*2,height);
  };
  band(5, 2, 2, "#3a1b27");
  band(4, 2, 1.5, "#e3b986");
  band(7, 0, 2.5, "#491c2c");
  band(8,-1, 2.5, "#491c2c");
  band(7,-1, 2.5, rim);
  band(6, 1, .5, "#ffcc70");
  band(6,-2, 2, rim);
  band(6,-1.5, 1.5, "#fff5d7");
  band(4,-1, .5, "#dba673");
  ctx.fillStyle="#fff9df";
  ctx.fillRect(x-7,y,2,.5);
  ctx.fillRect(x+5,y,1,.5);
}

function drawDish(ctx, sprite, x, y, rim) {
  plate(ctx,x,y,rim);
  ctx.drawImage(sprite,x-8,y-12,16,16);
}

function drawStack(ctx, x, count) {
  ctx.save();
  ctx.translate(x, 103);
  ctx.scale(.85,.85);
  ctx.fillStyle = "#5b201b80";
  ctx.beginPath();
  ctx.ellipse(0,3.5,8,1.5,0,0,Math.PI*2);
  ctx.fill();
  for(let i=0; i<count; i++) plate(ctx,0,-3*i,rims[i%rims.length]);
  ctx.restore();
}

// A local train crosses the elevated line once in a while, behind the snowfall.
function drawRailway(ctx, time, night) {
  ctx.save();
  ctx.translate(WINDOW_OPEN.x, WINDOW_OPEN.y);
  ctx.fillStyle = night ? "#19142d" : "#5c607b";
  ctx.fillRect(0, 36, 38, 3);
  ctx.fillRect(8, 37, 3, 6);
  ctx.fillRect(31, 37, 3, 6);
  ctx.fillRect(33, 8, 1, 28);
  ctx.fillRect(30, 11, 8, 1);
  ctx.fillRect(30, 14, 8, 1);
  for (let i = 0; i < 34; i++) {
    ctx.fillRect(i, 11 + Math.floor(Math.sin(i / 34 * Math.PI) * 2), 1, 1);
  }
  const phase = time % 19;
  if (phase < 5) {
    for (let car = 0; car < 3; car++) {
      const x = Math.floor(43 - phase * 27) + car * 26;
      ctx.fillStyle = "#333047";
      ctx.fillRect(x, 28, 26, 8);
      ctx.fillStyle = night ? "#918290" : "#e3decc";
      ctx.fillRect(x, 27, 25, 8);
      ctx.fillStyle = "#bd5444";
      ctx.fillRect(x, 32, 25, 2);
      for (let j = 1; j < 24; j += 5) {
        ctx.fillStyle = night ? "#ffcc7b" : "#49637b";
        ctx.fillRect(x + j, 28, 3, 3);
      }
      ctx.fillStyle = "#fff2b4";
      ctx.fillRect(x, 33, 2, 1);
    }
  }
  ctx.restore();
}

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
  counterMode = false,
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
    counterMode,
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
    // Anchor payout to the actual rendered scene, including letterboxing.
    const canvas = canvasRef.current;
    if (!canvas?.clientWidth || !canvas.clientHeight) return;
    const scale = Math.min(canvas.clientWidth / LOGICAL_W, canvas.clientHeight / LOGICAL_H);
    const x = 50 + (leftPct - 50) * LOGICAL_W * scale / canvas.clientWidth;
    const y = 50 + (topPct - 50) * LOGICAL_H * scale / canvas.clientHeight;
    const schedule = (fn, ms) => {
      const timer = window.setTimeout(() => {
        popupTimersRef.current = popupTimersRef.current.filter(t => t !== timer);
        fn();
      }, ms);
      popupTimersRef.current.push(timer);
    };
    schedule(() => {
      setDomPopups(prev => [...prev.slice(-4), { id, leftPct: x, topPct: y, text, color, isBig, durationMs }]);
      schedule(() => setDomPopups(prev => prev.filter(p => p.id !== id)), durationMs);
    }, 260);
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
      counterMode,
    };
    const sim = simRef.current;
    if (sim && typingPulse !== lastTypingPulseRef.current) {
      lastTypingPulseRef.current = typingPulse;
      // Boost chef's chopping speed briefly every time player enters kana!
      sim.chef.chopBoost = 0.45;
      if (sim.chef.state === "chopping") sim.chef.chopPhase = Math.floor(sim.chef.chopPhase) + 1;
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
    counterMode,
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
          targetX: (propsRef.current.counterMode ? 60 : 128) + (Math.random() - 0.5) * 14,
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

    // Fill empty stools before asking a regular to leave. Let diners finish a bite.
    const available = SEATS.findIndex((_, i) => !sim.guests.some(g => g.seatIndex === i && g.state !== "leaving"));
    const resting = sim.guests.find(g => g.state === "seated" && g.seatIndex !== sim.activeSeatIndex);
    const nextSeat = available >= 0 ? available : resting?.seatIndex ?? (sim.activeSeatIndex + 1) % SEATS.length;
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
        { id: "g0", charId: propsRef.current.activeCharId === "salaryman" ? "granny" : "salaryman", seatIndex: 0, x: SEATS[0].x, y: SEATS[0].seatY, dirRow: 0, walkTimer: 0, state: "seated", mood: "idle", moodTimer: 0, eatTimer: 0, platesEaten: 1, spoilsHere: 0 },
        { id: "g1", charId: propsRef.current.activeCharId || "shiba", seatIndex: 1, x: SEATS[1].x, y: SEATS[1].seatY, dirRow: 0, walkTimer: 0, state: "seated", mood: "idle", moodTimer: 0, eatTimer: 0, platesEaten: 0, spoilsHere: 0 },
        { id: "g2", charId: propsRef.current.activeCharId === "gamer" ? "sumo" : "gamer", seatIndex: 2, x: SEATS[2].x, y: SEATS[2].seatY, dirRow: 0, walkTimer: 0, state: "seated", mood: "idle", moodTimer: 0, eatTimer: 0, platesEaten: 2, spoilsHere: 0 },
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
      sushi: [],
      sushiVip: null,
      sushiSpoiled: null,
      streetDay: null, streetNight: null,
      koiTank: null,
    };

    Promise.all([
      loadImage("/sprites/kaiten/atelier/outside-day.png").then(i => { imgs.streetDay = i; }),
      loadImage("/sprites/kaiten/atelier/outside-night.png").then(i => { imgs.streetNight = i; }),
      loadImage("/sprites/kaiten/atelier/inside-night.png").then((i) => { imgs.bgNight = i; }),
      loadImage("/sprites/kaiten/atelier/inside-day.png").then((i) => { imgs.bgDay = i; }),
      ...[0, 1, 2, 3, 4, 5].map((idx) =>
        loadImage(`/sprites/kaiten/sushi-${idx}.png`).then((i) => { imgs.sushi[idx] = i; }),
      ),
      loadImage("/sprites/kaiten/sushi-vip.png").then((i) => { imgs.sushiVip = i; }),
      loadImage("/sprites/kaiten/sushi-spoiled.png").then((i) => { imgs.sushiSpoiled = i; }),
      loadImage("/sprites/kaiten/upgrade-koi-tank.png").then((i) => { imgs.koiTank = i; }),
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
      const chopRate = isFever ? 12 : isLastOrder ? 10 : chef.chopBoost > 0 ? 13 : 8;
      chef.chopPhase += dt * chopRate;
      if (chef.stateTimer > 0) {
        chef.stateTimer -= dt;
        if (chef.stateTimer <= 0) chef.state = "chopping";
      }

      // Reach toward the guest without dragging the cutting board along the bar.
      const reach = chef.state === "serving" ? (chef.targetX - CHEF_HOME.x) * .18 : 0;
      chef.x += (CHEF_HOME.x + reach - chef.x) * (1 - Math.exp(-12 * dt));

      // Delivery & spoiled-toss plates
      for (let i = sim.deliveryPlates.length - 1; i >= 0; i -= 1) {
        const dp = sim.deliveryPlates[i];
        dp.progress += dt * (dp.spoiled ? 1.85 : 3.15);
        if (dp.progress >= 1) {
          if (!dp.spoiled) {
            const guest = sim.guests.find((g) => g.seatIndex === dp.seatIndex && g.state !== "leaving");
            if (guest) {
              // A fast answer can arrive before its diner. Park the plate until they sit.
              if (guest.state === "entering") {
                dp.diner ??= guest.id;
                if (dp.diner === guest.id) {
                  dp.progress = 1;
                  guest.hurrying = true;
                  continue;
                }
              }
              if (dp.diner && dp.diner !== guest.id) {
                sim.deliveryPlates.splice(i, 1);
                continue;
              }
              guest.dirRow = 0;
              guest.state = "eating";
              guest.eatTimer = 1.5;
              guest.dish = dp.sushiIndex % 6;
              guest.mood = "happy";
              guest.platesEaten = Math.min(7, (guest.platesEaten || 0) + 1);
              spawnParticles(guest.x, guest.y - 18, "#fde047", 9);
              spawnParticles(guest.x, guest.y - 20, "#fb7185", 5);
              sim.hearts.push({ x: guest.x - 6, y: guest.y - 26, vy: -15, life: 1.1 });
              sim.hearts.push({ x: guest.x + 6, y: guest.y - 23, vy: -19, life: 1.0 });

              // Launch gold coins arcing up toward the HUD ¥ counter!
              const coinCount = dp.isVip ? 6 : 3;
              for (let c = 0; c < coinCount; c += 1) {
                sim.coins.push({
                  startX: guest.x + (Math.random() - 0.5) * 10,
                  startY: guest.y - 16,
                  targetX: (propsRef.current.counterMode ? 60 : 128) + (Math.random() - 0.5) * 12,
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
          const pace = g.hurrying ? 1.55 : 1;
          g.walkTimer += dt * 7.5 * pace;
          const dx = seat.x - g.x;
          const dy = seat.seatY - g.y;
          if (Math.abs(dx) > 2.5) {
            g.x += Math.sign(dx) * Math.min(Math.abs(dx), 84 * dt * pace);
            g.dirRow = dx > 0 ? 1 : 3;
          } else if (Math.abs(dy) > 2.5) {
            g.y += Math.sign(dy) * Math.min(Math.abs(dy), 72 * dt * pace);
            g.dirRow = dy > 0 ? 2 : 0;
          } else {
            g.x = seat.x;
            g.y = seat.seatY;
            g.dirRow = 0; // Face UP toward the sushi belt & chef!
            g.state = "seated";
            g.arrivedAt = sim.time;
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
      ctx.setTransform(2, 0, 0, 2, 0, 0);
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

        drawRailway(ctx, sim.time, isNight);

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
      {
        for (let i = 0; i < INTERIOR_LANTERNS.length; i += 1) {
          const l = INTERIOR_LANTERNS[i];
          const pulse = (isFever ? 0.34 : isNight ? 0.23 : 0.12) + Math.sin(sim.time * 2.8 + i * 1.2) * 0.05;
          const g = ctx.createRadialGradient(l.x, l.y, 2, l.x, l.y, l.r);
          g.addColorStop(0, `rgba(${l.color}, ${pulse})`);
          g.addColorStop(1, `rgba(${l.color}, 0)`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Soft pools of warm reflected light and drifting dust in the window beam.
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      for (const lamp of INTERIOR_LANTERNS) {
        const pool = ctx.createRadialGradient(lamp.x, 54, 1, lamp.x, 54, 38);
        pool.addColorStop(0, isNight ? "#f589273a" : "#ffb43419");
        pool.addColorStop(1, "#ff6c1900");
        ctx.fillStyle = pool;
        ctx.fillRect(lamp.x - 38, 16, 76, 76);
      }
      if (!isNight) {
        for (let i = 0; i < 16; i++) {
          const drift = (i * 17 + sim.time * 3) % 49;
          ctx.globalAlpha = Math.sin(drift * Math.PI / 49) * 0.6;
          ctx.fillStyle = "#fff9cb";
          ctx.fillRect(Math.floor(104 + i * 29 % 57 - drift * .5), Math.floor(31 + drift), 1, 1);
        }
      }
      ctx.restore();

      // VISUAL RESTAURANT UPGRADES (6 Dramatically Distinct Tiers matching Standby Exterior!)
      const shopTier = lv >= 42 ? 6 : lv >= 30 ? 5 : lv >= 20 ? 4 : lv >= 12 ? 3 : lv >= 6 ? 2 : 1;

      if (shopTier >= 2) garland(ctx, 12, 0, 98, sim.time);
      if (shopTier >= 3) {
        const sign = sheet("sign" + shopTier);
        if (sign.naturalWidth) {
          ctx.save();
          ctx.shadowColor = "#ff8521";
          ctx.shadowBlur = 6 + 3 * Math.sin(sim.time*2);
          ctx.drawImage(sign, 144, 7, 40, 10);
          ctx.restore();
        }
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
        prop(ctx, 5, 200, 78, 31);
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
      const chefTier = getChefPortraitForLevel(lv).tier;
      const chefY = chef.y - 43;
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
      chefFrame(ctx, Math.round(chef.x), 79, sim.time, chefTier, upg?.knife || 0,
        chef.state, chef.chopPhase, chef.stateTimer, CHEF_HOME.x);

      // Redraw the real hinoki counter lip OVER the chef's lower waist so he's genuinely BEHIND the bar!
      if (bg) {
        const sy = bg.height / LOGICAL_H;
        const sx = bg.width / LOGICAL_W;
        // Upper hinoki prep counter rail (y: 80..88)
        ctx.drawImage(bg, 0, 80 * sy, 204 * sx, 8 * sy, 0, 80, 204, 8);
      }

      // Animated conveyor belt track inside the recessed channel (y: 88..100, x: 0..198)
      const goldenTrack = hasGoldBelt || isFever || shopTier >= 4;
      ctx.fillStyle = goldenTrack ? "#633224" : "#322631";
      ctx.fillRect(0, 88, 198, 11);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 88, 198, 11);
      ctx.clip();
      for (let x = -16 + Math.floor(sim.beltOffset); x < 198; x += 8) {
        ctx.fillStyle = goldenTrack ? "#a86129" : "#554049";
        ctx.fillRect(x, 89, 7, 9);
        ctx.fillStyle = hasGoldBelt ? metals[upg.belt] : goldenTrack ? "#d99034" : "#745454";
        ctx.fillRect(x, 90, 7, 1);
        ctx.fillRect(x, 91, 1, 6);
      }
      ctx.restore();
      ctx.fillStyle = goldenTrack ? "#ffdf71" : "#d69457";
      ctx.fillRect(0, 88, 198, 1);
      ctx.fillRect(0, 98, 198, 1);
      for (const ap of sim.ambientPlates) {
        const sp = imgs.sushi[ap.sushiIndex];
        if (sp) drawDish(ctx, sp, Math.round(ap.x), 93, goldenTrack ? "#ffca41" : rims[ap.sushiIndex % rims.length]);
      }

      // Redraw real dining counter front + soy sauce bottles IN FRONT of conveyor track (y: 99..117)
      if (bg) {
        const sy = bg.height / LOGICAL_H;
        const sx = bg.width / LOGICAL_W;
        ctx.drawImage(bg, 0, 99 * sy, 218 * sx, 18 * sy, 0, 99, 218, 18);
      }

      // Grounded Trash Bin on far-left behind counter (bounces open when spoiled sushi lands!)
      {
        const binTilt = sim.binBounce > 0 ? Math.sin(sim.binBounce * Math.PI * 3) * 0.18 : 0;
        const binJump = sim.binBounce > 0 ? Math.sin(sim.binBounce * Math.PI) * 3 : 0;
        ctx.save();
        ctx.translate(TRASH_POS.x, TRASH_POS.y - binJump);
        ctx.rotate(binTilt);
        prop(ctx, 4, 0, 7, 17);
        ctx.restore();
      }

      // Grounded Shop Props on the counter!
      if (hasKnife) {
        ctx.fillStyle = "#3c2024";
        ctx.fillRect(20, 80, 26, 2);
        ctx.fillRect(24, 74, 1, 7);
        ctx.fillRect(39, 66, 1, 15);
        gear(ctx, 33, 68, "knife", upg.knife, sim.time);
      }
      if (hasKettle) {
        gear(ctx, 180, 69, "kettle", upg.kettle, sim.time);
        for (const s of sim.steam) {
          ctx.fillStyle = `rgba(255,255,255,${Math.max(0, s.life * 0.55)})`;
          ctx.fillRect(Math.round(s.x), Math.round(s.y), 2, 2);
        }
      }
      if (hasCat) gear(ctx, 209, 84, "cat", upg.cat, sim.time);

      // Clear the dish onto the stack only after the last bite.
      for (const g of sim.guests) {
        if (g.state === "leaving") continue;
        const count = g.platesEaten - Number(g.state === "eating" && g.eatTimer > .3);
        if (count > 0) drawStack(ctx, SEATS[g.seatIndex].stackX, count);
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
        const street = isNight ? imgs.streetNight : imgs.streetDay;
        if (street) {
          ctx.drawImage(street, 0, 144, 78, 240, DOOR_RECT.x, DOOR_RECT.y, 33, 100);
          ctx.fillStyle = isNight ? "#19173f33" : "#ffeaa72e";
          ctx.fillRect(DOOR_RECT.x, DOOR_RECT.y, 33, 100);
        }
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
        ctx.fillRect(0, 108, 218, 1);
      }

      // Active ordering guest subtle warm floor spotlight
      const activeSeat = SEATS[sim.activeSeatIndex];
      if (activeSeat && playing) {
        ctx.fillStyle = isFever ? "rgba(250, 204, 21, 0.24)" : "rgba(251, 191, 36, 0.16)";
        ctx.beginPath();
        ctx.ellipse(activeSeat.x, stoolFloor - 1, 18, 6, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      for (const seat of SEATS) {
        ctx.fillStyle = "#180b18a8";
        ctx.beginPath();
        ctx.ellipse(seat.x, stoolFloor-1, 13, 2, 0, 0, Math.PI*2);
        ctx.fill();
        const occupied = sim.guests.some(g => g.seatIndex === seat.id &&
          (g.state === "seated" || g.state === "eating"));
        if (!occupied) emptyStool(ctx, seat.x);
      }

      // Pass 4B: Draw Guests (sorted back-to-front by Y so walking aisle guests pass cleanly in front of seated guests)
      const sortedGuests = [...sim.guests].sort((a, b) => a.y - b.y);
      for (const g of sortedGuests) {
        const isWalking = g.state === "entering" || g.state === "leaving";
        const isSeated = !isWalking;
        const isActiveSeated = g.seatIndex === sim.activeSeatIndex && g.state === "seated" && playing;
        const isImpatient = isActiveSeated && progress < 32;
        // Keep the wooden stool planted while the diner leans in and takes two bites.
        const elapsed = 1.5 - g.eatTimer;
        const bite = g.state === "eating" ? Math.sin(elapsed * Math.PI * 3) * Math.min(1, g.eatTimer * 4) : 0;
        const settling = sim.time - (g.arrivedAt ?? -1);
        const breath = Math.sin(sim.time * (2.2 + g.seatIndex * .18) + g.seatIndex * 1.7);
        const hopY = Math.round(
          isWalking ? Math.abs(Math.sin(g.walkTimer * Math.PI / 2)) * 1.5 :
          settling < .32 ? Math.sin(settling * Math.PI / .32) * 4 :
          g.state === "eating" ? bite * 2.5 :
          isImpatient ? Math.abs(Math.sin(sim.time * 11)) * 1.1 : breath * .67
        );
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
          const sp = imgs.sushi[g.dish];
          if (sp && elapsed < 1.2) {
            const size = elapsed < .6 ? 14 : 9;
            const px = g.x - 18;
            plate(ctx, px, 103, rims[g.dish % rims.length]);
            ctx.drawImage(sp, px - size/2, Math.round(102 - size*.75 - bite * 2), size, size);
          }
        }

        diner(ctx, g, hopY, angryShakeX, bite, sim.time);

        // Emote Bubbles above Guest Head!
        const headY = Math.round((isSeated ? seatTop - 1 : g.y - 42) - hopY);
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
          ctx.fillStyle = "#492033";
          ctx.fillRect(Math.round(g.x - 4), headY - 5 + bob, 8, 4);
          ctx.fillRect(Math.round(g.x - 2), headY - 1 + bob, 4, 2);
          ctx.fillStyle = "#fde047";
          ctx.fillRect(Math.round(g.x - 3), headY - 4 + bob, 6, 2);
          ctx.fillRect(Math.round(g.x - 2), headY - 2 + bob, 4, 1);
          ctx.fillRect(Math.round(g.x - 1), headY - 1 + bob, 2, 1);
        }
      }

      // LAYER 5: Flying Delivery Plates, Spoiled Bin Tosses, Knife Slashes, Coins & Popups!
      for (const dp of sim.deliveryPlates) {
        if (dp.progress < 0) continue;
        const t = Math.min(1, dp.progress);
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
          if (dp.spoiled) ctx.drawImage(sprite, -10, -10, 20, 20);
          else drawDish(ctx, sprite, 0, 0, dp.isVip ? "#ffcc47" : "#ee5341");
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
        const radius = Math.round(1 + Math.abs(Math.cos(c.progress * 13)) * 2);
        ctx.fillStyle = "#90391d";
        ctx.fillRect(Math.round(cx) - radius, Math.round(cy) - 2, radius * 2, 5);
        ctx.fillStyle = "#f59e0b";
        ctx.fillRect(Math.round(cx) - radius, Math.round(cy) - 2, radius * 2, 4);
        ctx.fillStyle = "#fff6ae";
        ctx.fillRect(Math.round(cx) - radius + 1, Math.round(cy) - 2, 1, 3);
      }

      // Floating pixel hearts
      for (const h of sim.hearts) {
        drawPixelHeart(h.x, h.y, h.life);
      }

      // Darken the edges of the room without obscuring the cook or the belt.
      const shade = ctx.createRadialGradient(130, 80, 65, 130, 80, 158);
      shade.addColorStop(0, "#29123300");
      shade.addColorStop(1, isNight ? "#1a0f2b99" : "#39183468");
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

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
        width={LOGICAL_W * 2}
        height={LOGICAL_H * 2}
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
