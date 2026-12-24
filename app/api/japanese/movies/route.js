import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const USER_AGENT = "KotonohaJapaneseTracker/1.0 (https://kotonoha.app)";

function optimizeImdbPoster(url) {
  const raw = String(url || "").trim();
  if (!raw) return "";
  // Request a crisp 600px wide portrait poster from Amazon's image CDN
  return raw.replace(/\._V1_.*\.(jpg|jpeg|png|webp)$/i, "._V1_UX600_.$1");
}

function isMovieSuggestion(item) {
  if (!item?.id || !String(item.id).startsWith("tt")) return false;
  const qid = String(item.qid || item.q || "").toLowerCase();
  if (!qid) return true;
  if (qid.includes("tvseries") || qid.includes("tvminiseries") || qid.includes("tvepisode") || qid.includes("videogame")) {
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

async function fetchWikidataByImdbId(imdbId) {
  if (!/^tt\d+$/i.test(String(imdbId || ""))) return null;
  const sparql = `SELECT ?item ?jaTitle ?enTitle ?jaArticle ?enArticle ?runtime
    (GROUP_CONCAT(DISTINCT ?directorEn; separator=", ") AS ?directorsEn)
    (GROUP_CONCAT(DISTINCT ?directorJa; separator="・") AS ?directorsJa)
    (GROUP_CONCAT(DISTINCT ?genreEn; separator=", ") AS ?genresEn)
    WHERE {
      ?item wdt:P345 "${imdbId}" .
      OPTIONAL { ?item rdfs:label ?jaTitle FILTER(LANG(?jaTitle)="ja") }
      OPTIONAL { ?item rdfs:label ?enTitle FILTER(LANG(?enTitle)="en") }
      OPTIONAL { ?item wdt:P2047 ?runtime . }
      OPTIONAL { ?jaArticle schema:about ?item ; schema:isPartOf <https://ja.wikipedia.org/> . }
      OPTIONAL { ?enArticle schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> . }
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
    GROUP BY ?item ?jaTitle ?enTitle ?jaArticle ?enArticle ?runtime
    LIMIT 1`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);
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
      enArticleUrl: b.enArticle?.value || "",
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

async function fetchWikiSummary(articleUrl, lang) {
  if (!articleUrl || !articleUrl.includes("/wiki/")) return "";
  const slug = articleUrl.split("/wiki/")[1];
  if (!slug) return "";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${slug}`, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) return "";
    const data = await res.json().catch(() => null);
    return String(data?.extract || "").trim();
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

async function enrichMissingWithOpenRouter({ titleEn, titleJa, year, director, descriptionEn, descriptionJa }) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return null;
  if (titleJa && descriptionJa && descriptionEn) return null;

  const model = process.env.OPENROUTER_MODEL || "google/gemini-2.5-flash";
  const prompt = `Provide accurate, spoiler-free film metadata as strict JSON for the movie "${titleEn || titleJa}" (${year || "unknown year"}${director ? `, directed by ${director}` : ""}).
Existing info:
- titleEn: ${titleEn || ""}
- titleJa: ${titleJa || ""}
- descriptionEn: ${descriptionEn ? "(already present)" : "(missing)"}
- descriptionJa: ${descriptionJa ? "(already present)" : "(missing)"}

Return ONLY valid JSON with keys:
{
  "titleJa": "Official Japanese title in Japanese script",
  "titleEn": "Official English title",
  "directorJa": "Director name in Japanese if known, else empty string",
  "descriptionJa": "2-3 natural Japanese sentences describing the film's premise (spoiler-free)",
  "descriptionEn": "2-3 natural English sentences describing the film's premise (spoiler-free)"
}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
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
        temperature: 0.2,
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

      const wiki = await fetchWikidataByImdbId(imdbId);
      const [descriptionJaRaw, descriptionEnRaw] = await Promise.all([
        wiki?.jaArticleUrl ? fetchWikiSummary(wiki.jaArticleUrl, "ja") : Promise.resolve(""),
        wiki?.enArticleUrl ? fetchWikiSummary(wiki.enArticleUrl, "en") : Promise.resolve(""),
      ]);

      let titleJa = wiki?.jaTitle || "";
      let titleEn = wiki?.enTitle || fallbackTitle;
      let director = wiki?.director || "";
      let directorJa = wiki?.directorJa || "";
      let descriptionJa = descriptionJaRaw;
      let descriptionEn = descriptionEnRaw;

      if (!titleJa || !descriptionJa || !descriptionEn) {
        const ai = await enrichMissingWithOpenRouter({
          titleEn,
          titleJa,
          year: fallbackYear,
          director,
          descriptionEn,
          descriptionJa,
        });
        if (ai) {
          if (!titleJa && ai.titleJa) titleJa = String(ai.titleJa).trim();
          if (!titleEn && ai.titleEn) titleEn = String(ai.titleEn).trim();
          if (!directorJa && ai.directorJa) directorJa = String(ai.directorJa).trim();
          if (!descriptionJa && ai.descriptionJa) descriptionJa = String(ai.descriptionJa).trim();
          if (!descriptionEn && ai.descriptionEn) descriptionEn = String(ai.descriptionEn).trim();
        }
      }

      return NextResponse.json({
        ok: true,
        movie: {
          id: imdbId,
          imdbId,
          titleEn: titleEn || fallbackTitle || titleJa,
          titleJa: titleJa || "",
          year: fallbackYear,
          director,
          directorJa,
          runtimeMinutes: wiki?.runtimeMinutes || null,
          genres: Array.isArray(wiki?.genres) ? wiki.genres : [],
          cast: fallbackCast,
          posterUrl: fallbackPoster,
          descriptionJa,
          descriptionEn,
        },
      });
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
