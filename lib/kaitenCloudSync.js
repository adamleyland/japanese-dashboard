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

function mergeDailyCircuits(a = null, b = null) {
  const dateA = String(a?.date || "");
  const dateB = String(b?.date || "");
  const stagesA = Array.isArray(a?.stages) ? a.stages.filter(Boolean) : [];
  const stagesB = Array.isArray(b?.stages) ? b.stages.filter(Boolean) : [];
  if (!dateA && !dateB) return null;
  if (dateA && dateA === dateB) {
    return { date: dateA, stages: [...new Set([...stagesA, ...stagesB])] };
  }
  return dateA > dateB
    ? { date: dateA, stages: [...new Set(stagesA)] }
    : { date: dateB, stages: [...new Set(stagesB)] };
}

function mergeKotonohaProfiles(localProfile = {}, remoteProfile = {}) {
  const merged = {
    ...(remoteProfile || {}),
    ...(localProfile || {}),
    vocabDeck: mergeVocabDecks(localProfile?.vocabDeck, remoteProfile?.vocabDeck),
  };
  const mergedCircuit = mergeDailyCircuits(localProfile?.dailyCircuit, remoteProfile?.dailyCircuit);
  if (mergedCircuit) merged.dailyCircuit = mergedCircuit;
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

function mergeVocabDecks(localDeck = [], remoteDeck = []) {
  const byWord = new Map();
  for (const card of [...(remoteDeck || []), ...(localDeck || [])]) {
    const key = String(card?.word || "").trim();
    if (!key) continue;
    const prev = byWord.get(key);
    if (!prev || Number(card.savedAt || 0) >= Number(prev.savedAt || 0)) {
      byWord.set(key, card);
    }
  }
  return [...byWord.values()].slice(-400);
}

// Cloud-syncs ALL SLA learning profile data (mined vocabDeck, adaptive i+1 readerLevel, custom circuitSettings, dailyGoalMinutes)
// inside the existing RLS-protected `public.kaiten_saves.save_data` JSONB column (zero extra tables needed!).
export async function fetchKotonohaLearningCloud(userId) {
  if (!supabase || !isValidSupabaseUserId(userId)) {
    return { status: "skipped", profile: null };
  }
  try {
    const { data, error } = await supabase
      .from(KAITEN_SAVES_TABLE)
      .select("save_data")
      .eq("user_id", userId)
      .maybeSingle();

    if (error) {
      if (isMissingTableError(error)) return { status: "missing_table", profile: null };
      return { status: "error", profile: null, error };
    }
    const profile = data?.save_data?.kotonohaProfile || null;
    return { status: profile ? "ok" : "empty", profile };
  } catch (error) {
    return { status: "error", profile: null, error };
  }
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

    const mergedProfile = {
      ...mergeKotonohaProfiles(localProfile, existingProfile),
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

export { mergeDailyCircuits, mergeVocabDecks };
