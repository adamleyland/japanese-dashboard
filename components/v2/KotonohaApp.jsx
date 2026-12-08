"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Clock,
  Compass,
  Ear,
  Film,
  Flame,
  Gamepad2,
  LogOut,
  Mic2,
  Moon,
  PenLine,
  Plus,
  Sun,
  Target,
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
  saveDailyGoalMinutes,
  upsertVocabCard,
  writeLocalJson,
} from "@/lib/kotonohaSrs";
import { WordLookupSheet } from "./TappableText";
import CircuitFlow from "./CircuitFlow";
import WatchTab from "./WatchTab";
import SushiGame from "./SushiGame";
import { KaitenNavIcon, KotonohaLogo } from "./KotonohaBrand";
import KotonohaGaming from "./KotonohaGaming";
import MetricHistorySheet from "./MetricHistorySheet";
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
  const [historyMetric, setHistoryMetric] = useState("");
  const [historyRefreshToken, setHistoryRefreshToken] = useState(0);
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
        setHistoryRefreshToken((t) => t + 1);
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

  const openHistoryFor = useCallback(
    (metric) => {
      haptic();
      setHistoryMetric(metric);
    },
    [haptic],
  );

  const getMetricTotalDisplay = useCallback(
    (metric) => {
      if (metric === "listening") return `${Number(totals.listening || 0).toFixed(1)}h`;
      if (metric === "reading") return `${(Number(totals.reading || 0) / 1000000).toFixed(2)}M words`;
      if (metric === "shadowing") return `${Number(totals.shadowing || 0).toFixed(1)}h`;
      if (metric === "writing") return `${Math.round(Number(totals.writing || 0)).toLocaleString()} words`;
      if (metric === "gaming") {
        const hrs = gamingTotals.totalHours > 0 ? gamingTotals.totalHours : Number(totals.gaming || 0);
        return `${hrs.toFixed(1)}h`;
      }
      return "";
    },
    [gamingTotals.totalHours, totals.gaming, totals.listening, totals.reading, totals.shadowing, totals.writing],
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

  const [renderAnchorMs] = useState(() => Date.now());

  const heatmapDays = useMemo(() => {
    const days = [];
    for (let i = 13; i >= 0; i -= 1) {
      const d = new Date(renderAnchorMs - i * 24 * 60 * 60 * 1000);
      const key = getLocalDayKey(d);
      days.push({ key, mins: dailyActivity.get(key) || 0 });
    }
    return days;
  }, [dailyActivity, renderAnchorMs]);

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
        {/* Branded Digital-Blocky Header */}
        <header className={styles.topHeader}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
            <KotonohaLogo size={36} />
            <div style={{ minWidth: 0 }}>
              <div className={styles.eyebrow}>KOTONOHA · {getJapaneseDateLabel()}</div>
              <h1 className={styles.greeting}>
                {activeTab === "circuit"
                  ? getJapaneseGreeting()
                  : activeTab === "watch"
                    ? "観る"
                    : activeTab === "play"
                      ? "回転ことば"
                      : "記録"}
              </h1>
            </div>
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
              <section className={styles.dashboardHero} aria-label="Today's immersion summary">
                <div className={styles.dashboardRingCol}>
                  <div className={styles.ringMiniWrap}>
                    <svg width="58" height="58" viewBox="0 0 58 58" aria-hidden="true">
                      <circle cx="29" cy="29" r={miniRadius} fill="none" stroke="var(--k-surface-soft)" strokeWidth="6" />
                      <circle
                        cx="29"
                        cy="29"
                        r={miniRadius}
                        fill="none"
                        stroke={goalProgress >= 1 ? "var(--k-emerald)" : "var(--k-accent)"}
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
                  <div style={{ minWidth: 0 }}>
                    <div className={styles.dashboardStatLabel}>Today</div>
                    <div style={{ fontSize: "13px", fontWeight: 800, color: "var(--k-text)" }}>
                      {todayMinutes} / {dailyGoalMinutes}m
                    </div>
                  </div>
                </div>

                <div className={styles.dashboardStatsGrid}>
                  <div className={styles.dashboardStatCell}>
                    <span className={styles.dashboardStatVal} style={{ color: completedStages.size === 4 ? "var(--k-emerald)" : "var(--k-accent)" }}>
                      {completedStages.size}/4
                    </span>
                    <span className={styles.dashboardStatLabel}>Circuit</span>
                  </div>
                  <div className={styles.dashboardStatCell}>
                    <span className={styles.dashboardStatVal}>{totalImmersionHours.toFixed(0)}h</span>
                    <span className={styles.dashboardStatLabel}>Total</span>
                  </div>
                  <button
                    type="button"
                    className={styles.dashboardLogBtn}
                    onClick={() => openQuickLogFor("listening")}
                    aria-label="Quick log"
                  >
                    <Plus size={15} />
                    <span>Log</span>
                  </button>
                </div>
              </section>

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
                onBankRecallWords={(words, note) => {
                  void logMetric({ metric: "reading", amount: words, source: "sushi_recall", note });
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

          {/* TAB 3: 回転ことば (KAITEN KOTOBA GAME + CAREER STATS) */}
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
                showCareerStats
                onBankReadingWords={(words, note) => {
                  void logMetric({ metric: "reading", amount: words, source: "sushi_game", note });
                }}
                onNotify={notify}
              />
            </motion.div>
          )}

          {/* TAB 4: 記録 (PROGRESS — TAP ANY CARD FOR LOG HISTORY + COVER-ART GAMING LIBRARY) */}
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

              {/* Tap-to-View Logs Metric Bento */}
              <section className={styles.bentoGrid}>
                <button type="button" className={styles.bentoCard} onClick={() => openHistoryFor("listening")}>
                  <div className={styles.bentoTop}>
                    <span className={styles.bentoIcon} style={{ background: "rgba(234,179,8,0.16)", color: "#eab308" }}>
                      <Ear size={16} />
                    </span>
                    <span className={styles.bentoLabel} style={{ display: "inline-flex", alignItems: "center", gap: "2px" }}>
                      Listening <ChevronRight size={13} />
                    </span>
                  </div>
                  <div className={styles.bentoValue}>{listeningHrs.toFixed(1)}h</div>
                  <div className={styles.cardSub} style={{ fontSize: "11px" }}>Tap for history logs</div>
                </button>

                <button type="button" className={styles.bentoCard} onClick={() => openHistoryFor("reading")}>
                  <div className={styles.bentoTop}>
                    <span className={styles.bentoIcon} style={{ background: "rgba(59,130,246,0.16)", color: "#3b82f6" }}>
                      <BookOpen size={16} />
                    </span>
                    <span className={styles.bentoLabel} style={{ display: "inline-flex", alignItems: "center", gap: "2px" }}>
                      Reading <ChevronRight size={13} />
                    </span>
                  </div>
                  <div className={styles.bentoValue}>{(Number(totals.reading || 0) / 1000000).toFixed(2)}M</div>
                  <div className={styles.cardSub} style={{ fontSize: "11px" }}>Tap for history logs</div>
                </button>

                <button type="button" className={styles.bentoCard} onClick={() => openHistoryFor("shadowing")}>
                  <div className={styles.bentoTop}>
                    <span className={styles.bentoIcon} style={{ background: "rgba(239,68,68,0.16)", color: "#ef4444" }}>
                      <Mic2 size={16} />
                    </span>
                    <span className={styles.bentoLabel} style={{ display: "inline-flex", alignItems: "center", gap: "2px" }}>
                      Shadowing <ChevronRight size={13} />
                    </span>
                  </div>
                  <div className={styles.bentoValue}>{shadowingHrs.toFixed(1)}h</div>
                  <div className={styles.cardSub} style={{ fontSize: "11px" }}>Tap for history logs</div>
                </button>

                <button type="button" className={styles.bentoCard} onClick={() => openHistoryFor("writing")}>
                  <div className={styles.bentoTop}>
                    <span className={styles.bentoIcon} style={{ background: "rgba(16,185,129,0.16)", color: "#10b981" }}>
                      <PenLine size={16} />
                    </span>
                    <span className={styles.bentoLabel} style={{ display: "inline-flex", alignItems: "center", gap: "2px" }}>
                      Writing <ChevronRight size={13} />
                    </span>
                  </div>
                  <div className={styles.bentoValue}>{Math.round(Number(totals.writing || 0)).toLocaleString()}w</div>
                  <div className={styles.cardSub} style={{ fontSize: "11px" }}>Tap for history logs</div>
                </button>
              </section>

              {/* Kotonoha Cover-Art Gaming Library + Achievements */}
              <KotonohaGaming
                gamingHrs={gamingHrs}
                gamingData={gamingData}
                gamingTotals={gamingTotals}
                onOpenLogs={() => openHistoryFor("gaming")}
                onQuickLog={() => openQuickLogFor("gaming")}
                haptic={haptic}
              />

              {/* Immersion Balance (tap any bar row to view history logs!) */}
              <section className={styles.card} style={{ display: "grid", gap: "12px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <h3 className={styles.cardTitle}>
                    <TrendingUp size={16} color="var(--k-indigo)" /> Immersion Balance
                  </h3>
                  <span className={styles.cardSub} style={{ fontSize: "11px" }}>Tap row for logs</span>
                </div>

                <div style={{ display: "grid", gap: "10px" }}>
                  {breakdown.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => openHistoryFor(item.key)}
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

      {/* Stat Session Log History Sheet */}
      <MetricHistorySheet
        metric={historyMetric}
        totalDisplay={getMetricTotalDisplay(historyMetric)}
        userId={userId}
        refreshToken={historyRefreshToken}
        onQuickLog={(metric) => {
          setHistoryMetric("");
          openQuickLogFor(metric);
        }}
        onClose={() => setHistoryMetric("")}
      />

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
          { key: "play", label: "KaitenKotoba", customIcon: true },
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
              {item.customIcon ? (
                <KaitenNavIcon size={22} active={active} />
              ) : (
                <Icon size={22} strokeWidth={active ? 2.4 : 1.85} />
              )}
              <span className={styles.navLabel}>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
