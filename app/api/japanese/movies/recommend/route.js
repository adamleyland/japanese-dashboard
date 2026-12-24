import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const USER_AGENT = "KotonohaJapaneseTracker/1.0 (https://kotonoha.app)";

function optimizeImdbPoster(url) {
  const raw = String(url || "").trim();
  if (!raw) return "";
  return raw.replace(/\._V1_.*\.(jpg|jpeg|png|webp)$/i, "._V1_UX600_.$1");
}

function parseRuntimeMinutes(value) {
  if (Number.isFinite(Number(value)) && Number(value) > 0) {
    return Math.round(Number(value));
  }
  const match = String(value || "").match(/(\d+)\s*min/i);
  return match ? Number(match[1]) : null;
}

async function resolveImdbCandidate(titleEn, titleJa, year) {
  const queries = [titleEn, titleJa].filter(Boolean);
  for (const q of queries) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const res = await fetch(
        `https://v3.sg.media-imdb.com/suggestion/x/${encodeURIComponent(q)}.json`,
        {
          headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
          signal: controller.signal,
        },
      );
      if (!res.ok) continue;
      const data = await res.json().catch(() => ({}));
      const list = Array.isArray(data?.d) ? data.d : [];
      const moviesOnly = list.filter((item) => {
        if (!item?.id || !String(item.id).startsWith("tt")) return false;
        const qid = String(item.qid || item.q || "").toLowerCase();
        return !qid || qid.includes("movie") || qid.includes("feature") || qid.includes("short");
      });
      if (!moviesOnly.length) continue;

      // Prefer exact or near-year match
      const targetYear = Number(year) || 0;
      const best =
        (targetYear
          ? moviesOnly.find((item) => Math.abs(Number(item.y || 0) - targetYear) <= 1)
          : null) || moviesOnly[0];

      if (best?.id) {
        return {
          imdbId: String(best.id),
          posterUrl: optimizeImdbPoster(best.i?.imageUrl || ""),
          year: Number(best.y) || targetYear || null,
          cast: String(best.s || "").trim(),
        };
      }
    } catch {
      // try next query
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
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

async function fetchCinemetaLite(imdbId) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`https://v3-cinemeta.strem.io/meta/movie/${encodeURIComponent(imdbId)}.json`, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    const meta = json?.meta;
    if (!meta) return null;
    return {
      backdropUrl: String(meta.background || "").trim(),
      logoUrl: String(meta.logo || "").trim(),
      posterUrl: String(meta.poster || "").trim(),
      runtimeMinutes: parseRuntimeMinutes(meta.runtime),
      imdbRating: meta.imdbRating ? String(meta.imdbRating).trim() : "",
      genres: Array.isArray(meta.genres) ? meta.genres.filter(Boolean).slice(0, 4) : [],
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const FALLBACK_CURATED = [
  {
    titleEn: "Perfect Days",
    titleJa: "PERFECT DAYS",
    year: 2023,
    director: "Wim Wenders",
    directorJa: "ヴィム・ヴェンダース",
    genres: ["Drama"],
    reason: "A quiet, deeply moving Tokyo masterpiece",
    descriptionJa:
      "東京・渋谷で公共トイレの清掃員として働く平山は、カセットテープの音楽や古本、木漏れ日の写真にささやかな喜びを見出しながら穏やかな日々を送っている。そんな彼の変わらぬ日常に、思いがけない再会や小さな出来事が静かな波紋を広げていく。",
    descriptionEn:
      "Hirayama finds quiet contentment in his structured routine as a Tokyo toilet cleaner, savoring cassette tapes, paperback books, and sunlight through trees until unexpected encounters gently stir his past.",
  },
  {
    titleEn: "Monster",
    titleJa: "怪物",
    year: 2023,
    director: "Hirokazu Kore-eda",
    directorJa: "是枝裕和",
    genres: ["Drama", "Mystery"],
    reason: "Masterful multi-perspective Japanese drama",
    descriptionJa:
      "息子の異変に気づいたシングルマザーの早織は、学校でのいじめを疑い担任教師を問い詰めるが、学校側の噛み合わない対応に不信感を募らせていく。やがて母親、教師、そして子どもたちそれぞれの視点から語られることで、思いもよらない真実が浮かび上がる。",
    descriptionEn:
      "When her young son begins acting strangely, a devoted mother confronts his school over suspected abuse—only for the truth to shift dramatically as the story unfolds through three different perspectives.",
  },
  {
    titleEn: "Drive My Car",
    titleJa: "ドライブ・マイ・カー",
    year: 2021,
    director: "Ryusuke Hamaguchi",
    directorJa: "濱口竜介",
    genres: ["Drama"],
    reason: "Acclaimed contemporary Japanese cinema",
    descriptionJa:
      "愛する妻を突然失い、深い喪失感を抱えた演出家の家福は、広島の演劇祭で『ワーニャ伯父さん』の演出を手がけることになる。寡黙な専属ドライバーのみさきと赤いサーブで過ごす時間の中で、彼はこれまで向き合えずにいた妻の秘密と自分の心に向き合っていく。",
    descriptionEn:
      "Grieving the sudden loss of his wife, stage director Yusuke travels to Hiroshima for a theater residency where quiet drives with his reserved chauffeur gradually force him to confront unspoken truths.",
  },
  {
    titleEn: "Shoplifters",
    titleJa: "万引き家族",
    year: 2018,
    director: "Hirokazu Kore-eda",
    directorJa: "是枝裕和",
    genres: ["Drama", "Crime"],
    reason: "Essential modern Japanese family drama",
    descriptionJa:
      "東京の下町で年金と万引きを頼りに暮らす治と信代たち一家は、ある冬の日、団地の廊下で震えていた幼い少女ゆりを家に連れ帰る。貧しくも温かな絆で結ばれていた彼らだったが、ある事件をきっかけに隠されていた家族の秘密が次々と明らかになっていく。",
    descriptionEn:
      "Living on the fringes of Tokyo through petty theft, a tight-knit makeshift family takes in a neglected little girl—until an unexpected incident threatens to expose the secrets holding them together.",
  },
  {
    titleEn: "Departures",
    titleJa: "おくりびと",
    year: 2008,
    director: "Yojiro Takita",
    directorJa: "滝田洋二郎",
    genres: ["Drama"],
    reason: "Heartfelt classic about life and dignity",
    descriptionJa:
      "所属していたオーケストラの解散を機に、妻とともに故郷の山形へ戻ったチェロ奏者の大悟は、高収入の求人広告を見て「納棺師」の仕事に就く。最初は戸惑いながらも、遺族に寄り添い旅立ちを静かに見送る仕事に誇りと美しさを見出していく。",
    descriptionEn:
      "After his orchestra dissolves, an unemployed cellist returns to his hometown in Yamagata and unexpectedly takes a job preparing the deceased for burial, discovering quiet grace and purpose in the craft.",
  },
  {
    titleEn: "Tokyo Godfathers",
    titleJa: "東京ゴッドファーザーズ",
    year: 2003,
    director: "Satoshi Kon",
    directorJa: "今敏",
    genres: ["Animation", "Comedy", "Drama"],
    reason: "Beloved Satoshi Kon animated gem",
    descriptionJa:
      "クリスマスの夜、新宿で暮らすホームレスのギン、ハナ、ミユキの3人は、ゴミ捨て場で置き去りにされた赤ん坊を見つける。わずかな手がかりを頼りに母親を捜して真冬の東京を駆け回るうちに、3人は偶然と奇跡が重なり合う不思議な一夜を体験する。",
    descriptionEn:
      "On Christmas Eve in Tokyo, three homeless companions discover an abandoned newborn in the trash and embark on a chaotic, heartwarming search across the city to find the baby's parents.",
  },
  {
    titleEn: "Tampopo",
    titleJa: "タンポポ",
    year: 1985,
    director: "Juzo Itami",
    directorJa: "伊丹十三",
    genres: ["Comedy"],
    reason: "Joyful, iconic Japanese ramen western",
    descriptionJa:
      "さびれたラーメン屋を営む未亡人タンポポは、偶然店に立ち寄ったトラック運転手のゴローと出会い、究極の一杯を目指して修行を始める。個性豊かな仲間たちの力を借りながら、スープや麺の研究、ライバル店への偵察に奮闘する痛快なグルメ・コメディ。",
    descriptionEn:
      "A pair of truck drivers help a struggling widowed noodle-shop owner transform her humble diner into the ultimate ramen destination in a playful, food-obsessed Japanese comedy.",
  },
  {
    titleEn: "Your Name.",
    titleJa: "君の名は。",
    year: 2016,
    director: "Makoto Shinkai",
    directorJa: "新海誠",
    genres: ["Animation", "Romance", "Drama"],
    reason: "Stunning modern anime classic",
    descriptionJa:
      "山深い田舎町に暮らす女子高生の三葉と、東京で暮らす男子高生の瀧は、ある日突然、夢の中で互いの身体が入れ替わる不思議な体験を繰り返すようになる。メモを残し合いながら心を通わせていく2人だったが、やがて思いもよらない運命の真実に辿り着く。",
    descriptionEn:
      "A high school girl in rural Japan and a boy in Tokyo mysteriously begin swapping bodies in their dreams, forming a deep bond as they race to uncover a startling connection across time.",
  },
];

async function generateRecommendationsWithAI({ watched, watchlist, excludeTitles }) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return null;

  const model = process.env.OPENROUTER_MODEL || "google/gemini-2.5-flash";

  const watchedSummary = watched
    .slice(0, 25)
    .map((m) => {
      const bits = [m.titleEn || m.titleJa];
      if (m.titleJa && m.titleJa !== m.titleEn) bits.push(`(${m.titleJa})`);
      if (m.rating) bits.push(`${m.rating}/5★`);
      if (m.favorite) bits.push("FAVORITE");
      if (m.director) bits.push(`dir. ${m.director}`);
      return `- ${bits.join(" ")}`;
    })
    .join("\n");

  const watchlistSummary = watchlist
    .slice(0, 20)
    .map((m) => `- ${m.titleEn || m.titleJa}${m.titleJa && m.titleJa !== m.titleEn ? ` (${m.titleJa})` : ""}`)
    .join("\n");

  const excludeList = [...new Set(excludeTitles.filter(Boolean))].slice(0, 60).join(", ");

  const prompt = `You are a world-class Japanese cinema curator (like Letterboxd + Netflix Japan).
Recommend 10 real, critically acclaimed or deeply enjoyable JAPANESE movies (live-action and/or anime films) tailored to this viewer's taste.

User's Watched Films:
${watchedSummary || "(None yet — curate an irresistible, diverse starter selection of Japanese cinema!)"}

User's Want-to-Watch List:
${watchlistSummary || "(None yet)"}

DO NOT recommend any of these already-seen/excluded titles:
${excludeList || "(none)"}

Requirements for EACH of the 10 recommendations:
- Must be a real, well-known Japanese film with an IMDb listing.
- Mix great matches for their exact taste (same directors, mood, themes, era) with 2–3 exciting adjacent discoveries.
- "reason": Short, punchy 5–10 word personalized hook (e.g. "Because you loved Shoplifters" or "Quiet Tokyo mood like Perfect Days").
- "descriptionJa": Natural Netflix-style Japanese あらすじ (2–3 sentences) about the ACTUAL STORY & characters (spoiler-free; NO release date, director, or award boilerplate!).
- "descriptionEn": Crisp 2-sentence English plot synopsis (spoiler-free).
- "titleEn", "titleJa", "year" (number), "director", "directorJa", "genres" (array of 1-3 strings).

Return ONLY strict JSON:
{
  "recommendations": [
    {
      "titleEn": "...",
      "titleJa": "...",
      "year": 2023,
      "director": "...",
      "directorJa": "...",
      "genres": ["Drama"],
      "reason": "...",
      "descriptionJa": "...",
      "descriptionEn": "..."
    }
  ]
}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);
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
        temperature: 0.7,
        max_tokens: 2400,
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
    const parsed = JSON.parse(cleaned);
    return Array.isArray(parsed?.recommendations) ? parsed.recommendations : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const watched = Array.isArray(body?.watched) ? body.watched : [];
    const watchlist = Array.isArray(body?.watchlist) ? body.watchlist : [];
    const extraExcludeIds = Array.isArray(body?.excludeIds) ? body.excludeIds : [];

    const existingIds = new Set(
      [...watched, ...watchlist, ...extraExcludeIds.map((id) => ({ id }))]
        .map((m) => String(m?.imdbId || m?.id || "").trim())
        .filter(Boolean),
    );

    const excludeTitles = [...watched, ...watchlist]
      .flatMap((m) => [m?.titleEn, m?.titleJa])
      .filter(Boolean);

    const aiRecs = await generateRecommendationsWithAI({
      watched,
      watchlist,
      excludeTitles,
    });

    const rawCandidates = Array.isArray(aiRecs) && aiRecs.length ? aiRecs : FALLBACK_CURATED;

    const resolved = await Promise.all(
      rawCandidates.slice(0, 12).map(async (rec) => {
        const imdb = await resolveImdbCandidate(rec.titleEn, rec.titleJa, rec.year);
        if (!imdb?.imdbId || existingIds.has(imdb.imdbId)) return null;

        const [cinemeta, tmdbJa] = await Promise.all([
          fetchCinemetaLite(imdb.imdbId),
          fetchTmdbJapaneseMedia(imdb.imdbId),
        ]);
        return {
          id: imdb.imdbId,
          imdbId: imdb.imdbId,
          titleEn: String(rec.titleEn || "").trim(),
          titleJa: String(rec.titleJa || "").trim(),
          year: imdb.year || Number(rec.year) || null,
          director: String(rec.director || "").trim(),
          directorJa: String(rec.directorJa || "").trim(),
          genres: cinemeta?.genres?.length
            ? cinemeta.genres
            : Array.isArray(rec.genres)
              ? rec.genres.slice(0, 3)
              : [],
          runtimeMinutes: cinemeta?.runtimeMinutes || null,
          imdbRating: cinemeta?.imdbRating || "",
          cast: imdb.cast || "",
          reason: String(rec.reason || "Recommended for you").trim(),
          posterUrl: tmdbJa?.posterUrlJa || imdb.posterUrl || cinemeta?.posterUrl || "",
          backdropUrl: tmdbJa?.backdropUrlTmdb || cinemeta?.backdropUrl || `https://images.metahub.space/background/medium/${imdb.imdbId}/img`,
          logoUrl: cinemeta?.logoUrl || `https://images.metahub.space/logo/medium/${imdb.imdbId}/img`,
          logoUrlJa: tmdbJa?.logoUrlJa || "",
          descriptionJa: String(rec.descriptionJa || "").trim(),
          descriptionEn: String(rec.descriptionEn || "").trim(),
          metadataVersion: 3,
        };
      }),
    );

    // Deduplicate by imdbId
    const seen = new Set();
    const recommendations = [];
    for (const item of resolved) {
      if (!item || seen.has(item.imdbId)) continue;
      seen.add(item.imdbId);
      recommendations.push(item);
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
