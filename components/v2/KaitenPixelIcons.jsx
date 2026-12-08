"use client";

// Crisp 16x16 pixel-art SVG icon library for KaitenKotoba UI (Shop, Served Plates, Combo Flame, VIP Crown, Coin, Star, Heart, Trophy)

export function PixelShopIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true" style={{ display: "block", flexShrink: 0 }}>
      {/* Awning roof */}
      <rect x="1" y="2" width="14" height="2" fill="#e11d48" />
      <rect x="2" y="4" width="3" height="2" fill="#f8fafc" />
      <rect x="5" y="4" width="3" height="2" fill="#e11d48" />
      <rect x="8" y="4" width="3" height="2" fill="#f8fafc" />
      <rect x="11" y="4" width="3" height="2" fill="#e11d48" />
      {/* Wooden storefront */}
      <rect x="2" y="6" width="12" height="8" fill="#92400e" />
      <rect x="3" y="7" width="10" height="6" fill="#d97706" />
      {/* Warm window & doorway */}
      <rect x="4" y="8" width="4" height="3" fill="#fef08a" />
      <rect x="9" y="8" width="3" height="5" fill="#451a03" />
      <rect x="10" y="10" width="1" height="1" fill="#fbbf24" />
      {/* Base */}
      <rect x="1" y="14" width="14" height="1" fill="#451a03" />
    </svg>
  );
}

export function PixelPlateStackIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true" style={{ display: "block", flexShrink: 0 }}>
      {/* Nigiri on top */}
      <rect x="5" y="2" width="6" height="2" fill="#fb7185" />
      <rect x="6" y="2" width="4" height="1" fill="#fda4af" />
      <rect x="5" y="4" width="6" height="2" fill="#f8fafc" />
      {/* Top plate (gold) */}
      <rect x="3" y="6" width="10" height="2" fill="#f59e0b" />
      <rect x="4" y="6" width="8" height="1" fill="#fef08a" />
      {/* Middle plate (crimson) */}
      <rect x="2" y="9" width="12" height="2" fill="#e11d48" />
      <rect x="3" y="9" width="10" height="1" fill="#fda4af" />
      {/* Bottom plate (indigo) */}
      <rect x="2" y="12" width="12" height="2" fill="#4f46e5" />
      <rect x="3" y="12" width="10" height="1" fill="#a5b4fc" />
    </svg>
  );
}

export function PixelComboFlameIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true" style={{ display: "block", flexShrink: 0 }}>
      <rect x="7" y="1" width="2" height="2" fill="#fb923c" />
      <rect x="6" y="3" width="4" height="2" fill="#f97316" />
      <rect x="4" y="5" width="8" height="3" fill="#ea580c" />
      <rect x="3" y="8" width="10" height="4" fill="#e11d48" />
      <rect x="4" y="12" width="8" height="2" fill="#be123c" />
      {/* Bright inner core */}
      <rect x="6" y="6" width="4" height="4" fill="#fbbf24" />
      <rect x="7" y="8" width="2" height="4" fill="#fef08a" />
      <rect x="6" y="11" width="4" height="2" fill="#facc15" />
    </svg>
  );
}

export function PixelVipCrownIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true" style={{ display: "block", flexShrink: 0 }}>
      <rect x="2" y="4" width="2" height="2" fill="#fef08a" />
      <rect x="7" y="3" width="2" height="2" fill="#fef08a" />
      <rect x="12" y="4" width="2" height="2" fill="#fef08a" />
      <rect x="2" y="6" width="3" height="5" fill="#f59e0b" />
      <rect x="6" y="5" width="4" height="6" fill="#fbbf24" />
      <rect x="11" y="6" width="3" height="5" fill="#f59e0b" />
      <rect x="2" y="8" width="12" height="3" fill="#f59e0b" />
      {/* Jewels */}
      <rect x="7" y="8" width="2" height="2" fill="#e11d48" />
      <rect x="4" y="9" width="1" height="1" fill="#38bdf8" />
      <rect x="11" y="9" width="1" height="1" fill="#38bdf8" />
      {/* Band */}
      <rect x="2" y="11" width="12" height="2" fill="#b45309" />
      <rect x="3" y="11" width="10" height="1" fill="#fde047" />
    </svg>
  );
}

export function PixelCoinIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true" style={{ display: "block", flexShrink: 0 }}>
      <rect x="5" y="2" width="6" height="12" fill="#d97706" />
      <rect x="3" y="4" width="10" height="8" fill="#d97706" />
      <rect x="5" y="3" width="6" height="10" fill="#fbbf24" />
      <rect x="4" y="5" width="8" height="6" fill="#fbbf24" />
      <rect x="5" y="4" width="2" height="2" fill="#fef08a" />
      {/* Square coin hole / yen mark */}
      <rect x="7" y="6" width="2" height="4" fill="#92400e" />
      <rect x="6" y="7" width="4" height="1" fill="#92400e" />
    </svg>
  );
}

export function PixelStarIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true" style={{ display: "block", flexShrink: 0 }}>
      <rect x="7" y="1" width="2" height="3" fill="#f59e0b" />
      <rect x="6" y="4" width="4" height="2" fill="#fbbf24" />
      <rect x="2" y="6" width="12" height="2" fill="#fbbf24" />
      <rect x="4" y="8" width="8" height="2" fill="#f59e0b" />
      <rect x="3" y="10" width="4" height="3" fill="#d97706" />
      <rect x="9" y="10" width="4" height="3" fill="#d97706" />
      <rect x="7" y="5" width="2" height="3" fill="#fef08a" />
    </svg>
  );
}

export function PixelHeartIcon({ size = 12, filled = true }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true" style={{ display: "block", flexShrink: 0 }}>
      <rect x="2" y="3" width="4" height="4" fill={filled ? "#e11d48" : "#475569"} />
      <rect x="10" y="3" width="4" height="4" fill={filled ? "#e11d48" : "#475569"} />
      <rect x="1" y="5" width="14" height="4" fill={filled ? "#e11d48" : "#475569"} />
      <rect x="3" y="9" width="10" height="2" fill={filled ? "#be123c" : "#334155"} />
      <rect x="5" y="11" width="6" height="2" fill={filled ? "#be123c" : "#334155"} />
      <rect x="7" y="13" width="2" height="1" fill={filled ? "#9f1239" : "#334155"} />
      {filled && <rect x="3" y="4" width="2" height="2" fill="#fda4af" />}
    </svg>
  );
}

export function PixelTrophyIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true" style={{ display: "block", flexShrink: 0 }}>
      <rect x="4" y="2" width="8" height="6" fill="#fbbf24" />
      <rect x="2" y="3" width="2" height="3" fill="#d97706" />
      <rect x="12" y="3" width="2" height="3" fill="#d97706" />
      <rect x="5" y="3" width="2" height="3" fill="#fef08a" />
      <rect x="5" y="8" width="6" height="2" fill="#f59e0b" />
      <rect x="7" y="10" width="2" height="2" fill="#d97706" />
      <rect x="4" y="12" width="8" height="2" fill="#92400e" />
      <rect x="5" y="12" width="6" height="1" fill="#fbbf24" />
    </svg>
  );
}
