import { NextResponse } from "next/server";
import rakutenImageUtils from "@/lib/rakutenImage";
import { getRequestUser } from "@/lib/requestAuth";
import {
  buildLingQApiHeaders,
  buildLingQLessonUrl,
  getLingQApiToken,
} from "@/lib/reading/lingq";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const { getHighResRakutenImage } = rakutenImageUtils;

const LESSON_CACHE_TTL_MS = 10 * 60 * 1000;
const lessonCache = new Map();

function stripHtmlTags(raw = "") {
  return String(raw || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .trim();
}

function joinJapaneseTokens(tokens = []) {
  if (!Array.isArray(tokens)) return "";
  let out = "";
  for (const token of tokens) {
    const piece =
      typeof token === "string"
        ? token
        : String(token?.text ?? token?.cleanText ?? token?.clean_text ?? token?.word ?? "");
    if (!piece) continue;
    out += piece;
  }
  return out.trim();
}

function extractParagraphsFromPayload(payload) {
  if (!payload || typeof payload !== "object") return [];

  // 1. v3 /simple/ or lesson payload with tokenizedText
  if (Array.isArray(payload.tokenizedText) && payload.tokenizedText.length) {
    const paragraphs = [];
    for (const para of payload.tokenizedText) {
      if (typeof para === "string") {
        const cleaned = stripHtmlTags(para);
        if (cleaned) paragraphs.push(cleaned);
        continue;
      }
      if (Array.isArray(para)) {
        const parts = para
          .map((item) => {
            if (typeof item === "string") return item;
            if (Array.isArray(item)) return joinJapaneseTokens(item);
            if (Array.isArray(item?.tokens)) return joinJapaneseTokens(item.tokens);
            return String(item?.cleanText ?? item?.clean_text ?? item?.text ?? "");
          })
          .filter(Boolean);
        const joined = stripHtmlTags(parts.join(""));
        if (joined) paragraphs.push(joined);
        continue;
      }
      if (para && typeof para === "object") {
        const text = Array.isArray(para.sentences)
          ? para.sentences
              .map((s) =>
                typeof s === "string"
                  ? s
                  : String(s?.cleanText ?? s?.clean_text ?? s?.text ?? joinJapaneseTokens(s?.tokens)),
              )
              .filter(Boolean)
              .join("")
          : String(para.cleanText ?? para.clean_text ?? para.text ?? "");
        const cleaned = stripHtmlTags(text);
        if (cleaned) paragraphs.push(cleaned);
      }
    }
    if (paragraphs.length) return paragraphs;
  }

  // 2. v3 /editor/?accessor=paragraphs or paragraphs array
  const rawParagraphs = Array.isArray(payload.paragraphs)
    ? payload.paragraphs
    : Array.isArray(payload.results) && payload.results[0]?.sentences
      ? payload.results
      : null;

  if (rawParagraphs && rawParagraphs.length) {
    const paragraphs = [];
    for (const para of rawParagraphs) {
      if (typeof para === "string") {
        const cleaned = stripHtmlTags(para);
        if (cleaned) paragraphs.push(cleaned);
        continue;
      }
      if (Array.isArray(para?.sentences)) {
        const joined = para.sentences
          .map((s) =>
            typeof s === "string"
              ? s
              : String(s?.cleanText ?? s?.clean_text ?? s?.text ?? joinJapaneseTokens(s?.tokens)),
          )
          .filter(Boolean)
          .join("");
        const cleaned = stripHtmlTags(joined);
        if (cleaned) paragraphs.push(cleaned);
        continue;
      }
      const text = String(para?.cleanText ?? para?.clean_text ?? para?.text ?? "");
      const cleaned = stripHtmlTags(text);
      if (cleaned) paragraphs.push(cleaned);
    }
    if (paragraphs.length) return paragraphs;
  }

  // 3. Flat sentences array
  if (Array.isArray(payload.sentences) && payload.sentences.length) {
    const byPara = new Map();
    payload.sentences.forEach((s, idx) => {
      const pIdx = Number.isInteger(s?.paragraphIndex)
        ? s.paragraphIndex
        : Number.isInteger(s?.paragraph)
          ? s.paragraph
          : Math.floor(idx / 3);
      const text =
        typeof s === "string"
          ? s
          : String(s?.cleanText ?? s?.clean_text ?? s?.text ?? joinJapaneseTokens(s?.tokens));
      if (!text) return;
      const list = byPara.get(pIdx) || [];
      list.push(text);
      byPara.set(pIdx, list);
    });
    const paragraphs = [...byPara.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, list]) => stripHtmlTags(list.join("")))
      .filter(Boolean);
    if (paragraphs.length) return paragraphs;
  }

  // 4. Plain text field (v2 or v3 fallback)
  const rawText =
    payload.text ||
    payload.originalText ||
    payload.original_text ||
    payload.content ||
    payload.lesson?.text ||
    "";
  if (typeof rawText === "string" && rawText.trim()) {
    return stripHtmlTags(rawText)
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  return [];
}

async function fetchJson(url, headers) {
  const response = await fetch(url, {
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  const payload = await response.json().catch(() => null);
  return { response, payload };
}

async function fetchLessonParagraphs(lessonId, headers) {
  const endpoints = [
    `https://www.lingq.com/api/v3/ja/lessons/${lessonId}/simple/`,
    `https://www.lingq.com/api/v3/ja/lessons/${lessonId}/editor/?accessor=paragraphs`,
    `https://www.lingq.com/api/v3/ja/lessons/${lessonId}/`,
    `https://www.lingq.com/api/v2/ja/lessons/${lessonId}/`,
  ];

  let lastStatus = 502;
  let lessonMeta = null;

  for (const url of endpoints) {
    try {
      const { response, payload } = await fetchJson(url, headers);
      lastStatus = response.status;
      if (!response.ok || !payload) continue;
      if (!lessonMeta && (payload.title || payload.collectionId || payload.collection_id)) {
        lessonMeta = payload;
      }
      const paragraphs = extractParagraphsFromPayload(payload);
      if (paragraphs.length > 0) {
        return { ok: true, paragraphs, lessonMeta: payload };
      }
    } catch {
      // Try next endpoint
    }
  }

  return { ok: false, status: lastStatus, paragraphs: [], lessonMeta };
}

export async function GET(request) {
  const { user, error } = await getRequestUser(request);
  if (error || !user) {
    return NextResponse.json({ error: "Sign in to read LingQ lessons." }, { status: 401 });
  }

  const token = getLingQApiToken();
  if (!token) {
    return NextResponse.json({
      configured: false,
      error: "Add LINGQ_API_KEY to enable the in-app LingQ reader.",
    });
  }

  const searchParams = new URL(request.url).searchParams;
  const requestedLessonId = Number(searchParams.get("lessonId") || 0);
  const requestedCollectionId = Number(searchParams.get("collectionId") || 0);
  const forceFresh = searchParams.get("fresh") === "1";

  const headers = buildLingQApiHeaders();

  try {
    let lessonId = Number.isFinite(requestedLessonId) && requestedLessonId > 0 ? Math.round(requestedLessonId) : 0;
    let collectionId = Number.isFinite(requestedCollectionId) && requestedCollectionId > 0 ? Math.round(requestedCollectionId) : 0;
    let recentLesson = null;

    if (!lessonId) {
      const { response: recentRes, payload: recentPayload } = await fetchJson(
        "https://www.lingq.com/api/v2/ja/lessons/recent/?page_size=1&groupBy=collection&page=1",
        headers,
      );
      if (!recentRes.ok) {
        return NextResponse.json(
          {
            configured: true,
            error:
              recentRes.status === 401
                ? "LingQ rejected LINGQ_API_KEY. Generate a fresh key in LingQ settings."
                : "Could not fetch your latest LingQ lesson.",
          },
          { status: recentRes.status || 502 },
        );
      }
      recentLesson = recentPayload?.results?.[0] ?? null;
      lessonId = Number(recentLesson?.contentId || recentLesson?.id || 0);
      collectionId = Number(recentLesson?.collectionId || collectionId || 0);
    }

    if (!lessonId) {
      return NextResponse.json(
        { configured: true, error: "No recent Japanese lesson found in your LingQ account." },
        { status: 404 },
      );
    }

    const cacheKey = `${user.id}:${lessonId}`;
    const cached = !forceFresh ? lessonCache.get(cacheKey) : null;
    if (cached && Date.now() - cached.cachedAt < LESSON_CACHE_TTL_MS) {
      return NextResponse.json(cached.data);
    }

    const lessonResult = await fetchLessonParagraphs(lessonId, headers);
    if (!lessonResult.ok || !lessonResult.paragraphs.length) {
      return NextResponse.json(
        {
          configured: true,
          error: "Could not load the text for this LingQ lesson right now.",
        },
        { status: lessonResult.status || 502 },
      );
    }

    const resolvedCollectionId =
      collectionId ||
      Number(
        lessonResult.lessonMeta?.collectionId ||
          lessonResult.lessonMeta?.collection_id ||
          lessonResult.lessonMeta?.collection?.id ||
          0,
      );

    let collection = null;
    if (resolvedCollectionId) {
      const { response: colRes, payload: colPayload } = await fetchJson(
        `https://www.lingq.com/api/v2/ja/collections/${resolvedCollectionId}/`,
        headers,
      ).catch(() => ({ response: { ok: false }, payload: null }));
      if (colRes.ok && colPayload) {
        collection = colPayload;
      }
    }

    const rawLessons = Array.isArray(collection?.lessons) ? collection.lessons : [];
    const chapters = rawLessons
      .map((item) => ({
        id: Number(item?.id || item?.contentId || 0),
        title: String(item?.title || "").trim(),
      }))
      .filter((item) => item.id > 0);

    const chapterIdx = chapters.findIndex((c) => c.id === lessonId);
    const prevLessonId = chapterIdx > 0 ? chapters[chapterIdx - 1].id : null;
    const nextLessonId = chapterIdx >= 0 && chapterIdx < chapters.length - 1 ? chapters[chapterIdx + 1].id : null;

    const chapterTitle =
      (chapterIdx >= 0 && chapters[chapterIdx]?.title) ||
      lessonResult.lessonMeta?.title ||
      recentLesson?.title ||
      "Current Chapter";

    const data = {
      configured: true,
      lessonId,
      collectionId: resolvedCollectionId || null,
      bookTitle: collection?.title || lessonResult.lessonMeta?.collectionTitle || "LingQ Book",
      chapterTitle,
      bookImage: getHighResRakutenImage(collection?.imageUrl ?? lessonResult.lessonMeta?.imageUrl ?? null),
      lessonUrl: buildLingQLessonUrl({
        lessonId,
        language: "ja",
        displayLanguage: "en",
        lessonUrl: recentLesson?.url ?? recentLesson?.lessonUrl ?? null,
      }),
      paragraphs: lessonResult.paragraphs,
      prevLessonId,
      nextLessonId,
      chapterNumber: chapterIdx >= 0 ? chapterIdx + 1 : null,
      totalChapters: chapters.length || null,
      chapters: chapters.slice(0, 200),
      fetchedAt: new Date().toISOString(),
    };

    lessonCache.set(cacheKey, { cachedAt: Date.now(), data });
    if (lessonCache.size > 40) {
      const oldestKey = lessonCache.keys().next().value;
      if (oldestKey) lessonCache.delete(oldestKey);
    }

    return NextResponse.json(data);
  } catch {
    return NextResponse.json(
      { configured: true, error: "Could not reach LingQ right now. Please try again." },
      { status: 502 },
    );
  }
}
