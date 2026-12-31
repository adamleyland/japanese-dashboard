"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  DEFAULT_DISCOVER_FILTER,
  DEFAULT_VIDEO_ID,
  SEEDED_VIDEOS,
  normalizeSeededChannels,
} from "@/lib/youtubeDefaults";
import {
  clearAuthCallbackUrlParams,
  clearGoogleAuthIntent,
  clearYoutubeAuthResult,
  consumeYoutubeAuthResult,
  YOUTUBE_CONNECT_INTENT_STORAGE_KEY,
  getSafeAuthUser,
  hasIdentityAlreadyExistsUrlError,
  hasLinkedGoogleIdentity,
  isIdentityAlreadyExistsAuthError,
  linkGoogleIdentity,
  readFreshSupabaseAuthState,
  signInWithGoogle,
  summarizeGoogleIdentities,
} from "@/lib/auth";
import { logAuthInfo, summarizeSupabaseSession } from "@/lib/authLogging";
import { supabase } from "@/lib/supabase";
import {
  addExcludedYoutubeChannel,
  fetchExcludedYoutubeChannels,
  removeExcludedYoutubeChannel,
} from "@/lib/exclusions";
import {
  fetchPreferredYoutubeVideos,
  normalizePreferredYoutubeVideos,
  removePreferredYoutubeVideo,
  upsertPreferredYoutubeVideo,
  upsertPreferredYoutubeVideos,
} from "@/lib/youtubePreferences";
import { logYoutubeApiCall, logYoutubeBootstrap } from "@/lib/youtubeDiagnostics";

const YOUTUBE_SESSION_STORAGE_KEY = "jp_dashboard_youtube_session_v2";
const YOUTUBE_STATE_VERSION_STORAGE_KEY = "youtube_state_version";
const YOUTUBE_STATE_SCHEMA_VERSION = "3";
const LEGACY_WATCH_STATE_STORAGE_KEY = "jp_dashboard_youtube_session";
const DAILY_QUEUE_STORAGE_KEY = "jp_daily_video_queue";
const DISCOVER_CACHE_STORAGE_KEY = "jp_youtube_discover_cache_v1";
const DISCOVER_QUOTA_COOLDOWN_STORAGE_KEY = "jp_youtube_discover_quota_cooldown_v1";
const YOUTUBE_WORKSPACE_RESUME_STORAGE_KEY = "jp_youtube_workspace_resume_v1";
const YOUTUBE_RECENT_VIDEO_HISTORY_STORAGE_KEY = "jp_youtube_recent_video_ids_v1";
const YOUTUBE_PREFERRED_VIDEOS_STORAGE_KEY = "jp_youtube_preferred_videos_v1";
const YOUTUBE_PREFERRED_VIDEOS_MIGRATED_STORAGE_KEY = "jp_youtube_preferred_videos_migrated_v1";
const YOUTUBE_PREFERRED_VIDEOS_LIMIT = 120;
const YOUTUBE_RECENT_HISTORY_MAX = 250;
const YOUTUBE_RECENT_QUERY_LIMIT = 200;
const ACCOUNT_DATA_TTL_MS = 5 * 60 * 1000;
const AUTO_BOOTSTRAP_DEDUPE_WINDOW_MS = 10 * 1000;
const AUTO_BOOTSTRAP_FAILURE_COOLDOWN_MS = 5 * 60 * 1000;
const AUTH_RESUME_CHECK_COOLDOWN_MS = 60 * 1000;

const bootstrapRuntime = {
  userId: "",
  promise: null,
  lastStartedAt: 0,
  lastCompletedAt: 0,
  lastReason: "",
  lastResult: "idle",
};

const YoutubeSessionContext = createContext(null);

function resetBootstrapRuntime(userId = "") {
  if (userId && bootstrapRuntime.userId && bootstrapRuntime.userId !== userId) {
    return;
  }

  bootstrapRuntime.userId = "";
  bootstrapRuntime.promise = null;
  bootstrapRuntime.lastStartedAt = 0;
  bootstrapRuntime.lastCompletedAt = 0;
  bootstrapRuntime.lastReason = "";
  bootstrapRuntime.lastResult = "idle";
}

function createDefaultState() {
  return {
    hydrated: false,
    connectionStatus: "disconnected",
    wasConnected: false,
    accessToken: "",
    tokenMeta: null,
    accountProfile: null,
    excludedChannelIds: [],
    subscribedChannels: normalizeSeededChannels(),
    accountVideos: [],
    discoverFilter: DEFAULT_DISCOVER_FILTER,
    discoverVideosByFilter: {},
    discoverLoading: false,
    selectedVideoId: DEFAULT_VIDEO_ID,
    playbackState: {
      selectedVideoId: DEFAULT_VIDEO_ID,
      currentTime: 0,
      duration: 0,
      isPlaying: false,
      playbackStatus: "unstarted",
      updatedAt: 0,
    },
    workspaceTab: null,
    lastSyncedAt: 0,
    lastError: "",
    lastAuthMessage: "",
  };
}

function readJsonStorage(storageKey) {
  if (typeof window === "undefined") return null;

  try {
    return JSON.parse(window.localStorage.getItem(storageKey) || "null");
  } catch (error) {
    console.error(`Failed to parse localStorage for ${storageKey}`, error);
    return null;
  }
}

function writeJsonStorage(storageKey, value) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(storageKey, JSON.stringify(value));
}

function readRecentYoutubeVideoIds(limit = YOUTUBE_RECENT_HISTORY_MAX) {
  const stored = readJsonStorage(YOUTUBE_RECENT_VIDEO_HISTORY_STORAGE_KEY);
  if (!Array.isArray(stored)) return [];
  return [...new Set(stored.map((id) => String(id || "").trim()).filter(Boolean))].slice(0, limit);
}

function rememberRecentYoutubeVideoIds(videoIds = []) {
  if (typeof window === "undefined") return [];
  const incoming = Array.isArray(videoIds)
    ? videoIds.map((id) => String(id || "").trim()).filter((id) => id && id !== DEFAULT_VIDEO_ID)
    : [];
  if (!incoming.length) return readRecentYoutubeVideoIds();
  const existing = readRecentYoutubeVideoIds(YOUTUBE_RECENT_HISTORY_MAX);
  const merged = [...new Set([...incoming, ...existing])].slice(0, YOUTUBE_RECENT_HISTORY_MAX);
  try {
    writeJsonStorage(YOUTUBE_RECENT_VIDEO_HISTORY_STORAGE_KEY, merged);
  } catch {}
  return merged;
}

function readPreferredYoutubeVideosFromStorage() {
  if (typeof window === "undefined") return [];
  try {
    return normalizePreferredYoutubeVideos(
      JSON.parse(window.localStorage.getItem(YOUTUBE_PREFERRED_VIDEOS_STORAGE_KEY) || "[]"),
    ).slice(0, YOUTUBE_PREFERRED_VIDEOS_LIMIT);
  } catch {
    return [];
  }
}

function writePreferredYoutubeVideosToStorage(preferredVideos) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      YOUTUBE_PREFERRED_VIDEOS_STORAGE_KEY,
      JSON.stringify(
        normalizePreferredYoutubeVideos(preferredVideos).slice(0, YOUTUBE_PREFERRED_VIDEOS_LIMIT),
      ),
    );
  } catch {}
}

function getPreferredYoutubeMigrationKey(userId = "") {
  return userId
    ? `${YOUTUBE_PREFERRED_VIDEOS_MIGRATED_STORAGE_KEY}:${userId}`
    : YOUTUBE_PREFERRED_VIDEOS_MIGRATED_STORAGE_KEY;
}

function buildPreferredQueueHints(preferredVideos = []) {
  const normalized = normalizePreferredYoutubeVideos(preferredVideos).slice(
    0,
    YOUTUBE_PREFERRED_VIDEOS_LIMIT,
  );
  return {
    preferredVideoIds: normalized.map((video) => video.id),
    preferredChannelIds: normalized.map((video) => video.channelId).filter(Boolean),
  };
}

function removeStorageKey(storageKey) {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(storageKey);
}

function removeSessionStorageKey(storageKey) {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem(storageKey);
}

function removeMatchingStorageKeys(storage, predicate) {
  if (!storage) {
    return [];
  }

  const removedKeys = [];
  const storageKeys = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key) {
      storageKeys.push(key);
    }
  }

  storageKeys.forEach((key) => {
    if (!predicate(key)) {
      return;
    }

    storage.removeItem(key);
    removedKeys.push(key);
  });

  return removedKeys;
}

function clearSupabasePkceArtifacts() {
  if (typeof window === "undefined") {
    return {
      localStorageKeys: [],
      sessionStorageKeys: [],
    };
  }

  const matcher = (key) => key.endsWith("-code-verifier");

  return {
    localStorageKeys: removeMatchingStorageKeys(window.localStorage, matcher),
    sessionStorageKeys: removeMatchingStorageKeys(window.sessionStorage, matcher),
  };
}

function normalizePlaybackState(playbackState) {
  const selectedVideoId = playbackState?.selectedVideoId || DEFAULT_VIDEO_ID;

  return {
    selectedVideoId,
    currentTime: Math.max(0, Number(playbackState?.currentTime || 0)),
    duration: Math.max(0, Number(playbackState?.duration || 0)),
    isPlaying: Boolean(playbackState?.isPlaying),
    playbackStatus:
      typeof playbackState?.playbackStatus === "string"
        ? playbackState.playbackStatus
        : "unstarted",
    updatedAt: Number(playbackState?.updatedAt || 0),
  };
}

function normalizeVideo(video) {
  if (!video?.id) return null;

  return {
    id: video.id,
    channelId: video.channelId || "",
    channelThumbnail: video.channelThumbnail || "",
    title: video.title || "Untitled video",
    channel: video.channel || "YouTube",
    thumbnail: video.thumbnail || "",
    duration: video.duration || "",
    durationSeconds: Math.max(0, Number(video.durationSeconds || 0)),
    level: video.level || "",
    published: video.published || "",
  };
}

function normalizeVideoList(videos) {
  if (!Array.isArray(videos)) return [];

  return videos.map(normalizeVideo).filter(Boolean);
}

function normalizePersistedChannels(channels) {
  if (!Array.isArray(channels) || !channels.length) {
    return normalizeSeededChannels();
  }

  return channels
    .map((channel) => {
      const channelId = channel?.channelId || channel?.id;
      if (!channelId) return null;

      return {
        id: channelId,
        channelId,
        name: channel?.name || "Unnamed channel",
        category: channel?.category || "Subscribed",
        thumbnail: channel?.thumbnail || "",
        handle: channel?.handle || "",
        subscriberCount: Math.max(0, Number(channel?.subscriberCount || 0)),
        enabled: channel?.enabled !== false,
      };
    })
    .filter(Boolean);
}

function normalizeExcludedChannelIds(excludedChannelIds, context = "") {
  if (!Array.isArray(excludedChannelIds)) {
    if (excludedChannelIds != null) {
      console.info("[YouTube] Invalid excludedChannelIds shape normalized", {
        context,
        valueType: typeof excludedChannelIds,
        isArray: false,
      });
    }

    return [];
  }

  return [
    ...new Set(
      excludedChannelIds.map((channelId) => String(channelId || "").trim()).filter(Boolean),
    ),
  ];
}

function deriveExcludedChannelIdsFromChannels(channels) {
  return normalizePersistedChannels(channels)
    .filter((channel) => channel.enabled === false)
    .map((channel) => channel.channelId || channel.id)
    .filter(Boolean);
}

function buildChannelPreferencesFromExcludedRows(rows) {
  return normalizeExcludedChannelIds(
    rows?.map((row) => row?.channel_id),
    "supabase-excluded-rows",
  );
}

function applyExcludedChannelIds(channels, excludedChannelIds) {
  const normalizedChannels = normalizePersistedChannels(channels);
  const excludedChannelIdSet = new Set(
    normalizeExcludedChannelIds(excludedChannelIds, "apply-excluded-channel-ids"),
  );

  return normalizedChannels.map((channel) => {
    const channelId = channel.channelId || channel.id;

    return {
      ...channel,
      enabled: !excludedChannelIdSet.has(channelId),
    };
  });
}

function logExcludedChannelDiagnostics({
  context,
  excludedChannelIds = [],
  fetchedChannelIds = [],
}) {
  const normalizedExcludedIds = normalizeExcludedChannelIds(
    excludedChannelIds,
    `${context}-excluded-channel-ids`,
  );
  const normalizedFetchedIds = normalizeExcludedChannelIds(
    fetchedChannelIds,
    `${context}-fetched-channel-ids`,
  );
  const fetchedChannelIdSet = new Set(normalizedFetchedIds);
  const missingExcludedIds = normalizedExcludedIds.filter((channelId) => !fetchedChannelIdSet.has(channelId));
  const appliedCount = normalizedExcludedIds.length - missingExcludedIds.length;

  console.info("[YouTube] Excluded channel restore diagnostics", {
    context,
    excludedChannelIds: normalizedExcludedIds,
    fetchedChannelIds: normalizedFetchedIds,
    appliedExclusionCount: appliedCount,
    mismatchExcludedChannelIds: missingExcludedIds,
  });
}

function hasAnyPersistedYoutubeStorage() {
  if (typeof window === "undefined") {
    return false;
  }

  return [
    YOUTUBE_SESSION_STORAGE_KEY,
    LEGACY_WATCH_STATE_STORAGE_KEY,
    DAILY_QUEUE_STORAGE_KEY,
    DISCOVER_CACHE_STORAGE_KEY,
    DISCOVER_QUOTA_COOLDOWN_STORAGE_KEY,
    YOUTUBE_STATE_VERSION_STORAGE_KEY,
    YOUTUBE_RECENT_VIDEO_HISTORY_STORAGE_KEY,
  ].some((storageKey) => window.localStorage.getItem(storageKey) != null) ||
    window.sessionStorage.getItem(YOUTUBE_WORKSPACE_RESUME_STORAGE_KEY) != null;
}

function clearPersistedYoutubeSession({ clearConnectIntent = false, reason = "unknown" } = {}) {
  console.info("[YouTube][Mobile Storage] Clearing persisted YouTube state", {
    reason,
    clearConnectIntent,
  });
  removeStorageKey(YOUTUBE_SESSION_STORAGE_KEY);
  removeStorageKey(LEGACY_WATCH_STATE_STORAGE_KEY);
  removeStorageKey(DAILY_QUEUE_STORAGE_KEY);
  removeStorageKey(DISCOVER_CACHE_STORAGE_KEY);
  removeStorageKey(DISCOVER_QUOTA_COOLDOWN_STORAGE_KEY);
  removeStorageKey(YOUTUBE_STATE_VERSION_STORAGE_KEY);
  removeStorageKey(YOUTUBE_RECENT_VIDEO_HISTORY_STORAGE_KEY);
  removeSessionStorageKey(YOUTUBE_WORKSPACE_RESUME_STORAGE_KEY);
  if (clearConnectIntent) {
    clearSupabasePkceArtifacts();
    clearGoogleAuthIntent();
    clearYoutubeAuthResult();
    clearYoutubeConnectIntent();
  }
}

function buildPersistedQueueState(videos, selectedVideoId) {
  const queue = normalizeVideoList(videos);
  const currentIndex = queue.findIndex((video) => video.id === selectedVideoId);

  return {
    currentIndex: currentIndex >= 0 ? currentIndex : 0,
    currentVideoId: queue[currentIndex >= 0 ? currentIndex : 0]?.id || "",
    videoIds: queue.map((video) => video.id),
    updatedAt: Date.now(),
  };
}

function validatePersistedQueueState(snapshot, { context = "storage-restore" } = {}) {
  const queue = normalizeVideoList(snapshot?.accountVideos);
  const queueState = snapshot?.queueState;
  const selectedVideoId = snapshot?.selectedVideoId || snapshot?.playbackState?.selectedVideoId || "";

  if (!queue.length) {
    console.info("[YouTube][Mobile Queue] Queue restore skipped", {
      context,
      reason: "empty-queue",
      selectedVideoId,
    });
    return {
      ok: true,
      repaired: false,
      selectedVideoId: selectedVideoId || DEFAULT_VIDEO_ID,
      queue,
    };
  }

  const requestedIndex = Number(queueState?.currentIndex);
  const indexInBounds =
    Number.isInteger(requestedIndex) && requestedIndex >= 0 && requestedIndex < queue.length;
  const queuedVideoIdAtIndex = indexInBounds ? queue[requestedIndex]?.id || "" : "";
  const requestedVideoId = queueState?.currentVideoId || selectedVideoId;
  const selectedIndex = queue.findIndex((video) => video.id === selectedVideoId);
  const requestedVideoIndex = queue.findIndex((video) => video.id === requestedVideoId);

  if (indexInBounds && requestedVideoId && queuedVideoIdAtIndex === requestedVideoId) {
    console.info("[YouTube][Mobile Queue] Queue restore validated", {
      context,
      currentIndex: requestedIndex,
      currentVideoId: requestedVideoId,
      queueLength: queue.length,
    });
    return {
      ok: true,
      repaired: false,
      selectedVideoId: requestedVideoId,
      queue,
      queueState: {
        ...queueState,
        currentIndex: requestedIndex,
        currentVideoId: requestedVideoId,
      },
    };
  }

  const repairedIndex = selectedIndex >= 0 ? selectedIndex : requestedVideoIndex;
  if (repairedIndex >= 0) {
    const repairedVideoId = queue[repairedIndex]?.id || DEFAULT_VIDEO_ID;
    console.warn("[YouTube][Mobile Queue] Repaired persisted queue state", {
      context,
      requestedIndex,
      requestedVideoId,
      selectedVideoId,
      repairedIndex,
      repairedVideoId,
      queueLength: queue.length,
    });
    return {
      ok: true,
      repaired: true,
      selectedVideoId: repairedVideoId,
      queue,
      queueState: {
        currentIndex: repairedIndex,
        currentVideoId: repairedVideoId,
        videoIds: queue.map((video) => video.id),
        updatedAt: Date.now(),
      },
    };
  }

  console.warn("[YouTube][Mobile Queue] Invalid persisted queue state cleared", {
    context,
    requestedIndex,
    requestedVideoId,
    selectedVideoId,
    queueLength: queue.length,
  });
  return {
    ok: false,
    repaired: false,
    selectedVideoId: queue[0]?.id || DEFAULT_VIDEO_ID,
    queue,
  };
}

function readPersistedSessionSnapshot() {
  if (typeof window === "undefined") {
    return {
      snapshot: null,
      invalidated: false,
      reason: "server",
    };
  }

  const storedSchemaVersion = window.localStorage.getItem(YOUTUBE_STATE_VERSION_STORAGE_KEY) || "";
  const snapshot = readJsonStorage(YOUTUBE_SESSION_STORAGE_KEY);

  console.info("[YouTube][Mobile Storage] Restoring YouTube persisted state", {
    storedSchemaVersion,
    expectedSchemaVersion: YOUTUBE_STATE_SCHEMA_VERSION,
    hasSnapshot: Boolean(snapshot),
    hasLegacyWatchState: Boolean(window.localStorage.getItem(LEGACY_WATCH_STATE_STORAGE_KEY)),
    hasDailyQueue: Boolean(window.localStorage.getItem(DAILY_QUEUE_STORAGE_KEY)),
    hasWorkspaceResume: Boolean(window.sessionStorage.getItem(YOUTUBE_WORKSPACE_RESUME_STORAGE_KEY)),
  });

  if (!storedSchemaVersion && !snapshot && !hasAnyPersistedYoutubeStorage()) {
    return {
      snapshot: null,
      invalidated: false,
      reason: "missing-empty",
    };
  }

  if (storedSchemaVersion !== YOUTUBE_STATE_SCHEMA_VERSION) {
    clearPersistedYoutubeSession({
      reason: storedSchemaVersion ? "schema-version-mismatch" : "schema-version-missing",
    });
    console.warn("[YouTube][Mobile Storage] Invalidated persisted YouTube state", {
      reason: storedSchemaVersion ? "schema-version-mismatch" : "schema-version-missing",
      storedSchemaVersion,
      expectedSchemaVersion: YOUTUBE_STATE_SCHEMA_VERSION,
    });
    return {
      snapshot: null,
      invalidated: true,
      reason: "schema-version-invalid",
    };
  }

  if (snapshot?.version === 3) {
    const queueValidation = validatePersistedQueueState(snapshot, {
      context: "versioned-session-snapshot",
    });

    if (!queueValidation.ok) {
      clearPersistedYoutubeSession({ reason: "invalid-queue-state" });
      return {
        snapshot: null,
        invalidated: true,
        reason: "invalid-queue-state",
      };
    }

    return {
      snapshot: {
        ...snapshot,
        selectedVideoId: queueValidation.selectedVideoId,
        queueState: queueValidation.queueState || snapshot.queueState,
      },
      invalidated: false,
      repaired: queueValidation.repaired,
      reason: queueValidation.repaired ? "queue-repaired" : "valid",
    };
  }

  clearPersistedYoutubeSession({
    reason: snapshot ? "snapshot-version-outdated" : "snapshot-missing",
  });
  return {
    snapshot: null,
    invalidated: true,
    reason: snapshot ? "snapshot-version-outdated" : "snapshot-missing",
  };
}

function rememberYoutubeConnectIntent() {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(YOUTUBE_CONNECT_INTENT_STORAGE_KEY, "true");
}

function clearYoutubeConnectIntent() {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem(YOUTUBE_CONNECT_INTENT_STORAGE_KEY);
}

function hasYoutubeConnectIntent() {
  if (typeof window === "undefined") return false;
  return window.sessionStorage.getItem(YOUTUBE_CONNECT_INTENT_STORAGE_KEY) === "true";
}

function createRequestError(message, status, extra = {}) {
  const error = new Error(message);
  error.status = status;
  Object.assign(error, extra);
  return error;
}

function getYoutubeStatusMessage(lastError) {
  if (!lastError) {
    return "";
  }

  if (lastError === "quotaExceeded") {
    return "YouTube is connected, but fresh data is temporarily unavailable right now.";
  }

  if (lastError === "reconnect-required") {
    return "Reconnect your Google account to refresh YouTube access.";
  }

  if (lastError === "youtube-connect-failed") {
    return "Google sign-in worked, but YouTube could not be connected yet.";
  }

  return "Google sign-in worked, but YouTube data could not be loaded yet.";
}

function buildYoutubeStatusMessage(state) {
  return state.lastAuthMessage || getYoutubeStatusMessage(state.lastError);
}

function hasFreshAccountData(currentState) {
  return Boolean(
    hasFreshGoogleAuthorization(currentState) &&
    currentState.lastSyncedAt &&
      Date.now() - currentState.lastSyncedAt < ACCOUNT_DATA_TTL_MS &&
      currentState.accountVideos.length,
  );
}

function hasFreshGoogleAuthorization(state) {
  return state.wasConnected &&
    !state.lastError &&
    Date.parse(state.tokenMeta?.expiresAt) > Date.now() + 60_000;
}

function hasRestorableAccountSnapshot(snapshot) {
  if (!snapshot) {
    return false;
  }

  return Boolean(snapshot.accountProfile || normalizeVideoList(snapshot.accountVideos).length);
}

function shouldKeepExistingQueueForPassiveBootstrap(
  currentState,
  { reason = "session-restore", forceRefresh = false, manual = false } = {},
) {
  if (manual || forceRefresh || !hasFreshGoogleAuthorization(currentState) || !currentState.accountVideos.length) {
    return false;
  }

  return [
    "session-restore",
    "visibility-resume",
    "window-focus-resume",
    "pageshow-resume",
    "pageshow-bfcache-resume",
    "online-resume",
  ].includes(reason);
}

function resolveVideoSelection(videos, currentState, { preserveSelectedVideo = true } = {}) {
  const normalizedVideos = normalizeVideoList(videos);

  if (!preserveSelectedVideo) {
    return {
      videoId: normalizedVideos[0]?.id || DEFAULT_VIDEO_ID,
      source: normalizedVideos[0]?.id ? "fresh-server-forced" : "default-fallback",
    };
  }

  const candidateEntries = [
    {
      videoId: currentState?.selectedVideoId || "",
      source: "selected-video-state",
    },
    {
      videoId: currentState?.playbackState?.selectedVideoId || "",
      source: "restored-playback-state",
    },
  ];

  for (const candidateEntry of candidateEntries) {
    if (!candidateEntry.videoId) {
      continue;
    }

    const matchedVideo = normalizedVideos.find((video) => video.id === candidateEntry.videoId);
    if (matchedVideo?.id) {
      return {
        videoId: matchedVideo.id,
        source: candidateEntry.source,
      };
    }
  }

  return {
    videoId: normalizedVideos[0]?.id || DEFAULT_VIDEO_ID,
    source: normalizedVideos[0]?.id ? "fresh-server-fallback" : "default-fallback",
  };
}

export function YoutubeSessionProvider({ children }) {
  const [authUserId, setAuthUserId] = useState("");
  const [authResolved, setAuthResolved] = useState(false);
  const [googleIdentityLinked, setGoogleIdentityLinked] = useState(false);
  const [preferredYoutubeVideos, setPreferredYoutubeVideos] = useState([]);
  const [state, setState] = useState(createDefaultState);
  const stateRef = useRef(state);
  const preferredVideosRef = useRef(preferredYoutubeVideos);
  const preferredSyncRequestRef = useRef(0);
  const autoBootstrapKeyRef = useRef("");
  const connectPromiseRef = useRef(null);
  const reconnectPromiseRef = useRef(null);
  const accountRequestVersionRef = useRef(0);
  const lastAuthResumeCheckRef = useRef(0);
  const authResultHandledRef = useRef(false);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    preferredVideosRef.current = preferredYoutubeVideos;
  }, [preferredYoutubeVideos]);

  useEffect(() => {
    setPreferredYoutubeVideos(readPreferredYoutubeVideosFromStorage());
  }, []);

  useEffect(() => {
    if (!authResolved) return undefined;

    const requestId = ++preferredSyncRequestRef.current;
    let isActive = true;
    const localPreferences = readPreferredYoutubeVideosFromStorage();

    if (!authUserId) {
      setPreferredYoutubeVideos(localPreferences);
      return undefined;
    }

    const hydratePreferredVideos = async () => {
      try {
        const remotePreferences = await fetchPreferredYoutubeVideos(authUserId);
        if (!isActive || requestId !== preferredSyncRequestRef.current) return;

        const migrationKey = getPreferredYoutubeMigrationKey(authUserId);
        const alreadyMigrated =
          typeof window !== "undefined" && window.localStorage.getItem(migrationKey) === "true";

        let nextPreferences = remotePreferences;
        if (localPreferences.length > 0 && !alreadyMigrated) {
          nextPreferences = normalizePreferredYoutubeVideos([
            ...localPreferences,
            ...remotePreferences,
          ]).slice(0, YOUTUBE_PREFERRED_VIDEOS_LIMIT);
          await upsertPreferredYoutubeVideos(authUserId, nextPreferences);
          if (!isActive || requestId !== preferredSyncRequestRef.current) return;
        }

        try {
          window.localStorage.setItem(migrationKey, "true");
        } catch {}
        setPreferredYoutubeVideos(nextPreferences);
        writePreferredYoutubeVideosToStorage(nextPreferences);
      } catch (error) {
        console.warn("[YouTube Queue] Failed to load preferred videos from Supabase", {
          userId: authUserId,
          errorMessage: error?.message || String(error || ""),
        });
        if (isActive && requestId === preferredSyncRequestRef.current) {
          setPreferredYoutubeVideos(localPreferences);
        }
      }
    };

    void hydratePreferredVideos();

    return () => {
      isActive = false;
    };
  }, [authResolved, authUserId]);

  const likedVideoIdSet = useMemo(
    () => new Set(preferredYoutubeVideos.map((video) => video.id)),
    [preferredYoutubeVideos],
  );

  const togglePreferredVideo = useCallback(
    (video) => {
      const videoId = String(video?.id || "").trim();
      if (!videoId) return { liked: false };

      const current = preferredVideosRef.current;
      const alreadyLiked = current.some((item) => item.id === videoId);
      const nextEntry = {
        id: videoId,
        channelId: String(video?.channelId || "").trim(),
        title: String(video?.title || "").trim(),
        channel: String(video?.channel || "").trim(),
        likedAt: Date.now(),
      };
      const nextPreferences = alreadyLiked
        ? current.filter((item) => item.id !== videoId)
        : normalizePreferredYoutubeVideos([nextEntry, ...current]).slice(
            0,
            YOUTUBE_PREFERRED_VIDEOS_LIMIT,
          );

      preferredVideosRef.current = nextPreferences;
      setPreferredYoutubeVideos(nextPreferences);
      writePreferredYoutubeVideosToStorage(nextPreferences);

      if (authResolved && authUserId) {
        void (async () => {
          try {
            if (alreadyLiked) {
              await removePreferredYoutubeVideo(authUserId, videoId);
            } else {
              await upsertPreferredYoutubeVideo(authUserId, nextEntry);
            }
          } catch (error) {
            console.warn("[YouTube Queue] Failed to sync preferred video to Supabase", {
              videoId,
              action: alreadyLiked ? "remove" : "upsert",
              errorMessage: error?.message || String(error || ""),
            });
          }
        })();
      }

      return { liked: !alreadyLiked };
    },
    [authResolved, authUserId],
  );

  const setSelectedVideoId = useCallback((videoId) => {
    const nextVideoId = videoId || DEFAULT_VIDEO_ID;
    if (nextVideoId && nextVideoId !== DEFAULT_VIDEO_ID) {
      rememberRecentYoutubeVideoIds([nextVideoId]);
    }

    setState((currentState) => {
      if (currentState.selectedVideoId === nextVideoId) {
        return currentState;
      }

      return {
        ...currentState,
        selectedVideoId: nextVideoId,
        playbackState: {
          ...currentState.playbackState,
          selectedVideoId: nextVideoId,
          currentTime:
            currentState.playbackState.selectedVideoId === nextVideoId
              ? currentState.playbackState.currentTime
              : 0,
        },
      };
    });
  }, []);

  const setPlaybackState = useCallback((payload) => {
    const nextVideoId = payload?.videoId || payload?.selectedVideoId || DEFAULT_VIDEO_ID;
    const nextCurrentTime = Math.max(0, Number(payload?.currentTime || 0));
    const nextDuration = Math.max(0, Number(payload?.duration || 0));
    const nextIsPlaying = Boolean(payload?.isPlaying);
    const nextPlaybackStatus =
      typeof payload?.playbackStatus === "string" ? payload.playbackStatus : "unknown";

    setState((currentState) => {
      const currentPlaybackState = currentState.playbackState;
      const sameSelectedVideo = currentState.selectedVideoId === nextVideoId;
      const samePlaybackVideo = currentPlaybackState.selectedVideoId === nextVideoId;
      const samePlaybackTime = Math.abs(currentPlaybackState.currentTime - nextCurrentTime) < 0.25;
      const sameDuration = Math.abs((currentPlaybackState.duration || 0) - nextDuration) < 0.25;
      const sameIsPlaying = Boolean(currentPlaybackState.isPlaying) === nextIsPlaying;
      const samePlaybackStatus =
        (currentPlaybackState.playbackStatus || "unknown") === nextPlaybackStatus;

      if (
        sameSelectedVideo &&
        samePlaybackVideo &&
        samePlaybackTime &&
        sameDuration &&
        sameIsPlaying &&
        samePlaybackStatus
      ) {
        return currentState;
      }

      return {
        ...currentState,
        selectedVideoId: nextVideoId,
        playbackState: {
          selectedVideoId: nextVideoId,
          currentTime: nextCurrentTime,
          duration: nextDuration,
          isPlaying: nextIsPlaying,
          playbackStatus: nextPlaybackStatus,
          updatedAt: Date.now(),
        },
      };
    });
  }, []);

  const setWorkspaceTab = useCallback((nextTabOrUpdater) => {
    setState((currentState) => {
      const requestedWorkspaceTab =
        typeof nextTabOrUpdater === "function"
          ? nextTabOrUpdater(currentState.workspaceTab)
          : nextTabOrUpdater;
      const nextWorkspaceTab =
        requestedWorkspaceTab === "discover" ? null : requestedWorkspaceTab;

      if (currentState.workspaceTab === nextWorkspaceTab) {
        return currentState;
      }

      return {
        ...currentState,
        workspaceTab: nextWorkspaceTab,
      };
    });
  }, []);

  const setDiscoverFilter = useCallback((nextFilter) => {
    setState((currentState) => {
      const resolvedFilter = nextFilter || DEFAULT_DISCOVER_FILTER;

      if (currentState.discoverFilter === resolvedFilter) {
        return currentState;
      }

      return {
        ...currentState,
        discoverFilter: resolvedFilter,
      };
    });
  }, []);

  const ensureDiscoverVideos = useCallback(async () => {
    console.info("[YouTube] Discover requests are disabled; skipping discover fetch.");
    return [];
  }, []);

  const fetchYoutubeAccountSnapshot = useCallback(async ({
    reason = "refresh",
    caller = "unknown",
    selectedChannelIds = [],
    excludedChannelIds = [],
    excludeVideoIds = [],
    recentVideoIds = [],
    preferredChannelIds = [],
    preferredVideoIds = [],
  } = {}) => {
    const requestUrl = new URL("/api/youtube/account", window.location.origin);
    requestUrl.searchParams.set("reason", reason);
    if (selectedChannelIds.length) {
      requestUrl.searchParams.set("selectedChannelIds", selectedChannelIds.join(","));
    }
    if (excludedChannelIds.length) {
      requestUrl.searchParams.set("excludedChannelIds", excludedChannelIds.join(","));
    }
    if (excludeVideoIds.length) {
      requestUrl.searchParams.set("excludeVideoIds", excludeVideoIds.join(","));
    }
    if (recentVideoIds.length) {
      requestUrl.searchParams.set("recentVideoIds", recentVideoIds.join(","));
    }
    if (preferredChannelIds.length) {
      requestUrl.searchParams.set("preferredChannelIds", preferredChannelIds.join(","));
    }
    if (preferredVideoIds.length) {
      requestUrl.searchParams.set("preferredVideoIds", preferredVideoIds.join(","));
    }

    logYoutubeApiCall({
      phase: "request",
      endpoint: "/api/youtube/account",
      reason,
      caller,
      transport: "client",
      details: {
        selectedChannelCount: selectedChannelIds.length,
        excludedVideoCount: excludeVideoIds.length,
        recentVideoCount: recentVideoIds.length,
        preferredChannelCount: preferredChannelIds.length,
        preferredVideoCount: preferredVideoIds.length,
      },
    });

    const response = await fetch(requestUrl.toString(), {
      method: "GET",
      cache: "no-store",
      credentials: "same-origin",
      signal: AbortSignal.timeout(30000),
    });
    const payload = await response.json().catch(() => null);

    if (!response.ok) {
      const error = createRequestError(
        payload?.message || "Failed to load YouTube account snapshot.",
        response.status,
        {
          code: payload?.code || "youtube_account_failed",
          source: payload?.source || "youtube",
        },
      );
      logYoutubeApiCall({
        phase: "fail",
        endpoint: "/api/youtube/account",
        reason,
        caller,
        transport: "client",
        status: response.status,
        details: {
          code: error.code,
          message: error.message,
          source: error.source,
        },
      });
      throw error;
    }

    logYoutubeApiCall({
      phase: "success",
      endpoint: "/api/youtube/account",
      reason,
      caller,
      transport: "client",
      status: response.status,
      cached: Boolean(payload?.servedFromCache),
    });

    if (payload?.tokenMeta?.refreshed) {
      console.info("[YouTube] Google access token refreshed server-side", {
        expiresAt: payload?.tokenMeta?.expiresAt || null,
      });
    }

    return payload;
  }, []);

  const refreshYoutubeAccountData = useCallback(
    async (options = {}) => {
      const requestVersion = accountRequestVersionRef.current;
      try {
        const currentSnapshotState = stateRef.current;
        const rawSelectedChannelIds =
          Array.isArray(options.selectedChannelIds) && options.selectedChannelIds.length
            ? options.selectedChannelIds
            : currentSnapshotState.accountProfile || currentSnapshotState.wasConnected
              ? currentSnapshotState.subscribedChannels
                  .filter((channel) => channel.enabled !== false)
                  .map((channel) => channel.channelId || channel.id)
                  .filter(Boolean)
              : [];
        const selectedChannelIds = rawSelectedChannelIds.filter((channelId) =>
          /^UC[\w-]{22}$/.test(String(channelId || "")),
        );
        const excludedChannelIds = (
          Array.isArray(options.excludedChannelIds)
            ? options.excludedChannelIds
            : currentSnapshotState.excludedChannelIds || []
        ).filter((channelId) => /^UC[\w-]{22}$/.test(String(channelId || "")));
        const mergedRecentVideoIds = [
          ...new Set([
            ...(Array.isArray(options.recentVideoIds) ? options.recentVideoIds : []),
            ...readRecentYoutubeVideoIds(YOUTUBE_RECENT_QUERY_LIMIT),
          ]),
        ].slice(0, YOUTUBE_RECENT_QUERY_LIMIT);

        const storedPreferredHints = buildPreferredQueueHints(preferredVideosRef.current);
        const resolvedPreferredChannelIds =
          Array.isArray(options.preferredChannelIds) && options.preferredChannelIds.length
            ? options.preferredChannelIds
            : storedPreferredHints.preferredChannelIds;
        const resolvedPreferredVideoIds =
          Array.isArray(options.preferredVideoIds) && options.preferredVideoIds.length
            ? options.preferredVideoIds
            : storedPreferredHints.preferredVideoIds;

        const snapshot = await fetchYoutubeAccountSnapshot({
          reason: options.reason || "refresh",
          caller: options.caller || "YoutubeSessionProvider.refreshYoutubeAccountData",
          selectedChannelIds,
          excludedChannelIds,
          excludeVideoIds: Array.isArray(options.excludeVideoIds) ? options.excludeVideoIds : [],
          recentVideoIds: mergedRecentVideoIds,
          preferredChannelIds: resolvedPreferredChannelIds,
          preferredVideoIds: resolvedPreferredVideoIds,
        });

        if (requestVersion !== accountRequestVersionRef.current) return { ok: false, skipped: true };

        if (snapshot?.quotaExceeded) {
          if (options.reason === "manual_queue_refresh") {
            return { ok: true, quotaExceeded: true, snapshot };
          }
          setState((currentState) => ({
            ...currentState,
            connectionStatus: "connected",
            wasConnected: true,
            lastAuthMessage: "",
            lastError: "quotaExceeded",
            accountProfile: snapshot.accountProfile || currentState.accountProfile,
            tokenMeta: snapshot.tokenMeta || currentState.tokenMeta,
            lastSyncedAt: Number(snapshot.lastSyncedAt || Date.now()),
          }));
          clearYoutubeConnectIntent();
          return {
            ok: true,
            quotaExceeded: true,
            snapshot,
          };
        }

        const fetchedChannels = snapshot?.subscribedChannels || [];
        const queueVideos = normalizeVideoList(snapshot?.accountVideos);
        if (options.reason === "manual_queue_refresh" && !queueVideos.length) {
          return { ok: true, snapshot };
        }

        setState((currentState) => {
          const preserveSelectedVideo = options.preserveSelectedVideo !== false;
          const nextQueue = (options.keepExistingQueue || !queueVideos.length) && currentState.accountVideos.length
            ? currentState.accountVideos
            : queueVideos;
          const resolvedSelection = resolveVideoSelection(nextQueue, currentState, {
            preserveSelectedVideo,
          });
          const currentExcludedChannelIds = normalizeExcludedChannelIds(
            currentState.excludedChannelIds,
            "youtube-account-refresh-current-state",
          );
          const nextSubscribedChannels = applyExcludedChannelIds(
            fetchedChannels.length ? fetchedChannels : currentState.subscribedChannels,
            currentExcludedChannelIds,
          );
          logExcludedChannelDiagnostics({
            context: "youtube-account-refresh",
            excludedChannelIds: currentExcludedChannelIds,
            fetchedChannelIds: nextSubscribedChannels.map(
              (channel) => channel.channelId || channel.id,
            ),
          });
          const nextSelectedVideoId = resolvedSelection.videoId;
          console.info("[YouTube] Account bootstrap result applied", {
            reason: options.reason || "refresh",
            connectionStatus: "connected",
            fetchedChannelCount: fetchedChannels.length,
            accountVideoCount: queueVideos.length,
            selectedVideoId: nextSelectedVideoId,
            selectedVideoSource: resolvedSelection.source,
            preserveSelectedVideo,
            previousSelectedVideoId: currentState.selectedVideoId || "",
            previousPlaybackVideoId: currentState.playbackState.selectedVideoId || "",
          });

          return {
            ...currentState,
            connectionStatus: "connected",
            wasConnected: true,
            accessToken: "",
            tokenMeta: snapshot?.tokenMeta || null,
            accountProfile: snapshot.accountProfile || currentState.accountProfile,
            excludedChannelIds: currentExcludedChannelIds,
            subscribedChannels: nextSubscribedChannels,
            accountVideos: nextQueue,
            selectedVideoId: nextSelectedVideoId,
            playbackState: {
              ...currentState.playbackState,
              selectedVideoId: nextSelectedVideoId,
              currentTime:
                currentState.playbackState.selectedVideoId === nextSelectedVideoId
                  ? currentState.playbackState.currentTime
                  : 0,
            },
            lastSyncedAt: Number(snapshot?.lastSyncedAt || Date.now()),
            lastAuthMessage: "",
            lastError: "",
          };
        });
        if (hasYoutubeConnectIntent()) {
          console.info("[YouTube] Clearing connect intent after successful account bootstrap");
        }
        clearYoutubeConnectIntent();

        return {
          ok: true,
          quotaExceeded: false,
          snapshot,
        };
      } catch (error) {
        console.error("Failed to refresh YouTube account data", {
          message: error?.message || "youtube-refresh-failed",
          status: error?.status || 0,
          code: error?.code || "",
          source: error?.source || "",
        });
        if (requestVersion !== accountRequestVersionRef.current) {
          return { ok: false, skipped: true };
        }

        const code = error?.code || "";
        const needsReconnect = code === "google_reconnect_required" || code === "google_refresh_token_missing";
        if (needsReconnect) clearYoutubeConnectIntent();
        setState((currentState) => ({
          ...currentState,
          connectionStatus: currentState.wasConnected && currentState.accountVideos.length
            ? "connected"
            : "disconnected",
          lastAuthMessage: code ? error.message : "YouTube is temporarily unavailable. Try refreshing the queue shortly.",
          lastError: needsReconnect ? "reconnect-required" : "youtube-refresh-failed",
        }));

        return {
          ok: false,
          error,
        };
      }
    },
    [fetchYoutubeAccountSnapshot],
  );

  const runYoutubeBootstrap = useCallback(
    async ({
      reason = "session-restore",
      caller = "YoutubeSessionProvider.runYoutubeBootstrap",
      forceRefresh = false,
      preserveSelectedVideo = true,
      manual = false,
    } = {}) => {
      if (!authUserId) {
        logYoutubeBootstrap({
          phase: "skip",
          caller,
          reason,
          details: {
            skipReason: "missing-auth-user",
          },
        });
        return {
          ok: false,
          skipped: true,
        };
      }

      const currentState = stateRef.current;
      const now = Date.now();
      const canKeepExistingQueue = shouldKeepExistingQueueForPassiveBootstrap(currentState, {
        forceRefresh,
        manual,
        reason,
      });

      if (bootstrapRuntime.promise && bootstrapRuntime.userId === authUserId) {
        logYoutubeBootstrap({
          phase: "skip",
          caller,
          reason,
          userId: authUserId,
          details: {
            skipReason: "inflight",
          },
        });
        return bootstrapRuntime.promise;
      }

      if ((!forceRefresh && hasFreshAccountData(currentState)) || canKeepExistingQueue) {
        logYoutubeBootstrap({
          phase: "skip",
          caller,
          reason,
          userId: authUserId,
          details: {
            skipReason: canKeepExistingQueue ? "passive-restore-existing-queue" : "fresh-local-cache",
            lastSyncedAt: currentState.lastSyncedAt,
            accountVideoCount: currentState.accountVideos.length,
          },
        });
        setState((currentState) =>
          currentState.connectionStatus === "connected"
            ? currentState
            : {
                ...currentState,
                connectionStatus: "connected",
                wasConnected: true,
                lastAuthMessage: "",
                lastError: "",
              },
        );
        return {
          ok: true,
          skipped: true,
          usedLocalData: true,
        };
      }

      if (!manual && bootstrapRuntime.userId === authUserId) {
        if (
          bootstrapRuntime.lastResult === "success" &&
          now - bootstrapRuntime.lastCompletedAt < AUTO_BOOTSTRAP_DEDUPE_WINDOW_MS
        ) {
          logYoutubeBootstrap({
            phase: "skip",
            caller,
            reason,
            userId: authUserId,
            details: {
              skipReason: "recent-success",
              lastReason: bootstrapRuntime.lastReason,
            },
          });
          return {
            ok: true,
            skipped: true,
          };
        }

        if (
          bootstrapRuntime.lastResult === "failed" &&
          reason !== "online-resume" &&
          now - bootstrapRuntime.lastCompletedAt < AUTO_BOOTSTRAP_FAILURE_COOLDOWN_MS
        ) {
          logYoutubeBootstrap({
            phase: "skip",
            caller,
            reason,
            userId: authUserId,
            details: {
              skipReason: "failure-cooldown",
              lastReason: bootstrapRuntime.lastReason,
            },
          });
          return {
            ok: false,
            skipped: true,
          };
        }
      }

      if (!manual) {
        setState((currentState) =>
          currentState.connectionStatus === "connected"
            ? currentState
            : {
                ...currentState,
                connectionStatus: "restoring",
                lastAuthMessage: "",
              },
        );
      }

      logYoutubeBootstrap({
        phase: "start",
        caller,
        reason,
        userId: authUserId,
        details: {
          forceRefresh,
          preserveSelectedVideo,
        },
      });

      bootstrapRuntime.userId = authUserId;
      bootstrapRuntime.lastStartedAt = now;
      bootstrapRuntime.lastReason = reason;

      const requestPromise = refreshYoutubeAccountData({
        caller,
        preserveSelectedVideo,
        reason,
        keepExistingQueue: !manual && reason !== "google-auth-return",
      })
        .then((result) => {
          if (bootstrapRuntime.promise === requestPromise) {
            bootstrapRuntime.lastCompletedAt = Date.now();
            bootstrapRuntime.lastResult = result?.ok ? "success" : "failed";
          }

          logYoutubeBootstrap({
            phase: result?.ok ? "end" : "fail",
            caller,
            reason,
            userId: authUserId,
            details: {
              quotaExceeded: Boolean(result?.quotaExceeded),
              errorCode: result?.error?.code || "",
            },
          });

          return result;
        })
        .finally(() => {
          if (bootstrapRuntime.promise === requestPromise) {
            bootstrapRuntime.promise = null;
          }
        });

      bootstrapRuntime.promise = requestPromise;
      return requestPromise;
    },
    [authUserId, refreshYoutubeAccountData],
  );

  const resetLocalYoutubeClientState = useCallback(
    ({ reason = "unknown", statusMessage = "" } = {}) => {
      console.info("[YouTube][Mobile Storage] Resetting local YouTube client state", {
        reason,
        statusMessage,
      });
      clearPersistedYoutubeSession({
        clearConnectIntent: true,
        reason,
      });
      clearAuthCallbackUrlParams();
      accountRequestVersionRef.current += 1;
      resetBootstrapRuntime();

      setState((currentState) => ({
        ...createDefaultState(),
        hydrated: currentState.hydrated,
        lastAuthMessage: statusMessage,
      }));
    },
    [],
  );

  const startFreshYoutubeOAuth = useCallback(async ({
    caller = "YoutubeSessionProvider.startFreshYoutubeOAuth",
    reason = "manual-reconnect",
  } = {}) => {
    try {
      const user = await getSafeAuthUser();
      if (!user?.id) throw new Error("Sign in to the dashboard before connecting YouTube.");
      clearYoutubeAuthResult();
      const { error: authError } = hasLinkedGoogleIdentity(user)
        ? await signInWithGoogle()
        : await linkGoogleIdentity();

      if (authError) {
        if (isIdentityAlreadyExistsAuthError(authError)) {
          console.info("[YouTube OAuth] Existing Google identity detected during link; falling back to Google sign-in", {
            caller,
            reason,
          });
          const { error: signInFallbackError } = await signInWithGoogle();
          if (!signInFallbackError) {
            return true;
          }
          throw signInFallbackError;
        }

        throw authError;
      }

      return true;
    } catch (authError) {
      clearYoutubeConnectIntent();
      clearYoutubeAuthResult();
      console.error("[YouTube OAuth] Unable to start fresh Google auth", authError);
      setState((currentState) => ({
        ...currentState,
        connectionStatus: currentState.wasConnected ? "connected" : "disconnected",
        lastAuthMessage:
          authError?.message || "Unable to start Google sign-in for a fresh YouTube connection.",
        lastError: "youtube-connect-failed",
      }));
      return false;
    }
  }, [runYoutubeBootstrap]);

  const forceReconnectYoutube = useCallback((options = {}) => {
    if (reconnectPromiseRef.current) return reconnectPromiseRef.current;
    const reconnect = startFreshYoutubeOAuth(options).finally(() => {
      reconnectPromiseRef.current = null;
    });
    reconnectPromiseRef.current = reconnect;
    return reconnect;
  }, [startFreshYoutubeOAuth]);

  const connectYoutube = useCallback(async () => {
    if (connectPromiseRef.current) {
      return connectPromiseRef.current;
    }

    connectPromiseRef.current = (async () => {
      setState((currentState) => ({
        ...currentState,
        connectionStatus: "connecting",
        lastAuthMessage: "",
        lastError: "",
      }));

      const result = await runYoutubeBootstrap({
        caller: "YoutubeSessionProvider.connectYoutube",
        forceRefresh: true,
        manual: true,
        preserveSelectedVideo: false,
        reason: "manual-connect",
      });

      if (result?.ok) {
        return true;
      }

      const errorCode = result?.error?.code || "";
      const shouldStartFreshOAuth = [
        "google_refresh_token_missing",
        "google_reconnect_required",
      ].includes(errorCode);

      if (shouldStartFreshOAuth) {
        return forceReconnectYoutube({
          caller: "YoutubeSessionProvider.connectYoutube.forceReconnect",
          reason: `manual-connect:${errorCode || "unknown"}`,
        });
      }

      console.error("[YouTube] Manual connect ended without a connected account", {
        errorCode,
        errorMessage: result?.error?.message || "",
        errorStatus: result?.error?.status || 0,
      });
      setState((currentState) => ({
        ...currentState,
        connectionStatus: "disconnected",
        lastAuthMessage: result?.error?.message || "",
        lastError: "youtube-connect-failed",
      }));
      return false;
    })().finally(() => {
      connectPromiseRef.current = null;
    });

    return connectPromiseRef.current;
  }, [forceReconnectYoutube, runYoutubeBootstrap]);

  const disconnectYoutube = useCallback(async () => {
    try {
      const response = await fetch("/api/youtube/account", {
        method: "DELETE",
        credentials: "same-origin",
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) throw new Error("YouTube disconnect failed.");
    } catch (error) {
      console.error("Failed to disconnect stored YouTube authorization on the server", error);
      setState((currentState) => ({
        ...currentState,
        lastAuthMessage: "Could not disconnect YouTube. Try again shortly.",
      }));
      return;
    }

    resetLocalYoutubeClientState({
      reason: "manual-disconnect",
      statusMessage: "",
    });
  }, [resetLocalYoutubeClientState]);

  const resetYoutubeState = useCallback(async () => forceReconnectYoutube({
    caller: "YoutubeSessionProvider.resetYoutubeState",
    reason: "reset-youtube-state",
  }), [forceReconnectYoutube]);

  const generateYoutubeQueue = useCallback(
    async ({
      reason = "manual_queue_refresh",
      currentVideoIds = [],
      recentVideoIds = [],
      preferredChannelIds = [],
      preferredVideoIds = [],
    } = {}) => {
      const currentState = stateRef.current;
      const hasConnectedChannels = Boolean(currentState.accountProfile || currentState.wasConnected);
      const selectedChannelIds = hasConnectedChannels
        ? currentState.subscribedChannels
            .filter((channel) => channel.enabled !== false)
            .map((channel) => channel.channelId || channel.id)
            .filter((channelId) => /^UC[\w-]{22}$/.test(String(channelId || "")))
        : [];
      const excludedChannelIds = (currentState.excludedChannelIds || []).filter((channelId) =>
        /^UC[\w-]{22}$/.test(String(channelId || "")),
      );
      // Persist outgoing queue + active video so refreshed queues NEVER recycle videos from recent days!
      const outgoingQueueIds = [
        ...(Array.isArray(currentVideoIds) ? currentVideoIds : []),
        ...(currentState.accountVideos || []).map((v) => v?.id).filter(Boolean),
        currentState.selectedVideoId || "",
      ].filter((id) => id && id !== DEFAULT_VIDEO_ID);
      const persistedRecentIds = rememberRecentYoutubeVideoIds([
        ...outgoingQueueIds,
        ...(Array.isArray(recentVideoIds) ? recentVideoIds : []),
      ]).slice(0, YOUTUBE_RECENT_QUERY_LIMIT);

      console.info("[YouTube Queue] Requesting fresh queue", {
        reason,
        selectedChannelCount: selectedChannelIds.length,
        excludedChannelCount: excludedChannelIds.length,
        currentQueueVideoCount: currentVideoIds.length,
        recentVideoCount: persistedRecentIds.length,
        preferredChannelCount: preferredChannelIds.length,
        preferredVideoCount: preferredVideoIds.length,
      });

      return refreshYoutubeAccountData({
        caller: "YoutubeSessionProvider.generateYoutubeQueue",
        forceRefresh: true,
        preserveSelectedVideo: false,
        reason,
        selectedChannelIds,
        excludedChannelIds,
        excludeVideoIds: currentVideoIds,
        recentVideoIds: persistedRecentIds,
        preferredChannelIds,
        preferredVideoIds,
      });
    },
    [refreshYoutubeAccountData],
  );

  const toggleChannelEnabled = useCallback((channelId) => {
    const currentChannel = stateRef.current.subscribedChannels.find(
      (channel) => (channel.channelId || channel.id) === channelId,
    );
    const previousEnabled = currentChannel?.enabled !== false;
    const nextEnabled = !previousEnabled;

    setState((currentState) => {
      const currentExcludedChannelIds = normalizeExcludedChannelIds(
        currentState.excludedChannelIds,
        "toggle-channel-enabled-current-state",
      );
      const nextExcludedChannelIds = nextEnabled
        ? currentExcludedChannelIds.filter((excludedChannelId) => excludedChannelId !== channelId)
        : normalizeExcludedChannelIds(
            [...currentExcludedChannelIds, channelId],
            "toggle-channel-enabled-next-state",
          );

      return {
        ...currentState,
        excludedChannelIds: nextExcludedChannelIds,
        subscribedChannels: applyExcludedChannelIds(
          currentState.subscribedChannels,
          nextExcludedChannelIds,
        ),
      };
    });

    if (!authUserId) {
      return;
    }

    const syncExcludedChannel = async () => {
      try {
        if (nextEnabled) {
          await removeExcludedYoutubeChannel(authUserId, channelId);
        } else {
          await addExcludedYoutubeChannel(authUserId, channelId);
        }
      } catch (error) {
        console.error("Failed to sync excluded YouTube channel to Supabase", error);
        setState((currentState) => {
          const currentExcludedChannelIds = normalizeExcludedChannelIds(
            currentState.excludedChannelIds,
            "toggle-channel-enabled-rollback-current-state",
          );
          const rollbackExcludedChannelIds = previousEnabled
            ? normalizeExcludedChannelIds(
                [...currentExcludedChannelIds, channelId],
                "toggle-channel-enabled-rollback-add",
              )
            : currentExcludedChannelIds.filter(
                (excludedChannelId) => excludedChannelId !== channelId,
              );

          return {
            ...currentState,
            excludedChannelIds: rollbackExcludedChannelIds,
            subscribedChannels: applyExcludedChannelIds(
              currentState.subscribedChannels,
              rollbackExcludedChannelIds,
            ),
          };
        });
      }
    };

    void syncExcludedChannel();
  }, [authUserId]);

  useEffect(() => {
    let isActive = true;

    const resolveAuthUser = async () => {
      const sawIdentityAlreadyLinkedError = hasIdentityAlreadyExistsUrlError();
      const authState = await readFreshSupabaseAuthState({
        forceRefresh: sawIdentityAlreadyLinkedError,
      });

      if (authState.sessionError) {
        console.error("[YouTube] Failed to restore Supabase session on load", authState.sessionError);
      } else {
        logAuthInfo("YouTube", "Supabase session restored for YouTube provider", {
          session: summarizeSupabaseSession(authState.session),
        });
      }

      if (authState.userError) {
        console.error("[YouTube] Failed to restore Supabase user identities on load", {
          errorCode: authState.userError.code || "",
          errorMessage: authState.userError.message || "",
        });
      }

      if (!isActive) {
        return;
      }

      const hasGoogleIdentity = hasLinkedGoogleIdentity(authState.user);
      console.info("[YouTube] Supabase identity restore diagnostics", {
        hasAuthUser: Boolean(authState.user?.id),
        userId: authState.user?.id || "",
        sawIdentityAlreadyLinkedError,
        hasGoogleIdentity,
        googleIdentitySummary: summarizeGoogleIdentities(authState.user),
        hasProviderToken: Boolean(authState.session?.provider_token),
        hasProviderRefreshToken: Boolean(authState.session?.provider_refresh_token),
      });

      if (sawIdentityAlreadyLinkedError && hasGoogleIdentity) rememberYoutubeConnectIntent();
      setGoogleIdentityLinked(hasGoogleIdentity);

      setAuthUserId(authState.user?.id || "");
      setAuthResolved(true);
    };

    void resolveAuthUser();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isActive) {
        return;
      }

      logAuthInfo("YouTube", "Supabase auth state changed for YouTube provider", {
        event,
        session: summarizeSupabaseSession(session),
        hasGoogleIdentity: hasLinkedGoogleIdentity(session?.user),
        googleIdentitySummary: summarizeGoogleIdentities(session?.user),
      });

      const nextUserId = session?.user?.id || "";
      setAuthUserId(nextUserId);
      setGoogleIdentityLinked(hasLinkedGoogleIdentity(session?.user));
      setAuthResolved(true);

      if (!nextUserId && event === "SIGNED_OUT") {
        console.info("[YouTube] Supabase signed out, clearing persisted YouTube restore state");
        autoBootstrapKeyRef.current = "";
        accountRequestVersionRef.current += 1;
        clearPersistedYoutubeSession({ clearConnectIntent: true });
        resetBootstrapRuntime();
        setState((currentState) => ({
          ...createDefaultState(),
          hydrated: currentState.hydrated,
        }));
      }
    });

    return () => {
      isActive = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const persistedRead = readPersistedSessionSnapshot();
    const persistedSnapshot = persistedRead.snapshot;
    const hasRestorableSnapshot = hasRestorableAccountSnapshot(persistedSnapshot);
    console.info("[YouTube][Mobile Storage] Hydrating persisted YouTube session snapshot", {
      hasSnapshot: Boolean(persistedSnapshot),
      storageReadReason: persistedRead.reason,
      storageInvalidated: Boolean(persistedRead.invalidated),
      storageRepaired: Boolean(persistedRead.repaired),
      wasConnected: Boolean(persistedSnapshot?.wasConnected),
      hasRestorableSnapshot,
      hasAccountProfile: Boolean(persistedSnapshot?.accountProfile),
      accountVideoCount: Array.isArray(persistedSnapshot?.accountVideos)
        ? persistedSnapshot.accountVideos.length
        : 0,
      selectedVideoId: persistedSnapshot?.selectedVideoId || "",
      playbackVideoId: persistedSnapshot?.playbackState?.selectedVideoId || "",
      hasConnectIntent: hasYoutubeConnectIntent(),
    });

    setState((currentState) => {
      const playbackState = normalizePlaybackState(
        persistedSnapshot?.playbackState ||
          persistedSnapshot || {
            selectedVideoId: DEFAULT_VIDEO_ID,
            currentTime: 0,
          },
      );
      const selectedVideoId =
        persistedSnapshot?.selectedVideoId || playbackState.selectedVideoId || DEFAULT_VIDEO_ID;
      const excludedChannelIds = normalizeExcludedChannelIds(
        persistedSnapshot?.excludedChannelIds ||
          deriveExcludedChannelIdsFromChannels(persistedSnapshot?.subscribedChannels),
        "persisted-session-snapshot",
      );
      const subscribedChannels = applyExcludedChannelIds(
        persistedSnapshot?.subscribedChannels,
        excludedChannelIds,
      );

      return {
        ...currentState,
        hydrated: true,
        connectionStatus:
          persistedSnapshot?.wasConnected && hasRestorableSnapshot ? "restoring" : "disconnected",
        wasConnected: Boolean(persistedSnapshot?.wasConnected),
        tokenMeta: persistedSnapshot?.tokenMeta || null,
        accountProfile: persistedSnapshot?.accountProfile || null,
        excludedChannelIds,
        subscribedChannels,
        accountVideos: normalizeVideoList(persistedSnapshot?.accountVideos),
        discoverFilter: persistedSnapshot?.discoverFilter || DEFAULT_DISCOVER_FILTER,
        discoverVideosByFilter: {},
        discoverLoading: false,
        selectedVideoId,
        playbackState: {
          ...playbackState,
          selectedVideoId,
        },
        workspaceTab:
          typeof persistedSnapshot?.workspaceTab === "string"
            ? persistedSnapshot.workspaceTab === "discover"
              ? null
              : persistedSnapshot.workspaceTab
            : null,
        lastSyncedAt: Number(persistedSnapshot?.lastSyncedAt || 0),
        lastAuthMessage: typeof persistedSnapshot?.lastAuthMessage === "string"
          ? persistedSnapshot.lastAuthMessage
          : "",
      };
    });
  }, []);

  useEffect(() => {
    if (!state.hydrated || authResultHandledRef.current) {
      return;
    }

    authResultHandledRef.current = true;
    const authResult = consumeYoutubeAuthResult();

    if (!authResult) {
      return;
    }

    console.info("[YouTube OAuth] Callback result received on client", {
      tone: authResult.tone || "",
      status: authResult.status || "",
      code: authResult.code || "",
      authErrorCode: authResult.authErrorCode || "",
      hasConnectIntent: hasYoutubeConnectIntent(),
    });

    if (authResult.tone !== "error") {
      if (["google_authenticated", "google_identity_already_linked"].includes(authResult.status)) {
        rememberYoutubeConnectIntent();
      }
      setState((currentState) => ({
        ...currentState,
        lastAuthMessage: "",
      }));
      return;
    }

    setState((currentState) => ({
      ...currentState,
      lastAuthMessage: authResult.message || "Google auth could not be completed for YouTube.",
      lastError: "youtube-connect-failed",
    }));
  }, [state.hydrated]);

  useEffect(() => {
    if (!state.hydrated || !authResolved || !authUserId) {
      logYoutubeBootstrap({
        phase: "skip",
        caller: "YoutubeSessionProvider.autoBootstrap",
        reason: "bootstrap-pending",
        userId: authUserId,
        details: {
          skipReason: "auth-or-hydration-pending",
          hydrated: state.hydrated,
          authResolved,
          hasAuthUserId: Boolean(authUserId),
        },
      });
      return;
    }

    const hasConnectIntent = hasYoutubeConnectIntent();
    if (!state.wasConnected && !hasConnectIntent && !googleIdentityLinked) {
      logYoutubeBootstrap({
        phase: "skip",
        caller: "YoutubeSessionProvider.autoBootstrap",
        reason: "bootstrap-not-requested",
        userId: authUserId,
        details: {
          skipReason: "no-restorable-session",
          wasConnected: state.wasConnected,
          hasConnectIntent,
        },
      });
      return;
    }

    const nextAutoBootstrapKey = authUserId;
    if (autoBootstrapKeyRef.current === nextAutoBootstrapKey) {
      return;
    }

    autoBootstrapKeyRef.current = nextAutoBootstrapKey;
    void runYoutubeBootstrap({
      caller: "YoutubeSessionProvider.autoBootstrap",
      forceRefresh: hasConnectIntent,
      manual: false,
      preserveSelectedVideo: true,
      reason: hasConnectIntent ? "google-auth-return" : "session-restore",
    });
  }, [authResolved, authUserId, googleIdentityLinked, runYoutubeBootstrap, state.hydrated, state.wasConnected]);

  useEffect(() => {
    if (!state.hydrated || !authResolved || !authUserId) {
      return undefined;
    }

    const handleAuthResume = async (triggerReason) => {
      const now = Date.now();
      if (triggerReason !== "online-resume" && now - lastAuthResumeCheckRef.current < AUTH_RESUME_CHECK_COOLDOWN_MS) {
        return;
      }

      lastAuthResumeCheckRef.current = now;
      const currentState = stateRef.current;
      const hasConnectIntent = hasYoutubeConnectIntent();
      if (!hasConnectIntent && currentState.lastError === "reconnect-required") return;

      if (!hasConnectIntent && hasFreshAccountData(currentState)) {
        console.info("[YouTube] Skipping auth resume check while cached account data is still fresh", {
          triggerReason,
          lastSyncedAt: currentState.lastSyncedAt,
        });
        return;
      }

      const authState = await readFreshSupabaseAuthState();
      const nextUserId = authState.user?.id || "";

      console.info("[YouTube] Auth resume diagnostics", {
        triggerReason,
        currentUserId: authUserId,
        nextUserId,
        authSession: summarizeSupabaseSession(authState.session),
        hasGoogleIdentity: hasLinkedGoogleIdentity(authState.user),
        googleIdentitySummary: summarizeGoogleIdentities(authState.user),
        wasConnected: currentState.wasConnected,
        connectionStatus: currentState.connectionStatus,
        hasConnectIntent,
      });

      if (nextUserId && nextUserId !== authUserId) {
        setAuthUserId(nextUserId);
      }

      const hasGoogleIdentity = hasLinkedGoogleIdentity(authState.user);
      if (!nextUserId || (!currentState.wasConnected && !hasConnectIntent && !hasGoogleIdentity)) {
        return;
      }

      void runYoutubeBootstrap({
        caller: "YoutubeSessionProvider.authResume",
        forceRefresh: hasConnectIntent,
        manual: false,
        preserveSelectedVideo: true,
        reason: hasConnectIntent ? "google-auth-return" : triggerReason,
      });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void handleAuthResume("visibility-resume");
      }
    };
    const handleWindowFocus = () => {
      void handleAuthResume("window-focus-resume");
    };
    const handlePageShow = (event) => {
      void handleAuthResume(event.persisted ? "pageshow-bfcache-resume" : "pageshow-resume");
    };
    const handleOnline = () => {
      void handleAuthResume("online-resume");
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleWindowFocus);
    window.addEventListener("pageshow", handlePageShow);
    window.addEventListener("online", handleOnline);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleWindowFocus);
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("online", handleOnline);
    };
  }, [authResolved, authUserId, runYoutubeBootstrap, state.hydrated]);

  useEffect(() => {
    console.info("[YouTube] Connection state transition", {
      connectionStatus: state.connectionStatus,
      wasConnected: state.wasConnected,
      lastAuthMessage: state.lastAuthMessage || "",
      lastError: state.lastError || "",
      hasAccountProfile: Boolean(state.accountProfile),
      accountVideoCount: state.accountVideos.length,
      selectedVideoId: state.selectedVideoId || "",
    });
  }, [
    state.accountProfile,
    state.accountVideos.length,
    state.lastAuthMessage,
    state.connectionStatus,
    state.lastError,
    state.selectedVideoId,
    state.wasConnected,
  ]);

  useEffect(() => {
    if (!state.hydrated || !authResolved || !authUserId) {
      return;
    }

    let isActive = true;

    const loadExcludedChannels = async () => {
      try {
        const excludedChannels = await fetchExcludedYoutubeChannels(authUserId);

        if (!isActive) {
          return;
        }

        const excludedChannelIds = buildChannelPreferencesFromExcludedRows(excludedChannels);
        console.info("[YouTube] Fetched excluded channel ids", {
          userId: authUserId,
          excludedChannelIds,
        });

        setState((currentState) => {
          const currentExcludedChannelIds = normalizeExcludedChannelIds(
            excludedChannelIds,
            "supabase-exclusions-load-state-merge",
          );

          return {
            ...currentState,
            excludedChannelIds: currentExcludedChannelIds,
            subscribedChannels: applyExcludedChannelIds(
              currentState.subscribedChannels,
              currentExcludedChannelIds,
            ),
          };
        });

        logExcludedChannelDiagnostics({
          context: "supabase-exclusions-load",
          excludedChannelIds,
          fetchedChannelIds: stateRef.current.subscribedChannels.map(
            (channel) => channel.channelId || channel.id,
          ),
        });
      } catch (error) {
        console.error("Failed to load excluded YouTube channels from Supabase", error);
      }
    };

    void loadExcludedChannels();

    return () => {
      isActive = false;
    };
  }, [authResolved, authUserId, state.hydrated]);

  useEffect(() => {
    if (!state.hydrated) {
      return;
    }

    if (typeof window !== "undefined") {
      window.localStorage.setItem(YOUTUBE_STATE_VERSION_STORAGE_KEY, YOUTUBE_STATE_SCHEMA_VERSION);
    }

    const queueState = buildPersistedQueueState(state.accountVideos, state.selectedVideoId);
    writeJsonStorage(YOUTUBE_SESSION_STORAGE_KEY, {
      version: 3,
      schemaVersion: YOUTUBE_STATE_SCHEMA_VERSION,
      wasConnected: state.wasConnected,
      tokenMeta: state.tokenMeta,
      accountProfile: state.accountProfile,
      excludedChannelIds: normalizeExcludedChannelIds(
        state.excludedChannelIds,
        "persisted-session-write",
      ),
      subscribedChannels: state.subscribedChannels,
      accountVideos: state.accountVideos,
      discoverFilter: state.discoverFilter,
      selectedVideoId: state.selectedVideoId,
      queueState,
      playbackState: state.playbackState,
      workspaceTab: state.workspaceTab,
      lastSyncedAt: state.lastSyncedAt,
      lastAuthMessage: state.lastAuthMessage,
    });
  }, [
    state.accountProfile,
    state.accountVideos,
    state.discoverFilter,
    state.excludedChannelIds,
    state.hydrated,
    state.lastSyncedAt,
    state.lastAuthMessage,
    state.playbackState,
    state.selectedVideoId,
    state.subscribedChannels,
    state.tokenMeta,
    state.wasConnected,
    state.workspaceTab,
  ]);

  const discoverVideos = useMemo(() => [], []);
  const enabledChannels = useMemo(() => {
    const excludedChannelIdSet = new Set(
      normalizeExcludedChannelIds(state.excludedChannelIds, "enabled-channels-selector"),
    );

    return state.subscribedChannels.filter((channel) => {
      const channelId = channel.channelId || channel.id;
      return !excludedChannelIdSet.has(channelId);
    });
  }, [state.excludedChannelIds, state.subscribedChannels]);
  const enabledChannelNames = useMemo(
    () => new Set(enabledChannels.map((channel) => channel.name)),
    [enabledChannels],
  );
  const enabledChannelIds = useMemo(
    () => new Set(enabledChannels.map((channel) => channel.channelId || channel.id)),
    [enabledChannels],
  );

  const youtubeConnected =
    state.connectionStatus === "connected" || state.connectionStatus === "restoring";
  const youtubeStatusMessage = buildYoutubeStatusMessage(state);

  const approvedFeed = useMemo(() => {
    if (!youtubeConnected) {
      return SEEDED_VIDEOS;
    }

    return SEEDED_VIDEOS.filter((video) => enabledChannelNames.has(video.channel));
  }, [enabledChannelNames, youtubeConnected]);
  const filteredAccountVideos = useMemo(() => {
    if (!state.accountVideos.length || !state.subscribedChannels.length) {
      return state.accountVideos;
    }

    return state.accountVideos.filter((video) => enabledChannelIds.has(video.channelId));
  }, [enabledChannelIds, state.accountVideos, state.subscribedChannels.length]);
  const activeFeed = useMemo(() => {
    if (youtubeConnected) {
      return filteredAccountVideos;
    }

    return approvedFeed;
  }, [approvedFeed, filteredAccountVideos, youtubeConnected]);
  const playbackList = useMemo(() => activeFeed, [activeFeed]);

  const selectedVideo = useMemo(
    () =>
      activeFeed.find((video) => video.id === state.selectedVideoId) ||
      playbackList.find((video) => video.id === state.selectedVideoId) ||
      playbackList[0] ||
      null,
    [activeFeed, playbackList, state.selectedVideoId],
  );
  const selectedDiscoverVideo = null;
  const selectedChannelAvatar = useMemo(() => {
    if (!selectedVideo) return "";
    if (selectedVideo.channelThumbnail) return selectedVideo.channelThumbnail;

    if (selectedVideo.channelId) {
      const matchedChannel = state.subscribedChannels.find(
        (channel) => (channel.channelId || channel.id) === selectedVideo.channelId,
      );
      if (matchedChannel?.thumbnail) {
        return matchedChannel.thumbnail;
      }
    }

    const matchedChannel = state.subscribedChannels.find(
      (channel) => channel.name === selectedVideo.channel,
    );
    return matchedChannel?.thumbnail || "";
  }, [selectedVideo, state.subscribedChannels]);
  const queueIndex = Math.max(
    0,
    playbackList.findIndex((item) => item.id === selectedVideo?.id),
  );
  const queueTotal = playbackList.length;

  useEffect(() => {
    if (!activeFeed.length) {
      return;
    }

    if (activeFeed.some((video) => video.id === state.selectedVideoId)) {
      return;
    }

    const restoredVideo = activeFeed.find(
      (video) => video.id === state.playbackState.selectedVideoId,
    );
    const nextSelectedVideoId = restoredVideo?.id || activeFeed[0]?.id || DEFAULT_VIDEO_ID;

    console.info("[YouTube] Normalizing selected video against active feed", {
      previousSelectedVideoId: state.selectedVideoId || "",
      playbackVideoId: state.playbackState.selectedVideoId || "",
      nextSelectedVideoId,
      activeFeedCount: activeFeed.length,
      selectedVideoSource: restoredVideo?.id ? "restored-playback-state" : "active-feed-fallback",
    });

    if (nextSelectedVideoId && nextSelectedVideoId !== state.selectedVideoId) {
      setSelectedVideoId(nextSelectedVideoId);
    }
  }, [
    activeFeed,
    setSelectedVideoId,
    state.playbackState.selectedVideoId,
    state.selectedVideoId,
  ]);

  const value = useMemo(
    () => ({
      accountProfile: state.accountProfile,
      activeFeed,
      connectYoutube,
      connectionStatus: state.connectionStatus,
      disconnectYoutube,
      discoverFilter: state.discoverFilter,
      discoverLoading: state.discoverLoading,
      discoverVideos,
      ensureDiscoverVideos,
      forceReconnectYoutube,
      generateYoutubeQueue,
      likedVideoIdSet,
      playbackList,
      playbackState: state.playbackState,
      preferredYoutubeVideos,
      queueIndex,
      queueTotal,
      resetYoutubeState,
      selectedChannelAvatar,
      selectedDiscoverVideo,
      selectedVideo,
      selectedVideoId: state.selectedVideoId,
      setDiscoverFilter,
      setPlaybackState,
      setSelectedVideoId,
      setWorkspaceTab,
      subscribedChannels: state.subscribedChannels,
      toggleChannelEnabled,
      togglePreferredVideo,
      workspaceTab: state.workspaceTab,
      youtubeConnected,
      youtubeStatusMessage,
    }),
    [
      activeFeed,
      connectYoutube,
      discoverVideos,
      disconnectYoutube,
      ensureDiscoverVideos,
      forceReconnectYoutube,
      generateYoutubeQueue,
      likedVideoIdSet,
      playbackList,
      preferredYoutubeVideos,
      queueIndex,
      queueTotal,
      resetYoutubeState,
      selectedChannelAvatar,
      selectedDiscoverVideo,
      selectedVideo,
      setDiscoverFilter,
      setPlaybackState,
      setSelectedVideoId,
      setWorkspaceTab,
      state.accountProfile,
      state.connectionStatus,
      state.discoverFilter,
      state.discoverLoading,
      state.playbackState,
      state.selectedVideoId,
      state.subscribedChannels,
      state.workspaceTab,
      toggleChannelEnabled,
      togglePreferredVideo,
      youtubeConnected,
      youtubeStatusMessage,
    ],
  );

  return <YoutubeSessionContext.Provider value={value}>{children}</YoutubeSessionContext.Provider>;
}

export function useYoutubeSessionContext() {
  const context = useContext(YoutubeSessionContext);

  if (!context) {
    throw new Error("useYoutubeSession must be used within a YoutubeSessionProvider");
  }

  return context;
}
