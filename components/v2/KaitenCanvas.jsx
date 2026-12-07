"use client";

import { useEffect, useRef } from "react";

// 60fps 2D Pixel-Art Sushi Bar Simulation (Stardew Valley × Dave the Diver)
// Logical canvas: 360 x 260 scaled crisply with image-rendering: pixelated
// Chibi sprites: 192x192 (4 cols x 4 rows of 48x48 frames):
//   Row 0 = UP, Row 1 = RIGHT, Row 2 = DOWN, Row 3 = LEFT (col 1 = standing still!)

const LOGICAL_W = 360;
const LOGICAL_H = 260;
const FRAME_SIZE = 48;

const SEATS = [
  { id: 0, x: 74, y: 210, beltX: 74 },
  { id: 1, x: 144, y: 210, beltX: 144 },
  { id: 2, x: 216, y: 210, beltX: 216 },
  { id: 3, x: 286, y: 210, beltX: 286 },
];

const DOOR_POS = { x: 344, y: 240 };
const CHEF_HOME = { x: 180, y: 120 };
const CHAR_IDS = ["salaryman", "shiba", "gamer", "granny", "sumo", "vip"];

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function getOvalBeltPoint(t) {
  const cx = 180;
  const cy = 162;
  const rx = 138;
  const ry = 21;
  const angle = t * Math.PI * 2;
  return {
    x: cx + Math.cos(angle) * rx,
    y: cy + Math.sin(angle) * ry,
  };
}

export default function KaitenCanvas({
  activeCharId = "shiba",
  orderProgress = 100,
  feverActive = false,
  isPlaying = false,
  upgrades = {},
  eventSignal = null,
}) {
  const canvasRef = useRef(null);
  const propsRef = useRef({ activeCharId, orderProgress, feverActive, isPlaying, upgrades });
  const lastSignalIdRef = useRef(null);

  useEffect(() => {
    propsRef.current = { activeCharId, orderProgress, feverActive, isPlaying, upgrades };
  }, [activeCharId, orderProgress, feverActive, isPlaying, upgrades]);

  const simRef = useRef(null);

  useEffect(() => {
    if (!eventSignal || eventSignal.id === lastSignalIdRef.current) return;
    lastSignalIdRef.current = eventSignal.id;
    const sim = simRef.current;
    if (!sim) return;

    const targetSeat = sim.activeSeatIndex ?? 1;
    const seat = SEATS[targetSeat];

    if (eventSignal.type === "serve") {
      sim.chef.state = "serving";
      sim.chef.stateTimer = 0.7;
      sim.chef.targetX = Math.max(96, Math.min(264, seat.x));

      sim.slashes.push({ x: sim.chef.x, y: 132, life: 0.34 });

      sim.deliveryPlates.push({
        x: sim.chef.x,
        y: 144,
        targetX: seat.beltX,
        targetY: 180,
        progress: 0,
        sushiIndex: eventSignal.sushiIndex || 0,
        isVip: Boolean(eventSignal.isVip),
        seatIndex: targetSeat,
        spoiled: false,
      });

      if (eventSignal.text) {
        sim.popups.push({
          x: seat.x,
          y: seat.y - 38,
          text: eventSignal.text,
          color: eventSignal.isVip || propsRef.current.feverActive ? "#fde047" : "#34d399",
          life: 1.15,
        });
      }
    } else if (eventSignal.type === "spoil") {
      sim.chef.state = "shock";
      sim.chef.stateTimer = 0.85;

      sim.deliveryPlates.push({
        x: sim.chef.x,
        y: 144,
        targetX: 30,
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
        y: seat.y - 36,
        text: "SPOILED!",
        color: "#fb7185",
        life: 0.95,
      });
    }
  }, [eventSignal]);

  useEffect(() => {
    const sim = simRef.current;
    if (!sim || !activeCharId) return;

    const existing = sim.guests.find((g) => g.charId === activeCharId && g.state !== "leaving");
    if (existing) {
      sim.activeSeatIndex = existing.seatIndex;
      sim.chef.targetX = Math.max(96, Math.min(264, SEATS[existing.seatIndex].x));
      return;
    }

    const nextSeat = (sim.activeSeatIndex + 1) % SEATS.length;
    const occupant = sim.guests.find((g) => g.seatIndex === nextSeat && g.state !== "leaving");
    if (occupant) {
      occupant.state = "leaving";
    }

    sim.activeSeatIndex = nextSeat;
    sim.chef.targetX = Math.max(96, Math.min(264, SEATS[nextSeat].x));
    sim.guests.push({
      id: `g_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      charId: activeCharId,
      seatIndex: nextSeat,
      x: DOOR_POS.x,
      y: DOOR_POS.y,
      dirRow: 3,
      walkTimer: 0,
      state: "entering",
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

    const sim = {
      time: 0,
      activeSeatIndex: 1,
      ferryX: 112,
      chef: {
        x: CHEF_HOME.x,
        y: CHEF_HOME.y,
        targetX: CHEF_HOME.x,
        dirRow: 2,
        walkTimer: 0,
        state: "chopping",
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
      steam: Array.from({ length: 6 }, (_, i) => ({
        x: 92 + (i % 2) * 176 + Math.random() * 8,
        y: 108 - i * 6,
        life: Math.random(),
      })),
      slashes: [],
      popups: [],
      rain: Array.from({ length: 20 }, (_, i) => ({
        x: 112 + ((i * 19) % 136),
        y: (i * 17) % 74,
        speed: 65 + (i % 4) * 14,
      })),
    };
    simRef.current = sim;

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
        const speed = 26 + Math.random() * 40;
        sim.particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 20,
          color,
          size: Math.random() > 0.5 ? 3 : 2,
          life: 0.65 + Math.random() * 0.35,
        });
      }
    }

    function drawSpriteFrame(sheet, col, row, x, y, drawSize = 46, clipBottomY = null) {
      if (!sheet) return;
      const dx = Math.round(x - drawSize / 2);
      const dy = Math.round(y - drawSize + 8);
      if (clipBottomY !== null) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, LOGICAL_W, clipBottomY);
        ctx.clip();
        ctx.drawImage(sheet, col * FRAME_SIZE, row * FRAME_SIZE, FRAME_SIZE, FRAME_SIZE, dx, dy, drawSize, drawSize);
        ctx.restore();
      } else {
        ctx.drawImage(sheet, col * FRAME_SIZE, row * FRAME_SIZE, FRAME_SIZE, FRAME_SIZE, dx, dy, drawSize, drawSize);
      }
    }

    function step(now) {
      if (cancelled) return;
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      sim.time += dt;

      const { feverActive: isFever, orderProgress: progress, isPlaying: playing, upgrades: upg } = propsRef.current;
      const hasCat = Number(upg?.cat || 0) > 0;
      const hasKettle = Number(upg?.kettle || 0) > 0;
      const hasKnifeRack = Number(upg?.knife || 0) > 0;
      const hasGoldBelt = Number(upg?.belt || 0) > 0;

      // ===== UPDATE =====
      sim.ferryX += 9 * dt;
      if (sim.ferryX > 256) sim.ferryX = 104;

      for (const r of sim.rain) {
        r.y += r.speed * dt;
        r.x -= r.speed * 0.22 * dt;
        if (r.y > 84) {
          r.y = 14;
          r.x = 112 + Math.random() * 136;
        }
      }

      for (const st of sim.steam) {
        st.y -= 10 * dt;
        st.life += dt * 0.65;
        if (st.life >= 1) {
          st.life = 0;
          st.y = 112;
        }
      }

      // Chef AI: ONLY walks when moving laterally along the counter; stands planted behind the prep board when chopping!
      const chef = sim.chef;
      chef.chopPhase += dt * (isFever ? 13 : 8.5);
      if (chef.stateTimer > 0) {
        chef.stateTimer -= dt;
        if (chef.stateTimer <= 0) chef.state = "chopping";
      }

      const dxChef = chef.targetX - chef.x;
      const chefIsWalking = Math.abs(dxChef) > 3;
      if (chefIsWalking) {
        chef.x += Math.sign(dxChef) * Math.min(Math.abs(dxChef), 92 * dt);
        chef.dirRow = dxChef > 0 ? 1 : 3;
        chef.walkTimer += dt * 8;
      } else {
        chef.dirRow = 2; // Face DOWN toward the prep board & guests!
      }

      const beltSpeed = isFever ? 0.14 : 0.08;
      for (const p of sim.ambientPlates) {
        p.t = (p.t + beltSpeed * dt) % 1;
      }

      for (let i = sim.deliveryPlates.length - 1; i >= 0; i -= 1) {
        const dp = sim.deliveryPlates[i];
        dp.progress += dt * (dp.spoiled ? 1.85 : 2.15);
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
            spawnParticles(30, 158, "#84cc16", 9);
          }
          sim.deliveryPlates.splice(i, 1);
        }
      }

      for (let i = sim.guests.length - 1; i >= 0; i -= 1) {
        const g = sim.guests[i];
        const seat = SEATS[g.seatIndex];

        if (g.state === "entering") {
          g.walkTimer += dt * 7.5;
          const dx = seat.x - g.x;
          const dy = seat.y - g.y;
          if (Math.abs(dx) > 3) {
            g.x += Math.sign(dx) * Math.min(Math.abs(dx), 96 * dt);
            g.dirRow = dx > 0 ? 1 : 3;
          } else if (Math.abs(dy) > 3) {
            g.y += Math.sign(dy) * Math.min(Math.abs(dy), 86 * dt);
            g.dirRow = dy > 0 ? 2 : 0;
          } else {
            g.x = seat.x;
            g.y = seat.y;
            g.dirRow = 0;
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
          g.walkTimer += dt * 7.5;
          const dx = DOOR_POS.x - g.x;
          const dy = DOOR_POS.y - g.y;
          if (Math.abs(dy) > 3) {
            g.y += Math.sign(dy) * Math.min(Math.abs(dy), 88 * dt);
            g.dirRow = dy > 0 ? 2 : 0;
          } else if (Math.abs(dx) > 3) {
            g.x += Math.sign(dx) * Math.min(Math.abs(dx), 102 * dt);
            g.dirRow = dx > 0 ? 1 : 3;
          } else {
            sim.guests.splice(i, 1);
          }
        } else if (g.moodTimer > 0) {
          g.moodTimer -= dt;
          if (g.moodTimer <= 0) g.mood = "idle";
        }
      }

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

      // ===== RENDER =====
      ctx.imageSmoothingEnabled = false;

      // 1. Rich Warm Cedar Izakaya Wall
      ctx.fillStyle = isFever ? "#2f1520" : "#22161f";
      ctx.fillRect(0, 0, LOGICAL_W, 128);
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      for (let x = 0; x < LOGICAL_W; x += 16) ctx.fillRect(x, 0, 1, 128);
      // Warm wainscotting trim
      ctx.fillStyle = "#3f2314";
      ctx.fillRect(0, 92, LOGICAL_W, 4);

      // 2. Tokyo Harbor Night Shoji Window with Passing Ferry Lights & Rain!
      ctx.save();
      ctx.beginPath();
      ctx.rect(110, 14, 140, 72);
      ctx.clip();

      ctx.fillStyle = isFever ? "#311234" : "#0d1a33";
      ctx.fillRect(110, 14, 140, 72);
      // Moon & subtle halo
      ctx.fillStyle = "rgba(254,240,138,0.12)";
      ctx.beginPath();
      ctx.arc(220, 26, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fef08a";
      ctx.fillRect(216, 22, 9, 9);
      ctx.fillStyle = isFever ? "#311234" : "#0d1a33";
      ctx.fillRect(219, 22, 6, 6);

      // Harbor Skyline
      ctx.fillStyle = "#17233a";
      ctx.fillRect(114, 52, 18, 22);
      ctx.fillRect(136, 44, 22, 30);
      ctx.fillRect(162, 50, 18, 24);
      ctx.fillRect(184, 40, 26, 34);
      ctx.fillRect(216, 48, 28, 26);
      // Glowing Tokyo Tower-like spire & windows
      ctx.fillStyle = "#fb7185";
      ctx.fillRect(196, 32, 2, 8);
      ctx.fillStyle = "#fbbf24";
      ctx.fillRect(140, 50, 2, 2);
      ctx.fillRect(148, 56, 2, 2);
      ctx.fillRect(190, 48, 2, 2);
      ctx.fillRect(200, 54, 2, 2);
      ctx.fillStyle = "#38bdf8";
      ctx.fillRect(168, 56, 2, 2);
      ctx.fillRect(224, 54, 2, 2);

      // Water Reflection Band + Gliding Harbor Ferry!
      ctx.fillStyle = "#0a1428";
      ctx.fillRect(110, 72, 140, 14);
      ctx.fillStyle = "#334155";
      ctx.fillRect(Math.round(sim.ferryX), 73, 18, 5);
      ctx.fillStyle = "#fde047";
      ctx.fillRect(Math.round(sim.ferryX) + 3, 74, 2, 2);
      ctx.fillRect(Math.round(sim.ferryX) + 8, 74, 2, 2);
      ctx.fillRect(Math.round(sim.ferryX) + 13, 74, 2, 2);
      ctx.fillStyle = "rgba(253,224,71,0.3)";
      ctx.fillRect(Math.round(sim.ferryX) + 2, 79, 14, 2);

      // Falling Rain
      ctx.fillStyle = "rgba(147,197,253,0.45)";
      for (const r of sim.rain) ctx.fillRect(Math.round(r.x), Math.round(r.y), 1, 6);
      ctx.restore();

      // Shoji Frame
      ctx.strokeStyle = "#5c3a21";
      ctx.lineWidth = 4;
      ctx.strokeRect(110, 14, 140, 72);
      ctx.fillStyle = "#452815";
      ctx.fillRect(179, 14, 2, 72);

      // Glowing Neon 寿司 Sign on Left Wall (subtle flicker!)
      const neonOn = Math.sin(sim.time * 1.8) > -0.92;
      ctx.fillStyle = "#180d14";
      ctx.fillRect(18, 34, 34, 22);
      ctx.strokeStyle = neonOn ? "#fb7185" : "#881337";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(18, 34, 34, 22);
      ctx.fillStyle = neonOn ? "#fda4af" : "#9f1239";
      ctx.font = "bold 10px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("寿司", 35, 49);

      // Stacked Sake Barrels (Left)
      ctx.fillStyle = "#f5f5f4";
      ctx.fillRect(60, 64, 18, 22);
      ctx.fillRect(80, 64, 18, 22);
      ctx.fillStyle = "#dc2626";
      ctx.fillRect(65, 70, 8, 6);
      ctx.fillRect(85, 70, 8, 6);
      ctx.fillStyle = "#1c1917";
      ctx.fillRect(60, 68, 18, 1);
      ctx.fillRect(60, 80, 18, 1);
      ctx.fillRect(80, 68, 18, 1);
      ctx.fillRect(80, 80, 18, 1);

      // Right Wall Menu Boards + Optional Upgraded Yanagiba Knife Rack!
      for (let i = 0; i < 4; i += 1) {
        const px = 264 + i * 19;
        ctx.fillStyle = "#b45309";
        ctx.fillRect(px, 28, 13, 30);
        ctx.fillStyle = "#fde68a";
        ctx.fillRect(px + 2, 30, 9, 26);
        ctx.fillStyle = "#292524";
        ctx.fillRect(px + 5, 34, 2, 16);
      }
      if (hasKnifeRack) {
        ctx.fillStyle = "#451a03";
        ctx.fillRect(268, 68, 64, 5);
        ctx.fillStyle = "#e2e8f0";
        ctx.fillRect(272, 69, 44, 2);
        ctx.fillStyle = "#fbbf24";
        ctx.fillRect(316, 68, 10, 4);
      }

      // Top Rafters & Red Noren Curtains
      ctx.fillStyle = "#3b2012";
      ctx.fillRect(0, 0, LOGICAL_W, 12);
      for (let x = 14; x < 92; x += 26) {
        ctx.fillStyle = isFever ? "#d97706" : "#9f1239";
        ctx.fillRect(x, 12, 22, 16);
        ctx.fillStyle = "#fef3c7";
        ctx.fillRect(x + 8, 17, 6, 4);
      }
      for (let x = 266; x < 344; x += 26) {
        ctx.fillStyle = isFever ? "#d97706" : "#9f1239";
        ctx.fillRect(x, 12, 22, 16);
        ctx.fillStyle = "#fef3c7";
        ctx.fillRect(x + 8, 17, 6, 4);
      }

      // 3. Back Kitchen Shelf (Rice Steamer + Upgraded Matcha Kettle + Waving Maneki-Neko!)
      ctx.fillStyle = "#4a2713";
      ctx.fillRect(0, 96, LOGICAL_W, 32);
      // Rising steam curls from kitchen steamers
      for (const st of sim.steam) {
        ctx.fillStyle = `rgba(255,255,255,${(1 - st.life) * 0.35})`;
        ctx.fillRect(Math.round(st.x + Math.sin(st.life * 6) * 3), Math.round(st.y), 3, 3);
      }
      // Upgraded Steaming Matcha Tea Kettle (Left counter)
      if (hasKettle) {
        ctx.fillStyle = "#065f46";
        ctx.fillRect(72, 104, 16, 12);
        ctx.fillStyle = "#34d399";
        ctx.fillRect(74, 106, 12, 4);
        ctx.fillStyle = "#fbbf24";
        ctx.fillRect(78, 102, 4, 2);
      }
      // Upgraded Waving Golden Maneki-Neko Lucky Cat (Right counter!)
      if (hasCat) {
        const pawY = Math.sin(sim.time * 6) > 0 ? 97 : 100;
        ctx.fillStyle = "#fbbf24";
        ctx.fillRect(272, 100, 14, 16);
        ctx.fillRect(273, 97, 3, 3);
        ctx.fillRect(282, 97, 3, 3);
        ctx.fillStyle = "#e11d48";
        ctx.fillRect(273, 108, 12, 3);
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(285, pawY, 4, 6);
      }

      // 4. Wooden Izakaya Floor
      ctx.fillStyle = "#2c1c14";
      ctx.fillRect(0, 128, LOGICAL_W, LOGICAL_H - 128);
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      for (let y = 138; y < LOGICAL_H; y += 14) ctx.fillRect(0, y, LOGICAL_W, 1);

      // Doorway Entrance Mat (Bottom-Right)
      ctx.fillStyle = "rgba(251,191,36,0.14)";
      ctx.fillRect(326, 214, 34, 46);

      // 5. CHEF STANDING BEHIND THE PREP COUNTER (clipped cleanly at counter top y=128 so zero floating feet!)
      const chefCol = chefIsWalking ? Math.floor(chef.walkTimer) % 4 : 1; // col 1 = planted stance!
      const chefBob =
        chef.state === "serving"
          ? -3
          : chef.state === "chopping" && !chefIsWalking
            ? Math.sin(chef.chopPhase) * 1.2
            : 0;
      const chefShakeX = chef.state === "shock" ? Math.sin(sim.time * 42) * 3 : 0;

      drawSpriteFrame(imgs.chef, chefCol, chef.dirRow, chef.x + chefShakeX, chef.y + chefBob, 50, 130);

      // Wooden Prep Counter + Glass Fish Display Case (Netacase) in front of the Chef!
      ctx.fillStyle = "#78350f";
      ctx.fillRect(62, 126, 236, 16);
      ctx.fillStyle = "#d97706";
      ctx.fillRect(62, 126, 236, 3);

      // Glass Fish Case (Left of Chef) stocked with colorful tuna/salmon/tamago!
      ctx.fillStyle = "rgba(186,230,253,0.28)";
      ctx.fillRect(72, 118, 56, 12);
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1;
      ctx.strokeRect(72, 118, 56, 12);
      ctx.fillStyle = "#ef4444";
      ctx.fillRect(76, 123, 12, 5);
      ctx.fillStyle = "#fb923c";
      ctx.fillRect(92, 123, 12, 5);
      ctx.fillStyle = "#facc15";
      ctx.fillRect(108, 123, 14, 5);

      // Chef's Active Hinoki Cutting Board & Animated Knife Slice right in front of Chef!
      const boardX = Math.round(chef.x - 16);
      ctx.fillStyle = "#fde68a";
      ctx.fillRect(boardX, 126, 32, 8);
      ctx.fillStyle = "#ef4444";
      ctx.fillRect(boardX + 6, 127, 16, 4);
      if (!chefIsWalking && chef.state === "chopping") {
        const knifeY = 120 + Math.abs(Math.sin(chef.chopPhase)) * 6;
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(boardX + 14, Math.round(knifeY), 14, 3);
        ctx.fillStyle = "#78350f";
        ctx.fillRect(boardX + 26, Math.round(knifeY - 1), 5, 4);
      }

      // 6. Oval Sushi Counter & Looped Conveyor Belt
      ctx.fillStyle = "#5c3317";
      ctx.beginPath();
      ctx.ellipse(180, 170, 154, 34, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#b45309";
      ctx.beginPath();
      ctx.ellipse(180, 163, 154, 32, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#261812";
      ctx.beginPath();
      ctx.ellipse(180, 162, 140, 23, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = isFever || hasGoldBelt ? "#fde047" : "#f59e0b";
      ctx.lineWidth = hasGoldBelt ? 3 : 2;
      ctx.stroke();

      ctx.fillStyle = "#78350f";
      ctx.beginPath();
      ctx.ellipse(180, 162, 114, 14, 0, 0, Math.PI * 2);
      ctx.fill();

      if (imgs.bin) ctx.drawImage(imgs.bin, 14, 146, 30, 30);

      // Ambient Gliding Sushi Plates around the Oval Belt
      const sortedAmbient = [...sim.ambientPlates]
        .map((p) => ({ ...p, ...getOvalBeltPoint(p.t) }))
        .sort((a, b) => a.y - b.y);
      for (const p of sortedAmbient) {
        const sprite = imgs.sushi[p.sushiIndex % imgs.sushi.length];
        if (sprite) ctx.drawImage(sprite, Math.round(p.x - 13), Math.round(p.y - 13), 26, 26);
      }

      // Active Delivery / Spoiled Plates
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
        if (sprite) ctx.drawImage(sprite, Math.round(curX - 16), Math.round(curY - 16), 32, 32);
      }

      // 7. 4 Bar Stools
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

      // 8. Guests (Walking, Sitting, Eating, Leaving)
      const sortedGuests = [...sim.guests].sort((a, b) => a.y - b.y);
      for (const g of sortedGuests) {
        const sheet = imgs.chars[g.charId];
        const col =
          g.state === "entering" || g.state === "leaving" ? Math.floor(g.walkTimer) % 4 : 1;
        const eatBounce = g.state === "eating" ? -Math.abs(Math.sin(sim.time * 16)) * 6 : 0;
        const sadShake = g.mood === "sad" ? Math.sin(sim.time * 36) * 2.5 : 0;

        ctx.fillStyle = "rgba(0,0,0,0.35)";
        ctx.beginPath();
        ctx.ellipse(g.x, g.y + 4, 13, 5, 0, 0, Math.PI * 2);
        ctx.fill();

        drawSpriteFrame(sheet, col, g.dirRow, g.x + sadShake, g.y + eatBounce, 48);

        if (g.state === "eating") {
          ctx.fillStyle = "#fde047";
          ctx.fillRect(Math.round(g.x - 16), Math.round(g.y - 42 + eatBounce), 4, 4);
          ctx.fillRect(Math.round(g.x + 12), Math.round(g.y - 46 + eatBounce), 3, 3);
        }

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

      // 9. Swaying Glowing Lanterns
      const sway = Math.sin(sim.time * 2.2) * 0.08;
      for (const lx of [28, 332]) {
        ctx.save();
        ctx.translate(lx, 6);
        ctx.rotate(lx < 180 ? sway : -sway);
        const grad = ctx.createRadialGradient(0, 24, 4, 0, 24, 36);
        grad.addColorStop(0, isFever ? "rgba(253,224,71,0.48)" : "rgba(251,146,60,0.34)");
        grad.addColorStop(1, "rgba(251,146,60,0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 24, 36, 0, Math.PI * 2);
        ctx.fill();
        if (imgs.lantern) ctx.drawImage(imgs.lantern, -14, 0, 28, 42);
        ctx.restore();
      }

      // 10. Slashes, Particles, Popups
      for (const sl of sim.slashes) {
        ctx.save();
        ctx.strokeStyle = `rgba(254,240,138,${Math.min(1, sl.life * 3.5)})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(sl.x - 24, sl.y + 6);
        ctx.lineTo(sl.x + 26, sl.y - 10);
        ctx.stroke();
        ctx.restore();
      }
      for (const pt of sim.particles) {
        ctx.fillStyle = pt.color;
        ctx.globalAlpha = Math.max(0, Math.min(1, pt.life * 1.5));
        ctx.fillRect(Math.round(pt.x), Math.round(pt.y), pt.size, pt.size);
      }
      ctx.globalAlpha = 1;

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
