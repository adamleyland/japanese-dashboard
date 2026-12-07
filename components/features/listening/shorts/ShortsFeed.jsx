"use client";

import { createPortal } from "react-dom";
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  Captions,
  Check,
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
    autoAdvance: saved?.autoAdvance === true,
    captionsOn: saved?.captionsOn === true,
  };
}

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "you", "your", "are", "how", "what",
  "why", "when", "where", "who", "shorts", "short", "japanese", "japan", "video", "youtube",
  "日本語", "ショート", "切り抜き", "動画",
]);

function extractTitleKeywords(title) {
  const normalized = String(title || "").normalize("NFKC").toLowerCase();
  const tokens = normalized.match(/[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9faf]{2,}|[a-z0-9]{3,}/g) || [];
  const unique = [];
  const seen = new Set();
  for (const token of tokens) {
    if (STOP_WORDS.has(token) || seen.has(token)) continue;
    seen.add(token);
    unique.push(token);
    if (unique.length >= 8) break;
  }
  return unique;
}

function summarizeLikedSignals(interests = []) {
  const channelScores = new Map();
  const topicScores = new Map();
  interests.forEach((item, idx) => {
    const recencyWeight = Math.max(0.35, 1 - idx * 0.03);
    if (item?.channelId && /^UC[\w-]{22}$/.test(item.channelId)) {
      channelScores.set(item.channelId, (channelScores.get(item.channelId) || 0) + recencyWeight);
    }
    if (item?.topic && item.topic !== "Subscribed") {
      topicScores.set(item.topic, (topicScores.get(item.topic) || 0) + recencyWeight);
    }
  });
  const likedChannels = [...channelScores.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id)
    .slice(0, 20);
  const likedTopics = [...topicScores.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([topic]) => topic)
    .slice(0, 10);
  return { likedChannels, likedTopics };
}

function spreadCreatorsAndTopics(videos) {
  const pool = [...videos];
  const ordered = [];
  let lastCreator = "";
  let lastTopic = "";
  let sameTopicStreak = 0;
  while (pool.length) {
    let nextIndex = pool.findIndex(
      (video) =>
        creatorKey(video) !== lastCreator &&
        (sameTopicStreak < 2 || !video.topic || video.topic !== lastTopic),
    );
    if (nextIndex < 0) {
      nextIndex = pool.findIndex((video) => creatorKey(video) !== lastCreator);
    }
    const chosen = pool.splice(nextIndex >= 0 ? nextIndex : 0, 1)[0];
    ordered.push(chosen);
    lastCreator = creatorKey(chosen);
    if (chosen.topic && chosen.topic === lastTopic) {
      sameTopicStreak += 1;
    } else {
      lastTopic = chosen.topic || "";
      sameTopicStreak = 1;
    }
  }
  return ordered;
}

function rankVideos(videos, { seen, interests }, subscribedSet = new Set()) {
  const seenRank = new Map(seen.map((id, index) => [id, index]));
  const likedKeywordWeights = new Map();
  const likedTopicWeights = new Map();
  const likedCreatorWeights = new Map();
  const likedChannelWeights = new Map();

  (interests || []).forEach((item, idx) => {
    const recency = Math.max(0.35, 1 - idx * 0.035);
    const cKey = creatorKey(item);
    if (cKey) likedCreatorWeights.set(cKey, (likedCreatorWeights.get(cKey) || 0) + recency);
    if (item?.channelId) {
      likedChannelWeights.set(item.channelId, (likedChannelWeights.get(item.channelId) || 0) + recency);
    }
    if (item?.topic) {
      likedTopicWeights.set(item.topic, (likedTopicWeights.get(item.topic) || 0) + recency);
    }
    const itemKeywords = Array.isArray(item?.keywords) && item.keywords.length
      ? item.keywords
      : extractTitleKeywords(item?.title);
    for (const kw of itemKeywords) {
      likedKeywordWeights.set(kw, (likedKeywordWeights.get(kw) || 0) + recency);
    }
  });

  const score = (video) => {
    const cKey = creatorKey(video);
    const creatorAffinity = Math.min(9, (likedCreatorWeights.get(cKey) || 0) * 4.5);
    const channelAffinity = Math.min(9, (likedChannelWeights.get(video.channelId) || 0) * 4.5);
    const topicAffinity = Math.min(8, (likedTopicWeights.get(video.topic) || 0) * 2.2);
    const titleKeywords = extractTitleKeywords(video.title);
    let keywordAffinity = 0;
    for (const kw of titleKeywords) {
      keywordAffinity += (likedKeywordWeights.get(kw) || 0) * 1.4;
    }
    keywordAffinity = Math.min(5, keywordAffinity);
    const subscribedBonus = video.subscribed || subscribedSet.has(video.channelId) ? 2.0 : 0;
    const freshBonus = starterVideos.has(video.id) ? 0 : 1.5;
    return Math.max(creatorAffinity, channelAffinity) + topicAffinity + keywordAffinity + subscribedBonus + freshBonus;
  };

  const unseen = [];
  const previouslySeen = [];
  for (const video of videos) {
    if (seenRank.has(video.id)) previouslySeen.push(video);
    else unseen.push(video);
  }

  const scoredUnseen = unseen.map((video) => ({
    video,
    affinity: score(video),
    jitter: Math.random() * 0.6,
  }));

  // When the user has liked videos, blend personalized picks (3:1) with fresh exploration clips
  // from other topics/creators so the feed stays both tailored and varied.
  let orderedUnseen;
  if (interests?.length && scoredUnseen.length > 8) {
    const preferred = scoredUnseen
      .filter((entry) => entry.affinity >= 3.5)
      .sort((a, b) => (b.affinity + b.jitter) - (a.affinity + a.jitter))
      .map((entry) => entry.video);
    const explore = scoredUnseen
      .filter((entry) => entry.affinity < 3.5)
      .sort((a, b) => (b.affinity + b.jitter * 2) - (a.affinity + a.jitter * 2))
      .map((entry) => entry.video);
    const blended = [];
    let p = 0;
    let e = 0;
    while (p < preferred.length || e < explore.length) {
      for (let i = 0; i < 3 && p < preferred.length; i += 1) blended.push(preferred[p++]);
      if (e < explore.length) blended.push(explore[e++]);
    }
    orderedUnseen = spreadCreatorsAndTopics(blended);
  } else {
    scoredUnseen.sort((a, b) => (b.affinity + b.jitter) - (a.affinity + a.jitter));
    orderedUnseen = spreadCreatorsAndTopics(scoredUnseen.map((entry) => entry.video));
  }

  previouslySeen.sort((first, second) => (seenRank.get(second.id) ?? 0) - (seenRank.get(first.id) ?? 0));

  return [...orderedUnseen, ...spreadCreatorsAndTopics(previouslySeen)];
}

function mergeVideos(existing, incoming) {
  const videoMap = new Map(existing.map((video) => [video.id, video]));
  for (const video of incoming) {
    const prev = videoMap.get(video.id);
    videoMap.set(video.id, prev ? {
      ...prev,
      ...video,
      creatorAvatar: video.creatorAvatar || prev.creatorAvatar || "",
      subscribed: Boolean(prev.subscribed || video.subscribed),
    } : video);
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

export default function ShortsFeed({ ref, open = true, userId, onClose, onBankTime }) {
  const { subscribedChannels } = useYoutubeSession();
  const enabledChannelIds = useMemo(
    () => subscribedChannels
      .filter((channel) => channel?.enabled !== false && /^UC[\w-]{22}$/.test(channel.channelId || channel.id))
      .map((channel) => channel.channelId || channel.id),
    [subscribedChannels],
  );
  const enabledChannelSet = useMemo(() => new Set(enabledChannelIds), [enabledChannelIds]);
  const subscribedAvatarMap = useMemo(() => {
    const map = new Map();
    for (const channel of subscribedChannels) {
      const id = channel?.channelId || channel?.id;
      if (id && channel?.thumbnail) map.set(id, channel.thumbnail);
    }
    return map;
  }, [subscribedChannels]);
  const channelsKey = enabledChannelIds.join(",");

  const storageKey = `jp_japanese_shorts_v1:${userId || "local"}`;
  const cacheKey = `${storageKey}:catalogue_v3`;
  const avatarCacheKey = `${storageKey}:avatars`;
  const timerKey = `${storageKey}:timer`;
  const [preferences, setPreferences] = useState(() => readPreferences(storageKey));
  const preferencesRef = useRef(preferences);
  const [catalogue, setCatalogue] = useState(() => {
    const saved = readStorage(cacheKey);
    const cached = Date.now() - saved?.at < VIDEO_CACHE_MS && Array.isArray(saved.videos) ? saved.videos : [];
    return rankVideos(mergeVideos(japaneseShorts, cached), preferences, enabledChannelSet);
  });
  const [fetchedAvatars, setFetchedAvatars] = useState(() => {
    const saved = readStorage(avatarCacheKey);
    return saved && typeof saved === "object" ? saved : {};
  });
  const [failedAvatarUrls, setFailedAvatarUrls] = useState(() => new Set());
  const [videoId, setVideoId] = useState("");
  const [unavailable, setUnavailable] = useState(() => new Set());
  const [menuOpen, setMenuOpen] = useState(false);
  const [cursor, setCursor] = useState({ batch: 0, round: 0, pageTokens: {}, channelsKey });
  const [refillError, setRefillError] = useState("");
  const [seconds, setSeconds] = useState(() => Math.max(0, Math.floor(Number(readStorage(timerKey)) || 0)));
  const [hiddenToast, setHiddenToast] = useState(null);
  const [infoVideoId, setInfoVideoId] = useState("");
  const [heartBurst, setHeartBurst] = useState(0);
  const elapsedRef = useRef(seconds);
  const exitRef = useRef(null);
  const stageRef = useRef(null);
  const swipeTimer = useRef(null);
  const autoSwipeTimer = useRef(null);
  const exitTimer = useRef(null);
  const tapTimer = useRef(null);
  const toastTimer = useRef(null);
  const infoTimer = useRef(null);
  const tapPointer = useRef(null);
  const lastTap = useRef(null);
  const closedRef = useRef(false);
  const currentVideoIdRef = useRef("");
  const fetchedSimilarKeysRef = useRef(new Set());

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
  const shouldRefill = open && Boolean(activeCursor) && (
    (activeCursor.batch === 0 && activeCursor.round === 0) ||
    queue.length - index <= 12
  );

  useLayoutEffect(() => {
    currentVideoIdRef.current = current?.id || "";
  }, [current?.id]);

  // Lock body scroll and snap tracks cleanly whenever Shorts opens.
  useLayoutEffect(() => {
    if (!open) return undefined;
    closedRef.current = false;
    const exitTrack = exitRef.current;
    const stage = stageRef.current;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (exitTrack) exitTrack.scrollLeft = exitTrack.clientWidth;
    if (stage) stage.scrollTop = stage.clientHeight;
    const observer = new ResizeObserver(() => {
      if (exitTrack) exitTrack.scrollLeft = exitTrack.clientWidth;
      const currentStage = stageRef.current;
      if (currentStage) currentStage.scrollTop = currentStage.clientHeight;
    });
    if (exitTrack) observer.observe(exitTrack);
    return () => {
      observer.disconnect();
      window.clearTimeout(swipeTimer.current);
      window.clearTimeout(autoSwipeTimer.current);
      window.clearTimeout(exitTimer.current);
      window.clearTimeout(tapTimer.current);
      window.clearTimeout(toastTimer.current);
      window.clearTimeout(infoTimer.current);
      document.body.style.overflow = overflow;
    };
  }, [open]);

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

  const autoAdvanceRef = useRef(preferences.autoAdvance);
  const nextRef = useRef(next);
  const navigateRef = useRef(null);

  useLayoutEffect(() => {
    autoAdvanceRef.current = preferences.autoAdvance;
    nextRef.current = next;
  }, [next, preferences.autoAdvance]);

  const handleVideoEnded = useCallback(() => {
    if (!autoAdvanceRef.current || !nextRef.current) return false;
    const stage = stageRef.current;
    window.clearTimeout(autoSwipeTimer.current);
    if (stage && stage.clientHeight > 0) {
      stage.scrollTo({ top: stage.clientHeight * 2, behavior: "smooth" });
      autoSwipeTimer.current = window.setTimeout(() => {
        navigateRef.current?.(1);
      }, 450);
    } else {
      navigateRef.current?.(1);
    }
    return true;
  }, []);

  const {
    hostRef,
    status,
    ready,
    isPlaying,
    hasStarted,
    isRevealed,
    soundOn,
    captionsOn,
    needsSoundTap,
    startWithGesture,
    loadVideoNow,
    unmuteAndPlay,
    toggleSound,
    toggleCaptions,
    retry,
    flushPlayback,
    pausePlayback,
    togglePlayback,
  } = useShortsPlayer(current?.id || "", sampleTimer, true, handleVideoEnded, open, preferences.captionsOn);

  useImperativeHandle(ref, () => ({
    startWithGesture,
  }));

  useEffect(() => {
    if (!open || !activeCursor || !shouldRefill || refillError) return;
    const controller = new AbortController();

    async function refill() {
      try {
        const { likedChannels, likedTopics } = summarizeLikedSignals(preferencesRef.current.interests);
        const response = await fetch("/api/youtube/shorts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            channels: enabledChannelIds,
            likedChannels,
            likedTopics,
            batch: activeCursor.batch,
            round: activeCursor.round,
            pageTokens: activeCursor.pageTokens,
          }),
          signal: controller.signal,
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error);
        if (controller.signal.aborted) return;

        if (payload.avatars && typeof payload.avatars === "object" && Object.keys(payload.avatars).length) {
          setFetchedAvatars((previousAvatars) => {
            const mergedAvatars = { ...previousAvatars, ...payload.avatars };
            writeStorage(avatarCacheKey, mergedAvatars);
            return mergedAvatars;
          });
        }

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
  }, [activeCursor, avatarCacheKey, cacheKey, channelsKey, enabledChannelIds, enabledChannelSet, open, refillError, shouldRefill]);

  useLayoutEffect(() => {
    if (!open) return;
    const stage = stageRef.current;
    if (stage) stage.scrollTop = stage.clientHeight;
  }, [current?.id, menuOpen, open]);

  useEffect(() => {
    if (!open || !current || status !== "unavailable") return;
    const timeout = window.setTimeout(() => {
      setUnavailable((previousUnavailable) => new Set([...previousUnavailable, current.id]));
      if (next) setVideoId(next.id);
    }, 500);
    return () => window.clearTimeout(timeout);
  }, [current, next, open, status]);

  // Preload poster images for the next few Shorts so swiping never flashes blank frames.
  useEffect(() => {
    if (!open || !queue.length) return;
    for (let offset = 1; offset <= 3; offset += 1) {
      const upcoming = getNeighbor(queue, index, offset);
      if (upcoming?.id) {
        const img = new window.Image();
        img.src = `https://i.ytimg.com/vi/${upcoming.id}/hqdefault.jpg`;
      }
    }
  }, [index, open, queue]);

  function handleTogglePlayback() {
    if (!current) return;
    togglePlayback();
  }

  function navigate(direction) {
    const target = direction > 0 ? next : previous;
    if (!target) {
      const stage = stageRef.current;
      if (stage) stage.scrollTop = stage.clientHeight;
      return;
    }
    window.clearTimeout(swipeTimer.current);
    window.clearTimeout(autoSwipeTimer.current);
    window.clearTimeout(tapTimer.current);
    window.clearTimeout(infoTimer.current);
    setInfoVideoId("");
    if (status === "unavailable") setUnavailable((blocked) => new Set([...blocked, current.id]));
    else if (isPlaying || hasStarted) rememberSeen(current.id);
    loadVideoNow(target.id);
    setVideoId(target.id);
  }

  useLayoutEffect(() => {
    navigateRef.current = navigate;
  });

  function toggleAutoAdvance() {
    savePreferences((previousPrefs) => ({
      ...previousPrefs,
      autoAdvance: !previousPrefs.autoAdvance,
    }));
  }

  function changeCaptions() {
    const nextCaptions = toggleCaptions();
    savePreferences((previousPrefs) => ({
      ...previousPrefs,
      captionsOn: nextCaptions,
    }));
  }

  function showCreatorInfo() {
    if (!current) return;
    window.clearTimeout(infoTimer.current);
    if (infoVideoId === current.id) {
      setInfoVideoId("");
      return;
    }
    setInfoVideoId(current.id);
    infoTimer.current = window.setTimeout(() => {
      setInfoVideoId("");
    }, 3800);
  }

  function close() {
    if (closedRef.current) return;
    closedRef.current = true;
    window.clearTimeout(infoTimer.current);
    window.clearTimeout(toastTimer.current);
    setMenuOpen(false);
    setInfoVideoId("");
    setHiddenToast(null);
    pausePlayback();
    if (current && (isPlaying || hasStarted)) rememberSeen(current.id);
    if (elapsedRef.current >= 1) writeStorage(timerKey, Math.floor(elapsedRef.current));
    onClose();
  }

  useEffect(() => {
    if (!open) return undefined;
    function handleWindowKeyDown(event) {
      if (event.key === "Escape" || event.key === "ArrowRight") {
        event.preventDefault();
        close();
      } else if (event.key === " ") {
        event.preventDefault();
        handleTogglePlayback();
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        navigateRef.current?.(event.key === "ArrowDown" ? 1 : -1);
      }
    }
    window.addEventListener("keydown", handleWindowKeyDown);
    return () => window.removeEventListener("keydown", handleWindowKeyDown);
  });

  function handleStageScroll(event) {
    if (!open) return;
    const stage = event.currentTarget;
    window.clearTimeout(swipeTimer.current);
    const distance = stage.scrollTop - stage.clientHeight;
    if (Math.abs(distance) < 2) return;
    // Once snap lands on the neighbor slot, switch immediately with zero extra wait.
    if (stage.clientHeight > 0 && Math.abs(distance) >= stage.clientHeight * 0.94) {
      navigate(distance > 0 ? 1 : -1);
      return;
    }
    swipeTimer.current = window.setTimeout(() => {
      const settledDistance = stage.scrollTop - stage.clientHeight;
      if (Math.abs(settledDistance) >= stage.clientHeight * 0.45) navigate(settledDistance > 0 ? 1 : -1);
    }, 65);
  }

  function handleExitScroll(event) {
    if (!open) return;
    const track = event.currentTarget;
    window.clearTimeout(exitTimer.current);
    if (Math.abs(track.scrollLeft - track.clientWidth) < 2) return;
    exitTimer.current = window.setTimeout(() => {
      if (track.scrollLeft < track.clientWidth * 0.45) close();
    }, 80);
  }

  function fetchMoreLikeVideo(likedVideo, nextPreferences) {
    if (!likedVideo) return;
    const dedupeKey = `${likedVideo.channelId || ""}|${likedVideo.topic || ""}`;
    if (!dedupeKey || fetchedSimilarKeysRef.current.has(dedupeKey)) return;
    fetchedSimilarKeysRef.current.add(dedupeKey);

    const { likedChannels, likedTopics } = summarizeLikedSignals(nextPreferences.interests);
    void fetch("/api/youtube/shorts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "similar",
        channels: enabledChannelIds,
        seedChannelId: likedVideo.channelId || "",
        seedTopic: likedVideo.topic || "",
        likedChannels,
        likedTopics,
      }),
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (!payload) return;
        if (payload.avatars && typeof payload.avatars === "object" && Object.keys(payload.avatars).length) {
          setFetchedAvatars((previousAvatars) => {
            const mergedAvatars = { ...previousAvatars, ...payload.avatars };
            writeStorage(avatarCacheKey, mergedAvatars);
            return mergedAvatars;
          });
        }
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
            videos: mergeVideos(cacheIsFresh ? cached.videos : [], payload.videos).slice(-1500),
          });
        }
      })
      .catch(() => {
        fetchedSimilarKeysRef.current.delete(dedupeKey);
      });
  }

  function likeCurrent(allowUnlike = false) {
    if (!current || (liked && !allowUnlike)) return;
    const isAddingLike = !liked;
    const nextPreferences = savePreferences((previousPrefs) => ({
      ...previousPrefs,
      interests: liked
        ? previousPrefs.interests.filter((item) => item.id !== current.id)
        : [
            {
              id: current.id,
              creator: current.creator,
              channelId: current.channelId || "",
              topic: current.topic || "",
              title: current.title || "",
              keywords: extractTitleKeywords(current.title),
              likedAt: Date.now(),
            },
            ...previousPrefs.interests,
          ].slice(0, 200),
    }));
    setVideoId(current.id);
    setCatalogue((previousCatalogue) => {
      const position = previousCatalogue.findIndex((video) => video.id === current.id) + 1;
      return [
        ...previousCatalogue.slice(0, position),
        ...rankVideos(previousCatalogue.slice(position), nextPreferences, enabledChannelSet),
      ];
    });
    if (isAddingLike) {
      fetchMoreLikeVideo(current, nextPreferences);
    }
  }

  function hideCreator() {
    if (!current) return;
    pausePlayback();
    window.clearTimeout(infoTimer.current);
    setInfoVideoId("");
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
      handleTogglePlayback();
    }, 240);
  }

  const rawAvatarUrl = current
    ? current.creatorAvatar || subscribedAvatarMap.get(current.channelId) || fetchedAvatars[current.channelId] || ""
    : "";
  const currentAvatarUrl = rawAvatarUrl && !failedAvatarUrls.has(rawAvatarUrl) ? rawAvatarUrl : "";
  const infoVisible = open && Boolean(current && infoVideoId === current.id);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal={open ? "true" : undefined}
      aria-hidden={!open}
      aria-label="Japanese Shorts"
      inert={!open || undefined}
      className={`${styles.feed} ${open ? styles.feedOpen : styles.feedClosed}`}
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
                  className={`${styles.poster} ${styles.activePoster} ${(isRevealed || status === "tap") && current ? styles.posterFadeOut : ""}`}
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

            {needsSoundTap && current && open && (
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
              <div className={`${styles.infoPeek} ${infoVisible ? styles.infoPeekVisible : ""}`} aria-live="polite">
                <div className={styles.infoCreator}>{current.creator}</div>
                <p className={styles.infoTitle}>{current.title}</p>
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
                className={`${styles.overlayButton} ${styles.avatarButton}`}
                aria-label={current ? `Show info for ${current.creator}` : "Show creator info"}
                title={current?.creator || "Creator info"}
                onClick={showCreatorInfo}
                disabled={!current}
              >
                {currentAvatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={currentAvatarUrl}
                    alt={current?.creator || "Creator"}
                    className={styles.avatarImage}
                    referrerPolicy="no-referrer"
                    onError={() => setFailedAvatarUrls((prev) => new Set([...prev, currentAvatarUrl]))}
                  />
                ) : (
                  <span className={styles.avatarFallback}>{current?.creator?.slice(0, 1) || "?"}</span>
                )}
              </button>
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
                className={`${styles.overlayButton} ${styles.captionsButton}`}
                aria-label={captionsOn ? "Turn off captions" : "Turn on captions"}
                title={captionsOn ? "Captions on" : "Captions off"}
                aria-pressed={captionsOn}
                onClick={changeCaptions}
                disabled={!ready || !current}
              >
                <Captions size={20} />
              </button>
              <button
                type="button"
                className={`${styles.overlayButton} ${styles.likeButton}`}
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
                className={`${styles.overlayButton} ${styles.autoAdvanceButton}`}
                aria-label={preferences.autoAdvance ? "Disable auto-swipe to next Short" : "Enable auto-swipe to next Short"}
                title={preferences.autoAdvance ? "Auto-swipe on" : "Auto-swipe off"}
                aria-pressed={preferences.autoAdvance}
                onClick={toggleAutoAdvance}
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
              onClick={handleTogglePlayback}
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
    </div>,
    document.body,
  );
}
