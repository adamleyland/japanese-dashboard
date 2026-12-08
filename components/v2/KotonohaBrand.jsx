"use client";

// Editorial Japanese Typographic Wordmark for Kotonoha (言の葉)
// Uses Kaisei Decol display typography paired with a subtle vermilion hanko seal accent.
export function KotonohaLogo() {
  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "9px",
        userSelect: "none",
        minWidth: 0,
      }}
      aria-label="Kotonoha"
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: "8px", minWidth: 0 }}>
        <span
          style={{
            fontFamily: 'var(--font-kotonoha-jp), "Hiragino Mincho ProN", "Yu Mincho", serif',
            fontSize: "24px",
            fontWeight: 700,
            lineHeight: 1,
            letterSpacing: "0.02em",
            color: "var(--k-text)",
            display: "inline-flex",
            alignItems: "baseline",
          }}
        >
          <span>言</span>
          <span
            style={{
              fontSize: "19px",
              color: "var(--k-accent)",
              margin: "0 1px",
              fontWeight: 400,
            }}
          >
            の
          </span>
          <span>葉</span>
        </span>
        <span
          style={{
            fontSize: "9.5px",
            fontWeight: 800,
            letterSpacing: "0.22em",
            textTransform: "uppercase",
            color: "var(--k-text-muted)",
            lineHeight: 1,
          }}
        >
          KOTONOHA
        </span>
      </div>
    </div>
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
