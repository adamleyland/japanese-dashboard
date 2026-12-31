import "server-only";

import {
  MINIMUM_VIDEO_LENGTH_SECONDS,
  normalizeSeededChannels,
} from "@/lib/youtubeDefaults";
import { logYoutubeApiCall } from "@/lib/youtubeDiagnostics";

const ACCOUNT_QUEUE_TARGET_SIZE = 15;
const ACCOUNT_QUEUE_MAX_CHANNELS = 15;
const ACCOUNT_QUEUE_PAGE_SIZE = 50;
const CHANNEL_CATALOG_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CHANNEL_CATALOG_MAX_ENTRIES = 250;
const MAX_NEW_PAGES_PER_CHANNEL_PER_FETCH = 5;
const CANDIDATES_PER_CHANNEL_FOR_DETAILS = 10;

// Per-channel playlist overrides so channels with mixed difficulty levels only pull the desired playlists
// instead of their entire uploads playlist.
const CHANNEL_PLAYLIST_OVERRIDES = new Map([
  [
    "UCdZHET-9_Comx6UaVTSETiQ", // にほんごのじかん | Japanese Comprehensible Input (CI)
    [
      "PLx5DSNMsjO9jKdqWbSnfoNrGmaSdTEVrc", // Intermediate | Japanese Comprehensible Input (CI)
      "PLx5DSNMsjO9gUdfIo_iLUWbF-xuo60YiZ", // Advanced | Japanese Comprehensible Input (CI)
    ],
  ],
]);

// Per-channel uploads playlist catalog cache so refreshes can jump straight into any era (weeks, months, or years ago)
// while keeping YouTube API quota usage super low (1 unit per 50-video playlistItems page).
const channelUploadsCatalogCache = new Map();

function readChannelCatalogCache(uploadsPlaylistId) {
  const entry = channelUploadsCatalogCache.get(uploadsPlaylistId);
  if (!entry) return null;
  if (Date.now() - entry.fetchedAt > CHANNEL_CATALOG_CACHE_TTL_MS) {
    channelUploadsCatalogCache.delete(uploadsPlaylistId);
    return null;
  }
  return entry;
}

function writeChannelCatalogCache(uploadsPlaylistId, entry) {
  if (channelUploadsCatalogCache.size >= CHANNEL_CATALOG_MAX_ENTRIES && !channelUploadsCatalogCache.has(uploadsPlaylistId)) {
    const oldestKey = channelUploadsCatalogCache.keys().next().value;
    if (oldestKey) channelUploadsCatalogCache.delete(oldestKey);
  }
  channelUploadsCatalogCache.set(uploadsPlaylistId, {
    ...entry,
    fetchedAt: Date.now(),
  });
}

// Randomly pick an era depth (page index of 50 uploads) so every queue spans recent, months-old, and multi-year classics!
function pickRandomEraPageIndex() {
  const r = Math.random();
  if (r < 0.25) return 0; // Recent (0..50 newest uploads)
  if (r < 0.55) return 1 + Math.floor(Math.random() * 2); // Months ago (page 1..2: uploads 51..150)
  if (r < 0.85) return 3 + Math.floor(Math.random() * 3); // 1–3 years ago (page 3..5: uploads 151..300)
  return 6 + Math.floor(Math.random() * 3); // Deep classic archive (page 6..8: uploads 301..450)
}

function parseYouTubeErrorText(bodyText = "") {
  try {
    const parsedBody = JSON.parse(bodyText || "{}");
    const parsedError = parsedBody?.error;

    return {
      parsedBody,
      code: parsedError?.code ?? null,
      message: parsedError?.message || bodyText || "",
      domain: parsedError?.errors?.[0]?.domain || "",
      reason: parsedError?.errors?.[0]?.reason || "",
    };
  } catch {
    return {
      parsedBody: null,
      code: null,
      message: bodyText || "",
      domain: "",
      reason: "",
    };
  }
}

async function readYouTubeErrorResponse(response, contextLabel) {
  const bodyText = await response.text();
  const parsedError = parseYouTubeErrorText(bodyText);

  return {
    status: response.status,
    code: parsedError.code ?? response.status,
    message: parsedError.message || response.statusText || bodyText,
    domain: parsedError.domain,
    reason: parsedError.reason,
    bodyText,
    parsedBody: parsedError.parsedBody,
    contextLabel,
  };
}

function createRequestError(message, status, extra = {}) {
  const error = new Error(message);
  error.status = status;
  Object.assign(error, extra);
  return error;
}

function isQuotaExceededError(errorInfo) {
  return (
    errorInfo?.status === 403 &&
    errorInfo?.domain === "youtube.quota" &&
    errorInfo?.reason === "quotaExceeded"
  );
}

function parseDurationToSeconds(duration) {
  if (!duration || typeof duration !== "string") {
    return 0;
  }

  const hours = Number(duration.match(/(\d+)H/)?.[1] || 0);
  const minutes = Number(duration.match(/(\d+)M/)?.[1] || 0);
  const seconds = Number(duration.match(/(\d+)S/)?.[1] || 0);

  return hours * 3600 + minutes * 60 + seconds;
}

function formatDurationLabel(seconds) {
  const safeSeconds = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const remainingSeconds = safeSeconds % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
  }

  return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
}

function chunkItems(items, size) {
  const chunks = [];

  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }

  return chunks;
}

function shuffleVideos(videos) {
  const nextVideos = [...videos];

  for (let index = nextVideos.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [nextVideos[index], nextVideos[swapIndex]] = [nextVideos[swapIndex], nextVideos[index]];
  }

  return nextVideos;
}

function weightedShuffleItems(items, getWeight = () => 1) {
  return [...items]
    .map((item, index) => {
      const weight = Math.max(0.01, Number(getWeight(item)) || 1);

      return {
        item,
        index,
        score: Math.random() ** (1 / weight),
      };
    })
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .map((entry) => entry.item);
}

function normalizeIdSet(values) {
  if (!Array.isArray(values)) {
    return new Set();
  }

  return new Set(values.map((value) => String(value || "").trim()).filter(Boolean));
}

function normalizeIdCounts(values) {
  if (!Array.isArray(values)) {
    return new Map();
  }

  return values.reduce((counts, value) => {
    const id = String(value || "").trim();
    if (!id) {
      return counts;
    }

    counts.set(id, (counts.get(id) || 0) + 1);
    return counts;
  }, new Map());
}

function isUnavailableVideo(video, videoDetails) {
  const title = String(video?.title || videoDetails?.snippet?.title || "").trim().toLowerCase();
  const privacyStatus = videoDetails?.status?.privacyStatus || "";
  const uploadStatus = videoDetails?.status?.uploadStatus || "";

  return (
    !videoDetails ||
    title === "private video" ||
    title === "deleted video" ||
    privacyStatus === "private" ||
    privacyStatus === "privacyStatusUnspecified" ||
    uploadStatus === "deleted" ||
    videoDetails?.status?.embeddable === false
  );
}

function buildBalancedQueue({
  candidates = [],
  selectedChannelIds = [],
  excludeVideoIds = [],
  recentVideoIds = [],
  preferredChannelIds = [],
  preferredVideoIds = [],
  targetSize = ACCOUNT_QUEUE_TARGET_SIZE,
  reason = "account-bundle",
} = {}) {
  const selectedChannelIdSet = normalizeIdSet(selectedChannelIds);
  const excludedVideoIdSet = normalizeIdSet(excludeVideoIds);
  const recentVideoIdSet = normalizeIdSet(recentVideoIds);
  const preferredChannelCounts = normalizeIdCounts(preferredChannelIds);
  const preferredVideoIdSet = normalizeIdSet(preferredVideoIds);
  const skipped = {
    duplicate: 0,
    currentQueue: 0,
    recent: 0,
    missingChannel: 0,
  };
  const buildFromFilteredCandidates = ({ ignoreRecent = false, ignoreExcluded = false } = {}) => {
    const channelMap = new Map();
    const seenIds = new Set();

    for (const video of candidates) {
      if (!video?.id) {
        continue;
      }

      if (seenIds.has(video.id)) {
        if (!ignoreRecent && !ignoreExcluded) skipped.duplicate += 1;
        continue;
      }
      seenIds.add(video.id);

      if (!ignoreExcluded && excludedVideoIdSet.has(video.id)) {
        if (!ignoreRecent) skipped.currentQueue += 1;
        continue;
      }

      if (!ignoreRecent && recentVideoIdSet.has(video.id)) {
        skipped.recent += 1;
        continue;
      }

      if (!video.channelId) {
        if (!ignoreRecent && !ignoreExcluded) skipped.missingChannel += 1;
        continue;
      }

      if (selectedChannelIdSet.size && !selectedChannelIdSet.has(video.channelId)) {
        continue;
      }

      const channelVideos = channelMap.get(video.channelId) || [];
      channelVideos.push(video);
      channelMap.set(video.channelId, channelVideos);
    }

    return channelMap;
  };

  let videosByChannel = buildFromFilteredCandidates();
  let fallbackTier = "strict";

  const countVideos = (channelMap) =>
    [...channelMap.values()].reduce((total, list) => total + list.length, 0);

  // If strict filtering (excluding both current queue and recent history) leaves too few videos,
  // relax recent history first while still avoiding videos already in the current queue.
  if (countVideos(videosByChannel) === 0 && recentVideoIdSet.size > 0) {
    videosByChannel = buildFromFilteredCandidates({ ignoreRecent: true });
    fallbackTier = "relaxed-recent";
  }

  // If still empty (for example, a small set of enabled channels whose uploads are all in the
  // current queue), reshuffle all playable candidates so manual queue refresh still yields a queue.
  if (countVideos(videosByChannel) === 0 && excludedVideoIdSet.size > 0) {
    videosByChannel = buildFromFilteredCandidates({ ignoreRecent: true, ignoreExcluded: true });
    fallbackTier = "reshuffled-all";
  }

  // Always shuffle each channel's videos so we never bias toward index 0 (newest upload)
  for (const [channelId, videos] of videosByChannel.entries()) {
    videosByChannel.set(
      channelId,
      preferredVideoIdSet.size
        ? weightedShuffleItems(videos, (video) => (preferredVideoIdSet.has(video.id) ? 1.45 : 1))
        : shuffleVideos(videos),
    );
  }

  const selectedChannelCount = selectedChannelIdSet.size || videosByChannel.size;
  const perChannelCap = selectedChannelCount >= targetSize ? 1 : 2;
  const availablePerSelectedChannel = Object.fromEntries(
    [...videosByChannel.entries()].map(([channelId, videos]) => [channelId, videos.length]),
  );
  const channelOrder = preferredChannelCounts.size
    ? weightedShuffleItems(
        [...videosByChannel.keys()],
        (channelId) => 1 + Math.min(preferredChannelCounts.get(channelId) || 0, 5) * 0.15,
      )
    : shuffleVideos([...videosByChannel.keys()]);
  const chosen = [];
  const chosenIds = new Set();
  const chosenPerChannel = new Map();
  let round = 0;

  while (chosen.length < targetSize && channelOrder.length) {
    let addedThisRound = 0;

    for (const channelId of channelOrder) {
      if (chosen.length >= targetSize) {
        break;
      }

      const channelVideos = videosByChannel.get(channelId) || [];
      const chosenCount = chosenPerChannel.get(channelId) || 0;
      if (!channelVideos.length || chosenCount >= perChannelCap) {
        continue;
      }

      const lastVideo = chosen[chosen.length - 1];
      if (lastVideo?.channelId === channelId && channelOrder.length > 1) {
        continue;
      }

      const nextVideo = channelVideos.shift();
      if (!nextVideo) {
        continue;
      }

      chosen.push(nextVideo);
      chosenIds.add(nextVideo.id);
      chosenPerChannel.set(channelId, chosenCount + 1);
      addedThisRound += 1;
    }

    round += 1;
    if (!addedThisRound || round > perChannelCap + 1) {
      break;
    }
  }

  if (chosen.length < targetSize) {
    const fillCandidates = shuffleVideos(
      [...videosByChannel.entries()]
        .flatMap(([channelId, videos]) =>
          videos.map((video) => ({
            ...video,
            channelId,
          })),
        )
        .filter((video) => !chosenIds.has(video.id)),
    );

    for (const video of fillCandidates) {
      if (chosen.length >= targetSize) {
        break;
      }
      if (chosenIds.has(video.id)) {
        continue;
      }

      if (chosen[chosen.length - 1]?.channelId === video.channelId && channelOrder.length > 1) {
        const alternate = fillCandidates.find(
          (candidate) =>
            candidate.id !== video.id &&
            candidate.channelId !== video.channelId &&
            !chosenIds.has(candidate.id),
        );
        if (alternate) {
          chosen.push(alternate);
          chosenIds.add(alternate.id);
          chosenPerChannel.set(alternate.channelId, (chosenPerChannel.get(alternate.channelId) || 0) + 1);
          continue;
        }
      }

      chosen.push(video);
      chosenIds.add(video.id);
      chosenPerChannel.set(video.channelId, (chosenPerChannel.get(video.channelId) || 0) + 1);
    }
  }

  const chosenVideosPerChannel = Object.fromEntries(chosenPerChannel.entries());

  console.info("[YouTube Queue] Generated balanced queue", {
    reason,
    fallbackTier,
    selectedChannelCount,
    channelsWithAvailableVideos: videosByChannel.size,
    availablePerSelectedChannel,
    chosenVideosPerChannel,
    skipped,
    preferredVideoCount: preferredVideoIdSet.size,
    finalQueueChannelDistribution: chosen.reduce((distribution, video) => {
      distribution[video.channelId] = (distribution[video.channelId] || 0) + 1;
      return distribution;
    }, {}),
    finalQueueLength: chosen.length,
    perChannelCap,
  });

  return chosen.slice(0, targetSize);
}

function extractAccountProfile(data) {
  const primaryChannel = data?.items?.[0];
  if (!primaryChannel?.id) {
    return null;
  }

  const customUrl = primaryChannel?.snippet?.customUrl || "";

  return {
    channelId: primaryChannel.id,
    title: primaryChannel?.snippet?.title || "YouTube",
    thumbnail:
      primaryChannel?.snippet?.thumbnails?.default?.url ||
      primaryChannel?.snippet?.thumbnails?.medium?.url ||
      "",
    handle: customUrl ? `@${customUrl.replace(/^@/, "")}` : "",
  };
}

function getEndpointLabel(requestUrl) {
  try {
    const url = new URL(requestUrl);
    return `${url.pathname}${url.search}`;
  } catch {
    return String(requestUrl || "");
  }
}

async function fetchYouTubeJson(requestUrl, accessToken, options = {}) {
  const {
    caller = "unknown",
    contextLabel = "YouTube request",
    reason = "account-bundle",
  } = options;
  const endpoint = getEndpointLabel(requestUrl);

  logYoutubeApiCall({
    phase: "request",
    endpoint,
    reason,
    caller,
    transport: "server",
  });

  const response = await fetch(requestUrl, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    cache: "no-store",
  });

  if (!response.ok) {
    const errorInfo = await readYouTubeErrorResponse(response, contextLabel);
    logYoutubeApiCall({
      phase: "fail",
      endpoint,
      reason,
      caller,
      transport: "server",
      status: errorInfo.status,
      details: {
        domain: errorInfo.domain,
        errorReason: errorInfo.reason,
      },
    });
    console.error(`[YouTube] ${contextLabel} failed`, {
      requestUrl,
      status: errorInfo.status,
      body: errorInfo.parsedBody || errorInfo.bodyText || null,
    });

    throw createRequestError(
      `${contextLabel} failed: ${errorInfo.status}`,
      errorInfo.status,
      { errorInfo },
    );
  }

  logYoutubeApiCall({
    phase: "success",
    endpoint,
    reason,
    caller,
    transport: "server",
    status: response.status,
  });

  return response.json();
}

async function verifyYoutubeAccountAccess(accessToken, reason = "account-bundle") {
  console.info("[YouTube OAuth] Channel verification start", {
    reason,
  });
  const requestUrl =
    "https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails&mine=true";
  const data = await fetchYouTubeJson(requestUrl, accessToken, {
    contextLabel: "YouTube account verification",
    caller: "verifyYoutubeAccountAccess",
    reason,
  });

  const accountProfile = extractAccountProfile(data);
  console.info("[YouTube OAuth] Channel verification success", {
    reason,
    hasAccountProfile: Boolean(accountProfile),
    channelId: accountProfile?.channelId || "",
  });

  return {
    data,
    accountProfile,
  };
}

function normalizePersistedChannels(channels) {
  if (!Array.isArray(channels) || !channels.length) {
    return normalizeSeededChannels();
  }

  return channels
    .map((channel) => {
      const channelId = channel?.channelId || channel?.id;
      if (!channelId) {
        return null;
      }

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

function buildChannelPreferences(channels) {
  return normalizePersistedChannels(channels).reduce((preferences, channel) => {
    preferences[channel.channelId || channel.id] = channel.enabled !== false;
    return preferences;
  }, {});
}

function applyChannelPreferences(channels, preferences) {
  return channels.map((channel) => {
    const channelId = channel.channelId || channel.id;

    return {
      ...channel,
      enabled: preferences[channelId] ?? channel.enabled ?? true,
    };
  });
}

async function fetchSubscribedChannels(accessToken, currentChannels = [], reason = "account-bundle") {
  const verificationResult = await verifyYoutubeAccountAccess(accessToken, reason);
  const currentChannelPreferences = buildChannelPreferences(currentChannels);
  const allSubscriptions = [];
  let nextPageToken = "";

  do {
    const params = new URLSearchParams({
      part: "snippet",
      mine: "true",
      maxResults: "50",
    });

    if (nextPageToken) {
      params.set("pageToken", nextPageToken);
    }

    const requestUrl = `https://www.googleapis.com/youtube/v3/subscriptions?${params.toString()}`;
    const endpoint = getEndpointLabel(requestUrl);

    logYoutubeApiCall({
      phase: "request",
      endpoint,
      reason,
      caller: "fetchSubscribedChannels",
      transport: "server",
    });

    const subscriptionsResponse = await fetch(requestUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      cache: "no-store",
    });

    if (!subscriptionsResponse.ok) {
      const errorInfo = await readYouTubeErrorResponse(
        subscriptionsResponse,
        "Subscriptions fetch",
      );

      logYoutubeApiCall({
        phase: "fail",
        endpoint,
        reason,
        caller: "fetchSubscribedChannels",
        transport: "server",
        status: errorInfo.status,
        details: {
          domain: errorInfo.domain,
          errorReason: errorInfo.reason,
        },
      });

      if (isQuotaExceededError(errorInfo)) {
        return {
          ok: false,
          reason: "quotaExceeded",
          errorInfo,
          accountProfile: verificationResult.accountProfile,
          fetchedChannels: [],
          channelDetailsMap: new Map(),
        };
      }

      throw createRequestError(`Subscriptions fetch failed: ${errorInfo.status}`, errorInfo.status, {
        errorInfo,
      });
    }

    const subscriptionsData = await subscriptionsResponse.json();
    logYoutubeApiCall({
      phase: "success",
      endpoint,
      reason,
      caller: "fetchSubscribedChannels",
      transport: "server",
      status: subscriptionsResponse.status,
      details: {
        pageToken: nextPageToken || "",
        itemCount: Array.isArray(subscriptionsData.items) ? subscriptionsData.items.length : 0,
      },
    });
    allSubscriptions.push(...(subscriptionsData.items || []));
    nextPageToken = subscriptionsData.nextPageToken || "";
  } while (nextPageToken);

  const channelIdsForDetails = [
    ...new Set(
      allSubscriptions.map((item) => item?.snippet?.resourceId?.channelId).filter(Boolean),
    ),
  ];

  const channelDetailsMap = new Map();

  for (const channelIdChunk of chunkItems(channelIdsForDetails, 50)) {
    const channelsData = await fetchYouTubeJson(
      `https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails&id=${channelIdChunk.join(",")}`,
      accessToken,
      {
        contextLabel: "Channel details fetch",
        caller: "fetchSubscribedChannels",
        reason,
      },
    );

    for (const channel of channelsData.items || []) {
      const channelId = channel?.id;
      const customUrl = channel?.snippet?.customUrl || "";
      const handle = customUrl ? `@${customUrl.replace(/^@/, "")}` : "";
      const subscriberCount = Number(channel?.statistics?.subscriberCount || 0);

      channelDetailsMap.set(channelId, {
        thumbnail:
          channel?.snippet?.thumbnails?.default?.url ||
          channel?.snippet?.thumbnails?.medium?.url ||
          "",
        handle,
        subscriberCount,
        uploadsPlaylistId: channel?.contentDetails?.relatedPlaylists?.uploads || "",
      });
    }
  }

  const fetchedChannels = applyChannelPreferences(
    Array.from(
      new Map(
        allSubscriptions
          .map((item) => {
            const channelId = item?.snippet?.resourceId?.channelId;
            if (!channelId) {
              return null;
            }

            const details = channelDetailsMap.get(channelId);

            return [
              channelId,
              {
                id: channelId,
                channelId,
                name: item?.snippet?.title || "Unnamed channel",
                category: "Subscribed",
                thumbnail: details?.thumbnail || item?.snippet?.thumbnails?.default?.url || "",
                handle: details?.handle || "",
                subscriberCount: details?.subscriberCount || 0,
                enabled: true,
              },
            ];
          })
          .filter(Boolean),
      ).values(),
    ),
    currentChannelPreferences,
  );

  return {
    ok: true,
    accountProfile: verificationResult.accountProfile,
    fetchedChannels,
    channelDetailsMap,
  };
}

async function fetchVideoDetailsMap(videoIds, accessToken, reason = "account-bundle") {
  const detailsMap = new Map();

  for (const videoIdChunk of chunkItems(videoIds, 50)) {
    const detailsData = await fetchYouTubeJson(
      `https://www.googleapis.com/youtube/v3/videos?part=contentDetails,snippet,status&id=${videoIdChunk.join(",")}&maxResults=${videoIdChunk.length}`,
      accessToken,
      {
        contextLabel: "Video details fetch",
        caller: "fetchVideoDetailsMap",
        reason,
      },
    );

    for (const item of detailsData.items || []) {
      const durationSeconds = parseDurationToSeconds(item?.contentDetails?.duration);

      detailsMap.set(item.id, {
        durationSeconds,
        durationLabel: formatDurationLabel(durationSeconds),
        snippet: item?.snippet || null,
        status: item?.status || null,
      });
    }
  }

  return detailsMap;
}

async function fetchChannelEraCandidates({
  channelId,
  channelDetails,
  accessToken,
  reason,
  avoidVideoIdSet,
  targetPageIndex,
}) {
  const overridePlaylists = CHANNEL_PLAYLIST_OVERRIDES.get(channelId);
  const sourcePlaylistId = overridePlaylists?.length
    ? overridePlaylists[Math.floor(Math.random() * overridePlaylists.length)]
    : channelDetails?.uploadsPlaylistId || "";
  if (!sourcePlaylistId) return [];

  let catalog = readChannelCatalogCache(sourcePlaylistId) || {
    pages: [],
    nextPageToken: "",
    exhausted: false,
    fetchedAt: Date.now(),
  };

  // Walk playlistItems (50 videos per 1 quota unit) up to the chosen random era page
  let newPagesFetched = 0;
  while (
    catalog.pages.length <= targetPageIndex &&
    !catalog.exhausted &&
    newPagesFetched < MAX_NEW_PAGES_PER_CHANNEL_PER_FETCH
  ) {
    const params = new URLSearchParams({
      part: "snippet,contentDetails",
      playlistId: sourcePlaylistId,
      maxResults: String(ACCOUNT_QUEUE_PAGE_SIZE),
    });
    if (catalog.pages.length > 0 && catalog.nextPageToken) {
      params.set("pageToken", catalog.nextPageToken);
    }

    const requestUrl = `https://www.googleapis.com/youtube/v3/playlistItems?${params.toString()}`;
    const videosData = await fetchYouTubeJson(requestUrl, accessToken, {
      contextLabel: "Channel uploads catalog fetch",
      caller: "fetchChannelEraCandidates",
      reason,
    });

    const parsedItems =
      videosData.items
        ?.filter((item) => item?.contentDetails?.videoId && item?.snippet)
        .map((item) => ({
          id: item.contentDetails.videoId,
          channelId,
          channelThumbnail: channelDetails?.thumbnail || "",
          title: item.snippet.title || "Untitled video",
          channel: item.snippet.videoOwnerChannelTitle || item.snippet.channelTitle || "YouTube",
          published: item.contentDetails.videoPublishedAt || item.snippet.publishedAt || "",
        })) || [];

    catalog = {
      pages: [...catalog.pages, parsedItems],
      nextPageToken: videosData.nextPageToken || "",
      exhausted: !videosData.nextPageToken || parsedItems.length === 0,
      fetchedAt: Date.now(),
    };
    newPagesFetched += 1;
  }

  writeChannelCatalogCache(sourcePlaylistId, catalog);
  if (!catalog.pages.length) return [];

  // Choose the target era page (or the deepest page available if the channel has fewer videos)
  const chosenPageIdx = Math.min(targetPageIndex, catalog.pages.length - 1);
  const primaryPool = shuffleVideos(catalog.pages[chosenPageIdx] || []);

  // Also grab a shuffled backup pool from other cached pages across different eras (and sibling override playlists)
  const otherPages = catalog.pages
    .map((page, idx) => (idx === chosenPageIdx ? [] : page))
    .flat();
  if (overridePlaylists?.length > 1) {
    for (const siblingId of overridePlaylists) {
      if (siblingId === sourcePlaylistId) continue;
      const siblingCatalog = readChannelCatalogCache(siblingId);
      if (siblingCatalog?.pages?.length) {
        otherPages.push(...siblingCatalog.pages.flat());
      }
    }
  }
  const backupPool = shuffleVideos(otherPages);

  // Prefer strictly unseen videos from the chosen era first so details fetch doesn't waste slots on already-watched videos
  const unseenPrimary = primaryPool.filter((v) => !avoidVideoIdSet.has(v.id));
  const unseenBackup = backupPool.filter((v) => !avoidVideoIdSet.has(v.id));

  const picked = [];
  const pickedIds = new Set();
  const addFrom = (list, cap) => {
    for (const v of list) {
      if (picked.length >= cap) break;
      if (!v?.id || pickedIds.has(v.id)) continue;
      pickedIds.add(v.id);
      picked.push(v);
    }
  };

  // Pick majority from the chosen random era, plus a couple from other eras of the channel for extra spread
  addFrom(unseenPrimary, Math.max(6, CANDIDATES_PER_CHANNEL_FOR_DETAILS - 2));
  addFrom(unseenBackup, CANDIDATES_PER_CHANNEL_FOR_DETAILS);

  // If every video across cached pages was already watched, still return a shuffled subset so queue never empties
  if (picked.length < 3) {
    addFrom(primaryPool, CANDIDATES_PER_CHANNEL_FOR_DETAILS);
    addFrom(backupPool, CANDIDATES_PER_CHANNEL_FOR_DETAILS);
  }

  return picked;
}

async function fetchAccountQueueVideos(
  accessToken,
  fetchedChannels,
  channelDetailsMap,
  options = {},
) {
  const {
    reason = "account-bundle",
    selectedChannelIds = [],
    excludedChannelIds = [],
    excludeVideoIds = [],
    recentVideoIds = [],
    preferredChannelIds = [],
    preferredVideoIds = [],
  } = options;
  const selectedChannelIdSet = normalizeIdSet(selectedChannelIds);
  const excludedChannelIdSet = normalizeIdSet(excludedChannelIds);
  const enabledFetchedChannels = fetchedChannels.filter((channel) => {
    const channelId = channel.channelId || channel.id;
    return Boolean(channelId) && channel.enabled !== false && !excludedChannelIdSet.has(channelId);
  });
  const selectedMatches = selectedChannelIdSet.size
    ? enabledFetchedChannels.filter((channel) =>
        selectedChannelIdSet.has(channel.channelId || channel.id),
      )
    : enabledFetchedChannels;
  const eligibleChannels = selectedMatches.length ? selectedMatches : enabledFetchedChannels;
  const preferredChannelCounts = normalizeIdCounts(preferredChannelIds);
  const channelIds = weightedShuffleItems(
    eligibleChannels.map((channel) => channel.channelId || channel.id).filter(Boolean),
    (channelId) => 1 + Math.min(preferredChannelCounts.get(channelId) || 0, 5) * 0.18,
  ).slice(0, ACCOUNT_QUEUE_MAX_CHANNELS);

  const avoidVideoIdSet = new Set([
    ...normalizeIdSet(excludeVideoIds),
    ...normalizeIdSet(recentVideoIds),
  ]);

  console.info("[YouTube Queue] Preparing multi-era account queue candidates", {
    reason,
    selectedChannelCount: selectedChannelIdSet.size || eligibleChannels.length,
    eligibleChannelCount: eligibleChannels.length,
    fetchedUploadChannelCount: channelIds.length,
    excludeVideoCount: normalizeIdSet(excludeVideoIds).size,
    recentVideoCount: normalizeIdSet(recentVideoIds).size,
    preferredChannelCount: preferredChannelCounts.size,
    preferredChannelVoteCount: preferredChannelIds.length,
    preferredVideoCount: normalizeIdSet(preferredVideoIds).size,
  });

  if (!channelIds.length) {
    return [];
  }

  // Assign each channel a diverse random era depth (recent / months ago / 1-3y ago / 3-5y+ ago)
  const channelVideoGroups = await Promise.all(
    channelIds.map(async (channelId, idx) => {
      try {
        const channelDetails = channelDetailsMap.get(channelId);
        // Ensure at least a couple channels hit recent and most spread across deep eras
        const targetPageIndex = idx === 0 ? 0 : pickRandomEraPageIndex();
        return await fetchChannelEraCandidates({
          channelId,
          channelDetails,
          accessToken,
          reason,
          avoidVideoIdSet,
          targetPageIndex,
        });
      } catch (error) {
        console.error("[YouTube] Unable to fetch multi-era channel uploads", {
          channelId,
          errorMessage: error?.message || String(error || ""),
          status: error?.status || 0,
        });
        return [];
      }
    }),
  );

  const queueCandidates = channelVideoGroups.flat().filter((video) => video?.id);

  const queueVideoDetails = await fetchVideoDetailsMap(
    queueCandidates.map((video) => video.id),
    accessToken,
    reason,
  );

  const playableCandidates = queueCandidates
    .map((video) => {
      const videoDetails = queueVideoDetails.get(video.id);
      if (isUnavailableVideo(video, videoDetails)) {
        return null;
      }

      return {
        ...video,
        published: video.published || videoDetails?.snippet?.publishedAt || "",
        duration: videoDetails?.durationLabel || "Upload",
        durationSeconds: videoDetails?.durationSeconds || 0,
        privacyStatus: videoDetails?.status?.privacyStatus || "",
        embeddable: videoDetails?.status?.embeddable !== false,
      };
    })
    .filter((video) => video?.durationSeconds >= MINIMUM_VIDEO_LENGTH_SECONDS);

  return buildBalancedQueue({
    candidates: playableCandidates,
    selectedChannelIds: channelIds,
    excludeVideoIds,
    recentVideoIds,
    preferredChannelIds,
    preferredVideoIds,
    reason,
  });
}

export async function fetchYouTubeAccountBundle(
  accessToken,
  currentChannels = [],
  options = {},
) {
  const reason = options.reason || "account-bundle";
  const subscriptionResult = await fetchSubscribedChannels(accessToken, currentChannels, reason);

  if (!subscriptionResult?.ok && subscriptionResult?.reason === "quotaExceeded") {
    return {
      quotaExceeded: true,
      accountProfile: subscriptionResult.accountProfile || null,
      subscribedChannels: currentChannels,
      accountVideos: [],
    };
  }

  const fetchedChannels = subscriptionResult?.fetchedChannels || [];
  const accountVideos = await fetchAccountQueueVideos(
    accessToken,
    fetchedChannels,
    subscriptionResult?.channelDetailsMap || new Map(),
    {
      reason,
      selectedChannelIds: options.selectedChannelIds || [],
      excludedChannelIds: options.excludedChannelIds || [],
      excludeVideoIds: options.excludeVideoIds || [],
      recentVideoIds: options.recentVideoIds || [],
      preferredChannelIds: options.preferredChannelIds || [],
      preferredVideoIds: options.preferredVideoIds || [],
    },
  );

  return {
    quotaExceeded: false,
    accountProfile: subscriptionResult.accountProfile || null,
    subscribedChannels: fetchedChannels,
    accountVideos,
  };
}
