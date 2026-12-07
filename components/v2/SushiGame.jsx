"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Flame,
  Keyboard,
  Mic,
  Play,
  RotateCcw,
  Sparkles,
  Trophy,
  Volume2,
} from "lucide-react";
import { readLocalJson, writeLocalJson } from "@/lib/kotonohaSrs";
import { speakJapanese } from "./TappableText";
import {
  PixelBin,
  PixelChef,
  PixelCustomer,
  PixelLantern,
  PixelSushi,
} from "./PixelSprites";
import styles from "./Kotonoha.module.css";

// Progressive Japanese vocabulary tiers with readings & English meanings
const SUSHI_TIERS = [
  // Tier 1 (Lv.1+ · N4 Core)
  { tier: 1, word: "約束", reading: "やくそく", meaning: "promise, appointment" },
  { tier: 1, word: "季節", reading: "きせつ", meaning: "season" },
  { tier: 1, word: "景色", reading: "けしき", meaning: "scenery, view" },
  { tier: 1, word: "準備", reading: "じゅんび", meaning: "preparation" },
  { tier: 1, word: "相談", reading: "そうだん", meaning: "consultation, talk over" },
  { tier: 1, word: "連絡", reading: "れんらく", meaning: "contact, get in touch" },
  { tier: 1, word: "安心", reading: "あんしん", meaning: "relief, peace of mind" },
  { tier: 1, word: "予定", reading: "よてい", meaning: "plan, schedule" },
  { tier: 1, word: "気持ち", reading: "きもち", meaning: "feeling, mood" },
  { tier: 1, word: "笑顔", reading: "えがお", meaning: "smiling face" },
  { tier: 1, word: "経験", reading: "けいけん", meaning: "experience" },
  { tier: 1, word: "習慣", reading: "しゅうかん", meaning: "habit, custom" },
  // Tier 2 (Lv.2+ · N3 Natural)
  { tier: 2, word: "雰囲気", reading: "ふんいき", meaning: "atmosphere, vibe" },
  { tier: 2, word: "感動", reading: "かんどう", meaning: "deeply moved, touched" },
  { tier: 2, word: "発見", reading: "はっけん", meaning: "discovery" },
  { tier: 2, word: "応援", reading: "おうえん", meaning: "cheering on, support" },
  { tier: 2, word: "努力", reading: "どりょく", meaning: "effort, hard work" },
  { tier: 2, word: "記憶", reading: "きおく", meaning: "memory" },
  { tier: 2, word: "近道", reading: "ちかみち", meaning: "shortcut" },
  { tier: 2, word: "不思議", reading: "ふしぎ", meaning: "mysterious, strange" },
  { tier: 2, word: "冗談", reading: "じょうだん", meaning: "joke" },
  { tier: 2, word: "挨拶", reading: "あいさつ", meaning: "greeting" },
  { tier: 2, word: "偶然", reading: "ぐうぜん", meaning: "coincidence, by chance" },
  { tier: 2, word: "緊張", reading: "きんちょう", meaning: "nervousness, tension" },
  // Tier 3 (Lv.3+ · N2 Expressive)
  { tier: 3, word: "贅沢", reading: "ぜいたく", meaning: "luxury, indulgence" },
  { tier: 3, word: "冒険", reading: "ぼうけん", meaning: "adventure" },
  { tier: 3, word: "当然", reading: "とうぜん", meaning: "natural, of course" },
  { tier: 3, word: "確認", reading: "かくにん", meaning: "confirmation, check" },
  { tier: 3, word: "始発", reading: "しはつ", meaning: "first train of the day" },
  { tier: 3, word: "馴染む", reading: "なじむ", meaning: "to become familiar with" },
  { tier: 3, word: "何気ない", reading: "なにげない", meaning: "casual, everyday" },
  { tier: 3, word: "言い回し", reading: "いいまわし", meaning: "phrasing, expression" },
  { tier: 3, word: "落ち着く", reading: "おちつく", meaning: "to calm down, settle" },
  { tier: 3, word: "喫茶店", reading: "きっさてん", meaning: "traditional coffee shop" },
];

const RANKS = [
  { level: 1, minXp: 0, title: "Apprentice", jp: "見習い" },
  { level: 2, minXp: 250, title: "Prep Cook", jp: "追い回し" },
  { level: 3, minXp: 650, title: "Itamae", jp: "板前" },
  { level: 4, minXp: 1300, title: "Head Chef", jp: "大将" },
  { level: 5, minXp: 2400, title: "Sushi Legend", jp: "伝説" },
];

const ORDER_TIME_MS = 12000;
const CIRCUIT_GOAL_PLATES = 8;

function getRankForXp(xp = 0) {
  let current = RANKS[0];
  let next = RANKS[1] || null;
  for (let i = 0; i < RANKS.length; i += 1) {
    if (xp >= RANKS[i].minXp) {
      current = RANKS[i];
      next = RANKS[i + 1] || null;
    }
  }
  const progress = next
    ? Math.min(100, Math.round(((xp - current.minXp) / (next.minXp - current.minXp)) * 100))
    : 100;
  return { current, next, progress };
}

function normalizeJp(str = "") {
  return String(str || "")
    .normalize("NFKC")
    .trim()
    .replace(/[。、！？\s]/g, "");
}

export default function SushiGame({
  userId,
  vocabDeck = [],
  circuitMode = false,
  onCompleteStage,
  onBankSeconds,
  onNotify,
}) {
  const storageKey = `kotonoha_sushi_rpg_v2:${userId || "local"}`;
  const [save, setSave] = useState(() =>
    readLocalJson(storageKey, {
      xp: 0,
      yen: 0,
      bestScore: 0,
      missed: {},
      mastered: {},
    }),
  );

  const [gameMode, setGameMode] = useState(circuitMode ? "circuit" : "rush"); // "circuit" | "rush" | "endless"
  const [inputMode, setInputMode] = useState("type"); // "type" | "voice"
  const [status, setStatus] = useState("idle"); // "idle" | "playing" | "gameover"
  const [timeLeft, setTimeLeft] = useState(60);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [servedCount, setServedCount] = useState(0);
  const [spoiledCount, setSpoiledCount] = useState(0);
  const [inputValue, setInputValue] = useState("");
  const [currentOrder, setCurrentOrder] = useState(null);
  const [orderProgress, setOrderProgress] = useState(100);
  const [chefMood, setChefMood] = useState("idle"); // "idle" | "happy" | "shock"
  const [customerMood, setCustomerMood] = useState("waiting"); // "waiting" | "happy" | "sad"
  const [binOpen, setBinOpen] = useState(false);
  const [flyingPlates, setFlyingPlates] = useState([]);
  const [feedback, setFeedback] = useState(null); // { kind: "hit" | "miss", word, reading, meaning, yen }
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceHeard, setVoiceHeard] = useState("");

  const inputRef = useRef(null);
  const recognitionRef = useRef(null);
  const sessionStartRef = useRef(0);
  const orderStartedAtRef = useRef(0);
  const saveRef = useRef(save);

  useEffect(() => {
    saveRef.current = save;
  }, [save]);

  useEffect(() => {
    setSave(
      readLocalJson(storageKey, {
        xp: 0,
        yen: 0,
        bestScore: 0,
        missed: {},
        mastered: {},
      }),
    );
  }, [storageKey]);

  const rankInfo = useMemo(() => getRankForXp(save?.xp || 0), [save?.xp]);
  const unlockedTier = Math.min(3, rankInfo.current.level);

  const wordPool = useMemo(() => {
    const merged = new Map();
    for (const item of SUSHI_TIERS) {
      if (item.tier <= unlockedTier) {
        merged.set(item.word, item);
      }
    }
    for (const card of vocabDeck || []) {
      if (card?.word && card?.reading) {
        merged.set(card.word, {
          tier: 0,
          word: card.word,
          reading: card.reading,
          meaning: card.meaning || "Mined word",
        });
      }
    }
    return [...merged.values()];
  }, [unlockedTier, vocabDeck]);

  const persistSave = useCallback(
    (updater) => {
      setSave((prev) => {
        const next = updater(prev);
        writeLocalJson(storageKey, next);
        return next;
      });
    },
    [storageKey],
  );

  const pickNextOrder = useCallback(
    (avoidWord = "") => {
      const missedMap = saveRef.current?.missed || {};
      const weighted = [];
      for (const item of wordPool) {
        if (item.word === avoidWord && wordPool.length > 1) continue;
        const missCount = Number(missedMap[item.word] || 0);
        const weight = 1 + Math.min(5, missCount * 3);
        for (let i = 0; i < weight; i += 1) weighted.push(item);
      }
      const chosen = weighted[Math.floor(Math.random() * weighted.length)] || SUSHI_TIERS[0];
      return {
        ...chosen,
        id: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        sushiType: Math.floor(Math.random() * 5),
        customerVariant: Math.floor(Math.random() * 4),
      };
    },
    [wordPool],
  );

  const finishGame = useCallback(() => {
    setStatus("gameover");
    try {
      recognitionRef.current?.stop?.();
    } catch {}
    setVoiceListening(false);
    const elapsedSec = Math.round((Date.now() - sessionStartRef.current) / 1000);
    if (elapsedSec >= 15) {
      onBankSeconds?.(elapsedSec);
    }
  }, [onBankSeconds]);

  const spawnPlate = useCallback((order, outcome) => {
    const id = `pl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setFlyingPlates((prev) => [
      ...prev.slice(-3),
      { id, sushiType: order.sushiType, outcome },
    ]);
    window.setTimeout(() => {
      setFlyingPlates((prev) => prev.filter((p) => p.id !== id));
    }, 850);
  }, []);

  const handleSpoil = useCallback(
    (order) => {
      if (!order) return;
      spawnPlate(order, "spoiled");
      setChefMood("shock");
      setCustomerMood("sad");
      setBinOpen(true);
      setSpoiledCount((c) => c + 1);
      setCombo(0);
      setFeedback({
        kind: "miss",
        word: order.word,
        reading: order.reading,
        meaning: order.meaning,
      });

      persistSave((prev) => ({
        ...prev,
        missed: {
          ...(prev.missed || {}),
          [order.word]: (prev.missed?.[order.word] || 0) + 1,
        },
      }));

      window.setTimeout(() => {
        setChefMood("idle");
        setCustomerMood("waiting");
        setBinOpen(false);
      }, 900);

      const next = pickNextOrder(order.word);
      setCurrentOrder(next);
      orderStartedAtRef.current = performance.now();
      setOrderProgress(100);
      setInputValue("");
      setVoiceHeard("");
    },
    [persistSave, pickNextOrder, spawnPlate],
  );

  const handleServe = useCallback(
    (order) => {
      if (!order) return;
      spawnPlate(order, "served");
      setChefMood("happy");
      setCustomerMood("happy");
      const nextCombo = combo + 1;
      const earnedYen = 150 + Math.min(300, combo * 50);
      const earnedXp = 25 + Math.min(35, combo * 5);
      const nextServed = servedCount + 1;
      const nextScore = score + earnedYen;

      setServedCount(nextServed);
      setCombo(nextCombo);
      setScore(nextScore);
      setFeedback({
        kind: "hit",
        word: order.word,
        reading: order.reading,
        meaning: order.meaning,
        yen: earnedYen,
      });

      persistSave((prev) => {
        const nextMissed = { ...(prev.missed || {}) };
        if (nextMissed[order.word]) {
          nextMissed[order.word] = Math.max(0, nextMissed[order.word] - 1);
          if (nextMissed[order.word] === 0) delete nextMissed[order.word];
        }
        return {
          ...prev,
          xp: (prev.xp || 0) + earnedXp,
          yen: (prev.yen || 0) + earnedYen,
          bestScore: Math.max(prev.bestScore || 0, nextScore),
          missed: nextMissed,
          mastered: {
            ...(prev.mastered || {}),
            [order.word]: (prev.mastered?.[order.word] || 0) + 1,
          },
        };
      });

      window.setTimeout(() => {
        setChefMood("idle");
        setCustomerMood("waiting");
      }, 750);

      if (gameMode === "circuit" && nextServed >= CIRCUIT_GOAL_PLATES) {
        finishGame();
        return;
      }

      const next = pickNextOrder(order.word);
      setCurrentOrder(next);
      orderStartedAtRef.current = performance.now();
      setOrderProgress(100);
      setInputValue("");
      setVoiceHeard("");
    },
    [combo, finishGame, gameMode, persistSave, pickNextOrder, score, servedCount, spawnPlate],
  );

  const startVoiceListen = useCallback(() => {
    if (!currentOrder || status !== "playing" || typeof window === "undefined") return;
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      onNotify?.("Voice recognition is not supported on this browser");
      setInputMode("type");
      return;
    }

    try {
      recognitionRef.current?.stop?.();
    } catch {}

    const rec = new SpeechRec();
    rec.lang = "ja-JP";
    rec.interimResults = false;
    rec.maxAlternatives = 4;
    recognitionRef.current = rec;
    setVoiceListening(true);
    setVoiceHeard("");

    rec.onresult = (event) => {
      setVoiceListening(false);
      const heardList = [];
      for (let i = 0; i < (event.results?.[0]?.length || 0); i += 1) {
        heardList.push(normalizeJp(event.results[0][i]?.transcript || ""));
      }
      const primary = heardList[0] || "";
      setVoiceHeard(primary);

      const targetWord = normalizeJp(currentOrder.word);
      const targetReading = normalizeJp(currentOrder.reading);
      const matched = heardList.some(
        (h) => h === targetWord || h === targetReading || h.includes(targetWord) || h.includes(targetReading),
      );
      if (matched) {
        handleServe(currentOrder);
      } else {
        handleSpoil(currentOrder);
      }
    };

    rec.onerror = () => setVoiceListening(false);
    rec.onend = () => setVoiceListening(false);

    try {
      rec.start();
    } catch {
      setVoiceListening(false);
    }
  }, [currentOrder, handleServe, handleSpoil, onNotify, status]);

  function startGame() {
    setScore(0);
    setCombo(0);
    setServedCount(0);
    setSpoiledCount(0);
    setTimeLeft(60);
    setFeedback(null);
    setInputValue("");
    setVoiceHeard("");
    setChefMood("idle");
    setCustomerMood("waiting");
    const first = pickNextOrder();
    setCurrentOrder(first);
    orderStartedAtRef.current = performance.now();
    sessionStartRef.current = Date.now();
    setOrderProgress(100);
    setStatus("playing");
    if (inputMode === "type") {
      window.setTimeout(() => inputRef.current?.focus?.(), 60);
    }
  }

  // Rush countdown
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

  // Order fuse timer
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

  useEffect(
    () => () => {
      try {
        recognitionRef.current?.stop?.();
      } catch {}
    },
    [],
  );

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

  const missedCount = Object.keys(save?.missed || {}).length;

  return (
    <section className={styles.card} style={{ display: "grid", gap: "12px", padding: "14px" }}>
      {/* Rank & Input Mode Bar */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <span className={`${styles.badge} ${styles.badgeAccent}`}>
              Lv.{rankInfo.current.level} {rankInfo.current.title}
            </span>
            <span className={styles.badge}>¥{(save?.yen || 0).toLocaleString()}</span>
          </div>
          <div style={{ marginTop: "5px", width: "130px", height: "4px", borderRadius: "999px", background: "var(--k-surface-soft)", overflow: "hidden" }}>
            <div style={{ height: "100%", width: `${rankInfo.progress}%`, background: "var(--k-accent)", transition: "width 300ms ease" }} />
          </div>
        </div>

        <div style={{ display: "flex", gap: "6px" }}>
          <button
            type="button"
            className={inputMode === "type" ? styles.primaryBtn : styles.secondaryBtn}
            style={{ padding: "6px 10px", fontSize: "12px" }}
            onClick={() => setInputMode("type")}
          >
            <Keyboard size={14} /> Type
          </button>
          <button
            type="button"
            className={inputMode === "voice" ? styles.primaryBtn : styles.secondaryBtn}
            style={{ padding: "6px 10px", fontSize: "12px" }}
            onClick={() => setInputMode("voice")}
          >
            <Mic size={14} /> Voice
          </button>
        </div>
      </div>

      {/* Mode Switcher when not in Circuit Mode */}
      {!circuitMode && status !== "playing" && (
        <div className={styles.pillTrack}>
          <button
            type="button"
            className={`${styles.pillBtn} ${gameMode === "rush" ? styles.pillBtnActive : ""}`}
            onClick={() => setGameMode("rush")}
          >
            60s Rush
          </button>
          <button
            type="button"
            className={`${styles.pillBtn} ${gameMode === "endless" ? styles.pillBtnActive : ""}`}
            onClick={() => setGameMode("endless")}
          >
            Endless
          </button>
        </div>
      )}

      {/* DAVE-THE-DIVER PIXEL-ART SUSHI BAR STAGE */}
      <div
        style={{
          position: "relative",
          borderRadius: "20px",
          background: "linear-gradient(180deg, #1b1320 0%, #2a1d26 62%, #3d281f 100%)",
          border: "2px solid #4a3228",
          padding: "10px 12px 12px",
          color: "#f8fafc",
          overflow: "hidden",
          display: "grid",
          gap: "8px",
        }}
      >
        {/* Hanging Red Noren & Swaying Pixel Lanterns */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <motion.div
            animate={{ rotate: [-3, 3, -3] }}
            transition={{ repeat: Infinity, duration: 3.4, ease: "easeInOut" }}
            style={{ transformOrigin: "top center" }}
          >
            <PixelLantern color="#e11d48" size={22} />
          </motion.div>

          {/* HUD Counters */}
          <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
            <span style={{ color: "#fbbf24" }}>¥{score}</span>
            {combo >= 2 && (
              <span style={{ color: "#fb7185", display: "inline-flex", alignItems: "center", gap: "2px" }}>
                <Flame size={12} /> x{combo}
              </span>
            )}
            <span style={{ color: "#cbd5e1" }}>
              {gameMode === "circuit"
                ? `${servedCount}/${CIRCUIT_GOAL_PLATES}`
                : gameMode === "rush"
                  ? `${timeLeft}s`
                  : `${servedCount} served`}
            </span>
          </div>

          <motion.div
            animate={{ rotate: [3, -3, 3] }}
            transition={{ repeat: Infinity, duration: 3.8, ease: "easeInOut" }}
            style={{ transformOrigin: "top center" }}
          >
            <PixelLantern color="#f59e0b" size={22} />
          </motion.div>
        </div>

        {/* Characters Row: Chef (left) — Order Speech Bubble (center) — Customer (right) */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "auto 1fr auto",
            alignItems: "end",
            gap: "8px",
            minHeight: "76px",
          }}
        >
          <motion.div
            animate={
              chefMood === "happy"
                ? { y: [0, -8, 0] }
                : chefMood === "shock"
                  ? { x: [-3, 3, -3, 0] }
                  : { y: [0, -2, 0] }
            }
            transition={{ repeat: chefMood === "idle" ? Infinity : 0, duration: chefMood === "idle" ? 2.2 : 0.35 }}
          >
            <PixelChef mood={chefMood} size={54} />
          </motion.div>

          {/* Center Order Bubble */}
          <div style={{ display: "grid", justifyItems: "center", alignSelf: "center" }}>
            {status === "playing" && currentOrder ? (
              <motion.div
                key={currentOrder.id}
                initial={{ scale: 0.78, opacity: 0, y: 8 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                transition={{ type: "spring", stiffness: 450, damping: 28 }}
                style={{
                  background: "#fffbeb",
                  color: "#0f172a",
                  borderRadius: "16px",
                  padding: "8px 14px",
                  border: "2px solid #f59e0b",
                  boxShadow: "0 8px 22px rgba(0,0,0,0.35)",
                  textAlign: "center",
                  display: "grid",
                  gap: "3px",
                  minWidth: "120px",
                }}
              >
                <div style={{ fontSize: "26px", fontWeight: 800, letterSpacing: "0.04em", lineHeight: 1.15 }}>
                  {currentOrder.word}
                </div>
                <div style={{ height: "4px", borderRadius: "999px", background: "#fde68a", overflow: "hidden", marginTop: "3px" }}>
                  <div
                    style={{
                      height: "100%",
                      width: `${orderProgress}%`,
                      background: orderProgress > 35 ? "#10b981" : "#e11d48",
                      transition: "width 80ms linear",
                    }}
                  />
                </div>
              </motion.div>
            ) : status === "gameover" ? (
              <div style={{ textAlign: "center" }}>
                <div style={{ fontSize: "17px", fontWeight: 800, color: "#fbbf24" }}>
                  Shift Complete! ¥{score}
                </div>
                <div style={{ fontSize: "12px", color: "#cbd5e1" }}>
                  {servedCount} served · {spoiledCount} spoiled
                </div>
              </div>
            ) : (
              <div style={{ textAlign: "center" }}>
                <div style={{ fontSize: "15px", fontWeight: 800, color: "#fef3c7" }}>Bancho Sushi</div>
                <div style={{ fontSize: "11.5px", color: "#cbd5e1", marginTop: "2px" }}>
                  {inputMode === "voice" ? "Speak the Japanese word" : "Type Kanji or Hiragana"}
                </div>
              </div>
            )}
          </div>

          {/* Pixel Customer + Sparkle Reaction */}
          <div style={{ position: "relative" }}>
            {customerMood === "happy" && (
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.6 }}
                animate={{ opacity: 1, y: -14, scale: 1 }}
                exit={{ opacity: 0 }}
                style={{
                  position: "absolute",
                  top: "-8px",
                  right: "2px",
                  color: "#fbbf24",
                  fontSize: "11px",
                  fontWeight: 800,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "2px",
                  whiteSpace: "nowrap",
                }}
              >
                <Sparkles size={12} /> うまい!
              </motion.div>
            )}
            <motion.div
              animate={
                customerMood === "happy"
                  ? { y: [0, -7, 0] }
                  : customerMood === "sad"
                    ? { x: [-2, 2, -2, 0] }
                    : { y: [0, -2, 0] }
              }
              transition={{ repeat: customerMood === "waiting" ? Infinity : 0, duration: customerMood === "waiting" ? 2.6 : 0.35 }}
            >
              <PixelCustomer
                variant={currentOrder?.customerVariant || 0}
                mood={customerMood}
                size={54}
              />
            </motion.div>
          </div>
        </div>

        {/* Animated Wooden Conveyor Belt Track */}
        <div
          style={{
            position: "relative",
            height: "44px",
            borderRadius: "10px",
            background: "#261a14",
            borderTop: "3px solid #92400e",
            borderBottom: "3px solid #78350f",
            overflow: "hidden",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 14px",
          }}
        >
          {/* Moving belt slats */}
          <motion.div
            animate={status === "playing" ? { x: [0, 32] } : { x: 0 }}
            transition={{ repeat: Infinity, duration: 0.9, ease: "linear" }}
            style={{
              position: "absolute",
              inset: "0 -32px",
              backgroundImage:
                "repeating-linear-gradient(90deg, rgba(251,191,36,0.12) 0px, rgba(251,191,36,0.12) 10px, transparent 10px, transparent 32px)",
              pointerEvents: "none",
            }}
          />

          {/* Idle preview sushi on belt */}
          {status === "playing" && currentOrder && (
            <div style={{ position: "relative", zIndex: 2, marginLeft: "18%" }}>
              <PixelSushi type={currentOrder.sushiType} size={38} />
            </div>
          )}

          {/* Flying Served / Spoiled Sushi Plates */}
          <AnimatePresence>
            {flyingPlates.map((plate) => (
              <motion.div
                key={plate.id}
                initial={{ left: "26%", top: "50%", y: "-50%", scale: 1, opacity: 1 }}
                animate={
                  plate.outcome === "served"
                    ? { left: "86%", top: "50%", y: "-50%", scale: 0.95, opacity: 0.1 }
                    : { left: "54%", top: "140%", y: "-50%", rotate: 32, scale: 0.8, opacity: 0 }
                }
                transition={{ duration: 0.65, ease: "easeInOut" }}
                style={{ position: "absolute", zIndex: 4, pointerEvents: "none" }}
              >
                <PixelSushi type={plate.sushiType} spoiled={plate.outcome === "spoiled"} size={40} />
              </motion.div>
            ))}
          </AnimatePresence>

          {/* Pixel Trash Bin on right-bottom edge */}
          <div style={{ position: "relative", zIndex: 2, marginLeft: "auto" }}>
            <PixelBin open={binOpen} size={28} />
          </div>
        </div>
      </div>

      {/* LEARNING FEEDBACK CARD (Right = Quick English reminder · Wrong = Hiragana + English!) */}
      <AnimatePresence mode="wait">
        {feedback ? (
          <motion.div
            key={`${feedback.word}-${feedback.kind}-${servedCount}-${spoiledCount}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            style={{
              padding: "10px 13px",
              borderRadius: "14px",
              background: feedback.kind === "hit" ? "var(--k-emerald-soft)" : "var(--k-accent-soft)",
              border: `1px solid ${feedback.kind === "hit" ? "rgba(5,150,105,0.28)" : "rgba(225,29,72,0.28)"}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "10px",
            }}
          >
            <div style={{ minWidth: 0 }}>
              {feedback.kind === "hit" ? (
                <div style={{ fontSize: "13.5px", fontWeight: 800, color: "var(--k-emerald)" }}>
                  ✓ {feedback.word} — {feedback.meaning}
                </div>
              ) : (
                <div style={{ display: "grid", gap: "2px" }}>
                  <div style={{ fontSize: "14px", fontWeight: 800, color: "var(--k-accent)" }}>
                    {feedback.word}（{feedback.reading}）
                  </div>
                  <div style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--k-text-soft)" }}>
                    {feedback.meaning}
                  </div>
                </div>
              )}
            </div>
            <button
              type="button"
              className={styles.iconBtn}
              style={{ width: "32px", height: "32px" }}
              onClick={() => speakJapanese(feedback.reading || feedback.word)}
              aria-label="Listen"
            >
              <Volume2 size={15} />
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* INPUT CONTROLS (Type or Voice) */}
      {status === "playing" ? (
        inputMode === "voice" ? (
          <div style={{ display: "grid", gap: "8px" }}>
            <button
              type="button"
              className={styles.primaryBtn}
              style={{ width: "100%", padding: "14px" }}
              onClick={startVoiceListen}
            >
              <Mic size={18} />
              {voiceListening ? "Listening… speak now" : "Tap & Speak Word"}
            </button>
            {voiceHeard ? (
              <div className={styles.cardSub} style={{ textAlign: "center" }}>
                Heard: 「{voiceHeard}」
              </div>
            ) : null}
          </div>
        ) : (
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
              placeholder="Type Kanji or Hiragana…"
              value={inputValue}
              onChange={handleInputChange}
            />
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={finishGame}
              style={{ whiteSpace: "nowrap" }}
            >
              Stop
            </button>
          </form>
        )
      ) : (
        <div style={{ display: "grid", gap: "8px" }}>
          <button
            type="button"
            className={styles.primaryBtn}
            style={{ width: "100%", padding: "13px" }}
            onClick={startGame}
          >
            {status === "gameover" ? <RotateCcw size={16} /> : <Play size={16} />}
            {status === "gameover"
              ? "Play Again"
              : circuitMode
                ? `Start ${CIRCUIT_GOAL_PLATES}-Plate Recall`
                : "Open Sushi Bar"}
          </button>

          {circuitMode && (
            <button
              type="button"
              className={status === "gameover" ? styles.primaryBtn : styles.secondaryBtn}
              style={{ width: "100%", padding: "11px" }}
              onClick={() => onCompleteStage?.()}
            >
              Continue to Reading <ArrowRight size={15} />
            </button>
          )}

          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11.5px", color: "var(--k-text-muted)", padding: "0 2px" }}>
            <span>
              <Trophy size={11} style={{ display: "inline", marginRight: "3px" }} />
              Best ¥{(save?.bestScore || 0).toLocaleString()}
            </span>
            <span>
              {missedCount > 0 ? `${missedCount} missed words prioritized` : `Tier ${unlockedTier} deck (${wordPool.length} words)`}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
