"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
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
import { preloadYouTubePlayerApi } from "@/components/features/listening/shorts/useShortsPlayer";
import styles from "./Kotonoha.module.css";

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

export default function WatchTab({ onOpenShorts, onBankListeningSeconds, onNotify }) {
  const {
    youtubeConnected,
    accountVideos,
    subscribedChannels,
    selectedVideoId,
    setSelectedVideoId,
    generateYoutubeQueue,
    forceReconnectYoutube,
    toggleChannelEnabled,
  } = useYoutubeSession();

  const queue = useMemo(
    () => (accountVideos?.length ? accountVideos : SEEDED_VIDEOS),
    [accountVideos],
  );
  const currentIndex = useMemo(() => {
    const idx = queue.findIndex((v) => v.id === selectedVideoId);
    return idx >= 0 ? idx : 0;
  }, [queue, selectedVideoId]);
  const currentVideo = queue[currentIndex] || queue[0] || { id: DEFAULT_VIDEO_ID, title: "Listening Queue", channel: "YouTube" };

  const hostRef = useRef(null);
  const playerRef = useRef(null);
  const readyRef = useRef(false);
  const loadedIdRef = useRef("");
  const [isPlaying, setIsPlaying] = useState(false);
  const [stopwatchSec, setStopwatchSec] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMsg, setRefreshMsg] = useState("");
  const [sheet, setSheet] = useState(null); // "queue" | "channels" | null
  const [channelQuery, setChannelQuery] = useState("");

  useEffect(() => {
    preloadYouTubePlayerApi();
  }, []);

  // Mount lightweight YouTube iframe player
  useEffect(() => {
    let cancelled = false;
    let poll;

    function mount() {
      if (cancelled || !hostRef.current || !window.YT?.Player || playerRef.current) return;
      const mountEl = document.createElement("div");
      hostRef.current.replaceChildren(mountEl);
      loadedIdRef.current = currentVideo.id;
      playerRef.current = new window.YT.Player(mountEl, {
        width: "100%",
        height: "100%",
        videoId: currentVideo.id,
        playerVars: {
          playsinline: 1,
          rel: 0,
          modestbranding: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: () => {
            readyRef.current = true;
          },
          onStateChange: (event) => {
            const state = window.YT?.PlayerState;
            if (!state) return;
            setIsPlaying(event.data === state.PLAYING);
            if (event.data === state.ENDED) {
              const next = queue[(currentIndex + 1) % queue.length];
              if (next?.id) setSelectedVideoId(next.id);
            }
          },
        },
      });
    }

    if (window.YT?.Player) {
      mount();
    } else {
      poll = window.setInterval(() => {
        if (window.YT?.Player) {
          window.clearInterval(poll);
          mount();
        }
      }, 150);
    }

    return () => {
      cancelled = true;
      window.clearInterval(poll);
      readyRef.current = false;
      playerRef.current?.destroy?.();
      playerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!readyRef.current || !playerRef.current || !currentVideo?.id) return;
    if (loadedIdRef.current === currentVideo.id) return;
    loadedIdRef.current = currentVideo.id;
    if (isPlaying) {
      playerRef.current.loadVideoById?.(currentVideo.id);
    } else {
      playerRef.current.cueVideoById?.(currentVideo.id);
    }
  }, [currentVideo?.id, isPlaying]);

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
    if (isPlaying) player.pauseVideo?.();
    else player.playVideo?.();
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
        setRefreshMsg("Fresh queue loaded.");
        onNotify?.("Queue refreshed");
        window.setTimeout(() => setRefreshMsg(""), 3000);
      }
    } catch {
      setRefreshMsg("Could not refresh queue.");
    } finally {
      setRefreshing(false);
    }
  }, [generateYoutubeQueue, onNotify, queue, refreshing]);

  const handleBank = useCallback(() => {
    if (stopwatchSec < 10) return;
    onBankListeningSeconds?.(stopwatchSec);
    setStopwatchSec(0);
    onNotify?.(`Banked ${Math.max(1, Math.round(stopwatchSec / 60))}m listening`);
  }, [onBankListeningSeconds, onNotify, stopwatchSec]);

  const filteredChannels = useMemo(() => {
    const q = channelQuery.trim().toLowerCase();
    if (!q) return subscribedChannels;
    return subscribedChannels.filter((ch) =>
      `${ch.name} ${ch.handle || ""}`.toLowerCase().includes(q),
    );
  }, [channelQuery, subscribedChannels]);

  return (
    <div style={{ display: "grid", gap: "14px" }}>
      {/* One-Tap Shorts Banner */}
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
              width: "44px",
              height: "44px",
              borderRadius: "14px",
              background: "var(--k-accent)",
              color: "#fff",
              display: "grid",
              placeItems: "center",
              flexShrink: 0,
            }}
          >
            <Film size={21} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: "15px", fontWeight: 800 }}>Japanese Shorts Feed</div>
            <div className={styles.cardSub}>40+ native channels · adapts to your likes</div>
          </div>
        </div>
        <span className={`${styles.badge} ${styles.badgeAccent}`}>
          <Sparkles size={12} /> Open
        </span>
      </button>

      {/* Main YouTube Queue Player Card */}
      <section className={styles.card}>
        <div className={styles.videoFrame}>
          <div ref={hostRef} className={styles.videoHost} />
        </div>

        <div style={{ marginTop: "12px", display: "grid", gap: "3px" }}>
          <div style={{ fontSize: "15px", fontWeight: 800, lineHeight: 1.3 }}>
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

        {refreshMsg ? (
          <div style={{ marginTop: "10px", fontSize: "12px", color: "var(--k-text-muted)" }}>
            {refreshMsg}
          </div>
        ) : null}

        {/* Auto-tracking Immersion Stopwatch Bar */}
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
            <span style={{ fontSize: "15px", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
              {formatClock(stopwatchSec)}
            </span>
            <span className={styles.cardSub}>{isPlaying ? "Tracking" : "Session timer"}</span>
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
              onClick={handleBank}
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
          {!youtubeConnected && (
            <button
              type="button"
              className={styles.primaryBtn}
              style={{ flex: 1 }}
              onClick={() => void forceReconnectYoutube?.()}
            >
              Connect YouTube
            </button>
          )}
        </div>
      </section>

      {/* Queue / Channels Bottom Sheet */}
      {sheet && (
        <div className={styles.sheetBackdrop} onClick={() => setSheet(null)}>
          <div className={styles.sheet} onClick={(e) => e.stopPropagation()}>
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
                        setSelectedVideoId(video.id);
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
          </div>
        </div>
      )}
    </div>
  );
}
