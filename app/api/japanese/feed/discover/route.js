import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const JP_RE = /[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9faf]/;

const TOPIC_QUERY_MAP = {
  gaming: { q: "ゲーム 任天堂 OR インディーゲーム", tag: "Gaming" },
  food: { q: "ラーメン OR グルメ OR カフェ 日本", tag: "Food" },
  tokyo: { q: "東京 写真 OR 京都 写真", tag: "Japan Photos" },
  art: { q: "イラスト OR 漫画 描いてます", tag: "Art & Manga" },
  tech: { q: "エンジニア OR 個人開発 日本語", tag: "Tech & Dev" },
  news: { q: "ニュース OR 新聞 日本", tag: "News" },
  daily: { q: "日常 雑多 日本語", tag: "Daily Life" },
};

export async function POST(request) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    const body = await request.json().catch(() => ({}));
    const topicKey = String(body?.topic || "").trim().toLowerCase();
    const rawQuery = String(body?.query || "").trim();

    let searchQ = rawQuery;
    let tagLabel = "Discover";

    if (!searchQ && TOPIC_QUERY_MAP[topicKey]) {
      searchQ = TOPIC_QUERY_MAP[topicKey].q;
      tagLabel = TOPIC_QUERY_MAP[topicKey].tag;
    } else if (!searchQ) {
      searchQ = TOPIC_QUERY_MAP.gaming.q;
      tagLabel = "Gaming";
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    let data = {};
    try {
      const res = await fetch(
        `https://public.api.bsky.app/xrpc/app.bsky.actor.searchActors?q=${encodeURIComponent(searchQ)}&limit=24`,
        {
          headers: { Accept: "application/json" },
          signal: controller.signal,
          cache: "no-store",
        },
      );
      if (!res.ok) {
        return NextResponse.json({ error: "Could not search Japanese accounts right now." }, { status: 502 });
      }
      data = await res.json();
    } finally {
      clearTimeout(timer);
    }

    const actors = Array.isArray(data?.actors) ? data.actors : [];
    const results = [];
    const seen = new Set();

    for (const actor of actors) {
      const handle = String(actor?.handle || "").trim();
      if (!handle || seen.has(handle)) continue;
      const labels = Array.isArray(actor?.labels) ? actor.labels : [];
      if (labels.some((l) => ["porn", "sexual", "nudity", "gore", "spam"].includes(String(l?.val || "").toLowerCase()))) {
        continue;
      }
      const displayName = String(actor?.displayName || "").trim();
      const description = String(actor?.description || "").trim();
      const combined = `${displayName} ${description}`;
      // Prioritize genuine Japanese-speaking accounts when browsing topics or searching
      if (!rawQuery && !JP_RE.test(combined)) continue;

      seen.add(handle);
      results.push({
        handle,
        label: displayName || handle,
        avatar: String(actor?.avatar || ""),
        description: description.replace(/\s+/g, " ").slice(0, 110),
        tag: tagLabel,
      });
      if (results.length >= 16) break;
    }

    return NextResponse.json({ accounts: results });
  } catch (err) {
    console.error("[FeedDiscover] error:", err);
    return NextResponse.json({ error: "Could not discover accounts right now." }, { status: 500 });
  }
}
