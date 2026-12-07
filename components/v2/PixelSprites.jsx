"use client";

// High-detail 32x32 Dave-the-Diver-inspired pixel art SVG sprites & izakaya scene
// Crisp pixel outlines, multi-tone shading, specular highlights, and zero emojis.

export function PixelIzakayaBackdrop({ fever = false }) {
  return (
    <svg
      viewBox="0 0 160 72"
      preserveAspectRatio="xMidYMid slice"
      shapeRendering="crispEdges"
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
      }}
    >
      {/* Back wooden wall */}
      <rect x="0" y="0" width="160" height="72" fill={fever ? "#2b1620" : "#1a131b"} />
      {/* Subtle vertical wood planks */}
      <rect x="0" y="0" width="160" height="52" fill={fever ? "#351a24" : "#221821"} />
      {[12, 28, 44, 60, 76, 92, 108, 124, 140, 152].map((x) => (
        <rect key={x} x={x} y="0" width="1" height="52" fill="rgba(0,0,0,0.22)" />
      ))}

      {/* Night Window overlooking Tokyo harbor */}
      <rect x="54" y="8" width="52" height="32" fill="#0f172a" />
      <rect x="55" y="9" width="50" height="30" fill={fever ? "#31102f" : "#111c33"} />
      {/* Crescent Moon & Pixel Stars */}
      <rect x="92" y="13" width="5" height="5" fill="#fef08a" />
      <rect x="94" y="13" width="3" height="3" fill={fever ? "#31102f" : "#111c33"} />
      <rect x="61" y="13" width="1" height="1" fill="#e2e8f0" />
      <rect x="70" y="16" width="1" height="1" fill="#fde047" />
      <rect x="81" y="12" width="1" height="1" fill="#e2e8f0" />
      <rect x="65" y="21" width="1" height="1" fill="#94a3b8" />
      {/* Distant harbour skyline silhouettes */}
      <rect x="55" y="29" width="8" height="10" fill="#1e293b" />
      <rect x="57" y="31" width="1" height="1" fill="#fbbf24" />
      <rect x="60" y="33" width="1" height="1" fill="#fbbf24" />
      <rect x="65" y="25" width="10" height="14" fill="#1e293b" />
      <rect x="68" y="28" width="1" height="1" fill="#38bdf8" />
      <rect x="71" y="31" width="1" height="1" fill="#fbbf24" />
      <rect x="79" y="27" width="9" height="12" fill="#1e293b" />
      <rect x="82" y="30" width="1" height="1" fill="#fb7185" />
      <rect x="91" y="24" width="14" height="15" fill="#1e293b" />
      <rect x="94" y="27" width="1" height="1" fill="#fbbf24" />
      <rect x="99" y="29" width="1" height="1" fill="#38bdf8" />
      {/* Shoji wooden window frame */}
      <rect x="53" y="7" width="54" height="2" fill="#5c3a21" />
      <rect x="53" y="39" width="54" height="2" fill="#5c3a21" />
      <rect x="53" y="7" width="2" height="34" fill="#5c3a21" />
      <rect x="105" y="7" width="2" height="34" fill="#5c3a21" />
      <rect x="79" y="9" width="2" height="30" fill="#452815" />

      {/* Hanging Wooden Menu Plaques (Left Wall) */}
      {[10, 20, 30, 40].map((x, i) => (
        <g key={x}>
          <rect x={x} y="14" width="7" height="16" fill="#d97706" />
          <rect x={x + 1} y="15" width="5" height="14" fill="#fde68a" />
          <rect x={x + 3} y="17" width="1" height="3" fill="#292524" />
          <rect x={x + 2} y="21" width="3" height="1" fill="#292524" />
          <rect x={x + 3} y="23" width="1" height="4" fill={i === 0 ? "#dc2626" : "#292524"} />
        </g>
      ))}

      {/* Stacked Sake Barrels & Bottles (Right Wall) */}
      <rect x="114" y="24" width="16" height="12" fill="#78350f" />
      <rect x="115" y="25" width="14" height="10" fill="#f5f5f4" />
      <rect x="114" y="27" width="16" height="1" fill="#1c1917" />
      <rect x="114" y="32" width="16" height="1" fill="#1c1917" />
      <rect x="120" y="28" width="4" height="3" fill="#dc2626" />

      <rect x="133" y="24" width="16" height="12" fill="#78350f" />
      <rect x="134" y="25" width="14" height="10" fill="#fef3c7" />
      <rect x="133" y="27" width="16" height="1" fill="#1c1917" />
      <rect x="133" y="32" width="16" height="1" fill="#1c1917" />
      <rect x="139" y="28" width="4" height="3" fill="#0f766e" />

      {/* Top Wooden Beam & Red Noren Curtains */}
      <rect x="0" y="0" width="160" height="5" fill="#3f2314" />
      <rect x="0" y="4" width="160" height="1" fill="#6b3e26" />
      {[8, 28, 114, 134].map((x) => (
        <g key={x}>
          <rect x={x} y="5" width="16" height="9" fill={fever ? "#d97706" : "#9f1239"} />
          <rect x={x + 1} y="6" width="14" height="7" fill={fever ? "#f59e0b" : "#be123c"} />
          <rect x={x + 6} y="8" width="4" height="3" fill="#fef3c7" />
        </g>
      ))}

      {/* Cypress Wood Sushi Counter Shelf */}
      <rect x="0" y="51" width="160" height="3" fill="#b45309" />
      <rect x="0" y="53" width="160" height="19" fill="#451a03" />
      <rect x="0" y="54" width="160" height="2" fill="#d97706" />
      <rect x="0" y="56" width="160" height="2" fill="#92400e" />
    </svg>
  );
}

export function PixelLantern({ color = "#e11d48", glow = true, size = 28 }) {
  return (
    <svg width={size} height={size * 1.4} viewBox="0 0 16 22" shapeRendering="crispEdges" aria-hidden="true">
      {glow && (
        <rect x="1" y="4" width="14" height="13" rx="6" fill={color} opacity="0.22" />
      )}
      <rect x="7" y="0" width="2" height="3" fill="#475569" />
      <rect x="4" y="3" width="8" height="2" fill="#0f172a" />
      <rect x="3" y="5" width="10" height="11" fill={color} />
      <rect x="2" y="6" width="12" height="9" fill={color} />
      {/* Warm specular highlight */}
      <rect x="4" y="6" width="2" height="9" fill="rgba(255,255,255,0.28)" />
      <rect x="6" y="7" width="4" height="7" fill="rgba(254,243,199,0.2)" />
      {/* Bamboo ribs */}
      <rect x="2" y="8" width="12" height="1" fill="rgba(15,23,42,0.28)" />
      <rect x="2" y="12" width="12" height="1" fill="rgba(15,23,42,0.28)" />
      {/* Bottom cap & tassel */}
      <rect x="4" y="16" width="8" height="2" fill="#0f172a" />
      <rect x="7" y="18" width="2" height="3" fill="#fbbf24" />
      <rect x="6" y="20" width="4" height="1" fill="#f59e0b" />
    </svg>
  );
}

// Detailed 24x24 Bancho-style Sushi Master with sunglasses, hachimaki, knife & fever aura
export function PixelBanchoChef({ mood = "idle", fever = false, size = 72 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" shapeRendering="crispEdges" aria-hidden="true">
      {/* Fever Golden Aura */}
      {fever && (
        <>
          <rect x="2" y="1" width="2" height="2" fill="#fde047" />
          <rect x="20" y="2" width="2" height="2" fill="#fbbf24" />
          <rect x="1" y="10" width="2" height="2" fill="#f59e0b" />
        </>
      )}

      {/* Head Silhouette Outline */}
      <rect x="6" y="2" width="12" height="11" fill="#0f172a" />
      {/* Spiky Hair */}
      <rect x="7" y="2" width="10" height="3" fill="#1e293b" />
      <rect x="8" y="1" width="3" height="2" fill="#1e293b" />
      <rect x="13" y="1" width="3" height="2" fill="#1e293b" />

      {/* Knotted White & Red Hachimaki Headband */}
      <rect x="5" y="4" width="14" height="3" fill="#f8fafc" />
      <rect x="6" y="6" width="12" height="1" fill="#cbd5e1" />
      <rect x="10" y="4" width="4" height="2" fill={fever ? "#f59e0b" : "#e11d48"} />
      {/* Trailing headband knot */}
      <rect x="19" y="4" width="2" height="1" fill="#f8fafc" />
      <rect x="20" y="5" width="2" height="2" fill="#e2e8f0" />

      {/* Face with shading */}
      <rect x="7" y="7" width="10" height="6" fill="#fed7aa" />
      <rect x="7" y="12" width="10" height="1" fill="#fdba74" />
      {/* Ears */}
      <rect x="6" y="8" width="1" height="2" fill="#fdba74" />
      <rect x="17" y="8" width="1" height="2" fill="#fdba74" />

      {/* Eyes / Bancho Sunglasses */}
      {mood === "shock" ? (
        <>
          <rect x="8" y="8" width="3" height="3" fill="#ffffff" />
          <rect x="9" y="9" width="1" height="1" fill="#0f172a" />
          <rect x="13" y="8" width="3" height="3" fill="#ffffff" />
          <rect x="14" y="9" width="1" height="1" fill="#0f172a" />
          {/* Sweat drop */}
          <rect x="18" y="6" width="2" height="3" fill="#38bdf8" />
          <rect x="18" y="6" width="1" height="1" fill="#e0f2fe" />
        </>
      ) : mood === "happy" || fever ? (
        <>
          {/* Cool Bancho Shades */}
          <rect x="7" y="8" width="5" height="2" fill="#0f172a" />
          <rect x="12" y="8" width="5" height="2" fill="#0f172a" />
          <rect x="8" y="8" width="2" height="1" fill={fever ? "#fde047" : "#38bdf8"} />
          <rect x="13" y="8" width="2" height="1" fill={fever ? "#fde047" : "#38bdf8"} />
          {/* Rosy cheek glow */}
          <rect x="7" y="10" width="1" height="1" fill="#fb7185" />
          <rect x="16" y="10" width="1" height="1" fill="#fb7185" />
        </>
      ) : (
        <>
          {/* Focused Itamae Brows & Eyes */}
          <rect x="8" y="8" width="3" height="1" fill="#0f172a" />
          <rect x="13" y="8" width="3" height="1" fill="#0f172a" />
          <rect x="9" y="9" width="1" height="1" fill="#0f172a" />
          <rect x="14" y="9" width="1" height="1" fill="#0f172a" />
        </>
      )}

      {/* Beard / Stubble & Mouth */}
      <rect x="8" y="11" width="8" height="2" fill="#9a3412" opacity="0.22" />
      {mood === "happy" ? (
        <>
          <rect x="10" y="11" width="4" height="2" fill="#e11d48" />
          <rect x="11" y="11" width="2" height="1" fill="#ffffff" />
        </>
      ) : mood === "shock" ? (
        <rect x="10" y="11" width="4" height="2" fill="#0f172a" />
      ) : (
        <rect x="10" y="11" width="4" height="1" fill="#7c2d12" />
      )}

      {/* Traditional Double-Breasted Chef Coat (Samue/Itamae) */}
      <rect x="5" y="13" width="14" height="11" fill="#0f172a" />
      <rect x="6" y="14" width="12" height="10" fill="#f8fafc" />
      <rect x="6" y="14" width="4" height="10" fill="#e2e8f0" />
      {/* Indigo Collar Lapel */}
      <rect x="9" y="13" width="2" height="6" fill="#1e3a8a" />
      <rect x="13" y="13" width="2" height="4" fill="#1e3a8a" />
      <rect x="11" y="16" width="2" height="8" fill="#1e3a8a" />
      {/* Apron Sash */}
      <rect x="6" y="20" width="12" height="2" fill={fever ? "#f59e0b" : "#be123c"} />

      {/* Arms & Yanagiba Sushi Knife */}
      {mood === "happy" || mood === "chopping" ? (
        <>
          {/* Raised cheering / slicing arm */}
          <rect x="2" y="11" width="4" height="5" fill="#f8fafc" />
          <rect x="2" y="10" width="3" height="2" fill="#fed7aa" />
          {/* Gleaming Yanagiba Sushi Blade */}
          <rect x="18" y="11" width="4" height="5" fill="#f8fafc" />
          <rect x="19" y="10" width="2" height="2" fill="#fed7aa" />
          <rect x="20" y="4" width="2" height="6" fill="#e2e8f0" />
          <rect x="21" y="4" width="1" height="5" fill="#ffffff" />
          <rect x="19" y="9" width="3" height="1" fill="#78350f" />
        </>
      ) : (
        <>
          <rect x="3" y="15" width="3" height="6" fill="#e2e8f0" />
          <rect x="3" y="20" width="3" height="2" fill="#fed7aa" />
          <rect x="18" y="15" width="3" height="6" fill="#f8fafc" />
          <rect x="18" y="20" width="3" height="2" fill="#fed7aa" />
          {/* Resting Knife */}
          <rect x="20" y="17" width="3" height="2" fill="#cbd5e1" />
          <rect x="21" y="17" width="2" height="1" fill="#ffffff" />
        </>
      )}
    </svg>
  );
}

// 6 Distinct 24x24 Customers (0=Salaryman, 1=Shiba Inu, 2=Gamer, 3=Kimono Granny, 4=Sumo, 5=VIP Critic)
export function PixelCustomer({ variant = 0, mood = "waiting", isVip = false, size = 72 }) {
  const effectiveVariant = isVip ? 5 : variant % 5;
  const palettes = [
    // 0: Salaryman
    { hair: "#1e293b", skin: "#fed7aa", shade: "#fdba74", shirt: "#334155", lapel: "#f8fafc", accent: "#ef4444", kind: "salaryman" },
    // 1: Shiba Inu
    { hair: "#d97706", skin: "#f59e0b", shade: "#b45309", shirt: "#0f766e", lapel: "#fef3c7", accent: "#dc2626", kind: "shiba" },
    // 2: Cyberpunk Gamer
    { hair: "#6366f1", skin: "#fde68a", shade: "#fcd34d", shirt: "#1e1b4b", lapel: "#312e81", accent: "#ec4899", kind: "gamer" },
    // 3: Kimono Granny
    { hair: "#cbd5e1", skin: "#fed7aa", shade: "#fdba74", shirt: "#7e22ce", lapel: "#f3e8ff", accent: "#f472b6", kind: "granny" },
    // 4: Sumo Wrestler
    { hair: "#0f172a", skin: "#fdba74", shade: "#fb923c", shirt: "#1e3a8a", lapel: "#93c5fd", accent: "#fbbf24", kind: "sumo" },
    // 5: VIP Michelin Food Critic
    { hair: "#f8fafc", skin: "#fed7aa", shade: "#fdba74", shirt: "#0f172a", lapel: "#fbbf24", accent: "#f59e0b", kind: "vip" },
  ];
  const p = palettes[effectiveVariant];

  return (
    <svg width={size} height={size} viewBox="0 0 24 24" shapeRendering="crispEdges" aria-hidden="true">
      {/* VIP Gold Crown & Sparkles */}
      {p.kind === "vip" && (
        <>
          <rect x="8" y="0" width="8" height="3" fill="#f59e0b" />
          <rect x="8" y="0" width="2" height="1" fill="#fef08a" />
          <rect x="11" y="0" width="2" height="1" fill="#fef08a" />
          <rect x="14" y="0" width="2" height="1" fill="#fef08a" />
          <rect x="2" y="3" width="2" height="2" fill="#fde047" />
          <rect x="20" y="4" width="2" height="2" fill="#fde047" />
        </>
      )}

      {/* Hair / Ears / Topknot */}
      {p.kind === "shiba" ? (
        <>
          <rect x="5" y="2" width="3" height="4" fill={p.hair} />
          <rect x="6" y="3" width="1" height="2" fill="#fef3c7" />
          <rect x="16" y="2" width="3" height="4" fill={p.hair} />
          <rect x="17" y="3" width="1" height="2" fill="#fef3c7" />
          <rect x="6" y="4" width="12" height="3" fill={p.hair} />
        </>
      ) : p.kind === "sumo" ? (
        <>
          {/* Chonmage topknot */}
          <rect x="10" y="1" width="4" height="3" fill={p.hair} />
          <rect x="9" y="2" width="6" height="1" fill="#fbbf24" />
          <rect x="6" y="4" width="12" height="3" fill={p.hair} />
        </>
      ) : p.kind === "granny" ? (
        <>
          <rect x="9" y="1" width="6" height="3" fill="#e2e8f0" />
          <rect x="14" y="1" width="3" height="1" fill="#f472b6" />
          <rect x="6" y="3" width="12" height="4" fill={p.hair} />
        </>
      ) : (
        <>
          <rect x="6" y="3" width="12" height="4" fill={p.hair} />
          <rect x="5" y="4" width="14" height="3" fill={p.hair} />
        </>
      )}

      {/* Gamer Neon Headphones */}
      {p.kind === "gamer" && (
        <>
          <rect x="4" y="6" width="2" height="5" fill="#ec4899" />
          <rect x="18" y="6" width="2" height="5" fill="#ec4899" />
          <rect x="6" y="2" width="12" height="1" fill="#38bdf8" />
        </>
      )}

      {/* Head & Face */}
      <rect x="6" y="6" width="12" height="7" fill={p.skin} />
      <rect x="6" y="12" width="12" height="1" fill={p.shade} />
      {/* Shiba cream muzzle */}
      {p.kind === "shiba" && (
        <>
          <rect x="7" y="9" width="10" height="4" fill="#fef3c7" />
          <rect x="11" y="9" width="2" height="1" fill="#0f172a" />
        </>
      )}

      {/* Eyes */}
      {mood === "happy" ? (
        <>
          <rect x="8" y="8" width="3" height="1" fill="#0f172a" />
          <rect x="13" y="8" width="3" height="1" fill="#0f172a" />
          <rect x="7" y="9" width="2" height="1" fill="#fb7185" />
          <rect x="15" y="9" width="2" height="1" fill="#fb7185" />
        </>
      ) : mood === "sad" ? (
        <>
          <rect x="8" y="8" width="3" height="1" fill="#0f172a" />
          <rect x="13" y="8" width="3" height="1" fill="#0f172a" />
          <rect x="18" y="6" width="2" height="3" fill="#38bdf8" />
        </>
      ) : (
        <>
          <rect x="8" y="7" width="2" height="2" fill="#0f172a" />
          <rect x="8" y="7" width="1" height="1" fill="#ffffff" />
          <rect x="14" y="7" width="2" height="2" fill="#0f172a" />
          <rect x="14" y="7" width="1" height="1" fill="#ffffff" />
        </>
      )}

      {/* Salaryman Glasses or VIP Gold Monocle */}
      {p.kind === "salaryman" && (
        <>
          <rect x="7" y="7" width="4" height="3" fill="none" stroke="#94a3b8" strokeWidth="0.7" />
          <rect x="13" y="7" width="4" height="3" fill="none" stroke="#94a3b8" strokeWidth="0.7" />
        </>
      )}
      {p.kind === "vip" && (
        <>
          <rect x="13" y="6" width="4" height="4" fill="none" stroke="#fbbf24" strokeWidth="0.8" />
          <rect x="16" y="10" width="1" height="3" fill="#fbbf24" />
        </>
      )}

      {/* Mouth */}
      {mood === "happy" ? (
        <rect x="10" y="10" width="4" height="2" fill="#e11d48" />
      ) : mood === "sad" ? (
        <rect x="9" y="11" width="6" height="1" fill="#475569" />
      ) : (
        <rect x="10" y="11" width="4" height="1" fill="#7c2d12" />
      )}

      {/* Outfit & Details */}
      <rect x="5" y="13" width="14" height="11" fill={p.shirt} />
      <rect x="9" y="13" width="6" height="6" fill={p.lapel} />
      <rect x="11" y="14" width="2" height="7" fill={p.accent} />
      {/* Shiba Red Bandana */}
      {p.kind === "shiba" && <rect x="6" y="13" width="12" height="3" fill="#dc2626" />}
    </svg>
  );
}

// 8 High-Detail Pixel Sushi Dishes on Ceramic / Gold Plates
export function PixelSushi({ type = 0, spoiled = false, isVip = false, size = 50 }) {
  // 0=Otoro, 1=Aburi Salmon, 2=Tamago, 3=Ebi, 4=Ikura Gunkan, 5=Uni, 6=Matcha Roll, 7=Golden Otoro
  const styles = [
    { top: "#ef4444", stripe: "#fca5a5", nori: false },
    { top: "#fb923c", stripe: "#fed7aa", nori: false },
    { top: "#facc15", stripe: "#fef08a", nori: true },
    { top: "#f472b6", stripe: "#fbcfe8", nori: false },
    { top: "#ea580c", stripe: "#fdba74", nori: true },
    { top: "#eab308", stripe: "#fef9c3", nori: true },
    { top: "#22c55e", stripe: "#bbf7d0", nori: true },
    { top: "#f59e0b", stripe: "#fef08a", nori: false },
  ];
  const dish = styles[(isVip ? 7 : type) % styles.length];
  const topColor = spoiled ? "#65a30d" : dish.top;
  const stripeColor = spoiled ? "#bef264" : dish.stripe;
  const plateColor = spoiled ? "#475569" : isVip ? "#f59e0b" : "#38bdf8";
  const plateRim = spoiled ? "#64748b" : isVip ? "#fef08a" : "#e0f2fe";

  return (
    <svg width={size} height={size * 0.78} viewBox="0 0 24 18" shapeRendering="crispEdges" aria-hidden="true">
      {/* Spoiled green stink fumes & pixel flies */}
      {spoiled && (
        <>
          <rect x="6" y="0" width="1" height="3" fill="#84cc16" />
          <rect x="11" y="1" width="1" height="3" fill="#a3e635" />
          <rect x="16" y="0" width="1" height="3" fill="#84cc16" />
          <rect x="19" y="3" width="1" height="1" fill="#0f172a" />
          <rect x="4" y="4" width="1" height="1" fill="#0f172a" />
        </>
      )}

      {/* Ceramic / Gold Plate with shadow */}
      <rect x="2" y="15" width="20" height="2" fill="#0f172a" />
      <rect x="1" y="13" width="22" height="3" fill={plateColor} />
      <rect x="3" y="13" width="18" height="1" fill={plateRim} />
      <rect x="5" y="16" width="14" height="1" fill="#1e293b" />

      {/* Shari (Rice Bed) */}
      <rect x="5" y="8" width="14" height="5" fill={spoiled ? "#d9f99d" : "#ffffff"} />
      <rect x="6" y="12" width="12" height="1" fill={spoiled ? "#bef264" : "#cbd5e1"} />
      <rect x="6" y="9" width="2" height="1" fill={spoiled ? "#bef264" : "#f1f5f9"} />

      {/* Neta (Fish / Topping) */}
      <rect x="4" y="4" width="16" height="5" fill={topColor} />
      <rect x="5" y="3" width="14" height="2" fill={topColor} />
      {/* Marbling / Aburi Stripes */}
      <rect x="6" y="4" width="3" height="1" fill={stripeColor} />
      <rect x="11" y="5" width="3" height="1" fill={stripeColor} />
      <rect x="15" y="4" width="3" height="1" fill={stripeColor} />
      <rect x="8" y="7" width="4" height="1" fill="rgba(0,0,0,0.14)" />

      {/* Nori Seaweed Belt */}
      {dish.nori && !spoiled && (
        <>
          <rect x="9" y="3" width="6" height="10" fill="#0f172a" />
          <rect x="10" y="4" width="1" height="8" fill="#1e293b" />
        </>
      )}

      {/* VIP Gold Leaf Flake */}
      {isVip && !spoiled && (
        <>
          <rect x="11" y="3" width="3" height="2" fill="#fef08a" />
          <rect x="12" y="2" width="1" height="1" fill="#ffffff" />
        </>
      )}
    </svg>
  );
}

export function PixelBin({ open = false, size = 34 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" shapeRendering="crispEdges" aria-hidden="true">
      {/* Lid */}
      <rect x={open ? "1" : "2"} y={open ? "1" : "3"} width="14" height="2" fill="#475569" />
      <rect x={open ? "6" : "7"} y={open ? "0" : "2"} width="4" height="1" fill="#94a3b8" />
      {/* Body */}
      <rect x="3" y="5" width="12" height="12" fill="#1e293b" />
      <rect x="4" y="6" width="10" height="10" fill="#334155" />
      <rect x="5" y="7" width="2" height="8" fill="#475569" />
      <rect x="8" y="7" width="2" height="8" fill="#475569" />
      <rect x="11" y="7" width="2" height="8" fill="#475569" />
    </svg>
  );
}
