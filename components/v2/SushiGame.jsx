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
  Heart,
  HelpCircle,
  Keyboard,
  Lightbulb,
  Loader2,
  MessageSquareQuote,
  Mic,
  Music,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Square,
  Star,
  Timer,
  Trophy,
  Volume2,
  VolumeX,
  X,
  Zap,
} from "lucide-react";
import { readLocalJson, writeLocalJson } from "@/lib/kotonohaSrs";
import { convertRomajiLive, finalizeRomaji } from "@/lib/romajiToKana";
import {
  KAITEN_CHARACTERS,
  KAITEN_UPGRADES,
  KAITEN_VOCAB,
  getKaitenRankForXp,
} from "@/data/kaitenVocab";
import { speakCharacterLine, stopCharacterVoice } from "@/lib/kaitenVoice";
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
import KaitenCanvas from "./KaitenCanvas";
import styles from "./Kotonoha.module.css";

const BASE_ORDER_TIME_MS = 16000;
const CIRCUIT_GOAL_PLATES = 10;

const DEFAULT_SAVE = {
  xp: 0,
  yen: 0,
  bestScore: 0,
  totalServed: 0,
  shiftsCompleted: 0,
  starRating: 1.0,
  friendship: {}, // { [charId]: points } -> 1 heart per 5 served (max 5 hearts)
  dailyDate: "",
  dailyServed: 0,
  dailyMaxCombo: 0,
  dailyVipServed: 0,
  dailyClaimed: {},
  missed: {},
  mastered: {},
  upgrades: { knife: 0, kettle: 0, cat: 0, belt: 0 },
};

function getHeartLevel(points = 0) {
  return Math.min(5, Math.floor(Number(points || 0) / 5) + 1);
}

function getTodayIso() {
  return new Date().toISOString().slice(0, 10);
}

function normalizeJp(str = "") {
  return String(str || "")
    .normalize("NFKC")
    .trim()
    .replace(/[。、！？\s・ー]/g, "");
}

function getUpgradeCost(upg, level) {
  return Math.round(upg.baseCost * Math.pow(1.6, level));
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = String(reader.result || "");
      const idx = dataUrl.indexOf(",");
      resolve(idx >= 0 ? dataUrl.slice(idx + 1) : "");
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

const PIXEL_STYLE = {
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

  // Track exact iOS visualViewport so the mobile keyboard NEVER pushes the game off-screen!
  const [viewport, setViewport] = useState({ width: 390, height: 844, offsetTop: 0 });
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const syncViewport = () => {
      const vv = window.visualViewport;
      setViewport({
        width: Math.round(vv?.width || window.innerWidth),
        height: Math.round(vv?.height || window.innerHeight),
        offsetTop: Math.round(vv?.offsetTop || 0),
      });
    };
    syncViewport();
    window.visualViewport?.addEventListener("resize", syncViewport);
    window.visualViewport?.addEventListener("scroll", syncViewport);
    window.addEventListener("resize", syncViewport);
    return () => {
      window.visualViewport?.removeEventListener("resize", syncViewport);
      window.visualViewport?.removeEventListener("scroll", syncViewport);
      window.removeEventListener("resize", syncViewport);
    };
  }, []);

  const isLandscape = viewport.width > viewport.height && viewport.width >= 540;
  const isKeyboardCompact = !isLandscape && viewport.height < 560;

  // Lazy-loaded 4,400+ JLPT N5-N1 dictionary
  const [extendedDict, setExtendedDict] = useState([]);
  useEffect(() => {
    let active = true;
    fetch("/data/kaiten-dict.json")
      .then((res) => (res.ok ? res.json() : []))
      .then((rows) => {
        if (!active || !Array.isArray(rows)) return;
        setExtendedDict(
          rows.map(([tier, word, reading, meaning]) => ({
            tier,
            word,
            reading,
            meaning,
            clue: "",
            cloze: "",
          })),
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const [gameMode, setGameMode] = useState(circuitMode ? "circuit" : "rush");
  const [inputMode, setInputMode] = useState("type");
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

  // Active Order, Stardew Dialogue Typewriter & Canvas Event Signal
  const [currentOrder, setCurrentOrder] = useState(null);
  const [orderProgress, setOrderProgress] = useState(100);
  const [inputValue, setInputValue] = useState("");
  const [hintRevealed, setHintRevealed] = useState(false);
  const [characterLine, setCharacterLine] = useState("");
  const [typedLine, setTypedLine] = useState("");
  const [isTalking, setIsTalking] = useState(false);
  const [portraitEating, setPortraitEating] = useState(false);
  const [canvasEvent, setCanvasEvent] = useState(null);

  // Fever & Boosts
  const [feverGauge, setFeverGauge] = useState(0);
  const [feverActive, setFeverActive] = useState(false);
  const [wasabiCharges, setWasabiCharges] = useState(0);
  const [boostStock, setBoostStock] = useState({ tea: 2, wasabi: 1, hint: 3 });

  // Feedback & OpenRouter Voice Recording
  const [feedback, setFeedback] = useState(null);
  const [voiceState, setVoiceState] = useState("idle"); // "idle" | "recording" | "transcribing"
  const [voiceHeard, setVoiceHeard] = useState("");

  const inputRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const recordStopTimerRef = useRef(null);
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

  // Stardew-style typewriter effect for character dialogue!
  useEffect(() => {
    if (!characterLine) {
      setTypedLine("");
      setIsTalking(false);
      return undefined;
    }
    setTypedLine("");
    setIsTalking(true);
    let idx = 0;
    const id = window.setInterval(() => {
      idx += 1;
      setTypedLine(characterLine.slice(0, idx));
      if (idx >= characterLine.length) {
        window.clearInterval(id);
        window.setTimeout(() => setIsTalking(false), 300);
      }
    }, 34);
    return () => window.clearInterval(id);
  }, [characterLine]);

  const rankInfo = useMemo(() => getKaitenRankForXp(save?.xp || 0), [save?.xp]);
  const unlockedTier = rankInfo.current.tier || 1;

  const { wordPool, sentencePool } = useMemo(() => {
    const merged = new Map();
    for (const item of extendedDict) {
      if (item.tier <= unlockedTier) merged.set(item.word, item);
    }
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
    const all = [...merged.values()];
    const withSentences = all.filter((w) => w.clue || w.cloze);
    return { wordPool: all, sentencePool: withSentences.length ? withSentences : KAITEN_VOCAB };
  }, [extendedDict, unlockedTier, vocabDeck]);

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
      if (next) stopCharacterVoice();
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

  const stopRecording = useCallback(() => {
    window.clearTimeout(recordStopTimerRef.current);
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
    } catch {}
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
  }, []);

  const pickNextOrder = useCallback(
    (avoidWord = "", playGreet = true) => {
      const roll = Math.random();
      const orderType =
        roll < 0.16
          ? "clue"
          : roll < 0.32
            ? "cloze"
            : roll < 0.46
              ? "choice"
              : roll < 0.62
                ? "audio"
                : "read";

      const missedMap = saveRef.current?.missed || {};
      const sourcePool = orderType === "clue" || orderType === "cloze" ? sentencePool : wordPool;

      const missedKeys = Object.keys(missedMap).filter((w) => w !== avoidWord);
      let chosen = null;
      if (missedKeys.length && Math.random() < 0.3) {
        const targetWord = pickRandom(missedKeys);
        chosen = sourcePool.find((w) => w.word === targetWord) || null;
      }
      if (!chosen) {
        for (let tries = 0; tries < 6; tries += 1) {
          const cand = pickRandom(sourcePool);
          if (cand && cand.word !== avoidWord) {
            chosen = cand;
            break;
          }
        }
      }
      if (!chosen) chosen = KAITEN_VOCAB[0];

      const catLv = Number(upgradesRef.current?.cat || 0);
      const isVip = Math.random() < 0.14 + catLv * 0.035;
      const regularChars = KAITEN_CHARACTERS.filter((c) => !c.isVip);
      const vipChar = KAITEN_CHARACTERS.find((c) => c.isVip) || KAITEN_CHARACTERS[0];
      const character = isVip ? vipChar : pickRandom(regularChars);

      let choices = [];
      if (orderType === "choice" || orderType === "clue" || orderType === "cloze") {
        const distractors = [];
        for (let tries = 0; tries < 30 && distractors.length < 3; tries += 1) {
          const d = pickRandom(wordPool);
          if (
            d &&
            d.word !== chosen.word &&
            d.meaning !== chosen.meaning &&
            !distractors.some((x) => x.word === d.word)
          ) {
            distractors.push(d);
          }
        }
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
      setPortraitEating(false);

      if (!sfxOff) {
        if (orderType === "audio") {
          window.setTimeout(() => void speakCharacterLine(chosen.word, character.id, { muted: sfxOff }), 180);
        } else if (orderType === "clue" && chosen.clue) {
          window.setTimeout(() => void speakCharacterLine(chosen.clue, character.id, { muted: sfxOff }), 180);
        } else if (playGreet && isVip) {
          window.setTimeout(() => void speakCharacterLine(character.greet, character.id, { muted: sfxOff }), 220);
        }
      }

      return {
        ...chosen,
        id: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        orderType,
        isVip,
        character,
        choices,
        sushiIndex: Math.floor(Math.random() * 6),
      };
    },
    [sentencePool, sfxOff, wordPool],
  );

  const getOrderDurationMs = useCallback(
    (order) => {
      const kettleLv = Number(upgradesRef.current?.kettle || 0);
      let ms = BASE_ORDER_TIME_MS + kettleLv * 1600;
      if (order?.orderType === "clue" || order?.orderType === "cloze") ms += 2800;
      if (order?.isVip) ms *= 0.88;
      if (feverActive) ms *= 1.35;
      return ms;
    },
    [feverActive],
  );

  const finishGame = useCallback(() => {
    setStatus("gameover");
    stopIzakayaBgm();
    stopCharacterVoice();
    stopRecording();
    setBgmFever(false);
    window.clearTimeout(feverTimerRef.current);
    setFeverActive(false);
    setVoiceState("idle");
    persistSave((prev) => ({
      ...prev,
      shiftsCompleted: (prev.shiftsCompleted || 0) + 1,
    }));
    const elapsedSec = Math.round((Date.now() - sessionStartRef.current) / 1000);
    if (elapsedSec >= 15) {
      onBankSeconds?.(elapsedSec);
    }
  }, [onBankSeconds, persistSave, stopRecording]);

  const handleSpoil = useCallback(
    (order) => {
      if (!order) return;
      playSpoilSfx();
      const sadLine = pickRandom(order.character?.sadLines || ["うっ…"]);
      setCharacterLine(sadLine);
      setPortraitEating(false);
      if (!sfxOff) {
        void speakCharacterLine(order.word, "word", { muted: sfxOff });
      }

      setCanvasEvent({
        id: `ev_${Date.now()}`,
        type: "spoil",
        sushiIndex: order.sushiIndex,
        isVip: order.isVip,
      });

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

      const next = pickNextOrder(order.word, false);
      setCurrentOrder(next);
      orderStartedAtRef.current = performance.now();
      setOrderProgress(100);
      setInputValue("");
      setVoiceHeard("");
    },
    [persistSave, pickNextOrder, sfxOff],
  );

  const handleServe = useCallback(
    (order) => {
      if (!order) return;
      const nextCombo = combo + 1;
      playServeChime(nextCombo);

      const knifeLv = Number(upgradesRef.current?.knife || 0);
      const beltLv = Number(upgradesRef.current?.belt || 0);
      const catLv = Number(upgradesRef.current?.cat || 0);

      const charId = order.character?.id || "shiba";
      const heartLv = getHeartLevel(saveRef.current?.friendship?.[charId] || 0);
      const heartMult = 1 + (heartLv - 1) * 0.1;

      const baseYen = 160 + Math.min(360, combo * 45);
      const vipMult = order.isVip ? 3 : 1;
      const feverMult = feverActive ? 2 : 1;
      const wasabiMult = wasabiCharges > 0 ? 2 : 1;
      const knifeMult = 1 + knifeLv * 0.2;
      const beltMult = 1 + beltLv * 0.2;

      const earnedYen = Math.round(baseYen * vipMult * feverMult * wasabiMult * knifeMult * heartMult);
      const earnedXp = Math.round((30 + Math.min(45, combo * 5)) * vipMult * feverMult * beltMult);

      if (wasabiCharges > 0) setWasabiCharges((c) => Math.max(0, c - 1));

      // Trigger real 60fps Canvas sushi delivery + eating + coin particles!
      setCanvasEvent({
        id: `ev_${Date.now()}`,
        type: "serve",
        sushiIndex: order.sushiIndex,
        isVip: order.isVip,
        text: `${order.isVip ? "VIP " : ""}+¥${earnedYen}`,
      });

      const happyLine = pickRandom(order.character?.happyLines || ["うまい！"]);
      setCharacterLine(happyLine);
      setPortraitEating(true);

      // Keep audio snappy: always pronounce the word cleanly; full character reaction ONLY on VIP or ×5/×10/×15 combo!
      if (!sfxOff) {
        const speakFullReaction = order.isVip || nextCombo % 5 === 0;
        const lineToSpeak = speakFullReaction ? `${order.word}！${happyLine}` : order.word;
        void speakCharacterLine(lineToSpeak, speakFullReaction ? charId : "word", { muted: sfxOff });
      }

      if (!feverActive) {
        const gain = 20 + catLv * 3 + (order.isVip ? 15 : 0);
        setFeverGauge((prev) => {
          const nextG = prev + gain;
          if (nextG >= 100) {
            playFeverFanfare();
            setFeverActive(true);
            setBgmFever(true);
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
      }

      persistSave((prev) => {
        const today = getTodayIso();
        const sameDay = prev.dailyDate === today;
        const nextDailyServed = (sameDay ? prev.dailyServed || 0 : 0) + 1;
        const nextDailyCombo = Math.max(sameDay ? prev.dailyMaxCombo || 0 : 0, nextCombo);
        const nextDailyVip = (sameDay ? prev.dailyVipServed || 0 : 0) + (order.isVip ? 1 : 0);
        const nextClaimed = sameDay ? { ...(prev.dailyClaimed || {}) } : {};

        let bountyYen = 0;
        let bountyXp = 0;
        if (nextDailyServed >= 10 && !nextClaimed.serve10) {
          nextClaimed.serve10 = true;
          bountyYen += 500;
          bountyXp += 80;
        }
        if (nextDailyCombo >= 5 && !nextClaimed.combo5) {
          nextClaimed.combo5 = true;
          bountyYen += 600;
          bountyXp += 100;
        }
        if (nextDailyVip >= 1 && !nextClaimed.vip1) {
          nextClaimed.vip1 = true;
          bountyYen += 800;
          bountyXp += 120;
        }

        const nextMissed = { ...(prev.missed || {}) };
        if (nextMissed[order.word]) {
          nextMissed[order.word] = Math.max(0, nextMissed[order.word] - 1);
          if (nextMissed[order.word] === 0) delete nextMissed[order.word];
        }
        const nextFriendship = {
          ...(prev.friendship || {}),
          [charId]: (prev.friendship?.[charId] || 0) + (order.isVip ? 2 : 1),
        };
        const nextStar = Math.min(5.0, Math.round(((prev.starRating || 1.0) + (order.isVip ? 0.08 : 0.02)) * 100) / 100);
        return {
          ...prev,
          xp: (prev.xp || 0) + earnedXp + bountyXp,
          yen: (prev.yen || 0) + earnedYen + bountyYen,
          bestScore: Math.max(prev.bestScore || 0, nextScore),
          totalServed: (prev.totalServed || 0) + 1,
          starRating: nextStar,
          friendship: nextFriendship,
          dailyDate: today,
          dailyServed: nextDailyServed,
          dailyMaxCombo: nextDailyCombo,
          dailyVipServed: nextDailyVip,
          dailyClaimed: nextClaimed,
          missed: nextMissed,
          mastered: {
            ...(prev.mastered || {}),
            [order.word]: (prev.mastered?.[order.word] || 0) + 1,
          },
        };
      });

      if (gameMode === "circuit" && nextServed >= CIRCUIT_GOAL_PLATES) {
        window.setTimeout(() => finishGame(), 700);
        return;
      }

      const next = pickNextOrder(order.word, false);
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
      wasabiCharges,
    ],
  );

  // RELIABLE HANDS-FREE VOICE INPUT via MediaRecorder + OpenRouter Gemini Flash Audio!
  const handleToggleVoiceRecord = useCallback(async () => {
    if (!currentOrder || status !== "playing") return;

    if (voiceState === "recording") {
      stopRecording();
      return;
    }
    if (voiceState === "transcribing") return;

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      onNotify?.("Microphone recording not supported on this browser");
      setInputMode("type");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/mp4")
          ? "audio/mp4"
          : "";
      const format = mimeType.includes("mp4") ? "mp4" : "webm";
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      const chunks = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const capturedOrder = currentOrder;
      recorder.onstop = async () => {
        setVoiceState("transcribing");
        try {
          const blob = new Blob(chunks, { type: mimeType || "audio/webm" });
          const audioBase64 = await blobToBase64(blob);
          const res = await fetch("/api/japanese/transcribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              audioBase64,
              format,
              expectedWord: capturedOrder.word,
              expectedReading: capturedOrder.reading,
            }),
          });
          const data = await res.json().catch(() => ({}));
          const heardRaw = data?.hiragana || data?.transcript || "";
          setVoiceHeard(heardRaw);

          const normHeard = normalizeJp(heardRaw);
          const normT = normalizeJp(data?.transcript || "");
          const targetWord = normalizeJp(capturedOrder.word);
          const targetReading = normalizeJp(capturedOrder.reading);

          const matched =
            Boolean(normHeard) &&
            (normHeard === targetReading ||
              normHeard === targetWord ||
              normT === targetWord ||
              normT === targetReading ||
              normHeard.includes(targetReading) ||
              normT.includes(targetWord));

          if (matched) handleServe(capturedOrder);
          else handleSpoil(capturedOrder);
        } catch {
          onNotify?.("Could not hear clearly — try again");
        } finally {
          setVoiceState("idle");
        }
      };

      setVoiceState("recording");
      setVoiceHeard("");
      recorder.start();

      // Auto-stop after 3.2s so hands-free is super snappy!
      recordStopTimerRef.current = window.setTimeout(() => {
        stopRecording();
      }, 3200);
    } catch {
      setVoiceState("idle");
      onNotify?.("Allow microphone access to speak Japanese");
    }
  }, [currentOrder, handleServe, handleSpoil, onNotify, status, stopRecording, voiceState]);

  function useTeaBoost() {
    if (boostStock.tea <= 0 || !currentOrder) return;
    playBoostSfx();
    setBoostStock((b) => ({ ...b, tea: b.tea - 1 }));
    orderStartedAtRef.current = performance.now();
    setOrderProgress(100);
  }

  function useWasabiBoost() {
    if (boostStock.wasabi <= 0) return;
    playBoostSfx();
    setBoostStock((b) => ({ ...b, wasabi: b.wasabi - 1 }));
    setWasabiCharges((c) => c + 3);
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

  function startGame() {
    unlockAudio();
    playVipBell();
    if (!bgmOff) startIzakayaBgm();
    if (!sfxOff) {
      void speakCharacterLine("いらっしゃいませ！", "chef", { muted: sfxOff });
    }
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
    setPortraitEating(false);
    const first = pickNextOrder("", false);
    setCurrentOrder(first);
    orderStartedAtRef.current = performance.now();
    sessionStartRef.current = Date.now();
    setOrderProgress(100);
    setStatus("playing");
  }

  function exitFullscreen() {
    stopIzakayaBgm();
    stopCharacterVoice();
    stopRecording();
    setBgmFever(false);
    window.clearTimeout(feverTimerRef.current);
    setFeverActive(false);
    setStatus("idle");
  }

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

  useEffect(() => {
    if (status !== "playing" || !currentOrder) return undefined;
    const duration = getOrderDurationMs(currentOrder);
    const id = window.setInterval(() => {
      // Pause fuse while transcribing user's voice!
      if (voiceState === "transcribing") return;
      const elapsed = performance.now() - orderStartedAtRef.current;
      const pct = Math.max(0, 100 - (elapsed / duration) * 100);
      setOrderProgress(pct);
      if (elapsed >= duration) {
        handleSpoil(currentOrder);
      }
    }, 80);
    return () => window.clearInterval(id);
  }, [currentOrder, getOrderDurationMs, handleSpoil, status, voiceState]);

  useEffect(
    () => () => {
      stopIzakayaBgm();
      stopCharacterVoice();
      stopRecording();
      window.clearTimeout(feverTimerRef.current);
    },
    [stopRecording],
  );

  function handleInputChange(e) {
    const converted = convertRomajiLive(e.target.value);
    setInputValue(converted);
    if (!currentOrder || status !== "playing") return;
    const norm = normalizeJp(finalizeRomaji(converted));
    if (norm === normalizeJp(currentOrder.word) || norm === normalizeJp(currentOrder.reading)) {
      handleServe(currentOrder);
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (!currentOrder || status !== "playing") return;
    const norm = normalizeJp(finalizeRomaji(inputValue));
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

  const isChoiceOrder =
    currentOrder?.orderType === "choice" ||
    currentOrder?.orderType === "clue" ||
    currentOrder?.orderType === "cloze";

  const portraitSrc =
    portraitEating && currentOrder?.character?.eatSprite
      ? currentOrder.character.eatSprite
      : currentOrder?.character?.sprite || "/sprites/kaiten/cust-shiba.png";

  return (
    <>
      {/* LAUNCH CARD: LIVE 60FPS ANIMATED SIMULATION PREVIEW — TAP ANYWHERE TO PLAY */}
      <section className={styles.card} style={{ display: "grid", gap: "10px", padding: "12px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
            <span className={`${styles.badge} ${styles.badgeAccent}`}>
              <Crown size={12} /> Lv.{rankInfo.current.level} {rankInfo.current.jp}
            </span>
            <span className={styles.badge} style={{ color: "#d97706" }}>
              <Coins size={12} /> ¥{(save?.yen || 0).toLocaleString()}
            </span>
            <span className={styles.badge} style={{ color: "#eab308" }}>
              <Star size={11} fill="#eab308" /> {(save?.starRating || 1.0).toFixed(1)}
            </span>
            <span className={styles.badge}>Night #{(save?.shiftsCompleted || 0) + 1}</span>
          </div>

          <div style={{ display: "flex", gap: "5px" }}>
            <button
              type="button"
              className={styles.iconBtn}
              style={{ width: "33px", height: "33px" }}
              onClick={() => setShopOpen(true)}
              aria-label="Shop"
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

        {/* LIVING 60FPS CANVAS SCENE CARD — TAP TO LAUNCH FULLSCREEN */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.985 }}
          onClick={startGame}
          aria-label="Play Kaiten Kotoba"
          style={{
            position: "relative",
            width: "100%",
            aspectRatio: "16 / 12",
            borderRadius: "20px",
            border: "2px solid #5c3a21",
            overflow: "hidden",
            cursor: "pointer",
            padding: 0,
            background: "#16101a",
            boxShadow: "0 14px 32px rgba(0,0,0,0.34)",
          }}
        >
          <KaitenCanvas activeCharId="shiba" isPlaying={false} upgrades={save?.upgrades} />
          {/* Bilingual JP + EN Pixel Logo floating over top of live simulation */}
          <motion.div
            animate={{ y: [0, -4, 0] }}
            transition={{ repeat: Infinity, duration: 3, ease: "easeInOut" }}
            style={{
              position: "absolute",
              top: "8px",
              left: 0,
              right: 0,
              display: "flex",
              justifyContent: "center",
              pointerEvents: "none",
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/sprites/kaiten/logo-bilingual.png"
              alt="回転ことば KAITEN KOTOBA"
              style={{
                ...PIXEL_STYLE,
                width: "215px",
                height: "auto",
                filter: "drop-shadow(0 6px 14px rgba(0,0,0,0.85))",
              }}
            />
          </motion.div>
        </motion.button>

        {/* Daily Bounties Strip (3 nightly goals with auto-claimed ¥ & XP!) */}
        {(() => {
          const isToday = save?.dailyDate === getTodayIso();
          const dServed = isToday ? save?.dailyServed || 0 : 0;
          const dCombo = isToday ? save?.dailyMaxCombo || 0 : 0;
          const dVip = isToday ? save?.dailyVipServed || 0 : 0;
          const bounties = [
            { id: "serve10", label: `${Math.min(10, dServed)}/10 Plates`, done: dServed >= 10 },
            { id: "combo5", label: `×${Math.min(5, dCombo)}/5 Combo`, done: dCombo >= 5 },
            { id: "vip1", label: `${Math.min(1, dVip)}/1 VIP`, done: dVip >= 1 },
          ];
          return (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "6px" }}>
              {bounties.map((b) => (
                <div
                  key={b.id}
                  style={{
                    padding: "6px 8px",
                    borderRadius: "10px",
                    background: b.done ? "var(--k-emerald-soft)" : "var(--k-surface-soft)",
                    border: `1px solid ${b.done ? "rgba(5,150,105,0.35)" : "transparent"}`,
                    fontSize: "11px",
                    fontWeight: 800,
                    color: b.done ? "var(--k-emerald)" : "var(--k-text-muted)",
                    textAlign: "center",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "4px",
                  }}
                >
                  {b.done && <Check size={12} />} {b.label}
                </div>
              ))}
            </div>
          );
        })()}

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

      {/* FULLSCREEN GAME LOCKED TO EXACT iOS visualViewport (NEVER PUSHED OFF-SCREEN BY KEYBOARD!) */}
      <AnimatePresence>
        {status !== "idle" && (
          <motion.div
            key="kaiten-viewport-locked"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            style={{
              position: "fixed",
              top: `${viewport.offsetTop}px`,
              left: 0,
              width: `${viewport.width}px`,
              height: `${viewport.height}px`,
              zIndex: 150,
              overflow: "hidden",
              background: "#120c14",
              color: "#f8fafc",
              display: "flex",
              flexDirection: isLandscape ? "row" : "column",
            }}
          >
            {/* REGION 1: LIVE 60FPS CANVAS SUSHI BAR SIMULATION (ALWAYS VISIBLE!) */}
            <div
              style={{
                position: "relative",
                flex: isLandscape ? "1.35 1 0%" : isKeyboardCompact ? "1.05 1 0%" : "1.2 1 0%",
                minHeight: isLandscape ? "100%" : "150px",
                overflow: "hidden",
                borderBottom: isLandscape ? "none" : "2px solid #5c3a21",
                borderRight: isLandscape ? "2px solid #5c3a21" : "none",
              }}
            >
              <KaitenCanvas
                activeCharId={currentOrder?.character?.id || "shiba"}
                orderProgress={orderProgress}
                feverActive={feverActive}
                isPlaying={status === "playing"}
                upgrades={save?.upgrades}
                eventSignal={canvasEvent}
              />

              {/* Floating Top HUD Overlay inside Canvas */}
              <div
                style={{
                  position: "absolute",
                  top: "max(8px, env(safe-area-inset-top))",
                  left: "10px",
                  right: "10px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "6px",
                  zIndex: 5,
                }}
              >
                <button
                  type="button"
                  onClick={exitFullscreen}
                  aria-label="Exit"
                  style={{
                    width: "34px",
                    height: "34px",
                    borderRadius: "999px",
                    border: "1px solid rgba(255,255,255,0.22)",
                    background: "rgba(15,23,42,0.72)",
                    backdropFilter: "blur(6px)",
                    color: "#f8fafc",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                  }}
                >
                  <X size={17} />
                </button>

                <div
                  style={{
                    padding: "5px 11px",
                    borderRadius: "999px",
                    background: "rgba(15,23,42,0.78)",
                    border: feverActive ? "1.5px solid #fde047" : "1px solid rgba(251,191,36,0.3)",
                    display: "flex",
                    alignItems: "center",
                    gap: "9px",
                    fontWeight: 900,
                    fontSize: "12.5px",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  <span style={{ color: "#fbbf24", display: "inline-flex", alignItems: "center", gap: "3px" }}>
                    <Coins size={13} /> ¥{score.toLocaleString()}
                  </span>
                  {combo >= 2 && (
                    <span style={{ color: "#fb7185", display: "inline-flex", alignItems: "center", gap: "2px" }}>
                      <Flame size={13} /> ×{combo}
                    </span>
                  )}
                  <span style={{ color: "#e2e8f0", display: "inline-flex", alignItems: "center", gap: "3px" }}>
                    <Timer size={12} />
                    {gameMode === "circuit"
                      ? `${servedCount}/${CIRCUIT_GOAL_PLATES}`
                      : gameMode === "rush"
                        ? `${timeLeft}s`
                        : servedCount}
                  </span>
                </div>

                <div style={{ display: "flex", gap: "5px" }}>
                  <button
                    type="button"
                    onClick={toggleBgm}
                    aria-label="Toggle music"
                    style={{
                      width: "32px",
                      height: "32px",
                      borderRadius: "999px",
                      border: "1px solid rgba(255,255,255,0.2)",
                      background: bgmOff ? "rgba(15,23,42,0.6)" : "rgba(245,158,11,0.32)",
                      color: bgmOff ? "#64748b" : "#fde047",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: "pointer",
                    }}
                  >
                    <Music size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={toggleSfx}
                    aria-label="Toggle voice and SFX"
                    style={{
                      width: "32px",
                      height: "32px",
                      borderRadius: "999px",
                      border: "1px solid rgba(255,255,255,0.2)",
                      background: "rgba(15,23,42,0.72)",
                      color: sfxOff ? "#64748b" : "#f8fafc",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: "pointer",
                    }}
                  >
                    {sfxOff ? <VolumeX size={14} /> : <Volume2 size={14} />}
                  </button>
                </div>
              </div>

              {/* Thin Fever Bar along Bottom Edge of Canvas */}
              <div
                style={{
                  position: "absolute",
                  bottom: 0,
                  left: 0,
                  right: 0,
                  height: "4px",
                  background: "rgba(0,0,0,0.45)",
                }}
              >
                <div
                  style={{
                    height: "100%",
                    width: `${feverActive ? 100 : feverGauge}%`,
                    background: feverActive
                      ? "linear-gradient(90deg, #fde047, #f59e0b, #fb7185)"
                      : "linear-gradient(90deg, #f59e0b, #fb7185)",
                    transition: "width 220ms ease",
                  }}
                />
              </div>
            </div>

            {/* REGION 2: STARDEW DIALOGUE PORTRAIT + ORDER + CONTROLS (ALWAYS FITS ABOVE KEYBOARD!) */}
            <div
              style={{
                flex: isLandscape ? "1 1 0%" : "0 0 auto",
                background: "linear-gradient(180deg, #1b131d 0%, #110c14 100%)",
                padding: isKeyboardCompact
                  ? "8px 10px 8px"
                  : "10px 12px max(12px, env(safe-area-inset-bottom))",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                gap: isKeyboardCompact ? "6px" : "8px",
                overflowY: "auto",
              }}
            >
              {status === "playing" ? (
                <>
                  {/* STARDEW-STYLE PORTRAIT DIALOGUE BAR (Compact when keyboard is open!) */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                      padding: isKeyboardCompact ? "6px 8px" : "8px 10px",
                      borderRadius: "14px",
                      background: "#261a22",
                      border: currentOrder?.isVip ? "2px solid #f59e0b" : "1.5px solid #5c3a21",
                    }}
                  >
                    <motion.div
                      animate={
                        isTalking
                          ? { y: [0, -2.5, 0], scaleY: [1, 1.04, 0.97, 1] }
                          : { y: 0, scaleY: 1 }
                      }
                      transition={{ repeat: isTalking ? Infinity : 0, duration: 0.22 }}
                      style={{
                        width: isKeyboardCompact ? "44px" : "56px",
                        height: isKeyboardCompact ? "44px" : "56px",
                        borderRadius: "10px",
                        background: "#140e16",
                        border: "1.5px solid #92400e",
                        overflow: "hidden",
                        flexShrink: 0,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={portraitSrc}
                        alt={currentOrder?.character?.name || "Guest"}
                        style={{ ...PIXEL_STYLE, width: "100%", height: "100%", objectFit: "contain" }}
                      />
                    </motion.div>

                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                        <span style={{ fontSize: "11px", fontWeight: 900, color: "#fbbf24", display: "inline-flex", alignItems: "center", gap: "4px" }}>
                          {currentOrder?.isVip && <Crown size={11} />}
                          {currentOrder?.character?.jpName}
                          <span style={{ color: "#fb7185", display: "inline-flex", alignItems: "center", gap: "2px", fontSize: "10.5px" }}>
                            <Heart size={10} fill="#fb7185" />
                            {getHeartLevel(save?.friendship?.[currentOrder?.character?.id] || 0)}
                          </span>
                        </span>
                        {feedback && (
                          <span
                            style={{
                              fontSize: "11px",
                              fontWeight: 800,
                              color: feedback.kind === "hit" ? "#6ee7b7" : "#fda4af",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {feedback.kind === "hit"
                              ? `✓ ${feedback.word} (${feedback.meaning})`
                              : `${feedback.word}（${feedback.reading}）${feedback.meaning}`}
                          </span>
                        )}
                      </div>
                      <div
                        style={{
                          fontSize: isKeyboardCompact ? "12px" : "13px",
                          fontWeight: 700,
                          color: "#fef3c7",
                          marginTop: "2px",
                          lineHeight: 1.35,
                        }}
                      >
                        「{typedLine || characterLine}」
                      </div>
                    </div>
                  </div>

                  {/* ORDER TARGET CARD */}
                  {currentOrder && (
                    <div
                      style={{
                        background: currentOrder.isVip ? "#fef3c7" : "#fffbeb",
                        color: "#0f172a",
                        borderRadius: "14px",
                        padding: isKeyboardCompact ? "7px 10px" : "10px 14px",
                        border: currentOrder.isVip ? "2px solid #f59e0b" : "1.5px solid #d97706",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "10px",
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 0, textAlign: "center" }}>
                        {currentOrder.orderType === "audio" ? (
                          <button
                            type="button"
                            onClick={() =>
                              void speakCharacterLine(currentOrder.word, currentOrder.character?.id || "word", {
                                muted: false,
                              })
                            }
                            style={{
                              border: "none",
                              background: "rgba(245,158,11,0.22)",
                              borderRadius: "10px",
                              padding: "6px 12px",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                              fontWeight: 900,
                              fontSize: "14px",
                              color: "#92400e",
                              cursor: "pointer",
                            }}
                          >
                            <Headphones size={16} /> Replay Audio
                          </button>
                        ) : currentOrder.orderType === "clue" ? (
                          <div style={{ fontSize: "13.5px", fontWeight: 800, lineHeight: 1.4 }}>
                            <HelpCircle size={13} style={{ display: "inline", marginRight: "4px", color: "#b45309" }} />
                            {currentOrder.clue}
                          </div>
                        ) : currentOrder.orderType === "cloze" ? (
                          <div style={{ fontSize: "13.5px", fontWeight: 800, lineHeight: 1.4 }}>
                            <MessageSquareQuote size={13} style={{ display: "inline", marginRight: "4px", color: "#b45309" }} />
                            {currentOrder.cloze}
                          </div>
                        ) : (
                          <div style={{ fontSize: isKeyboardCompact ? "24px" : "28px", fontWeight: 900, letterSpacing: "0.05em", lineHeight: 1.15 }}>
                            {currentOrder.word}
                          </div>
                        )}
                        {hintRevealed && (
                          <div style={{ fontSize: "12px", fontWeight: 800, color: "#e11d48", marginTop: "2px" }}>
                            {currentOrder.reading} · {currentOrder.meaning}
                          </div>
                        )}
                      </div>

                      {/* Quick Inline Boost Icons */}
                      <div style={{ display: "flex", gap: "4px", flexShrink: 0 }}>
                        <button
                          type="button"
                          disabled={boostStock.tea <= 0}
                          onClick={useTeaBoost}
                          title="Refill patience"
                          style={{
                            width: "32px",
                            height: "32px",
                            borderRadius: "10px",
                            border: "none",
                            background: "rgba(16,185,129,0.18)",
                            color: "#047857",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            opacity: boostStock.tea > 0 ? 1 : 0.3,
                            cursor: "pointer",
                          }}
                        >
                          <Coffee size={15} />
                        </button>
                        <button
                          type="button"
                          disabled={boostStock.wasabi <= 0}
                          onClick={useWasabiBoost}
                          title="2x next 3 plates"
                          style={{
                            width: "32px",
                            height: "32px",
                            borderRadius: "10px",
                            border: "none",
                            background: "rgba(245,158,11,0.22)",
                            color: "#b45309",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            opacity: boostStock.wasabi > 0 ? 1 : 0.3,
                            cursor: "pointer",
                          }}
                        >
                          <Zap size={15} />
                        </button>
                        <button
                          type="button"
                          disabled={boostStock.hint <= 0 || hintRevealed}
                          onClick={useHintBoost}
                          title="Kana hint"
                          style={{
                            width: "32px",
                            height: "32px",
                            borderRadius: "10px",
                            border: "none",
                            background: "rgba(225,29,72,0.16)",
                            color: "#be123c",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            opacity: boostStock.hint > 0 && !hintRevealed ? 1 : 0.3,
                            cursor: "pointer",
                          }}
                        >
                          <Lightbulb size={15} />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* INTERACTION: 4-CHOICE OR AUTO-KANA TYPE OR OPENROUTER VOICE MIC */}
                  {isChoiceOrder ? (
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "7px" }}>
                      {currentOrder.choices.map((ch) => (
                        <button
                          key={ch.word}
                          type="button"
                          onClick={() => {
                            if (ch.word === currentOrder.word) handleServe(currentOrder);
                            else handleSpoil(currentOrder);
                          }}
                          style={{
                            padding: isKeyboardCompact ? "10px 8px" : "13px 10px",
                            borderRadius: "14px",
                            border: "1.5px solid rgba(251,191,36,0.3)",
                            background: "rgba(255,255,255,0.08)",
                            color: "#f8fafc",
                            fontSize: currentOrder.orderType === "choice" ? "13px" : "18px",
                            fontWeight: 800,
                            lineHeight: 1.25,
                            cursor: "pointer",
                            textAlign: "center",
                          }}
                        >
                          {ch.label}
                        </button>
                      ))}
                    </div>
                  ) : inputMode === "type" ? (
                    <form onSubmit={handleSubmit} style={{ display: "flex", gap: "7px" }}>
                      <input
                        ref={inputRef}
                        type="text"
                        value={inputValue}
                        onChange={handleInputChange}
                        placeholder="Type romaji or かな…"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        style={{
                          flex: 1,
                          padding: isKeyboardCompact ? "10px 12px" : "12px 14px",
                          borderRadius: "14px",
                          border: "2px solid rgba(251,191,36,0.55)",
                          background: "rgba(255,255,255,0.1)",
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
                        style={{ padding: "0 16px", borderRadius: "14px" }}
                        aria-label="Serve"
                      >
                        <Check size={20} />
                      </button>
                    </form>
                  ) : (
                    <div style={{ display: "grid", gap: "5px" }}>
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        style={{
                          width: "100%",
                          padding: "14px",
                          fontSize: "15px",
                          background:
                            voiceState === "recording"
                              ? "#059669"
                              : voiceState === "transcribing"
                                ? "#d97706"
                                : "#e11d48",
                        }}
                        onClick={() => void handleToggleVoiceRecord()}
                      >
                        {voiceState === "recording" ? (
                          <><Square size={16} fill="#fff" /> Listening… Tap to Send</>
                        ) : voiceState === "transcribing" ? (
                          <><Loader2 size={17} className="animate-spin" /> Checking Japanese…</>
                        ) : (
                          <><Mic size={18} /> Tap & Speak Japanese</>
                        )}
                      </button>
                      {voiceHeard && (
                        <div style={{ textAlign: "center", fontSize: "12px", color: "#cbd5e1" }}>
                          Heard: {voiceHeard}
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : (
                /* SHIFT SUMMARY */
                <div style={{ display: "grid", gap: "10px", margin: "auto 0" }}>
                  {leveledUpTo && (
                    <div
                      style={{
                        padding: "10px",
                        borderRadius: "14px",
                        background: "linear-gradient(135deg, rgba(245,158,11,0.38), rgba(225,29,72,0.34))",
                        border: "2px solid #f59e0b",
                        textAlign: "center",
                        fontWeight: 900,
                      }}
                    >
                      LEVEL UP! Lv.{leveledUpTo.level} {leveledUpTo.title} ({leveledUpTo.jp})
                    </div>
                  )}

                  <div style={{ textAlign: "center" }}>
                    <Trophy size={24} color="#fbbf24" style={{ margin: "0 auto 2px" }} />
                    <div style={{ fontSize: "22px", fontWeight: 900 }}>¥{score.toLocaleString()}</div>
                    <div style={{ fontSize: "12px", color: "#cbd5e1" }}>
                      +{runXp} XP · {accuracy}% · Best ×{bestCombo}
                    </div>
                  </div>

                  {runMissedList.length > 0 && (
                    <div style={{ display: "grid", gap: "5px" }}>
                      {runMissedList.slice(0, 3).map((m) => (
                        <button
                          key={m.word}
                          type="button"
                          onClick={() => void speakCharacterLine(m.word, "word", { muted: false })}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            padding: "7px 10px",
                            borderRadius: "10px",
                            border: "none",
                            background: "rgba(255,255,255,0.08)",
                            color: "#f8fafc",
                            cursor: "pointer",
                            fontSize: "12.5px",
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

                  <div style={{ display: "flex", gap: "8px" }}>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      style={{ flex: 1, background: "rgba(255,255,255,0.1)", color: "#fff" }}
                      onClick={() => setShopOpen(true)}
                    >
                      <ShoppingBag size={15} /> Shop
                    </button>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      style={{ flex: 1, background: "rgba(255,255,255,0.1)", color: "#fff" }}
                      onClick={startGame}
                    >
                      <RotateCcw size={15} /> Again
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
                        Next <ArrowRight size={15} />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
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
