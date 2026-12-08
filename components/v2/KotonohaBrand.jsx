"use client";

// Small digital-blocky pixel mark for Kotonoha (ことのは)
// Inspired by crisp retro Japanese pixel signage & geometric tile blocks.
export function KotonohaLogo({ size = 34 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0 }}
    >
      {/* Rounded-feel blocky dark crimson/slate tile base */}
      <rect x="1" y="0" width="14" height="16" fill="#0f172a" />
      <rect x="0" y="1" width="16" height="14" fill="#0f172a" />
      <rect x="1" y="1" width="14" height="14" fill="#1e1b2e" />

      {/* Top digital accent bar (torii / speech crown) */}
      <rect x="2" y="2" width="12" height="2" fill="#e11d48" />
      <rect x="2" y="2" width="4" height="1" fill="#fb7185" />

      {/* Stylized blocky 「言」 / K glyph blocks */}
      <rect x="3" y="5" width="10" height="1" fill="#f8fafc" />
      <rect x="4" y="7" width="8" height="1" fill="#cbd5e1" />
      <rect x="4" y="9" width="8" height="1" fill="#cbd5e1" />

      {/* Bottom mouth block 「口」 with glowing emerald pixel spark */}
      <rect x="4" y="11" width="8" height="3" fill="#f8fafc" />
      <rect x="6" y="12" width="4" height="1" fill="#1e1b2e" />

      {/* Tiny digital corner pixels */}
      <rect x="12" y="11" width="2" height="2" fill="#fbbf24" />
      <rect x="13" y="10" width="1" height="1" fill="#fde047" />
    </svg>
  );
}

// Crisp pixel-art sushi nigiri icon for the bottom nav KaitenKotoba tab
export function KaitenNavIcon({ size = 22, active = false }) {
  const fish = active ? "#e11d48" : "currentColor";
  const highlight = active ? "#fda4af" : "currentColor";
  const rice = active ? "#f8fafc" : "currentColor";
  const nori = active ? "#0f172a" : "currentColor";
  const plate = active ? "#f59e0b" : "currentColor";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      aria-hidden="true"
      style={{ display: "block" }}
    >
      {/* Neta (fish topping) */}
      <rect x="3" y="4" width="10" height="4" fill={fish} />
      <rect x="4" y="3" width="8" height="1" fill={fish} />
      {active && <rect x="5" y="4" width="2" height="1" fill={highlight} />}
      {active && <rect x="9" y="5" width="2" height="1" fill={highlight} />}

      {/* Shari (rice bed) */}
      <rect x="4" y="8" width="8" height="3" fill={rice} opacity={active ? 1 : 0.45} />

      {/* Nori belt */}
      <rect x="7" y="3" width="2" height="8" fill={nori} opacity={active ? 0.92 : 0.7} />

      {/* Conveyor plate */}
      <rect x="1" y="11" width="14" height="2" fill={plate} />
      <rect x="3" y="13" width="10" height="1" fill={plate} opacity={0.7} />
    </svg>
  );
}
