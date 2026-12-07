"use client";

import { useEffect, useRef } from "react";

// Seasonal + Day/Night Animated Tokyo Sushi Shop Exterior Standby Screen
// Automatically matches the real season (Winter snow, Spring sakura, Summer fireflies, Autumn leaves)
// and real time of day (Day 6am-6pm vs Night 6pm-6am), with chibi guests walking inside!

const LOGICAL_W = 256;
const LOGICAL_H = 192;
const FRAME_SIZE = 48;

const CHAR_IDS = ["salaryman", "shiba", "gamer", "granny", "sumo", "vip"];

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

export default function KaitenExterior({ forceMode = null, opening = false }) {
  const canvasRef = useRef(null);
  const modeRef = useRef(forceMode);
  const openingRef = useRef(opening);

  useEffect(() => {
    modeRef.current = forceMode;
  }, [forceMode]);

  useEffect(() => {
    openingRef.current = opening;
  }, [opening]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;

    let cancelled = false;
    let rafId = 0;

    const season = getCurrentSeason();
    const imgs = {
      day: null,
      night: null,
      logo: null,
      lantern: null,
      chars: {},
    };

    Promise.all([
      loadImage("/sprites/kaiten/exterior-day.png").then((i) => { imgs.day = i; }),
      loadImage("/sprites/kaiten/exterior-night.png").then((i) => { imgs.night = i; }),
      loadImage("/sprites/kaiten/logo-bilingual.png").then((i) => { imgs.logo = i; }),
      loadImage("/sprites/kaiten/lantern.png").then((i) => { imgs.lantern = i; }),
      ...CHAR_IDS.map((id) =>
        loadImage(`/sprites/kaiten/chibi/${id}-sheet.png`).then((i) => { imgs.chars[id] = i; }),
      ),
    ]).catch(() => {});

    // Seasonal weather particles (Winter snow, Spring sakura, Summer fireflies, Autumn leaves)
    const particles = Array.from({ length: 24 }, (_, i) => ({
      x: (i * 23) % LOGICAL_W,
      y: (i * 19) % LOGICAL_H,
      vx: season === "summer" ? (Math.random() - 0.5) * 10 : -8 - Math.random() * 8,
      vy: season === "summer" ? (Math.random() - 0.5) * 8 : 14 + Math.random() * 14,
      size: season === "winter" ? (i % 2 === 0 ? 2 : 3) : 3,
      phase: Math.random() * Math.PI * 2,
    }));

    // Walking pedestrians who stroll down the street and step inside the sushi doors!
    const walkers = [
      { charId: "salaryman", x: -16, y: 176, state: "walkIn", targetX: 126, walkTimer: 0, alpha: 1 },
      { charId: "shiba", x: 274, y: 180, state: "stroll", dir: -1, walkTimer: 1.5, alpha: 1 },
    ];

    let time = 0;
    let doorOpenAmt = 0;
    let lastTs = performance.now();
    let spawnCooldown = 2.5;

    function step(now) {
      if (cancelled) return;
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      time += dt;

      // Slide wooden door open when user clicks Play OR when a street guest walks up to enter!
      const guestAtDoor = walkers.some(
        (w) => (w.state === "entering") || (w.state === "walkIn" && Math.abs(w.x - 128) < 18),
      );
      if (openingRef.current || guestAtDoor) {
        doorOpenAmt = Math.min(1, doorOpenAmt + dt * (openingRef.current ? 4.2 : 2.8));
      } else {
        doorOpenAmt = Math.max(0, doorOpenAmt - dt * 2.4);
      }

      const night = modeRef.current ? modeRef.current === "night" : isNightTime();

      // Spawn a new guest entering the shop periodically
      spawnCooldown -= dt;
      if (spawnCooldown <= 0 && walkers.length < 3) {
        spawnCooldown = 4.2 + Math.random() * 2.5;
        const fromLeft = Math.random() > 0.5;
        walkers.push({
          charId: CHAR_IDS[Math.floor(Math.random() * CHAR_IDS.length)],
          x: fromLeft ? -14 : LOGICAL_W + 14,
          y: 175 + Math.random() * 6,
          state: "walkIn",
          targetX: 122 + Math.random() * 12,
          walkTimer: 0,
          alpha: 1,
        });
      }

      // Update walkers
      for (let i = walkers.length - 1; i >= 0; i -= 1) {
        const w = walkers[i];
        w.walkTimer += dt * 6.5;
        if (w.state === "walkIn") {
          const dx = w.targetX - w.x;
          if (Math.abs(dx) > 3) {
            w.x += Math.sign(dx) * 32 * dt;
          } else {
            w.state = "entering";
          }
        } else if (w.state === "entering") {
          w.y -= 18 * dt;
          w.alpha -= dt * 1.4;
          if (w.alpha <= 0) walkers.splice(i, 1);
        } else {
          w.x += (w.dir || -1) * 26 * dt;
          if (w.x < -20) w.x = LOGICAL_W + 20;
          if (w.x > LOGICAL_W + 20) w.x = -20;
        }
      }

      // Update seasonal weather particles
      for (const p of particles) {
        p.phase += dt * 2.4;
        p.x += (p.vx + Math.sin(p.phase) * 7) * dt;
        p.y += p.vy * dt;
        if (p.y > LOGICAL_H + 4) {
          p.y = -4;
          p.x = Math.random() * LOGICAL_W;
        }
        if (p.x < -6) p.x = LOGICAL_W + 4;
        if (p.x > LOGICAL_W + 6) p.x = -4;
      }

      // ===== RENDER =====
      ctx.imageSmoothingEnabled = false;
      // Crop 12px off left/right edges so baked-in Retro Diffusion side bars never appear!
      const bg = night ? imgs.night : imgs.day;
      if (bg) {
        const cropX = 12;
        ctx.drawImage(bg, cropX, 0, bg.width - cropX * 2, bg.height, 0, 0, LOGICAL_W, LOGICAL_H);
      } else {
        ctx.fillStyle = night ? "#141022" : "#bae6fd";
        ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
      }

      // Warm glowing doorway light spill at night (and bright flood when sliding doors open!)
      if (night || doorOpenAmt > 0.02) {
        const pulse = 0.2 + Math.sin(time * 2.4) * 0.05 + doorOpenAmt * 0.45;
        const grad = ctx.createRadialGradient(128, 152, 6, 128, 156, 54 + doorOpenAmt * 30);
        grad.addColorStop(0, `rgba(254,240,138,${Math.min(0.95, pulse + 0.14)})`);
        grad.addColorStop(1, "rgba(251,191,36,0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(128, 156, 54 + doorOpenAmt * 30, 0, Math.PI * 2);
        ctx.fill();
      }

      // Real Layered Wooden Sliding Shoji Doors (dark warm interior recess + 2 sliding lattice panels!)
      if (doorOpenAmt > 0.01) {
        const doorX = 104;
        const doorY = 132;
        const doorW = 48;
        const doorH = 42;
        const slidePx = Math.round(doorOpenAmt * 19);

        ctx.save();
        ctx.beginPath();
        ctx.rect(doorX, doorY, doorW, doorH);
        ctx.clip();

        // Warm lit interior visible inside the opened doorway
        const interiorGrad = ctx.createLinearGradient(doorX, doorY, doorX, doorY + doorH);
        interiorGrad.addColorStop(0, "#78350f");
        interiorGrad.addColorStop(0.55, "#b45309");
        interiorGrad.addColorStop(1, "#451a03");
        ctx.fillStyle = interiorGrad;
        ctx.fillRect(doorX, doorY, doorW, doorH);
        // Subtle warm interior light glow
        ctx.fillStyle = "rgba(254,240,138,0.28)";
        ctx.fillRect(doorX + 10, doorY + 4, doorW - 20, doorH - 10);

        // Left & Right wooden shoji lattice door panels sliding outward!
        const panelW = doorW / 2;
        for (const side of [-1, 1]) {
          const px = side === -1 ? doorX - slidePx : doorX + panelW + slidePx;
          ctx.fillStyle = "#5c3317";
          ctx.fillRect(px, doorY, panelW, doorH);
          // Warm frosted glass panes inside wooden mullions
          ctx.fillStyle = night ? "rgba(253,224,71,0.38)" : "rgba(226,232,240,0.45)";
          for (let gy = doorY + 4; gy < doorY + doorH - 12; gy += 9) {
            ctx.fillRect(px + 3, gy, panelW - 6, 6);
          }
          // Solid lower wood kickplate
          ctx.fillStyle = "#3b2010";
          ctx.fillRect(px + 2, doorY + doorH - 12, panelW - 4, 10);
          ctx.strokeStyle = "#291408";
          ctx.lineWidth = 1;
          ctx.strokeRect(px, doorY, panelW, doorH);
        }
        ctx.restore();
      }

      // Swaying Doorway Noren & Glowing Red Chochin Lantern
      const sway = Math.sin(time * 2.1) * 0.09;
      ctx.save();
      ctx.translate(168, 122);
      ctx.rotate(sway);
      if (imgs.lantern) ctx.drawImage(imgs.lantern, -9, 0, 18, 27);
      ctx.restore();

      // Our Carved Bilingual KAITEN KOTOBA Wooden Signboard mounted on the roof eaves!
      if (imgs.logo) {
        const logoW = 132;
        const logoH = 66;
        ctx.drawImage(imgs.logo, Math.round((LOGICAL_W - logoW) / 2), 62, logoW, logoH);
      }

      // Draw Guests Walking Along the Street & Entering the Sliding Doors!
      for (const w of walkers) {
        const sheet = imgs.chars[w.charId];
        if (!sheet) continue;
        const col = Math.floor(w.walkTimer) % 4;
        let row = 1; // RIGHT
        if (w.state === "entering") row = 0; // UP into doorway
        else if (w.state === "walkIn") row = w.targetX > w.x ? 1 : 3;
        else row = (w.dir || -1) > 0 ? 1 : 3;

        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, w.alpha));
        ctx.drawImage(
          sheet,
          col * FRAME_SIZE,
          row * FRAME_SIZE,
          FRAME_SIZE,
          FRAME_SIZE,
          Math.round(w.x - 16),
          Math.round(w.y - 30),
          32,
          32,
        );
        ctx.restore();
      }

      // Draw Seasonal Weather Particles (Snow / Sakura / Fireflies / Autumn Leaves)
      for (const p of particles) {
        if (season === "winter") {
          ctx.fillStyle = "rgba(241,245,249,0.85)";
        } else if (season === "spring") {
          ctx.fillStyle = "rgba(251,182,206,0.9)";
        } else if (season === "summer") {
          ctx.fillStyle = `rgba(253,224,71,${0.4 + Math.abs(Math.sin(p.phase)) * 0.55})`;
        } else {
          ctx.fillStyle = p.phase % 2 > 1 ? "rgba(249,115,22,0.88)" : "rgba(220,38,38,0.88)";
        }
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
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
        objectFit: "cover",
        imageRendering: "pixelated",
        display: "block",
      }}
    />
  );
}
