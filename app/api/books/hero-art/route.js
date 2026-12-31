import { NextResponse } from "next/server";
import { getRequestUser } from "@/lib/requestAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const heroArtCache = new Map();

function cleanBookTitleForTmdb(rawTitle = "") {
  return String(rawTitle || "")
    .replace(/[（(【\[][^）)】\]]*[）)】\]]/g, " ")
    .replace(
      /^\s*(?:映画ノベライズ|劇場版ノベライズ|アニメノベライズ|ノベライズ|小説版|小説|劇場版|映画|完全版|新装版|決定版|文庫版|合本版|愛蔵版|特装版)[\s　・：:\-―—]*/i,
      "",
    )
    .replace(
      /\s*(?:小説版|ノベライズ|完全版|新装版|決定版|文庫版|合本版|第?\s*[0-9０-９一二三四五六七八九十]+\s*[巻部編章]|[上中下]|vol\.?\s*\d+|book\s*\d+)\s*$/i,
      "",
    )
    .replace(/\s*[:：\-―—]\s*.*$/, (m, offset) => (offset >= 3 ? "" : m))
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeTitleKey(str = "") {
  return String(str || "")
    .toLowerCase()
    .replace(/[\s　・：:！!？?「」『』（）()\-―—.,'"’`]/g, "");
}

function scoreTmdbCandidate(item, normalizedQuery) {
  if (!item || (item.media_type !== "movie" && item.media_type !== "tv")) return -1;
  if (!item.backdrop_path) return -1;

  const titles = [
    item.title,
    item.original_title,
    item.name,
    item.original_name,
  ]
    .map(normalizeTitleKey)
    .filter(Boolean);

  if (!titles.length) return -1;

  let score = 0;
  const exact = titles.some((t) => t === normalizedQuery);
  const contains = titles.some(
    (t) =>
      (t.length >= 2 && normalizedQuery.includes(t)) ||
      (normalizedQuery.length >= 2 && t.includes(normalizedQuery)),
  );

  if (exact) score += 100;
  else if (contains) score += 45;
  else return -1;

  if (item.original_language === "ja") score += 25;
  if (item.media_type === "movie") score += 8;
  score += Math.min(20, Math.log10(Math.max(1, Number(item.popularity || 1))) * 8);
  score += Math.min(15, Number(item.vote_count || 0) / 100);

  return score;
}

export async function GET(request) {
  const { user, error } = await getRequestUser(request);
  if (error || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const apiKey = process.env.TMDB_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ matched: false, backdropUrl: null, logoUrl: null });
  }

  const rawTitle = String(new URL(request.url).searchParams.get("title") || "").trim();
  const query = cleanBookTitleForTmdb(rawTitle) || rawTitle;
  const normalizedQuery = normalizeTitleKey(query);
  if (!query || normalizedQuery.length < 2) {
    return NextResponse.json({ matched: false, backdropUrl: null, logoUrl: null });
  }

  const cached = heroArtCache.get(normalizedQuery);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return NextResponse.json(cached.payload);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const searchRes = await fetch(
      `https://api.themoviedb.org/3/search/multi?api_key=${encodeURIComponent(apiKey)}&language=ja-JP&include_adult=false&query=${encodeURIComponent(query)}`,
      { signal: controller.signal },
    );
    if (!searchRes.ok) {
      return NextResponse.json({ matched: false, backdropUrl: null, logoUrl: null });
    }
    const searchData = await searchRes.json().catch(() => null);
    const results = Array.isArray(searchData?.results) ? searchData.results : [];

    const ranked = results
      .map((item) => ({ item, score: scoreTmdbCandidate(item, normalizedQuery) }))
      .filter((entry) => entry.score >= 50)
      .sort((a, b) => b.score - a.score);

    const best = ranked[0]?.item;
    if (!best?.id) {
      const miss = { matched: false, backdropUrl: null, logoUrl: null };
      heroArtCache.set(normalizedQuery, { at: Date.now(), payload: miss });
      return NextResponse.json(miss);
    }

    const mediaType = best.media_type === "tv" ? "tv" : "movie";
    const detailRes = await fetch(
      `https://api.themoviedb.org/3/${mediaType}/${best.id}?api_key=${encodeURIComponent(apiKey)}&language=ja-JP&append_to_response=images&include_image_language=ja,en,null`,
      { signal: controller.signal },
    );
    const detail = detailRes.ok ? await detailRes.json().catch(() => null) : null;

    const backdrops = Array.isArray(detail?.images?.backdrops) ? detail.images.backdrops : [];
    const backdropPath =
      backdrops.find((b) => !b?.iso_639_1 && b?.file_path)?.file_path ||
      backdrops.find((b) => b?.file_path)?.file_path ||
      detail?.backdrop_path ||
      best.backdrop_path ||
      "";

    const logos = Array.isArray(detail?.images?.logos) ? detail.images.logos : [];
    const isJa = detail?.original_language === "ja" || best.original_language === "ja";
    const logoPath =
      logos.find((l) => l?.iso_639_1 === "ja" && l?.file_path)?.file_path ||
      (isJa ? logos.find((l) => !l?.iso_639_1 && l?.file_path)?.file_path : "") ||
      logos.find((l) => l?.iso_639_1 === "en" && l?.file_path)?.file_path ||
      logos.find((l) => l?.file_path)?.file_path ||
      "";

    const payload = {
      matched: Boolean(backdropPath),
      tmdbId: best.id,
      mediaType,
      backdropUrl: backdropPath ? `https://image.tmdb.org/t/p/w1280${backdropPath}` : null,
      logoUrl: logoPath ? `https://image.tmdb.org/t/p/w500${logoPath}` : null,
    };

    if (heroArtCache.size > 300) {
      const oldest = heroArtCache.keys().next().value;
      if (oldest) heroArtCache.delete(oldest);
    }
    heroArtCache.set(normalizedQuery, { at: Date.now(), payload });

    return NextResponse.json(payload);
  } catch {
    return NextResponse.json({ matched: false, backdropUrl: null, logoUrl: null });
  } finally {
    clearTimeout(timer);
  }
}
