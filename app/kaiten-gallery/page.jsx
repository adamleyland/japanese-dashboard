"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Flame,
  Moon,
  Pause,
  Play,
  Sparkles,
  Sun,
  Trash2,
  Utensils,
  Volume2,
} from "lucide-react";
import KaitenCanvas from "@/components/v2/KaitenCanvas";
import KaitenExterior from "@/components/v2/KaitenExterior";
import { CHEF_FORMS, KAITEN_CHARACTERS, KAITEN_UPGRADES } from "@/data/kaitenVocab";
import {
  BAKED_VOICE_MANIFEST,
  playBakedVoice,
  playFeverFanfare,
  playKnifeChop,
  playLevelUpSfx,
  playServeChime,
  playShojiDoorSfx,
  playSpoilSfx,
  playTaikoDrumSfx,
  preloadBakedVoices,
  unlockAudio,
} from "@/lib/sushiAudio";

const PIXEL_STYLE = { imageRendering: "pixelated", display: "block" };

function SpriteSheetPlayer({ src, label, cols = 4, rows = 4, frameW = 64, frameH = 64, fps = 8, size = 112 }) {
  const canvasRef = useRef(null);
  const [playing, setPlaying] = useState(true);
  const [frame, setFrame] = useState(0);
  const total = cols * rows;

  useEffect(() => {
    if (!playing) return undefined;
    const id = window.setInterval(() => {
      setFrame((f) => (f + 1) % total);
    }, Math.round(1000 / fps));
    return () => window.clearInterval(id);
  }, [fps, playing, total]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    let active = true;
    const img = new Image();
    img.onload = () => {
      if (!active) return;
      ctx.clearRect(0, 0, frameW, frameH);
      ctx.imageSmoothingEnabled = false;
      const c = frame % cols;
      const r = Math.floor(frame / cols);
      ctx.drawImage(img, c * frameW, r * frameH, frameW, frameH, 0, 0, frameW, frameH);
    };
    img.src = src;
    return () => {
      active = false;
    };
  }, [cols, frame, frameH, frameW, src]);

  return (
    <div
      style={{
        background: "#161922",
        border: "1px solid rgba(255,255,255,0.1)",
        borderRadius: "14px",
        padding: "10px",
        display: "grid",
        justifyItems: "center",
        gap: "6px",
      }}
    >
      <div
        style={{
          width: `${size}px`,
          height: `${size}px`,
          borderRadius: "10px",
          background:
            "repeating-conic-gradient(#1f2430 0% 25%, #272d3d 0% 50%) 50% / 14px 14px",
          display: "grid",
          placeItems: "center",
          overflow: "hidden",
        }}
      >
        <canvas
          ref={canvasRef}
          width={frameW}
          height={frameH}
          style={{ width: `${size - 8}px`, height: `${size - 8}px`, imageRendering: "pixelated" }}
        />
      </div>
      <div style={{ fontSize: "12px", fontWeight: 800, color: "#f8fafc", textAlign: "center" }}>{label}</div>
      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          style={{
            padding: "4px 8px",
            borderRadius: "8px",
            border: "1px solid rgba(255,255,255,0.16)",
            background: "rgba(255,255,255,0.08)",
            color: "#f8fafc",
            fontSize: "11px",
            fontWeight: 700,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: "4px",
          }}
        >
          {playing ? <Pause size={11} /> : <Play size={11} />}
          F{frame + 1}/{total}
        </button>
      </div>
    </div>
  );
}

export default function KaitenGalleryPage() {
  const [timeMode, setTimeMode] = useState("day");
  const [season, setSeason] = useState("spring");
  const [doorOpen, setDoorOpen] = useState(false);
  const [previewLevel, setPreviewLevel] = useState(35);
  const [fever, setFever] = useState(false);
  const [lastOrder, setLastOrder] = useState(false);
  const [activeCharId, setActiveCharId] = useState("shiba");
  const [eventSignal, setEventSignal] = useState(null);

  useEffect(() => {
    preloadBakedVoices();
  }, []);

  const previewUpgrades =
    previewLevel >= 20
      ? { knife: 4, kettle: 4, cat: 4, belt: 4 }
      : previewLevel >= 10
        ? { knife: 2, kettle: 2, cat: 2, belt: 2 }
        : { knife: 0, kettle: 0, cat: 0, belt: 0 };

  function triggerServe(isVip = false) {
    unlockAudio();
    playServeChime(isVip ? 6 : 2, isVip);
    void playBakedVoice(isVip ? "chef-yosha" : "chef-omachi");
    setEventSignal({
      id: `gal_${Date.now()}`,
      type: "serve",
      sushiIndex: Math.floor(Math.random() * 6),
      isVip,
      text: isVip ? "VIP +¥960" : "+¥320",
    });
  }

  function triggerSpoil() {
    unlockAudio();
    playSpoilSfx();
    void playBakedVoice("chef-mottainai");
    setEventSignal({
      id: `gal_${Date.now()}`,
      type: "spoil",
      sushiIndex: 0,
      isVip: false,
    });
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        background: "#0b0e14",
        color: "#f8fafc",
        padding: "20px 16px 64px",
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      <div style={{ maxWidth: "1100px", margin: "0 auto", display: "grid", gap: "22px" }}>
        {/* Header */}
        <header style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <Link
              href="/"
              style={{
                padding: "8px 12px",
                borderRadius: "10px",
                background: "rgba(255,255,255,0.08)",
                border: "1px solid rgba(255,255,255,0.14)",
                color: "#f8fafc",
                textDecoration: "none",
                fontSize: "13px",
                fontWeight: 700,
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
              }}
            >
              <ArrowLeft size={15} /> Back to App
            </Link>
            <div>
              <h1 style={{ margin: 0, fontSize: "22px", fontWeight: 900 }}>
                KaitenKotoba Art, Animation &amp; Audio Board
              </h1>
              <p style={{ margin: "2px 0 0", fontSize: "13px", color: "#94a3b8" }}>
                Live visual review board for every Retro Diffusion scene, sprite sheet, Stardew portrait &amp; voice clip
              </p>
            </div>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
            <button
              type="button"
              onClick={() => setTimeMode((m) => (m === "day" ? "night" : "day"))}
              style={{
                padding: "8px 12px",
                borderRadius: "10px",
                border: "1px solid rgba(251,191,36,0.4)",
                background: timeMode === "night" ? "#1e1b4b" : "#f59e0b",
                color: timeMode === "night" ? "#fde047" : "#111827",
                fontWeight: 800,
                fontSize: "12.5px",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
              }}
            >
              {timeMode === "night" ? <Moon size={14} /> : <Sun size={14} />}
              {timeMode === "night" ? "Night Mode" : "Day Mode"}
            </button>
            {[
              { lv: 1, label: "T1 (Lv.1)" },
              { lv: 6, label: "T2 (Lv.6)" },
              { lv: 12, label: "T3 (Lv.12)" },
              { lv: 20, label: "T4 (Lv.20)" },
              { lv: 30, label: "T5 (Lv.30)" },
              { lv: 42, label: "T6 (Lv.42)" },
            ].map(({ lv, label }) => (
              <button
                key={lv}
                type="button"
                onClick={() => setPreviewLevel(lv)}
                style={{
                  padding: "8px 10px",
                  borderRadius: "10px",
                  border: previewLevel === lv ? "1.5px solid #fbbf24" : "1px solid rgba(255,255,255,0.14)",
                  background: previewLevel === lv ? "rgba(245,158,11,0.2)" : "rgba(255,255,255,0.06)",
                  color: previewLevel === lv ? "#fde047" : "#cbd5e1",
                  fontWeight: 800,
                  fontSize: "12px",
                  cursor: "pointer",
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </header>

        {/* SECTION 1: LIVE EXTERIOR (DAY VS NIGHT MATCHED) + LIVE INTERIOR SANDBOX */}
        <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "16px" }}>
          <div style={{ background: "#12161f", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "18px", padding: "14px", display: "grid", gap: "10px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ fontSize: "11px", fontWeight: 800, color: "#fbbf24", textTransform: "uppercase" }}>Matched Day &amp; Night Exterior</div>
                <div style={{ fontSize: "15px", fontWeight: 900 }}>224×192 Pixel-Identical Storefront + Sliding Doors</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  unlockAudio();
                  if (!doorOpen) playShojiDoorSfx();
                  setDoorOpen((d) => !d);
                }}
                style={{
                  padding: "6px 10px",
                  borderRadius: "9px",
                  border: "1px solid rgba(255,255,255,0.18)",
                  background: doorOpen ? "#e11d48" : "rgba(255,255,255,0.08)",
                  color: "#fff",
                  fontSize: "12px",
                  fontWeight: 800,
                  cursor: "pointer",
                }}
              >
                {doorOpen ? "Close Doors" : "Open Doors"}
              </button>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
              {[
                { key: "spring", label: "Spring 🌸" },
                { key: "summer", label: "Summer ☀️" },
                { key: "autumn", label: "Autumn 🍁" },
                { key: "winter", label: "Winter ❄️" },
              ].map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setSeason(s.key)}
                  style={{
                    padding: "5px 9px",
                    borderRadius: "8px",
                    border: season === s.key ? "1.5px solid #fbbf24" : "1px solid rgba(255,255,255,0.12)",
                    background: season === s.key ? "rgba(251,191,36,0.2)" : "rgba(255,255,255,0.05)",
                    color: season === s.key ? "#fde047" : "#cbd5e1",
                    fontSize: "11.5px",
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <div style={{ position: "relative", width: "100%", aspectRatio: "224 / 192", borderRadius: "12px", overflow: "hidden", border: "1px solid rgba(255,255,255,0.12)" }}>
              <KaitenExterior forceMode={timeMode} forceSeason={season} opening={doorOpen} chefLevel={previewLevel} upgrades={previewUpgrades} />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "6px" }}>
              {[
                { src: "/sprites/kaiten/exterior-spring-day.png", label: "Spring Day" },
                { src: "/sprites/kaiten/exterior-day.png", label: "Summer Day" },
                { src: "/sprites/kaiten/exterior-autumn-day.png", label: "Autumn Day" },
                { src: "/sprites/kaiten/exterior-winter-day.png", label: "Winter Day" },
                { src: "/sprites/kaiten/exterior-spring-night.png", label: "Spring Night" },
                { src: "/sprites/kaiten/exterior-night.png", label: "Summer Night" },
                { src: "/sprites/kaiten/exterior-autumn-night.png", label: "Autumn Night" },
                { src: "/sprites/kaiten/exterior-winter-night.png", label: "Winter Night" },
              ].map((item) => (
                <div key={item.src} style={{ display: "grid", gap: "3px" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={item.src} alt={item.label} style={{ ...PIXEL_STYLE, width: "100%", borderRadius: "6px" }} />
                  <span style={{ fontSize: "9.5px", fontWeight: 700, color: "#94a3b8", textAlign: "center" }}>{item.label}</span>
                </div>
              ))}
            </div>
          </div>

          <div style={{ background: "#12161f", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "18px", padding: "14px", display: "grid", gap: "10px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <div>
                <div style={{ fontSize: "11px", fontWeight: 800, color: "#34d399", textTransform: "uppercase" }}>Cohesive 5-Layer Interior Sandbox</div>
                <div style={{ fontSize: "15px", fontWeight: 900 }}>Test Serve, Bin Toss, Fever &amp; Upgrades Live</div>
              </div>
            </div>
            <div style={{ position: "relative", width: "100%", aspectRatio: "256 / 160", borderRadius: "12px", overflow: "hidden", border: "1px solid rgba(255,255,255,0.12)" }}>
              <KaitenCanvas
                activeCharId={activeCharId}
                orderProgress={fever ? 80 : 25}
                feverActive={fever}
                lastOrderActive={lastOrder}
                timeMode={timeMode}
                isPlaying
                chefLevel={previewLevel}
                upgrades={previewUpgrades}
                eventSignal={eventSignal}
              />
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
              <button type="button" onClick={() => triggerServe(false)} style={{ padding: "7px 11px", borderRadius: "9px", border: "none", background: "#10b981", color: "#fff", fontWeight: 800, fontSize: "12px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "5px" }}>
                <Utensils size={13} /> Serve Right
              </button>
              <button type="button" onClick={() => triggerServe(true)} style={{ padding: "7px 11px", borderRadius: "9px", border: "none", background: "#f59e0b", color: "#111827", fontWeight: 800, fontSize: "12px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "5px" }}>
                <Sparkles size={13} /> VIP Serve
              </button>
              <button type="button" onClick={triggerSpoil} style={{ padding: "7px 11px", borderRadius: "9px", border: "none", background: "#e11d48", color: "#fff", fontWeight: 800, fontSize: "12px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "5px" }}>
                <Trash2 size={13} /> Miss → Bin Toss!
              </button>
              <button type="button" onClick={() => setFever((f) => !f)} style={{ padding: "7px 11px", borderRadius: "9px", border: "1px solid rgba(251,191,36,0.45)", background: fever ? "#fbbf24" : "rgba(255,255,255,0.06)", color: fever ? "#111827" : "#fde047", fontWeight: 800, fontSize: "12px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "4px" }}>
                <Flame size={13} /> Fever
              </button>
              <button type="button" onClick={() => setLastOrder((l) => !l)} style={{ padding: "7px 11px", borderRadius: "9px", border: "1px solid rgba(244,63,94,0.45)", background: lastOrder ? "#e11d48" : "rgba(255,255,255,0.06)", color: "#fda4af", fontWeight: 800, fontSize: "12px", cursor: "pointer" }}>
                Last Order
              </button>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
              {KAITEN_CHARACTERS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setActiveCharId(c.id)}
                  style={{
                    padding: "4px 8px",
                    borderRadius: "8px",
                    border: activeCharId === c.id ? "1.5px solid #fbbf24" : "1px solid rgba(255,255,255,0.12)",
                    background: activeCharId === c.id ? "rgba(251,191,36,0.18)" : "rgba(255,255,255,0.04)",
                    color: "#f8fafc",
                    fontSize: "11px",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  Call {c.name}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION 2: LIVE ANIMATED SPRITE SHEETS */}
        <section style={{ background: "#12161f", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "18px", padding: "16px", display: "grid", gap: "12px" }}>
          <div>
            <div style={{ fontSize: "11px", fontWeight: 800, color: "#f472b6", textTransform: "uppercase" }}>Retro Diffusion Sprite Sheets</div>
            <h2 style={{ margin: "2px 0 0", fontSize: "17px", fontWeight: 900 }}>Live Character Animations (Chef Actions + 4-Way Walkers)</h2>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(145px, 1fr))", gap: "10px" }}>
            <SpriteSheetPlayer src="/sprites/kaiten/chibi/chef-cook-alpha.png" label="Chef Cook (16f)" cols={4} rows={4} frameW={64} frameH={64} fps={8} />
            <SpriteSheetPlayer src="/sprites/kaiten/chibi/chef-fail-alpha.png" label="Chef Bin Toss (16f)" cols={4} rows={4} frameW={64} frameH={64} fps={9} />
            {KAITEN_CHARACTERS.map((c) => (
              <SpriteSheetPlayer key={c.id} src={`/sprites/kaiten/chibi/${c.id}-sheet.png`} label={`${c.name} Walk (16f)`} cols={4} rows={4} frameW={48} frameH={48} fps={6} />
            ))}
          </div>
        </section>

        {/* SECTION 3: STARDEW-STYLE DETAILED PORTRAITS */}
        <section style={{ background: "#12161f", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "18px", padding: "16px", display: "grid", gap: "12px" }}>
          <div>
            <div style={{ fontSize: "11px", fontWeight: 800, color: "#fbbf24", textTransform: "uppercase" }}>Stardew-Style Dialogue Portraits</div>
            <h2 style={{ margin: "2px 0 0", fontSize: "17px", fontWeight: 900 }}>Chef Evolutions &amp; Customer Idle / Eating Portraits</h2>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))", gap: "10px" }}>
            {[
              ...CHEF_FORMS.map((f) => ({ src: f.src, label: `Lv.${f.minLevel} ${f.badge}` })),
              { src: "/sprites/kaiten/chef-happy.png", label: "Chef Happy" },
              { src: "/sprites/kaiten/chef-shock.png", label: "Chef Shock" },
              ...KAITEN_CHARACTERS.flatMap((c) => [
                { src: c.sprite, label: `${c.name} Idle` },
                { src: c.eatSprite, label: `${c.name} Eating` },
              ]),
            ].map((item) => (
              <div
                key={item.src}
                style={{
                  background: "#161922",
                  border: "1px solid rgba(255,255,255,0.09)",
                  borderRadius: "12px",
                  padding: "8px",
                  display: "grid",
                  justifyItems: "center",
                  gap: "6px",
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={item.src} alt={item.label} style={{ ...PIXEL_STYLE, width: "84px", height: "84px", objectFit: "contain" }} />
                <span style={{ fontSize: "11px", fontWeight: 800, color: "#e2e8f0", textAlign: "center" }}>{item.label}</span>
              </div>
            ))}
          </div>
        </section>

        {/* SECTION 4: SHOP ITEMS, VISUAL RESTAURANT UPGRADES & SUSHI */}
        <section style={{ background: "#12161f", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "18px", padding: "16px", display: "grid", gap: "12px" }}>
          <div>
            <div style={{ fontSize: "11px", fontWeight: 800, color: "#38bdf8", textTransform: "uppercase" }}>Props, Upgrades &amp; Sushi Dishes</div>
            <h2 style={{ margin: "2px 0 0", fontSize: "17px", fontWeight: 900 }}>Shop Equipment, Wall Upgrades &amp; Plates</h2>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))", gap: "10px" }}>
            {[
              { src: "/sprites/kaiten/upgrade-koi-tank.png", label: "Lv.10 Koi Tank" },
              { src: "/sprites/kaiten/upgrade-neon-sign.png", label: "Lv.5 Neon Sign" },
              ...KAITEN_UPGRADES.map((u) => ({ src: u.sprite, label: u.name })),
              { src: "/sprites/kaiten/trash-bin.png", label: "Trash Bin" },
              { src: "/sprites/kaiten/sushi-vip.png", label: "VIP Omakase" },
              { src: "/sprites/kaiten/sushi-spoiled.png", label: "Spoiled Sushi" },
              ...[0, 1, 2, 3, 4, 5].map((i) => ({ src: `/sprites/kaiten/sushi-${i}.png`, label: `Sushi #${i + 1}` })),
            ].map((item) => (
              <div
                key={item.src}
                style={{
                  background: "#161922",
                  border: "1px solid rgba(255,255,255,0.09)",
                  borderRadius: "12px",
                  padding: "8px",
                  display: "grid",
                  justifyItems: "center",
                  gap: "6px",
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={item.src} alt={item.label} style={{ ...PIXEL_STYLE, width: "68px", height: "68px", objectFit: "contain" }} />
                <span style={{ fontSize: "11px", fontWeight: 800, color: "#e2e8f0", textAlign: "center" }}>{item.label}</span>
              </div>
            ))}
          </div>
        </section>

        {/* SECTION 5: LIVE PRE-BAKED VOICE & FOLEY SOUNDBOARD */}
        <section style={{ background: "#12161f", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "18px", padding: "16px", display: "grid", gap: "12px" }}>
          <div>
            <div style={{ fontSize: "11px", fontWeight: 800, color: "#a78bfa", textTransform: "uppercase" }}>Audio Soundboard</div>
            <h2 style={{ margin: "2px 0 0", fontSize: "17px", fontWeight: 900 }}>Pre-Baked Japanese Voices &amp; Layered Foley SFX</h2>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "7px" }}>
            {[
              { label: "Shoji Door", fn: () => playShojiDoorSfx() },
              { label: "Knife Chop", fn: () => playKnifeChop() },
              { label: "Serve Chime", fn: () => playServeChime(3, false) },
              { label: "VIP Serve", fn: () => playServeChime(6, true) },
              { label: "Trash Toss", fn: () => playSpoilSfx() },
              { label: "Taiko Drum", fn: () => playTaikoDrumSfx(true) },
              { label: "Fever Fanfare", fn: () => playFeverFanfare() },
              { label: "Level Up", fn: () => playLevelUpSfx() },
            ].map((sfx) => (
              <button
                key={sfx.label}
                type="button"
                onClick={() => {
                  unlockAudio();
                  sfx.fn();
                }}
                style={{
                  padding: "7px 11px",
                  borderRadius: "10px",
                  border: "1px solid rgba(167,139,250,0.4)",
                  background: "rgba(139,92,246,0.16)",
                  color: "#ede9fe",
                  fontSize: "12px",
                  fontWeight: 800,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                }}
              >
                <Volume2 size={13} /> {sfx.label}
              </button>
            ))}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(195px, 1fr))", gap: "8px" }}>
            {BAKED_VOICE_MANIFEST.map((clip) => (
              <button
                key={clip.id}
                type="button"
                onClick={() => {
                  unlockAudio();
                  void playBakedVoice(clip.id, { interrupt: true });
                }}
                style={{
                  padding: "10px 12px",
                  borderRadius: "12px",
                  border: "1px solid rgba(255,255,255,0.1)",
                  background: "#161922",
                  color: "#f8fafc",
                  textAlign: "left",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "8px",
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: "13.5px", fontWeight: 900 }}>{clip.line}</div>
                  <div style={{ fontSize: "11px", color: "#94a3b8", marginTop: "2px" }}>
                    {clip.speaker} · {clip.id}.m4a
                  </div>
                </div>
                <Volume2 size={15} color="#fbbf24" style={{ flexShrink: 0 }} />
              </button>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
