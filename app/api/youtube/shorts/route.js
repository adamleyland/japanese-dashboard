import { NextResponse } from "next/server";
import { getRequestUser } from "@/lib/requestAuth";
import { getOptionalServerEnv } from "@/lib/serverEnv";
import { japaneseShorts } from "@/data/japaneseShorts";

const defaultPlaylists = [
  ["PLUqu4MKiV5q94KOPckGMqjiG-CSDYF96w", "Daily life"],
  ["PLw0vy_XSt5QrTjR6885FWiEbIFFnh_DdL", "Expressions"],
  ["PLw0vy_XSt5QqkoISE87Xfg56Vx_XzuW8Z", "Vocabulary"],
  ["PLyltWdQE5YJRXNBGNi5Qreuf88Fa3t0Vj", "Food"],
];
const channelTopics = new Map();
for (const { channelId, topic } of japaneseShorts) {
  if (!channelTopics.has(channelId)) channelTopics.set(channelId, topic);
}

const xmlEntities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function readYouTubeFeed(xml, topic) {
  const videos = [];
  for (const [, entry] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const id = entry.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1];
    const channelId = entry.match(/<yt:channelId>(UC[\w-]{22})<\/yt:channelId>/)?.[1];
    // YouTube labels Shorts with a /shorts/ link in its public Atom feed.
    if (!id || !channelId || !entry.includes(`href="https://www.youtube.com/shorts/${id}"`)) continue;
    const title = entry.match(/<title>([^<]+)<\/title>/)?.[1];
    const name = entry.match(/<author>\s*<name>([^<]+)<\/name>/)?.[1];
    if (!title || !name) continue;
    const decode = (value) => value.replace(/&(amp|lt|gt|quot|apos);/g, (_, entity) => xmlEntities[entity]);
    videos.push({ id, channelId, title: decode(title), creator: decode(name), topic });
  }
  return videos;
}

async function fetchPublicFeed(source) {
  const params = new URLSearchParams(source.channel ? { channel_id: source.id } : { playlist_id: source.id });
  const response = await fetch(`https://www.youtube.com/feeds/videos.xml?${params}`, {
    next: { revalidate: 3600 },
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 404) return [];
  if (!response.ok) throw new Error("YouTube's public feed is unavailable.");
  return readYouTubeFeed(await response.text(), source.topic);
}

async function youtube(resource, params, apiKey) {
  const response = await fetch(`https://www.googleapis.com/youtube/v3/${resource}?${new URLSearchParams(params)}`, {
    headers: { "X-Goog-Api-Key": apiKey },
    next: { revalidate: 3600 },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    const error = new Error("Could not load public YouTube metadata.");
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function getSources() {
  const playlistIds = getOptionalServerEnv("YOUTUBE_SHORTS_PLAYLIST_IDS")
    .split(",").map((id) => id.trim()).filter((id) => /^PL[\w-]{12,80}$/.test(id));
  const sources = new Map(defaultPlaylists);
  for (const id of playlistIds) {
    if (!sources.has(id)) sources.set(id, "Japanese");
  }
  return [
    ...[...sources].map(([id, topic]) => ({ id, topic })),
    ...[...channelTopics].map(([id, topic]) => ({ id, topic, channel: true })),
  ];
}

export async function GET(request) {
  const { user, error } = await getRequestUser(request);
  if (error || !user) return NextResponse.json({ error: "Sign in to load Shorts." }, { status: 401 });

  const apiKey = getOptionalServerEnv("YOUTUBE_API_KEY");

  const search = new URL(request.url).searchParams;
  const sourceIndex = Number(search.get("source") || 0);
  const pageToken = search.get("pageToken") || "";
  const sources = getSources();
  if (!Number.isInteger(sourceIndex) || !sources[sourceIndex] || !/^[\w=-]{0,200}$/.test(pageToken)) {
    return NextResponse.json({ error: "Invalid Shorts page." }, { status: 400 });
  }
  const source = sources[sourceIndex];
  const following = sourceIndex + 1 < sources.length ? { source: sourceIndex + 1 } : null;
  try {
    if (!apiKey || source.channel) {
      const videos = await fetchPublicFeed(source);
      return NextResponse.json({ videos, next: following });
    }
    const playlist = await youtube("playlistItems", {
      part: "contentDetails", playlistId: source.id, maxResults: "50", ...(pageToken ? { pageToken } : {}),
    }, apiKey);
    const ids = (playlist.items || []).map((item) => item.contentDetails?.videoId).filter(Boolean);
    const next = playlist.nextPageToken ? { source: sourceIndex, pageToken: playlist.nextPageToken } : following;
    if (!ids.length) return NextResponse.json({ videos: [], next });

    const data = await youtube("videos", { part: "snippet,status,contentDetails", id: ids.join(",") }, apiKey);
    const videos = [];
    for (const item of data.items || []) {
      const { snippet, status, contentDetails } = item;
      const duration = /^PT(?:(\d+)M)?(?:(\d+)S)?$/.exec(contentDetails?.duration || "");
      const seconds = duration ? Number(duration[1] || 0) * 60 + Number(duration[2] || 0) : 0;
      const language = snippet?.defaultAudioLanguage;
      if (
        !snippet?.channelId || !seconds || seconds > 180 || !status?.embeddable || status.madeForKids === true ||
        status.privacyStatus !== "public" || (language && language.split("-")[0] !== "ja")
      ) continue;
      videos.push({
        id: item.id,
        title: snippet.title,
        creator: snippet.channelTitle,
        channelId: snippet.channelId,
        topic: source.topic,
      });
    }
    return NextResponse.json({ videos, next });
  } catch (error) {
    if (error.status === 404) return NextResponse.json({ videos: [], next: following });
    if (apiKey && !source.channel && error.status) {
      try {
        const videos = pageToken ? [] : await fetchPublicFeed(source);
        return NextResponse.json({ videos, next: following });
      } catch {
        // Let the user retry if both YouTube sources are unavailable.
      }
    }
    return NextResponse.json({ error: "YouTube could not load more Shorts. Try again shortly." }, { status: 503 });
  }
}
