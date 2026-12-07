import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import { ensureUserProfile } from "@/lib/profiles";
import { upsertGoogleOAuthTokens } from "@/lib/googleOAuthTokens";
import { logAuthError, logAuthInfo, summarizeSupabaseSession } from "@/lib/authLogging";

function buildRedirectUrl(request, params = {}) {
  const redirectUrl = new URL("/", request.url);

  Object.entries(params).forEach(([key, value]) => {
    if (value) {
      redirectUrl.searchParams.set(key, value);
    }
  });

  return redirectUrl;
}

function redirectWithCookies(request, pendingCookies = [], params = {}) {
  const response = NextResponse.redirect(buildRedirectUrl(request, params));

  pendingCookies.forEach(({ name, value, options }) => {
    response.cookies.set(name, value, options);
  });

  return response;
}

function clearPkceVerifierCookies(cookieStore, pendingCookies = []) {
  const pkceCookieNames = cookieStore
    .getAll()
    .map((cookie) => cookie?.name || "")
    .filter((name) => name.endsWith("-code-verifier"));

  pkceCookieNames.forEach((name) => {
    const options = {
      path: "/",
      maxAge: 0,
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    };

    pendingCookies.push({ name, value: "", options });
    cookieStore.set(name, "", options);
  });

  return pkceCookieNames;
}

function deriveGoogleProviderExpiry() {
  return new Date(Date.now() + 55 * 60 * 1000).toISOString();
}

export async function GET(request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const authError = requestUrl.searchParams.get("error");
  const authErrorCode = requestUrl.searchParams.get("error_code");
  const authErrorDescription = requestUrl.searchParams.get("error_description");
  const cookieStore = await cookies();
  const pendingCookies = [];

  logAuthInfo("Callback", "Google auth callback received", {
    hasCode: Boolean(code),
    authError,
    authErrorCode,
  });

  if (authError) {
    const clearedPkceCookies = clearPkceVerifierCookies(cookieStore, pendingCookies);
    logAuthError("Callback", "Supabase Google auth callback returned an error", null, {
      authError,
      authErrorCode,
      authErrorDescription,
      clearedPkceCookieCount: clearedPkceCookies.length,
    });

    if (authErrorCode === "identity_already_exists") {
      return redirectWithCookies(request, pendingCookies, {
        auth_status: "google_identity_already_linked",
        auth_message: "Google is already linked. Restoring YouTube now.",
        auth_error_code: authErrorCode,
      });
    }

    return redirectWithCookies(request, pendingCookies, {
      auth_error: authError === "access_denied" ? "oauth_cancelled" : authError,
      auth_message: authErrorDescription || "Google auth could not be completed.",
      auth_error_code: authErrorCode || "",
    });
  }

  if (!code) {
    clearPkceVerifierCookies(cookieStore, pendingCookies);
    logAuthError("Callback", "Supabase Google auth callback is missing an auth code");

    return redirectWithCookies(request, pendingCookies, {
      auth_error: "missing_code",
    });
  }

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      auth: {
        flowType: "pkce",
      },
      cookies: {
        get(name) {
          return cookieStore.get(name)?.value;
        },
        set(name, value, options) {
          pendingCookies.push({ name, value, options });
          cookieStore.set(name, value, options);
        },
        remove(name, options) {
          const removeOptions = {
            ...options,
            maxAge: 0,
          };

          pendingCookies.push({ name, value: "", options: removeOptions });
          cookieStore.set(name, "", removeOptions);
        },
      },
    },
  );
  const { data: exchangeData, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    const clearedPkceCookies = clearPkceVerifierCookies(cookieStore, pendingCookies);
    logAuthError("Callback", "Failed to exchange Supabase auth code for session", error);
    logAuthInfo("Callback", "Cleared PKCE verifier cookies after exchange failure", {
      clearedPkceCookieCount: clearedPkceCookies.length,
      errorCode: error.code || "",
    });

    return redirectWithCookies(request, pendingCookies, {
      auth_error: error.code || "oauth_exchange_failed",
      auth_message: error.message || "Google auth could not be completed.",
    });
  }

  const session = exchangeData?.session;
  if (!session?.user?.id) {
    return redirectWithCookies(request, pendingCookies, { auth_error: "missing_session" });
  }

  await ensureUserProfile(session.user, supabase);

  if (!session.provider_token) {
    if (session.user?.app_metadata?.provider === "email") {
      return redirectWithCookies(request, pendingCookies, { auth_status: "email_authenticated" });
    }
    logAuthError("Callback", "Google auth completed without a provider access token");
    return redirectWithCookies(request, pendingCookies, {
      auth_error: "youtube_token_missing",
      auth_message: "Google did not return YouTube access. Reconnect YouTube and allow access to your account.",
    });
  }

  try {
    const stored = await upsertGoogleOAuthTokens({
      userId: session.user.id,
      email: session.user.email ?? null,
      providerToken: session.provider_token,
      providerRefreshToken: session.provider_refresh_token,
      tokenType: "Bearer",
      scope: session.granted_scopes || "",
      expiresAt: deriveGoogleProviderExpiry(),
    });
    logAuthInfo("Callback", "Persisted Google OAuth tokens for YouTube", {
      session: summarizeSupabaseSession(session),
      hasStoredRefreshToken: Boolean(stored?.refresh_token),
    });
    if (!stored?.refresh_token) {
      return redirectWithCookies(request, pendingCookies, {
        auth_status: "google_authenticated",
        auth_message: "Google granted YouTube access for this session. Reconnect YouTube to enable automatic refresh.",
      });
    }
  } catch (tokenPersistError) {
    logAuthError("Callback", "Failed to persist Google OAuth tokens to private storage", tokenPersistError);
    return redirectWithCookies(request, pendingCookies, {
      auth_error: "youtube_token_storage_failed",
      auth_message: "Google sign-in succeeded, but YouTube access could not be saved. Reconnect YouTube to try again.",
    });
  }

  return redirectWithCookies(request, pendingCookies, { auth_status: "google_authenticated" });
}
