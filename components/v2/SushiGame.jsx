"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Flame, Play, RotateCcw, Trash2, Trophy } from "lucide-react";
import { readLocalJson, writeLocalJson } from "@/lib/kotonohaSrs";
import styles from "./Kotonoha.module.css";

const SUSHI_ICONS = ["🍣", "🍤", "🐟", "🥚", "🐙", "🦑", "🍙"];

const BASE_SUSHI_WORDS = [
  { word: "約束", reading: "やくそく" },
  { word: "季節", reading: "きせつ" },
  { word: "景色", reading: "けしき" },
  { word: "習慣", reading: "しゅうかん" },
  { word: "経験", reading: "けいけん" },
  { word: "準備", reading: "じゅんび" },
  { word: "相談", reading: "そうだん" },
  { word: "連絡", reading: "れんらく" },
  { word: "安心", reading: "あんしん" },
  { word: "感動", reading: "かんどう" },
  { word: "発見", reading: "はっけん" },
  { word: "応援", reading: "おうえん" },
  { word: "努力", reading: "どりょく" },
  { word: "記憶", reading: "きおく" },
  { word: "雰囲気", reading: "ふんいき" },
  { word: "近道", reading: "ちかみち" },
  { word: "不思議", reading: "ふしぎ" },
  { word: "冗談", reading: "じょうだん" },
  { word: "挨拶", reading: "あいさつ" },
  { word: "贅沢", reading: "ぜいたく" },
  { word: "冒険", reading: "ぼうけん" },
  { word: "偶然", reading: "ぐうぜん" },
  { word: "当然", reading: "とうぜん" },
  { word: "緊張", reading: "きんちょう" },
  { word: "確認", reading: "かくにん" },
  { word: "予定", reading: "よてい" },
  { word: "気持ち", reading: "きもち" },
  { word: "笑顔", reading: "えがお" },
  { word: "夜空", reading: "よぞら" },
  { word: "始発", reading: "しはつ" },
  { word: "商店街", reading: "しょうてんがい" },
  { word: "喫茶店", reading: "きっさてん" },
];

const ORDER_TIME_MS = 11000;

function normalizeJp(str = "") {
  return String(str || "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, "");
}

export default function SushiGame({ userId, vocabDeck = [], onBankMinutes }) {
  const storageKey = `kotonoha_sushi_memory_v1:${userId || "local"}`;
  const [memory, setMemory] = useState(() =>
    readLocalJson(storageKey, { bestScore: 0, missed: {}, mastered: {} }),
  );
  const [gameMode, setGameMode] = useState("rush"); // "rush" (60s) | "endless"
  const [status, setStatus] = useState("idle"); // "idle" | "playing" | "gameover"
  const [timeLeft, setTimeLeft] = useState(60);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [servedCount, setServedCount] = useState(0);
  const [spoiledCount, setSpoiledCount] = useState(0);
  const [inputValue, setInputValue] = useState("");
  const [currentOrder, setCurrentOrder] = useState(null);
  const [orderProgress, setOrderProgress] = useState(100);
  const [flyingPlates, setFlyingPlates] = useState([]); // { id, icon, word, outcome: "served" | "spoiled" }
  const [lastReveal, setLastReveal] = useState("");

  const inputRef = useRef(null);
  const sessionStartRef = useRef(0);
  const orderStartedAtRef = useRef(0);
  const memoryRef = useRef(memory);

  useEffect(() => {
    memoryRef.current = memory;
  }, [memory]);

  useEffect(() => {
    setMemory(readLocalJson(storageKey, { bestScore: 0, missed: {}, mastered: {} }));
  }, [storageKey]);

  const wordPool = useMemo(() => {
    const merged = new Map();
    for (const item of BASE_SUSHI_WORDS) {
      merged.set(item.word, item);
    }
    for (const card of vocabDeck || []) {
      if (card?.word && card?.reading) {
        merged.set(card.word, { word: card.word, reading: card.reading });
      }
    }
    return [...merged.values()];
  }, [vocabDeck]);

  const pickNextWord = useCallback(
    (avoidWord = "") => {
      const missedMap = memoryRef.current?.missed || {};
      const weighted = [];
      for (const item of wordPool) {
        if (item.word === avoidWord && wordPool.length > 1) continue;
        const missCount = Number(missedMap[item.word] || 0);
        const weight = 1 + Math.min(4, missCount * 2);
        for (let i = 0; i < weight; i += 1) weighted.push(item);
      }
      const chosen = weighted[Math.floor(Math.random() * weighted.length)] || BASE_SUSHI_WORDS[0];
      return {
        ...chosen,
        id: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        icon: SUSHI_ICONS[Math.floor(Math.random() * SUSHI_ICONS.length)],
      };
    },
    [wordPool],
  );

  const persistMemory = useCallback(
    (updater) => {
      setMemory((prev) => {
        const next = updater(prev);
        writeLocalJson(storageKey, next);
        return next;
      });
    },
    [storageKey],
  );

  const spawnPlateAnimation = useCallback((order, outcome) => {
    const animId = `plate_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setFlyingPlates((prev) => [
      ...prev.slice(-3),
      { id: animId, icon: outcome === "served" ? order.icon : "🤢", word: order.word, outcome },
    ]);
    window.setTimeout(() => {
      setFlyingPlates((prev) => prev.filter((p) => p.id !== animId));
    }, 950);
  }, []);

  const handleSpoil = useCallback(
    (order) => {
      if (!order) return;
      spawnPlateAnimation(order, "spoiled");
      setSpoiledCount((c) => c + 1);
      setCombo(0);
      setLastReveal(`${order.word}（${order.reading}）`);
      persistMemory((prev) => ({
        ...prev,
        missed: {
          ...(prev.missed || {}),
          [order.word]: (prev.missed?.[order.word] || 0) + 1,
        },
      }));
      const next = pickNextWord(order.word);
      setCurrentOrder(next);
      orderStartedAtRef.current = performance.now();
      setOrderProgress(100);
      setInputValue("");
    },
    [persistMemory, pickNextWord, spawnPlateAnimation],
  );

  const handleServe = useCallback(
    (order) => {
      if (!order) return;
      spawnPlateAnimation(order, "served");
      setServedCount((c) => c + 1);
      setCombo((prevCombo) => {
        const nextCombo = prevCombo + 1;
        setScore((prevScore) => {
          const nextScore = prevScore + 100 + Math.min(200, prevCombo * 25);
          persistMemory((prev) => {
            const nextMissed = { ...(prev.missed || {}) };
            if (nextMissed[order.word]) {
              nextMissed[order.word] = Math.max(0, nextMissed[order.word] - 1);
              if (nextMissed[order.word] === 0) delete nextMissed[order.word];
            }
            return {
              ...prev,
              bestScore: Math.max(prev.bestScore || 0, nextScore),
              missed: nextMissed,
              mastered: {
                ...(prev.mastered || {}),
                [order.word]: (prev.mastered?.[order.word] || 0) + 1,
              },
            };
          });
          return nextScore;
        });
        return nextCombo;
      });
      setLastReveal("");
      const next = pickNextWord(order.word);
      setCurrentOrder(next);
      orderStartedAtRef.current = performance.now();
      setOrderProgress(100);
      setInputValue("");
    },
    [persistMemory, pickNextWord, spawnPlateAnimation],
  );

  function startGame() {
    setScore(0);
    setCombo(0);
    setServedCount(0);
    setSpoiledCount(0);
    setTimeLeft(60);
    setLastReveal("");
    setInputValue("");
    const first = pickNextWord();
    setCurrentOrder(first);
    orderStartedAtRef.current = performance.now();
    sessionStartRef.current = Date.now();
    setOrderProgress(100);
    setStatus("playing");
    window.setTimeout(() => inputRef.current?.focus?.(), 60);
  }

  const finishGame = useCallback(() => {
    setStatus("gameover");
    const elapsedMins = Math.round(((Date.now() - sessionStartRef.current) / 60000) * 10) / 10;
    if (elapsedMins >= 0.3) {
      onBankMinutes?.(elapsedMins);
    }
  }, [onBankMinutes]);

  // Rush mode 60s countdown
  useEffect(() => {
    if (status !== "playing" || gameMode !== "rush") return undefined;
    const id = window.setInterval(() => {
      setTimeLeft((t) => {
        if (t <= 1) {
          finishGame();
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [finishGame, gameMode, status]);

  // Per-order fuse timer
  useEffect(() => {
    if (status !== "playing" || !currentOrder) return undefined;
    const id = window.setInterval(() => {
      const elapsed = performance.now() - orderStartedAtRef.current;
      const pct = Math.max(0, 100 - (elapsed / ORDER_TIME_MS) * 100);
      setOrderProgress(pct);
      if (elapsed >= ORDER_TIME_MS) {
        handleSpoil(currentOrder);
      }
    }, 80);
    return () => window.clearInterval(id);
  }, [currentOrder, handleSpoil, status]);

  function handleInputChange(e) {
    const val = e.target.value;
    setInputValue(val);
    if (!currentOrder || status !== "playing") return;
    const norm = normalizeJp(val);
    if (norm === normalizeJp(currentOrder.word) || norm === normalizeJp(currentOrder.reading)) {
      handleServe(currentOrder);
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (!currentOrder || status !== "playing") return;
    const norm = normalizeJp(inputValue);
    if (!norm) return;
    if (norm === normalizeJp(currentOrder.word) || norm === normalizeJp(currentOrder.reading)) {
      handleServe(currentOrder);
    } else {
      handleSpoil(currentOrder);
    }
  }

  const missedCount = Object.keys(memory?.missed || {}).length;

  return (
    <section className={styles.card} style={{ display: "grid", gap: "14px", overflow: "hidden" }}>
      {/* Header Row */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <div className={styles.eyebrow}>回転寿司タイピング</div>
          <h2 className={styles.cardTitle} style={{ marginTop: "2px", fontSize: "18px" }}>
            🍣 回転寿司
          </h2>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          {status === "playing" && combo >= 2 && (
            <span className={`${styles.badge} ${styles.badgeAccent}`}>
              <Flame size={12} /> {combo}連続
            </span>
          )}
          <span className={`${styles.badge} ${styles.badgeIndigo}`}>
            <Trophy size={12} /> {memory?.bestScore || 0}
          </span>
        </div>
      </div>

      {/* Mode Selector (when idle or gameover) */}
      {status !== "playing" && (
        <div className={styles.pillTrack}>
          <button
            type="button"
            className={`${styles.pillBtn} ${gameMode === "rush" ? styles.pillBtnActive : ""}`}
            onClick={() => setGameMode("rush")}
          >
            60秒ラッシュ
          </button>
          <button
            type="button"
            className={`${styles.pillBtn} ${gameMode === "endless" ? styles.pillBtnActive : ""}`}
            onClick={() => setGameMode("endless")}
          >
            エンドレス
          </button>
        </div>
      )}

      {/* Conveyor Belt Stage */}
      <div
        style={{
          position: "relative",
          borderRadius: "20px",
          padding: "16px 14px 14px",
          background: "var(--k-surface-soft)",
          border: "1px solid var(--k-border)",
          overflow: "hidden",
          display: "grid",
          gap: "12px",
        }}
      >
        {/* Status bar */}
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
          <span>スコア {score}</span>
          <span>🍣 {servedCount} · 🗑️ {spoiledCount}</span>
          <span>{gameMode === "rush" ? `${timeLeft}秒` : "∞"}</span>
        </div>

        {/* Belt Track */}
        <div
          style={{
            position: "relative",
            height: "74px",
            borderRadius: "14px",
            background: "repeating-linear-gradient(90deg, rgba(15,23,42,0.06) 0px, rgba(15,23,42,0.06) 18px, transparent 18px, transparent 36px)",
            borderTop: "2px solid var(--k-border-strong)",
            borderBottom: "2px solid var(--k-border-strong)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 12px",
          }}
        >
          <span style={{ fontSize: "24px" }} aria-hidden="true">🧑‍🍳</span>

          {/* Active Order Plate */}
          {status === "playing" && currentOrder && (
            <motion.div
              key={currentOrder.id}
              initial={{ scale: 0.7, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 420, damping: 28 }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 16px",
                borderRadius: "999px",
                background: "var(--k-surface)",
                border: "2px solid var(--k-accent)",
                boxShadow: "0 8px 20px rgba(0,0,0,0.12)",
                zIndex: 2,
              }}
            >
              <span style={{ fontSize: "24px" }}>{currentOrder.icon}</span>
              <span style={{ fontSize: "24px", fontWeight: 800, letterSpacing: "0.04em" }}>
                {currentOrder.word}
              </span>
            </motion.div>
          )}

          {status === "idle" && (
            <span style={{ fontSize: "13px", fontWeight: 700, color: "var(--k-text-muted)" }}>
              日本語キーボードで入力して注文を届けよう
            </span>
          )}

          {status === "gameover" && (
            <div style={{ textAlign: "center" }}>
              <div style={{ fontSize: "16px", fontWeight: 800 }}>閉店！ {score}点</div>
              <div className={styles.cardSub}>🍣 {servedCount}皿 · 🗑️ {spoiledCount}皿</div>
            </div>
          )}

          <span style={{ fontSize: "24px" }} aria-hidden="true">😋</span>

          {/* Flying Served / Spoiled Plates */}
          <AnimatePresence>
            {flyingPlates.map((plate) => (
              <motion.div
                key={plate.id}
                initial={{ left: "50%", top: "50%", x: "-50%", y: "-50%", scale: 1, opacity: 1 }}
                animate={
                  plate.outcome === "served"
                    ? { left: "92%", top: "50%", x: "-50%", y: "-50%", scale: 0.85, opacity: 0 }
                    : { left: "50%", top: "145%", x: "-50%", y: "-50%", rotate: 28, scale: 0.75, opacity: 0 }
                }
                transition={{ duration: 0.65, ease: "easeInOut" }}
                style={{
                  position: "absolute",
                  padding: "6px 12px",
                  borderRadius: "999px",
                  background: plate.outcome === "served" ? "var(--k-emerald)" : "#65a30d",
                  color: "#fff",
                  fontSize: "16px",
                  fontWeight: 800,
                  pointerEvents: "none",
                  zIndex: 4,
                  whiteSpace: "nowrap",
                }}
              >
                {plate.icon} {plate.word}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>

        {/* Fuse Bar + Trash Bin */}
        {status === "playing" && (
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <div style={{ flex: 1, height: "5px", borderRadius: "999px", background: "var(--k-border)", overflow: "hidden" }}>
              <div
                style={{
                  height: "100%",
                  width: `${orderProgress}%`,
                  background: orderProgress > 35 ? "var(--k-emerald)" : "var(--k-accent)",
                  transition: "width 80ms linear",
                }}
              />
            </div>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "3px", fontSize: "11px", fontWeight: 700, color: "var(--k-text-muted)" }}>
              <Trash2 size={13} /> {spoiledCount}
            </span>
          </div>
        )}

        {lastReveal ? (
          <div style={{ fontSize: "12px", fontWeight: 700, color: "var(--k-accent)", textAlign: "center" }}>
            前回: {lastReveal}
          </div>
        ) : null}
      </div>

      {/* Controls */}
      {status === "playing" ? (
        <form onSubmit={handleSubmit} style={{ display: "flex", gap: "8px" }}>
          <input
            ref={inputRef}
            type="text"
            lang="ja"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            enterKeyHint="send"
            className={styles.input}
            placeholder="ひらがな / 漢字で入力…"
            value={inputValue}
            onChange={handleInputChange}
          />
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={finishGame}
            style={{ whiteSpace: "nowrap" }}
          >
            終了
          </button>
        </form>
      ) : (
        <div style={{ display: "grid", gap: "8px" }}>
          <button
            type="button"
            className={styles.primaryBtn}
            style={{ width: "100%", padding: "13px" }}
            onClick={startGame}
          >
            {status === "gameover" ? <RotateCcw size={16} /> : <Play size={16} />}
            {status === "gameover" ? "もう一回" : "スタート"}
          </button>
          {missedCount > 0 && (
            <div className={styles.cardSub} style={{ textAlign: "center" }}>
              復習待ちの苦手単語: {missedCount}語（優先的に出題されます）
            </div>
          )}
        </div>
      )}
    </section>
  );
}
