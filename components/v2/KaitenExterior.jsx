"use client";

import { useEffect, useRef, useState } from "react";
import {
  playBikeBellSfx,
  playCatMeowSfx,
  playCustomerReactionVoice,
  playKeyTapSfx,
  playVendingClunkSfx,
  unlockAudio,
} from "@/lib/sushiAudio";
import { hapticTap } from "@/lib/haptics";

// Pixel-Locked 4-Season Day/Night Animated Tokyo Sushi Shop Diorama (224x192 native pixel art)
// Crisp Retina HTML/CSS Japanese speech-bubble overlay (never blurry low-res canvas text!),
// real Retro Diffusion chibi Tokyo cyclist, 6 visual shop tiers + purchased gear on display,
// interactive taps (tabby cat meow + hearts, vending machine drink drop, walking regulars greet, cyclist bell),
// and lively pedestrians inspecting the menu, buying drinks, and entering!

const LOGICAL_W = 224;
const LOGICAL_H = 192;
const FRAME_SIZE = 48;

const DOOR_X = 72;
const DOOR_Y = 131;
const DOOR_W = 58;
const DOOR_H = 38;
const DOOR_CENTER_X = DOOR_X + DOOR_W / 2; // 101

const MENU_SPOT = { x: 58, y: 179 };
const VENDING_SPOT = { x: 171, y: 179 };
const CAT_SPOT = { x: 204, y: 181 };

const CHAR_IDS = ["salaryman", "shiba", "gamer", "granny", "sumo", "vip"];

const MENU_LINES = ["マグロ食べたい", "今日のネタは？", "おいしそう！", "特上あるかな", "お腹すいた…"];
const VENDING_LINES = ["お茶買おう", "ガチャン！", "冷たくてうまい", "よし、一息！"];
const ENTER_LINES = ["おじゃまします", "大将〜！", "一杯いこう", "楽しみ！"];
const CAT_LINES = ["かわいい〜", "いい子だね"];
const CAT_TAP_LINES = ["にゃ〜ん♪", "ごろごろ…", "マグロちょうだい！", "なでて〜♪"];
const VENDING_TAP_DRINKS = [
  { color: "#22c55e", label: "ガチャン！冷たい緑茶" },
  { color: "#38bdf8", label: "シュワッ！ラムネ" },
  { color: "#f59e0b", label: "あたり！もう一本♪" },
  { color: "#fb7185", label: "キンキン！桃ソーダ" },
];
const CYCLIST_TAP_LINES = ["チリンチリン！", "おつかれ〜！", "いい匂いだね！"];
const MENU_BOARD_LINES = ["本日のおすすめ：大トロ！", "特上サーモン入荷！", "旬のウニあります！", "握り一貫 ¥160〜"];
const CHAR_GREET_LINES = {
  salaryman: ["お疲れさま、大将！", "今日も一杯いこう！"],
  shiba: ["わん！大将〜！", "お寿司まだかなわん♪"],
  gamer: ["やっほー！腹ペコ〜", "神寿司たのしみ！"],
  granny: ["あら、こんばんは♪", "今夜もいい香りね"],
  sumo: ["どすこい！大将！", "十皿食べるぞー！"],
  vip: ["今夜も期待しているよ", "腕前を拝見しよう"],
};

const REAL_LANTERNS = [
  { x: 163, y: 60, r: 22, color: "251, 191, 36" },
  { x: 147, y: 121, r: 24, color: "249, 115, 22" },
  { x: 55, y: 118, r: 16, color: "239, 68, 68" },
  { x: 33, y: 118, r: 14, color: "239, 68, 68" },
  { x: 198, y: 118, r: 14, color: "239, 68, 68" },
];

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function getCurrentSeason(date = new Date()) {
  const m = date.getMonth();
  if (m === 11 || m === 0 || m === 1) return "winter";
  if (m >= 2 && m <= 4) return "spring";
  if (m >= 5 && m <= 7) return "summer";
  return "autumn";
}

export function isNightTime(date = new Date()) {
  const h = date.getHours();
  return h < 6 || h >= 18;
}

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function getShopTier(lv = 1) {
  if (lv >= 42) return 6;
  if (lv >= 30) return 5;
  if (lv >= 20) return 4;
  if (lv >= 12) return 3;
  if (lv >= 6) return 2;
  return 1;
}

export default function KaitenExterior({
  forceMode = null,
  forceSeason = null,
  opening = false,
  chefLevel = 1,
  upgrades = {},
  sfxOff = false,
  onEnterRestaurant = null,
}) {
  const canvasRef = useRef(null);
  const modeRef = useRef(forceMode);
  const seasonRef = useRef(forceSeason || getCurrentSeason());
  const openingRef = useRef(opening);
  const metaRef = useRef({ chefLevel, upgrades, sfxOff });
  const simRef = useRef(null);
  const [bubbles, setBubbles] = useState([]);

  useEffect(() => {
    modeRef.current = forceMode;
  }, [forceMode]);

  useEffect(() => {
    seasonRef.current = forceSeason || getCurrentSeason();
  }, [forceSeason]);

  useEffect(() => {
    openingRef.current = opening;
  }, [opening]);

  useEffect(() => {
    metaRef.current = { chefLevel, upgrades, sfxOff };
  }, [chefLevel, upgrades, sfxOff]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;

    let cancelled = false;
    let rafId = 0;

    const imgs = {
      seasons: {
        spring: { day: null, night: null },
        summer: { day: null, night: null },
        autumn: { day: null, night: null },
        winter: { day: null, night: null },
      },
      neonSign: null,
      shopCat: null,
      shopKettle: null,
      shopKnife: null,
      cyclist: null,
      chars: {},
    };

    Promise.all([
      loadImage("/sprites/kaiten/exterior-day.png").then((i) => { imgs.seasons.summer.day = i; }),
      loadImage("/sprites/kaiten/exterior-night.png").then((i) => { imgs.seasons.summer.night = i; }),
      loadImage("/sprites/kaiten/exterior-spring-day.png").then((i) => { imgs.seasons.spring.day = i; }),
      loadImage("/sprites/kaiten/exterior-spring-night.png").then((i) => { imgs.seasons.spring.night = i; }),
      loadImage("/sprites/kaiten/exterior-autumn-day.png").then((i) => { imgs.seasons.autumn.day = i; }),
      loadImage("/sprites/kaiten/exterior-autumn-night.png").then((i) => { imgs.seasons.autumn.night = i; }),
      loadImage("/sprites/kaiten/exterior-winter-day.png").then((i) => { imgs.seasons.winter.day = i; }),
      loadImage("/sprites/kaiten/exterior-winter-night.png").then((i) => { imgs.seasons.winter.night = i; }),
      loadImage("/sprites/kaiten/upgrade-neon-sign.png").then((i) => { imgs.neonSign = i; }),
      loadImage("/sprites/kaiten/shop-cat.png").then((i) => { imgs.shopCat = i; }),
      loadImage("/sprites/kaiten/shop-kettle.png").then((i) => { imgs.shopKettle = i; }),
      loadImage("/sprites/kaiten/shop-knife.png").then((i) => { imgs.shopKnife = i; }),
      loadImage("/sprites/kaiten/chibi/cyclist-bike.png").then((i) => { imgs.cyclist = i; }),
      ...CHAR_IDS.map((id) =>
        loadImage(`/sprites/kaiten/chibi/${id}-sheet.png`).then((i) => { imgs.chars[id] = i; }),
      ),
    ]).catch(() => {});

    const particles = Array.from({ length: 24 }, (_, i) => ({
      x: (i * 23) % LOGICAL_W,
      y: (i * 19) % LOGICAL_H,
      vxSeed: (Math.random() - 0.5) * 8,
      vySeed: Math.random() * 12,
      size: i % 2 === 0 ? 2 : 3,
      phase: Math.random() * Math.PI * 2,
    }));

    const chimneySteam = [
      { x: 138, y: 14, life: 0.4 },
      { x: 140, y: 8, life: 0.9 },
    ];

    let walkerSeq = 1;
    const walkers = [
      {
        id: walkerSeq++,
        charId: "salaryman",
        x: 30,
        y: 180,
        state: "toMenu",
        targetX: MENU_SPOT.x,
        dir: 1,
        walkTimer: 0,
        pauseTimer: 0,
        bubble: "",
        bubbleTimer: 0,
        alpha: 1,
      },
      {
        id: walkerSeq++,
        charId: "gamer",
        x: 196,
        y: 180,
        state: "toVending",
        targetX: VENDING_SPOT.x,
        dir: -1,
        walkTimer: 1.4,
        pauseTimer: 0,
        bubble: "",
        bubbleTimer: 0,
        alpha: 1,
      },
      {
        id: walkerSeq++,
        charId: "shiba",
        x: 82,
        y: 185,
        state: "walkIn",
        targetX: DOOR_CENTER_X,
        dir: 1,
        walkTimer: 0.7,
        pauseTimer: 0,
        bubble: "",
        bubbleTimer: 0,
        alpha: 1,
      },
    ];

    const cyclist = {
      active: false,
      x: -36,
      y: 190,
      dir: 1,
      speed: 52,
      phase: 0,
      cooldown: 4.0,
    };

    const fx = {
      vendingFlashTimer: 0,
      catHeartTimer: 0,
      floatingHearts: [],
      vendingCans: [],
      extraBubbles: [],
      tapRipples: [],
      bubbleSeq: 1000,
    };
    simRef.current = { walkers, cyclist, fx };

    let time = 0;
    let doorOpenAmt = 0;
    let lastTs = performance.now();
    let lastBubbleSync = 0;
    let lastBubbleKey = "";
    let spawnCooldown = 2.6;

    function drawCyclist(c, night) {
      if (!c.active || !imgs.cyclist) return;
      const cx = Math.round(c.x);
      const cy = Math.round(c.y);
      const bob = Math.sin(c.phase * 2.2) > 0 ? -1 : 0;
      const drawSize = 36;

      ctx.save();
      ctx.translate(cx, cy);
      if (c.dir < 0) ctx.scale(-1, 1);

      // Subtle cobblestone ground shadow
      ctx.fillStyle = "rgba(15, 23, 42, 0.38)";
      ctx.beginPath();
      ctx.ellipse(0, -1, 13, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();

      // Warm headlamp cone at night
      if (night) {
        const beam = ctx.createLinearGradient(12, -14, 38, -9);
        beam.addColorStop(0, "rgba(254, 240, 138, 0.48)");
        beam.addColorStop(1, "rgba(254, 240, 138, 0)");
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(11, -15);
        ctx.lineTo(38, -21);
        ctx.lineTo(38, -3);
        ctx.lineTo(11, -12);
        ctx.closePath();
        ctx.fill();
      }

      // Draw crisp Retro Diffusion chibi cyclist sprite!
      ctx.drawImage(
        imgs.cyclist,
        Math.round(-drawSize / 2),
        Math.round(-drawSize + 3 + bob),
        drawSize,
        drawSize,
      );
      ctx.restore();
    }

    function step(now) {
      if (cancelled) return;
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      time += dt;

      if (fx.vendingFlashTimer > 0) fx.vendingFlashTimer = Math.max(0, fx.vendingFlashTimer - dt);
      if (fx.catHeartTimer > 0) fx.catHeartTimer = Math.max(0, fx.catHeartTimer - dt);

      for (let i = fx.floatingHearts.length - 1; i >= 0; i -= 1) {
        const h = fx.floatingHearts[i];
        h.y += h.vy * dt;
        h.x += Math.sin(time * 7 + h.phase) * 5 * dt;
        h.life -= dt;
        if (h.life <= 0) fx.floatingHearts.splice(i, 1);
      }
      for (let i = fx.vendingCans.length - 1; i >= 0; i -= 1) {
        const c = fx.vendingCans[i];
        c.vy += 120 * dt;
        c.y += c.vy * dt;
        c.x += c.vx * dt;
        if (c.y >= 173) {
          c.y = 173;
          c.vy = -Math.abs(c.vy) * 0.42;
          c.vx *= 0.72;
        }
        c.life -= dt;
        if (c.life <= 0) fx.vendingCans.splice(i, 1);
      }
      for (let i = fx.extraBubbles.length - 1; i >= 0; i -= 1) {
        const eb = fx.extraBubbles[i];
        if (eb.trackCyclist && cyclist.active) {
          eb.x = cyclist.x;
          eb.y = cyclist.y - 34;
        }
        eb.life -= dt;
        if (eb.life <= 0) fx.extraBubbles.splice(i, 1);
      }
      for (let i = fx.tapRipples.length - 1; i >= 0; i -= 1) {
        const tr = fx.tapRipples[i];
        tr.r += dt * 28;
        tr.life -= dt * 2.4;
        if (tr.life <= 0) fx.tapRipples.splice(i, 1);
      }

      const { chefLevel: lv, upgrades: upg } = metaRef.current;
      const night = modeRef.current ? modeRef.current === "night" : false;
      const season = seasonRef.current || getCurrentSeason();

      const guestAtDoor = walkers.some(
        (w) => w.state === "entering" || (w.state === "walkIn" && Math.abs(w.x - DOOR_CENTER_X) < 16),
      );
      if (openingRef.current || guestAtDoor) {
        doorOpenAmt = Math.min(1, doorOpenAmt + dt * (openingRef.current ? 4.4 : 2.9));
      } else {
        doorOpenAmt = Math.max(0, doorOpenAmt - dt * 2.4);
      }

      spawnCooldown -= dt;
      if (spawnCooldown <= 0 && walkers.length < 4) {
        spawnCooldown = 2.8 + Math.random() * 2.4;
        const fromLeft = Math.random() > 0.5;
        const roll = Math.random();
        let state = "stroll";
        let targetX = DOOR_CENTER_X;
        if (roll < 0.3) {
          state = "toMenu";
          targetX = MENU_SPOT.x + (Math.random() - 0.5) * 4;
        } else if (roll < 0.56) {
          state = "toVending";
          targetX = VENDING_SPOT.x + (Math.random() - 0.5) * 4;
        } else if (roll < 0.72) {
          state = "walkIn";
          targetX = DOOR_CENTER_X + (Math.random() - 0.5) * 6;
        } else if (roll < 0.84) {
          state = "toCat";
          targetX = CAT_SPOT.x - 4;
        }
        walkers.push({
          id: walkerSeq++,
          charId: pick(CHAR_IDS),
          x: fromLeft ? -14 : LOGICAL_W + 14,
          y: 179 + Math.random() * 6,
          state,
          dir: fromLeft ? 1 : -1,
          targetX,
          walkTimer: 0,
          pauseTimer: 0,
          bubble: "",
          bubbleTimer: 0,
          alpha: 1,
        });
      }

      if (!cyclist.active) {
        cyclist.cooldown -= dt;
        if (cyclist.cooldown <= 0) {
          cyclist.active = true;
          cyclist.dir = Math.random() > 0.5 ? 1 : -1;
          cyclist.x = cyclist.dir > 0 ? -32 : LOGICAL_W + 32;
          cyclist.speed = 44 + Math.random() * 14;
        }
      } else {
        cyclist.x += cyclist.dir * cyclist.speed * dt;
        cyclist.phase += dt * 9;
        if (cyclist.x < -40 || cyclist.x > LOGICAL_W + 40) {
          cyclist.active = false;
          cyclist.cooldown = 8.0 + Math.random() * 6.5;
        }
      }

      for (let i = walkers.length - 1; i >= 0; i -= 1) {
        const w = walkers[i];
        if (w.bubbleTimer > 0) {
          w.bubbleTimer -= dt;
          if (w.bubbleTimer <= 0) w.bubble = "";
        }
        if (w.hopTimer > 0) w.hopTimer = Math.max(0, w.hopTimer - dt);
        if (w.greetTimer > 0) {
          w.greetTimer -= dt;
          continue;
        }

        if (w.state === "toMenu" || w.state === "toVending" || w.state === "toCat") {
          w.walkTimer += dt * 6.2;
          const dx = w.targetX - w.x;
          if (Math.abs(dx) > 2.2) {
            w.dir = Math.sign(dx);
            w.x += w.dir * 27 * dt;
          } else if (w.state === "toMenu") {
            w.state = "readMenu";
            w.pauseTimer = 2.7;
            w.bubble = pick(MENU_LINES);
            w.bubbleTimer = 2.5;
          } else if (w.state === "toVending") {
            w.state = "useVending";
            w.pauseTimer = 2.5;
            w.bubble = pick(VENDING_LINES);
            w.bubbleTimer = 2.3;
            fx.vendingFlashTimer = 1.6;
          } else {
            w.state = "petCat";
            w.pauseTimer = 2.2;
            w.bubble = pick(CAT_LINES);
            w.bubbleTimer = 2.0;
            fx.catHeartTimer = 1.8;
          }
        } else if (w.state === "readMenu") {
          w.pauseTimer -= dt;
          if (w.pauseTimer <= 0) {
            if (Math.random() < 0.72) {
              w.state = "walkIn";
              w.targetX = DOOR_CENTER_X + (Math.random() - 0.5) * 6;
            } else {
              w.state = "stroll";
              w.dir = Math.random() > 0.4 ? 1 : -1;
            }
          }
        } else if (w.state === "useVending" || w.state === "petCat") {
          w.pauseTimer -= dt;
          if (w.pauseTimer <= 0) {
            w.state = Math.random() < 0.4 ? "walkIn" : "stroll";
            w.targetX = DOOR_CENTER_X;
            w.dir = -1;
          }
        } else if (w.state === "walkIn") {
          w.walkTimer += dt * 6.5;
          const dx = w.targetX - w.x;
          if (Math.abs(dx) > 2.5) {
            w.dir = Math.sign(dx);
            w.x += w.dir * 30 * dt;
          } else {
            w.state = "entering";
            if (!w.bubble && Math.random() < 0.65) {
              w.bubble = pick(ENTER_LINES);
              w.bubbleTimer = 1.15;
            }
          }
        } else if (w.state === "entering") {
          w.walkTimer += dt * 6.5;
          w.y -= 17 * dt;
          w.alpha -= dt * 1.45;
          if (w.alpha <= 0) walkers.splice(i, 1);
        } else {
          w.walkTimer += dt * 6.2;
          w.x += (w.dir || -1) * 24 * dt;
          if (w.x < -20 || w.x > LOGICAL_W + 20) {
            walkers.splice(i, 1);
          }
        }
      }

      // Sync crisp Retina DOM dialogue bubbles at ~12Hz (only triggers React update when bubbles change!)
      if (now - lastBubbleSync > 85) {
        lastBubbleSync = now;
        const walkerBubbles = walkers
          .filter((w) => w.bubble && w.alpha > 0.55)
          .slice(0, 2)
          .map((w) => ({
            id: w.id,
            text: w.bubble,
            leftPct: Math.max(16, Math.min(84, Math.round((w.x / LOGICAL_W) * 1000) / 10)),
            topPct: Math.max(12, Math.min(78, Math.round(((w.y - 34) / LOGICAL_H) * 1000) / 10)),
          }));
        const extraDOM = fx.extraBubbles.slice(-2).map((eb) => ({
          id: eb.id,
          text: eb.text,
          leftPct: Math.max(16, Math.min(84, Math.round((eb.x / LOGICAL_W) * 1000) / 10)),
          topPct: Math.max(12, Math.min(78, Math.round((eb.y / LOGICAL_H) * 1000) / 10)),
        }));
        const activeBubbles = [...walkerBubbles, ...extraDOM].slice(-3);
        const nextKey = activeBubbles.map((b) => `${b.id}:${b.text}:${b.leftPct}:${b.topPct}`).join("|");
        if (nextKey !== lastBubbleKey) {
          lastBubbleKey = nextKey;
          setBubbles(activeBubbles);
        }
      }

      for (const st of chimneySteam) {
        st.y -= dt * 6;
        st.life -= dt * 0.42;
        if (st.life <= 0) {
          st.x = 136 + Math.random() * 6;
          st.y = 16;
          st.life = 1.0;
        }
      }

      for (const p of particles) {
        p.phase += dt * 2.4;
        const vx = season === "summer" ? p.vxSeed : -7 - Math.abs(p.vxSeed);
        const vy = season === "summer" ? (p.vySeed - 6) * 0.6 : 11 + p.vySeed;
        p.x += (vx + Math.sin(p.phase) * 6) * dt;
        p.y += vy * dt;
        if (p.y > LOGICAL_H + 4) {
          p.y = -4;
          p.x = Math.random() * LOGICAL_W;
        }
        if (p.y < -6) {
          p.y = LOGICAL_H + 2;
          p.x = Math.random() * LOGICAL_W;
        }
        if (p.x < -6) p.x = LOGICAL_W + 4;
        if (p.x > LOGICAL_W + 6) p.x = -4;
      }

      // ===== RENDER =====
      ctx.imageSmoothingEnabled = false;
      const seasonPack = imgs.seasons[season] || imgs.seasons.summer;
      const bg = night
        ? seasonPack.night || imgs.seasons.summer.night
        : seasonPack.day || imgs.seasons.summer.day;
      if (bg) {
        ctx.drawImage(bg, 0, 0, bg.width, bg.height, 0, 0, LOGICAL_W, LOGICAL_H);
      } else {
        ctx.fillStyle = night ? "#141022" : "#7dd3fc";
        ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
      }

      if (!night) {
        ctx.fillStyle = "rgba(255,255,255,0.22)";
        const cx = ((time * 4.5) % (LOGICAL_W + 40)) - 20;
        ctx.fillRect(Math.round(cx), 10, 18, 3);
        ctx.fillRect(Math.round(cx + 3), 8, 11, 2);
      } else {
        for (const [sx, sy, ph] of [[24, 9, 0], [52, 6, 1.5], [174, 8, 2.7], [202, 13, 4.1]]) {
          const a = 0.35 + Math.sin(time * 2.8 + ph) * 0.35;
          ctx.fillStyle = `rgba(254, 249, 195, ${a})`;
          ctx.fillRect(sx, sy, 2, 2);
        }
      }

      for (const st of chimneySteam) {
        ctx.fillStyle = `rgba(255,255,255,${Math.max(0, st.life * 0.32)})`;
        ctx.fillRect(Math.round(st.x + Math.sin(time * 2 + st.y) * 2), Math.round(st.y), 3, 2);
      }

      // REAL PIXEL-ALIGNED SLIDING SHOJI DOORS
      if (bg && doorOpenAmt > 0.01) {
        const scaleX = bg.width / LOGICAL_W;
        const scaleY = bg.height / LOGICAL_H;
        const halfW = DOOR_W / 2;
        const slidePx = Math.round(doorOpenAmt * (halfW - 6));

        ctx.save();
        ctx.beginPath();
        ctx.rect(DOOR_X, DOOR_Y, DOOR_W, DOOR_H);
        ctx.clip();

        const interiorGrad = ctx.createLinearGradient(DOOR_X, DOOR_Y, DOOR_X, DOOR_Y + DOOR_H);
        interiorGrad.addColorStop(0, night ? "#3b1506" : "#5c2a0c");
        interiorGrad.addColorStop(0.55, night ? "#9a3412" : "#b45309");
        interiorGrad.addColorStop(1, "#271206");
        ctx.fillStyle = interiorGrad;
        ctx.fillRect(DOOR_X, DOOR_Y, DOOR_W, DOOR_H);

        ctx.fillStyle = "rgba(254, 240, 138, 0.35)";
        ctx.fillRect(DOOR_X + 10, DOOR_Y + 4, DOOR_W - 20, 10);
        ctx.fillStyle = "#d99b52";
        ctx.fillRect(DOOR_X + 4, DOOR_Y + 24, DOOR_W - 8, 4);
        ctx.fillStyle = "#78350f";
        ctx.fillRect(DOOR_X + 4, DOOR_Y + 28, DOOR_W - 8, 10);

        ctx.drawImage(
          bg,
          DOOR_X * scaleX,
          DOOR_Y * scaleY,
          halfW * scaleX,
          DOOR_H * scaleY,
          DOOR_X - slidePx,
          DOOR_Y,
          halfW,
          DOOR_H,
        );
        ctx.drawImage(
          bg,
          (DOOR_X + halfW) * scaleX,
          DOOR_Y * scaleY,
          halfW * scaleX,
          DOOR_H * scaleY,
          DOOR_X + halfW + slidePx,
          DOOR_Y,
          halfW,
          DOOR_H,
        );

        ctx.fillStyle = "rgba(15, 10, 6, 0.55)";
        ctx.fillRect(DOOR_X, DOOR_Y, DOOR_W, 2);
        ctx.restore();

        const spillGrad = ctx.createRadialGradient(
          DOOR_CENTER_X,
          DOOR_Y + DOOR_H,
          4,
          DOOR_CENTER_X,
          DOOR_Y + DOOR_H + 8,
          36 + doorOpenAmt * 22,
        );
        spillGrad.addColorStop(0, `rgba(254, 240, 138, ${0.42 * doorOpenAmt})`);
        spillGrad.addColorStop(1, "rgba(251, 191, 36, 0)");
        ctx.fillStyle = spillGrad;
        ctx.fillRect(DOOR_X - 24, DOOR_Y + DOOR_H - 6, DOOR_W + 48, 30);
      }

      if (bg) {
        const rustle = Math.round(Math.sin(time * 2.6) * (doorOpenAmt > 0.2 ? 2 : 1));
        if (rustle !== 0) {
          const sx = bg.width / LOGICAL_W;
          const sy = bg.height / LOGICAL_H;
          ctx.drawImage(bg, 70 * sx, 125 * sy, 62 * sx, 7 * sy, 70 + rustle, 125, 62, 7);
        }
      }

      if (fx.vendingFlashTimer > 0) {
        const blink = Math.floor(time * 12) % 2 === 0;
        ctx.fillStyle = blink ? "#34d399" : "#fde047";
        ctx.fillRect(175, 152, 4, 2);
        ctx.fillStyle = "#38bdf8";
        ctx.fillRect(166, 165, 5, 3);
      }

      // Dispensed pixel drink cans tumbling out of the Tokyo vending machine chute!
      for (const c of fx.vendingCans) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, c.life * 1.4));
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(Math.round(c.x) - 1, Math.round(c.y) - 1, 6, 7);
        ctx.fillStyle = c.color;
        ctx.fillRect(Math.round(c.x), Math.round(c.y), 4, 5);
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(Math.round(c.x), Math.round(c.y), 4, 1);
        ctx.restore();
      }

      // ===== 6 DISTINCT VISUAL SHOP TIERS =====
      const shopTier = getShopTier(lv);

      if (shopTier >= 2) {
        for (let bx = 28; bx <= 186; bx += 12) {
          ctx.fillStyle = (bx / 12) % 2 === 0 ? "#dc2626" : "#fef3c7";
          ctx.fillRect(bx, 102, 7, 4);
          ctx.fillRect(bx + 1, 106, 5, 2);
          ctx.fillRect(bx + 2, 108, 3, 1);
        }
        for (let bx = 30; bx <= 192; bx += 12) {
          const glow = 0.65 + Math.sin(time * 3.8 + bx) * 0.3;
          ctx.fillStyle = `rgba(253, 224, 71, ${night ? glow : glow * 0.72})`;
          ctx.fillRect(bx, 99, 3, 3);
        }
      }

      if (shopTier >= 3) {
        for (let tx = 74; tx <= 126; tx += 13) {
          ctx.fillStyle = "#fbbf24";
          ctx.fillRect(tx, 111, 2, 3);
        }
      }

      if (shopTier >= 4) {
        ctx.fillStyle = "#991b1b";
        ctx.fillRect(DOOR_X + 4, 170, DOOR_W - 8, 7);
        ctx.fillStyle = "#f59e0b";
        ctx.fillRect(DOOR_X + 4, 170, DOOR_W - 8, 1);
        ctx.fillRect(DOOR_X + 4, 176, DOOR_W - 8, 1);
        ctx.fillStyle = "rgba(251, 191, 36, 0.82)";
        ctx.fillRect(DOOR_X - 2, DOOR_Y, 2, DOOR_H);
        ctx.fillRect(DOOR_X + DOOR_W, DOOR_Y, 2, DOOR_H);
      }

      if (shopTier >= 5) {
        ctx.fillStyle = "#991b1b";
        ctx.fillRect(70, 74, 6, 18);
        ctx.fillRect(126, 74, 6, 18);
        ctx.fillStyle = "#fbbf24";
        ctx.fillRect(71, 75, 4, 1);
        ctx.fillRect(71, 90, 4, 1);
        ctx.fillRect(127, 75, 4, 1);
        ctx.fillRect(127, 90, 4, 1);
        for (const lx of [65, 133]) {
          ctx.fillStyle = "#451a03";
          ctx.fillRect(lx, 158, 5, 12);
          ctx.fillStyle = "#fde68a";
          ctx.fillRect(lx + 1, 160, 3, 5);
          ctx.fillStyle = "#f59e0b";
          ctx.fillRect(lx - 1, 157, 7, 2);
        }
      }

      if (shopTier >= 6) {
        ctx.fillStyle = "#fbbf24";
        ctx.fillRect(60, 14, 104, 2);
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(68, 13, 88, 1);
        ctx.fillStyle = "#fbbf24";
        ctx.fillRect(68, 69, 86, 2);
        for (const sx of [DOOR_CENTER_X - 14, DOOR_CENTER_X, DOOR_CENTER_X + 14]) {
          const sy = 64;
          ctx.fillStyle = "#92400e";
          ctx.fillRect(sx - 4, sy - 3, 8, 7);
          ctx.fillStyle = "#fde047";
          ctx.fillRect(sx - 1, sy - 2, 2, 5);
          ctx.fillRect(sx - 3, sy, 6, 1);
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(sx - 1, sy, 2, 1);
        }
        for (let m = 0; m < 6; m += 1) {
          const mx = 42 + ((m * 31 + Math.floor(time * 9)) % 140);
          const my = 48 + Math.round(Math.sin(time * 2.5 + m) * 14);
          ctx.fillStyle = "rgba(254, 240, 138, 0.85)";
          ctx.fillRect(mx, my, 2, 2);
        }
      }

      // ===== PURCHASED SHOP EQUIPMENT VISIBLE ON DISPLAY =====
      if (Number(upg?.belt || 0) > 0) {
        ctx.strokeStyle = "rgba(251, 191, 36, 0.85)";
        ctx.lineWidth = 1;
        ctx.strokeRect(43.5, 127.5, 22, 26);
      }
      if (Number(upg?.knife || 0) > 0 && imgs.shopKnife) {
        ctx.fillStyle = "#2b160c";
        ctx.fillRect(133, 135, 12, 12);
        ctx.drawImage(imgs.shopKnife, 133, 135, 12, 12);
      }
      if (Number(upg?.kettle || 0) > 0 && imgs.shopKettle) {
        ctx.drawImage(imgs.shopKettle, 46, 156, 13, 13);
        const steamOff = Math.round((time * 8) % 6);
        ctx.fillStyle = "rgba(255,255,255,0.65)";
        ctx.fillRect(52, 155 - steamOff, 2, 2);
      }
      if (Number(upg?.cat || 0) > 0 && imgs.shopCat) {
        const bob = Math.sin(time * 4.2) > 0 ? -1 : 0;
        ctx.drawImage(imgs.shopCat, 134, 153 + bob, 16, 16);
      }

      if (night) {
        for (let i = 0; i < REAL_LANTERNS.length; i += 1) {
          const l = REAL_LANTERNS[i];
          const pulse = 0.16 + Math.sin(time * 2.5 + i * 1.1) * 0.05;
          const g = ctx.createRadialGradient(l.x, l.y, 2, l.x, l.y, l.r);
          g.addColorStop(0, `rgba(${l.color}, ${pulse})`);
          g.addColorStop(1, `rgba(${l.color}, 0)`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2);
          ctx.fill();
        }
        const vmG = ctx.createRadialGradient(172, 150, 4, 172, 150, 26);
        vmG.addColorStop(0, "rgba(254, 249, 195, 0.16)");
        vmG.addColorStop(1, "rgba(254, 249, 195, 0)");
        ctx.fillStyle = vmG;
        ctx.beginPath();
        ctx.arc(172, 150, 26, 0, Math.PI * 2);
        ctx.fill();
      }

      if (fx.catHeartTimer > 0) {
        const hy = Math.round(166 - (1.8 - fx.catHeartTimer) * 7);
        ctx.fillStyle = "#fb7185";
        ctx.fillRect(204, hy, 2, 2);
        ctx.fillRect(207, hy, 2, 2);
        ctx.fillRect(204, hy + 2, 5, 2);
        ctx.fillRect(205, hy + 4, 3, 1);
      }

      // Interactive tap hearts bursting from the tabby cat!
      for (const h of fx.floatingHearts) {
        const hx = Math.round(h.x);
        const hy = Math.round(h.y);
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, h.life));
        ctx.fillStyle = "#fb7185";
        ctx.fillRect(hx - 2, hy, 2, 2);
        ctx.fillRect(hx + 1, hy, 2, 2);
        ctx.fillRect(hx - 2, hy + 2, 5, 2);
        ctx.fillRect(hx - 1, hy + 4, 3, 1);
        ctx.fillStyle = "#ffe4e6";
        ctx.fillRect(hx - 1, hy + 1, 1, 1);
        ctx.restore();
      }

      // Draw Guests Walking, Checking Menu, Buying Drinks & Entering!
      const sortedWalkers = [...walkers].sort((a, b) => a.y - b.y);
      for (const w of sortedWalkers) {
        const sheet = imgs.chars[w.charId];
        if (!sheet) continue;
        const isPaused = w.greetTimer > 0 || w.state === "readMenu" || w.state === "useVending" || w.state === "petCat";
        const col = isPaused ? 1 : Math.floor(w.walkTimer) % 4;
        let row = 1;
        if (w.greetTimer > 0) row = 2; // Turn to face the player warmly when tapped!
        else if (w.state === "entering" || w.state === "readMenu" || w.state === "useVending") row = 0;
        else if (w.state === "petCat") row = 1;
        else row = (w.dir || -1) > 0 ? 1 : 3;

        const hopOff = w.hopTimer > 0 ? Math.sin((w.hopTimer / 0.45) * Math.PI) * 5.5 : 0;
        const bob = (isPaused ? 0 : Math.abs(Math.sin(w.walkTimer * Math.PI * 0.5)) * 1.2) + hopOff;
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, w.alpha));
        ctx.fillStyle = "rgba(15, 23, 42, 0.42)";
        ctx.beginPath();
        ctx.ellipse(Math.round(w.x), Math.round(w.y - 1), 7, 2.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.drawImage(
          sheet,
          col * FRAME_SIZE,
          row * FRAME_SIZE,
          FRAME_SIZE,
          FRAME_SIZE,
          Math.round(w.x - 16),
          Math.round(w.y - 31 - bob),
          32,
          32,
        );
        ctx.restore();
      }

      // Real Retro Diffusion chibi cyclist riding past!
      drawCyclist(cyclist, night);

      // Seasonal Weather Overlay
      for (const p of particles) {
        if (season === "winter") {
          ctx.fillStyle = "rgba(255,255,255,0.85)";
          ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
        } else if (season === "spring") {
          ctx.fillStyle = "rgba(251,182,206,0.9)";
          ctx.fillRect(Math.round(p.x), Math.round(p.y), 3, 2);
          ctx.fillStyle = "rgba(253,230,238,0.95)";
          ctx.fillRect(Math.round(p.x) + 1, Math.round(p.y) + 1, 2, 1);
        } else if (season === "summer") {
          const glow = 0.4 + Math.sin(p.phase * 1.5) * 0.4;
          ctx.fillStyle = `rgba(253,224,71,${glow})`;
          ctx.fillRect(Math.round(p.x), Math.round(p.y), 2, 2);
        } else {
          ctx.fillStyle = p.phase > 3 ? "rgba(234,88,12,0.88)" : "rgba(217,119,6,0.88)";
          ctx.fillRect(Math.round(p.x), Math.round(p.y), 3, 2);
        }
      }

      // Subtle interactive tap feedback rings
      for (const tr of fx.tapRipples) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, tr.life * 0.8);
        ctx.strokeStyle = tr.color || "#fef08a";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(Math.round(tr.x), Math.round(tr.y), tr.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      rafId = window.requestAnimationFrame(step);
    }

    rafId = window.requestAnimationFrame(step);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  function handleStorefrontClick(e) {
    const canvas = canvasRef.current;
    const sim = simRef.current;
    if (!canvas || !sim) {
      onEnterRestaurant?.();
      return;
    }

    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      onEnterRestaurant?.();
      return;
    }

    // Account for objectFit: "contain" letterboxing so coordinates match 224x192 pixel-for-pixel!
    const canvasAspect = LOGICAL_W / LOGICAL_H;
    const rectAspect = rect.width / rect.height;
    let drawW = rect.width;
    let drawH = rect.height;
    let offsetX = 0;
    let offsetY = 0;
    if (rectAspect > canvasAspect) {
      drawW = rect.height * canvasAspect;
      offsetX = (rect.width - drawW) / 2;
    } else {
      drawH = rect.width / canvasAspect;
      offsetY = (rect.height - drawH) / 2;
    }

    const lx = ((e.clientX - rect.left - offsetX) / drawW) * LOGICAL_W;
    const ly = ((e.clientY - rect.top - offsetY) / drawH) * LOGICAL_H;
    const { sfxOff: muted } = metaRef.current;
    const { walkers, cyclist, fx } = sim;

    // 1. Passing Tokyo Cyclist -> bicycle bell chirin-chirin!
    if (cyclist.active && Math.hypot(lx - cyclist.x, ly - (cyclist.y - 16)) < 24) {
      e.stopPropagation();
      hapticTap();
      unlockAudio();
      if (!muted) playBikeBellSfx();
      fx.tapRipples.push({ x: cyclist.x, y: cyclist.y - 14, r: 3, life: 0.7, color: "#38bdf8" });
      fx.extraBubbles.push({
        id: fx.bubbleSeq++,
        text: pick(CYCLIST_TAP_LINES),
        x: cyclist.x,
        y: cyclist.y - 34,
        life: 2.1,
        trackCyclist: true,
      });
      return;
    }

    // 2. Walking Regular -> pauses, faces you, hops, greets with baked Japanese voice!
    let tappedWalker = null;
    let bestDist = 22;
    for (const w of walkers) {
      if (w.alpha < 0.5) continue;
      const d = Math.hypot(lx - w.x, ly - (w.y - 15));
      if (d < bestDist) {
        bestDist = d;
        tappedWalker = w;
      }
    }
    if (tappedWalker) {
      e.stopPropagation();
      hapticTap();
      unlockAudio();
      tappedWalker.greetTimer = 1.95;
      tappedWalker.hopTimer = 0.45;
      tappedWalker.bubble = pick(CHAR_GREET_LINES[tappedWalker.charId] || ENTER_LINES);
      tappedWalker.bubbleTimer = 2.3;
      fx.tapRipples.push({ x: tappedWalker.x, y: tappedWalker.y - 14, r: 3, life: 0.7, color: "#fde047" });
      if (!muted) playCustomerReactionVoice(tappedWalker.charId, "happy");
      return;
    }

    // 3. Tabby Cat (bottom-right alley) -> meow + burst of 3 pixel hearts!
    if (lx >= 184 && lx <= 224 && ly >= 148 && ly <= 192) {
      e.stopPropagation();
      hapticTap();
      unlockAudio();
      if (!muted) playCatMeowSfx();
      fx.catHeartTimer = 1.8;
      fx.tapRipples.push({ x: 205, y: 170, r: 3, life: 0.7, color: "#fb7185" });
      for (let k = 0; k < 3; k += 1) {
        fx.floatingHearts.push({
          x: 202 + (k - 1) * 5,
          y: 162 - k * 3,
          vy: -15 - k * 4,
          phase: k * 1.4,
          life: 1.5 + k * 0.25,
        });
      }
      fx.extraBubbles.push({
        id: fx.bubbleSeq++,
        text: pick(CAT_TAP_LINES),
        x: 194,
        y: 148,
        life: 2.2,
      });
      return;
    }

    // 4. Tokyo Vending Machine (right side of storefront) -> clunk + dispense pixel drink can!
    if (lx >= 148 && lx <= 192 && ly >= 118 && ly <= 182) {
      e.stopPropagation();
      hapticTap();
      unlockAudio();
      if (!muted) playVendingClunkSfx();
      fx.vendingFlashTimer = 2.1;
      const drink = pick(VENDING_TAP_DRINKS);
      fx.tapRipples.push({ x: 171, y: 154, r: 3, life: 0.7, color: "#34d399" });
      fx.vendingCans.push({
        x: 168,
        y: 162,
        vx: (Math.random() - 0.5) * 18,
        vy: -24,
        color: drink.color,
        life: 2.3,
      });
      fx.extraBubbles.push({
        id: fx.bubbleSeq++,
        text: drink.label,
        x: 170,
        y: 120,
        life: 2.3,
      });
      return;
    }

    // 5. Wooden A-Frame Menu Board (left of door) -> reveals today's sushi special!
    if (lx >= 38 && lx <= 68 && ly >= 144 && ly <= 182) {
      e.stopPropagation();
      hapticTap();
      unlockAudio();
      if (!muted) playKeyTapSfx();
      fx.tapRipples.push({ x: 56, y: 164, r: 3, life: 0.7, color: "#fbbf24" });
      fx.extraBubbles.push({
        id: fx.bubbleSeq++,
        text: pick(MENU_BOARD_LINES),
        x: 62,
        y: 140,
        life: 2.2,
      });
      return;
    }

    // 6. ONLY the Sliding Shoji Door / Noren opens the shop (never accidental launches when interacting!)
    if (lx >= 68 && lx <= 134 && ly >= 110 && ly <= 176) {
      hapticTap();
      onEnterRestaurant?.();
      return;
    }

    // Gentle hint ripple when tapping background sky/roof outside interactive zones
    fx.tapRipples.push({ x: lx, y: ly, r: 2, life: 0.45, color: "rgba(255,255,255,0.45)" });
  }

  const currentShopTier = getShopTier(chefLevel);
  const signStylesByTier = {
    // Tier 1 (Lv.1-5): Tatty crooked hand-painted plywood board with tape
    1: {
      background: "linear-gradient(135deg, #8b6a46 0%, #735334 55%, #5c3f24 100%)",
      border: "1.5px dashed rgba(41, 24, 12, 0.78)",
      color: "#2b190c",
      transform: "translateX(-50%) rotate(-2.2deg)",
      boxShadow: "0 2px 6px rgba(0,0,0,0.45), inset 0 0 6px rgba(0,0,0,0.28)",
      textShadow: "none",
      padding: "2px 8px",
      borderRadius: "2px",
    },
    // Tier 2 (Lv.6-11): Straightened warm cedar izakaya plank with bold ink
    2: {
      background: "linear-gradient(180deg, #9a6332 0%, #784820 100%)",
      border: "1.5px solid #451a03",
      color: "#fef3c7",
      transform: "translateX(-50%)",
      boxShadow: "0 3px 8px rgba(0,0,0,0.48), inset 0 1px 0 rgba(254,243,199,0.25)",
      textShadow: "0 1px 1px rgba(0,0,0,0.55)",
      padding: "2px 10px",
      borderRadius: "4px",
    },
    // Tier 3 (Lv.12-19): Glowing Tokyo amber-crimson neon lightbox
    3: {
      background: "linear-gradient(180deg, #27130c 0%, #1c0c09 100%)",
      border: "1.5px solid #f59e0b",
      color: "#fef08a",
      transform: "translateX(-50%)",
      boxShadow: "0 0 14px rgba(245,158,11,0.65), inset 0 0 8px rgba(239,68,68,0.35)",
      textShadow: "0 0 7px rgba(251,191,36,0.9), 0 0 2px #f97316",
      padding: "2px 11px",
      borderRadius: "5px",
    },
    // Tier 4 (Lv.20-29): Lacquered indigo & carved hinoki gold kanban
    4: {
      background: "linear-gradient(180deg, #1e293b 0%, #0f172a 100%)",
      border: "1.5px solid #fbbf24",
      color: "#fde68a",
      transform: "translateX(-50%)",
      boxShadow: "0 0 14px rgba(56,189,248,0.4), 0 3px 10px rgba(0,0,0,0.55)",
      textShadow: "0 1px 4px rgba(251,191,36,0.6)",
      padding: "2px 12px",
      borderRadius: "6px",
    },
    // Tier 5 (Lv.30-41): Polished Ginza obsidian lacquer & gold leaf plaque
    5: {
      background: "linear-gradient(180deg, #171316 0%, #09080a 100%)",
      border: "2px solid #f59e0b",
      color: "#fef08a",
      transform: "translateX(-50%)",
      boxShadow: "0 0 18px rgba(245,158,11,0.55), inset 0 0 0 1px rgba(254,240,138,0.45)",
      textShadow: "0 0 8px rgba(254,240,138,0.75)",
      padding: "3px 13px",
      borderRadius: "6px",
    },
    // Tier 6 (Lv.42+): Imperial three-star gold-crested grand kanban
    6: {
      background: "linear-gradient(135deg, #451a03 0%, #1c0f06 50%, #451a03 100%)",
      border: "2px solid #fde047",
      color: "#fef9c3",
      transform: "translateX(-50%)",
      boxShadow: "0 0 22px rgba(250,204,21,0.8), inset 0 0 10px rgba(251,191,36,0.35)",
      textShadow: "0 0 10px rgba(254,240,138,0.95)",
      padding: "3px 14px",
      borderRadius: "7px",
    },
  };
  const signStyle = signStylesByTier[currentShopTier] || signStylesByTier[1];

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label="Tap door to enter Kaiten Kotoba, or tap the cat, vending machine, or regulars"
      onClick={handleStorefrontClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onEnterRestaurant?.();
        }
      }}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        overflow: "hidden",
        background: "#0f172a",
        cursor: "pointer",
        userSelect: "none",
        WebkitTapHighlightColor: "transparent",
      }}
    >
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
          objectPosition: "center center",
        }}
      />

      {/* Progressive Japanese Restaurant Kanban Signboard (`回転ことば`) — evolves from tatty plywood (Tier 1) to imperial gold (Tier 6)! */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          left: "45.5%",
          top: "38.5%",
          zIndex: 2,
          pointerEvents: "none",
          display: "inline-flex",
          alignItems: "center",
          gap: "4px",
          fontFamily: 'var(--font-kotonoha-jp), "Yuji Boku", "Hiragino Mincho ProN", serif',
          fontSize: currentShopTier >= 5 ? "12.5px" : "11.5px",
          letterSpacing: "0.08em",
          lineHeight: 1.15,
          whiteSpace: "nowrap",
          ...signStyle,
        }}
      >
        {currentShopTier >= 6 && <span style={{ fontSize: "8px", color: "#fde047" }}>★</span>}
        <span>回転ことば</span>
        {currentShopTier >= 2 && currentShopTier < 6 && (
          <span
            style={{
              fontSize: "7.5px",
              lineHeight: 1,
              padding: "1px 2px",
              borderRadius: "2px",
              border: "1px solid #ef4444",
              color: "#fca5a5",
            }}
          >
            寿
          </span>
        )}
        {currentShopTier >= 6 && <span style={{ fontSize: "8px", color: "#fde047" }}>★</span>}
      </div>

      {/* Crisp Retina DOM Dialogue Bubbles (Zero low-res pixel blur!) */}
      {bubbles.map((b) => (
        <div
          key={b.id}
          style={{
            position: "absolute",
            left: `${b.leftPct}%`,
            top: `${b.topPct}%`,
            transform: "translate(-50%, -100%)",
            padding: "3px 8px",
            borderRadius: "999px",
            background: "rgba(255, 251, 235, 0.96)",
            border: "1.5px solid rgba(15, 23, 42, 0.85)",
            color: "#0f172a",
            fontSize: "10.5px",
            fontWeight: 800,
            lineHeight: 1.25,
            whiteSpace: "nowrap",
            boxShadow: "0 3px 10px rgba(0, 0, 0, 0.28)",
            pointerEvents: "none",
            transition: "left 85ms linear, top 85ms linear",
            zIndex: 3,
          }}
        >
          {b.text}
          <span
            aria-hidden="true"
            style={{
              position: "absolute",
              left: "50%",
              bottom: "-4px",
              width: "6px",
              height: "6px",
              background: "rgba(255, 251, 235, 0.96)",
              borderRight: "1.5px solid rgba(15, 23, 42, 0.85)",
              borderBottom: "1.5px solid rgba(15, 23, 42, 0.85)",
              transform: "translateX(-50%) rotate(45deg)",
            }}
          />
        </div>
      ))}
    </div>
  );
}
