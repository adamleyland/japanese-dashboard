"use client";

import { useEffect, useRef } from "react";

// 60fps 2D Pixel-Art Sushi Bar Simulation (Stardew Valley × Dave the Diver)
// Logical canvas: 360 x 260 scaled crisply with image-rendering: pixelated
// Chibi sprites are 192x192 (4 cols x 4 rows of 48x48 frames):
//   Row 0 = UP (facing counter), Row 1 = RIGHT, Row 2 = DOWN, Row 3 = LEFT

const LOGICAL_W = 360;
const LOGICAL_H = 260;
const FRAME_SIZE = 48;

// 4 Bar Stools along the front of the oval sushi counter
const SEATS = [
  { id: 0, x: 76, y: 202, beltX: 76 },
  { id: 1, x: 146, y: 202, beltX: 146 },
  { id: 2, x: 216, y: 202, beltX: 216 },
  { id: 3, x: 286, y: 202, beltX: 286 },
];

const DOOR_POS = { x: 344, y: 236 };
const CHEF_HOME = { x: 180, y: 124 };

const CHAR_IDS = ["salaryman", "shiba", "gamer", "granny", "sumo", "vip"];

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

// Parametric point along the oval conveyor belt (t in [0, 1))
function getOvalBeltPoint(t) {
  const cx = 180;
  const cy = 158;
  const rx = 136;
  const ry = 22;
  const angle = t * Math.PI * 2;
  return {
    x: cx + Math.cos(angle) * rx,
    y: cy + Math.sin(angle) * ry,
    isFront: Math.sin(angle) >= 0,
  };
}

export default function KaitenCanvas({
  activeCharId = "shiba",
  orderProgress = 100,
  feverActive = false,
  isPlaying = false,
  eventSignal = null, // { id, type: "serve" | "spoil" | "levelup", sushiIndex, isVip, text }
}) {
  const canvasRef = useRef(null);
  const propsRef = useRef({ activeCharId, orderProgress, feverActive, isPlaying });
  const lastSignalIdRef = useRef(null);

  useEffect(() => {
    propsRef.current = { activeCharId, orderProgress, feverActive, isPlaying };
  }, [activeCharId, orderProgress, feverActive, isPlaying]);

  const simRef = useRef(null);

  // Trigger live simulation events (serve plate, spoil plate, levelup burst)
  useEffect(() => {
    if (!eventSignal || eventSignal.id === lastSignalIdRef.current) return;
    lastSignalIdRef.current = eventSignal.id;
    const sim = simRef.current;
    if (!sim) return;

    const targetSeat = sim.activeSeatIndex ?? 1;
    const seat = SEATS[targetSeat];

    if (eventSignal.type === "serve") {
      sim.chef.state = "serving";
      sim.chef.stateTimer = 0.65;
      sim.chef.targetX = Math.max(92, Math.min(268, seat.x));

      // Slash flash at cutting board
      sim.slashes.push({ x: sim.chef.x, y: sim.chef.y + 18, life: 0.32 });

      // Launch active sushi plate along the oval belt to the guest's seat!
      sim.deliveryPlates.push({
        x: sim.chef.x,
        y: 142,
        targetX: seat.beltX,
        targetY: 178,
        progress: 0,
        sushiIndex: eventSignal.sushiIndex || 0,
        isVip: Boolean(eventSignal.isVip),
        seatIndex: targetSeat,
        spoiled: false,
      });

      // Spawn celebration popup
      if (eventSignal.text) {
        sim.popups.push({
          x: seat.x,
          y: seat.y - 36,
          text: eventSignal.text,
          color: eventSignal.isVip || propsRef.current.feverActive ? "#fde047" : "#34d399",
          life: 1.1,
        });
      }
    } else if (eventSignal.type === "spoil") {
      sim.chef.state = "shock";
      sim.chef.stateTimer = 0.85;

      // Launch spoiled plate into the kitchen bin on the far left!
      sim.deliveryPlates.push({
        x: sim.chef.x,
        y: 146,
        targetX: 34,
        targetY: 162,
        progress: 0,
        sushiIndex: 0,
        isVip: false,
        seatIndex: targetSeat,
        spoiled: true,
      });

      const guest = sim.guests.find((g) => g.seatIndex === targetSeat && g.state === "seated");
      if (guest) {
        guest.mood = "sad";
        guest.moodTimer = 1.0;
      }

      sim.popups.push({
        x: seat.x,
        y: seat.y - 34,
        text: "SPOILED!",
        color: "#fb7185",
        life: 0.95,
      });
    }
  }, [eventSignal]);

  // Swap/walk in the active ordering character whenever activeCharId changes
  useEffect(() => {
    const sim = simRef.current;
    if (!sim || !activeCharId) return;

    // Pick a seat that already has this character, or walk them into a seat!
    const existing = sim.guests.find((g) => g.charId === activeCharId && g.state !== "leaving");
    if (existing) {
      sim.activeSeatIndex = existing.seatIndex;
      return;
    }

    // Dismiss oldest non-active seated guest so a fresh guest walks in!
    const nextSeat = (sim.activeSeatIndex + 1) % SEATS.length;
    const occupant = sim.guests.find((g) => g.seatIndex === nextSeat && g.state !== "leaving");
    if (occupant) {
      occupant.state = "leaving";
    }

    sim.activeSeatIndex = nextSeat;
    sim.guests.push({
      id: `g_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      charId: activeCharId,
      seatIndex: nextSeat,
      x: DOOR_POS.x,
      y: DOOR_POS.y,
      dirRow: 3, // LEFT
      walkTimer: 0,
      state: "entering", // "entering" | "seated" | "eating" | "leaving"
      mood: "idle",
      moodTimer: 0,
      eatTimer: 0,
    });
  }, [activeCharId]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;

    let cancelled = false;
    let rafId = 0;

    // Initialize simulation state
    const sim = {
      time: 0,
      activeSeatIndex: 1,
      chef: {
        x: CHEF_HOME.x,
        y: CHEF_HOME.y,
        targetX: CHEF_HOME.x,
        dirRow: 2, // DOWN
        state: "chopping", // "chopping" | "serving" | "happy" | "shock"
        stateTimer: 0,
        chopPhase: 0,
      },
      guests: [
        {
          id: "g_init_0",
          charId: "salaryman",
          seatIndex: 0,
          x: SEATS[0].x,
          y: SEATS[0].y,
          dirRow: 0,
          walkTimer: 0,
          state: "seated",
          mood: "idle",
          moodTimer: 0,
          eatTimer: 0,
        },
        {
          id: "g_init_1",
          charId: propsRef.current.activeCharId || "shiba",
          seatIndex: 1,
          x: SEATS[1].x,
          y: SEATS[1].y,
          dirRow: 0,
          walkTimer: 0,
          state: "seated",
          mood: "idle",
          moodTimer: 0,
          eatTimer: 0,
        },
        {
          id: "g_init_2",
          charId: "gamer",
          seatIndex: 2,
          x: SEATS[2].x,
          y: SEATS[2].y,
          dirRow: 0,
          walkTimer: 0,
          state: "seated",
          mood: "idle",
          moodTimer: 0,
          eatTimer: 0,
        },
      ],
      ambientPlates: [
        { t: 0.05, sushiIndex: 0 },
        { t: 0.22, sushiIndex: 1 },
        { t: 0.4, sushiIndex: 2 },
        { t: 0.58, sushiIndex: 3 },
        { t: 0.76, sushiIndex: 4 },
        { t: 0.91, sushiIndex: 5 },
      ],
      deliveryPlates: [],
      particles: [],
      slashes: [],
      popups: [],
      rain: Array.from({ length: 18 }, (_, i) => ({
        x: 112 + ((i * 19) % 136),
        y: (i * 17) % 80,
        speed: 68 + (i % 4) * 14,
      })),
    };
    simRef.current = sim;

    // Load all Retro Diffusion sprites
    const imgs = {
      chef: null,
      chars: {},
      sushi: [],
      sushiVip: null,
      sushiSpoiled: null,
      lantern: null,
      bin: null,
    };

    Promise.all([
      loadImage("/sprites/kaiten/chibi/chef-sheet.png").then((i) => { imgs.chef = i; }),
      ...CHAR_IDS.map((id) =>
        loadImage(`/sprites/kaiten/chibi/${id}-sheet.png`).then((i) => { imgs.chars[id] = i; }),
      ),
      ...[0, 1, 2, 3, 4, 5].map((idx) =>
        loadImage(`/sprites/kaiten/sushi-${idx}.png`).then((i) => { imgs.sushi[idx] = i; }),
      ),
      loadImage("/sprites/kaiten/sushi-vip.png").then((i) => { imgs.sushiVip = i; }),
      loadImage("/sprites/kaiten/sushi-spoiled.png").then((i) => { imgs.sushiSpoiled = i; }),
      loadImage("/sprites/kaiten/lantern.png").then((i) => { imgs.lantern = i; }),
      loadImage("/sprites/kaiten/trash-bin.png").then((i) => { imgs.bin = i; }),
    ]).catch(() => {});

    let lastTs = performance.now();

    function spawnParticles(x, y, color, count = 8) {
      for (let i = 0; i < count; i += 1) {
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
        const speed = 28 + Math.random() * 44;
        sim.particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 22,
          color,
          size: Math.random() > 0.5 ? 3 : 2,
          life: 0.65 + Math.random() * 0.35,
        });
      }
    }

    function drawSpriteFrame(sheet, col, row, x, y, drawSize = 46) {
      if (!sheet) return;
      ctx.drawImage(
        sheet,
        col * FRAME_SIZE,
        row * FRAME_SIZE,
        FRAME_SIZE,
        FRAME_SIZE,
        Math.round(x - drawSize / 2),
        Math.round(y - drawSize + 8),
        drawSize,
        drawSize,
      );
    }

    function step(now) {
      if (cancelled) return;
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      sim.time += dt;

      const { feverActive: isFever, orderProgress: progress, isPlaying: playing } = propsRef.current;

      // ===== UPDATE SIMULATION =====
      // 1. Rain
      for (const r of sim.rain) {
        r.y += r.speed * dt;
        r.x -= r.speed * 0.22 * dt;
        if (r.y > 86) {
          r.y = 14;
          r.x = 112 + Math.random() * 136;
        }
      }

      // 2. Chef AI & chopping animation
      const chef = sim.chef;
      chef.chopPhase += dt * (isFever ? 12 : 7.5);
      if (chef.stateTimer > 0) {
        chef.stateTimer -= dt;
        if (chef.stateTimer <= 0) {
          chef.state = "chopping";
          chef.targetX = CHEF_HOME.x + Math.sin(sim.time * 0.7) * 28;
        }
      } else if (!playing && Math.sin(sim.time * 0.5) > 0.7) {
        chef.targetX = CHEF_HOME.x + Math.sin(sim.time * 0.4) * 42;
      }

      const dxChef = chef.targetX - chef.x;
      if (Math.abs(dxChef) > 2) {
        chef.x += Math.sign(dxChef) * Math.min(Math.abs(dxChef), 78 * dt);
        chef.dirRow = dxChef > 0 ? 1 : 3;
      } else {
        chef.dirRow = 2; // Face DOWN toward cutting board & guests!
      }

      // 3. Ambient oval belt plates
      const beltSpeed = isFever ? 0.14 : 0.08;
      for (const p of sim.ambientPlates) {
        p.t = (p.t + beltSpeed * dt) % 1;
      }

      // 4. Delivery plates zipping to guests or arcing into trash bin
      for (let i = sim.deliveryPlates.length - 1; i >= 0; i -= 1) {
        const dp = sim.deliveryPlates[i];
        dp.progress += dt * (dp.spoiled ? 1.8 : 2.1);
        if (dp.progress >= 1) {
          if (!dp.spoiled) {
            const guest = sim.guests.find((g) => g.seatIndex === dp.seatIndex && g.state !== "leaving");
            if (guest) {
              guest.state = "eating";
              guest.eatTimer = 1.25;
              guest.mood = "happy";
              spawnParticles(guest.x, guest.y - 24, "#fde047", 10);
              spawnParticles(guest.x, guest.y - 26, "#fb7185", 5);
            }
          } else {
            spawnParticles(34, 158, "#84cc16", 9);
          }
          sim.deliveryPlates.splice(i, 1);
        }
      }

      // 5. Guests walking in, sitting, eating, walking out!
      for (let i = sim.guests.length - 1; i >= 0; i -= 1) {
        const g = sim.guests[i];
        const seat = SEATS[g.seatIndex];

        if (g.state === "entering") {
          g.walkTimer += dt * 7;
          const dx = seat.x - g.x;
          const dy = seat.y - g.y;
          if (Math.abs(dx) > 3) {
            g.x += Math.sign(dx) * Math.min(Math.abs(dx), 92 * dt);
            g.dirRow = dx > 0 ? 1 : 3;
          } else if (Math.abs(dy) > 3) {
            g.y += Math.sign(dy) * Math.min(Math.abs(dy), 82 * dt);
            g.dirRow = dy > 0 ? 2 : 0;
          } else {
            g.x = seat.x;
            g.y = seat.y;
            g.dirRow = 0; // Face UP at the sushi counter!
            g.state = "seated";
          }
        } else if (g.state === "eating") {
          g.eatTimer -= dt;
          g.dirRow = 0;
          if (g.eatTimer <= 0) {
            g.state = "seated";
            g.mood = "idle";
          }
        } else if (g.state === "leaving") {
          g.walkTimer += dt * 7;
          const dx = DOOR_POS.x - g.x;
          const dy = DOOR_POS.y - g.y;
          if (Math.abs(dy) > 3) {
            g.y += Math.sign(dy) * Math.min(Math.abs(dy), 85 * dt);
            g.dirRow = dy > 0 ? 2 : 0;
          } else if (Math.abs(dx) > 3) {
            g.x += Math.sign(dx) * Math.min(Math.abs(dx), 98 * dt);
            g.dirRow = dx > 0 ? 1 : 3;
          } else {
            sim.guests.splice(i, 1);
          }
        } else if (g.moodTimer > 0) {
          g.moodTimer -= dt;
          if (g.moodTimer <= 0) g.mood = "idle";
        }
      }

      // 6. Particles, slashes & popups
      for (let i = sim.particles.length - 1; i >= 0; i -= 1) {
        const pt = sim.particles[i];
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vy += 90 * dt;
        pt.life -= dt;
        if (pt.life <= 0) sim.particles.splice(i, 1);
      }
      for (let i = sim.slashes.length - 1; i >= 0; i -= 1) {
        sim.slashes[i].life -= dt;
        if (sim.slashes[i].life <= 0) sim.slashes.splice(i, 1);
      }
      for (let i = sim.popups.length - 1; i >= 0; i -= 1) {
        sim.popups[i].y -= 26 * dt;
        sim.popups[i].life -= dt;
        if (sim.popups[i].life <= 0) sim.popups.splice(i, 1);
      }

      // ===== RENDER 60FPS PIXEL-ART SCENE =====
      ctx.imageSmoothingEnabled = false;

      // 1. Cedar Izakaya Back Wall
      ctx.fillStyle = isFever ? "#2d1620" : "#1f161e";
      ctx.fillRect(0, 0, LOGICAL_W, 130);
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      for (let x = 0; x < LOGICAL_W; x += 18) {
        ctx.fillRect(x, 0, 1, 130);
      }

      // 2. Night Harbor Shoji Window (center)
      ctx.fillStyle = isFever ? "#311234" : "#0f1c36";
      ctx.fillRect(110, 14, 140, 74);
      // Crescent Moon
      ctx.fillStyle = "#fef08a";
      ctx.fillRect(216, 22, 10, 10);
      ctx.fillStyle = isFever ? "#311234" : "#0f1c36";
      ctx.fillRect(220, 22, 7, 7);
      // Harbor Skyline Silhouettes
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(116, 62, 18, 26);
      ctx.fillRect(138, 52, 22, 36);
      ctx.fillRect(166, 58, 16, 30);
      ctx.fillRect(188, 48, 26, 40);
      ctx.fillRect(220, 56, 24, 32);
      // Glowing skyline windows
      ctx.fillStyle = "#fbbf24";
      ctx.fillRect(142, 58, 2, 2);
      ctx.fillRect(150, 64, 2, 2);
      ctx.fillRect(194, 54, 2, 2);
      ctx.fillRect(202, 60, 2, 2);
      ctx.fillStyle = "#38bdf8";
      ctx.fillRect(170, 64, 2, 2);
      ctx.fillRect(228, 62, 2, 2);
      // Animated Rain Streaks inside Window
      ctx.fillStyle = "rgba(147,197,253,0.48)";
      for (const r of sim.rain) {
        ctx.fillRect(Math.round(r.x), Math.round(r.y), 1, 6);
      }
      // Shoji Wooden Window Frame
      ctx.strokeStyle = "#5c3a21";
      ctx.lineWidth = 4;
      ctx.strokeRect(110, 14, 140, 74);
      ctx.fillStyle = "#452815";
      ctx.fillRect(179, 14, 2, 74);

      // Hanging Menu Plaques (Left & Right walls)
      for (let i = 0; i < 4; i += 1) {
        const px = 22 + i * 18;
        ctx.fillStyle = "#d97706";
        ctx.fillRect(px, 28, 12, 30);
        ctx.fillStyle = "#fde68a";
        ctx.fillRect(px + 2, 30, 8, 26);
        ctx.fillStyle = "#292524";
        ctx.fillRect(px + 5, 34, 2, 16);
      }
      for (let i = 0; i < 4; i += 1) {
        const px = 266 + i * 18;
        ctx.fillStyle = "#d97706";
        ctx.fillRect(px, 28, 12, 30);
        ctx.fillStyle = "#fde68a";
        ctx.fillRect(px + 2, 30, 8, 26);
        ctx.fillStyle = "#292524";
        ctx.fillRect(px + 5, 34, 2, 16);
      }

      // Top Wooden Rafters & Red Noren Curtains
      ctx.fillStyle = "#3b2012";
      ctx.fillRect(0, 0, LOGICAL_W, 12);
      for (let x = 14; x < 92; x += 26) {
        ctx.fillStyle = isFever ? "#d97706" : "#9f1239";
        ctx.fillRect(x, 12, 22, 18);
        ctx.fillStyle = "#fef3c7";
        ctx.fillRect(x + 8, 18, 6, 4);
      }
      for (let x = 266; x < 344; x += 26) {
        ctx.fillStyle = isFever ? "#d97706" : "#9f1239";
        ctx.fillRect(x, 12, 22, 18);
        ctx.fillStyle = "#fef3c7";
        ctx.fillRect(x + 8, 18, 6, 4);
      }

      // 3. Wooden Izakaya Floor (Lower Half)
      ctx.fillStyle = "#2c1c14";
      ctx.fillRect(0, 130, LOGICAL_W, LOGICAL_H - 130);
      ctx.fillStyle = "rgba(0,0,0,0.2)";
      for (let y = 138; y < LOGICAL_H; y += 14) {
        ctx.fillRect(0, y, LOGICAL_W, 1);
      }

      // Doorway Entrance Glow (bottom-right)
      ctx.fillStyle = "rgba(251,191,36,0.12)";
      ctx.fillRect(326, 212, 34, 48);

      // 4. Chef Standing Behind the Counter (with live chopping/serving motion!)
      const chefFrameCol =
        chef.state === "serving" || chef.state === "chopping"
          ? Math.floor(chef.chopPhase) % 4
          : 0;
      const chefBob =
        chef.state === "happy"
          ? -Math.abs(Math.sin(sim.time * 14)) * 7
          : chef.state === "shock"
            ? 0
            : Math.sin(chef.chopPhase) * 1.5;
      const chefShakeX = chef.state === "shock" ? Math.sin(sim.time * 40) * 3 : 0;

      drawSpriteFrame(imgs.chef, chefFrameCol, chef.dirRow, chef.x + chefShakeX, chef.y + chefBob, 50);

      // Animated gleaming knife & tuna on Chef's cutting board when chopping!
      if (chef.state === "chopping") {
        const chopY = Math.sin(chef.chopPhase * 1.5) * 3;
        ctx.fillStyle = "#f59e0b";
        ctx.fillRect(Math.round(chef.x - 14), 130, 28, 7);
        ctx.fillStyle = "#ef4444";
        ctx.fillRect(Math.round(chef.x - 8), 129, 14, 4);
        ctx.fillStyle = "#e2e8f0";
        ctx.fillRect(Math.round(chef.x + 2), Math.round(123 + chopY), 12, 3);
      }

      // 5. Oval Cypress Sushi Counter & Looped Conveyor Belt!
      // Outer counter wood body
      ctx.fillStyle = "#5c3317";
      ctx.beginPath();
      ctx.ellipse(180, 166, 152, 34, 0, 0, Math.PI * 2);
      ctx.fill();

      // Polished Hinoki Counter Top
      ctx.fillStyle = "#b45309";
      ctx.beginPath();
      ctx.ellipse(180, 159, 152, 32, 0, 0, Math.PI * 2);
      ctx.fill();

      // Dark Conveyor Track Groove
      ctx.fillStyle = "#261812";
      ctx.beginPath();
      ctx.ellipse(180, 158, 138, 24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = isFever ? "#fde047" : "#f59e0b";
      ctx.lineWidth = 2;
      ctx.stroke();

      // Inner Kitchen Island
      ctx.fillStyle = "#78350f";
      ctx.beginPath();
      ctx.ellipse(180, 158, 112, 15, 0, 0, Math.PI * 2);
      ctx.fill();

      // Kitchen Trash Bin on left edge
      if (imgs.bin) {
        ctx.drawImage(imgs.bin, 16, 142, 30, 30);
      }

      // Draw Ambient Circulating Sushi Plates around the Oval Belt!
      const sortedAmbient = [...sim.ambientPlates]
        .map((p) => ({ ...p, ...getOvalBeltPoint(p.t) }))
        .sort((a, b) => a.y - b.y);
      for (const p of sortedAmbient) {
        const sprite = imgs.sushi[p.sushiIndex % imgs.sushi.length];
        if (sprite) {
          ctx.drawImage(sprite, Math.round(p.x - 13), Math.round(p.y - 13), 26, 26);
        }
      }

      // Draw Active Delivery / Spoiled Plates Zipping Across the Belt!
      for (const dp of sim.deliveryPlates) {
        const t = Math.min(1, dp.progress);
        const curX = dp.x + (dp.targetX - dp.x) * t;
        const arcY = dp.spoiled ? -Math.sin(t * Math.PI) * 42 : -Math.sin(t * Math.PI) * 10;
        const curY = dp.y + (dp.targetY - dp.y) * t + arcY;
        const sprite = dp.spoiled
          ? imgs.sushiSpoiled
          : dp.isVip
            ? imgs.sushiVip
            : imgs.sushi[dp.sushiIndex % imgs.sushi.length];
        if (sprite) {
          ctx.drawImage(sprite, Math.round(curX - 16), Math.round(curY - 16), 32, 32);
        }
      }

      // 6. Draw 4 Wooden Bar Stools
      for (const seat of SEATS) {
        const isActiveSeat = playing && seat.id === sim.activeSeatIndex;
        if (isActiveSeat) {
          ctx.strokeStyle = isFever ? "#fde047" : "#fb7185";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(seat.x, seat.y + 4, 16, 7, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = "#451a03";
        ctx.fillRect(seat.x - 7, seat.y - 2, 14, 10);
        ctx.fillStyle = "#92400e";
        ctx.beginPath();
        ctx.ellipse(seat.x, seat.y - 2, 11, 5, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // 7. Draw All Guests (Sorted by Y so walking guests overlap properly!)
      const sortedGuests = [...sim.guests].sort((a, b) => a.y - b.y);
      for (const g of sortedGuests) {
        const sheet = imgs.chars[g.charId];
        const col =
          g.state === "entering" || g.state === "leaving"
            ? Math.floor(g.walkTimer) % 4
            : 0;
        const eatBounce =
          g.state === "eating" ? -Math.abs(Math.sin(sim.time * 16)) * 6 : 0;
        const sadShake = g.mood === "sad" ? Math.sin(sim.time * 36) * 2.5 : 0;

        // Subtle shadow beneath guest
        ctx.fillStyle = "rgba(0,0,0,0.35)";
        ctx.beginPath();
        ctx.ellipse(g.x, g.y + 4, 13, 5, 0, 0, Math.PI * 2);
        ctx.fill();

        drawSpriteFrame(sheet, col, g.dirRow, g.x + sadShake, g.y + eatBounce, 48);

        // Eating sparkle & chopstick motion indicator
        if (g.state === "eating") {
          ctx.fillStyle = "#fde047";
          ctx.fillRect(Math.round(g.x - 16), Math.round(g.y - 42 + eatBounce), 4, 4);
          ctx.fillRect(Math.round(g.x + 12), Math.round(g.y - 46 + eatBounce), 3, 3);
        }

        // Active Ordering Guest Patience Bar above head!
        if (playing && g.seatIndex === sim.activeSeatIndex && g.state === "seated") {
          const barW = 32;
          const bx = Math.round(g.x - barW / 2);
          const by = Math.round(g.y - 46);
          ctx.fillStyle = "rgba(15,23,42,0.85)";
          ctx.fillRect(bx - 1, by - 1, barW + 2, 6);
          ctx.fillStyle = progress > 35 ? "#10b981" : "#f43f5e";
          ctx.fillRect(bx, by, Math.round((barW * Math.max(0, progress)) / 100), 4);
        }
      }

      // 8. Swaying Glowing Chochin Lanterns in Upper Corners (Foreground Atmosphere!)
      const sway = Math.sin(sim.time * 2.2) * 0.08;
      for (const lx of [28, 332]) {
        ctx.save();
        ctx.translate(lx, 6);
        ctx.rotate(lx < 180 ? sway : -sway);
        // Warm glow halo
        const grad = ctx.createRadialGradient(0, 24, 4, 0, 24, 34);
        grad.addColorStop(0, isFever ? "rgba(253,224,71,0.45)" : "rgba(251,146,60,0.32)");
        grad.addColorStop(1, "rgba(251,146,60,0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 24, 34, 0, Math.PI * 2);
        ctx.fill();
        if (imgs.lantern) {
          ctx.drawImage(imgs.lantern, -14, 0, 28, 42);
        }
        ctx.restore();
      }

      // 9. Katana Knife-Slash Flashes
      for (const sl of sim.slashes) {
        ctx.save();
        ctx.strokeStyle = `rgba(254,240,138,${Math.min(1, sl.life * 3.5)})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(sl.x - 24, sl.y + 8);
        ctx.lineTo(sl.x + 26, sl.y - 10);
        ctx.stroke();
        ctx.restore();
      }

      // 10. Sparkle & Coin Particles
      for (const pt of sim.particles) {
        ctx.fillStyle = pt.color;
        ctx.globalAlpha = Math.max(0, Math.min(1, pt.life * 1.5));
        ctx.fillRect(Math.round(pt.x), Math.round(pt.y), pt.size, pt.size);
      }
      ctx.globalAlpha = 1;

      // 11. Floating Pixel Score Popups
      ctx.font = "bold 11px monospace";
      ctx.textAlign = "center";
      for (const pop of sim.popups) {
        ctx.globalAlpha = Math.max(0, Math.min(1, pop.life * 1.5));
        ctx.fillStyle = "#000000";
        ctx.fillText(pop.text, Math.round(pop.x) + 1, Math.round(pop.y) + 1);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, Math.round(pop.x), Math.round(pop.y));
      }
      ctx.globalAlpha = 1;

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
