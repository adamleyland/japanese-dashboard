"use client";

import { useEffect, useRef } from "react";

// Pixel-Locked 4-Season Day/Night Animated Tokyo Sushi Shop Diorama (224x192 native pixel art)
// All 8 seasonal/time exteriors share identical static building geometry so switching seasons
// or day/night NEVER shifts or resizes the shop.
// Includes: real sliding shoji doors, noren breeze, 6 visual shop tiers + purchased gear on display,
// lively pedestrians who inspect the menu, buy drinks from the vending machine, pet the shop cat,
// speak in crisp Japanese dialogue bubbles, plus a Tokyo cyclist riding past!

const LOGICAL_W = 224;
const LOGICAL_H = 192;
const FRAME_SIZE = 48;

// Exact locked pixel bounds on the 224x192 exterior geometry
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

// Real lantern centers painted on all 8 pixel-locked exteriors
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
}) {
  const canvasRef = useRef(null);
  const modeRef = useRef(forceMode);
  const seasonRef = useRef(forceSeason || getCurrentSeason());
  const openingRef = useRef(opening);
  const metaRef = useRef({ chefLevel, upgrades });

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
    metaRef.current = { chefLevel, upgrades };
  }, [chefLevel, upgrades]);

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
      ...CHAR_IDS.map((id) =>
        loadImage(`/sprites/kaiten/chibi/${id}-sheet.png`).then((i) => { imgs.chars[id] = i; }),
      ),
    ]).catch(() => {});

    // Seasonal weather particles
    const particles = Array.from({ length: 24 }, (_, i) => ({
      x: (i * 23) % LOGICAL_W,
      y: (i * 19) % LOGICAL_H,
      vxSeed: (Math.random() - 0.5) * 8,
      vySeed: Math.random() * 12,
      size: i % 2 === 0 ? 2 : 3,
      phase: Math.random() * Math.PI * 2,
    }));

    // Subtle kitchen steam wisps drifting above the roof
    const chimneySteam = [
      { x: 138, y: 14, life: 0.4 },
      { x: 140, y: 8, life: 0.9 },
    ];

    // Lively street cast with rich mini-behaviors right on load!
    const walkers = [
      {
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

    // Passing Tokyo mamachari cyclist!
    const cyclist = {
      active: false,
      x: -28,
      y: 189,
      dir: 1,
      speed: 54,
      wheelPhase: 0,
      jacketColor: "#e11d48",
      bikeColor: "#38bdf8",
      cooldown: 4.5,
    };

    let vendingFlashTimer = 0;
    let catHeartTimer = 0;
    let time = 0;
    let doorOpenAmt = 0;
    let lastTs = performance.now();
    let spawnCooldown = 2.6;

    function drawSpeechBubble(x, y, text) {
      if (!text) return;
      ctx.save();
      ctx.font = "bold 7.5px -apple-system, BlinkMacSystemFont, sans-serif";
      const metrics = ctx.measureText(text);
      const padX = 4;
      const bw = Math.min(82, Math.max(24, Math.ceil(metrics.width) + padX * 2));
      const bh = 12;
      const bx = Math.max(3, Math.min(LOGICAL_W - bw - 3, Math.round(x - bw / 2)));
      const by = Math.max(6, Math.round(y - bh - 3));

      // Crisp cream-white pixel speech bubble with dark outline
      ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
      ctx.fillRect(bx - 1, by, bw + 2, bh);
      ctx.fillRect(bx, by - 1, bw, bh + 2);
      ctx.fillStyle = "#fffbeb";
      ctx.fillRect(bx, by, bw, bh);

      // Tiny downward pointer tail
      const tailX = Math.max(bx + 4, Math.min(bx + bw - 5, Math.round(x)));
      ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
      ctx.fillRect(tailX - 1, by + bh, 3, 3);
      ctx.fillStyle = "#fffbeb";
      ctx.fillRect(tailX, by + bh, 1, 2);

      // Text
      ctx.fillStyle = "#1e1b2e";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, bx + bw / 2, by + bh / 2 + 0.5);
      ctx.restore();
    }

    function drawCyclist(c, night) {
      if (!c.active) return;
      const cx = Math.round(c.x);
      const cy = Math.round(c.y);
      const dir = c.dir;
      const bob = Math.sin(c.wheelPhase * 2) > 0 ? -1 : 0;

      ctx.save();
      ctx.translate(cx, cy);
      if (dir < 0) ctx.scale(-1, 1);

      // Ground shadow
      ctx.fillStyle = "rgba(15, 23, 42, 0.38)";
      ctx.fillRect(-11, -1, 22, 3);

      // Night headlamp cone!
      if (night) {
        const beam = ctx.createLinearGradient(8, -10, 32, -6);
        beam.addColorStop(0, "rgba(254, 240, 138, 0.5)");
        beam.addColorStop(1, "rgba(254, 240, 138, 0)");
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(8, -11);
        ctx.lineTo(32, -16);
        ctx.lineTo(32, -2);
        ctx.lineTo(8, -9);
        ctx.closePath();
        ctx.fill();
      }

      // Rear & front wheels with spinning spokes
      const spoke = Math.floor(c.wheelPhase) % 2;
      for (const wx of [-7, 7]) {
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(wx - 3, -7, 7, 7);
        ctx.fillStyle = "#cbd5e1";
        ctx.fillRect(wx - 2, -6, 5, 5);
        ctx.fillStyle = "#334155";
        if (spoke === 0) {
          ctx.fillRect(wx, -6, 1, 5);
          ctx.fillRect(wx - 2, -4, 5, 1);
        } else {
          ctx.fillRect(wx - 1, -5, 1, 1);
          ctx.fillRect(wx + 1, -3, 1, 1);
          ctx.fillRect(wx + 1, -5, 1, 1);
          ctx.fillRect(wx - 1, -3, 1, 1);
        }
      }

      // Mamachari bicycle frame + front basket
      ctx.fillStyle = c.bikeColor;
      ctx.fillRect(-7, -8, 12, 2);
      ctx.fillRect(-2, -12, 2, 5);
      ctx.fillRect(4, -13, 2, 7);
      // Handlebars & basket
      ctx.fillStyle = "#e2e8f0";
      ctx.fillRect(3, -14, 4, 1);
      ctx.fillStyle = "#b45309";
      ctx.fillRect(7, -12, 4, 4);
      ctx.fillStyle = "#fde68a";
      ctx.fillRect(8, -11, 2, 2); // Grocery baguette/bag in basket!

      // Rider body, head & fluttering scarf
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(-4, -12 + bob, 4, 5); // Legs
      ctx.fillStyle = c.jacketColor;
      ctx.fillRect(-5, -18 + bob, 6, 7); // Jacket
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(-9, -17 + bob + (spoke ? 1 : 0), 4, 2); // Fluttering scarf!
      ctx.fillStyle = "#fed7aa";
      ctx.fillRect(-4, -22 + bob, 5, 4); // Face
      ctx.fillStyle = "#1e1b2e";
      ctx.fillRect(-5, -23 + bob, 6, 2); // Hair / helmet
      // Arm reaching to handlebars
      ctx.fillStyle = c.jacketColor;
      ctx.fillRect(0, -16 + bob, 4, 2);

      ctx.restore();
    }

    function step(now) {
      if (cancelled) return;
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      time += dt;

      if (vendingFlashTimer > 0) vendingFlashTimer = Math.max(0, vendingFlashTimer - dt);
      if (catHeartTimer > 0) catHeartTimer = Math.max(0, catHeartTimer - dt);

      const { chefLevel: lv, upgrades: upg } = metaRef.current;
      const night = modeRef.current ? modeRef.current === "night" : false;
      const season = seasonRef.current || getCurrentSeason();

      // Slide shoji doors open when tapping to play OR when a street guest enters
      const guestAtDoor = walkers.some(
        (w) => w.state === "entering" || (w.state === "walkIn" && Math.abs(w.x - DOOR_CENTER_X) < 16),
      );
      if (openingRef.current || guestAtDoor) {
        doorOpenAmt = Math.min(1, doorOpenAmt + dt * (openingRef.current ? 4.4 : 2.9));
      } else {
        doorOpenAmt = Math.max(0, doorOpenAmt - dt * 2.4);
      }

      // Periodically spawn new street characters with varied behaviors!
      spawnCooldown -= dt;
      if (spawnCooldown <= 0 && walkers.length < 4) {
        spawnCooldown = 2.8 + Math.random() * 2.4;
        const fromLeft = Math.random() > 0.5;
        const roll = Math.random();
        let state = "stroll";
        let targetX = DOOR_CENTER_X;
        if (roll < 0.30) {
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

      // Update cyclist
      if (!cyclist.active) {
        cyclist.cooldown -= dt;
        if (cyclist.cooldown <= 0) {
          cyclist.active = true;
          cyclist.dir = Math.random() > 0.5 ? 1 : -1;
          cyclist.x = cyclist.dir > 0 ? -24 : LOGICAL_W + 24;
          cyclist.speed = 46 + Math.random() * 18;
          cyclist.jacketColor = pick(["#e11d48", "#2563eb", "#059669", "#d97706", "#7c3aed"]);
          cyclist.bikeColor = pick(["#38bdf8", "#f43f5e", "#facc15", "#e2e8f0"]);
        }
      } else {
        cyclist.x += cyclist.dir * cyclist.speed * dt;
        cyclist.wheelPhase += dt * 10;
        if (cyclist.x < -34 || cyclist.x > LOGICAL_W + 34) {
          cyclist.active = false;
          cyclist.cooldown = 7.5 + Math.random() * 6.5;
        }
      }

      // Update pedestrians & mini-behaviors
      for (let i = walkers.length - 1; i >= 0; i -= 1) {
        const w = walkers[i];
        if (w.bubbleTimer > 0) {
          w.bubbleTimer -= dt;
          if (w.bubbleTimer <= 0) w.bubble = "";
        }

        if (w.state === "toMenu" || w.state === "toVending" || w.state === "toCat") {
          w.walkTimer += dt * 6.2;
          const dx = w.targetX - w.x;
          if (Math.abs(dx) > 2.2) {
            w.dir = Math.sign(dx);
            w.x += w.dir * 27 * dt;
          } else if (w.state === "toMenu") {
            w.state = "readMenu";
            w.pauseTimer = 2.6;
            w.bubble = pick(MENU_LINES);
            w.bubbleTimer = 2.4;
          } else if (w.state === "toVending") {
            w.state = "useVending";
            w.pauseTimer = 2.4;
            w.bubble = pick(VENDING_LINES);
            w.bubbleTimer = 2.2;
            vendingFlashTimer = 1.6;
          } else {
            w.state = "petCat";
            w.pauseTimer = 2.1;
            w.bubble = pick(CAT_LINES);
            w.bubbleTimer = 2.0;
            catHeartTimer = 1.8;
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
              w.bubbleTimer = 1.1;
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

      // Update kitchen steam wisps
      for (const st of chimneySteam) {
        st.y -= dt * 6;
        st.life -= dt * 0.42;
        if (st.life <= 0) {
          st.x = 136 + Math.random() * 6;
          st.y = 16;
          st.life = 1.0;
        }
      }

      // Update seasonal weather particles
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

      // Subtle drifting daytime clouds OR twinkling night stars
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

      // Subtle warm kitchen steam wisps rising above the roof tiles
      for (const st of chimneySteam) {
        ctx.fillStyle = `rgba(255,255,255,${Math.max(0, st.life * 0.32)})`;
        ctx.fillRect(Math.round(st.x + Math.sin(time * 2 + st.y) * 2), Math.round(st.y), 3, 2);
      }

      // REAL PIXEL-ALIGNED SLIDING SHOJI DOORS (slices the exact door panels from bg!)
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

      // Subtle living breeze rustle on the bottom edge of the real おし寿司 noren curtains
      if (bg) {
        const rustle = Math.round(Math.sin(time * 2.6) * (doorOpenAmt > 0.2 ? 2 : 1));
        if (rustle !== 0) {
          const sx = bg.width / LOGICAL_W;
          const sy = bg.height / LOGICAL_H;
          ctx.drawImage(bg, 70 * sx, 125 * sy, 62 * sx, 7 * sy, 70 + rustle, 125, 62, 7);
        }
      }

      // Vending machine active dispense LED blink + falling drink can!
      if (vendingFlashTimer > 0) {
        const blink = Math.floor(time * 12) % 2 === 0;
        ctx.fillStyle = blink ? "#34d399" : "#fde047";
        ctx.fillRect(175, 152, 4, 2);
        ctx.fillStyle = "#38bdf8";
        ctx.fillRect(166, 165, 5, 3); // Chilled can in pickup tray!
      }

      // ===== 6 DISTINCT VISUAL SHOP TIERS ON THE DISPLAY SCREEN =====
      const shopTier = getShopTier(lv);

      // TIER 2 (Lv.6+ · Lantern Izakaya): Warm eaves bulb garland + festive red/cream bunting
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

      // TIER 3 (Lv.12+ · Neon Sushi Bar): Glowing kanji neon plaque + golden noren tassels!
      if (shopTier >= 3) {
        if (imgs.neonSign) {
          ctx.fillStyle = "#2b160c";
          ctx.fillRect(Math.round(DOOR_CENTER_X - 24), 74, 48, 20);
          ctx.strokeStyle = "#f59e0b";
          ctx.lineWidth = 1;
          ctx.strokeRect(Math.round(DOOR_CENTER_X - 23.5), 74.5, 47, 19);
          ctx.drawImage(imgs.neonSign, Math.round(DOOR_CENTER_X - 20), 74, 40, 20);
        }
        // Gold ornamental tassels along top of the noren rail
        for (let tx = 74; tx <= 126; tx += 13) {
          ctx.fillStyle = "#fbbf24";
          ctx.fillRect(tx, 111, 2, 3);
        }
      }

      // TIER 4 (Lv.20+ · Koi Aquarium Bar): Crimson-gold welcome carpet & golden doorway trim!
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

      // TIER 5 (Lv.30+ · Ginza Flagship): Imperial vermilion & gold balcony banners + twin glowing garden lanterns!
      if (shopTier >= 5) {
        // Vermilion & gold ceremonial balcony banner panels
        ctx.fillStyle = "#991b1b";
        ctx.fillRect(70, 74, 6, 18);
        ctx.fillRect(126, 74, 6, 18);
        ctx.fillStyle = "#fbbf24";
        ctx.fillRect(71, 75, 4, 1);
        ctx.fillRect(71, 90, 4, 1);
        ctx.fillRect(127, 75, 4, 1);
        ctx.fillRect(127, 90, 4, 1);
        // Twin traditional wooden & glowing paper pillar lanterns flanking the porch!
        for (const lx of [65, 133]) {
          ctx.fillStyle = "#451a03";
          ctx.fillRect(lx, 158, 5, 12);
          ctx.fillStyle = "#fde68a";
          ctx.fillRect(lx + 1, 160, 3, 5);
          ctx.fillStyle = "#f59e0b";
          ctx.fillRect(lx - 1, 157, 7, 2);
        }
      }

      // TIER 6 (Lv.42+ · Three-Star Omakase): Gold roof ridge trim + 3 glowing Michelin Gold Stars + golden motes!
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

      // ===== PURCHASED SHOP EQUIPMENT VISIBLE ON THE DISPLAY SCREEN =====
      if (Number(upg?.belt || 0) > 0) {
        // Golden storefront window trim
        ctx.strokeStyle = "rgba(251, 191, 36, 0.85)";
        ctx.lineWidth = 1;
        ctx.strokeRect(43.5, 127.5, 22, 26);
      }
      if (Number(upg?.knife || 0) > 0 && imgs.shopKnife) {
        // Mounted master Yanagiba crest on right wooden wall plaque
        ctx.fillStyle = "#2b160c";
        ctx.fillRect(133, 135, 12, 12);
        ctx.drawImage(imgs.shopKnife, 133, 135, 12, 12);
      }
      if (Number(upg?.kettle || 0) > 0 && imgs.shopKettle) {
        // Steaming tea kettle on tiny wooden porch stand
        ctx.drawImage(imgs.shopKettle, 46, 156, 13, 13);
        const steamOff = Math.round((time * 8) % 6);
        ctx.fillStyle = "rgba(255,255,255,0.65)";
        ctx.fillRect(52, 155 - steamOff, 2, 2);
      }
      if (Number(upg?.cat || 0) > 0 && imgs.shopCat) {
        const bob = Math.sin(time * 4.2) > 0 ? -1 : 0;
        ctx.drawImage(imgs.shopCat, 134, 153 + bob, 16, 16);
      }

      // Living warm pulse glow over the REAL lanterns & vending machine at night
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

      // Cute floating heart above the shop tabby cat when petted!
      if (catHeartTimer > 0) {
        const hy = Math.round(166 - (1.8 - catHeartTimer) * 7);
        ctx.fillStyle = "#fb7185";
        ctx.fillRect(204, hy, 2, 2);
        ctx.fillRect(207, hy, 2, 2);
        ctx.fillRect(204, hy + 2, 5, 2);
        ctx.fillRect(205, hy + 4, 3, 1);
      }

      // Draw Guests Walking, Checking Menu, Buying Drinks & Entering!
      const sortedWalkers = [...walkers].sort((a, b) => a.y - b.y);
      for (const w of sortedWalkers) {
        const sheet = imgs.chars[w.charId];
        if (!sheet) continue;
        const isPaused = w.state === "readMenu" || w.state === "useVending" || w.state === "petCat";
        const col = isPaused ? 1 : Math.floor(w.walkTimer) % 4;
        let row = 1;
        if (w.state === "entering" || w.state === "readMenu" || w.state === "useVending") row = 0; // Facing UP
        else if (w.state === "petCat") row = 1; // Facing RIGHT toward cat
        else row = (w.dir || -1) > 0 ? 1 : 3;

        const bob = isPaused ? 0 : Math.abs(Math.sin(w.walkTimer * Math.PI * 0.5)) * 1.2;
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

      // Passing Tokyo cyclist in foreground cobblestone lane!
      drawCyclist(cyclist, night);

      // Draw crisp Japanese dialogue bubbles above characters (always on top of sprites!)
      for (const w of sortedWalkers) {
        if (w.bubble && w.alpha > 0.5) {
          drawSpeechBubble(w.x, w.y - 31, w.bubble);
        }
      }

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

      rafId = window.requestAnimationFrame(step);
    }

    rafId = window.requestAnimationFrame(step);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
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
        background: "#0f172a",
      }}
    />
  );
}
