"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  BookOpen,
  BookOpenText,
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
import { drawShadowingBatch } from "@/lib/shadowing/session";
import { DICTATED_RETELL_TRACKING_SOURCE, RETELL_TRACKING_SOURCE } from "@/lib/studyAchievements.mjs";
import { TappableText, speakJapanese } from "./TappableText";
import SushiGame from "./SushiGame";
import WatchTab from "./WatchTab";
import VoiceQuestPanel from "./VoiceQuestPanel";
import RetellExercise from "./RetellExercise";
import LingQReader from "./LingQReader";
import BookLibraryReader from "./BookLibraryReader";
import NaturalJapaneseFeedback from "./NaturalJapaneseFeedback";
import styles from "./Kotonoha.module.css";

const STAGES = [
  { key: "recall", label: "Recall", icon: Sparkles },
  { key: "read", label: "Read", icon: BookOpen },
  { key: "listen", label: "Listen", icon: Ear },
  { key: "output", label: "Output", icon: Mic2 },
];

const SHADOW_SPRINT_SIZE = 10;
const SHADOW_REPEATS_PER_CARD = 2;

function estimateSpeakingPauseMs(durationSeconds, rate = 1.0, expression = "") {
  const safeRate = Math.max(0.5, Number(rate) || 1.0);
  const baseSeconds =
    Number.isFinite(durationSeconds) && durationSeconds > 0.3
      ? durationSeconds / safeRate
      : Math.max(1.2, (String(expression || "").replace(/\s+/g, "").length / 5.5) / safeRate);
  return Math.max(1200, Math.min(12000, Math.round(baseSeconds * 1150 + 650)));
}

function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function CircuitFlow({
  userId,
  todayDayKey,
  completedStages,
  circuitCelebratedToday = false,
  circuitListenProgress = null,
  onPersistCircuitListen,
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

  // ---------------- STAGE 2: Read (My Books, LingQ Book, or AI Story) ----------------
  const readSourceKey = `kotonoha_read_source_v2:${userId || "local"}`;
  const [readSource, setReadSource] = useState(() => {
    const saved = readLocalJson(readSourceKey, "books");
    return saved === "lingq" || saved === "ai" ? saved : "books";
  });
  const readLength = circuitSettings?.readLength || "medium";
  const [readTapCount, setReadTapCount] = useState(0);
  const storyCacheKey = `kotonoha_daily_read_v4:${userId || "local"}:${todayDayKey}:${readLength}`;
  const readHistoryKey = `kotonoha_read_history_v1:${userId || "local"}`;
  const readFocusHistoryKey = `kotonoha_read_focus_history_v1:${userId || "local"}`;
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

      const kaitenSave = readLocalJson(`kotonoha_sushi_rpg_v2:${userId || "local"}`, {});
      const focusHistory = readLocalJson(readFocusHistoryKey, []);
      const recentFocus = Array.isArray(focusHistory) ? focusHistory.slice(0, 2) : [];
      const focusWords = getFocusWordsForReading(kaitenSave, vocabDeck, 5, recentFocus.flat());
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
        if (data.source === "openrouter") {
          writeLocalJson(readFocusHistoryKey, [focusWords, ...recentFocus].slice(0, 2));
        }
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
  }, [aiStory, readFocusHistoryKey, readHistoryKey, readLength, readerLevel, recordStoryInHistory, storyCacheKey, userId, vocabDeck]);

  useEffect(() => {
    if (stage === "read" && readSource === "ai" && !aiStory && !storyLoading) {
      void generateStory();
    }
  }, [aiStory, generateStory, readSource, stage, storyLoading]);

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
  const selectedDeckIdRef = useRef(selectedDeckId);
  const outputAlreadyDone = completedStages.has("output") || circuitCelebratedToday;
  const outputAlreadyDoneRef = useRef(outputAlreadyDone);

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
  useEffect(() => {
    selectedDeckIdRef.current = selectedDeckId;
  }, [selectedDeckId]);
  useEffect(() => {
    outputAlreadyDoneRef.current = outputAlreadyDone;
  }, [outputAlreadyDone]);

  const drawFreshShadowBatch = useCallback(
    (pool, count, { deckKey = "", excludeIds = [] } = {}) => {
      const safeDeckKey = deckKey || selectedDeckIdRef.current || "fallback";
      const storageKey = `kotonoha_shadow_seen_v1:${userId || "local"}:${safeDeckKey}`;
      const seenIds = readLocalJson(storageKey, []);
      const { batch, nextSeenIds } = drawShadowingBatch(pool, count, seenIds, excludeIds);
      writeLocalJson(storageKey, nextSeenIds);
      return batch;
    },
    [userId],
  );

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
          const batchSize = configuredShadowCount > 0 ? configuredShadowCount : SHADOW_SPRINT_SIZE;
          setShadowCards(drawFreshShadowBatch(fallbackShadowCards, batchSize, { deckKey: "fallback" }));
          setShadowLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setAllDeckCards(fallbackShadowCards);
          const batchSize = configuredShadowCount > 0 ? configuredShadowCount : SHADOW_SPRINT_SIZE;
          setShadowCards(drawFreshShadowBatch(fallbackShadowCards, batchSize, { deckKey: "fallback" }));
          setShadowLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [configuredShadowCount, decks.length, drawFreshShadowBatch, fallbackShadowCards, stage]);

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
        const batchSize = configuredShadowCount > 0 ? configuredShadowCount : SHADOW_SPRINT_SIZE;
        if (!pool.length) {
          setAllDeckCards(fallbackShadowCards);
          setShadowCards(drawFreshShadowBatch(fallbackShadowCards, batchSize, { deckKey: "fallback" }));
        } else {
          setAllDeckCards(pool);
          setShadowCards(drawFreshShadowBatch(pool, batchSize, { deckKey: selectedDeckId }));
          setShadowIndex(0);
          setShadowRep(1);
        }
      })
      .catch(() => {
        if (active) {
          const batchSize = configuredShadowCount > 0 ? configuredShadowCount : SHADOW_SPRINT_SIZE;
          setAllDeckCards(fallbackShadowCards);
          setShadowCards(drawFreshShadowBatch(fallbackShadowCards, batchSize, { deckKey: "fallback" }));
        }
      })
      .finally(() => {
        if (active) setShadowLoading(false);
      });

    return () => {
      active = false;
    };
  }, [configuredShadowCount, drawFreshShadowBatch, fallbackShadowCards, selectedDeckId]);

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
              // Endless Study Mode: seamlessly draw fresh unseen sentences and keep going!
              const pool = allDeckCardsRef.current.length ? allDeckCardsRef.current : fallbackShadowCards;
              const nextBatch = drawFreshShadowBatch(pool, Math.max(10, configuredShadowCount || 10), {
                deckKey: allDeckCardsRef.current.length ? selectedDeckIdRef.current : "fallback",
                excludeIds: card?.id ? [card.id] : [],
              });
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
              if (!outputAlreadyDoneRef.current) {
                onMarkStageDone("output");
                if (onCelebrateCircuit) {
                  onCelebrateCircuit();
                } else {
                  onNotify?.("Shadowing sprint complete!");
                }
              } else {
                onNotify?.("Shadowing sprint complete!");
              }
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
    [configuredShadowCount, drawFreshShadowBatch, ensureShadowAudioEl, fallbackShadowCards, flushShadowingSeconds, onCelebrateCircuit, onMarkStageDone, onNotify, prefetchShadowCardAudio, stopShadowAudio],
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
    const currentId = shadowCards[shadowIndex]?.id;
    const nextBatch = drawFreshShadowBatch(sourcePool, count, {
      deckKey: allDeckCards.length ? selectedDeckId : "fallback",
      excludeIds: currentId ? [currentId] : [],
    });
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

  function handleSwitchReadSource(nextSource) {
    if (nextSource === readSource) return;
    hapticTap();
    setReadSource(nextSource);
    writeLocalJson(readSourceKey, nextSource);
  }

  function handleCompleteLingQReading(words, title) {
    hapticBank();
    if (words > 0) {
      onLogReadingWords(words, title || "LingQ Reading");
      onNotify(`Logged +${words} words read`);
    }
    goNext("read");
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

  function handleFinishOutput() {
    finishOutput(journalDraft);
    setJournalDraft("");
  }

  function finishOutput(response, source = "kotonoha_journal") {
    setShadowRunning(false);
    shadowRunningRef.current = false;
    stopShadowAudio();
    const bankedSec = flushShadowingSeconds();
    const trimmed = response.trim();
    if (trimmed) {
      const nextEntries = addJournalEntry(userId, trimmed);
      onCloudJournalEntries?.(nextEntries);
      const words = Math.max(5, Math.round(trimmed.replace(/\s+/g, "").length / 2));
      onBankWritingWords(words, source);
    }
    setShadowPhase("idle");
    setShadowIndex(0);
    setShadowRep(1);
    const wasOutputAlreadyDone = completedStages.has("output") || circuitCelebratedToday;
    onMarkStageDone("output");
    if (!wasOutputAlreadyDone && onCelebrateCircuit) {
      onCelebrateCircuit();
    } else if (trimmed) {
      onNotify?.("Saved entry");
    } else if (bankedSec >= 10) {
      onNotify?.(`Banked ${Math.max(1, Math.round(bankedSec / 60))}m shadowing`);
    } else {
      onNotify?.("Session banked");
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

        {/* STAGE 2: READING (LingQ Book or AI Story) */}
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
            {/* Source Toggle: My Books vs LingQ vs AI Story */}
            <div style={{ padding: "14px 18px 0", display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "6px" }}>
              <button
                type="button"
                className={readSource === "books" ? styles.primaryBtn : styles.secondaryBtn}
                style={{ padding: "8px 6px", fontSize: "12px" }}
                onClick={() => handleSwitchReadSource("books")}
              >
                <BookOpen size={13} /> My Books
              </button>
              <button
                type="button"
                className={readSource === "lingq" ? styles.primaryBtn : styles.secondaryBtn}
                style={{ padding: "8px 6px", fontSize: "12px" }}
                onClick={() => handleSwitchReadSource("lingq")}
              >
                LingQ
              </button>
              <button
                type="button"
                className={readSource === "ai" ? styles.primaryBtn : styles.secondaryBtn}
                style={{ padding: "8px 6px", fontSize: "12px" }}
                onClick={() => handleSwitchReadSource("ai")}
              >
                <Sparkles size={13} /> AI Story
              </button>
            </div>

            {readSource === "books" ? (
              <div style={{ padding: "0 18px 18px" }}>
                <BookLibraryReader
                  userId={userId}
                  circuitMode
                  savedWordsSet={savedWordsSet}
                  activeWord={activeWord}
                  onTapWord={(w, ctx) => {
                    setReadTapCount((c) => c + 1);
                    onTapWord?.(w, ctx);
                  }}
                  onLogReadingWords={(words, title) => onLogReadingWords(words, title)}
                  onCompleteStage={() => goNext("read")}
                  onNotify={onNotify}
                />
              </div>
            ) : readSource === "lingq" ? (
              <div style={{ padding: "0 18px 18px" }}>
                <LingQReader
                  userId={userId}
                  savedWordsSet={savedWordsSet}
                  activeWord={activeWord}
                  onTapWord={(w, ctx) => {
                    setReadTapCount((c) => c + 1);
                    onTapWord?.(w, ctx);
                  }}
                  onComplete={handleCompleteLingQReading}
                  onNotify={onNotify}
                  onSwitchToAi={() => handleSwitchReadSource("ai")}
                />
              </div>
            ) : (
              <>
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

                <div style={{ padding: "18px", paddingTop: "4px", display: "grid", gap: "14px" }}>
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
              </>
            )}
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
              todayDayKey={todayDayKey}
              persistedListenProgress={circuitListenProgress}
              onPersistListenProgress={onPersistCircuitListen}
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
            <div className={styles.pillTrack} role="group" aria-label="Output practice">
              <button
                type="button"
                className={`${styles.pillBtn} ${outputMode === "shadow" ? styles.pillBtnActive : ""}`}
                aria-label="Shadowing"
                aria-pressed={outputMode === "shadow"}
                title="Shadowing"
                onClick={() => setOutputMode("shadow")}
              >
                <Mic2 size={19} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`${styles.pillBtn} ${outputMode === "quest" ? styles.pillBtnActive : ""}`}
                aria-label="Voice quest"
                aria-pressed={outputMode === "quest"}
                title="Voice quest"
                onClick={() => {
                  setShadowRunning(false);
                  shadowRunningRef.current = false;
                  stopShadowAudio();
                  setOutputMode("quest");
                }}
              >
                <MessageCircle size={19} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`${styles.pillBtn} ${outputMode === "retell" ? styles.pillBtnActive : ""}`}
                aria-label="Read and retell"
                aria-pressed={outputMode === "retell"}
                title="Read and retell"
                onClick={() => {
                  setShadowRunning(false);
                  shadowRunningRef.current = false;
                  stopShadowAudio();
                  setOutputMode("retell");
                }}
              >
                <BookOpenText size={19} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`${styles.pillBtn} ${outputMode === "write" ? styles.pillBtnActive : ""}`}
                aria-label="Journal"
                aria-pressed={outputMode === "write"}
                title="Journal"
                onClick={() => {
                  setShadowRunning(false);
                  shadowRunningRef.current = false;
                  stopShadowAudio();
                  setOutputMode("write");
                }}
              >
                <PenLine size={19} aria-hidden="true" />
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
                onCelebrateCircuit={circuitCelebratedToday ? undefined : onCelebrateCircuit}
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
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        onClick={() => {
                          if (outputAlreadyDone) {
                            const bankedSec = flushShadowingSeconds();
                            if (bankedSec >= 10) {
                              onNotify?.(`Banked ${Math.max(1, Math.round(bankedSec / 60))}m shadowing`);
                            }
                            handleShuffleShadowCards();
                          } else {
                            handleFinishOutput();
                          }
                        }}
                      >
                        {outputAlreadyDone ? (
                          <>
                            <Shuffle size={15} /> New Sprint
                          </>
                        ) : (
                          <>
                            <Check size={16} /> Complete
                          </>
                        )}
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

                        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            style={{ padding: "5px 10px", fontSize: "12px", fontVariantNumeric: "tabular-nums" }}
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
                            style={{ width: "34px", height: "34px" }}
                            onClick={handleShuffleShadowCards}
                            aria-label="Shuffle sentences"
                            title="Shuffle deck"
                          >
                            <Shuffle size={14} />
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

                    {/* Spacious YouTube-style Transport Controls (Play · Reveal · Replay · Next) */}
                    <div className={styles.watchControls} style={{ marginTop: 0 }}>
                      <button
                        type="button"
                        className={`${styles.watchBtn} ${!shadowRunning ? styles.watchBtnPrimary : ""}`}
                        style={{ minHeight: "50px" }}
                        onClick={handleToggleShadowSprint}
                        aria-label={shadowRunning ? "Pause shadowing" : "Play shadowing"}
                      >
                        {shadowRunning ? <Pause size={18} /> : <Play size={18} />}
                        <span>{shadowRunning ? "Pause" : shadowSec > 0 ? "Resume" : "Play"}</span>
                      </button>
                      <button
                        type="button"
                        className={styles.watchBtn}
                        style={{
                          minHeight: "50px",
                          borderColor: showShadowHints ? "var(--k-accent)" : undefined,
                          background: showShadowHints ? "var(--k-accent-soft)" : undefined,
                          color: showShadowHints ? "var(--k-accent)" : undefined,
                        }}
                        onClick={() => {
                          hapticTap();
                          setShowShadowHints((v) => !v);
                        }}
                        aria-label={showShadowHints ? "Hide reading and translation" : "Reveal reading and translation"}
                        title="Show / hide reading & English"
                      >
                        {showShadowHints ? <EyeOff size={17} /> : <Eye size={17} />}
                        <span>{showShadowHints ? "Hide" : "Reveal"}</span>
                      </button>
                      <button
                        type="button"
                        className={styles.watchBtn}
                        style={{ minHeight: "50px" }}
                        onClick={() => {
                          hapticTap();
                          runShadowStep(shadowIndex, 1, { autoContinue: shadowRunningRef.current });
                        }}
                        aria-label="Replay line"
                        title="Replay sentence"
                      >
                        <RotateCcw size={17} />
                        <span>Replay</span>
                      </button>
                      <button
                        type="button"
                        className={styles.watchBtn}
                        style={{ minHeight: "50px" }}
                        onClick={handleNextShadowCard}
                        aria-label="Next line"
                        title="Next sentence"
                      >
                        <SkipForward size={18} />
                        <span>Next</span>
                      </button>
                    </div>

                    {/* Bank / Complete Action Button:
                        - In Sprint mode, completing the sprint auto-completes the circuit; before then only allow banking time (no early circuit completion).
                        - In Endless mode, require at least 1 completed sentence before unlocking Complete Circuit. */}
                    {shadowEndless && shadowCompletedLines >= 1 && !outputAlreadyDone ? (
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        style={{
                          width: "100%",
                          minHeight: "46px",
                          fontSize: "13.5px",
                          background: "var(--k-emerald)",
                        }}
                        onClick={handleFinishOutput}
                        aria-label="Bank and complete circuit"
                      >
                        <Check size={16} />
                        <span>
                          {shadowSec >= 10
                            ? `Bank ${shadowSec >= 60 ? `${Math.max(1, Math.round(shadowSec / 60))}m` : `${shadowSec}s`} & Complete Circuit`
                            : "Complete Circuit"}
                        </span>
                      </button>
                    ) : shadowSec >= 10 ? (
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        style={{
                          width: "100%",
                          minHeight: "44px",
                          fontSize: "13px",
                        }}
                        onClick={() => {
                          hapticTap();
                          const bankedSec = flushShadowingSeconds();
                          if (bankedSec >= 10) {
                            onNotify?.(`Banked ${bankedSec >= 60 ? `${Math.max(1, Math.round(bankedSec / 60))}m` : `${bankedSec}s`} shadowing`);
                          }
                        }}
                        aria-label="Bank shadowing time"
                      >
                        <Check size={15} />
                        <span>
                          {`Bank ${shadowSec >= 60 ? `${Math.max(1, Math.round(shadowSec / 60))}m` : `${shadowSec}s`} Shadowing`}
                        </span>
                      </button>
                    ) : null}
                  </>
                )}
              </div>
            ) : outputMode === "retell" ? (
              <RetellExercise
                onFinish={(response, usedDictation) => finishOutput(
                  response,
                  usedDictation ? DICTATED_RETELL_TRACKING_SOURCE : RETELL_TRACKING_SOURCE,
                )}
                savedWordsSet={savedWordsSet}
                activeWord={activeWord}
                onTapWord={onTapWord}
                outputAlreadyDone={outputAlreadyDone}
              />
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

                    {journalPolish && (
                      <NaturalJapaneseFeedback
                        feedback={journalPolish}
                        savedWordsSet={savedWordsSet}
                        activeWord={activeWord}
                        onTapWord={onTapWord}
                      />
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
                        <Check size={16} /> {outputAlreadyDone ? "Save Entry" : "Save & Complete"}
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
