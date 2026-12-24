import { supabase } from "@/lib/supabase";
import { mergeFsrsMaps } from "@/lib/kaitenFsrs";

const KAITEN_SAVES_TABLE = "kaiten_saves";

export function isValidSupabaseUserId(userId) {
  return typeof userId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId.trim());
}

function isMissingTableError(error) {
  const code = String(error?.code || "");
  const msg = [error?.message, error?.details, error?.hint].filter(Boolean).join(" ").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    (msg.includes("kaiten_saves") && (msg.includes("does not exist") || msg.includes("not found") || msg.includes("schema cache")))
  );
}

function sumUpgrades(upgrades = {}) {
  return (
    Number(upgrades?.knife || 0) +
    Number(upgrades?.kettle || 0) +
    Number(upgrades?.cat || 0) +
    Number(upgrades?.belt || 0)
  );
}

function mergeNumericMapMax(a = {}, b = {}) {
  const out = {};
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const k of keys) {
    const val = Math.max(Number(a?.[k] || 0), Number(b?.[k] || 0));
    if (val > 0) out[k] = val;
  }
  return out;
}

function cardFreshnessMs(card) {
  return Math.max(
    Number(card?.lastReviewedAt || 0),
    Number(card?.updatedAt || 0),
    Number(card?.createdAt || 0),
    Number(card?.savedAt || 0),
  );
}

function mergeVocabDecks(localDeck = [], remoteDeck = []) {
  const byWord = new Map();
  for (const card of [...(remoteDeck || []), ...(localDeck || [])]) {
    const key = String(card?.word || "").trim();
    if (!key) continue;
    const prev = byWord.get(key);
    if (!prev) {
      byWord.set(key, card);
      continue;
    }
    const nextTs = cardFreshnessMs(card);
    const prevTs = cardFreshnessMs(prev);
    const nextReps = Number(card?.reps || 0);
    const prevReps = Number(prev?.reps || 0);
    if (nextTs > prevTs || (nextTs === prevTs && nextReps >= prevReps)) {
      byWord.set(key, {
        ...prev,
        ...card,
        reading: card.reading || prev.reading,
        meaning: card.meaning || prev.meaning,
        contextSentence: card.contextSentence || prev.contextSentence || "",
      });
    }
  }
  return [...byWord.values()]
    .sort((a, b) => cardFreshnessMs(b) - cardFreshnessMs(a))
    .slice(0, 600);
}

function mergeDailyCircuits(a = null, b = null) {
  const dateA = String(a?.date || "");
  const dateB = String(b?.date || "");
  const stagesA = Array.isArray(a?.stages) ? a.stages.filter(Boolean) : [];
  const stagesB = Array.isArray(b?.stages) ? b.stages.filter(Boolean) : [];
  const celebratedA = Boolean(a?.celebrated);
  const celebratedB = Boolean(b?.celebrated);
  if (!dateA && !dateB) return null;
  if (dateA && dateA === dateB) {
    return {
      date: dateA,
      stages: [...new Set([...stagesA, ...stagesB])],
      ...(celebratedA || celebratedB ? { celebrated: true } : {}),
    };
  }
  return dateA > dateB
    ? { date: dateA, stages: [...new Set(stagesA)], ...(celebratedA ? { celebrated: true } : {}) }
    : { date: dateB, stages: [...new Set(stagesB)], ...(celebratedB ? { celebrated: true } : {}) };
}

function mergeCircuitListenProgress(localProg = null, remoteProg = null) {
  const a = localProg && typeof localProg === "object" && localProg.date ? localProg : null;
  const b = remoteProg && typeof remoteProg === "object" && remoteProg.date ? remoteProg : null;
  if (!a) return b;
  if (!b) return a;

  const dayA = String(a.date || "");
  const dayB = String(b.date || "");
  if (dayA !== dayB) return dayA > dayB ? a : b;

  const resetA = Number(a.resetAt || 0);
  const resetB = Number(b.resetAt || 0);
  const updatedA = Number(a.updatedAt || 0);
  const updatedB = Number(b.updatedAt || 0);

  if (resetA > resetB && resetA >= updatedB) return a;
  if (resetB > resetA && resetB >= updatedA) return b;

  return {
    date: dayA,
    seconds: Math.max(0, Math.floor(Number(a.seconds || 0)), Math.floor(Number(b.seconds || 0))),
    updatedAt: Math.max(updatedA, updatedB),
    resetAt: Math.max(resetA, resetB),
  };
}

function mergeStringSets(a = [], b = []) {
  return [...new Set([...(Array.isArray(b) ? b : []), ...(Array.isArray(a) ? a : [])].map((x) => String(x || "").trim()).filter(Boolean))];
}

function mergeJournalEntries(localList = [], remoteList = []) {
  const byId = new Map();
  for (const entry of [...(remoteList || []), ...(localList || [])]) {
    const id = String(entry?.id || "").trim();
    const text = String(entry?.text || "").trim();
    if (!id || !text) continue;
    if (!byId.has(id)) {
      byId.set(id, {
        id,
        text,
        chars: Number(entry.chars || text.replace(/\s+/g, "").length),
        createdAt: entry.createdAt || new Date().toISOString(),
      });
    }
  }
  return [...byId.values()]
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")))
    .slice(0, 120);
}

function mergeVoiceScoreHistory(localList = [], remoteList = []) {
  const byId = new Map();
  for (const item of [...(remoteList || []), ...(localList || [])]) {
    const id = String(item?.id || "").trim();
    if (!id) continue;
    if (!byId.has(id)) byId.set(id, item);
  }
  return [...byId.values()]
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")))
    .slice(0, 40);
}

function mergeReadStoryHistory(localList = [], remoteList = []) {
  const byTitle = new Map();
  for (const item of [...(localList || []), ...(remoteList || [])]) {
    const title = String(item?.title || "").trim();
    if (!title) continue;
    const prev = byTitle.get(title);
    if (!prev || String(item?.day || "") > String(prev?.day || "")) {
      byTitle.set(title, {
        id: String(item?.id || ""),
        title,
        category: String(item?.category || ""),
        day: String(item?.day || ""),
      });
    }
  }
  return [...byTitle.values()]
    .sort((a, b) => String(b.day || "").localeCompare(String(a.day || "")))
    .slice(0, 40);
}

function mergeDailyStory(localStory = null, remoteStory = null) {
  if (!localStory?.story && !remoteStory?.story) return null;
  if (!localStory?.story) return remoteStory;
  if (!remoteStory?.story) return localStory;
  const dayA = String(localStory.day || "");
  const dayB = String(remoteStory.day || "");
  if (dayA !== dayB) return dayA > dayB ? localStory : remoteStory;
  return Number(localStory.updatedAt || 0) >= Number(remoteStory.updatedAt || 0) ? localStory : remoteStory;
}

function pickNewerField(localProfile, remoteProfile, field, stampKey) {
  const hasLocal = localProfile && field in localProfile && localProfile[field] !== undefined;
  const hasRemote = remoteProfile && field in remoteProfile && remoteProfile[field] !== undefined;
  if (!hasLocal) return hasRemote ? remoteProfile[field] : undefined;
  if (!hasRemote) return localProfile[field];
  const localTs = Number(localProfile?.[stampKey] || 0);
  const remoteTs = Number(remoteProfile?.[stampKey] || 0);
  return localTs >= remoteTs ? localProfile[field] : remoteProfile[field];
}

function mergeKotonohaProfiles(localProfile = {}, remoteProfile = {}) {
  const lp = localProfile && typeof localProfile === "object" ? localProfile : {};
  const rp = remoteProfile && typeof remoteProfile === "object" ? remoteProfile : {};

  const merged = {
    ...rp,
    ...lp,
    vocabDeck: mergeVocabDecks(lp.vocabDeck, rp.vocabDeck),
    clearedVoiceQuests: mergeStringSets(lp.clearedVoiceQuests, rp.clearedVoiceQuests),
    voiceScoreHistory: mergeVoiceScoreHistory(lp.voiceScoreHistory, rp.voiceScoreHistory),
    journalEntries: mergeJournalEntries(lp.journalEntries, rp.journalEntries),
    readStoryHistory: mergeReadStoryHistory(lp.readStoryHistory, rp.readStoryHistory),
  };

  const mergedCircuit = mergeDailyCircuits(lp.dailyCircuit, rp.dailyCircuit);
  if (mergedCircuit) merged.dailyCircuit = mergedCircuit;
  // Legacy checkmarks may have been inferred from general study logs.
  const explicitCircuit = mergeDailyCircuits(lp.dailyCircuitV2, rp.dailyCircuitV2);
  if (explicitCircuit) merged.dailyCircuitV2 = explicitCircuit;

  const mergedDailyStory = mergeDailyStory(lp.dailyStory, rp.dailyStory);
  if (mergedDailyStory) merged.dailyStory = mergedDailyStory;

  const mergedCircuitListen = mergeCircuitListenProgress(lp.circuitListenProgress, rp.circuitListenProgress);
  if (mergedCircuitListen) merged.circuitListenProgress = mergedCircuitListen;

  // Timestamp-resolved preferences so a stale tab/device never clobbers a newer change from phone or desktop!
  const fieldPairs = [
    ["circuitSettings", "circuitSettingsAt"],
    ["dailyGoalMinutes", "dailyGoalMinutesAt"],
    ["readerLevel", "readerLevelAt"],
    ["voiceSettings", "voiceSettingsAt"],
    ["feedAccounts", "feedAccountsAt"],
    ["feedIncludeLiveJp", "feedIncludeLiveJpAt"],
    ["liveTotals", "liveTotalsAt"],
    ["watchedMovies", "watchedMoviesAt"],
  ];
  for (const [field, stampKey] of fieldPairs) {
    const val = pickNewerField(lp, rp, field, stampKey);
    if (val !== undefined) merged[field] = val;
    const maxStamp = Math.max(Number(lp?.[stampKey] || 0), Number(rp?.[stampKey] || 0));
    if (maxStamp > 0) merged[stampKey] = maxStamp;
  }

  return merged;
}

export function mergeKaitenSaves(localSave = {}, remoteSave = {}, defaultSave = {}) {
  const a = { ...defaultSave, ...(localSave || {}) };
  const b = { ...defaultSave, ...(remoteSave || {}) };

  const upgradesA = { ...(defaultSave.upgrades || {}), ...(a.upgrades || {}) };
  const upgradesB = { ...(defaultSave.upgrades || {}), ...(b.upgrades || {}) };
  const mergedUpgrades = {
    knife: Math.max(Number(upgradesA.knife || 0), Number(upgradesB.knife || 0)),
    kettle: Math.max(Number(upgradesA.kettle || 0), Number(upgradesB.kettle || 0)),
    cat: Math.max(Number(upgradesA.cat || 0), Number(upgradesB.cat || 0)),
    belt: Math.max(Number(upgradesA.belt || 0), Number(upgradesB.belt || 0)),
  };

  // Progress score determines which side holds the canonical wallet balance after shop purchases
  const progressA = Number(a.xp || 0) + sumUpgrades(upgradesA) * 1500 + Number(a.totalServed || 0) * 10;
  const progressB = Number(b.xp || 0) + sumUpgrades(upgradesB) * 1500 + Number(b.totalServed || 0) * 10;
  const upgradesDiffer = sumUpgrades(upgradesA) !== sumUpgrades(upgradesB);

  let mergedYen = Math.max(Number(a.yen || 0), Number(b.yen || 0));
  if (upgradesDiffer) {
    mergedYen = progressA >= progressB ? Number(a.yen || 0) : Number(b.yen || 0);
  }

  // Merge daily bounties safely across devices
  const dateA = String(a.dailyDate || "");
  const dateB = String(b.dailyDate || "");
  let dailyDate = dateA >= dateB ? dateA : dateB;
  let dailyServed = 0;
  let dailyMaxCombo = 0;
  let dailyVipServed = 0;
  let dailyClaimed = {};

  if (dateA && dateA === dateB) {
    dailyServed = Math.max(Number(a.dailyServed || 0), Number(b.dailyServed || 0));
    dailyMaxCombo = Math.max(Number(a.dailyMaxCombo || 0), Number(b.dailyMaxCombo || 0));
    dailyVipServed = Math.max(Number(a.dailyVipServed || 0), Number(b.dailyVipServed || 0));
    dailyClaimed = { ...(b.dailyClaimed || {}), ...(a.dailyClaimed || {}) };
  } else if (dateA > dateB) {
    dailyServed = Number(a.dailyServed || 0);
    dailyMaxCombo = Number(a.dailyMaxCombo || 0);
    dailyVipServed = Number(a.dailyVipServed || 0);
    dailyClaimed = { ...(a.dailyClaimed || {}) };
  } else {
    dailyServed = Number(b.dailyServed || 0);
    dailyMaxCombo = Number(b.dailyMaxCombo || 0);
    dailyVipServed = Number(b.dailyVipServed || 0);
    dailyClaimed = { ...(b.dailyClaimed || {}) };
  }

  const primaryMissed = progressA >= progressB ? a.missed || {} : b.missed || {};
  const secondaryMissed = progressA >= progressB ? b.missed || {} : a.missed || {};
  const mergedMastered = mergeNumericMapMax(a.mastered, b.mastered);
  const mergedMissed = { ...primaryMissed };
  for (const [word, count] of Object.entries(secondaryMissed)) {
    if (!(word in mergedMissed) && !mergedMastered[word] && Number(count) > 0) {
      mergedMissed[word] = Number(count);
    }
  }

  return {
    ...defaultSave,
    xp: Math.max(Number(a.xp || 0), Number(b.xp || 0)),
    yen: Math.max(0, Math.round(mergedYen)),
    bestScore: Math.max(Number(a.bestScore || 0), Number(b.bestScore || 0)),
    totalServed: Math.max(Number(a.totalServed || 0), Number(b.totalServed || 0)),
    shiftsCompleted: Math.max(Number(a.shiftsCompleted || 0), Number(b.shiftsCompleted || 0)),
    starRating: Math.min(5.0, Math.max(Number(a.starRating || 1.0), Number(b.starRating || 1.0))),
    friendship: mergeNumericMapMax(a.friendship, b.friendship),
    dailyDate,
    dailyServed,
    dailyMaxCombo,
    dailyVipServed,
    dailyClaimed,
    missed: mergedMissed,
    mastered: mergedMastered,
    fsrs: mergeFsrsMaps(a.fsrs, b.fsrs),
    upgrades: mergedUpgrades,
    ...(a.kotonohaProfile || b.kotonohaProfile
      ? { kotonohaProfile: mergeKotonohaProfiles(a.kotonohaProfile, b.kotonohaProfile) }
      : {}),
  };
}

export async function fetchKaitenCloudSave(userId) {
  if (!supabase || !isValidSupabaseUserId(userId)) {
    return { status: "skipped", save: null };
  }

  try {
    const { data, error } = await supabase
      .from(KAITEN_SAVES_TABLE)
      .select("save_data, xp, yen, total_served, updated_at")
      .eq("user_id", userId)
      .maybeSingle();

    if (error) {
      if (isMissingTableError(error)) {
        return { status: "missing_table", save: null };
      }
      return { status: "error", save: null, error };
    }

    if (!data?.save_data || typeof data.save_data !== "object") {
      return { status: "empty", save: null };
    }

    return {
      status: "ok",
      save: {
        ...data.save_data,
        xp: Math.max(Number(data.save_data.xp || 0), Number(data.xp || 0)),
        yen: Math.max(Number(data.save_data.yen || 0), Number(data.yen || 0)),
        totalServed: Math.max(Number(data.save_data.totalServed || 0), Number(data.total_served || 0)),
      },
      updatedAt: data.updated_at || null,
    };
  } catch (error) {
    return { status: "error", save: null, error };
  }
}

export async function upsertKaitenCloudSave(userId, saveData, defaultSave = {}) {
  if (!supabase || !isValidSupabaseUserId(userId) || !saveData) {
    return { status: "skipped" };
  }

  try {
    // Always merge with the latest remote row first so a stale tab/device can NEVER overwrite higher XP/level/upgrades
    const { data: currentRow, error: readError } = await supabase
      .from(KAITEN_SAVES_TABLE)
      .select("save_data, xp, yen, total_served")
      .eq("user_id", userId)
      .maybeSingle();

    if (readError) {
      if (isMissingTableError(readError)) {
        return { status: "missing_table" };
      }
      return { status: "error", error: readError };
    }

    let mergedSaveData = saveData;
    if (currentRow?.save_data && typeof currentRow.save_data === "object") {
      const remoteNormalized = {
        ...currentRow.save_data,
        xp: Math.max(Number(currentRow.save_data.xp || 0), Number(currentRow.xp || 0)),
        yen: Math.max(Number(currentRow.save_data.yen || 0), Number(currentRow.yen || 0)),
        totalServed: Math.max(Number(currentRow.save_data.totalServed || 0), Number(currentRow.total_served || 0)),
      };
      mergedSaveData = mergeKaitenSaves(saveData, remoteNormalized, defaultSave);
      if (currentRow.save_data.kotonohaProfile && !mergedSaveData.kotonohaProfile) {
        mergedSaveData = { ...mergedSaveData, kotonohaProfile: currentRow.save_data.kotonohaProfile };
      }
    }

    const payload = {
      user_id: userId,
      save_data: mergedSaveData,
      xp: Math.max(0, Math.round(Number(mergedSaveData.xp || 0))),
      yen: Math.max(0, Math.round(Number(mergedSaveData.yen || 0))),
      total_served: Math.max(0, Math.round(Number(mergedSaveData.totalServed || 0))),
      updated_at: new Date().toISOString(),
    };

    const { error } = await supabase
      .from(KAITEN_SAVES_TABLE)
      .upsert(payload, { onConflict: "user_id" });

    if (error) {
      if (isMissingTableError(error)) {
        return { status: "missing_table" };
      }
      return { status: "error", error };
    }

    return { status: "ok", save: mergedSaveData };
  } catch (error) {
    return { status: "error", error };
  }
}

// Explicit full reset of KaitenKotoba progression (overwrites cloud row directly WITHOUT merging old high XP, while preserving kotonohaProfile!)
export async function resetKaitenCloudSave(userId, freshSave = {}) {
  if (!supabase || !isValidSupabaseUserId(userId)) {
    return { status: "skipped" };
  }

  try {
    const { data: currentRow, error: readError } = await supabase
      .from(KAITEN_SAVES_TABLE)
      .select("save_data")
      .eq("user_id", userId)
      .maybeSingle();

    if (readError) {
      if (isMissingTableError(readError)) return { status: "missing_table" };
      return { status: "error", error: readError };
    }

    const existingProfile = currentRow?.save_data?.kotonohaProfile;
    const nextSaveData = existingProfile
      ? { ...freshSave, kotonohaProfile: existingProfile }
      : { ...freshSave };

    const { error } = await supabase
      .from(KAITEN_SAVES_TABLE)
      .upsert(
        {
          user_id: userId,
          save_data: nextSaveData,
          xp: 0,
          yen: 0,
          total_served: 0,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" },
      );

    if (error) {
      if (isMissingTableError(error)) return { status: "missing_table" };
      return { status: "error", error };
    }

    return { status: "ok" };
  } catch (error) {
    return { status: "error", error };
  }
}

// Cloud-syncs ALL Kotonoha learning profile data (mined vocabDeck, adaptive i+1 readerLevel, custom circuitSettings,
// dailyGoalMinutes, dailyCircuit, clearedVoiceQuests, voiceScoreHistory, voiceSettings, journalEntries, readStoryHistory, dailyStory)
// inside the existing RLS-protected `public.kaiten_saves.save_data` JSONB column!
export async function fetchKotonohaLearningCloud(userId) {
  if (!supabase || !isValidSupabaseUserId(userId)) {
    return { status: "skipped", profile: null };
  }
  try {
    const { data, error } = await supabase
      .from(KAITEN_SAVES_TABLE)
      .select("save_data, updated_at")
      .eq("user_id", userId)
      .maybeSingle();

    if (error) {
      if (isMissingTableError(error)) return { status: "missing_table", profile: null };
      return { status: "error", profile: null, error };
    }
    const profile = data?.save_data?.kotonohaProfile || null;
    return { status: profile ? "ok" : "empty", profile, updatedAt: data?.updated_at || null };
  } catch (error) {
    return { status: "error", profile: null, error };
  }
}

function stampExplicitFields(patch = {}) {
  const now = Date.now();
  const stamped = { ...(patch || {}) };
  if ("circuitSettings" in stamped && !stamped.circuitSettingsAt) stamped.circuitSettingsAt = now;
  if ("dailyGoalMinutes" in stamped && !stamped.dailyGoalMinutesAt) stamped.dailyGoalMinutesAt = now;
  if ("readerLevel" in stamped && !stamped.readerLevelAt) stamped.readerLevelAt = now;
  if ("voiceSettings" in stamped && !stamped.voiceSettingsAt) stamped.voiceSettingsAt = now;
  if ("feedAccounts" in stamped && !stamped.feedAccountsAt) stamped.feedAccountsAt = now;
  if ("feedIncludeLiveJp" in stamped && !stamped.feedIncludeLiveJpAt) stamped.feedIncludeLiveJpAt = now;
  if ("liveTotals" in stamped && !stamped.liveTotalsAt) stamped.liveTotalsAt = now;
  if ("watchedMovies" in stamped && !stamped.watchedMoviesAt) stamped.watchedMoviesAt = now;
  return stamped;
}

export async function syncKotonohaLearningCloud(userId, localProfile = {}) {
  if (!supabase || !isValidSupabaseUserId(userId)) {
    return { status: "skipped" };
  }
  try {
    const { data, error: readError } = await supabase
      .from(KAITEN_SAVES_TABLE)
      .select("save_data, xp, yen, total_served")
      .eq("user_id", userId)
      .maybeSingle();

    if (readError) {
      if (isMissingTableError(readError)) return { status: "missing_table" };
      return { status: "error", error: readError };
    }

    const existingSave = data?.save_data && typeof data.save_data === "object" ? data.save_data : {};
    const existingProfile =
      existingSave.kotonohaProfile && typeof existingSave.kotonohaProfile === "object"
        ? existingSave.kotonohaProfile
        : {};

    const stampedLocal = stampExplicitFields(localProfile);
    const mergedProfile = {
      ...mergeKotonohaProfiles(stampedLocal, existingProfile),
      updatedAt: new Date().toISOString(),
    };

    const nextSaveData = {
      ...existingSave,
      kotonohaProfile: mergedProfile,
    };

    const { error: upsertError } = await supabase.from(KAITEN_SAVES_TABLE).upsert(
      {
        user_id: userId,
        save_data: nextSaveData,
        xp: Math.max(0, Math.round(Number(data?.xp ?? existingSave.xp ?? 0))),
        yen: Math.max(0, Math.round(Number(data?.yen ?? existingSave.yen ?? 0))),
        total_served: Math.max(0, Math.round(Number(data?.total_served ?? existingSave.totalServed ?? 0))),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );

    if (upsertError) {
      if (isMissingTableError(upsertError)) return { status: "missing_table" };
      return { status: "error", error: upsertError };
    }

    return { status: "ok", profile: mergedProfile };
  } catch (error) {
    return { status: "error", error };
  }
}

// Live cross-device Realtime subscription (Supabase Postgres Changes over WebSocket!)
export function subscribeToKotonohaCloudSync(userId, { onSaveChange, onTrackingChange, onStatus } = {}) {
  if (!supabase || !isValidSupabaseUserId(userId)) {
    return () => {};
  }

  const channelName = `kotonoha-sync:${userId}:${Math.random().toString(36).slice(2, 7)}`;
  const channel = supabase
    .channel(channelName)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: KAITEN_SAVES_TABLE,
        filter: `user_id=eq.${userId}`,
      },
      (payload) => {
        onSaveChange?.(payload?.new || null);
      },
    )
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "tracking_events",
        filter: `user_id=eq.${userId}`,
      },
      (payload) => {
        onTrackingChange?.(payload?.new || null);
      },
    )
    .subscribe((status) => {
      onStatus?.(status);
    });

  return () => {
    try {
      supabase.removeChannel(channel);
    } catch {}
  };
}

export {
  mergeDailyCircuits,
  mergeDailyStory,
  mergeJournalEntries,
  mergeKotonohaProfiles,
  mergeReadStoryHistory,
  mergeStringSets,
  mergeVocabDecks,
  mergeVoiceScoreHistory,
};
