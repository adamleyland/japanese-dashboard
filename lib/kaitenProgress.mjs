export function getKaitenReviewProgress(save) {
  const words = new Set([
    ...Object.keys(save?.fsrs || {}),
    ...Object.keys(save?.mastered || {}),
    ...Object.keys(save?.missed || {}),
  ]);
  let correct = 0;
  let missed = 0;
  for (const word of words) {
    const card = save?.fsrs?.[word];
    correct += Math.max(card?.reps || 0, save?.mastered?.[word] || 0);
    missed += Math.max(card?.lapses || 0, save?.missed?.[word] || 0);
  }
  return { words: words.size, reviews: Math.max(correct, save?.totalServed || 0) + missed };
}
