import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function tmdbFetchJson(path, timeoutMs = 4500) {
  const apiKey = process.env.TMDB_API_KEY;
  if (!apiKey) return null;
  const sep = path.includes("?") ? "&" : "?";
  const url = `https://api.themoviedb.org/3${path}${sep}api_key=${encodeURIComponent(apiKey)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveTmdbIdFromMovie(movie) {
  if (Number(movie?.tmdbId) > 0) return Number(movie.tmdbId);
  const imdbId = String(movie?.imdbId || movie?.id || "").trim();
  if (!/^tt\d+$/i.test(imdbId)) return null;
  const found = await tmdbFetchJson(`/find/${encodeURIComponent(imdbId)}?external_source=imdb_id`, 3500);
  return found?.movie_results?.[0]?.id || null;
}

async function fetchFullTmdbRecommendation(tmdbId, reason) {
  const [ja, en] = await Promise.all([
    tmdbFetchJson(
      `/movie/${tmdbId}?language=ja-JP&append_to_response=images,credits,external_ids&include_image_language=ja,en,null`,
      4500,
    ),
    tmdbFetchJson(`/movie/${tmdbId}?language=en-US`, 3500),
  ]);
  if (!ja) return null;

  const imdbId = String(ja?.external_ids?.imdb_id || "").trim();
  if (!imdbId) return null;

  const logos = Array.isArray(ja?.images?.logos) ? ja.images.logos : [];
  const jaLogo = logos.find((l) => l?.iso_639_1 === "ja" && l?.file_path);
  const fallbackLogo = logos.find((l) => l?.file_path);

  const posters = Array.isArray(ja?.images?.posters) ? ja.images.posters : [];
  const jaPoster = posters.find((p) => p?.iso_639_1 === "ja" && p?.file_path);
  const posterPath = jaPoster?.file_path || ja?.poster_path || en?.poster_path || "";

  const backdrops = Array.isArray(ja?.images?.backdrops) ? ja.images.backdrops : [];
  const backdropPath =
    backdrops.find((b) => !b?.iso_639_1 && b?.file_path)?.file_path ||
    backdrops.find((b) => b?.file_path)?.file_path ||
    ja?.backdrop_path ||
    en?.backdrop_path ||
    "";

  const crew = Array.isArray(ja?.credits?.crew) ? ja.credits.crew : [];
  const directors = crew.filter((c) => c?.job === "Director");
  const directorJa = directors
    .map((d) => d?.original_name || d?.name)
    .filter(Boolean)
    .slice(0, 2)
    .join("・");
  const director = directors
    .map((d) => d?.name)
    .filter(Boolean)
    .slice(0, 2)
    .join(", ");

  const genres = (Array.isArray(en?.genres) && en.genres.length ? en.genres : ja?.genres || [])
    .map((g) => g?.name)
    .filter(Boolean)
    .slice(0, 4);

  const year = Number.parseInt(String(ja?.release_date || en?.release_date || "").slice(0, 4), 10) || null;
  const voteAvg = Number(en?.vote_average || ja?.vote_average || 0);

  return {
    id: imdbId,
    imdbId,
    tmdbId,
    titleJa: String(ja?.title || ja?.original_title || "").trim(),
    titleEn: String(en?.title || ja?.original_title || "").trim(),
    year,
    director,
    directorJa,
    genres,
    runtimeMinutes: Number(ja?.runtime || en?.runtime || 0) || null,
    imdbRating: voteAvg > 0 ? voteAvg.toFixed(1) : "",
    reason: reason || "Acclaimed Japanese cinema",
    posterUrl: posterPath ? `https://image.tmdb.org/t/p/w500${posterPath}` : "",
    backdropUrl: backdropPath
      ? `https://image.tmdb.org/t/p/w1280${backdropPath}`
      : `https://images.metahub.space/background/medium/${imdbId}/img`,
    logoUrlJa: jaLogo?.file_path ? `https://image.tmdb.org/t/p/w500${jaLogo.file_path}` : "",
    logoUrl: fallbackLogo?.file_path
      ? `https://image.tmdb.org/t/p/w500${fallbackLogo.file_path}`
      : `https://images.metahub.space/logo/medium/${imdbId}/img`,
    descriptionJa: String(ja?.overview || "").trim(),
    descriptionEn: String(en?.overview || "").trim(),
    metadataVersion: 4,
  };
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const watched = Array.isArray(body?.watched) ? body.watched : [];
    const watchlist = Array.isArray(body?.watchlist) ? body.watchlist : [];
    const extraExcludeIds = Array.isArray(body?.excludeIds) ? body.excludeIds : [];

    if (!process.env.TMDB_API_KEY) {
      return NextResponse.json(
        { ok: false, error: "TMDB_API_KEY is required for recommendations." },
        { status: 500 },
      );
    }

    const existingImdbIds = new Set(
      [...watched, ...watchlist, ...extraExcludeIds.map((id) => ({ id }))]
        .map((m) => String(m?.imdbId || m?.id || "").trim())
        .filter(Boolean),
    );

    // Prioritize favorites & high-rated watched films, then watchlist as taste seeds
    const prioritizedSeeds = [
      ...watched
        .filter((m) => m?.favorite || Number(m?.rating || 0) >= 4)
        .sort((a, b) => (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) || Number(b.rating || 0) - Number(a.rating || 0)),
      ...watched.filter((m) => !m?.favorite && Number(m?.rating || 0) < 4),
      ...watchlist,
    ].slice(0, 5);

    const resolvedSeeds = (
      await Promise.all(
        prioritizedSeeds.map(async (seed) => {
          const tmdbId = await resolveTmdbIdFromMovie(seed);
          return tmdbId ? { tmdbId, label: seed.titleJa || seed.titleEn || "" } : null;
        }),
      )
    ).filter(Boolean);

    const seedTmdbIds = new Set(resolvedSeeds.map((s) => s.tmdbId));
    const scoredCandidates = new Map(); // tmdbId -> { score, reason, voteAverage }

    // Fetch TMDB recommendations from each seed film in parallel
    await Promise.all(
      resolvedSeeds.map(async (seed, seedIdx) => {
        const data = await tmdbFetchJson(`/movie/${seed.tmdbId}/recommendations?language=ja-JP&page=1`, 4000);
        const results = Array.isArray(data?.results) ? data.results : [];
        for (const item of results) {
          if (!item?.id || seedTmdbIds.has(item.id)) continue;
          if (item.original_language !== "ja") continue;
          if (!item.overview || Number(item.vote_count || 0) < 25) continue;

          const prev = scoredCandidates.get(item.id);
          const bonus = seedIdx === 0 ? 2.5 : 1.5;
          const voteScore = Number(item.vote_average || 6) / 2;
          if (prev) {
            prev.score += bonus + 2;
          } else {
            scoredCandidates.set(item.id, {
              tmdbId: item.id,
              score: bonus + voteScore,
              reason: seed.label ? `Because you liked ${seed.label}` : "Matches your film taste",
            });
          }
        }
      }),
    );

    // Supplement with top acclaimed Japanese cinema from TMDB Discover if needed (or when hitting Refresh)
    if (scoredCandidates.size < 14) {
      const page = extraExcludeIds.length > 0 ? Math.min(5, Math.floor(extraExcludeIds.length / 8) + 2) : 1;
      const discover = await tmdbFetchJson(
        `/discover/movie?with_original_language=ja&sort_by=vote_count.desc&vote_average.gte=7.2&vote_count.gte=120&language=ja-JP&page=${page}`,
        4000,
      );
      const list = Array.isArray(discover?.results) ? discover.results : [];
      for (const item of list) {
        if (!item?.id || seedTmdbIds.has(item.id) || scoredCandidates.has(item.id)) continue;
        if (!item.overview) continue;
        scoredCandidates.set(item.id, {
          tmdbId: item.id,
          score: Number(item.vote_average || 7) / 2,
          reason: "Acclaimed Japanese cinema",
        });
      }
    }

    const topCandidates = [...scoredCandidates.values()]
      .sort((a, b) => b.score - a.score)
      .slice(0, 16);

    const enriched = await Promise.all(
      topCandidates.map((c) => fetchFullTmdbRecommendation(c.tmdbId, c.reason)),
    );

    const seen = new Set();
    const recommendations = [];
    for (const movie of enriched) {
      if (!movie || !movie.imdbId || existingImdbIds.has(movie.imdbId) || seen.has(movie.imdbId)) continue;
      if (!movie.descriptionJa) continue;
      seen.add(movie.imdbId);
      recommendations.push(movie);
      if (recommendations.length >= 12) break;
    }

    return NextResponse.json({
      ok: true,
      recommendations,
    });
  } catch (error) {
    console.error("[Movies Recommend API] Error:", error);
    return NextResponse.json(
      { ok: false, error: "Could not load recommendations right now." },
      { status: 500 },
    );
  }
}
