import { NextResponse } from "next/server";
import { deinflectJapanese } from "@/lib/japaneseDeinflector";

const LOOKUP_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const lookupCache = new Map();

function normalizeJishoEntry(entry) {
  const primaryJapanese = entry?.japanese?.[0] || {};
  const word = primaryJapanese.word || primaryJapanese.reading || "";
  const reading = primaryJapanese.reading || primaryJapanese.word || "";
  const jlpt = Array.isArray(entry?.jlpt)
    ? entry.jlpt.map((level) => String(level).replace(/^jlpt-/i, "").toUpperCase())
    : [];
  const senses = (entry?.senses || [])
    .slice(0, 4)
    .map((sense) => ({
      definitions: (sense?.english_definitions || []).slice(0, 5),
      partsOfSpeech: (sense?.parts_of_speech || []).slice(0, 2),
    }))
    .filter((sense) => sense.definitions.length > 0);

  return {
    slug: entry?.slug || word || reading,
    word,
    reading,
    isCommon: Boolean(entry?.is_common),
    jlpt,
    senses,
  };
}

function hasExactJishoMatch(entries, query) {
  return entries.some(
    (entry) => entry.word === query || entry.reading === query,
  );
}

async function lookupJapaneseNameOrTerm(word, context = "") {
  const openaiKey = process.env.OPENAI_API_KEY;
  const openrouterKey = process.env.OPENROUTER_API_KEY;
  if (!openaiKey && !openrouterKey) return null;

  const trimmedContext = String(context || "").trim().slice(0, 220);
  const prompt = `You are a Japanese dictionary & proper-name reading expert (JMnedict + JMdict).
The user tapped "${word}" while reading Japanese.${trimmedContext ? `\nContext sentence: "${trimmedContext}"` : ""}

Determine the most accurate reading in hiragana and meaning/name type in this context (person's surname, given name, full name, character name, place name, organization, or expression).
Return ONLY valid JSON:
{
  "word": "${word}",
  "reading": "hiragana reading (e.g. のぶよ or これえだ ひろかず)",
  "romaji": "romaji (e.g. Nobuyo)",
  "isName": true or false,
  "category": "e.g. Japanese given name (female), Japanese surname, Place name, Person name, Proper noun, or Word",
  "definitions": ["concise English explanation/gloss"],
  "otherReadings": ["optional 1-2 other common readings in hiragana if it's a name with multiple readings"]
}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const useOpenAI = Boolean(openaiKey);
    const url = useOpenAI
      ? "https://api.openai.com/v1/chat/completions"
      : "https://openrouter.ai/api/v1/chat/completions";
    const headers = useOpenAI
      ? {
          Authorization: `Bearer ${openaiKey}`,
          "Content-Type": "application/json",
        }
      : {
          Authorization: `Bearer ${openrouterKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": process.env.OPENROUTER_SITE_URL || "https://kotonoha.app",
          "X-Title": process.env.OPENROUTER_APP_NAME || "Kotonoha",
        };
    const body = useOpenAI
      ? {
          model: "gpt-4o-mini",
          temperature: 0.1,
          max_tokens: 260,
          response_format: { type: "json_object" },
          messages: [{ role: "user", content: prompt }],
        }
      : {
          model: process.env.OPENROUTER_MODEL || "google/gemini-2.5-flash",
          temperature: 0.1,
          max_tokens: 260,
          messages: [{ role: "user", content: prompt }],
        };

    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    const content = data?.choices?.[0]?.message?.content;
    if (!content) return null;
    const match = String(content).match(/\{[\s\S]*\}/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]);
    const reading = String(parsed?.reading || "").trim();
    const defs = Array.isArray(parsed?.definitions)
      ? parsed.definitions.map((d) => String(d || "").trim()).filter(Boolean)
      : [];
    if (!reading && !defs.length) return null;

    const otherReadings = Array.isArray(parsed?.otherReadings)
      ? parsed.otherReadings
          .map((r) => String(r || "").trim())
          .filter((r) => r && r !== reading)
          .slice(0, 3)
      : [];

    const category = String(parsed?.category || (parsed?.isName ? "Japanese name" : "Term")).trim();
    const romaji = String(parsed?.romaji || "").trim();

    const senses = [
      {
        partsOfSpeech: [category, ...(romaji ? [romaji] : [])],
        definitions: defs.length ? defs : [romaji || category],
      },
    ];

    if (otherReadings.length) {
      senses.push({
        partsOfSpeech: ["Other common readings"],
        definitions: [otherReadings.join("・")],
      });
    }

    return {
      slug: `name:${word}`,
      word: String(parsed?.word || word).trim(),
      reading: reading || word,
      isCommon: false,
      isName: Boolean(parsed?.isName),
      jlpt: [],
      senses,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function lookupJapanesePhraseOrGrammar(phrase, context = "") {
  const openaiKey = process.env.OPENAI_API_KEY;
  const openrouterKey = process.env.OPENROUTER_API_KEY;
  if (!openaiKey && !openrouterKey) return null;

  const trimmedContext = String(context || "").trim().slice(0, 320);
  const prompt = `You are an expert Japanese teacher & grammar/idiom dictionary helping an intermediate-to-advanced learner reading a Japanese book.
The user highlighted this Japanese phrase, grammar pattern, or clause: "${phrase}"${trimmedContext && trimmedContext !== phrase ? `\nFull surrounding context: "${trimmedContext}"` : ""}

Explain what this exact highlighted span means in this context, including its hiragana reading and concise grammar/nuance notes.
Return ONLY valid JSON:
{
  "word": "${phrase}",
  "reading": "natural hiragana reading of the highlighted span",
  "category": "e.g. Grammar pattern, Idiom, Expression, Verb phrase, Clause, or Sentence",
  "meaning": "clear, natural English meaning of this phrase in context",
  "grammarNotes": [
    "1-2 concise, practical points explaining the grammar structure, conjugation, or nuance (e.g. V-dict + わけにはいかない = cannot afford to / socially unable to)"
  ]
}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const useOpenAI = Boolean(openaiKey);
    const url = useOpenAI
      ? "https://api.openai.com/v1/chat/completions"
      : "https://openrouter.ai/api/v1/chat/completions";
    const headers = useOpenAI
      ? {
          Authorization: `Bearer ${openaiKey}`,
          "Content-Type": "application/json",
        }
      : {
          Authorization: `Bearer ${openrouterKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": process.env.OPENROUTER_SITE_URL || "https://kotonoha.app",
          "X-Title": process.env.OPENROUTER_APP_NAME || "Kotonoha",
        };
    const body = useOpenAI
      ? {
          model: "gpt-4o-mini",
          temperature: 0.15,
          max_tokens: 360,
          response_format: { type: "json_object" },
          messages: [{ role: "user", content: prompt }],
        }
      : {
          model: process.env.OPENROUTER_MODEL || "google/gemini-2.5-flash",
          temperature: 0.15,
          max_tokens: 360,
          messages: [{ role: "user", content: prompt }],
        };

    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    const content = data?.choices?.[0]?.message?.content;
    if (!content) return null;
    const match = String(content).match(/\{[\s\S]*\}/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]);
    const reading = String(parsed?.reading || "").trim();
    const meaning = String(parsed?.meaning || "").trim();
    const notes = Array.isArray(parsed?.grammarNotes)
      ? parsed.grammarNotes.map((n) => String(n || "").trim()).filter(Boolean).slice(0, 3)
      : [];
    if (!meaning && !notes.length) return null;

    const category = String(parsed?.category || "Phrase & Grammar").trim();
    const senses = [];
    if (meaning) {
      senses.push({
        partsOfSpeech: [category],
        definitions: [meaning],
      });
    }
    for (const note of notes) {
      senses.push({
        partsOfSpeech: ["Grammar & nuance"],
        definitions: [note],
      });
    }

    return {
      slug: `phrase:${phrase}`,
      word: String(parsed?.word || phrase).trim(),
      reading: reading || phrase,
      isCommon: false,
      isPhrase: true,
      jlpt: [],
      senses,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const rawWord = String(searchParams.get("word") || "").trim();
  const word = rawWord.slice(0, 140);
  const context = String(searchParams.get("context") || "").trim().slice(0, 320);
  const mode = String(searchParams.get("mode") || "").trim().toLowerCase();

  if (!word) {
    return NextResponse.json({ error: "Missing word parameter." }, { status: 400 });
  }

  const looksLikePhrase =
    mode === "phrase" ||
    word.length > 9 ||
    /[。、！？「」『』\s]/.test(word);

  // Cache key includes short context hash only when needed; exact dictionary words share cache
  const cacheKey = `${looksLikePhrase ? "p:" : ""}${word}::${context.slice(0, 48)}`;
  const cached = lookupCache.get(cacheKey) || (!looksLikePhrase ? lookupCache.get(word) : null);
  if (cached && Date.now() - cached.at < LOOKUP_CACHE_TTL_MS) {
    return NextResponse.json(cached.payload);
  }

  try {
    let entries = [];
    let matchedCandidate = null;
    const candidates = looksLikePhrase ? [{ term: word, reasons: [] }] : deinflectJapanese(word);
    const candidateTerms = candidates.map((c) => c.term);

    const fetchJisho = async (keyword) => {
      try {
        const response = await fetch(
          `https://jisho.org/api/v1/search/words?keyword=${encodeURIComponent(keyword)}`,
          {
            headers: {
              "User-Agent": "JapaneseDashboard/2.0",
            },
            signal: AbortSignal.timeout(5500),
          },
        );
        if (!response.ok) return [];
        const data = await response.json();
        return (data?.data || [])
          .slice(0, 4)
          .map(normalizeJishoEntry)
          .filter((entry) => entry.word || entry.reading);
      } catch {
        return [];
      }
    };

    if (looksLikePhrase) {
      // For highlighted phrases / grammar patterns / sentences, explain directly in context!
      // Also grab Jisho if it's a short expression (<= 10 chars) as a secondary reference.
      const [phraseEntry, jishoEntries] = await Promise.all([
        lookupJapanesePhraseOrGrammar(word, context),
        word.length <= 10 ? fetchJisho(word) : Promise.resolve([]),
      ]);
      if (phraseEntry) {
        entries = [phraseEntry, ...jishoEntries.slice(0, 2)];
      } else {
        entries = jishoEntries;
      }

      const payload = {
        query: word,
        isPhrase: true,
        deinflectedFrom: null,
        inflectionReasons: [],
        primary: entries[0] || null,
        entries,
      };

      if (lookupCache.size > 500) {
        const oldestKey = lookupCache.keys().next().value;
        if (oldestKey) lookupCache.delete(oldestKey);
      }
      lookupCache.set(cacheKey, { at: Date.now(), payload });
      return NextResponse.json(payload);
    }

    entries = await fetchJisho(word);
    let exactMatch = hasExactJishoMatch(entries, word);

    // If the surface form is a conjugated verb/adjective without an exact Jisho entry,
    // try deinflected dictionary base forms (e.g. 食べさせられなかった -> 食べる)!
    if (!exactMatch && candidates.length > 1) {
      for (const candidate of candidates.slice(1, 5)) {
        const candidateEntries = await fetchJisho(candidate.term);
        if (hasExactJishoMatch(candidateEntries, candidate.term)) {
          entries = candidateEntries;
          exactMatch = true;
          matchedCandidate = candidate;
          break;
        }
        if (!entries.length && candidateEntries.length) {
          entries = candidateEntries;
          matchedCandidate = candidate;
        }
      }
    }

    // If Jisho still matched a conjugated lemma directly via its own parser, capture the deinflection reason
    if (!matchedCandidate && entries[0] && entries[0].word !== word && entries[0].reading !== word) {
      const found = candidates.find(
        (c) => c.term === entries[0].word || c.term === entries[0].reading,
      );
      if (found) matchedCandidate = found;
    }

    // If Jisho has no exact match (very common for Japanese names, character names, places, etc.),
    // resolve reading & meaning via context-aware name/term lookup!
    if (!exactMatch && !candidateTerms.some((term) => hasExactJishoMatch(entries, term))) {
      const nameEntry = await lookupJapaneseNameOrTerm(word, context);
      if (nameEntry) {
        entries = [nameEntry, ...entries.slice(0, 3)];
      }
    }

    const payload = {
      query: word,
      deinflectedFrom: matchedCandidate && matchedCandidate.term !== word ? word : null,
      inflectionReasons: matchedCandidate?.reasons || [],
      primary: entries[0] || null,
      entries,
    };

    if (lookupCache.size > 500) {
      const oldestKey = lookupCache.keys().next().value;
      if (oldestKey) lookupCache.delete(oldestKey);
    }
    lookupCache.set(exactMatch ? word : cacheKey, { at: Date.now(), payload });

    return NextResponse.json(payload);
  } catch {
    return NextResponse.json(
      { error: "Could not reach dictionary service.", entries: [] },
      { status: 502 },
    );
  }
}
