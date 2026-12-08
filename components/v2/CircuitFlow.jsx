"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Ear,
  Eye,
  EyeOff,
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
import { addJournalEntry, readLocalJson, writeLocalJson } from "@/lib/kotonohaSrs";
import { TappableText, speakJapanese } from "./TappableText";
import SushiGame from "./SushiGame";
import WatchTab from "./WatchTab";
import VoiceQuestPanel from "./VoiceQuestPanel";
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

function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function CircuitFlow({
  userId,
  completedStages,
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

  // ---------------- STAGE 2: Automatic Daily 2–5 Min Japanese Read ----------------
  const todayDayKey = new Date().toISOString().slice(0, 10);
  const storyCacheKey = `kotonoha_daily_read_v2:${userId || "local"}:${todayDayKey}`;
  const [aiStory, setAiStory] = useState(() => readLocalJson(storyCacheKey, null));
  const [storyLoading, setStoryLoading] = useState(false);
  const [readSlow, setReadSlow] = useState(false);
  const [storyImgFailed, setStoryImgFailed] = useState(false);

  const generateStory = useCallback(async () => {
    setStoryLoading(true);
    setStoryImgFailed(false);
    try {
      const res = await fetch("/api/japanese/story", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (data?.story?.paragraphs?.length) {
        setAiStory(data.story);
        writeLocalJson(storyCacheKey, data.story);
      }
    } catch {
      const fallback = MICRO_READINGS[Math.floor(Math.random() * MICRO_READINGS.length)];
      setAiStory({
        id: `fb_${Date.now()}`,
        title: fallback.title,
        category: "読み物",
        level: fallback.level,
        readMinutes: 3,
        imageUrl: "",
        paragraphs: fallback.paragraphs,
      });
    } finally {
      setStoryLoading(false);
    }
  }, [storyCacheKey]);

  useEffect(() => {
    if (stage === "read" && !aiStory && !storyLoading) {
      void generateStory();
    }
  }, [aiStory, generateStory, stage, storyLoading]);

  // ---------------- STAGE 4: Output Toggle (Shadowing default | Voice Quest | Journal) ----------------
  const [outputMode, setOutputMode] = useState("shadow"); // "shadow" | "quest" | "write"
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
  const audioRef = useRef(null);
  const audioBlobUrlRef = useRef("");
  const ttsCacheRef = useRef(new Map());
  const shadowRunIdRef = useRef(0);
  const loadedShadowCardIdRef = useRef("");
  const pauseLoopTimerRef = useRef(null);
  const shadowCardsRef = useRef(shadowCards);
  const shadowRunningRef = useRef(shadowRunning);
  const shadowRateRef = useRef(shadowRate);

  useEffect(() => {
    shadowCardsRef.current = shadowCards;
  }, [shadowCards]);
  useEffect(() => {
    shadowRunningRef.current = shadowRunning;
  }, [shadowRunning]);
  useEffect(() => {
    shadowRateRef.current = shadowRate;
  }, [shadowRate]);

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
          setShadowCards(shuffleArray(fallbackShadowCards));
        } else {
          setAllDeckCards(pool);
          setShadowCards(shuffleArray(pool).slice(0, Math.min(SHADOW_SPRINT_SIZE, pool.length)));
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
    };
  }, [stopShadowAudio]);

  useEffect(() => {
    if (stage !== "output" || outputMode !== "shadow") {
      setShadowRunning(false);
      shadowRunningRef.current = false;
      stopShadowAudio();
    }
  }, [outputMode, stage, stopShadowAudio]);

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
          } else if (cardIdx + 1 < cards.length) {
            setShowShadowHints(false);
            runShadowStep(cardIdx + 1, 1, { autoContinue: true });
          } else {
            setShadowRunning(false);
            shadowRunningRef.current = false;
            setShadowPhase("done");
            onNotify?.("Shadowing sprint complete!");
          }
        }, pauseMs);
      };

      const audio = ensureShadowAudioEl();
      if (!audio) {
        speakJapanese(card.expression, rate);
        const estListenMs = Math.max(1500, Math.round((card.expression.length / 5 / rate) * 1000));
        pauseLoopTimerRef.current = window.setTimeout(() => {
          scheduleNextAfterSpeaking(estListenMs / 1000);
        }, estListenMs);
        return;
      }

      const playViaNeuralOrSpeechFallback = async () => {
        if (shadowRunIdRef.current !== runId) return;
        const ttsUrl = await fetchNeuralTtsUrl(card.expression);
        if (shadowRunIdRef.current !== runId) return;
        if (ttsUrl) {
          loadedShadowCardIdRef.current = `tts:${card.id}`;
          audio.onended = () => {
            if (shadowRunIdRef.current !== runId) return;
            scheduleNextAfterSpeaking(audio.duration);
          };
          audio.onerror = () => {
            if (shadowRunIdRef.current !== runId) return;
            speakJapanese(card.expression, rate);
            const estListenMs = Math.max(1500, Math.round((card.expression.length / 5 / rate) * 1000));
            pauseLoopTimerRef.current = window.setTimeout(() => {
              scheduleNextAfterSpeaking(estListenMs / 1000);
            }, estListenMs);
          };
          audio.src = ttsUrl;
          audio.playbackRate = rate;
          audio.currentTime = 0;
          audio.play().catch(() => {
            if (shadowRunIdRef.current !== runId) return;
            speakJapanese(card.expression, rate);
            const estListenMs = Math.max(1500, Math.round((card.expression.length / 5 / rate) * 1000));
            pauseLoopTimerRef.current = window.setTimeout(() => {
              scheduleNextAfterSpeaking(estListenMs / 1000);
            }, estListenMs);
          });
          return;
        }
        speakJapanese(card.expression, rate);
        const estListenMs = Math.max(1500, Math.round((card.expression.length / 5 / rate) * 1000));
        pauseLoopTimerRef.current = window.setTimeout(() => {
          scheduleNextAfterSpeaking(estListenMs / 1000);
        }, estListenMs);
      };

      const hasNativeAudio = Boolean(card.isAudioAvailable || card.hasSentenceAudio);
      if (hasNativeAudio) {
        const mediaUrl = `/api/shadowing/media/${encodeURIComponent(card.id)}?kind=sentence`;
        const alreadyLoaded = loadedShadowCardIdRef.current === mediaUrl && audio.readyState >= 2;
        audio.onended = () => {
          if (shadowRunIdRef.current !== runId) return;
          scheduleNextAfterSpeaking(audio.duration);
        };
        audio.onerror = () => {
          if (shadowRunIdRef.current !== runId) return;
          loadedShadowCardIdRef.current = "";
          void playViaNeuralOrSpeechFallback();
        };
        if (!alreadyLoaded) {
          loadedShadowCardIdRef.current = mediaUrl;
          audio.src = mediaUrl;
          audio.load();
        } else {
          try {
            audio.currentTime = 0;
          } catch {}
        }
        audio.playbackRate = rate;
        audio.play().catch(() => {
          if (shadowRunIdRef.current !== runId) return;
          void playViaNeuralOrSpeechFallback();
        });
      } else {
        void playViaNeuralOrSpeechFallback();
      }
    },
    [ensureShadowAudioEl, fetchNeuralTtsUrl, onNotify, stopShadowAudio],
  );

  function handleToggleShadowSprint() {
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
    const sourcePool = allDeckCards.length ? allDeckCards : fallbackShadowCards;
    const nextBatch = shuffleArray(sourcePool).slice(0, Math.min(SHADOW_SPRINT_SIZE, sourcePool.length));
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
    onNotify?.("Shuffled 10 random sentences");
  }

  const currentShadowCard = shadowCards[shadowIndex] || fallbackShadowCards[0];
  const allComplete = STAGES.every((s) => completedStages.has(s.key));

  function goNext(currentKey) {
    onMarkStageDone(currentKey);
    const idx = STAGES.findIndex((s) => s.key === currentKey);
    if (idx >= 0 && idx < STAGES.length - 1) {
      navigateStage(STAGES[idx + 1].key);
    }
  }

  function handleCompleteReading() {
    if (aiStory?.paragraphs?.length) {
      const charCount = aiStory.paragraphs.join("").replace(/\s+/g, "").length;
      const words = Math.max(40, Math.round(charCount / 2.2));
      onLogReadingWords(words, aiStory.title);
      onNotify(`Logged +${words} words read`);
    }
    goNext("read");
  }

  function handleFinishOutput() {
    setShadowRunning(false);
    shadowRunningRef.current = false;
    stopShadowAudio();
    if (shadowSec >= 10) {
      onBankShadowingSeconds(shadowSec);
      setShadowSec(0);
    }
    const trimmed = journalDraft.trim();
    if (trimmed) {
      addJournalEntry(userId, trimmed);
      const words = Math.max(5, Math.round(trimmed.replace(/\s+/g, "").length / 2));
      onBankWritingWords(words);
      setJournalDraft("");
    }
    onMarkStageDone("output");
    onNotify("Today's circuit complete!");
  }

  return (
    <div
      style={{ display: "grid", gap: "12px" }}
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

      {allComplete && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className={styles.card}
          style={{
            padding: "13px 16px",
            background: "var(--k-emerald-soft)",
            borderColor: "rgba(5, 150, 105, 0.25)",
            display: "flex",
            alignItems: "center",
            gap: "10px",
          }}
        >
          <CheckCircle2 size={20} color="var(--k-emerald)" />
          <div style={{ fontSize: "14px", fontWeight: 800 }}>Today&apos;s Circuit Complete!</div>
        </motion.div>
      )}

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
                      onTapWord={onTapWord}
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
              onOpenShorts={onOpenShorts}
              onBankListeningSeconds={onBankListeningSeconds}
              onCompleteStage={() => goNext("listen")}
              onNotify={onNotify}
            />
          </motion.section>
        )}

        {/* STAGE 4: CLEAN OUTPUT TOGGLE (SHADOWING DEFAULT · VOICE QUEST · JOURNAL) */}
        {stage === "output" && (
          <motion.section
            key="stage-output"
            initial={{ opacity: 0, x: slideDir * 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: slideDir * -24 }}
            transition={{ duration: 0.2 }}
            style={{ display: "grid", gap: "12px" }}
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
                onNotify={onNotify}
              />
            ) : outputMode === "shadow" ? (
              <div className={styles.card} style={{ display: "grid", gap: "12px" }}>
                <div className={styles.cardHeader} style={{ marginBottom: 0 }}>
                  <h2 className={styles.cardTitle}>
                    <Mic2 size={16} color="var(--k-accent)" />
                    {decks.find((d) => d.id === selectedDeckId)?.name || "Shadowing"}
                  </h2>
                  <span style={{ fontSize: "17px", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
                    {formatClock(shadowSec)}
                  </span>
                </div>

                {decks.length > 1 && (
                  <div style={{ display: "flex", gap: "6px", overflowX: "auto", scrollbarWidth: "none" }}>
                    {decks.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        className={selectedDeckId === d.id ? styles.primaryBtn : styles.secondaryBtn}
                        style={{ padding: "6px 10px", fontSize: "11px", whiteSpace: "nowrap" }}
                        onClick={() => {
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
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "22px 0", color: "var(--k-text-muted)", fontSize: "14px" }}>
                    <Loader2 size={16} className="animate-spin" /> Loading deck…
                  </div>
                ) : shadowPhase === "done" ? (
                  <div style={{ textAlign: "center", padding: "20px 8px", display: "grid", gap: "10px" }}>
                    <div style={{ fontSize: "18px", fontWeight: 800 }}>10 Sentences Complete!</div>
                    <div style={{ display: "flex", gap: "8px" }}>
                      <button type="button" className={styles.secondaryBtn} style={{ flex: 1 }} onClick={handleShuffleShadowCards}>
                        <Shuffle size={15} /> 10 More
                      </button>
                      <button type="button" className={styles.primaryBtn} style={{ flex: 1 }} onClick={handleFinishOutput}>
                        <Check size={16} /> Finish
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div
                      style={{
                        padding: "16px",
                        borderRadius: "18px",
                        background: "var(--k-surface-soft)",
                        display: "grid",
                        gap: "10px",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                          <span className={styles.badge}>
                            {shadowIndex + 1}/{Math.max(1, shadowCards.length)} · Rep {shadowRep}/2
                          </span>
                          {shadowPhase === "listening" && (
                            <span className={`${styles.badge} ${styles.badgeIndigo}`}>Listen</span>
                          )}
                          {shadowPhase === "speaking" && (
                            <span className={`${styles.badge} ${styles.badgeEmerald}`}>
                              Speak ({(speakingPauseMs / 1000).toFixed(1)}s)
                            </span>
                          )}
                        </div>
                        <div style={{ display: "flex", gap: "6px" }}>
                          <button
                            type="button"
                            className={styles.iconBtn}
                            style={{ width: "32px", height: "32px" }}
                            onClick={handleShuffleShadowCards}
                            aria-label="Shuffle"
                          >
                            <Shuffle size={14} />
                          </button>
                          <button
                            type="button"
                            className={styles.iconBtn}
                            style={{ width: "32px", height: "32px" }}
                            onClick={() => setShowShadowHints((v) => !v)}
                            aria-label="Toggle hint"
                          >
                            {showShadowHints ? <EyeOff size={15} /> : <Eye size={15} />}
                          </button>
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            style={{ padding: "4px 9px", fontSize: "11px" }}
                            onClick={() => {
                              const nextRate = shadowRate === 1.0 ? 0.85 : 1.0;
                              setShadowRate(nextRate);
                              shadowRateRef.current = nextRate;
                            }}
                          >
                            {shadowRate}x
                          </button>
                        </div>
                      </div>

                      {shadowPhase === "speaking" && (
                        <div style={{ height: "4px", borderRadius: "999px", background: "var(--k-border)", overflow: "hidden" }}>
                          <motion.div
                            key={`${currentShadowCard?.id}-${speakingCycle}`}
                            initial={{ width: "0%" }}
                            animate={{ width: "100%" }}
                            transition={{ duration: speakingPauseMs / 1000, ease: "linear" }}
                            style={{ height: "100%", background: "var(--k-emerald)" }}
                          />
                        </div>
                      )}

                      <TappableText
                        text={currentShadowCard?.expression || ""}
                        savedWordsSet={savedWordsSet}
                        activeWord={activeWord}
                        onTapWord={onTapWord}
                      />

                      {showShadowHints && (
                        <div style={{ display: "grid", gap: "4px", paddingTop: "8px", borderTop: "1px solid var(--k-border)" }}>
                          {currentShadowCard?.sentenceKana ? (
                            <div style={{ fontSize: "13px", color: "var(--k-accent)", fontWeight: 600 }}>
                              {currentShadowCard.sentenceKana}
                            </div>
                          ) : null}
                          {currentShadowCard?.sentenceEnglish ? (
                            <div style={{ fontSize: "13px", color: "var(--k-text-soft)" }}>
                              {currentShadowCard.sentenceEnglish}
                            </div>
                          ) : null}
                        </div>
                      )}
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "1fr auto auto auto", gap: "8px" }}>
                      <button
                        type="button"
                        className={shadowRunning ? styles.secondaryBtn : styles.primaryBtn}
                        style={{ padding: "13px 14px" }}
                        onClick={handleToggleShadowSprint}
                      >
                        {shadowRunning ? <Pause size={17} /> : <Play size={17} />}
                        {shadowRunning ? "Pause" : "Start"}
                      </button>
                      <button
                        type="button"
                        className={styles.iconBtn}
                        style={{ width: "46px", height: "46px" }}
                        onClick={() => runShadowStep(shadowIndex, 1, { autoContinue: shadowRunningRef.current })}
                        aria-label="Replay"
                      >
                        <RotateCcw size={17} />
                      </button>
                      <button
                        type="button"
                        className={styles.iconBtn}
                        style={{ width: "46px", height: "46px" }}
                        onClick={handleNextShadowCard}
                        aria-label="Next"
                      >
                        <SkipForward size={18} />
                      </button>
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        style={{ width: "46px", height: "46px", padding: 0, background: "var(--k-emerald)" }}
                        onClick={handleFinishOutput}
                        aria-label="Finish"
                      >
                        <Check size={19} />
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              (() => {
                const promptObj = JOURNAL_PROMPTS[journalPromptIdx % JOURNAL_PROMPTS.length];
                const charCount = journalDraft.replace(/\s+/g, "").length;
                return (
                  <div className={styles.card} style={{ display: "grid", gap: "12px" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                      <h2 className={styles.cardTitle}>
                        <PenLine size={16} color="var(--k-emerald)" /> Daily Journal
                      </h2>
                      <span className={`${styles.badge} ${charCount >= 30 ? styles.badgeEmerald : ""}`} style={{ fontVariantNumeric: "tabular-nums" }}>
                        {charCount}文字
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
                      onChange={(e) => setJournalDraft(e.target.value)}
                    />
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      style={{ width: "100%", padding: "13px" }}
                      onClick={handleFinishOutput}
                      disabled={!journalDraft.trim()}
                    >
                      <Check size={16} /> Save &amp; Finish
                    </button>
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
