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
import styles from "./Kotonoha.module.css";

const BASE_ORDER_TIME_MS = 14500;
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

const RAIN_DROPS = [
  { left: "14%", delay: 0, dur: 1.15 },
  { left: "26%", delay: 0.35, dur: 1.0 },
  { left: "39%", delay: 0.7, dur: 1.25 },
  { left: "53%", delay: 0.15, dur: 1.1 },
  { left: "67%", delay: 0.55, dur: 1.2 },
  { left: "81%", delay: 0.25, dur: 1.05 },
];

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

  // Active Order, Animation & Character State
  const [currentOrder, setCurrentOrder] = useState(null);
  const [orderProgress, setOrderProgress] = useState(100);
  const [inputValue, setInputValue] = useState("");
  const [hintRevealed, setHintRevealed] = useState(false);
  const [characterLine, setCharacterLine] = useState("");
  const [chefPrepFrame, setChefPrepFrame] = useState(0); // alternates 0/1 so chef actively makes sushi!
  const [chefState, setChefState] = useState("prep"); // "prep" | "serve" | "happy" | "shock"
  const [customerState, setCustomerState] = useState("waiting"); // "waiting" | "eating" | "sad"
  const [slashFlash, setSlashFlash] = useState(0);
  const [binBounce, setBinBounce] = useState(0);

  // Fever & Boosts
  const [feverGauge, setFeverGauge] = useState(0);
  const [feverActive, setFeverActive] = useState(false);
  const [wasabiCharges, setWasabiCharges] = useState(0);
  const [boostStock, setBoostStock] = useState({ tea: 2, wasabi: 1, hint: 3 });

  // Visual Juice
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

  // Chef live sushi-making animation loop (both in launch preview & during play!)
  useEffect(() => {
    const id = window.setInterval(() => {
      setChefPrepFrame((f) => (f === 0 ? 1 : 0));
    }, status === "playing" ? 420 : 620);
    return () => window.clearInterval(id);
  }, [status]);

  const rankInfo = useMemo(() => getKaitenRankForXp(save?.xp || 0), [save?.xp]);
  const unlockedTier = rankInfo.current.tier || 1;

  // Combine 4,400+ JLPT dictionary + rich clue/cloze curated words + user's mined words!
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

  const spawnPopup = useCallback((text, color = "#fbbf24") => {
    const id = `pop_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    setPopups((prev) => [...prev.slice(-3), { id, text, color }]);
    window.setTimeout(() => {
      setPopups((prev) => prev.filter((p) => p.id !== id));
    }, 950);
  }, []);

  const pickNextOrder = useCallback(
    (avoidWord = "", playGreet = true) => {
      // 5 Varied Order Types!
      // 38% Kanji Type/Voice, 16% Audio Listening, 16% Clue Sentence, 16% Fill-in-Gap Cloze, 14% Rush Meaning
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

      // 30% chance to prioritize a previously missed word so SRS review actually works!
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

      // Voice the audio order, clue sentence, or customer's distinct Japanese aisatsu!
      if (!sfxOff) {
        if (orderType === "audio") {
          window.setTimeout(() => void speakCharacterLine(chosen.word, character.id, { muted: sfxOff }), 180);
        } else if (orderType === "clue" && chosen.clue) {
          window.setTimeout(() => void speakCharacterLine(chosen.clue, character.id, { muted: sfxOff }), 180);
        } else if (playGreet && Math.random() < 0.45) {
          window.setTimeout(() => void speakCharacterLine(character.greet, character.id, { muted: sfxOff }), 200);
        }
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
    }, 820);
  }, []);

  const handleSpoil = useCallback(
    (order) => {
      if (!order) return;
      playSpoilSfx();
      const sadLine = pickRandom(order.character?.sadLines || ["うっ…"]);
      setCharacterLine(sadLine);
      if (!sfxOff) {
        void speakCharacterLine(`${order.word}。${sadLine}`, order.character?.id || "word", { muted: sfxOff });
      }

      spawnPlate(order, "spoiled");
      spawnPopup("SPOILED!", "#fb7185");
      setChefState("shock");
      setCustomerState("sad");
      setBinBounce((b) => b + 1);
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
        setChefState("prep");
        setCustomerState("waiting");
      }, 950);

      const next = pickNextOrder(order.word, false);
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

      // Chef slashes, serves plate down curved belt, then guest eats & reacts in Japanese!
      setSlashFlash((f) => f + 1);
      setChefState("serve");
      spawnPlate(order, "served");

      const happyLine = pickRandom(order.character?.happyLines || ["うまい！"]);
      setCharacterLine(happyLine);

      // Speak the Japanese word + occasional full character reaction sentence via OpenRouter multi-voice!
      if (!sfxOff) {
        const lineToSpeak = nextCombo % 2 === 0 ? `${order.word}！${happyLine}` : order.word;
        void speakCharacterLine(lineToSpeak, order.character?.id || "word", { muted: sfxOff });
      }

      window.setTimeout(() => {
        setChefState("happy");
        setCustomerState("eating");
      }, 240);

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
        setChefState("prep");
        setCustomerState("waiting");
      }, 900);

      if (gameMode === "circuit" && nextServed >= CIRCUIT_GOAL_PLATES) {
        window.setTimeout(() => finishGame(), 500);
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
    setChefState("prep");
    setCustomerState("waiting");
    const first = pickNextOrder("", false);
    setCurrentOrder(first);
    orderStartedAtRef.current = performance.now();
    sessionStartRef.current = Date.now();
    setOrderProgress(100);
    setStatus("playing");
    if (inputMode === "type" && (first.orderType === "read" || first.orderType === "audio")) {
      window.setTimeout(() => inputRef.current?.focus?.(), 160);
    }
  }

  function exitFullscreen() {
    stopIzakayaBgm();
    stopCharacterVoice();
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
      stopIzakayaBgm();
      stopCharacterVoice();
      window.clearTimeout(feverTimerRef.current);
      try {
        recognitionRef.current?.stop?.();
      } catch {}
    },
    [],
  );

  // AUTO-JAPANESE LIVE ROMAJI -> HIRAGANA INPUT!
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

  const chefSpriteSrc =
    chefState === "serve"
      ? "/sprites/kaiten/chef-serve.png"
      : chefState === "happy"
        ? "/sprites/kaiten/chef-happy.png"
        : chefState === "shock"
          ? "/sprites/kaiten/chef-shock.png"
          : chefPrepFrame === 0
            ? "/sprites/kaiten/chef-prep-1.png"
            : "/sprites/kaiten/chef-prep-2.png";

  const customerSpriteSrc =
    customerState === "eating" && currentOrder?.character?.eatSprite
      ? currentOrder.character.eatSprite
      : currentOrder?.character?.sprite || "/sprites/kaiten/cust-shiba.png";

  const activeSushiSprite = currentOrder?.isVip
    ? "/sprites/kaiten/sushi-vip.png"
    : SUSHI_SPRITES[(currentOrder?.sushiIndex || 0) % SUSHI_SPRITES.length];

  const isChoiceOrder =
    currentOrder?.orderType === "choice" ||
    currentOrder?.orderType === "clue" ||
    currentOrder?.orderType === "cloze";

  return (
    <>
      {/* CLEAN ANIMATED SCENE LAUNCH CARD (NO CLUTTER BUTTON — JUST TAP THE LIVING SCENE!) */}
      <section className={styles.card} style={{ display: "grid", gap: "10px", padding: "12px" }}>
        {/* Compact Top Stats Bar */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
            <span className={`${styles.badge} ${styles.badgeAccent}`}>
              <Crown size={12} /> Lv.{rankInfo.current.level} {rankInfo.current.jp}
            </span>
            <span className={styles.badge} style={{ color: "#d97706" }}>
              <Coins size={12} /> ¥{(save?.yen || 0).toLocaleString()}
            </span>
            <span className={styles.badge}>{wordPool.length.toLocaleString()}w</span>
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

        {/* XP Bar */}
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

        {/* LIVING ANIMATED IZAKAYA SCENE — TAP ANYWHERE TO ENTER 9:16 FULLSCREEN */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.985 }}
          onClick={startGame}
          aria-label="Play Kaiten Kotoba"
          style={{
            position: "relative",
            width: "100%",
            aspectRatio: "4 / 5",
            maxHeight: "360px",
            borderRadius: "22px",
            border: "2px solid #5c3a21",
            overflow: "hidden",
            cursor: "pointer",
            padding: 0,
            background: "#120c18",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            boxShadow: "0 16px 36px rgba(0,0,0,0.34)",
          }}
        >
          {/* Full Portrait Midnight Izakaya Backdrop */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/sprites/kaiten/izakaya-9x16.png"
            alt=""
            style={{
              ...PIXEL_STYLE,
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
              background:
                "linear-gradient(180deg, rgba(12,8,18,0.45) 0%, rgba(12,8,18,0.08) 45%, rgba(12,8,18,0.7) 100%)",
              pointerEvents: "none",
            }}
          />

          {/* Softly Swinging Glowing Chochin Lanterns */}
          <div style={{ position: "relative", zIndex: 3, display: "flex", justifyContent: "space-between", padding: "0 14px" }}>
            <motion.img
              src="/sprites/kaiten/lantern.png"
              alt=""
              animate={{ rotate: [-5, 5, -5] }}
              transition={{ repeat: Infinity, duration: 3.6, ease: "easeInOut" }}
              style={{
                ...PIXEL_STYLE,
                width: "44px",
                height: "64px",
                transformOrigin: "top center",
                filter: "drop-shadow(0 0 12px rgba(245,158,11,0.75))",
              }}
            />
            <motion.img
              src="/sprites/kaiten/lantern.png"
              alt=""
              animate={{ rotate: [5, -5, 5] }}
              transition={{ repeat: Infinity, duration: 4.1, ease: "easeInOut" }}
              style={{
                ...PIXEL_STYLE,
                width: "44px",
                height: "64px",
                transformOrigin: "top center",
                filter: "drop-shadow(0 0 12px rgba(225,29,72,0.75))",
              }}
            />
          </div>

          {/* Bilingual JP + EN Pixel Logo (回転ことば / KAITEN KOTOBA) */}
          <motion.div
            animate={{ y: [0, -5, 0] }}
            transition={{ repeat: Infinity, duration: 3, ease: "easeInOut" }}
            style={{ position: "relative", zIndex: 4, display: "flex", justifyContent: "center", marginTop: "-22px" }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/sprites/kaiten/logo-bilingual.png"
              alt="回転ことば KAITEN KOTOBA"
              style={{
                ...PIXEL_STYLE,
                width: "240px",
                height: "auto",
                filter: "drop-shadow(0 8px 18px rgba(0,0,0,0.8))",
              }}
            />
          </motion.div>

          {/* Animated Chef Making Sushi + Shiba Regular */}
          <div
            style={{
              position: "relative",
              zIndex: 3,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-end",
              padding: "0 14px",
            }}
          >
            <motion.img
              src={chefPrepFrame === 0 ? "/sprites/kaiten/chef-prep-1.png" : "/sprites/kaiten/chef-prep-2.png"}
              alt="Chef"
              animate={{ y: [0, -2, 0] }}
              transition={{ repeat: Infinity, duration: 1.4, ease: "easeInOut" }}
              style={{
                ...PIXEL_STYLE,
                width: "102px",
                height: "102px",
                objectFit: "contain",
                filter: "drop-shadow(0 6px 12px rgba(0,0,0,0.7))",
              }}
            />
            <motion.img
              src="/sprites/kaiten/cust-shiba.png"
              alt="Shiba"
              animate={{ y: [0, -3, 0] }}
              transition={{ repeat: Infinity, duration: 2.3, ease: "easeInOut" }}
              style={{
                ...PIXEL_STYLE,
                width: "92px",
                height: "92px",
                objectFit: "contain",
                filter: "drop-shadow(0 6px 12px rgba(0,0,0,0.7))",
              }}
            />
          </div>

          {/* Continuous Curved Gliding Sushi Belt Preview */}
          <div
            style={{
              position: "relative",
              zIndex: 4,
              height: "46px",
              background: "linear-gradient(180deg, #3b2316 0%, #24140c 100%)",
              borderTop: "3px solid #d97706",
              overflow: "hidden",
              display: "flex",
              alignItems: "center",
            }}
          >
            <motion.div
              animate={{ x: ["-20%", "115%"] }}
              transition={{ repeat: Infinity, duration: 5.2, ease: "linear" }}
              style={{ display: "flex", gap: "54px", alignItems: "center", position: "absolute" }}
            >
              {[0, 1, 4, 2, 5].map((idx) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={idx}
                  src={SUSHI_SPRITES[idx]}
                  alt=""
                  style={{ ...PIXEL_STYLE, width: "42px", height: "42px", objectFit: "contain" }}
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

      {/* TRUE FULL-BLEED 9:16 ANIMATED MOBILE GAME VIEWPORT */}
      <AnimatePresence>
        {status !== "idle" && (
          <motion.div
            key="kaiten-fullscreen-9x16"
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={{ duration: 0.22 }}
            style={{
              position: "fixed",
              inset: 0,
              height: "100dvh",
              width: "100vw",
              zIndex: 150,
              overflow: "hidden",
              background: "#0d0914",
              color: "#f8fafc",
              display: "flex",
              flexDirection: "column",
            }}
          >
            {/* FULL-BLEED 9:16 ANIMATED IZAKAYA WORLD LAYER */}
            <motion.div
              key={stageShake}
              animate={stageShake > 0 ? { x: [-6, 6, -4, 4, 0] } : { x: 0 }}
              transition={{ duration: 0.26 }}
              style={{
                position: "absolute",
                inset: 0,
                pointerEvents: "none",
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/sprites/kaiten/izakaya-9x16.png"
                alt=""
                style={{
                  ...PIXEL_STYLE,
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  filter: feverActive ? "saturate(1.4) brightness(1.06)" : "brightness(0.86)",
                  transition: "filter 400ms ease",
                }}
              />

              {/* Animated Harbor Rain Streaks */}
              {RAIN_DROPS.map((drop, idx) => (
                <motion.div
                  key={idx}
                  initial={{ y: "-10vh", opacity: 0 }}
                  animate={{ y: "55vh", opacity: [0, 0.35, 0] }}
                  transition={{ repeat: Infinity, duration: drop.dur, delay: drop.delay, ease: "linear" }}
                  style={{
                    position: "absolute",
                    left: drop.left,
                    top: 0,
                    width: "1.5px",
                    height: "28px",
                    background: "linear-gradient(180deg, transparent, rgba(147,197,253,0.6))",
                  }}
                />
              ))}

              {/* Warm Pulsing Ambient Lantern Glow */}
              <motion.div
                animate={{ opacity: feverActive ? [0.35, 0.6, 0.35] : [0.18, 0.3, 0.18] }}
                transition={{ repeat: Infinity, duration: feverActive ? 1.1 : 3.2, ease: "easeInOut" }}
                style={{
                  position: "absolute",
                  inset: 0,
                  background: feverActive
                    ? "radial-gradient(circle at 50% 28%, rgba(245,158,11,0.42), transparent 65%)"
                    : "radial-gradient(circle at 50% 24%, rgba(251,146,60,0.24), transparent 60%)",
                }}
              />

              {/* Bottom Gradient Vignette for crisp UI & Keyboard readability */}
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  background:
                    "linear-gradient(180deg, rgba(10,7,16,0.68) 0%, rgba(10,7,16,0.12) 26%, rgba(10,7,16,0.24) 55%, rgba(10,7,16,0.92) 84%, rgba(10,7,16,0.98) 100%)",
                }}
              />

              {/* Swaying Hanging Chochin Lanterns */}
              <motion.img
                src="/sprites/kaiten/lantern.png"
                alt=""
                animate={{ rotate: [-5, 5, -5] }}
                transition={{ repeat: Infinity, duration: 3.4, ease: "easeInOut" }}
                style={{
                  ...PIXEL_STYLE,
                  position: "absolute",
                  top: "max(44px, env(safe-area-inset-top))",
                  left: "12px",
                  width: "46px",
                  height: "68px",
                  transformOrigin: "top center",
                  filter: feverActive
                    ? "drop-shadow(0 0 18px rgba(251,191,36,0.95))"
                    : "drop-shadow(0 0 12px rgba(245,158,11,0.7))",
                }}
              />
              <motion.img
                src="/sprites/kaiten/lantern.png"
                alt=""
                animate={{ rotate: [5, -5, 5] }}
                transition={{ repeat: Infinity, duration: 3.9, ease: "easeInOut" }}
                style={{
                  ...PIXEL_STYLE,
                  position: "absolute",
                  top: "max(44px, env(safe-area-inset-top))",
                  right: "12px",
                  width: "46px",
                  height: "68px",
                  transformOrigin: "top center",
                  filter: feverActive
                    ? "drop-shadow(0 0 18px rgba(251,191,36,0.95))"
                    : "drop-shadow(0 0 12px rgba(225,29,72,0.75))",
                }}
              />
            </motion.div>

            {/* FOREGROUND GAME UI CONTAINER (MAX 480px CENTERED FOR 9:16 PORTRAIT) */}
            <div
              style={{
                position: "relative",
                zIndex: 5,
                width: "100%",
                maxWidth: "480px",
                height: "100%",
                margin: "0 auto",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                padding: "max(12px, env(safe-area-inset-top)) 14px max(14px, env(safe-area-inset-bottom))",
                gap: "8px",
              }}
            >
              {/* TOP FLOATING HUD + FEVER BAR */}
              <div style={{ display: "grid", gap: "8px" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                  <button
                    type="button"
                    onClick={exitFullscreen}
                    aria-label="Exit"
                    style={{
                      width: "36px",
                      height: "36px",
                      borderRadius: "999px",
                      border: "1px solid rgba(255,255,255,0.2)",
                      background: "rgba(15,23,42,0.68)",
                      backdropFilter: "blur(8px)",
                      color: "#f8fafc",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: "pointer",
                    }}
                  >
                    <X size={18} />
                  </button>

                  <div
                    style={{
                      padding: "6px 12px",
                      borderRadius: "999px",
                      background: "rgba(15,23,42,0.72)",
                      border: "1px solid rgba(251,191,36,0.3)",
                      backdropFilter: "blur(8px)",
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                      fontWeight: 900,
                      fontSize: "13px",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    <span style={{ color: "#fbbf24", display: "inline-flex", alignItems: "center", gap: "3px" }}>
                      <Coins size={14} /> ¥{score.toLocaleString()}
                    </span>
                    {combo >= 2 && (
                      <span style={{ color: "#fb7185", display: "inline-flex", alignItems: "center", gap: "2px" }}>
                        <Flame size={14} /> ×{combo}
                      </span>
                    )}
                    <span style={{ color: "#e2e8f0", display: "inline-flex", alignItems: "center", gap: "3px" }}>
                      <Timer size={13} />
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
                        width: "34px",
                        height: "34px",
                        borderRadius: "999px",
                        border: "1px solid rgba(255,255,255,0.2)",
                        background: bgmOff ? "rgba(15,23,42,0.55)" : "rgba(245,158,11,0.3)",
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
                      aria-label="Toggle audio"
                      style={{
                        width: "34px",
                        height: "34px",
                        borderRadius: "999px",
                        border: "1px solid rgba(255,255,255,0.2)",
                        background: "rgba(15,23,42,0.68)",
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

                {/* Fever Bar */}
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <Flame size={14} color={feverActive ? "#fde047" : "#f59e0b"} />
                  <div style={{ flex: 1, height: "6px", borderRadius: "999px", background: "rgba(15,23,42,0.7)", overflow: "hidden" }}>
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
                  {wasabiCharges > 0 && <span style={{ fontSize: "11px", fontWeight: 900, color: "#fde047" }}>⚡2×({wasabiCharges})</span>}
                  {feverActive && <span style={{ fontSize: "11px", fontWeight: 900, color: "#fde047" }}>FEVER!</span>}
                </div>
              </div>

              {status === "playing" ? (
                <>
                  {/* UPPER-MID: FLOATING ORDER BUBBLE + TALKING CHARACTER SPEECH */}
                  <div style={{ display: "grid", justifyItems: "center", gap: "8px", marginTop: "auto" }}>
                    {/* Customer Manga Speech Bubble */}
                    {characterLine && (
                      <motion.div
                        key={characterLine}
                        initial={{ opacity: 0, y: 6, scale: 0.92 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        style={{
                          padding: "6px 13px",
                          borderRadius: "16px",
                          background: "rgba(15,23,42,0.84)",
                          border: currentOrder?.isVip
                            ? "1.5px solid #fbbf24"
                            : "1px solid rgba(251,191,36,0.4)",
                          backdropFilter: "blur(8px)",
                          fontSize: "12.5px",
                          fontWeight: 700,
                          color: "#fef3c7",
                          textAlign: "center",
                          maxWidth: "92%",
                        }}
                      >
                        <span style={{ color: "#fbbf24", fontWeight: 900, marginRight: "6px" }}>
                          {currentOrder?.character?.jpName}
                        </span>
                        「{characterLine}」
                      </motion.div>
                    )}

                    {/* Main Order Card */}
                    {currentOrder && (
                      <motion.div
                        key={currentOrder.id}
                        initial={{ scale: 0.84, opacity: 0, y: 8 }}
                        animate={{ scale: 1, opacity: 1, y: 0 }}
                        transition={{ type: "spring", stiffness: 460, damping: 28 }}
                        style={{
                          background: currentOrder.isVip ? "rgba(254,243,199,0.97)" : "rgba(255,251,235,0.96)",
                          color: "#0f172a",
                          borderRadius: "20px",
                          padding: "11px 16px",
                          border: currentOrder.isVip ? "3px solid #f59e0b" : "2px solid #d97706",
                          boxShadow: "0 14px 32px rgba(0,0,0,0.55)",
                          textAlign: "center",
                          display: "grid",
                          gap: "5px",
                          width: "86%",
                          maxWidth: "300px",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: "5px", fontSize: "10.5px", fontWeight: 900, color: "#b45309" }}>
                          {currentOrder.isVip && <><Crown size={12} /> VIP 3× · </>}
                          {currentOrder.orderType === "audio" && <><Headphones size={12} /> LISTENING SUSHI</>}
                          {currentOrder.orderType === "clue" && <><HelpCircle size={12} /> CLUE SUSHI</>}
                          {currentOrder.orderType === "cloze" && <><MessageSquareQuote size={12} /> FILL THE GAP</>}
                          {currentOrder.orderType === "choice" && <><Sparkles size={12} /> RUSH MATCH</>}
                        </div>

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
                              borderRadius: "14px",
                              padding: "10px 14px",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              gap: "8px",
                              fontWeight: 900,
                              fontSize: "15px",
                              color: "#92400e",
                              cursor: "pointer",
                            }}
                          >
                            <Volume2 size={19} /> Replay Order
                          </button>
                        ) : currentOrder.orderType === "clue" ? (
                          <div style={{ fontSize: "14.5px", fontWeight: 800, lineHeight: 1.45 }}>
                            {currentOrder.clue}
                          </div>
                        ) : currentOrder.orderType === "cloze" ? (
                          <div style={{ fontSize: "14.5px", fontWeight: 800, lineHeight: 1.5 }}>
                            {currentOrder.cloze}
                          </div>
                        ) : (
                          <div style={{ fontSize: "30px", fontWeight: 900, letterSpacing: "0.05em", lineHeight: 1.15 }}>
                            {currentOrder.word}
                          </div>
                        )}

                        {hintRevealed && (
                          <div style={{ fontSize: "13px", fontWeight: 800, color: "#e11d48" }}>
                            {currentOrder.reading} · {currentOrder.meaning}
                          </div>
                        )}

                        {/* Patience Fuse */}
                        <div style={{ height: "6px", borderRadius: "999px", background: "#fde68a", overflow: "hidden", marginTop: "2px" }}>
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

                  {/* CENTER ACTION STAGE: ANIMATED CHEF + CURVED CONVEYOR BELT + EATING GUEST */}
                  <div style={{ position: "relative", display: "grid", gap: "0px" }}>
                    {/* Floating +¥ / FEVER / LV UP Popups */}
                    <div style={{ position: "absolute", top: "-18px", right: "18px", zIndex: 9, pointerEvents: "none" }}>
                      <AnimatePresence>
                        {popups.map((p) => (
                          <motion.div
                            key={p.id}
                            initial={{ opacity: 0, y: 12, scale: 0.7 }}
                            animate={{ opacity: 1, y: -24, scale: 1.12 }}
                            exit={{ opacity: 0, y: -42 }}
                            transition={{ duration: 0.75 }}
                            style={{
                              fontWeight: 900,
                              fontSize: "18px",
                              color: p.color,
                              textShadow: "0 2px 8px rgba(0,0,0,0.95)",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {p.text}
                          </motion.div>
                        ))}
                      </AnimatePresence>
                    </div>

                    {/* Chef & Guest Row */}
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-end",
                        padding: "0 4px",
                        position: "relative",
                      }}
                    >
                      {/* Animated Chef Making Sushi + Knife Slash Flash */}
                      <div style={{ position: "relative" }}>
                        <AnimatePresence>
                          {slashFlash > 0 && (
                            <motion.div
                              key={slashFlash}
                              initial={{ opacity: 0.95, scaleX: 0.2, rotate: -28 }}
                              animate={{ opacity: 0, scaleX: 1.5, rotate: -18 }}
                              transition={{ duration: 0.28 }}
                              style={{
                                position: "absolute",
                                left: "26px",
                                top: "36px",
                                width: "86px",
                                height: "4px",
                                borderRadius: "999px",
                                background: "linear-gradient(90deg, transparent, #ffffff, #fde047)",
                                boxShadow: "0 0 14px #fde047",
                                pointerEvents: "none",
                                zIndex: 6,
                              }}
                            />
                          )}
                        </AnimatePresence>
                        <motion.img
                          src={chefSpriteSrc}
                          alt="Chef"
                          animate={
                            chefState === "happy"
                              ? { y: [0, -14, 0], scale: [1, 1.07, 1] }
                              : chefState === "serve"
                                ? { x: [0, 12, 0] }
                                : chefState === "shock"
                                  ? { x: [-5, 5, -5, 0] }
                                  : { y: chefPrepFrame === 0 ? 0 : -3 }
                          }
                          transition={{ duration: 0.28 }}
                          style={{
                            ...PIXEL_STYLE,
                            width: "120px",
                            height: "120px",
                            objectFit: "contain",
                            filter: feverActive
                              ? "drop-shadow(0 0 14px rgba(251,191,36,0.9))"
                              : "drop-shadow(0 6px 14px rgba(0,0,0,0.8))",
                          }}
                        />
                      </div>

                      {/* Animated Customer Waiting / Eating */}
                      <motion.div
                        key={`${currentOrder?.character?.id}-${customerState}`}
                        initial={customerState === "waiting" ? { x: 24, opacity: 0 } : { scale: 0.95 }}
                        animate={
                          customerState === "eating"
                            ? { x: 0, opacity: 1, y: [0, -10, 0, -6, 0], scale: [1, 1.08, 1] }
                            : customerState === "sad"
                              ? { x: [-4, 4, -4, 0], opacity: 1 }
                              : { x: 0, opacity: 1, y: [0, -2, 0] }
                        }
                        transition={{ duration: customerState === "eating" ? 0.65 : 0.35 }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={customerSpriteSrc}
                          alt={currentOrder?.character?.name || "Guest"}
                          style={{
                            ...PIXEL_STYLE,
                            width: "120px",
                            height: "120px",
                            objectFit: "contain",
                            filter:
                              customerState === "eating" || currentOrder?.isVip
                                ? "drop-shadow(0 0 14px rgba(251,191,36,0.9))"
                                : "drop-shadow(0 6px 14px rgba(0,0,0,0.8))",
                          }}
                        />
                      </motion.div>
                    </div>

                    {/* CURVED KAITEN CONVEYOR BELT TRACK */}
                    <div
                      style={{
                        position: "relative",
                        height: "62px",
                        marginTop: "-8px",
                        borderRadius: "28px / 14px",
                        background: "linear-gradient(180deg, #4a2c1a 0%, #27160e 60%, #1b0f09 100%)",
                        borderTop: "3px solid #f59e0b",
                        borderBottom: "4px solid #78350f",
                        boxShadow: "0 10px 26px rgba(0,0,0,0.65)",
                        overflow: "hidden",
                        display: "flex",
                        alignItems: "center",
                        padding: "0 14px",
                      }}
                    >
                      {/* Animated Moving Belt Slats */}
                      <motion.div
                        animate={{ x: [0, 36] }}
                        transition={{ repeat: Infinity, duration: feverActive ? 0.38 : 0.78, ease: "linear" }}
                        style={{
                          position: "absolute",
                          inset: "0 -36px",
                          backgroundImage:
                            "repeating-linear-gradient(90deg, rgba(251,191,36,0.2) 0px, rgba(251,191,36,0.2) 12px, transparent 12px, transparent 36px)",
                          pointerEvents: "none",
                        }}
                      />

                      {/* Ambient Background Circulating Sushi Plates */}
                      <motion.div
                        animate={{ x: ["-15%", "115%"] }}
                        transition={{ repeat: Infinity, duration: 7.5, ease: "linear" }}
                        style={{ position: "absolute", display: "flex", gap: "110px", opacity: 0.42, pointerEvents: "none" }}
                      >
                        {[2, 5, 3].map((idx) => (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            key={idx}
                            src={SUSHI_SPRITES[idx]}
                            alt=""
                            style={{ ...PIXEL_STYLE, width: "36px", height: "36px", objectFit: "contain" }}
                          />
                        ))}
                      </motion.div>

                      {/* Active Order Plate on Chef's Side */}
                      {currentOrder && (
                        <motion.div
                          key={currentOrder.id}
                          initial={{ scale: 0.5, opacity: 0, y: -12 }}
                          animate={{ scale: 1, opacity: 1, y: 0 }}
                          style={{ position: "relative", zIndex: 3, marginLeft: "10%" }}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={activeSushiSprite}
                            alt="Order sushi"
                            style={{
                              ...PIXEL_STYLE,
                              width: "54px",
                              height: "54px",
                              objectFit: "contain",
                              filter: "drop-shadow(0 4px 8px rgba(0,0,0,0.7))",
                            }}
                          />
                        </motion.div>
                      )}

                      {/* Zipping Served Plate / Arcing Spoiled Plate */}
                      <AnimatePresence>
                        {flyingPlates.map((plate) => (
                          <motion.div
                            key={plate.id}
                            initial={{ left: "16%", top: "50%", y: "-50%", scale: 1, opacity: 1 }}
                            animate={
                              plate.outcome === "served"
                                ? { left: "82%", top: "40%", y: "-50%", scale: 1.08, opacity: 0.1 }
                                : { left: "78%", top: ["50%", "-35%", "75%"], rotate: [0, 22, 65], scale: 0.85, opacity: 0 }
                            }
                            transition={{ duration: 0.56, ease: "easeInOut" }}
                            style={{ position: "absolute", zIndex: 6, pointerEvents: "none" }}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={plate.sprite}
                              alt=""
                              style={{ ...PIXEL_STYLE, width: "56px", height: "56px", objectFit: "contain" }}
                            />
                          </motion.div>
                        ))}
                      </AnimatePresence>

                      {/* Bouncing Kitchen Trash Bin */}
                      <motion.div
                        key={binBounce}
                        animate={binBounce > 0 ? { scale: [1, 1.25, 0.92, 1], rotate: [0, -10, 8, 0] } : {}}
                        transition={{ duration: 0.35 }}
                        style={{ position: "relative", zIndex: 3, marginLeft: "auto" }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src="/sprites/kaiten/trash-bin.png"
                          alt="Bin"
                          style={{ ...PIXEL_STYLE, width: "42px", height: "42px", objectFit: "contain" }}
                        />
                      </motion.div>
                    </div>
                  </div>

                  {/* BOTTOM CONTROLS DOCKED OVER DARK COUNTER FOREGROUND */}
                  <div style={{ display: "grid", gap: "8px", marginTop: "4px" }}>
                    {/* Compact Boost Row */}
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px" }}>
                      <button
                        type="button"
                        disabled={boostStock.tea <= 0}
                        onClick={useTeaBoost}
                        style={{
                          padding: "8px",
                          borderRadius: "13px",
                          border: "1px solid rgba(52,211,153,0.38)",
                          background: "rgba(16,185,129,0.18)",
                          color: "#6ee7b7",
                          fontWeight: 800,
                          fontSize: "12px",
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: "5px",
                          opacity: boostStock.tea > 0 ? 1 : 0.32,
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
                          padding: "8px",
                          borderRadius: "13px",
                          border: "1px solid rgba(251,191,36,0.38)",
                          background: "rgba(245,158,11,0.2)",
                          color: "#fde047",
                          fontWeight: 800,
                          fontSize: "12px",
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: "5px",
                          opacity: boostStock.wasabi > 0 ? 1 : 0.32,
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
                          padding: "8px",
                          borderRadius: "13px",
                          border: "1px solid rgba(244,63,94,0.38)",
                          background: "rgba(225,29,72,0.2)",
                          color: "#fda4af",
                          fontWeight: 800,
                          fontSize: "12px",
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: "5px",
                          opacity: boostStock.hint > 0 && !hintRevealed ? 1 : 0.32,
                          cursor: "pointer",
                        }}
                      >
                        <Lightbulb size={15} /> {boostStock.hint}
                      </button>
                    </div>

                    {/* Instant Meaning / Kana Feedback Strip */}
                    <AnimatePresence mode="wait">
                      {feedback && (
                        <motion.div
                          key={`${feedback.word}-${feedback.kind}-${servedCount}-${spoiledCount}`}
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0 }}
                          style={{
                            padding: "8px 12px",
                            borderRadius: "13px",
                            background:
                              feedback.kind === "hit" ? "rgba(16,185,129,0.22)" : "rgba(225,29,72,0.25)",
                            border: `1px solid ${
                              feedback.kind === "hit" ? "rgba(52,211,153,0.4)" : "rgba(244,63,94,0.45)"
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
                                <div style={{ fontSize: "13.5px", fontWeight: 800, color: "#fda4af" }}>
                                  {feedback.word}（{feedback.reading}）
                                </div>
                                <div style={{ fontSize: "11.5px", color: "#e2e8f0" }}>{feedback.meaning}</div>
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => void speakCharacterLine(feedback.word, "word", { muted: false })}
                            style={{
                              width: "30px",
                              height: "30px",
                              borderRadius: "999px",
                              border: "none",
                              background: "rgba(255,255,255,0.14)",
                              color: "#fff",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              cursor: "pointer",
                              flexShrink: 0,
                            }}
                            aria-label="Replay"
                          >
                            <Volume2 size={14} />
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* 4-Plate Choice OR Auto-Japanese Romaji->Kana Keyboard OR Voice */}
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
                              border: "1.5px solid rgba(251,191,36,0.3)",
                              background: "rgba(15,23,42,0.78)",
                              backdropFilter: "blur(8px)",
                              color: "#f8fafc",
                              fontSize: currentOrder.orderType === "choice" ? "13.5px" : "19px",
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
                          placeholder="Type romaji or かな…"
                          autoComplete="off"
                          autoCorrect="off"
                          autoCapitalize="off"
                          spellCheck={false}
                          style={{
                            flex: 1,
                            padding: "13px 16px",
                            borderRadius: "16px",
                            border: "2px solid rgba(251,191,36,0.55)",
                            background: "rgba(15,23,42,0.82)",
                            color: "#ffffff",
                            fontSize: "20px",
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
                      <div style={{ display: "grid", gap: "6px" }}>
                        <button
                          type="button"
                          className={styles.primaryBtn}
                          style={{
                            width: "100%",
                            padding: "15px",
                            fontSize: "15px",
                            background: voiceListening ? "#059669" : "#e11d48",
                          }}
                          onClick={startVoiceListen}
                        >
                          <Mic size={19} /> {voiceListening ? "Listening…" : "Tap & Speak"}
                        </button>
                        {voiceHeard && (
                          <div style={{ textAlign: "center", fontSize: "12px", color: "#cbd5e1" }}>
                            {voiceHeard}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                /* FULLSCREEN SHIFT SUMMARY */
                <div style={{ display: "grid", gap: "14px", margin: "auto 0" }}>
                  {leveledUpTo && (
                    <motion.div
                      initial={{ scale: 0.85, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      style={{
                        padding: "14px",
                        borderRadius: "18px",
                        background: "linear-gradient(135deg, rgba(245,158,11,0.38), rgba(225,29,72,0.34))",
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
                      borderRadius: "22px",
                      background: "rgba(15,23,42,0.86)",
                      backdropFilter: "blur(12px)",
                      border: "1.5px solid rgba(251,191,36,0.3)",
                      display: "grid",
                      gap: "12px",
                    }}
                  >
                    <div style={{ textAlign: "center" }}>
                      <Trophy size={28} color="#fbbf24" style={{ margin: "0 auto 4px" }} />
                      <div style={{ fontSize: "26px", fontWeight: 900 }}>¥{score.toLocaleString()}</div>
                      <div style={{ fontSize: "12px", color: "#cbd5e1" }}>
                        +{runXp} XP · {accuracy}% · Best ×{bestCombo}
                      </div>
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px", textAlign: "center" }}>
                      <div style={{ padding: "10px", borderRadius: "12px", background: "rgba(255,255,255,0.07)" }}>
                        <div style={{ fontSize: "18px", fontWeight: 900, color: "#34d399" }}>{servedCount}</div>
                        <div style={{ fontSize: "11px", color: "#94a3b8" }}>Served</div>
                      </div>
                      <div style={{ padding: "10px", borderRadius: "12px", background: "rgba(255,255,255,0.07)" }}>
                        <div style={{ fontSize: "18px", fontWeight: 900, color: "#fb7185" }}>{spoiledCount}</div>
                        <div style={{ fontSize: "11px", color: "#94a3b8" }}>Spoiled</div>
                      </div>
                      <div style={{ padding: "10px", borderRadius: "12px", background: "rgba(255,255,255,0.07)" }}>
                        <div style={{ fontSize: "18px", fontWeight: 900, color: "#fbbf24" }}>Lv.{rankInfo.current.level}</div>
                        <div style={{ fontSize: "11px", color: "#94a3b8" }}>{rankInfo.current.jp}</div>
                      </div>
                    </div>

                    {runMissedList.length > 0 && (
                      <div style={{ display: "grid", gap: "6px" }}>
                        <div style={{ fontSize: "11px", fontWeight: 800, color: "#fda4af", letterSpacing: "0.06em" }}>
                          MISSED WORDS
                        </div>
                        {runMissedList.slice(0, 4).map((m) => (
                          <button
                            key={m.word}
                            type="button"
                            onClick={() => void speakCharacterLine(m.word, "word", { muted: false })}
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              padding: "8px 10px",
                              borderRadius: "12px",
                              border: "none",
                              background: "rgba(255,255,255,0.08)",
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
                      style={{ flex: 1, background: "rgba(15,23,42,0.82)", color: "#fff" }}
                      onClick={() => setShopOpen(true)}
                    >
                      <ShoppingBag size={16} /> Shop
                    </button>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      style={{ flex: 1, background: "rgba(15,23,42,0.82)", color: "#fff" }}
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
