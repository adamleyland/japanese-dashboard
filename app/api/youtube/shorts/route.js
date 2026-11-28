import { NextResponse } from "next/server";
import { getRequestUser } from "@/lib/requestAuth";
import { getOptionalServerEnv } from "@/lib/serverEnv";
import { getValidGoogleAccessToken } from "@/lib/googleOAuthTokens";
import { japaneseShorts } from "@/data/japaneseShorts";

const BATCH_SIZE = 6;
const MAX_USER_CHANNELS = 120;
const AVATAR_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const channelAvatarCache = new Map();

// Native Japanese creators posting regular spoken Japanese Shorts across comedy, food, variety, gaming, and culture.
const nativeJapaneseChannels = [
  ["UCQ_MqAw18jFTlBB-f8BP7dw", "Variety"],     // QuizKnock
  ["UChwgNUWPM-ksOP3BbfQHS5Q", "Comedy"],      // ジャルジャルタワー
  ["UCIR2mQ77wHrLMreV45nYhgw", "Comedy"],      // かまいたちチャンネル
  ["UCaPJaMy0_OZlNjq7BVyTnkA", "Variety"],     // 佐久間宣行のNOBROCK TV
  ["UCW01sMEVYQdhcvkrhbxdBpw", "Food"],        // 料理研究家リュウジのバズレシピ
  ["UCutJqz56653xV2wwSvut_hQ", "Entertainment"], // 東海オンエア
  ["UCaak9sggUeIBPOd8iK_BXcQ", "Food"],        // きまぐれクック
  ["UCZf__ehlCEBPop-_sldpBUQ", "Vlog"],        // HikakinTV
  ["UCgMPP6RRjktV7krOfyUewqw", "Entertainment"], // はじめしゃちょー
  ["UCPSx50w7WavmAXmYowlhNWQ", "Culture"],     // TAKASHii
  ["UCMJiPpN_09F0aWpQrgbc_qg", "Gaming"],      // キヨ。
  ["UCzXjPL7zo0bxhOYDxLJ9YEg", "Gaming"],      // ポッキー
  ["UCFo4kqllbcQ4nV83WCyraiw", "Culture"],     // 中田敦彦のYouTube大学
  ["UCf-wG6PlxW7rpixx1tmODJw", "Comedy"],      // ジャルジャルアイランド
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

function buildSources(userChannelIds) {
  const seen = new Set();
  const userSources = [];
  for (const id of userChannelIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    userSources.push({ id, topic: "Subscribed", channel: true, fromSubscribed: true });
  }

  const discoverSources = [];
  for (const [id, topic] of nativeJapaneseChannels) {
    if (seen.has(id)) continue;
    seen.add(id);
    discoverSources.push({ id, topic, channel: true, fromSubscribed: false });
  }
  for (const [id, topic] of starterChannelTopics) {
    if (seen.has(id)) continue;
    seen.add(id);
    discoverSources.push({ id, topic, channel: true, fromSubscribed: false });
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
    discoverSources.push({ id, topic, channel: false, fromSubscribed: false });
  }

  // Interleave user-selected channels (2:1) with native Japanese channels so the feed mixes both immediately.
  const combined = [];
  let userIndex = 0;
  let discoverIndex = 0;
  while (userIndex < userSources.length || discoverIndex < discoverSources.length) {
    for (let count = 0; count < 2 && userIndex < userSources.length; count += 1) {
      combined.push(userSources[userIndex++]);
    }
    if (discoverIndex < discoverSources.length) {
      combined.push(discoverSources[discoverIndex++]);
    }
  }
  return combined;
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

  const userChannelIds = normalizeChannelIds(payload.channels);
  const batchIndex = Number(payload.batch ?? payload.source ?? 0);
  const round = Number(payload.round ?? 0);
  const incomingPageTokens = payload.pageTokens && typeof payload.pageTokens === "object"
    ? payload.pageTokens
    : {};

  const sources = buildSources(userChannelIds);
  const totalBatches = Math.ceil(sources.length / BATCH_SIZE);
  if (
    !Number.isInteger(batchIndex) || batchIndex < 0 || batchIndex >= totalBatches ||
    !Number.isInteger(round) || round < 0 || round > 3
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
  } else if (round < 3 && Object.keys(nextPageTokens).length > 0) {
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
