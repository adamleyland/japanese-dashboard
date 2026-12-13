// Lightweight FSRS-inspired Spaced Repetition & Retrieval-Speed Scheduler for KaitenKotoba + Kotonoha
// Tracks per-word stability (days), difficulty (1..10), dueAt (ms), reps, lapses, and recall speed (avgMs).
// Based on FSRS-4.5 forgetting curve: R(t, S) = (1 + t / (9 * S))^-1

const DAY_MS = 24 * 60 * 60 * 1000;
export const KAITEN_MASTERY_STREAK = 3;

export function getRetrievability(card, now = Date.now()) {
  if (!card || !card.s || !card.last) return 0;
  const elapsedDays = Math.max(0, (now - card.last) / DAY_MS);
  return Math.pow(1 + elapsedDays / (9 * Math.max(0.002, card.s)), -1);
}

export function updateFsrsCard(prevCard, { correct, responseMs = 4500, usedHint = false, now = Date.now() }) {
  const prev = prevCard || { s: 0, d: 5.2, reps: 0, lapses: 0, last: now, due: now, avgMs: responseMs };
  const clampedMs = Math.max(400, Math.min(25000, Number(responseMs) || 4500));
  const avgMs = prev.reps > 0 ? Math.round(prev.avgMs * 0.7 + clampedMs * 0.3) : Math.round(clampedMs);

  // Map gameplay recall into FSRS grades: 1=Again, 2=Hard, 3=Good, 4=Easy
  let grade = 3;
  if (!correct) grade = 1;
  else if (usedHint || clampedMs > 9500) grade = 2;
  else if (clampedMs <= 3400) grade = 4;

  let nextD = Number(prev.d || 5.2);
  let nextS = Number(prev.s || 0);
  let nextReps = Number(prev.reps || 0);
  let nextLapses = Number(prev.lapses || 0);

  if (grade === 1) {
    nextLapses += 1;
    nextD = Math.min(9.8, Math.round((nextD + 0.85) * 10) / 10);
    // Short lapse stability (~12 minutes) so it comes back quickly in this or next session!
    nextS = Math.max(0.008, Math.min(0.25, nextS * 0.25 || 0.008));
  } else {
    nextReps += 1;
    const dDelta = grade === 2 ? 0.35 : grade === 4 ? -0.45 : -0.1;
    nextD = Math.max(1.2, Math.min(9.5, Math.round((nextD + dDelta) * 10) / 10));

    if (nextS <= 0.01) {
      // First successful retrieval
      nextS = grade === 2 ? 0.35 : grade === 4 ? 2.4 : 1.0;
    } else {
      const r = getRetrievability(prev, now);
      const easeFactor = (11 - nextD) * 0.14;
      const gradeMult = grade === 2 ? 0.78 : grade === 4 ? 1.45 : 1.05;
      const gain = 1 + Math.max(0.25, easeFactor * (1.85 - r) * gradeMult);
      nextS = Math.min(180, Math.round(nextS * gain * 100) / 100);
    }
  }

  // Target ~90% retention interval
  const intervalMs = Math.round(nextS * DAY_MS);
  return {
    s: Math.round(nextS * 1000) / 1000,
    d: nextD,
    reps: nextReps,
    lapses: nextLapses,
    correctStreak: correct && !usedHint ? (prev.correctStreak || 0) + 1 : 0,
    last: now,
    due: now + intervalMs,
    avgMs,
  };
}

export function mergeFsrsMaps(mapA = {}, mapB = {}) {
  const out = {};
  const keys = new Set([...Object.keys(mapA || {}), ...Object.keys(mapB || {})]);
  for (const w of keys) {
    const a = mapA?.[w];
    const b = mapB?.[w];
    if (!a) {
      out[w] = b;
    } else if (!b) {
      out[w] = a;
    } else {
      out[w] = Number(a.last || 0) >= Number(b.last || 0) ? a : b;
    }
  }
  return out;
}

export function pickSmartFsrsWord({
  pool = [],
  fsrsMap = {},
  missedMap = {},
  minedWordsSet = new Set(),
  avoidSet = new Set(),
  now = Date.now(),
}) {
  if (!pool.length) return null;

  const eligible = pool.filter((item) => item?.word && !avoidSet.has(item.word));
  const candidates = eligible.length ? eligible : pool;

  // 1. Overdue FSRS cards (optimal forgetting-curve retrieval practice!)
  const dueCards = [];
  const minedPriority = [];
  for (const item of candidates) {
    const card = fsrsMap?.[item.word];
    if (card && Number(card.due || 0) <= now) {
      dueCards.push({ item, r: getRetrievability(card, now) });
    }
    if (minedWordsSet?.has?.(item.word) && (!card || Number(card.s || 0) < 4)) {
      minedPriority.push(item);
    }
  }

  const roll = Math.random();

  // Balanced variety: mix overdue FSRS & mined words in WITHOUT ever repeating the same few words!
  // (avoidSet includes the last ~20 words seen in this shift, preventing ping-pong loops.)
  if (dueCards.length && roll < 0.22) {
    dueCards.sort((a, b) => a.r - b.r);
    const topSlice = dueCards.slice(0, Math.min(8, dueCards.length));
    return topSlice[Math.floor(Math.random() * topSlice.length)].item;
  }

  // 14% chance: Cross-pillar mined words from Daily Read / Shadowing / Voice Quest!
  if (minedPriority.length && roll < 0.36) {
    return minedPriority[Math.floor(Math.random() * minedPriority.length)];
  }

  // 10% chance: Legacy missed words still needing reinforcement
  const missedKeys = Object.keys(missedMap || {}).filter((w) => !avoidSet.has(w));
  if (missedKeys.length && roll < 0.46) {
    const target = missedKeys[Math.floor(Math.random() * missedKeys.length)];
    const found = candidates.find((c) => c.word === target);
    if (found) return found;
  }

  // Otherwise pull from the full fresh / lower-stability pool for rich, varied gameplay!
  const freshOrWeak = candidates.filter((c) => {
    const card = fsrsMap?.[c.word];
    return !card || Number(card.s || 0) < 7;
  });
  const finalPool = freshOrWeak.length ? freshOrWeak : candidates;
  return finalPool[Math.floor(Math.random() * finalPool.length)];
}

// Extracts top 5 active target words (mined + weak FSRS + missed) to weave into tomorrow's AI Daily Read!
export function getFocusWordsForReading(kaitenSave = {}, vocabDeck = [], limit = 5) {
  const ranked = [];
  const seen = new Set();

  // Most recently mined words from Read / Shadowing / Voice Quest come first
  for (const card of [...(vocabDeck || [])].reverse()) {
    const w = String(card?.word || "").trim();
    if (w && /[\u4e00-\u9faf]/.test(w) && !seen.has(w)) {
      seen.add(w);
      ranked.push(w);
      if (ranked.length >= limit) return ranked;
    }
  }

  // Weakest / due FSRS words next
  const fsrs = kaitenSave?.fsrs || {};
  const weakFsrs = Object.entries(fsrs)
    .filter(([w, c]) => /[\u4e00-\u9faf]/.test(w) && Number(c?.s || 0) < 3)
    .sort((a, b) => Number(a[1]?.s || 0) - Number(b[1]?.s || 0));
  for (const [w] of weakFsrs) {
    if (!seen.has(w)) {
      seen.add(w);
      ranked.push(w);
      if (ranked.length >= limit) return ranked;
    }
  }

  // Recently missed KaitenKotoba words
  const missed = Object.entries(kaitenSave?.missed || {}).sort((a, b) => b[1] - a[1]);
  for (const [w] of missed) {
    if (/[\u4e00-\u9faf]/.test(w) && !seen.has(w)) {
      seen.add(w);
      ranked.push(w);
      if (ranked.length >= limit) return ranked;
    }
  }

  return ranked;
}
