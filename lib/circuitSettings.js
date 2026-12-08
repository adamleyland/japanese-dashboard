import { readLocalJson, writeLocalJson } from "@/lib/kotonohaSrs";

export const DEFAULT_CIRCUIT_SETTINGS = {
  kaitenWords: 10, // 5 | 10 | 15 | 20 | 30
  readLength: "medium", // "short" (~350 chars) | "medium" (~750 chars) | "long" (~1250 chars)
  listenMinutes: 20, // 5 | 10 | 15 | 20 | 30 | 0 (open)
  shadowSentences: 10, // 5 | 10 | 15 | 20 | 0 (endless)
  journalTargetChars: 80, // 50 | 80 | 150 | 250
};

function keyFor(userId) {
  return `kotonoha_circuit_settings_v1:${userId || "local"}`;
}

export function readCircuitSettings(userId) {
  const saved = readLocalJson(keyFor(userId), null);
  if (!saved || typeof saved !== "object") {
    return { ...DEFAULT_CIRCUIT_SETTINGS };
  }
  return {
    ...DEFAULT_CIRCUIT_SETTINGS,
    ...saved,
  };
}

export function saveCircuitSettings(userId, nextSettings) {
  const merged = {
    ...DEFAULT_CIRCUIT_SETTINGS,
    ...(nextSettings || {}),
  };
  writeLocalJson(keyFor(userId), merged);
  return merged;
}
