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
  Clapperboard,
  Clock,
  Cloud,
  Compass,
  Ear,
  Film,
  Flame,
  Gamepad2,
  LogOut,
  MessageSquareText,
  Mic2,
  Moon,
  PenLine,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Target,
  TrendingUp,
  Trophy,
  UserCircle2,
  X,
} from "lucide-react";
import { hapticBank, hapticBoss, hapticSuccess, hapticTap } from "@/lib/haptics";
import { playCircuitCompleteFanfare } from "@/lib/sushiAudio";
import {
  DEFAULT_CIRCUIT_SETTINGS,
  readCircuitSettings,
  saveCircuitSettings,
} from "@/lib/circuitSettings";
import {
  fetchKotonohaLearningCloud,
  isValidSupabaseUserId,
  mergeJournalEntries,
  mergeReadStoryHistory,
  mergeStringSets,
  mergeVocabDecks,
  resetKaitenCloudSave,
  subscribeToKotonohaCloudSync,
  syncKotonohaLearningCloud,
} from "@/lib/kaitenCloudSync";
import { supabase } from "@/lib/supabase";
import { getSafeAuthUser } from "@/lib/auth";
import {
  addTrackingEvent,
  createEmptyTrackingTotals,
  fetchTrackingTotalsWithSource,
  fetchDashboardReadingWords,
  flushPendingTrackingEvents,
  getPendingTrackingTotals,
  reduceTrackingEvent,
} from "@/lib/trackingEvents";
import { useTheme } from "@/components/providers/ThemeProvider";
import { useYoutubeSession } from "@/hooks/useYoutubeSession";
import useGamingData from "@/hooks/useGamingData";
import useGamingTotals from "@/hooks/useGamingTotals";
import ShortsFeed from "@/components/features/listening/shorts/ShortsFeed";
import {
  getKotonohaStorageKeys,
  readDailyGoalMinutes,
  readJournalEntries,
  readLocalJson,
  readVocabDeck,
  saveDailyGoalMinutes,
  upsertVocabCard,
  writeLocalJson,
} from "@/lib/kotonohaSrs";
import { DEFAULT_FEED_ACCOUNTS } from "@/data/japaneseFeedDefaults";
import { SelectionLookupPill, WordLookupSheet } from "./TappableText";
import CircuitFlow from "./CircuitFlow";
import JapaneseFeed from "./JapaneseFeed";
import WatchTab from "./WatchTab";
import BookLibraryReader from "./BookLibraryReader";
import SushiGame from "./SushiGame";
import MovieTracker from "./MovieTracker";
import { KaitenNavIcon, KotonohaLogo } from "./KotonohaBrand";
import KotonohaGaming from "./KotonohaGaming";
import MetricHistorySheet from "./MetricHistorySheet";
import StudyAchievements from "./StudyAchievements";
import useLingQStats from "@/hooks/useLingQStats";
import styles from "./Kotonoha.module.css";

const APP_UI_MODE_KEY = "jp_app_ui_mode";
const EMPTY_STAGES = new Set();
const EMPTY_TODAY_BREAKDOWN = {
  kaitenWords: 0,
  articlesRead: 0,
  latestArticleTitle: "",
  readingWords: 0,
  youtubeVideos: 0,
  listeningMinutes: 0,
  outputMinutes: 0,
  journalWords: 0,
};

function readCircuitStages(key) {
  const stages = readLocalJson(key, []);
  return Array.isArray(stages) ? stages : [];
}

function readCircuitListenProgress(key, dayKey) {
  const saved = readLocalJson(key, null);
  if (!saved || typeof saved !== "object" || saved.date !== dayKey) return null;
  return {
    date: dayKey,
    seconds: Math.max(0, Math.floor(Number(saved.seconds || 0))),
    updatedAt: Number(saved.updatedAt || 0),
    resetAt: Number(saved.resetAt || 0),
  };
}

function mergeLocalAndRemoteCircuitListen(localProg, remoteProg, dayKey) {
  const a = localProg && localProg.date === dayKey ? localProg : null;
  const b = remoteProg && remoteProg.date === dayKey ? remoteProg : null;
  if (!a) return b;
  if (!b) return a;
  const resetA = Number(a.resetAt || 0);
  const resetB = Number(b.resetAt || 0);
  const updatedA = Number(a.updatedAt || 0);
  const updatedB = Number(b.updatedAt || 0);
  if (resetA > resetB && resetA >= updatedB) return a;
  if (resetB > resetA && resetB >= updatedA) return b;
  return {
    date: dayKey,
    seconds: Math.max(0, Math.floor(Number(a.seconds || 0)), Math.floor(Number(b.seconds || 0))),
    updatedAt: Math.max(updatedA, updatedB),
    resetAt: Math.max(resetA, resetB),
  };
}

function getLocalDayKey(dateInput = new Date()) {
  const d = new Date(dateInput);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function KotonohaApp() {
  const router = useRouter();
  const { isDarkMode, toggleTheme } = useTheme();
  const { youtubeConnected, forceReconnectYoutube } = useYoutubeSession();

  const [authUser, setAuthUser] = useState(null);
  const [authResolved, setAuthResolved] = useState(false);
  const [activeTab, setActiveTab] = useState("circuit"); // "circuit" | "watch" | "play" | "progress"
  const lingqStats = useLingQStats({ enabled: Boolean(authUser?.id) });
  const [accountOpen, setAccountOpen] = useState(false);
  const [historyMetric, setHistoryMetric] = useState("");
  const [historyRefreshToken, setHistoryRefreshToken] = useState(0);
  const [quickLogOpen, setQuickLogOpen] = useState(false);
  const [quickLogMetric, setQuickLogMetric] = useState("listening");
  const [quickLogAmount, setQuickLogAmount] = useState("30");
  const [circuitSettingsOpen, setCircuitSettingsOpen] = useState(false);
  const [circuitSettings, setCircuitSettings] = useState(DEFAULT_CIRCUIT_SETTINGS);
  const [readerLevel, setReaderLevel] = useState("N2");
  const [shortsOpen, setShortsOpen] = useState(false);
  const shortsFeedRef = useRef(null);

  const [totals, setTotals] = useState(createEmptyTrackingTotals);
  const [totalsReady, setTotalsReady] = useState(false);
  const [achievementsOpen, setAchievementsOpen] = useState(false);
  const [todayMinutes, setTodayMinutes] = useState(0);
  const [todayBreakdown, setTodayBreakdown] = useState(EMPTY_TODAY_BREAKDOWN);
  const [circuitCelebrateOpen, setCircuitCelebrateOpen] = useState(false);
  const [circuitCelebratedState, setCircuitCelebratedState] = useState(null);
  const [circuitListenProgress, setCircuitListenProgress] = useState(null);
  const [dailyActivity, setDailyActivity] = useState(() => new Map());
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState(60);
  const [circuitProgress, setCircuitProgress] = useState(null);

  const [lookupState, setLookupState] = useState({ word: "", context: "" });
  const [vocabDeck, setVocabDeck] = useState([]);
  const [clearedVoiceQuests, setClearedVoiceQuests] = useState([]);
  const [voiceSettings, setVoiceSettings] = useState(null);
  const [syncedDailyStory, setSyncedDailyStory] = useState(null);
  const [feedSubTab, setFeedSubTab] = useState("videos"); // "videos" | "timeline"
  const [feedSlideDir, setFeedSlideDir] = useState(1);
  const feedSwipeStartRef = useRef(null);
  const [feedAccounts, setFeedAccounts] = useState(DEFAULT_FEED_ACCOUNTS);
  const [feedIncludeLiveJp, setFeedIncludeLiveJp] = useState(true);
  const [watchedMovies, setWatchedMovies] = useState([]);
  const [cloudSyncStatus, setCloudSyncStatus] = useState("idle"); // "idle" | "syncing" | "synced" | "live"
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [confirmKaitenReset, setConfirmKaitenReset] = useState(false);
  const [resettingKaiten, setResettingKaiten] = useState(false);
  const [toast, setToast] = useState("");
  const toastTimerRef = useRef(null);

  const userId = authUser?.id || "";
  const [dashboardReadingWords, setDashboardReadingWords] = useState(null);
  const [readingTotalsError, setReadingTotalsError] = useState(false);
  const [readingRefreshToken, setReadingRefreshToken] = useState(0);
  const viewingProgress = activeTab === "progress";
  useEffect(() => {
    setReadingTotalsError(false);
    if (!userId) return;
    let active = true;
    fetchDashboardReadingWords(userId).then(words => {
      if (active) setDashboardReadingWords(words);
    }).catch(() => {
      if (active) setReadingTotalsError(true);
    });
    return () => { active = false; };
  }, [viewingProgress, readingRefreshToken, userId]);
  const combinedReadingWords = lingqStats.hasStats && dashboardReadingWords !== null
    ? lingqStats.totalWordsRead + dashboardReadingWords
    : null;
  const [todayKey, setTodayKey] = useState(getLocalDayKey);
  const circuitStorageKey = `kotonoha_circuit_v2:${userId || "local"}:${todayKey}`;
  const circuitCelebratedKey = `kotonoha_circuit_celebrated_v1:${userId || "local"}:${todayKey}`;
  const circuitListenKey = `kotonoha_circuit_listen_v1:${userId || "local"}`;
  const completedStages = circuitProgress?.key === circuitStorageKey ? circuitProgress.stages : EMPTY_STAGES;
  const circuitCelebratedToday =
    circuitCelebratedState?.key === circuitCelebratedKey ? Boolean(circuitCelebratedState.celebrated) : false;

  useEffect(() => {
    let timer;
    const checkDay = () => {
      window.clearTimeout(timer);
      const now = new Date();
      const day = getLocalDayKey(now);
      if (day !== todayKey) {
        setTodayKey(day);
        setTodayMinutes(0);
        setTodayBreakdown(EMPTY_TODAY_BREAKDOWN);
        setCircuitCelebrateOpen(false);
        setCircuitCelebratedState(null);
        setCircuitListenProgress(null);
        return;
      }
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = window.setTimeout(checkDay, midnight.getTime() - now.getTime());
    };
    checkDay();
    document.addEventListener("visibilitychange", checkDay);
    window.addEventListener("focus", checkDay);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", checkDay);
      window.removeEventListener("focus", checkDay);
    };
  }, [todayKey]);

  // Pull REAL Gaming data & hours (Steam + Xbox + Local games), matching Classic!
  const gamingData = useGamingData({ authUserId: userId, authResolved });
  const gamingTotals = useGamingTotals(gamingData.games);

  const haptic = useCallback(() => {
    hapticTap();
  }, []);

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

  const lastCloudSyncRef = useRef(0);
  const realtimeRefreshTimerRef = useRef(null);

  const applyRemoteProfile = useCallback(
    (p) => {
      if (!p || typeof p !== "object" || todayKey !== getLocalDayKey()) return;
      const localDeck = readVocabDeck(userId);
      const localCircuit = readCircuitSettings(userId);
      const localStages = readCircuitStages(circuitStorageKey);
      const localJournal = readJournalEntries(userId);
      const readHistoryKey = `kotonoha_read_history_v1:${userId || "local"}`;
      const localReadHistory = readLocalJson(readHistoryKey, []);
      const localClearedQuests = readLocalJson("kotonoha_voice_quests_cleared_v1", []);

      if (Array.isArray(p.vocabDeck) && p.vocabDeck.length) {
        const merged = mergeVocabDecks(localDeck, p.vocabDeck);
        writeLocalJson(`kotonoha_vocab_v1:${userId || "local"}`, merged);
        setVocabDeck(merged);
      }
      if (p.circuitSettings && typeof p.circuitSettings === "object") {
        const mergedSettings = saveCircuitSettings(userId, { ...localCircuit, ...p.circuitSettings });
        setCircuitSettings(mergedSettings);
      }
      if (Number(p.dailyGoalMinutes) > 0) {
        saveDailyGoalMinutes(userId, Number(p.dailyGoalMinutes));
        setDailyGoalMinutes(Number(p.dailyGoalMinutes));
      }
      if (["N3", "N2", "N1"].includes(p.readerLevel)) {
        writeLocalJson(`kotonoha_reader_level_v1:${userId || "local"}`, p.readerLevel);
        setReaderLevel(p.readerLevel);
      }
      if (p.dailyCircuitV2?.date === todayKey && Array.isArray(p.dailyCircuitV2.stages)) {
        setCircuitProgress((prev) => {
          const currentStages = prev?.key === circuitStorageKey ? prev.stages : EMPTY_STAGES;
          const mergedSet = new Set([...currentStages, ...localStages, ...p.dailyCircuitV2.stages]);
          writeLocalJson(circuitStorageKey, [...mergedSet]);
          return { key: circuitStorageKey, stages: mergedSet };
        });
        if (p.dailyCircuitV2.celebrated) {
          writeLocalJson(circuitCelebratedKey, true);
          setCircuitCelebratedState({ key: circuitCelebratedKey, celebrated: true });
        }
      }
      if (p.circuitListenProgress?.date === todayKey) {
        const localListen = readCircuitListenProgress(circuitListenKey, todayKey);
        const mergedListen = mergeLocalAndRemoteCircuitListen(localListen, p.circuitListenProgress, todayKey);
        if (mergedListen) {
          writeLocalJson(circuitListenKey, mergedListen);
          setCircuitListenProgress(mergedListen);
        }
      }
      // Cross-device Voice Quests cleared (union across all 24 scenarios!)
      if (Array.isArray(p.clearedVoiceQuests)) {
        const mergedQuests = mergeStringSets(localClearedQuests, p.clearedVoiceQuests);
        writeLocalJson("kotonoha_voice_quests_cleared_v1", mergedQuests);
        setClearedVoiceQuests(mergedQuests);
      }
      // Cross-device Voice Speaking Level & Engine preferences
      if (p.voiceSettings && typeof p.voiceSettings === "object") {
        setVoiceSettings(p.voiceSettings);
      }
      // Cross-device Journal entries
      if (Array.isArray(p.journalEntries) && p.journalEntries.length) {
        const mergedJournal = mergeJournalEntries(localJournal, p.journalEntries);
        const { journal } = getKotonohaStorageKeys(userId);
        writeLocalJson(journal, mergedJournal);
      }
      // Cross-device Reading anti-repeat history & today's article
      if (Array.isArray(p.readStoryHistory) && p.readStoryHistory.length) {
        const mergedHistory = mergeReadStoryHistory(localReadHistory, p.readStoryHistory);
        writeLocalJson(readHistoryKey, mergedHistory);
      }
      if (p.dailyStory && p.dailyStory.day === todayKey && p.dailyStory.story?.paragraphs?.length) {
        setSyncedDailyStory(p.dailyStory);
      }
      if (Array.isArray(p.feedAccounts)) {
        writeLocalJson(`kotonoha_feed_accounts_v1:${userId || "local"}`, p.feedAccounts);
        setFeedAccounts(p.feedAccounts.length > 0 ? p.feedAccounts : DEFAULT_FEED_ACCOUNTS);
      }
      if (typeof p.feedIncludeLiveJp === "boolean") {
        writeLocalJson(`kotonoha_feed_live_jp_v1:${userId || "local"}`, p.feedIncludeLiveJp);
        setFeedIncludeLiveJp(p.feedIncludeLiveJp);
      }
      if (Array.isArray(p.watchedMovies)) {
        writeLocalJson(`kotonoha_watched_movies_v1:${userId || "local"}`, p.watchedMovies);
        setWatchedMovies(p.watchedMovies);
      }
      setLastSyncedAt(new Date());
    },
    [circuitCelebratedKey, circuitListenKey, circuitStorageKey, todayKey, userId],
  );

  const syncCloudProfile = useCallback(async () => {
    if (!isValidSupabaseUserId(userId)) return;
    setCloudSyncStatus((prev) => (prev === "live" ? "live" : "syncing"));

    const localDeck = readVocabDeck(userId);
    const localStages = readCircuitStages(circuitStorageKey);
    const localCelebrated = Boolean(readLocalJson(circuitCelebratedKey, false));
    const localListen = readCircuitListenProgress(circuitListenKey, todayKey);
    const localJournal = readJournalEntries(userId);
    const localClearedQuests = readLocalJson("kotonoha_voice_quests_cleared_v1", []);
    const readHistoryKey = `kotonoha_read_history_v1:${userId || "local"}`;
    const localReadHistory = readLocalJson(readHistoryKey, []);

    const res = await fetchKotonohaLearningCloud(userId);
    if (todayKey !== getLocalDayKey()) return;
    if (res.status === "ok" && res.profile) {
      applyRemoteProfile(res.profile);

      // Push back any newer local-only items not yet present in cloud (seamless upgrade & offline recovery!)
      const p = res.profile;
      const seedPatch = {};
      if (localStages.length > 0 || localCelebrated) {
        const remoteTodayStages = p.dailyCircuitV2?.date === todayKey && Array.isArray(p.dailyCircuitV2.stages) ? p.dailyCircuitV2.stages : [];
        const remoteCelebrated = p.dailyCircuitV2?.date === todayKey && Boolean(p.dailyCircuitV2.celebrated);
        if (localStages.some((s) => !remoteTodayStages.includes(s)) || (localCelebrated && !remoteCelebrated)) {
          seedPatch.dailyCircuitV2 = {
            date: todayKey,
            stages: [...new Set([...remoteTodayStages, ...localStages])],
            ...(localCelebrated || remoteCelebrated ? { celebrated: true } : {}),
          };
        }
      }
      if (localListen) {
        const remoteListen = p.circuitListenProgress?.date === todayKey ? p.circuitListenProgress : null;
        const mergedListen = mergeLocalAndRemoteCircuitListen(localListen, remoteListen, todayKey);
        if (
          mergedListen &&
          (!remoteListen ||
            mergedListen.seconds !== Number(remoteListen.seconds || 0) ||
            mergedListen.resetAt !== Number(remoteListen.resetAt || 0))
        ) {
          seedPatch.circuitListenProgress = mergedListen;
        }
      }
      if (Array.isArray(localClearedQuests) && localClearedQuests.length > 0) {
        const remoteQuests = Array.isArray(p.clearedVoiceQuests) ? p.clearedVoiceQuests : [];
        if (localClearedQuests.some((id) => !remoteQuests.includes(id))) {
          seedPatch.clearedVoiceQuests = mergeStringSets(localClearedQuests, remoteQuests);
        }
      }
      if (localJournal.length > 0) {
        const remoteIds = new Set((Array.isArray(p.journalEntries) ? p.journalEntries : []).map((e) => e?.id));
        if (localJournal.some((e) => e?.id && !remoteIds.has(e.id))) {
          seedPatch.journalEntries = localJournal;
        }
      }
      if (localDeck.length > 0) {
        const remoteWords = new Set((Array.isArray(p.vocabDeck) ? p.vocabDeck : []).map((c) => c?.word));
        if (localDeck.some((c) => c?.word && !remoteWords.has(c.word))) {
          seedPatch.vocabDeck = localDeck;
        }
      }
      if (Array.isArray(localReadHistory) && localReadHistory.length > 0) {
        const remoteTitles = new Set((Array.isArray(p.readStoryHistory) ? p.readStoryHistory : []).map((h) => h?.title));
        if (localReadHistory.some((h) => h?.title && !remoteTitles.has(h.title))) {
          seedPatch.readStoryHistory = localReadHistory;
        }
      }
      if (Object.keys(seedPatch).length > 0) {
        void syncKotonohaLearningCloud(userId, seedPatch);
      }
      setCloudSyncStatus((prev) => (prev === "live" ? "live" : "synced"));
    } else if (res.status === "empty") {
      // First-time cloud seed for this user account
      const initialSeed = {
        vocabDeck: localDeck,
        circuitSettings: readCircuitSettings(userId),
        dailyGoalMinutes: readDailyGoalMinutes(userId),
        readerLevel: readLocalJson(`kotonoha_reader_level_v1:${userId || "local"}`, "N2") || "N2",
        clearedVoiceQuests: Array.isArray(localClearedQuests) ? localClearedQuests : [],
        journalEntries: localJournal,
        readStoryHistory: Array.isArray(localReadHistory) ? localReadHistory : [],
        ...(localStages.length > 0 || localCelebrated
          ? {
              dailyCircuitV2: {
                date: todayKey,
                stages: [...new Set(localStages)],
                ...(localCelebrated ? { celebrated: true } : {}),
              },
            }
          : {}),
        ...(localListen ? { circuitListenProgress: localListen } : {}),
      };
      const up = await syncKotonohaLearningCloud(userId, initialSeed);
      if (up.status === "ok") {
        setLastSyncedAt(new Date());
        setCloudSyncStatus((prev) => (prev === "live" ? "live" : "synced"));
      }
    }
  }, [applyRemoteProfile, circuitCelebratedKey, circuitListenKey, circuitStorageKey, todayKey, userId]);

  useEffect(() => {
    const localDeck = readVocabDeck(userId);
    const localGoal = readDailyGoalMinutes(userId);
    const localCircuit = readCircuitSettings(userId);
    const localLevel = readLocalJson(`kotonoha_reader_level_v1:${userId || "local"}`, "N2") || "N2";
    const localCleared = readLocalJson("kotonoha_voice_quests_cleared_v1", []);
    const localFeedAccounts = readLocalJson(`kotonoha_feed_accounts_v1:${userId || "local"}`, null);
    const localFeedLive = readLocalJson(`kotonoha_feed_live_jp_v1:${userId || "local"}`, true);
    const localWatchedMovies = readLocalJson(`kotonoha_watched_movies_v1:${userId || "local"}`, []);
    setVocabDeck(localDeck);
    setDailyGoalMinutes(localGoal);
    setCircuitSettings(localCircuit);
    setReaderLevel(localLevel);
    setClearedVoiceQuests(Array.isArray(localCleared) ? localCleared : []);
    setFeedAccounts(Array.isArray(localFeedAccounts) && localFeedAccounts.length > 0 ? localFeedAccounts : DEFAULT_FEED_ACCOUNTS);
    setFeedIncludeLiveJp(typeof localFeedLive === "boolean" ? localFeedLive : true);
    setWatchedMovies(Array.isArray(localWatchedMovies) ? localWatchedMovies : []);
    setCircuitProgress({ key: circuitStorageKey, stages: new Set(readCircuitStages(circuitStorageKey)) });
    setCircuitCelebratedState({
      key: circuitCelebratedKey,
      celebrated: Boolean(readLocalJson(circuitCelebratedKey, false)),
    });
    setCircuitListenProgress(readCircuitListenProgress(circuitListenKey, todayKey));

    if (isValidSupabaseUserId(userId)) {
      void flushPendingTrackingEvents(userId).catch(() => {});
    }
    void syncCloudProfile();
  }, [circuitCelebratedKey, circuitListenKey, circuitStorageKey, syncCloudProfile, todayKey, userId]);

  const updateCircuitSetting = useCallback(
    (patch) => {
      hapticTap();
      setCircuitSettings((prev) => {
        const next = saveCircuitSettings(userId, { ...prev, ...patch });
        void syncKotonohaLearningCloud(userId, { circuitSettings: next });
        return next;
      });
    },
    [userId],
  );

  const handleChangeReaderLevel = useCallback(
    (nextLevel) => {
      if (!["N3", "N2", "N1"].includes(nextLevel)) return;
      setReaderLevel(nextLevel);
      writeLocalJson(`kotonoha_reader_level_v1:${userId || "local"}`, nextLevel);
      void syncKotonohaLearningCloud(userId, { readerLevel: nextLevel });
    },
    [userId],
  );

  const openCircuitCelebration = useCallback(() => {
    const alreadyCelebrated =
      circuitCelebratedToday || Boolean(readLocalJson(circuitCelebratedKey, false));
    if (alreadyCelebrated) return;

    writeLocalJson(circuitCelebratedKey, true);
    setCircuitCelebratedState({ key: circuitCelebratedKey, celebrated: true });
    if (isValidSupabaseUserId(userId)) {
      const stagesArr = [...new Set([...readCircuitStages(circuitStorageKey), ...completedStages, "output"])];
      void syncKotonohaLearningCloud(userId, {
        dailyCircuitV2: { date: todayKey, stages: stagesArr, celebrated: true },
      });
    }

    // Refresh live KaitenKotoba today word count straight from local save before opening
    const kaitenLocal = readLocalJson(`kotonoha_sushi_rpg_v2:${userId || "local"}`, null);
    const localDailyServed =
      kaitenLocal?.dailyDate === todayKey ? Math.max(0, Number(kaitenLocal?.dailyServed || 0)) : 0;
    const readHistory = readLocalJson(`kotonoha_read_history_v1:${userId || "local"}`, []);
    const todayHistoryItem = Array.isArray(readHistory)
      ? readHistory.find((item) => item?.day === todayKey && item?.title)
      : null;

    setTodayBreakdown((prev) => ({
      ...prev,
      kaitenWords: Math.max(prev.kaitenWords, localDailyServed),
      latestArticleTitle: prev.latestArticleTitle || todayHistoryItem?.title || syncedDailyStory?.story?.title || "",
    }));

    playCircuitCompleteFanfare();
    hapticBoss();
    setCircuitCelebrateOpen(true);
  }, [circuitCelebratedKey, circuitCelebratedToday, circuitStorageKey, completedStages, syncedDailyStory, todayKey, userId]);

  const handlePersistCircuitListen = useCallback(
    ({ seconds, isReset = false, syncCloud = true } = {}) => {
      if (todayKey !== getLocalDayKey()) return;
      const safeSec = Math.max(0, Math.floor(Number(seconds || 0)));
      const now = Date.now();
      const prevLocal = readCircuitListenProgress(circuitListenKey, todayKey);
      const nextProgress = {
        date: todayKey,
        seconds: safeSec,
        updatedAt: now,
        resetAt: isReset ? now : Number(prevLocal?.resetAt || 0),
      };
      writeLocalJson(circuitListenKey, nextProgress);
      setCircuitListenProgress(nextProgress);
      if (syncCloud && isValidSupabaseUserId(userId)) {
        void syncKotonohaLearningCloud(userId, {
          circuitListenProgress: nextProgress,
        });
      }
    },
    [circuitListenKey, todayKey, userId],
  );

  const markStageDone = useCallback(
    (stageKey) => {
      if (todayKey !== getLocalDayKey()) return;
      hapticSuccess();
      setCircuitProgress((prev) => {
        const next = new Set(prev?.key === circuitStorageKey ? prev.stages : readCircuitStages(circuitStorageKey));
        next.add(stageKey);
        const stagesArr = [...next];
        writeLocalJson(circuitStorageKey, stagesArr);
        if (isValidSupabaseUserId(userId)) {
          void syncKotonohaLearningCloud(userId, {
            dailyCircuitV2: { date: todayKey, stages: stagesArr },
          });
        }
        return { key: circuitStorageKey, stages: next };
      });
    },
    [circuitStorageKey, todayKey, userId],
  );

  const refreshMetrics = useCallback(async () => {
    if (!userId) return;
    try {
      const [{ totals: serverTotals }, recentRes] = await Promise.all([
        fetchTrackingTotalsWithSource(userId),
        supabase
          .from("tracking_events")
          .select("metric, amount, unit, source, note, created_at")
          .eq("user_id", userId)
          .gte("created_at", new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString())
          .order("created_at", { ascending: false })
          .limit(2000),
      ]);

      if (todayKey !== getLocalDayKey()) return;

      const pending = getPendingTrackingTotals(userId);
      setTotals({
        listening: Number(serverTotals?.listening || 0) + Number(pending?.listening || 0),
        reading: Number(serverTotals?.reading || 0) + Number(pending?.reading || 0),
        shadowing: Number(serverTotals?.shadowing || 0) + Number(pending?.shadowing || 0),
        writing: Number(serverTotals?.writing || 0) + Number(pending?.writing || 0),
        gaming: Number(serverTotals?.gaming || 0) + Number(pending?.gaming || 0),
      });
      setTotalsReady(true);

      const byDay = new Map();
      let minsToday = 0;
      let todayKaitenWords = 0;
      let todayArticlesRead = 0;
      let todayLatestArticleTitle = "";
      let todayReadingWords = 0;
      let todayYoutubeVideos = 0;
      let todayListeningMins = 0;
      let todayOutputMins = 0;
      let todayJournalWords = 0;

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
        if (key === todayKey) {
          minsToday += minutes;
          const src = String(row.source || "").toLowerCase();
          if (src === "sushi_recall" || src === "sushi_game") {
            todayKaitenWords += Math.round(amt);
          } else if (src === "kotonoha_reader") {
            todayArticlesRead += 1;
            todayReadingWords += Math.round(amt);
            if (!todayLatestArticleTitle && row.note) {
              todayLatestArticleTitle = String(row.note).trim();
            }
          } else if (src === "youtube_v2" || src === "shorts" || row.metric === "listening") {
            if (src === "youtube_v2" || src === "shorts") todayYoutubeVideos += 1;
            todayListeningMins += minutes;
          } else if (
            src === "kotonoha_shadowing" ||
            src === "kotonoha_journal" ||
            row.metric === "shadowing" ||
            row.metric === "writing"
          ) {
            if (row.metric === "shadowing") todayOutputMins += minutes;
            if (row.metric === "writing") todayJournalWords += Math.round(amt);
          }
        }
      }

      const kaitenLocal = readLocalJson(`kotonoha_sushi_rpg_v2:${userId || "local"}`, null);
      const localDailyServed =
        kaitenLocal?.dailyDate === todayKey ? Math.max(0, Number(kaitenLocal?.dailyServed || 0)) : 0;

      setDailyActivity(byDay);
      setTodayMinutes(Math.round(minsToday));
      setTodayBreakdown({
        kaitenWords: Math.max(todayKaitenWords, localDailyServed),
        articlesRead: todayArticlesRead,
        latestArticleTitle: todayLatestArticleTitle,
        readingWords: todayReadingWords,
        youtubeVideos: todayYoutubeVideos,
        listeningMinutes: Math.round(todayListeningMins),
        outputMinutes: Math.round(todayOutputMins),
        journalWords: todayJournalWords,
      });

    } catch (err) {
      console.error("[Kotonoha] Failed to load metrics", err);
    }
  }, [todayKey, userId]);

  useEffect(() => {
    void refreshMetrics();
  }, [refreshMetrics]);

  // Live cross-device Supabase Realtime subscription (updates Desktop <-> iPhone within ~1s!)
  useEffect(() => {
    if (!isValidSupabaseUserId(userId)) return undefined;
    const unsubscribe = subscribeToKotonohaCloudSync(userId, {
      onSaveChange: (row) => {
        if (row?.save_data?.kotonohaProfile) {
          applyRemoteProfile(row.save_data.kotonohaProfile);
        }
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("kotonoha:cloud-save-updated", { detail: row }));
        }
      },
      onTrackingChange: (row) => {
        if (row?.metric === "reading") setReadingRefreshToken((token) => token + 1);
        window.clearTimeout(realtimeRefreshTimerRef.current);
        realtimeRefreshTimerRef.current = window.setTimeout(() => {
          void refreshMetrics();
          setHistoryRefreshToken((t) => t + 1);
          setLastSyncedAt(new Date());
        }, 350);
      },
      onStatus: (status) => {
        if (status === "SUBSCRIBED") {
          setCloudSyncStatus("live");
        }
      },
    });
    return () => {
      window.clearTimeout(realtimeRefreshTimerRef.current);
      unsubscribe();
    };
  }, [applyRemoteProfile, refreshMetrics, userId]);

  // Auto-sync on app resume / tab focus / network reconnect so circuit ticks, minutes, quests & vocab stay seamless!
  useEffect(() => {
    if (!userId) return undefined;
    const handleResume = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const now = Date.now();
      if (now - lastCloudSyncRef.current < 3000) return;
      lastCloudSyncRef.current = now;
      void flushPendingTrackingEvents(userId).catch(() => {});
      void syncCloudProfile();
      void refreshMetrics();
    };
    document.addEventListener("visibilitychange", handleResume);
    window.addEventListener("focus", handleResume);
    window.addEventListener("online", handleResume);
    return () => {
      document.removeEventListener("visibilitychange", handleResume);
      window.removeEventListener("focus", handleResume);
      window.removeEventListener("online", handleResume);
    };
  }, [refreshMetrics, syncCloudProfile, userId]);

  const handleManualSyncNow = useCallback(async () => {
    hapticTap();
    if (!isValidSupabaseUserId(userId)) {
      notify("Sign in to sync across devices");
      return;
    }
    setCloudSyncStatus("syncing");
    try {
      await flushPendingTrackingEvents(userId).catch(() => {});
      await Promise.all([syncCloudProfile(), refreshMetrics()]);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("kotonoha:force-sync"));
      }
      setLastSyncedAt(new Date());
      setCloudSyncStatus("live");
      hapticSuccess();
      notify("Synced across devices");
    } catch {
      setCloudSyncStatus("synced");
      notify("Sync finished");
    }
  }, [notify, refreshMetrics, syncCloudProfile, userId]);

  const handleCloudQuestCleared = useCallback(
    (nextClearedList) => {
      setClearedVoiceQuests(nextClearedList);
      if (isValidSupabaseUserId(userId)) {
        void syncKotonohaLearningCloud(userId, { clearedVoiceQuests: nextClearedList });
      }
    },
    [userId],
  );

  const handleCloudVoiceSettings = useCallback(
    (nextSettings) => {
      setVoiceSettings(nextSettings);
      if (isValidSupabaseUserId(userId)) {
        void syncKotonohaLearningCloud(userId, { voiceSettings: nextSettings });
      }
    },
    [userId],
  );

  const handleCloudVoiceScore = useCallback(
    (scoreEntry) => {
      if (!scoreEntry || !isValidSupabaseUserId(userId)) return;
      void syncKotonohaLearningCloud(userId, { voiceScoreHistory: [scoreEntry] });
    },
    [userId],
  );

  const handleCloudDailyStory = useCallback(
    (patch) => {
      if (patch?.dailyStory) setSyncedDailyStory(patch.dailyStory);
      if (isValidSupabaseUserId(userId)) {
        void syncKotonohaLearningCloud(userId, patch);
      }
    },
    [userId],
  );

  const handleCloudJournalEntries = useCallback(
    (entries) => {
      if (!Array.isArray(entries) || !isValidSupabaseUserId(userId)) return;
      void syncKotonohaLearningCloud(userId, { journalEntries: entries });
    },
    [userId],
  );

  const handleUpdateFeedAccounts = useCallback(
    (nextAccounts) => {
      const safe = Array.isArray(nextAccounts) ? nextAccounts : DEFAULT_FEED_ACCOUNTS;
      setFeedAccounts(safe);
      writeLocalJson(`kotonoha_feed_accounts_v1:${userId || "local"}`, safe);
      if (isValidSupabaseUserId(userId)) {
        void syncKotonohaLearningCloud(userId, { feedAccounts: safe });
      }
    },
    [userId],
  );

  const handleToggleFeedLiveJp = useCallback(
    (nextVal) => {
      const boolVal = Boolean(nextVal);
      setFeedIncludeLiveJp(boolVal);
      writeLocalJson(`kotonoha_feed_live_jp_v1:${userId || "local"}`, boolVal);
      if (isValidSupabaseUserId(userId)) {
        void syncKotonohaLearningCloud(userId, { feedIncludeLiveJp: boolVal });
      }
    },
    [userId],
  );

  const handleUpdateWatchedMovies = useCallback(
    (nextMovies) => {
      const safe = Array.isArray(nextMovies) ? nextMovies : [];
      setWatchedMovies(safe);
      writeLocalJson(`kotonoha_watched_movies_v1:${userId || "local"}`, safe);
      if (isValidSupabaseUserId(userId)) {
        void syncKotonohaLearningCloud(userId, { watchedMovies: safe });
      }
    },
    [userId],
  );

  const logMetric = useCallback(
    async ({ metric, amount, source = "manual", note = "" }) => {
      if (!amount || !Number.isFinite(amount)) return;
      if (amount > 0) hapticBank();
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
      if (addedMinutes > 0 && todayKey === getLocalDayKey()) {
        setTodayMinutes((prev) => prev + Math.round(addedMinutes));
        setDailyActivity((prev) => {
          const next = new Map(prev);
          next.set(todayKey, (next.get(todayKey) || 0) + addedMinutes);
          return next;
        });
        const src = String(source || "").toLowerCase();
        setTodayBreakdown((prev) => ({
          ...prev,
          kaitenWords:
            src === "sushi_recall" || src === "sushi_game" ? prev.kaitenWords + Math.round(amount) : prev.kaitenWords,
          articlesRead: src === "kotonoha_reader" ? prev.articlesRead + 1 : prev.articlesRead,
          latestArticleTitle: src === "kotonoha_reader" && note ? String(note).trim() : prev.latestArticleTitle,
          readingWords: src === "kotonoha_reader" ? prev.readingWords + Math.round(amount) : prev.readingWords,
          youtubeVideos: src === "youtube_v2" || src === "shorts" ? prev.youtubeVideos + 1 : prev.youtubeVideos,
          listeningMinutes:
            metric === "listening" ? prev.listeningMinutes + Math.round(addedMinutes) : prev.listeningMinutes,
          outputMinutes:
            metric === "shadowing" ? prev.outputMinutes + Math.round(addedMinutes) : prev.outputMinutes,
          journalWords: metric === "writing" ? prev.journalWords + Math.round(amount) : prev.journalWords,
        }));
      }

      try {
        const meta = {
          userId: userId || undefined,
          kind: amount < 0 ? "adjustment" : "session",
          source,
          note,
        };
        const persisted =
          amount < 0
            ? await reduceTrackingEvent(metric, Math.abs(amount), meta)
            : await addTrackingEvent(metric, amount, meta);
        setHistoryRefreshToken((t) => t + 1);
        if (metric === "reading") setReadingRefreshToken((token) => token + 1);
        if (persisted && userId) {
          void refreshMetrics();
        }
      } catch (err) {
        console.error("[Kotonoha] Failed to persist tracking event", err);
      }
    },
    [refreshMetrics, todayKey, userId],
  );

  const handleBankSeconds = useCallback(
    (metric, seconds, source = "stopwatch") => {
      const hours = Math.round((Number(seconds || 0) / 3600) * 10000) / 10000;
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
      if (metric === "reading") return combinedReadingWords === null ? "—" : `${combinedReadingWords.toLocaleString()} words`;
      if (metric === "shadowing") return `${Number(totals.shadowing || 0).toFixed(1)}h`;
      if (metric === "writing") return `${Math.round(Number(totals.writing || 0)).toLocaleString()} words`;
      if (metric === "gaming") {
        const hrs = gamingTotals.totalCount > 0 ? gamingTotals.totalHours : Number(totals.gaming || 0);
        return `${hrs.toFixed(1)}h`;
      }
      return "";
    },
    [combinedReadingWords, gamingTotals.totalCount, gamingTotals.totalHours, totals.gaming, totals.listening, totals.shadowing, totals.writing],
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
    for (let i = 0; i < 365; i += 1) {
      const key = getLocalDayKey(new Date(renderAnchorMs - i * 24 * 60 * 60 * 1000));
      const mins = dailyActivity.get(key) || 0;
      if (mins >= 5) count += 1;
      else if (i > 0) break;
    }
    return count;
  }, [dailyActivity, renderAnchorMs]);

  const listeningHrs = Number(totals.listening || 0);
  const readingHrs = (combinedReadingWords ?? totals.reading ?? 0) / 10000;
  const shadowingHrs = Number(totals.shadowing || 0);
  // Real Gaming Hours: use synced Steam/Xbox/Steam Deck totalHours whenever synced games exist (so excluding all games shows 0.0h)
  const gamingHrs =
    gamingTotals.totalCount > 0 ? gamingTotals.totalHours : Number(totals.gaming || 0);
  const writingHrs = Number(totals.writing || 0) / 1500;
  const totalImmersionHours = listeningHrs + readingHrs + shadowingHrs + gamingHrs + writingHrs;

  const lastSyncedLiveTotalsRef = useRef("");
  useEffect(() => {
    if (!isValidSupabaseUserId(userId) || !totalsReady) return;
    const hasLiveGaming = gamingTotals.totalCount > 0 && Number.isFinite(gamingTotals.totalHours);
    const hasLiveReading = combinedReadingWords !== null && Number.isFinite(combinedReadingWords);
    if (!hasLiveGaming && !hasLiveReading) return;

    const payload = {
      gamingHours: hasLiveGaming ? Math.round(gamingTotals.totalHours * 100) / 100 : null,
      readingWords: hasLiveReading ? Math.round(combinedReadingWords) : null,
      lingqWords: lingqStats.hasStats && Number.isFinite(Number(lingqStats.wordsRead)) ? Math.round(Number(lingqStats.wordsRead)) : null,
      immersionHours: Math.round(totalImmersionHours * 100) / 100,
      updatedAt: new Date().toISOString(),
    };
    const sig = `${payload.gamingHours}|${payload.readingWords}|${payload.lingqWords}|${payload.immersionHours}`;
    if (sig === lastSyncedLiveTotalsRef.current) return;
    lastSyncedLiveTotalsRef.current = sig;

    const timer = setTimeout(() => {
      void syncKotonohaLearningCloud(userId, { liveTotals: payload });
    }, 1500);
    return () => clearTimeout(timer);
  }, [userId, totalsReady, gamingTotals.totalCount, gamingTotals.totalHours, combinedReadingWords, lingqStats.hasStats, lingqStats.wordsRead, totalImmersionHours]);

  async function handleResetKaitenLevels() {
    setResettingKaiten(true);
    try {
      const freshSave = {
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
      if (userId) writeLocalJson(`kotonoha_sushi_rpg_v2:${userId}`, freshSave);
      writeLocalJson("kotonoha_sushi_rpg_v2:local", freshSave);
      if (isValidSupabaseUserId(userId)) {
        await resetKaitenCloudSave(userId, freshSave);
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("kotonoha:kaiten-reset"));
      }
      setConfirmKaitenReset(false);
      notify("KaitenKotoba reset to Lv.1");
    } finally {
      setResettingKaiten(false);
    }
  }

  const breakdown = [
    { key: "listening", label: "Listening", hours: listeningHrs, color: "#eab308" },
    { key: "reading", label: "Reading", hours: combinedReadingWords !== null || totalsReady ? readingHrs : null, color: "#3b82f6" },
    { key: "gaming", label: "Gaming", hours: gamingHrs, color: "#8b5cf6" },
    { key: "shadowing", label: "Shadowing", hours: shadowingHrs, color: "#ef4444" },
    { key: "writing", label: "Writing", hours: writingHrs, color: "#10b981" },
  ].map((item) => ({
    ...item,
    value: item.hours === null ? "—" : `${item.hours.toFixed(1)}h`,
    pct: totalImmersionHours > 0 ? ((item.hours ?? 0) / totalImmersionHours) * 100 : 0,
  }));

  function handleQuickLogSubmit(e) {
    e.preventDefault();
    const numeric = Number(quickLogAmount);
    if (!Number.isFinite(numeric) || numeric <= 0) return;

    hapticBank();
    const isWordMetric = quickLogMetric === "reading" || quickLogMetric === "writing";
    const amount = isWordMetric ? Math.round(numeric) : Math.round((numeric / 60) * 1000) / 1000;
    void logMetric({ metric: quickLogMetric, amount, source: "kotonoha_quick_log" });
    notify(isWordMetric ? `Logged +${amount.toLocaleString()} words` : `Logged +${numeric}m`);
    setQuickLogOpen(false);
  }

  // Desktop Escape key closes any open modal/sheet cleanly
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key !== "Escape") return;
      if (circuitCelebrateOpen) setCircuitCelebrateOpen(false);
      else if (quickLogOpen) setQuickLogOpen(false);
      else if (circuitSettingsOpen) setCircuitSettingsOpen(false);
      else if (accountOpen) setAccountOpen(false);
      else if (historyMetric) setHistoryMetric("");
      else if (lookupState.word) setLookupState({ word: "", context: "" });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [accountOpen, circuitCelebrateOpen, circuitSettingsOpen, historyMetric, lookupState.word, quickLogOpen]);

  return (
    <div className={styles.shell}>
      <div className={styles.container}>
        {/* Minimal Editorial Japanese Header (Logo on Mobile, Page Title on Desktop Sidebar layout) */}
        <header className={styles.topHeader}>
          <div className={styles.mobileBrandWrap}>
            <KotonohaLogo height={36} />
          </div>
          <h1 className={styles.desktopPageTitle}>
            {activeTab === "circuit"
              ? "Daily Circuit"
              : activeTab === "watch"
                ? "Japanese Input"
                : activeTab === "play"
                  ? "KaitenKotoba"
                  : activeTab === "movies"
                    ? "Japanese Movies"
                    : "Progress & Stats"}
          </h1>

          <div className={styles.headerRight}>
            {/* Daily Study Goal Target Ring (e.g. 24/60m -> fills emerald at 100%) */}
            {(() => {
              const goal = Math.max(1, Number(dailyGoalMinutes || 60));
              const pct = Math.min(1, Math.max(0, todayMinutes / goal));
              const done = todayMinutes >= goal;
              const r = 8.5;
              const c = 2 * Math.PI * r;
              const dashOffset = c * (1 - pct);
              return (
                <button
                  type="button"
                  onClick={() => openQuickLogFor("listening")}
                  title={`Today's study target: ${todayMinutes} / ${goal} min — tap to log session`}
                  aria-label={`Daily target ${todayMinutes} of ${goal} minutes — tap to quick log`}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    height: "32px",
                    padding: "0 9px 0 6px",
                    borderRadius: "999px",
                    border: done
                      ? "1px solid rgba(16, 185, 129, 0.42)"
                      : "1px solid var(--k-border)",
                    background: done ? "var(--k-emerald-soft)" : "var(--k-surface)",
                    color: done ? "var(--k-emerald)" : "var(--k-text)",
                    fontSize: "11.5px",
                    fontWeight: 800,
                    fontVariantNumeric: "tabular-nums",
                    cursor: "pointer",
                    whiteSpace: "nowrap",
                    flexShrink: 0,
                  }}
                >
                  <svg width="21" height="21" viewBox="0 0 22 22" style={{ display: "block", flexShrink: 0 }}>
                    <circle
                      cx="11"
                      cy="11"
                      r={r}
                      fill="none"
                      stroke={done ? "rgba(16, 185, 129, 0.22)" : "var(--k-border-strong)"}
                      strokeWidth="2.6"
                    />
                    <circle
                      cx="11"
                      cy="11"
                      r={r}
                      fill="none"
                      stroke={done ? "var(--k-emerald)" : "var(--k-accent)"}
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeDasharray={c}
                      strokeDashoffset={dashOffset}
                      transform="rotate(-90 11 11)"
                      style={{ transition: "stroke-dashoffset 400ms ease, stroke 260ms ease" }}
                    />
                  </svg>
                  <span>
                    {todayMinutes}/{goal}m
                  </span>
                </button>
              );
            })()}
            {activeTab === "circuit" && (
              <button
                type="button"
                className={styles.iconBtn}
                style={{ width: "32px", height: "32px" }}
                onClick={() => {
                  haptic();
                  setCircuitSettingsOpen(true);
                }}
                aria-label="Circuit settings"
                title="Adjust circuit session lengths"
              >
                <SlidersHorizontal size={15} />
              </button>
            )}
            <div className={styles.streakPill} style={{ padding: "5px 8px", fontSize: "11.5px" }} title="Active streak">
              <Flame size={12} />
              <span>{streakDays}d</span>
            </div>
            <button
              type="button"
              className={styles.iconBtn}
              style={{ width: "32px", height: "32px" }}
              onClick={() => {
                haptic();
                setConfirmKaitenReset(false);
                setAccountOpen(true);
              }}
              aria-label="Account"
            >
              <UserCircle2 size={18} />
            </button>
          </div>
        </header>

        <AnimatePresence mode="wait">
          {/* TAB 1: GUIDED DAILY CIRCUIT */}
          {activeTab === "circuit" && (
            <motion.div
              key="tab-circuit"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              style={{ display: "grid", gap: "14px" }}
            >
              <CircuitFlow
                userId={userId}
                todayDayKey={todayKey}
                completedStages={completedStages}
                circuitCelebratedToday={circuitCelebratedToday}
                circuitListenProgress={circuitListenProgress}
                onPersistCircuitListen={handlePersistCircuitListen}
                circuitSettings={circuitSettings}
                readerLevel={readerLevel}
                onChangeReaderLevel={handleChangeReaderLevel}
                onMarkStageDone={markStageDone}
                vocabDeck={vocabDeck}
                savedWordsSet={savedWordsSet}
                activeWord={lookupState.word}
                onTapWord={(word, context, mode = "word") => {
                  haptic();
                  setLookupState({ word, context, mode });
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
                onBankWritingWords={(words, source) => {
                  void logMetric({ metric: "writing", amount: words, source });
                }}
                syncedDailyStory={syncedDailyStory}
                onCloudDailyStory={handleCloudDailyStory}
                onCloudJournalEntries={handleCloudJournalEntries}
                syncedClearedQuests={clearedVoiceQuests}
                syncedVoiceSettings={voiceSettings}
                onCloudQuestCleared={handleCloudQuestCleared}
                onCloudVoiceSettings={handleCloudVoiceSettings}
                onCloudVoiceScore={handleCloudVoiceScore}
                onCelebrateCircuit={openCircuitCelebration}
                onNotify={notify}
              />
            </motion.div>
          )}

          {/* TAB 2: FEED (VIDEOS DEFAULT | REAL JAPANESE TIMELINE — SWIPE LEFT/RIGHT TO SWITCH) */}
          {activeTab === "watch" && (
            <motion.div
              key="tab-watch"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "12px", width: "100%", minWidth: 0 }}
              onTouchStart={(e) => {
                if (e.target?.closest?.('[data-no-feed-swipe="true"], input, textarea, video')) {
                  feedSwipeStartRef.current = null;
                  return;
                }
                const t = e.touches?.[0];
                if (!t) return;
                feedSwipeStartRef.current = { x: t.clientX, y: t.clientY, ts: Date.now() };
              }}
              onTouchEnd={(e) => {
                const start = feedSwipeStartRef.current;
                feedSwipeStartRef.current = null;
                if (!start) return;
                const t = e.changedTouches?.[0];
                if (!t) return;
                const dx = t.clientX - start.x;
                const dy = t.clientY - start.y;
                const dt = Date.now() - start.ts;
                if (dt > 550 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
                if (dx < 0) {
                  if (feedSubTab === "videos") {
                    haptic();
                    setFeedSlideDir(1);
                    setFeedSubTab("books");
                  } else if (feedSubTab === "books") {
                    haptic();
                    setFeedSlideDir(1);
                    setFeedSubTab("timeline");
                  }
                } else if (dx > 0) {
                  if (feedSubTab === "timeline") {
                    haptic();
                    setFeedSlideDir(-1);
                    setFeedSubTab("books");
                  } else if (feedSubTab === "books") {
                    haptic();
                    setFeedSlideDir(-1);
                    setFeedSubTab("videos");
                  }
                }
              }}
            >
              <div className={styles.pillTrack} style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
                <button
                  type="button"
                  className={`${styles.pillBtn} ${feedSubTab === "videos" ? styles.pillBtnActive : ""}`}
                  onClick={() => {
                    haptic();
                    setFeedSlideDir(-1);
                    setFeedSubTab("videos");
                  }}
                >
                  <Film size={14} /> Videos
                </button>
                <button
                  type="button"
                  className={`${styles.pillBtn} ${feedSubTab === "books" ? styles.pillBtnActive : ""}`}
                  onClick={() => {
                    haptic();
                    setFeedSlideDir(feedSubTab === "videos" ? 1 : -1);
                    setFeedSubTab("books");
                  }}
                >
                  <BookOpen size={14} /> Books
                </button>
                <button
                  type="button"
                  className={`${styles.pillBtn} ${feedSubTab === "timeline" ? styles.pillBtnActive : ""}`}
                  onClick={() => {
                    haptic();
                    setFeedSlideDir(1);
                    setFeedSubTab("timeline");
                  }}
                >
                  <MessageSquareText size={14} /> Timeline
                </button>
              </div>

              <AnimatePresence mode="wait" initial={false}>
                {feedSubTab === "videos" ? (
                  <motion.div
                    key="feed-videos"
                    initial={{ opacity: 0, x: feedSlideDir * 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: feedSlideDir * -24 }}
                    transition={{ duration: 0.18 }}
                    style={{ width: "100%", minWidth: 0 }}
                  >
                    <WatchTab
                      onOpenShorts={handleOpenShorts}
                      onBankListeningSeconds={(sec) => handleBankSeconds("listening", sec, "youtube_v2")}
                      onNotify={notify}
                    />
                  </motion.div>
                ) : feedSubTab === "books" ? (
                  <motion.div
                    key="feed-books"
                    initial={{ opacity: 0, x: feedSlideDir * 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: feedSlideDir * -24 }}
                    transition={{ duration: 0.18 }}
                    style={{ width: "100%", minWidth: 0 }}
                  >
                    <BookLibraryReader
                      userId={userId}
                      savedWordsSet={savedWordsSet}
                      activeWord={lookupState.word}
                      onTapWord={(word, context, mode = "word") => {
                        haptic();
                        setLookupState({ word, context, mode });
                      }}
                      onLogReadingWords={(words, note) => {
                        void logMetric({ metric: "reading", amount: words, source: "kotonoha_book", note });
                      }}
                      onNotify={notify}
                    />
                  </motion.div>
                ) : (
                  <motion.div
                    key="feed-timeline"
                    initial={{ opacity: 0, x: feedSlideDir * 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: feedSlideDir * -24 }}
                    transition={{ duration: 0.18 }}
                    style={{ width: "100%", minWidth: 0 }}
                  >
                    <JapaneseFeed
                      userId={userId}
                      feedAccounts={feedAccounts}
                      includeLiveJp={feedIncludeLiveJp}
                      onUpdateAccounts={handleUpdateFeedAccounts}
                      onToggleIncludeLiveJp={handleToggleFeedLiveJp}
                      savedWordsSet={savedWordsSet}
                      activeWord={lookupState.word}
                      onTapWord={(word, context) => {
                        haptic();
                        setLookupState({ word, context });
                      }}
                      onLogReadingWords={(words, note) => {
                        void logMetric({ metric: "reading", amount: words, source: "kotonoha_feed", note });
                      }}
                      onNotify={notify}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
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
                    className={styles.iconBtn}
                    aria-label="Study achievements"
                    aria-haspopup="dialog"
                    title="Study achievements"
                    onClick={() => setAchievementsOpen(true)}
                  >
                    <Trophy size={19} aria-hidden="true" />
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

              {/* Clean Metric Bento (tap any stat card to view its session history) */}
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
                  <div className={styles.bentoValue}>
                    {combinedReadingWords !== null ? combinedReadingWords.toLocaleString() : "—"}
                  </div>
                  {combinedReadingWords === null && (
                    <div className={styles.bentoSource}>
                      {readingTotalsError || (!lingqStats.loading && !lingqStats.hasStats)
                        ? "Reading total unavailable" : "Loading reading total…"}
                    </div>
                  )}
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
                </button>
              </section>

              {/* Desktop 2-Col Split: Cover-Art Gaming Library + Immersion Balance */}
              <div className={styles.desktopTwoCol}>
                <KotonohaGaming
                  gamingHrs={gamingHrs}
                  gamingData={gamingData}
                  gamingTotals={gamingTotals}
                  onNotify={notify}
                  haptic={haptic}
                />

                {/* Immersion Balance */}
                <section className={styles.card} style={{ display: "grid", gap: "12px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <h3 className={styles.cardTitle}>
                      <TrendingUp size={16} color="var(--k-indigo)" /> Immersion Balance
                    </h3>
                  </div>

                  <div style={{ display: "grid", gap: "10px" }}>
                    {breakdown.map((item) => {
                      const rowInner = (
                        <>
                          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", fontWeight: 700 }}>
                            <span>{item.label}</span>
                            <span style={{ fontVariantNumeric: "tabular-nums", color: "var(--k-text-muted)" }}>{item.value}</span>
                          </div>
                          <div style={{ height: "7px", borderRadius: "999px", background: "var(--k-surface-soft)", overflow: "hidden" }}>
                            <div
                              style={{
                                height: "100%",
                                width: `${Math.min(100, item.pct)}%`,
                                background: item.color,
                                borderRadius: "999px",
                              }}
                            />
                          </div>
                        </>
                      );
                      if (item.key === "gaming") {
                        return (
                          <div key={item.key} style={{ display: "grid", gap: "5px", color: "var(--k-text)" }}>
                            {rowInner}
                          </div>
                        );
                      }
                      return (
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
                          {rowInner}
                        </button>
                      );
                    })}
                  </div>
                  <small style={{ color: "var(--k-text-muted)", fontSize: "12px" }}>
                    Reading and writing hours are estimated from word counts.
                  </small>
                </section>
              </div>

              {/* Mobile-only Japanese Movies Entry Card (on desktop, Movies lives in the left sidebar) */}
              <section
                className={`${styles.card} ${styles.mobileOnlyBlock}`}
                style={{ gap: "12px" }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
                  <div style={{ display: "grid", gap: "2px" }}>
                    <h3 className={styles.cardTitle}>
                      <Clapperboard size={16} color="var(--k-accent)" /> Japanese Movies
                    </h3>
                    <span className={styles.cardSub} style={{ fontSize: "12px" }}>
                      {(() => {
                        const watchedCount = watchedMovies.filter((m) => m?.status !== "watchlist").length;
                        const watchlistCount = watchedMovies.filter((m) => m?.status === "watchlist").length;
                        if (watchedCount === 0 && watchlistCount === 0) {
                          return "Watched diary & want-to-watch list";
                        }
                        const parts = [];
                        if (watchedCount > 0) parts.push(`${watchedCount} watched`);
                        if (watchlistCount > 0) parts.push(`${watchlistCount} to watch`);
                        return parts.join(" · ");
                      })()}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    style={{ padding: "8px 12px", fontSize: "12px" }}
                    onClick={() => {
                      haptic();
                      setActiveTab("movies");
                    }}
                  >
                    {watchedMovies.length > 0 ? "View All" : "Add Film"} <ChevronRight size={14} />
                  </button>
                </div>

                {watchedMovies.length > 0 && (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                      gap: "8px",
                    }}
                  >
                    {watchedMovies.slice(0, 4).map((movie) => (
                      <button
                        key={movie.id}
                        type="button"
                        onClick={() => {
                          haptic();
                          setActiveTab("movies");
                        }}
                        style={{
                          border: "1px solid var(--k-border-strong)",
                          borderRadius: "10px",
                          overflow: "hidden",
                          padding: 0,
                          aspectRatio: "2 / 3",
                          background: "var(--k-surface-soft)",
                          cursor: "pointer",
                        }}
                        aria-label={movie.titleJa || movie.titleEn}
                      >
                        {movie.posterUrl ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={movie.posterUrl}
                            alt={movie.titleEn || movie.titleJa}
                            referrerPolicy="no-referrer"
                            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                          />
                        ) : (
                          <div style={{ width: "100%", height: "100%", display: "grid", placeItems: "center", color: "var(--k-text-muted)" }}>
                            <Film size={16} />
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </motion.div>
          )}

          {/* TAB 5: JAPANESE MOVIES (LETTERBOXD-STYLE WATCHED FILM DIARY — DESKTOP SIDEBAR + MOBILE VIA PROGRESS) */}
          {activeTab === "movies" && (
            <motion.div
              key="tab-movies"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
            >
              <MovieTracker
                movies={watchedMovies}
                onChangeMovies={handleUpdateWatchedMovies}
                onBackToProgress={() => setActiveTab("progress")}
                savedWordsSet={savedWordsSet}
                activeWord={lookupState.word}
                onTapWord={(word, context) => {
                  haptic();
                  setLookupState({ word, context });
                }}
                onNotify={notify}
                haptic={haptic}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Floating Phrase / Grammar Highlight Lookup Pill (Desktop + Mobile) */}
      <SelectionLookupPill
        disabled={Boolean(lookupState.word)}
        onLookupPhrase={(phrase, context) => {
          haptic();
          setLookupState({ word: phrase, context, mode: "phrase" });
        }}
      />

      {/* Spring-Animated Tap-to-Define Dictionary Sheet */}
      <WordLookupSheet
        word={lookupState.word}
        contextSentence={lookupState.context}
        mode={lookupState.mode || "word"}
        savedWordsSet={savedWordsSet}
        onSaveWord={(entry) => {
          hapticSuccess();
          const nextDeck = upsertVocabCard(userId, entry);
          setVocabDeck(nextDeck);
          void syncKotonohaLearningCloud(userId, { vocabDeck: nextDeck });
          notify(`「${entry.word}」を保存しました`);
        }}
        onClose={() => setLookupState({ word: "", context: "", mode: "word" })}
      />

      <StudyAchievements
        key={userId}
        userId={userId}
        totals={totals}
        totalsReady={totalsReady}
        gamingHours={gamingData.loading ? null : gamingHrs}
        immersionHours={gamingData.loading || lingqStats.loading ? null : totalImmersionHours}
        readingWords={combinedReadingWords ?? (totalsReady && !lingqStats.loading ? totals.reading : null)}
        quests={clearedVoiceQuests}
        refreshToken={historyRefreshToken}
        open={achievementsOpen}
        onOpen={() => setAchievementsOpen(true)}
        onClose={() => setAchievementsOpen(false)}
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

      {/* Sleek Spring-Animated Quick-Log Sheet */}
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
              style={{ gap: "14px" }}
            >
              <div className={styles.sheetHandle} />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <h3 className={styles.cardTitle}>Log Session</h3>
                <button type="button" className={styles.iconBtn} onClick={() => setQuickLogOpen(false)}>
                  <X size={18} />
                </button>
              </div>

              {/* Clean 4-Metric Selector (NO clunky m/w badges next to icons!) */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "6px" }}>
                {[
                  { key: "listening", label: "Listen", icon: Ear, defaultAmt: "30" },
                  { key: "reading", label: "Read", icon: BookOpen, defaultAmt: "1000" },
                  { key: "shadowing", label: "Shadow", icon: Mic2, defaultAmt: "15" },
                  { key: "writing", label: "Write", icon: PenLine, defaultAmt: "100" },
                ].map((m) => {
                  const Icon = m.icon;
                  const active = quickLogMetric === m.key;
                  return (
                    <button
                      key={m.key}
                      type="button"
                      className={active ? styles.primaryBtn : styles.secondaryBtn}
                      style={{
                        padding: "10px 6px",
                        fontSize: "11.5px",
                        display: "grid",
                        justifyItems: "center",
                        gap: "4px",
                      }}
                      onClick={() => {
                        haptic();
                        setQuickLogMetric(m.key);
                        setQuickLogAmount(m.defaultAmt);
                      }}
                    >
                      <Icon size={16} />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Numeric input with subtle inline unit ("minutes" / "words") */}
              {(() => {
                const isWordMetric = quickLogMetric === "reading" || quickLogMetric === "writing";
                const presets =
                  quickLogMetric === "reading"
                    ? ["500", "1000", "2500", "5000"]
                    : quickLogMetric === "writing"
                      ? ["50", "100", "250", "500"]
                      : ["10", "15", "30", "60"];
                return (
                  <>
                    <div style={{ position: "relative" }}>
                      <input
                        type="number"
                        inputMode="decimal"
                        className={styles.input}
                        style={{
                          fontSize: "20px",
                          fontWeight: 800,
                          paddingRight: "74px",
                          fontVariantNumeric: "tabular-nums",
                        }}
                        value={quickLogAmount}
                        onChange={(e) => setQuickLogAmount(e.target.value)}
                        placeholder="0"
                      />
                      <span
                        style={{
                          position: "absolute",
                          right: "14px",
                          top: "50%",
                          transform: "translateY(-50%)",
                          fontSize: "12.5px",
                          fontWeight: 700,
                          color: "var(--k-text-muted)",
                          pointerEvents: "none",
                        }}
                      >
                        {isWordMetric ? "words" : "minutes"}
                      </span>
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "6px" }}>
                      {presets.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          className={quickLogAmount === preset ? styles.primaryBtn : styles.secondaryBtn}
                          style={{ padding: "8px 4px", fontSize: "12.5px", fontVariantNumeric: "tabular-nums" }}
                          onClick={() => {
                            haptic();
                            setQuickLogAmount(preset);
                          }}
                        >
                          +{preset}
                        </button>
                      ))}
                    </div>
                  </>
                );
              })()}

              <button type="submit" className={styles.primaryBtn} style={{ width: "100%", padding: "13px" }}>
                Save
              </button>
            </motion.form>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Adjustable Circuit Session Settings Sheet */}
      <AnimatePresence>
        {circuitSettingsOpen ? (
          <motion.div
            key="circuit-settings-backdrop"
            className={styles.sheetBackdrop}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => setCircuitSettingsOpen(false)}
          >
            <motion.div
              key="circuit-settings-sheet"
              className={styles.sheet}
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 420, damping: 36 }}
              onClick={(e) => e.stopPropagation()}
              style={{ gap: "15px" }}
            >
              <div className={styles.sheetHandle} />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div className={styles.eyebrow}>Daily Circuit</div>
                  <h3 className={styles.cardTitle} style={{ marginTop: "2px" }}>Session Targets</h3>
                </div>
                <button type="button" className={styles.iconBtn} onClick={() => setCircuitSettingsOpen(false)}>
                  <X size={18} />
                </button>
              </div>

              {/* 1. KaitenKotoba Recall Words */}
              <div style={{ display: "grid", gap: "6px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12.5px", fontWeight: 700 }}>
                  <span>KaitenKotoba Words</span>
                  <span style={{ color: "var(--k-text-muted)" }}>{circuitSettings.kaitenWords} words</span>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: "6px" }}>
                  {[5, 10, 15, 20, 30].map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={circuitSettings.kaitenWords === n ? styles.primaryBtn : styles.secondaryBtn}
                      style={{ padding: "8px 4px", fontSize: "12.5px" }}
                      onClick={() => updateCircuitSetting({ kaitenWords: n })}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              {/* 2. Daily Read Article Length */}
              <div style={{ display: "grid", gap: "6px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12.5px", fontWeight: 700 }}>
                  <span>Reading Article Length</span>
                  <span style={{ color: "var(--k-text-muted)", textTransform: "capitalize" }}>{circuitSettings.readLength}</span>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "6px" }}>
                  {[
                    { key: "short", label: "Short (1–2m)" },
                    { key: "medium", label: "Medium (3m)" },
                    { key: "long", label: "Long (5m+)" },
                  ].map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      className={circuitSettings.readLength === opt.key ? styles.primaryBtn : styles.secondaryBtn}
                      style={{ padding: "8px 6px", fontSize: "12px" }}
                      onClick={() => updateCircuitSetting({ readLength: opt.key })}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 3. Listening Goal */}
              <div style={{ display: "grid", gap: "6px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12.5px", fontWeight: 700 }}>
                  <span>Listening Target</span>
                  <span style={{ color: "var(--k-text-muted)" }}>
                    {circuitSettings.listenMinutes > 0 ? `${circuitSettings.listenMinutes} min` : "Open"}
                  </span>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: "6px" }}>
                  {[
                    { mins: 10, label: "10m" },
                    { mins: 15, label: "15m" },
                    { mins: 20, label: "20m" },
                    { mins: 30, label: "30m" },
                    { mins: 0, label: "∞" },
                  ].map((opt) => (
                    <button
                      key={opt.mins}
                      type="button"
                      className={circuitSettings.listenMinutes === opt.mins ? styles.primaryBtn : styles.secondaryBtn}
                      style={{ padding: "8px 4px", fontSize: "12.5px" }}
                      onClick={() => updateCircuitSetting({ listenMinutes: opt.mins })}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 4. Output: Shadowing Sentences */}
              <div style={{ display: "grid", gap: "6px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12.5px", fontWeight: 700 }}>
                  <span>Shadowing Sprint</span>
                  <span style={{ color: "var(--k-text-muted)" }}>
                    {circuitSettings.shadowSentences > 0 ? `${circuitSettings.shadowSentences} lines` : "Endless"}
                  </span>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: "6px" }}>
                  {[
                    { n: 5, label: "5" },
                    { n: 10, label: "10" },
                    { n: 15, label: "15" },
                    { n: 20, label: "20" },
                    { n: 0, label: "∞" },
                  ].map((opt) => (
                    <button
                      key={opt.n}
                      type="button"
                      className={circuitSettings.shadowSentences === opt.n ? styles.primaryBtn : styles.secondaryBtn}
                      style={{ padding: "8px 4px", fontSize: "12.5px" }}
                      onClick={() => updateCircuitSetting({ shadowSentences: opt.n })}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 5. Output: Journal Target */}
              <div style={{ display: "grid", gap: "6px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12.5px", fontWeight: 700 }}>
                  <span>Journal Target</span>
                  <span style={{ color: "var(--k-text-muted)" }}>{circuitSettings.journalTargetChars} 文字</span>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "6px" }}>
                  {[50, 80, 150, 250].map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={circuitSettings.journalTargetChars === c ? styles.primaryBtn : styles.secondaryBtn}
                      style={{ padding: "8px 4px", fontSize: "12.5px" }}
                      onClick={() => updateCircuitSetting({ journalTargetChars: c })}
                    >
                      {c}文字
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                className={styles.primaryBtn}
                style={{ width: "100%", padding: "12px" }}
                onClick={() => {
                  hapticSuccess();
                  setCircuitSettingsOpen(false);
                  notify("Circuit targets saved");
                }}
              >
                Done
              </button>
            </motion.div>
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
                        void syncKotonohaLearningCloud(userId, { dailyGoalMinutes: mins });
                        notify(`Daily goal set to ${mins}m`);
                      }}
                    >
                      {mins}m
                    </button>
                  ))}
                </div>
              </div>

              {/* Cross-Device Cloud Sync Status + 1-Tap Sync Now */}
              <button
                type="button"
                className={styles.listRow}
                onClick={() => void handleManualSyncNow()}
                disabled={cloudSyncStatus === "syncing"}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: "10px", fontWeight: 700, fontSize: "14px" }}>
                  <Cloud size={16} color={cloudSyncStatus === "live" || cloudSyncStatus === "synced" ? "var(--k-emerald)" : "var(--k-text-muted)"} />
                  <span>
                    {cloudSyncStatus === "syncing"
                      ? "Syncing across devices…"
                      : cloudSyncStatus === "live"
                        ? "Live Cloud Sync"
                        : "Cloud Sync"}
                  </span>
                </span>
                <span
                  className={`${styles.badge} ${cloudSyncStatus === "live" || cloudSyncStatus === "synced" ? styles.badgeEmerald : ""}`}
                  style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}
                >
                  <RefreshCw size={11} className={cloudSyncStatus === "syncing" ? "animate-spin" : undefined} />
                  <span>
                    {cloudSyncStatus === "syncing"
                      ? "Syncing"
                      : lastSyncedAt
                        ? lastSyncedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                        : "Sync Now"}
                  </span>
                </span>
              </button>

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

              {/* Restart KaitenKotoba Levels & Shop Progression */}
              {!confirmKaitenReset ? (
                <button
                  type="button"
                  className={styles.listRow}
                  onClick={() => setConfirmKaitenReset(true)}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "10px", fontWeight: 700, fontSize: "14px" }}>
                    <RotateCcw size={16} />
                    Restart KaitenKotoba Levels
                  </span>
                  <span className={styles.badge}>Reset</span>
                </button>
              ) : (
                <div
                  className={styles.listRow}
                  style={{
                    cursor: "default",
                    flexDirection: "column",
                    alignItems: "stretch",
                    gap: "10px",
                    borderColor: "rgba(225,29,72,0.4)",
                  }}
                >
                  <div style={{ fontSize: "12.5px", fontWeight: 700, color: "var(--k-text)" }}>
                    Reset KaitenKotoba level, XP, yen &amp; shop upgrades back to Lv.1 across your account?
                  </div>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      style={{ flex: 1, padding: "9px 10px", fontSize: "12.5px" }}
                      disabled={resettingKaiten}
                      onClick={() => setConfirmKaitenReset(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      style={{ flex: 1, padding: "9px 10px", fontSize: "12.5px", background: "#e11d48" }}
                      disabled={resettingKaiten}
                      onClick={() => void handleResetKaitenLevels()}
                    >
                      {resettingKaiten ? "Resetting…" : "Confirm Lv.1 Reset"}
                    </button>
                  </div>
                </div>
              )}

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

      {/* Celebratory Daily Circuit Complete Summary Modal */}
      <AnimatePresence>
        {circuitCelebrateOpen ? (
          <motion.div
            key="circuit-complete-backdrop"
            className={styles.sheetBackdrop}
            style={{ alignItems: "center", padding: "18px" }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => setCircuitCelebrateOpen(false)}
          >
            <motion.div
              key="circuit-complete-card"
              initial={{ opacity: 0, scale: 0.9, y: 18 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 12 }}
              transition={{ type: "spring", stiffness: 420, damping: 28 }}
              onClick={(e) => e.stopPropagation()}
              style={{
                width: "100%",
                maxWidth: "420px",
                background: "var(--k-surface)",
                border: "1px solid var(--k-border-strong)",
                borderRadius: "26px",
                padding: "22px 20px 20px",
                boxShadow: "0 24px 64px rgba(15, 23, 42, 0.28)",
                display: "grid",
                gridTemplateColumns: "minmax(0, 1fr)",
                gap: "16px",
                position: "relative",
                overflow: "hidden",
                boxSizing: "border-box",
              }}
            >
              {/* Soft celebratory top radial glow */}
              <div
                aria-hidden="true"
                style={{
                  position: "absolute",
                  top: "-42px",
                  left: "50%",
                  transform: "translateX(-50%)",
                  width: "260px",
                  height: "130px",
                  borderRadius: "999px",
                  background: "radial-gradient(circle, rgba(16,185,129,0.22) 0%, rgba(225,29,72,0.08) 55%, transparent 75%)",
                  pointerEvents: "none",
                }}
              />

              {/* Hero Emblem + Headline + Streak Pill */}
              <div style={{ display: "grid", justifyItems: "center", gap: "8px", textAlign: "center", position: "relative" }}>
                <motion.div
                  initial={{ scale: 0.5, rotate: -14 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ type: "spring", stiffness: 440, damping: 18, delay: 0.05 }}
                  style={{
                    width: "56px",
                    height: "56px",
                    borderRadius: "18px",
                    background: "linear-gradient(135deg, #10b981 0%, #059669 100%)",
                    color: "#ffffff",
                    display: "grid",
                    placeItems: "center",
                    boxShadow: "0 10px 26px rgba(16, 185, 129, 0.38)",
                  }}
                >
                  <Trophy size={27} strokeWidth={2.2} />
                </motion.div>

                <div style={{ display: "grid", gap: "3px" }}>
                  <h3 style={{ margin: 0, fontSize: "20px", fontWeight: 900, letterSpacing: "-0.02em" }}>
                    {completedStages.size >= 4 ? "Circuit Complete!" : "Output Complete!"}
                  </h3>
                  <div style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--k-text-muted)" }}>
                    {completedStages.size >= 4
                      ? "All 4 daily stages locked in — nice work today."
                      : `${completedStages.size} of 4 circuit stages completed today.`}
                  </div>
                </div>

                {/* Streak + Today Minutes Pill */}
                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "7px", flexWrap: "wrap", marginTop: "2px" }}>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "5px",
                      padding: "5px 11px",
                      borderRadius: "999px",
                      background: "var(--k-accent-soft)",
                      color: "var(--k-accent)",
                      fontSize: "12px",
                      fontWeight: 900,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    <Flame size={13} />
                    <span>{Math.max(1, streakDays)}-day streak</span>
                  </span>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "5px",
                      padding: "5px 11px",
                      borderRadius: "999px",
                      background: "var(--k-emerald-soft)",
                      color: "var(--k-emerald)",
                      fontSize: "12px",
                      fontWeight: 900,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    <Clock size={12} />
                    <span>{todayMinutes}m / {dailyGoalMinutes}m today</span>
                  </span>
                </div>
              </div>

              {/* Clean 2x2 Today's Summary Bento */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "8px", minWidth: 0 }}>
                <div
                  style={{
                    padding: "11px 12px",
                    borderRadius: "15px",
                    background: "var(--k-surface-soft)",
                    border: "1px solid var(--k-border)",
                    display: "grid",
                    gap: "3px",
                    minWidth: 0,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "10.5px", fontWeight: 800, color: "var(--k-text-muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                    <Sparkles size={12} style={{ color: "var(--k-accent)" }} /> KaitenKotoba
                  </div>
                  <div style={{ fontSize: "17px", fontWeight: 900, fontVariantNumeric: "tabular-nums" }}>
                    {todayBreakdown.kaitenWords > 0 ? `${todayBreakdown.kaitenWords} words` : completedStages.has("recall") ? "Done" : "—"}
                  </div>
                  <div style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--k-text-muted)" }}>
                    Reviewed today
                  </div>
                </div>

                <div
                  style={{
                    padding: "11px 12px",
                    borderRadius: "15px",
                    background: "var(--k-surface-soft)",
                    border: "1px solid var(--k-border)",
                    display: "grid",
                    gap: "3px",
                    minWidth: 0,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "10.5px", fontWeight: 800, color: "var(--k-text-muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                    <BookOpen size={12} style={{ color: "#3b82f6" }} /> Reading
                  </div>
                  <div style={{ fontSize: "17px", fontWeight: 900, fontVariantNumeric: "tabular-nums" }}>
                    {todayBreakdown.articlesRead > 0
                      ? `${todayBreakdown.articlesRead} ${todayBreakdown.articlesRead === 1 ? "article" : "articles"}`
                      : completedStages.has("read")
                        ? "1 article"
                        : "—"}
                  </div>
                  <div
                    style={{
                      fontSize: "10.5px",
                      fontWeight: 600,
                      color: "var(--k-text-muted)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                    title={todayBreakdown.latestArticleTitle || undefined}
                  >
                    {todayBreakdown.latestArticleTitle
                      ? todayBreakdown.latestArticleTitle
                      : todayBreakdown.readingWords > 0
                        ? `${todayBreakdown.readingWords.toLocaleString()} words`
                        : "Daily read"}
                  </div>
                </div>

                <div
                  style={{
                    padding: "11px 12px",
                    borderRadius: "15px",
                    background: "var(--k-surface-soft)",
                    border: "1px solid var(--k-border)",
                    display: "grid",
                    gap: "3px",
                    minWidth: 0,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "10.5px", fontWeight: 800, color: "var(--k-text-muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                    <Ear size={12} style={{ color: "#eab308" }} /> YouTube
                  </div>
                  <div style={{ fontSize: "17px", fontWeight: 900, fontVariantNumeric: "tabular-nums" }}>
                    {todayBreakdown.youtubeVideos > 0
                      ? `${todayBreakdown.youtubeVideos} ${todayBreakdown.youtubeVideos === 1 ? "video" : "videos"}`
                      : todayBreakdown.listeningMinutes > 0
                        ? `${todayBreakdown.listeningMinutes}m`
                        : completedStages.has("listen")
                          ? "Done"
                          : "—"}
                  </div>
                  <div style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--k-text-muted)" }}>
                    {todayBreakdown.listeningMinutes > 0 ? `${todayBreakdown.listeningMinutes}m listened` : "Listening today"}
                  </div>
                </div>

                <div
                  style={{
                    padding: "11px 12px",
                    borderRadius: "15px",
                    background: "var(--k-surface-soft)",
                    border: "1px solid var(--k-border)",
                    display: "grid",
                    gap: "3px",
                    minWidth: 0,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "10.5px", fontWeight: 800, color: "var(--k-text-muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                    <Mic2 size={12} style={{ color: "#10b981" }} /> Output
                  </div>
                  <div style={{ fontSize: "17px", fontWeight: 900, fontVariantNumeric: "tabular-nums" }}>
                    {todayBreakdown.outputMinutes > 0
                      ? `${todayBreakdown.outputMinutes}m spoken`
                      : todayBreakdown.journalWords > 0
                        ? `${todayBreakdown.journalWords}w written`
                        : "Done"}
                  </div>
                  <div style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--k-text-muted)" }}>
                    {todayBreakdown.journalWords > 0 && todayBreakdown.outputMinutes > 0
                      ? `+ ${todayBreakdown.journalWords}w journal`
                      : "Shadow · Quest · Journal"}
                  </div>
                </div>
              </div>

              {/* Compact 4-Stage Pill Strip */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "5px" }}>
                {[
                  { key: "recall", label: "Recall" },
                  { key: "read", label: "Read" },
                  { key: "listen", label: "Listen" },
                  { key: "output", label: "Output" },
                ].map((s) => {
                  const done = completedStages.has(s.key);
                  return (
                    <div
                      key={s.key}
                      style={{
                        padding: "5px 4px",
                        borderRadius: "999px",
                        textAlign: "center",
                        fontSize: "10.5px",
                        fontWeight: 800,
                        background: done ? "var(--k-emerald-soft)" : "var(--k-surface-soft)",
                        color: done ? "var(--k-emerald)" : "var(--k-text-muted)",
                        border: done ? "1px solid rgba(5,150,105,0.28)" : "1px solid var(--k-border)",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "3px",
                      }}
                    >
                      {done && <CheckCircle2 size={11} />}
                      <span>{s.label}</span>
                    </div>
                  );
                })}
              </div>

              {/* Clean Footer Actions */}
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.3fr)", gap: "8px", paddingTop: "2px" }}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  style={{ width: "100%", padding: "12px 10px", fontSize: "13px" }}
                  onClick={() => {
                    haptic();
                    setCircuitCelebrateOpen(false);
                    setActiveTab("progress");
                  }}
                >
                  <BarChart3 size={14} /> Progress
                </button>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  style={{ width: "100%", padding: "12px 14px", fontSize: "13.5px", background: "var(--k-emerald)" }}
                  onClick={() => {
                    haptic();
                    setCircuitCelebrateOpen(false);
                  }}
                >
                  Done
                </button>
              </div>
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

      {/* Responsive Primary Nav: Bottom Bar on Mobile, Fixed Left Sidebar on Desktop (>= 900px) */}
      <nav className={styles.bottomBar} aria-label="Primary navigation">
        <div className={styles.sidebarBrand}>
          <KotonohaLogo height={46} />
        </div>

        <div className={styles.sidebarNavList}>
          {[
            { key: "circuit", label: "Circuit", icon: Compass },
            { key: "watch", label: "Input", icon: MessageSquareText },
            { key: "play", label: "KaitenKotoba", customIcon: true },
            { key: "progress", label: "Progress", icon: BarChart3 },
            { key: "movies", label: "Movies", icon: Clapperboard, desktopOnly: true },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                className={`${styles.navBtn} ${active ? styles.navBtnActive : ""} ${item.desktopOnly ? styles.desktopOnlyNavBtn : ""}`}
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
        </div>

        <div className={styles.sidebarFooter}>
          <button
            type="button"
            className={styles.primaryBtn}
            style={{ width: "100%", padding: "10px 12px" }}
            onClick={() => openQuickLogFor("listening")}
          >
            <Plus size={15} strokeWidth={2.5} /> Quick Log
          </button>
          <div style={{ display: "flex", gap: "6px" }}>
            <button
              type="button"
              className={styles.secondaryBtn}
              style={{ flex: 1, padding: "8px 10px", fontSize: "12px" }}
              onClick={toggleTheme}
            >
              {isDarkMode ? <Sun size={14} /> : <Moon size={14} />}
              {isDarkMode ? "Light" : "Dark"}
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              style={{ padding: "8px 10px" }}
              onClick={() => setAccountOpen(true)}
              aria-label="Account"
              title="Account & Settings"
            >
              <UserCircle2 size={15} />
            </button>
          </div>
        </div>
      </nav>
    </div>
  );
}
