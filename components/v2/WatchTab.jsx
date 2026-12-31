"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Check,
  Film,
  Heart,
  ListVideo,
  Pause,
  Play,
  RefreshCcw,
  RotateCcw,
  Search,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { useYoutubeSession } from "@/hooks/useYoutubeSession";
import { DEFAULT_VIDEO_ID, SEEDED_VIDEOS } from "@/lib/youtubeDefaults";
import { hapticBank, hapticTap } from "@/lib/haptics";
import styles from "./Kotonoha.module.css";

const YT_API_SRC = "https://www.youtube.com/iframe_api";
const CIRCUIT_LISTEN_CLOUD_SYNC_INTERVAL_SEC = 15;

function disableYouTubeCaptions(player) {
  if (!player) return;
  try {
    player.setOption?.("captions", "track", {});
    player.setOption?.("cc", "track", {});
    player.unloadModule?.("captions");
    player.unloadModule?.("cc");
  } catch {}
}

function VideoProgress({ playerRef, loadedIdRef, ready, playing }) {
  const [percent, setPercent] = useState(0);

  useEffect(() => {
    if (!ready) return undefined;

    const updateProgress = () => {
      const player = playerRef.current;
      const videoId = player?.getVideoData?.()?.video_id;
      const duration = player?.getDuration?.();
      const elapsed = player?.getCurrentTime?.();
      const valid = (!videoId || videoId === loadedIdRef.current) &&
        Number.isFinite(duration) && duration > 0 && Number.isFinite(elapsed);
      setPercent(valid ? Math.min(100, Math.max(0, elapsed / duration * 100)) : 0);
    };

    updateProgress();
    const timer = window.setInterval(updateProgress, playing ? 200 : 500);
    return () => window.clearInterval(timer);
  }, [loadedIdRef, playerRef, playing, ready]);

  const progress = ready ? percent : 0;
  return (
    <div className={styles.videoProgress} role="progressbar" aria-label="Video progress" aria-valuenow={Math.round(progress)}>
      <div className={styles.videoProgressFill} style={{ transform: `scaleX(${progress / 100})` }} />
    </div>
  );
}

function ensureYouTubeApiLoaded() {
  if (typeof window === "undefined") return Promise.reject(new Error("SSR"));
  if (window.YT?.Player) return Promise.resolve(window.YT.Player);

  return new Promise((resolve, reject) => {
    if (!document.querySelector(`script[src="${YT_API_SRC}"]`)) {
      const script = document.createElement("script");
      script.src = YT_API_SRC;
      script.async = true;
      document.head.appendChild(script);
    }

    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      if (window.YT?.Player) {
        window.clearInterval(timer);
        resolve(window.YT.Player);
      } else if (Date.now() - startedAt > 12000) {
        window.clearInterval(timer);
        reject(new Error("YouTube API timed out"));
      }
    }, 80);
  });
}

function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function formatPublishedAge(publishedRaw) {
  if (!publishedRaw) return "";
  const ts = Date.parse(publishedRaw);
  if (!Number.isFinite(ts)) return "";
  const days = Math.max(0, Math.floor((Date.now() - ts) / 86400000));
  if (days < 1) return "today";
  if (days < 7) return `${days}d ago`;
  if (days < 35) return `${Math.floor(days / 7)}w ago`;
  if (days < 365) return `${Math.max(1, Math.floor(days / 30))}mo ago`;
  const years = Math.floor(days / 365);
  return `${years}y ago`;
}

function ChannelAvatar({ src, name, size = 36 }) {
  const [failed, setFailed] = useState(false);
  if (src && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={name || "Channel"}
        onError={() => setFailed(true)}
        style={{
          width: `${size}px`,
          height: `${size}px`,
          borderRadius: "999px",
          objectFit: "cover",
          border: "1px solid var(--k-border-strong)",
          flexShrink: 0,
          background: "var(--k-surface)",
          display: "block",
        }}
      />
    );
  }
  return (
    <div
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: "999px",
        display: "grid",
        placeItems: "center",
        background: "var(--k-accent-soft)",
        color: "var(--k-accent)",
        fontSize: `${Math.max(11, Math.round(size * 0.36))}px`,
        fontWeight: 800,
        border: "1px solid var(--k-border)",
        flexShrink: 0,
      }}
    >
      {(name || "Y").slice(0, 1).toUpperCase()}
    </div>
  );
}

export default function WatchTab({
  circuitMode = false,
  todayDayKey = "",
  persistedListenProgress = null,
  onPersistListenProgress,
  defaultTargetMinutes = 20,
  onOpenShorts,
  onBankListeningSeconds,
  onCompleteStage,
  onNotify,
}) {
  const {
    youtubeConnected,
    youtubeStatusMessage,
    playbackList,
    activeFeed,
    selectedVideo,
    subscribedChannels,
    selectedVideoId,
    setSelectedVideoId,
    generateYoutubeQueue,
    forceReconnectYoutube,
    toggleChannelEnabled,
    likedVideoIdSet,
    togglePreferredVideo,
  } = useYoutubeSession();

  const queue = useMemo(() => {
    if (Array.isArray(playbackList) && playbackList.length) return playbackList;
    if (Array.isArray(activeFeed) && activeFeed.length) return activeFeed;
    return SEEDED_VIDEOS;
  }, [activeFeed, playbackList]);

  const currentIndex = useMemo(() => {
    const targetId = selectedVideo?.id || selectedVideoId;
    const idx = queue.findIndex((v) => v.id === targetId);
    return idx >= 0 ? idx : 0;
  }, [queue, selectedVideo?.id, selectedVideoId]);

  const currentVideo = useMemo(
    () =>
      selectedVideo?.id
        ? selectedVideo
        : queue[currentIndex] || queue[0] || {
            id: DEFAULT_VIDEO_ID,
            title: "Listening Queue",
            channel: "YouTube",
          },
    [currentIndex, queue, selectedVideo],
  );

  const hostRef = useRef(null);
  const playerRef = useRef(null);
  const readyRef = useRef(false);
  const loadedIdRef = useRef("");
  const queueRef = useRef(queue);
  const indexRef = useRef(currentIndex);
  const setSelectedVideoIdRef = useRef(setSelectedVideoId);

  useEffect(() => {
    queueRef.current = queue;
    indexRef.current = currentIndex;
    setSelectedVideoIdRef.current = setSelectedVideoId;
  }, [queue, currentIndex, setSelectedVideoId]);

  const [playerReady, setPlayerReady] = useState(false);
  const [playerActivated, setPlayerActivated] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [manualTimerRunning, setManualTimerRunning] = useState(false);
  const [thumbFallback, setThumbFallback] = useState(false);
  const initialCircuitSec =
    circuitMode && persistedListenProgress?.date && (!todayDayKey || persistedListenProgress.date === todayDayKey)
      ? Math.max(0, Math.floor(Number(persistedListenProgress.seconds || 0)))
      : 0;
  const [stopwatchSec, setStopwatchSec] = useState(initialCircuitSec);
  const stopwatchSecRef = useRef(initialCircuitSec);
  const timerAnchorMsRef = useRef(0);
  const timerAnchorSecRef = useRef(initialCircuitSec);
  const lastCloudSyncedSecRef = useRef(initialCircuitSec);
  const localResetAtRef = useRef(
    circuitMode && persistedListenProgress?.date && (!todayDayKey || persistedListenProgress.date === todayDayKey)
      ? Number(persistedListenProgress.resetAt || 0)
      : 0,
  );
  const prevDayKeyRef = useRef(todayDayKey);
  const onPersistRef = useRef(onPersistListenProgress);
  const circuitModeRef = useRef(circuitMode);
  const captionsResetVideoIdRef = useRef("");
  const captionsResetUntilRef = useRef(0);
  const [targetMinutes, setTargetMinutes] = useState(defaultTargetMinutes); // synced from circuit settings
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMsg, setRefreshMsg] = useState("");
  const [sheet, setSheet] = useState(null); // "queue" | "channels" | null
  const [channelQuery, setChannelQuery] = useState("");
  const generateQueueRef = useRef(generateYoutubeQueue);
  const youtubeConnectedRef = useRef(youtubeConnected);
  const autoDailyRefreshAttemptedRef = useRef(false);

  useEffect(() => {
    generateQueueRef.current = generateYoutubeQueue;
    youtubeConnectedRef.current = youtubeConnected;
    onPersistRef.current = onPersistListenProgress;
    circuitModeRef.current = circuitMode;
  }, [circuitMode, generateYoutubeQueue, onPersistListenProgress, youtubeConnected]);

  useEffect(() => {
    stopwatchSecRef.current = stopwatchSec;
  }, [stopwatchSec]);

  // Reset circuit listening timer cleanly on local midnight rollover
  useEffect(() => {
    if (!circuitMode) return;
    if (prevDayKeyRef.current && todayDayKey && prevDayKeyRef.current !== todayDayKey) {
      stopwatchSecRef.current = 0;
      lastCloudSyncedSecRef.current = 0;
      localResetAtRef.current = 0;
      setStopwatchSec(0);
    }
    prevDayKeyRef.current = todayDayKey;
  }, [circuitMode, todayDayKey]);

  // Hydrate & live-sync persisted circuit listening seconds across sessions/devices
  useEffect(() => {
    if (!circuitMode || !persistedListenProgress) return;
    if (todayDayKey && persistedListenProgress.date !== todayDayKey) return;
    const remoteSec = Math.max(0, Math.floor(Number(persistedListenProgress.seconds || 0)));
    const remoteResetAt = Number(persistedListenProgress.resetAt || 0);
    if (remoteResetAt > localResetAtRef.current) {
      localResetAtRef.current = remoteResetAt;
      stopwatchSecRef.current = remoteSec;
      lastCloudSyncedSecRef.current = remoteSec;
      setStopwatchSec(remoteSec);
    } else if (remoteResetAt === localResetAtRef.current && remoteSec > stopwatchSecRef.current) {
      stopwatchSecRef.current = remoteSec;
      lastCloudSyncedSecRef.current = remoteSec;
      setStopwatchSec(remoteSec);
    }
  }, [circuitMode, persistedListenProgress, todayDayKey]);

  // Automatic once-per-day YouTube queue refresh on each new local day!
  useEffect(() => {
    if (!youtubeConnected || autoDailyRefreshAttemptedRef.current) return;
    if (typeof window === "undefined") return;
    const now = new Date();
    const localDayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const storageKey = "kotonoha_yt_daily_refresh_v2";
    let lastRefreshedDay = "";
    try {
      lastRefreshedDay = window.localStorage.getItem(storageKey) || "";
    } catch {}
    if (lastRefreshedDay === localDayKey) return;
    autoDailyRefreshAttemptedRef.current = true;
    try {
      window.localStorage.setItem(storageKey, localDayKey);
    } catch {}
    setRefreshing(true);
    void generateYoutubeQueue({
      reason: "daily_auto_refresh",
      currentVideoIds: queueRef.current.map((v) => v.id).filter(Boolean),
    })
      .then((result) => {
        if (result?.ok && !result?.quotaExceeded) {
          const firstVideoId = result?.snapshot?.accountVideos?.[0]?.id;
          if (firstVideoId && readyRef.current && playerRef.current) {
            loadedIdRef.current = firstVideoId;
            playerRef.current.cueVideoById?.(firstVideoId);
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        setRefreshing(false);
      });
  }, [generateYoutubeQueue, youtubeConnected]);

  useEffect(() => {
    setTargetMinutes(defaultTargetMinutes);
  }, [defaultTargetMinutes]);

  useEffect(() => {
    setThumbFallback(false);
  }, [currentVideo?.id]);

  // Mount YouTube IFrame Player ONLY after user taps thumbnail / Play — keeps idle view 100% clean pure thumbnail!
  useEffect(() => {
    if (!playerActivated) return undefined;
    let cancelled = false;

    ensureYouTubeApiLoaded()
      .then((Player) => {
        if (cancelled || !hostRef.current) return;
        const mountEl = document.createElement("div");
        hostRef.current.replaceChildren(mountEl);

        const initialId = queueRef.current[indexRef.current]?.id || DEFAULT_VIDEO_ID;
        loadedIdRef.current = initialId;

        playerRef.current = new Player(mountEl, {
          width: "100%",
          height: "100%",
          videoId: initialId,
          playerVars: {
            autoplay: 1,
            playsinline: 1,
            controls: 1,
            rel: 0,
            modestbranding: 1,
            cc_load_policy: 0,
            enablejsapi: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (event) => {
              if (cancelled) return;
              readyRef.current = true;
              setPlayerReady(true);
              captionsResetVideoIdRef.current = initialId;
              captionsResetUntilRef.current = Date.now() + 2500;
              disableYouTubeCaptions(event.target);
              try {
                event.target?.playVideo?.();
              } catch {}
            },
            onApiChange: (event) => {
              if (cancelled) return;
              if (Date.now() <= captionsResetUntilRef.current) {
                disableYouTubeCaptions(event.target);
              }
            },
            onStateChange: (event) => {
              if (cancelled) return;
              const YTState = window.YT?.PlayerState;
              if (!YTState) return;
              const playing = event.data === YTState.PLAYING;
              setIsPlaying(playing);
              if (playing) {
                const playingId = event.target?.getVideoData?.()?.video_id || loadedIdRef.current || "";
                if (playingId && captionsResetVideoIdRef.current !== playingId) {
                  captionsResetVideoIdRef.current = playingId;
                  captionsResetUntilRef.current = Date.now() + 2500;
                  disableYouTubeCaptions(event.target);
                }
              }
              if (event.data === YTState.ENDED) {
                const list = queueRef.current;
                const nextIdx = indexRef.current + 1;
                if (nextIdx < list.length) {
                  const nextVideo = list[nextIdx];
                  if (nextVideo?.id) {
                    loadedIdRef.current = nextVideo.id;
                    setSelectedVideoIdRef.current?.(nextVideo.id);
                    event.target?.loadVideoById?.(nextVideo.id);
                  }
                } else if (youtubeConnectedRef.current && generateQueueRef.current) {
                  // Reached the end of the queue -> pull a brand-new multi-era batch automatically!
                  void generateQueueRef
                    .current({
                      reason: "end_of_queue",
                      currentVideoIds: list.map((v) => v.id).filter(Boolean),
                    })
                    .then((res) => {
                      const firstId = res?.snapshot?.accountVideos?.[0]?.id;
                      if (firstId && playerRef.current) {
                        loadedIdRef.current = firstId;
                        playerRef.current.loadVideoById?.(firstId);
                      }
                    })
                    .catch(() => {});
                } else if (list.length > 1 && list[0]?.id) {
                  loadedIdRef.current = list[0].id;
                  setSelectedVideoIdRef.current?.(list[0].id);
                  event.target?.loadVideoById?.(list[0].id);
                }
              }
            },
            onError: () => {
              if (cancelled) return;
              const list = queueRef.current;
              if (list.length > 1) {
                const nextVideo = list[(indexRef.current + 1) % list.length];
                if (nextVideo?.id && nextVideo.id !== loadedIdRef.current) {
                  loadedIdRef.current = nextVideo.id;
                  setSelectedVideoIdRef.current?.(nextVideo.id);
                  playerRef.current?.loadVideoById?.(nextVideo.id);
                }
              }
            },
          },
        });
      })
      .catch(() => {
        // Fallback handled gracefully by UI
      });

    return () => {
      cancelled = true;
      readyRef.current = false;
      setPlayerReady(false);
      setIsPlaying(false);
      playerRef.current?.destroy?.();
      playerRef.current = null;
    };
  }, [playerActivated]);

  // Sync external video selection changes (e.g. after Refresh Queue or Up Next tap)
  useEffect(() => {
    if (!playerActivated || !playerReady || !readyRef.current || !playerRef.current || !currentVideo?.id) return;
    if (loadedIdRef.current === currentVideo.id) return;
    loadedIdRef.current = currentVideo.id;
    try {
      if (isPlaying) {
        playerRef.current.loadVideoById?.(currentVideo.id);
      } else {
        playerRef.current.cueVideoById?.(currentVideo.id);
      }
    } catch {}
  }, [currentVideo?.id, isPlaying, playerActivated, playerReady]);

  const flushCircuitListenToCloud = useCallback(() => {
    if (!circuitModeRef.current || !onPersistRef.current) return;
    const currentSec = stopwatchSecRef.current;
    if (currentSec > lastCloudSyncedSecRef.current) {
      lastCloudSyncedSecRef.current = currentSec;
      onPersistRef.current({ seconds: currentSec, isReset: false, syncCloud: true });
    }
  }, []);

  const isTimerActive = isPlaying || manualTimerRunning;

  // Auto-increment immersion stopwatch while YouTube OR manual audiobook timer is running
  // Uses wall-clock delta so backgrounding the browser/phone for an external audiobook stays 100% accurate!
  useEffect(() => {
    if (!isTimerActive) {
      timerAnchorMsRef.current = 0;
      flushCircuitListenToCloud();
      return undefined;
    }

    timerAnchorMsRef.current = Date.now();
    timerAnchorSecRef.current = stopwatchSecRef.current;

    const syncElapsed = () => {
      if (!timerAnchorMsRef.current) return;
      const elapsedSinceAnchor = Math.max(0, Math.floor((Date.now() - timerAnchorMsRef.current) / 1000));
      const nextSec = timerAnchorSecRef.current + elapsedSinceAnchor;
      if (nextSec <= stopwatchSecRef.current) return;
      stopwatchSecRef.current = nextSec;
      setStopwatchSec(nextSec);
      if (circuitModeRef.current && onPersistRef.current) {
        const shouldSyncCloud = nextSec - lastCloudSyncedSecRef.current >= CIRCUIT_LISTEN_CLOUD_SYNC_INTERVAL_SEC;
        if (shouldSyncCloud) {
          lastCloudSyncedSecRef.current = nextSec;
        }
        onPersistRef.current({ seconds: nextSec, isReset: false, syncCloud: shouldSyncCloud });
      }
    };

    const interval = window.setInterval(syncElapsed, 1000);
    const handleResume = () => {
      if (document.visibilityState === "visible") {
        syncElapsed();
      }
    };
    document.addEventListener("visibilitychange", handleResume);
    window.addEventListener("focus", syncElapsed);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", handleResume);
      window.removeEventListener("focus", syncElapsed);
    };
  }, [flushCircuitListenToCloud, isTimerActive]);

  // Persist mid-session circuit listening time when switching tabs, backgrounding mobile, or unmounting
  useEffect(() => {
    if (!circuitMode) return undefined;
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        flushCircuitListenToCloud();
      }
    };
    const handlePageHide = () => {
      flushCircuitListenToCloud();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("pagehide", handlePageHide);
      flushCircuitListenToCloud();
    };
  }, [circuitMode, flushCircuitListenToCloud]);

  const handleTogglePlay = useCallback(() => {
    hapticTap();
    if (!playerActivated) {
      setPlayerActivated(true);
      return;
    }
    const player = playerRef.current;
    if (!readyRef.current || !player) return;
    try {
      if (isPlaying) player.pauseVideo?.();
      else player.playVideo?.();
    } catch {}
  }, [isPlaying, playerActivated]);

  const handleSkip = useCallback(() => {
    hapticTap();
    if (!queue.length) return;
    const next = queue[(currentIndex + 1) % queue.length];
    if (next?.id) {
      loadedIdRef.current = next.id;
      setSelectedVideoId(next.id);
      if (playerActivated && readyRef.current && playerRef.current) {
        playerRef.current.loadVideoById?.(next.id);
      }
    }
  }, [currentIndex, playerActivated, queue, setSelectedVideoId]);

  const handleRefreshQueue = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    setRefreshMsg("");
    try {
      const result = await generateYoutubeQueue({
        reason: "manual_queue_refresh",
        currentVideoIds: queue.map((v) => v.id).filter(Boolean),
      });
      if (!result?.ok) {
        setRefreshMsg(result?.error?.message || "Could not refresh queue.");
      } else if (result?.quotaExceeded) {
        setRefreshMsg("YouTube quota temporarily reached.");
      } else {
        const firstVideoId = result?.snapshot?.accountVideos?.[0]?.id;
        if (firstVideoId && readyRef.current && playerRef.current) {
          loadedIdRef.current = firstVideoId;
          playerRef.current.cueVideoById?.(firstVideoId);
        }
        setRefreshMsg("Fresh queue ready.");
        onNotify?.("Queue refreshed");
        window.setTimeout(() => setRefreshMsg(""), 3000);
      }
    } catch {
      setRefreshMsg("Could not refresh queue.");
    } finally {
      setRefreshing(false);
    }
  }, [generateYoutubeQueue, onNotify, queue, refreshing]);

  const isCurrentVideoLiked = Boolean(currentVideo?.id && likedVideoIdSet?.has(currentVideo.id));

  const handleToggleLike = useCallback(
    (video = currentVideo) => {
      if (!video?.id || !togglePreferredVideo) return;
      hapticTap();
      const result = togglePreferredVideo(video);
      onNotify?.(result?.liked ? "Liked · slightly boosted in future queues" : "Like removed");
    },
    [currentVideo, onNotify, togglePreferredVideo],
  );

  const handleToggleManualTimer = useCallback(() => {
    hapticTap();
    if (isTimerActive) {
      setManualTimerRunning(false);
      if (isPlaying && readyRef.current && playerRef.current) {
        try {
          playerRef.current.pauseVideo?.();
        } catch {}
      }
    } else {
      setManualTimerRunning(true);
    }
  }, [isPlaying, isTimerActive]);

  const handleResetStopwatch = useCallback(() => {
    setManualTimerRunning(false);
    timerAnchorMsRef.current = 0;
    timerAnchorSecRef.current = 0;
    stopwatchSecRef.current = 0;
    lastCloudSyncedSecRef.current = 0;
    setStopwatchSec(0);
    if (circuitModeRef.current && onPersistRef.current) {
      localResetAtRef.current = Date.now();
      onPersistRef.current({ seconds: 0, isReset: true, syncCloud: true });
    }
  }, []);

  const handleBank = useCallback(
    (advanceAfter = false) => {
      setManualTimerRunning(false);
      timerAnchorMsRef.current = 0;
      timerAnchorSecRef.current = 0;
      if (stopwatchSec >= 10) {
        hapticBank();
        onBankListeningSeconds?.(stopwatchSec);
        onNotify?.(`Banked ${Math.max(1, Math.round(stopwatchSec / 60))}m listening`);
        stopwatchSecRef.current = 0;
        lastCloudSyncedSecRef.current = 0;
        setStopwatchSec(0);
        if (circuitModeRef.current && onPersistRef.current) {
          localResetAtRef.current = Date.now();
          onPersistRef.current({ seconds: 0, isReset: true, syncCloud: true });
        }
      }
      if (advanceAfter) {
        onCompleteStage?.();
      }
    },
    [onBankListeningSeconds, onCompleteStage, onNotify, stopwatchSec],
  );

  const filteredChannels = useMemo(() => {
    const q = channelQuery.trim().toLowerCase();
    if (!q) return subscribedChannels;
    return subscribedChannels.filter((ch) =>
      `${ch.name} ${ch.handle || ""} ${ch.category || ""}`.toLowerCase().includes(q),
    );
  }, [channelQuery, subscribedChannels]);

  const currentChannelAvatar = useMemo(() => {
    if (currentVideo?.channelThumbnail) return currentVideo.channelThumbnail;
    const match = subscribedChannels.find(
      (ch) =>
        (currentVideo?.channelId && (ch.channelId === currentVideo.channelId || ch.id === currentVideo.channelId)) ||
        (currentVideo?.channel && ch.name === currentVideo.channel),
    );
    return match?.thumbnail || match?.avatar || "";
  }, [currentVideo?.channel, currentVideo?.channelId, currentVideo?.channelThumbnail, subscribedChannels]);

  const targetSec = targetMinutes * 60;
  const targetPct = targetSec > 0 ? Math.min(100, (stopwatchSec / targetSec) * 100) : 0;
  const targetMet = targetSec > 0 && stopwatchSec >= targetSec;
  const hasUnbanked = stopwatchSec >= 10;
  const bankedLabel = stopwatchSec >= 60
    ? `${Math.max(1, Math.round(stopwatchSec / 60))}m`
    : `${stopwatchSec}s`;

  return (
    <div style={{ display: "grid", gap: "12px" }}>
      {/* Flexible Session Target Picker in Circuit Mode */}
      {circuitMode && (
        <div className={styles.card} style={{ padding: "12px 14px", display: "grid", gap: "8px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "6px", flex: 1 }}>
              {[
                { mins: 10, label: "10m" },
                { mins: 20, label: "20m" },
                { mins: 30, label: "30m" },
                { mins: 0, label: "∞" },
              ].map((opt) => (
                <button
                  key={opt.mins}
                  type="button"
                  className={targetMinutes === opt.mins ? styles.primaryBtn : styles.secondaryBtn}
                  style={{ padding: "6px 4px", fontSize: "12px" }}
                  onClick={() => setTargetMinutes(opt.mins)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className={`${styles.badge} ${stopwatchSec >= targetSec && targetSec > 0 ? styles.badgeEmerald : styles.badgeAccent}`}>
              {targetMinutes > 0 ? `${Math.floor(stopwatchSec / 60)}/${targetMinutes}m` : "∞"}
            </span>
          </div>

          {targetSec > 0 && (
            <div style={{ height: "5px", borderRadius: "999px", background: "var(--k-surface-soft)", overflow: "hidden" }}>
              <div
                style={{
                  height: "100%",
                  width: `${targetPct}%`,
                  background: targetMet ? "var(--k-emerald)" : "var(--k-accent)",
                  transition: "width 400ms ease",
                }}
              />
            </div>
          )}
          {targetMet && (
            <div style={{ fontSize: "11.5px", fontWeight: 700, color: "var(--k-emerald)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
              <span>Goal reached! Tap Bank &amp; Next to log your time and continue.</span>
            </div>
          )}
        </div>
      )}

      {/* Main YouTube Player Card — Pure Thumbnail when idle (zero YouTube overlay clutter!) */}
      <section className={styles.card}>
        <div className={styles.videoFrame}>
          {playerActivated ? (
            <div ref={hostRef} className={styles.videoHost} />
          ) : (
            <button
              type="button"
              onClick={handleTogglePlay}
              aria-label={`Play ${currentVideo.title}`}
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                padding: 0,
                border: "none",
                background: "#0f172a",
                cursor: "pointer",
                display: "block",
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={
                  thumbFallback
                    ? `https://i.ytimg.com/vi/${currentVideo.id}/hqdefault.jpg`
                    : currentVideo.thumbnail || `https://i.ytimg.com/vi/${currentVideo.id}/maxresdefault.jpg`
                }
                alt={currentVideo.title}
                onError={() => {
                  if (!thumbFallback) setThumbFallback(true);
                }}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  display: "block",
                }}
              />
            </button>
          )}
        </div>

        <VideoProgress
          key={currentVideo.id}
          playerRef={playerRef}
          loadedIdRef={loadedIdRef}
          ready={playerReady}
          playing={isPlaying}
        />

        <div style={{ marginTop: "12px", display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
          <ChannelAvatar src={currentChannelAvatar} name={currentVideo.channel} size={36} />
          <div style={{ minWidth: 0, display: "grid", gap: "2px", flex: 1 }}>
            <div style={{ fontSize: "14.5px", fontWeight: 800, lineHeight: 1.32, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
              {currentVideo.title}
            </div>
            <div className={styles.cardSub}>
              {currentVideo.channel}
              {formatPublishedAge(currentVideo.published) ? ` · ${formatPublishedAge(currentVideo.published)}` : ""}
              {` · ${currentIndex + 1} / ${queue.length}`}
            </div>
          </div>
        </div>

        <div className={styles.watchControls}>
          <button
            type="button"
            className={`${styles.watchBtn} ${styles.watchBtnPrimary}`}
            onClick={handleTogglePlay}
            aria-label={isPlaying ? "Pause" : "Play"}
          >
            {isPlaying ? <Pause size={18} /> : <Play size={18} />}
          </button>
          <button type="button" className={styles.watchBtn} onClick={handleSkip} aria-label="Skip video">
            <SkipForward size={18} />
          </button>
          <button
            type="button"
            className={`${styles.watchBtn} ${isCurrentVideoLiked ? styles.watchBtnLiked : ""}`}
            onClick={() => handleToggleLike(currentVideo)}
            aria-label={isCurrentVideoLiked ? "Remove like" : "Like video"}
            aria-pressed={isCurrentVideoLiked}
            title={
              isCurrentVideoLiked
                ? "Liked — slightly boosted in future queues"
                : "Like to see this video and channel slightly more often"
            }
          >
            <Heart size={17} fill={isCurrentVideoLiked ? "currentColor" : "none"} />
          </button>
          <button
            type="button"
            className={styles.watchBtn}
            onClick={handleRefreshQueue}
            disabled={refreshing}
            aria-label="Refresh queue"
          >
            <RefreshCcw
              size={17}
              className={refreshing ? "animate-spin" : undefined}
              style={{ animationDirection: "reverse" }}
            />
          </button>
          <button
            type="button"
            className={styles.watchBtn}
            onClick={() => setSheet("queue")}
            aria-label="Up next queue"
          >
            <ListVideo size={18} />
          </button>
        </div>

        {refreshMsg || youtubeStatusMessage ? (
          <div style={{ marginTop: "10px", fontSize: "12px", color: "var(--k-text-muted)" }}>
            {refreshMsg || youtubeStatusMessage}
          </div>
        ) : null}

        {/* Live Immersion Stopwatch Bar (Play/Pause works standalone for audiobooks/external audio!) */}
        <div
          style={{
            marginTop: "14px",
            padding: "10px 12px",
            borderRadius: "14px",
            background: "var(--k-surface-soft)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <span
              style={{
                width: "8px",
                height: "8px",
                borderRadius: "999px",
                background: isTimerActive ? "var(--k-emerald)" : "var(--k-text-muted)",
              }}
            />
            <span style={{ fontSize: "16px", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
              {formatClock(stopwatchSec)}
            </span>
          </div>
          <div style={{ display: "flex", gap: "6px" }}>
            <button
              type="button"
              className={isTimerActive ? styles.secondaryBtn : styles.primaryBtn}
              style={{
                width: "36px",
                height: "36px",
                padding: 0,
                borderRadius: "11px",
              }}
              onClick={handleToggleManualTimer}
              aria-label={isTimerActive ? "Pause timer" : "Start timer"}
              title={isTimerActive ? "Pause timer" : "Start timer (works for audiobooks & external audio)"}
            >
              {isTimerActive ? <Pause size={15} /> : <Play size={15} />}
            </button>
            <button
              type="button"
              className={styles.iconBtn}
              style={{ width: "36px", height: "36px" }}
              onClick={handleResetStopwatch}
              disabled={!stopwatchSec}
              aria-label="リセット"
            >
              <RotateCcw size={15} />
            </button>
            <button
              type="button"
              className={styles.primaryBtn}
              style={{ width: "36px", height: "36px", padding: 0, background: "var(--k-emerald)" }}
              onClick={() => handleBank(false)}
              disabled={stopwatchSec < 10}
              aria-label="記録する"
            >
              <Check size={17} />
            </button>
          </div>
        </div>

        <div style={{ display: "flex", gap: "8px", marginTop: "12px", flexWrap: "wrap" }}>
          <button
            type="button"
            className={styles.secondaryBtn}
            style={{ flex: "1 1 110px" }}
            onClick={() => setSheet("channels")}
            aria-label="Channels"
          >
            <SlidersHorizontal size={16} /> {subscribedChannels.filter((c) => c.enabled !== false).length} Channels
          </button>
          {!youtubeConnected ? (
            <button
              type="button"
              className={styles.primaryBtn}
              style={{ flex: "1 1 110px" }}
              onClick={() => void forceReconnectYoutube?.()}
            >
              Connect
            </button>
          ) : (
            <button
              type="button"
              className={styles.secondaryBtn}
              style={{ flex: "1 1 110px" }}
              onClick={onOpenShorts}
              aria-label="Shorts"
            >
              <Film size={16} /> Shorts
            </button>
          )}
        </div>

        {circuitMode && (
          <button
            type="button"
            className={styles.primaryBtn}
            style={{
              width: "100%",
              marginTop: "10px",
              padding: "13px 16px",
              background: targetMet ? "var(--k-emerald)" : "var(--k-accent)",
            }}
            onClick={() => handleBank(true)}
            aria-label={hasUnbanked ? `Bank ${bankedLabel} and go to next stage` : "Next stage"}
          >
            {targetMet ? (
              <>
                <Check size={16} /> Goal Hit · Bank {bankedLabel} &amp; Next <ArrowRight size={16} />
              </>
            ) : hasUnbanked ? (
              <>
                <Check size={16} /> Bank {bankedLabel} &amp; Next <ArrowRight size={16} />
              </>
            ) : (
              <>
                Next Stage <ArrowRight size={16} />
              </>
            )}
          </button>
        )}
      </section>

      {/* Animated Queue / Channels Bottom Sheet */}
      <AnimatePresence>
        {sheet ? (
          <motion.div
            key="watch-sheet-backdrop"
            className={styles.sheetBackdrop}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => setSheet(null)}
          >
            <motion.div
              key="watch-sheet"
              className={styles.sheet}
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 420, damping: 36 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className={styles.sheetHandle} />
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <h3 className={styles.cardTitle}>
                  {sheet === "queue" ? `Up Next (${queue.length})` : "YouTube Channels"}
                </h3>
                <button type="button" className={styles.iconBtn} onClick={() => setSheet(null)}>
                  <X size={18} />
                </button>
              </div>

              {sheet === "queue" ? (
                <div className={styles.list}>
                  {queue.map((video) => {
                    const active = video.id === currentVideo.id;
                    const liked = Boolean(video.id && likedVideoIdSet?.has(video.id));
                    return (
                      <div
                        key={video.id}
                        className={styles.listRow}
                        style={active ? { borderColor: "var(--k-accent)", background: "var(--k-accent-soft)" } : undefined}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            loadedIdRef.current = video.id;
                            setSelectedVideoId(video.id);
                            playerRef.current?.loadVideoById?.(video.id);
                            setSheet(null);
                          }}
                          style={{
                            flex: 1,
                            minWidth: 0,
                            border: "none",
                            background: "transparent",
                            padding: 0,
                            textAlign: "left",
                            color: "inherit",
                            cursor: "pointer",
                          }}
                        >
                          <div style={{ fontSize: "13px", fontWeight: 700, lineHeight: 1.35 }}>{video.title}</div>
                          <div className={styles.cardSub}>
                            {video.channel}
                            {formatPublishedAge(video.published) ? ` · ${formatPublishedAge(video.published)}` : ""}
                            {video.duration ? ` · ${video.duration}` : ""}
                          </div>
                        </button>
                        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                          {active ? <span className={`${styles.badge} ${styles.badgeAccent}`}>Now</span> : null}
                          <button
                            type="button"
                            className={`${styles.queueLikeBtn} ${liked ? styles.queueLikeBtnActive : ""}`}
                            onClick={() => handleToggleLike(video)}
                            aria-label={liked ? `Remove like for ${video.title}` : `Like ${video.title}`}
                            aria-pressed={liked}
                          >
                            <Heart size={15} fill={liked ? "currentColor" : "none"} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px", width: "100%", maxWidth: "100%", minWidth: 0, flex: "1 1 auto" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", minWidth: 0 }}>
                    <span className={styles.cardSub}>
                      {subscribedChannels.filter((c) => c.enabled !== false).length} of {subscribedChannels.length} active
                    </span>
                    {channelQuery.trim() ? (
                      <span className={styles.cardSub}>
                        {filteredChannels.length} {filteredChannels.length === 1 ? "match" : "matches"}
                      </span>
                    ) : null}
                  </div>
                  <div style={{ position: "relative", width: "100%", minWidth: 0 }}>
                    <Search
                      size={15}
                      style={{
                        position: "absolute",
                        left: "12px",
                        top: "50%",
                        transform: "translateY(-50%)",
                        color: "var(--k-text-muted)",
                        pointerEvents: "none",
                      }}
                    />
                    <input
                      type="text"
                      className={styles.input}
                      style={{ paddingLeft: "36px", paddingRight: channelQuery ? "36px" : "13px", fontSize: "14px" }}
                      placeholder="Search all channels…"
                      value={channelQuery}
                      onChange={(e) => setChannelQuery(e.target.value)}
                    />
                    {channelQuery ? (
                      <button
                        type="button"
                        onClick={() => setChannelQuery("")}
                        aria-label="Clear channel search"
                        style={{
                          position: "absolute",
                          right: "8px",
                          top: "50%",
                          transform: "translateY(-50%)",
                          width: "26px",
                          height: "26px",
                          borderRadius: "999px",
                          border: "none",
                          background: "transparent",
                          color: "var(--k-text-muted)",
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          cursor: "pointer",
                        }}
                      >
                        <X size={14} />
                      </button>
                    ) : null}
                  </div>
                  <div
                    className={styles.list}
                    style={{
                      maxHeight: "52dvh",
                      overflowY: "auto",
                      overflowX: "hidden",
                      WebkitOverflowScrolling: "touch",
                      width: "100%",
                      minWidth: 0,
                      paddingRight: "2px",
                      boxSizing: "border-box",
                    }}
                  >
                    {filteredChannels.length === 0 ? (
                      <div style={{ textAlign: "center", padding: "20px 8px", color: "var(--k-text-muted)", fontSize: "13px" }}>
                        No channels match &ldquo;{channelQuery}&rdquo;
                      </div>
                    ) : (
                      filteredChannels.slice(0, 150).map((ch) => {
                        const enabled = ch.enabled !== false;
                        const chKey = ch.channelId || ch.id;
                        return (
                          <button
                            key={chKey}
                            type="button"
                            className={styles.listRow}
                            style={{
                              padding: "9px 10px",
                              opacity: enabled ? 1 : 0.65,
                              width: "100%",
                              maxWidth: "100%",
                              minWidth: 0,
                              overflow: "hidden",
                            }}
                            onClick={() => {
                              hapticTap();
                              toggleChannelEnabled?.(chKey);
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0, flex: 1, overflow: "hidden" }}>
                              <ChannelAvatar src={ch.thumbnail || ch.avatar} name={ch.name} size={36} />
                              <div style={{ minWidth: 0, flex: 1, overflow: "hidden" }}>
                                <div
                                  style={{
                                    fontSize: "13.5px",
                                    fontWeight: 700,
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {ch.name}
                                </div>
                                {(ch.handle || ch.category) && (
                                  <div
                                    className={styles.cardSub}
                                    style={{
                                      overflow: "hidden",
                                      textOverflow: "ellipsis",
                                      whiteSpace: "nowrap",
                                    }}
                                  >
                                    {ch.handle || ch.category}
                                  </div>
                                )}
                              </div>
                            </div>
                            <span
                              className={`${styles.badge} ${enabled ? styles.badgeEmerald : ""}`}
                              style={{ flexShrink: 0 }}
                            >
                              {enabled ? "ON" : "OFF"}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
