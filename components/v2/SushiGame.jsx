"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Check,
  Coins,
  Crown,
  Flame,
  Headphones,
  Keyboard,
  Lightbulb,
  Mic,
  Play,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Timer,
  Trophy,
  Volume2,
  VolumeX,
  X,
  Zap,
  Coffee,
} from "lucide-react";
import { readLocalJson, writeLocalJson } from "@/lib/kotonohaSrs";
import {
  playBoostSfx,
  playFeverFanfare,
  playLevelUpSfx,
  playPurchaseSfx,
  playServeChime,
  playSpoilSfx,
  playVipBell,
  setSfxMuted,
  unlockAudio,
} from "@/lib/sushiAudio";
import { speakJapanese } from "./TappableText";
import {
  PixelBanchoChef,
  PixelBin,
  PixelCustomer,
  PixelIzakayaBackdrop,
  PixelLantern,
  PixelSushi,
} from "./PixelSprites";
import styles from "./Kotonoha.module.css";

// 54 curated progressive Japanese words (N4 -> N3 -> N2 -> N1) + user's mined words
const SUSHI_TIERS = [
  // Tier 1 (Lv.1+ · N4 Core)
  { tier: 1, word: "約束", reading: "やくそく", meaning: "promise, appointment" },
  { tier: 1, word: "季節", reading: "きせつ", meaning: "season" },
  { tier: 1, word: "景色", reading: "けしき", meaning: "scenery, view" },
  { tier: 1, word: "準備", reading: "じゅんび", meaning: "preparation" },
  { tier: 1, word: "相談", reading: "そうだん", meaning: "consultation" },
  { tier: 1, word: "連絡", reading: "れんらく", meaning: "contact, message" },
  { tier: 1, word: "安心", reading: "あんしん", meaning: "relief, peace of mind" },
  { tier: 1, word: "予定", reading: "よてい", meaning: "plan, schedule" },
  { tier: 1, word: "気持ち", reading: "きもち", meaning: "feeling, mood" },
  { tier: 1, word: "笑顔", reading: "えがお", meaning: "smiling face" },
  { tier: 1, word: "経験", reading: "けいけん", meaning: "experience" },
  { tier: 1, word: "習慣", reading: "しゅうかん", meaning: "habit, custom" },
  { tier: 1, word: "興味", reading: "きょうみ", meaning: "interest" },
  { tier: 1, word: "最近", reading: "さいきん", meaning: "recently" },
  // Tier 2 (Lv.2+ · N3 Natural)
  { tier: 2, word: "雰囲気", reading: "ふんいき", meaning: "atmosphere, vibe" },
  { tier: 2, word: "感動", reading: "かんどう", meaning: "deeply moved" },
  { tier: 2, word: "発見", reading: "はっけん", meaning: "discovery" },
  { tier: 2, word: "応援", reading: "おうえん", meaning: "cheering on, support" },
  { tier: 2, word: "努力", reading: "どりょく", meaning: "effort, hard work" },
  { tier: 2, word: "記憶", reading: "きおく", meaning: "memory" },
  { tier: 2, word: "近道", reading: "ちかみち", meaning: "shortcut" },
  { tier: 2, word: "不思議", reading: "ふしぎ", meaning: "mysterious, strange" },
  { tier: 2, word: "冗談", reading: "じょうだん", meaning: "joke" },
  { tier: 2, word: "挨拶", reading: "あいさつ", meaning: "greeting" },
  { tier: 2, word: "偶然", reading: "ぐうぜん", meaning: "coincidence" },
  { tier: 2, word: "緊張", reading: "きんちょう", meaning: "nervousness" },
  { tier: 2, word: "影響", reading: "えいきょう", meaning: "influence, impact" },
  { tier: 2, word: "満足", reading: "まんぞく", meaning: "satisfaction" },
  // Tier 3 (Lv.4+ · N2 Expressive)
  { tier: 3, word: "贅沢", reading: "ぜいたく", meaning: "luxury, indulgence" },
  { tier: 3, word: "冒険", reading: "ぼうけん", meaning: "adventure" },
  { tier: 3, word: "当然", reading: "とうぜん", meaning: "natural, of course" },
  { tier: 3, word: "確認", reading: "かくにん", meaning: "confirmation, check" },
  { tier: 3, word: "始発", reading: "しはつ", meaning: "first train" },
  { tier: 3, word: "馴染む", reading: "なじむ", meaning: "to grow familiar with" },
  { tier: 3, word: "何気ない", reading: "なにげない", meaning: "casual, everyday" },
  { tier: 3, word: "言い回し", reading: "いいまわし", meaning: "phrasing, expression" },
  { tier: 3, word: "落ち着く", reading: "おちつく", meaning: "to calm down" },
  { tier: 3, word: "喫茶店", reading: "きっさてん", meaning: "retro coffee shop" },
  { tier: 3, word: "手応え", reading: "てごたえ", meaning: "solid response, feel" },
  { tier: 3, word: "余裕", reading: "よゆう", meaning: "leeway, composure" },
  // Tier 4 (Lv.6+ · N1 Mastery)
  { tier: 4, word: "醍醐味", reading: "だいごみ", meaning: "the true charm / thrill" },
  { tier: 4, word: "潔い", reading: "いさぎよい", meaning: "graceful, gallant" },
  { tier: 4, word: "繊細", reading: "せんさい", meaning: "delicate, subtle" },
  { tier: 4, word: "斬新", reading: "ざんしん", meaning: "novel, innovative" },
  { tier: 4, word: "圧倒的", reading: "あっとうてき", meaning: "overwhelming" },
  { tier: 4, word: "風情", reading: "ふぜい", meaning: "elegance, taste" },
  { tier: 4, word: "粋", reading: "いき", meaning: "chic, stylish" },
  { tier: 4, word: "余韻", reading: "よいん", meaning: "lingering resonance" },
  { tier: 4, word: "執着", reading: "しゅうちゃく", meaning: "attachment, obsession" },
  { tier: 4, word: "見極める", reading: "みきわめる", meaning: "to discern, ascertain" },
];

const RANKS = [
  { level: 1, minXp: 0, title: "Dishwasher", jp: "見習い" },
  { level: 2, minXp: 220, title: "Prep Cook", jp: "追い回し" },
  { level: 3, minXp: 550, title: "Rice Master", jp: "飯炊き" },
  { level: 4, minXp: 1000, title: "Itamae", jp: "板前" },
  { level: 5, minXp: 1650, title: "Head Chef", jp: "大将" },
  { level: 6, minXp: 2500, title: "Bancho", jp: "番長" },
  { level: 7, minXp: 3600, title: "Tokyo Legend", jp: "名店" },
  { level: 8, minXp: 5000, title: "Sushi God", jp: "寿司神" },
];

const UPGRADES = [
  {
    key: "knife",
    name: "Yanagiba Knife",
    stat: "+20% ¥ / plate",
    baseCost: 800,
    maxLevel: 5,
    color: "#f43f5e",
  },
  {
    key: "kettle",
    name: "Matcha Kettle",
    stat: "+1.8s patience",
    baseCost: 900,
    maxLevel: 5,
    color: "#10b981",
  },
  {
    key: "cat",
    name: "Maneki-neko",
    stat: "+VIP & Fever",
    baseCost: 1100,
    maxLevel: 5,
    color: "#f59e0b",
  },
  {
    key: "belt",
    name: "Golden Belt",
    stat: "+20% XP gain",
    baseCost: 1000,
    maxLevel: 5,
    color: "#6366f1",
  },
];

const BASE_ORDER_TIME_MS = 12500;
const CIRCUIT_GOAL_PLATES = 10;

const DEFAULT_SAVE = {
  xp: 0,
  yen: 0,
  bestScore: 0,
  missed: {},
  mastered: {},
  upgrades: { knife: 0, kettle: 0, cat: 0, belt: 0 },
};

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

function getUpgradeCost(upg, level) {
  return Math.round(upg.baseCost * Math.pow(1.65, level));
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
  const [save, setSave] = useState(() => ({
    ...DEFAULT_SAVE,
    ...readLocalJson(storageKey, DEFAULT_SAVE),
  }));

  const [gameMode, setGameMode] = useState(circuitMode ? "circuit" : "rush"); // "circuit" | "rush" | "endless"
  const [inputMode, setInputMode] = useState("type"); // "type" | "voice"
  const [status, setStatus] = useState("idle"); // "idle" | "playing" | "gameover"
  const [shopOpen, setShopOpen] = useState(false);
  const [muted, setMuted] = useState(false);

  // Live Run State
  const [timeLeft, setTimeLeft] = useState(75);
  const [score, setScore] = useState(0);
  const [runXp, setRunXp] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [servedCount, setServedCount] = useState(0);
  const [spoiledCount, setSpoiledCount] = useState(0);
  const [leveledUpTo, setLeveledUpTo] = useState(null);
  const [runMissedList, setRunMissedList] = useState([]);

  // Active Order & Mechanics
  const [currentOrder, setCurrentOrder] = useState(null);
  const [orderProgress, setOrderProgress] = useState(100);
  const [inputValue, setInputValue] = useState("");
  const [hintRevealed, setHintRevealed] = useState(false);

  // Fever & Boosts
  const [feverGauge, setFeverGauge] = useState(0); // 0..100
  const [feverActive, setFeverActive] = useState(false);
  const [wasabiCharges, setWasabiCharges] = useState(0); // remaining 2x plates
  const [boostStock, setBoostStock] = useState({ tea: 2, wasabi: 1, hint: 3 });

  // Visual Juice
  const [chefMood, setChefMood] = useState("idle");
  const [customerMood, setCustomerMood] = useState("waiting");
  const [binOpen, setBinOpen] = useState(false);
  const [stageShake, setStageShake] = useState(0);
  const [flyingPlates, setFlyingPlates] = useState([]);
  const [popups, setPopups] = useState([]);
  const [feedback, setFeedback] = useState(null);
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceHeard, setVoiceHeard] = useState("");

  const inputRef = useRef(null);
  const recognitionRef = useRef(null);
  const sessionStartRef = useRef(0);
  const orderStartedAtRef = useRef(0);
  const feverTimerRef = useRef(null);
  const saveRef = useRef(save);
  const upgradesRef = useRef(save?.upgrades || DEFAULT_SAVE.upgrades);

  useEffect(() => {
    saveRef.current = save;
    upgradesRef.current = save?.upgrades || DEFAULT_SAVE.upgrades;
  }, [save]);

  useEffect(() => {
    setSave({
      ...DEFAULT_SAVE,
      ...readLocalJson(storageKey, DEFAULT_SAVE),
    });
  }, [storageKey]);

  const rankInfo = useMemo(() => getRankForXp(save?.xp || 0), [save?.xp]);
  const unlockedTier =
    rankInfo.current.level >= 6
      ? 4
      : rankInfo.current.level >= 4
        ? 3
        : rankInfo.current.level >= 2
          ? 2
          : 1;

  const wordPool = useMemo(() => {
    const merged = new Map();
    for (const item of SUSHI_TIERS) {
      if (item.tier <= unlockedTier) merged.set(item.word, item);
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

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      setSfxMuted(next);
      return next;
    });
  }, []);

  const spawnPopup = useCallback((text, color = "#fbbf24") => {
    const id = `pop_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    setPopups((prev) => [...prev.slice(-3), { id, text, color }]);
    window.setTimeout(() => {
      setPopups((prev) => prev.filter((p) => p.id !== id));
    }, 950);
  }, []);

  const pickNextOrder = useCallback(
    (avoidWord = "") => {
      const missedMap = saveRef.current?.missed || {};
      const weighted = [];
      for (const item of wordPool) {
        if (item.word === avoidWord && wordPool.length > 1) continue;
        const missCount = Number(missedMap[item.word] || 0);
        const weight = 1 + Math.min(6, missCount * 3);
        for (let i = 0; i < weight; i += 1) weighted.push(item);
      }
      const chosen = weighted[Math.floor(Math.random() * weighted.length)] || SUSHI_TIERS[0];

      // Varied order mechanics: 55% Kanji typing/voice, 25% Rush 4-Plate Choice, 20% Audio Listening!
      const roll = Math.random();
      const orderType = roll < 0.25 ? "choice" : roll < 0.45 ? "audio" : "read";

      // VIP Critic chance scales with Maneki-neko upgrade
      const catLv = Number(upgradesRef.current?.cat || 0);
      const isVip = Math.random() < 0.14 + catLv * 0.04;

      let choices = [];
      if (orderType === "choice") {
        const distractors = wordPool
          .filter((w) => w.word !== chosen.word && w.meaning !== chosen.meaning)
          .sort(() => Math.random() - 0.5)
          .slice(0, 3);
        choices = [chosen, ...distractors]
          .sort(() => Math.random() - 0.5)
          .map((c) => ({ word: c.word, meaning: c.meaning }));
      }

      if (isVip) playVipBell();
      if (orderType === "audio" && !muted) {
        window.setTimeout(() => speakJapanese(chosen.word, 0.98), 180);
      }

      return {
        ...chosen,
        id: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        orderType,
        isVip,
        choices,
        sushiType: Math.floor(Math.random() * 7),
        customerVariant: Math.floor(Math.random() * 5),
      };
    },
    [muted, wordPool],
  );

  const getOrderDurationMs = useCallback(
    (order) => {
      const kettleLv = Number(upgradesRef.current?.kettle || 0);
      let ms = BASE_ORDER_TIME_MS + kettleLv * 1800;
      if (order?.isVip) ms *= 0.88;
      if (feverActive) ms *= 1.35;
      return ms;
    },
    [feverActive],
  );

  const finishGame = useCallback(() => {
    setStatus("gameover");
    window.clearTimeout(feverTimerRef.current);
    setFeverActive(false);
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
      { id, sushiType: order.sushiType, isVip: order.isVip, outcome },
    ]);
    window.setTimeout(() => {
      setFlyingPlates((prev) => prev.filter((p) => p.id !== id));
    }, 800);
  }, []);

  const handleSpoil = useCallback(
    (order) => {
      if (!order) return;
      playSpoilSfx();
      if (!muted) speakJapanese(order.word, 0.94);

      spawnPlate(order, "spoiled");
      spawnPopup("SPOILED!", "#fb7185");
      setChefMood("shock");
      setCustomerMood("sad");
      setBinOpen(true);
      setStageShake((s) => s + 1);
      setSpoiledCount((c) => c + 1);
      setCombo(0);
      setHintRevealed(false);
      setRunMissedList((prev) =>
        prev.some((m) => m.word === order.word) ? prev : [...prev, order],
      );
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
      }, 850);

      const next = pickNextOrder(order.word);
      setCurrentOrder(next);
      orderStartedAtRef.current = performance.now();
      setOrderProgress(100);
      setInputValue("");
      setVoiceHeard("");
    },
    [muted, persistSave, pickNextOrder, spawnPlate, spawnPopup],
  );

  const handleServe = useCallback(
    (order) => {
      if (!order) return;
      const nextCombo = combo + 1;
      playServeChime(nextCombo);
      if (!muted) speakJapanese(order.word, 1.0);

      spawnPlate(order, "served");
      setChefMood("happy");
      setCustomerMood("happy");

      const knifeLv = Number(upgradesRef.current?.knife || 0);
      const beltLv = Number(upgradesRef.current?.belt || 0);
      const catLv = Number(upgradesRef.current?.cat || 0);

      const baseYen = 150 + Math.min(350, combo * 45);
      const vipMult = order.isVip ? 3 : 1;
      const feverMult = feverActive ? 2 : 1;
      const wasabiMult = wasabiCharges > 0 ? 2 : 1;
      const knifeMult = 1 + knifeLv * 0.2;
      const beltMult = 1 + beltLv * 0.2;

      const earnedYen = Math.round(baseYen * vipMult * feverMult * wasabiMult * knifeMult);
      const earnedXp = Math.round((28 + Math.min(40, combo * 5)) * vipMult * feverMult * beltMult);

      if (wasabiCharges > 0) setWasabiCharges((c) => Math.max(0, c - 1));

      spawnPopup(
        `${order.isVip ? "VIP " : ""}+¥${earnedYen}`,
        order.isVip || feverActive ? "#fde047" : "#34d399",
      );

      // Charge Fever Gauge
      if (!feverActive) {
        const gain = 20 + catLv * 3 + (order.isVip ? 15 : 0);
        setFeverGauge((prev) => {
          const nextG = prev + gain;
          if (nextG >= 100) {
            playFeverFanfare();
            setFeverActive(true);
            spawnPopup("FEVER TIME 2×!", "#f59e0b");
            window.clearTimeout(feverTimerRef.current);
            feverTimerRef.current = window.setTimeout(() => {
              setFeverActive(false);
              setFeverGauge(0);
            }, 10000);
            return 100;
          }
          return nextG;
        });
      }

      const nextServed = servedCount + 1;
      const nextScore = score + earnedYen;
      setServedCount(nextServed);
      setCombo(nextCombo);
      setBestCombo((b) => Math.max(b, nextCombo));
      setScore(nextScore);
      setRunXp((x) => x + earnedXp);
      setHintRevealed(false);

      setFeedback({
        kind: "hit",
        word: order.word,
        reading: order.reading,
        meaning: order.meaning,
        yen: earnedYen,
      });

      // Check for Level Up!
      const prevLevel = getRankForXp(saveRef.current?.xp || 0).current.level;
      const newLevelObj = getRankForXp((saveRef.current?.xp || 0) + earnedXp).current;
      if (newLevelObj.level > prevLevel) {
        playLevelUpSfx();
        setLeveledUpTo(newLevelObj);
        spawnPopup(`LV.${newLevelObj.level} UP!`, "#fde047");
      }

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
      }, 650);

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
      if (inputMode === "type" && next.orderType !== "choice") {
        window.setTimeout(() => inputRef.current?.focus?.(), 40);
      }
    },
    [
      combo,
      feverActive,
      finishGame,
      gameMode,
      inputMode,
      muted,
      persistSave,
      pickNextOrder,
      score,
      servedCount,
      spawnPlate,
      spawnPopup,
      wasabiCharges,
    ],
  );

  // Active Boost Handlers
  function useTeaBoost() {
    if (boostStock.tea <= 0 || !currentOrder) return;
    playBoostSfx();
    setBoostStock((b) => ({ ...b, tea: b.tea - 1 }));
    orderStartedAtRef.current = performance.now();
    setOrderProgress(100);
    spawnPopup("🍵 PATIENCE FULL!", "#34d399");
  }

  function useWasabiBoost() {
    if (boostStock.wasabi <= 0) return;
    playBoostSfx();
    setBoostStock((b) => ({ ...b, wasabi: b.wasabi - 1 }));
    setWasabiCharges((c) => c + 3);
    spawnPopup("⚡ 2× NEXT 3!", "#f59e0b");
  }

  function useHintBoost() {
    if (boostStock.hint <= 0 || hintRevealed || !currentOrder) return;
    playBoostSfx();
    setBoostStock((b) => ({ ...b, hint: b.hint - 1 }));
    setHintRevealed(true);
  }

  function buyUpgrade(upg) {
    const curLv = Number(save?.upgrades?.[upg.key] || 0);
    if (curLv >= upg.maxLevel) return;
    const cost = getUpgradeCost(upg, curLv);
    if ((save?.yen || 0) < cost) {
      onNotify?.("Not enough ¥ yet!");
      return;
    }
    unlockAudio();
    playPurchaseSfx();
    persistSave((prev) => ({
      ...prev,
      yen: Math.max(0, (prev.yen || 0) - cost),
      upgrades: {
        ...(prev.upgrades || DEFAULT_SAVE.upgrades),
        [upg.key]: curLv + 1,
      },
    }));
    onNotify?.(`${upg.name} → Lv.${curLv + 1}`);
  }

  const startVoiceListen = useCallback(() => {
    if (!currentOrder || status !== "playing" || typeof window === "undefined") return;
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      onNotify?.("Voice input unsupported on this browser");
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
      setVoiceHeard(heardList[0] || "");
      const targetWord = normalizeJp(currentOrder.word);
      const targetReading = normalizeJp(currentOrder.reading);
      const matched = heardList.some(
        (h) => h === targetWord || h === targetReading || h.includes(targetWord) || h.includes(targetReading),
      );
      if (matched) handleServe(currentOrder);
      else handleSpoil(currentOrder);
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
    unlockAudio();
    playVipBell();
    setScore(0);
    setRunXp(0);
    setCombo(0);
    setBestCombo(0);
    setServedCount(0);
    setSpoiledCount(0);
    setTimeLeft(75);
    setFeverGauge(0);
    setFeverActive(false);
    setWasabiCharges(0);
    setBoostStock({ tea: 2, wasabi: 1, hint: 3 });
    setLeveledUpTo(null);
    setRunMissedList([]);
    setFeedback(null);
    setInputValue("");
    setVoiceHeard("");
    setHintRevealed(false);
    setChefMood("idle");
    setCustomerMood("waiting");
    const first = pickNextOrder();
    setCurrentOrder(first);
    orderStartedAtRef.current = performance.now();
    sessionStartRef.current = Date.now();
    setOrderProgress(100);
    setStatus("playing");
    if (inputMode === "type" && first.orderType !== "choice") {
      window.setTimeout(() => inputRef.current?.focus?.(), 120);
    }
  }

  function exitFullscreen() {
    window.clearTimeout(feverTimerRef.current);
    setFeverActive(false);
    try {
      recognitionRef.current?.stop?.();
    } catch {}
    setStatus("idle");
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

  // Order patience fuse
  useEffect(() => {
    if (status !== "playing" || !currentOrder) return undefined;
    const duration = getOrderDurationMs(currentOrder);
    const id = window.setInterval(() => {
      const elapsed = performance.now() - orderStartedAtRef.current;
      const pct = Math.max(0, 100 - (elapsed / duration) * 100);
      setOrderProgress(pct);
      if (elapsed >= duration) {
        handleSpoil(currentOrder);
      }
    }, 75);
    return () => window.clearInterval(id);
  }, [currentOrder, getOrderDurationMs, handleSpoil, status]);

  useEffect(
    () => () => {
      window.clearTimeout(feverTimerRef.current);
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

  const accuracy =
    servedCount + spoiledCount > 0
      ? Math.round((servedCount / (servedCount + spoiledCount)) * 100)
      : 100;

  return (
    <>
      {/* COMPACT LAUNCH CARD (Inside Circuit or Sushi Tab) */}
      <section className={styles.card} style={{ display: "grid", gap: "12px", padding: "14px" }}>
        {/* Top Icon-Driven RPG Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <span className={`${styles.badge} ${styles.badgeAccent}`}>
              <Crown size={12} /> Lv.{rankInfo.current.level} · {rankInfo.current.jp}
            </span>
            <span className={styles.badge} style={{ color: "#d97706" }}>
              <Coins size={12} /> ¥{(save?.yen || 0).toLocaleString()}
            </span>
          </div>

          <div style={{ display: "flex", gap: "6px" }}>
            <button
              type="button"
              className={styles.iconBtn}
              style={{ width: "34px", height: "34px" }}
              onClick={() => setShopOpen(true)}
              aria-label="Shop upgrades"
              title="Bancho Shop"
            >
              <ShoppingBag size={16} />
            </button>
            <button
              type="button"
              className={inputMode === "type" ? styles.primaryBtn : styles.iconBtn}
              style={{ width: "34px", height: "34px", padding: 0 }}
              onClick={() => setInputMode("type")}
              aria-label="Keyboard mode"
            >
              <Keyboard size={16} />
            </button>
            <button
              type="button"
              className={inputMode === "voice" ? styles.primaryBtn : styles.iconBtn}
              style={{ width: "34px", height: "34px", padding: 0 }}
              onClick={() => setInputMode("voice")}
              aria-label="Voice mode"
            >
              <Mic size={16} />
            </button>
          </div>
        </div>

        {/* XP Bar */}
        <div style={{ height: "5px", borderRadius: "999px", background: "var(--k-surface-soft)", overflow: "hidden" }}>
          <div style={{ height: "100%", width: `${rankInfo.progress}%`, background: "linear-gradient(90deg, #e11d48, #f59e0b)", transition: "width 300ms ease" }} />
        </div>

        {/* Mini Izakaya Preview Banner */}
        <div
          style={{
            position: "relative",
            borderRadius: "18px",
            height: "136px",
            overflow: "hidden",
            border: "2px solid #4a3228",
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "space-between",
            padding: "10px 14px",
          }}
        >
          <PixelIzakayaBackdrop />
          <div style={{ position: "relative", zIndex: 2 }}>
            <PixelBanchoChef mood="happy" size={64} />
          </div>
          <div style={{ position: "relative", zIndex: 2, textAlign: "center", alignSelf: "center", color: "#fef3c7" }}>
            <div style={{ fontSize: "19px", fontWeight: 900, letterSpacing: "0.04em", textShadow: "0 2px 8px rgba(0,0,0,0.7)" }}>
              番長寿司
            </div>
            <div style={{ fontSize: "11px", fontWeight: 700, color: "#fde68a", marginTop: "2px" }}>
              Tier {unlockedTier} · {wordPool.length} words
            </div>
          </div>
          <div style={{ position: "relative", zIndex: 2 }}>
            <PixelCustomer variant={1} mood="happy" size={64} />
          </div>
        </div>

        {/* Mode Switcher (Standalone) */}
        {!circuitMode && (
          <div className={styles.pillTrack}>
            <button
              type="button"
              className={`${styles.pillBtn} ${gameMode === "rush" ? styles.pillBtnActive : ""}`}
              onClick={() => setGameMode("rush")}
            >
              <Timer size={14} /> 75s Rush
            </button>
            <button
              type="button"
              className={`${styles.pillBtn} ${gameMode === "endless" ? styles.pillBtnActive : ""}`}
              onClick={() => setGameMode("endless")}
            >
              <Flame size={14} /> Endless
            </button>
          </div>
        )}

        <button
          type="button"
          className={styles.primaryBtn}
          style={{ width: "100%", padding: "14px", fontSize: "15px" }}
          onClick={startGame}
        >
          <Play size={17} /> {circuitMode ? `Open Shift (${CIRCUIT_GOAL_PLATES})` : "Play Fullscreen"}
        </button>
      </section>

      {/* FULLSCREEN ARCADE GAME OVERLAY */}
      <AnimatePresence>
        {status !== "idle" && (
          <motion.div
            key="bancho-fullscreen"
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={{ duration: 0.2 }}
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 150,
              background: feverActive
                ? "linear-gradient(180deg, #27101f 0%, #150b14 100%)"
                : "linear-gradient(180deg, #130e17 0%, #0b0a10 100%)",
              color: "#f8fafc",
              display: "flex",
              flexDirection: "column",
              padding: "max(14px, env(safe-area-inset-top)) 14px max(16px, env(safe-area-inset-bottom))",
              gap: "10px",
              overflowY: "auto",
            }}
          >
            {/* FULLSCREEN TOP HUD */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
              <button
                type="button"
                onClick={exitFullscreen}
                aria-label="Exit game"
                style={{
                  width: "36px",
                  height: "36px",
                  borderRadius: "999px",
                  border: "1px solid rgba(255,255,255,0.16)",
                  background: "rgba(255,255,255,0.08)",
                  color: "#f8fafc",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
              >
                <X size={18} />
              </button>

              <div style={{ display: "flex", alignItems: "center", gap: "10px", fontWeight: 800, fontSize: "13px", fontVariantNumeric: "tabular-nums" }}>
                <span style={{ color: "#fbbf24", display: "inline-flex", alignItems: "center", gap: "4px" }}>
                  <Coins size={14} /> ¥{score.toLocaleString()}
                </span>
                {combo >= 2 && (
                  <span style={{ color: "#fb7185", display: "inline-flex", alignItems: "center", gap: "2px" }}>
                    <Flame size={14} /> ×{combo}
                  </span>
                )}
                <span style={{ color: "#e2e8f0", display: "inline-flex", alignItems: "center", gap: "4px" }}>
                  <Timer size={14} />
                  {gameMode === "circuit"
                    ? `${servedCount}/${CIRCUIT_GOAL_PLATES}`
                    : gameMode === "rush"
                      ? `${timeLeft}s`
                      : servedCount}
                </span>
              </div>

              <button
                type="button"
                onClick={toggleMute}
                aria-label="Toggle audio"
                style={{
                  width: "36px",
                  height: "36px",
                  borderRadius: "999px",
                  border: "1px solid rgba(255,255,255,0.16)",
                  background: "rgba(255,255,255,0.08)",
                  color: "#f8fafc",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
              >
                {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
              </button>
            </div>

            {/* FEVER METER BAR */}
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Flame size={14} color={feverActive ? "#fde047" : "#f59e0b"} />
              <div style={{ flex: 1, height: "6px", borderRadius: "999px", background: "rgba(255,255,255,0.12)", overflow: "hidden" }}>
                <div
                  style={{
                    height: "100%",
                    width: `${feverActive ? 100 : feverGauge}%`,
                    background: feverActive
                      ? "linear-gradient(90deg, #fde047, #f59e0b, #fb7185)"
                      : "linear-gradient(90deg, #f59e0b, #fb7185)",
                    transition: "width 240ms ease",
                  }}
                />
              </div>
              {wasabiCharges > 0 && (
                <span style={{ fontSize: "11px", fontWeight: 800, color: "#fde047" }}>
                  ⚡2× ({wasabiCharges})
                </span>
              )}
              {feverActive && (
                <span style={{ fontSize: "11px", fontWeight: 900, color: "#fde047" }}>
                  FEVER!
                </span>
              )}
            </div>

            {status === "playing" ? (
              <>
                {/* RICH 32x32 IZAKAYA STAGE */}
                <motion.div
                  key={stageShake}
                  animate={stageShake > 0 ? { x: [-5, 5, -3, 3, 0] } : { x: 0 }}
                  transition={{ duration: 0.25 }}
                  style={{
                    position: "relative",
                    borderRadius: "22px",
                    border: feverActive ? "2px solid #f59e0b" : "2px solid #4a3228",
                    boxShadow: feverActive ? "0 0 28px rgba(245,158,11,0.35)" : "0 12px 30px rgba(0,0,0,0.45)",
                    overflow: "hidden",
                    padding: "10px 12px 12px",
                    display: "grid",
                    gap: "10px",
                    minHeight: "230px",
                  }}
                >
                  <PixelIzakayaBackdrop fever={feverActive} />

                  {/* Swaying Lanterns */}
                  <div style={{ position: "relative", zIndex: 2, display: "flex", justifyContent: "space-between" }}>
                    <motion.div
                      animate={{ rotate: [-4, 4, -4] }}
                      transition={{ repeat: Infinity, duration: 3.1, ease: "easeInOut" }}
                      style={{ transformOrigin: "top center" }}
                    >
                      <PixelLantern color={feverActive ? "#f59e0b" : "#e11d48"} size={24} />
                    </motion.div>
                    <motion.div
                      animate={{ rotate: [4, -4, 4] }}
                      transition={{ repeat: Infinity, duration: 3.5, ease: "easeInOut" }}
                      style={{ transformOrigin: "top center" }}
                    >
                      <PixelLantern color="#f59e0b" size={24} />
                    </motion.div>
                  </div>

                  {/* Floating Score Popups */}
                  <div style={{ position: "absolute", top: "24px", right: "24px", zIndex: 6, pointerEvents: "none" }}>
                    <AnimatePresence>
                      {popups.map((p) => (
                        <motion.div
                          key={p.id}
                          initial={{ opacity: 0, y: 12, scale: 0.7 }}
                          animate={{ opacity: 1, y: -22, scale: 1.08 }}
                          exit={{ opacity: 0, y: -38 }}
                          transition={{ duration: 0.7 }}
                          style={{
                            fontWeight: 900,
                            fontSize: "15px",
                            color: p.color,
                            textShadow: "0 2px 6px rgba(0,0,0,0.85)",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {p.text}
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  </div>

                  {/* Characters + Center Order Bubble */}
                  <div
                    style={{
                      position: "relative",
                      zIndex: 3,
                      display: "grid",
                      gridTemplateColumns: "auto 1fr auto",
                      alignItems: "end",
                      gap: "8px",
                    }}
                  >
                    {/* Bancho Chef */}
                    <motion.div
                      animate={
                        chefMood === "happy"
                          ? { y: [0, -10, 0] }
                          : chefMood === "shock"
                            ? { x: [-4, 4, -4, 0] }
                            : { y: [0, -2, 0] }
                      }
                      transition={{ repeat: chefMood === "idle" ? Infinity : 0, duration: chefMood === "idle" ? 2.1 : 0.35 }}
                    >
                      <PixelBanchoChef mood={chefMood} fever={feverActive} size={74} />
                    </motion.div>

                    {/* Order Bubble */}
                    <div style={{ display: "grid", justifyItems: "center", alignSelf: "center" }}>
                      {currentOrder && (
                        <motion.div
                          key={currentOrder.id}
                          initial={{ scale: 0.78, opacity: 0, y: 8 }}
                          animate={{ scale: 1, opacity: 1, y: 0 }}
                          transition={{ type: "spring", stiffness: 460, damping: 28 }}
                          style={{
                            background: currentOrder.isVip ? "#fef3c7" : "#fffbeb",
                            color: "#0f172a",
                            borderRadius: "18px",
                            padding: "10px 14px",
                            border: currentOrder.isVip ? "3px solid #f59e0b" : "2px solid #d97706",
                            boxShadow: "0 10px 26px rgba(0,0,0,0.45)",
                            textAlign: "center",
                            display: "grid",
                            gap: "4px",
                            minWidth: "136px",
                          }}
                        >
                          {currentOrder.isVip && (
                            <div style={{ fontSize: "10px", fontWeight: 900, color: "#b45309", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "3px" }}>
                              <Crown size={11} /> VIP 3×
                            </div>
                          )}

                          {currentOrder.orderType === "audio" ? (
                            <button
                              type="button"
                              onClick={() => speakJapanese(currentOrder.word, 0.96)}
                              style={{
                                border: "none",
                                background: "rgba(245,158,11,0.18)",
                                borderRadius: "12px",
                                padding: "8px 12px",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                gap: "6px",
                                fontWeight: 800,
                                fontSize: "14px",
                                color: "#92400e",
                                cursor: "pointer",
                              }}
                            >
                              <Headphones size={18} /> Listen
                            </button>
                          ) : (
                            <div style={{ fontSize: "28px", fontWeight: 900, letterSpacing: "0.04em", lineHeight: 1.15 }}>
                              {currentOrder.word}
                            </div>
                          )}

                          {hintRevealed && (
                            <div style={{ fontSize: "13px", fontWeight: 800, color: "#e11d48" }}>
                              {currentOrder.reading}
                            </div>
                          )}

                          {/* Patience Fuse */}
                          <div style={{ height: "5px", borderRadius: "999px", background: "#fde68a", overflow: "hidden", marginTop: "3px" }}>
                            <div
                              style={{
                                height: "100%",
                                width: `${orderProgress}%`,
                                background: orderProgress > 35 ? "#10b981" : "#e11d48",
                                transition: "width 75ms linear",
                              }}
                            />
                          </div>
                        </motion.div>
                      )}
                    </div>

                    {/* Customer */}
                    <motion.div
                      animate={
                        customerMood === "happy"
                          ? { y: [0, -9, 0] }
                          : customerMood === "sad"
                            ? { x: [-3, 3, -3, 0] }
                            : { y: [0, -2, 0] }
                      }
                      transition={{ repeat: customerMood === "waiting" ? Infinity : 0, duration: customerMood === "waiting" ? 2.5 : 0.35 }}
                    >
                      <PixelCustomer
                        variant={currentOrder?.customerVariant || 0}
                        isVip={Boolean(currentOrder?.isVip)}
                        mood={customerMood}
                        size={74}
                      />
                    </motion.div>
                  </div>

                  {/* Animated Wooden Conveyor Belt */}
                  <div
                    style={{
                      position: "relative",
                      zIndex: 3,
                      height: "48px",
                      borderRadius: "12px",
                      background: "#261a14",
                      borderTop: "3px solid #b45309",
                      borderBottom: "3px solid #78350f",
                      overflow: "hidden",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "0 14px",
                    }}
                  >
                    <motion.div
                      animate={{ x: [0, 32] }}
                      transition={{ repeat: Infinity, duration: feverActive ? 0.45 : 0.85, ease: "linear" }}
                      style={{
                        position: "absolute",
                        inset: "0 -32px",
                        backgroundImage:
                          "repeating-linear-gradient(90deg, rgba(251,191,36,0.16) 0px, rgba(251,191,36,0.16) 10px, transparent 10px, transparent 32px)",
                        pointerEvents: "none",
                      }}
                    />

                    {currentOrder && (
                      <div style={{ position: "relative", zIndex: 2, marginLeft: "16%" }}>
                        <PixelSushi type={currentOrder.sushiType} isVip={currentOrder.isVip} size={46} />
                      </div>
                    )}

                    <AnimatePresence>
                      {flyingPlates.map((plate) => (
                        <motion.div
                          key={plate.id}
                          initial={{ left: "24%", top: "50%", y: "-50%", scale: 1, opacity: 1 }}
                          animate={
                            plate.outcome === "served"
                              ? { left: "86%", top: "50%", y: "-50%", scale: 0.95, opacity: 0.1 }
                              : { left: "58%", top: "145%", y: "-50%", rotate: 38, scale: 0.8, opacity: 0 }
                          }
                          transition={{ duration: 0.6, ease: "easeInOut" }}
                          style={{ position: "absolute", zIndex: 4, pointerEvents: "none" }}
                        >
                          <PixelSushi type={plate.sushiType} isVip={plate.isVip} spoiled={plate.outcome === "spoiled"} size={48} />
                        </motion.div>
                      ))}
                    </AnimatePresence>

                    <div style={{ position: "relative", zIndex: 2, marginLeft: "auto" }}>
                      <PixelBin open={binOpen} size={32} />
                    </div>
                  </div>
                </motion.div>

                {/* TACTICAL BOOST BAR (Icon-First!) */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px" }}>
                  <button
                    type="button"
                    disabled={boostStock.tea <= 0}
                    onClick={useTeaBoost}
                    style={{
                      padding: "9px 8px",
                      borderRadius: "14px",
                      border: "1px solid rgba(52,211,153,0.35)",
                      background: "rgba(16,185,129,0.15)",
                      color: "#6ee7b7",
                      fontWeight: 800,
                      fontSize: "12px",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "5px",
                      opacity: boostStock.tea > 0 ? 1 : 0.38,
                      cursor: "pointer",
                    }}
                  >
                    <Coffee size={15} /> Tea ({boostStock.tea})
                  </button>
                  <button
                    type="button"
                    disabled={boostStock.wasabi <= 0}
                    onClick={useWasabiBoost}
                    style={{
                      padding: "9px 8px",
                      borderRadius: "14px",
                      border: "1px solid rgba(251,191,36,0.35)",
                      background: "rgba(245,158,11,0.16)",
                      color: "#fde047",
                      fontWeight: 800,
                      fontSize: "12px",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "5px",
                      opacity: boostStock.wasabi > 0 ? 1 : 0.38,
                      cursor: "pointer",
                    }}
                  >
                    <Zap size={15} /> 2× ({boostStock.wasabi})
                  </button>
                  <button
                    type="button"
                    disabled={boostStock.hint <= 0 || hintRevealed}
                    onClick={useHintBoost}
                    style={{
                      padding: "9px 8px",
                      borderRadius: "14px",
                      border: "1px solid rgba(244,63,94,0.35)",
                      background: "rgba(225,29,72,0.16)",
                      color: "#fda4af",
                      fontWeight: 800,
                      fontSize: "12px",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "5px",
                      opacity: boostStock.hint > 0 && !hintRevealed ? 1 : 0.38,
                      cursor: "pointer",
                    }}
                  >
                    <Lightbulb size={15} /> Kana ({boostStock.hint})
                  </button>
                </div>

                {/* LEARNING FEEDBACK STRIP (Instant Meaning on Hit · Hiragana + Meaning on Miss) */}
                <AnimatePresence mode="wait">
                  {feedback && (
                    <motion.div
                      key={`${feedback.word}-${feedback.kind}-${servedCount}-${spoiledCount}`}
                      initial={{ opacity: 0, y: 5 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      style={{
                        padding: "9px 12px",
                        borderRadius: "14px",
                        background:
                          feedback.kind === "hit"
                            ? "rgba(16,185,129,0.16)"
                            : "rgba(225,29,72,0.18)",
                        border: `1px solid ${
                          feedback.kind === "hit"
                            ? "rgba(52,211,153,0.35)"
                            : "rgba(244,63,94,0.4)"
                        }`,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "8px",
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        {feedback.kind === "hit" ? (
                          <div style={{ fontSize: "13px", fontWeight: 800, color: "#6ee7b7" }}>
                            ✓ {feedback.word} — {feedback.meaning}
                          </div>
                        ) : (
                          <div>
                            <div style={{ fontSize: "14px", fontWeight: 800, color: "#fda4af" }}>
                              {feedback.word}（{feedback.reading}）
                            </div>
                            <div style={{ fontSize: "12px", color: "#e2e8f0" }}>
                              {feedback.meaning}
                            </div>
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => speakJapanese(feedback.word, 0.94)}
                        style={{
                          width: "32px",
                          height: "32px",
                          borderRadius: "999px",
                          border: "none",
                          background: "rgba(255,255,255,0.12)",
                          color: "#fff",
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          cursor: "pointer",
                          flexShrink: 0,
                        }}
                        aria-label="Replay word"
                      >
                        <Volume2 size={15} />
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* INTERACTION AREA: 4-Plate Choice OR Japanese Keyboard OR Voice Mic */}
                {currentOrder?.orderType === "choice" ? (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", marginTop: "2px" }}>
                    {currentOrder.choices.map((ch) => (
                      <button
                        key={ch.word}
                        type="button"
                        onClick={() => {
                          if (ch.word === currentOrder.word) handleServe(currentOrder);
                          else handleSpoil(currentOrder);
                        }}
                        style={{
                          padding: "14px 10px",
                          borderRadius: "16px",
                          border: "1px solid rgba(255,255,255,0.16)",
                          background: "rgba(255,255,255,0.08)",
                          color: "#f8fafc",
                          fontSize: "13.5px",
                          fontWeight: 700,
                          lineHeight: 1.3,
                          cursor: "pointer",
                          textAlign: "center",
                        }}
                      >
                        {ch.meaning}
                      </button>
                    ))}
                  </div>
                ) : inputMode === "type" ? (
                  <form onSubmit={handleSubmit} style={{ display: "flex", gap: "8px", marginTop: "2px" }}>
                    <input
                      ref={inputRef}
                      type="text"
                      value={inputValue}
                      onChange={handleInputChange}
                      placeholder={currentOrder?.orderType === "audio" ? "Type what you heard…" : "ひらがな / 漢字…"}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      style={{
                        flex: 1,
                        padding: "14px 16px",
                        borderRadius: "16px",
                        border: "2px solid rgba(251,191,36,0.45)",
                        background: "rgba(255,255,255,0.09)",
                        color: "#ffffff",
                        fontSize: "19px",
                        fontWeight: 800,
                        textAlign: "center",
                        outline: "none",
                      }}
                    />
                    <button
                      type="submit"
                      className={styles.primaryBtn}
                      style={{ padding: "0 18px", borderRadius: "16px" }}
                      aria-label="Serve"
                    >
                      <Check size={20} />
                    </button>
                  </form>
                ) : (
                  <div style={{ display: "grid", gap: "8px", marginTop: "2px" }}>
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      style={{
                        width: "100%",
                        padding: "16px",
                        fontSize: "15px",
                        background: voiceListening ? "#059669" : "#e11d48",
                      }}
                      onClick={startVoiceListen}
                    >
                      <Mic size={19} /> {voiceListening ? "Listening…" : "Tap & Speak"}
                    </button>
                    {voiceHeard && (
                      <div style={{ textAlign: "center", fontSize: "12px", color: "#94a3b8" }}>
                        Heard: {voiceHeard}
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              /* SHIFT COMPLETE SUMMARY SCREEN */
              <div style={{ display: "grid", gap: "14px", marginTop: "12px" }}>
                {leveledUpTo && (
                  <motion.div
                    initial={{ scale: 0.85, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    style={{
                      padding: "14px",
                      borderRadius: "18px",
                      background: "linear-gradient(135deg, rgba(245,158,11,0.28), rgba(225,29,72,0.25))",
                      border: "2px solid #f59e0b",
                      textAlign: "center",
                    }}
                  >
                    <div style={{ fontSize: "12px", fontWeight: 900, color: "#fde047", letterSpacing: "0.08em" }}>
                      LEVEL UP!
                    </div>
                    <div style={{ fontSize: "20px", fontWeight: 900, marginTop: "2px" }}>
                      Lv.{leveledUpTo.level} {leveledUpTo.title} ({leveledUpTo.jp})
                    </div>
                  </motion.div>
                )}

                <div
                  style={{
                    padding: "18px",
                    borderRadius: "20px",
                    background: "rgba(255,255,255,0.06)",
                    border: "1px solid rgba(255,255,255,0.12)",
                    display: "grid",
                    gap: "12px",
                  }}
                >
                  <div style={{ textAlign: "center" }}>
                    <Trophy size={28} color="#fbbf24" style={{ margin: "0 auto 4px" }} />
                    <div style={{ fontSize: "22px", fontWeight: 900 }}>¥{score.toLocaleString()}</div>
                    <div style={{ fontSize: "12px", color: "#94a3b8" }}>+{runXp} XP · {accuracy}% accuracy · Best ×{bestCombo}</div>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px", textAlign: "center" }}>
                    <div style={{ padding: "10px", borderRadius: "12px", background: "rgba(255,255,255,0.06)" }}>
                      <div style={{ fontSize: "18px", fontWeight: 900, color: "#34d399" }}>{servedCount}</div>
                      <div style={{ fontSize: "11px", color: "#94a3b8" }}>Served</div>
                    </div>
                    <div style={{ padding: "10px", borderRadius: "12px", background: "rgba(255,255,255,0.06)" }}>
                      <div style={{ fontSize: "18px", fontWeight: 900, color: "#fb7185" }}>{spoiledCount}</div>
                      <div style={{ fontSize: "11px", color: "#94a3b8" }}>Spoiled</div>
                    </div>
                    <div style={{ padding: "10px", borderRadius: "12px", background: "rgba(255,255,255,0.06)" }}>
                      <div style={{ fontSize: "18px", fontWeight: 900, color: "#fbbf24" }}>Lv.{rankInfo.current.level}</div>
                      <div style={{ fontSize: "11px", color: "#94a3b8" }}>{rankInfo.current.jp}</div>
                    </div>
                  </div>

                  {runMissedList.length > 0 && (
                    <div style={{ display: "grid", gap: "6px" }}>
                      <div style={{ fontSize: "11px", fontWeight: 800, color: "#fda4af", letterSpacing: "0.06em" }}>
                        MISSED WORDS (SAVED FOR NEXT SHIFT)
                      </div>
                      {runMissedList.slice(0, 5).map((m) => (
                        <button
                          key={m.word}
                          type="button"
                          onClick={() => speakJapanese(m.word, 0.92)}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            padding: "8px 10px",
                            borderRadius: "12px",
                            border: "none",
                            background: "rgba(255,255,255,0.07)",
                            color: "#f8fafc",
                            cursor: "pointer",
                            textAlign: "left",
                          }}
                        >
                          <span>
                            <strong>{m.word}</strong> ({m.reading}) — {m.meaning}
                          </span>
                          <Volume2 size={14} color="#fda4af" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    style={{ flex: 1, background: "rgba(255,255,255,0.1)", color: "#fff" }}
                    onClick={() => setShopOpen(true)}
                  >
                    <ShoppingBag size={16} /> Shop
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    style={{ flex: 1, background: "rgba(255,255,255,0.1)", color: "#fff" }}
                    onClick={startGame}
                  >
                    <RotateCcw size={16} /> Again
                  </button>
                  {circuitMode && (
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      style={{ flex: 1.2 }}
                      onClick={() => {
                        exitFullscreen();
                        onCompleteStage?.();
                      }}
                    >
                      Next <ArrowRight size={16} />
                    </button>
                  )}
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* BANCHO UPGRADE SHOP BOTTOM SHEET */}
      <AnimatePresence>
        {shopOpen && (
          <motion.div
            key="shop-backdrop"
            className={styles.sheetBackdrop}
            style={{ zIndex: 180 }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShopOpen(false)}
          >
            <motion.div
              key="shop-sheet"
              className={styles.sheet}
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 420, damping: 36 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className={styles.sheetHandle} />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <h3 className={styles.cardTitle}>
                  <ShoppingBag size={17} color="#f59e0b" /> Bancho Shop · ¥{(save?.yen || 0).toLocaleString()}
                </h3>
                <button type="button" className={styles.iconBtn} onClick={() => setShopOpen(false)}>
                  <X size={18} />
                </button>
              </div>

              <div className={styles.list}>
                {UPGRADES.map((upg) => {
                  const lv = Number(save?.upgrades?.[upg.key] || 0);
                  const isMax = lv >= upg.maxLevel;
                  const cost = getUpgradeCost(upg, lv);
                  const canAfford = (save?.yen || 0) >= cost;
                  return (
                    <div key={upg.key} className={styles.listRow} style={{ cursor: "default" }}>
                      <div>
                        <div style={{ fontSize: "14px", fontWeight: 800, display: "flex", alignItems: "center", gap: "6px" }}>
                          <Sparkles size={14} color={upg.color} /> {upg.name}
                          <span className={styles.badge}>Lv.{lv}/{upg.maxLevel}</span>
                        </div>
                        <div className={styles.cardSub}>{upg.stat}</div>
                      </div>
                      <button
                        type="button"
                        className={canAfford && !isMax ? styles.primaryBtn : styles.secondaryBtn}
                        style={{ padding: "8px 12px", fontSize: "12px" }}
                        disabled={isMax || !canAfford}
                        onClick={() => buyUpgrade(upg)}
                      >
                        {isMax ? "MAX" : `¥${cost.toLocaleString()}`}
                      </button>
                    </div>
                  );
                })}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
