"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Check,
  Film,
  ListVideo,
  Pause,
  Play,
  RefreshCcw,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { useYoutubeSession } from "@/hooks/useYoutubeSession";
import { DEFAULT_VIDEO_ID, SEEDED_VIDEOS } from "@/lib/youtubeDefaults";
import styles from "./Kotonoha.module.css";

const YT_API_SRC = "https://www.youtube.com/iframe_api";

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

export default function WatchTab({
  circuitMode = false,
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

  const currentVideo = selectedVideo?.id
    ? selectedVideo
    : queue[currentIndex] || queue[0] || {
        id: DEFAULT_VIDEO_ID,
        title: "Listening Queue",
        channel: "YouTube",
      };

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
  const [isPlaying, setIsPlaying] = useState(false);
  const [stopwatchSec, setStopwatchSec] = useState(0);
  const [targetMinutes, setTargetMinutes] = useState(20); // 10 | 20 | 30 | 0 (Open)
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMsg, setRefreshMsg] = useState("");
  const [sheet, setSheet] = useState(null); // "queue" | "channels" | null
  const [channelQuery, setChannelQuery] = useState("");

  // Mount YouTube IFrame Player reliably on mobile iOS/Android
  useEffect(() => {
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
            playsinline: 1,
            controls: 1,
            rel: 0,
            modestbranding: 1,
            enablejsapi: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              if (cancelled) return;
              readyRef.current = true;
              setPlayerReady(true);
            },
            onStateChange: (event) => {
              if (cancelled) return;
              const YTState = window.YT?.PlayerState;
              if (!YTState) return;
              const playing = event.data === YTState.PLAYING;
              setIsPlaying(playing);
              if (event.data === YTState.ENDED) {
                const list = queueRef.current;
                if (list.length > 1) {
                  const nextVideo = list[(indexRef.current + 1) % list.length];
                  if (nextVideo?.id) {
                    loadedIdRef.current = nextVideo.id;
                    setSelectedVideoIdRef.current?.(nextVideo.id);
                    event.target?.loadVideoById?.(nextVideo.id);
                  }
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
  }, []);

  // Sync external video selection changes (e.g. after Refresh Queue or Up Next tap)
  useEffect(() => {
    if (!playerReady || !readyRef.current || !playerRef.current || !currentVideo?.id) return;
    if (loadedIdRef.current === currentVideo.id) return;
    loadedIdRef.current = currentVideo.id;
    try {
      if (isPlaying) {
        playerRef.current.loadVideoById?.(currentVideo.id);
      } else {
        playerRef.current.cueVideoById?.(currentVideo.id);
      }
    } catch {}
  }, [currentVideo?.id, isPlaying, playerReady]);

  // Auto-increment immersion stopwatch while playing
  useEffect(() => {
    if (!isPlaying) return undefined;
    const interval = window.setInterval(() => {
      setStopwatchSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isPlaying]);

  const handleTogglePlay = useCallback(() => {
    const player = playerRef.current;
    if (!readyRef.current || !player) return;
    try {
      if (isPlaying) player.pauseVideo?.();
      else player.playVideo?.();
    } catch {}
  }, [isPlaying]);

  const handleSkip = useCallback(() => {
    if (!queue.length) return;
    const next = queue[(currentIndex + 1) % queue.length];
    if (next?.id) {
      loadedIdRef.current = next.id;
      setSelectedVideoId(next.id);
      if (readyRef.current && playerRef.current) {
        playerRef.current.loadVideoById?.(next.id);
      }
    }
  }, [currentIndex, queue, setSelectedVideoId]);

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

  const handleBank = useCallback(
    (advanceAfter = false) => {
      if (stopwatchSec >= 10) {
        onBankListeningSeconds?.(stopwatchSec);
        onNotify?.(`Banked ${Math.max(1, Math.round(stopwatchSec / 60))}m listening`);
        setStopwatchSec(0);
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
      `${ch.name} ${ch.handle || ""}`.toLowerCase().includes(q),
    );
  }, [channelQuery, subscribedChannels]);

  const targetSec = targetMinutes * 60;
  const targetPct = targetSec > 0 ? Math.min(100, (stopwatchSec / targetSec) * 100) : 0;

  return (
    <div style={{ display: "grid", gap: "12px" }}>
      {/* Flexible Session Target Picker in Circuit Mode */}
      {circuitMode && (
        <div className={styles.card} style={{ padding: "14px 16px", display: "grid", gap: "10px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div className={styles.eyebrow}>Stage 3 · Native Listening</div>
              <div style={{ fontSize: "14px", fontWeight: 800, marginTop: "2px" }}>
                Watch as long as you want
              </div>
            </div>
            <span className={`${styles.badge} ${stopwatchSec >= targetSec && targetSec > 0 ? styles.badgeEmerald : styles.badgeAccent}`}>
              {targetMinutes > 0 ? `${Math.floor(stopwatchSec / 60)}/${targetMinutes}m` : "Open"}
            </span>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "6px" }}>
            {[
              { mins: 10, label: "10m" },
              { mins: 20, label: "20m" },
              { mins: 30, label: "30m" },
              { mins: 0, label: "Open" },
            ].map((opt) => (
              <button
                key={opt.mins}
                type="button"
                className={targetMinutes === opt.mins ? styles.primaryBtn : styles.secondaryBtn}
                style={{ padding: "7px 4px", fontSize: "12px" }}
                onClick={() => setTargetMinutes(opt.mins)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {targetSec > 0 && (
            <div style={{ height: "5px", borderRadius: "999px", background: "var(--k-surface-soft)", overflow: "hidden" }}>
              <div
                style={{
                  height: "100%",
                  width: `${targetPct}%`,
                  background: targetPct >= 100 ? "var(--k-emerald)" : "var(--k-accent)",
                  transition: "width 400ms ease",
                }}
              />
            </div>
          )}
        </div>
      )}

      {/* Main YouTube Player Card */}
      <section className={styles.card}>
        <div className={styles.videoFrame}>
          <div ref={hostRef} className={styles.videoHost} />
        </div>

        <div style={{ marginTop: "12px", display: "grid", gap: "3px" }}>
          <div style={{ fontSize: "15px", fontWeight: 800, lineHeight: 1.35 }}>
            {currentVideo.title}
          </div>
          <div className={styles.cardSub}>
            {currentVideo.channel} · {currentIndex + 1} / {queue.length}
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
            className={styles.watchBtn}
            onClick={handleRefreshQueue}
            disabled={refreshing}
            aria-label="Refresh queue"
          >
            <RefreshCcw size={17} className={refreshing ? "animate-spin" : undefined} />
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

        {/* Live Immersion Stopwatch Bar */}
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
                background: isPlaying ? "var(--k-emerald)" : "var(--k-text-muted)",
              }}
            />
            <span style={{ fontSize: "16px", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
              {formatClock(stopwatchSec)}
            </span>
            <span className={styles.cardSub}>{isPlaying ? "Tracking" : "Tap video to play"}</span>
          </div>
          <div style={{ display: "flex", gap: "6px" }}>
            <button
              type="button"
              className={styles.iconBtn}
              style={{ width: "34px", height: "34px" }}
              onClick={() => setStopwatchSec(0)}
              disabled={!stopwatchSec}
              aria-label="Reset timer"
            >
              <RotateCcw size={15} />
            </button>
            <button
              type="button"
              className={styles.primaryBtn}
              style={{ padding: "7px 12px", fontSize: "12px" }}
              onClick={() => handleBank(false)}
              disabled={stopwatchSec < 10}
            >
              <Check size={14} /> Bank
            </button>
          </div>
        </div>

        <div style={{ display: "flex", gap: "8px", marginTop: "12px" }}>
          <button
            type="button"
            className={styles.secondaryBtn}
            style={{ flex: 1 }}
            onClick={() => setSheet("channels")}
          >
            <SlidersHorizontal size={15} /> Channels ({subscribedChannels.filter((c) => c.enabled !== false).length})
          </button>
          {!youtubeConnected ? (
            <button
              type="button"
              className={styles.primaryBtn}
              style={{ flex: 1 }}
              onClick={() => void forceReconnectYoutube?.()}
            >
              Connect YouTube
            </button>
          ) : (
            <button
              type="button"
              className={styles.secondaryBtn}
              style={{ flex: 1 }}
              onClick={onOpenShorts}
            >
              <Film size={15} /> Shorts Feed
            </button>
          )}
        </div>

        {circuitMode && (
          <button
            type="button"
            className={styles.primaryBtn}
            style={{ width: "100%", marginTop: "12px", padding: "12px" }}
            onClick={() => handleBank(true)}
          >
            {stopwatchSec >= 10 ? "Bank Time & Continue to Output" : "Continue to Output"}
            <ArrowRight size={16} />
          </button>
        )}
      </section>

      {/* One-Tap Shorts Banner when in standalone Watch tab */}
      {!circuitMode && (
        <button
          type="button"
          onClick={onOpenShorts}
          className={styles.card}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            textAlign: "left",
            cursor: "pointer",
            background: "linear-gradient(135deg, var(--k-accent-soft) 0%, var(--k-indigo-soft) 100%)",
            borderColor: "var(--k-border-strong)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
            <div
              style={{
                width: "42px",
                height: "42px",
                borderRadius: "14px",
                background: "var(--k-accent)",
                color: "#fff",
                display: "grid",
                placeItems: "center",
                flexShrink: 0,
              }}
            >
              <Film size={20} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: "15px", fontWeight: 800 }}>Japanese Shorts Feed</div>
              <div className={styles.cardSub}>40+ native channels · learns from your likes</div>
            </div>
          </div>
          <span className={`${styles.badge} ${styles.badgeAccent}`}>
            <Sparkles size={12} /> Open
          </span>
        </button>
      )}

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
                    return (
                      <button
                        key={video.id}
                        type="button"
                        className={styles.listRow}
                        style={active ? { borderColor: "var(--k-accent)", background: "var(--k-accent-soft)" } : undefined}
                        onClick={() => {
                          loadedIdRef.current = video.id;
                          setSelectedVideoId(video.id);
                          playerRef.current?.loadVideoById?.(video.id);
                          setSheet(null);
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: "13px", fontWeight: 700, lineHeight: 1.35 }}>{video.title}</div>
                          <div className={styles.cardSub}>{video.channel}</div>
                        </div>
                        {active ? <span className={`${styles.badge} ${styles.badgeAccent}`}>Now</span> : null}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div style={{ display: "grid", gap: "10px" }}>
                  <input
                    type="text"
                    className={styles.input}
                    placeholder="Search channels…"
                    value={channelQuery}
                    onChange={(e) => setChannelQuery(e.target.value)}
                  />
                  <div className={styles.list}>
                    {filteredChannels.slice(0, 60).map((ch) => {
                      const enabled = ch.enabled !== false;
                      return (
                        <button
                          key={ch.channelId || ch.id}
                          type="button"
                          className={styles.listRow}
                          onClick={() => toggleChannelEnabled?.(ch.channelId || ch.id)}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: "13px", fontWeight: 700 }}>{ch.name}</div>
                            <div className={styles.cardSub}>{ch.handle || ch.category}</div>
                          </div>
                          <span className={`${styles.badge} ${enabled ? styles.badgeEmerald : ""}`}>
                            {enabled ? "ON" : "OFF"}
                          </span>
                        </button>
                      );
                    })}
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
