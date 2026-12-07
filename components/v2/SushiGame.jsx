"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Check,
  Coffee,
  Coins,
  Crown,
  Flame,
  Headphones,
  HelpCircle,
  Keyboard,
  Lightbulb,
  MessageSquareQuote,
  Mic,
  Music,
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
} from "lucide-react";
import { readLocalJson, writeLocalJson } from "@/lib/kotonohaSrs";
import {
  KAITEN_CHARACTERS,
  KAITEN_UPGRADES,
  KAITEN_VOCAB,
  getKaitenRankForXp,
} from "@/data/kaitenVocab";
import {
  playBoostSfx,
  playFeverFanfare,
  playLevelUpSfx,
  playPurchaseSfx,
  playServeChime,
  playSpoilSfx,
  playVipBell,
  setBgmFever,
  setBgmMuted,
  setSfxMuted,
  startIzakayaBgm,
  stopIzakayaBgm,
  unlockAudio,
} from "@/lib/sushiAudio";
import { speakJapanese } from "./TappableText";
import styles from "./Kotonoha.module.css";

const BASE_ORDER_TIME_MS = 14000;
const CIRCUIT_GOAL_PLATES = 10;

const SUSHI_SPRITES = [
  "/sprites/kaiten/sushi-0.png",
  "/sprites/kaiten/sushi-1.png",
  "/sprites/kaiten/sushi-2.png",
  "/sprites/kaiten/sushi-3.png",
  "/sprites/kaiten/sushi-4.png",
  "/sprites/kaiten/sushi-5.png",
];

const DEFAULT_SAVE = {
  xp: 0,
  yen: 0,
  bestScore: 0,
  totalServed: 0,
  shiftsCompleted: 0,
  missed: {},
  mastered: {},
  upgrades: { knife: 0, kettle: 0, cat: 0, belt: 0 },
};

function normalizeJp(str = "") {
  return String(str || "")
    .normalize("NFKC")
    .trim()
    .replace(/[。、！？\s]/g, "");
}

function getUpgradeCost(upg, level) {
  return Math.round(upg.baseCost * Math.pow(1.6, level));
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

const PIXEL_IMG_STYLE = {
  imageRendering: "pixelated",
  userSelect: "none",
  pointerEvents: "none",
};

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
  const [sfxOff, setSfxOff] = useState(false);
  const [bgmOff, setBgmOff] = useState(false);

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

  // Active Order & Character Dialogue
  const [currentOrder, setCurrentOrder] = useState(null);
  const [orderProgress, setOrderProgress] = useState(100);
  const [inputValue, setInputValue] = useState("");
  const [hintRevealed, setHintRevealed] = useState(false);
  const [characterLine, setCharacterLine] = useState("");

  // Fever & Boosts
  const [feverGauge, setFeverGauge] = useState(0);
  const [feverActive, setFeverActive] = useState(false);
  const [wasabiCharges, setWasabiCharges] = useState(0);
  const [boostStock, setBoostStock] = useState({ tea: 2, wasabi: 1, hint: 3 });

  // Visual Juice
  const [chefMood, setChefMood] = useState("idle"); // "idle" | "happy" | "shock"
  const [customerMood, setCustomerMood] = useState("waiting"); // "waiting" | "happy" | "sad"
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

  const rankInfo = useMemo(() => getKaitenRankForXp(save?.xp || 0), [save?.xp]);
  const unlockedTier = rankInfo.current.tier || 1;

  const wordPool = useMemo(() => {
    const merged = new Map();
    for (const item of KAITEN_VOCAB) {
      if (item.tier <= unlockedTier) merged.set(item.word, item);
    }
    for (const card of vocabDeck || []) {
      if (card?.word && card?.reading) {
        merged.set(card.word, {
          tier: 0,
          word: card.word,
          reading: card.reading,
          meaning: card.meaning || "Mined word",
          clue: "",
          cloze: "",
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

  const toggleSfx = useCallback(() => {
    setSfxOff((prev) => {
      const next = !prev;
      setSfxMuted(next);
      return next;
    });
  }, []);

  const toggleBgm = useCallback(() => {
    setBgmOff((prev) => {
      const next = !prev;
      setBgmMuted(next);
      if (!next && status === "playing") startIzakayaBgm();
      return next;
    });
  }, [status]);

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
      const chosen = pickRandom(weighted) || KAITEN_VOCAB[0];

      // 5 Varied Order Types!
      // 36% Kanji Typing/Voice, 16% Audio Listening, 18% Japanese Clue, 16% Fill-in-the-Gap Cloze, 14% Fast Meaning Match
      const roll = Math.random();
      let orderType = "read";
      if (roll < 0.18 && chosen.clue) orderType = "clue";
      else if (roll < 0.34 && chosen.cloze) orderType = "cloze";
      else if (roll < 0.48) orderType = "choice";
      else if (roll < 0.64) orderType = "audio";
      else orderType = "read";

      const catLv = Number(upgradesRef.current?.cat || 0);
      const isVip = Math.random() < 0.14 + catLv * 0.035;
      const regularChars = KAITEN_CHARACTERS.filter((c) => !c.isVip);
      const vipChar = KAITEN_CHARACTERS.find((c) => c.isVip) || KAITEN_CHARACTERS[0];
      const character = isVip ? vipChar : pickRandom(regularChars);

      let choices = [];
      if (orderType === "choice" || orderType === "clue" || orderType === "cloze") {
        const distractors = wordPool
          .filter((w) => w.word !== chosen.word && w.meaning !== chosen.meaning)
          .sort(() => Math.random() - 0.5)
          .slice(0, 3);
        choices = [chosen, ...distractors]
          .sort(() => Math.random() - 0.5)
          .map((c) => ({
            word: c.word,
            reading: c.reading,
            meaning: c.meaning,
            label: orderType === "choice" ? c.meaning : c.word,
          }));
      }

      if (isVip) playVipBell();
      setCharacterLine(character.greet);

      if (orderType === "audio" && !sfxOff) {
        window.setTimeout(() => speakJapanese(chosen.word, 0.96), 180);
      } else if (orderType === "clue" && chosen.clue && !sfxOff) {
        window.setTimeout(() => speakJapanese(chosen.clue, 1.02), 180);
      }

      return {
        ...chosen,
        id: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        orderType,
        isVip,
        character,
        choices,
        sushiIndex: Math.floor(Math.random() * SUSHI_SPRITES.length),
      };
    },
    [sfxOff, wordPool],
  );

  const getOrderDurationMs = useCallback(
    (order) => {
      const kettleLv = Number(upgradesRef.current?.kettle || 0);
      let ms = BASE_ORDER_TIME_MS + kettleLv * 1600;
      if (order?.orderType === "clue" || order?.orderType === "cloze") ms += 2500;
      if (order?.isVip) ms *= 0.88;
      if (feverActive) ms *= 1.35;
      return ms;
    },
    [feverActive],
  );

  const finishGame = useCallback(() => {
    setStatus("gameover");
    stopIzakayaBgm();
    setBgmFever(false);
    window.clearTimeout(feverTimerRef.current);
    setFeverActive(false);
    try {
      recognitionRef.current?.stop?.();
    } catch {}
    setVoiceListening(false);
    persistSave((prev) => ({
      ...prev,
      shiftsCompleted: (prev.shiftsCompleted || 0) + 1,
    }));
    const elapsedSec = Math.round((Date.now() - sessionStartRef.current) / 1000);
    if (elapsedSec >= 15) {
      onBankSeconds?.(elapsedSec);
    }
  }, [onBankSeconds, persistSave]);

  const spawnPlate = useCallback((order, outcome) => {
    const id = `pl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const sprite =
      outcome === "spoiled"
        ? "/sprites/kaiten/sushi-spoiled.png"
        : order.isVip
          ? "/sprites/kaiten/sushi-vip.png"
          : SUSHI_SPRITES[order.sushiIndex % SUSHI_SPRITES.length];
    setFlyingPlates((prev) => [...prev.slice(-3), { id, sprite, outcome }]);
    window.setTimeout(() => {
      setFlyingPlates((prev) => prev.filter((p) => p.id !== id));
    }, 780);
  }, []);

  const handleSpoil = useCallback(
    (order) => {
      if (!order) return;
      playSpoilSfx();
      if (!sfxOff) speakJapanese(order.word, 0.94);

      spawnPlate(order, "spoiled");
      spawnPopup("SPOILED!", "#fb7185");
      setChefMood("shock");
      setCustomerMood("sad");
      setCharacterLine(pickRandom(order.character?.sadLines || ["うっ…"]));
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
      }, 850);

      const next = pickNextOrder(order.word);
      setCurrentOrder(next);
      orderStartedAtRef.current = performance.now();
      setOrderProgress(100);
      setInputValue("");
      setVoiceHeard("");
    },
    [persistSave, pickNextOrder, sfxOff, spawnPlate, spawnPopup],
  );

  const handleServe = useCallback(
    (order) => {
      if (!order) return;
      const nextCombo = combo + 1;
      playServeChime(nextCombo);
      if (!sfxOff) speakJapanese(order.word, 1.0);

      spawnPlate(order, "served");
      setChefMood("happy");
      setCustomerMood("happy");
      setCharacterLine(pickRandom(order.character?.happyLines || ["うまい！"]));

      const knifeLv = Number(upgradesRef.current?.knife || 0);
      const beltLv = Number(upgradesRef.current?.belt || 0);
      const catLv = Number(upgradesRef.current?.cat || 0);

      const baseYen = 160 + Math.min(360, combo * 45);
      const vipMult = order.isVip ? 3 : 1;
      const feverMult = feverActive ? 2 : 1;
      const wasabiMult = wasabiCharges > 0 ? 2 : 1;
      const knifeMult = 1 + knifeLv * 0.2;
      const beltMult = 1 + beltLv * 0.2;

      const earnedYen = Math.round(baseYen * vipMult * feverMult * wasabiMult * knifeMult);
      const earnedXp = Math.round((30 + Math.min(45, combo * 5)) * vipMult * feverMult * beltMult);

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
            setBgmFever(true);
            spawnPopup("FEVER TIME 2×!", "#f59e0b");
            window.clearTimeout(feverTimerRef.current);
            feverTimerRef.current = window.setTimeout(() => {
              setFeverActive(false);
              setBgmFever(false);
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

      const prevLevel = getKaitenRankForXp(saveRef.current?.xp || 0).current.level;
      const newLevelObj = getKaitenRankForXp((saveRef.current?.xp || 0) + earnedXp).current;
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
          totalServed: (prev.totalServed || 0) + 1,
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
      if (inputMode === "type" && (next.orderType === "read" || next.orderType === "audio")) {
        window.setTimeout(() => inputRef.current?.focus?.(), 40);
      }
    },
    [
      combo,
      feverActive,
      finishGame,
      gameMode,
      inputMode,
      persistSave,
      pickNextOrder,
      score,
      servedCount,
      sfxOff,
      spawnPlate,
      spawnPopup,
      wasabiCharges,
    ],
  );

  function useTeaBoost() {
    if (boostStock.tea <= 0 || !currentOrder) return;
    playBoostSfx();
    setBoostStock((b) => ({ ...b, tea: b.tea - 1 }));
    orderStartedAtRef.current = performance.now();
    setOrderProgress(100);
    spawnPopup("PATIENCE FULL!", "#34d399");
  }

  function useWasabiBoost() {
    if (boostStock.wasabi <= 0) return;
    playBoostSfx();
    setBoostStock((b) => ({ ...b, wasabi: b.wasabi - 1 }));
    setWasabiCharges((c) => c + 3);
    spawnPopup("2× NEXT 3!", "#f59e0b");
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
    if (!bgmOff) startIzakayaBgm();
    setScore(0);
    setRunXp(0);
    setCombo(0);
    setBestCombo(0);
    setServedCount(0);
    setSpoiledCount(0);
    setTimeLeft(75);
    setFeverGauge(0);
    setFeverActive(false);
    setBgmFever(false);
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
    if (inputMode === "type" && (first.orderType === "read" || first.orderType === "audio")) {
      window.setTimeout(() => inputRef.current?.focus?.(), 140);
    }
  }

  function exitFullscreen() {
    stopIzakayaBgm();
    setBgmFever(false);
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

  // Patience fuse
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
      stopIzakayaBgm();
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

  const chefSpriteSrc =
    chefMood === "happy"
      ? "/sprites/kaiten/chef-happy.png"
      : chefMood === "shock"
        ? "/sprites/kaiten/chef-shock.png"
        : "/sprites/kaiten/chef-idle.png";

  const activeSushiSprite = currentOrder?.isVip
    ? "/sprites/kaiten/sushi-vip.png"
    : SUSHI_SPRITES[(currentOrder?.sushiIndex || 0) % SUSHI_SPRITES.length];

  const isChoiceOrder =
    currentOrder?.orderType === "choice" ||
    currentOrder?.orderType === "clue" ||
    currentOrder?.orderType === "cloze";

  return (
    <>
      {/* ANIMATED LAUNCH CARD — TAP THE LIVING IZAKAYA SCENE TO PLAY! */}
      <section className={styles.card} style={{ display: "grid", gap: "10px", padding: "12px" }}>
        {/* Compact Top Stats & Controls */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
            <span className={`${styles.badge} ${styles.badgeAccent}`}>
              <Crown size={12} /> Lv.{rankInfo.current.level} {rankInfo.current.jp}
            </span>
            <span className={styles.badge} style={{ color: "#d97706" }}>
              <Coins size={12} /> ¥{(save?.yen || 0).toLocaleString()}
            </span>
          </div>

          <div style={{ display: "flex", gap: "5px" }}>
            <button
              type="button"
              className={styles.iconBtn}
              style={{ width: "33px", height: "33px" }}
              onClick={() => setShopOpen(true)}
              aria-label="Shop upgrades"
            >
              <ShoppingBag size={15} />
            </button>
            <button
              type="button"
              className={inputMode === "type" ? styles.primaryBtn : styles.iconBtn}
              style={{ width: "33px", height: "33px", padding: 0 }}
              onClick={() => setInputMode("type")}
              aria-label="Keyboard mode"
            >
              <Keyboard size={15} />
            </button>
            <button
              type="button"
              className={inputMode === "voice" ? styles.primaryBtn : styles.iconBtn}
              style={{ width: "33px", height: "33px", padding: 0 }}
              onClick={() => setInputMode("voice")}
              aria-label="Voice mode"
            >
              <Mic size={15} />
            </button>
          </div>
        </div>

        {/* XP Progress Bar */}
        <div style={{ height: "5px", borderRadius: "999px", background: "var(--k-surface-soft)", overflow: "hidden" }}>
          <div
            style={{
              height: "100%",
              width: `${rankInfo.progress}%`,
              background: "linear-gradient(90deg, #e11d48, #f59e0b)",
              transition: "width 300ms ease",
            }}
          />
        </div>

        {/* TAP-TO-PLAY LIVING ANIMATED KAITEN KOTOBA SCENE */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.985 }}
          onClick={startGame}
          aria-label="Play Kaiten Kotoba"
          style={{
            position: "relative",
            width: "100%",
            minHeight: "235px",
            borderRadius: "20px",
            border: "2px solid #5c3a21",
            overflow: "hidden",
            cursor: "pointer",
            padding: 0,
            background: "#16101a",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            textAlign: "center",
            boxShadow: "0 14px 32px rgba(0,0,0,0.28)",
          }}
        >
          {/* Retro Diffusion Midnight Izakaya Backdrop */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/sprites/kaiten/izakaya-bg.png"
            alt=""
            style={{
              ...PIXEL_IMG_STYLE,
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
            }}
          />
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: "linear-gradient(180deg, rgba(15,10,20,0.42) 0%, rgba(15,10,20,0.14) 50%, rgba(15,10,20,0.72) 100%)",
              pointerEvents: "none",
            }}
          />

          {/* Floating Pixel-Art KAITEN KOTOBA Logo */}
          <motion.div
            animate={{ y: [0, -4, 0] }}
            transition={{ repeat: Infinity, duration: 2.8, ease: "easeInOut" }}
            style={{ position: "relative", zIndex: 3, paddingTop: "10px", display: "flex", justifyContent: "center" }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/sprites/kaiten/logo.png"
              alt="Kaiten Kotoba"
              style={{
                ...PIXEL_IMG_STYLE,
                width: "210px",
                height: "auto",
                filter: "drop-shadow(0 6px 14px rgba(0,0,0,0.75))",
              }}
            />
          </motion.div>

          {/* Animated Chef + Tap-to-Play Pill + Shiba Regular */}
          <div
            style={{
              position: "relative",
              zIndex: 3,
              display: "grid",
              gridTemplateColumns: "auto 1fr auto",
              alignItems: "end",
              padding: "0 10px",
            }}
          >
            <motion.div
              animate={{ y: [0, -3, 0] }}
              transition={{ repeat: Infinity, duration: 2.2, ease: "easeInOut" }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/sprites/kaiten/chef-idle.png"
                alt="Sushi Master"
                style={{
                  ...PIXEL_IMG_STYLE,
                  width: "84px",
                  height: "84px",
                  objectFit: "contain",
                  filter: "drop-shadow(0 4px 10px rgba(0,0,0,0.65))",
                }}
              />
            </motion.div>

            <motion.div
              animate={{ scale: [1, 1.05, 1] }}
              transition={{ repeat: Infinity, duration: 1.8, ease: "easeInOut" }}
              style={{
                alignSelf: "center",
                justifySelf: "center",
                padding: "8px 14px",
                borderRadius: "999px",
                background: "rgba(225,29,72,0.92)",
                border: "2px solid #fde047",
                color: "#fff",
                fontWeight: 900,
                fontSize: "12.5px",
                letterSpacing: "0.04em",
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                boxShadow: "0 6px 20px rgba(225,29,72,0.5)",
              }}
            >
              <Play size={14} fill="#fff" />
              {circuitMode ? `TAP · ${CIRCUIT_GOAL_PLATES} PLATES` : "TAP TO SERVE"}
            </motion.div>

            <motion.div
              animate={{ y: [0, -3, 0] }}
              transition={{ repeat: Infinity, duration: 2.5, ease: "easeInOut", delay: 0.4 }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/sprites/kaiten/cust-shiba.png"
                alt="Shiba Regular"
                style={{
                  ...PIXEL_IMG_STYLE,
                  width: "78px",
                  height: "78px",
                  objectFit: "contain",
                  filter: "drop-shadow(0 4px 10px rgba(0,0,0,0.65))",
                }}
              />
            </motion.div>
          </div>

          {/* Live Gliding Sushi Conveyor Belt */}
          <div
            style={{
              position: "relative",
              zIndex: 3,
              height: "42px",
              background: "rgba(32,20,14,0.94)",
              borderTop: "2px solid #b45309",
              overflow: "hidden",
              display: "flex",
              alignItems: "center",
            }}
          >
            <motion.div
              animate={{ x: ["-25%", "115%"] }}
              transition={{ repeat: Infinity, duration: 5.5, ease: "linear" }}
              style={{ display: "flex", gap: "48px", alignItems: "center", position: "absolute" }}
            >
              {[0, 1, 4, 2].map((idx) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={idx}
                  src={SUSHI_SPRITES[idx]}
                  alt=""
                  style={{ ...PIXEL_IMG_STYLE, width: "36px", height: "36px", objectFit: "contain" }}
                />
              ))}
            </motion.div>
          </div>
        </motion.button>

        {/* Mode Switcher (Standalone Sushi Tab only) */}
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
      </section>

      {/* FULLSCREEN KAITEN KOTOBA ARCADE RPG OVERLAY */}
      <AnimatePresence>
        {status !== "idle" && (
          <motion.div
            key="kaiten-fullscreen"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.22 }}
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 150,
              background: feverActive
                ? "linear-gradient(180deg, #2b1020 0%, #140912 100%)"
                : "linear-gradient(180deg, #120d17 0%, #09080f 100%)",
              color: "#f8fafc",
              display: "flex",
              flexDirection: "column",
              padding: "max(12px, env(safe-area-inset-top)) 14px max(16px, env(safe-area-inset-bottom))",
              gap: "10px",
              overflowY: "auto",
            }}
          >
            {/* TOP HUD */}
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

              <div style={{ display: "flex", gap: "6px" }}>
                <button
                  type="button"
                  onClick={toggleBgm}
                  aria-label="Toggle music"
                  style={{
                    width: "34px",
                    height: "34px",
                    borderRadius: "999px",
                    border: "1px solid rgba(255,255,255,0.16)",
                    background: bgmOff ? "rgba(255,255,255,0.05)" : "rgba(245,158,11,0.22)",
                    color: bgmOff ? "#64748b" : "#fde047",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                  }}
                >
                  <Music size={15} />
                </button>
                <button
                  type="button"
                  onClick={toggleSfx}
                  aria-label="Toggle SFX and voice"
                  style={{
                    width: "34px",
                    height: "34px",
                    borderRadius: "999px",
                    border: "1px solid rgba(255,255,255,0.16)",
                    background: "rgba(255,255,255,0.08)",
                    color: sfxOff ? "#64748b" : "#f8fafc",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                  }}
                >
                  {sfxOff ? <VolumeX size={15} /> : <Volume2 size={15} />}
                </button>
              </div>
            </div>

            {/* FEVER METER */}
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
                <span style={{ fontSize: "11px", fontWeight: 800, color: "#fde047" }}>⚡2×({wasabiCharges})</span>
              )}
              {feverActive && (
                <span style={{ fontSize: "11px", fontWeight: 900, color: "#fde047" }}>FEVER 2×!</span>
              )}
            </div>

            {status === "playing" ? (
              <>
                {/* LIVING RETRO DIFFUSION IZAKAYA STAGE */}
                <motion.div
                  key={stageShake}
                  animate={stageShake > 0 ? { x: [-5, 5, -3, 3, 0] } : { x: 0 }}
                  transition={{ duration: 0.25 }}
                  style={{
                    position: "relative",
                    borderRadius: "22px",
                    border: feverActive ? "2px solid #f59e0b" : "2px solid #5c3a21",
                    boxShadow: feverActive ? "0 0 30px rgba(245,158,11,0.38)" : "0 14px 32px rgba(0,0,0,0.5)",
                    overflow: "hidden",
                    padding: "10px 10px 10px",
                    display: "grid",
                    gap: "8px",
                    minHeight: "252px",
                  }}
                >
                  {/* Midnight Izakaya Background */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/sprites/kaiten/izakaya-bg.png"
                    alt=""
                    style={{
                      ...PIXEL_IMG_STYLE,
                      position: "absolute",
                      inset: 0,
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      filter: feverActive ? "saturate(1.35) brightness(1.08)" : "brightness(0.86)",
                    }}
                  />
                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      background: "linear-gradient(180deg, rgba(15,10,20,0.45) 0%, rgba(15,10,20,0.18) 55%, rgba(15,10,20,0.75) 100%)",
                      pointerEvents: "none",
                    }}
                  />

                  {/* Talking Character Speech Strip */}
                  <div style={{ position: "relative", zIndex: 3, display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                    <span
                      style={{
                        padding: "3px 9px",
                        borderRadius: "999px",
                        background: currentOrder?.isVip ? "rgba(245,158,11,0.9)" : "rgba(15,23,42,0.78)",
                        color: currentOrder?.isVip ? "#0f172a" : "#fde68a",
                        fontSize: "11px",
                        fontWeight: 800,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "4px",
                      }}
                    >
                      {currentOrder?.isVip && <Crown size={11} />}
                      {currentOrder?.character?.jpName} · {currentOrder?.character?.name}
                    </span>

                    {characterLine && (
                      <motion.div
                        key={characterLine}
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        style={{
                          padding: "4px 10px",
                          borderRadius: "12px",
                          background: "rgba(15,23,42,0.82)",
                          border: "1px solid rgba(251,191,36,0.35)",
                          fontSize: "11.5px",
                          fontWeight: 700,
                          color: "#fef3c7",
                          maxWidth: "62%",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        「{characterLine}」
                      </motion.div>
                    )}
                  </div>

                  {/* Floating Score Popups */}
                  <div style={{ position: "absolute", top: "38px", right: "24px", zIndex: 7, pointerEvents: "none" }}>
                    <AnimatePresence>
                      {popups.map((p) => (
                        <motion.div
                          key={p.id}
                          initial={{ opacity: 0, y: 10, scale: 0.7 }}
                          animate={{ opacity: 1, y: -22, scale: 1.1 }}
                          exit={{ opacity: 0, y: -38 }}
                          transition={{ duration: 0.72 }}
                          style={{
                            fontWeight: 900,
                            fontSize: "16px",
                            color: p.color,
                            textShadow: "0 2px 8px rgba(0,0,0,0.9)",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {p.text}
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  </div>

                  {/* CHARACTERS + ORDER BUBBLE */}
                  <div
                    style={{
                      position: "relative",
                      zIndex: 3,
                      display: "grid",
                      gridTemplateColumns: "auto 1fr auto",
                      alignItems: "end",
                      gap: "6px",
                    }}
                  >
                    {/* Chef Sprite */}
                    <motion.div
                      animate={
                        chefMood === "happy"
                          ? { y: [0, -10, 0], scale: [1, 1.06, 1] }
                          : chefMood === "shock"
                            ? { x: [-4, 4, -4, 0] }
                            : { y: [0, -2, 0] }
                      }
                      transition={{ repeat: chefMood === "idle" ? Infinity : 0, duration: chefMood === "idle" ? 2.2 : 0.35 }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={chefSpriteSrc}
                        alt="Chef"
                        style={{
                          ...PIXEL_IMG_STYLE,
                          width: "86px",
                          height: "86px",
                          objectFit: "contain",
                          filter: feverActive
                            ? "drop-shadow(0 0 12px rgba(251,191,36,0.85))"
                            : "drop-shadow(0 4px 10px rgba(0,0,0,0.75))",
                        }}
                      />
                    </motion.div>

                    {/* Center Order Card */}
                    <div style={{ display: "grid", justifyItems: "center", alignSelf: "center" }}>
                      {currentOrder && (
                        <motion.div
                          key={currentOrder.id}
                          initial={{ scale: 0.82, opacity: 0, y: 8 }}
                          animate={{ scale: 1, opacity: 1, y: 0 }}
                          transition={{ type: "spring", stiffness: 460, damping: 28 }}
                          style={{
                            background: currentOrder.isVip ? "#fef3c7" : "#fffbeb",
                            color: "#0f172a",
                            borderRadius: "16px",
                            padding: "9px 12px",
                            border: currentOrder.isVip ? "3px solid #f59e0b" : "2px solid #d97706",
                            boxShadow: "0 10px 26px rgba(0,0,0,0.5)",
                            textAlign: "center",
                            display: "grid",
                            gap: "4px",
                            width: "100%",
                            maxWidth: "210px",
                          }}
                        >
                          {/* Order Mechanic Pill */}
                          <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: "4px", fontSize: "10px", fontWeight: 900, color: "#b45309" }}>
                            {currentOrder.orderType === "audio" && <><Headphones size={11} /> AUDIO</>}
                            {currentOrder.orderType === "clue" && <><HelpCircle size={11} /> CLUE</>}
                            {currentOrder.orderType === "cloze" && <><MessageSquareQuote size={11} /> FILL GAP</>}
                            {currentOrder.orderType === "choice" && <><Sparkles size={11} /> MEANING</>}
                            {currentOrder.orderType === "read" && (currentOrder.isVip ? <><Crown size={11} /> VIP 3×</> : null)}
                          </div>

                          {currentOrder.orderType === "audio" ? (
                            <button
                              type="button"
                              onClick={() => speakJapanese(currentOrder.word, 0.96)}
                              style={{
                                border: "none",
                                background: "rgba(245,158,11,0.2)",
                                borderRadius: "12px",
                                padding: "8px 10px",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                gap: "6px",
                                fontWeight: 900,
                                fontSize: "14px",
                                color: "#92400e",
                                cursor: "pointer",
                              }}
                            >
                              <Volume2 size={17} /> Replay
                            </button>
                          ) : currentOrder.orderType === "clue" ? (
                            <div style={{ fontSize: "13px", fontWeight: 800, lineHeight: 1.4 }}>
                              {currentOrder.clue}
                            </div>
                          ) : currentOrder.orderType === "cloze" ? (
                            <div style={{ fontSize: "13px", fontWeight: 800, lineHeight: 1.45 }}>
                              {currentOrder.cloze}
                            </div>
                          ) : (
                            <div style={{ fontSize: "26px", fontWeight: 900, letterSpacing: "0.04em", lineHeight: 1.15 }}>
                              {currentOrder.word}
                            </div>
                          )}

                          {hintRevealed && (
                            <div style={{ fontSize: "12.5px", fontWeight: 800, color: "#e11d48" }}>
                              {currentOrder.reading} · {currentOrder.meaning}
                            </div>
                          )}

                          {/* Patience Bar */}
                          <div style={{ height: "5px", borderRadius: "999px", background: "#fde68a", overflow: "hidden", marginTop: "2px" }}>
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

                    {/* Customer Sprite */}
                    <motion.div
                      key={currentOrder?.character?.id || "cust"}
                      initial={{ x: 18, opacity: 0 }}
                      animate={
                        customerMood === "happy"
                          ? { x: 0, opacity: 1, y: [0, -10, 0] }
                          : customerMood === "sad"
                            ? { x: [-3, 3, -3, 0], opacity: 1 }
                            : { x: 0, opacity: 1, y: [0, -2, 0] }
                      }
                      transition={{ duration: 0.35 }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={currentOrder?.character?.sprite || "/sprites/kaiten/cust-shiba.png"}
                        alt={currentOrder?.character?.name || "Customer"}
                        style={{
                          ...PIXEL_IMG_STYLE,
                          width: "86px",
                          height: "86px",
                          objectFit: "contain",
                          filter: currentOrder?.isVip
                            ? "drop-shadow(0 0 12px rgba(251,191,36,0.85))"
                            : "drop-shadow(0 4px 10px rgba(0,0,0,0.75))",
                        }}
                      />
                    </motion.div>
                  </div>

                  {/* CONVEYOR BELT TRACK WITH REAL SUSHI & BIN SPRITES */}
                  <div
                    style={{
                      position: "relative",
                      zIndex: 3,
                      height: "52px",
                      borderRadius: "12px",
                      background: "rgba(34,22,16,0.95)",
                      borderTop: "3px solid #b45309",
                      borderBottom: "3px solid #78350f",
                      overflow: "hidden",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "0 12px",
                    }}
                  >
                    <motion.div
                      animate={{ x: [0, 32] }}
                      transition={{ repeat: Infinity, duration: feverActive ? 0.42 : 0.85, ease: "linear" }}
                      style={{
                        position: "absolute",
                        inset: "0 -32px",
                        backgroundImage:
                          "repeating-linear-gradient(90deg, rgba(251,191,36,0.16) 0px, rgba(251,191,36,0.16) 10px, transparent 10px, transparent 32px)",
                        pointerEvents: "none",
                      }}
                    />

                    {currentOrder && (
                      <motion.div
                        key={currentOrder.id}
                        initial={{ scale: 0.6, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        style={{ position: "relative", zIndex: 2, marginLeft: "14%" }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={activeSushiSprite}
                          alt="Sushi plate"
                          style={{ ...PIXEL_IMG_STYLE, width: "48px", height: "48px", objectFit: "contain" }}
                        />
                      </motion.div>
                    )}

                    <AnimatePresence>
                      {flyingPlates.map((plate) => (
                        <motion.div
                          key={plate.id}
                          initial={{ left: "22%", top: "50%", y: "-50%", scale: 1, opacity: 1 }}
                          animate={
                            plate.outcome === "served"
                              ? { left: "86%", top: "50%", y: "-50%", scale: 0.95, opacity: 0.08 }
                              : { left: "66%", top: "145%", y: "-50%", rotate: 40, scale: 0.8, opacity: 0 }
                          }
                          transition={{ duration: 0.58, ease: "easeInOut" }}
                          style={{ position: "absolute", zIndex: 5, pointerEvents: "none" }}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={plate.sprite}
                            alt=""
                            style={{ ...PIXEL_IMG_STYLE, width: "50px", height: "50px", objectFit: "contain" }}
                          />
                        </motion.div>
                      ))}
                    </AnimatePresence>

                    <div style={{ position: "relative", zIndex: 2, marginLeft: "auto" }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src="/sprites/kaiten/trash-bin.png"
                        alt="Bin"
                        style={{ ...PIXEL_IMG_STYLE, width: "38px", height: "38px", objectFit: "contain" }}
                      />
                    </div>
                  </div>
                </motion.div>

                {/* TACTICAL BOOST BAR */}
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
                      opacity: boostStock.tea > 0 ? 1 : 0.35,
                      cursor: "pointer",
                    }}
                  >
                    <Coffee size={15} /> {boostStock.tea}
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
                      opacity: boostStock.wasabi > 0 ? 1 : 0.35,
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
                      opacity: boostStock.hint > 0 && !hintRevealed ? 1 : 0.35,
                      cursor: "pointer",
                    }}
                  >
                    <Lightbulb size={15} /> {boostStock.hint}
                  </button>
                </div>

                {/* LEARNING FEEDBACK STRIP */}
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
                          feedback.kind === "hit" ? "rgba(16,185,129,0.16)" : "rgba(225,29,72,0.18)",
                        border: `1px solid ${
                          feedback.kind === "hit" ? "rgba(52,211,153,0.35)" : "rgba(244,63,94,0.4)"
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
                            <div style={{ fontSize: "12px", color: "#e2e8f0" }}>{feedback.meaning}</div>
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

                {/* INTERACTION AREA: 4-Plate Choice (Clue/Cloze/Meaning) OR Type OR Voice */}
                {isChoiceOrder ? (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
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
                          border: "1px solid rgba(255,255,255,0.18)",
                          background: "rgba(255,255,255,0.09)",
                          color: "#f8fafc",
                          fontSize: currentOrder.orderType === "choice" ? "13.5px" : "18px",
                          fontWeight: 800,
                          lineHeight: 1.3,
                          cursor: "pointer",
                          textAlign: "center",
                        }}
                      >
                        {ch.label}
                      </button>
                    ))}
                  </div>
                ) : inputMode === "type" ? (
                  <form onSubmit={handleSubmit} style={{ display: "flex", gap: "8px" }}>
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
                  <div style={{ display: "grid", gap: "8px" }}>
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
              /* SHIFT SUMMARY SCREEN */
              <div style={{ display: "grid", gap: "14px", marginTop: "10px" }}>
                {leveledUpTo && (
                  <motion.div
                    initial={{ scale: 0.85, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    style={{
                      padding: "14px",
                      borderRadius: "18px",
                      background: "linear-gradient(135deg, rgba(245,158,11,0.3), rgba(225,29,72,0.28))",
                      border: "2px solid #f59e0b",
                      textAlign: "center",
                    }}
                  >
                    <div style={{ fontSize: "11px", fontWeight: 900, color: "#fde047", letterSpacing: "0.08em" }}>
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
                    <div style={{ fontSize: "24px", fontWeight: 900 }}>¥{score.toLocaleString()}</div>
                    <div style={{ fontSize: "12px", color: "#94a3b8" }}>
                      +{runXp} XP · {accuracy}% accuracy · Best ×{bestCombo}
                    </div>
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
                        MISSED WORDS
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
                            fontSize: "13px",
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

      {/* KAITEN SHOP BOTTOM SHEET */}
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
                  <ShoppingBag size={17} color="#f59e0b" /> Kaiten Shop · ¥{(save?.yen || 0).toLocaleString()}
                </h3>
                <button type="button" className={styles.iconBtn} onClick={() => setShopOpen(false)}>
                  <X size={18} />
                </button>
              </div>

              <div className={styles.list}>
                {KAITEN_UPGRADES.map((upg) => {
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
