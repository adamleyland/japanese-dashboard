"use client";

import { createPortal } from "react-dom";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, Check, ChevronLeft, Heart, MoreHorizontal, Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { japaneseShorts } from "@/data/japaneseShorts";
import { useShortsPlayer } from "./useShortsPlayer";
import styles from "./ShortsFeed.module.css";

const starterVideos = new Map(japaneseShorts.map((video) => [video.id, video]));
const VIDEO_CACHE_MS = 24 * 60 * 60 * 1000;

function readStorage(key) {
  try { return JSON.parse(window.localStorage.getItem(key)); }
  catch { return null; }
}

function writeStorage(key, value) {
  try { window.localStorage.setItem(key, JSON.stringify(value)); }
  catch {}
}

function creatorKey(video) {
  return video.creator.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
}

function isBlocked(video, blocked) {
  return blocked.some((entry) => entry.key === creatorKey(video) ||
    (entry.channelId && entry.channelId === video.channelId));
}

function readPreferences(key) {
  const saved = readStorage(key);
  const interests = Array.isArray(saved?.interests) ? saved.interests :
    (Array.isArray(saved?.liked) ? saved.liked : []).map((id) => starterVideos.get(id)).filter(Boolean);
  return {
    seen: Array.isArray(saved?.seen) ? saved.seen : [],
    interests,
    blocked: Array.isArray(saved?.blocked) ? saved.blocked : [],
  };
}

function rankVideos(videos, { seen, interests }) {
  const seenRank = new Map(seen.map((id, index) => [id, index]));
  const score = (video) => interests.reduce((total, item) => total +
    (creatorKey(item) === creatorKey(video) ? 2 : 0) + (item.topic === video.topic ? 1 : 0), 0);
  return [...videos].sort((first, second) => {
    const firstSeen = seenRank.get(first.id);
    const secondSeen = seenRank.get(second.id);
    if (firstSeen !== undefined || secondSeen !== undefined) {
      return (secondSeen ?? Infinity) - (firstSeen ?? Infinity);
    }
    return score(second) - score(first);
  });
}

function mergeVideos(existing, incoming) {
  const videoMap = new Map(existing.map((video) => [video.id, video]));
  for (const video of incoming) {
    const curated = videoMap.get(video.id);
    videoMap.set(video.id, curated ? { ...video, ...curated } : video);
  }
  return [...videoMap.values()];
}

function getNeighbor(queue, index, direction) {
  if (queue.length < 2) return null;
  return queue[(index + direction + queue.length) % queue.length];
}

function thumbnail(video) {
  return video && `url("https://i.ytimg.com/vi/${video.id}/hqdefault.jpg")`;
}

function formatTime(seconds) {
  const minutes = String(Math.floor(seconds / 60)).padStart(2, "0");
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

export default function ShortsFeed({ userId, onClose, onBankTime }) {
  const storageKey = `jp_japanese_shorts_v1:${userId || "local"}`;
  const cacheKey = `${storageKey}:catalogue`;
  const timerKey = `${storageKey}:timer`;
  const [preferences, setPreferences] = useState(() => readPreferences(storageKey));
  const preferencesRef = useRef(preferences);
  const [catalogue, setCatalogue] = useState(() => {
    const saved = readStorage(cacheKey);
    const cached = Date.now() - saved?.at < VIDEO_CACHE_MS && Array.isArray(saved.videos) ? saved.videos : [];
    return rankVideos(mergeVideos(japaneseShorts, cached), preferences);
  });
  const [videoId, setVideoId] = useState("");
  const [unavailable, setUnavailable] = useState(() => new Set());
  const [menuOpen, setMenuOpen] = useState(false);
  const [cursor, setCursor] = useState({ source: 0 });
  const [refillError, setRefillError] = useState("");
  const [seconds, setSeconds] = useState(() => Math.max(0, Math.floor(Number(readStorage(timerKey)) || 0)));
  const elapsedRef = useRef(seconds);
  const dialogRef = useRef(null);
  const exitRef = useRef(null);
  const stageRef = useRef(null);
  const swipeTimer = useRef(null);
  const exitTimer = useRef(null);
  const pointer = useRef(null);
  const lastTap = useRef(null);
  const closedRef = useRef(false);

  const queue = catalogue.filter((video) => !isBlocked(video, preferences.blocked) && !unavailable.has(video.id));
  const index = Math.max(0, queue.findIndex((video) => video.id === videoId));
  const current = queue[index];
  const previous = getNeighbor(queue, index, -1);
  const next = getNeighbor(queue, index, 1);
  const liked = preferences.interests.some((video) => video.id === current?.id);
  const shouldRefill = (cursor?.source === 0 && !cursor.pageToken) || queue.length - index <= 8;

  const savePreferences = useCallback((update) => {
    const next = update(preferencesRef.current);
    preferencesRef.current = next;
    setPreferences(next);
    writeStorage(storageKey, next);
    return next;
  }, [storageKey]);

  const rememberSeen = useCallback((id) => {
    savePreferences((previous) => ({
      ...previous,
      seen: [id, ...previous.seen.filter((seenId) => seenId !== id)].slice(0, 1000),
    }));
  }, [savePreferences]);

  const sampleTimer = useCallback((delta) => {
    const before = Math.floor(elapsedRef.current);
    elapsedRef.current += delta;
    const total = Math.floor(elapsedRef.current);
    if (total !== before) {
      setSeconds(total);
      writeStorage(timerKey, total);
    }
  }, [timerKey]);

  const {
    hostRef,
    status,
    ready,
    isPlaying,
    soundOn,
    toggleSound,
    retry,
    flushPlayback,
    pausePlayback,
    togglePlayback,
  } = useShortsPlayer(current?.id || "", sampleTimer, true);

  useEffect(() => {
    if (!cursor || !shouldRefill || refillError) return;
    const controller = new AbortController();

    async function refill() {
      try {
        const response = await fetch(`/api/youtube/shorts?${new URLSearchParams(cursor)}`, { signal: controller.signal });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error);
        if (controller.signal.aborted) return;
        setCatalogue((previous) => mergeVideos(previous, rankVideos(payload.videos, preferencesRef.current)));
        const cached = readStorage(cacheKey);
        const cacheIsFresh = Date.now() - cached?.at < VIDEO_CACHE_MS && Array.isArray(cached.videos);
        writeStorage(cacheKey, {
          at: cacheIsFresh ? cached.at : Date.now(),
          videos: mergeVideos(cacheIsFresh ? cached.videos : [], payload.videos).slice(-800),
        });
        setCursor(payload.next);
      } catch (error) {
        if (!controller.signal.aborted) setRefillError(error.message || "More Shorts could not be loaded.");
      }
    }

    void refill();
    return () => controller.abort();
  }, [cacheKey, cursor, refillError, shouldRefill]);

  useEffect(() => {
    const dialog = dialogRef.current;
    const exitTrack = exitRef.current;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    exitTrack.scrollLeft = exitTrack.clientWidth;
    const observer = new ResizeObserver(() => {
      exitTrack.scrollLeft = exitTrack.clientWidth;
      const stage = stageRef.current;
      if (stage) stage.scrollTop = stage.clientHeight;
    });
    observer.observe(exitTrack);
    return () => {
      observer.disconnect();
      window.clearTimeout(swipeTimer.current);
      window.clearTimeout(exitTimer.current);
      dialog.close();
      document.body.style.overflow = overflow;
    };
  }, []);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (stage) stage.scrollTop = stage.clientHeight;
  }, [current?.id, menuOpen]);

  useEffect(() => {
    if (!current || status !== "unavailable") return;
    const timeout = window.setTimeout(() => {
      setUnavailable((previous) => new Set([...previous, current.id]));
      if (next) setVideoId(next.id);
    }, 600);
    return () => window.clearTimeout(timeout);
  }, [current, next, status]);

  function navigate(direction) {
    const target = direction > 0 ? next : previous;
    if (!target) {
      const stage = stageRef.current;
      if (stage) stage.scrollTop = stage.clientHeight;
      return;
    }
    window.clearTimeout(swipeTimer.current);
    pausePlayback();
    if (status === "unavailable") setUnavailable((blocked) => new Set([...blocked, current.id]));
    else if (isPlaying || status === "playing") rememberSeen(current.id);
    setVideoId(target.id);
  }

  function close() {
    if (closedRef.current) return;
    closedRef.current = true;
    pausePlayback();
    if (current && (isPlaying || status === "playing")) rememberSeen(current.id);
    if (elapsedRef.current >= 1) writeStorage(timerKey, Math.floor(elapsedRef.current));
    onClose();
  }

  function handleStageScroll(event) {
    const stage = event.currentTarget;
    window.clearTimeout(swipeTimer.current);
    if (Math.abs(stage.scrollTop - stage.clientHeight) < 2) return;
    swipeTimer.current = window.setTimeout(() => {
      const distance = stage.scrollTop - stage.clientHeight;
      if (Math.abs(distance) >= stage.clientHeight * 0.55) navigate(distance > 0 ? 1 : -1);
    }, 90);
  }

  function handleExitScroll(event) {
    const track = event.currentTarget;
    window.clearTimeout(exitTimer.current);
    if (Math.abs(track.scrollLeft - track.clientWidth) < 2) return;
    exitTimer.current = window.setTimeout(() => {
      if (track.scrollLeft < track.clientWidth * 0.45) close();
    }, 90);
  }

  function likeCurrent(allowUnlike = false) {
    if (!current || (liked && !allowUnlike)) return;
    const nextPreferences = savePreferences((previous) => ({
      ...previous,
      interests: liked ? previous.interests.filter((item) => item.id !== current.id)
        : [{ id: current.id, creator: current.creator, topic: current.topic }, ...previous.interests].slice(0, 200),
    }));
    setVideoId(current.id);
    setCatalogue((previous) => {
      const position = previous.findIndex((video) => video.id === current.id) + 1;
      return [...previous.slice(0, position), ...rankVideos(previous.slice(position), nextPreferences)];
    });
  }

  function hideCreator() {
    if (!current) return;
    pausePlayback();
    const blocked = { key: creatorKey(current), name: current.creator, channelId: current.channelId || "" };
    const nextCreator = [...queue.slice(index + 1), ...queue.slice(0, index)].find((video) => !isBlocked(video, [blocked]));
    savePreferences((previous) => ({ ...previous, blocked: [...previous.blocked, blocked] }));
    setVideoId(nextCreator?.id || "");
    setMenuOpen(false);
  }

  function resetTimer() {
    pausePlayback();
    elapsedRef.current = 0;
    setSeconds(0);
    writeStorage(timerKey, 0);
  }

  function bankTimer() {
    flushPlayback();
    const completed = Math.floor(elapsedRef.current);
    if (!completed) return;
    elapsedRef.current = 0;
    setSeconds(0);
    writeStorage(timerKey, 0);
    onBankTime(completed);
  }

  function onPointerDown(event) {
    if (!event.isPrimary || event.target.closest("button, a, [data-shorts-scroll]")) return;
    pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function onPointerUp(event) {
    const start = pointer.current;
    pointer.current = null;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (dx > 55 && dx > Math.abs(dy) * 1.25) close();
    else if (Math.abs(dy) >= 45 && Math.abs(dy) > Math.abs(dx) * 1.25) navigate(dy < 0 ? 1 : -1);
    else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
      const now = performance.now();
      const previous = lastTap.current;
      if (previous && now - previous.time < 320 && Math.hypot(start.x - previous.x, start.y - previous.y) < 28) {
        likeCurrent();
        lastTap.current = null;
      } else lastTap.current = { ...start, time: now };
    }
  }

  return createPortal(
    <dialog
      ref={dialogRef}
      aria-label="Japanese Shorts"
      className={styles.feed}
      onCancel={(event) => { event.preventDefault(); close(); }}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={() => { pointer.current = null; }}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") close();
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          navigate(event.key === "ArrowDown" ? 1 : -1);
        }
      }}
    >
      <div ref={exitRef} className={styles.exitTrack} onScroll={handleExitScroll}>
        <div className={styles.exitPanel} aria-hidden="true" />
        <div className={styles.screen}>
          <div className={styles.stage}>
            <div ref={stageRef} className={styles.scroll} data-shorts-scroll="" onScroll={handleStageScroll}>
              <div className={styles.slot} aria-hidden="true">
                <div className={styles.poster} style={{ backgroundImage: thumbnail(previous) }} />
              </div>
              <div className={styles.slot} aria-label={current?.title}>
                <div className={styles.poster} style={{ backgroundImage: thumbnail(current) }} />
                <div ref={hostRef} className={`${styles.player} ${current ? "" : styles.hidden}`} />
                {!current && <p className={styles.empty}>No more clips from your current creators.</p>}
              </div>
              <div className={styles.slot} aria-hidden="true">
                <div className={styles.poster} style={{ backgroundImage: thumbnail(next) }} />
              </div>
            </div>
            <div className={styles.exitEdge} aria-hidden="true" />
            <button
              type="button"
              className={`${styles.overlayButton} ${styles.closeButton}`}
              aria-label="Close Shorts"
              onClick={close}
            >
              <ChevronLeft size={22} />
            </button>
            <aside className={styles.rail} aria-label="Shorts controls">
              <button
                type="button"
                className={styles.overlayButton}
                aria-label={soundOn ? "Mute Shorts" : "Unmute Shorts"}
                onClick={toggleSound}
                disabled={!ready || !current}
              >
                {soundOn ? <Volume2 size={20} /> : <VolumeX size={20} />}
              </button>
              <button
                type="button"
                className={styles.overlayButton}
                aria-label="Like Short"
                onClick={() => likeCurrent(true)}
                aria-pressed={liked}
                disabled={!current}
              >
                <Heart size={20} fill={liked ? "currentColor" : "none"} />
              </button>
              <button
                type="button"
                className={styles.overlayButton}
                aria-label="Manage creators"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen(!menuOpen)}
              >
                <MoreHorizontal size={20} />
              </button>
              <button
                type="button"
                className={styles.overlayButton}
                aria-label="Next Short"
                onClick={() => navigate(1)}
                disabled={!next}
              >
                <ArrowDown size={20} />
              </button>
            </aside>
          </div>

          {menuOpen && (
            <section className={styles.menu} aria-label="Manage creators">
              {current && <button type="button" onClick={hideCreator}>Hide {current.creator}</button>}
              {preferences.blocked.map((creator) => (
                <button type="button" key={creator.key} onClick={() => savePreferences((previous) => ({
                  ...previous, blocked: previous.blocked.filter((item) => item.key !== creator.key),
                }))}>Unhide {creator.name}</button>
              ))}
              {refillError && <button type="button" onClick={() => setRefillError("")}>Retry loading more Shorts</button>}
            </section>
          )}
          <footer className={styles.timer} aria-label="Listening stopwatch">
            <div className={styles.timerReadout}>
              <span className={`${styles.timerDot} ${isPlaying ? styles.timerDotActive : ""}`} aria-hidden="true" />
              <time aria-label="Unbanked listening time">{formatTime(seconds)}</time>
            </div>
            <button
              type="button"
              aria-label={isPlaying ? "Pause video and stopwatch" : "Play video and stopwatch"}
              onClick={togglePlayback}
              disabled={!ready || !current}
            >
              {isPlaying ? <Pause size={19} /> : <Play size={19} />}
            </button>
            <button type="button" aria-label="Reset stopwatch" onClick={resetTimer}><RotateCcw size={19} /></button>
            <button type="button" className={styles.bank} aria-label="Bank listening time" disabled={!seconds} onClick={bankTimer}>
              <Check size={20} />
            </button>
            {status === "error" && current && <button type="button" onClick={retry}>Retry</button>}
          </footer>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
