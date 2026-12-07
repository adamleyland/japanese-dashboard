"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  Compass,
  Ear,
  Film,
  Flame,
  Gamepad2,
  Library,
  LogOut,
  Mic2,
  Moon,
  PenLine,
  Plus,
  Search,
  Sparkles,
  Sun,
  Target,
  Trash2,
  TrendingUp,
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
import useGamingData from "@/hooks/useGamingData";
import useGamingTotals from "@/hooks/useGamingTotals";
import ShortsFeed from "@/components/features/listening/shorts/ShortsFeed";
import {
  readDailyGoalMinutes,
  readLocalJson,
  readVocabDeck,
  removeVocabCard,
  reviewVocabCard,
  saveDailyGoalMinutes,
  upsertVocabCard,
  writeLocalJson,
} from "@/lib/kotonohaSrs";
import { WordLookupSheet } from "./TappableText";
import CircuitFlow from "./CircuitFlow";
import WatchTab from "./WatchTab";
import SushiGame from "./SushiGame";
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
  const [authResolved, setAuthResolved] = useState(false);
  const [activeTab, setActiveTab] = useState("circuit"); // "circuit" | "watch" | "play" | "progress"
  const [accountOpen, setAccountOpen] = useState(false);
  const [gamingSheetOpen, setGamingSheetOpen] = useState(false);
  const [quickLogOpen, setQuickLogOpen] = useState(false);
  const [quickLogMetric, setQuickLogMetric] = useState("listening");
  const [quickLogAmount, setQuickLogAmount] = useState("30");
  const [shortsOpen, setShortsOpen] = useState(false);
  const shortsFeedRef = useRef(null);

  const [totals, setTotals] = useState(createEmptyTrackingTotals);
  const [todayMinutes, setTodayMinutes] = useState(0);
  const [dailyActivity, setDailyActivity] = useState(() => new Map());
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState(60);
  const [completedStages, setCompletedStages] = useState(() => new Set());

  const [lookupState, setLookupState] = useState({ word: "", context: "" });
  const [dictQuery, setDictQuery] = useState("");
  const [vocabDeck, setVocabDeck] = useState([]);
  const [toast, setToast] = useState("");
  const toastTimerRef = useRef(null);

  const userId = authUser?.id || "";
  const todayKey = getLocalDayKey();
  const circuitStorageKey = `kotonoha_circuit_v1:${userId || "local"}:${todayKey}`;

  // Pull REAL Gaming data & hours (Steam + Xbox + Local games), matching Classic!
  const gamingData = useGamingData({ authUserId: userId, authResolved });
  const gamingTotals = useGamingTotals(gamingData.games);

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

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(APP_UI_MODE_KEY, "v2");
    }
    let active = true;
    getSafeAuthUser().then((user) => {
      if (active) {
        setAuthUser(user);
        setAuthResolved(true);
      }
    });
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) {
        setAuthUser(session?.user || null);
        setAuthResolved(true);
      }
    });
    return () => {
      active = false;
      subscription?.subscription?.unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    setVocabDeck(readVocabDeck(userId));
    setDailyGoalMinutes(readDailyGoalMinutes(userId));
    const savedStages = readLocalJson(circuitStorageKey, []);
    setCompletedStages(new Set(Array.isArray(savedStages) ? savedStages : []));
  }, [circuitStorageKey, userId]);

  const markStageDone = useCallback(
    (stageKey) => {
      haptic();
      setCompletedStages((prev) => {
        const next = new Set(prev);
        next.add(stageKey);
        writeLocalJson(circuitStorageKey, [...next]);
        return next;
      });
    },
    [circuitStorageKey, haptic],
  );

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
  }, [todayKey, userId]);

  useEffect(() => {
    void refreshMetrics();
  }, [refreshMetrics]);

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
    [todayKey, userId],
  );

  const handleBankSeconds = useCallback(
    (metric, seconds, source = "stopwatch") => {
      const hours = Math.round((Number(seconds || 0) / 3600) * 1000) / 1000;
      if (hours <= 0) return;
      void logMetric({ metric, amount: hours, source });
    },
    [logMetric],
  );

  const openQuickLogFor = useCallback(
    (metric) => {
      haptic();
      setQuickLogMetric(metric);
      setQuickLogAmount(metric === "reading" ? "1000" : metric === "writing" ? "100" : "30");
      setQuickLogOpen(true);
    },
    [haptic],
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
    router.push("/classic");
  }, [haptic, router]);

  const savedWordsSet = useMemo(() => {
    const set = new Set();
    for (const card of vocabDeck) {
      if (card.word) set.add(card.word);
      if (card.reading) set.add(card.reading);
    }
    return set;
  }, [vocabDeck]);

  const heatmapDays = useMemo(() => {
    const days = [];
    for (let i = 13; i >= 0; i -= 1) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
      const key = getLocalDayKey(d);
      days.push({ key, mins: dailyActivity.get(key) || 0 });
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

  const listeningHrs = Number(totals.listening || 0);
  const readingHrs = Number(totals.reading || 0) / 10000;
  const shadowingHrs = Number(totals.shadowing || 0);
  // Real Gaming Hours: use synced Steam/Xbox/Local totalHours if available, else fallback to tracking_events
  const gamingHrs =
    gamingTotals.totalHours > 0 ? gamingTotals.totalHours : Number(totals.gaming || 0);
  const writingHrs = Number(totals.writing || 0) / 1500;
  const totalImmersionHours = listeningHrs + readingHrs + shadowingHrs + gamingHrs + writingHrs;

  const goalProgress = Math.min(1, todayMinutes / Math.max(1, dailyGoalMinutes));
  const miniRadius = 23;
  const miniCirc = 2 * Math.PI * miniRadius;
  const miniOffset = miniCirc * (1 - goalProgress);

  const breakdown = [
    { key: "listening", label: "Listening", value: `${listeningHrs.toFixed(1)}h`, pct: (listeningHrs / Math.max(0.1, totalImmersionHours)) * 100, color: "#eab308" },
    { key: "reading", label: "Reading", value: `${Math.round(Number(totals.reading || 0)).toLocaleString()}w`, pct: (readingHrs / Math.max(0.1, totalImmersionHours)) * 100, color: "#3b82f6" },
    { key: "gaming", label: "Gaming", value: `${gamingHrs.toFixed(1)}h`, pct: (gamingHrs / Math.max(0.1, totalImmersionHours)) * 100, color: "#8b5cf6" },
    { key: "shadowing", label: "Shadowing", value: `${shadowingHrs.toFixed(1)}h`, pct: (shadowingHrs / Math.max(0.1, totalImmersionHours)) * 100, color: "#ef4444" },
    { key: "writing", label: "Writing", value: `${Math.round(Number(totals.writing || 0)).toLocaleString()}w`, pct: (writingHrs / Math.max(0.1, totalImmersionHours)) * 100, color: "#10b981" },
  ];

  function handleQuickLogSubmit(e) {
    e.preventDefault();
    const numeric = Number(quickLogAmount);
    if (!Number.isFinite(numeric) || numeric <= 0) return;

    const isWordMetric = quickLogMetric === "reading" || quickLogMetric === "writing";
    const amount = isWordMetric ? Math.round(numeric) : Math.round((numeric / 60) * 1000) / 1000;
    void logMetric({ metric: quickLogMetric, amount, source: "kotonoha_quick_log" });
    notify(isWordMetric ? `Logged +${amount.toLocaleString()} words` : `Logged +${numeric}m`);
    setQuickLogOpen(false);
  }

  return (
    <div className={styles.shell}>
      <div className={styles.container}>
        {/* Minimal Japanese-First Header */}
        <header className={styles.topHeader}>
          <div>
            <div className={styles.eyebrow}>ことのは · {getJapaneseDateLabel()}</div>
            <h1 className={styles.greeting}>
              {activeTab === "circuit"
                ? getJapaneseGreeting()
                : activeTab === "watch"
                  ? "観る"
                  : activeTab === "play"
                    ? "遊ぶ"
                    : "記録"}
            </h1>
          </div>

          <div className={styles.headerRight}>
            <div className={styles.streakPill} title="Active streak">
              <Flame size={13} />
              <span>{streakDays}d</span>
            </div>
            <button
              type="button"
              className={styles.iconBtn}
              onClick={() => {
                haptic();
                setAccountOpen(true);
              }}
              aria-label="Account"
            >
              <UserCircle2 size={20} />
            </button>
          </div>
        </header>

        <AnimatePresence mode="wait">
          {/* TAB 1: 今日 (GUIDED DAILY CIRCUIT) */}
          {activeTab === "circuit" && (
            <motion.div
              key="tab-circuit"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              style={{ display: "grid", gap: "14px" }}
            >
              <div className={styles.ringStrip}>
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  <div className={styles.ringMiniWrap}>
                    <svg width="58" height="58" viewBox="0 0 58 58" aria-hidden="true">
                      <circle cx="29" cy="29" r={miniRadius} fill="none" stroke="var(--k-surface-soft)" strokeWidth="6" />
                      <circle
                        cx="29"
                        cy="29"
                        r={miniRadius}
                        fill="none"
                        stroke="var(--k-accent)"
                        strokeWidth="6"
                        strokeLinecap="round"
                        strokeDasharray={miniCirc}
                        strokeDashoffset={miniOffset}
                        transform="rotate(-90 29 29)"
                        style={{ transition: "stroke-dashoffset 400ms ease" }}
                      />
                    </svg>
                    <span className={styles.ringMiniValue}>{todayMinutes}m</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <span className={`${styles.badge} ${styles.badgeAccent}`}>
                      <CheckCircle2 size={12} /> {completedStages.size}/4
                    </span>
                    <span className={styles.badge}>
                      <Target size={12} /> {dailyGoalMinutes}m
                    </span>
                    <span className={styles.badge}>
                      <Clock size={12} /> {totalImmersionHours.toFixed(0)}h
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={() => openQuickLogFor("listening")}
                  aria-label="Quick log"
                >
                  <Plus size={18} />
                </button>
              </div>

              <CircuitFlow
                userId={userId}
                completedStages={completedStages}
                onMarkStageDone={markStageDone}
                vocabDeck={vocabDeck}
                savedWordsSet={savedWordsSet}
                activeWord={lookupState.word}
                onTapWord={(word, context) => {
                  haptic();
                  setLookupState({ word, context });
                }}
                onOpenShorts={handleOpenShorts}
                onBankListeningSeconds={(sec) => handleBankSeconds("listening", sec, "youtube_v2")}
                onBankShadowingSeconds={(sec) => handleBankSeconds("shadowing", sec, "kotonoha_shadowing")}
                onBankRecallSeconds={(sec) => {
                  handleBankSeconds("listening", sec, "sushi_recall");
                }}
                onLogReadingWords={(words, note) => {
                  void logMetric({ metric: "reading", amount: words, source: "kotonoha_reader", note });
                }}
                onBankWritingWords={(words) => {
                  void logMetric({ metric: "writing", amount: words, source: "kotonoha_journal" });
                }}
                onNotify={notify}
              />
            </motion.div>
          )}

          {/* TAB 2: 観る (WATCH) */}
          {activeTab === "watch" && (
            <motion.div
              key="tab-watch"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
            >
              <WatchTab
                onOpenShorts={handleOpenShorts}
                onBankListeningSeconds={(sec) => handleBankSeconds("listening", sec, "youtube_v2")}
                onNotify={notify}
              />
            </motion.div>
          )}

          {/* TAB 3: 遊ぶ (SUSHI GAME + QUICK DICTIONARY & SAVED WORDS) */}
          {activeTab === "play" && (
            <motion.div
              key="tab-play"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              style={{ display: "grid", gap: "14px" }}
            >
              <SushiGame
                userId={userId}
                vocabDeck={vocabDeck}
                onBankSeconds={(sec) => handleBankSeconds("listening", sec, "sushi_game")}
                onNotify={notify}
              />

              {/* Quick Dictionary Search */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const q = dictQuery.trim();
                  if (!q) return;
                  haptic();
                  setLookupState({ word: q, context: "" });
                }}
                style={{ display: "flex", gap: "8px" }}
              >
                <div style={{ position: "relative", flex: 1 }}>
                  <Search
                    size={16}
                    style={{
                      position: "absolute",
                      left: "13px",
                      top: "50%",
                      transform: "translateY(-50%)",
                      color: "var(--k-text-muted)",
                    }}
                  />
                  <input
                    type="text"
                    className={styles.input}
                    style={{ paddingLeft: "38px" }}
                    placeholder="Look up any Japanese or English word…"
                    value={dictQuery}
                    onChange={(e) => setDictQuery(e.target.value)}
                  />
                </div>
                <button type="submit" className={styles.primaryBtn}>Define</button>
              </form>

              {vocabDeck.length > 0 && (
                <section className={styles.card}>
                  <div className={styles.cardHeader}>
                    <h3 className={styles.cardTitle}>Saved Words ({vocabDeck.length})</h3>
                  </div>
                  <div className={styles.list}>
                    {vocabDeck.slice(0, 20).map((card) => (
                      <div key={card.id} className={styles.listRow} style={{ cursor: "default" }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: "15px", fontWeight: 800 }}>
                            {card.word}{" "}
                            {card.reading && card.reading !== card.word ? (
                              <span style={{ fontSize: "12px", fontWeight: 600, color: "var(--k-accent)" }}>
                                {card.reading}
                              </span>
                            ) : null}
                          </div>
                          <div className={styles.cardSub}>{card.meaning}</div>
                        </div>
                        <button
                          type="button"
                          className={styles.iconBtn}
                          style={{ width: "32px", height: "32px" }}
                          onClick={() => setVocabDeck(removeVocabCard(userId, card.id))}
                          aria-label="削除"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </motion.div>
          )}

          {/* TAB 4: 記録 (PROGRESS — TAP ANY CARD TO QUICK-LOG + REAL GAMING LIBRARY) */}
          {activeTab === "progress" && (
            <motion.div
              key="tab-progress"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              style={{ display: "grid", gap: "14px" }}
            >
              {/* 14-Day Heatmap */}
              <section className={styles.card}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <div className={styles.eyebrow}>Last 14 Days</div>
                    <div style={{ fontSize: "24px", fontWeight: 800, marginTop: "2px", fontVariantNumeric: "tabular-nums" }}>
                      {totalImmersionHours.toFixed(0)}h total
                    </div>
                  </div>
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    onClick={() => openQuickLogFor("listening")}
                  >
                    <Plus size={15} /> Log
                  </button>
                </div>
                <div className={styles.heatmapGrid}>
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
                        title={`${day.key}: ${Math.round(day.mins)}m`}
                      />
                    );
                  })}
                </div>
              </section>

              {/* Tap-to-Quick-Log Metric Bento */}
              <section className={styles.bentoGrid}>
                <button type="button" className={styles.bentoCard} onClick={() => openQuickLogFor("listening")}>
                  <div className={styles.bentoTop}>
                    <span className={styles.bentoIcon} style={{ background: "rgba(234,179,8,0.16)", color: "#eab308" }}>
                      <Ear size={16} />
                    </span>
                    <span className={styles.bentoLabel}>Listening</span>
                  </div>
                  <div className={styles.bentoValue}>{listeningHrs.toFixed(1)}h</div>
                </button>

                <button type="button" className={styles.bentoCard} onClick={() => openQuickLogFor("reading")}>
                  <div className={styles.bentoTop}>
                    <span className={styles.bentoIcon} style={{ background: "rgba(59,130,246,0.16)", color: "#3b82f6" }}>
                      <BookOpen size={16} />
                    </span>
                    <span className={styles.bentoLabel}>Reading</span>
                  </div>
                  <div className={styles.bentoValue}>{(Number(totals.reading || 0) / 1000000).toFixed(2)}M</div>
                </button>

                <button type="button" className={styles.bentoCard} onClick={() => openQuickLogFor("shadowing")}>
                  <div className={styles.bentoTop}>
                    <span className={styles.bentoIcon} style={{ background: "rgba(239,68,68,0.16)", color: "#ef4444" }}>
                      <Mic2 size={16} />
                    </span>
                    <span className={styles.bentoLabel}>Shadowing</span>
                  </div>
                  <div className={styles.bentoValue}>{shadowingHrs.toFixed(1)}h</div>
                </button>

                <button type="button" className={styles.bentoCard} onClick={() => openQuickLogFor("writing")}>
                  <div className={styles.bentoTop}>
                    <span className={styles.bentoIcon} style={{ background: "rgba(16,185,129,0.16)", color: "#10b981" }}>
                      <PenLine size={16} />
                    </span>
                    <span className={styles.bentoLabel}>Writing</span>
                  </div>
                  <div className={styles.bentoValue}>{Math.round(Number(totals.writing || 0)).toLocaleString()}w</div>
                </button>
              </section>

              {/* Real Gaming Card (Steam + Xbox + Local Games) */}
              <section className={styles.card} style={{ display: "grid", gap: "10px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span className={styles.bentoIcon} style={{ background: "rgba(139,92,246,0.16)", color: "#8b5cf6" }}>
                      <Gamepad2 size={17} />
                    </span>
                    <div>
                      <div style={{ fontSize: "14px", fontWeight: 800 }}>Gaming · {gamingHrs.toFixed(1)}h</div>
                      <div className={styles.cardSub}>
                        {gamingTotals.trackableGames?.length || gamingData.games?.length || 0} games
                      </div>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: "6px" }}>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      style={{ width: "34px", height: "34px" }}
                      onClick={() => {
                        haptic();
                        setGamingSheetOpen(true);
                      }}
                      aria-label="Game Library"
                    >
                      <Library size={16} />
                    </button>
                    <button
                      type="button"
                      className={styles.iconBtn}
                      style={{ width: "34px", height: "34px" }}
                      onClick={() => openQuickLogFor("gaming")}
                      aria-label="Log gaming time"
                    >
                      <Plus size={16} />
                    </button>
                  </div>
                </div>

                {gamingTotals.topGames?.length > 0 && (
                  <div className={styles.list}>
                    {gamingTotals.topGames.slice(0, 3).map((game) => (
                      <div key={game.id || game.name} className={styles.listRow} style={{ padding: "9px 12px", cursor: "default" }}>
                        <span style={{ fontSize: "13px", fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {game.name}
                        </span>
                        <span className={styles.badge} style={{ fontVariantNumeric: "tabular-nums" }}>
                          {((Number(game.playtimeMinutes || game.playtime_forever || 0)) / 60).toFixed(1)}h
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Immersion Balance (tap any bar row to quick-log!) */}
              <section className={styles.card} style={{ display: "grid", gap: "12px" }}>
                <h3 className={styles.cardTitle}>
                  <TrendingUp size={16} color="var(--k-indigo)" /> Immersion Balance
                </h3>

                <div style={{ display: "grid", gap: "10px" }}>
                  {breakdown.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => openQuickLogFor(item.key)}
                      style={{
                        border: "none",
                        background: "transparent",
                        padding: 0,
                        textAlign: "left",
                        cursor: "pointer",
                        display: "grid",
                        gap: "5px",
                        color: "var(--k-text)",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", fontWeight: 700 }}>
                        <span>{item.label}</span>
                        <span style={{ fontVariantNumeric: "tabular-nums", color: "var(--k-text-muted)" }}>{item.value}</span>
                      </div>
                      <div style={{ height: "7px", borderRadius: "999px", background: "var(--k-surface-soft)", overflow: "hidden" }}>
                        <div
                          style={{
                            height: "100%",
                            width: `${Math.max(3, Math.min(100, item.pct))}%`,
                            background: item.color,
                            borderRadius: "999px",
                          }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Spring-Animated Tap-to-Define Dictionary Sheet */}
      <WordLookupSheet
        word={lookupState.word}
        contextSentence={lookupState.context}
        savedWordsSet={savedWordsSet}
        onSaveWord={(entry) => {
          haptic();
          setVocabDeck(upsertVocabCard(userId, entry));
          notify(`「${entry.word}」を保存しました`);
        }}
        onClose={() => setLookupState({ word: "", context: "" })}
      />

      {/* Gaming Library Sheet */}
      <AnimatePresence>
        {gamingSheetOpen ? (
          <motion.div
            key="gaming-backdrop"
            className={styles.sheetBackdrop}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => setGamingSheetOpen(false)}
          >
            <motion.div
              key="gaming-sheet"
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
                  <Gamepad2 size={17} color="#8b5cf6" /> Game Library ({gamingHrs.toFixed(1)}h)
                </h3>
                <button type="button" className={styles.iconBtn} onClick={() => setGamingSheetOpen(false)}>
                  <X size={18} />
                </button>
              </div>
              <div className={styles.list}>
                {(gamingTotals.trackableGames?.length ? gamingTotals.trackableGames : gamingData.games || [])
                  .slice()
                  .sort((a, b) => Number(b.playtimeMinutes || 0) - Number(a.playtimeMinutes || 0))
                  .slice(0, 40)
                  .map((game) => (
                    <div key={game.id || game.name} className={styles.listRow} style={{ cursor: "default" }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: "14px", fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {game.name}
                        </div>
                        <div className={styles.cardSub}>{game.platform || game.source || "Game"}</div>
                      </div>
                      <span className={styles.badge} style={{ fontVariantNumeric: "tabular-nums" }}>
                        {(Number(game.playtimeMinutes || 0) / 60).toFixed(1)}h
                      </span>
                    </div>
                  ))}
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Spring-Animated Quick-Log Sheet */}
      <AnimatePresence>
        {quickLogOpen ? (
          <motion.div
            key="quicklog-backdrop"
            className={styles.sheetBackdrop}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => setQuickLogOpen(false)}
          >
            <motion.form
              key="quicklog-sheet"
              className={styles.sheet}
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 420, damping: 36 }}
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleQuickLogSubmit}
            >
              <div className={styles.sheetHandle} />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <h3 className={styles.cardTitle}>Quick Log</h3>
                <button type="button" className={styles.iconBtn} onClick={() => setQuickLogOpen(false)}>
                  <X size={18} />
                </button>
              </div>

              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                {[
                  { key: "listening", icon: Ear, unit: "m" },
                  { key: "reading", icon: BookOpen, unit: "w" },
                  { key: "shadowing", icon: Mic2, unit: "m" },
                  { key: "gaming", icon: Gamepad2, unit: "m" },
                  { key: "writing", icon: PenLine, unit: "w" },
                ].map((m) => {
                  const Icon = m.icon;
                  return (
                    <button
                      key={m.key}
                      type="button"
                      className={quickLogMetric === m.key ? styles.primaryBtn : styles.secondaryBtn}
                      style={{ padding: "8px 11px", fontSize: "12px" }}
                      onClick={() => {
                        setQuickLogMetric(m.key);
                        setQuickLogAmount(m.key === "reading" ? "1000" : m.key === "writing" ? "100" : "30");
                      }}
                      aria-label={m.key}
                    >
                      <Icon size={15} /> {m.unit}
                    </button>
                  );
                })}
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
                Save
              </button>
            </motion.form>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Spring-Animated Account & App Switcher Sheet */}
      <AnimatePresence>
        {accountOpen ? (
          <motion.div
            key="account-backdrop"
            className={styles.sheetBackdrop}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => setAccountOpen(false)}
          >
            <motion.div
              key="account-sheet"
              className={styles.sheet}
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 420, damping: 36 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className={styles.sheetHandle} />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div className={styles.eyebrow}>Account</div>
                  <h3 className={styles.cardTitle} style={{ marginTop: "2px" }}>
                    {authUser?.email || "Signed in"}
                  </h3>
                </div>
                <button type="button" className={styles.iconBtn} onClick={() => setAccountOpen(false)}>
                  <X size={18} />
                </button>
              </div>

              <button
                type="button"
                className={styles.primaryBtn}
                style={{ width: "100%", padding: "13px 16px" }}
                onClick={handleSwitchToClassic}
              >
                <ArrowLeftRight size={16} /> Switch to Classic Dashboard
              </button>

              <div style={{ display: "grid", gap: "8px" }}>
                <div className={styles.eyebrow}>Daily Goal</div>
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
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Full-Screen Shorts Feed */}
      <ShortsFeed
        ref={shortsFeedRef}
        open={shortsOpen}
        userId={userId}
        onClose={() => setShortsOpen(false)}
        onBankTime={(completedSeconds) => {
          handleBankSeconds("listening", completedSeconds, "shorts");
          notify(`ショート +${Math.max(1, Math.round(completedSeconds / 60))}分 記録`);
        }}
      />

      {/* Animated Toast */}
      <AnimatePresence>
        {toast ? (
          <motion.div
            key="kotonoha-toast"
            className={styles.toast}
            role="status"
            initial={{ opacity: 0, y: -12, x: "-50%" }}
            animate={{ opacity: 1, y: 0, x: "-50%" }}
            exit={{ opacity: 0, y: -12, x: "-50%" }}
            transition={{ type: "spring", stiffness: 450, damping: 32 }}
          >
            {toast}
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* iPhone-PWA-Safe 4-Tab Bottom Bar */}
      <nav className={styles.bottomBar} aria-label="Primary navigation">
        {[
          { key: "circuit", label: "Circuit", icon: Compass },
          { key: "watch", label: "Watch", icon: Film },
          { key: "play", label: "Sushi", icon: Sparkles },
          { key: "progress", label: "Progress", icon: BarChart3 },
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
              <Icon size={22} strokeWidth={active ? 2.4 : 1.85} />
              <span className={styles.navLabel}>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
