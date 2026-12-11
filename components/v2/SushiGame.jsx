"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Award,
  Bell,
  Check,
  Cloud,
  Coffee,
  Coins,
  Crown,
  Flame,
  Flower2,
  Heart,
  Images,
  Infinity as InfinityIcon,
  Keyboard,
  Leaf,
  Lightbulb,
  Loader2,
  Mic,
  Moon,
  Music,
  RotateCcw,
  ShoppingBag,
  SkipForward,
  Snowflake,
  Sparkles,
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
import {
  fetchKaitenCloudSave,
  isValidSupabaseUserId,
  mergeKaitenSaves,
  upsertKaitenCloudSave,
} from "@/lib/kaitenCloudSync";
import { pickSmartFsrsWord, updateFsrsCard } from "@/lib/kaitenFsrs";
import {
  hapticBoss,
  hapticCombo,
  hapticError,
  hapticSuccess,
  hapticTap,
} from "@/lib/haptics";
import { convertRomajiLive, finalizeRomaji } from "@/lib/romajiToKana";
import {
  CHEF_FORMS,
  KAITEN_CHARACTERS,
  KAITEN_UPGRADES,
  KAITEN_VOCAB,
  RESTAURANT_TIERS,
  getChefPortraitForLevel,
  getKaitenRankForXp,
  getRestaurantTierForLevel,
  sanitizeKaitenWordEntry,
} from "@/data/kaitenVocab";
import { speakCharacterLine, stopCharacterVoice } from "@/lib/kaitenVoice";
import {
  playBoostSfx,
  playBountyClaimSfx,
  playComboMilestoneSfx,
  playFeverFanfare,
  playHeartUpSfx,
  playImpatientSfx,
  playKeyTapSfx,
  playLevelUpSfx,
  playOmakasePerfectSfx,
  playOmakaseWaveSfx,
  playPurchaseSfx,
  playServeChime,
  playShojiDoorSfx,
  playSpoilSfx,
  playTaikoDrumSfx,
  playVipBell,
  playVoiceWrongBuzzSfx,
  setBgmFever,
  setBgmMuted,
  setBgmUrgent,
  setSfxMuted,
  startIzakayaBgm,
  stopBakedVoices,
  stopIzakayaBgm,
  unlockAudio,
} from "@/lib/sushiAudio";
import KaitenCanvas from "./KaitenCanvas";
import KaitenExterior, { getCurrentSeason, isNightTime } from "./KaitenExterior";
import KanaFlickKeyboard from "./KanaFlickKeyboard";
import {
  PixelCoinIcon,
  PixelComboFlameIcon,
  PixelHeartIcon,
  PixelPlateStackIcon,
  PixelShopIcon,
  PixelStarIcon,
  PixelTrophyIcon,
  PixelVipCrownIcon,
} from "./KaitenPixelIcons";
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
  fsrs: {},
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

// Preserve long vowel mark "ー" so words like ビル vs ビール are never conflated!
function normalizeJp(str = "") {
  return toHiragana(String(str || "").normalize("NFKC"))
    .trim()
    .replace(/[。、！？\s・()（）「」『』\[\].,!?]/g, "");
}

// Strict exact-match grader (accepts clean altReadings e.g. いく/ゆく; in voice mode also resolves spoken tails & kanji homophones!)
function isStrictJapaneseMatch(
  candidateRaw,
  targetWordRaw,
  targetReadingRaw,
  { allowPoliteTail = false, altReadings = [], kanjiReadingsMap = null } = {},
) {
  const candidate = normalizeJp(candidateRaw);
  const targetWord = normalizeJp(targetWordRaw);
  const targetReading = normalizeJp(targetReadingRaw);
  const validTargets = [targetWord, targetReading, ...(altReadings || []).map(normalizeJp)].filter(Boolean);
  if (!candidate || !validTargets.length) return false;
  if (validTargets.includes(candidate)) return true;

  if (allowPoliteTail) {
    // Strip common spoken Japanese endings (です / ます / します / する / だ / よ / ね)
    const tails = ["します", "です", "ます", "する", "だね", "だよ", "だ", "よ", "ね"];
    const stems = new Set([candidate]);
    for (const tail of tails) {
      if (candidate.endsWith(tail) && candidate.length > tail.length) {
        stems.add(candidate.slice(0, -tail.length));
      }
    }

    for (const stem of stems) {
      if (validTargets.includes(stem)) return true;
      // Homophone check: if STT returned a different kanji with the EXACT same reading (e.g. 講演 vs 公園 -> こうえん), accept it!
      if (kanjiReadingsMap) {
        const readingsForStem = kanjiReadingsMap.get(stem);
        if (readingsForStem) {
          for (const r of readingsForStem) {
            if (validTargets.includes(r)) return true;
          }
        }
      }
      // Phrase containment for multi-mora words (e.g. "えーと約束" or "あの、きせつ")
      for (const target of validTargets) {
        if (target.length >= 2 && stem.includes(target)) return true;
      }
    }
  }
  return false;
}

function getUpgradeCost(upg, level) {
  return Math.round((upg.baseCost * Math.pow(2.05, level)) / 50) * 50;
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function uint8ToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return window.btoa(binary);
}

// Convert recorded mic blob (mp4/webm) into 16kHz mono PCM16 WAV for rock-solid iPhone & server STT!
async function encodeBlobToWavPayload(blob, fallbackFormat) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) throw new Error("No AudioContext");
    const arrBuf = await blob.arrayBuffer();
    const decodeCtx = new AudioCtx();
    let decoded;
    try {
      decoded = await decodeCtx.decodeAudioData(arrBuf.slice(0));
    } finally {
      void decodeCtx.close().catch(() => {});
    }
    const targetRate = 16000;
    const srcRate = decoded.sampleRate || 48000;
    const srcChannels = decoded.numberOfChannels || 1;
    const srcLen = decoded.length;
    const targetLen = Math.max(1, Math.round((srcLen * targetRate) / srcRate));
    const mono = new Float32Array(srcLen);
    for (let c = 0; c < srcChannels; c += 1) {
      const ch = decoded.getChannelData(c);
      const gain = 1 / srcChannels;
      for (let i = 0; i < srcLen; i += 1) mono[i] += ch[i] * gain;
    }
    const pcmBytes = targetLen * 2;
    const wavBuf = new ArrayBuffer(44 + pcmBytes);
    const view = new DataView(wavBuf);
    const writeStr = (off, s) => {
      for (let i = 0; i < s.length; i += 1) view.setUint8(off + i, s.charCodeAt(i));
    };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + pcmBytes, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, pcmBytes, true);
    const ratio = srcLen / targetLen;
    for (let i = 0; i < targetLen; i += 1) {
      const pos = i * ratio;
      const idx = Math.min(srcLen - 1, Math.floor(pos));
      const next = Math.min(srcLen - 1, idx + 1);
      const frac = pos - idx;
      const sample = Math.max(-1, Math.min(1, mono[idx] + (mono[next] - mono[idx]) * frac));
      view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    }
    return { audioBase64: uint8ToBase64(new Uint8Array(wavBuf)), format: "wav" };
  } catch {
    const audioBase64 = await blobToBase64(blob);
    return { audioBase64, format: fallbackFormat };
  }
}

function isIosTouchDevice() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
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

const PIXEL_IMG_STYLE = {
  imageRendering: "pixelated",
  userSelect: "none",
  display: "block",
};

export default function SushiGame({
  userId,
  vocabDeck = [],
  circuitMode = false,
  circuitGoalPlates = CIRCUIT_GOAL_PLATES,
  showCareerStats = false,
  showCareerStatsDesktop = false,
  onCompleteStage,
  onBankReadingWords,
  onNotify,
}) {
  const effectiveCircuitGoal = Math.max(3, Number(circuitGoalPlates || CIRCUIT_GOAL_PLATES));
  const storageKey = `kotonoha_sushi_rpg_v2:${userId || "local"}`;
  const [save, setSave] = useState(() => ({
    ...DEFAULT_SAVE,
    ...readLocalJson(storageKey, DEFAULT_SAVE),
  }));

  // Lock fullscreen container to exact viewport + detect desktop fine pointer for normal keyboard mode
  const [viewport, setViewport] = useState({ width: 390, height: 844, offsetTop: 0, finePointer: false });
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const syncViewport = () => {
      const vv = window.visualViewport;
      const finePointer = Boolean(window.matchMedia?.("(pointer: fine)")?.matches);
      setViewport({
        width: Math.round(vv?.width || window.innerWidth),
        height: Math.round(vv?.height || window.innerHeight),
        offsetTop: Math.round(vv?.offsetTop || 0),
        finePointer,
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

  const isDesktop = viewport.width >= 820 && viewport.finePointer;
  const isLandscape = viewport.width > viewport.height && viewport.width >= 540;
  const isSideSplit = isLandscape && !isDesktop;
  const isKeyboardCompact = !isSideSplit && !isDesktop && viewport.height < 560;
  const renderCareerPanel = showCareerStats || (showCareerStatsDesktop && isDesktop);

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
  // Auto-default to normal physical keyboard on Desktop, built-in 3x3 Flick Keyboard on touch mobile!
  const [systemKeyboardOverride, setSystemKeyboardOverride] = useState(null);
  const useSystemKeyboard = systemKeyboardOverride !== null ? systemKeyboardOverride : isDesktop;
  const setUseSystemKeyboard = useCallback((val) => {
    setSystemKeyboardOverride(Boolean(val));
  }, []);
  const isComposingRef = useRef(false);
  const currentTimeMode = isNightTime() ? "night" : "day";
  const currentSeason = getCurrentSeason();
  const [doorOpening, setDoorOpening] = useState(false);
  const [curtainPhase, setCurtainPhase] = useState("idle"); // "idle" | "closing" | "opening"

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

  // Active Order
  const [currentOrder, setCurrentOrder] = useState(null);
  const [orderProgress, setOrderProgress] = useState(100);
  const [inputValue, setInputValue] = useState("");
  const [hintRevealed, setHintRevealed] = useState(false);
  const [portraitEating, setPortraitEating] = useState(false);
  const [servingBeat, setServingBeat] = useState(false);
  const [counterBonus, setCounterBonus] = useState(null); // { id, xPct, yPct, yen } clickable Lucky Bell in the bar!
  const [typingPulse, setTypingPulse] = useState(0);
  const [canvasEvent, setCanvasEvent] = useState(null);
  const serveBeatTimerRef = useRef(null);
  const bonusExpireTimerRef = useRef(null);

  // Fever & Boosts
  const [feverGauge, setFeverGauge] = useState(0);
  const [feverActive, setFeverActive] = useState(false);
  const [lastOrderActive, setLastOrderActive] = useState(false);
  const [wasabiCharges, setWasabiCharges] = useState(0);
  const [boostStock, setBoostStock] = useState({ tea: 2, wasabi: 1, hint: 3 });

  // Feedback & Mic Recording (Hands-Free 3-Attempt Voice Mode)
  const [feedback, setFeedback] = useState(null);
  const [milestoneBanner, setMilestoneBanner] = useState("");
  const [voiceState, setVoiceState] = useState("idle"); // "idle" | "recording" | "transcribing"
  const [voiceHeard, setVoiceHeard] = useState("");
  const [voiceAttempts, setVoiceAttempts] = useState(0); // 0..3 wrong attempts on current word
  const [voiceBuzzFlash, setVoiceBuzzFlash] = useState(false);
  const milestoneTimerRef = useRef(null);
  const voiceBuzzTimerRef = useRef(null);

  const inputRef = useRef(null);
  const speechRecRef = useRef(null);
  const voiceRestartTimerRef = useRef(null);
  const startAutoVoiceListenRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const vadRafRef = useRef(0);
  const vadCtxRef = useRef(null);
  const recordStopTimerRef = useRef(null);
  const voiceSessionRef = useRef(0);
  const manualVoiceRef = useRef(false);
  const useServerVoiceRef = useRef(false);
  const voiceAttemptsRef = useRef(0);
  const orderReadyAtRef = useRef(0);
  const lastWrongRef = useRef({ text: "", at: 0 });
  const currentOrderRef = useRef(currentOrder);
  const statusRef = useRef(status);
  const inputModeRef = useRef(inputMode);
  const servingBeatRef = useRef(servingBeat);
  const handleServeRef = useRef(null);
  const handleSpoilRef = useRef(null);
  const kanjiReadingsMapRef = useRef(null);
  const sessionStartRef = useRef(0);
  const servedWordsInShiftRef = useRef(0);
  const bankedWordsInShiftRef = useRef(0);
  const retryQueueRef = useRef([]); // In-shift SRS queue: missed words return 2-3 orders later!
  const recentWordsRef = useRef([]); // Rolling 20-word cooldown so the same words NEVER ping-pong!
  const impatientNotifiedRef = useRef(false);
  const lastOrderAnnouncedRef = useRef(false);
  const orderStartedAtRef = useRef(0);
  const feverTimerRef = useRef(null);
  const saveRef = useRef(save);
  const upgradesRef = useRef(save?.upgrades || DEFAULT_SAVE.upgrades);
  const timeLeftRef = useRef(75);
  const servedCountRef = useRef(0);
  const omakaseRushTriggeredRef = useRef(false);
  const cloudPushTimerRef = useRef(null);
  const cloudMissingTableRef = useRef(false);
  const lastCloudPullRef = useRef(0);
  const [cloudSyncState, setCloudSyncState] = useState("idle"); // "idle" | "syncing" | "synced" | "missing_table" | "local"

  useEffect(() => {
    saveRef.current = save;
    upgradesRef.current = save?.upgrades || DEFAULT_SAVE.upgrades;
  }, [save]);

  useEffect(() => {
    timeLeftRef.current = timeLeft;
  }, [timeLeft]);

  useEffect(() => {
    servedCountRef.current = servedCount;
  }, [servedCount]);

  const pullAndMergeCloudSave = useCallback(
    async ({ force = false } = {}) => {
      if (!isValidSupabaseUserId(userId)) {
        setCloudSyncState("local");
        return;
      }
      const now = Date.now();
      if (!force && now - lastCloudPullRef.current < 3000) return;
      lastCloudPullRef.current = now;

      setCloudSyncState("syncing");
      const res = await fetchKaitenCloudSave(userId);
      if (res.status === "missing_table") {
        cloudMissingTableRef.current = true;
        setCloudSyncState("missing_table");
        return;
      }
      cloudMissingTableRef.current = false;
      if (res.status === "ok" && res.save) {
        const merged = mergeKaitenSaves(saveRef.current, res.save, DEFAULT_SAVE);
        writeLocalJson(storageKey, merged);
        saveRef.current = merged;
        setSave(merged);
        setCloudSyncState("synced");
        // Push back merged progress if local had newer XP/served/upgrades than cloud
        if (
          (merged.xp || 0) > (res.save.xp || 0) ||
          (merged.totalServed || 0) > (res.save.totalServed || 0) ||
          (merged.yen || 0) !== (res.save.yen || 0)
        ) {
          void upsertKaitenCloudSave(userId, merged, DEFAULT_SAVE);
        }
      } else if (res.status === "empty") {
        // First time syncing this account -> seed cloud with current local progress!
        if ((saveRef.current?.xp || 0) > 0 || (saveRef.current?.totalServed || 0) > 0 || (saveRef.current?.yen || 0) > 0) {
          const up = await upsertKaitenCloudSave(userId, saveRef.current, DEFAULT_SAVE);
          setCloudSyncState(up.status === "ok" ? "synced" : up.status === "missing_table" ? "missing_table" : "local");
        } else {
          setCloudSyncState("synced");
        }
      } else {
        setCloudSyncState("local");
      }
    },
    [storageKey, userId],
  );

  // Initial local load (plus orphaned guest save recovery) + Supabase Cloud Sync merge on mount / tab focus
  useEffect(() => {
    let localInitial = {
      ...DEFAULT_SAVE,
      ...readLocalJson(storageKey, DEFAULT_SAVE),
    };
    if (isValidSupabaseUserId(userId)) {
      const guestSave = readLocalJson("kotonoha_sushi_rpg_v2:local", null);
      if (guestSave && ((guestSave.xp || 0) > 0 || (guestSave.totalServed || 0) > 0)) {
        localInitial = mergeKaitenSaves(localInitial, guestSave, DEFAULT_SAVE);
        writeLocalJson(storageKey, localInitial);
      }
    }
    saveRef.current = localInitial;
    cloudMissingTableRef.current = false;
    queueMicrotask(() => {
      setSave(localInitial);
      void pullAndMergeCloudSave({ force: true });
    });

    const handleResumeSync = () => {
      if (document.visibilityState === "hidden") {
        if (cloudPushTimerRef.current) {
          window.clearTimeout(cloudPushTimerRef.current);
          cloudPushTimerRef.current = null;
          if (isValidSupabaseUserId(userId) && !cloudMissingTableRef.current && saveRef.current) {
            void upsertKaitenCloudSave(userId, saveRef.current, DEFAULT_SAVE);
          }
        }
        return;
      }
      void pullAndMergeCloudSave({ force: false });
    };
    const handlePageHideFlush = () => {
      if (cloudPushTimerRef.current) {
        window.clearTimeout(cloudPushTimerRef.current);
        cloudPushTimerRef.current = null;
        if (isValidSupabaseUserId(userId) && !cloudMissingTableRef.current && saveRef.current) {
          void upsertKaitenCloudSave(userId, saveRef.current, DEFAULT_SAVE);
        }
      }
    };
    const handleLiveCloudUpdate = (ev) => {
      const row = ev?.detail;
      const remoteData = row?.save_data;
      if (!remoteData || typeof remoteData !== "object") return;
      const remoteNormalized = {
        ...remoteData,
        xp: Math.max(Number(remoteData.xp || 0), Number(row?.xp || 0)),
        yen: Math.max(Number(remoteData.yen || 0), Number(row?.yen || 0)),
        totalServed: Math.max(Number(remoteData.totalServed || 0), Number(row?.total_served || 0)),
      };
      const merged = mergeKaitenSaves(saveRef.current, remoteNormalized, DEFAULT_SAVE);
      writeLocalJson(storageKey, merged);
      saveRef.current = merged;
      setSave(merged);
      setCloudSyncState("synced");
    };
    const handleForceSync = () => {
      void pullAndMergeCloudSave({ force: true });
    };
    const handleKaitenReset = () => {
      const fresh = { ...DEFAULT_SAVE, upgrades: { ...DEFAULT_SAVE.upgrades } };
      writeLocalJson(storageKey, fresh);
      saveRef.current = fresh;
      setSave(fresh);
    };

    document.addEventListener("visibilitychange", handleResumeSync);
    window.addEventListener("focus", handleResumeSync);
    window.addEventListener("pagehide", handlePageHideFlush);
    window.addEventListener("online", handleForceSync);
    window.addEventListener("kotonoha:cloud-save-updated", handleLiveCloudUpdate);
    window.addEventListener("kotonoha:force-sync", handleForceSync);
    window.addEventListener("kotonoha:kaiten-reset", handleKaitenReset);

    return () => {
      document.removeEventListener("visibilitychange", handleResumeSync);
      window.removeEventListener("focus", handleResumeSync);
      window.removeEventListener("pagehide", handlePageHideFlush);
      window.removeEventListener("online", handleForceSync);
      window.removeEventListener("kotonoha:cloud-save-updated", handleLiveCloudUpdate);
      window.removeEventListener("kotonoha:force-sync", handleForceSync);
      window.removeEventListener("kotonoha:kaiten-reset", handleKaitenReset);
    };
  }, [pullAndMergeCloudSave, storageKey, userId]);

  const rankInfo = useMemo(() => getKaitenRankForXp(save?.xp || 0), [save?.xp]);
  const unlockedTier = rankInfo.current.tier || 1;
  const chefPortrait = getChefPortraitForLevel(rankInfo.current.level);
  const restaurantTier = getRestaurantTierForLevel(rankInfo.current.level);
  const nextChefEvolutionLevel = chefPortrait.nextLevel;
  const xpIntoLevel = Math.max(0, (save?.xp || 0) - rankInfo.current.minXp);
  const xpSpan = rankInfo.next ? Math.max(1, rankInfo.next.minXp - rankInfo.current.minXp) : 1;
  const xpToNext = rankInfo.next ? Math.max(0, rankInfo.next.minXp - (save?.xp || 0)) : 0;

  // Kanji-only, zero-squiggle sanitized vocabulary pool (no hiragana-only copy words, no ～ prefixes!)
  const wordPool = useMemo(() => {
    const merged = new Map();
    for (const item of extendedDict) {
      if (item.tier <= unlockedTier) {
        const clean = sanitizeKaitenWordEntry(item);
        if (clean) merged.set(clean.word, clean);
      }
    }
    for (const item of KAITEN_VOCAB) {
      if (item.tier <= unlockedTier) {
        const clean = sanitizeKaitenWordEntry(item);
        if (clean) merged.set(clean.word, clean);
      }
    }
    for (const card of vocabDeck || []) {
      const clean = sanitizeKaitenWordEntry({
        tier: 0,
        word: card?.word,
        reading: card?.reading,
        meaning: card?.meaning || "Mined word",
        clue: "",
        cloze: "",
      });
      if (clean) merged.set(clean.word, clean);
    }
    return [...merged.values()];
  }, [extendedDict, unlockedTier, vocabDeck]);

  const wordLookupMap = useMemo(() => {
    const map = new Map();
    for (const w of wordPool) map.set(w.word, w);
    for (const w of KAITEN_VOCAB) if (!map.has(w.word)) map.set(w.word, w);
    return map;
  }, [wordPool]);

  // Full Kanji -> Kana readings map across all 4,400+ dictionary words so Voice Mode resolves Japanese homophones accurately!
  const kanjiReadingsMap = useMemo(() => {
    const map = new Map();
    const addEntry = (wordRaw, readingRaw, altRaw = []) => {
      const w = normalizeJp(wordRaw);
      if (!w) return;
      let set = map.get(w);
      if (!set) {
        set = new Set();
        map.set(w, set);
      }
      const r = normalizeJp(readingRaw);
      if (r) set.add(r);
      for (const alt of altRaw || []) {
        const na = normalizeJp(alt);
        if (na) set.add(na);
      }
    };
    for (const w of extendedDict) addEntry(w.word, w.reading);
    for (const w of KAITEN_VOCAB) addEntry(w.word, w.reading);
    for (const w of wordPool) addEntry(w.word, w.reading, w.altReadings);
    return map;
  }, [extendedDict, wordPool]);

  const flushCloudSave = useCallback(
    (explicitSave = null) => {
      window.clearTimeout(cloudPushTimerRef.current);
      cloudPushTimerRef.current = null;
      if (!isValidSupabaseUserId(userId) || cloudMissingTableRef.current) return;
      const target = explicitSave || saveRef.current;
      if (!target) return;
      setCloudSyncState("syncing");
      upsertKaitenCloudSave(userId, target, DEFAULT_SAVE).then((res) => {
        if (res.status === "missing_table") {
          cloudMissingTableRef.current = true;
          setCloudSyncState("missing_table");
        } else if (res.status === "ok") {
          setCloudSyncState("synced");
          // If another device had higher XP/level/upgrades in Supabase, adopt the merged save immediately
          if (
            res.save &&
            ((res.save.xp || 0) > (saveRef.current?.xp || 0) ||
              (res.save.totalServed || 0) > (saveRef.current?.totalServed || 0))
          ) {
            writeLocalJson(storageKey, res.save);
            saveRef.current = res.save;
            setSave(res.save);
          }
        } else {
          setCloudSyncState("local");
        }
      });
    },
    [storageKey, userId],
  );

  const persistSave = useCallback(
    (updater, { immediateCloud = false } = {}) => {
      setSave((prev) => {
        const next = updater(prev);
        writeLocalJson(storageKey, next);
        saveRef.current = next;
        if (isValidSupabaseUserId(userId) && !cloudMissingTableRef.current) {
          window.clearTimeout(cloudPushTimerRef.current);
          if (immediateCloud) {
            flushCloudSave(next);
          } else {
            cloudPushTimerRef.current = window.setTimeout(() => {
              flushCloudSave(saveRef.current);
            }, 1100);
          }
        }
        return next;
      });
    },
    [flushCloudSave, storageKey, userId],
  );

  const toggleSfx = useCallback(() => {
    setSfxOff((prev) => {
      const next = !prev;
      setSfxMuted(next);
      setBgmMuted(next);
      setBgmOff(next);
      if (next) {
        stopCharacterVoice();
        stopBakedVoices();
      } else if (status === "playing" && inputMode !== "voice") {
        startIzakayaBgm();
      }
      return next;
    });
  }, [inputMode, status]);

  const stopRecording = useCallback((releaseStream = false) => {
    window.clearTimeout(recordStopTimerRef.current);
    window.clearTimeout(voiceRestartTimerRef.current);
    window.cancelAnimationFrame(vadRafRef.current);
    if (speechRecRef.current) {
      try {
        speechRecRef.current.onresult = null;
        speechRecRef.current.onerror = null;
        speechRecRef.current.onend = null;
        speechRecRef.current.onstart = null;
        speechRecRef.current.abort();
      } catch {}
      speechRecRef.current = null;
    }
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

  // Seamless mid-game switcher between Typing and Voice mode!
  const handleSwitchInputModeMidGame = useCallback(
    (nextMode) => {
      if (nextMode === inputMode) return;
      if (nextMode === "voice") {
        stopCharacterVoice();
        stopBakedVoices();
        stopIzakayaBgm();
        setInputValue("");
        setVoiceHeard("");
        setVoiceAttempts(0);
        voiceAttemptsRef.current = 0;
        setVoiceBuzzFlash(false);
        setVoiceState("idle");
        // Pre-warm microphone permission inside user tap gesture (critical on iOS Safari!)
        if (navigator.mediaDevices?.getUserMedia && !mediaStreamRef.current) {
          void navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => {
            if (inputModeRef.current === "voice" || statusRef.current === "playing") {
              mediaStreamRef.current = s;
            } else {
              s.getTracks().forEach((t) => t.stop());
            }
          }).catch(() => {});
        }
        setInputMode("voice");
      } else {
        voiceSessionRef.current += 1;
        stopRecording(true);
        setVoiceState("idle");
        setVoiceHeard("");
        setVoiceAttempts(0);
        voiceAttemptsRef.current = 0;
        setVoiceBuzzFlash(false);
        setInputMode("type");
        if (!bgmOff && status === "playing") startIzakayaBgm();
      }
    },
    [bgmOff, inputMode, status, stopRecording],
  );

  const minedWordsSet = useMemo(() => {
    const s = new Set();
    for (const card of vocabDeck || []) {
      const clean = sanitizeKaitenWordEntry({ word: card?.word, reading: card?.reading, meaning: card?.meaning || "Mined" });
      if (clean?.word) s.add(clean.word);
    }
    return s;
  }, [vocabDeck]);

  const pickNextOrder = useCallback(
    (avoidWord = "", { nextPlateIndex = 0, allowOmakase = false } = {}) => {
      const missedMap = saveRef.current?.missed || {};
      const fsrsMap = saveRef.current?.fsrs || {};
      const sourcePool = wordPool;
      const vipChar = KAITEN_CHARACTERS.find((c) => c.isVip) || KAITEN_CHARACTERS[0];

      // Smart FSRS + Cross-Pillar Mined Word Picker with rolling 20-word anti-repeat cooldown!
      const buildAvoidSet = (extraWord = "") => {
        const set = new Set(recentWordsRef.current);
        if (extraWord) set.add(extraWord);
        return set;
      };
      const recordRecentWord = (word) => {
        if (!word) return;
        recentWordsRef.current = [...recentWordsRef.current.filter((w) => w !== word), word].slice(-20);
      };
      const pickUniqueWord = (excludedSet) => {
        const smart = pickSmartFsrsWord({
          pool: sourcePool,
          fsrsMap,
          missedMap,
          minedWordsSet,
          avoidSet: excludedSet,
        });
        if (smart && !excludedSet.has(smart.word)) {
          excludedSet.add(smart.word);
          return smart;
        }
        return sanitizeKaitenWordEntry(KAITEN_VOCAB[0]) || KAITEN_VOCAB[0];
      };

      // BOSS RUSH: Chef Moreau's 3-Word Omakase Critique Wave!
      // Triggers every 10th plate in Endless, or once during the final 15s of Timed Rush!
      const isEndlessBoss = allowOmakase && gameMode === "endless" && nextPlateIndex > 0 && nextPlateIndex % 10 === 0;
      const isRushBoss =
        allowOmakase &&
        gameMode === "rush" &&
        timeLeftRef.current <= 15 &&
        !omakaseRushTriggeredRef.current;

      if (isEndlessBoss || isRushBoss) {
        if (isRushBoss) omakaseRushTriggeredRef.current = true;
        const used = buildAvoidSet(avoidWord);
        const courses = [pickUniqueWord(used), pickUniqueWord(used), pickUniqueWord(used)];
        courses.forEach((c) => recordRecentWord(c.word));
        playOmakaseWaveSfx();
        hapticBoss();
        setPortraitEating(false);
        impatientNotifiedRef.current = false;
        return {
          ...courses[0],
          id: `omakase_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          orderType: "read",
          promptLine: courses[0].word,
          isVip: true,
          isOmakase: true,
          omakaseCourses: courses,
          omakaseStep: 0,
          character: vipChar,
          sushiIndex: 0,
        };
      }

      // In-shift SRS retry queue: missed words come back 2-3 orders later so you nail them!
      let chosen = null;
      if (retryQueueRef.current.length > 0) {
        retryQueueRef.current = retryQueueRef.current.map((q) => ({ ...q, wait: q.wait - 1 }));
        const dueIdx = retryQueueRef.current.findIndex((q) => q.wait <= 0 && q.item.word !== avoidWord);
        if (dueIdx >= 0) {
          chosen = retryQueueRef.current[dueIdx].item;
          retryQueueRef.current.splice(dueIdx, 1);
        }
      }

      if (!chosen) {
        chosen = pickUniqueWord(buildAvoidSet(avoidWord));
      }
      if (!chosen) chosen = sanitizeKaitenWordEntry(KAITEN_VOCAB[0]) || KAITEN_VOCAB[0];
      recordRecentWord(chosen.word);

      const catLv = Number(upgradesRef.current?.cat || 0);
      const isVip = Math.random() < 0.15 + catLv * 0.035;
      const regularChars = KAITEN_CHARACTERS.filter((c) => !c.isVip);
      const character = isVip ? vipChar : pickRandom(regularChars);

      if (isVip) playVipBell();
      setPortraitEating(false);
      impatientNotifiedRef.current = false;

      return {
        ...chosen,
        id: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        orderType: "read",
        promptLine: chosen.word,
        isVip,
        isOmakase: false,
        character,
        sushiIndex: Math.floor(Math.random() * 6),
      };
    },
    [gameMode, minedWordsSet, wordPool],
  );

  const getOrderDurationMs = useCallback(
    (order) => {
      const kettleLv = Number(upgradesRef.current?.kettle || 0);
      if (order?.isOmakase) {
        // Generous 24s boss platter timer (+kettle bonus), also topped up on each course served!
        return (24000 + kettleLv * 2200) * (feverActive ? 1.25 : 1);
      }
      let ms = BASE_ORDER_TIME_MS + kettleLv * 1800;
      if (order?.isVip) ms *= 0.9;
      if (feverActive) ms *= 1.35;
      return ms;
    },
    [feverActive],
  );

  const flushReadingWords = useCallback(() => {
    const unbanked = servedWordsInShiftRef.current - bankedWordsInShiftRef.current;
    if (unbanked > 0) {
      bankedWordsInShiftRef.current = servedWordsInShiftRef.current;
      onBankReadingWords?.(unbanked, `KaitenKotoba (${unbanked} ${unbanked === 1 ? "word" : "words"} served)`);
    }
  }, [onBankReadingWords]);

  const finishGame = useCallback(() => {
    voiceSessionRef.current += 1;
    setStatus("gameover");
    stopIzakayaBgm();
    stopCharacterVoice();
    stopBakedVoices();
    stopRecording(true);
    setBgmFever(false);
    setBgmUrgent(false);
    setLastOrderActive(false);
    window.clearTimeout(feverTimerRef.current);
    setFeverActive(false);
    setVoiceState("idle");
    persistSave(
      (prev) => ({
        ...prev,
        shiftsCompleted: (prev.shiftsCompleted || 0) + 1,
      }),
      { immediateCloud: true },
    );
    flushReadingWords();
  }, [flushReadingWords, persistSave, stopRecording]);

  const handleSpoil = useCallback(
    (order, customHeard = "") => {
      if (!order) return;
      playSpoilSfx();
      hapticError();
      setPortraitEating(false);

      // Queue this missed word to come back in 2-3 orders during the same shift!
      if (!retryQueueRef.current.some((q) => q.item.word === order.word)) {
        retryQueueRef.current.push({ item: order, wait: 2 + Math.floor(Math.random() * 2) });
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
        heard: customHeard,
      });

      persistSave((prev) => ({
        ...prev,
        missed: {
          ...(prev.missed || {}),
          [order.word]: (prev.missed?.[order.word] || 0) + 1,
        },
        fsrs: {
          ...(prev.fsrs || {}),
          [order.word]: updateFsrsCard(prev.fsrs?.[order.word], {
            correct: false,
            responseMs: Math.max(1000, performance.now() - orderStartedAtRef.current),
            usedHint: hintRevealed,
          }),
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

  const triggerBanner = useCallback((msg) => {
    setMilestoneBanner(msg);
    window.clearTimeout(milestoneTimerRef.current);
    milestoneTimerRef.current = window.setTimeout(() => setMilestoneBanner(""), 2200);
  }, []);

  const handleServe = useCallback(
    (order) => {
      if (!order || servingBeat) return;
      const nextCombo = combo + 1;
      const isFast = orderProgress >= 72;
      const isComboMilestone = nextCombo > 0 && nextCombo % 5 === 0;
      const isOmakase = Boolean(order.isOmakase && Array.isArray(order.omakaseCourses));
      const omakaseStep = isOmakase ? Number(order.omakaseStep || 0) : 0;
      const isOmakaseStepMid = isOmakase && omakaseStep < order.omakaseCourses.length - 1;
      const isOmakaseClear = isOmakase && omakaseStep >= order.omakaseCourses.length - 1;

      if (isOmakaseClear) {
        playOmakasePerfectSfx();
        hapticBoss();
      } else {
        playServeChime(nextCombo, order.isVip || isOmakase, isFast || isOmakase);
        if (isComboMilestone) {
          hapticCombo();
          window.setTimeout(() => playComboMilestoneSfx(nextCombo), 90);
        } else {
          hapticSuccess();
        }
      }

      const knifeLv = Number(upgradesRef.current?.knife || 0);
      const beltLv = Number(upgradesRef.current?.belt || 0);
      const catLv = Number(upgradesRef.current?.cat || 0);
      const charId = order.character?.id || "shiba";
      const prevHeartPts = Number(saveRef.current?.friendship?.[charId] || 0);
      const heartGain = isOmakaseClear ? 3 : order.isVip ? 2 : 1;
      const heartLv = getHeartLevel(prevHeartPts);
      const nextHeartLv = getHeartLevel(prevHeartPts + heartGain);
      const heartMult = 1 + (heartLv - 1) * 0.05;

      // Balanced long-term RPG economy (gradual Lv.1 -> Lv.50 climb & earned shop upgrades!)
      const baseYen = 35 + Math.min(45, combo * 3);
      const vipYenMult = isOmakaseClear ? 3 : isOmakaseStepMid ? 1.3 : order.isVip ? 1.8 : 1;
      const feverYenMult = feverActive ? 1.4 : 1;
      const wasabiMult = wasabiCharges > 0 ? 1.5 : 1;
      const fastMult = isFast ? 1.15 : 1;
      const knifeMult = 1 + knifeLv * 0.1;

      const milestoneYen = isComboMilestone ? 75 + Math.min(125, nextCombo * 5) : 0;
      const rawYen = Math.round(baseYen * vipYenMult * feverYenMult * wasabiMult * fastMult * knifeMult * heartMult);
      const earnedYen = Math.min(900, rawYen) + milestoneYen;

      const baseXp = 12 + Math.min(12, Math.floor(combo / 2));
      const vipXpMult = isOmakaseClear ? 2.5 : isOmakaseStepMid ? 1.25 : order.isVip ? 1.6 : 1;
      const feverXpMult = feverActive ? 1.35 : 1;
      const lastOrderXpMult = lastOrderActive ? 1.25 : 1;
      const beltMult = 1 + beltLv * 0.08;
      const earnedXp = Math.min(120, Math.round(baseXp * vipXpMult * feverXpMult * lastOrderXpMult * fastMult * beltMult));

      if (wasabiCharges > 0 && !isOmakaseStepMid) setWasabiCharges((c) => Math.max(0, c - 1));

      if (isOmakaseClear) {
        triggerBanner(`★★★ OMAKASE PERFECT! 3× +¥${earnedYen}`);
      } else if (isOmakaseStepMid) {
        triggerBanner(`★ COURSE ${omakaseStep + 1}/3 SERVED!`);
      } else if (isComboMilestone) {
        triggerBanner(`🔥 ${nextCombo}× COMBO! +¥${milestoneYen}`);
      } else if (nextHeartLv > heartLv) {
        playHeartUpSfx();
        triggerBanner(`♥ ${order.character?.jpName || "Regular"} Lv.${nextHeartLv}! +5% tips`);
      }

      if (isOmakaseClear) {
        setCanvasEvent({
          id: `ev_${Date.now()}`,
          type: "omakase_clear",
          sushiIndex: order.sushiIndex,
          isVip: true,
          text: `3× OMAKASE +¥${earnedYen}`,
        });
      } else if (isOmakaseStepMid) {
        setCanvasEvent({
          id: `ev_${Date.now()}`,
          type: "omakase_step",
          sushiIndex: (order.sushiIndex + omakaseStep) % 6,
          isVip: true,
          text: `COURSE ${omakaseStep + 1}/3 ★`,
        });
      } else {
        setCanvasEvent({
          id: `ev_${Date.now()}`,
          type: "serve",
          sushiIndex: order.sushiIndex,
          isVip: order.isVip || isComboMilestone,
          text: `${order.isVip ? "VIP " : isFast ? "⚡ " : ""}+¥${earnedYen}`,
        });
      }

      setPortraitEating(true);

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
      servedWordsInShiftRef.current += 1;
      // Incrementally bank reading words every 10 plates so long Endless shifts are always recorded!
      if (servedWordsInShiftRef.current - bankedWordsInShiftRef.current >= 10) {
        flushReadingWords();
      }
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
        xp: earnedXp,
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
          bountyYen += 250;
          bountyXp += 50;
          playBountyClaimSfx();
          triggerBanner("Bounty Clear! +¥250");
        }
        if (nextDailyCombo >= 5 && !nextClaimed.combo5) {
          nextClaimed.combo5 = true;
          bountyYen += 350;
          bountyXp += 65;
          playBountyClaimSfx();
          triggerBanner("Combo Bounty! +¥350");
        }
        if (nextDailyVip >= 1 && !nextClaimed.vip1) {
          nextClaimed.vip1 = true;
          bountyYen += 500;
          bountyXp += 80;
          playBountyClaimSfx();
          triggerBanner("VIP Bounty! +¥500");
        }

        const nextMissed = { ...(prev.missed || {}) };
        if (nextMissed[order.word]) {
          nextMissed[order.word] = Math.max(0, nextMissed[order.word] - 1);
          if (nextMissed[order.word] === 0) delete nextMissed[order.word];
        }
        const nextFriendship = {
          ...(prev.friendship || {}),
          [charId]: (prev.friendship?.[charId] || 0) + heartGain,
        };
        const nextStar = Math.min(
          5.0,
          Math.round(((prev.starRating || 1.0) + (isOmakaseClear ? 0.15 : order.isVip ? 0.08 : 0.02)) * 100) / 100,
        );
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
          fsrs: {
            ...(prev.fsrs || {}),
            [order.word]: updateFsrsCard(prev.fsrs?.[order.word], {
              correct: true,
              responseMs: Math.max(400, performance.now() - orderStartedAtRef.current),
              usedHint: hintRevealed,
            }),
          },
        };
      });

      // Spawn a clickable Lucky Golden Bell on the counter every 6 served plates so your eyes love watching the bar!
      if (nextServed > 0 && nextServed % 6 === 0 && !isOmakaseStepMid) {
        const bonusYen = 120 + Math.min(120, nextCombo * 8);
        setCounterBonus({
          id: `bell_${Date.now()}`,
          xPct: 22 + Math.floor(Math.random() * 56),
          yPct: 48,
          yen: bonusYen,
        });
        window.clearTimeout(bonusExpireTimerRef.current);
        bonusExpireTimerRef.current = window.setTimeout(() => setCounterBonus(null), 6500);
      }

      if (gameMode === "circuit" && nextServed >= effectiveCircuitGoal) {
        window.setTimeout(() => finishGame(), 700);
        return;
      }

      // Snappy 360ms Serve Payoff Beat: lets your eyes enjoy the knife slash, flying sushi & customer bite before the next word snaps in!
      setServingBeat(true);
      setInputValue("");
      setVoiceHeard("");
      window.clearTimeout(serveBeatTimerRef.current);
      serveBeatTimerRef.current = window.setTimeout(() => {
        setServingBeat(false);
        if (isOmakaseStepMid) {
          const nextStep = omakaseStep + 1;
          const nextCourse = order.omakaseCourses[nextStep];
          setCurrentOrder({
            ...order,
            ...nextCourse,
            id: `${order.id}_c${nextStep}`,
            promptLine: nextCourse.word,
            omakaseStep: nextStep,
            sushiIndex: nextStep % 6,
          });
          const dur = getOrderDurationMs(order);
          orderStartedAtRef.current = Math.min(performance.now(), orderStartedAtRef.current + dur * 0.35);
          if (inputMode === "type" && useSystemKeyboard) {
            window.setTimeout(() => inputRef.current?.focus?.(), 40);
          }
          return;
        }

        const next = pickNextOrder(order.word, { nextPlateIndex: nextServed + 1, allowOmakase: true });
        if (next.isOmakase) {
          triggerBanner("★ OMAKASE CRITIQUE · 3-COURSE 5×!");
        }
        setCurrentOrder(next);
        orderStartedAtRef.current = performance.now();
        setOrderProgress(100);
        if (inputMode === "type" && useSystemKeyboard) {
          window.setTimeout(() => inputRef.current?.focus?.(), 40);
        }
      }, 360);
    },
    [
      combo,
      effectiveCircuitGoal,
      feverActive,
      finishGame,
      flushReadingWords,
      gameMode,
      getOrderDurationMs,
      hintRevealed,
      inputMode,
      lastOrderActive,
      orderProgress,
      persistSave,
      pickNextOrder,
      score,
      servedCount,
      servingBeat,
      sfxOff,
      triggerBanner,
      useSystemKeyboard,
      wasabiCharges,
    ],
  );

  // Keep stable refs synced so hands-free voice NEVER restarts on patience ticks or order transitions!
  useEffect(() => {
    currentOrderRef.current = currentOrder;
    // Reset 3-attempt counter & grace window smoothly whenever a new order arrives
    voiceAttemptsRef.current = 0;
    setVoiceAttempts(0);
    setVoiceBuzzFlash(false);
    setVoiceHeard("");
    lastWrongRef.current = { text: "", at: 0 };
    orderReadyAtRef.current = performance.now() + 420;
  }, [currentOrder?.id]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    inputModeRef.current = inputMode;
  }, [inputMode]);

  useEffect(() => {
    servingBeatRef.current = servingBeat;
  }, [servingBeat]);

  useEffect(() => {
    handleServeRef.current = handleServe;
  }, [handleServe]);

  useEffect(() => {
    handleSpoilRef.current = handleSpoil;
  }, [handleSpoil]);

  useEffect(() => {
    kanjiReadingsMapRef.current = kanjiReadingsMap;
  }, [kanjiReadingsMap]);

  // Unified 3-Attempt Hands-Free Grader:
  // - Match (interim or final) -> instant ding + move to next word (mic stays live!)
  // - Wrong word (attempts 1 & 2) -> short buzz + haptic + keep listening (does NOT spoil!)
  // - Wrong word (attempt 3) -> counts as incorrect, reveals answer, moves to next word (mic stays live!)
  const evaluateVoiceCandidates = useCallback((candidates, { isFinal = false } = {}) => {
    const order = currentOrderRef.current;
    if (!order || statusRef.current !== "playing" || inputModeRef.current !== "voice" || servingBeatRef.current) {
      return "ignored";
    }
    if (performance.now() < orderReadyAtRef.current) {
      return "ignored";
    }

    const cleanList = (candidates || []).map((c) => String(c || "").trim()).filter(Boolean);
    if (!cleanList.length) return "ignored";

    const readingsMap = kanjiReadingsMapRef.current;
    for (const cand of cleanList) {
      if (
        isStrictJapaneseMatch(cand, order.word, order.reading, {
          allowPoliteTail: true,
          altReadings: order.altReadings,
          kanjiReadingsMap: readingsMap,
        })
      ) {
        orderReadyAtRef.current = performance.now() + 750;
        voiceAttemptsRef.current = 0;
        setVoiceAttempts(0);
        setVoiceBuzzFlash(false);
        setVoiceHeard(cand);
        handleServeRef.current?.(order);
        return "matched";
      }
    }

    if (!isFinal) return "interim";

    // Only count as a real spoken attempt if it contains Japanese characters
    const primaryHeard = cleanList.find((c) => /[\u3040-\u30ff\u4e00-\u9faf]/.test(c)) || "";
    const normHeard = normalizeJp(primaryHeard);
    if (!normHeard) return "ignored";

    // Prevent double-buzzing the exact same utterance
    const now = performance.now();
    if (lastWrongRef.current.text === normHeard && now - lastWrongRef.current.at < 950) {
      return "ignored";
    }
    lastWrongRef.current = { text: normHeard, at: now };

    const nextAttempts = voiceAttemptsRef.current + 1;
    voiceAttemptsRef.current = nextAttempts;
    setVoiceAttempts(nextAttempts);
    setVoiceHeard(primaryHeard);

    if (nextAttempts < 3) {
      // Buzz gently + give remaining attempts without spoiling or breaking combo!
      playVoiceWrongBuzzSfx();
      hapticError();
      setVoiceBuzzFlash(true);
      window.clearTimeout(voiceBuzzTimerRef.current);
      voiceBuzzTimerRef.current = window.setTimeout(() => setVoiceBuzzFlash(false), 700);
      return "wrong_retry";
    }

    // 3rd wrong attempt -> reveal reading/meaning & advance cleanly while keeping mic live!
    orderReadyAtRef.current = performance.now() + 650;
    voiceAttemptsRef.current = 0;
    setVoiceAttempts(0);
    setVoiceBuzzFlash(false);
    handleSpoilRef.current?.(order, primaryHeard);
    return "wrong_spoil";
  }, []);

  // ROCK-SOLID ZERO-TAP HANDS-FREE CONTINUOUS VOICE ENGINE
  // - Desktop Chrome/Edge: Single persistent Web Speech API session across the whole shift (auto-restarts silently if paused)
  // - iPhone/iPad Safari & PWA (or fallback): Single persistent MediaStream + fast VAD + 16kHz WAV -> /api/japanese/transcribe
  const startServerFallbackListen = useCallback(
    async (sessionId) => {
      if (statusRef.current !== "playing" || inputModeRef.current !== "voice" || sessionId !== voiceSessionRef.current) return;
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        onNotify?.("Voice recognition is not supported on this browser — switched to typing");
        setInputMode("type");
        return;
      }

      try {
        let stream = mediaStreamRef.current;
        const hasLiveTrack = Boolean(
          stream &&
            stream.active &&
            stream.getAudioTracks().some((t) => t.readyState === "live" && t.enabled),
        );
        if (!hasLiveTrack) {
          if (stream) {
            try {
              stream.getTracks().forEach((t) => t.stop());
            } catch {}
            mediaStreamRef.current = null;
          }
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          if (sessionId !== voiceSessionRef.current || statusRef.current !== "playing" || inputModeRef.current !== "voice") {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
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
        let heardSpeech = false;
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };

        const scheduleNextCapture = (delayMs = 120) => {
          window.clearTimeout(voiceRestartTimerRef.current);
          voiceRestartTimerRef.current = window.setTimeout(() => {
            if (
              sessionId === voiceSessionRef.current &&
              statusRef.current === "playing" &&
              inputModeRef.current === "voice"
            ) {
              void startServerFallbackListen(sessionId);
            }
          }, delayMs);
        };

        recorder.onstop = async () => {
          window.cancelAnimationFrame(vadRafRef.current);
          window.clearTimeout(recordStopTimerRef.current);
          if (sessionId !== voiceSessionRef.current || statusRef.current !== "playing" || inputModeRef.current !== "voice") {
            return;
          }

          if (!chunks.length || (!heardSpeech && !manualVoiceRef.current)) {
            manualVoiceRef.current = false;
            scheduleNextCapture(80);
            return;
          }
          manualVoiceRef.current = false;
          setVoiceState("transcribing");
          try {
            const blob = new Blob(chunks, { type: mimeType || "audio/webm" });
            const encoded = await encodeBlobToWavPayload(blob, format);
            if (sessionId !== voiceSessionRef.current || statusRef.current !== "playing" || inputModeRef.current !== "voice") {
              return;
            }
            const res = await fetch("/api/japanese/transcribe", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                audioBase64: encoded.audioBase64,
                format: encoded.format,
              }),
            });
            if (sessionId !== voiceSessionRef.current || statusRef.current !== "playing" || inputModeRef.current !== "voice") {
              return;
            }
            const data = await res.json().catch(() => ({}));
            if (res.status === 401 || data?.error === "stt_auth_error") {
              setVoiceState("idle");
              onNotify?.("Sign in required for voice transcription");
              return;
            }
            const heardRaw = String(data?.hiragana || "").trim();
            const transcriptRaw = String(data?.transcript || "").trim();
            const cands = [heardRaw, transcriptRaw].filter(Boolean);
            if (cands.length) {
              evaluateVoiceCandidates(cands, { isFinal: true });
            }
          } catch {}
          // Immediately re-arm hands-free capture without EVER requiring a tap!
          scheduleNextCapture(120);
        };

        setVoiceState("recording");
        recorder.start(200);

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
          let speechFrames = 0;
          let silenceStart = 0;

          const monitor = () => {
            if (
              sessionId !== voiceSessionRef.current ||
              mediaRecorderRef.current !== recorder ||
              recorder.state !== "recording"
            ) {
              return;
            }
            analyser.getByteTimeDomainData(buf);
            let sum = 0;
            for (let i = 0; i < buf.length; i += 1) {
              const v = (buf[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / buf.length);
            if (rms > 0.014) {
              speechFrames += 1;
              if (speechFrames >= 2) heardSpeech = true;
              silenceStart = 0;
            } else if (heardSpeech) {
              if (!silenceStart) silenceStart = performance.now();
              else if (performance.now() - silenceStart > 460) {
                try {
                  if (recorder.state !== "inactive") recorder.stop();
                } catch {}
                return;
              }
            }
            vadRafRef.current = window.requestAnimationFrame(monitor);
          };
          vadRafRef.current = window.requestAnimationFrame(monitor);
        }

        // Recycle capture cleanly every 4.2s so mic never gets stale
        recordStopTimerRef.current = window.setTimeout(() => {
          try {
            if (mediaRecorderRef.current === recorder && recorder.state !== "inactive") {
              recorder.stop();
            }
          } catch {}
        }, 4200);
      } catch {
        if (sessionId === voiceSessionRef.current) {
          setVoiceState("idle");
          onNotify?.("Allow microphone access to talk hands-free");
        }
      }
    },
    [evaluateVoiceCandidates, onNotify],
  );

  const startHandsFreeVoiceEngine = useCallback(
    async ({ forceServer = false } = {}) => {
      if (statusRef.current !== "playing" || inputModeRef.current !== "voice") return;

      const sessionId = ++voiceSessionRef.current;
      stopCharacterVoice();
      stopBakedVoices();
      stopIzakayaBgm();
      stopRecording(false);

      // On iOS Safari & iPhone Home Screen PWA, webkitSpeechRecognition drops after 1 phrase or throws service-not-allowed,
      // whereas persistent MediaStream + WAV VAD stays genuinely zero-tap hands-free for the entire shift!
      const preferServer = forceServer || useServerVoiceRef.current || isIosTouchDevice();
      const SpeechRec =
        !preferServer && typeof window !== "undefined"
          ? window.SpeechRecognition || window.webkitSpeechRecognition
          : null;

      if (SpeechRec) {
        try {
          const rec = new SpeechRec();
          rec.lang = "ja-JP";
          rec.continuous = true;
          rec.interimResults = true;
          rec.maxAlternatives = 6;
          speechRecRef.current = rec;

          rec.onstart = () => {
            if (sessionId !== voiceSessionRef.current) return;
            setVoiceState("recording");
          };

          rec.onresult = (event) => {
            if (sessionId !== voiceSessionRef.current) return;
            let latestDisplay = "";
            const interimCands = [];
            const finalCands = [];

            for (let i = event.resultIndex; i < event.results.length; i += 1) {
              const res = event.results[i];
              if (!res) continue;
              const isFinal = Boolean(res.isFinal);
              for (let a = 0; a < res.length; a += 1) {
                const t = String(res[a]?.transcript || "").trim();
                if (t) {
                  if (isFinal) finalCands.push(t);
                  else interimCands.push(t);
                  if (a === 0) latestDisplay = t;
                }
              }
            }

            if (latestDisplay && performance.now() >= orderReadyAtRef.current) {
              setVoiceHeard(latestDisplay);
            }

            // Check final candidates first (enables 3-attempt wrong-word buzz), otherwise check interim for instant match!
            if (finalCands.length > 0) {
              evaluateVoiceCandidates(finalCands, { isFinal: true });
            } else if (interimCands.length > 0) {
              evaluateVoiceCandidates(interimCands, { isFinal: false });
            }
          };

          rec.onerror = (event) => {
            if (sessionId !== voiceSessionRef.current) return;
            const err = String(event?.error || "");
            if (err === "not-allowed") {
              speechRecRef.current = null;
              setVoiceState("idle");
              onNotify?.("Microphone permission blocked — allow mic access");
              return;
            }
            if (err === "service-not-allowed" || err === "network" || err === "language-not-supported" || err === "audio-capture") {
              speechRecRef.current = null;
              useServerVoiceRef.current = true;
              void startServerFallbackListen(sessionId);
              return;
            }
            // "no-speech" / "aborted" -> seamlessly auto-restarted by onend!
          };

          rec.onend = () => {
            if (speechRecRef.current === rec) speechRecRef.current = null;
            if (
              sessionId !== voiceSessionRef.current ||
              statusRef.current !== "playing" ||
              inputModeRef.current !== "voice"
            ) {
              return;
            }
            // Seamlessly keep listening forever with zero taps!
            window.clearTimeout(voiceRestartTimerRef.current);
            voiceRestartTimerRef.current = window.setTimeout(() => {
              if (
                sessionId === voiceSessionRef.current &&
                statusRef.current === "playing" &&
                inputModeRef.current === "voice"
              ) {
                void startAutoVoiceListenRef.current?.();
              }
            }, 150);
          };

          setVoiceState("recording");
          rec.start();
          return;
        } catch {
          speechRecRef.current = null;
          useServerVoiceRef.current = true;
        }
      }

      await startServerFallbackListen(sessionId);
    },
    [evaluateVoiceCandidates, onNotify, startServerFallbackListen, stopRecording],
  );

  useEffect(() => {
    startAutoVoiceListenRef.current = startHandsFreeVoiceEngine;
  }, [startHandsFreeVoiceEngine]);

  // Start ONE persistent hands-free voice session when entering Voice Mode; tear down ONLY when leaving Voice Mode or ending shift!
  useEffect(() => {
    if (status !== "playing" || inputMode !== "voice") {
      return undefined;
    }
    const t = window.setTimeout(() => {
      void startHandsFreeVoiceEngine();
    }, 180);
    return () => {
      window.clearTimeout(t);
      voiceSessionRef.current += 1;
      stopRecording(false);
    };
  }, [inputMode, startHandsFreeVoiceEngine, status, stopRecording]);

  const handleToggleVoiceRecord = useCallback(() => {
    hapticTap();
    if (!currentOrderRef.current) return;
    if (voiceState === "recording" && mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
      // Optional quick tap sends current clip early if user wants
      manualVoiceRef.current = true;
      try {
        mediaRecorderRef.current.stop();
      } catch {}
      return;
    }
    if (voiceState === "idle") {
      void startHandsFreeVoiceEngine();
    }
  }, [startHandsFreeVoiceEngine, voiceState]);

  function useTeaBoost() {
    if (boostStock.tea <= 0 || !currentOrder) return;
    hapticTap();
    playBoostSfx();
    setBoostStock((b) => ({ ...b, tea: b.tea - 1 }));
    orderStartedAtRef.current = performance.now();
    setOrderProgress(100);
  }

  function useWasabiBoost() {
    if (boostStock.wasabi <= 0) return;
    hapticTap();
    playBoostSfx();
    setBoostStock((b) => ({ ...b, wasabi: b.wasabi - 1 }));
    setWasabiCharges((c) => c + 3);
  }

  function claimCounterBonus() {
    if (!counterBonus) return;
    const bonus = counterBonus;
    setCounterBonus(null);
    window.clearTimeout(bonusExpireTimerRef.current);
    hapticCombo();
    playBountyClaimSfx();
    orderStartedAtRef.current = performance.now();
    setOrderProgress(100);
    setScore((s) => s + bonus.yen);
    triggerBanner(`🔔 LUCKY BELL! +¥${bonus.yen} · Patience Full!`);
    persistSave((prev) => ({
      ...prev,
      yen: (prev.yen || 0) + bonus.yen,
    }));
  }

  function useHintBoost() {
    if (boostStock.hint <= 0 || hintRevealed || !currentOrder) return;
    hapticTap();
    playBoostSfx();
    setBoostStock((b) => ({ ...b, hint: b.hint - 1 }));
    setHintRevealed(true);
  }

  function buyUpgrade(upg) {
    const curLv = Number(save?.upgrades?.[upg.key] || 0);
    if (curLv >= upg.maxLevel) return;
    const cost = getUpgradeCost(upg, curLv);
    if ((save?.yen || 0) < cost) {
      hapticError();
      onNotify?.("Not enough ¥ yet!");
      return;
    }
    hapticSuccess();
    unlockAudio();
    playPurchaseSfx();
    persistSave(
      (prev) => ({
        ...prev,
        yen: Math.max(0, (prev.yen || 0) - cost),
        upgrades: {
          ...(prev.upgrades || DEFAULT_SAVE.upgrades),
          [upg.key]: curLv + 1,
        },
      }),
      { immediateCloud: true },
    );
    onNotify?.(`${upg.name} → Lv.${curLv + 1}`);
  }

  function handleEnterRestaurant() {
    if (doorOpening || curtainPhase !== "idle") return;
    unlockAudio();
    playShojiDoorSfx();
    // Pre-request microphone permission right inside the user tap gesture when entering in Voice Mode!
    if (inputMode === "voice" && navigator.mediaDevices?.getUserMedia && !mediaStreamRef.current) {
      void navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => {
        mediaStreamRef.current = s;
      }).catch(() => {});
    }
    setDoorOpening(true);
    // 1. Real shoji doors slide open on crisp exterior -> 2. Noren curtain sweeps down -> 3. Parts open onto live bar!
    window.setTimeout(() => {
      setCurtainPhase("closing");
    }, 220);
    window.setTimeout(() => {
      startGame();
      setDoorOpening(false);
      setCurtainPhase("opening");
    }, 480);
    window.setTimeout(() => {
      setCurtainPhase("idle");
    }, 900);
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
    setLastOrderActive(false);
    setBgmFever(false);
    setBgmUrgent(false);
    setWasabiCharges(0);
    setBoostStock({ tea: 2, wasabi: 1, hint: 3 });
    setLeveledUpTo(null);
    setRunMissedList([]);
    setFeedback(null);
    setInputValue("");
    setVoiceHeard("");
    setHintRevealed(false);
    setPortraitEating(false);
    setServingBeat(false);
    setCounterBonus(null);
    window.clearTimeout(serveBeatTimerRef.current);
    window.clearTimeout(bonusExpireTimerRef.current);
    retryQueueRef.current = [];
    recentWordsRef.current = [];
    impatientNotifiedRef.current = false;
    lastOrderAnnouncedRef.current = false;
    omakaseRushTriggeredRef.current = false;
    timeLeftRef.current = 75;
    servedCountRef.current = 0;
    const first = pickNextOrder("", { nextPlateIndex: 1, allowOmakase: false });
    setCurrentOrder(first);
    orderStartedAtRef.current = performance.now();
    sessionStartRef.current = Date.now();
    servedWordsInShiftRef.current = 0;
    bankedWordsInShiftRef.current = 0;
    setOrderProgress(100);
    setStatus("playing");
  }

  function exitFullscreen() {
    voiceSessionRef.current += 1;
    flushReadingWords();
    flushCloudSave();
    stopIzakayaBgm();
    stopCharacterVoice();
    stopBakedVoices();
    stopRecording(true);
    setBgmFever(false);
    setBgmUrgent(false);
    setLastOrderActive(false);
    window.clearTimeout(feverTimerRef.current);
    setFeverActive(false);
    setStatus("idle");
  }

  useEffect(() => {
    if (status !== "playing" || gameMode !== "rush") return undefined;
    const id = window.setInterval(() => {
      setTimeLeft((t) => {
        if (t === 16 && !omakaseRushTriggeredRef.current) {
          triggerBanner("★ OMAKASE CRITIQUE NEXT PLATE!");
        }
        if (t <= 11 && !lastOrderAnnouncedRef.current) {
          lastOrderAnnouncedRef.current = true;
          setLastOrderActive(true);
          setBgmUrgent(true);
          playTaikoDrumSfx(true);
        }
        if (t <= 1) {
          finishGame();
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [finishGame, gameMode, status, triggerBanner]);

  useEffect(() => {
    if (status !== "playing" || !currentOrder) return undefined;
    const duration = getOrderDurationMs(currentOrder);
    const id = window.setInterval(() => {
      if (voiceState === "transcribing" || voiceState === "recording") return;
      const elapsed = performance.now() - orderStartedAtRef.current;
      const pct = Math.max(0, 100 - (elapsed / duration) * 100);
      setOrderProgress(pct);
      if (pct < 30 && !impatientNotifiedRef.current) {
        impatientNotifiedRef.current = true;
        playImpatientSfx();
      }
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
      stopBakedVoices();
      stopRecording(true);
      window.clearTimeout(feverTimerRef.current);
      window.clearTimeout(milestoneTimerRef.current);
      window.clearTimeout(cloudPushTimerRef.current);
      window.clearTimeout(serveBeatTimerRef.current);
      window.clearTimeout(bonusExpireTimerRef.current);
    },
    [stopRecording],
  );

  // Auto-focus desktop keyboard input whenever a shift starts or a new order arrives
  useEffect(() => {
    if (status === "playing" && inputMode === "type" && useSystemKeyboard && !servingBeat) {
      const t = window.setTimeout(() => {
        inputRef.current?.focus?.();
      }, 30);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [currentOrder?.id, inputMode, servingBeat, status, useSystemKeyboard]);

  // Strict auto-serve as soon as typed Kana/Kanji exactly matches (supports both live romaji & native Japanese IME!)
  function checkAndUpdateInput(nextRaw, { skipRomaji = false } = {}) {
    const converted = useSystemKeyboard && !skipRomaji ? convertRomajiLive(nextRaw) : nextRaw;
    if (converted.length > inputValue.length) {
      playKeyTapSfx();
      setTypingPulse((p) => p + 1);
    }
    setInputValue(converted);
    if (skipRomaji || !currentOrder || status !== "playing") return;
    const candidate = useSystemKeyboard ? finalizeRomaji(converted) : converted;
    if (
      isStrictJapaneseMatch(candidate, currentOrder.word, currentOrder.reading, {
        altReadings: currentOrder.altReadings,
      })
    ) {
      setInputValue("");
      handleServe(currentOrder);
    }
  }

  function handleInputChange(e) {
    checkAndUpdateInput(e.target.value, { skipRomaji: isComposingRef.current });
  }

  function handleCompositionStart() {
    isComposingRef.current = true;
  }

  function handleCompositionEnd(e) {
    isComposingRef.current = false;
    checkAndUpdateInput(e.currentTarget.value, { skipRomaji: false });
  }

  function handleSubmit(e) {
    e?.preventDefault?.();
    if (!currentOrder || status !== "playing") return;
    const candidate = useSystemKeyboard ? finalizeRomaji(inputValue) : inputValue;
    if (!normalizeJp(candidate)) return;
    setInputValue("");
    if (
      isStrictJapaneseMatch(candidate, currentOrder.word, currentOrder.reading, {
        altReadings: currentOrder.altReadings,
      })
    ) {
      handleServe(currentOrder);
    } else {
      handleSpoil(currentOrder, candidate);
    }
  }

  // Full Desktop Keyboard Controls (100% playable without touching the mouse!)
  const keyboardActionsRef = useRef({});
  useEffect(() => {
    keyboardActionsRef.current = {
      status,
      shopOpen,
      inputMode,
      useSystemKeyboard,
      currentOrder,
      counterBonus,
      feedback,
      inputValue,
      circuitMode,
      servedCount,
      effectiveCircuitGoal,
      exitFullscreen,
      handleSpoil,
      useTeaBoost,
      useWasabiBoost,
      useHintBoost,
      claimCounterBonus,
      startGame,
      onCompleteStage,
      setUseSystemKeyboard,
    };
  });

  useEffect(() => {
    const onKeyDown = (e) => {
      const a = keyboardActionsRef.current;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (a.shopOpen) {
        if (e.key === "Escape") {
          e.preventDefault();
          setShopOpen(false);
        }
        return;
      }

      if (a.status === "gameover") {
        if (e.key === "Escape") {
          e.preventDefault();
          a.exitFullscreen();
        } else if (e.key === "Enter") {
          e.preventDefault();
          if (a.circuitMode && a.servedCount >= a.effectiveCircuitGoal && a.onCompleteStage) {
            a.exitFullscreen();
            a.onCompleteStage();
          } else {
            a.startGame();
          }
        }
        return;
      }

      if (a.status !== "playing") return;

      if (e.key === "Escape") {
        e.preventDefault();
        a.exitFullscreen();
        return;
      }

      if (isComposingRef.current) return;

      if (e.key === "Tab") {
        e.preventDefault();
        if (a.currentOrder) a.handleSpoil(a.currentOrder);
        return;
      }

      if (e.key === "1") {
        e.preventDefault();
        a.useTeaBoost();
        inputRef.current?.focus?.();
        return;
      }
      if (e.key === "2") {
        e.preventDefault();
        a.useWasabiBoost();
        inputRef.current?.focus?.();
        return;
      }
      if (e.key === "3") {
        e.preventDefault();
        a.useHintBoost();
        inputRef.current?.focus?.();
        return;
      }

      if (e.key === " ") {
        if (a.counterBonus) {
          e.preventDefault();
          a.claimCounterBonus();
          inputRef.current?.focus?.();
          return;
        }
        if (!a.inputValue && a.feedback?.word) {
          e.preventDefault();
          void speakCharacterLine(a.feedback.word, "word", { muted: false });
          return;
        }
      }

      // If user starts typing letters on a physical keyboard while Flick mode or unfocused, switch & focus!
      if (a.inputMode === "type" && e.key.length === 1 && /^[a-zA-Z\-']$/.test(e.key)) {
        if (!a.useSystemKeyboard) {
          a.setUseSystemKeyboard(true);
          window.setTimeout(() => inputRef.current?.focus?.(), 20);
        } else if (document.activeElement !== inputRef.current) {
          inputRef.current?.focus?.();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const accuracy =
    servedCount + spoiledCount > 0
      ? Math.round((servedCount / (servedCount + spoiledCount)) * 100)
      : 100;

  const portraitSrc =
    portraitEating && currentOrder?.character?.eatSprite
      ? currentOrder.character.eatSprite
      : currentOrder?.character?.sprite || "/sprites/kaiten/cust-shiba.png";

  const orderSushiSrc = currentOrder?.isVip
    ? "/sprites/kaiten/sushi-vip.png"
    : `/sprites/kaiten/sushi-${(currentOrder?.sushiIndex || 0) % 6}.png`;

  const masteredCount = Object.keys(save?.mastered || {}).length;
  const missedWords = useMemo(
    () =>
      Object.entries(save?.missed || {})
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([word, count]) => ({
          word,
          count,
          info: wordLookupMap.get(word) || null,
        })),
    [save?.missed, wordLookupMap],
  );

  return (
    <>
      <div className={renderCareerPanel ? styles.desktopPlayGrid : undefined}>
      <div
        className={renderCareerPanel ? styles.desktopPlaySticky : undefined}
        style={!renderCareerPanel && isDesktop ? { maxWidth: "420px", margin: "0 auto", width: "100%" } : undefined}
      >
      {/* STANDBY SCREEN: CLEAN, BALANCED TOKYO SUSHI SHOP EXTERIOR */}
      <section
        className={styles.card}
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 1fr)",
          gap: "11px",
          padding: "13px",
          width: "100%",
          maxWidth: "100%",
          boxSizing: "border-box",
          overflow: "hidden",
        }}
      >
        {/* Calm, Minimalist Single-Row Top Bar */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "9px", minWidth: 0, flex: 1 }}>
            <div
              style={{
                width: "36px",
                height: "36px",
                borderRadius: "11px",
                border: "1.5px solid var(--k-border-strong)",
                background: "transparent",
                overflow: "hidden",
                flexShrink: 0,
                display: "grid",
                placeItems: "center",
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={chefPortrait.src}
                alt={rankInfo.current.title}
                onError={(e) => {
                  e.currentTarget.src = "/sprites/kaiten/chef-idle.png";
                }}
                style={{ ...PIXEL_IMG_STYLE, width: "100%", height: "100%", objectFit: "cover" }}
              />
            </div>
            <div style={{ minWidth: 0, flex: 1, display: "grid", gap: "4px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "5px", minWidth: 0 }}>
                <span style={{ fontSize: "13px", fontWeight: 900, lineHeight: 1.15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  Lv.{rankInfo.current.level} {rankInfo.current.title}
                </span>
                {cloudSyncState === "synced" && (
                  <span title="Synced to Supabase cloud" style={{ display: "inline-flex", alignItems: "center", color: "var(--k-emerald)", flexShrink: 0 }}>
                    <Cloud size={10} />
                  </span>
                )}
                {cloudSyncState === "missing_table" && (
                  <span
                    title="Local only: Supabase kaiten_saves table hasn't been created yet"
                    style={{
                      fontSize: "9.5px",
                      fontWeight: 800,
                      padding: "1px 5px",
                      borderRadius: "999px",
                      background: "rgba(245,158,11,0.16)",
                      color: "#d97706",
                      flexShrink: 0,
                      whiteSpace: "nowrap",
                    }}
                  >
                    Local only
                  </span>
                )}
              </div>
              <div
                title={rankInfo.next ? `${xpToNext.toLocaleString()} XP to Lv.${rankInfo.next.level}` : "MAX RANK"}
                style={{ height: "4px", borderRadius: "999px", background: "var(--k-surface-soft)", overflow: "hidden", maxWidth: "136px" }}
              >
                <div
                  style={{
                    height: "100%",
                    width: `${rankInfo.progress}%`,
                    background: "linear-gradient(90deg, #e11d48, #f59e0b)",
                    borderRadius: "999px",
                    transition: "width 300ms ease",
                  }}
                />
              </div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "7px", flexShrink: 0 }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "3px",
                fontSize: "12px",
                fontWeight: 900,
                color: "#d97706",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              <PixelCoinIcon size={13} /> ¥{(save?.yen || 0).toLocaleString()}
            </span>
            <button
              type="button"
              className={styles.secondaryBtn}
              style={{ padding: "0 10px", height: "32px", fontSize: "12px", gap: "5px" }}
              onClick={() => setShopOpen(true)}
            >
              <PixelShopIcon size={14} /> Shop
            </button>
          </div>
        </div>

        {/* FULL UNCROPPED 224x192 INTERACTIVE SEASONAL TOKYO EXTERIOR */}
        <div
          style={{
            position: "relative",
            width: "100%",
            height: 0,
            paddingTop: "85.714%",
            borderRadius: "16px",
            border: "1px solid var(--k-border-strong)",
            overflow: "hidden",
            margin: 0,
            display: "block",
            background: "#120c18",
          }}
        >
          <div style={{ position: "absolute", inset: 0 }}>
            <KaitenExterior
              forceMode={currentTimeMode}
              forceSeason={currentSeason}
              opening={doorOpening}
              chefLevel={rankInfo.current.level}
              upgrades={save?.upgrades}
              sfxOff={sfxOff}
              onEnterRestaurant={handleEnterRestaurant}
            />
          </div>
        </div>

        {/* Sleek Unified Daily Stamp Strip (Clean Japanese stamp card, zero clunky boxes!) */}
        {(() => {
          const isToday = save?.dailyDate === getTodayIso();
          const dServed = isToday ? save?.dailyServed || 0 : 0;
          const dCombo = isToday ? save?.dailyMaxCombo || 0 : 0;
          const dVip = isToday ? save?.dailyVipServed || 0 : 0;
          const bounties = [
            { id: "serve10", icon: <PixelPlateStackIcon size={13} />, label: `${Math.min(10, dServed)}/10`, pct: Math.min(100, (dServed / 10) * 100), reward: "¥250", done: dServed >= 10 },
            { id: "combo5", icon: <PixelComboFlameIcon size={13} />, label: `${Math.min(5, dCombo)}/5`, pct: Math.min(100, (dCombo / 5) * 100), reward: "¥350", done: dCombo >= 5 },
            { id: "vip1", icon: <PixelVipCrownIcon size={13} />, label: `${Math.min(1, dVip)}/1`, pct: Math.min(100, (dVip / 1) * 100), reward: "¥500", done: dVip >= 1 },
          ];
          return (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                borderRadius: "13px",
                background: "var(--k-surface-soft)",
                border: "1px solid var(--k-border)",
                overflow: "hidden",
              }}
            >
              {bounties.map((b, idx) => (
                <div
                  key={b.id}
                  style={{
                    padding: "7px 8px",
                    borderLeft: idx > 0 ? "1px solid var(--k-border)" : "none",
                    background: b.done ? "var(--k-emerald-soft)" : "transparent",
                    display: "grid",
                    gap: "4px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "4px" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "11px", fontWeight: 800, color: b.done ? "var(--k-emerald)" : "var(--k-text)", fontVariantNumeric: "tabular-nums" }}>
                      {b.icon}
                      {b.label}
                    </span>
                    {b.done ? (
                      <span
                        style={{
                          width: "15px",
                          height: "15px",
                          borderRadius: "999px",
                          background: "var(--k-emerald)",
                          color: "#ffffff",
                          display: "inline-grid",
                          placeItems: "center",
                        }}
                      >
                        <Check size={10} strokeWidth={3} />
                      </span>
                    ) : (
                      <span style={{ fontSize: "9.5px", fontWeight: 800, color: "#d97706", fontVariantNumeric: "tabular-nums" }}>
                        {b.reward}
                      </span>
                    )}
                  </div>
                  <div style={{ height: "2.5px", borderRadius: "999px", background: b.done ? "rgba(5,150,105,0.22)" : "var(--k-border)", overflow: "hidden" }}>
                    <div
                      style={{
                        height: "100%",
                        width: `${b.pct}%`,
                        background: b.done ? "var(--k-emerald)" : "#f59e0b",
                        borderRadius: "999px",
                        transition: "width 280ms ease",
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          );
        })()}

        {/* Crisp Icon-Only Mode & Input Toggles */}
        <div style={{ display: "grid", gridTemplateColumns: circuitMode ? "1fr" : "1fr 1fr", gap: "8px" }}>
          {!circuitMode && (
            <div className={styles.pillTrack}>
              <button
                type="button"
                className={`${styles.pillBtn} ${gameMode === "rush" ? styles.pillBtnActive : ""}`}
                onClick={() => setGameMode("rush")}
                aria-label="Timed 75s mode"
                title="Timed 75s Rush"
              >
                <Timer size={16} />
              </button>
              <button
                type="button"
                className={`${styles.pillBtn} ${gameMode === "endless" ? styles.pillBtnActive : ""}`}
                onClick={() => setGameMode("endless")}
                aria-label="Endless mode"
                title="Endless Mode"
              >
                <InfinityIcon size={18} />
              </button>
            </div>
          )}
          <div className={styles.pillTrack}>
            <button
              type="button"
              className={`${styles.pillBtn} ${inputMode === "type" ? styles.pillBtnActive : ""}`}
              onClick={() => setInputMode("type")}
              aria-label="Type mode"
              title="Keyboard Mode"
            >
              <Keyboard size={16} />
            </button>
            <button
              type="button"
              className={`${styles.pillBtn} ${inputMode === "voice" ? styles.pillBtnActive : ""}`}
              onClick={() => setInputMode("voice")}
              aria-label="Voice mode"
              title="Voice Mode"
            >
              <Mic size={16} />
            </button>
          </div>
        </div>
      </section>
      </div>

      {/* CLEAN VISUAL KAITENKOTOBA CAREER & LEVELING STATS */}
      {renderCareerPanel && (
        <div className={styles.desktopPlaySide}>
          <section className={styles.card} style={{ display: "grid", gap: "14px" }}>
            {/* Top Row: Visual Career Counters + Art Link */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                <span className={styles.badge} style={{ gap: "5px", fontVariantNumeric: "tabular-nums" }}>
                  <PixelTrophyIcon size={12} /> {masteredCount} Mastered
                </span>
                <span className={styles.badge} style={{ gap: "5px", fontVariantNumeric: "tabular-nums" }}>
                  <PixelPlateStackIcon size={12} /> {(save?.totalServed || 0).toLocaleString()}
                </span>
                <span className={styles.badge} style={{ gap: "5px", color: "#d97706", fontVariantNumeric: "tabular-nums" }}>
                  <PixelCoinIcon size={12} /> ¥{(save?.bestScore || 0).toLocaleString()}
                </span>
              </div>
              <Link
                href="/kaiten-gallery"
                className={styles.iconBtn}
                style={{ width: "32px", height: "32px", textDecoration: "none" }}
                title="Art & Audio Board"
                aria-label="Open Art Board"
              >
                <Images size={14} />
              </Link>
            </div>

            {/* Visual Leveling Cards: Chef Evolution (Current Portrait → Next Portrait) + 6-Tier Shop Strip */}
            {(() => {
              const curLv = rankInfo.current.level;
              const chefFormSpan = nextChefEvolutionLevel
                ? Math.max(1, nextChefEvolutionLevel - chefPortrait.minLevel)
                : 1;
              const chefFormPct = nextChefEvolutionLevel
                ? Math.min(100, Math.round(((curLv - chefPortrait.minLevel) / chefFormSpan) * 100))
                : 100;

              const nextShop = restaurantTier.next;
              const shopSpan = nextShop
                ? Math.max(1, nextShop.minLevel - restaurantTier.current.minLevel)
                : 1;
              const shopPct = nextShop
                ? Math.min(100, Math.round(((curLv - restaurantTier.current.minLevel) / shopSpan) * 100))
                : 100;

              return (
                <div style={{ display: "grid", gap: "10px" }}>
                  {/* VISUAL CHEF EVOLUTION TRACK */}
                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: "15px",
                      background: "var(--k-surface-soft)",
                      border: "1px solid var(--k-border)",
                      display: "grid",
                      gridTemplateColumns: chefPortrait.nextSrc ? "44px minmax(0, 1fr) 44px" : "44px minmax(0, 1fr)",
                      alignItems: "center",
                      gap: "10px",
                    }}
                  >
                    {/* Current Chef Portrait */}
                    <div
                      style={{
                        width: "44px",
                        height: "44px",
                        borderRadius: "12px",
                        border: "1.5px solid rgba(245,158,11,0.5)",
                        background: "transparent",
                        overflow: "hidden",
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={chefPortrait.src}
                        alt={chefPortrait.badge}
                        style={{ ...PIXEL_IMG_STYLE, width: "100%", height: "100%", objectFit: "cover" }}
                      />
                    </div>

                    {/* Center Visual Progress Bar */}
                    <div style={{ minWidth: 0, display: "grid", gap: "5px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "6px" }}>
                        <span style={{ fontSize: "12.5px", fontWeight: 900, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {rankInfo.current.title}
                        </span>
                        <span style={{ fontSize: "10.5px", fontWeight: 800, color: "#d97706", flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>
                          Lv.{curLv}/{nextChefEvolutionLevel || 50}
                        </span>
                      </div>
                      <div style={{ height: "7px", borderRadius: "999px", background: "var(--k-border)", overflow: "hidden" }}>
                        <div
                          style={{
                            height: "100%",
                            width: `${Math.max(6, chefFormPct)}%`,
                            background: "linear-gradient(90deg, #e11d48, #f59e0b)",
                            borderRadius: "999px",
                            transition: "width 320ms ease",
                          }}
                        />
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "10px", fontWeight: 700, color: "var(--k-text-muted)", fontVariantNumeric: "tabular-nums" }}>
                        <span>Form {chefPortrait.tier}/{CHEF_FORMS.length}</span>
                        <span>N{Math.max(1, 6 - unlockedTier)} Vocab</span>
                      </div>
                    </div>

                    {/* Next Chef Evolution Preview */}
                    {chefPortrait.nextSrc && (
                      <div
                        title={`Unlocks at Lv.${nextChefEvolutionLevel}: ${chefPortrait.nextBadge}`}
                        style={{
                          position: "relative",
                          width: "44px",
                          height: "44px",
                          borderRadius: "12px",
                          border: "1.5px dashed var(--k-border-strong)",
                          background: "transparent",
                          overflow: "hidden",
                        }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={chefPortrait.nextSrc}
                          alt={chefPortrait.nextBadge || "Next form"}
                          style={{
                            ...PIXEL_IMG_STYLE,
                            width: "100%",
                            height: "100%",
                            objectFit: "cover",
                            opacity: 0.45,
                            filter: "grayscale(0.6)",
                          }}
                        />
                        <span
                          style={{
                            position: "absolute",
                            left: "2px",
                            right: "2px",
                            bottom: "2px",
                            borderRadius: "6px",
                            background: "rgba(15,23,42,0.86)",
                            color: "#fde047",
                            fontSize: "8.5px",
                            fontWeight: 900,
                            textAlign: "center",
                            lineHeight: 1.25,
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          Lv.{nextChefEvolutionLevel}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* VISUAL 6-TIER RESTAURANT LEVEL TRACK */}
                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: "15px",
                      background: "var(--k-surface-soft)",
                      border: "1px solid var(--k-border)",
                      display: "grid",
                      gap: "7px",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                      <span style={{ fontSize: "12px", fontWeight: 900, display: "inline-flex", alignItems: "center", gap: "6px" }}>
                        <PixelShopIcon size={14} /> {restaurantTier.current.name}
                      </span>
                      <span style={{ fontSize: "10.5px", fontWeight: 800, color: "var(--k-text-muted)", fontVariantNumeric: "tabular-nums" }}>
                        {nextShop ? `Lv.${curLv}/${nextShop.minLevel}` : "MAX"}
                      </span>
                    </div>
                    <div style={{ height: "6px", borderRadius: "999px", background: "var(--k-border)", overflow: "hidden" }}>
                      <div
                        style={{
                          height: "100%",
                          width: `${Math.max(5, shopPct)}%`,
                          background: "linear-gradient(90deg, #f59e0b, #10b981)",
                          borderRadius: "999px",
                          transition: "width 320ms ease",
                        }}
                      />
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(6, minmax(0, 1fr))", gap: "4px" }}>
                      {RESTAURANT_TIERS.map((rt) => {
                        const unlocked = curLv >= rt.minLevel;
                        const active = restaurantTier.current.tier === rt.tier;
                        return (
                          <div
                            key={rt.tier}
                            title={`Tier ${rt.tier} (Lv.${rt.minLevel}): ${rt.name} — ${rt.perk}`}
                            style={{
                              padding: "4px 2px",
                              borderRadius: "8px",
                              textAlign: "center",
                              fontSize: "9.5px",
                              fontWeight: 900,
                              background: active
                                ? "rgba(245,158,11,0.18)"
                                : unlocked
                                  ? "var(--k-emerald-soft)"
                                  : "var(--k-surface)",
                              border: `1px solid ${
                                active
                                  ? "rgba(245,158,11,0.5)"
                                  : unlocked
                                    ? "rgba(5,150,105,0.3)"
                                    : "var(--k-border)"
                              }`,
                              color: active ? "#d97706" : unlocked ? "var(--k-emerald)" : "var(--k-text-muted)",
                              opacity: unlocked ? 1 : 0.55,
                              fontVariantNumeric: "tabular-nums",
                            }}
                          >
                            {rt.minLevel}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Kitchen Equipment Sprite Tiles */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "7px" }}>
              {KAITEN_UPGRADES.map((upg) => {
                const lv = Number(save?.upgrades?.[upg.key] || 0);
                return (
                  <button
                    key={upg.key}
                    type="button"
                    onClick={() => setShopOpen(true)}
                    style={{
                      padding: "8px 4px",
                      borderRadius: "13px",
                      border: `1px solid ${lv > 0 ? "rgba(245,158,11,0.35)" : "var(--k-border)"}`,
                      background: "var(--k-surface-soft)",
                      display: "grid",
                      justifyItems: "center",
                      gap: "4px",
                      cursor: "pointer",
                      color: "var(--k-text)",
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={upg.sprite}
                      alt={upg.name}
                      style={{
                        ...PIXEL_IMG_STYLE,
                        width: "34px",
                        height: "34px",
                        objectFit: "contain",
                        opacity: lv > 0 ? 1 : 0.45,
                      }}
                    />
                    <span style={{ fontSize: "10px", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
                      Lv.{lv}/{upg.maxLevel}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Regular Customers & Friendship Hearts */}
          <section className={styles.card} style={{ display: "grid", gap: "10px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 className={styles.cardTitle}>
                <Heart size={15} color="#e11d48" fill="#e11d48" /> Regulars &amp; Friendship
              </h3>
              <span className={styles.cardSub}>Higher ♥ = bigger ¥ tips</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "8px" }}>
              {KAITEN_CHARACTERS.map((char) => {
                const pts = Number(save?.friendship?.[char.id] || 0);
                const hearts = getHeartLevel(pts);
                return (
                  <div
                    key={char.id}
                    style={{
                      padding: "9px 6px",
                      borderRadius: "14px",
                      background: "var(--k-surface-soft)",
                      border: char.isVip ? "1px solid rgba(245,158,11,0.4)" : "1px solid var(--k-border)",
                      display: "grid",
                      justifyItems: "center",
                      gap: "4px",
                      textAlign: "center",
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={char.sprite}
                      alt={char.name}
                      style={{ ...PIXEL_IMG_STYLE, width: "44px", height: "44px", objectFit: "contain" }}
                    />
                    <div style={{ fontSize: "11.5px", fontWeight: 800, lineHeight: 1.15 }}>{char.jpName}</div>
                    <div style={{ display: "flex", gap: "2px" }}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <PixelHeartIcon key={n} size={10} filled={n <= hearts} />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Tricky Words Review Queue */}
          {missedWords.length > 0 && (
            <section className={styles.card} style={{ display: "grid", gap: "8px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <h3 className={styles.cardTitle}>Words to Practice ({missedWords.length})</h3>
                <span className={styles.cardSub}>Tap to hear</span>
              </div>
              <div className={styles.list}>
                {missedWords.map(({ word, count, info }) => (
                  <button
                    key={word}
                    type="button"
                    className={styles.listRow}
                    style={{ padding: "9px 12px" }}
                    onClick={() => void speakCharacterLine(word, "word", { muted: false })}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: "14px", fontWeight: 800 }}>
                        {word}{" "}
                        {info?.reading && info.reading !== word ? (
                          <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--k-accent)" }}>
                            ({info.reading})
                          </span>
                        ) : null}
                      </div>
                      {info?.meaning && <div className={styles.cardSub}>{info.meaning}</div>}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                      <span className={`${styles.badge} ${styles.badgeAccent}`}>×{count}</span>
                      <Volume2 size={14} color="var(--k-text-muted)" />
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
      </div>

      {/* MATCHING RETRO DIFFUSION WOODEN SHOJI SLIDING DOORS TRANSITION! */}
      <AnimatePresence>
        {curtainPhase !== "idle" && (
          <motion.div
            key="shoji-door-transition"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 220,
              pointerEvents: "none",
              overflow: "hidden",
              display: "flex",
            }}
          >
            {/* Left Cedar Shoji Sliding Door Panel */}
            <motion.div
              initial={{ x: "-100%" }}
              animate={{ x: curtainPhase === "closing" ? "0%" : "-105%" }}
              transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
              style={{
                flex: 1,
                position: "relative",
                overflow: "hidden",
                background: "#3b1f0e",
                borderRight: "2px solid #241107",
                boxShadow: "inset -10px 0 22px rgba(0,0,0,0.45)",
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/sprites/kaiten/shoji-door-panel.png"
                alt=""
                style={{
                  ...PIXEL_IMG_STYLE,
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                }}
              />
            </motion.div>
            {/* Right Mirrored Cedar Shoji Sliding Door Panel (handles meet in the middle!) */}
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: curtainPhase === "closing" ? "0%" : "105%" }}
              transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
              style={{
                flex: 1,
                position: "relative",
                overflow: "hidden",
                background: "#3b1f0e",
                borderLeft: "2px solid #241107",
                boxShadow: "inset 10px 0 22px rgba(0,0,0,0.45)",
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/sprites/kaiten/shoji-door-panel.png"
                alt=""
                style={{
                  ...PIXEL_IMG_STYLE,
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  transform: "scaleX(-1)",
                }}
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* FULLSCREEN GAME LOCKED TO iOS visualViewport */}
      <AnimatePresence>
        {status !== "idle" && (
          <motion.div
            key="kaiten-viewport-locked"
            data-no-circuit-swipe="true"
            onTouchStart={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
            onTouchEnd={(e) => e.stopPropagation()}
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
              overscrollBehavior: "none",
              touchAction: "none",
              background: isDesktop
                ? "radial-gradient(circle at 50% 20%, #241621 0%, #0d090f 75%)"
                : "#1a1116",
              color: "#f8fafc",
              display: "flex",
              justifyContent: "center",
            }}
          >
            <div
              style={{
                width: "100%",
                maxWidth: isDesktop ? "1040px" : "100%",
                height: "100%",
                display: "flex",
                flexDirection: isSideSplit ? "row" : "column",
                background: "#1a1116",
                borderLeft: isDesktop ? "1px solid rgba(251,191,36,0.16)" : "none",
                borderRight: isDesktop ? "1px solid rgba(251,191,36,0.16)" : "none",
                boxShadow: isDesktop ? "0 0 80px rgba(0,0,0,0.68)" : "none",
                overflow: "hidden",
              }}
            >
            {/* REGION 1: FULL UNCROPPED 60FPS SUSHI BAR INTERIOR */}
            <div
              style={{
                position: "relative",
                flex: isSideSplit ? "1.35 1 0%" : "1 1 0%",
                minHeight: isSideSplit ? "100%" : isDesktop ? "320px" : "195px",
                background: "#1a1116",
                overflow: "hidden",
                borderBottom: isSideSplit ? "none" : "2px solid #5c3a21",
                borderRight: isSideSplit ? "2px solid #5c3a21" : "none",
              }}
            >
              <KaitenCanvas
                activeCharId={currentOrder?.character?.id || "shiba"}
                orderProgress={orderProgress}
                feverActive={feverActive}
                lastOrderActive={lastOrderActive}
                omakaseActive={Boolean(currentOrder?.isOmakase)}
                timeMode={currentTimeMode}
                season={currentSeason}
                isPlaying={status === "playing"}
                chefLevel={rankInfo.current.level}
                upgrades={save?.upgrades}
                typingPulse={typingPulse}
                eventSignal={canvasEvent}
              />

              {/* CLICKABLE LUCKY GOLDEN BELL ON THE SUSHI COUNTER (Gives your eyes an active arcade bonus in the bar!) */}
              <AnimatePresence>
                {counterBonus && status === "playing" && (
                  <div
                    key={counterBonus.id}
                    style={{
                      position: "absolute",
                      left: `${counterBonus.xPct}%`,
                      top: `${counterBonus.yPct}%`,
                      transform: "translate(-50%, -50%)",
                      zIndex: 8,
                    }}
                  >
                    <motion.button
                      type="button"
                      onClick={claimCounterBonus}
                      initial={{ scale: 0.5, opacity: 0, y: 10 }}
                      animate={{ scale: [1, 1.09, 1], opacity: 1, y: [0, -4, 0] }}
                      exit={{ scale: 0.4, opacity: 0 }}
                      transition={{
                        scale: { duration: 0.85, repeat: Infinity, ease: "easeInOut" },
                        y: { duration: 0.85, repeat: Infinity, ease: "easeInOut" },
                        opacity: { duration: 0.18 },
                      }}
                      style={{
                        padding: "6px 11px",
                        borderRadius: "999px",
                        border: "2px solid #fef08a",
                        background: "linear-gradient(135deg, #f59e0b, #d97706)",
                        color: "#fffbeb",
                        fontSize: "11.5px",
                        fontWeight: 900,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "5px",
                        boxShadow: "0 0 22px rgba(250,204,21,0.85), 0 6px 16px rgba(0,0,0,0.45)",
                        cursor: "pointer",
                        whiteSpace: "nowrap",
                      }}
                    >
                      <Bell size={13} fill="#fef08a" />
                      <span>+¥{counterBonus.yen}</span>
                      {isDesktop && <span className={styles.kbdHint}>Space</span>}
                    </motion.button>
                  </div>
                )}
              </AnimatePresence>

              {/* OMAKASE CRITIQUE BOSS WAVE SPOTLIGHT BANNER */}
              {currentOrder?.isOmakase && status === "playing" && (
                <div
                  style={{
                    position: "absolute",
                    top: "46px",
                    left: "50%",
                    transform: "translateX(-50%)",
                    padding: "3px 11px",
                    borderRadius: "999px",
                    background: "linear-gradient(90deg, #b45309, #f59e0b, #b45309)",
                    border: "1.5px solid #fef08a",
                    color: "#fffbeb",
                    fontSize: "10.5px",
                    fontWeight: 900,
                    letterSpacing: "0.08em",
                    zIndex: 6,
                    whiteSpace: "nowrap",
                    boxShadow: "0 4px 16px rgba(245,158,11,0.58)",
                  }}
                >
                  ★★★ OMAKASE CRITIQUE · 5× ¥ &amp; XP
                </div>
              )}

              {/* Celebratory Combo Milestone / Heart-Up / Bounty Banner */}
              <AnimatePresence>
                {milestoneBanner && status === "playing" && (
                  <div
                    key={milestoneBanner}
                    style={{
                      position: "absolute",
                      top: currentOrder?.isOmakase || lastOrderActive ? "74px" : "48px",
                      left: "10px",
                      right: "10px",
                      display: "flex",
                      justifyContent: "center",
                      pointerEvents: "none",
                      zIndex: 7,
                    }}
                  >
                    <motion.div
                      initial={{ opacity: 0, y: -10, scale: 0.9 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -8, scale: 0.92 }}
                      transition={{ type: "spring", stiffness: 420, damping: 24 }}
                      style={{
                        padding: "4px 12px",
                        borderRadius: "999px",
                        background: "linear-gradient(90deg, rgba(245,158,11,0.95), rgba(225,29,72,0.95))",
                        border: "1.5px solid #fef08a",
                        color: "#ffffff",
                        fontSize: "11px",
                        fontWeight: 900,
                        letterSpacing: "0.03em",
                        whiteSpace: "nowrap",
                        boxShadow: "0 6px 18px rgba(0,0,0,0.45)",
                      }}
                    >
                      {milestoneBanner}
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>

              {/* LAST ORDER! Final 10s Banner */}
              {lastOrderActive && !currentOrder?.isOmakase && status === "playing" && (
                <div
                  style={{
                    position: "absolute",
                    top: "46px",
                    left: "50%",
                    transform: "translateX(-50%)",
                    padding: "3px 10px",
                    borderRadius: "999px",
                    background: "rgba(225,29,72,0.92)",
                    border: "1px solid #fecdd3",
                    color: "#fff",
                    fontSize: "10.5px",
                    fontWeight: 900,
                    letterSpacing: "0.08em",
                    zIndex: 6,
                    boxShadow: "0 4px 12px rgba(225,29,72,0.5)",
                  }}
                >
                  LAST ORDER · 2× XP!
                </div>
              )}

              {/* Top Floating HUD Bar (with live Type / Voice Mid-Game Switcher!) */}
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
                    background: "rgba(15,23,42,0.78)",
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
                    background: "rgba(15,23,42,0.84)",
                    border: feverActive ? "1.5px solid #fde047" : "1px solid rgba(251,191,36,0.38)",
                    display: "flex",
                    alignItems: "center",
                    gap: "9px",
                    fontWeight: 900,
                    fontSize: "12.5px",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  <span style={{ color: "#fbbf24", display: "inline-flex", alignItems: "center", gap: "3px" }}>
                    <PixelCoinIcon size={13} /> ¥{score.toLocaleString()}
                  </span>
                  {combo >= 2 && (
                    <span style={{ color: "#fb7185", display: "inline-flex", alignItems: "center", gap: "2px" }}>
                      <PixelComboFlameIcon size={13} /> ×{combo}
                    </span>
                  )}
                  <span style={{ color: "#e2e8f0" }}>
                    {gameMode === "circuit"
                      ? `${servedCount}/${effectiveCircuitGoal}`
                      : gameMode === "rush"
                        ? `${timeLeft}s`
                        : `${servedCount} 皿`}
                  </span>
                </div>

                {/* Clean 2-Button Controls: Mid-Game Type ↔ Voice + Unified Sound */}
                <div style={{ display: "flex", gap: "5px" }}>
                  <button
                    type="button"
                    onClick={() => handleSwitchInputModeMidGame(inputMode === "type" ? "voice" : "type")}
                    title={inputMode === "type" ? "Switch to Speaking Mode" : "Switch to Typing Mode"}
                    aria-label={inputMode === "type" ? "Switch to Voice mode" : "Switch to Keyboard mode"}
                    style={{
                      width: "34px",
                      height: "34px",
                      borderRadius: "999px",
                      border: "1px solid rgba(255,255,255,0.2)",
                      background: inputMode === "voice" ? "rgba(225,29,72,0.84)" : "rgba(15,23,42,0.74)",
                      color: "#ffffff",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: "pointer",
                    }}
                  >
                    {inputMode === "voice" ? <Mic size={14} /> : <Keyboard size={14} />}
                  </button>
                  <button
                    type="button"
                    onClick={toggleSfx}
                    aria-label="Toggle sound"
                    style={{
                      width: "34px",
                      height: "34px",
                      borderRadius: "999px",
                      border: "1px solid rgba(255,255,255,0.2)",
                      background: "rgba(15,23,42,0.74)",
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

              {/* LABELED FEVER GAUGE ALONG BOTTOM OF STAGE (Clear what the bar does!) */}
              <div
                style={{
                  position: "absolute",
                  bottom: 0,
                  left: 0,
                  right: 0,
                  padding: "4px 10px 5px",
                  background: "linear-gradient(to top, rgba(15,10,16,0.92), rgba(15,10,16,0))",
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  zIndex: 4,
                }}
              >
                <span
                  style={{
                    fontSize: "10px",
                    fontWeight: 900,
                    letterSpacing: "0.06em",
                    color: feverActive ? "#fde047" : "#fb923c",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "3px",
                    whiteSpace: "nowrap",
                  }}
                >
                  <Flame size={11} fill="currentColor" />
                  {feverActive ? "FEVER 2× PAY & XP!" : "FEVER"}
                </span>
                <div style={{ flex: 1, height: "6px", borderRadius: "999px", background: "rgba(255,255,255,0.16)", overflow: "hidden" }}>
                  <div
                    style={{
                      height: "100%",
                      width: `${feverActive ? 100 : Math.min(100, feverGauge)}%`,
                      background: feverActive
                        ? "linear-gradient(90deg, #fde047, #f97316, #fb7185)"
                        : "linear-gradient(90deg, #f59e0b, #fb7185)",
                      transition: "width 220ms ease",
                    }}
                  />
                </div>
                <span style={{ fontSize: "10px", fontWeight: 800, color: "#e2e8f0", fontVariantNumeric: "tabular-nums" }}>
                  {feverActive ? "2×" : `${Math.min(100, Math.round(feverGauge))}%`}
                </span>
              </div>
            </div>

            {/* REGION 2: UNIFIED LOWER COMMAND DESK (Directly below the Sushi Bar on Desktop — zero eye travel!) */}
            <div
              style={{
                flex: isSideSplit ? "1 1 0%" : "0 0 auto",
                background: "linear-gradient(180deg, #211520 0%, #120c14 100%)",
                padding: isDesktop
                  ? "14px 22px 18px"
                  : isKeyboardCompact
                    ? "8px 10px 10px"
                    : "10px 12px max(34px, calc(env(safe-area-inset-bottom) + 20px))",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                gap: isDesktop ? "10px" : isKeyboardCompact ? "6px" : "8px",
                overflowY: "auto",
              }}
            >
              <div
                style={{
                  width: "100%",
                  maxWidth: isDesktop ? "880px" : "100%",
                  margin: "0 auto",
                  display: "grid",
                  gap: isDesktop ? "10px" : isKeyboardCompact ? "6px" : "8px",
                }}
              >
              {status === "playing" ? (
                <>
                  {/* ROW 1 ON DESKTOP: ORDER CARD + FIXED-SLOT FEEDBACK SIDE-BY-SIDE (ZERO LAYOUT JUMP!) */}
                  <div
                    style={
                      isDesktop
                        ? {
                            display: "grid",
                            gridTemplateColumns: "minmax(0, 1.45fr) minmax(0, 0.95fr)",
                            gap: "12px",
                            alignItems: "stretch",
                          }
                        : { display: "grid", gap: isKeyboardCompact ? "6px" : "8px" }
                    }
                  >
                  {/* FULL-WIDTH ORDER CARD: CUSTOMER PORTRAIT (LEFT) · KANJI WORD (CENTER) · SUSHI DISH (RIGHT) */}
                  {currentOrder && (
                    <motion.div
                      key={currentOrder.id}
                      initial={{ scale: 0.96, opacity: 0 }}
                      animate={{ scale: servingBeat ? 0.97 : 1, opacity: servingBeat ? 0.55 : 1 }}
                      transition={{ duration: 0.15 }}
                      style={{
                        width: "100%",
                        boxSizing: "border-box",
                        background: currentOrder.isOmakase
                          ? "linear-gradient(135deg, #2b1808, #451a03 55%, #271307)"
                          : currentOrder.isVip
                            ? "linear-gradient(135deg, #fef3c7, #fde68a)"
                            : "linear-gradient(135deg, #fffbeb, #fef3c7)",
                        color: currentOrder.isOmakase ? "#fffbeb" : "#0f172a",
                        borderRadius: "16px",
                        border: currentOrder.isOmakase
                          ? "2px solid #fbbf24"
                          : currentOrder.isVip
                            ? "2px solid #f59e0b"
                            : "2px solid #b45309",
                        boxShadow: currentOrder.isOmakase
                          ? "0 0 24px rgba(251,191,36,0.35), 0 8px 22px rgba(0,0,0,0.45), inset 0 1px 0 rgba(254,240,138,0.4)"
                          : "0 8px 22px rgba(0,0,0,0.34), inset 0 1px 0 rgba(255,255,255,0.8)",
                        padding: "8px 10px",
                        display: "grid",
                        gap: "6px",
                      }}
                    >
                      {currentOrder.isOmakase && Array.isArray(currentOrder.omakaseCourses) && (
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: "6px",
                            paddingBottom: "4px",
                            borderBottom: "1px solid rgba(251,191,36,0.28)",
                          }}
                        >
                          <span style={{ fontSize: "10px", fontWeight: 900, letterSpacing: "0.08em", color: "#fde047", display: "inline-flex", alignItems: "center", gap: "4px" }}>
                            <Crown size={12} /> OMAKASE PLATTER
                          </span>
                          <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                            {currentOrder.omakaseCourses.map((_, idx) => {
                              const step = currentOrder.omakaseStep || 0;
                              const done = idx < step;
                              const active = idx === step;
                              return (
                                <span
                                  key={idx}
                                  style={{
                                    padding: "1px 7px",
                                    borderRadius: "999px",
                                    fontSize: "10px",
                                    fontWeight: 900,
                                    background: done
                                      ? "#10b981"
                                      : active
                                        ? "#fbbf24"
                                        : "rgba(255,255,255,0.12)",
                                    color: done ? "#ffffff" : active ? "#1c1917" : "rgba(254,243,199,0.65)",
                                  }}
                                >
                                  {done ? "✓" : `${idx + 1}/3`}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div style={{ display: "grid", gridTemplateColumns: "62px minmax(0, 1fr) 54px", alignItems: "center", gap: "8px" }}>
                        {/* Character Portrait Frame */}
                        <div style={{ display: "grid", justifyItems: "center", gap: "2px" }}>
                          <motion.div
                            key={`${currentOrder.character?.id}-${portraitEating ? "eat" : orderProgress < 30 ? "rush" : "idle"}`}
                            initial={{ scale: 0.92 }}
                            animate={{ scale: 1 }}
                            transition={{ duration: 0.14 }}
                            style={{
                              width: "58px",
                              height: "58px",
                              borderRadius: "12px",
                              background: portraitEating
                                ? "linear-gradient(145deg, #dcfce7, #fef08a)"
                                : orderProgress < 30
                                  ? "linear-gradient(145deg, #fee2e2, #fecaca)"
                                  : "linear-gradient(145deg, #fde68a, #f59e0b33)",
                              border: `2.5px solid ${portraitEating ? "#10b981" : orderProgress < 30 ? "#ef4444" : currentOrder.isOmakase ? "#fbbf24" : "#92400e"}`,
                              boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.65)",
                              overflow: "hidden",
                              display: "grid",
                              placeItems: "center",
                            }}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={portraitSrc}
                              alt={currentOrder.character?.name || "Customer"}
                              style={{ ...PIXEL_IMG_STYLE, width: "54px", height: "54px", objectFit: "contain" }}
                            />
                          </motion.div>
                          <span style={{ fontSize: "9.5px", fontWeight: 900, color: currentOrder.isOmakase ? "#fde68a" : "#92400e", lineHeight: 1, display: "inline-flex", alignItems: "center", gap: "2px" }}>
                            <Heart size={8} fill="#e11d48" color="#e11d48" />
                            {getHeartLevel(save?.friendship?.[currentOrder.character?.id] || 0)}
                          </span>
                        </div>

                        {/* Center Kanji Order */}
                        <div style={{ textAlign: "center", minWidth: 0 }}>
                          <div style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "10.5px", fontWeight: 900, color: currentOrder.isOmakase ? "#fde047" : "#b45309" }}>
                            {currentOrder.isVip && <PixelVipCrownIcon size={13} />}
                            <span>{currentOrder.character?.jpName}</span>
                            {currentOrder.isOmakase ? (
                              <span>· 5× CRITIQUE</span>
                            ) : currentOrder.isVip ? (
                              <span>· VIP 3×</span>
                            ) : null}
                          </div>
                          <div style={{ fontSize: isDesktop ? "38px" : "30px", fontWeight: 900, letterSpacing: "0.05em", lineHeight: 1.12, wordBreak: "keep-all", color: currentOrder.isOmakase ? "#fef08a" : "inherit" }}>
                            {currentOrder.word}
                          </div>
                          {hintRevealed && (
                            <div style={{ fontSize: "12px", fontWeight: 800, color: currentOrder.isOmakase ? "#fda4af" : "#e11d48", marginTop: "2px" }}>
                              {currentOrder.reading} — {currentOrder.meaning}
                            </div>
                          )}
                        </div>

                        {/* Sushi Plate Being Served */}
                        <motion.div
                          animate={{ y: [0, -3, 0] }}
                          transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
                          style={{
                            width: "52px",
                            height: "52px",
                            borderRadius: "12px",
                            background: currentOrder.isOmakase
                              ? "rgba(251,191,36,0.22)"
                              : currentOrder.isVip
                                ? "rgba(245,158,11,0.22)"
                                : "rgba(15,23,42,0.08)",
                            border: currentOrder.isVip ? "1.5px solid #f59e0b" : "1.5px solid rgba(180,83,9,0.25)",
                            display: "grid",
                            placeItems: "center",
                          }}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={orderSushiSrc}
                            alt="Sushi plate"
                            style={{ ...PIXEL_IMG_STYLE, width: "44px", height: "44px", objectFit: "contain" }}
                          />
                        </motion.div>
                      </div>

                      {/* Order Patience Bar */}
                      <div style={{ height: "5px", borderRadius: "999px", background: currentOrder.isOmakase ? "rgba(251,191,36,0.22)" : "rgba(180,83,9,0.2)", overflow: "hidden" }}>
                        <div
                          style={{
                            height: "100%",
                            width: `${orderProgress}%`,
                            background: orderProgress > 35 ? (currentOrder.isOmakase ? "#fbbf24" : "#10b981") : "#e11d48",
                            transition: "width 75ms linear",
                          }}
                        />
                      </div>
                    </motion.div>
                  )}

                  {/* CENTERED WORD DETAILS FEEDBACK PILL (Fixed side slot on Desktop for zero layout jitter!) */}
                  {feedback ? (
                    <div
                      style={{
                        position: "relative",
                        padding: isDesktop ? "10px 44px 10px 14px" : "7px 42px",
                        borderRadius: isDesktop ? "16px" : "12px",
                        background:
                          feedback.kind === "hit" ? "rgba(16,185,129,0.18)" : "rgba(225,29,72,0.22)",
                        border: `1.5px solid ${
                          feedback.kind === "hit" ? "rgba(52,211,153,0.45)" : "rgba(244,63,94,0.5)"
                        }`,
                        textAlign: isDesktop ? "left" : "center",
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "center",
                        alignItems: isDesktop ? "flex-start" : "center",
                        gap: "2px",
                      }}
                    >
                      <div
                        style={{
                          fontSize: isDesktop ? "15px" : "14px",
                          fontWeight: 900,
                          color: feedback.kind === "hit" ? "#6ee7b7" : "#fda4af",
                          lineHeight: 1.25,
                        }}
                      >
                        {feedback.kind === "hit" ? "✓ " : "✗ "}
                        {feedback.word}
                        {feedback.reading && feedback.reading !== feedback.word ? (
                          <span style={{ fontWeight: 700, marginLeft: "6px", color: "#fef3c7" }}>
                            ({feedback.reading})
                          </span>
                        ) : null}
                        {feedback.kind === "hit" && feedback.xp ? (
                          <span style={{ fontSize: "11px", fontWeight: 800, marginLeft: "6px", color: "#fde047" }}>
                            +{feedback.xp} XP
                          </span>
                        ) : null}
                      </div>
                      <div style={{ fontSize: "12.5px", fontWeight: 700, color: "#f8fafc", lineHeight: 1.3 }}>
                        {feedback.meaning}
                        {feedback.kind === "miss" && feedback.heard ? (
                          <span style={{ color: "#fda4af", marginLeft: "6px" }}>· heard &ldquo;{feedback.heard}&rdquo;</span>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={() => void speakCharacterLine(feedback.word, "word", { muted: false })}
                        aria-label="Replay word audio"
                        title="Replay pronunciation (Space)"
                        style={{
                          position: "absolute",
                          right: "10px",
                          top: "50%",
                          transform: "translateY(-50%)",
                          width: "30px",
                          height: "30px",
                          borderRadius: "999px",
                          border: "none",
                          background: "rgba(255,255,255,0.14)",
                          color: "#ffffff",
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          cursor: "pointer",
                        }}
                      >
                        <Volume2 size={14} />
                      </button>
                    </div>
                  ) : isDesktop ? (
                    <div
                      style={{
                        borderRadius: "16px",
                        border: "1px dashed rgba(251,191,36,0.28)",
                        background: "rgba(255,255,255,0.04)",
                        padding: "10px 14px",
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "center",
                        gap: "3px",
                        color: "rgba(226,232,240,0.75)",
                      }}
                    >
                      <div style={{ fontSize: "12px", fontWeight: 900, color: "#fde68a", letterSpacing: "0.03em" }}>
                        LAST DISH SERVED
                      </div>
                      <div style={{ fontSize: "12px", fontWeight: 600, lineHeight: 1.35 }}>
                        Type the Kanji reading below — auto-serves the instant it matches!
                      </div>
                    </div>
                  ) : null}
                  </div>

                  {/* SLIM BOOSTS BAR (Mobile & Voice/Flick modes; Desktop Type mode integrates boosts right next to input!) */}
                  {!(isDesktop && inputMode === "type" && useSystemKeyboard) && (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "6px" }}>
                    <button
                      type="button"
                      disabled={boostStock.tea <= 0}
                      onClick={useTeaBoost}
                      style={{
                        padding: "5px 10px",
                        borderRadius: "10px",
                        border: "1px solid rgba(52,211,153,0.35)",
                        background: "rgba(16,185,129,0.16)",
                        color: "#6ee7b7",
                        fontSize: "11.5px",
                        fontWeight: 800,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "4px",
                        opacity: boostStock.tea > 0 ? 1 : 0.3,
                        cursor: "pointer",
                      }}
                    >
                      <Coffee size={12} /> +Time ({boostStock.tea})
                      {isDesktop && <span className={styles.kbdHint}>1</span>}
                    </button>
                    <button
                      type="button"
                      disabled={boostStock.wasabi <= 0}
                      onClick={useWasabiBoost}
                      style={{
                        padding: "5px 10px",
                        borderRadius: "10px",
                        border: "1px solid rgba(251,191,36,0.35)",
                        background: "rgba(245,158,11,0.18)",
                        color: "#fde047",
                        fontSize: "11.5px",
                        fontWeight: 800,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "4px",
                        opacity: boostStock.wasabi > 0 ? 1 : 0.3,
                        cursor: "pointer",
                      }}
                    >
                      <Zap size={12} /> 2× Pay ({boostStock.wasabi})
                      {isDesktop && <span className={styles.kbdHint}>2</span>}
                    </button>
                    <button
                      type="button"
                      disabled={boostStock.hint <= 0 || hintRevealed}
                      onClick={useHintBoost}
                      style={{
                        padding: "5px 10px",
                        borderRadius: "10px",
                        border: "1px solid rgba(244,63,94,0.35)",
                        background: "rgba(225,29,72,0.18)",
                        color: "#fda4af",
                        fontSize: "11.5px",
                        fontWeight: 800,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "4px",
                        opacity: boostStock.hint > 0 && !hintRevealed ? 1 : 0.3,
                        cursor: "pointer",
                      }}
                    >
                      <Lightbulb size={12} /> Hint ({boostStock.hint})
                      {isDesktop && <span className={styles.kbdHint}>3</span>}
                    </button>
                  </div>
                  )}

                  {/* INPUT: DESKTOP/SYSTEM KEYBOARD (DEFAULT ON DESKTOP) OR FLICK KEYBOARD OR VOICE */}
                  {inputMode === "type" ? (
                    useSystemKeyboard ? (
                      <div style={{ display: "grid", gap: "8px" }}>
                        <form onSubmit={handleSubmit} style={{ display: "flex", gap: "7px", alignItems: "stretch" }}>
                          <input
                            key={currentOrder?.id || "inp"}
                            ref={inputRef}
                            type="text"
                            autoFocus
                            value={inputValue}
                            onChange={handleInputChange}
                            onCompositionStart={handleCompositionStart}
                            onCompositionEnd={handleCompositionEnd}
                            placeholder={isDesktop ? "Type romaji or かな… (auto-serves)" : "Type romaji or かな…"}
                            autoComplete="off"
                            autoCorrect="off"
                            autoCapitalize="off"
                            spellCheck={false}
                            style={{
                              flex: 1,
                              minWidth: 0,
                              padding: isDesktop ? "12px 16px" : "11px 14px",
                              borderRadius: "14px",
                              border: "2px solid rgba(251,191,36,0.7)",
                              background: "rgba(255,255,255,0.1)",
                              color: "#ffffff",
                              fontSize: isDesktop ? "22px" : "19px",
                              fontWeight: 800,
                              textAlign: "center",
                              outline: "none",
                              boxShadow: isDesktop ? "0 0 0 4px rgba(251,191,36,0.12)" : "none",
                            }}
                          />
                          {!isDesktop && (
                            <button
                              type="button"
                              onClick={() => setUseSystemKeyboard(false)}
                              title="Switch to Flick Keyboard"
                              style={{
                                padding: "0 11px",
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
                          )}
                          <button
                            type="button"
                            onClick={() => handleSpoil(currentOrder)}
                            aria-label="Pass word"
                            title="Pass word (Tab)"
                            style={{
                              padding: isDesktop ? "0 14px" : "0 12px",
                              borderRadius: "14px",
                              border: "1px solid rgba(251,113,133,0.35)",
                              background: "rgba(225,29,72,0.22)",
                              color: "#fda4af",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              gap: "6px",
                              fontSize: "12px",
                              fontWeight: 800,
                              cursor: "pointer",
                            }}
                          >
                            <SkipForward size={17} />
                            {isDesktop && <span className={styles.kbdHint}>Tab</span>}
                          </button>

                          {isDesktop && (
                            <>
                              <button
                                type="button"
                                disabled={boostStock.tea <= 0}
                                onClick={useTeaBoost}
                                title="+Time boost (Key 1)"
                                style={{
                                  padding: "0 11px",
                                  borderRadius: "14px",
                                  border: "1px solid rgba(52,211,153,0.35)",
                                  background: "rgba(16,185,129,0.16)",
                                  color: "#6ee7b7",
                                  fontSize: "12px",
                                  fontWeight: 800,
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "5px",
                                  opacity: boostStock.tea > 0 ? 1 : 0.3,
                                  cursor: "pointer",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                <Coffee size={13} /> {boostStock.tea}
                                <span className={styles.kbdHint}>1</span>
                              </button>
                              <button
                                type="button"
                                disabled={boostStock.wasabi <= 0}
                                onClick={useWasabiBoost}
                                title="2x Pay boost (Key 2)"
                                style={{
                                  padding: "0 11px",
                                  borderRadius: "14px",
                                  border: "1px solid rgba(251,191,36,0.35)",
                                  background: "rgba(245,158,11,0.18)",
                                  color: "#fde047",
                                  fontSize: "12px",
                                  fontWeight: 800,
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "5px",
                                  opacity: boostStock.wasabi > 0 ? 1 : 0.3,
                                  cursor: "pointer",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                <Zap size={13} /> {boostStock.wasabi}
                                <span className={styles.kbdHint}>2</span>
                              </button>
                              <button
                                type="button"
                                disabled={boostStock.hint <= 0 || hintRevealed}
                                onClick={useHintBoost}
                                title="Reveal Hint (Key 3)"
                                style={{
                                  padding: "0 11px",
                                  borderRadius: "14px",
                                  border: "1px solid rgba(244,63,94,0.35)",
                                  background: "rgba(225,29,72,0.18)",
                                  color: "#fda4af",
                                  fontSize: "12px",
                                  fontWeight: 800,
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "5px",
                                  opacity: boostStock.hint > 0 && !hintRevealed ? 1 : 0.3,
                                  cursor: "pointer",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                <Lightbulb size={13} /> {boostStock.hint}
                                <span className={styles.kbdHint}>3</span>
                              </button>
                            </>
                          )}
                        </form>
                        {isDesktop && (
                          <div
                            style={{
                              display: "flex",
                              flexWrap: "wrap",
                              alignItems: "center",
                              justifyContent: "center",
                              gap: "8px",
                              fontSize: "11px",
                              color: "rgba(226,232,240,0.68)",
                              fontWeight: 600,
                            }}
                          >
                            <span>Romaji or Japanese IME · auto-serves</span>
                            <span>·</span>
                            <span><span className={styles.kbdHint}>Space</span> Bell / Audio</span>
                            <span>·</span>
                            <span><span className={styles.kbdHint}>Esc</span> Exit</span>
                            <button
                              type="button"
                              onClick={() => setUseSystemKeyboard(false)}
                              style={{
                                border: "none",
                                background: "transparent",
                                color: "#fde047",
                                fontSize: "11px",
                                fontWeight: 700,
                                cursor: "pointer",
                                padding: "0 2px",
                                textDecoration: "underline",
                              }}
                            >
                              Flick pad
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div style={{ display: "grid", gap: "6px" }}>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: "8px",
                            padding: "7px 12px",
                            borderRadius: "12px",
                            background: "rgba(255,255,255,0.09)",
                            border: "1.5px solid rgba(251,191,36,0.45)",
                            minHeight: "38px",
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

                        <KanaFlickKeyboard
                          value={inputValue}
                          onChange={checkAndUpdateInput}
                          onSkip={() => handleSpoil(currentOrder)}
                        />
                      </div>
                    )
                  ) : (
                    <div style={{ display: "grid", gap: "8px" }}>
                      <div style={{ display: "flex", gap: "8px", alignItems: "stretch" }}>
                        <motion.button
                          type="button"
                          animate={voiceBuzzFlash ? { x: [0, -7, 7, -5, 5, 0] } : { x: 0 }}
                          transition={{ duration: 0.35 }}
                          className={styles.primaryBtn}
                          style={{
                            flex: 1,
                            padding: isDesktop ? "14px 16px" : "13px 14px",
                            fontSize: "14px",
                            justifyContent: "space-between",
                            background: voiceBuzzFlash
                              ? "linear-gradient(135deg, #be123c, #e11d48)"
                              : voiceState === "recording"
                                ? "linear-gradient(135deg, #059669, #10b981)"
                                : voiceState === "transcribing"
                                  ? "linear-gradient(135deg, #b45309, #d97706)"
                                  : "rgba(30,41,59,0.92)",
                            boxShadow: voiceBuzzFlash
                              ? "0 0 22px rgba(225,29,72,0.48)"
                              : voiceState === "recording"
                                ? "0 0 18px rgba(16,185,129,0.32)"
                                : "none",
                          }}
                          onClick={handleToggleVoiceRecord}
                        >
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
                            {voiceBuzzFlash ? (
                              <><Mic size={16} /> Try again!</>
                            ) : voiceState === "recording" ? (
                              <><Mic size={16} /> Listening hands-free…</>
                            ) : voiceState === "transcribing" ? (
                              <><Loader2 size={16} className="animate-spin" /> Checking…</>
                            ) : (
                              <><Mic size={16} /> Tap to reconnect mic</>
                            )}
                          </span>
                          {/* 3-Attempt Forgiveness Dots */}
                          <span
                            aria-label={`${Math.max(0, 3 - voiceAttempts)} of 3 attempts left`}
                            style={{ display: "inline-flex", alignItems: "center", gap: "4px", flexShrink: 0 }}
                          >
                            {[0, 1, 2].map((i) => {
                              const remaining = i < 3 - voiceAttempts;
                              return (
                                <span
                                  key={i}
                                  style={{
                                    width: "7px",
                                    height: "7px",
                                    borderRadius: "999px",
                                    background: remaining ? "#ffffff" : "rgba(15,23,42,0.45)",
                                    border: "1px solid rgba(255,255,255,0.5)",
                                  }}
                                />
                              );
                            })}
                          </span>
                        </motion.button>
                        <button
                          type="button"
                          onClick={() => {
                            hapticTap();
                            orderReadyAtRef.current = performance.now() + 550;
                            voiceAttemptsRef.current = 0;
                            setVoiceAttempts(0);
                            setVoiceBuzzFlash(false);
                            handleSpoil(currentOrder, "Passed");
                          }}
                          aria-label="Pass word"
                          title="Pass word (Tab)"
                          style={{
                            padding: "0 15px",
                            borderRadius: "14px",
                            border: "1px solid rgba(251,113,133,0.42)",
                            background: "rgba(225,29,72,0.24)",
                            color: "#fecdd3",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: "6px",
                            fontSize: "13px",
                            fontWeight: 900,
                            cursor: "pointer",
                            flexShrink: 0,
                          }}
                        >
                          <SkipForward size={16} />
                          <span>Pass</span>
                        </button>
                      </div>
                      <div
                        style={{
                          minHeight: "20px",
                          textAlign: "center",
                          fontSize: "12.5px",
                          fontWeight: 700,
                          color: voiceBuzzFlash
                            ? "#fda4af"
                            : voiceHeard
                              ? "#fef08a"
                              : "rgba(203,213,225,0.65)",
                        }}
                      >
                        {voiceHeard
                          ? `Heard: 「${voiceHeard}」${voiceAttempts > 0 ? ` · ${3 - voiceAttempts} ${3 - voiceAttempts === 1 ? "try" : "tries"} left` : ""}`
                          : "Say the reading out loud · 3 tries per word"}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                /* REWARDING SHIFT SUMMARY WITH EVOLVED CHEF & XP PROGRESS */
                <div
                  style={{
                    display: "grid",
                    gap: "10px",
                    margin: "auto",
                    width: "100%",
                    maxWidth: isDesktop ? "540px" : "100%",
                    padding: isDesktop ? "4px 0" : 0,
                  }}
                >
                  {leveledUpTo && (
                    <motion.div
                      initial={{ scale: 0.9, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      style={{
                        padding: "10px 12px",
                        borderRadius: "14px",
                        background: "linear-gradient(135deg, rgba(245,158,11,0.38), rgba(225,29,72,0.34))",
                        border: "2px solid #f59e0b",
                        display: "flex",
                        alignItems: "center",
                        gap: "10px",
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={getChefPortraitForLevel(leveledUpTo.level).src}
                        alt={leveledUpTo.title}
                        onError={(e) => {
                          e.currentTarget.src = "/sprites/kaiten/chef-idle.png";
                        }}
                        style={{ ...PIXEL_IMG_STYLE, width: "44px", height: "44px", borderRadius: "10px" }}
                      />
                      <div style={{ fontWeight: 900, fontSize: "14px" }}>
                        LEVEL UP! Lv.{leveledUpTo.level} {leveledUpTo.title} ({leveledUpTo.jp})
                      </div>
                    </motion.div>
                  )}

                  <div style={{ textAlign: "center", display: "grid", gap: "3px" }}>
                    <Trophy size={24} color="#fbbf24" style={{ margin: "0 auto" }} />
                    <div style={{ fontSize: "22px", fontWeight: 900 }}>Shift Earned ¥{score.toLocaleString()}</div>
                    <div style={{ fontSize: "12.5px", color: "#cbd5e1", fontWeight: 700 }}>
                      +{runXp} XP · {accuracy}% accuracy · Best ×{bestCombo}
                    </div>
                    <div style={{ maxWidth: "260px", width: "100%", margin: "4px auto 0", display: "grid", gap: "3px" }}>
                      <div style={{ height: "6px", borderRadius: "999px", background: "rgba(255,255,255,0.14)", overflow: "hidden" }}>
                        <div
                          style={{
                            height: "100%",
                            width: `${rankInfo.progress}%`,
                            background: "linear-gradient(90deg, #e11d48, #fbbf24)",
                          }}
                        />
                      </div>
                      <div style={{ fontSize: "10.5px", color: "#fde68a", fontWeight: 700 }}>
                        Lv.{rankInfo.current.level} · {rankInfo.next ? `${xpToNext.toLocaleString()} XP to Lv.${rankInfo.next.level}` : "MAX RANK"}
                      </div>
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
                      {isDesktop && <span className={styles.kbdHint}>Enter</span>}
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
            </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* KAITEN SHOP BOTTOM SHEET WITH PIXEL ART ITEMS */}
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
                    <div key={upg.key} className={styles.listRow} style={{ cursor: "default", padding: "10px 12px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "11px", minWidth: 0 }}>
                        <div
                          style={{
                            width: "46px",
                            height: "46px",
                            borderRadius: "12px",
                            background: "var(--k-surface)",
                            border: "1px solid var(--k-border-strong)",
                            display: "grid",
                            placeItems: "center",
                            flexShrink: 0,
                            overflow: "hidden",
                          }}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={upg.sprite}
                            alt={upg.name}
                            style={{ ...PIXEL_IMG_STYLE, width: "38px", height: "38px", objectFit: "contain" }}
                          />
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: "14px", fontWeight: 800, display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                            <span>{upg.name}</span>
                            <span className={styles.badge}>Lv.{lv}/{upg.maxLevel}</span>
                          </div>
                          <div className={styles.cardSub}>{upg.stat}</div>
                          {/* Level Pips */}
                          <div style={{ display: "flex", gap: "3px", marginTop: "4px" }}>
                            {Array.from({ length: upg.maxLevel }).map((_, i) => (
                              <span
                                key={i}
                                style={{
                                  width: "10px",
                                  height: "4px",
                                  borderRadius: "999px",
                                  background: i < lv ? upg.color : "var(--k-border-strong)",
                                }}
                              />
                            ))}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={canAfford && !isMax ? styles.primaryBtn : styles.secondaryBtn}
                        style={{ padding: "8px 12px", fontSize: "12px", flexShrink: 0 }}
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
