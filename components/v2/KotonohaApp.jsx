"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  BookOpen,
  Ear,
  Eye,
  EyeOff,
  Film,
  Flame,
  Gamepad2,
  Home,
  LogOut,
  Mic2,
  Moon,
  PenLine,
  Plus,
  RefreshCw,
  Sparkles,
  Sun,
  UserCircle2,
  X,
} from "lucide-react";
import { useWebHaptics } from "web-haptics/react";
import { supabase } from "@/lib/supabase";
import { getSafeAuthUser } from "@/lib/auth";
import {
  addTrackingEvent,
  createEmptyTrackingTotals,
  fetchTrackingTotalsWithSource,
  getPendingTrackingTotals,
} from "@/lib/trackingEvents";
import { useTheme } from "@/components/providers/ThemeProvider";
import { useYoutubeSession } from "@/hooks/useYoutubeSession";
import ShortsFeed from "@/components/features/listening/shorts/ShortsFeed";
import { getDailySentence } from "@/data/kotonohaContent";
import {
  getDueVocabCards,
  readDailyGoalMinutes,
  readVocabDeck,
  removeVocabCard,
  reviewVocabCard,
  saveDailyGoalMinutes,
  upsertVocabCard,
} from "@/lib/kotonohaSrs";
import { TappableText, WordLookupSheet } from "./TappableText";
import WatchTab from "./WatchTab";
import MineTab from "./MineTab";
import StudioTab from "./StudioTab";
import styles from "./Kotonoha.module.css";

const APP_UI_MODE_KEY = "jp_app_ui_mode";

function getJapaneseGreeting() {
  const hour = new Date().getHours();
  if (hour < 11) return "おはようございます";
  if (hour < 18) return "こんにちは";
  return "こんばんは";
}

function getJapaneseDateLabel() {
  return new Date().toLocaleDateString("ja-JP", {
    month: "long",
    day: "numeric",
    weekday: "short",
  });
}

function getLocalDayKey(dateInput = new Date()) {
  const d = new Date(dateInput);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function KotonohaApp() {
  const router = useRouter();
  const { isDarkMode, toggleTheme } = useTheme();
  const { youtubeConnected, forceReconnectYoutube } = useYoutubeSession();
  const { trigger: triggerHaptic, isSupported: hapticsSupported } = useWebHaptics();

  const [authUser, setAuthUser] = useState(null);
  const [activeTab, setActiveTab] = useState("today"); // "today" | "watch" | "mine" | "studio"
  const [accountOpen, setAccountOpen] = useState(false);
  const [quickLogOpen, setQuickLogOpen] = useState(false);
  const [quickLogMetric, setQuickLogMetric] = useState("listening");
  const [quickLogAmount, setQuickLogAmount] = useState("30");
  const [shortsOpen, setShortsOpen] = useState(false);
  const shortsFeedRef = useRef(null);

  const [totals, setTotals] = useState(createEmptyTrackingTotals);
  const [todayMinutes, setTodayMinutes] = useState(0);
  const [dailyActivity, setDailyActivity] = useState(() => new Map());
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState(60);

  const [sentenceOffset, setSentenceOffset] = useState(0);
  const [showTranslation, setShowTranslation] = useState(false);
  const [lookupState, setLookupState] = useState({ word: "", context: "" });
  const [vocabDeck, setVocabDeck] = useState([]);
  const [toast, setToast] = useState("");
  const toastTimerRef = useRef(null);

  const userId = authUser?.id || "";

  const haptic = useCallback(() => {
    if (hapticsSupported) {
      try {
        void triggerHaptic("selection");
      } catch {}
    }
  }, [hapticsSupported, triggerHaptic]);

  const notify = useCallback((message) => {
    setToast(message);
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(""), 2600);
  }, []);

  // Load authenticated user + remember v2 mode
  useEffect(() => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(APP_UI_MODE_KEY, "v2");
    }
    let active = true;
    getSafeAuthUser().then((user) => {
      if (active) setAuthUser(user);
    });
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setAuthUser(session?.user || null);
    });
    return () => {
      active = false;
      subscription?.subscription?.unsubscribe?.();
    };
  }, []);

  // Hydrate local vocab deck & daily goal when user changes
  useEffect(() => {
    setVocabDeck(readVocabDeck(userId));
    setDailyGoalMinutes(readDailyGoalMinutes(userId));
  }, [userId]);

  // Fetch live Supabase totals + last 14 days of activity for heatmap & today's ring
  const refreshMetrics = useCallback(async () => {
    if (!userId) return;
    try {
      const [{ totals: serverTotals }, recentRes] = await Promise.all([
        fetchTrackingTotalsWithSource(userId),
        supabase
          .from("tracking_events")
          .select("metric, amount, unit, created_at")
          .eq("user_id", userId)
          .gte("created_at", new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString())
          .order("created_at", { ascending: false })
          .limit(500),
      ]);

      const pending = getPendingTrackingTotals(userId);
      setTotals({
        listening: Number(serverTotals?.listening || 0) + Number(pending?.listening || 0),
        reading: Number(serverTotals?.reading || 0) + Number(pending?.reading || 0),
        shadowing: Number(serverTotals?.shadowing || 0) + Number(pending?.shadowing || 0),
        writing: Number(serverTotals?.writing || 0) + Number(pending?.writing || 0),
        gaming: Number(serverTotals?.gaming || 0) + Number(pending?.gaming || 0),
      });

      const byDay = new Map();
      const todayKey = getLocalDayKey();
      let minsToday = 0;

      for (const row of recentRes?.data || []) {
        const amt = Number(row.amount || 0);
        if (!Number.isFinite(amt) || amt <= 0) continue;
        const minutes =
          row.unit === "hours"
            ? amt * 60
            : row.metric === "reading"
              ? (amt / 10000) * 60
              : row.metric === "writing"
                ? (amt / 1500) * 60
                : 0;
        const key = getLocalDayKey(row.created_at);
        byDay.set(key, (byDay.get(key) || 0) + minutes);
        if (key === todayKey) minsToday += minutes;
      }

      setDailyActivity(byDay);
      setTodayMinutes(Math.round(minsToday));
    } catch (err) {
      console.error("[Kotonoha] Failed to load metrics", err);
    }
  }, [userId]);

  useEffect(() => {
    void refreshMetrics();
  }, [refreshMetrics]);

  // Log a tracking event to Supabase and update UI optimistically
  const logMetric = useCallback(
    async ({ metric, amount, source = "manual", note = "" }) => {
      if (!amount || !Number.isFinite(amount)) return;
      setTotals((prev) => ({
        ...prev,
        [metric]: Math.max(0, Number(prev[metric] || 0) + amount),
      }));

      const addedMinutes =
        metric === "reading"
          ? (amount / 10000) * 60
          : metric === "writing"
            ? (amount / 1500) * 60
            : amount * 60;
      if (addedMinutes > 0) {
        setTodayMinutes((prev) => prev + Math.round(addedMinutes));
        const todayKey = getLocalDayKey();
        setDailyActivity((prev) => {
          const next = new Map(prev);
          next.set(todayKey, (next.get(todayKey) || 0) + addedMinutes);
          return next;
        });
      }

      if (!userId) return;
      try {
        await addTrackingEvent({
          userId,
          metric,
          amount,
          kind: amount < 0 ? "adjustment" : "session",
          source,
          note,
        });
      } catch (err) {
        console.error("[Kotonoha] Failed to persist tracking event", err);
      }
    },
    [userId],
  );

  const handleBankSeconds = useCallback(
    (metric, seconds, source = "stopwatch") => {
      const hours = Math.round((Number(seconds || 0) / 3600) * 1000) / 1000;
      if (hours <= 0) return;
      void logMetric({ metric, amount: hours, source });
    },
    [logMetric],
  );

  const handleOpenShorts = useCallback(() => {
    haptic();
    setShortsOpen(true);
    shortsFeedRef.current?.startWithGesture?.();
  }, [haptic]);

  const handleSwitchToClassic = useCallback(() => {
    haptic();
    if (typeof window !== "undefined") {
      window.localStorage.setItem(APP_UI_MODE_KEY, "classic");
    }
    router.push("/");
  }, [haptic, router]);

  const savedWordsSet = useMemo(() => {
    const set = new Set();
    for (const card of vocabDeck) {
      if (card.word) set.add(card.word);
      if (card.reading) set.add(card.reading);
    }
    return set;
  }, [vocabDeck]);

  const dueVocabCount = useMemo(() => getDueVocabCards(vocabDeck).length, [vocabDeck]);
  const dailySentence = useMemo(() => getDailySentence(sentenceOffset), [sentenceOffset]);

  // 14-day heatmap cells & active streak
  const heatmapDays = useMemo(() => {
    const days = [];
    for (let i = 13; i >= 0; i -= 1) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
      const key = getLocalDayKey(d);
      const mins = dailyActivity.get(key) || 0;
      days.push({ key, mins });
    }
    return days;
  }, [dailyActivity]);

  const streakDays = useMemo(() => {
    let count = 0;
    for (let i = heatmapDays.length - 1; i >= 0; i -= 1) {
      if (heatmapDays[i].mins >= 5) count += 1;
      else if (i < heatmapDays.length - 1) break;
    }
    return count;
  }, [heatmapDays]);

  const totalImmersionHours = useMemo(() => {
    return (
      Number(totals.listening || 0) +
      Number(totals.reading || 0) / 10000 +
      Number(totals.shadowing || 0) +
      Number(totals.gaming || 0) +
      Number(totals.writing || 0) / 1500
    );
  }, [totals]);

  const goalProgress = Math.min(1, todayMinutes / Math.max(1, dailyGoalMinutes));
  const ringRadius = 46;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - goalProgress);

  function handleQuickLogSubmit(e) {
    e.preventDefault();
    const numeric = Number(quickLogAmount);
    if (!Number.isFinite(numeric) || numeric <= 0) return;

    const isWordMetric = quickLogMetric === "reading" || quickLogMetric === "writing";
    const amount = isWordMetric ? Math.round(numeric) : Math.round((numeric / 60) * 1000) / 1000;
    void logMetric({ metric: quickLogMetric, amount, source: "kotonoha_quick_log" });
    notify(
      isWordMetric
        ? `Logged +${amount.toLocaleString()} ${quickLogMetric} words`
        : `Logged +${numeric}m ${quickLogMetric}`,
    );
    setQuickLogOpen(false);
  }

  return (
    <div className={styles.shell}>
      <div className={styles.container}>
        {/* Top Greeting Header */}
        <header className={styles.topHeader}>
          <div>
            <div className={styles.eyebrow}>
              ことのは · {getJapaneseDateLabel()}
            </div>
            <h1 className={styles.greeting}>
              {activeTab === "today"
                ? getJapaneseGreeting()
                : activeTab === "watch"
                  ? "観る · Watch"
                  : activeTab === "mine"
                    ? "採る · Read & Mine"
                    : "鍛える · Studio"}
            </h1>
          </div>
          <div className={styles.streakPill} title="Recent active streak">
            <Flame size={14} />
            <span>{streakDays}d</span>
          </div>
        </header>

        {/* TODAY TAB */}
        {activeTab === "today" && (
          <>
            {/* Hero Immersion Ring */}
            <section className={styles.heroCard}>
              <div className={styles.ringWrap}>
                <svg width="112" height="112" viewBox="0 0 112 112" aria-hidden="true">
                  <circle
                    cx="56"
                    cy="56"
                    r={ringRadius}
                    fill="none"
                    stroke="var(--k-surface-soft)"
                    strokeWidth="10"
                  />
                  <circle
                    cx="56"
                    cy="56"
                    r={ringRadius}
                    fill="none"
                    stroke="var(--k-accent)"
                    strokeWidth="10"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    transform="rotate(-90 56 56)"
                    style={{ transition: "stroke-dashoffset 450ms cubic-bezier(0.22, 1, 0.36, 1)" }}
                  />
                </svg>
                <div className={styles.ringCenter}>
                  <span className={styles.ringValue}>{todayMinutes}m</span>
                  <span className={styles.ringUnit}>/ {dailyGoalMinutes}m</span>
                </div>
              </div>

              <div className={styles.heroMeta}>
                <div>
                  <div className={styles.eyebrow}>Total Immersion</div>
                  <div className={styles.heroTotalRow}>
                    <span className={styles.heroBigNumber}>{totalImmersionHours.toFixed(0)}h</span>
                    <span className={styles.cardSub}>{Math.round(goalProgress * 100)}% today</span>
                  </div>
                </div>
                <div className={styles.heroActions}>
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    onClick={() => {
                      haptic();
                      setQuickLogOpen(true);
                    }}
                  >
                    <Plus size={15} /> Log
                  </button>
                  <button type="button" className={styles.secondaryBtn} onClick={handleOpenShorts}>
                    <Film size={15} /> Shorts
                  </button>
                </div>
              </div>
            </section>

            {/* 14-Day Consistency Strip */}
            <section className={styles.card} style={{ padding: "14px 16px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span className={styles.eyebrow}>Last 14 Days</span>
                <span className={styles.cardSub}>
                  {dueVocabCount > 0 ? `${dueVocabCount} vocab due` : `${vocabDeck.length} words mined`}
                </span>
              </div>
              <div className={styles.heatmapGrid} aria-label="14-day immersion consistency">
                {heatmapDays.map((day) => {
                  const levelClass =
                    day.mins >= dailyGoalMinutes
                      ? styles.heatmapL3
                      : day.mins >= dailyGoalMinutes * 0.4
                        ? styles.heatmapL2
                        : day.mins >= 5
                          ? styles.heatmapL1
                          : "";
                  return (
                    <div
                      key={day.key}
                      className={`${styles.heatmapCell} ${levelClass}`}
                      title={`${day.key}: ${Math.round(day.mins)} min`}
                    />
                  );
                })}
              </div>
            </section>

            {/* Daily Tappable Sentence */}
            <section className={styles.card} style={{ display: "grid", gap: "12px" }}>
              <div className={styles.cardHeader} style={{ marginBottom: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <span className={`${styles.badge} ${styles.badgeAccent}`}>今日の一文</span>
                  <span className={`${styles.badge} ${styles.badgeIndigo}`}>{dailySentence.level}</span>
                </div>
                <div style={{ display: "flex", gap: "6px" }}>
                  <button
                    type="button"
                    className={styles.iconBtn}
                    style={{ width: "32px", height: "32px" }}
                    onClick={() => setShowTranslation((v) => !v)}
                    aria-label={showTranslation ? "Hide translation" : "Show translation"}
                  >
                    {showTranslation ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                  <button
                    type="button"
                    className={styles.iconBtn}
                    style={{ width: "32px", height: "32px" }}
                    onClick={() => {
                      haptic();
                      setShowTranslation(false);
                      setSentenceOffset((o) => o + 1);
                    }}
                    aria-label="Next sentence"
                  >
                    <RefreshCw size={14} />
                  </button>
                </div>
              </div>

              <TappableText
                text={dailySentence.text}
                savedWordsSet={savedWordsSet}
                activeWord={lookupState.word}
                onTapWord={(word, context) => {
                  haptic();
                  setLookupState({ word, context });
                }}
              />

              {showTranslation ? (
                <p
                  style={{
                    margin: 0,
                    fontSize: "13px",
                    lineHeight: 1.5,
                    color: "var(--k-text-soft)",
                    paddingTop: "8px",
                    borderTop: "1px solid var(--k-border)",
                  }}
                >
                  {dailySentence.translation}
                </p>
              ) : (
                <p className={styles.cardSub}>Tap any word for Hiragana &amp; English · eye icon for translation</p>
              )}
            </section>

            {/* 4-Metric Bento Grid */}
            <section className={styles.bentoGrid}>
              <button
                type="button"
                className={styles.bentoCard}
                onClick={() => {
                  haptic();
                  setActiveTab("watch");
                }}
              >
                <div className={styles.bentoTop}>
                  <span className={styles.bentoIcon} style={{ background: "rgba(234,179,8,0.16)", color: "#eab308" }}>
                    <Ear size={16} />
                  </span>
                  <span className={styles.bentoLabel}>Listening</span>
                </div>
                <div className={styles.bentoValue}>{Number(totals.listening || 0).toFixed(1)}h</div>
              </button>

              <button
                type="button"
                className={styles.bentoCard}
                onClick={() => {
                  haptic();
                  setActiveTab("mine");
                }}
              >
                <div className={styles.bentoTop}>
                  <span className={styles.bentoIcon} style={{ background: "rgba(59,130,246,0.16)", color: "#3b82f6" }}>
                    <BookOpen size={16} />
                  </span>
                  <span className={styles.bentoLabel}>Reading</span>
                </div>
                <div className={styles.bentoValue}>
                  {(Number(totals.reading || 0) / 1000000).toFixed(2)}M
                </div>
              </button>

              <button
                type="button"
                className={styles.bentoCard}
                onClick={() => {
                  haptic();
                  setActiveTab("studio");
                }}
              >
                <div className={styles.bentoTop}>
                  <span className={styles.bentoIcon} style={{ background: "rgba(239,68,68,0.16)", color: "#ef4444" }}>
                    <Mic2 size={16} />
                  </span>
                  <span className={styles.bentoLabel}>Shadowing</span>
                </div>
                <div className={styles.bentoValue}>{Number(totals.shadowing || 0).toFixed(1)}h</div>
              </button>

              <button
                type="button"
                className={styles.bentoCard}
                onClick={() => {
                  haptic();
                  setQuickLogMetric("gaming");
                  setQuickLogAmount("30");
                  setQuickLogOpen(true);
                }}
              >
                <div className={styles.bentoTop}>
                  <span className={styles.bentoIcon} style={{ background: "rgba(139,92,246,0.16)", color: "#8b5cf6" }}>
                    <Gamepad2 size={16} />
                  </span>
                  <span className={styles.bentoLabel}>Gaming</span>
                </div>
                <div className={styles.bentoValue}>{Number(totals.gaming || 0).toFixed(1)}h</div>
              </button>
            </section>
          </>
        )}

        {/* WATCH TAB */}
        {activeTab === "watch" && (
          <WatchTab
            onOpenShorts={handleOpenShorts}
            onBankListeningSeconds={(sec) => handleBankSeconds("listening", sec, "youtube_v2")}
            onNotify={notify}
          />
        )}

        {/* MINE TAB */}
        {activeTab === "mine" && (
          <MineTab
            vocabDeck={vocabDeck}
            savedWordsSet={savedWordsSet}
            activeWord={lookupState.word}
            onTapWord={(word, context) => {
              haptic();
              setLookupState({ word, context });
            }}
            onReviewCard={(cardId, rating) => {
              haptic();
              setVocabDeck(reviewVocabCard(userId, cardId, rating));
            }}
            onDeleteCard={(cardId) => {
              setVocabDeck(removeVocabCard(userId, cardId));
            }}
            onLogReadingWords={(words, note) => {
              void logMetric({ metric: "reading", amount: words, source: "kotonoha_reader", note });
            }}
            onNotify={notify}
          />
        )}

        {/* STUDIO TAB */}
        {activeTab === "studio" && (
          <StudioTab
            userId={userId}
            totals={totals}
            onBankShadowingSeconds={(sec) => handleBankSeconds("shadowing", sec, "kotonoha_shadowing")}
            onBankWritingWords={(words) => {
              void logMetric({ metric: "writing", amount: words, source: "kotonoha_journal" });
            }}
            onNotify={notify}
          />
        )}
      </div>

      {/* Tap-to-Define Dictionary Bottom Sheet */}
      <WordLookupSheet
        word={lookupState.word}
        contextSentence={lookupState.context}
        savedWordsSet={savedWordsSet}
        onSaveWord={(entry) => {
          haptic();
          setVocabDeck(upsertVocabCard(userId, entry));
          notify(`Mined 「${entry.word}」 to deck`);
        }}
        onClose={() => setLookupState({ word: "", context: "" })}
      />

      {/* Quick-Log Bottom Sheet */}
      {quickLogOpen && (
        <div className={styles.sheetBackdrop} onClick={() => setQuickLogOpen(false)}>
          <form className={styles.sheet} onClick={(e) => e.stopPropagation()} onSubmit={handleQuickLogSubmit}>
            <div className={styles.sheetHandle} />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 className={styles.cardTitle}>Quick Log Immersion</h3>
              <button type="button" className={styles.iconBtn} onClick={() => setQuickLogOpen(false)}>
                <X size={18} />
              </button>
            </div>

            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              {[
                { key: "listening", label: "Listening (min)" },
                { key: "reading", label: "Reading (words)" },
                { key: "shadowing", label: "Shadowing (min)" },
                { key: "gaming", label: "Gaming (min)" },
                { key: "writing", label: "Writing (words)" },
              ].map((m) => (
                <button
                  key={m.key}
                  type="button"
                  className={quickLogMetric === m.key ? styles.primaryBtn : styles.secondaryBtn}
                  style={{ padding: "7px 11px", fontSize: "12px" }}
                  onClick={() => {
                    setQuickLogMetric(m.key);
                    setQuickLogAmount(m.key === "reading" ? "1000" : m.key === "writing" ? "100" : "30");
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div style={{ display: "flex", gap: "8px" }}>
              {(quickLogMetric === "reading"
                ? ["500", "1000", "2500", "5000"]
                : quickLogMetric === "writing"
                  ? ["50", "100", "250", "500"]
                  : ["15", "30", "45", "60"]
              ).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={quickLogAmount === preset ? styles.primaryBtn : styles.secondaryBtn}
                  style={{ flex: 1, padding: "9px 6px", fontSize: "13px" }}
                  onClick={() => setQuickLogAmount(preset)}
                >
                  +{preset}
                </button>
              ))}
            </div>

            <input
              type="number"
              inputMode="decimal"
              className={styles.input}
              value={quickLogAmount}
              onChange={(e) => setQuickLogAmount(e.target.value)}
              placeholder="Custom amount"
            />

            <button type="submit" className={styles.primaryBtn} style={{ width: "100%", padding: "13px" }}>
              Save to Immersion Log
            </button>
          </form>
        </div>
      )}

      {/* Account & App Switcher Sheet */}
      {accountOpen && (
        <div className={styles.sheetBackdrop} onClick={() => setAccountOpen(false)}>
          <div className={styles.sheet} onClick={(e) => e.stopPropagation()}>
            <div className={styles.sheetHandle} />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div className={styles.eyebrow}>Account &amp; App</div>
                <h3 className={styles.cardTitle} style={{ marginTop: "2px" }}>
                  {authUser?.email || "Signed in"}
                </h3>
              </div>
              <button type="button" className={styles.iconBtn} onClick={() => setAccountOpen(false)}>
                <X size={18} />
              </button>
            </div>

            {/* Switch back to Classic Dashboard */}
            <button
              type="button"
              className={styles.primaryBtn}
              style={{ width: "100%", padding: "13px 16px" }}
              onClick={handleSwitchToClassic}
            >
              <ArrowLeftRight size={16} /> Switch to Classic Dashboard
            </button>

            {/* Daily Goal Picker */}
            <div style={{ display: "grid", gap: "8px" }}>
              <div className={styles.eyebrow}>Daily Immersion Goal</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "6px" }}>
                {[30, 60, 90, 120].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    className={dailyGoalMinutes === mins ? styles.primaryBtn : styles.secondaryBtn}
                    style={{ padding: "9px 6px", fontSize: "13px" }}
                    onClick={() => {
                      setDailyGoalMinutes(mins);
                      saveDailyGoalMinutes(userId, mins);
                      notify(`Daily goal set to ${mins}m`);
                    }}
                  >
                    {mins}m
                  </button>
                ))}
              </div>
            </div>

            <button type="button" className={styles.listRow} onClick={toggleTheme}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "10px", fontWeight: 700, fontSize: "14px" }}>
                {isDarkMode ? <Moon size={16} /> : <Sun size={16} />}
                {isDarkMode ? "Dark Mode" : "Light Mode"}
              </span>
              <span className={styles.badge}>{isDarkMode ? "ON" : "OFF"}</span>
            </button>

            <button
              type="button"
              className={styles.listRow}
              onClick={() => {
                setAccountOpen(false);
                void forceReconnectYoutube?.();
              }}
            >
              <span style={{ fontWeight: 700, fontSize: "14px" }}>Reconnect YouTube</span>
              <span className={`${styles.badge} ${youtubeConnected ? styles.badgeEmerald : ""}`}>
                {youtubeConnected ? "Connected" : "Connect"}
              </span>
            </button>

            <button
              type="button"
              className={styles.listRow}
              onClick={async () => {
                await supabase.auth.signOut();
                setAccountOpen(false);
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "10px", fontWeight: 700, fontSize: "14px", color: "var(--k-accent)" }}>
                <LogOut size={16} /> Sign out
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Full-Screen Shorts Feed */}
      <ShortsFeed
        ref={shortsFeedRef}
        open={shortsOpen}
        userId={userId}
        onClose={() => setShortsOpen(false)}
        onBankTime={(completedSeconds) => {
          handleBankSeconds("listening", completedSeconds, "shorts");
          notify(`Banked ${Math.max(1, Math.round(completedSeconds / 60))}m from Shorts`);
        }}
      />

      {/* Toast */}
      {toast ? <div className={styles.toast} role="status">{toast}</div> : null}

      {/* iPhone-PWA-Safe Bottom Navigation Bar */}
      <nav className={styles.bottomBar} aria-label="Primary navigation">
        {[
          { key: "today", label: "Today", icon: Home },
          { key: "watch", label: "Watch", icon: Film },
          { key: "mine", label: "Mine", icon: BookOpen },
          { key: "studio", label: "Studio", icon: Sparkles },
        ].map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              className={`${styles.navBtn} ${active ? styles.navBtnActive : ""}`}
              onClick={() => {
                haptic();
                setActiveTab(item.key);
              }}
              aria-current={active ? "page" : undefined}
            >
              <Icon size={21} strokeWidth={active ? 2.4 : 1.9} />
              <span className={styles.navLabel}>{item.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          className={`${styles.navBtn} ${accountOpen ? styles.navBtnActive : ""}`}
          onClick={() => {
            haptic();
            setAccountOpen(true);
          }}
          aria-label="Account and app switcher"
        >
          <UserCircle2 size={21} strokeWidth={accountOpen ? 2.4 : 1.9} />
          <span className={styles.navLabel}>Account</span>
        </button>
      </nav>
    </div>
  );
}
