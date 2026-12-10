"use client";

import { useTheme } from "@/components/providers/ThemeProvider";

// Official Animated Pixel-Art Japanese Wordmark for Kotonoha (言の葉)
// Automatically uses the crisp light-mode or luminous dark-mode transparent animated WebP asset.
export function KotonohaLogo({ height = 36 }) {
  const { isDarkMode } = useTheme();
  const src = isDarkMode ? "/brand/kotonoha-logo-dark.webp" : "/brand/kotonoha-logo-light.webp";

  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        userSelect: "none",
        minWidth: 0,
        flexShrink: 0,
      }}
      aria-label="Kotonoha"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt="言の葉 Kotonoha"
        style={{
          height: `${height}px`,
          width: "auto",
          display: "block",
          objectFit: "contain",
          imageRendering: "auto",
        }}
      />
    </div>
  );
}

// Unmistakable Nigiri Sushi Icon for the KaitenKotoba Bottom Nav Tab
// Clean curved sashimi neta with diagonal knife cuts resting over shari rice on a sushi geta plate.
export function KaitenNavIcon({ size = 22, active = false }) {
  const stroke = active ? "#e11d48" : "currentColor";
  const fillFish = active ? "rgba(225, 29, 72, 0.18)" : "none";
  const fillRice = active ? "rgba(248, 250, 252, 0.9)" : "none";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={stroke}
      strokeWidth={active ? 2.1 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ display: "block" }}
    >
      {/* Curved Salmon/Tuna Neta Slice draped over the rice */}
      <path
        d="M3.5 13.5C3.5 9.2 7.2 6.8 12 6.8C16.8 6.8 20.5 9.2 20.5 13.5C20.5 14.4 19.8 15 18.8 15H5.2C4.2 15 3.5 14.4 3.5 13.5Z"
        fill={fillFish}
      />
      {/* 3 Signature Diagonal Sashimi Cut Stripes */}
      <path d="M8.5 7.4L7.2 12.2" />
      <path d="M12.5 7L11.2 12.4" />
      <path d="M16.4 7.7L15.1 12.2" />
      {/* Rounded Shari Rice Pillow beneath the fish */}
      <path
        d="M5.5 15V16.8C5.5 18 6.6 18.8 8 18.8H16C17.4 18.8 18.5 18 18.5 16.8V15"
        fill={fillRice}
      />
      {/* Wooden Sushi Geta Plate Line */}
      <path d="M2.5 21H21.5" />
    </svg>
  );
}
