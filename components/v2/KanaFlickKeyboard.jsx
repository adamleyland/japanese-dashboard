"use client";

import { useRef, useState } from "react";
import { Delete, SkipForward } from "lucide-react";

// Native iOS-style 3x3 (+bottom row) Japanese Flick Keyboard (12-key Kana)
// Eliminates iOS OS keyboard viewport bugs completely — supports smooth 4-way flick (center/left/up/right/down)
// plus ゛゜小 modifier cycling for dakuten, handakuten, and small kana (っ/ゃ/ゅ/ょ/ぁ..ぉ).

// [center, left, up, right, down]
const FLICK_KEYS = [
  { id: "a", chars: ["あ", "い", "う", "え", "お"], sub: "い う え お" },
  { id: "ka", chars: ["か", "き", "く", "け", "こ"], sub: "き く け こ" },
  { id: "sa", chars: ["さ", "し", "す", "せ", "そ"], sub: "し す せ そ" },
  { id: "ta", chars: ["た", "ち", "つ", "て", "と"], sub: "ち つ て と" },
  { id: "na", chars: ["な", "に", "ぬ", "ね", "の"], sub: "に ぬ ね の" },
  { id: "ha", chars: ["は", "ひ", "ふ", "へ", "ほ"], sub: "ひ ふ へ ほ" },
  { id: "ma", chars: ["ま", "み", "む", "め", "も"], sub: "み む め も" },
  { id: "ya", chars: ["や", "（", "ゆ", "）", "よ"], sub: "ゆ よ" },
  { id: "ra", chars: ["ら", "り", "る", "れ", "ろ"], sub: "り る れ ろ" },
];

const WA_KEY = { id: "wa", chars: ["わ", "を", "ん", "ー", "〜"], sub: "を ん ー" };

// Dakuten / Handakuten / Small Kana cycle map
const MODIFIER_CYCLE = {
  あ: "ぁ", ぁ: "あ", い: "ぃ", ぃ: "い", う: "ぅ", ぅ: "う", え: "ぇ", ぇ: "え", お: "ぉ", ぉ: "お",
  か: "が", が: "か", き: "ぎ", ぎ: "き", く: "ぐ", ぐ: "く", け: "げ", げ: "け", こ: "ご", ご: "こ",
  さ: "ざ", ざ: "さ", し: "じ", じ: "し", す: "ず", ず: "す", せ: "ぜ", ぜ: "せ", そ: "ぞ", ぞ: "そ",
  た: "だ", だ: "た", ち: "ぢ", ぢ: "ち", つ: "っ", っ: "づ", づ: "つ", て: "で", で: "て", と: "ど", ど: "と",
  は: "ば", ば: "ぱ", ぱ: "は",
  ひ: "び", び: "ぴ", ぴ: "ひ",
  ふ: "ぶ", ぶ: "ぷ", ぷ: "ふ",
  へ: "べ", べ: "ぺ", ぺ: "へ",
  ほ: "ぼ", ぼ: "ぽ", ぽ: "ほ",
  や: "ゃ", ゃ: "や", ゆ: "ゅ", ゅ: "ゆ", よ: "ょ", ょ: "よ",
};

const FLICK_THRESHOLD_PX = 18;

function getFlickIndex(dx, dy) {
  const dist = Math.hypot(dx, dy);
  if (dist < FLICK_THRESHOLD_PX) return 0; // Center
  if (Math.abs(dx) > Math.abs(dy)) {
    return dx < 0 ? 1 : 3; // 1 = Left, 3 = Right
  }
  return dy < 0 ? 2 : 4; // 2 = Up, 4 = Down
}

function FlickButton({ keyDef, onCommit }) {
  const [activeIdx, setActiveIdx] = useState(null);
  const startRef = useRef(null);

  function handlePointerDown(e) {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    startRef.current = { x: e.clientX, y: e.clientY };
    setActiveIdx(0);
  }

  function handlePointerMove(e) {
    if (!startRef.current) return;
    const dx = e.clientX - startRef.current.x;
    const dy = e.clientY - startRef.current.y;
    setActiveIdx(getFlickIndex(dx, dy));
  }

  function handlePointerUp(e) {
    if (!startRef.current) return;
    const dx = e.clientX - startRef.current.x;
    const dy = e.clientY - startRef.current.y;
    const idx = getFlickIndex(dx, dy);
    startRef.current = null;
    setActiveIdx(null);
    const ch = keyDef.chars[idx] || keyDef.chars[0];
    if (ch) onCommit(ch);
  }

  function handlePointerCancel() {
    startRef.current = null;
    setActiveIdx(null);
  }

  const previewChar = activeIdx !== null ? keyDef.chars[activeIdx] || keyDef.chars[0] : null;

  return (
    <div style={{ position: "relative" }}>
      {/* Live Flick Preview Popup */}
      {previewChar && (
        <div
          style={{
            position: "absolute",
            bottom: "calc(100% + 6px)",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 40,
            padding: "6px 14px",
            borderRadius: "12px",
            background: "#f59e0b",
            color: "#0f172a",
            fontSize: "22px",
            fontWeight: 900,
            boxShadow: "0 8px 18px rgba(0,0,0,0.5)",
            pointerEvents: "none",
            whiteSpace: "nowrap",
          }}
        >
          {previewChar}
        </div>
      )}

      <button
        type="button"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        style={{
          width: "100%",
          height: "46px",
          borderRadius: "12px",
          border: activeIdx !== null ? "1.5px solid #fbbf24" : "1px solid rgba(255,255,255,0.14)",
          background: activeIdx !== null ? "rgba(245,158,11,0.34)" : "rgba(255,255,255,0.09)",
          color: "#f8fafc",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          lineHeight: 1.05,
          touchAction: "none",
          userSelect: "none",
          WebkitUserSelect: "none",
          cursor: "pointer",
        }}
      >
        <span style={{ fontSize: "21px", fontWeight: 800 }}>{keyDef.chars[0]}</span>
      </button>
    </div>
  );
}

export default function KanaFlickKeyboard({
  value = "",
  onChange,
  onSkip,
}) {
  function appendChar(ch) {
    onChange?.(`${value}${ch}`);
  }

  function handleBackspace() {
    if (!value) return;
    onChange?.(value.slice(0, -1));
  }

  function handleModifyLast() {
    if (!value) return;
    const last = value.slice(-1);
    const next = MODIFIER_CYCLE[last];
    if (next) {
      onChange?.(`${value.slice(0, -1)}${next}`);
    }
  }

  const sideBtnStyle = {
    width: "100%",
    height: "46px",
    borderRadius: "12px",
    border: "1px solid rgba(255,255,255,0.14)",
    background: "rgba(15,23,42,0.72)",
    color: "#e2e8f0",
    fontSize: "13px",
    fontWeight: 800,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    touchAction: "none",
    userSelect: "none",
    cursor: "pointer",
  };

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
        gap: "6px",
        touchAction: "none",
        userSelect: "none",
      }}
    >
      {/* Row 1: あ か さ ⌫ */}
      <FlickButton keyDef={FLICK_KEYS[0]} onCommit={appendChar} />
      <FlickButton keyDef={FLICK_KEYS[1]} onCommit={appendChar} />
      <FlickButton keyDef={FLICK_KEYS[2]} onCommit={appendChar} />
      <button type="button" style={sideBtnStyle} onClick={handleBackspace} aria-label="Backspace">
        <Delete size={18} />
      </button>

      {/* Row 2: た な は Clear */}
      <FlickButton keyDef={FLICK_KEYS[3]} onCommit={appendChar} />
      <FlickButton keyDef={FLICK_KEYS[4]} onCommit={appendChar} />
      <FlickButton keyDef={FLICK_KEYS[5]} onCommit={appendChar} />
      <button type="button" style={sideBtnStyle} onClick={() => onChange?.("")}>
        Clear
      </button>

      {/* Row 3: ま や ら ー */}
      <FlickButton keyDef={FLICK_KEYS[6]} onCommit={appendChar} />
      <FlickButton keyDef={FLICK_KEYS[7]} onCommit={appendChar} />
      <FlickButton keyDef={FLICK_KEYS[8]} onCommit={appendChar} />
      <button type="button" style={{ ...sideBtnStyle, fontSize: "18px" }} onClick={() => appendChar("ー")}>
        ー
      </button>

      {/* Row 4: ゛゜小  わ  ん  Skip (auto-serves as soon as the reading matches!) */}
      <button type="button" style={{ ...sideBtnStyle, background: "rgba(245,158,11,0.22)", color: "#fde047" }} onClick={handleModifyLast}>
        ゛゜小
      </button>
      <FlickButton keyDef={WA_KEY} onCommit={appendChar} />
      <button
        type="button"
        style={{
          ...sideBtnStyle,
          background: "rgba(255,255,255,0.09)",
          color: "#f8fafc",
          fontSize: "20px",
        }}
        onClick={() => appendChar("ん")}
      >
        ん
      </button>
      <button
        type="button"
        onClick={() => onSkip?.()}
        aria-label="Pass word"
        title="Pass this word"
        style={{
          ...sideBtnStyle,
          background: "rgba(225,29,72,0.22)",
          border: "1px solid rgba(251,113,133,0.35)",
          color: "#fda4af",
          gap: "4px",
        }}
      >
        <SkipForward size={15} /> Pass
      </button>
    </div>
  );
}
