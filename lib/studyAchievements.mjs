export const YOUTUBE_TRACKING_SOURCES = ["youtube", "youtube_v2", "shorts", "youtube-shorts"];
export const ARTICLE_TRACKING_SOURCE = "kotonoha_reader";

export const STUDY_MILESTONES = {
  listening: [100, 500, 1500],
  shadowing: [10, 50, 100],
  kaiten: [500, 2500, 10000],
  articles: [10, 50, 100],
  youtube: [600, 3000, 10000],
  quests: [1, 5, 10, 20],
};

export function summarizeStudyEvents(events) {
  const seenEvents = new Set();
  const articleTitles = new Set();
  let untitledArticles = 0;
  let youtubeHours = 0;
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
  }
  return {
    articles: articleTitles.size + untitledArticles,
    youtube: Math.max(0, Math.round(youtubeHours * 60 * 100) / 100),
  };
}

export function updateStudyMilestones(previous, progress) {
  const earned = new Set(previous.earned || []);
  const initialized = new Set(previous.initialized || []);
  const newlyEarned = [];
  for (const [metric, thresholds] of Object.entries(STUDY_MILESTONES)) {
    const value = progress[metric];
    if (!Number.isFinite(value)) continue;
    for (const threshold of thresholds) {
      const id = `${metric}-${threshold}`;
      if (value < threshold || earned.has(id)) continue;
      earned.add(id);
      if (initialized.has(metric)) newlyEarned.push(id);
    }
    initialized.add(metric);
  }
  return { earned: [...earned], initialized: [...initialized], newlyEarned };
}
