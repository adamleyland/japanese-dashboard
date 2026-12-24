import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function shuffle(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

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

async function fetchFullTmdbRecommendation(tmdbId, reason, laneKey) {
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
  const isJapaneseFilm = ja?.original_language === "ja" || en?.original_language === "ja";
  const jaLogo =
    logos.find((l) => l?.iso_639_1 === "ja" && l?.file_path) ||
    (isJapaneseFilm ? logos.find((l) => !l?.iso_639_1 && l?.file_path) : null);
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
    _lane: laneKey,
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

    // Pick diverse seeds across watched favorites, other watched films, and watchlist (shuffled so Refresh varies!)
    const favOrHigh = shuffle(watched.filter((m) => m?.favorite || Number(m?.rating || 0) >= 4));
    const otherWatched = shuffle(watched.filter((m) => !m?.favorite && Number(m?.rating || 0) < 4));
    const shuffledWatchlist = shuffle(watchlist);

    const seedPool = [];
    if (favOrHigh[0]) seedPool.push({ movie: favOrHigh[0], prefix: "Because you loved" });
    if (otherWatched[0]) seedPool.push({ movie: otherWatched[0], prefix: "Similar to" });
    if (shuffledWatchlist[0]) seedPool.push({ movie: shuffledWatchlist[0], prefix: "Matches your watchlist" });
    if (favOrHigh[1]) seedPool.push({ movie: favOrHigh[1], prefix: "Because you loved" });
    if (otherWatched[1]) seedPool.push({ movie: otherWatched[1], prefix: "Similar to" });

    const resolvedSeeds = (
      await Promise.all(
        seedPool.slice(0, 4).map(async (entry) => {
          const tmdbId = await resolveTmdbIdFromMovie(entry.movie);
          return tmdbId
            ? {
                tmdbId,
                label: entry.movie.titleJa || entry.movie.titleEn || "",
                prefix: entry.prefix,
              }
            : null;
        }),
      )
    ).filter(Boolean);

    const seedTmdbIds = new Set(resolvedSeeds.map((s) => s.tmdbId));
    const lanes = []; // Each lane is an array of { tmdbId, reason, laneKey }

    // 1. Personalized seed lanes — strictly capped at 2–3 candidates per seed so one movie NEVER hijacks For You!
    const seedResults = await Promise.all(
      resolvedSeeds.map(async (seed) => {
        const data = await tmdbFetchJson(`/movie/${seed.tmdbId}/recommendations?language=ja-JP&page=1`, 4000);
        const results = Array.isArray(data?.results) ? data.results : [];
        const valid = results.filter(
          (item) =>
            item?.id &&
            !seedTmdbIds.has(item.id) &&
            item.original_language === "ja" &&
            item.overview &&
            Number(item.vote_count || 0) >= 25,
        );
        return shuffle(valid.slice(0, 10))
          .slice(0, 3)
          .map((item) => ({
            tmdbId: item.id,
            reason: seed.label ? `${seed.prefix} ${seed.label}` : "Matches your film taste",
            laneKey: `seed:${seed.tmdbId}`,
          }));
      }),
    );
    seedResults.forEach((lane) => {
      if (lane.length) lanes.push(lane);
    });

    // 2. Curated Japanese Cinema Discovery Lanes (live-action drama, thriller/mystery, modern gems, classic cinema)
    const refreshOffset = extraExcludeIds.length > 0 ? Math.floor(Math.random() * 4) + 1 : Math.floor(Math.random() * 2) + 1;
    const discoverQueries = [
      {
        laneKey: "live-drama",
        reason: "Acclaimed Japanese live-action",
        path: `/discover/movie?with_original_language=ja&without_genres=16&sort_by=vote_average.desc&vote_count.gte=150&vote_average.gte=7.3&language=ja-JP&page=${refreshOffset}`,
      },
      {
        laneKey: "thriller-mystery",
        reason: "Gripping Japanese thriller & mystery",
        path: `/discover/movie?with_original_language=ja&with_genres=53|9648|80&without_genres=16&sort_by=vote_count.desc&vote_average.gte=7.0&vote_count.gte=60&language=ja-JP&page=${refreshOffset}`,
      },
      {
        laneKey: "modern-jp",
        reason: "Standout recent Japanese cinema",
        path: `/discover/movie?with_original_language=ja&primary_release_date.gte=2015-01-01&sort_by=popularity.desc&vote_average.gte=7.1&vote_count.gte=50&language=ja-JP&page=${refreshOffset}`,
      },
      {
        laneKey: "classic-jp",
        reason: "Timeless Japanese classic",
        path: `/discover/movie?with_original_language=ja&primary_release_date.lte=2005-12-31&sort_by=vote_count.desc&vote_average.gte=7.5&vote_count.gte=120&language=ja-JP&page=${Math.min(3, refreshOffset)}`,
      },
    ];

    const discoverResults = await Promise.all(
      discoverQueries.map(async (q) => {
        const data = await tmdbFetchJson(q.path, 4000);
        const list = Array.isArray(data?.results) ? data.results : [];
        const valid = list.filter(
          (item) => item?.id && !seedTmdbIds.has(item.id) && item.overview,
        );
        return shuffle(valid.slice(0, 14))
          .slice(0, 4)
          .map((item) => ({
            tmdbId: item.id,
            reason: q.reason,
            laneKey: q.laneKey,
          }));
      }),
    );
    discoverResults.forEach((lane) => {
      if (lane.length) lanes.push(lane);
    });

    // Interleave lanes round-robin so the Hero Carousel & Grid mix personal picks + live-action + thrillers + classics!
    const interleaved = [];
    const seenTmdb = new Set();
    const maxLen = Math.max(0, ...lanes.map((l) => l.length));
    for (let i = 0; i < maxLen; i += 1) {
      for (const lane of lanes) {
        const item = lane[i];
        if (!item || seenTmdb.has(item.tmdbId)) continue;
        seenTmdb.add(item.tmdbId);
        interleaved.push(item);
      }
    }

    const enriched = await Promise.all(
      interleaved.slice(0, 20).map((c) => fetchFullTmdbRecommendation(c.tmdbId, c.reason, c.laneKey)),
    );

    // Final diversity pass: max 2 per seed lane, max 2 per director, deduplicated by imdbId
    const seenImdb = new Set();
    const laneCounts = new Map();
    const directorCounts = new Map();
    const recommendations = [];

    for (const movie of enriched) {
      if (!movie || !movie.imdbId || existingImdbIds.has(movie.imdbId) || seenImdb.has(movie.imdbId)) continue;
      if (!movie.descriptionJa) continue;

      const laneKey = movie._lane || "general";
      const laneLimit = laneKey.startsWith("seed:") ? 2 : 3;
      if ((laneCounts.get(laneKey) || 0) >= laneLimit) continue;

      const dirKey = (movie.director || movie.directorJa || "").toLowerCase();
      if (dirKey && (directorCounts.get(dirKey) || 0) >= 2) continue;

      seenImdb.add(movie.imdbId);
      laneCounts.set(laneKey, (laneCounts.get(laneKey) || 0) + 1);
      if (dirKey) directorCounts.set(dirKey, (directorCounts.get(dirKey) || 0) + 1);

      const cleanMovie = { ...movie };
      delete cleanMovie._lane;
      recommendations.push(cleanMovie);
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
