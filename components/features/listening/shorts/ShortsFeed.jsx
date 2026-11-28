"use client";

import { createPortal } from "react-dom";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  Check,
  ChevronLeft,
  Heart,
  MoreHorizontal,
  Pause,
  Play,
  RotateCcw,
  UserX,
  Volume2,
  VolumeX,
} from "lucide-react";
import { japaneseShorts } from "@/data/japaneseShorts";
import { useYoutubeSession } from "@/hooks/useYoutubeSession";
import { useShortsPlayer } from "./useShortsPlayer";
import styles from "./ShortsFeed.module.css";

const starterVideos = new Map(japaneseShorts.map((video) => [video.id, video]));
const VIDEO_CACHE_MS = 12 * 60 * 60 * 1000;

function readStorage(key) {
  try { return JSON.parse(window.localStorage.getItem(key)); }
  catch { return null; }
}

function writeStorage(key, value) {
  try { window.localStorage.setItem(key, JSON.stringify(value)); }
  catch {}
}

function creatorKey(video) {
  return String(video?.creator || "").normalize("NFKC").toLowerCase().replace(/\s+/g, "");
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

function spreadCreators(videos) {
  const pool = [...videos];
  const ordered = [];
  let lastCreator = "";
  while (pool.length) {
    const nextIndex = pool.findIndex((video) => creatorKey(video) !== lastCreator);
    const chosen = pool.splice(nextIndex >= 0 ? nextIndex : 0, 1)[0];
    ordered.push(chosen);
    lastCreator = creatorKey(chosen);
  }
  return ordered;
}

function rankVideos(videos, { seen, interests }, subscribedSet = new Set()) {
  const seenRank = new Map(seen.map((id, index) => [id, index]));
  const score = (video) => {
    const interestScore = interests.reduce((total, item) => total +
      (creatorKey(item) === creatorKey(video) ? 3 : 0) + (item.topic === video.topic ? 1 : 0), 0);
    const subscribedBonus = video.subscribed || subscribedSet.has(video.channelId) ? 2.5 : 0;
    const freshBonus = starterVideos.has(video.id) ? 0 : 1.5;
    return interestScore + subscribedBonus + freshBonus;
  };

  const unseen = [];
  const previouslySeen = [];
  for (const video of videos) {
    if (seenRank.has(video.id)) previouslySeen.push(video);
    else unseen.push(video);
  }

  unseen.sort((first, second) => score(second) - score(first));
  previouslySeen.sort((first, second) => (seenRank.get(second.id) ?? 0) - (seenRank.get(first.id) ?? 0));

  return [...spreadCreators(unseen), ...spreadCreators(previouslySeen)];
}

function mergeVideos(existing, incoming) {
  const videoMap = new Map(existing.map((video) => [video.id, video]));
  for (const video of incoming) {
    const prev = videoMap.get(video.id);
    videoMap.set(video.id, prev ? { ...prev, ...video, subscribed: Boolean(prev.subscribed || video.subscribed) } : video);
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
  const { subscribedChannels } = useYoutubeSession();
  const enabledChannelIds = useMemo(
    () => subscribedChannels
      .filter((channel) => channel?.enabled !== false && /^UC[\w-]{22}$/.test(channel.channelId || channel.id))
      .map((channel) => channel.channelId || channel.id),
    [subscribedChannels],
  );
  const enabledChannelSet = useMemo(() => new Set(enabledChannelIds), [enabledChannelIds]);
  const channelsKey = enabledChannelIds.join(",");

  const storageKey = `jp_japanese_shorts_v1:${userId || "local"}`;
  const cacheKey = `${storageKey}:catalogue_v2`;
  const timerKey = `${storageKey}:timer`;
  const [preferences, setPreferences] = useState(() => readPreferences(storageKey));
  const preferencesRef = useRef(preferences);
  const [catalogue, setCatalogue] = useState(() => {
    const saved = readStorage(cacheKey);
    const cached = Date.now() - saved?.at < VIDEO_CACHE_MS && Array.isArray(saved.videos) ? saved.videos : [];
    return rankVideos(mergeVideos(japaneseShorts, cached), preferences, enabledChannelSet);
  });
  const [videoId, setVideoId] = useState("");
  const [unavailable, setUnavailable] = useState(() => new Set());
  const [menuOpen, setMenuOpen] = useState(false);
  const [cursor, setCursor] = useState({ batch: 0, round: 0, pageTokens: {}, channelsKey });
  const [refillError, setRefillError] = useState("");
  const [seconds, setSeconds] = useState(() => Math.max(0, Math.floor(Number(readStorage(timerKey)) || 0)));
  const [hiddenToast, setHiddenToast] = useState(null);
  const [heartBurst, setHeartBurst] = useState(0);
  const elapsedRef = useRef(seconds);
  const dialogRef = useRef(null);
  const exitRef = useRef(null);
  const stageRef = useRef(null);
  const swipeTimer = useRef(null);
  const exitTimer = useRef(null);
  const tapTimer = useRef(null);
  const toastTimer = useRef(null);
  const tapPointer = useRef(null);
  const lastTap = useRef(null);
  const closedRef = useRef(false);
  const currentVideoIdRef = useRef("");

  const queue = catalogue.filter((video) => !isBlocked(video, preferences.blocked) && !unavailable.has(video.id));
  const index = Math.max(0, queue.findIndex((video) => video.id === videoId));
  const current = queue[index];
  const previous = getNeighbor(queue, index, -1);
  const next = getNeighbor(queue, index, 1);
  const liked = preferences.interests.some((video) => video.id === current?.id);
  const activeCursor = useMemo(
    () => (cursor && cursor.channelsKey !== channelsKey
      ? { batch: 0, round: 0, pageTokens: {}, channelsKey }
      : cursor),
    [channelsKey, cursor],
  );
  const shouldRefill = Boolean(activeCursor) && (
    (activeCursor.batch === 0 && activeCursor.round === 0) ||
    queue.length - index <= 12
  );

  useLayoutEffect(() => {
    currentVideoIdRef.current = current?.id || "";
  }, [current?.id]);

  // Open the modal dialog synchronously before paint so the YouTube iframe mounts in a visible viewport.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const exitTrack = exitRef.current;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (dialog && !dialog.open) dialog.showModal();
    if (exitTrack) exitTrack.scrollLeft = exitTrack.clientWidth;
    const observer = new ResizeObserver(() => {
      if (exitTrack) exitTrack.scrollLeft = exitTrack.clientWidth;
      const stage = stageRef.current;
      if (stage) stage.scrollTop = stage.clientHeight;
    });
    if (exitTrack) observer.observe(exitTrack);
    return () => {
      observer.disconnect();
      window.clearTimeout(swipeTimer.current);
      window.clearTimeout(exitTimer.current);
      window.clearTimeout(tapTimer.current);
      window.clearTimeout(toastTimer.current);
      if (dialog?.open) dialog.close();
      document.body.style.overflow = overflow;
    };
  }, []);

  const savePreferences = useCallback((update) => {
    const nextPrefs = update(preferencesRef.current);
    preferencesRef.current = nextPrefs;
    setPreferences(nextPrefs);
    writeStorage(storageKey, nextPrefs);
    return nextPrefs;
  }, [storageKey]);

  const rememberSeen = useCallback((id) => {
    savePreferences((previousPrefs) => ({
      ...previousPrefs,
      seen: [id, ...previousPrefs.seen.filter((seenId) => seenId !== id)].slice(0, 1500),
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
    hasStarted,
    soundOn,
    needsSoundTap,
    unmuteAndPlay,
    toggleSound,
    retry,
    flushPlayback,
    pausePlayback,
    togglePlayback,
  } = useShortsPlayer(current?.id || "", sampleTimer, true);

  useEffect(() => {
    if (!activeCursor || !shouldRefill || refillError) return;
    const controller = new AbortController();

    async function refill() {
      try {
        const response = await fetch("/api/youtube/shorts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            channels: enabledChannelIds,
            batch: activeCursor.batch,
            round: activeCursor.round,
            pageTokens: activeCursor.pageTokens,
          }),
          signal: controller.signal,
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error);
        if (controller.signal.aborted) return;

        if (Array.isArray(payload.videos) && payload.videos.length) {
          setCatalogue((previousCatalogue) => {
            const merged = mergeVideos(previousCatalogue, payload.videos);
            const activeId = currentVideoIdRef.current || previousCatalogue[0]?.id;
            const currentPos = previousCatalogue.findIndex((video) => video.id === activeId);
            if (currentPos < 0) {
              return rankVideos(merged, preferencesRef.current, enabledChannelSet);
            }
            const head = previousCatalogue.slice(0, currentPos + 1);
            const headIds = new Set(head.map((video) => video.id));
            const tail = merged.filter((video) => !headIds.has(video.id));
            return [...head, ...rankVideos(tail, preferencesRef.current, enabledChannelSet)];
          });

          const cached = readStorage(cacheKey);
          const cacheIsFresh = Date.now() - cached?.at < VIDEO_CACHE_MS && Array.isArray(cached.videos);
          writeStorage(cacheKey, {
            at: cacheIsFresh ? cached.at : Date.now(),
            videos: mergeVideos(cacheIsFresh ? cached.videos : [], payload.videos).slice(-1200),
          });
        }

        setCursor(payload.next ? { ...payload.next, channelsKey } : null);
      } catch (error) {
        if (!controller.signal.aborted) setRefillError(error.message || "More Shorts could not be loaded.");
      }
    }

    void refill();
    return () => controller.abort();
  }, [activeCursor, cacheKey, channelsKey, enabledChannelIds, enabledChannelSet, refillError, shouldRefill]);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (stage) stage.scrollTop = stage.clientHeight;
  }, [current?.id, menuOpen]);

  useEffect(() => {
    if (!current || status !== "unavailable") return;
    const timeout = window.setTimeout(() => {
      setUnavailable((previousUnavailable) => new Set([...previousUnavailable, current.id]));
      if (next) setVideoId(next.id);
    }, 500);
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
    window.clearTimeout(tapTimer.current);
    pausePlayback();
    if (status === "unavailable") setUnavailable((blocked) => new Set([...blocked, current.id]));
    else if (isPlaying || hasStarted) rememberSeen(current.id);
    setVideoId(target.id);
  }

  function close() {
    if (closedRef.current) return;
    closedRef.current = true;
    pausePlayback();
    if (current && (isPlaying || hasStarted)) rememberSeen(current.id);
    if (elapsedRef.current >= 1) writeStorage(timerKey, Math.floor(elapsedRef.current));
    onClose();
  }

  function handleStageScroll(event) {
    const stage = event.currentTarget;
    window.clearTimeout(swipeTimer.current);
    if (Math.abs(stage.scrollTop - stage.clientHeight) < 2) return;
    swipeTimer.current = window.setTimeout(() => {
      const distance = stage.scrollTop - stage.clientHeight;
      if (Math.abs(distance) >= stage.clientHeight * 0.45) navigate(distance > 0 ? 1 : -1);
    }, 70);
  }

  function handleExitScroll(event) {
    const track = event.currentTarget;
    window.clearTimeout(exitTimer.current);
    if (Math.abs(track.scrollLeft - track.clientWidth) < 2) return;
    exitTimer.current = window.setTimeout(() => {
      if (track.scrollLeft < track.clientWidth * 0.45) close();
    }, 80);
  }

  function likeCurrent(allowUnlike = false) {
    if (!current || (liked && !allowUnlike)) return;
    const nextPreferences = savePreferences((previousPrefs) => ({
      ...previousPrefs,
      interests: liked ? previousPrefs.interests.filter((item) => item.id !== current.id)
        : [{ id: current.id, creator: current.creator, topic: current.topic }, ...previousPrefs.interests].slice(0, 200),
    }));
    setVideoId(current.id);
    setCatalogue((previousCatalogue) => {
      const position = previousCatalogue.findIndex((video) => video.id === current.id) + 1;
      return [
        ...previousCatalogue.slice(0, position),
        ...rankVideos(previousCatalogue.slice(position), nextPreferences, enabledChannelSet),
      ];
    });
  }

  function hideCreator() {
    if (!current) return;
    pausePlayback();
    const blocked = { key: creatorKey(current), name: current.creator, channelId: current.channelId || "" };
    const nextCreator = [...queue.slice(index + 1), ...queue.slice(0, index)].find((video) => !isBlocked(video, [blocked]));
    savePreferences((previousPrefs) => ({
      ...previousPrefs,
      blocked: [...previousPrefs.blocked.filter((item) => item.key !== blocked.key), blocked],
    }));
    setVideoId(nextCreator?.id || "");
    setMenuOpen(false);
    setHiddenToast(blocked);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setHiddenToast(null), 4500);
  }

  function undoHideCreator(entry) {
    if (!entry) return;
    window.clearTimeout(toastTimer.current);
    setHiddenToast(null);
    savePreferences((previousPrefs) => ({
      ...previousPrefs,
      blocked: previousPrefs.blocked.filter((item) => item.key !== entry.key),
    }));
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

  function handleVideoPointerDown(event) {
    if (!event.isPrimary) return;
    tapPointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, time: performance.now() };
  }

  function handleVideoPointerUp(event) {
    const start = tapPointer.current;
    tapPointer.current = null;
    if (!start || start.id !== event.pointerId) return;
    const distance = Math.hypot(event.clientX - start.x, event.clientY - start.y);
    const duration = performance.now() - start.time;
    if (distance > 10 || duration > 320) return;

    if (needsSoundTap) {
      unmuteAndPlay();
      return;
    }

    const now = performance.now();
    const previousTap = lastTap.current;
    if (previousTap && now - previousTap.time < 260 && Math.hypot(start.x - previousTap.x, start.y - previousTap.y) < 36) {
      window.clearTimeout(tapTimer.current);
      lastTap.current = null;
      likeCurrent(false);
      setHeartBurst((count) => count + 1);
      return;
    }

    lastTap.current = { ...start, time: now };
    window.clearTimeout(tapTimer.current);
    tapTimer.current = window.setTimeout(() => {
      lastTap.current = null;
      togglePlayback();
    }, 240);
  }

  const isFromSubscribed = Boolean(current && (current.subscribed || enabledChannelSet.has(current.channelId)));

  return createPortal(
    <dialog
      ref={dialogRef}
      aria-label="Japanese Shorts"
      className={styles.feed}
      onCancel={(event) => { event.preventDefault(); close(); }}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") close();
        if (event.key === " ") {
          event.preventDefault();
          togglePlayback();
        }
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
                <div
                  ref={hostRef}
                  className={`${styles.player} ${current ? "" : styles.hidden} ${status === "tap" ? styles.playerInteractive : ""}`}
                />
                <div
                  className={`${styles.poster} ${styles.activePoster} ${hasStarted && current ? styles.posterFadeOut : ""}`}
                  style={{ backgroundImage: thumbnail(current) }}
                  aria-hidden="true"
                />
                {current && status !== "tap" && (
                  <div
                    className={styles.gestureLayer}
                    onPointerDown={handleVideoPointerDown}
                    onPointerUp={handleVideoPointerUp}
                    onPointerCancel={() => { tapPointer.current = null; }}
                  />
                )}
                {current && hasStarted && !isPlaying && status === "paused" && (
                  <div className={styles.pauseBadge} aria-hidden="true">
                    <Play size={30} fill="currentColor" />
                  </div>
                )}
                {heartBurst > 0 && (
                  <div key={heartBurst} className={styles.heartBurst} aria-hidden="true">
                    <Heart size={74} fill="currentColor" />
                  </div>
                )}
                {!current && <p className={styles.empty}>No more clips from your current creators.</p>}
              </div>
              <div className={styles.slot} aria-hidden="true">
                <div className={styles.poster} style={{ backgroundImage: thumbnail(next) }} />
              </div>
            </div>

            <button
              type="button"
              className={`${styles.overlayButton} ${styles.closeButton}`}
              aria-label="Close Shorts"
              onClick={close}
            >
              <ChevronLeft size={22} />
            </button>

            {needsSoundTap && current && (
              <button
                type="button"
                className={styles.soundPrompt}
                onClick={unmuteAndPlay}
              >
                <VolumeX size={16} />
                <span>Tap for sound</span>
              </button>
            )}

            {current && (
              <div className={styles.metaOverlay}>
                <div className={styles.creatorRow}>
                  <span className={styles.creatorName}>{current.creator}</span>
                  {isFromSubscribed && <span className={styles.subscribedPill}>Subscribed</span>}
                </div>
                <p className={styles.videoTitle}>{current.title}</p>
              </div>
            )}

            {hiddenToast && (
              <div className={styles.toast} role="status">
                <span>Won&apos;t show {hiddenToast.name} again</span>
                <button type="button" className={styles.toastUndo} onClick={() => undoHideCreator(hiddenToast)}>
                  Undo
                </button>
              </div>
            )}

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
                aria-label={current ? `Don't show ${current.creator} again` : "Don't show this creator again"}
                title="Don't show this creator again"
                onClick={hideCreator}
                disabled={!current}
              >
                <UserX size={20} />
              </button>
              <button
                type="button"
                className={styles.overlayButton}
                aria-label="Manage hidden creators"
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
              {current && <button type="button" onClick={hideCreator}>Don&apos;t show {current.creator} again</button>}
              {preferences.blocked.map((creator) => (
                <button type="button" key={creator.key} onClick={() => savePreferences((previousPrefs) => ({
                  ...previousPrefs, blocked: previousPrefs.blocked.filter((item) => item.key !== creator.key),
                }))}>Unhide {creator.name}</button>
              ))}
              {!preferences.blocked.length && !refillError && (
                <p className={styles.menuNote}>Hidden creators will show up here if you want to unhide them.</p>
              )}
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
