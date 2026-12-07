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
  Keyboard,
  Lightbulb,
  Loader2,
  Mic,
  Moon,
  Music,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Square,
  Star,
  Sun,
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
import KaitenExterior, { getCurrentSeason, isNightTime } from "./KaitenExterior";
import KanaFlickKeyboard from "./KanaFlickKeyboard";
import styles from "./Kotonoha.module.css";

const BASE_ORDER_TIME_MS = 18000;
const CIRCUIT_GOAL_PLATES = 10;

const DEFAULT_SAVE = {
  xp: 0,
  yen: 0,
  bestScore: 0,
  totalServed: 0,
  shiftsCompleted: 0,
  starRating: 1.0,
  friendship: {},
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

function toHiragana(str = "") {
  return String(str || "").replace(/[\u30a1-\u30f6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60),
  );
}

function normalizeJp(str = "") {
  return toHiragana(String(str || "").normalize("NFKC"))
    .trim()
    .replace(/[。、！？\s・ー()（）「」『』\[\]]/g, "");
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

  // Lock fullscreen container to exact iOS visualViewport so keyboard never pushes game off-screen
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

  // Lazy-load 4,400+ JLPT N5-N1 dictionary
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
  const [inputMode, setInputMode] = useState("type"); // "type" | "voice"
  const [status, setStatus] = useState("idle"); // "idle" | "playing" | "gameover"
  const [shopOpen, setShopOpen] = useState(false);
  const [sfxOff, setSfxOff] = useState(false);
  const [bgmOff, setBgmOff] = useState(false);
  const [autoRead, setAutoRead] = useState(true); // Toggle: play question sentence aloud before answering!
  const [useSystemKeyboard, setUseSystemKeyboard] = useState(false); // Default to built-in 3x3 Flick Keyboard (zero OS keyboard jump!)
  const [exteriorPreviewMode, setExteriorPreviewMode] = useState(null); // null (auto) | "day" | "night"
  const [doorOpening, setDoorOpening] = useState(false);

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

  // Active Order & Stardew Dialogue
  const [currentOrder, setCurrentOrder] = useState(null);
  const [orderProgress, setOrderProgress] = useState(100);
  const [inputValue, setInputValue] = useState("");
  const [hintRevealed, setHintRevealed] = useState(false);
  const [portraitEating, setPortraitEating] = useState(false);
  const [canvasEvent, setCanvasEvent] = useState(null);

  // Fever & Boosts
  const [feverGauge, setFeverGauge] = useState(0);
  const [feverActive, setFeverActive] = useState(false);
  const [wasabiCharges, setWasabiCharges] = useState(0);
  const [boostStock, setBoostStock] = useState({ tea: 2, wasabi: 1, hint: 3 });

  // Feedback & Mic Recording
  const [feedback, setFeedback] = useState(null);
  const [voiceState, setVoiceState] = useState("idle"); // "idle" | "recording" | "transcribing"
  const [voiceHeard, setVoiceHeard] = useState("");

  const inputRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const vadRafRef = useRef(0);
  const vadCtxRef = useRef(null);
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
    const withSentences = all.filter((w) => w.clue && w.cloze);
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

  const stopRecording = useCallback((releaseStream = false) => {
    window.clearTimeout(recordStopTimerRef.current);
    window.cancelAnimationFrame(vadRafRef.current);
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
    } catch {}
    if (releaseStream) {
      if (vadCtxRef.current) {
        try {
          void vadCtxRef.current.close();
        } catch {}
        vadCtxRef.current = null;
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
    }
  }, []);

  const pickNextOrder = useCallback(
    (avoidWord = "") => {
      // CLEAN 2-MODE GAMEPLAY LOOP (Zero Cloze, Zero Clutter!):
      // 1. "read" (65%): Kanji Word -> Type (auto-romaji->kana) or Speak hands-free
      // 2. "describe" (35%): Character describes a word in natural Japanese -> Type or Speak the Japanese word!
      const roll = Math.random();
      const orderType = roll < 0.35 ? "describe" : "read";

      const missedMap = saveRef.current?.missed || {};
      const sourcePool = orderType === "describe" ? sentencePool : wordPool;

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
      const isVip = Math.random() < 0.15 + catLv * 0.035;
      const regularChars = KAITEN_CHARACTERS.filter((c) => !c.isVip);
      const vipChar = KAITEN_CHARACTERS.find((c) => c.isVip) || KAITEN_CHARACTERS[0];
      const character = isVip ? vipChar : pickRandom(regularChars);

      const promptLine = orderType === "describe" ? (chosen.clue || chosen.word) : chosen.word;
      const spokenLine = orderType === "describe" ? (chosen.clue || chosen.word) : "";

      if (isVip) playVipBell();
      setPortraitEating(false);

      // In Describe mode, read the Japanese description aloud if Auto-Read is ON!
      if (!sfxOff && spokenLine && autoRead) {
        window.setTimeout(() => {
          void speakCharacterLine(spokenLine, character.id, { muted: sfxOff });
        }, 160);
      }

      return {
        ...chosen,
        id: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        orderType,
        promptLine,
        spokenLine,
        isVip,
        character,
        choices: [],
        sushiIndex: Math.floor(Math.random() * 6),
      };
    },
    [autoRead, inputMode, sentencePool, sfxOff, wordPool],
  );

  const getOrderDurationMs = useCallback(
    (order) => {
      const kettleLv = Number(upgradesRef.current?.kettle || 0);
      let ms = BASE_ORDER_TIME_MS + kettleLv * 1800;
      if (order?.orderType === "audio" || order?.orderType === "cloze") ms += 3000;
      if (order?.isVip) ms *= 0.9;
      if (feverActive) ms *= 1.35;
      return ms;
    },
    [feverActive],
  );

  const finishGame = useCallback(() => {
    setStatus("gameover");
    stopIzakayaBgm();
    stopCharacterVoice();
    stopRecording(true);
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
      setPortraitEating(false);
      if (!sfxOff && inputMode !== "voice") {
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

      const next = pickNextOrder(order.word);
      setCurrentOrder(next);
      orderStartedAtRef.current = performance.now();
      setOrderProgress(100);
      setInputValue("");
      setVoiceHeard("");
    },
    [inputMode, persistSave, pickNextOrder, sfxOff],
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

      setCanvasEvent({
        id: `ev_${Date.now()}`,
        type: "serve",
        sushiIndex: order.sushiIndex,
        isVip: order.isVip,
        text: `${order.isVip ? "VIP " : ""}+¥${earnedYen}`,
      });

      setPortraitEating(true);

      // Pronounce the earned word cleanly (skip if in voice mode so it never interferes with next mic tap)
      if (!sfxOff && inputMode !== "voice") {
        void speakCharacterLine(order.word, "word", { muted: sfxOff });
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

      const next = pickNextOrder(order.word);
      setCurrentOrder(next);
      orderStartedAtRef.current = performance.now();
      setOrderProgress(100);
      setInputValue("");
      setVoiceHeard("");
      if (inputMode === "type" && next.orderType === "read") {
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

  // TRUE HANDS-FREE AUTO-VOICE (Web Audio VAD: automatically detects speech -> stops on silence -> grades!)
  const startAutoVoiceListen = useCallback(async (orderForListen) => {
    if (!orderForListen || status !== "playing") return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setInputMode("type");
      return;
    }

    stopCharacterVoice();
    stopIzakayaBgm();
    stopRecording(false);

    try {
      let stream = mediaStreamRef.current;
      if (!stream || !stream.active) {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
      }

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

      recorder.onstop = async () => {
        window.cancelAnimationFrame(vadRafRef.current);
        if (!chunks.length) {
          setVoiceState("idle");
          return;
        }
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
              expectedWord: orderForListen.word,
              expectedReading: orderForListen.reading,
            }),
          });
          const data = await res.json().catch(() => ({}));
          const heardRaw = data?.hiragana || data?.transcript || "";
          setVoiceHeard(heardRaw);

          const normHeard = normalizeJp(heardRaw);
          const normT = normalizeJp(data?.transcript || "");
          const targetWord = normalizeJp(orderForListen.word);
          const targetReading = normalizeJp(orderForListen.reading);

          const matched =
            Boolean(normHeard) &&
            (normHeard === targetReading ||
              normHeard === targetWord ||
              normT === targetWord ||
              normT === targetReading ||
              normHeard.includes(targetReading) ||
              normT.includes(targetWord));

          if (matched) handleServe(orderForListen);
          else handleSpoil(orderForListen);
        } catch {
          setVoiceState("idle");
        } finally {
          setVoiceState("idle");
        }
      };

      setVoiceState("recording");
      setVoiceHeard("");
      recorder.start();

      // Web Audio VAD: wait for user's voice, then auto-stop after 650ms of silence!
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        if (!vadCtxRef.current || vadCtxRef.current.state === "closed") {
          vadCtxRef.current = new AudioCtx();
        }
        const ctx = vadCtxRef.current;
        if (ctx.state === "suspended") await ctx.resume().catch(() => {});
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        src.connect(analyser);

        const buf = new Uint8Array(analyser.fftSize);
        let heardSpeech = false;
        let silenceStart = 0;

        const monitor = () => {
          if (mediaRecorderRef.current !== recorder || recorder.state !== "recording") return;
          analyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i += 1) {
            const v = (buf[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / buf.length);
          if (rms > 0.03) {
            heardSpeech = true;
            silenceStart = 0;
          } else if (heardSpeech) {
            if (!silenceStart) silenceStart = performance.now();
            else if (performance.now() - silenceStart > 680) {
              stopRecording(false);
              return;
            }
          }
          vadRafRef.current = window.requestAnimationFrame(monitor);
        };
        vadRafRef.current = window.requestAnimationFrame(monitor);
      }

      // Safety cap at 5.5s
      recordStopTimerRef.current = window.setTimeout(() => {
        stopRecording(false);
      }, 5500);
    } catch {
      setVoiceState("idle");
      onNotify?.("Allow microphone access for hands-free voice");
    }
  }, [handleServe, handleSpoil, onNotify, status, stopRecording]);

  // Automatically start hands-free voice listening for BOTH Kanji & Description orders in Voice mode!
  useEffect(() => {
    if (status !== "playing" || inputMode !== "voice" || !currentOrder) return undefined;
    // If Auto-Read is speaking a description, wait 1.8s before opening mic so guest voice never triggers mic!
    const waitMs = currentOrder.orderType === "describe" && autoRead && !sfxOff ? 1850 : 250;
    const t = window.setTimeout(() => {
      void startAutoVoiceListen(currentOrder);
    }, waitMs);
    return () => window.clearTimeout(t);
  }, [autoRead, currentOrder, inputMode, sfxOff, startAutoVoiceListen, status]);

  const handleToggleVoiceRecord = useCallback(() => {
    if (voiceState === "recording") {
      stopRecording(false);
    } else if (voiceState === "idle" && currentOrder) {
      void startAutoVoiceListen(currentOrder);
    }
  }, [currentOrder, startAutoVoiceListen, stopRecording, voiceState]);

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

  function handleEnterRestaurant() {
    if (doorOpening) return;
    unlockAudio();
    playVipBell();
    // Unlock iOS Safari microphone SYNCHRONOUSLY inside this exact user tap when in Voice Mode!
    if (inputMode === "voice" && navigator.mediaDevices?.getUserMedia && !mediaStreamRef.current?.active) {
      navigator.mediaDevices
        .getUserMedia({ audio: true })
        .then((stream) => {
          mediaStreamRef.current = stream;
        })
        .catch(() => {});
    }
    setDoorOpening(true);
    window.setTimeout(() => {
      startGame();
      setDoorOpening(false);
    }, 520);
  }

  function startGame() {
    unlockAudio();
    if (!bgmOff && inputMode !== "voice") startIzakayaBgm();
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
    const first = pickNextOrder("");
    setCurrentOrder(first);
    orderStartedAtRef.current = performance.now();
    sessionStartRef.current = Date.now();
    setOrderProgress(100);
    setStatus("playing");
  }

  function exitFullscreen() {
    stopIzakayaBgm();
    stopCharacterVoice();
    stopRecording(true);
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
      if (voiceState === "transcribing" || voiceState === "recording") return;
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
      stopRecording(true);
      window.clearTimeout(feverTimerRef.current);
    },
    [stopRecording],
  );

  // Check both Hiragana reading & Kanji word cleanly (works for both built-in Flick Keyboard and system keyboard)
  function checkAndUpdateInput(nextRaw) {
    const converted = useSystemKeyboard ? convertRomajiLive(nextRaw) : nextRaw;
    setInputValue(converted);
    if (!currentOrder || status !== "playing") return;
    const norm = normalizeJp(finalizeRomaji(converted));
    if (!norm) return;
    const targetWord = normalizeJp(currentOrder.word);
    const targetReading = normalizeJp(currentOrder.reading);
    if (norm === targetWord || norm === targetReading) {
      setInputValue("");
      handleServe(currentOrder);
    }
  }

  function handleInputChange(e) {
    checkAndUpdateInput(e.target.value);
  }

  function handleSubmit(e) {
    e?.preventDefault?.();
    if (!currentOrder || status !== "playing") return;
    const norm = normalizeJp(finalizeRomaji(inputValue));
    if (!norm) return;
    const targetWord = normalizeJp(currentOrder.word);
    const targetReading = normalizeJp(currentOrder.reading);
    setInputValue("");
    if (norm === targetWord || norm === targetReading) {
      handleServe(currentOrder);
    } else {
      handleSpoil(currentOrder);
    }
  }

  const accuracy =
    servedCount + spoiledCount > 0
      ? Math.round((servedCount / (servedCount + spoiledCount)) * 100)
      : 100;

  const isChoiceOrder = false;

  const portraitSrc =
    portraitEating && currentOrder?.character?.eatSprite
      ? currentOrder.character.eatSprite
      : currentOrder?.character?.sprite || "/sprites/kaiten/cust-shiba.png";

  const seasonLabel = getCurrentSeason();
  const isNight = exteriorPreviewMode ? exteriorPreviewMode === "night" : isNightTime();

  return (
    <>
      {/* STANDBY SCREEN: SEASONAL DAY/NIGHT TOKYO SUSHI SHOP EXTERIOR */}
      <section className={styles.card} style={{ display: "grid", gap: "10px", padding: "12px" }}>
        {/* Clear Labeled Stats Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
            <span className={`${styles.badge} ${styles.badgeAccent}`}>
              <Crown size={12} /> Lv.{rankInfo.current.level} {rankInfo.current.title}
            </span>
            <span className={styles.badge} style={{ color: "#d97706" }}>
              <Coins size={12} /> ¥{(save?.yen || 0).toLocaleString()}
            </span>
            <span className={styles.badge} style={{ color: "#eab308" }}>
              <Star size={11} fill="#eab308" /> {(save?.starRating || 1.0).toFixed(1)}
            </span>
          </div>

          <div style={{ display: "flex", gap: "5px" }}>
            <button
              type="button"
              className={styles.iconBtn}
              style={{ width: "32px", height: "32px" }}
              onClick={() => setExteriorPreviewMode((m) => (m === "night" ? "day" : m === "day" ? "night" : isNight ? "day" : "night"))}
              title={`Toggle Day / Night (${seasonLabel})`}
              aria-label="Toggle day or night"
            >
              {isNight ? <Moon size={14} /> : <Sun size={14} />}
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              style={{ padding: "0 10px", height: "32px", fontSize: "12px" }}
              onClick={() => setShopOpen(true)}
            >
              <ShoppingBag size={14} /> Shop
            </button>
            <button
              type="button"
              className={inputMode === "type" ? styles.primaryBtn : styles.iconBtn}
              style={{ width: "32px", height: "32px", padding: 0 }}
              onClick={() => setInputMode("type")}
              aria-label="Keyboard mode"
            >
              <Keyboard size={14} />
            </button>
            <button
              type="button"
              className={inputMode === "voice" ? styles.primaryBtn : styles.iconBtn}
              style={{ width: "32px", height: "32px", padding: 0 }}
              onClick={() => setInputMode("voice")}
              aria-label="Voice mode"
            >
              <Mic size={14} />
            </button>
          </div>
        </div>

        {/* XP Bar to Next Rank */}
        <div style={{ display: "grid", gap: "3px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", fontWeight: 700, color: "var(--k-text-muted)" }}>
            <span>Night #{(save?.shiftsCompleted || 0) + 1} · {seasonLabel.toUpperCase()}</span>
            <span>{rankInfo.progress}% to Lv.{rankInfo.next?.level || 20}</span>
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
        </div>

        {/* BULLETPROOF FULL-BLEED 4:3 EXTERIOR CONTAINER (ZERO GAPS ON iOS SAFARI!) */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.985 }}
          animate={doorOpening ? { scale: 2.25, opacity: 0 } : { scale: 1, opacity: 1 }}
          transition={{ duration: 0.5, ease: "easeIn" }}
          onClick={handleEnterRestaurant}
          aria-label="Enter Kaiten Kotoba"
          style={{
            position: "relative",
            width: "100%",
            height: 0,
            paddingTop: "75%",
            borderRadius: "16px",
            border: "none",
            overflow: "hidden",
            cursor: "pointer",
            margin: 0,
            display: "block",
            background: "#120c18",
            transformOrigin: "50% 74%",
          }}
        >
          <div style={{ position: "absolute", inset: 0 }}>
            <KaitenExterior forceMode={exteriorPreviewMode} opening={doorOpening} />
          </div>
        </motion.button>

        {/* Clear Daily Goals */}
        {(() => {
          const isToday = save?.dailyDate === getTodayIso();
          const dServed = isToday ? save?.dailyServed || 0 : 0;
          const dCombo = isToday ? save?.dailyMaxCombo || 0 : 0;
          const dVip = isToday ? save?.dailyVipServed || 0 : 0;
          const bounties = [
            { id: "serve10", label: `Serve ${Math.min(10, dServed)}/10`, done: dServed >= 10 },
            { id: "combo5", label: `Combo ×${Math.min(5, dCombo)}/5`, done: dCombo >= 5 },
            { id: "vip1", label: `VIP ${Math.min(1, dVip)}/1`, done: dVip >= 1 },
          ];
          return (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "6px" }}>
              {bounties.map((b) => (
                <div
                  key={b.id}
                  style={{
                    padding: "6px 6px",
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
              <Timer size={14} /> 75s Shift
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

      {/* FULLSCREEN GAME LOCKED TO iOS visualViewport (ZERO KEYBOARD PUSH-OUT & ZERO CROPPING!) */}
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
              background: "#1a1116",
              color: "#f8fafc",
              display: "flex",
              flexDirection: isLandscape ? "row" : "column",
            }}
          >
            {/* REGION 1: FULL UNCROPPED 60FPS SUSHI BAR INTERIOR WITH IN-WORLD FLOATING KANJI BUBBLE */}
            <div
              style={{
                position: "relative",
                flex: isLandscape ? "1.45 1 0%" : "1 1 0%",
                minHeight: isLandscape ? "100%" : "210px",
                background: "#1a1116",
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

              {/* RAZOR-SHARP RETINA IN-WORLD ORDER BUBBLE CENTERED CLEANLY OVER THE SUSHI BAR! */}
              {status === "playing" && currentOrder && (
                <div
                  style={{
                    position: "absolute",
                    top: "max(48px, calc(env(safe-area-inset-top) + 42px))",
                    left: "12px",
                    right: "12px",
                    zIndex: 6,
                    display: "flex",
                    justifyContent: "center",
                    pointerEvents: "none",
                  }}
                >
                  <motion.div
                    key={currentOrder.id}
                    initial={{ scale: 0.88, opacity: 0, y: 6 }}
                    animate={{ scale: 1, opacity: 1, y: 0 }}
                    transition={{ type: "spring", stiffness: 450, damping: 28 }}
                    style={{
                      pointerEvents: "auto",
                      width: currentOrder.orderType === "describe" ? "100%" : "auto",
                      maxWidth: "330px",
                      minWidth: "155px",
                      background: currentOrder.isVip ? "rgba(254,243,199,0.97)" : "rgba(255,251,235,0.97)",
                      color: "#0f172a",
                      borderRadius: "16px",
                      border: currentOrder.isVip ? "2.5px solid #f59e0b" : "2px solid #b45309",
                      boxShadow: "0 10px 26px rgba(0,0,0,0.5)",
                      padding: "8px 14px",
                      textAlign: "center",
                      display: "grid",
                      gap: "4px",
                    }}
                  >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "6px", fontSize: "11px", fontWeight: 900, color: "#b45309" }}>
                    {currentOrder.isVip && <Crown size={12} />}
                    <span>{currentOrder.character?.jpName}</span>
                    <span style={{ color: "#e11d48", display: "inline-flex", alignItems: "center", gap: "2px" }}>
                      <Heart size={10} fill="#e11d48" />
                      {getHeartLevel(save?.friendship?.[currentOrder.character?.id] || 0)}
                    </span>
                    {currentOrder.orderType === "describe" && (
                      <button
                        type="button"
                        onClick={() =>
                          void speakCharacterLine(
                            currentOrder.spokenLine,
                            currentOrder.character?.id || "word",
                            { muted: false },
                          )
                        }
                        style={{
                          border: "none",
                          background: "rgba(180,83,9,0.14)",
                          color: "#92400e",
                          borderRadius: "999px",
                          padding: "2px 7px",
                          fontSize: "10.5px",
                          fontWeight: 800,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "3px",
                          cursor: "pointer",
                        }}
                      >
                        <Headphones size={11} /> Hear
                      </button>
                    )}
                  </div>

                  {currentOrder.orderType === "describe" ? (
                    <div
                      style={{
                        fontSize: "15.5px",
                        fontWeight: 800,
                        lineHeight: 1.4,
                        color: "#0f172a",
                        overflowWrap: "anywhere",
                        wordBreak: "normal",
                      }}
                    >
                      「{currentOrder.promptLine}」
                    </div>
                  ) : (
                    <div style={{ fontSize: "30px", fontWeight: 900, letterSpacing: "0.06em", lineHeight: 1.15, color: "#0f172a" }}>
                      {currentOrder.word}
                    </div>
                  )}

                  {hintRevealed && (
                    <div style={{ fontSize: "12.5px", fontWeight: 800, color: "#e11d48" }}>
                      {currentOrder.reading} — {currentOrder.meaning}
                    </div>
                  )}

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
                </div>
              )}

              {/* Clear Floating HUD Bar */}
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
                    background: "rgba(15,23,42,0.75)",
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
                    background: "rgba(15,23,42,0.8)",
                    border: feverActive ? "1.5px solid #fde047" : "1px solid rgba(251,191,36,0.35)",
                    display: "flex",
                    alignItems: "center",
                    gap: "9px",
                    fontWeight: 900,
                    fontSize: "12.5px",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  <span style={{ color: "#fbbf24" }}>¥{score.toLocaleString()}</span>
                  {combo >= 2 && <span style={{ color: "#fb7185" }}>×{combo}</span>}
                  <span style={{ color: "#e2e8f0" }}>
                    {gameMode === "circuit"
                      ? `Plates ${servedCount}/${CIRCUIT_GOAL_PLATES}`
                      : gameMode === "rush"
                        ? `${timeLeft}s`
                        : `${servedCount} Plates`}
                  </span>
                </div>

                {/* Audio Controls: Auto-Read Sentence Toggle + Music + Sound */}
                <div style={{ display: "flex", gap: "4px" }}>
                  <button
                    type="button"
                    onClick={() => setAutoRead((a) => !a)}
                    title="Auto-read question sentence aloud"
                    style={{
                      padding: "0 8px",
                      height: "32px",
                      borderRadius: "999px",
                      border: "1px solid rgba(255,255,255,0.2)",
                      background: autoRead ? "rgba(16,185,129,0.3)" : "rgba(15,23,42,0.65)",
                      color: autoRead ? "#6ee7b7" : "#94a3b8",
                      fontSize: "11px",
                      fontWeight: 800,
                      cursor: "pointer",
                    }}
                  >
                    Auto {autoRead ? "ON" : "OFF"}
                  </button>
                  <button
                    type="button"
                    onClick={toggleBgm}
                    aria-label="Toggle music"
                    style={{
                      width: "32px",
                      height: "32px",
                      borderRadius: "999px",
                      border: "1px solid rgba(255,255,255,0.2)",
                      background: bgmOff ? "rgba(15,23,42,0.6)" : "rgba(245,158,11,0.3)",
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
                    aria-label="Toggle sound"
                    style={{
                      width: "32px",
                      height: "32px",
                      borderRadius: "999px",
                      border: "1px solid rgba(255,255,255,0.2)",
                      background: "rgba(15,23,42,0.75)",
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

              {/* Fever Progress Bar along bottom edge */}
              <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: "4px", background: "rgba(0,0,0,0.45)" }}>
                <div
                  style={{
                    height: "100%",
                    width: `${feverActive ? 100 : feverGauge}%`,
                    background: "linear-gradient(90deg, #f59e0b, #fb7185)",
                    transition: "width 220ms ease",
                  }}
                />
              </div>
            </div>

            {/* REGION 2: LARGER STARDEW PORTRAIT DIALOGUE + CLEAR CONTROLS */}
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
                  {/* SLIM COMPACT STATUS + BOOSTS BAR (EYES STAY ON THE RESTAURANT ABOVE!) */}
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px", flexWrap: "wrap" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                      {currentOrder?.spokenLine && (
                        <button
                          type="button"
                          onClick={() =>
                            void speakCharacterLine(
                              currentOrder.spokenLine,
                              currentOrder.character?.id || "word",
                              { muted: false },
                            )
                          }
                          style={{
                            padding: "5px 9px",
                            borderRadius: "10px",
                            border: "1px solid rgba(251,191,36,0.4)",
                            background: "rgba(251,191,36,0.18)",
                            color: "#fde047",
                            fontSize: "11px",
                            fontWeight: 800,
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                            cursor: "pointer",
                          }}
                        >
                          <Headphones size={12} /> Replay
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={boostStock.tea <= 0}
                        onClick={useTeaBoost}
                        style={{
                          padding: "5px 8px",
                          borderRadius: "10px",
                          border: "1px solid rgba(52,211,153,0.35)",
                          background: "rgba(16,185,129,0.16)",
                          color: "#6ee7b7",
                          fontSize: "11px",
                          fontWeight: 800,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "3px",
                          opacity: boostStock.tea > 0 ? 1 : 0.3,
                          cursor: "pointer",
                        }}
                      >
                        <Coffee size={12} /> +Time
                      </button>
                      <button
                        type="button"
                        disabled={boostStock.wasabi <= 0}
                        onClick={useWasabiBoost}
                        style={{
                          padding: "5px 8px",
                          borderRadius: "10px",
                          border: "1px solid rgba(251,191,36,0.35)",
                          background: "rgba(245,158,11,0.18)",
                          color: "#fde047",
                          fontSize: "11px",
                          fontWeight: 800,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "3px",
                          opacity: boostStock.wasabi > 0 ? 1 : 0.3,
                          cursor: "pointer",
                        }}
                      >
                        <Zap size={12} /> 2×
                      </button>
                      <button
                        type="button"
                        disabled={boostStock.hint <= 0 || hintRevealed}
                        onClick={useHintBoost}
                        style={{
                          padding: "5px 8px",
                          borderRadius: "10px",
                          border: "1px solid rgba(244,63,94,0.35)",
                          background: "rgba(225,29,72,0.18)",
                          color: "#fda4af",
                          fontSize: "11px",
                          fontWeight: 800,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "3px",
                          opacity: boostStock.hint > 0 && !hintRevealed ? 1 : 0.3,
                          cursor: "pointer",
                        }}
                      >
                        <Lightbulb size={12} /> Hint
                      </button>
                    </div>

                    {feedback && (
                      <div
                        style={{
                          fontSize: "12.5px",
                          fontWeight: 800,
                          color: feedback.kind === "hit" ? "#6ee7b7" : "#fda4af",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {feedback.kind === "hit"
                          ? `✓ ${feedback.word} — ${feedback.meaning}`
                          : `${feedback.word}（${feedback.reading}）${feedback.meaning}`}
                      </div>
                    )}
                  </div>

                  {/* INTERACTION: 4-CHOICE PLATES (Audio / Cloze / Meaning) OR AUTO-KANA TYPE OR MIC */}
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
                            padding: isKeyboardCompact ? "11px 8px" : "14px 10px",
                            borderRadius: "14px",
                            border: "1.5px solid rgba(251,191,36,0.35)",
                            background: "rgba(255,255,255,0.09)",
                            color: "#f8fafc",
                            fontSize: currentOrder.orderType === "choice" ? "14px" : "20px",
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
                    useSystemKeyboard ? (
                      <form onSubmit={handleSubmit} style={{ display: "flex", gap: "7px" }}>
                        <input
                          key={currentOrder?.id || "inp"}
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
                            padding: "12px 14px",
                            borderRadius: "14px",
                            border: "2px solid rgba(251,191,36,0.55)",
                            background: "rgba(255,255,255,0.1)",
                            color: "#ffffff",
                            fontSize: "20px",
                            fontWeight: 800,
                            textAlign: "center",
                            outline: "none",
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => setUseSystemKeyboard(false)}
                          style={{
                            padding: "0 10px",
                            borderRadius: "14px",
                            border: "1px solid rgba(255,255,255,0.2)",
                            background: "rgba(255,255,255,0.08)",
                            color: "#fde047",
                            fontSize: "12px",
                            fontWeight: 800,
                            cursor: "pointer",
                          }}
                        >
                          かな
                        </button>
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
                      <div style={{ display: "grid", gap: "6px" }}>
                        {/* Live Typed Kana Display Bar (Zero OS keyboard pop-up!) */}
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: "8px",
                            padding: "8px 12px",
                            borderRadius: "12px",
                            background: "rgba(255,255,255,0.09)",
                            border: "1.5px solid rgba(251,191,36,0.45)",
                            minHeight: "40px",
                          }}
                        >
                          <div
                            style={{
                              flex: 1,
                              textAlign: "center",
                              fontSize: "20px",
                              fontWeight: 900,
                              letterSpacing: "0.06em",
                              color: inputValue ? "#ffffff" : "rgba(255,255,255,0.38)",
                            }}
                          >
                            {inputValue || "フリックで入力…"}
                          </div>
                          <button
                            type="button"
                            onClick={() => setUseSystemKeyboard(true)}
                            title="Switch to system keyboard"
                            style={{
                              padding: "4px 8px",
                              borderRadius: "8px",
                              border: "1px solid rgba(255,255,255,0.18)",
                              background: "rgba(15,23,42,0.7)",
                              color: "#cbd5e1",
                              fontSize: "10.5px",
                              fontWeight: 800,
                              cursor: "pointer",
                            }}
                          >
                            ABC
                          </button>
                        </div>

                        {/* BUILT-IN 3x3 JAPANESE FLICK KEYBOARD */}
                        <KanaFlickKeyboard
                          value={inputValue}
                          onChange={checkAndUpdateInput}
                          onSubmit={() => handleSubmit()}
                        />
                      </div>
                    )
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
                        onClick={() => handleToggleVoiceRecord()}
                      >
                        {voiceState === "recording" ? (
                          <><Mic size={17} /> Hands-Free Listening… (Just Speak!)</>
                        ) : voiceState === "transcribing" ? (
                          <><Loader2 size={17} className="animate-spin" /> Checking…</>
                        ) : (
                          <><Mic size={18} /> Ready — Say 「{currentOrder?.word}」</>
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
                    <div style={{ fontSize: "22px", fontWeight: 900 }}>Shift Earned ¥{score.toLocaleString()}</div>
                    <div style={{ fontSize: "12px", color: "#cbd5e1" }}>
                      +{runXp} XP · {accuracy}% accuracy · Best ×{bestCombo}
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
