import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const USER_AGENT = "KotonohaJapaneseTracker/1.0 (https://kotonoha.app)";
const DETAIL_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DETAIL_CACHE_MAX = 500;
const movieDetailCache = new Map();
const inflightDetailRequests = new Map();

function readServerDetailCache(cacheKey) {
  const entry = movieDetailCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > DETAIL_CACHE_TTL_MS) {
    movieDetailCache.delete(cacheKey);
    return null;
  }
  return entry.movie;
}

function writeServerDetailCache(cacheKey, movie) {
  if (!cacheKey || !movie?.descriptionJa) return;
  if (movieDetailCache.size >= DETAIL_CACHE_MAX) {
    const oldestKey = movieDetailCache.keys().next().value;
    if (oldestKey) movieDetailCache.delete(oldestKey);
  }
  movieDetailCache.set(cacheKey, { movie, cachedAt: Date.now() });
}

function optimizeImdbPoster(url) {
  const raw = String(url || "").trim();
  if (!raw) return "";
  return raw.replace(/\._V1_.*\.(jpg|jpeg|png|webp)$/i, "._V1_UX600_.$1");
}

function isMovieSuggestion(item) {
  if (!item?.id || !String(item.id).startsWith("tt")) return false;
  const qid = String(item.qid || item.q || "").toLowerCase();
  if (!qid) return true;
  if (
    qid.includes("tvseries") ||
    qid.includes("tvminiseries") ||
    qid.includes("tvepisode") ||
    qid.includes("videogame")
  ) {
    return false;
  }
  return (
    qid.includes("movie") ||
    qid.includes("feature") ||
    qid.includes("short") ||
    qid.includes("video") ||
    qid.includes("special")
  );
}

async function searchImdbMovies(query) {
  const trimmed = String(query || "").trim();
  if (!trimmed) return [];

  const url = `https://v3.sg.media-imdb.com/suggestion/x/${encodeURIComponent(trimmed)}.json`;
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    next: { revalidate: 3600 },
  });
  if (!res.ok) return [];
  const data = await res.json().catch(() => ({}));
  const list = Array.isArray(data?.d) ? data.d : [];

  return list
    .filter(isMovieSuggestion)
    .slice(0, 12)
    .map((item) => ({
      imdbId: String(item.id),
      title: String(item.l || "").trim(),
      year: Number.isFinite(Number(item.y)) ? Number(item.y) : null,
      cast: String(item.s || "").trim(),
      posterUrl: optimizeImdbPoster(item.i?.imageUrl || ""),
      type: String(item.q || item.qid || "movie"),
    }))
    .filter((item) => item.title);
}

function parseRuntimeMinutes(value) {
  if (Number.isFinite(Number(value)) && Number(value) > 0) {
    return Math.round(Number(value));
  }
  const match = String(value || "").match(/(\d+)\s*min/i);
  return match ? Number(match[1]) : null;
}

// Primary source when TMDB_API_KEY is configured: official Japanese title, Japanese あらすじ,
// Japanese PNG title logo, Japanese theatrical poster, HD 1280px backdrop, director, runtime, and English overview!
async function fetchTmdbFullDetails(imdbId) {
  const apiKey = process.env.TMDB_API_KEY;
  if (!apiKey || !/^tt\d+$/i.test(String(imdbId || ""))) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const findRes = await fetch(
      `https://api.themoviedb.org/3/find/${encodeURIComponent(imdbId)}?api_key=${encodeURIComponent(apiKey)}&external_source=imdb_id`,
      { signal: controller.signal },
    );
    if (!findRes.ok) return null;
    const findData = await findRes.json().catch(() => null);
    const match = findData?.movie_results?.[0];
    const tmdbId = match?.id;
    if (!tmdbId) return null;

    const [jaRes, enRes] = await Promise.all([
      fetch(
        `https://api.themoviedb.org/3/movie/${tmdbId}?api_key=${encodeURIComponent(apiKey)}&language=ja-JP&append_to_response=images,credits&include_image_language=ja,en,null`,
        { signal: controller.signal },
      ),
      fetch(
        `https://api.themoviedb.org/3/movie/${tmdbId}?api_key=${encodeURIComponent(apiKey)}&language=en-US`,
        { signal: controller.signal },
      ),
    ]);

    const ja = jaRes.ok ? await jaRes.json().catch(() => null) : null;
    const en = enRes.ok ? await enRes.json().catch(() => null) : null;
    if (!ja && !en) return null;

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
      match?.backdrop_path ||
      "";

    const crew = Array.isArray(ja?.credits?.crew) ? ja.credits.crew : [];
    const directors = crew.filter((c) => c?.job === "Director");
    const directorJa = directors
      .map((d) => d?.original_name || d?.name)
      .filter(Boolean)
      .slice(0, 2)
      .join("・");
    const directorEn = directors
      .map((d) => d?.name)
      .filter(Boolean)
      .slice(0, 2)
      .join(", ");

    const genres = (Array.isArray(en?.genres) && en.genres.length ? en.genres : ja?.genres || [])
      .map((g) => g?.name)
      .filter(Boolean)
      .slice(0, 4);

    const releaseYear = Number.parseInt(String(ja?.release_date || en?.release_date || "").slice(0, 4), 10) || null;
    const voteAvg = Number(en?.vote_average || ja?.vote_average || 0);

    return {
      tmdbId,
      titleJa: String(ja?.title || ja?.original_title || "").trim(),
      titleEn: String(en?.title || ja?.original_title || "").trim(),
      descriptionJa: String(ja?.overview || "").trim(),
      descriptionEn: String(en?.overview || "").trim(),
      year: releaseYear,
      runtimeMinutes: Number(ja?.runtime || en?.runtime || 0) || null,
      imdbRating: voteAvg > 0 ? voteAvg.toFixed(1) : "",
      director: directorEn,
      directorJa,
      genres,
      posterUrl: posterPath ? `https://image.tmdb.org/t/p/w500${posterPath}` : "",
      backdropUrl: backdropPath ? `https://image.tmdb.org/t/p/w1280${backdropPath}` : "",
      logoUrlJa: jaLogo?.file_path ? `https://image.tmdb.org/t/p/w500${jaLogo.file_path}` : "",
      logoUrl: fallbackLogo?.file_path ? `https://image.tmdb.org/t/p/w500${fallbackLogo.file_path}` : "",
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchCinemetaByImdbId(imdbId) {
  if (!/^tt\d+$/i.test(String(imdbId || ""))) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(`https://v3-cinemeta.strem.io/meta/movie/${encodeURIComponent(imdbId)}.json`, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    const meta = json?.meta;
    if (!meta) return null;

    const directors = Array.isArray(meta.director) ? meta.director.filter(Boolean).join(", ") : String(meta.director || "");
    const genres = Array.isArray(meta.genres) ? meta.genres.filter(Boolean).slice(0, 4) : [];
    const cast = Array.isArray(meta.cast) ? meta.cast.filter(Boolean).slice(0, 4).join(", ") : "";

    return {
      titleEn: String(meta.name || "").trim(),
      year: Number.isFinite(Number(meta.year)) ? Number(meta.year) : Number.parseInt(String(meta.releaseInfo || ""), 10) || null,
      posterUrl: String(meta.poster || "").trim(),
      backdropUrl: String(meta.background || "").trim(),
      logoUrl: String(meta.logo || "").trim(),
      descriptionEn: String(meta.description || "").trim(),
      director: directors,
      genres,
      cast,
      runtimeMinutes: parseRuntimeMinutes(meta.runtime),
      imdbRating: meta.imdbRating ? String(meta.imdbRating).trim() : "",
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function generateFallbackJapaneseSynopsis({ titleEn, titleJa, year, director, descriptionEn }) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return null;

  const model = process.env.OPENROUTER_MODEL || "google/gemini-2.5-flash";
  const prompt = `Write a natural, spoiler-free Japanese movie synopsis (あらすじ, 2-3 sentences purely about the story and characters — no release date, director, or award trivia) for "${titleEn || titleJa}" (${year || ""}${director ? `, dir. ${director}` : ""}).
${descriptionEn ? `English plot: ${descriptionEn}` : ""}
Reply ONLY with valid JSON: {"titleJa":"...","descriptionJa":"...","descriptionEn":"..."}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.OPENROUTER_SITE_URL || "https://kotonoha.app",
        "X-Title": process.env.OPENROUTER_APP_NAME || "Kotonoha",
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        max_tokens: 450,
        messages: [{ role: "user", content: prompt }],
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    const content = data?.choices?.[0]?.message?.content;
    if (!content) return null;
    const match = String(content).match(/\{[\s\S]*\}/);
    if (!match) return null;
    return JSON.parse(match[0]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const imdbId = String(searchParams.get("imdbId") || "").trim();
    const query = String(searchParams.get("q") || "").trim();

    if (imdbId) {
      const fallbackTitle = String(searchParams.get("title") || "").trim();
      const fallbackYear = Number(searchParams.get("year") || 0) || null;
      const fallbackPoster = optimizeImdbPoster(searchParams.get("posterUrl") || "");
      const fallbackCast = String(searchParams.get("cast") || "").trim();
      const cacheKey = `v4:${imdbId}`;

      const cached = readServerDetailCache(cacheKey);
      if (cached) {
        return NextResponse.json(
          {
            ok: true,
            cached: true,
            movie: {
              ...cached,
              posterUrl: cached.posterUrl || fallbackPoster,
            },
          },
          {
            headers: {
              "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
            },
          },
        );
      }

      let task = inflightDetailRequests.get(cacheKey);
      if (!task) {
        task = (async () => {
          const [tmdb, cinemeta] = await Promise.all([
            fetchTmdbFullDetails(imdbId),
            fetchCinemetaByImdbId(imdbId),
          ]);

          let titleJa = tmdb?.titleJa || "";
          let titleEn = tmdb?.titleEn || cinemeta?.titleEn || fallbackTitle;
          let descriptionJa = tmdb?.descriptionJa || "";
          let descriptionEn = tmdb?.descriptionEn || cinemeta?.descriptionEn || "";
          const director = tmdb?.director || cinemeta?.director || "";
          const directorJa = tmdb?.directorJa || "";
          const year = tmdb?.year || cinemeta?.year || fallbackYear;

          // Only call LLM fallback if TMDB didn't have a Japanese あらすじ or Japanese title
          if (!descriptionJa || !titleJa) {
            const ai = await generateFallbackJapaneseSynopsis({
              titleEn,
              titleJa,
              year,
              director,
              descriptionEn,
            });
            if (ai) {
              if (!titleJa && ai.titleJa) titleJa = String(ai.titleJa).trim();
              if (!descriptionJa && ai.descriptionJa) descriptionJa = String(ai.descriptionJa).trim();
              if (!descriptionEn && ai.descriptionEn) descriptionEn = String(ai.descriptionEn).trim();
            }
          }

          const movie = {
            id: imdbId,
            imdbId,
            tmdbId: tmdb?.tmdbId || null,
            titleEn: titleEn || fallbackTitle || titleJa,
            titleJa: titleJa || "",
            year,
            director,
            directorJa,
            runtimeMinutes: tmdb?.runtimeMinutes || cinemeta?.runtimeMinutes || null,
            imdbRating: cinemeta?.imdbRating || tmdb?.imdbRating || "",
            genres: tmdb?.genres?.length ? tmdb.genres : cinemeta?.genres || [],
            cast: cinemeta?.cast || fallbackCast,
            posterUrl: tmdb?.posterUrl || fallbackPoster || cinemeta?.posterUrl || "",
            backdropUrl:
              tmdb?.backdropUrl ||
              cinemeta?.backdropUrl ||
              `https://images.metahub.space/background/medium/${imdbId}/img`,
            logoUrlJa: tmdb?.logoUrlJa || "",
            logoUrl:
              tmdb?.logoUrl ||
              cinemeta?.logoUrl ||
              `https://images.metahub.space/logo/medium/${imdbId}/img`,
            descriptionJa,
            descriptionEn,
            metadataVersion: 4,
          };

          writeServerDetailCache(cacheKey, movie);
          return movie;
        })().finally(() => {
          inflightDetailRequests.delete(cacheKey);
        });

        inflightDetailRequests.set(cacheKey, task);
      }

      const movie = await task;
      return NextResponse.json(
        { ok: true, movie },
        {
          headers: movie.descriptionJa
            ? { "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400" }
            : { "Cache-Control": "no-store" },
        },
      );
    }

    if (!query) {
      return NextResponse.json({ ok: true, results: [] });
    }

    const results = await searchImdbMovies(query);
    return NextResponse.json({ ok: true, results });
  } catch (error) {
    console.error("[Movies API] Error:", error);
    return NextResponse.json(
      { ok: false, error: "Could not search movies right now." },
      { status: 500 },
    );
  }
}
