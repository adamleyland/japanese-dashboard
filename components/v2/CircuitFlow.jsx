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
  KeyRound,
  Loader2,
  Mic,
  Mic2,
  MicOff,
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
import { addJournalEntry, getDueVocabCards, readLocalJson, writeLocalJson } from "@/lib/kotonohaSrs";
import { TappableText, speakJapanese } from "./TappableText";
import WatchTab from "./WatchTab";
import styles from "./Kotonoha.module.css";

const STAGES = [
  { key: "recall", jp: "復習", icon: Sparkles },
  { key: "read", jp: "読む", icon: BookOpen },
  { key: "listen", jp: "聴く", icon: Ear },
  { key: "output", jp: "出力", icon: Mic2 },
];

const SHADOW_SPRINT_SIZE = 10;
const SHADOW_REPEATS_PER_CARD = 2;
const WK_TOKEN_STORAGE_KEY = "kotonoha_wk_token_v1";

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

function normalizeSpoken(text = "") {
  return String(text || "")
    .normalize("NFKC")
    .trim()
    .replace(/[。、！？\s]/g, "");
}

export default function CircuitFlow({
  userId,
  completedStages,
  onMarkStageDone,
  vocabDeck,
  savedWordsSet,
  activeWord,
  onTapWord,
  onReviewCard,
  onOpenShorts,
  onBankListeningSeconds,
  onBankShadowingSeconds,
  onLogReadingWords,
  onBankWritingWords,
  onBankRecallSeconds,
  onNotify,
}) {
  const initialStage = useMemo(() => {
    const firstIncomplete = STAGES.find((s) => !completedStages.has(s.key));
    return firstIncomplete ? firstIncomplete.key : "recall";
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [stage, setStage] = useState(initialStage);

  // ---------------- STAGE 1: WaniKani Wrapper + Voice Recall ----------------
  const [wkToken, setWkToken] = useState(() =>
    typeof window !== "undefined" ? window.localStorage.getItem(WK_TOKEN_STORAGE_KEY) || "" : "",
  );
  const [wkTokenDraft, setWkTokenDraft] = useState("");
  const [wkTokenFormOpen, setWkTokenFormOpen] = useState(false);
  const [wkLoading, setWkLoading] = useState(false);
  const [wkError, setWkError] = useState("");
  const [wkUser, setWkUser] = useState(null);
  const [wkReviews, setWkReviews] = useState([]);
  const [wkMissedCounts, setWkMissedCounts] = useState({});
  const [wkRevealed, setWkRevealed] = useState(false);
  const [voiceMode, setVoiceMode] = useState(false);
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceHeard, setVoiceHeard] = useState("");
  const [voiceStatus, setVoiceStatus] = useState(""); // "" | "correct" | "miss"
  const [recallDoneCount, setRecallDoneCount] = useState(0);
  const recallStartRef = useRef(Date.now());
  const recognitionRef = useRef(null);

  const loadWaniKani = useCallback(async (tokenOverride) => {
    const activeToken = String(tokenOverride ?? wkToken ?? "").trim();
    setWkLoading(true);
    setWkError("");
    try {
      const res = await fetch("/api/wanikani", {
        headers: activeToken ? { "x-wanikani-token": activeToken } : {},
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        setWkError(data?.error || "WaniKaniに接続できませんでした");
        setWkReviews([]);
      } else if (data?.configured) {
        setWkUser(data.user || null);
        setWkReviews(Array.isArray(data.reviews) ? shuffleArray(data.reviews) : []);
      } else {
        setWkUser(null);
        setWkReviews([]);
      }
    } catch {
      setWkError("WaniKaniに接続できませんでした");
    } finally {
      setWkLoading(false);
    }
  }, [wkToken]);

  useEffect(() => {
    if (stage === "recall") {
      recallStartRef.current = Date.now();
      void loadWaniKani();
    }
    return () => {
      try {
        recognitionRef.current?.stop?.();
      } catch {}
    };
  }, [loadWaniKani, stage]);

  const dueLocalCards = useMemo(() => getDueVocabCards(vocabDeck), [vocabDeck]);
  const usingWaniKani = Boolean(wkUser || wkReviews.length);
  const currentWkCard = wkReviews[0] || null;
  const currentLocalCard = !usingWaniKani ? dueLocalCards[0] || null : null;

  const submitWkAnswer = useCallback(
    async (card, passed) => {
      if (!card) return;
      setWkRevealed(false);
      setVoiceHeard("");
      setVoiceStatus("");

      if (passed) {
        const misses = wkMissedCounts[card.assignmentId] || 0;
        setWkReviews((prev) => prev.slice(1));
        setRecallDoneCount((c) => c + 1);
        void fetch("/api/wanikani", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(wkToken ? { "x-wanikani-token": wkToken } : {}),
          },
          body: JSON.stringify({
            assignmentId: card.assignmentId,
            incorrectReadingAnswers: misses,
          }),
        }).catch(() => {});
      } else {
        setWkMissedCounts((prev) => ({
          ...prev,
          [card.assignmentId]: (prev[card.assignmentId] || 0) + 1,
        }));
        // Re-queue a few cards later so you drill it again cleanly
        setWkReviews((prev) => {
          const rest = prev.slice(1);
          const insertAt = Math.min(3, rest.length);
          return [...rest.slice(0, insertAt), card, ...rest.slice(insertAt)];
        });
      }
    },
    [wkMissedCounts, wkToken],
  );

  const startVoiceCheck = useCallback(
    (card) => {
      if (!card || typeof window === "undefined") return;
      const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SpeechRec) {
        onNotify?.("このブラウザは音声認識に対応していません");
        setVoiceMode(false);
        return;
      }

      try {
        recognitionRef.current?.stop?.();
      } catch {}

      const rec = new SpeechRec();
      rec.lang = "ja-JP";
      rec.interimResults = false;
      rec.maxAlternatives = 3;
      recognitionRef.current = rec;

      setVoiceListening(true);
      setVoiceHeard("");
      setVoiceStatus("");

      rec.onresult = (event) => {
        setVoiceListening(false);
        const transcripts = [];
        for (let i = 0; i < (event.results?.[0]?.length || 0); i += 1) {
          transcripts.push(normalizeSpoken(event.results[0][i]?.transcript || ""));
        }
        const primaryHeard = transcripts[0] || "";
        setVoiceHeard(primaryHeard);

        const accepted = [
          normalizeSpoken(card.word),
          normalizeSpoken(card.reading),
          ...(card.acceptedReadings || []).map(normalizeSpoken),
        ].filter(Boolean);

        const matched = transcripts.some((t) =>
          accepted.some((ans) => t === ans || t.includes(ans) || ans.includes(t)),
        );

        if (matched) {
          setVoiceStatus("correct");
          window.setTimeout(() => {
            if (card.assignmentId) void submitWkAnswer(card, true);
            else onReviewCard(card.id, "good");
          }, 480);
        } else {
          setVoiceStatus("miss");
          setWkRevealed(true);
        }
      };

      rec.onerror = () => {
        setVoiceListening(false);
      };
      rec.onend = () => {
        setVoiceListening(false);
      };

      try {
        rec.start();
      } catch {
        setVoiceListening(false);
      }
    },
    [onNotify, onReviewCard, submitWkAnswer],
  );

  function handleSaveWkToken(e) {
    e.preventDefault();
    const trimmed = wkTokenDraft.trim();
    if (!trimmed) return;
    if (typeof window !== "undefined") {
      window.localStorage.setItem(WK_TOKEN_STORAGE_KEY, trimmed);
    }
    setWkToken(trimmed);
    setWkTokenDraft("");
    setWkTokenFormOpen(false);
    void loadWaniKani(trimmed);
  }

  function handleFinishRecall() {
    const elapsedSec = Math.round((Date.now() - recallStartRef.current) / 1000);
    if (elapsedSec >= 15) {
      onBankRecallSeconds?.(elapsedSec);
    }
    goNext("recall");
  }

  // ---------------- STAGE 2: OpenRouter AI Japanese Stories ----------------
  const storyCacheKey = `kotonoha_ai_story_v1:${userId || "local"}`;
  const [aiStory, setAiStory] = useState(() => readLocalJson(storyCacheKey, null));
  const [storyLoading, setStoryLoading] = useState(false);
  const [politeness, setPoliteness] = useState("random"); // "random" | "casual" | "polite" | "keigo"
  const [readSlow, setReadSlow] = useState(false);

  const generateStory = useCallback(
    async (politenessChoice = politeness) => {
      setStoryLoading(true);
      try {
        const res = await fetch("/api/japanese/story", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            politeness: politenessChoice === "random" ? "" : politenessChoice,
            level: "N3",
          }),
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
          genre: "短編",
          politeness: "丁寧語",
          level: fallback.level,
          paragraphs: fallback.paragraphs,
        });
      } finally {
        setStoryLoading(false);
      }
    },
    [politeness, storyCacheKey],
  );

  useEffect(() => {
    if (stage === "read" && !aiStory && !storyLoading) {
      void generateStory();
    }
  }, [aiStory, generateStory, stage, storyLoading]);

  // ---------------- STAGE 4: Output Toggle (Shadowing 2-Rep Auto-Advance vs Writing) ----------------
  const [outputMode, setOutputMode] = useState("shadow"); // "shadow" | "write"
  const [decks, setDecks] = useState([]);
  const [selectedDeckId, setSelectedDeckId] = useState("");
  const [allDeckCards, setAllDeckCards] = useState([]);
  const [shadowCards, setShadowCards] = useState([]);
  const [shadowLoading, setShadowLoading] = useState(false);
  const [shadowIndex, setShadowIndex] = useState(0);
  const [shadowRep, setShadowRep] = useState(1); // 1 or 2
  const [shadowRunning, setShadowRunning] = useState(false);
  const [shadowPhase, setShadowPhase] = useState("idle"); // "idle" | "listening" | "speaking" | "done"
  const [speakingPauseMs, setSpeakingPauseMs] = useState(2000);
  const [speakingCycle, setSpeakingCycle] = useState(0);
  const [shadowSec, setShadowSec] = useState(0);
  const [shadowRate, setShadowRate] = useState(1.0);
  const [showShadowHints, setShowShadowHints] = useState(false);
  const [journalDraft, setJournalDraft] = useState("");
  const audioRef = useRef(null);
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

  // Load user's real Shadowing decks once when entering Stage 4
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

  // Load randomized cards for the selected Shadowing deck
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

  const stopShadowAudio = useCallback(() => {
    window.clearTimeout(pauseLoopTimerRef.current);
    setShadowPhase((p) => (p === "done" ? "done" : "idle"));
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.onended = null;
      audioRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
  }, []);

  useEffect(() => () => stopShadowAudio(), [stopShadowAudio]);

  useEffect(() => {
    if (stage !== "output" || outputMode !== "shadow") {
      setShadowRunning(false);
      stopShadowAudio();
    }
  }, [outputMode, stage, stopShadowAudio]);

  useEffect(() => {
    if (!shadowRunning) return undefined;
    const id = window.setInterval(() => setShadowSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [shadowRunning]);

  // Plays a card at (cardIdx, repNumber): 2 repeats per sentence with dynamic pause, then auto-advances!
  const runShadowStep = useCallback(
    (cardIdx, repNumber) => {
      const cards = shadowCardsRef.current;
      const card = cards[cardIdx];
      if (!card) {
        setShadowRunning(false);
        setShadowPhase("done");
        return;
      }

      stopShadowAudio();
      setShadowIndex(cardIdx);
      setShadowRep(repNumber);
      setShadowPhase("listening");
      const rate = shadowRateRef.current;

      const scheduleNextAfterSpeaking = (durationSeconds) => {
        const pauseMs = estimateSpeakingPauseMs(durationSeconds, rate, card.expression);
        setSpeakingPauseMs(pauseMs);
        setSpeakingCycle((c) => c + 1);
        setShadowPhase("speaking");

        pauseLoopTimerRef.current = window.setTimeout(() => {
          if (!shadowRunningRef.current) return;
          if (repNumber < SHADOW_REPEATS_PER_CARD) {
            runShadowStep(cardIdx, repNumber + 1);
          } else if (cardIdx + 1 < cards.length) {
            setShowShadowHints(false);
            runShadowStep(cardIdx + 1, 1);
          } else {
            // Completed all cards in this shadowing review!
            setShadowRunning(false);
            setShadowPhase("done");
            onNotify?.("シャドーイング完了！");
          }
        }, pauseMs);
      };

      const hasNativeAudio = Boolean(card.isAudioAvailable || card.hasSentenceAudio);
      if (hasNativeAudio) {
        const audio = new Audio(`/api/shadowing/media/${encodeURIComponent(card.id)}?kind=sentence`);
        audio.playbackRate = rate;
        audioRef.current = audio;
        audio.onended = () => {
          if (!shadowRunningRef.current) {
            setShadowPhase("idle");
            return;
          }
          scheduleNextAfterSpeaking(audio.duration);
        };
        audio.play().catch(() => {
          speakJapanese(card.expression, rate);
          scheduleNextAfterSpeaking(0);
        });
      } else {
        speakJapanese(card.expression, rate);
        const estListenMs = Math.max(1200, Math.round((card.expression.length / 5.5 / rate) * 1000));
        pauseLoopTimerRef.current = window.setTimeout(() => {
          if (shadowRunningRef.current) scheduleNextAfterSpeaking(estListenMs / 1000);
        }, estListenMs);
      }
    },
    [onNotify, stopShadowAudio],
  );

  function handleToggleShadowSprint() {
    if (shadowRunning) {
      setShadowRunning(false);
      shadowRunningRef.current = false;
      stopShadowAudio();
    } else {
      const startIdx = shadowPhase === "done" ? 0 : shadowIndex;
      const startRep = shadowPhase === "done" ? 1 : shadowRep;
      setShadowRunning(true);
      shadowRunningRef.current = true;
      runShadowStep(startIdx, startRep);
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
    onNotify?.("ランダム10文をシャッフルしました");
  }

  const currentShadowCard = shadowCards[shadowIndex] || fallbackShadowCards[0];
  const allComplete = STAGES.every((s) => completedStages.has(s.key));

  function goNext(currentKey) {
    onMarkStageDone(currentKey);
    const idx = STAGES.findIndex((s) => s.key === currentKey);
    if (idx >= 0 && idx < STAGES.length - 1) {
      setStage(STAGES[idx + 1].key);
    }
  }

  function handleCompleteReading() {
    if (aiStory?.paragraphs?.length) {
      const charCount = aiStory.paragraphs.join("").replace(/\s+/g, "").length;
      const words = Math.max(40, Math.round(charCount / 2.2));
      onLogReadingWords(words, aiStory.title);
      onNotify(`+${words}語 記録しました`);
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
    onNotify("今日のサーキット完了！");
  }

  return (
    <div style={{ display: "grid", gap: "12px" }}>
      {/* 4-Stage Japanese Circuit Rail */}
      <div className={styles.circuitRail} role="tablist" aria-label="今日のサーキット">
        {STAGES.map((item, idx) => {
          const isActive = stage === item.key;
          const isDone = completedStages.has(item.key);
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`${styles.circuitNode} ${isActive ? styles.circuitNodeActive : ""} ${isDone && !isActive ? styles.circuitNodeDone : ""}`}
              onClick={() => setStage(item.key)}
            >
              <span className={styles.circuitDot}>
                {isDone ? <Check size={14} strokeWidth={2.8} /> : idx + 1}
              </span>
              <span className={styles.circuitNodeLabel}>{item.jp}</span>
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
          <div style={{ fontSize: "14px", fontWeight: 800 }}>今日のサーキット完了！</div>
        </motion.div>
      )}

      <AnimatePresence mode="wait">
        {/* STAGE 1: WANIKANI JAPANESE-ONLY WRAPPER */}
        {stage === "recall" && (
          <motion.section
            key="stage-recall"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
            className={styles.card}
            style={{ display: "grid", gap: "12px" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <span className={`${styles.badge} ${styles.badgeIndigo}`}>
                  {wkUser ? `WaniKani Lv.${wkUser.level}` : "復習"}
                </span>
                {wkReviews.length > 0 && (
                  <span className={styles.badge}>残り {wkReviews.length}</span>
                )}
              </div>

              <div style={{ display: "flex", gap: "6px" }}>
                <button
                  type="button"
                  className={voiceMode ? styles.primaryBtn : styles.secondaryBtn}
                  style={{ padding: "6px 10px", fontSize: "12px" }}
                  onClick={() => setVoiceMode((v) => !v)}
                  aria-pressed={voiceMode}
                >
                  {voiceMode ? <Mic size={14} /> : <MicOff size={14} />}
                  音声
                </button>
                <button
                  type="button"
                  className={styles.iconBtn}
                  style={{ width: "32px", height: "32px" }}
                  onClick={() => setWkTokenFormOpen((o) => !o)}
                  aria-label="WaniKani API設定"
                  title="WaniKani APIトークン"
                >
                  <KeyRound size={15} />
                </button>
              </div>
            </div>

            {wkTokenFormOpen && (
              <form onSubmit={handleSaveWkToken} style={{ display: "flex", gap: "6px" }}>
                <input
                  type="password"
                  className={styles.input}
                  style={{ fontSize: "13px", padding: "9px 11px" }}
                  placeholder="WaniKani API v2 トークンを貼り付け…"
                  value={wkTokenDraft}
                  onChange={(e) => setWkTokenDraft(e.target.value)}
                />
                <button type="submit" className={styles.primaryBtn} style={{ whiteSpace: "nowrap" }}>
                  連携
                </button>
              </form>
            )}

            {wkLoading ? (
              <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "24px 0", color: "var(--k-text-muted)", fontSize: "14px" }}>
                <Loader2 size={16} className="animate-spin" /> 読み込み中…
              </div>
            ) : currentWkCard ? (
              <>
                <motion.div
                  key={currentWkCard.assignmentId}
                  className={styles.flashcard}
                  whileTap={{ scale: 0.985 }}
                  onClick={() => {
                    if (voiceMode && !wkRevealed) startVoiceCheck(currentWkCard);
                    else setWkRevealed((r) => !r);
                  }}
                >
                  <span className={`${styles.badge} ${currentWkCard.type === "kanji" ? styles.badgeAccent : styles.badgeIndigo}`}>
                    {currentWkCard.type === "kanji" ? "漢字" : "単語"} · Lv.{currentWkCard.level}
                  </span>
                  <div className={styles.flashcardWord}>{currentWkCard.word}</div>

                  {wkRevealed ? (
                    <motion.div
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      style={{ display: "grid", gap: "6px" }}
                    >
                      <div className={styles.flashcardReading}>{currentWkCard.reading}</div>
                      {currentWkCard.contextSentence ? (
                        <div className={styles.flashcardContext}>{currentWkCard.contextSentence}</div>
                      ) : null}
                    </motion.div>
                  ) : (
                    <div className={styles.cardSub}>
                      {voiceMode
                        ? voiceListening
                          ? "🎙️ 話してください…"
                          : "タップして声に出して読む"
                        : "タップして読みを確認"}
                    </div>
                  )}

                  {voiceHeard && (
                    <div
                      style={{
                        fontSize: "13px",
                        fontWeight: 700,
                        color: voiceStatus === "correct" ? "var(--k-emerald)" : "var(--k-accent)",
                      }}
                    >
                      「{voiceHeard}」 {voiceStatus === "correct" ? "✓ 正解！" : "× もう一回"}
                    </div>
                  )}
                </motion.div>

                {voiceMode && !wkRevealed ? (
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    style={{ width: "100%", padding: "13px" }}
                    onClick={() => startVoiceCheck(currentWkCard)}
                  >
                    <Mic size={17} /> {voiceListening ? "聞き取り中…" : "声に出して答える"}
                  </button>
                ) : null}

                {wkRevealed && (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      style={{ padding: "13px", color: "var(--k-accent)" }}
                      onClick={() => void submitWkAnswer(currentWkCard, false)}
                    >
                      もう一回
                    </button>
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      style={{ padding: "13px", background: "var(--k-emerald)" }}
                      onClick={() => void submitWkAnswer(currentWkCard, true)}
                    >
                      <Check size={16} /> 覚えた
                    </button>
                  </div>
                )}
              </>
            ) : currentLocalCard ? (
              <>
                <motion.div
                  key={currentLocalCard.id}
                  className={styles.flashcard}
                  whileTap={{ scale: 0.985 }}
                  onClick={() => setWkRevealed((r) => !r)}
                >
                  <div className={styles.flashcardWord}>{currentLocalCard.word}</div>
                  {wkRevealed ? (
                    <div className={styles.flashcardReading}>{currentLocalCard.reading}</div>
                  ) : (
                    <div className={styles.cardSub}>タップして読みを確認</div>
                  )}
                  {currentLocalCard.contextSentence ? (
                    <div className={styles.flashcardContext}>{currentLocalCard.contextSentence}</div>
                  ) : null}
                </motion.div>
                {wkRevealed && (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      style={{ padding: "12px", color: "var(--k-accent)" }}
                      onClick={() => {
                        onReviewCard(currentLocalCard.id, "again");
                        setWkRevealed(false);
                      }}
                    >
                      もう一回
                    </button>
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      style={{ padding: "12px", background: "var(--k-emerald)" }}
                      onClick={() => {
                        onReviewCard(currentLocalCard.id, "good");
                        setWkRevealed(false);
                      }}
                    >
                      <Check size={16} /> 覚えた
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div style={{ textAlign: "center", padding: "16px 6px", display: "grid", gap: "10px" }}>
                <div style={{ fontSize: "16px", fontWeight: 800 }}>
                  {wkUser ? "WaniKaniの復習はすべて完了！" : "WaniKaniを連携して復習しよう"}
                </div>
                {wkError ? <div className={styles.cardSub}>{wkError}</div> : null}
                {!wkUser && !wkTokenFormOpen && (
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    style={{ justifySelf: "center" }}
                    onClick={() => setWkTokenFormOpen(true)}
                  >
                    <KeyRound size={15} /> WaniKani APIを連携
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              className={styles.primaryBtn}
              style={{ width: "100%", padding: "12px" }}
              onClick={handleFinishRecall}
            >
              {recallDoneCount > 0 ? `${recallDoneCount}問完了 · 次へ` : "次へ（読む）"}
              <ArrowRight size={16} />
            </button>
          </motion.section>
        )}

        {/* STAGE 2: OPENROUTER AI VARIED JAPANESE STORIES */}
        {stage === "read" && (
          <motion.section
            key="stage-read"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
            className={styles.card}
            style={{ display: "grid", gap: "14px" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px" }}>
              <div>
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "6px" }}>
                  {aiStory?.politeness ? <span className={`${styles.badge} ${styles.badgeAccent}`}>{aiStory.politeness}</span> : null}
                  {aiStory?.genre ? <span className={styles.badge}>{aiStory.genre}</span> : null}
                </div>
                <h2 style={{ margin: 0, fontSize: "20px", fontWeight: 800 }}>
                  {storyLoading ? "物語を作成中…" : aiStory?.title || "今日の物語"}
                </h2>
              </div>
              <div style={{ display: "flex", gap: "6px" }}>
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={() => aiStory?.paragraphs && speakJapanese(aiStory.paragraphs.join(" "), readSlow ? 0.8 : 0.98)}
                  aria-label="読み上げ"
                >
                  <Volume2 size={18} />
                </button>
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={() => void generateStory(politeness)}
                  disabled={storyLoading}
                  aria-label="新しい物語"
                >
                  <Sparkles size={17} className={storyLoading ? "animate-spin" : undefined} />
                </button>
              </div>
            </div>

            {/* Politeness / Style Picker */}
            <div style={{ display: "flex", gap: "6px", overflowX: "auto", scrollbarWidth: "none" }}>
              {[
                { key: "random", label: "おまかせ" },
                { key: "casual", label: "タメ口" },
                { key: "polite", label: "丁寧語" },
                { key: "keigo", label: "敬語" },
              ].map((p) => (
                <button
                  key={p.key}
                  type="button"
                  className={politeness === p.key ? styles.primaryBtn : styles.secondaryBtn}
                  style={{ padding: "6px 10px", fontSize: "11px", whiteSpace: "nowrap" }}
                  onClick={() => {
                    setPoliteness(p.key);
                    void generateStory(p.key);
                  }}
                >
                  {p.label}
                </button>
              ))}
              <button
                type="button"
                className={styles.secondaryBtn}
                style={{ padding: "6px 10px", fontSize: "11px", whiteSpace: "nowrap" }}
                onClick={() => setReadSlow((s) => !s)}
              >
                {readSlow ? "0.8x" : "1.0x"}
              </button>
            </div>

            {storyLoading ? (
              <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "26px 0", color: "var(--k-text-muted)", fontSize: "14px" }}>
                <Loader2 size={16} className="animate-spin" /> AIが新しい日本語の物語を書いています…
              </div>
            ) : (
              <div style={{ display: "grid", gap: "15px" }}>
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
              style={{ width: "100%", padding: "12px" }}
              onClick={handleCompleteReading}
              disabled={storyLoading}
            >
              <Check size={16} /> 読み終わり · 次へ
              <ArrowRight size={16} />
            </button>
          </motion.section>
        )}

        {/* STAGE 3: YOUTUBE & SHORTS */}
        {stage === "listen" && (
          <motion.section
            key="stage-listen"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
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

        {/* STAGE 4: CLEAN OUTPUT TOGGLE (SHADOWING 2-REP AUTO-ADVANCE vs WRITING) */}
        {stage === "output" && (
          <motion.section
            key="stage-output"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
            style={{ display: "grid", gap: "12px" }}
          >
            <div className={styles.pillTrack}>
              <button
                type="button"
                className={`${styles.pillBtn} ${outputMode === "shadow" ? styles.pillBtnActive : ""}`}
                onClick={() => setOutputMode("shadow")}
              >
                <Mic2 size={15} /> シャドーイング
              </button>
              <button
                type="button"
                className={`${styles.pillBtn} ${outputMode === "write" ? styles.pillBtnActive : ""}`}
                onClick={() => setOutputMode("write")}
              >
                <PenLine size={15} /> 日記
              </button>
            </div>

            {outputMode === "shadow" ? (
              <div className={styles.card} style={{ display: "grid", gap: "12px" }}>
                <div className={styles.cardHeader} style={{ marginBottom: 0 }}>
                  <h2 className={styles.cardTitle}>
                    <Mic2 size={16} color="var(--k-accent)" />
                    {decks.find((d) => d.id === selectedDeckId)?.name || "シャドーイング"}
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
                    <Loader2 size={16} className="animate-spin" /> 読み込み中…
                  </div>
                ) : shadowPhase === "done" ? (
                  <div style={{ textAlign: "center", padding: "20px 8px", display: "grid", gap: "10px" }}>
                    <div style={{ fontSize: "18px", fontWeight: 800 }}>10文完了！</div>
                    <div style={{ display: "flex", gap: "8px" }}>
                      <button type="button" className={styles.secondaryBtn} style={{ flex: 1 }} onClick={handleShuffleShadowCards}>
                        <Shuffle size={15} /> もう10文
                      </button>
                      <button type="button" className={styles.primaryBtn} style={{ flex: 1 }} onClick={handleFinishOutput}>
                        <Check size={16} /> 完了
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
                            {shadowIndex + 1}/{Math.max(1, shadowCards.length)} · {shadowRep}/2回
                          </span>
                          {shadowPhase === "listening" && (
                            <span className={`${styles.badge} ${styles.badgeIndigo}`}>聞く</span>
                          )}
                          {shadowPhase === "speaking" && (
                            <span className={`${styles.badge} ${styles.badgeEmerald}`}>
                              話す ({(speakingPauseMs / 1000).toFixed(1)}秒)
                            </span>
                          )}
                        </div>
                        <div style={{ display: "flex", gap: "6px" }}>
                          <button
                            type="button"
                            className={styles.iconBtn}
                            style={{ width: "32px", height: "32px" }}
                            onClick={handleShuffleShadowCards}
                            aria-label="シャッフル"
                          >
                            <Shuffle size={14} />
                          </button>
                          <button
                            type="button"
                            className={styles.iconBtn}
                            style={{ width: "32px", height: "32px" }}
                            onClick={() => setShowShadowHints((v) => !v)}
                            aria-label="ヒント表示"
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
                        {shadowRunning ? "一時停止" : "スタート"}
                      </button>
                      <button
                        type="button"
                        className={styles.iconBtn}
                        style={{ width: "46px", height: "46px" }}
                        onClick={() => runShadowStep(shadowIndex, 1)}
                        aria-label="もう一回"
                      >
                        <RotateCcw size={17} />
                      </button>
                      <button
                        type="button"
                        className={styles.iconBtn}
                        style={{ width: "46px", height: "46px" }}
                        onClick={handleNextShadowCard}
                        aria-label="次へ"
                      >
                        <SkipForward size={18} />
                      </button>
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        style={{ width: "46px", height: "46px", padding: 0, background: "var(--k-emerald)" }}
                        onClick={handleFinishOutput}
                        aria-label="記録して完了"
                      >
                        <Check size={19} />
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className={styles.card} style={{ display: "grid", gap: "12px" }}>
                <h2 className={styles.cardTitle}>
                  <PenLine size={16} color="var(--k-emerald)" /> 今日の日記
                </h2>
                <textarea
                  className={styles.textarea}
                  placeholder="今日観た動画や読んだ物語について、日本語で書いてみよう…"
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
                  <Check size={16} /> 保存して完了
                </button>
              </div>
            )}
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
