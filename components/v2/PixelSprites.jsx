"use client";

// Crisp Dave-the-Diver-inspired pixel art SVG sprites (zero emojis!)

export function PixelLantern({ color = "#e11d48", size = 28 }) {
  return (
    <svg width={size} height={size * 1.3} viewBox="0 0 12 16" shapeRendering="crispEdges" aria-hidden="true">
      <rect x="5" y="0" width="2" height="2" fill="#334155" />
      <rect x="3" y="2" width="6" height="1" fill="#1e293b" />
      <rect x="2" y="3" width="8" height="9" fill={color} />
      <rect x="1" y="4" width="10" height="7" fill={color} />
      <rect x="3" y="4" width="2" height="7" fill="rgba(255,255,255,0.22)" />
      <rect x="2" y="6" width="8" height="1" fill="rgba(0,0,0,0.18)" />
      <rect x="2" y="9" width="8" height="1" fill="rgba(0,0,0,0.18)" />
      <rect x="3" y="12" width="6" height="1" fill="#1e293b" />
      <rect x="5" y="13" width="2" height="2" fill="#f59e0b" />
    </svg>
  );
}

export function PixelChef({ mood = "idle", size = 56 }) {
  // mood: "idle" | "happy" | "shock"
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
      {/* Hair & Headband (Hachimaki) */}
      <rect x="4" y="1" width="8" height="2" fill="#1e293b" />
      <rect x="3" y="3" width="10" height="2" fill="#f8fafc" />
      <rect x="7" y="3" width="2" height="2" fill="#e11d48" />
      <rect x="13" y="3" width="2" height="1" fill="#f8fafc" />
      {/* Face */}
      <rect x="4" y="5" width="8" height="5" fill="#fed7aa" />
      {/* Eyes */}
      {mood === "happy" ? (
        <>
          <rect x="5" y="6" width="2" height="1" fill="#0f172a" />
          <rect x="9" y="6" width="2" height="1" fill="#0f172a" />
        </>
      ) : mood === "shock" ? (
        <>
          <rect x="5" y="6" width="2" height="2" fill="#ffffff" />
          <rect x="6" y="7" width="1" height="1" fill="#0f172a" />
          <rect x="9" y="6" width="2" height="2" fill="#ffffff" />
          <rect x="10" y="7" width="1" height="1" fill="#0f172a" />
          <rect x="12" y="5" width="1" height="2" fill="#38bdf8" />
        </>
      ) : (
        <>
          <rect x="5" y="6" width="1" height="2" fill="#0f172a" />
          <rect x="10" y="6" width="1" height="2" fill="#0f172a" />
        </>
      )}
      {/* Mouth */}
      {mood === "happy" ? (
        <rect x="7" y="8" width="2" height="1" fill="#e11d48" />
      ) : mood === "shock" ? (
        <rect x="7" y="8" width="2" height="2" fill="#0f172a" />
      ) : (
        <rect x="7" y="8" width="2" height="1" fill="#9a3412" />
      )}
      {/* Chef Coat */}
      <rect x="3" y="10" width="10" height="6" fill="#f8fafc" />
      <rect x="6" y="10" width="4" height="6" fill="#e2e8f0" />
      <rect x="7" y="10" width="2" height="4" fill="#1e293b" />
      {/* Arms */}
      {mood === "happy" ? (
        <>
          <rect x="1" y="7" width="2" height="4" fill="#f8fafc" />
          <rect x="1" y="6" width="2" height="1" fill="#fed7aa" />
          <rect x="13" y="7" width="2" height="4" fill="#f8fafc" />
          <rect x="13" y="6" width="2" height="1" fill="#fed7aa" />
        </>
      ) : (
        <>
          <rect x="2" y="11" width="1" height="4" fill="#cbd5e1" />
          <rect x="13" y="11" width="1" height="4" fill="#cbd5e1" />
        </>
      )}
    </svg>
  );
}

export function PixelCustomer({ variant = 0, mood = "waiting", size = 56 }) {
  // 4 distinct pixel characters: 0=Salaryman, 1=Shiba Inu, 2=Gamer, 3=Cool Granny
  const palettes = [
    { hair: "#1e293b", skin: "#fed7aa", shirt: "#334155", accent: "#ef4444", isShiba: false },
    { hair: "#d97706", skin: "#fbbf24", shirt: "#0f766e", accent: "#fef3c7", isShiba: true },
    { hair: "#6366f1", skin: "#fde68a", shirt: "#1e1b4b", accent: "#ec4899", isShiba: false },
    { hair: "#cbd5e1", skin: "#fed7aa", shirt: "#7c3aed", accent: "#f472b6", isShiba: false },
  ];
  const p = palettes[variant % palettes.length];

  return (
    <svg width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
      {/* Hair / Ears */}
      {p.isShiba ? (
        <>
          <rect x="3" y="1" width="2" height="3" fill={p.hair} />
          <rect x="11" y="1" width="2" height="3" fill={p.hair} />
          <rect x="4" y="3" width="8" height="2" fill={p.hair} />
        </>
      ) : (
        <>
          <rect x="4" y="1" width="8" height="3" fill={p.hair} />
          <rect x="3" y="2" width="10" height="2" fill={p.hair} />
        </>
      )}
      {/* Face */}
      <rect x="4" y="4" width="8" height="6" fill={p.skin} />
      {p.isShiba && <rect x="5" y="7" width="6" height="3" fill={p.accent} />}

      {/* Eyes */}
      {mood === "happy" ? (
        <>
          <rect x="5" y="6" width="2" height="1" fill="#0f172a" />
          <rect x="9" y="6" width="2" height="1" fill="#0f172a" />
          <rect x="4" y="7" width="1" height="1" fill="#fb7185" />
          <rect x="11" y="7" width="1" height="1" fill="#fb7185" />
        </>
      ) : mood === "sad" ? (
        <>
          <rect x="5" y="6" width="2" height="1" fill="#0f172a" />
          <rect x="9" y="6" width="2" height="1" fill="#0f172a" />
          <rect x="12" y="4" width="1" height="2" fill="#38bdf8" />
        </>
      ) : (
        <>
          <rect x="5" y="5" width="1" height="2" fill="#0f172a" />
          <rect x="10" y="5" width="1" height="2" fill="#0f172a" />
        </>
      )}

      {/* Mouth */}
      {mood === "happy" ? (
        <rect x="7" y="8" width="2" height="1" fill="#e11d48" />
      ) : mood === "sad" ? (
        <rect x="6" y="8" width="4" height="1" fill="#64748b" />
      ) : (
        <rect x="7" y="8" width="2" height="1" fill="#78350f" />
      )}

      {/* Outfit */}
      <rect x="3" y="10" width="10" height="6" fill={p.shirt} />
      <rect x="7" y="10" width="2" height="4" fill={p.accent} />
    </svg>
  );
}

export function PixelSushi({ type = 0, spoiled = false, size = 42 }) {
  // 0: Maguro (red), 1: Salmon (orange), 2: Tamago (yellow + nori), 3: Ebi (pink), 4: Ikura (gunkan)
  const toppings = ["#ef4444", "#fb923c", "#facc15", "#f472b6", "#ea580c"];
  const topColor = spoiled ? "#65a30d" : toppings[type % toppings.length];
  const highlight = spoiled ? "#bef264" : "rgba(255,255,255,0.45)";

  return (
    <svg width={size} height={size * 0.78} viewBox="0 0 18 14" shapeRendering="crispEdges" aria-hidden="true">
      {/* Spoiled stink lines */}
      {spoiled && (
        <>
          <rect x="5" y="0" width="1" height="2" fill="#84cc16" />
          <rect x="9" y="0" width="1" height="2" fill="#84cc16" />
          <rect x="12" y="0" width="1" height="2" fill="#84cc16" />
        </>
      )}
      {/* Ceramic Plate */}
      <rect x="1" y="11" width="16" height="2" fill="#1e293b" />
      <rect x="2" y="10" width="14" height="2" fill="#38bdf8" />
      <rect x="3" y="10" width="12" height="1" fill="#e0f2fe" />
      {/* Rice (Shari) */}
      <rect x="4" y="6" width="10" height="4" fill={spoiled ? "#d9f99d" : "#ffffff"} />
      <rect x="5" y="9" width="8" height="1" fill={spoiled ? "#bef264" : "#e2e8f0"} />
      {/* Topping (Neta) */}
      <rect x="3" y="3" width="12" height="4" fill={topColor} />
      <rect x="4" y="2" width="10" height="2" fill={topColor} />
      <rect x="5" y="3" width="3" height="1" fill={highlight} />
      <rect x="10" y="4" width="3" height="1" fill={highlight} />
      {/* Nori belt for Tamago / Gunkan */}
      {(type % 5 === 2 || type % 5 === 4) && !spoiled && (
        <rect x="7" y="2" width="4" height="8" fill="#0f172a" />
      )}
    </svg>
  );
}

export function PixelBin({ open = false, size = 32 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" shapeRendering="crispEdges" aria-hidden="true">
      {/* Lid */}
      <rect x={open ? "1" : "2"} y={open ? "1" : "2"} width="10" height="2" fill="#475569" />
      <rect x="5" y={open ? "0" : "1"} width="4" height="1" fill="#64748b" />
      {/* Body */}
      <rect x="3" y="4" width="8" height="9" fill="#334155" />
      <rect x="4" y="5" width="1" height="7" fill="#475569" />
      <rect x="6" y="5" width="2" height="7" fill="#475569" />
      <rect x="9" y="5" width="1" height="7" fill="#475569" />
    </svg>
  );
}
