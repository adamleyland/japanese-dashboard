"use client";

import { useEffect, useRef } from "react";

// Cohesive Day/Night Animated Tokyo Sushi Shop Exterior (224x192 native pixel art)
// Uses pixel-matched exterior-day.png & exterior-night.png so Day & Night are the EXACT same restaurant,
// with real pixel-aligned sliding shoji doors, noren breeze, real-lantern glow pulses,
// visual progression upgrades, lively pedestrians, and seasonal weather particles.

const LOGICAL_W = 224;
const LOGICAL_H = 192;
const FRAME_SIZE = 48;

// Exact pixel bounds of the sliding shoji doors under the おし寿司 noren (224x192 native coords)
const DOOR_X = 72;
const DOOR_Y = 131;
const DOOR_W = 58;
const DOOR_H = 38;
const DOOR_CENTER_X = DOOR_X + DOOR_W / 2; // 101

const CHAR_IDS = ["salaryman", "shiba", "gamer", "granny", "sumo", "vip"];

// Real lantern centers painted on both exterior-day.png and exterior-night.png
const REAL_LANTERNS = [
  { x: 163, y: 60, r: 22, color: "251, 191, 36" }, // Upper balcony すし lantern
  { x: 147, y: 121, r: 24, color: "249, 115, 22" }, // Big front red すし lantern
  { x: 55, y: 118, r: 16, color: "239, 68, 68" }, // Left front lantern
  { x: 33, y: 118, r: 14, color: "239, 68, 68" }, // Far left lantern
  { x: 198, y: 118, r: 14, color: "239, 68, 68" }, // Far right lantern
];

export function getCurrentSeason(date = new Date()) {
  const m = date.getMonth(); // 0=Jan .. 11=Dec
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
      ...CHAR_IDS.map((id) =>
        loadImage(`/sprites/kaiten/chibi/${id}-sheet.png`).then((i) => { imgs.chars[id] = i; }),
      ),
    ]).catch(() => {});

    // Seasonal weather particles (dynamically adapt to active season!)
    const particles = Array.from({ length: 24 }, (_, i) => ({
      x: (i * 23) % LOGICAL_W,
      y: (i * 19) % LOGICAL_H,
      vxSeed: (Math.random() - 0.5) * 8,
      vySeed: Math.random() * 12,
      size: i % 2 === 0 ? 2 : 3,
      phase: Math.random() * Math.PI * 2,
    }));

    // Pedestrians already strolling along the cobblestone street & walking into the sliding door!
    const walkers = [
      { charId: "salaryman", x: 34, y: 181, state: "walkIn", targetX: DOOR_CENTER_X, walkTimer: 0, alpha: 1 },
      { charId: "shiba", x: 182, y: 185, state: "stroll", dir: -1, walkTimer: 1.5, alpha: 1 },
      { charId: "gamer", x: 84, y: 188, state: "stroll", dir: 1, walkTimer: 0.7, alpha: 1 },
    ];

    let time = 0;
    let doorOpenAmt = 0;
    let lastTs = performance.now();
    let spawnCooldown = 2.1;

    function step(now) {
      if (cancelled) return;
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      time += dt;

      const { chefLevel: lv, upgrades: upg } = metaRef.current;
      const night = modeRef.current ? modeRef.current === "night" : false;
      const season = seasonRef.current || getCurrentSeason();

      // Slide shoji doors open when user taps Start Shift OR when a street guest walks up to enter!
      const guestAtDoor = walkers.some(
        (w) => w.state === "entering" || (w.state === "walkIn" && Math.abs(w.x - DOOR_CENTER_X) < 16),
      );
      if (openingRef.current || guestAtDoor) {
        doorOpenAmt = Math.min(1, doorOpenAmt + dt * (openingRef.current ? 4.4 : 2.9));
      } else {
        doorOpenAmt = Math.max(0, doorOpenAmt - dt * 2.4);
      }

      // Periodically spawn new street guests
      spawnCooldown -= dt;
      if (spawnCooldown <= 0 && walkers.length < 4) {
        spawnCooldown = 3.0 + Math.random() * 2.2;
        const fromLeft = Math.random() > 0.5;
        const willEnter = Math.random() < 0.65;
        walkers.push({
          charId: CHAR_IDS[Math.floor(Math.random() * CHAR_IDS.length)],
          x: fromLeft ? -14 : LOGICAL_W + 14,
          y: 179 + Math.random() * 9,
          state: willEnter ? "walkIn" : "stroll",
          dir: fromLeft ? 1 : -1,
          targetX: DOOR_CENTER_X + (Math.random() - 0.5) * 6,
          walkTimer: 0,
          alpha: 1,
        });
      }

      // Update pedestrians
      for (let i = walkers.length - 1; i >= 0; i -= 1) {
        const w = walkers[i];
        w.walkTimer += dt * 6.5;
        if (w.state === "walkIn") {
          const dx = w.targetX - w.x;
          if (Math.abs(dx) > 2.5) {
            w.x += Math.sign(dx) * 30 * dt;
          } else {
            w.state = "entering";
          }
        } else if (w.state === "entering") {
          w.y -= 17 * dt;
          w.alpha -= dt * 1.45;
          if (w.alpha <= 0) walkers.splice(i, 1);
        } else {
          w.x += (w.dir || -1) * 24 * dt;
          if (w.x < -18) w.x = LOGICAL_W + 18;
          if (w.x > LOGICAL_W + 18) w.x = -18;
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

      // Subtle living pixel clouds drifting across daytime sky
      if (!night) {
        ctx.fillStyle = "rgba(255,255,255,0.22)";
        const cx = ((time * 5) % (LOGICAL_W + 40)) - 20;
        ctx.fillRect(Math.round(cx), 10, 18, 3);
        ctx.fillRect(Math.round(cx + 3), 8, 11, 2);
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

        // Warm glowing interior sushi counter peek behind the open shoji doors!
        const interiorGrad = ctx.createLinearGradient(DOOR_X, DOOR_Y, DOOR_X, DOOR_Y + DOOR_H);
        interiorGrad.addColorStop(0, night ? "#3b1506" : "#5c2a0c");
        interiorGrad.addColorStop(0.55, night ? "#9a3412" : "#b45309");
        interiorGrad.addColorStop(1, "#271206");
        ctx.fillStyle = interiorGrad;
        ctx.fillRect(DOOR_X, DOOR_Y, DOOR_W, DOOR_H);

        // Warm interior counter bar + lantern glow silhouette inside
        ctx.fillStyle = "rgba(254, 240, 138, 0.35)";
        ctx.fillRect(DOOR_X + 10, DOOR_Y + 4, DOOR_W - 20, 10);
        ctx.fillStyle = "#d99b52";
        ctx.fillRect(DOOR_X + 4, DOOR_Y + 24, DOOR_W - 8, 4);
        ctx.fillStyle = "#78350f";
        ctx.fillRect(DOOR_X + 4, DOOR_Y + 28, DOOR_W - 8, 10);

        // Slide left real shoji door panel left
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

        // Slide right real shoji door panel right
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

        // Subtle wooden top track rail shadow
        ctx.fillStyle = "rgba(15, 10, 6, 0.55)";
        ctx.fillRect(DOOR_X, DOOR_Y, DOOR_W, 2);
        ctx.restore();

        // Warm interior light spilling out onto the cobblestone porch as door opens!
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

      // VISUAL EXTERIOR PROGRESSION UPGRADES (4 Distinct Restaurant Tiers!)
      const shopTier = lv >= 35 ? 4 : lv >= 20 ? 3 : lv >= 10 ? 2 : 1;

      // TIER 2 (Lv.10+ · Neon Izakaya): Festive eaves string bulbs + red/white festival bunting + glowing kanji neon plaque!
      if (shopTier >= 2) {
        // Red & cream celebratory bunting under lower eaves
        for (let bx = 28; bx <= 186; bx += 12) {
          ctx.fillStyle = (bx / 12) % 2 === 0 ? "#dc2626" : "#fef3c7";
          ctx.fillRect(bx, 102, 7, 4);
          ctx.fillRect(bx + 1, 106, 5, 2);
          ctx.fillRect(bx + 2, 108, 3, 1);
        }
        // Warm glowing eaves bulb garland
        for (let bx = 30; bx <= 192; bx += 12) {
          const glow = 0.65 + Math.sin(time * 3.8 + bx) * 0.3;
          ctx.fillStyle = `rgba(253, 224, 71, ${night ? glow : glow * 0.7})`;
          ctx.fillRect(bx, 99, 3, 3);
        }
        if (imgs.neonSign) {
          ctx.fillStyle = "#2b160c";
          ctx.fillRect(Math.round(DOOR_CENTER_X - 24), 74, 48, 20);
          ctx.strokeStyle = "#f59e0b";
          ctx.lineWidth = 1;
          ctx.strokeRect(Math.round(DOOR_CENTER_X - 23.5), 74.5, 47, 19);
          ctx.drawImage(imgs.neonSign, Math.round(DOOR_CENTER_X - 20), 74, 40, 20);
        }
      }

      // TIER 3 (Lv.20+ · Koi Aquarium Bar): Crimson welcome carpet, golden doorway trim & blooming sakura pot!
      if (shopTier >= 3) {
        // Crimson & gold welcome mat in front of the sliding shoji doors
        ctx.fillStyle = "#991b1b";
        ctx.fillRect(DOOR_X + 4, 170, DOOR_W - 8, 7);
        ctx.fillStyle = "#f59e0b";
        ctx.fillRect(DOOR_X + 4, 170, DOOR_W - 8, 1);
        ctx.fillRect(DOOR_X + 4, 176, DOOR_W - 8, 1);
        // Golden frame pillars beside doorway
        ctx.fillStyle = "rgba(251, 191, 36, 0.78)";
        ctx.fillRect(DOOR_X - 2, DOOR_Y, 2, DOOR_H);
        ctx.fillRect(DOOR_X + DOOR_W, DOOR_Y, 2, DOOR_H);
        // Blooming pink sakura flowers on the left potted bonsai
        ctx.fillStyle = "#f9a8d4";
        ctx.fillRect(24, 146, 4, 3);
        ctx.fillRect(32, 141, 4, 3);
        ctx.fillRect(27, 137, 4, 3);
        ctx.fillStyle = "#fbcfe8";
        ctx.fillRect(25, 147, 2, 1);
        ctx.fillRect(33, 142, 2, 1);
      }

      // TIER 4 (Lv.35+ · Golden Omakase): Golden roof ridge trim + 3 glowing Michelin Gold Stars + golden aura!
      if (shopTier >= 4) {
        // Golden roof ridge & balcony gold trim
        ctx.fillStyle = "#fbbf24";
        ctx.fillRect(60, 14, 104, 2);
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(68, 13, 88, 1);
        ctx.fillStyle = "#fbbf24";
        ctx.fillRect(68, 69, 86, 2);
        // 3 Glowing Michelin Gold Stars mounted proudly above the neon sign!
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
        // Subtle floating golden starlight motes
        for (let m = 0; m < 6; m += 1) {
          const mx = 42 + ((m * 31 + Math.floor(time * 9)) % 140);
          const my = 48 + Math.round(Math.sin(time * 2.5 + m) * 14);
          ctx.fillStyle = "rgba(254, 240, 138, 0.85)";
          ctx.fillRect(mx, my, 2, 2);
        }
      }

      // Lucky Cat statue perched by the entrance when purchased!
      if (Number(upg?.cat || 0) > 0 && imgs.shopCat) {
        const bob = Math.sin(time * 4.2) > 0 ? -1 : 0;
        ctx.drawImage(imgs.shopCat, 134, 152 + bob, 16, 16);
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
        // Subtle vending machine white-amber glow
        const vmG = ctx.createRadialGradient(172, 150, 4, 172, 150, 26);
        vmG.addColorStop(0, "rgba(254, 249, 195, 0.16)");
        vmG.addColorStop(1, "rgba(254, 249, 195, 0)");
        ctx.fillStyle = vmG;
        ctx.beginPath();
        ctx.arc(172, 150, 26, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw Guests Walking Along the Cobblestone Street & Entering the Sliding Doors!
      const sortedWalkers = [...walkers].sort((a, b) => a.y - b.y);
      for (const w of sortedWalkers) {
        const sheet = imgs.chars[w.charId];
        if (!sheet) continue;
        const col = Math.floor(w.walkTimer) % 4;
        let row = 1; // RIGHT
        if (w.state === "entering") row = 0; // UP into doorway
        else if (w.state === "walkIn") row = w.targetX > w.x ? 1 : 3;
        else row = (w.dir || -1) > 0 ? 1 : 3;

        const bob = Math.abs(Math.sin(w.walkTimer * Math.PI * 0.5)) * 1.2;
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
