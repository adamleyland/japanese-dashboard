export const YOUTUBE_TRACKING_SOURCES = ["youtube", "youtube_v2", "shorts", "youtube-shorts"];
export const ARTICLE_TRACKING_SOURCE = "kotonoha_reader";
export const RETELL_TRACKING_SOURCE = "kotonoha_retell";
export const DICTATED_RETELL_TRACKING_SOURCE = "kotonoha_retell_dictated";
export const STUDY_CATALOG_VERSION = 2;

export const STUDY_MILESTONES = {
  immersion: [1, 5, 10, 25, 50, 100, 250, 500, 750, 1000, 1500, 2000, 3000, 4000, 5000, 6500, 8000, 10000],
  listening: [1, 5, 15, 30, 60, 100, 200, 350, 500, 750, 1000, 1250, 1500, 2000, 3000, 5000],
  shadowing: [1, 3, 5, 10, 20, 35, 50, 75, 100, 150, 250, 400, 600, 1000],
  gaming: [1, 5, 15, 30, 50, 100, 200, 350, 500, 750, 1000, 1500, 2500, 4000],
  kaiten: [25, 100, 250, 500, 1000, 1500, 2500, 4000, 6000, 8000, 10000, 15000, 25000, 40000, 60000],
  articles: [1, 3, 5, 10, 20, 35, 50, 75, 100, 150, 250, 365, 500, 750, 1000],
  youtube: [15, 60, 180, 360, 600, 1000, 1800, 3000, 5000, 7500, 10000, 15000, 25000, 50000],
  quests: [1, 2, 3, 5, 8, 10, 12, 15, 18, 20, 24],
  retell: [1, 3, 5, 10, 20, 35, 50, 75, 100, 150, 250, 365, 500, 750, 1000],
  dictated: [1, 3, 5, 10, 20, 35, 50, 100, 200, 365, 500],
  reading: [1000, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000, 2000000, 5000000, 10000000, 25000000],
  writing: [100, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000],
};

export const STUDY_CHALLENGES = [
  { id: "circuit-sampler", name: "Circuit Sampler", requirements: { kaiten: 25, articles: 1, youtube: 15, retell: 1 } },
  { id: "story-to-speech", name: "From Page to Voice", requirements: { articles: 10, dictated: 5 } },
  { id: "mouth-muscle", name: "Finding Your Voice", requirements: { shadowing: 10, dictated: 10, quests: 5 } },
  { id: "counter-and-console", name: "Counter & Console", requirements: { kaiten: 2500, gaming: 100 } },
  { id: "watch-and-talk", name: "Watch, Then Talk", requirements: { youtube: 3000, quests: 10 } },
  { id: "book-and-pen", name: "Book & Pen", requirements: { reading: 100000, writing: 10000 } },
  { id: "tribute-to-the-ear", name: "An Ear for Japanese", requirements: { listening: 100, shadowing: 25, youtube: 3000 } },
  { id: "story-collector", name: "Story Collector", requirements: { articles: 100, retell: 50, reading: 500000 } },
  { id: "century-circuit", name: "Century Circuit", requirements: { listening: 100, shadowing: 100, gaming: 100, articles: 100, retell: 100 } },
  { id: "double-thousand", name: "Two Ways to a Thousand", requirements: { listening: 1000, gaming: 1000 } },
  { id: "story-year", name: "A Year of Stories", requirements: { articles: 365, retell: 365 } },
  { id: "all-in", name: "All In", requirements: { immersion: 10000, listening: 1500, shadowing: 100, gaming: 1000, retell: 250, kaiten: 10000 } },
];

export function summarizeStudyEvents(events) {
  const seenEvents = new Set();
  const articleTitles = new Set();
  let untitledArticles = 0;
  let youtubeHours = 0;
  let retell = 0;
  let dictated = 0;
  for (const event of events) {
    const amount = Number(event.amount);
    if (!Number.isFinite(amount) || amount === 0) continue;
    const eventId = event.client_event_id;
    if (eventId && seenEvents.has(eventId)) continue;
    if (eventId) seenEvents.add(eventId);

    if (event.metric === "reading" && event.source === ARTICLE_TRACKING_SOURCE && amount > 0) {
      const title = String(event.note || "").normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
      if (title) articleTitles.add(title);
      else untitledArticles += 1;
    }
    if (event.metric === "listening" && event.unit === "hours" && YOUTUBE_TRACKING_SOURCES.includes(event.source)) {
      youtubeHours += amount;
    }
    if (event.metric === "writing" && amount > 0) {
      if (event.source === RETELL_TRACKING_SOURCE || event.source === DICTATED_RETELL_TRACKING_SOURCE) retell += 1;
      if (event.source === DICTATED_RETELL_TRACKING_SOURCE) dictated += 1;
    }
  }
  return {
    articles: articleTitles.size + untitledArticles,
    youtube: Math.max(0, Math.round(youtubeHours * 60 * 100) / 100),
    retell,
    dictated,
  };
}

export function getStudyChallengeProgress(challenge, progress) {
  const requirements = Object.entries(challenge.requirements);
  if (requirements.some(([metric]) => !Number.isFinite(progress[metric]))) return null;
  return requirements.filter(([metric, threshold]) => progress[metric] >= threshold).length;
}

export function updateStudyMilestones(previous, progress) {
  const earned = new Set(previous.earned || []);
  const initialized = new Set(previous.version === STUDY_CATALOG_VERSION ? previous.initialized || [] : []);
  const newlyEarned = [];
  const announce = (metric, id) => {
    earned.add(id);
    if (previous.version === STUDY_CATALOG_VERSION && initialized.has(metric)) newlyEarned.push(id);
  };
  for (const [metric, thresholds] of Object.entries(STUDY_MILESTONES)) {
    const value = progress[metric];
    if (!Number.isFinite(value)) continue;
    for (const threshold of thresholds) {
      const id = `${metric}-${threshold}`;
      if (value < threshold || earned.has(id)) continue;
      announce(metric, id);
    }
    initialized.add(metric);
  }
  for (const challenge of STUDY_CHALLENGES) {
    const value = getStudyChallengeProgress(challenge, progress);
    if (value === null) continue;
    if (value === Object.keys(challenge.requirements).length && !earned.has(challenge.id)) {
      announce(challenge.id, challenge.id);
    }
    initialized.add(challenge.id);
  }
  return { version: STUDY_CATALOG_VERSION, earned: [...earned], initialized: [...initialized], newlyEarned };
}
