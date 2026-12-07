"use client";

import { useEffect, useRef } from "react";

// 60fps Pixel-Art Interior Sushi Bar Simulation (Stardew Valley × Dave the Diver)
// Logical canvas: 320 x 200 (16:10) rendered with objectFit: "contain" so ZERO cropping ever happens!
// - Uses real Retro Diffusion izakaya-bg.png interior art (no flat ugly wall boxes)
// - Guests sit FACING THE CAMERA (row 2) so you see their faces, expressions & eating joy
// - Conveyor belt stays clean until YOUR correct answers spawn real sushi plates that zoom to guests
//   and grow a visible stack of eaten plates at each seat!

const LOGICAL_W = 320;
const LOGICAL_H = 200;
const FRAME_SIZE = 48;

const SEATS = [
  { id: 0, x: 64, y: 170, beltX: 64 },
  { id: 1, x: 128, y: 170, beltX: 128 },
  { id: 2, x: 192, y: 170, beltX: 192 },
  { id: 3, x: 256, y: 170, beltX: 256 },
];

const DOOR_POS = { x: 308, y: 192 };
const CHEF_HOME = { x: 160, y: 102 };
const CHAR_IDS = ["salaryman", "shiba", "gamer", "granny", "sumo", "vip"];

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export default function KaitenCanvas({
  activeCharId = "shiba",
  orderProgress = 100,
  feverActive = false,
  isPlaying = false,
  upgrades = {},
  activeOrder = null, // { word, orderType, promptLine, isVip, hintRevealed, reading, meaning }
  eventSignal = null,
}) {
  const canvasRef = useRef(null);
  const propsRef = useRef({ activeCharId, orderProgress, feverActive, isPlaying, upgrades, activeOrder });
  const lastSignalIdRef = useRef(null);

  useEffect(() => {
    propsRef.current = { activeCharId, orderProgress, feverActive, isPlaying, upgrades, activeOrder };
  }, [activeCharId, orderProgress, feverActive, isPlaying, upgrades, activeOrder]);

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
      sim.chef.stateTimer = 0.72;
      sim.chef.targetX = Math.max(82, Math.min(238, seat.x));

      // Crisp chopping slash + sparks right on Chef's hinoki cutting board!
      sim.slashes.push({ x: sim.chef.x, y: 112, life: 0.34 });

      // Launch YOUR earned sushi plate down the conveyor track straight to the guest's stool!
      sim.deliveryPlates.push({
        x: sim.chef.x,
        y: 126,
        targetX: seat.beltX,
        targetY: 142,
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
          life: 1.2,
        });
      }
    } else if (eventSignal.type === "spoil") {
      sim.chef.state = "shock";
      sim.chef.stateTimer = 0.85;

      sim.deliveryPlates.push({
        x: sim.chef.x,
        y: 126,
        targetX: 24,
        targetY: 138,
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
        text: "MISS",
        color: "#fb7185",
        life: 0.9,
      });
    }
  }, [eventSignal]);

  useEffect(() => {
    const sim = simRef.current;
    if (!sim || !activeCharId) return;

    const existing = sim.guests.find((g) => g.charId === activeCharId && g.state !== "leaving");
    if (existing) {
      sim.activeSeatIndex = existing.seatIndex;
      sim.chef.targetX = Math.max(82, Math.min(238, SEATS[existing.seatIndex].x));
      return;
    }

    const nextSeat = (sim.activeSeatIndex + 1) % SEATS.length;
    const occupant = sim.guests.find((g) => g.seatIndex === nextSeat && g.state !== "leaving");
    if (occupant) occupant.state = "leaving";

    sim.activeSeatIndex = nextSeat;
    sim.chef.targetX = Math.max(82, Math.min(238, SEATS[nextSeat].x));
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
      platesEaten: 0,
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
      beltOffset: 0,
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
        { id: "g0", charId: "salaryman", seatIndex: 0, x: SEATS[0].x, y: SEATS[0].y, dirRow: 2, walkTimer: 0, state: "seated", mood: "idle", moodTimer: 0, eatTimer: 0, platesEaten: 0 },
        { id: "g1", charId: propsRef.current.activeCharId || "shiba", seatIndex: 1, x: SEATS[1].x, y: SEATS[1].y, dirRow: 2, walkTimer: 0, state: "seated", mood: "idle", moodTimer: 0, eatTimer: 0, platesEaten: 0 },
        { id: "g2", charId: "gamer", seatIndex: 2, x: SEATS[2].x, y: SEATS[2].y, dirRow: 2, walkTimer: 0, state: "seated", mood: "idle", moodTimer: 0, eatTimer: 0, platesEaten: 0 },
      ],
      deliveryPlates: [],
      particles: [],
      slashes: [],
      popups: [],
    };
    simRef.current = sim;

    const imgs = {
      bg: null,
      chef: null,
      chars: {},
      sushi: [],
      sushiVip: null,
      sushiSpoiled: null,
      lantern: null,
      bin: null,
    };

    Promise.all([
      loadImage("/sprites/kaiten/izakaya-bg.png").then((i) => { imgs.bg = i; }),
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
        const speed = 22 + Math.random() * 34;
        sim.particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 18,
          color,
          size: Math.random() > 0.5 ? 3 : 2,
          life: 0.6 + Math.random() * 0.35,
        });
      }
    }

    function drawSpriteFrame(sheet, col, row, x, y, drawSize = 44, clipBottomY = null) {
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
      const hasGoldBelt = Number(upg?.belt || 0) > 0;

      sim.beltOffset = (sim.beltOffset + (isFever ? 42 : 24) * dt) % 24;

      // Chef AI: stands behind counter chopping, only walks laterally to serve!
      const chef = sim.chef;
      chef.chopPhase += dt * (isFever ? 12 : 8);
      if (chef.stateTimer > 0) {
        chef.stateTimer -= dt;
        if (chef.stateTimer <= 0) chef.state = "chopping";
      }

      const dxChef = chef.targetX - chef.x;
      const chefIsWalking = Math.abs(dxChef) > 3;
      if (chefIsWalking) {
        chef.x += Math.sign(dxChef) * Math.min(Math.abs(dxChef), 90 * dt);
        chef.dirRow = dxChef > 0 ? 1 : 3;
        chef.walkTimer += dt * 8;
      } else {
        chef.dirRow = 2; // Face camera & cutting board!
      }

      // Earned sushi plates gliding along the belt to the guest!
      for (let i = sim.deliveryPlates.length - 1; i >= 0; i -= 1) {
        const dp = sim.deliveryPlates[i];
        dp.progress += dt * (dp.spoiled ? 1.9 : 2.1);
        if (dp.progress >= 1) {
          if (!dp.spoiled) {
            const guest = sim.guests.find((g) => g.seatIndex === dp.seatIndex && g.state !== "leaving");
            if (guest) {
              guest.state = "eating";
              guest.eatTimer = 1.3;
              guest.mood = "happy";
              guest.platesEaten = Math.min(6, (guest.platesEaten || 0) + 1);
              spawnParticles(guest.x, guest.y - 24, "#fde047", 9);
              spawnParticles(guest.x, guest.y - 26, "#fb7185", 5);
            }
          } else {
            spawnParticles(24, 136, "#84cc16", 8);
          }
          sim.deliveryPlates.splice(i, 1);
        }
      }

      // Guests walking in, sitting FACING CAMERA (dirRow = 2), eating, walking out!
      for (let i = sim.guests.length - 1; i >= 0; i -= 1) {
        const g = sim.guests[i];
        const seat = SEATS[g.seatIndex];

        if (g.state === "entering") {
          g.walkTimer += dt * 7.5;
          const dx = seat.x - g.x;
          const dy = seat.y - g.y;
          if (Math.abs(dx) > 3) {
            g.x += Math.sign(dx) * Math.min(Math.abs(dx), 94 * dt);
            g.dirRow = dx > 0 ? 1 : 3;
          } else if (Math.abs(dy) > 3) {
            g.y += Math.sign(dy) * Math.min(Math.abs(dy), 84 * dt);
            g.dirRow = dy > 0 ? 2 : 0;
          } else {
            g.x = seat.x;
            g.y = seat.y;
            g.dirRow = 2; // FACE CAMERA!
            g.state = "seated";
          }
        } else if (g.state === "eating") {
          g.eatTimer -= dt;
          g.dirRow = 2; // FACE CAMERA while happily eating!
          if (g.eatTimer <= 0) {
            g.state = "seated";
            g.mood = "idle";
          }
        } else if (g.state === "leaving") {
          g.walkTimer += dt * 7.5;
          const dx = DOOR_POS.x - g.x;
          const dy = DOOR_POS.y - g.y;
          if (Math.abs(dy) > 3) {
            g.y += Math.sign(dy) * Math.min(Math.abs(dy), 86 * dt);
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

      for (let i = sim.particles.length - 1; i >= 0; i -= 1) {
        const pt = sim.particles[i];
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vy += 85 * dt;
        pt.life -= dt;
        if (pt.life <= 0) sim.particles.splice(i, 1);
      }
      for (let i = sim.slashes.length - 1; i >= 0; i -= 1) {
        sim.slashes[i].life -= dt;
        if (sim.slashes[i].life <= 0) sim.slashes.splice(i, 1);
      }
      for (let i = sim.popups.length - 1; i >= 0; i -= 1) {
        sim.popups[i].y -= 24 * dt;
        sim.popups[i].life -= dt;
        if (sim.popups[i].life <= 0) sim.popups.splice(i, 1);
      }

      // ===== RENDER REAL RETRO DIFFUSION INTERIOR + ANIMATED SPRITES =====
      ctx.imageSmoothingEnabled = false;

      // 1. Real Retro Diffusion Izakaya Interior Art (top 65%) + Warm Wood Floor (bottom 35%)
      if (imgs.bg) {
        ctx.drawImage(imgs.bg, 0, 0, LOGICAL_W, 148);
        // Subtle warm darkening so characters & sushi pop cleanly!
        ctx.fillStyle = isFever ? "rgba(60,20,10,0.22)" : "rgba(12,8,16,0.24)";
        ctx.fillRect(0, 0, LOGICAL_W, 148);
      } else {
        ctx.fillStyle = "#1d141c";
        ctx.fillRect(0, 0, LOGICAL_W, 148);
      }

      // Cozy Tatami/Cedar Floor
      ctx.fillStyle = "#261812";
      ctx.fillRect(0, 148, LOGICAL_W, LOGICAL_H - 148);
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      for (let y = 156; y < LOGICAL_H; y += 12) ctx.fillRect(0, y, LOGICAL_W, 1);

      // 2. Chef Behind Hinoki Prep Counter (clipped cleanly at y=114 so waist rests behind counter!)
      const chefCol = chefIsWalking ? Math.floor(chef.walkTimer) % 4 : 1;
      const chefBob = chef.state === "serving" ? -2.5 : !chefIsWalking ? Math.sin(chef.chopPhase) * 1.1 : 0;
      const chefShake = chef.state === "shock" ? Math.sin(sim.time * 40) * 3 : 0;
      drawSpriteFrame(imgs.chef, chefCol, chef.dirRow, chef.x + chefShake, chef.y + chefBob, 48, 114);

      // Hinoki Prep Counter + Glass Fish Display Case + Chef's Cutting Board
      ctx.fillStyle = "#78350f";
      ctx.fillRect(36, 110, 248, 16);
      ctx.fillStyle = "#d97706";
      ctx.fillRect(36, 110, 248, 3);

      // Glass Netacase Fish Display (Left)
      ctx.fillStyle = "rgba(186,230,253,0.28)";
      ctx.fillRect(46, 102, 50, 11);
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1;
      ctx.strokeRect(46, 102, 50, 11);
      ctx.fillStyle = "#ef4444";
      ctx.fillRect(50, 107, 11, 4);
      ctx.fillStyle = "#fb923c";
      ctx.fillRect(65, 107, 11, 4);
      ctx.fillStyle = "#facc15";
      ctx.fillRect(80, 107, 12, 4);

      // Chef's Active Cutting Board + Animated Slicing Knife & Tuna!
      const boardX = Math.round(chef.x - 15);
      ctx.fillStyle = "#fde68a";
      ctx.fillRect(boardX, 110, 30, 8);
      ctx.fillStyle = "#ef4444";
      ctx.fillRect(boardX + 5, 111, 16, 4);
      if (!chefIsWalking && chef.state === "chopping") {
        const knifeY = 104 + Math.abs(Math.sin(chef.chopPhase)) * 6;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(boardX + 12, Math.round(knifeY), 14, 2.5);
        ctx.fillStyle = "#78350f";
        ctx.fillRect(boardX + 24, Math.round(knifeY - 1), 5, 4);
      }

      // Upgraded Waving Maneki-Neko & Steaming Matcha Kettle on Counter!
      if (hasKettle) {
        ctx.fillStyle = "#065f46";
        ctx.fillRect(236, 101, 14, 11);
        ctx.fillStyle = "#34d399";
        ctx.fillRect(238, 103, 10, 3);
      }
      if (hasCat) {
        const pawY = Math.sin(sim.time * 6) > 0 ? 97 : 100;
        ctx.fillStyle = "#fbbf24";
        ctx.fillRect(256, 99, 13, 14);
        ctx.fillStyle = "#e11d48";
        ctx.fillRect(257, 106, 11, 2);
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(268, pawY, 4, 5);
      }

      // 3. Clean Kaiten Conveyor Belt Track (Empty until YOU earn sushi!)
      ctx.fillStyle = "#261812";
      ctx.fillRect(14, 124, 292, 24);
      ctx.fillStyle = isFever || hasGoldBelt ? "#fde047" : "#f59e0b";
      ctx.fillRect(14, 124, 292, 2);
      ctx.fillRect(14, 146, 292, 2);

      // Subtle moving conveyor slats
      ctx.fillStyle = "rgba(251,191,36,0.16)";
      for (let x = 14 + sim.beltOffset; x < 304; x += 24) {
        ctx.fillRect(Math.round(x), 127, 8, 18);
      }

      // Kitchen Trash Bin on left edge
      if (imgs.bin) ctx.drawImage(imgs.bin, 10, 122, 24, 24);

      // Earned Delivery / Spoiled Plates Zipping Down the Belt!
      for (const dp of sim.deliveryPlates) {
        const t = Math.min(1, dp.progress);
        const curX = dp.x + (dp.targetX - dp.x) * t;
        const arcY = dp.spoiled ? -Math.sin(t * Math.PI) * 34 : -Math.sin(t * Math.PI) * 6;
        const curY = dp.y + (dp.targetY - dp.y) * t + arcY;
        const sprite = dp.spoiled
          ? imgs.sushiSpoiled
          : dp.isVip
            ? imgs.sushiVip
            : imgs.sushi[dp.sushiIndex % imgs.sushi.length];
        if (sprite) ctx.drawImage(sprite, Math.round(curX - 15), Math.round(curY - 15), 30, 30);
      }

      // 4. Bar Stools & Front-Facing Guests (row 2 = looking right at the camera!)
      for (const seat of SEATS) {
        const isActive = playing && seat.id === sim.activeSeatIndex;
        if (isActive) {
          ctx.strokeStyle = isFever ? "#fde047" : "#fb7185";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(seat.x, seat.y + 4, 16, 6, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = "#5c3317";
        ctx.beginPath();
        ctx.ellipse(seat.x, seat.y + 2, 11, 4, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      const sortedGuests = [...sim.guests].sort((a, b) => a.y - b.y);
      for (const g of sortedGuests) {
        const sheet = imgs.chars[g.charId];
        const col = g.state === "entering" || g.state === "leaving" ? Math.floor(g.walkTimer) % 4 : 1;
        const eatBounce = g.state === "eating" ? -Math.abs(Math.sin(sim.time * 16)) * 5 : 0;
        const sadShake = g.mood === "sad" ? Math.sin(sim.time * 36) * 2.5 : 0;

        // Visible Stack of Earned Plates beside each seated guest!
        if (g.state !== "entering" && g.platesEaten > 0) {
          for (let p = 0; p < g.platesEaten; p += 1) {
            ctx.fillStyle = p % 2 === 0 ? "#38bdf8" : "#fbbf24";
            ctx.fillRect(Math.round(g.x + 15), Math.round(g.y - 12 - p * 3), 10, 2);
          }
        }

        drawSpriteFrame(sheet, col, g.dirRow, g.x + sadShake, g.y + eatBounce, 44);

        if (g.state === "eating") {
          ctx.fillStyle = "#fde047";
          ctx.fillRect(Math.round(g.x - 14), Math.round(g.y - 38 + eatBounce), 3, 3);
          ctx.fillRect(Math.round(g.x + 11), Math.round(g.y - 42 + eatBounce), 3, 3);
        }

        if (playing && g.seatIndex === sim.activeSeatIndex && g.state === "seated") {
          const barW = 30;
          const bx = Math.round(g.x - barW / 2);
          const by = Math.round(g.y - 42);
          ctx.fillStyle = "rgba(15,23,42,0.85)";
          ctx.fillRect(bx - 1, by - 1, barW + 2, 5);
          ctx.fillStyle = progress > 35 ? "#10b981" : "#f43f5e";
          ctx.fillRect(bx, by, Math.round((barW * Math.max(0, progress)) / 100), 3);
        }
      }

      // 5. Swaying Glowing Lanterns
      const sway = Math.sin(sim.time * 2.1) * 0.08;
      for (const lx of [24, 296]) {
        ctx.save();
        ctx.translate(lx, 4);
        ctx.rotate(lx < 160 ? sway : -sway);
        const grad = ctx.createRadialGradient(0, 20, 4, 0, 20, 30);
        grad.addColorStop(0, isFever ? "rgba(253,224,71,0.45)" : "rgba(251,146,60,0.3)");
        grad.addColorStop(1, "rgba(251,146,60,0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 20, 30, 0, Math.PI * 2);
        ctx.fill();
        if (imgs.lantern) ctx.drawImage(imgs.lantern, -12, 0, 24, 36);
        ctx.restore();
      }

      // 6. IN-WORLD FLOATING KANJI / ORDER SPEECH BUBBLE RIGHT ABOVE THE SUSHI BAR!
      // Keeps the player's eyes LOCKED ON THE GAME WORLD (Chef, Belt & Guests) instead of the bottom!
      const { activeOrder: ord } = propsRef.current;
      if (playing && ord) {
        const activeSeat = SEATS[sim.activeSeatIndex] || SEATS[1];
        const isKanjiBig = ord.orderType === "read" || ord.orderType === "choice";
        const boxW = isKanjiBig ? Math.max(96, Math.min(180, (ord.word?.length || 2) * 26 + 38)) : 238;
        const boxH = ord.hintRevealed ? 50 : isKanjiBig ? 40 : 44;
        const boxX = Math.max(12, Math.min(LOGICAL_W - boxW - 12, Math.round(activeSeat.x - boxW / 2)));
        const boxY = 30;

        // Warm drop shadow
        ctx.fillStyle = "rgba(0,0,0,0.48)";
        ctx.fillRect(boxX + 2, boxY + 3, boxW, boxH);

        // Wooden-rimmed cream speech ticket
        ctx.fillStyle = ord.isVip ? "#fef3c7" : "#fffbeb";
        ctx.fillRect(boxX, boxY, boxW, boxH);
        ctx.strokeStyle = ord.isVip ? "#f59e0b" : "#b45309";
        ctx.lineWidth = 2;
        ctx.strokeRect(boxX, boxY, boxW, boxH);

        // Pointer triangle toward the ordering guest
        const ptrX = Math.max(boxX + 12, Math.min(boxX + boxW - 12, activeSeat.x));
        ctx.fillStyle = ord.isVip ? "#fef3c7" : "#fffbeb";
        ctx.beginPath();
        ctx.moveTo(ptrX - 5, boxY + boxH);
        ctx.lineTo(ptrX + 5, boxY + boxH);
        ctx.lineTo(ptrX, boxY + boxH + 7);
        ctx.closePath();
        ctx.fill();

        // Patience fuse along bottom of ticket
        ctx.fillStyle = "#fde68a";
        ctx.fillRect(boxX + 4, boxY + boxH - 6, boxW - 8, 3);
        ctx.fillStyle = progress > 35 ? "#10b981" : "#e11d48";
        ctx.fillRect(boxX + 4, boxY + boxH - 6, Math.round(((boxW - 8) * Math.max(0, progress)) / 100), 3);

        // Crisp Kanji or Audio/Cloze text right inside the restaurant!
        ctx.textAlign = "center";
        ctx.fillStyle = "#0f172a";
        if (isKanjiBig) {
          ctx.font = "900 22px sans-serif";
          ctx.fillText(ord.word || "", boxX + boxW / 2, boxY + 25);
        } else if (ord.orderType === "audio") {
          ctx.font = "800 11px sans-serif";
          ctx.fillStyle = "#b45309";
          ctx.fillText("🎧 LISTEN & PICK", boxX + boxW / 2, boxY + 16);
          ctx.fillStyle = "#0f172a";
          ctx.font = "800 12px sans-serif";
          ctx.fillText("どの言葉のことかな？", boxX + boxW / 2, boxY + 32);
        } else {
          ctx.font = "800 11.5px sans-serif";
          const txt = String(ord.promptLine || "");
          if (txt.length > 17) {
            ctx.fillText(txt.slice(0, 17), boxX + boxW / 2, boxY + 17);
            ctx.fillText(txt.slice(17, 34), boxX + boxW / 2, boxY + 32);
          } else {
            ctx.fillText(txt, boxX + boxW / 2, boxY + 26);
          }
        }

        if (ord.hintRevealed) {
          ctx.font = "800 10px sans-serif";
          ctx.fillStyle = "#e11d48";
          ctx.fillText(`${ord.reading} · ${ord.meaning}`.slice(0, 28), boxX + boxW / 2, boxY + boxH - 10);
        }
      }

      // 7. Slashes, Particles, Popups
      for (const sl of sim.slashes) {
        ctx.save();
        ctx.strokeStyle = `rgba(254,240,138,${Math.min(1, sl.life * 3.5)})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(sl.x - 22, sl.y + 6);
        ctx.lineTo(sl.x + 24, sl.y - 8);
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
        objectFit: "contain",
        background: "#1a1116",
        imageRendering: "pixelated",
        display: "block",
      }}
    />
  );
}
