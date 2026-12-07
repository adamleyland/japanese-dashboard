import { NextResponse } from "next/server";

const LOOKUP_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const lookupCache = new Map();

function normalizeJishoEntry(entry) {
  const primaryJapanese = entry?.japanese?.[0] || {};
  const word = primaryJapanese.word || primaryJapanese.reading || "";
  const reading = primaryJapanese.reading || primaryJapanese.word || "";
  const jlpt = Array.isArray(entry?.jlpt)
    ? entry.jlpt.map((level) => String(level).replace(/^jlpt-/i, "").toUpperCase())
    : [];
  const senses = (entry?.senses || []).slice(0, 4).map((sense) => ({
    definitions: (sense?.english_definitions || []).slice(0, 5),
    partsOfSpeech: (sense?.parts_of_speech || []).slice(0, 2),
  })).filter((sense) => sense.definitions.length > 0);

  return {
    slug: entry?.slug || word || reading,
    word,
    reading,
    isCommon: Boolean(entry?.is_common),
    jlpt,
    senses,
  };
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const rawWord = String(searchParams.get("word") || "").trim();
  const word = rawWord.slice(0, 40);

  if (!word) {
    return NextResponse.json({ error: "Missing word parameter." }, { status: 400 });
  }

  const cached = lookupCache.get(word);
  if (cached && Date.now() - cached.at < LOOKUP_CACHE_TTL_MS) {
    return NextResponse.json(cached.payload);
  }

  try {
    const response = await fetch(
      `https://jisho.org/api/v1/search/words?keyword=${encodeURIComponent(word)}`,
      {
        headers: {
          "User-Agent": "JapaneseDashboard/2.0",
        },
        signal: AbortSignal.timeout(7000),
      },
    );

    if (!response.ok) {
      return NextResponse.json(
        { error: "Dictionary lookup is temporarily unavailable.", entries: [] },
        { status: 502 },
      );
    }

    const data = await response.json();
    const entries = (data?.data || [])
      .slice(0, 4)
      .map(normalizeJishoEntry)
      .filter((entry) => entry.word || entry.reading);

    const payload = {
      query: word,
      primary: entries[0] || null,
      entries,
    };

    if (lookupCache.size > 500) {
      const oldestKey = lookupCache.keys().next().value;
      if (oldestKey) lookupCache.delete(oldestKey);
    }
    lookupCache.set(word, { at: Date.now(), payload });

    return NextResponse.json(payload);
  } catch {
    return NextResponse.json(
      { error: "Could not reach dictionary service.", entries: [] },
      { status: 502 },
    );
  }
}
