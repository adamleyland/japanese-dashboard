import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import {
  clearLegacyGoogleProviderTokens,
  deleteStoredGoogleOAuthTokens,
  getStoredGoogleOAuthTokens,
  getValidGoogleAccessToken,
  refreshGoogleAccessToken,
  revokeGoogleOAuthToken,
} from "@/lib/googleOAuthTokens";
import { fetchYouTubeAccountBundle } from "@/lib/youtubeServer";
import { logYoutubeApiCall } from "@/lib/youtubeDiagnostics";

const ACCOUNT_BUNDLE_CACHE_TTL_MS = 5 * 60 * 1000;
const accountBundleCache = new Map();
const inflightAccountBundleRequests = new Map();
const OAUTH_COOKIE_REMOVAL_OPTIONS = {
  path: "/",
  maxAge: 0,
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
};

function jsonError(status, code, message, source) {
  return NextResponse.json(
    {
      ok: false,
      code,
      message,
      source,
    },
    { status },
  );
}

function getCacheKey(userId) {
  return String(userId || "");
}

function readCachedAccountBundle(userId) {
  const cacheKey = getCacheKey(userId);
  const cachedEntry = accountBundleCache.get(cacheKey);
  if (!cachedEntry) {
    return null;
  }

  if (
    Date.now() - cachedEntry.cachedAt > ACCOUNT_BUNDLE_CACHE_TTL_MS ||
    !(Date.parse(cachedEntry.payload.tokenMeta?.expiresAt) > Date.now() + 60_000)
  ) {
    accountBundleCache.delete(cacheKey);
    return null;
  }

  return cachedEntry;
}

function writeCachedAccountBundle(userId, payload) {
  accountBundleCache.set(getCacheKey(userId), {
    cachedAt: Date.now(),
    payload,
  });
}

function clearCachedAccountBundle(userId) {
  accountBundleCache.delete(getCacheKey(userId));
  inflightAccountBundleRequests.delete(getCacheKey(userId));
}

function clearSupabasePkceVerifierCookies(cookieStore, response) {
  const cookieNames = cookieStore
    .getAll()
    .map((cookie) => cookie?.name || "")
    .filter((name) => name.endsWith("-code-verifier"));

  cookieNames.forEach((cookieName) => {
    response.cookies.set(cookieName, "", OAUTH_COOKIE_REMOVAL_OPTIONS);
  });

  return cookieNames;
}

async function readJsonBody(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

async function hardResetYoutubeConnection(userId, { reason = "hard-reset" } = {}) {
  console.info("[YouTube OAuth] Hard reset start", {
    userId,
    reason,
  });

  const storedTokens = await getStoredGoogleOAuthTokens(userId);

  if (storedTokens?.refresh_token) {
    await revokeGoogleOAuthToken(storedTokens.refresh_token);
  }

  if (storedTokens?.access_token) {
    await revokeGoogleOAuthToken(storedTokens.access_token);
  }

  await deleteStoredGoogleOAuthTokens(userId);
  await clearLegacyGoogleProviderTokens(userId);
  clearCachedAccountBundle(userId);

  console.info("[YouTube OAuth] Hard reset complete", {
    userId,
    reason,
    revokedRefreshToken: Boolean(storedTokens?.refresh_token),
    revokedAccessToken: Boolean(storedTokens?.access_token),
  });

  return {
    revokedRefreshToken: Boolean(storedTokens?.refresh_token),
    revokedAccessToken: Boolean(storedTokens?.access_token),
  };
}

function shouldBypassCache(reason) {
  return (
    reason === "manual-connect" ||
    reason === "google-auth-return" ||
    reason === "manual_queue_refresh" ||
    reason === "daily_auto_refresh" ||
    reason === "reset-youtube-state" ||
    reason === "end_of_queue"
  );
}

function parseCsvParam(searchParams, key, limit = 100) {
  return [
    ...new Set(
      String(searchParams.get(key) || "")
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  ].slice(0, limit);
}

function parseCsvListParam(searchParams, key, limit = 100) {
  return String(searchParams.get(key) || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .slice(0, limit);
}

async function withAuthenticatedUser(request, handler) {
  const cookieStore = await cookies();
  const { client, pendingCookies } = createSupabaseServerClient(cookieStore);
  const { data, error } = await client.auth.getUser();
  let response;
  if (!error && data?.user?.id) {
    response = await handler(request, data.user, cookieStore);
  } else if (error?.name === "AuthRetryableFetchError" || error?.status >= 500) {
    response = jsonError(503, "supabase_auth_unavailable", "The dashboard session could not be checked. Try again shortly.", "supabase");
  } else {
    response = jsonError(401, "supabase_session_missing", "Sign in to the dashboard to restore YouTube.", "supabase");
  }

  for (const { name, value, options } of pendingCookies) {
    if (!response.cookies.has(name)) response.cookies.set(name, value, options);
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

async function buildAccountResponse(userId, requestReason, queueOptions = {}) {
  const tokenResult = await getValidGoogleAccessToken(userId);

  console.info("[YouTube API] Resolved Google token for account bundle request", {
    userId,
    requestReason,
    ok: Boolean(tokenResult?.ok),
    code: tokenResult?.code || "",
    refreshed: Boolean(tokenResult?.refreshed),
    expiresAt: tokenResult?.expiresAt || null,
  });

  if (!tokenResult.ok) {
    return tokenResult;
  }

  try {
    const bundle = await fetchYouTubeAccountBundle(tokenResult.accessToken, [], {
      reason: requestReason,
      ...queueOptions,
    });

    return {
      ok: true,
      payload: {
        accountProfile: bundle.accountProfile,
        subscribedChannels: bundle.subscribedChannels,
        accountVideos: bundle.accountVideos,
        quotaExceeded: bundle.quotaExceeded,
        tokenMeta: {
          expiresAt: tokenResult.expiresAt || null,
          refreshed: Boolean(tokenResult.refreshed),
        },
      },
    };
  } catch (error) {
    const status = Number(error?.status || 0);
    const canRetryWithFreshToken = status === 401 && !tokenResult.refreshed;

    console.error("[YouTube API] Initial account bundle fetch failed", {
      userId,
      requestReason,
      status,
      canRetryWithFreshToken,
      errorMessage: error?.message || String(error || ""),
      body: error?.errorInfo?.parsedBody || error?.errorInfo?.bodyText || null,
    });

    if (!canRetryWithFreshToken) {
      throw error;
    }

    const refreshedToken = await refreshGoogleAccessToken(userId);
    console.info("[YouTube API] Retrying account bundle after token refresh", {
      userId,
      requestReason,
      ok: Boolean(refreshedToken?.ok),
      code: refreshedToken?.code || "",
      expiresAt: refreshedToken?.expiresAt || null,
    });
    if (!refreshedToken.ok) {
      return refreshedToken;
    }

    const bundle = await fetchYouTubeAccountBundle(refreshedToken.accessToken, [], {
      reason: `${requestReason}:refreshed-token`,
      ...queueOptions,
    });

    return {
      ok: true,
      payload: {
        accountProfile: bundle.accountProfile,
        subscribedChannels: bundle.subscribedChannels,
        accountVideos: bundle.accountVideos,
        quotaExceeded: bundle.quotaExceeded,
        tokenMeta: {
          expiresAt: refreshedToken.expiresAt || null,
          refreshed: true,
        },
      },
    };
  }
}

export async function GET(request) {
  return withAuthenticatedUser(request, getAccount);
}

async function getAccount(request, user) {
  const requestUrl = new URL(request.url);
  const requestReason = requestUrl.searchParams.get("reason") || "unknown";
  if (requestReason === "google-auth-return") clearCachedAccountBundle(user.id);
  const queueOptions = {
    selectedChannelIds: parseCsvParam(requestUrl.searchParams, "selectedChannelIds", 250),
    excludedChannelIds: parseCsvParam(requestUrl.searchParams, "excludedChannelIds", 250),
    excludeVideoIds: parseCsvParam(requestUrl.searchParams, "excludeVideoIds", 100),
    recentVideoIds: parseCsvParam(requestUrl.searchParams, "recentVideoIds", 250),
    preferredChannelIds: parseCsvListParam(requestUrl.searchParams, "preferredChannelIds", 100),
    preferredVideoIds: parseCsvParam(requestUrl.searchParams, "preferredVideoIds", 100),
  };
  const cacheBypass = shouldBypassCache(requestReason);
  const endpoint = "/api/youtube/account";

  logYoutubeApiCall({
    phase: "request",
    endpoint,
    reason: requestReason,
    caller: "youtubeAccountRoute.GET",
    transport: "server",
    details: {
      userId: user.id,
      cacheBypass,
      selectedChannelCount: queueOptions.selectedChannelIds.length,
      excludedVideoCount: queueOptions.excludeVideoIds.length,
      recentVideoCount: queueOptions.recentVideoIds.length,
      preferredChannelCount: queueOptions.preferredChannelIds.length,
      preferredVideoCount: queueOptions.preferredVideoIds.length,
    },
  });

  const cachedEntry = cacheBypass ? null : readCachedAccountBundle(user.id);
  if (cachedEntry) {
    logYoutubeApiCall({
      phase: "success",
      endpoint,
      reason: requestReason,
      caller: "youtubeAccountRoute.GET",
      transport: "server",
      cached: true,
      status: 200,
      details: {
        userId: user.id,
      },
    });

    return NextResponse.json({
      ok: true,
      ...cachedEntry.payload,
      servedFromCache: true,
      lastSyncedAt: cachedEntry.cachedAt,
    });
  }

  const cacheKey = getCacheKey(user.id);
  const inflightPromise = cacheBypass ? null : inflightAccountBundleRequests.get(cacheKey);
  const responsePromise = inflightPromise ?? (async () => {
    const response = await buildAccountResponse(user.id, requestReason, queueOptions);

    if (!response.ok) {
      if (response.code === "google_refresh_not_configured") {
        console.error("[YouTube API] Check the Google OAuth server configuration", {
          userId: user.id,
          requestReason,
        });
      }

      return {
        ok: false,
        status: response.status || 400,
        code: response.code,
        message: response.message,
        source: response.source || "google",
      };
    }

    const shouldUpdateCache =
      !response.payload.quotaExceeded &&
      (inflightAccountBundleRequests.get(cacheKey) === responsePromise ||
        ((requestReason === "manual_queue_refresh" ||
          requestReason === "daily_auto_refresh" ||
          requestReason === "end_of_queue") &&
          Array.isArray(response.payload.accountVideos) &&
          response.payload.accountVideos.length > 0));
    if (shouldUpdateCache) {
      writeCachedAccountBundle(user.id, response.payload);
    }

    return {
      ok: true,
      ...response.payload,
      servedFromCache: false,
      lastSyncedAt: Date.now(),
    };
  })();

  if (!cacheBypass && !inflightPromise) {
    inflightAccountBundleRequests.set(cacheKey, responsePromise);
  }

  try {
    const payload = await responsePromise;

    if (!payload.ok) {
      logYoutubeApiCall({
        phase: "fail",
        endpoint,
        reason: requestReason,
        caller: "youtubeAccountRoute.GET",
        transport: "server",
        status: payload.status,
        details: {
          userId: user.id,
          code: payload.code,
        },
      });

      return jsonError(
        payload.status,
        payload.code,
        payload.message,
        payload.source,
      );
    }

    console.info("[YouTube API] Account route returning connected payload", {
      userId: user.id,
      requestReason,
      servedFromCache: Boolean(payload.servedFromCache),
      hasAccountProfile: Boolean(payload.accountProfile),
      subscribedChannelCount: Array.isArray(payload.subscribedChannels)
        ? payload.subscribedChannels.length
        : 0,
      accountVideoCount: Array.isArray(payload.accountVideos) ? payload.accountVideos.length : 0,
      firstVideoId: payload.accountVideos?.[0]?.id || "",
    });
    logYoutubeApiCall({
      phase: "success",
      endpoint,
      reason: requestReason,
      caller: "youtubeAccountRoute.GET",
      transport: "server",
      status: 200,
      details: {
        userId: user.id,
      },
    });

    return NextResponse.json(payload);
  } catch (routeError) {
    if (["insufficientPermissions", "ACCESS_TOKEN_SCOPE_INSUFFICIENT"].includes(routeError?.errorInfo?.reason)) {
      return jsonError(409, "google_reconnect_required", "Google has not granted YouTube access. Reconnect YouTube to approve it.", "google");
    }
    console.error("[YouTube API] Failed to build account bundle", {
      userId: user.id,
      requestReason,
      status: routeError?.status || 0,
      errorMessage: routeError?.message || String(routeError || ""),
      body: routeError?.errorInfo?.parsedBody || routeError?.errorInfo?.bodyText || null,
    });
    logYoutubeApiCall({
      phase: "fail",
      endpoint,
      reason: requestReason,
      caller: "youtubeAccountRoute.GET",
      transport: "server",
      status: 502,
      details: {
        userId: user.id,
      },
    });

    return jsonError(
      502,
      "youtube_fetch_failed",
      routeError?.message || "Failed to load YouTube account data.",
      "youtube",
    );
  } finally {
    if (!inflightPromise && inflightAccountBundleRequests.get(cacheKey) === responsePromise) {
      inflightAccountBundleRequests.delete(cacheKey);
    }
  }
}

export async function DELETE() {
  return withAuthenticatedUser(null, deleteAccount);
}

async function deleteAccount(_request, user) {
  try {
    await hardResetYoutubeConnection(user.id, {
      reason: "disconnect",
    });

    logYoutubeApiCall({
      phase: "success",
      endpoint: "/api/youtube/account",
      reason: "disconnect",
      caller: "youtubeAccountRoute.DELETE",
      transport: "server",
      status: 200,
      details: {
        userId: user.id,
      },
    });

    return NextResponse.json({
      ok: true,
    });
  } catch (deleteError) {
    console.error("[YouTube API] Failed to disconnect stored Google tokens", {
      userId: user.id,
      errorMessage: deleteError?.message || String(deleteError || ""),
    });

    return jsonError(
      500,
      "youtube_disconnect_failed",
      "Failed to disconnect stored YouTube authorization.",
      "google",
    );
  }
}

export async function POST(request) {
  return withAuthenticatedUser(request, resetAccount);
}

async function resetAccount(request, user, cookieStore) {
  const body = await readJsonBody(request);
  const reason =
    typeof body?.reason === "string" && body.reason.trim() ? body.reason.trim() : "hard-reset";

  try {
    const resetSummary = await hardResetYoutubeConnection(user.id, {
      reason,
    });
    const response = NextResponse.json({
      ok: true,
      ...resetSummary,
    });
    const clearedPkceCookies = clearSupabasePkceVerifierCookies(cookieStore, response);

    logYoutubeApiCall({
      phase: "success",
      endpoint: "/api/youtube/account",
      reason,
      caller: "youtubeAccountRoute.POST",
      transport: "server",
      status: 200,
      details: {
        userId: user.id,
        clearedPkceCookieCount: clearedPkceCookies.length,
      },
    });

    return response;
  } catch (resetError) {
    console.error("[YouTube OAuth] Hard reset failed", {
      userId: user.id,
      reason,
      errorMessage: resetError?.message || String(resetError || ""),
    });

    return jsonError(
      500,
      "youtube_hard_reset_failed",
      "Failed to fully clear YouTube authorization state.",
      "google",
    );
  }
}
