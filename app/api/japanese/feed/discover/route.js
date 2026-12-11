import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const JP_RE = /[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9faf]/;

// Clean single-keyword Japanese queries (Bluesky searchActors does NOT support Boolean OR!)
const TOPIC_QUERIES = {
  gaming: { queries: ["ゲーム", "レトロゲーム"], tag: "Gaming" },
  food: { queries: ["ラーメン", "料理"], tag: "Food" },
  tokyo: { queries: ["写真", "東京"], tag: "Japan Photos" },
  art: { queries: ["イラスト", "漫画"], tag: "Art & Manga" },
  tech: { queries: ["エンジニア", "個人開発"], tag: "Tech & Dev" },
  news: { queries: ["ニュース", "映画"], tag: "News & Media" },
  daily: { queries: ["日常", "カフェ"], tag: "Daily Life" },
};

// Helpful English -> Japanese mapping when users type English search terms
const EN_TO_JP_SEARCH = {
  game: "ゲーム",
  games: "ゲーム",
  gaming: "ゲーム",
  retro: "レトロゲーム",
  nintendo: "任天堂",
  ramen: "ラーメン",
  sushi: "寿司",
  food: "料理",
  cooking: "料理",
  cafe: "カフェ",
  coffee: "コーヒー",
  tokyo: "東京",
  kyoto: "京都",
  osaka: "大阪",
  japan: "日本",
  travel: "旅行",
  photo: "写真",
  photos: "写真",
  photography: "写真",
  anime: "アニメ",
  manga: "漫画",
  art: "イラスト",
  music: "音楽",
  movie: "映画",
  movies: "映画",
  tech: "エンジニア",
  dev: "エンジニア",
  news: "ニュース",
  cat: "猫",
  cats: "猫",
  daily: "日常",
};

async function searchBskyActors(query, limit = 12) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(
      `https://public.api.bsky.app/xrpc/app.bsky.actor.searchActors?q=${encodeURIComponent(query)}&limit=${limit}`,
      {
        headers: { Accept: "application/json" },
        signal: controller.signal,
        cache: "no-store",
      },
    );
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.actors) ? data.actors : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(request) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    const body = await request.json().catch(() => ({}));
    const topicKey = String(body?.topic || "").trim().toLowerCase();
    const rawQuery = String(body?.query || "").trim();

    let queries = [];
    let tagLabel = "Discover";

    if (rawQuery) {
      const mapped = EN_TO_JP_SEARCH[rawQuery.toLowerCase()];
      queries = mapped ? [mapped, rawQuery] : [rawQuery];
      tagLabel = "Search";
    } else if (TOPIC_QUERIES[topicKey]) {
      queries = TOPIC_QUERIES[topicKey].queries;
      tagLabel = TOPIC_QUERIES[topicKey].tag;
    } else {
      queries = TOPIC_QUERIES.gaming.queries;
      tagLabel = TOPIC_QUERIES.gaming.tag;
    }

    const batches = await Promise.all(queries.map((q) => searchBskyActors(q, 14)));

    // Interleave batches so both sub-queries contribute evenly
    const interleaved = [];
    const maxLen = Math.max(0, ...batches.map((b) => b.length));
    for (let i = 0; i < maxLen; i += 1) {
      for (const b of batches) {
        if (b[i]) interleaved.push(b[i]);
      }
    }

    const results = [];
    const seen = new Set();

    for (const actor of interleaved) {
      const handle = String(actor?.handle || "").trim();
      if (!handle || handle === "handle.invalid" || seen.has(handle.toLowerCase())) continue;

      const labels = Array.isArray(actor?.labels) ? actor.labels : [];
      if (
        labels.some((l) =>
          ["porn", "sexual", "nudity", "gore", "spam", "nsfw"].includes(String(l?.val || "").toLowerCase()),
        )
      ) {
        continue;
      }

      const displayName = String(actor?.displayName || "").trim();
      const description = String(actor?.description || "").trim();
      const combined = `${displayName} ${description}`;

      // Ensure genuine Japanese-language accounts (skip unrelated non-JP matches)
      if (!JP_RE.test(combined)) continue;

      seen.add(handle.toLowerCase());
      results.push({
        handle,
        label: displayName || handle,
        avatar: String(actor?.avatar || ""),
        description: description.replace(/\s+/g, " ").slice(0, 120),
        tag: tagLabel,
      });
      if (results.length >= 18) break;
    }

    return NextResponse.json({ accounts: results });
  } catch (err) {
    console.error("[FeedDiscover] error:", err);
    return NextResponse.json({ error: "Could not discover accounts right now." }, { status: 500 });
  }
}
