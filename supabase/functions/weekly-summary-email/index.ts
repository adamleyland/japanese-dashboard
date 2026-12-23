import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.8";

const RECIPIENT_EMAIL = Deno.env.get("WEEKLY_SUMMARY_TO") || "adamleyland94@hotmail.com";
const SENDER_EMAIL =
  Deno.env.get("WEEKLY_SUMMARY_FROM") || "Kotonoha <summary@auth.jpdashboard.app>";
const DASHBOARD_URL = Deno.env.get("DASHBOARD_URL") || "https://www.jpdashboard.app";
const LOGO_URL = "https://www.jpdashboard.app/brand/kotonoha-logo-light.png";
const WEEKLY_STATS_API_URL = `${DASHBOARD_URL}/api/weekly-summary/stats`;
const LINGQ_FALLBACK_URL = `${DASHBOARD_URL}/api/lingq`;

const STUDY_MILESTONES: Record<string, number[]> = {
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

const CATEGORY_META: Record<
  string,
  { label: string; unit: string; titles: Record<number, string> }
> = {
  immersion: {
    label: "Overall immersion",
    unit: "hours",
    titles: {
      1: "First Hour",
      100: "A Hundred Hours",
      1000: "The Long Game",
      5000: "Halfway to Ten",
      10000: "Ten Thousand Hours",
    },
  },
  retell: {
    label: "Retell",
    unit: "retells",
    titles: {
      1: "In Your Own Words",
      50: "Storyteller",
      365: "A Story for Every Day",
      1000: "Master Storyteller",
    },
  },
  listening: {
    label: "Listening",
    unit: "hours",
    titles: {
      100: "Good Listener",
      500: "Tuned In",
      1500: "A World in Japanese",
    },
  },
  shadowing: {
    label: "Shadowing",
    unit: "hours",
    titles: { 10: "Echo", 50: "In Rhythm", 100: "Second Nature" },
  },
  gaming: {
    label: "Gaming",
    unit: "hours",
    titles: { 1: "New Game", 100: "New Game Plus", 1000: "One More Quest" },
  },
  kaiten: {
    label: "Kaiten Kotoba",
    unit: "reviews",
    titles: { 500: "Counter Regular", 2500: "Steady Hands", 10000: "Kaiten Veteran" },
  },
  articles: {
    label: "Daily Read",
    unit: "articles",
    titles: { 10: "Page Turner", 50: "Daily Reader", 100: "Hundred Stories" },
  },
  youtube: {
    label: "YouTube",
    unit: "minutes",
    titles: { 600: "On the Watchlist", 3000: "Screen Time", 10000: "Deep Dive" },
  },
  quests: {
    label: "Conversations",
    unit: "quests",
    titles: {
      1: "First Conversation",
      5: "Getting Chatty",
      10: "Conversation Regular",
      20: "Quest Veteran",
    },
  },
  dictated: {
    label: "Dictated retells",
    unit: "retells",
    titles: { 1: "Mic Check", 50: "Off Script", 365: "The Oral Tradition" },
  },
  reading: {
    label: "Reading",
    unit: "words",
    titles: {
      10000: "One More Page",
      1000000: "Million-Word Reader",
      10000000: "Library Regular",
    },
  },
  writing: {
    label: "Writing",
    unit: "words",
    titles: {
      100: "First Draft",
      10000: "Writer's Desk",
      1000000: "A Million Words of Your Own",
    },
  },
};

const STUDY_CHALLENGES: Array<{
  id: string;
  name: string;
  requirements: Record<string, number>;
}> = [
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

const CHEF_FORMS = [
  { minLevel: 1, badge: "Apprentice", jp: "見習い" },
  { minLevel: 5, badge: "Prep Hand", jp: "仕込み" },
  { minLevel: 10, badge: "Counter Hand", jp: "二番手" },
  { minLevel: 16, badge: "Itamae Blade", jp: "板前" },
  { minLevel: 22, badge: "Master Itamae", jp: "名板前" },
  { minLevel: 30, badge: "Ginza Artisan", jp: "銀座職人" },
  { minLevel: 40, badge: "Kaiten Shogun", jp: "回転将軍" },
  { minLevel: 50, badge: "Kaiten Myth", jp: "回転神" },
];

const RESTAURANT_TIERS = [
  { tier: 1, minLevel: 1, name: "Alleyway Counter", jp: "路地裏の回転寿司", sign: `${DASHBOARD_URL}/sprites/kaiten/atelier/sign1.png` },
  { tier: 2, minLevel: 6, name: "Lantern Izakaya", jp: "提灯横丁", sign: `${DASHBOARD_URL}/sprites/kaiten/atelier/sign2.png` },
  { tier: 3, minLevel: 12, name: "Neon Sushi Bar", jp: "ネオン名店", sign: `${DASHBOARD_URL}/sprites/kaiten/atelier/sign3.png` },
  { tier: 4, minLevel: 20, name: "Koi Aquarium Bar", jp: "錦鯉の特等席", sign: `${DASHBOARD_URL}/sprites/kaiten/atelier/sign4.png` },
  { tier: 5, minLevel: 30, name: "Ginza Flagship", jp: "銀座の老舗", sign: `${DASHBOARD_URL}/sprites/kaiten/atelier/sign5.png` },
  { tier: 6, minLevel: 42, name: "Three-Star Omakase", jp: "三つ星・極上", sign: `${DASHBOARD_URL}/sprites/kaiten/atelier/sign6.png` },
];

function xpForLevel(level: number): number {
  if (level <= 1) return 0;
  const n = level - 1;
  return Math.round((450 * n + 150 * n * n + 8.0 * n * n * n) / 50) * 50;
}

function getChefProfileFromXp(xp: number) {
  let level = 1;
  for (let lv = 1; lv <= 50; lv += 1) {
    if (xp >= xpForLevel(lv)) level = lv;
    else break;
  }
  let form = CHEF_FORMS[0];
  for (const f of CHEF_FORMS) {
    if (level >= f.minLevel) form = f;
  }
  let restaurant = RESTAURANT_TIERS[0];
  for (const r of RESTAURANT_TIERS) {
    if (level >= r.minLevel) restaurant = r;
  }
  return { level, form, restaurant };
}

type PeriodSummary = {
  listeningHours: number;
  shadowingHours: number;
  gamingHours: number;
  readingHours: number;
  writingHours: number;
  immersionHours: number;
  youtubeMinutes: number;
  readingWords: number;
  writingWords: number;
  articlesCount: number;
  retellCount: number;
  dictatedCount: number;
  kaitenLoggedWords: number;
  activeDays: number;
  activeDayKeys: Set<string>;
};

type BadgeInfo = {
  id: string;
  category: string;
  categoryLabel: string;
  name: string;
  target: number;
  unit: string;
  current: number;
  unlocked: boolean;
  pct: number;
};

type PracticeWordEntry = {
  word: string;
  count: number;
  reading: string;
  meaning: string;
};

type GameSnapshotEntry = {
  title: string;
  artworkUrl?: string | null;
  totalMinutes: number;
};

type WeeklyGameEntry = {
  title: string;
  artworkUrl?: string | null;
  hoursThisWeek: number;
  totalHours: number;
};

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatHours(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return "0m";
  if (hours < 1) {
    const mins = Math.round(hours * 60);
    return `${mins}m`;
  }
  const wholeH = Math.floor(hours);
  const mins = Math.round((hours - wholeH) * 60);
  if (wholeH >= 100) return `${hours.toLocaleString("en-GB", { maximumFractionDigits: 1 })}h`;
  return mins > 0 ? `${wholeH}h ${mins}m` : `${wholeH}h`;
}

function formatNumber(n: number): string {
  return Math.round(n).toLocaleString("en-GB");
}

function formatDateShort(date: Date): string {
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "Europe/London",
  });
}

function toLondonDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function getLast7LondonDays(now: Date): Array<{ key: string; letter: string }> {
  const days: Array<{ key: string; letter: string }> = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(now.getTime() - i * 86400000);
    const key = toLondonDateKey(d);
    const weekday = d.toLocaleDateString("en-GB", { weekday: "narrow", timeZone: "Europe/London" });
    days.push({ key, letter: weekday });
  }
  return days;
}

function getIsoWeekKey(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function normalizePeriod(
  raw: Record<string, any> | null | undefined,
  overrides?: {
    extraGamingHours?: number;
    overrideGamingHours?: number | null;
    extraReadingWords?: number;
    overrideReadingWords?: number | null;
  },
): PeriodSummary {
  const listeningHours = Number(raw?.listening_hours) || 0;
  const shadowingHours = Number(raw?.shadowing_hours) || 0;
  const gamingHours =
    overrides?.overrideGamingHours != null
      ? overrides.overrideGamingHours
      : (Number(raw?.gaming_hours) || 0) + (overrides?.extraGamingHours || 0);
  const readingWords =
    overrides?.overrideReadingWords != null
      ? overrides.overrideReadingWords
      : (Number(raw?.reading_words) || 0) + (overrides?.extraReadingWords || 0);
  const writingWords = Number(raw?.writing_words) || 0;
  const readingHours = readingWords / 10000;
  const writingHours = writingWords / 1500;
  const activeDayKeys = new Set<string>(
    Array.isArray(raw?.active_day_keys) ? raw.active_day_keys.map(String) : [],
  );
  return {
    listeningHours,
    shadowingHours,
    gamingHours,
    readingHours,
    writingHours,
    immersionHours: listeningHours + readingHours + shadowingHours + gamingHours + writingHours,
    youtubeMinutes: Number(raw?.youtube_minutes) || 0,
    readingWords,
    writingWords,
    articlesCount: Number(raw?.articles_count) || 0,
    retellCount: Number(raw?.retell_count) || 0,
    dictatedCount: Number(raw?.dictated_count) || 0,
    kaitenLoggedWords: Number(raw?.kaiten_logged_words) || 0,
    activeDays: Math.min(7, Number(raw?.active_days) || activeDayKeys.size),
    activeDayKeys,
  };
}

function evaluateBadges(progress: Record<string, number>): BadgeInfo[] {
  const badges: BadgeInfo[] = [];

  for (const [category, thresholds] of Object.entries(STUDY_MILESTONES)) {
    const meta = CATEGORY_META[category];
    const current = progress[category] ?? 0;
    for (const target of thresholds) {
      const name = meta.titles[target] || `${meta.label} · ${formatNumber(target)} ${meta.unit}`;
      const unlocked = current >= target;
      const pct = Math.min(100, Math.round((current / target) * 100));
      badges.push({
        id: `${category}-${target}`,
        category,
        categoryLabel: meta.label,
        name,
        target,
        unit: meta.unit,
        current,
        unlocked,
        pct,
      });
    }
  }

  for (const ch of STUDY_CHALLENGES) {
    const entries = Object.entries(ch.requirements);
    const met = entries.filter(([m, t]) => (progress[m] ?? 0) >= t).length;
    const unlocked = met === entries.length;
    const avgPct = Math.min(
      100,
      Math.round(
        (entries.reduce((acc, [m, t]) => acc + Math.min(1, (progress[m] ?? 0) / t), 0) /
          entries.length) *
          100,
      ),
    );
    badges.push({
      id: ch.id,
      category: "challenges",
      categoryLabel: "Special Challenge",
      name: ch.name,
      target: entries.length,
      unit: "goals",
      current: met,
      unlocked,
      pct: unlocked ? 100 : avgPct,
    });
  }

  return badges;
}

function getKaitenStats(saveData: Record<string, any> | null, nowMs: number) {
  const fsrs = (saveData?.fsrs && typeof saveData.fsrs === "object" ? saveData.fsrs : {}) as Record<
    string,
    any
  >;
  const mastered = (
    saveData?.mastered && typeof saveData.mastered === "object" ? saveData.mastered : {}
  ) as Record<string, number>;
  const missed = (
    saveData?.missed && typeof saveData.missed === "object" ? saveData.missed : {}
  ) as Record<string, number>;

  const allWords = new Set([...Object.keys(fsrs), ...Object.keys(mastered), ...Object.keys(missed)]);

  let correct = 0;
  let missedTotal = 0;
  let dueNowCount = 0;
  let dueSoonCount = 0;

  const sevenDaysAheadMs = nowMs + 7 * 86400000;

  for (const word of allWords) {
    const card = fsrs[word];
    correct += Math.max(card?.reps || 0, mastered[word] || 0);
    missedTotal += Math.max(card?.lapses || 0, missed[word] || 0);

    if (card && typeof card.due === "number") {
      if (card.due <= nowMs) {
        dueNowCount += 1;
      } else if (card.due <= sevenDaysAheadMs) {
        dueSoonCount += 1;
      }
    }
  }

  const missedEntries = Object.entries(missed)
    .filter(([, count]) => Number(count) > 0)
    .sort((a, b) => Number(b[1]) - Number(a[1]));

  const profile = saveData?.kotonohaProfile || {};
  const clearedQuests = Array.isArray(profile.clearedVoiceQuests)
    ? profile.clearedVoiceQuests.length
    : 0;
  const liveTotals =
    profile.liveTotals && typeof profile.liveTotals === "object" ? profile.liveTotals : null;

  const xp = Number(saveData?.xp) || 0;
  const yen = Number(saveData?.yen) || 0;
  const reviews = Math.max(correct, Number(saveData?.totalServed) || 0) + missedTotal;
  const chef = getChefProfileFromXp(xp);

  return {
    uniqueWords: allWords.size,
    masteredCount: Object.keys(mastered).length,
    reviews,
    xp,
    yen,
    chef,
    dueNowCount,
    dueSoonCount,
    missedWords: missedEntries.map(([word, count]) => ({ word, count: Number(count) })),
    clearedQuests,
    liveTotals,
  };
}

async function fetchLiveAppStats(serviceRoleKey: string, userId: string): Promise<{
  gamingTotalHours: number | null;
  gamesSnapshot: Record<string, GameSnapshotEntry> | null;
  lingqAllTime: number | null;
  lingq7d: number | null;
}> {
  try {
    const res = await fetch(`${WEEKLY_STATS_API_URL}?user_id=${encodeURIComponent(userId)}`, {
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(18000),
    });
    if (res.ok) {
      const json = await res.json();
      return {
        gamingTotalHours: Number.isFinite(Number(json?.gaming?.totalHours))
          ? Number(json.gaming.totalHours)
          : null,
        gamesSnapshot:
          json?.gaming?.gamesSnapshot && typeof json.gaming.gamesSnapshot === "object"
            ? json.gaming.gamesSnapshot
            : null,
        lingqAllTime: Number.isFinite(Number(json?.lingq?.wordsReadAllTime))
          ? Number(json.lingq.wordsReadAllTime)
          : null,
        lingq7d: Number.isFinite(Number(json?.lingq?.wordsRead7d))
          ? Number(json.lingq.wordsRead7d)
          : null,
      };
    }
  } catch {
    // fallback below
  }

  try {
    const res = await fetch(LINGQ_FALLBACK_URL, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const json = await res.json();
      return {
        gamingTotalHours: null,
        gamesSnapshot: null,
        lingqAllTime: Number.isFinite(Number(json?.wordsRead)) ? Number(json.wordsRead) : null,
        lingq7d: Number.isFinite(Number(json?.wordsRead7d)) ? Number(json.wordsRead7d) : null,
      };
    }
  } catch {
    // ignore
  }

  return {
    gamingTotalHours: null,
    gamesSnapshot: null,
    lingqAllTime: null,
    lingq7d: null,
  };
}

function computeWeeklyGamingDiff(
  currentSnapshot: Record<string, GameSnapshotEntry> | null,
  previousSnapshot: Record<string, GameSnapshotEntry> | null,
): { hasBaseline: boolean; weeklyHours: number; gamesPlayedThisWeek: WeeklyGameEntry[] } {
  if (!currentSnapshot || !previousSnapshot) {
    return { hasBaseline: false, weeklyHours: 0, gamesPlayedThisWeek: [] };
  }

  let weeklyMinutes = 0;
  const played: WeeklyGameEntry[] = [];

  for (const [key, cur] of Object.entries(currentSnapshot)) {
    const prevMins = Number(previousSnapshot[key]?.totalMinutes) || 0;
    const curMins = Number(cur?.totalMinutes) || 0;
    const diffMins = Math.max(0, curMins - prevMins);
    if (diffMins > 0) {
      weeklyMinutes += diffMins;
      played.push({
        title: cur.title,
        artworkUrl: cur.artworkUrl || null,
        hoursThisWeek: Math.round((diffMins / 60) * 100) / 100,
        totalHours: Math.round((curMins / 60) * 100) / 100,
      });
    }
  }

  played.sort((a, b) => b.hoursThisWeek - a.hoursThisWeek);

  return {
    hasBaseline: true,
    weeklyHours: Math.round((weeklyMinutes / 60) * 100) / 100,
    gamesPlayedThisWeek: played.slice(0, 5),
  };
}

async function lookupPracticeWords(
  words: Array<{ word: string; count: number }>,
): Promise<PracticeWordEntry[]> {
  const limited = words.slice(0, 10);
  return await Promise.all(
    limited.map(async ({ word, count }) => {
      try {
        const res = await fetch(
          `https://jisho.org/api/v1/search/words?keyword=${encodeURIComponent(word)}`,
          {
            headers: { "User-Agent": "KotonohaWeeklySummary/1.0" },
            signal: AbortSignal.timeout(4000),
          },
        );
        if (!res.ok) return { word, count, reading: "", meaning: "" };
        const json = await res.json();
        const entries = Array.isArray(json?.data) ? json.data : [];
        const exact =
          entries.find((e: any) =>
            (e?.japanese || []).some((j: any) => j?.word === word || j?.reading === word),
          ) || entries[0];
        if (!exact) return { word, count, reading: "", meaning: "" };
        const jp = exact.japanese?.[0] || {};
        const reading = jp.reading && jp.reading !== word ? String(jp.reading) : "";
        const defs = (exact.senses?.[0]?.english_definitions || []).slice(0, 3);
        const meaning = defs.join("; ");
        return { word, count, reading, meaning };
      } catch {
        return { word, count, reading: "", meaning: "" };
      }
    }),
  );
}

function buildEmailHtml(data: {
  weekRangeLabel: string;
  isTest: boolean;
  thisWeek: PeriodSummary;
  allTime: PeriodSummary;
  last7Days: Array<{ key: string; letter: string }>;
  streakDays: number;
  kaiten: ReturnType<typeof getKaitenStats>;
  practiceWords: PracticeWordEntry[];
  hasGamingBaseline: boolean;
  gamesPlayedThisWeek: WeeklyGameEntry[];
  totalBadges: number;
  unlockedBadgesCount: number;
  newlyUnlockedBadges: BadgeInfo[];
  upNextBadges: BadgeInfo[];
  gamingUnlockedThisWeek: Array<{
    game_name: string;
    name: string;
    description: string | null;
  }>;
  gamingTotalUnlocked: number;
  gamingTotalAll: number;
}): string {
  const {
    weekRangeLabel,
    isTest,
    thisWeek,
    allTime,
    last7Days,
    streakDays,
    kaiten,
    practiceWords,
    hasGamingBaseline,
    gamesPlayedThisWeek,
    totalBadges,
    unlockedBadgesCount,
    newlyUnlockedBadges,
    upNextBadges,
    gamingUnlockedThisWeek,
    gamingTotalUnlocked,
    gamingTotalAll,
  } = data;

  const preheaderText = `${formatHours(thisWeek.immersionHours)} studied (${weekRangeLabel}) · ${formatNumber(thisWeek.readingWords)} words read · ${thisWeek.articlesCount} articles · ${streakDays}d streak`;

  const dayDotsHtml = last7Days
    .map((day) => {
      const active = thisWeek.activeDayKeys.has(day.key);
      return `
        <td align="center" style="padding:0 7px;">
          <div style="width:12px;height:12px;border-radius:999px;background:${active ? "#e11d48" : "#e7e5df"};margin:0 auto;"></div>
          <div style="font-size:11px;font-weight:700;color:${active ? "#0f172a" : "#94a3b8"};margin-top:6px;">${escapeHtml(day.letter)}</div>
        </td>
      `;
    })
    .join("");

  const weekRow = (
    dotColor: string,
    label: string,
    value: string,
    isLast = false,
  ) => `
    <tr>
      <td style="padding:12px 0;${isLast ? "" : "border-bottom:1px solid #f0eee8;"}vertical-align:middle;">
        <span style="display:inline-block;width:9px;height:9px;border-radius:999px;background:${dotColor};margin-right:10px;vertical-align:middle;"></span>
        <span style="font-size:14.5px;font-weight:600;color:#0f172a;vertical-align:middle;">${escapeHtml(label)}</span>
      </td>
      <td align="right" style="padding:12px 0;${isLast ? "" : "border-bottom:1px solid #f0eee8;"}vertical-align:middle;font-size:15px;font-weight:700;color:#0f172a;">
        ${escapeHtml(value)}
      </td>
    </tr>
  `;

  const readingValue = `${formatNumber(thisWeek.readingWords)} words`;

  const writingValue =
    thisWeek.retellCount > 0
      ? `${formatNumber(thisWeek.writingWords)} words · ${thisWeek.retellCount} retell${thisWeek.retellCount === 1 ? "" : "s"}`
      : `${formatNumber(thisWeek.writingWords)} words`;

  const gamingRowValue = hasGamingBaseline
    ? formatHours(thisWeek.gamingHours)
    : "Tracking starts this week";

  const gamesPlayedCard =
    gamesPlayedThisWeek.length > 0
      ? `
          <tr>
            <td style="padding-bottom:14px;">
              <div style="background:#ffffff;border:1px solid #e7e5df;border-radius:22px;padding:22px 24px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom:12px;">
                  <tr>
                    <td style="font-size:15px;font-weight:800;letter-spacing:-0.015em;color:#0f172a;">
                      Played This Week
                    </td>
                    <td align="right" style="font-size:12.5px;font-weight:700;color:#7c3aed;">
                      ${escapeHtml(formatHours(allTime.gamingHours))} all-time
                    </td>
                  </tr>
                </table>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                  ${gamesPlayedThisWeek
                    .slice(0, 5)
                    .map(
                      (g, idx, arr) => `
                      <tr>
                        <td width="96" style="padding:7px 12px 7px 0;${idx === arr.length - 1 ? "" : "border-bottom:1px solid #f2f0ea;"}vertical-align:middle;">
                          ${
                            g.artworkUrl
                              ? `<img src="${escapeHtml(g.artworkUrl)}" alt="${escapeHtml(g.title)}" width="88" height="41" style="display:block;width:88px;height:41px;object-fit:cover;border-radius:8px;border:1px solid #eceae4;" />`
                              : `<div style="width:88px;height:41px;border-radius:8px;background:#f2f0ea;"></div>`
                          }
                        </td>
                        <td style="padding:7px 8px 7px 0;${idx === arr.length - 1 ? "" : "border-bottom:1px solid #f2f0ea;"}vertical-align:middle;">
                          <div style="font-size:14px;font-weight:700;color:#0f172a;line-height:1.3;">${escapeHtml(g.title)}</div>
                          <div style="font-size:12px;color:#64748b;margin-top:2px;">${escapeHtml(formatHours(g.totalHours))} total</div>
                        </td>
                        <td align="right" style="padding:7px 0;${idx === arr.length - 1 ? "" : "border-bottom:1px solid #f2f0ea;"}vertical-align:middle;white-space:nowrap;font-size:13.5px;font-weight:700;color:#7c3aed;">
                          +${escapeHtml(formatHours(g.hoursThisWeek))}
                        </td>
                      </tr>`,
                    )
                    .join("")}
                </table>
              </div>
            </td>
          </tr>`
      : "";

  const practiceWordsBlock =
    practiceWords.length > 0
      ? `
        <div style="margin-top:18px;padding-top:16px;border-top:1px solid #f0eee8;">
          <div style="font-size:11.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#e11d48;margin-bottom:10px;">
            Practice Words (${practiceWords.length})
          </div>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
            ${practiceWords
              .map(
                (w, idx) => `
                <tr>
                  <td style="padding:8px 0;${idx === practiceWords.length - 1 ? "" : "border-bottom:1px solid #f5f3ee;"}vertical-align:top;">
                    <span style="font-size:15px;font-weight:700;color:#0f172a;">${escapeHtml(w.word)}</span>${
                      w.reading
                        ? ` <span style="font-size:13px;color:#64748b;font-weight:500;">(${escapeHtml(w.reading)})</span>`
                        : ""
                    }
                    ${
                      w.meaning
                        ? `<div style="font-size:13px;color:#475569;margin-top:2px;line-height:1.45;">${escapeHtml(w.meaning)}</div>`
                        : ""
                    }
                  </td>
                </tr>`,
              )
              .join("")}
          </table>
        </div>`
      : "";

  const newlyUnlockedBlock =
    newlyUnlockedBadges.length > 0
      ? `
        <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:16px;padding:15px 18px;margin-bottom:18px;">
          <div style="font-size:11px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#b45309;margin-bottom:8px;">
            Unlocked This Week · ${newlyUnlockedBadges.length} New
          </div>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
            ${newlyUnlockedBadges
              .map(
                (b, idx) => `
                <tr>
                  <td style="padding:6px 0;${idx === newlyUnlockedBadges.length - 1 ? "" : "border-bottom:1px solid #fef3c7;"}">
                    <div style="font-size:14px;font-weight:700;color:#0f172a;">🏆 ${escapeHtml(b.name)}</div>
                    <div style="font-size:12px;color:#78716c;margin-top:2px;">${escapeHtml(b.categoryLabel)} · ${formatNumber(b.target)} ${escapeHtml(b.unit)}</div>
                  </td>
                </tr>`,
              )
              .join("")}
          </table>
        </div>`
      : "";

  const upNextBlock = upNextBadges
    .slice(0, 4)
    .map(
      (b) => `
      <div style="margin-bottom:13px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom:5px;">
          <tr>
            <td style="font-size:13.5px;color:#0f172a;font-weight:600;">
              ${escapeHtml(b.name)} <span style="font-weight:400;color:#64748b;">· ${escapeHtml(b.categoryLabel)}</span>
            </td>
            <td align="right" style="font-size:12px;font-weight:600;color:#475569;white-space:nowrap;">
              ${formatNumber(b.current)} / ${formatNumber(b.target)}
            </td>
          </tr>
        </table>
        <div style="height:7px;background:#f2f0ea;border-radius:999px;overflow:hidden;">
          <div style="height:7px;width:${Math.max(5, b.pct)}%;background:#e11d48;border-radius:999px;"></div>
        </div>
      </div>`,
    )
    .join("");

  const gamingTrophiesBlock =
    gamingUnlockedThisWeek.length > 0
      ? `
        <div style="margin-top:16px;padding-top:16px;border-top:1px solid #f0eee8;">
          <div style="font-size:11.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;margin-bottom:8px;">
            Gaming Trophies Unlocked This Week
          </div>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
            ${gamingUnlockedThisWeek
              .slice(0, 8)
              .map(
                (a) => `
                <tr>
                  <td style="padding:4px 0;font-size:13.5px;color:#334155;">
                    <strong style="color:#0f172a;">${escapeHtml(a.name)}</strong> <span style="color:#7c3aed;font-weight:600;">(${escapeHtml(a.game_name)})</span>
                  </td>
                </tr>`,
              )
              .join("")}
          </table>
        </div>`
      : `
        <div style="margin-top:14px;padding-top:14px;border-top:1px solid #f0eee8;font-size:12.5px;color:#64748b;">
          Gaming trophies: <strong style="color:#334155;">${formatNumber(gamingTotalUnlocked)} / ${formatNumber(gamingTotalAll)}</strong> unlocked all-time
        </div>`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Kotonoha · Weekly Summary</title>
</head>
<body style="margin:0;padding:0;background:#f8f7f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Hiragino Sans',Helvetica,Arial,sans-serif;color:#0f172a;-webkit-font-smoothing:antialiased;">
  <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">
    ${escapeHtml(preheaderText)}&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;
  </div>

  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8f7f4;padding:28px 14px 40px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;">

          <tr>
            <td style="padding:0 4px 18px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="left" style="vertical-align:middle;">
                    <a href="${escapeHtml(DASHBOARD_URL)}" style="text-decoration:none;">
                      <img src="${LOGO_URL}" alt="Kotonoha 言の葉" height="32" style="display:block;height:32px;width:auto;border:0;" />
                    </a>
                  </td>
                  <td align="right" style="vertical-align:middle;font-size:12.5px;font-weight:600;color:#64748b;">
                    ${escapeHtml(weekRangeLabel)}${isTest ? " · Test" : ""}
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding-bottom:14px;">
              <div style="background:#ffffff;border:1px solid #e7e5df;border-radius:22px;padding:34px 24px 28px;text-align:center;">
                <div style="font-size:54px;font-weight:800;letter-spacing:-0.04em;line-height:1;color:#0f172a;">
                  ${escapeHtml(formatHours(thisWeek.immersionHours))}
                </div>
                <div style="font-size:14px;color:#64748b;font-weight:500;margin-top:8px;margin-bottom:24px;">
                  Studied this week · <strong style="color:#0f172a;">${escapeHtml(formatHours(allTime.immersionHours))}</strong> all-time
                </div>

                <table role="presentation" align="center" cellspacing="0" cellpadding="0" style="margin:0 auto;">
                  <tr>
                    ${dayDotsHtml}
                  </tr>
                </table>

                <div style="margin-top:16px;">
                  <span style="display:inline-block;padding:5px 12px;border-radius:999px;background:#fce7ec;color:#e11d48;font-size:12px;font-weight:800;">
                    🔥 ${streakDays}-day streak
                  </span>
                </div>
              </div>
            </td>
          </tr>

          <tr>
            <td style="padding-bottom:14px;">
              <div style="background:#ffffff;border:1px solid #e7e5df;border-radius:22px;padding:22px 24px;">
                <div style="font-size:15px;font-weight:800;letter-spacing:-0.015em;color:#0f172a;margin-bottom:8px;">
                  This Week
                </div>

                <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                  ${weekRow("#eab308", "Listening", formatHours(thisWeek.listeningHours))}
                  ${weekRow("#3b82f6", "Reading", readingValue)}
                  ${weekRow("#0ea5e9", "Daily Read", `${formatNumber(thisWeek.articlesCount)} article${thisWeek.articlesCount === 1 ? "" : "s"}`)}
                  ${weekRow("#ef4444", "Shadowing", formatHours(thisWeek.shadowingHours))}
                  ${weekRow("#10b981", "Writing", writingValue)}
                  ${weekRow("#8b5cf6", "Gaming", gamingRowValue, true)}
                </table>
              </div>
            </td>
          </tr>

          ${gamesPlayedCard}

          <tr>
            <td style="padding-bottom:14px;">
              <div style="background:#ffffff;border:1px solid #e7e5df;border-radius:22px;padding:22px 24px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom:16px;">
                  <tr>
                    <td align="left" style="vertical-align:middle;">
                      <img src="${escapeHtml(kaiten.chef.restaurant.sign)}" alt="回転ことば" height="36" style="display:block;height:36px;width:auto;border:0;" />
                      <div style="font-size:12.5px;color:#64748b;margin-top:6px;">
                        <strong style="color:#0f172a;">Lv.${kaiten.chef.level} ${escapeHtml(kaiten.chef.form.badge)}</strong> (${escapeHtml(kaiten.chef.form.jp)}) · ${escapeHtml(kaiten.chef.restaurant.name)}
                      </div>
                    </td>
                    <td align="right" style="vertical-align:middle;white-space:nowrap;">
                      <div style="display:inline-block;background:#fffbeb;border:1px solid #fde68a;color:#b45309;font-size:13px;font-weight:800;padding:5px 11px;border-radius:999px;">
                        ¥${formatNumber(kaiten.yen)}
                      </div>
                      <div style="font-size:11px;color:#94a3b8;margin-top:4px;font-weight:600;">
                        ${formatNumber(kaiten.xp)} XP
                      </div>
                    </td>
                  </tr>
                </table>

                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="table-layout:fixed;">
                  <tr>
                    <td width="33.3%" style="padding-right:5px;vertical-align:top;">
                      <div style="background:#f8f7f4;border-radius:14px;padding:12px 8px;text-align:center;">
                        <div style="font-size:11px;font-weight:600;color:#64748b;">Words</div>
                        <div style="font-size:19px;font-weight:800;color:#0f172a;margin-top:3px;">${formatNumber(kaiten.uniqueWords)}</div>
                        <div style="font-size:11px;color:#059669;font-weight:600;margin-top:2px;">${formatNumber(kaiten.masteredCount)} mastered</div>
                      </div>
                    </td>
                    <td width="33.3%" style="padding:0 3px;vertical-align:top;">
                      <div style="background:#f8f7f4;border-radius:14px;padding:12px 8px;text-align:center;">
                        <div style="font-size:11px;font-weight:600;color:#64748b;">Total Reviews</div>
                        <div style="font-size:19px;font-weight:800;color:#0f172a;margin-top:3px;">${formatNumber(kaiten.reviews)}</div>
                        <div style="font-size:11px;color:#64748b;margin-top:2px;">+${formatNumber(thisWeek.kaitenLoggedWords)} this week</div>
                      </div>
                    </td>
                    <td width="33.3%" style="padding-left:5px;vertical-align:top;">
                      <div style="background:#fdf2f4;border-radius:14px;padding:12px 8px;text-align:center;">
                        <div style="font-size:11px;font-weight:600;color:#be123c;">Due Now</div>
                        <div style="font-size:19px;font-weight:800;color:#e11d48;margin-top:3px;">${formatNumber(kaiten.dueNowCount)}</div>
                        <div style="font-size:11px;color:#9f1239;margin-top:2px;">+${formatNumber(kaiten.dueSoonCount)} next 7d</div>
                      </div>
                    </td>
                  </tr>
                </table>

                ${practiceWordsBlock}
              </div>
            </td>
          </tr>

          <tr>
            <td style="padding-bottom:18px;">
              <div style="background:#ffffff;border:1px solid #e7e5df;border-radius:22px;padding:22px 24px;">
                <div style="font-size:15px;font-weight:800;letter-spacing:-0.015em;color:#0f172a;margin-bottom:4px;">
                  Achievements
                </div>
                <div style="font-size:12.5px;color:#64748b;margin-bottom:16px;">
                  ${unlockedBadgesCount} of ${totalBadges} Kotonoha milestones unlocked (${Math.round((unlockedBadgesCount / Math.max(1, totalBadges)) * 100)}%)
                </div>

                ${newlyUnlockedBlock}

                <div style="font-size:11.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;margin-bottom:12px;">
                  Closest Up Next
                </div>
                ${upNextBlock}
                ${gamingTrophiesBlock}
              </div>
            </td>
          </tr>

          <tr>
            <td align="center" style="padding:4px 12px 0;">
              <a href="${escapeHtml(DASHBOARD_URL)}" style="display:inline-block;background:#e11d48;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:13px 28px;border-radius:999px;">
                Open Kotonoha &rarr;
              </a>
              <div style="margin-top:14px;font-size:12px;color:#94a3b8;">
                Sent weekly from Kotonoha &middot; ${escapeHtml(weekRangeLabel)}
              </div>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

Deno.serve(async (req: Request) => {
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const resendApiKey = Deno.env.get("RESEND_API_KEY");

    if (!resendApiKey) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: "RESEND_API_KEY secret is not configured in Supabase Edge Functions.",
        }),
        { status: 500, headers: { "Content-Type": "application/json" } },
      );
    }

    let body: Record<string, any> = {};
    if (req.method === "POST") {
      try {
        body = await req.json();
      } catch {
        body = {};
      }
    }

    const authHeader = req.headers.get("authorization") || "";
    const isServiceRole = authHeader === `Bearer ${serviceRoleKey}`;
    const isTest = Boolean(body.test) && isServiceRole;
    const force = Boolean(body.force) && isServiceRole;
    const fromOverride =
      typeof body.from === "string" && body.from.trim() && isServiceRole
        ? body.from.trim()
        : SENDER_EMAIL;
    const liveOverride =
      body.live_override && typeof body.live_override === "object" && isServiceRole
        ? body.live_override
        : null;

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    let userId: string | null = body.user_id && isServiceRole ? String(body.user_id) : null;
    const { data: kaitenRows, error: kaitenErr } = await supabase
      .from("kaiten_saves")
      .select("user_id, save_data, xp, yen, total_served, updated_at")
      .order("updated_at", { ascending: false })
      .limit(1);
    if (kaitenErr) throw kaitenErr;

    const kaitenRow = kaitenRows?.[0] || null;
    if (!userId && kaitenRow?.user_id) {
      userId = kaitenRow.user_id;
    }
    if (!userId) {
      const { data: evRow } = await supabase
        .from("tracking_events")
        .select("user_id")
        .order("created_at", { ascending: false })
        .limit(1);
      userId = evRow?.[0]?.user_id || null;
    }
    if (!userId) {
      return new Response(JSON.stringify({ ok: false, error: "No user data found." }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }

    const now = new Date();
    const weekKey = getIsoWeekKey(now);

    if (!isTest && !force) {
      const { data: existingRun } = await supabase
        .from("weekly_email_runs")
        .select("id, sent_at")
        .eq("user_id", userId)
        .eq("week_key", weekKey)
        .eq("is_test", false)
        .maybeSingle();

      if (existingRun) {
        return new Response(
          JSON.stringify({
            ok: true,
            skipped: true,
            reason: `Already sent weekly summary for ${weekKey}`,
            sent_at: existingRun.sent_at,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
    }

    const nowMs = now.getTime();
    const weekStartMs = nowMs - 7 * 86400000;
    const weekStartDate = new Date(weekStartMs);
    const weekRangeLabel = `${formatDateShort(weekStartDate)} – ${formatDateShort(now)}`;
    const last7Days = getLast7LondonDays(now);

    const [statsRes, liveApp, prevRunRes] = await Promise.all([
      supabase.rpc("get_weekly_summary_stats", {
        p_user_id: userId,
        p_now: now.toISOString(),
      }),
      fetchLiveAppStats(serviceRoleKey, userId),
      supabase
        .from("weekly_email_runs")
        .select("snapshot")
        .eq("user_id", userId)
        .eq("is_test", false)
        .order("sent_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (statsRes.error) throw statsRes.error;
    const statsData = statsRes.data;
    const prevRunRow = prevRunRes.data;

    const kaiten = getKaitenStats(kaitenRow?.save_data || null, nowMs);
    const practiceWords = await lookupPracticeWords(kaiten.missedWords);

    const syncedGamingHours =
      kaiten.liveTotals?.gamingHours != null && Number.isFinite(Number(kaiten.liveTotals.gamingHours))
        ? Number(kaiten.liveTotals.gamingHours)
        : null;
    const apiGamingHours = liveOverride?.gamingTotalHours ?? liveApp.gamingTotalHours ?? null;
    // Prefer the higher of live API vs app-synced total so an OpenXBL timeout can never under-report
    const liveGamingHours =
      syncedGamingHours != null && apiGamingHours != null
        ? Math.max(syncedGamingHours, apiGamingHours)
        : syncedGamingHours ?? apiGamingHours;

    const currentGamesSnapshot: Record<string, GameSnapshotEntry> | null =
      liveOverride?.gamesSnapshot ?? liveApp.gamesSnapshot ?? null;
    const prevGamesSnapshot: Record<string, GameSnapshotEntry> | null =
      prevRunRow?.snapshot?.games_snapshot && typeof prevRunRow.snapshot.games_snapshot === "object"
        ? prevRunRow.snapshot.games_snapshot
        : null;

    const gamingDiff = computeWeeklyGamingDiff(currentGamesSnapshot, prevGamesSnapshot);

    const liveLingqAllTime =
      liveOverride?.lingqAllTime ??
      liveApp.lingqAllTime ??
      (kaiten.liveTotals?.lingqWords != null ? Number(kaiten.liveTotals.lingqWords) : null);

    const liveLingq7d = liveOverride?.lingq7d ?? liveApp.lingq7d ?? null;

    const prevLingqWords =
      prevRunRow?.snapshot?.lingq_words_read != null
        ? Number(prevRunRow.snapshot.lingq_words_read)
        : null;
    const lingqWeeklyWords =
      liveLingq7d != null
        ? Math.max(0, liveLingq7d)
        : liveLingqAllTime != null && prevLingqWords != null
          ? Math.max(0, liveLingqAllTime - prevLingqWords)
          : 0;

    const syncedReadingWords =
      kaiten.liveTotals?.readingWords != null && Number.isFinite(Number(kaiten.liveTotals.readingWords))
        ? Number(kaiten.liveTotals.readingWords)
        : null;
    const apiCombinedReadingAllTime =
      liveLingqAllTime != null
        ? liveLingqAllTime +
          Math.max(0, (Number(statsData?.all_time?.reading_words) || 0) - 3052267)
        : null;
    const liveCombinedReadingAllTime =
      syncedReadingWords != null && apiCombinedReadingAllTime != null
        ? Math.max(syncedReadingWords, apiCombinedReadingAllTime)
        : syncedReadingWords ?? apiCombinedReadingAllTime;

    const thisWeek = normalizePeriod(statsData?.this_week, {
      extraReadingWords: lingqWeeklyWords,
      extraGamingHours: gamingDiff.weeklyHours,
    });
    const allTime = normalizePeriod(statsData?.all_time, {
      overrideGamingHours: liveGamingHours,
      overrideReadingWords: liveCombinedReadingAllTime,
    });
    const beforeThisWeek = normalizePeriod(statsData?.before_this_week, {
      overrideGamingHours:
        liveGamingHours != null ? Math.max(0, liveGamingHours - gamingDiff.weeklyHours) : null,
      overrideReadingWords:
        liveCombinedReadingAllTime != null
          ? Math.max(0, liveCombinedReadingAllTime - lingqWeeklyWords)
          : null,
    });
    const streakDays = Number(statsData?.streak_days) || 0;

    const currentProgress: Record<string, number> = {
      immersion: allTime.immersionHours,
      listening: allTime.listeningHours,
      shadowing: allTime.shadowingHours,
      gaming: allTime.gamingHours,
      kaiten: kaiten.reviews,
      articles: allTime.articlesCount,
      youtube: allTime.youtubeMinutes,
      quests: kaiten.clearedQuests,
      retell: allTime.retellCount,
      dictated: allTime.dictatedCount,
      reading: allTime.readingWords,
      writing: allTime.writingWords,
    };

    const prevSnapshotUnlocked = new Set<string>(
      Array.isArray(prevRunRow?.snapshot?.unlocked_badge_ids)
        ? prevRunRow.snapshot.unlocked_badge_ids
        : [],
    );

    const priorEventProgress: Record<string, number> = {
      immersion: beforeThisWeek.immersionHours,
      listening: beforeThisWeek.listeningHours,
      shadowing: beforeThisWeek.shadowingHours,
      gaming: beforeThisWeek.gamingHours,
      kaiten: prevRunRow?.snapshot?.kaiten_reviews ?? kaiten.reviews,
      articles: beforeThisWeek.articlesCount,
      youtube: beforeThisWeek.youtubeMinutes,
      quests: prevRunRow?.snapshot?.cleared_quests ?? kaiten.clearedQuests,
      retell: beforeThisWeek.retellCount,
      dictated: beforeThisWeek.dictatedCount,
      reading: beforeThisWeek.readingWords,
      writing: beforeThisWeek.writingWords,
    };

    const currentBadges = evaluateBadges(currentProgress);
    const priorBadgesMap = new Map(evaluateBadges(priorEventProgress).map((b) => [b.id, b.unlocked]));

    const unlockedBadges = currentBadges.filter((b) => b.unlocked);
    const newlyUnlockedBadges = unlockedBadges.filter((b) => {
      if (prevSnapshotUnlocked.size > 0) {
        return !prevSnapshotUnlocked.has(b.id);
      }
      return !priorBadgesMap.get(b.id);
    });

    const nextByCategory = new Map<string, BadgeInfo>();
    for (const b of currentBadges) {
      if (b.unlocked) continue;
      if (!nextByCategory.has(b.category)) {
        nextByCategory.set(b.category, b);
      }
    }
    const upNextBadges = [...nextByCategory.values()]
      .sort((a, b) => b.pct - a.pct)
      .slice(0, 5);

    const { data: achGames } = await supabase
      .from("achievement_games")
      .select("id, game_name")
      .eq("user_id", userId);
    const gameNameById = new Map<string, string>(
      (achGames || []).map((g: any) => [g.id, g.game_name]),
    );
    const gameIds = [...gameNameById.keys()];

    let gamingTotalUnlocked = 0;
    let gamingTotalAll = 0;
    const gamingUnlockedThisWeek: Array<{
      game_name: string;
      name: string;
      description: string | null;
    }> = [];

    if (gameIds.length > 0) {
      const { count: allCount } = await supabase
        .from("achievements")
        .select("id", { count: "exact", head: true })
        .in("achievement_game_id", gameIds);
      const { count: unlockedCount } = await supabase
        .from("achievements")
        .select("id", { count: "exact", head: true })
        .in("achievement_game_id", gameIds)
        .eq("unlocked", true);

      gamingTotalAll = allCount || 0;
      gamingTotalUnlocked = unlockedCount || 0;

      const { data: recentAch } = await supabase
        .from("achievements")
        .select("achievement_game_id, name, description, unlocked_at")
        .in("achievement_game_id", gameIds)
        .eq("unlocked", true)
        .gte("unlocked_at", weekStartDate.toISOString())
        .order("unlocked_at", { ascending: false })
        .limit(20);

      for (const a of recentAch || []) {
        gamingUnlockedThisWeek.push({
          game_name: gameNameById.get(a.achievement_game_id) || "Game",
          name: a.name,
          description: a.description,
        });
      }
    }

    const html = buildEmailHtml({
      weekRangeLabel,
      isTest,
      thisWeek,
      allTime,
      last7Days,
      streakDays,
      kaiten,
      practiceWords,
      hasGamingBaseline: gamingDiff.hasBaseline,
      gamesPlayedThisWeek: gamingDiff.gamesPlayedThisWeek,
      totalBadges: currentBadges.length,
      unlockedBadgesCount: unlockedBadges.length,
      newlyUnlockedBadges,
      upNextBadges,
      gamingUnlockedThisWeek,
      gamingTotalUnlocked,
      gamingTotalAll,
    });

    const subject = `${isTest ? "[Test] " : ""}${formatHours(thisWeek.immersionHours)} studied this week · Kotonoha (${weekRangeLabel})`;

    const resendRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromOverride,
        to: [RECIPIENT_EMAIL],
        subject,
        html,
      }),
    });

    const resendJson = await resendRes.json();
    if (!resendRes.ok) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: "Resend API error",
          status: resendRes.status,
          details: resendJson,
        }),
        { status: 502, headers: { "Content-Type": "application/json" } },
      );
    }

    await supabase.from("weekly_email_runs").insert({
      user_id: userId,
      week_key: weekKey,
      is_test: isTest,
      resend_email_id: resendJson?.id || null,
      snapshot: {
        unlocked_badge_ids: unlockedBadges.map((b) => b.id),
        kaiten_reviews: kaiten.reviews,
        cleared_quests: kaiten.clearedQuests,
        lingq_words_read: liveLingqAllTime,
        live_gaming_hours: liveGamingHours,
        games_snapshot: currentGamesSnapshot,
        week_immersion_hours: thisWeek.immersionHours,
        all_time_immersion_hours: allTime.immersionHours,
      },
    });

    return new Response(
      JSON.stringify({
        ok: true,
        email_id: resendJson?.id || null,
        to: RECIPIENT_EMAIL,
        from: fromOverride,
        week_range: weekRangeLabel,
        summary: {
          studied_this_week_hours: Number(thisWeek.immersionHours.toFixed(2)),
          all_time_hours: Number(allTime.immersionHours.toFixed(2)),
          gaming_all_time_hours: liveGamingHours,
          gaming_7d_hours: gamingDiff.weeklyHours,
          gaming_has_baseline: gamingDiff.hasBaseline,
          reading_words_this_week: thisWeek.readingWords,
          articles_this_week: thisWeek.articlesCount,
          badges_unlocked: unlockedBadges.length,
          newly_unlocked: newlyUnlockedBadges.length,
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  } catch (err) {
    console.error("weekly-summary-email error:", err);
    return new Response(
      JSON.stringify({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }
});
