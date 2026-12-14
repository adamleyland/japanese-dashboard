"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  BookOpen,
  Check,
  Ear,
  Eye,
  EyeOff,
  Infinity as InfinityIcon,
  Loader2,
  MessageCircle,
  Mic2,
  Pause,
  PenLine,
  Play,
  RotateCcw,
  Shuffle,
  SkipForward,
  Sparkles,
  Volume2,
} from "lucide-react";
import { DAILY_SENTENCES, MICRO_READINGS } from "@/data/kotonohaContent";
import { JOURNAL_PROMPTS } from "@/data/voiceQuests";
import { DEFAULT_CIRCUIT_SETTINGS } from "@/lib/circuitSettings";
import { getFocusWordsForReading } from "@/lib/kaitenFsrs";
import { hapticBank, hapticSuccess, hapticTap } from "@/lib/haptics";
import { addJournalEntry, readLocalJson, writeLocalJson } from "@/lib/kotonohaSrs";
import { TappableText, speakJapanese } from "./TappableText";
import SushiGame from "./SushiGame";
import WatchTab from "./WatchTab";
import VoiceQuestPanel from "./VoiceQuestPanel";
import RetellExercise from "./RetellExercise";
import styles from "./Kotonoha.module.css";

const STAGES = [
  { key: "recall", label: "Recall", icon: Sparkles },
  { key: "read", label: "Read", icon: BookOpen },
  { key: "listen", label: "Listen", icon: Ear },
  { key: "output", label: "Output", icon: Mic2 },
];

const SHADOW_SPRINT_SIZE = 10;
const SHADOW_REPEATS_PER_CARD = 2;

function shuffleArray(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function estimateSpeakingPauseMs(durationSeconds, rate = 1.0, expression = "") {
  const safeRate = Math.max(0.5, Number(rate) || 1.0);
  const baseSeconds =
    Number.isFinite(durationSeconds) && durationSeconds > 0.3
      ? durationSeconds / safeRate
      : Math.max(1.2, (String(expression || "").replace(/\s+/g, "").length / 5.5) / safeRate);
  return Math.max(1200, Math.min(12000, Math.round(baseSeconds * 1150 + 650)));
}

function getLocalDayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function CircuitFlow({
  userId,
  completedStages,
  circuitSettings = DEFAULT_CIRCUIT_SETTINGS,
  readerLevel = "N2",
  onChangeReaderLevel,
  onMarkStageDone,
  vocabDeck,
  savedWordsSet,
  activeWord,
  onTapWord,
  onOpenShorts,
  onBankListeningSeconds,
  onBankShadowingSeconds,
  onLogReadingWords,
  onBankWritingWords,
  onBankRecallWords,
  syncedDailyStory,
  onCloudDailyStory,
  onCloudJournalEntries,
  syncedClearedQuests,
  syncedVoiceSettings,
  onCloudQuestCleared,
  onCloudVoiceSettings,
  onCloudVoiceScore,
  onCelebrateCircuit,
  onNotify,
}) {
  const initialStage = useMemo(() => {
    const firstIncomplete = STAGES.find((s) => !completedStages.has(s.key));
    return firstIncomplete ? firstIncomplete.key : "recall";
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [stage, setStage] = useState(initialStage);
  const [slideDir, setSlideDir] = useState(1);
  const swipeStartRef = useRef(null);

  const navigateStage = useCallback(
    (nextKey) => {
      const currentIdx = STAGES.findIndex((s) => s.key === stage);
      const nextIdx = STAGES.findIndex((s) => s.key === nextKey);
      if (nextIdx < 0 || nextIdx === currentIdx) return;
      setSlideDir(nextIdx > currentIdx ? 1 : -1);
      setStage(nextKey);
    },
    [stage],
  );

  // Swipe left → next exercise, Swipe right → previous exercise
  function handleTouchStart(e) {
    if (e.touches.length !== 1) return;
    const target = e.target;
    if (target instanceof Element && target.closest("input, textarea, iframe, select, [data-no-circuit-swipe='true']")) {
      swipeStartRef.current = null;
      return;
    }
    swipeStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      time: performance.now(),
    };
  }

  function handleTouchEnd(e) {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start || !e.changedTouches.length) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    const dt = performance.now() - start.time;

    // Require clear horizontal swipe (not vertical scroll)
    if (dt > 600 || Math.abs(dx) < 58 || Math.abs(dx) < Math.abs(dy) * 1.45) return;

    const currentIdx = STAGES.findIndex((s) => s.key === stage);
    if (dx < 0 && currentIdx < STAGES.length - 1) {
      navigateStage(STAGES[currentIdx + 1].key);
    } else if (dx > 0 && currentIdx > 0) {
      navigateStage(STAGES[currentIdx - 1].key);
    }
  }

  // ---------------- STAGE 2: Automatic Adaptive i+1 Daily Japanese Read ----------------
  const readLength = circuitSettings?.readLength || "medium";
  const todayDayKey = getLocalDayKey();
  const [readTapCount, setReadTapCount] = useState(0);
  const storyCacheKey = `kotonoha_daily_read_v4:${userId || "local"}:${todayDayKey}:${readLength}`;
  const readHistoryKey = `kotonoha_read_history_v1:${userId || "local"}`;
  const [aiStory, setAiStory] = useState(() => readLocalJson(storyCacheKey, null));
  const [storyLoading, setStoryLoading] = useState(false);
  const [readSlow, setReadSlow] = useState(false);
  const [storyImgFailed, setStoryImgFailed] = useState(false);

  const recordStoryInHistory = useCallback(
    (storyObj, { syncDaily = false } = {}) => {
      if (!storyObj?.title) return;
      const prev = readLocalJson(readHistoryKey, []);
      const list = Array.isArray(prev) ? prev : [];
      const filtered = list.filter((item) => item?.title !== storyObj.title);
      const next = [
        {
          id: storyObj.id || "",
          title: storyObj.title,
          category: storyObj.category || "",
          day: todayDayKey,
        },
        ...filtered,
      ].slice(0, 40);
      writeLocalJson(readHistoryKey, next);
      onCloudDailyStory?.({
        readStoryHistory: next,
        ...(syncDaily
          ? {
              dailyStory: {
                day: todayDayKey,
                readLength,
                readerLevel,
                story: storyObj,
                updatedAt: Date.now(),
              },
            }
          : {}),
      });
    },
    [onCloudDailyStory, readHistoryKey, readLength, readerLevel, todayDayKey],
  );

  useEffect(() => {
    const localCached = readLocalJson(storyCacheKey, null);
    if (localCached) {
      setAiStory(localCached);
    } else if (
      syncedDailyStory?.day === todayDayKey &&
      syncedDailyStory?.readLength === readLength &&
      syncedDailyStory?.story?.paragraphs?.length
    ) {
      writeLocalJson(storyCacheKey, syncedDailyStory.story);
      setAiStory(syncedDailyStory.story);
    } else {
      setAiStory(null);
    }
    setReadTapCount(0);
  }, [readLength, storyCacheKey, syncedDailyStory, todayDayKey]);

  const generateStory = useCallback(async () => {
    setStoryLoading(true);
    setStoryImgFailed(false);
    setReadTapCount(0);
    try {
      // Build anti-repeat history (last 40 titles/ids + last 3 categories + currently displayed story)
      const history = readLocalJson(readHistoryKey, []);
      const historyList = Array.isArray(history) ? history : [];
      const currentEntry = aiStory?.title
        ? [{ id: aiStory.id || "", title: aiStory.title, category: aiStory.category || "" }]
        : [];
      const combined = [...currentEntry, ...historyList];
      const excludeTitles = [...new Set(combined.map((h) => h?.title).filter(Boolean))].slice(0, 40);
      const excludeIds = [...new Set(combined.map((h) => h?.id).filter(Boolean))].slice(0, 40);
      const excludeCategories = [...new Set(combined.map((h) => h?.category).filter(Boolean))].slice(0, 3);

      // Closed-loop 4 Strands: weave up to 5 active mined/weak Kaiten words naturally into today's read!
      const kaitenSave = readLocalJson(`kotonoha_sushi_rpg_v2:${userId || "local"}`, {});
      const focusWords = getFocusWordsForReading(kaitenSave, vocabDeck, 5);
      const res = await fetch("/api/japanese/story", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          length: readLength,
          level: readerLevel,
          focusWords,
          excludeTitles,
          excludeIds,
          excludeCategories,
        }),
      });
      const data = await res.json();
      if (data?.story?.paragraphs?.length) {
        setAiStory(data.story);
        const isLiveStory = data.source !== "fallback";
        recordStoryInHistory(data.story, { syncDaily: isLiveStory });
        // Only cache non-offline stories for the full day so live articles always replace emergency fallbacks
        if (isLiveStory) {
          writeLocalJson(storyCacheKey, data.story);
        }
      }
    } catch {
      const history = readLocalJson(readHistoryKey, []);
      const seenTitles = new Set((Array.isArray(history) ? history : []).map((h) => h?.title));
      if (aiStory?.title) seenTitles.add(aiStory.title);
      const unseen = MICRO_READINGS.filter((item) => !seenTitles.has(item.title));
      const pool = unseen.length ? unseen : MICRO_READINGS;
      const fallback = pool[Math.floor(Math.random() * pool.length)];
      const storyObj = {
        id: fallback.id,
        title: fallback.title,
        category: fallback.category || "読み物",
        level: fallback.level,
        readMinutes: fallback.readMinutes || 3,
        imageUrl: "",
        paragraphs: fallback.paragraphs,
        sourceLabel: "厳選読み物",
      };
      setAiStory(storyObj);
      recordStoryInHistory(storyObj);
    } finally {
      setStoryLoading(false);
    }
  }, [aiStory, readHistoryKey, readLength, readerLevel, recordStoryInHistory, storyCacheKey, userId, vocabDeck]);

  useEffect(() => {
    if (stage === "read" && !aiStory && !storyLoading) {
      void generateStory();
    }
  }, [aiStory, generateStory, stage, storyLoading]);

  // ---------------- STAGE 4: Output ----------------
  const configuredShadowCount = Number(circuitSettings?.shadowSentences ?? SHADOW_SPRINT_SIZE);
  const [outputMode, setOutputMode] = useState("shadow");
  const [shadowEndless, setShadowEndless] = useState(() => configuredShadowCount === 0);
  const [shadowCompletedLines, setShadowCompletedLines] = useState(0);
  const [decks, setDecks] = useState([]);
  const [selectedDeckId, setSelectedDeckId] = useState("");
  const [allDeckCards, setAllDeckCards] = useState([]);
  const [shadowCards, setShadowCards] = useState([]);
  const [shadowLoading, setShadowLoading] = useState(false);
  const [shadowIndex, setShadowIndex] = useState(0);
  const [shadowRep, setShadowRep] = useState(1);
  const [shadowRunning, setShadowRunning] = useState(false);
  const [shadowPhase, setShadowPhase] = useState("idle"); // "idle" | "listening" | "speaking" | "done"
  const [speakingPauseMs, setSpeakingPauseMs] = useState(2000);
  const [speakingCycle, setSpeakingCycle] = useState(0);
  const [shadowSec, setShadowSec] = useState(0);
  const [shadowRate, setShadowRate] = useState(1.0);
  const [showShadowHints, setShowShadowHints] = useState(false);
  const [journalDraft, setJournalDraft] = useState("");
  const [journalPromptIdx, setJournalPromptIdx] = useState(() => Math.floor(Date.now() / 86400000) % JOURNAL_PROMPTS.length);
  const [showJournalPromptEn, setShowJournalPromptEn] = useState(false);
  const [journalPolish, setJournalPolish] = useState(null);
  const [journalPolishing, setJournalPolishing] = useState(false);
  // Shadowing Echo Compare (1-tap record + instant self-echo playback for pitch & rhythm noticing!)
  const [echoState, setEchoState] = useState("idle"); // "idle" | "recording" | "playing"
  const echoRecorderRef = useRef(null);
  const echoStreamRef = useRef(null);
  const echoAudioRef = useRef(null);
  const echoTimerRef = useRef(null);
  const audioRef = useRef(null);
  const audioBlobUrlRef = useRef("");
  const ttsCacheRef = useRef(new Map());
  const shadowMediaCacheRef = useRef(new Map());
  const shadowMediaInflightRef = useRef(new Map());
  const shadowRunIdRef = useRef(0);
  const loadedShadowCardIdRef = useRef("");
  const pauseLoopTimerRef = useRef(null);
  const shadowCardsRef = useRef(shadowCards);
  const allDeckCardsRef = useRef(allDeckCards);
  const shadowRunningRef = useRef(shadowRunning);
  const shadowRateRef = useRef(shadowRate);
  const shadowEndlessRef = useRef(shadowEndless);
  const shadowSecRef = useRef(0);

  useEffect(() => {
    setShadowEndless(configuredShadowCount === 0);
  }, [configuredShadowCount]);

  useEffect(() => {
    shadowCardsRef.current = shadowCards;
  }, [shadowCards]);
  useEffect(() => {
    allDeckCardsRef.current = allDeckCards;
  }, [allDeckCards]);
  useEffect(() => {
    shadowRunningRef.current = shadowRunning;
  }, [shadowRunning]);
  useEffect(() => {
    shadowRateRef.current = shadowRate;
  }, [shadowRate]);
  useEffect(() => {
    shadowEndlessRef.current = shadowEndless;
  }, [shadowEndless]);
  useEffect(() => {
    shadowSecRef.current = shadowSec;
  }, [shadowSec]);

  const flushShadowingSeconds = useCallback(() => {
    const secs = shadowSecRef.current;
    if (secs >= 10) {
      shadowSecRef.current = 0;
      setShadowSec(0);
      hapticBank();
      onBankShadowingSeconds?.(secs);
      return secs;
    }
    return 0;
  }, [onBankShadowingSeconds]);

  const fallbackShadowCards = useMemo(
    () =>
      DAILY_SENTENCES.map((s) => ({
        id: s.id,
        expression: s.text,
        sentenceKana: "",
        sentenceEnglish: s.translation,
        isAudioAvailable: false,
      })),
    [],
  );

  useEffect(() => {
    if (stage !== "output" || decks.length > 0) return undefined;
    let active = true;
    setShadowLoading(true);
    fetch("/api/shadowing/decks", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        const list = Array.isArray(data?.decks) ? data.decks : [];
        setDecks(list);
        if (list.length) {
          setSelectedDeckId(list[0].id);
        } else {
          setAllDeckCards(fallbackShadowCards);
          setShadowCards(shuffleArray(fallbackShadowCards));
          setShadowLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setAllDeckCards(fallbackShadowCards);
          setShadowCards(shuffleArray(fallbackShadowCards));
          setShadowLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [decks.length, fallbackShadowCards, stage]);

  useEffect(() => {
    if (!selectedDeckId) return undefined;
    let active = true;
    setShadowLoading(true);
    fetch(`/api/shadowing/decks?deckId=${encodeURIComponent(selectedDeckId)}`, {
      credentials: "same-origin",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        const rawCards = Array.isArray(data?.deck?.cards) ? data.deck.cards : [];
        const playable = rawCards.filter((c) => c.isAudioAvailable || c.hasSentenceAudio);
        const pool = playable.length ? playable : rawCards;
        if (!pool.length) {
          setAllDeckCards(fallbackShadowCards);
          const batchSize = configuredShadowCount > 0 ? configuredShadowCount : SHADOW_SPRINT_SIZE;
          setShadowCards(shuffleArray(fallbackShadowCards).slice(0, Math.min(batchSize, fallbackShadowCards.length)));
        } else {
          setAllDeckCards(pool);
          const batchSize = configuredShadowCount > 0 ? configuredShadowCount : SHADOW_SPRINT_SIZE;
          setShadowCards(shuffleArray(pool).slice(0, Math.min(batchSize, pool.length)));
          setShadowIndex(0);
          setShadowRep(1);
        }
      })
      .catch(() => {
        if (active) {
          setAllDeckCards(fallbackShadowCards);
          setShadowCards(shuffleArray(fallbackShadowCards));
        }
      })
      .finally(() => {
        if (active) setShadowLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fallbackShadowCards, selectedDeckId]);

  const ensureShadowAudioEl = useCallback(() => {
    if (typeof window === "undefined") return null;
    if (!audioRef.current) {
      const el = new Audio();
      el.playsInline = true;
      el.preload = "auto";
      audioRef.current = el;
    }
    return audioRef.current;
  }, []);

  const stopShadowAudio = useCallback(() => {
    shadowRunIdRef.current += 1;
    window.clearTimeout(pauseLoopTimerRef.current);
    setShadowPhase((p) => (p === "done" ? "done" : "idle"));
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      try {
        audioRef.current.pause();
      } catch {}
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
  }, []);

  useEffect(() => {
    const cache = ttsCacheRef.current;
    const mediaCache = shadowMediaCacheRef.current;
    const inflight = shadowMediaInflightRef.current;
    return () => {
      stopShadowAudio();
      if (audioBlobUrlRef.current) {
        URL.revokeObjectURL(audioBlobUrlRef.current);
        audioBlobUrlRef.current = "";
      }
      for (const url of cache.values()) {
        try {
          URL.revokeObjectURL(url);
        } catch {}
      }
      cache.clear();
      for (const url of mediaCache.values()) {
        try {
          URL.revokeObjectURL(url);
        } catch {}
      }
      mediaCache.clear();
      inflight.clear();
    };
  }, [stopShadowAudio]);

  useEffect(() => {
    if (stage !== "output" || outputMode !== "shadow") {
      setShadowRunning(false);
      shadowRunningRef.current = false;
      stopShadowAudio();
      flushShadowingSeconds();
    }
  }, [flushShadowingSeconds, outputMode, stage, stopShadowAudio]);

  useEffect(() => {
    if (!shadowRunning) return undefined;
    const id = window.setInterval(() => setShadowSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [shadowRunning]);

  const fetchNeuralTtsUrl = useCallback(async (text) => {
    const cleanText = String(text || "").trim();
    if (!cleanText) return "";
    if (ttsCacheRef.current.has(cleanText)) {
      return ttsCacheRef.current.get(cleanText);
    }
    try {
      const res = await fetch("/api/japanese/voice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: cleanText, voice: "word" }),
      });
      if (!res.ok) return "";
      const blob = await res.blob();
      if (!blob.size) return "";
      const url = URL.createObjectURL(blob);
      ttsCacheRef.current.set(cleanText, url);
      return url;
    } catch {
      return "";
    }
  }, []);

  // Preload shadowing card audio into RAM Blob URLs ahead of time so Listen -> Repeat -> Listen -> Repeat -> Next Sentence has 0ms lag!
  const prefetchShadowCardAudio = useCallback(
    async (card) => {
      if (!card?.id) return "";
      const key = String(card.id);
      if (shadowMediaCacheRef.current.has(key)) {
        return shadowMediaCacheRef.current.get(key);
      }
      if (shadowMediaInflightRef.current.has(key)) {
        return shadowMediaInflightRef.current.get(key);
      }

      const task = (async () => {
        const hasNativeAudio = Boolean(card.isAudioAvailable || card.hasSentenceAudio);
        if (hasNativeAudio) {
          try {
            const mediaUrl = `/api/shadowing/media/${encodeURIComponent(card.id)}?kind=sentence`;
            const res = await fetch(mediaUrl, { credentials: "same-origin" });
            if (res.ok) {
              const blob = await res.blob();
              if (blob.size > 200) {
                const objUrl = URL.createObjectURL(blob);
                shadowMediaCacheRef.current.set(key, objUrl);
                return objUrl;
              }
            }
          } catch {}
        }
        const ttsUrl = await fetchNeuralTtsUrl(card.expression);
        if (ttsUrl) {
          shadowMediaCacheRef.current.set(key, ttsUrl);
          return ttsUrl;
        }
        return "";
      })().finally(() => {
        shadowMediaInflightRef.current.delete(key);
      });

      shadowMediaInflightRef.current.set(key, task);
      return task;
    },
    [fetchNeuralTtsUrl],
  );

  // Immediately pre-warm the first 3 sentences in RAM whenever the deck/batch loads!
  useEffect(() => {
    if (stage !== "output" || outputMode !== "shadow" || !shadowCards.length) return;
    const warmWindow = shadowCards.slice(shadowIndex, shadowIndex + 3);
    warmWindow.forEach((c) => {
      void prefetchShadowCardAudio(c);
    });
  }, [outputMode, prefetchShadowCardAudio, shadowCards, shadowIndex, stage]);

  const runShadowStep = useCallback(
    (cardIdx, repNumber, { autoContinue = true } = {}) => {
      const cards = shadowCardsRef.current;
      const card = cards[cardIdx];
      if (!card) {
        setShadowRunning(false);
        shadowRunningRef.current = false;
        setShadowPhase("done");
        return;
      }

      stopShadowAudio();
      const runId = shadowRunIdRef.current;
      setShadowIndex(cardIdx);
      setShadowRep(repNumber);
      setShadowPhase("listening");
      const rate = shadowRateRef.current;

      // Proactively prefetch the NEXT 2 sentences in RAM while this sentence plays + pauses (zero transition lag!)
      if (cards[cardIdx + 1]) void prefetchShadowCardAudio(cards[cardIdx + 1]);
      if (cards[cardIdx + 2]) void prefetchShadowCardAudio(cards[cardIdx + 2]);

      const scheduleNextAfterSpeaking = (durationSeconds) => {
        if (shadowRunIdRef.current !== runId) return;
        if (!autoContinue || !shadowRunningRef.current) {
          setShadowPhase("idle");
          return;
        }
        const pauseMs = estimateSpeakingPauseMs(durationSeconds, rate, card.expression);
        setSpeakingPauseMs(pauseMs);
        setSpeakingCycle((c) => c + 1);
        setShadowPhase("speaking");

        pauseLoopTimerRef.current = window.setTimeout(() => {
          if (shadowRunIdRef.current !== runId || !shadowRunningRef.current) return;
          if (repNumber < SHADOW_REPEATS_PER_CARD) {
            runShadowStep(cardIdx, repNumber + 1, { autoContinue: true });
          } else {
            setShadowCompletedLines((n) => n + 1);
            if (cardIdx + 1 < cards.length) {
              setShowShadowHints(false);
              runShadowStep(cardIdx + 1, 1, { autoContinue: true });
            } else if (shadowEndlessRef.current) {
              // Endless Study Mode: seamlessly reshuffle fresh sentences and keep going!
              const pool = allDeckCardsRef.current.length ? allDeckCardsRef.current : fallbackShadowCards;
              const nextBatch = shuffleArray(pool).slice(0, Math.min(Math.max(10, configuredShadowCount || 10), pool.length));
              shadowCardsRef.current = nextBatch;
              setShadowCards(nextBatch);
              setShowShadowHints(false);
              runShadowStep(0, 1, { autoContinue: true });
            } else {
              setShadowRunning(false);
              shadowRunningRef.current = false;
              setShadowPhase("done");
              hapticSuccess();
              flushShadowingSeconds();
              onNotify?.("Shadowing sprint complete!");
            }
          }
        }, pauseMs);
      };

      const speakFallback = () => {
        if (shadowRunIdRef.current !== runId) return;
        speakJapanese(card.expression, rate);
        const estListenMs = Math.max(1500, Math.round((card.expression.length / 5 / rate) * 1000));
        pauseLoopTimerRef.current = window.setTimeout(() => {
          scheduleNextAfterSpeaking(estListenMs / 1000);
        }, estListenMs);
      };

      const audio = ensureShadowAudioEl();
      if (!audio) {
        speakFallback();
        return;
      }

      const playResolvedUrl = (resolvedUrl, cacheKey) => {
        if (shadowRunIdRef.current !== runId) return;
        if (!resolvedUrl) {
          speakFallback();
          return;
        }
        const alreadyLoaded = loadedShadowCardIdRef.current === cacheKey && audio.readyState >= 2;
        audio.onended = () => {
          if (shadowRunIdRef.current !== runId) return;
          scheduleNextAfterSpeaking(audio.duration);
        };
        audio.onerror = () => {
          if (shadowRunIdRef.current !== runId) return;
          loadedShadowCardIdRef.current = "";
          speakFallback();
        };
        if (!alreadyLoaded) {
          loadedShadowCardIdRef.current = cacheKey;
          audio.src = resolvedUrl;
        } else {
          try {
            audio.currentTime = 0;
          } catch {}
        }
        audio.playbackRate = rate;
        audio.play().catch(() => {
          if (shadowRunIdRef.current !== runId) return;
          speakFallback();
        });
      };

      const cachedBlobUrl = shadowMediaCacheRef.current.get(String(card.id));
      if (cachedBlobUrl) {
        // Instant 0ms playback straight from preloaded RAM Blob URL!
        playResolvedUrl(cachedBlobUrl, `blob:${card.id}`);
      } else {
        void prefetchShadowCardAudio(card).then((resolvedUrl) => {
          playResolvedUrl(resolvedUrl, `blob:${card.id}`);
        });
      }
    },
    [configuredShadowCount, ensureShadowAudioEl, fallbackShadowCards, flushShadowingSeconds, onNotify, prefetchShadowCardAudio, stopShadowAudio],
  );

  function handleToggleShadowSprint() {
    hapticTap();
    if (shadowRunning) {
      setShadowRunning(false);
      shadowRunningRef.current = false;
      stopShadowAudio();
    } else {
      // Prime & unlock the single persistent Audio element synchronously inside the user's tap!
      const el = ensureShadowAudioEl();
      if (el) {
        try {
          el.muted = false;
          el.volume = 1;
        } catch {}
      }
      const startIdx = shadowPhase === "done" ? 0 : shadowIndex;
      const startRep = shadowPhase === "done" ? 1 : shadowRep;
      setShadowRunning(true);
      shadowRunningRef.current = true;
      runShadowStep(startIdx, startRep, { autoContinue: true });
    }
  }

  function handleNextShadowCard() {
    hapticTap();
    const nextIdx = (shadowIndex + 1) % Math.max(1, shadowCards.length);
    setShowShadowHints(false);
    if (shadowRunning) {
      runShadowStep(nextIdx, 1);
    } else {
      setShadowIndex(nextIdx);
      setShadowRep(1);
    }
  }

  function handleShuffleShadowCards() {
    hapticTap();
    const sourcePool = allDeckCards.length ? allDeckCards : fallbackShadowCards;
    const count = configuredShadowCount > 0 ? configuredShadowCount : SHADOW_SPRINT_SIZE;
    const nextBatch = shuffleArray(sourcePool).slice(0, Math.min(count, sourcePool.length));
    shadowCardsRef.current = nextBatch;
    setShadowCards(nextBatch);
    setShadowIndex(0);
    setShadowRep(1);
    setShowShadowHints(false);
    setShadowPhase("idle");
    if (shadowRunning) {
      runShadowStep(0, 1);
    } else {
      stopShadowAudio();
    }
    onNotify?.(`Shuffled ${nextBatch.length} fresh sentences`);
  }

  const currentShadowCard = shadowCards[shadowIndex] || fallbackShadowCards[0];

  function goNext(currentKey) {
    onMarkStageDone(currentKey);
    const idx = STAGES.findIndex((s) => s.key === currentKey);
    if (idx >= 0 && idx < STAGES.length - 1) {
      navigateStage(STAGES[idx + 1].key);
    }
  }

  function handleCompleteReading() {
    hapticBank();
    if (aiStory?.paragraphs?.length) {
      const charCount = aiStory.paragraphs.join("").replace(/\s+/g, "").length;
      const words = Math.max(40, Math.round(charCount / 2.2));
      onLogReadingWords(words, aiStory.title);

      // Adaptive i+1 Comprehensible Input Tuning (Nation's optimal 95-98% comprehension sweet spot!)
      const density = readTapCount / Math.max(1, words);
      const levels = ["N3", "N2", "N1"];
      const idx = levels.indexOf(readerLevel);
      if (density < 0.018 && idx >= 0 && idx < levels.length - 1) {
        const nextLv = levels[idx + 1];
        onChangeReaderLevel?.(nextLv);
        onNotify(`Logged +${words}w · Reading tuned up to ${nextLv}`);
      } else if (density > 0.08 && idx > 0) {
        const nextLv = levels[idx - 1];
        onChangeReaderLevel?.(nextLv);
        onNotify(`Logged +${words}w · Reading eased to ${nextLv} (i+1)`);
      } else {
        onNotify(`Logged +${words} words read`);
      }
    }
    goNext("read");
  }

  async function handleCheckJournalPolish() {
    const trimmed = journalDraft.trim();
    if (!trimmed || journalPolishing) return;
    hapticTap();
    setJournalPolishing(true);
    try {
      const promptObj = JOURNAL_PROMPTS[journalPromptIdx % JOURNAL_PROMPTS.length];
      const res = await fetch("/api/japanese/polish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: trimmed, prompt: promptObj?.prompt || "" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.natural) {
        onNotify?.(data?.error || "Could not check right now");
      } else {
        hapticSuccess();
        setJournalPolish(data);
      }
    } catch {
      onNotify?.("Could not check right now");
    } finally {
      setJournalPolishing(false);
    }
  }

  const stopEchoCompare = useCallback(() => {
    window.clearTimeout(echoTimerRef.current);
    try {
      if (echoRecorderRef.current && echoRecorderRef.current.state !== "inactive") {
        echoRecorderRef.current.stop();
      }
    } catch {}
    if (echoStreamRef.current) {
      echoStreamRef.current.getTracks().forEach((t) => t.stop());
      echoStreamRef.current = null;
    }
    if (echoAudioRef.current) {
      try {
        echoAudioRef.current.pause();
      } catch {}
      echoAudioRef.current = null;
    }
    setEchoState("idle");
  }, []);

  async function handleToggleEchoCompare() {
    hapticTap();
    if (echoState === "recording") {
      try {
        echoRecorderRef.current?.stop?.();
      } catch {}
      return;
    }
    if (echoState === "playing") {
      stopEchoCompare();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      onNotify?.("Mic recording not supported on this browser");
      return;
    }
    setShadowRunning(false);
    shadowRunningRef.current = false;
    stopShadowAudio();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      echoStreamRef.current = stream;
      const chunks = [];
      const rec = new MediaRecorder(stream);
      echoRecorderRef.current = rec;
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onstop = () => {
        window.clearTimeout(echoTimerRef.current);
        stream.getTracks().forEach((t) => t.stop());
        echoStreamRef.current = null;
        if (!chunks.length) {
          setEchoState("idle");
          return;
        }
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        const url = URL.createObjectURL(blob);
        const el = new Audio(url);
        echoAudioRef.current = el;
        setEchoState("playing");
        el.onended = () => {
          URL.revokeObjectURL(url);
          echoAudioRef.current = null;
          setEchoState("idle");
        };
        el.onerror = () => {
          URL.revokeObjectURL(url);
          echoAudioRef.current = null;
          setEchoState("idle");
        };
        void el.play().catch(() => setEchoState("idle"));
      };
      setEchoState("recording");
      rec.start(200);
      echoTimerRef.current = window.setTimeout(() => {
        try {
          if (rec.state !== "inactive") rec.stop();
        } catch {}
      }, 4500);
    } catch {
      setEchoState("idle");
      onNotify?.("Allow microphone access to use Echo Compare");
    }
  }

  function handleFinishOutput() {
    finishOutput(journalDraft);
    setJournalDraft("");
  }

  function finishOutput(response) {
    setShadowRunning(false);
    shadowRunningRef.current = false;
    stopShadowAudio();
    const bankedSec = flushShadowingSeconds();
    const trimmed = response.trim();
    if (trimmed) {
      const nextEntries = addJournalEntry(userId, trimmed);
      onCloudJournalEntries?.(nextEntries);
      const words = Math.max(5, Math.round(trimmed.replace(/\s+/g, "").length / 2));
      onBankWritingWords(words);
    }
    setShadowPhase("idle");
    setShadowIndex(0);
    setShadowRep(1);
    onMarkStageDone("output");
    if (onCelebrateCircuit) {
      onCelebrateCircuit();
    } else if (trimmed) {
      onNotify("Saved journal entry");
    } else if (bankedSec >= 10) {
      onNotify(`Banked ${Math.max(1, Math.round(bankedSec / 60))}m shadowing`);
    }
  }

  return (
    <div
      style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "12px", width: "100%", maxWidth: "100%", minWidth: 0 }}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* 4-Stage Icon-First Circuit Rail (swipe left/right or tap any step) */}
      <div className={styles.circuitRail} role="tablist" aria-label="Today's circuit">
        {STAGES.map((item) => {
          const Icon = item.icon;
          const isActive = stage === item.key;
          const isDone = completedStages.has(item.key);
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-label={item.label}
              className={`${styles.circuitNode} ${isActive ? styles.circuitNodeActive : ""} ${isDone && !isActive ? styles.circuitNodeDone : ""}`}
              onClick={() => navigateStage(item.key)}
            >
              <span className={styles.circuitDot}>
                {isDone ? <Check size={14} strokeWidth={2.8} /> : <Icon size={14} strokeWidth={2.2} />}
              </span>
              <span className={styles.circuitNodeLabel}>{item.label}</span>
            </button>
          );
        })}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {/* STAGE 1: PIXEL-ART CONVEYOR BELT SUSHI RECALL */}
        {stage === "recall" && (
          <motion.section
            key="stage-recall"
            initial={{ opacity: 0, x: slideDir * 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: slideDir * -24 }}
            transition={{ duration: 0.2 }}
            style={{ width: "100%", minWidth: 0 }}
          >
            <SushiGame
              userId={userId}
              vocabDeck={vocabDeck}
              circuitMode
              showCareerStatsDesktop
              circuitGoalPlates={circuitSettings?.kaitenWords || 10}
              onCompleteStage={() => goNext("recall")}
              onBankReadingWords={onBankRecallWords}
              onNotify={onNotify}
            />
          </motion.section>
        )}

        {/* STAGE 2: AUTOMATIC 2–5 MIN EDITORIAL JAPANESE READ */}
        {stage === "read" && (
          <motion.section
            key="stage-read"
            initial={{ opacity: 0, x: slideDir * 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: slideDir * -24 }}
            transition={{ duration: 0.2 }}
            className={styles.card}
            style={{ display: "grid", gap: "14px", padding: 0, overflow: "hidden" }}
          >
            {/* Optional Editorial Hero Photo */}
            {!storyLoading && aiStory?.imageUrl && !storyImgFailed ? (
              <div style={{ position: "relative", width: "100%", aspectRatio: "16 / 9", background: "#0f172a" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={aiStory.imageUrl}
                  alt={aiStory.title || "Reading illustration"}
                  referrerPolicy="no-referrer"
                  onError={() => setStoryImgFailed(true)}
                  style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                />
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    background: "linear-gradient(to top, rgba(15,23,42,0.72) 0%, rgba(15,23,42,0) 55%)",
                  }}
                />
                <div
                  style={{
                    position: "absolute",
                    left: "14px",
                    bottom: "12px",
                    display: "flex",
                    gap: "6px",
                    alignItems: "center",
                  }}
                >
                  {aiStory.category ? (
                    <span className={styles.badge} style={{ background: "rgba(15,23,42,0.72)", color: "#fff" }}>
                      {aiStory.category}
                    </span>
                  ) : null}
                  {aiStory.level ? (
                    <span className={styles.badge} style={{ background: "rgba(225,29,72,0.88)", color: "#fff" }}>
                      {aiStory.level}
                    </span>
                  ) : null}
                  {aiStory.readMinutes ? (
                    <span className={styles.badge} style={{ background: "rgba(15,23,42,0.72)", color: "#e2e8f0" }}>
                      {aiStory.readMinutes} min
                    </span>
                  ) : null}
                  {aiStory.sourceLabel ? (
                    <span className={styles.badge} style={{ background: "rgba(15,23,42,0.72)", color: "#fde68a" }}>
                      {aiStory.sourceLabel}
                    </span>
                  ) : null}
                </div>
              </div>
            ) : null}

            <div style={{ padding: "18px", paddingTop: !storyLoading && aiStory?.imageUrl && !storyImgFailed ? "4px" : "18px", display: "grid", gap: "14px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px" }}>
                <div>
                  {(!aiStory?.imageUrl || storyImgFailed) && !storyLoading && (
                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "6px" }}>
                      {aiStory?.category ? <span className={`${styles.badge} ${styles.badgeAccent}`}>{aiStory.category}</span> : null}
                      {aiStory?.level ? <span className={`${styles.badge} ${styles.badgeIndigo}`}>{aiStory.level}</span> : null}
                      {aiStory?.readMinutes ? <span className={styles.badge}>{aiStory.readMinutes} min</span> : null}
                      {aiStory?.sourceLabel ? <span className={styles.badge}>{aiStory.sourceLabel}</span> : null}
                    </div>
                  )}
                  <h2 style={{ margin: 0, fontSize: "21px", fontWeight: 800, lineHeight: 1.3 }}>
                    {storyLoading ? "Preparing today's read…" : aiStory?.title || "Today's Read"}
                  </h2>
                </div>
                <div style={{ display: "flex", gap: "6px", flexShrink: 0 }}>
                  <button
                    type="button"
                    className={styles.iconBtn}
                    style={{ width: "36px", height: "36px" }}
                    onClick={() => {
                      const nextSlow = !readSlow;
                      setReadSlow(nextSlow);
                      if (aiStory?.paragraphs) {
                        speakJapanese(aiStory.paragraphs.join(" "), nextSlow ? 0.82 : 0.98);
                      }
                    }}
                    aria-label="Read aloud"
                    title="Listen to article"
                  >
                    <Volume2 size={17} />
                  </button>
                  <button
                    type="button"
                    className={styles.iconBtn}
                    style={{ width: "36px", height: "36px" }}
                    onClick={() => void generateStory()}
                    disabled={storyLoading}
                    aria-label="New article"
                    title="Generate a different read"
                  >
                    <Sparkles size={16} className={storyLoading ? "animate-spin" : undefined} />
                  </button>
                </div>
              </div>

              {storyLoading ? (
                <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "30px 0", color: "var(--k-text-muted)", fontSize: "14px" }}>
                  <Loader2 size={16} className="animate-spin" /> Crafting a fresh N3–N1+ Japanese read…
                </div>
              ) : (
                <div style={{ display: "grid", gap: "16px" }}>
                  {(aiStory?.paragraphs || []).map((para, idx) => (
                    <TappableText
                      key={idx}
                      text={para}
                      savedWordsSet={savedWordsSet}
                      activeWord={activeWord}
                      onTapWord={(w, ctx) => {
                        setReadTapCount((c) => c + 1);
                        onTapWord?.(w, ctx);
                      }}
                    />
                  ))}
                </div>
              )}

              <button
                type="button"
                className={styles.primaryBtn}
                style={{ width: "100%", padding: "13px", marginTop: "4px" }}
                onClick={handleCompleteReading}
                disabled={storyLoading}
              >
                <Check size={16} /> Next
                <ArrowRight size={16} />
              </button>
            </div>
          </motion.section>
        )}

        {/* STAGE 3: YOUTUBE & SHORTS */}
        {stage === "listen" && (
          <motion.section
            key="stage-listen"
            initial={{ opacity: 0, x: slideDir * 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: slideDir * -24 }}
            transition={{ duration: 0.2 }}
          >
            <WatchTab
              circuitMode
              defaultTargetMinutes={circuitSettings?.listenMinutes ?? 20}
              onOpenShorts={onOpenShorts}
              onBankListeningSeconds={onBankListeningSeconds}
              onCompleteStage={() => goNext("listen")}
              onNotify={onNotify}
            />
          </motion.section>
        )}

        {/* STAGE 4: OUTPUT */}
        {stage === "output" && (
          <motion.section
            key="stage-output"
            initial={{ opacity: 0, x: slideDir * 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: slideDir * -24 }}
            transition={{ duration: 0.2 }}
            style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "12px", width: "100%", maxWidth: "100%", minWidth: 0 }}
          >
            <div className={styles.pillTrack}>
              <button
                type="button"
                className={`${styles.pillBtn} ${outputMode === "shadow" ? styles.pillBtnActive : ""}`}
                onClick={() => setOutputMode("shadow")}
              >
                <Mic2 size={14} /> Shadow
              </button>
              <button
                type="button"
                className={`${styles.pillBtn} ${outputMode === "quest" ? styles.pillBtnActive : ""}`}
                onClick={() => {
                  setShadowRunning(false);
                  shadowRunningRef.current = false;
                  stopShadowAudio();
                  setOutputMode("quest");
                }}
              >
                <MessageCircle size={14} /> Quest
              </button>
              <button
                type="button"
                className={`${styles.pillBtn} ${outputMode === "retell" ? styles.pillBtnActive : ""}`}
                aria-pressed={outputMode === "retell"}
                onClick={() => {
                  setShadowRunning(false);
                  shadowRunningRef.current = false;
                  stopShadowAudio();
                  setOutputMode("retell");
                }}
              >
                Retell
              </button>
              <button
                type="button"
                className={`${styles.pillBtn} ${outputMode === "write" ? styles.pillBtnActive : ""}`}
                onClick={() => {
                  setShadowRunning(false);
                  shadowRunningRef.current = false;
                  stopShadowAudio();
                  setOutputMode("write");
                }}
              >
                <PenLine size={14} /> Journal
              </button>
            </div>

            {outputMode === "quest" ? (
              <VoiceQuestPanel
                savedWordsSet={savedWordsSet}
                activeWord={activeWord}
                onTapWord={onTapWord}
                onBankShadowingSeconds={onBankShadowingSeconds}
                onCompleteStage={() => onMarkStageDone?.("output")}
                syncedClearedQuests={syncedClearedQuests}
                syncedVoiceSettings={syncedVoiceSettings}
                onCloudQuestCleared={onCloudQuestCleared}
                onCloudVoiceSettings={onCloudVoiceSettings}
                onCloudVoiceScore={onCloudVoiceScore}
                onCelebrateCircuit={onCelebrateCircuit}
                onNotify={onNotify}
              />
            ) : outputMode === "shadow" ? (
              <div
                className={styles.card}
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(0, 1fr)",
                  gap: "14px",
                  width: "100%",
                  maxWidth: "100%",
                  minWidth: 0,
                  boxSizing: "border-box",
                  overflow: "hidden",
                }}
              >
                {/* Top Studio Row: Deck Title + Sprint/Endless Toggle + Live Clock */}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", minWidth: 0 }}>
                  <div style={{ minWidth: 0, display: "grid", gap: "2px" }}>
                    <h2 className={styles.cardTitle} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      <Mic2 size={16} color="var(--k-accent)" />
                      {decks.find((d) => d.id === selectedDeckId)?.name || "Shadowing"}
                    </h2>
                    <div className={styles.cardSub} style={{ fontSize: "11.5px", fontVariantNumeric: "tabular-nums" }}>
                      {shadowEndless
                        ? `Endless · ${shadowCompletedLines} lines done`
                        : `Line ${shadowIndex + 1} of ${Math.max(1, shadowCards.length)} · Rep ${shadowRep}/2`}
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                    <button
                      type="button"
                      className={shadowEndless ? styles.primaryBtn : styles.secondaryBtn}
                      style={{ padding: "5px 10px", fontSize: "11.5px", gap: "4px" }}
                      onClick={() => {
                        hapticTap();
                        setShadowEndless((v) => !v);
                      }}
                      title={shadowEndless ? "Endless Study ON" : "Switch to Endless Study"}
                    >
                      <InfinityIcon size={13} />
                      <span>{shadowEndless ? "Endless" : `${Math.max(1, shadowCards.length)}`}</span>
                    </button>
                    <span
                      style={{
                        padding: "5px 9px",
                        borderRadius: "999px",
                        background: shadowRunning ? "var(--k-accent-soft)" : "var(--k-surface-soft)",
                        color: shadowRunning ? "var(--k-accent)" : "var(--k-text)",
                        fontSize: "12.5px",
                        fontWeight: 800,
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {formatClock(shadowSec)}
                    </span>
                  </div>
                </div>

                {/* Deck selector chips */}
                {decks.length > 1 && (
                  <div style={{ display: "flex", gap: "6px", overflowX: "auto", scrollbarWidth: "none", maxWidth: "100%", minWidth: 0 }}>
                    {decks.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        className={selectedDeckId === d.id ? styles.primaryBtn : styles.secondaryBtn}
                        style={{ padding: "6px 10px", fontSize: "11.5px", whiteSpace: "nowrap", flexShrink: 0 }}
                        onClick={() => {
                          hapticTap();
                          setShadowRunning(false);
                          shadowRunningRef.current = false;
                          stopShadowAudio();
                          setSelectedDeckId(d.id);
                        }}
                      >
                        {d.name}
                      </button>
                    ))}
                  </div>
                )}

                {shadowLoading ? (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", padding: "32px 0", color: "var(--k-text-muted)", fontSize: "13.5px" }}>
                    <Loader2 size={16} className="animate-spin" /> Loading shadowing deck…
                  </div>
                ) : shadowPhase === "done" && !shadowEndless ? (
                  <div style={{ textAlign: "center", padding: "22px 10px", display: "grid", gap: "12px" }}>
                    <div style={{ fontSize: "18px", fontWeight: 800 }}>
                      {shadowCards.length} Sentences Complete!
                    </div>
                    <div className={styles.cardSub}>Time automatically banked to Shadowing.</div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        onClick={() => {
                          setShadowEndless(true);
                          handleShuffleShadowCards();
                        }}
                      >
                        <InfinityIcon size={15} /> Go Endless
                      </button>
                      <button type="button" className={styles.primaryBtn} onClick={handleFinishOutput}>
                        <Check size={16} /> Complete
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Clean Studio Sentence Stage */}
                    <div
                      style={{
                        padding: "18px 16px",
                        borderRadius: "20px",
                        background: "var(--k-surface-soft)",
                        border:
                          shadowPhase === "speaking"
                            ? "1.5px solid rgba(16,185,129,0.45)"
                            : shadowPhase === "listening"
                              ? "1.5px solid rgba(79,70,229,0.35)"
                              : "1px solid var(--k-border)",
                        display: "grid",
                        gap: "12px",
                        transition: "border-color 200ms ease",
                      }}
                    >
                      {/* Live Phase Banner + Quick Controls */}
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                        <span
                          className={`${styles.badge} ${
                            shadowPhase === "speaking"
                              ? styles.badgeEmerald
                              : shadowPhase === "listening"
                                ? styles.badgeIndigo
                                : ""
                          }`}
                        >
                          {shadowPhase === "listening"
                            ? `Listening · Rep ${shadowRep}/2`
                            : shadowPhase === "speaking"
                              ? `Repeat out loud · ${(speakingPauseMs / 1000).toFixed(1)}s`
                              : "Ready — tap Play"}
                        </span>

                        <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            style={{ padding: "4px 8px", fontSize: "11px", fontVariantNumeric: "tabular-nums" }}
                            onClick={() => {
                              hapticTap();
                              const rates = [0.85, 1.0, 1.15];
                              const nextRate = rates[(rates.indexOf(shadowRate) + 1) % rates.length];
                              setShadowRate(nextRate);
                              shadowRateRef.current = nextRate;
                            }}
                            title="Playback speed"
                          >
                            {shadowRate}×
                          </button>
                          <button
                            type="button"
                            className={styles.iconBtn}
                            style={{ width: "30px", height: "30px" }}
                            onClick={() => {
                              hapticTap();
                              setShowShadowHints((v) => !v);
                            }}
                            aria-label="Toggle reading and translation"
                            title="Show / hide reading & English"
                          >
                            {showShadowHints ? <EyeOff size={14} /> : <Eye size={14} />}
                          </button>
                          <button
                            type="button"
                            className={styles.iconBtn}
                            style={{ width: "30px", height: "30px" }}
                            onClick={handleShuffleShadowCards}
                            aria-label="Shuffle sentences"
                            title="Shuffle deck"
                          >
                            <Shuffle size={13} />
                          </button>
                        </div>
                      </div>

                      {/* Smooth Speaking Countdown / Listening Progress Bar */}
                      <div style={{ height: "4px", borderRadius: "999px", background: "var(--k-border)", overflow: "hidden" }}>
                        {shadowPhase === "speaking" ? (
                          <motion.div
                            key={`${currentShadowCard?.id}-${speakingCycle}`}
                            initial={{ width: "0%" }}
                            animate={{ width: "100%" }}
                            transition={{ duration: speakingPauseMs / 1000, ease: "linear" }}
                            style={{ height: "100%", background: "var(--k-emerald)" }}
                          />
                        ) : shadowPhase === "listening" ? (
                          <motion.div
                            key={`listen-${currentShadowCard?.id}-${shadowRep}`}
                            initial={{ width: "0%" }}
                            animate={{ width: "100%" }}
                            transition={{ duration: 2.2, ease: "easeOut" }}
                            style={{ height: "100%", background: "var(--k-indigo)" }}
                          />
                        ) : !shadowEndless ? (
                          <div
                            style={{
                              height: "100%",
                              width: `${((shadowIndex + 1) / Math.max(1, shadowCards.length)) * 100}%`,
                              background: "var(--k-accent)",
                              transition: "width 240ms ease",
                            }}
                          />
                        ) : null}
                      </div>

                      {/* Large Centered Tappable Japanese Sentence */}
                      <div style={{ padding: "4px 2px", fontSize: "18px", lineHeight: 1.65 }}>
                        <TappableText
                          text={currentShadowCard?.expression || ""}
                          savedWordsSet={savedWordsSet}
                          activeWord={activeWord}
                          onTapWord={onTapWord}
                        />
                      </div>

                      {showShadowHints && (
                        <div style={{ display: "grid", gap: "4px", paddingTop: "10px", borderTop: "1px solid var(--k-border)" }}>
                          {currentShadowCard?.sentenceKana ? (
                            <div style={{ fontSize: "13px", color: "var(--k-accent)", fontWeight: 700 }}>
                              {currentShadowCard.sentenceKana}
                            </div>
                          ) : null}
                          {currentShadowCard?.sentenceEnglish ? (
                            <div style={{ fontSize: "13px", color: "var(--k-text-soft)", lineHeight: 1.45 }}>
                              {currentShadowCard.sentenceEnglish}
                            </div>
                          ) : null}
                        </div>
                      )}
                    </div>

                    {/* Clean Studio Transport Controls (includes 1-tap Echo Compare for pitch & rhythm noticing!) */}
                    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto auto auto auto", gap: "6px", alignItems: "center", width: "100%", minWidth: 0 }}>
                      <button
                        type="button"
                        className={shadowRunning ? styles.secondaryBtn : styles.primaryBtn}
                        style={{ padding: "12px 10px", fontSize: "13.5px", minWidth: 0 }}
                        onClick={handleToggleShadowSprint}
                      >
                        {shadowRunning ? <Pause size={16} /> : <Play size={16} />}
                        {shadowRunning ? "Pause" : shadowSec > 0 ? "Resume" : "Play"}
                      </button>
                      <button
                        type="button"
                        className={echoState !== "idle" ? styles.primaryBtn : styles.iconBtn}
                        style={{
                          width: "40px",
                          height: "44px",
                          padding: 0,
                          background:
                            echoState === "recording"
                              ? "#e11d48"
                              : echoState === "playing"
                                ? "#4f46e5"
                                : undefined,
                        }}
                        onClick={() => void handleToggleEchoCompare()}
                        aria-label="Echo compare"
                        title={
                          echoState === "recording"
                            ? "Recording… tap to play back your echo"
                            : echoState === "playing"
                              ? "Playing your echo…"
                              : "Record & hear your own echo"
                        }
                      >
                        <Mic2 size={15} />
                      </button>
                      <button
                        type="button"
                        className={styles.iconBtn}
                        style={{ width: "40px", height: "44px" }}
                        onClick={() => {
                          hapticTap();
                          runShadowStep(shadowIndex, 1, { autoContinue: shadowRunningRef.current });
                        }}
                        aria-label="Replay line"
                        title="Replay sentence"
                      >
                        <RotateCcw size={15} />
                      </button>
                      <button
                        type="button"
                        className={styles.iconBtn}
                        style={{ width: "40px", height: "44px" }}
                        onClick={handleNextShadowCard}
                        aria-label="Next line"
                        title="Next sentence"
                      >
                        <SkipForward size={16} />
                      </button>
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        style={{
                          height: "44px",
                          padding: shadowSec >= 10 ? "0 10px" : "0",
                          width: shadowSec >= 10 ? "auto" : "40px",
                          background: "var(--k-emerald)",
                          fontSize: "11.5px",
                        }}
                        onClick={handleFinishOutput}
                        aria-label="Bank and finish"
                        title="Bank shadowing time & complete"
                      >
                        <Check size={16} />
                        {shadowSec >= 10 && <span>Bank</span>}
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : outputMode === "retell" ? (
              <RetellExercise onFinish={finishOutput} />
            ) : (
              (() => {
                const promptObj = JOURNAL_PROMPTS[journalPromptIdx % JOURNAL_PROMPTS.length];
                const charCount = journalDraft.replace(/\s+/g, "").length;
                const targetChars = Number(circuitSettings?.journalTargetChars || 80);
                return (
                  <div className={styles.card} style={{ display: "grid", gap: "12px" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                      <h2 className={styles.cardTitle}>
                        <PenLine size={16} color="var(--k-emerald)" /> Daily Journal
                      </h2>
                      <span className={`${styles.badge} ${charCount >= targetChars ? styles.badgeEmerald : ""}`} style={{ fontVariantNumeric: "tabular-nums" }}>
                        {charCount}/{targetChars}文字
                      </span>
                    </div>

                    {/* Inspiring Daily Japanese Prompt Card */}
                    <div
                      style={{
                        padding: "12px 14px",
                        borderRadius: "16px",
                        background: "var(--k-surface-soft)",
                        border: "1px solid var(--k-border)",
                        display: "grid",
                        gap: "8px",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                        <span className={`${styles.badge} ${styles.badgeAccent}`}>{promptObj.tag}</span>
                        <div style={{ display: "flex", gap: "5px" }}>
                          <button
                            type="button"
                            className={styles.iconBtn}
                            style={{ width: "30px", height: "30px" }}
                            onClick={() => setShowJournalPromptEn((v) => !v)}
                            title={showJournalPromptEn ? "Hide English hint" : "Show English hint"}
                            aria-label="Toggle prompt English hint"
                          >
                            {showJournalPromptEn ? <EyeOff size={13} /> : <Eye size={13} />}
                          </button>
                          <button
                            type="button"
                            className={styles.iconBtn}
                            style={{ width: "30px", height: "30px" }}
                            onClick={() => {
                              setJournalPromptIdx((idx) => (idx + 1) % JOURNAL_PROMPTS.length);
                              setShowJournalPromptEn(false);
                            }}
                            title="New prompt"
                            aria-label="Next journal prompt"
                          >
                            <Shuffle size={13} />
                          </button>
                        </div>
                      </div>

                      <TappableText
                        text={promptObj.prompt}
                        savedWordsSet={savedWordsSet}
                        activeWord={activeWord}
                        onTapWord={onTapWord}
                      />

                      {showJournalPromptEn && (
                        <div style={{ fontSize: "12.5px", color: "var(--k-text-muted)", lineHeight: 1.4 }}>
                          {promptObj.english}
                        </div>
                      )}

                      {/* Tappable Japanese Starter Chips */}
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", paddingTop: "2px" }}>
                        {promptObj.starters.map((starter) => (
                          <button
                            key={starter}
                            type="button"
                            onClick={() =>
                              setJournalDraft((prev) => {
                                const trimmed = prev.trimEnd();
                                return trimmed ? `${trimmed}\n${starter}` : starter;
                              })
                            }
                            style={{
                              border: "1px solid var(--k-border-strong)",
                              background: "var(--k-surface)",
                              color: "var(--k-text-soft)",
                              borderRadius: "999px",
                              padding: "5px 10px",
                              fontSize: "11.5px",
                              fontWeight: 700,
                              cursor: "pointer",
                              touchAction: "manipulation",
                            }}
                          >
                            + {starter}
                          </button>
                        ))}
                      </div>
                    </div>

                    <textarea
                      className={styles.textarea}
                      style={{ minHeight: "112px" }}
                      placeholder="日本語で書いてみよう… (Tap any starter chip above to kick off!)"
                      value={journalDraft}
                      onChange={(e) => {
                        setJournalDraft(e.target.value);
                        if (journalPolish) setJournalPolish(null);
                      }}
                    />

                    {/* Optional Noticing-the-Gap Native Polish Feedback */}
                    {journalPolish && (
                      <div
                        style={{
                          padding: "12px 13px",
                          borderRadius: "15px",
                          background: "var(--k-emerald-soft)",
                          border: "1px solid rgba(5,150,105,0.3)",
                          display: "grid",
                          gap: "8px",
                        }}
                      >
                        <div style={{ fontSize: "11px", fontWeight: 900, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--k-emerald)" }}>
                          Natural Native Japanese
                        </div>
                        <div style={{ fontSize: "14.5px", lineHeight: 1.65 }}>
                          <TappableText
                            text={journalPolish.natural}
                            savedWordsSet={savedWordsSet}
                            activeWord={activeWord}
                            onTapWord={onTapWord}
                          />
                        </div>
                        {journalPolish.praise && (
                          <div style={{ fontSize: "12px", fontWeight: 700, color: "var(--k-text-soft)" }}>
                            {journalPolish.praise}
                          </div>
                        )}
                        {journalPolish.takeaways?.length > 0 && (
                          <div style={{ display: "grid", gap: "5px", paddingTop: "4px", borderTop: "1px solid rgba(5,150,105,0.2)" }}>
                            {journalPolish.takeaways.map((t, idx) => (
                              <div key={idx} style={{ fontSize: "12px", lineHeight: 1.45, color: "var(--k-text)" }}>
                                <strong style={{ color: "var(--k-accent)" }}>{t.original}</strong>
                                {" → "}
                                <strong style={{ color: "var(--k-emerald)" }}>{t.better}</strong>
                                {t.why ? <span style={{ color: "var(--k-text-muted)" }}> · {t.why}</span> : null}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "8px" }}>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        style={{ padding: "12px 13px", fontSize: "12.5px" }}
                        onClick={() => void handleCheckJournalPolish()}
                        disabled={!journalDraft.trim() || journalPolishing}
                        title="Check naturalness & notice the gap"
                      >
                        {journalPolishing ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                        <span>Polish</span>
                      </button>
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        style={{ width: "100%", padding: "12px" }}
                        onClick={() => {
                          setJournalPolish(null);
                          handleFinishOutput();
                        }}
                        disabled={!journalDraft.trim()}
                      >
                        <Check size={16} /> Save &amp; Finish
                      </button>
                    </div>
                  </div>
                );
              })()
            )}
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
