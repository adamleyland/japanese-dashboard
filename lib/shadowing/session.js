import { DEFAULT_SHADOWING_SETTINGS } from "@/lib/shadowing/constants";

function toNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizedComparableIndex(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.POSITIVE_INFINITY;
}

function randomIntBelow(max) {
  const safeMax = Math.floor(Number(max));
  if (!Number.isFinite(safeMax) || safeMax <= 1) {
    return 0;
  }

  const cryptoObj = typeof globalThis !== "undefined" ? globalThis.crypto : null;
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    const uint32Max = 0x100000000;
    const limit = uint32Max - (uint32Max % safeMax);
    const buffer = new Uint32Array(1);
    let value = 0;
    do {
      cryptoObj.getRandomValues(buffer);
      value = buffer[0];
    } while (value >= limit);
    return value % safeMax;
  }

  return Math.floor(Math.random() * safeMax);
}

export function cryptoShuffle(items) {
  const nextItems = Array.isArray(items) ? [...items] : [];

  for (let index = nextItems.length - 1; index > 0; index -= 1) {
    const randomIndex = randomIntBelow(index + 1);
    [nextItems[index], nextItems[randomIndex]] = [nextItems[randomIndex], nextItems[index]];
  }

  return nextItems;
}

export function drawShadowingBatch(pool, count, seenIds = [], excludeIds = []) {
  const uniquePool = [];
  const seenPoolKeys = new Set();
  for (const item of Array.isArray(pool) ? pool : []) {
    if (!item) continue;
    const key = String(item.id ?? item.expression ?? "");
    if (!key || seenPoolKeys.has(key)) continue;
    seenPoolKeys.add(key);
    uniquePool.push(item);
  }

  const targetCount = Math.min(Math.max(1, Math.floor(Number(count) || 1)), uniquePool.length);
  if (!uniquePool.length) {
    return { batch: [], nextSeenIds: [] };
  }

  const validSeen = new Set(
    (Array.isArray(seenIds) ? seenIds : [])
      .map((id) => String(id))
      .filter((id) => seenPoolKeys.has(id)),
  );
  const excludeSet = new Set((Array.isArray(excludeIds) ? excludeIds : []).map((id) => String(id)));

  const unseen = cryptoShuffle(
    uniquePool.filter((item) => {
      const key = String(item.id ?? item.expression ?? "");
      return !validSeen.has(key) && !excludeSet.has(key);
    }),
  );

  if (unseen.length >= targetCount) {
    const batch = unseen.slice(0, targetCount);
    const nextSeen = new Set(validSeen);
    batch.forEach((item) => nextSeen.add(String(item.id ?? item.expression ?? "")));
    return {
      batch,
      nextSeenIds: [...nextSeen],
    };
  }

  // Bag exhausted: take all remaining unseen cards, then start a fresh shuffled cycle
  const batch = [...unseen];
  const chosenKeys = new Set(batch.map((item) => String(item.id ?? item.expression ?? "")));
  const needed = targetCount - batch.length;

  const freshCandidates = cryptoShuffle(
    uniquePool.filter((item) => {
      const key = String(item.id ?? item.expression ?? "");
      return !chosenKeys.has(key) && !excludeSet.has(key);
    }),
  );

  const fallbackExcluded = cryptoShuffle(
    uniquePool.filter((item) => {
      const key = String(item.id ?? item.expression ?? "");
      return !chosenKeys.has(key) && excludeSet.has(key);
    }),
  );

  const refill = [...freshCandidates, ...fallbackExcluded].slice(0, needed);
  batch.push(...refill);

  return {
    batch,
    nextSeenIds: batch.map((item) => String(item.id ?? item.expression ?? "")),
  };
}

function shuffleCards(cards) {
  return cryptoShuffle(cards);
}

export function normalizeShadowingSettings(settings = {}) {
  return {
    sentenceCount: Math.max(1, Math.floor(toNumber(settings.sentenceCount, DEFAULT_SHADOWING_SETTINGS.sentenceCount))),
    repetitions: Math.max(1, Math.floor(toNumber(settings.repetitions, DEFAULT_SHADOWING_SETTINGS.repetitions))),
    repeatGapSeconds: Math.max(0, toNumber(settings.repeatGapSeconds, DEFAULT_SHADOWING_SETTINGS.repeatGapSeconds)),
    sentenceGapSeconds: Math.max(0, toNumber(settings.sentenceGapSeconds, DEFAULT_SHADOWING_SETTINGS.sentenceGapSeconds)),
    playbackRate: Math.max(0.5, Math.min(1.5, toNumber(settings.playbackRate, DEFAULT_SHADOWING_SETTINGS.playbackRate))),
    shuffle: Boolean(settings.shuffle),
    showEnglish:
      typeof settings.showEnglish === "boolean"
        ? settings.showEnglish
        : DEFAULT_SHADOWING_SETTINGS.showEnglish,
    showReading:
      typeof settings.showReading === "boolean"
        ? settings.showReading
        : DEFAULT_SHADOWING_SETTINGS.showReading,
    sortMode:
      typeof settings.sortMode === "string" && settings.sortMode
        ? settings.sortMode
        : DEFAULT_SHADOWING_SETTINGS.sortMode,
  };
}

export function getPlayableShadowingCards(cards) {
  return (Array.isArray(cards) ? cards : []).filter((card) => card?.isAudioAvailable);
}

export function buildShadowingQueue(cards, settings = {}, offset = 0) {
  const normalizedSettings = normalizeShadowingSettings(settings);
  const playableCards = getPlayableShadowingCards(cards);
  let orderedCards = [...playableCards];

  if (normalizedSettings.sortMode === "core-index") {
    orderedCards.sort((left, right) => {
      const leftIndex = normalizedComparableIndex(left?.coreIndex);
      const rightIndex = normalizedComparableIndex(right?.coreIndex);
      if (leftIndex !== rightIndex) {
        return leftIndex - rightIndex;
      }

      return toNumber(left?.originalOrder) - toNumber(right?.originalOrder);
    });
  } else if (normalizedSettings.sortMode === "optimized-sent-index") {
    orderedCards.sort((left, right) => {
      const leftIndex = normalizedComparableIndex(left?.optimizedSentIndex);
      const rightIndex = normalizedComparableIndex(right?.optimizedSentIndex);
      if (leftIndex !== rightIndex) {
        return leftIndex - rightIndex;
      }

      return toNumber(left?.originalOrder) - toNumber(right?.originalOrder);
    });
  } else if (normalizedSettings.sortMode === "random") {
    orderedCards = shuffleCards(orderedCards);
  } else {
    orderedCards.sort((left, right) => toNumber(left?.originalOrder) - toNumber(right?.originalOrder));
  }

  if (normalizedSettings.shuffle && normalizedSettings.sortMode !== "random") {
    orderedCards = shuffleCards(orderedCards);
  }

  if (!orderedCards.length) {
    return [];
  }

  const normalizedOffset = ((Math.floor(Number(offset) || 0) % orderedCards.length) + orderedCards.length) % orderedCards.length;
  const rotatedCards = normalizedOffset
    ? [...orderedCards.slice(normalizedOffset), ...orderedCards.slice(0, normalizedOffset)]
    : orderedCards;

  return rotatedCards.slice(0, normalizedSettings.sentenceCount);
}

export function calculateShadowingProgress(currentIndex, currentRepetition, totalCards, totalRepetitions) {
  if (!totalCards || !totalRepetitions) {
    return 0;
  }

  const boundedIndex = Math.max(0, Math.min(totalCards - 1, Number(currentIndex) || 0));
  const boundedRepetition = Math.max(1, Math.min(totalRepetitions, Number(currentRepetition) || 1));
  const completedSteps = boundedIndex * totalRepetitions + boundedRepetition;
  const totalSteps = totalCards * totalRepetitions;

  return Math.max(0, Math.min(100, (completedSteps / totalSteps) * 100));
}

export function formatShadowingHours(hours) {
  const normalizedHours = Math.max(0, Number(hours) || 0);
  const wholeHours = Math.floor(normalizedHours);
  const minutes = Math.round((normalizedHours - wholeHours) * 60);

  if (!wholeHours) {
    return `${minutes}m`;
  }

  return `${wholeHours}h ${minutes}m`;
}
