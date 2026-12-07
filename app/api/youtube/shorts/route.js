import { NextResponse } from "next/server";
import { getRequestUser } from "@/lib/requestAuth";
import { getOptionalServerEnv } from "@/lib/serverEnv";
import { getValidGoogleAccessToken } from "@/lib/googleOAuthTokens";
import { japaneseShorts } from "@/data/japaneseShorts";

const BATCH_SIZE = 6;
const MAX_USER_CHANNELS = 120;
const MAX_ROUNDS = 6;
const AVATAR_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const channelAvatarCache = new Map();

// Verified native Japanese creators posting regular spoken Japanese Shorts across comedy, food,
// variety, gaming, travel, culture, music, vlog, lifestyle, animals, and Japanese learning.
const nativeJapaneseChannels = [
  // Variety & Entertainment
  ["UCQ_MqAw18jFTlBB-f8BP7dw", "Variety"],       // QuizKnock
  ["UCaPJaMy0_OZlNjq7BVyTnkA", "Variety"],       // 佐久間宣行のNOBROCK TV
  ["UCpOjLndjOqMoffA-fr8cbKA", "Variety"],       // 水溜りボンド
  ["UCibEhpu5HP45-w7Bq1ZIulw", "Variety"],       // Fischer's-フィッシャーズ-
  ["UCRxPrFmRHsXGWfAyE6oqrPQ", "Variety"],       // コムドット
  ["UCutJqz56653xV2wwSvut_hQ", "Entertainment"], // 東海オンエア
  ["UCgMPP6RRjktV7krOfyUewqw", "Entertainment"], // はじめしゃちょー
  // Comedy
  ["UChwgNUWPM-ksOP3BbfQHS5Q", "Comedy"],        // ジャルジャルタワー
  ["UCIR2mQ77wHrLMreV45nYhgw", "Comedy"],        // かまいたちチャンネル
  ["UCpGpA7mSYmNJjLiJxKso5QA", "Comedy"],        // しもふりチューブ
  ["UC642pLj4GXSj-0Ybdx3ytmA", "Comedy"],        // カジサック KAJISAC
  ["UCf-wG6PlxW7rpixx1tmODJw", "Comedy"],        // ジャルジャルアイランド
  // Food & Cooking
  ["UCW01sMEVYQdhcvkrhbxdBpw", "Food"],          // 料理研究家リュウジのバズレシピ
  ["UCaak9sggUeIBPOd8iK_BXcQ", "Food"],          // きまぐれクック
  ["UC3p5OTQsMEnmZktWUkw_Y0A", "Food"],          // Koh Kentetsu Kitchen
  ["UCXcjvt8cOfwtcqaMeE7-hqA", "Food"],          // SUSURU TV.
  ["UCbCJmNKAL85O1VFeD6Wj60g", "Food"],          // Bayashi TV
  ["UC1JMhM9TJT7yMLx8ZtbDO8g", "Food"],          // 大石結花
  // Gaming & VTubers
  ["UCzXjPL7zo0bxhOYDxLJ9YEg", "Gaming"],        // ポッキー
  ["UCX1xppLvuj03ubLio8jslyA", "Gaming"],        // HikakinGames
  ["UCSFCh5NL4qXrAy9u-u2lX3g", "Gaming"],        // Kuzuha Channel
  ["UC1DCedRgGHBdm81E1llLhOQ", "Gaming"],        // 兎田ぺこら
  ["UCkIimWZ9gBJRamKF0rmPU8w", "Gaming"],        // 天宮 こころ
  ["UCD-miitqNY3nyukJ4Fnf4_A", "Gaming"],        // 月ノ美兎
  // Travel & Vlog
  ["UCZf__ehlCEBPop-_sldpBUQ", "Vlog"],          // HikakinTV
  ["UCIOk-Q5kyDtSRaTIW7hIsng", "Vlog"],          // 平成フラミンゴ
  ["UCixD9UbKvDxzGNiPC_fgHyA", "Travel"],        // Paolo fromTOKYO
  ["UCNIXUCzBMXoWu69iDOtbx5A", "Travel"],        // Nomad Push
  // Culture & Learning
  ["UCPSx50w7WavmAXmYowlhNWQ", "Culture"],       // TAKASHii
  ["UCFo4kqllbcQ4nV83WCyraiw", "Culture"],       // 中田敦彦のYouTube大学
  ["UCSX0NhNdBA-ZnEFkYFzdw4A", "Culture"],       // Dogen
  ["UCSbH_BPR_AoARW6RDYLlLog", "Daily life"],    // Speak Japanese Naturally
  ["UCBSyd8tXJoEJKIXfrwkPdbA", "Expressions"],   // Japanese Ammo with Misa
  ["UCrOSvD4kmjTXzR7ov5zwT-A", "Conversation"],  // Meshclass 日本語
  // Music
  ["UC9zY_E8mcAo_Oq772LEZq8Q", "Music"],         // THE FIRST TAKE
  ["UCvpredjG93ifbCP1Y77JyFA", "Music"],         // YOASOBI
  ["UCUCeZaZeJbEYAAzvMgrKOPQ", "Music"],         // 米津玄師
  ["UCln9P4Qm3-EAY4aiEPmRwEA", "Music"],         // Ado
  // Lifestyle & Animals
  ["UCw7HTQv0F4CB9zGRhqosYsg", "Lifestyle"],     // Marina Takewaki
  ["UCQwug8A0MnUy5sILT1KMEIg", "Animals"],       // 柴犬りんご郎
];

const defaultPlaylists = [
  ["PLUqu4MKiV5q94KOPckGMqjiG-CSDYF96w", "Daily life"],
  ["PLw0vy_XSt5QrTjR6885FWiEbIFFnh_DdL", "Expressions"],
  ["PLw0vy_XSt5QqkoISE87Xfg56Vx_XzuW8Z", "Vocabulary"],
  ["PLyltWdQE5YJRXNBGNi5Qreuf88Fa3t0Vj", "Food"],
];

const starterChannelTopics = new Map();
for (const { channelId, topic } of japaneseShorts) {
  if (!starterChannelTopics.has(channelId)) starterChannelTopics.set(channelId, topic);
}

const xmlEntities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeXml(value) {
  return value
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, entity) => xmlEntities[entity])
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function readYouTubeFeed(xml, topic, { requireShortsLink = true, fromSubscribed = false } = {}) {
  const videos = [];
  for (const [, entry] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const id = entry.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1];
    const channelId = entry.match(/<yt:channelId>(UC[\w-]{22})<\/yt:channelId>/)?.[1];
    if (!id || !channelId) continue;
    if (requireShortsLink && !entry.includes(`href="https://www.youtube.com/shorts/${id}"`)) continue;
    const title = entry.match(/<title>([^<]+)<\/title>/)?.[1];
    const name = entry.match(/<author>\s*<name>([^<]+)<\/name>/)?.[1];
    if (!title || !name) continue;
    videos.push({
      id,
      channelId,
      title: decodeXml(title),
      creator: decodeXml(name),
      topic,
      ...(fromSubscribed ? { subscribed: true } : {}),
    });
  }
  return videos;
}

async function fetchAtomFeed(params, topic, options) {
  const response = await fetch(`https://www.youtube.com/feeds/videos.xml?${new URLSearchParams(params)}`, {
    next: { revalidate: 3600 },
    signal: AbortSignal.timeout(7000),
  });
  if (response.status === 404 || response.status === 400) return [];
  if (!response.ok) throw new Error("YouTube's public feed is unavailable.");
  return readYouTubeFeed(await response.text(), topic, options);
}

async function fetchChannelShortsFromFeed(source) {
  // YouTube exposes a Shorts-only playlist for channels by replacing the leading "UC" with "UUSH".
  const shortsPlaylistId = `UUSH${source.id.slice(2)}`;
  const shortsFeed = await fetchAtomFeed(
    { playlist_id: shortsPlaylistId },
    source.topic,
    { requireShortsLink: false, fromSubscribed: source.fromSubscribed },
  ).catch(() => []);

  if (shortsFeed.length) return shortsFeed;

  // Fallback to the channel's recent uploads feed filtered strictly to /shorts/ links.
  return fetchAtomFeed(
    { channel_id: source.id },
    source.topic,
    { requireShortsLink: true, fromSubscribed: source.fromSubscribed },
  );
}

async function youtubeApi(resource, params, auth) {
  const headers = {};
  if (auth.accessToken) headers.Authorization = `Bearer ${auth.accessToken}`;
  else if (auth.apiKey) headers["X-Goog-Api-Key"] = auth.apiKey;
  else throw new Error("No YouTube API credentials configured.");

  const response = await fetch(`https://www.googleapis.com/youtube/v3/${resource}?${new URLSearchParams(params)}`, {
    headers,
    next: { revalidate: 3600 },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    const error = new Error("Could not load YouTube Shorts metadata.");
    error.status = response.status;
    throw error;
  }
  return response.json();
}

async function fetchPlaylistViaApi(playlistId, topic, auth, { pageToken = "", fromSubscribed = false, requireJapanese = false } = {}) {
  const playlist = await youtubeApi("playlistItems", {
    part: "contentDetails",
    playlistId,
    maxResults: "35",
    ...(pageToken ? { pageToken } : {}),
  }, auth);
  const ids = (playlist.items || []).map((item) => item.contentDetails?.videoId).filter(Boolean);
  if (!ids.length) return { videos: [], nextPageToken: playlist.nextPageToken || "" };

  const data = await youtubeApi("videos", {
    part: "snippet,status,contentDetails",
    id: ids.join(","),
  }, auth);

  const videos = [];
  for (const item of data.items || []) {
    const { snippet, status, contentDetails } = item;
    const duration = /^PT(?:(\d+)M)?(?:(\d+)S)?$/.exec(contentDetails?.duration || "");
    const seconds = duration ? Number(duration[1] || 0) * 60 + Number(duration[2] || 0) : 0;
    const language = snippet?.defaultAudioLanguage;
    if (
      !snippet?.channelId || !seconds || seconds > 180 || !status?.embeddable ||
      status.madeForKids === true || status.privacyStatus !== "public" ||
      (requireJapanese && language && language.split("-")[0] !== "ja")
    ) continue;
    videos.push({
      id: item.id,
      title: snippet.title,
      creator: snippet.channelTitle,
      channelId: snippet.channelId,
      topic,
      ...(fromSubscribed ? { subscribed: true } : {}),
    });
  }
  return { videos, nextPageToken: playlist.nextPageToken || "" };
}

function normalizeChannelIds(rawChannels) {
  const list = Array.isArray(rawChannels)
    ? rawChannels
    : String(rawChannels || "").split(",");
  const unique = [];
  const seen = new Set();
  for (const entry of list) {
    const id = String(entry || "").trim();
    if (!/^UC[\w-]{22}$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    unique.push(id);
    if (unique.length >= MAX_USER_CHANNELS) break;
  }
  return unique;
}

function normalizeTopics(rawTopics) {
  const list = Array.isArray(rawTopics)
    ? rawTopics
    : String(rawTopics || "").split(",");
  const unique = [];
  const seen = new Set();
  for (const entry of list) {
    const topic = String(entry || "").trim();
    if (!topic || seen.has(topic)) continue;
    seen.add(topic);
    unique.push(topic);
    if (unique.length >= 20) break;
  }
  return unique;
}

function spreadByTopic(sources) {
  const byTopic = new Map();
  for (const source of sources) {
    const key = source.topic || "Japanese";
    if (!byTopic.has(key)) byTopic.set(key, []);
    byTopic.get(key).push(source);
  }
  const groups = [...byTopic.values()];
  const ordered = [];
  let maxLen = groups.reduce((max, group) => Math.max(max, group.length), 0);
  for (let offset = 0; offset < maxLen; offset += 1) {
    for (const group of groups) {
      if (group[offset]) ordered.push(group[offset]);
    }
  }
  return ordered;
}

function buildSources(userChannelIds, { likedChannels = [], likedTopics = [] } = {}) {
  const seen = new Set();
  const likedTopicRank = new Map(likedTopics.map((topic, index) => [topic, index]));

  const likedChannelSources = [];
  for (const id of likedChannels) {
    if (seen.has(id)) continue;
    seen.add(id);
    const nativeMatch = nativeJapaneseChannels.find(([nativeId]) => nativeId === id);
    const topic = nativeMatch?.[1] || starterChannelTopics.get(id) || "Liked";
    likedChannelSources.push({
      id,
      topic,
      channel: true,
      fromSubscribed: userChannelIds.includes(id),
    });
  }

  const userSources = [];
  for (const id of userChannelIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    userSources.push({ id, topic: "Subscribed", channel: true, fromSubscribed: true });
  }

  const preferredDiscover = [];
  const exploreDiscover = [];
  const pushDiscover = (source) => {
    if (likedTopicRank.has(source.topic)) preferredDiscover.push(source);
    else exploreDiscover.push(source);
  };

  for (const [id, topic] of nativeJapaneseChannels) {
    if (seen.has(id)) continue;
    seen.add(id);
    pushDiscover({ id, topic, channel: true, fromSubscribed: false });
  }
  for (const [id, topic] of starterChannelTopics) {
    if (seen.has(id)) continue;
    seen.add(id);
    pushDiscover({ id, topic, channel: true, fromSubscribed: false });
  }

  const envPlaylistIds = getOptionalServerEnv("YOUTUBE_SHORTS_PLAYLIST_IDS")
    .split(",").map((id) => id.trim()).filter((id) => /^PL[\w-]{12,80}$/.test(id));
  const playlistSources = [
    ...envPlaylistIds.map((id) => [id, "Japanese"]),
    ...defaultPlaylists,
  ];
  for (const [id, topic] of playlistSources) {
    if (seen.has(id)) continue;
    seen.add(id);
    pushDiscover({ id, topic, channel: false, fromSubscribed: false });
  }

  // Sort preferred topics by how strongly/recently the user liked them, then spread across topics.
  preferredDiscover.sort(
    (a, b) => (likedTopicRank.get(a.topic) ?? 99) - (likedTopicRank.get(b.topic) ?? 99),
  );
  const spacedPreferred = spreadByTopic(preferredDiscover);
  const spacedExplore = spreadByTopic(exploreDiscover);

  // Mix preferred-topic channels (2:1) with unexplored topics so variety stays high.
  const discoverSources = [];
  let prefIdx = 0;
  let expIdx = 0;
  while (prefIdx < spacedPreferred.length || expIdx < spacedExplore.length) {
    for (let c = 0; c < 2 && prefIdx < spacedPreferred.length; c += 1) {
      discoverSources.push(spacedPreferred[prefIdx++]);
    }
    if (expIdx < spacedExplore.length) {
      discoverSources.push(spacedExplore[expIdx++]);
    }
  }

  // Interleave liked creators, user-selected channels, and diverse discover channels.
  const combined = [...likedChannelSources.slice(0, 4)];
  const remainingLiked = likedChannelSources.slice(4);
  const primaryPool = [...remainingLiked, ...userSources];
  let primaryIndex = 0;
  let discoverIndex = 0;
  while (primaryIndex < primaryPool.length || discoverIndex < discoverSources.length) {
    if (primaryIndex < primaryPool.length) {
      combined.push(primaryPool[primaryIndex++]);
    }
    for (let count = 0; count < 2 && discoverIndex < discoverSources.length; count += 1) {
      combined.push(discoverSources[discoverIndex++]);
    }
  }
  return combined;
}

async function handleSimilarShortsRequest(user, payload) {
  const seedChannelId = String(payload.seedChannelId || "").trim();
  const seedTopic = String(payload.seedTopic || "").trim();
  const userChannelSet = new Set(normalizeChannelIds(payload.channels));
  const targetSources = [];
  const seen = new Set();

  if (/^UC[\w-]{22}$/.test(seedChannelId)) {
    seen.add(seedChannelId);
    targetSources.push({
      id: seedChannelId,
      topic: seedTopic || starterChannelTopics.get(seedChannelId) || "Liked",
      channel: true,
      fromSubscribed: userChannelSet.has(seedChannelId),
    });
  }

  // Find other verified Japanese channels sharing the same topic (shuffled for discovery).
  if (seedTopic) {
    const topicMatches = [
      ...nativeJapaneseChannels,
      ...[...starterChannelTopics.entries()],
    ].filter(([id, topic]) => topic === seedTopic && !seen.has(id));

    for (let i = topicMatches.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [topicMatches[i], topicMatches[j]] = [topicMatches[j], topicMatches[i]];
    }

    for (const [id, topic] of topicMatches.slice(0, 4)) {
      seen.add(id);
      targetSources.push({
        id,
        topic,
        channel: true,
        fromSubscribed: userChannelSet.has(id),
      });
    }
  }

  if (!targetSources.length) {
    return NextResponse.json({ videos: [], avatars: {}, next: null });
  }

  const settled = await Promise.allSettled(
    targetSources.map((source) => fetchChannelShortsFromFeed(source)),
  );
  const groups = settled
    .filter((outcome) => outcome.status === "fulfilled" && outcome.value.length)
    .map((outcome) => outcome.value);

  const rawVideos = interleaveGroups(groups);
  const auth = await resolveApiAuth(user.id);
  const avatars = await fetchChannelAvatars(
    rawVideos.map((video) => video.channelId),
    auth,
  );
  const videos = rawVideos.map((video) => (
    avatars[video.channelId] ? { ...video, creatorAvatar: avatars[video.channelId] } : video
  ));

  return NextResponse.json({ videos, avatars, next: null });
}

function interleaveGroups(groups) {
  const result = [];
  const seenIds = new Set();
  const maxLength = groups.reduce((max, group) => Math.max(max, group.length), 0);
  for (let offset = 0; offset < maxLength; offset += 1) {
    for (const group of groups) {
      const video = group[offset];
      if (!video || seenIds.has(video.id)) continue;
      seenIds.add(video.id);
      result.push(video);
    }
  }
  return result;
}

async function resolveApiAuth(userId) {
  const apiKey = getOptionalServerEnv("YOUTUBE_API_KEY");
  if (apiKey) return { apiKey, accessToken: "" };
  try {
    const tokenResult = await getValidGoogleAccessToken(userId);
    if (tokenResult?.ok && tokenResult.accessToken) {
      return { apiKey: "", accessToken: tokenResult.accessToken };
    }
  } catch {
    // Fall back gracefully to free public Atom feeds.
  }
  return { apiKey: "", accessToken: "" };
}

async function fetchPublicChannelAvatar(channelId) {
  try {
    const response = await fetch(`https://www.youtube.com/channel/${channelId}`, {
      headers: { "Accept-Language": "ja,en;q=0.8" },
      next: { revalidate: 86400 },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return "";
    const html = await response.text();
    const match = html.match(/<meta\s+property="og:image"\s+content="(https:\/\/yt3\.[^"]+)"/i) ||
      html.match(/<link\s+rel="image_src"\s+href="(https:\/\/yt3\.[^"]+)"/i);
    return match?.[1] || "";
  } catch {
    return "";
  }
}

async function fetchChannelAvatars(channelIds, auth) {
  const now = Date.now();
  const resolved = {};
  const missing = [];
  const uniqueIds = [...new Set(channelIds.filter((id) => /^UC[\w-]{22}$/.test(id)))];

  for (const id of uniqueIds) {
    const cached = channelAvatarCache.get(id);
    if (cached && now - cached.at < AVATAR_CACHE_TTL_MS) {
      if (cached.url) resolved[id] = cached.url;
    } else {
      missing.push(id);
    }
  }

  if (missing.length && (auth.apiKey || auth.accessToken)) {
    try {
      const data = await youtubeApi("channels", {
        part: "snippet",
        id: missing.slice(0, 50).join(","),
      }, auth);
      for (const item of data.items || []) {
        const url = item.snippet?.thumbnails?.default?.url || item.snippet?.thumbnails?.medium?.url || "";
        channelAvatarCache.set(item.id, { url, at: now });
        if (url) resolved[item.id] = url;
      }
    } catch {
      // Fall back to public channel pages below.
    }
  }

  const stillMissing = missing.filter((id) => !channelAvatarCache.has(id) || now - channelAvatarCache.get(id).at >= AVATAR_CACHE_TTL_MS);
  if (stillMissing.length) {
    await Promise.allSettled(
      stillMissing.slice(0, 16).map(async (id) => {
        const url = await fetchPublicChannelAvatar(id);
        channelAvatarCache.set(id, { url, at: now });
        if (url) resolved[id] = url;
      }),
    );
  }

  return resolved;
}

async function handleShortsRequest(request, payload) {
  const { user, error } = await getRequestUser(request);
  if (error || !user) return NextResponse.json({ error: "Sign in to load Shorts." }, { status: 401 });

  if (payload.mode === "similar") {
    return handleSimilarShortsRequest(user, payload);
  }

  const userChannelIds = normalizeChannelIds(payload.channels);
  const likedChannels = normalizeChannelIds(payload.likedChannels);
  const likedTopics = normalizeTopics(payload.likedTopics);
  const batchIndex = Number(payload.batch ?? payload.source ?? 0);
  const round = Number(payload.round ?? 0);
  const incomingPageTokens = payload.pageTokens && typeof payload.pageTokens === "object"
    ? payload.pageTokens
    : {};

  const sources = buildSources(userChannelIds, { likedChannels, likedTopics });
  const totalBatches = Math.ceil(sources.length / BATCH_SIZE);
  if (
    !Number.isInteger(batchIndex) || batchIndex < 0 || batchIndex >= totalBatches ||
    !Number.isInteger(round) || round < 0 || round > MAX_ROUNDS
  ) {
    return NextResponse.json({ error: "Invalid Shorts page." }, { status: 400 });
  }

  const batchSources = sources.slice(batchIndex * BATCH_SIZE, (batchIndex + 1) * BATCH_SIZE);
  const needsApi = round >= 1 || batchSources.some((source) => !source.channel);
  const auth = needsApi ? await resolveApiAuth(user.id) : { apiKey: "", accessToken: "" };
  const hasApiAuth = Boolean(auth.apiKey || auth.accessToken);
  const nextPageTokens = { ...incomingPageTokens };

  const settled = await Promise.allSettled(
    batchSources.map(async (source) => {
      if (round === 0) {
        if (source.channel) {
          return fetchChannelShortsFromFeed(source);
        }
        if (hasApiAuth) {
          const result = await fetchPlaylistViaApi(source.id, source.topic, auth, {
            requireJapanese: true,
          });
          if (result.nextPageToken) nextPageTokens[source.id] = result.nextPageToken;
          return result.videos;
        }
        return fetchAtomFeed({ playlist_id: source.id }, source.topic, { requireShortsLink: true });
      }

      // Deeper rounds (round >= 1): paginate through channels' UUSH Shorts playlists via YouTube API.
      if (!hasApiAuth) return [];
      const playlistId = source.channel ? `UUSH${source.id.slice(2)}` : source.id;
      const existingToken = typeof incomingPageTokens[source.id] === "string"
        ? incomingPageTokens[source.id]
        : "";
      if (round >= 2 && !existingToken) return [];

      try {
        const result = await fetchPlaylistViaApi(playlistId, source.topic, auth, {
          pageToken: existingToken,
          fromSubscribed: source.fromSubscribed,
          requireJapanese: !source.fromSubscribed,
        });
        if (result.nextPageToken) nextPageTokens[source.id] = result.nextPageToken;
        else delete nextPageTokens[source.id];
        return result.videos;
      } catch (fetchError) {
        if (fetchError?.status === 404 || fetchError?.status === 403) {
          delete nextPageTokens[source.id];
          return [];
        }
        throw fetchError;
      }
    }),
  );

  const groups = [];
  let succeeded = 0;
  for (const outcome of settled) {
    if (outcome.status === "fulfilled") {
      succeeded += 1;
      if (outcome.value.length) groups.push(outcome.value);
    }
  }

  if (succeeded === 0 && batchSources.length > 0) {
    return NextResponse.json({ error: "YouTube could not load more Shorts. Try again shortly." }, { status: 503 });
  }

  const rawVideos = interleaveGroups(groups);
  const avatarChannelIds = [
    ...rawVideos.map((video) => video.channelId),
    ...(batchIndex === 0 && round === 0 ? [...starterChannelTopics.keys()] : []),
  ];
  const avatars = await fetchChannelAvatars(avatarChannelIds, auth);
  const videos = rawVideos.map((video) => (
    avatars[video.channelId] ? { ...video, creatorAvatar: avatars[video.channelId] } : video
  ));

  let next = null;
  if (batchIndex + 1 < totalBatches) {
    next = { batch: batchIndex + 1, round, pageTokens: nextPageTokens };
  } else if (round === 0) {
    // Check whether API auth is available for deeper UUSH pagination on round 1.
    const apiAuth = hasApiAuth ? auth : await resolveApiAuth(user.id);
    if (apiAuth.apiKey || apiAuth.accessToken) {
      next = { batch: 0, round: 1, pageTokens: nextPageTokens };
    }
  } else if (round < MAX_ROUNDS && Object.keys(nextPageTokens).length > 0) {
    next = { batch: 0, round: round + 1, pageTokens: nextPageTokens };
  }

  return NextResponse.json({ videos, avatars, next });
}

export async function GET(request) {
  const search = new URL(request.url).searchParams;
  return handleShortsRequest(request, {
    channels: search.get("channels") || "",
    batch: search.get("batch") ?? search.get("source") ?? 0,
    round: search.get("round") ?? 0,
  });
}

export async function POST(request) {
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  return handleShortsRequest(request, body);
}
