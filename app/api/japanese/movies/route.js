import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const USER_AGENT = "KotonohaJapaneseTracker/1.0 (https://kotonoha.app)";
const DETAIL_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DETAIL_CACHE_MAX = 500;
const movieDetailCache = new Map();
const inflightDetailRequests = new Map();

function readServerDetailCache(imdbId) {
  const entry = movieDetailCache.get(imdbId);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > DETAIL_CACHE_TTL_MS) {
    movieDetailCache.delete(imdbId);
    return null;
  }
  return entry.movie;
}

function writeServerDetailCache(imdbId, movie) {
  if (!imdbId || !movie?.descriptionJa) return;
  if (movieDetailCache.size >= DETAIL_CACHE_MAX) {
    const oldestKey = movieDetailCache.keys().next().value;
    if (oldestKey) movieDetailCache.delete(oldestKey);
  }
  movieDetailCache.set(imdbId, { movie, cachedAt: Date.now() });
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

async function fetchTmdbJapaneseMedia(imdbId) {
  const apiKey = process.env.TMDB_API_KEY;
  if (!apiKey || !/^tt\d+$/i.test(String(imdbId || ""))) {
    return { logoUrlJa: "", posterUrlJa: "", backdropUrlTmdb: "" };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const findRes = await fetch(
      `https://api.themoviedb.org/3/find/${encodeURIComponent(imdbId)}?api_key=${encodeURIComponent(apiKey)}&external_source=imdb_id`,
      { signal: controller.signal },
    );
    if (!findRes.ok) return { logoUrlJa: "", posterUrlJa: "", backdropUrlTmdb: "" };
    const findData = await findRes.json().catch(() => null);
    const match = findData?.movie_results?.[0];
    const tmdbId = match?.id;
    if (!tmdbId) return { logoUrlJa: "", posterUrlJa: "", backdropUrlTmdb: "" };

    const imgRes = await fetch(
      `https://api.themoviedb.org/3/movie/${tmdbId}/images?api_key=${encodeURIComponent(apiKey)}&include_image_language=ja,null`,
      { signal: controller.signal },
    );
    const imgData = imgRes.ok ? await imgRes.json().catch(() => null) : null;
    const jaLogo = Array.isArray(imgData?.logos)
      ? imgData.logos.find((l) => l?.iso_639_1 === "ja" && l?.file_path)
      : null;
    const jaPoster = Array.isArray(imgData?.posters)
      ? imgData.posters.find((p) => p?.iso_639_1 === "ja" && p?.file_path)
      : null;
    const backdropPath =
      (Array.isArray(imgData?.backdrops) ? imgData.backdrops.find((b) => b?.file_path)?.file_path : null) ||
      match?.backdrop_path ||
      "";

    return {
      logoUrlJa: jaLogo?.file_path ? `https://image.tmdb.org/t/p/w500${jaLogo.file_path}` : "",
      posterUrlJa: jaPoster?.file_path ? `https://image.tmdb.org/t/p/w500${jaPoster.file_path}` : "",
      backdropUrlTmdb: backdropPath ? `https://image.tmdb.org/t/p/w1280${backdropPath}` : "",
    };
  } catch {
    return { logoUrlJa: "", posterUrlJa: "", backdropUrlTmdb: "" };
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

async function fetchWikidataByImdbId(imdbId) {
  if (!/^tt\d+$/i.test(String(imdbId || ""))) return null;
  const sparql = `SELECT ?item ?jaTitle ?enTitle ?jaArticle ?runtime
    (GROUP_CONCAT(DISTINCT ?directorEn; separator=", ") AS ?directorsEn)
    (GROUP_CONCAT(DISTINCT ?directorJa; separator="・") AS ?directorsJa)
    (GROUP_CONCAT(DISTINCT ?genreEn; separator=", ") AS ?genresEn)
    WHERE {
      ?item wdt:P345 "${imdbId}" .
      OPTIONAL { ?item rdfs:label ?jaTitle FILTER(LANG(?jaTitle)="ja") }
      OPTIONAL { ?item rdfs:label ?enTitle FILTER(LANG(?enTitle)="en") }
      OPTIONAL { ?item wdt:P2047 ?runtime . }
      OPTIONAL { ?jaArticle schema:about ?item ; schema:isPartOf <https://ja.wikipedia.org/> . }
      OPTIONAL {
        ?item wdt:P57 ?director .
        OPTIONAL { ?director rdfs:label ?directorEn FILTER(LANG(?directorEn)="en") }
        OPTIONAL { ?director rdfs:label ?directorJa FILTER(LANG(?directorJa)="ja") }
      }
      OPTIONAL {
        ?item wdt:P136 ?genre .
        ?genre rdfs:label ?genreEn FILTER(LANG(?genreEn)="en")
      }
    }
    GROUP BY ?item ?jaTitle ?enTitle ?jaArticle ?runtime
    LIMIT 1`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(
      `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`,
      {
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "application/sparql-results+json",
        },
        signal: controller.signal,
      },
    );
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    const b = json?.results?.bindings?.[0];
    if (!b) return null;
    return {
      jaTitle: b.jaTitle?.value || "",
      enTitle: b.enTitle?.value || "",
      jaArticleUrl: b.jaArticle?.value || "",
      runtimeMinutes: Number.isFinite(Number(b.runtime?.value)) ? Math.round(Number(b.runtime.value)) : null,
      director: b.directorsEn?.value || "",
      directorJa: b.directorsJa?.value || "",
      genres: (b.genresEn?.value || "")
        .split(",")
        .map((g) => g.trim())
        .filter(Boolean)
        .slice(0, 4),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function generateBilingualPlotSynopsis({ titleEn, titleJa, year, director, descriptionEn }) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return null;

  const model = process.env.OPENROUTER_MODEL || "google/gemini-2.5-flash";
  const prompt = `You are writing Netflix / Filmarks style movie synopses for a film diary app.
Movie: "${titleEn || titleJa}"${titleJa ? ` (Japanese title: ${titleJa})` : ""} (${year || "unknown year"}${director ? `, dir. ${director}` : ""})
${descriptionEn ? `English plot reference: ${descriptionEn}` : ""}

Requirements:
- "descriptionJa": Write a compelling, natural Japanese あらすじ (3–4 sentences) describing the ACTUAL STORY, main characters, setting, and premise (spoiler-free). DO NOT mention the release date, director name, box office, or awards! Write it like Netflix Japan or Filmarks.
- "descriptionEn": Write a compelling 2–3 sentence English story synopsis (spoiler-free), purely about the story/characters (no release date or award trivia).
- "titleJa": Official Japanese title of the film.
- "titleEn": Official English title of the film.
- "directorJa": Director's name in Japanese (kanji/katakana) if known, else "".

Return ONLY strict valid JSON with keys: titleJa, titleEn, directorJa, descriptionJa, descriptionEn.`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9500);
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
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: prompt }],
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    const content = data?.choices?.[0]?.message?.content;
    if (!content) return null;
    const cleaned = String(content).replace(/^```json\s*|\s*```$/g, "").trim();
    return JSON.parse(cleaned);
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

      const cached = readServerDetailCache(imdbId);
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

      let task = inflightDetailRequests.get(imdbId);
      if (!task) {
        task = (async () => {
          const [cinemeta, wiki, tmdbJa] = await Promise.all([
            fetchCinemetaByImdbId(imdbId),
            fetchWikidataByImdbId(imdbId),
            fetchTmdbJapaneseMedia(imdbId),
          ]);

          let titleEn = cinemeta?.titleEn || wiki?.enTitle || fallbackTitle;
          let titleJa = wiki?.jaTitle || "";
          let director = cinemeta?.director || wiki?.director || "";
          let directorJa = wiki?.directorJa || "";
          let descriptionEn = cinemeta?.descriptionEn || "";
          let descriptionJa = "";
          const year = cinemeta?.year || fallbackYear;

          const ai = await generateBilingualPlotSynopsis({
            titleEn,
            titleJa,
            year,
            director,
            descriptionEn,
          });

          if (ai) {
            if (!titleJa && ai.titleJa) titleJa = String(ai.titleJa).trim();
            if (!titleEn && ai.titleEn) titleEn = String(ai.titleEn).trim();
            if (!directorJa && ai.directorJa) directorJa = String(ai.directorJa).trim();
            if (ai.descriptionJa) descriptionJa = String(ai.descriptionJa).trim();
            if (!descriptionEn && ai.descriptionEn) descriptionEn = String(ai.descriptionEn).trim();
          }

          const movie = {
            id: imdbId,
            imdbId,
            titleEn: titleEn || fallbackTitle || titleJa,
            titleJa: titleJa || "",
            year,
            director,
            directorJa,
            runtimeMinutes: cinemeta?.runtimeMinutes || wiki?.runtimeMinutes || null,
            imdbRating: cinemeta?.imdbRating || "",
            genres: cinemeta?.genres?.length ? cinemeta.genres : wiki?.genres || [],
            cast: cinemeta?.cast || fallbackCast,
            posterUrl: tmdbJa?.posterUrlJa || fallbackPoster || cinemeta?.posterUrl || "",
            backdropUrl: tmdbJa?.backdropUrlTmdb || cinemeta?.backdropUrl || `https://images.metahub.space/background/medium/${imdbId}/img`,
            logoUrl: cinemeta?.logoUrl || `https://images.metahub.space/logo/medium/${imdbId}/img`,
            logoUrlJa: tmdbJa?.logoUrlJa || "",
            descriptionJa,
            descriptionEn,
            metadataVersion: 3,
          };

          writeServerDetailCache(imdbId, movie);
          return movie;
        })().finally(() => {
          inflightDetailRequests.delete(imdbId);
        });

        inflightDetailRequests.set(imdbId, task);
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
