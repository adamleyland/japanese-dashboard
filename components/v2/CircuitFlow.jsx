"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  BookmarkPlus,
  BookOpen,
  Check,
  CheckCircle2,
  Ear,
  Eye,
  EyeOff,
  Loader2,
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
import { addJournalEntry, getDueVocabCards } from "@/lib/kotonohaSrs";
import { TappableText, speakJapanese } from "./TappableText";
import WatchTab from "./WatchTab";
import styles from "./Kotonoha.module.css";

const PRIMER_WORDS = [
  { word: "馴染む", reading: "なじむ", jlpt: "N2", meaning: "to become familiar with; to fit in naturally", contextSentence: "毎日聞いていると、日本語のリズムが耳に馴染んでくる。" },
  { word: "何気ない", reading: "なにげない", jlpt: "N2", meaning: "casual; everyday; unassuming", contextSentence: "こういう何気ない瞬間が一番記憶に残る気がする。" },
  { word: "言い回し", reading: "いいまわし", jlpt: "N2", meaning: "expression; phrasing; turn of phrase", contextSentence: "自然な言い回しを動画からそのまま覚えるのがコツだ。" },
  { word: "落ち着く", reading: "おちつく", jlpt: "N3", meaning: "to calm down; to settle in", contextSentence: "静かなカフェで過ごす三十分が心を落ち着かせてくれる。" },
];

const STAGES = [
  { key: "recall", label: "Recall", jp: "復習", icon: Sparkles },
  { key: "read", label: "Read", jp: "読む", icon: BookOpen },
  { key: "listen", label: "Listen", jp: "聴く", icon: Ear },
  { key: "output", label: "Shadow", jp: "発話", icon: Mic2 },
];

const SHADOW_SPRINT_SIZE = 10;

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
  // If audio.duration is valid, match the sentence's actual spoken length + 15% + 650ms buffer.
  // Otherwise estimate from Japanese character count (~5.5 chars/sec).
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
  onSaveWord,
  onReviewCard,
  onOpenShorts,
  onBankListeningSeconds,
  onBankShadowingSeconds,
  onLogReadingWords,
  onBankWritingWords,
  onNotify,
}) {
  const initialStage = useMemo(() => {
    const firstIncomplete = STAGES.find((s) => !completedStages.has(s.key));
    return firstIncomplete ? firstIncomplete.key : "recall";
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [stage, setStage] = useState(initialStage);
  const [flipped, setFlipped] = useState(false);
  const [primerIndex, setPrimerIndex] = useState(0);
  const [readSlow, setReadSlow] = useState(false);

  // Stage 4: Real Shadowing Decks + Audio Sprint Player
  const [decks, setDecks] = useState([]);
  const [selectedDeckId, setSelectedDeckId] = useState("");
  const [allDeckCards, setAllDeckCards] = useState([]);
  const [shadowCards, setShadowCards] = useState([]);
  const [shadowLoading, setShadowLoading] = useState(false);
  const [shadowIndex, setShadowIndex] = useState(0);
  const [shadowRunning, setShadowRunning] = useState(false);
  const [shadowPhase, setShadowPhase] = useState("idle"); // "idle" | "listening" | "speaking"
  const [speakingPauseMs, setSpeakingPauseMs] = useState(2000);
  const [speakingCycle, setSpeakingCycle] = useState(0);
  const [shadowSec, setShadowSec] = useState(0);
  const [shadowRate, setShadowRate] = useState(1.0);
  const [showShadowHints, setShowShadowHints] = useState(false);
  const [journalDraft, setJournalDraft] = useState("");
  const audioRef = useRef(null);
  const pauseLoopTimerRef = useRef(null);

  const dayNumber = Math.floor(Date.now() / (24 * 60 * 60 * 1000));
  const todayStory = MICRO_READINGS[dayNumber % MICRO_READINGS.length];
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
          setShadowCards(fallbackShadowCards);
          setShadowLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setShadowCards(fallbackShadowCards);
          setShadowLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [decks.length, fallbackShadowCards, stage]);

  // Load cards for the selected Shadowing deck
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
        }
      })
      .catch(() => {
        if (active) setShadowCards(fallbackShadowCards);
      })
      .finally(() => {
        if (active) setShadowLoading(false);
      });

    return () => {
      active = false;
    };
  }, [dayNumber, fallbackShadowCards, selectedDeckId]);

  // Stop audio on unmount or stage change
  const stopShadowAudio = useCallback(() => {
    window.clearTimeout(pauseLoopTimerRef.current);
    setShadowPhase("idle");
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
    if (stage !== "output") {
      setShadowRunning(false);
      stopShadowAudio();
    }
  }, [stage, stopShadowAudio]);

  // Shadowing timer
  useEffect(() => {
    if (!shadowRunning) return undefined;
    const id = window.setInterval(() => setShadowSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [shadowRunning]);

  const currentShadowCard = shadowCards[shadowIndex] || fallbackShadowCards[0];

  const playShadowCard = useCallback(
    (card, { autoRepeat = false, rate = shadowRate } = {}) => {
      if (!card) return;
      stopShadowAudio();
      setShadowPhase("listening");

      const hasNativeAudio = Boolean(card.isAudioAvailable || card.hasSentenceAudio);
      if (hasNativeAudio) {
        const audio = new Audio(`/api/shadowing/media/${encodeURIComponent(card.id)}?kind=sentence`);
        audio.playbackRate = rate;
        audioRef.current = audio;
        audio.onended = () => {
          if (!autoRepeat) {
            setShadowPhase("idle");
            return;
          }
          // Dynamic pause: matches this exact sentence's spoken duration + 15% + 650ms buffer
          const pauseMs = estimateSpeakingPauseMs(audio.duration, rate, card.expression);
          setSpeakingPauseMs(pauseMs);
          setSpeakingCycle((c) => c + 1);
          setShadowPhase("speaking");
          pauseLoopTimerRef.current = window.setTimeout(() => {
            if (audioRef.current === audio) {
              setShadowPhase("listening");
              audio.currentTime = 0;
              audio.play().catch(() => {});
            }
          }, pauseMs);
        };
        audio.play().catch(() => {
          speakJapanese(card.expression, rate);
        });
      } else {
        speakJapanese(card.expression, rate);
        if (autoRepeat) {
          const pauseMs = estimateSpeakingPauseMs(0, rate, card.expression);
          setSpeakingPauseMs(pauseMs);
          pauseLoopTimerRef.current = window.setTimeout(() => {
            setShadowPhase("speaking");
          }, Math.round(pauseMs * 0.45));
        }
      }
    },
    [shadowRate, stopShadowAudio],
  );

  function handleShuffleShadowCards() {
    const sourcePool = allDeckCards.length ? allDeckCards : fallbackShadowCards;
    const nextBatch = shuffleArray(sourcePool).slice(0, Math.min(SHADOW_SPRINT_SIZE, sourcePool.length));
    setShadowCards(nextBatch);
    setShadowIndex(0);
    setShowShadowHints(false);
    if (shadowRunning && nextBatch[0]) {
      playShadowCard(nextBatch[0], { autoRepeat: true });
    } else {
      stopShadowAudio();
    }
    onNotify?.("Shuffled 10 random sentences");
  }

  function handleToggleShadowSprint() {
    if (shadowRunning) {
      setShadowRunning(false);
      stopShadowAudio();
    } else {
      setShadowRunning(true);
      playShadowCard(currentShadowCard, { autoRepeat: true });
    }
  }

  function handleNextShadowCard() {
    const nextIdx = (shadowIndex + 1) % Math.max(1, shadowCards.length);
    setShadowIndex(nextIdx);
    setShowShadowHints(false);
    const nextCard = shadowCards[nextIdx];
    if (shadowRunning && nextCard) {
      playShadowCard(nextCard, { autoRepeat: true });
    }
  }

  const dueCards = useMemo(() => getDueVocabCards(vocabDeck), [vocabDeck]);
  const activeCard = dueCards[0] || null;
  const activePrimer = PRIMER_WORDS[primerIndex % PRIMER_WORDS.length];
  const allComplete = STAGES.every((s) => completedStages.has(s.key));

  function goNext(currentKey) {
    onMarkStageDone(currentKey);
    const idx = STAGES.findIndex((s) => s.key === currentKey);
    if (idx >= 0 && idx < STAGES.length - 1) {
      setStage(STAGES[idx + 1].key);
    }
  }

  function handleCompleteReading() {
    const charCount = todayStory.paragraphs.join("").replace(/\s+/g, "").length;
    const words = Math.max(40, Math.round(charCount / 2.2));
    onLogReadingWords(words, todayStory.title);
    onNotify(`Logged +${words} words read`);
    goNext("read");
  }

  function handleFinishOutput() {
    let didLog = false;
    setShadowRunning(false);
    stopShadowAudio();
    if (shadowSec >= 10) {
      onBankShadowingSeconds(shadowSec);
      setShadowSec(0);
      didLog = true;
    }
    const trimmed = journalDraft.trim();
    if (trimmed) {
      addJournalEntry(userId, trimmed);
      const words = Math.max(5, Math.round(trimmed.replace(/\s+/g, "").length / 2));
      onBankWritingWords(words);
      setJournalDraft("");
      didLog = true;
    }
    onMarkStageDone("output");
    onNotify(didLog ? "Circuit complete! Time banked." : "Shadowing stage complete");
  }

  return (
    <div style={{ display: "grid", gap: "12px" }}>
      {/* 4-Stage Interactive Circuit Rail */}
      <div className={styles.circuitRail} role="tablist" aria-label="Today's study circuit">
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
              <span className={styles.circuitNodeLabel}>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Circuit Complete Banner */}
      {allComplete && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className={styles.card}
          style={{
            padding: "14px 16px",
            background: "var(--k-emerald-soft)",
            borderColor: "rgba(5, 150, 105, 0.25)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <CheckCircle2 size={20} color="var(--k-emerald)" />
            <div>
              <div style={{ fontSize: "14px", fontWeight: 800 }}>Today&apos;s Circuit Complete!</div>
              <div className={styles.cardSub}>Keep immersing anytime — jump into Watch or Shorts.</div>
            </div>
          </div>
        </motion.div>
      )}

      {/* Animated Active Stage Body */}
      <AnimatePresence mode="wait">
        {stage === "recall" && (
          <motion.section
            key="stage-recall"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            style={{ display: "grid", gap: "12px" }}
          >
            <div className={styles.card} style={{ display: "grid", gap: "12px" }}>
              <div className={styles.cardHeader} style={{ marginBottom: 0 }}>
                <div>
                  <div className={styles.eyebrow}>Stage 1 · 3 min Warm-Up</div>
                  <h2 className={styles.cardTitle} style={{ marginTop: "2px" }}>
                    {activeCard ? `Review Due Vocab (${dueCards.length})` : "Prime Today's Immersion"}
                  </h2>
                </div>
                <span className={`${styles.badge} ${styles.badgeIndigo}`}>復習</span>
              </div>

              {activeCard ? (
                <>
                  <motion.div
                    key={activeCard.id}
                    className={styles.flashcard}
                    whileTap={{ scale: 0.985 }}
                    onClick={() => setFlipped((f) => !f)}
                  >
                    {activeCard.jlpt ? (
                      <span className={`${styles.badge} ${styles.badgeIndigo}`}>{activeCard.jlpt}</span>
                    ) : null}
                    <div className={styles.flashcardWord}>{activeCard.word}</div>

                    {flipped ? (
                      <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        style={{ display: "grid", gap: "6px" }}
                      >
                        {activeCard.reading && activeCard.reading !== activeCard.word ? (
                          <div className={styles.flashcardReading}>{activeCard.reading}</div>
                        ) : null}
                        <div className={styles.flashcardMeaning}>{activeCard.meaning}</div>
                      </motion.div>
                    ) : (
                      <div className={styles.cardSub}>Tap to reveal Hiragana &amp; meaning</div>
                    )}

                    {activeCard.contextSentence ? (
                      <div className={styles.flashcardContext}>{activeCard.contextSentence}</div>
                    ) : null}
                  </motion.div>

                  {flipped ? (
                    <div className={styles.srsRow}>
                      {[
                        { r: "again", label: "Again", sub: "10m", color: "var(--k-accent)" },
                        { r: "hard", label: "Hard", sub: "1d", color: "var(--k-amber)" },
                        { r: "good", label: "Good", sub: "3d", color: "var(--k-emerald)" },
                        { r: "easy", label: "Easy", sub: "4d+", color: "var(--k-indigo)" },
                      ].map((btn) => (
                        <button
                          key={btn.r}
                          type="button"
                          className={styles.srsBtn}
                          onClick={() => {
                            onReviewCard(activeCard.id, btn.r);
                            setFlipped(false);
                          }}
                        >
                          <span style={{ color: btn.color }}>{btn.label}</span>
                          <span className={styles.srsSub}>{btn.sub}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <button type="button" className={styles.ghostBtn} onClick={() => goNext("recall")}>
                      Skip warm-up for now <ArrowRight size={14} />
                    </button>
                  )}
                </>
              ) : (
                <>
                  <p className={styles.cardSub}>
                    No cards due! Prime your ear with a high-frequency native word before reading &amp; watching:
                  </p>
                  <div
                    style={{
                      padding: "18px 16px",
                      borderRadius: "18px",
                      background: "var(--k-surface-soft)",
                      display: "grid",
                      gap: "8px",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <div>
                        <div style={{ fontSize: "13px", fontWeight: 700, color: "var(--k-accent)" }}>
                          {activePrimer.reading}
                        </div>
                        <div style={{ fontSize: "26px", fontWeight: 800 }}>{activePrimer.word}</div>
                      </div>
                      <button
                        type="button"
                        className={styles.iconBtn}
                        onClick={() => speakJapanese(activePrimer.reading)}
                        aria-label="Listen"
                      >
                        <Volume2 size={18} />
                      </button>
                    </div>
                    <div style={{ fontSize: "14px", fontWeight: 600, color: "var(--k-text-soft)" }}>
                      {activePrimer.meaning}
                    </div>
                    <div style={{ fontSize: "13px", color: "var(--k-text-muted)", lineHeight: 1.6 }}>
                      {activePrimer.contextSentence}
                    </div>
                    <div style={{ display: "flex", gap: "8px", marginTop: "4px" }}>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        style={{ flex: 1, fontSize: "12px" }}
                        onClick={() => {
                          onSaveWord(activePrimer);
                          setPrimerIndex((i) => i + 1);
                        }}
                      >
                        <BookmarkPlus size={14} /> Mine Word
                      </button>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        style={{ flex: 1, fontSize: "12px" }}
                        onClick={() => setPrimerIndex((i) => i + 1)}
                      >
                        Next Word
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    className={styles.primaryBtn}
                    style={{ width: "100%", padding: "12px" }}
                    onClick={() => goNext("recall")}
                  >
                    Continue to Reading <ArrowRight size={16} />
                  </button>
                </>
              )}
            </div>
          </motion.section>
        )}

        {stage === "read" && (
          <motion.section
            key="stage-read"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            className={styles.card}
            style={{ display: "grid", gap: "14px" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px" }}>
              <div>
                <div className={styles.eyebrow}>Stage 2 · Comprehensible Reading</div>
                <h2 style={{ margin: "3px 0 0", fontSize: "20px", fontWeight: 800 }}>
                  {todayStory.title}
                </h2>
                <div className={styles.cardSub}>
                  {todayStory.subtitle} · {todayStory.level} · Tap any word to define &amp; mine
                </div>
              </div>
              <button
                type="button"
                className={styles.iconBtn}
                onClick={() => speakJapanese(todayStory.paragraphs.join(" "), readSlow ? 0.78 : 0.96)}
                aria-label="Read passage aloud"
              >
                <Volume2 size={18} />
              </button>
            </div>

            <div style={{ display: "flex", gap: "6px" }}>
              <button
                type="button"
                className={!readSlow ? styles.primaryBtn : styles.secondaryBtn}
                style={{ padding: "6px 10px", fontSize: "11px" }}
                onClick={() => setReadSlow(false)}
              >
                1.0x Normal
              </button>
              <button
                type="button"
                className={readSlow ? styles.primaryBtn : styles.secondaryBtn}
                style={{ padding: "6px 10px", fontSize: "11px" }}
                onClick={() => setReadSlow(true)}
              >
                0.8x Slow
              </button>
            </div>

            <div style={{ display: "grid", gap: "16px" }}>
              {todayStory.paragraphs.map((para, idx) => (
                <TappableText
                  key={idx}
                  text={para}
                  savedWordsSet={savedWordsSet}
                  activeWord={activeWord}
                  onTapWord={onTapWord}
                />
              ))}
            </div>

            <button
              type="button"
              className={styles.primaryBtn}
              style={{ width: "100%", padding: "12px", marginTop: "4px" }}
              onClick={handleCompleteReading}
            >
              <Check size={16} /> Log Words &amp; Start Listening
              <ArrowRight size={16} />
            </button>
          </motion.section>
        )}

        {stage === "listen" && (
          <motion.section
            key="stage-listen"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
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

        {stage === "output" && (
          <motion.section
            key="stage-output"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            style={{ display: "grid", gap: "12px" }}
          >
            {/* Plug-and-Play Native Audio Shadowing Lesson */}
            <div className={styles.card} style={{ display: "grid", gap: "12px" }}>
              <div className={styles.cardHeader} style={{ marginBottom: 0 }}>
                <div>
                  <div className={styles.eyebrow}>Stage 4 · Ready-to-Go Shadowing</div>
                  <h2 className={styles.cardTitle} style={{ marginTop: "2px" }}>
                    <Mic2 size={16} color="var(--k-accent)" />
                    {decks.find((d) => d.id === selectedDeckId)?.name || "Shadowing Sprint"}
                  </h2>
                </div>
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
                  <Loader2 size={16} className="animate-spin" /> Loading your shadowing deck…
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
                          Line {shadowIndex + 1} / {Math.max(1, shadowCards.length)}
                        </span>
                        {shadowPhase === "listening" && (
                          <span className={`${styles.badge} ${styles.badgeIndigo}`}>Listen</span>
                        )}
                        {shadowPhase === "speaking" && (
                          <span className={`${styles.badge} ${styles.badgeEmerald}`}>
                            Your turn ({(speakingPauseMs / 1000).toFixed(1)}s)
                          </span>
                        )}
                      </div>
                      <div style={{ display: "flex", gap: "6px" }}>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          style={{ width: "32px", height: "32px" }}
                          onClick={handleShuffleShadowCards}
                          aria-label="Shuffle random sentences"
                          title="Shuffle random sentences"
                        >
                          <Shuffle size={14} />
                        </button>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          style={{ width: "32px", height: "32px" }}
                          onClick={() => setShowShadowHints((v) => !v)}
                          aria-label="Toggle translation"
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
                            if (shadowRunning) playShadowCard(currentShadowCard, { autoRepeat: true, rate: nextRate });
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

                  {/* Big GO / Next Controls */}
                  <div style={{ display: "grid", gridTemplateColumns: "1fr auto auto", gap: "8px" }}>
                    <button
                      type="button"
                      className={shadowRunning ? styles.secondaryBtn : styles.primaryBtn}
                      style={{ padding: "13px 16px" }}
                      onClick={handleToggleShadowSprint}
                    >
                      {shadowRunning ? <Pause size={17} /> : <Play size={17} />}
                      {shadowRunning ? "Pause Loop" : "Start Shadowing"}
                    </button>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      style={{ width: "46px", height: "46px" }}
                      onClick={() => playShadowCard(currentShadowCard, { autoRepeat: shadowRunning })}
                      aria-label="Replay audio"
                    >
                      <RotateCcw size={17} />
                    </button>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      style={{ width: "46px", height: "46px" }}
                      onClick={handleNextShadowCard}
                      aria-label="Next line"
                    >
                      <SkipForward size={18} />
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Optional 1-Line Output */}
            <div className={styles.card} style={{ display: "grid", gap: "10px" }}>
              <h3 className={styles.cardTitle}>
                <PenLine size={16} color="var(--k-emerald)" /> 今日の一言 · Quick Output (Optional)
              </h3>
              <textarea
                className={styles.textarea}
                placeholder="Write 1 sentence about what you watched or shadowed today…"
                value={journalDraft}
                onChange={(e) => setJournalDraft(e.target.value)}
              />
              <button
                type="button"
                className={styles.primaryBtn}
                style={{ width: "100%", padding: "13px" }}
                onClick={handleFinishOutput}
              >
                <Check size={16} /> Finish &amp; Bank Circuit
              </button>
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
