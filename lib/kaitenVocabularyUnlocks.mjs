// Release parts of each tier early. The final level in each list matches
// the original gate, so no existing vocabulary becomes locked again.
const UNLOCK_LEVELS = {
  1: [1],
  2: [2, 3, 4, 5],
  3: [6, 8, 10, 12],
  4: [20],
  5: [14, 16, 18, 20, 22, 24, 26, 28, 30],
  6: [40],
};

export function getKaitenVocabularyUnlockLevel(word, tier) {
  const levels = UNLOCK_LEVELS[tier];
  if (!levels) return Infinity;
  if (levels.length === 1) return levels[0];

  // A stable word hash keeps unlock levels fixed when the dictionary grows.
  let hash = 2166136261;
  for (const character of word) {
    hash = Math.imul(hash ^ character.codePointAt(0), 16777619);
  }
  return levels[(hash >>> 0) % levels.length];
}
