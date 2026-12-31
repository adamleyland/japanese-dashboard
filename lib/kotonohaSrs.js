const DAY_MS = 24 * 60 * 60 * 1000;

export function getKotonohaStorageKeys(userId) {
  const scope = userId || "local";
  return {
    vocab: `kotonoha_vocab_v1:${scope}`,
    journal: `kotonoha_journal_v1:${scope}`,
    dailyGoal: `kotonoha_daily_goal_v1:${scope}`,
  };
}

export function readLocalJson(key, fallback) {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function writeLocalJson(key, value) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export function readVocabDeck(userId) {
  const { vocab } = getKotonohaStorageKeys(userId);
  const list = readLocalJson(vocab, []);
  return Array.isArray(list) ? list : [];
}

export function saveVocabDeck(userId, cards) {
  const { vocab } = getKotonohaStorageKeys(userId);
  writeLocalJson(vocab, cards);
}

export function upsertVocabCard(userId, entry) {
  const deck = readVocabDeck(userId);
  const surface = String(entry?.word || entry?.reading || "").trim();
  if (!surface) return deck;

  const existingIndex = deck.findIndex(
    (card) => card.word === surface || (entry.reading && card.reading === entry.reading && card.word === surface),
  );

  const now = Date.now();
  if (existingIndex >= 0) {
    const updated = [...deck];
    updated[existingIndex] = {
      ...updated[existingIndex],
      reading: entry.reading || updated[existingIndex].reading,
      meaning: entry.meaning || updated[existingIndex].meaning,
      jlpt: entry.jlpt || updated[existingIndex].jlpt || "",
      contextSentence: entry.contextSentence || updated[existingIndex].contextSentence || "",
      updatedAt: now,
    };
    saveVocabDeck(userId, updated);
    return updated;
  }

  const nextCard = {
    id: `card_${now}_${Math.random().toString(36).slice(2, 7)}`,
    word: surface,
    reading: entry.reading || surface,
    meaning: entry.meaning || "",
    jlpt: entry.jlpt || "",
    contextSentence: entry.contextSentence || "",
    intervalDays: 0,
    ease: 2.5,
    reps: 0,
    dueAt: now,
    createdAt: now,
  };

  const nextDeck = [nextCard, ...deck].slice(0, 1000);
  saveVocabDeck(userId, nextDeck);
  return nextDeck;
}

export function removeVocabCard(userId, cardId) {
  const nextDeck = readVocabDeck(userId).filter((card) => card.id !== cardId);
  saveVocabDeck(userId, nextDeck);
  return nextDeck;
}

/**
 * SM-2 inspired spaced repetition review scheduler.
 * rating: "again" | "hard" | "good" | "easy"
 */
export function reviewVocabCard(userId, cardId, rating) {
  const now = Date.now();
  const deck = readVocabDeck(userId);
  const nextDeck = deck.map((card) => {
    if (card.id !== cardId) return card;

    let ease = Number(card.ease || 2.5);
    let reps = Number(card.reps || 0);
    let intervalDays = Number(card.intervalDays || 0);

    if (rating === "again") {
      reps = 0;
      intervalDays = 0;
      ease = Math.max(1.3, ease - 0.2);
      return {
        ...card,
        ease,
        reps,
        intervalDays,
        dueAt: now + 10 * 60 * 1000, // 10 minutes
        lastReviewedAt: now,
      };
    }

    if (rating === "hard") {
      ease = Math.max(1.3, ease - 0.12);
      intervalDays = reps === 0 ? 1 : Math.max(1, Math.round(intervalDays * 1.2));
      reps += 1;
    } else if (rating === "good") {
      intervalDays = reps === 0 ? 1 : reps === 1 ? 3 : Math.round(intervalDays * ease);
      reps += 1;
    } else if (rating === "easy") {
      ease = Math.min(3.0, ease + 0.15);
      intervalDays = reps === 0 ? 4 : Math.round(intervalDays * ease * 1.3);
      reps += 1;
    }

    return {
      ...card,
      ease,
      reps,
      intervalDays,
      dueAt: now + intervalDays * DAY_MS,
      lastReviewedAt: now,
    };
  });

  saveVocabDeck(userId, nextDeck);
  return nextDeck;
}

export function getDueVocabCards(deck = []) {
  const now = Date.now();
  return deck.filter((card) => Number(card.dueAt || 0) <= now);
}

import { mergeConjugatedSegments } from "./japaneseDeinflector";

export function segmentJapaneseText(text = "") {
  const source = String(text || "");
  if (!source) return [];

  let rawSegments;
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter("ja", { granularity: "word" });
    rawSegments = [...segmenter.segment(source)].map((part, index) => ({
      id: `${index}-${part.segment}`,
      text: part.segment,
      tappable:
        part.isWordLike &&
        /[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9faf]/.test(part.segment) &&
        !/^[。、！？「」『』（）・\s]+$/.test(part.segment),
    }));
  } else {
    rawSegments = source
      .split(/([\u3040-\u309f\u30a0-\u30ff\u4e00-\u9faf]+)/g)
      .filter(Boolean)
      .map((chunk, index) => ({
        id: `${index}-${chunk}`,
        text: chunk,
        tappable: /[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9faf]/.test(chunk),
      }));
  }

  return mergeConjugatedSegments(rawSegments);
}

export function readJournalEntries(userId) {
  const { journal } = getKotonohaStorageKeys(userId);
  const list = readLocalJson(journal, []);
  return Array.isArray(list) ? list : [];
}

export function addJournalEntry(userId, text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return readJournalEntries(userId);
  const entry = {
    id: `jr_${Date.now()}`,
    text: trimmed,
    chars: trimmed.replace(/\s+/g, "").length,
    createdAt: new Date().toISOString(),
  };
  const next = [entry, ...readJournalEntries(userId)].slice(0, 120);
  const { journal } = getKotonohaStorageKeys(userId);
  writeLocalJson(journal, next);
  return next;
}

export function readDailyGoalMinutes(userId) {
  const { dailyGoal } = getKotonohaStorageKeys(userId);
  const val = Number(readLocalJson(dailyGoal, 60));
  return Number.isFinite(val) && val >= 10 && val <= 480 ? val : 60;
}

export function saveDailyGoalMinutes(userId, minutes) {
  const { dailyGoal } = getKotonohaStorageKeys(userId);
  writeLocalJson(dailyGoal, minutes);
}
