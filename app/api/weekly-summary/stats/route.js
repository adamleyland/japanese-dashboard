import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  buildLingQApiHeaders,
  extractLingQReadingChartWords,
  getLingQApiToken,
} from "@/lib/reading/lingq";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function collectStatsNodes(value, result = []) {
  if (!value || typeof value !== "object") return result;
  if (Array.isArray(value)) {
    value.forEach((entry) => collectStatsNodes(entry, result));
    return result;
  }
  if (Array.isArray(value.stats)) {
    result.push(...value.stats);
  }
  Object.values(value).forEach((entry) => collectStatsNodes(entry, result));
  return result;
}

async function fetchSteamGames() {
  const apiKey = process.env.STEAM_API_KEY;
  const steamId = process.env.STEAM_USER_ID;
  if (!apiKey || !steamId) return [];

  try {
    const url = `https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${encodeURIComponent(
      apiKey,
    )}&steamid=${encodeURIComponent(steamId)}&include_appinfo=1&include_played_free_games=1`;
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!res.ok) return [];
    const json = await res.json();
    const games = Array.isArray(json?.response?.games) ? json.response.games : [];
    return games.map((g) => ({
      source: "steam",
      sourceGameId: String(g.appid),
      title: String(g.name || "Steam Game"),
      artworkUrl: `https://cdn.akamai.steamstatic.com/steam/apps/${g.appid}/header.jpg`,
      minutesTotal: Math.max(0, Number(g.playtime_forever || 0)),
    }));
  } catch {
    return [];
  }
}

async function fetchXboxGames() {
  const apiKey = process.env.XBL_API_KEY;
  const xuid = process.env.XBL_XUID;
  if (!apiKey || !xuid) return [];

  const headers = {
    "x-authorization": apiKey,
    Accept: "application/json",
    "Accept-Language": "en-GB",
  };

  try {
    const res = await fetch(`https://xbl.io/api/v2/player/titleHistory/${encodeURIComponent(xuid)}`, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const payload = await res.json().catch(() => ({}));
    const titles =
      payload?.content?.titles ||
      payload?.titles ||
      payload?.content?.items ||
      payload?.items ||
      [];
    if (!Array.isArray(titles)) return [];

    const gameTitles = titles.filter(
      (t) =>
        t?.titleId &&
        String(t?.type || "Game").toLowerCase() !== "application" &&
        String(t?.type || "Game").toLowerCase() !== "app",
    );

    const results = [];
    const batchSize = 4;
    for (let i = 0; i < gameTitles.length; i += batchSize) {
      const batch = gameTitles.slice(i, i + batchSize);
      const batchRes = await Promise.all(
        batch.map(async (t) => {
          const titleId = String(t.titleId);
          let minutes = 0;
          for (let attempt = 0; attempt < 2; attempt += 1) {
            try {
              const statRes = await fetch(
                `https://xbl.io/api/v2/achievements/stats/${encodeURIComponent(titleId)}`,
                { headers, cache: "no-store", signal: AbortSignal.timeout(8000) },
              );
              if (statRes.ok) {
                const statPayload = await statRes.json().catch(() => ({}));
                const stats = collectStatsNodes(statPayload);
                const hit = stats.find((s) => s?.name === "MinutesPlayed");
                const val = Number(hit?.value);
                if (Number.isFinite(val) && val >= 0) {
                  minutes = Math.round(val);
                  break;
                }
              }
            } catch {
              // retry once
            }
          }
          const art =
            t.displayImage ||
            t.artworkUrl ||
            t.boxArt?.tileUrl ||
            t.images?.[0]?.url ||
            null;
          return {
            source: "xbox",
            sourceGameId: titleId,
            title: String(t.name || t.title || "Xbox Game"),
            artworkUrl:
              typeof art === "string" && art.startsWith("http")
                ? art.replace(/^http:\/\//, "https://")
                : null,
            minutesTotal: minutes,
          };
        }),
      );
      results.push(...batchRes);
    }

    return results.filter((g) => g.minutesTotal > 0);
  } catch {
    return [];
  }
}

async function fetchLingqStats() {
  const token = getLingQApiToken();
  if (!token) {
    return { configured: false, wordsReadAllTime: null, wordsRead7d: null };
  }

  const headers = buildLingQApiHeaders();
  try {
    const [allRes, weekRes] = await Promise.all([
      fetch("https://www.lingq.com/api/v3/ja/progress/chart_data/?metric=reading&period=all", {
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      }),
      fetch("https://www.lingq.com/api/v3/ja/progress/chart_data/?metric=reading&period=last_7d", {
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      }),
    ]);

    const allJson = allRes.ok ? await allRes.json().catch(() => null) : null;
    const weekJson = weekRes.ok ? await weekRes.json().catch(() => null) : null;

    const wordsReadAllTime = extractLingQReadingChartWords(allJson);
    let wordsRead7d = null;
    if (Array.isArray(weekJson) && weekJson.length > 0) {
      wordsRead7d = Math.round(
        weekJson.reduce((sum, pt) => sum + (Number(pt?.daily) || 0), 0),
      );
    }

    return {
      configured: true,
      wordsReadAllTime,
      wordsRead7d,
    };
  } catch {
    return { configured: true, wordsReadAllTime: null, wordsRead7d: null };
  }
}

export async function GET(request) {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const authHeader = request.headers.get("authorization") || "";

  if (!serviceRoleKey || authHeader !== `Bearer ${serviceRoleKey}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const requestedUserId = searchParams.get("user_id");

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const [steamGames, xboxGames, lingq, excludedRes, adjustmentsRes] = await Promise.all([
    fetchSteamGames(),
    fetchXboxGames(),
    fetchLingqStats(),
    requestedUserId
      ? supabase
          .from("excluded_games")
          .select("source, source_game_id")
          .eq("user_id", requestedUserId)
      : supabase.from("excluded_games").select("source, source_game_id"),
    requestedUserId
      ? supabase
          .from("game_playtime_adjustments")
          .select("source, source_game_id, adjustment_minutes")
          .eq("user_id", requestedUserId)
      : supabase
          .from("game_playtime_adjustments")
          .select("source, source_game_id, adjustment_minutes"),
  ]);

  const excludedSet = new Set(
    (excludedRes.data || []).map((r) => `${r.source}:${r.source_game_id}`),
  );
  const adjustmentMap = new Map(
    (adjustmentsRes.data || []).map((r) => [
      `${r.source}:${r.source_game_id}`,
      Number(r.adjustment_minutes) || 0,
    ]),
  );

  const allGames = [...steamGames, ...xboxGames];
  let totalMinutes = 0;
  const gamesSnapshot = {};

  for (const g of allGames) {
    const key = `${g.source}:${g.sourceGameId}`;
    if (excludedSet.has(key)) continue;
    const adj = adjustmentMap.get(key) || 0;
    const adjustedMinutes = Math.max(0, g.minutesTotal + adj);
    totalMinutes += adjustedMinutes;

    if (adjustedMinutes > 0) {
      gamesSnapshot[key] = {
        title: g.title,
        artworkUrl: g.artworkUrl,
        totalMinutes: adjustedMinutes,
      };
    }
  }

  return NextResponse.json({
    ok: true,
    gaming: {
      totalHours: Math.round((totalMinutes / 60) * 100) / 100,
      gamesSnapshot,
    },
    lingq,
    fetchedAt: new Date().toISOString(),
  });
}
