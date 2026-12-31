import { NextResponse } from "next/server";
import { getRequestUser } from "@/lib/requestAuth";
import { getOptionalServerEnv } from "@/lib/serverEnv";
import { getValidGoogleAccessToken } from "@/lib/googleOAuthTokens";

export const dynamic = "force-dynamic";

const MIN_CLIP_SECONDS = 35;
const MAX_CLIP_SECONDS = 215; // ~3.5 min to include 3:00-3:30 mini-podcast episodes
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

// Curated Japanese listening & mini-story channels from the user's subscriptions
const RETELL_CLIP_SOURCES = [
  {
    channelId: "UCdZHET-9_Comx6UaVTSETiQ",
    name: "にほんごのじかん",
    useShorts: true,
    useUploads: true,
  },
  {
    channelId: "UCW2voLcEvpmicxRufe4s5tA",
    name: "SeikaのJapanese Room",
    useShorts: true,
    useUploads: false,
  },
  {
    channelId: "UCx1pODtr3fv_WtVKst7mwYQ",
    name: "OkkeiJapanese",
    useShorts: true,
    useUploads: false,
  },
  {
    channelId: "UCqMY-cp1He6IAi1cIz-gX1g",
    name: "Sayuri Saying",
    useShorts: true,
    useUploads: false,
  },
  {
    channelId: "UCwWEpRChyLJZ7gQ5o0D1chw",
    name: "Moshi Moshi JAPANESE",
    useShorts: true,
    useUploads: false,
  },
  {
    channelId: "UCROkTS22O3Bm7w2KJp5afIA",
    name: "Karen Shidahara",
    useShorts: true,
    useUploads: false,
  },
  {
    channelId: "UCOtGl2C8gF_0uWBGRS6kCcw",
    name: "日本語の聴解のためのPodcast",
    useShorts: true,
    useUploads: true,
  },
  {
    channelId: "UCRNoYm9jL-LHkhieagSW89w",
    name: "Liberoの日本語Podcast",
    useShorts: false,
    useUploads: true,
  },
];

let cachedClips = null;
let cachedAt = 0;

const xmlEntities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeXml(value = "") {
  return String(value)
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, entity) => xmlEntities[entity])
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function parseDurationSeconds(iso = "") {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(iso || ""));
  if (!match) return 0;
  return Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0);
}

function detectLevelFromText(rawTitle = "", fallbackName = "") {
  const lower = String(rawTitle || "").toLowerCase();
  if (lower.includes("n1")) return "N1";
  if (lower.includes("n2")) return "N2";
  if (lower.includes("n3")) return "N3";
  if (lower.includes("n4")) return "N4";
  if (lower.includes("n5")) return "N5";
  if (lower.includes("advanced") || lower.includes("上級")) return "Advanced";
  if (lower.includes("intermediate") || lower.includes("中級")) return "Intermediate";
  if (lower.includes("complete beginner") || lower.includes("入門")) return "Complete Beginner";
  if (lower.includes("beginner") || lower.includes("初級")) return "Beginner";
  return fallbackName || "Japanese Audio";
}

function cleanClipTitle(rawTitle = "") {
  const cleaned = String(rawTitle || "")
    .replace(/#[^\s#]+/g, "")
    .replace(/\s*\|\s*(?:Complete Beginner|Beginner|Intermediate|Advanced)?\s*Japanese Comprehensible Input(?:\s*\(CI\))?/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned || String(rawTitle || "Japanese Audio Clip").trim();
}

function shuffleArray(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

async function resolveYouTubeAuth(userId) {
  const apiKey = getOptionalServerEnv("YOUTUBE_API_KEY");
  if (apiKey) return { apiKey, accessToken: "" };
  try {
    const tokenResult = await getValidGoogleAccessToken(userId);
    if (tokenResult?.ok && tokenResult.accessToken) {
      return { apiKey: "", accessToken: tokenResult.accessToken };
    }
  } catch {
    // Fall back to public Atom feeds below.
  }
  return { apiKey: "", accessToken: "" };
}

async function youtubeApiGet(resource, params, auth) {
  const headers = {};
  if (auth.accessToken) headers.Authorization = `Bearer ${auth.accessToken}`;
  else if (auth.apiKey) headers["X-Goog-Api-Key"] = auth.apiKey;
  else throw new Error("No YouTube API credentials configured.");

  const response = await fetch(
    `https://www.googleapis.com/youtube/v3/${resource}?${new URLSearchParams(params)}`,
    {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    },
  );
  if (!response.ok) {
    const error = new Error(`YouTube API error ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

async function fetchShortClipsViaApi(auth) {
  const sourceByVideoId = new Map();

  const playlistJobs = [];
  for (const source of RETELL_CLIP_SOURCES) {
    if (source.useShorts) {
      playlistJobs.push({
        playlistId: `UUSH${source.channelId.slice(2)}`,
        source,
      });
    }
    if (source.useUploads) {
      playlistJobs.push({
        playlistId: `UU${source.channelId.slice(2)}`,
        source,
      });
    }
  }

  await Promise.allSettled(
    playlistJobs.map(async ({ playlistId, source }) => {
      const data = await youtubeApiGet(
        "playlistItems",
        {
          part: "contentDetails",
          playlistId,
          maxResults: "50",
        },
        auth,
      );
      for (const item of data.items || []) {
        const id = item?.contentDetails?.videoId;
        if (id && !sourceByVideoId.has(id)) {
          sourceByVideoId.set(id, source);
        }
      }
    }),
  );

  const ids = [...sourceByVideoId.keys()];
  const clips = [];

  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const details = await youtubeApiGet(
      "videos",
      {
        part: "snippet,contentDetails,status",
        id: chunk.join(","),
      },
      auth,
    );

    for (const item of details.items || []) {
      const durationSeconds = parseDurationSeconds(item?.contentDetails?.duration);
      const status = item?.status;
      const snippet = item?.snippet;
      if (
        !item?.id ||
        !snippet?.title ||
        durationSeconds < MIN_CLIP_SECONDS ||
        durationSeconds > MAX_CLIP_SECONDS ||
        status?.embeddable === false ||
        status?.privacyStatus !== "public"
      ) {
        continue;
      }

      const source = sourceByVideoId.get(item.id);
      const channelName = source?.name || snippet.channelTitle || "Japanese Audio";

      clips.push({
        id: item.id,
        title: cleanClipTitle(snippet.title),
        rawTitle: snippet.title,
        level: detectLevelFromText(snippet.title, channelName),
        channel: channelName,
        durationSeconds,
        published: snippet.publishedAt || "",
      });
    }
  }

  return clips;
}

async function fetchShortClipsViaAtomFeeds() {
  const shortsSources = RETELL_CLIP_SOURCES.filter((source) => source.useShorts);
  const settled = await Promise.allSettled(
    shortsSources.map(async (source) => {
      const playlistId = `UUSH${source.channelId.slice(2)}`;
      const response = await fetch(
        `https://www.youtube.com/feeds/videos.xml?playlist_id=${playlistId}`,
        {
          next: { revalidate: 3600 },
          signal: AbortSignal.timeout(7000),
        },
      );
      if (!response.ok) return [];
      const xml = await response.text();
      const clips = [];
      for (const [, entry] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
        const id = entry.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1];
        const rawTitle = entry.match(/<title>([^<]+)<\/title>/)?.[1];
        const published = entry.match(/<published>([^<]+)<\/published>/)?.[1] || "";
        if (!id || !rawTitle) continue;
        const decoded = decodeXml(rawTitle);
        clips.push({
          id,
          title: cleanClipTitle(decoded),
          rawTitle: decoded,
          level: detectLevelFromText(decoded, source.name),
          channel: source.name,
          durationSeconds: 0,
          published,
        });
      }
      return clips;
    }),
  );

  const seen = new Set();
  const all = [];
  for (const outcome of settled) {
    if (outcome.status !== "fulfilled") continue;
    for (const clip of outcome.value) {
      if (seen.has(clip.id)) continue;
      seen.add(clip.id);
      all.push(clip);
    }
  }
  return all;
}

async function loadRetellClips(userId) {
  if (cachedClips && cachedClips.length > 0 && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedClips;
  }

  const auth = await resolveYouTubeAuth(userId);
  let clips = [];

  if (auth.apiKey || auth.accessToken) {
    try {
      clips = await fetchShortClipsViaApi(auth);
    } catch {
      clips = [];
    }
  }

  if (!clips.length) {
    clips = await fetchShortClipsViaAtomFeeds();
  }

  if (clips.length) {
    cachedClips = clips;
    cachedAt = Date.now();
  }

  return clips;
}

export async function GET(request) {
  const { user, error } = await getRequestUser(request);
  if (error || !user) {
    return NextResponse.json({ error: "Sign in to load listening clips." }, { status: 401 });
  }

  const searchParams = new URL(request.url).searchParams;
  const excludeSet = new Set(
    String(searchParams.get("exclude") || "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean),
  );

  try {
    const allClips = await loadRetellClips(user.id);
    if (!allClips.length) {
      return NextResponse.json(
        { error: "Could not load short Japanese listening clips right now." },
        { status: 503 },
      );
    }

    const unseen = allClips.filter((clip) => !excludeSet.has(clip.id));
    const pool = unseen.length ? unseen : allClips;
    const clip = shuffleArray(pool)[0];

    return NextResponse.json({
      clip,
      totalAvailable: allClips.length,
    });
  } catch {
    return NextResponse.json(
      { error: "Could not load short Japanese listening clips right now." },
      { status: 503 },
    );
  }
}
