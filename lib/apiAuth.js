import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";

/**
 * Verifies that the caller holds a valid Supabase Auth session cookie.
 * Protects paid OpenAI / OpenRouter API endpoints from unauthenticated internet abuse.
 */
export async function requireAuthenticatedUser() {
  try {
    const cookieStore = await cookies();
    const { client } = createSupabaseServerClient(cookieStore);
    const { data, error } = await client.auth.getUser();
    if (error || !data?.user) {
      return {
        ok: false,
        user: null,
        response: NextResponse.json(
          { error: "Authentication required" },
          { status: 401 },
        ),
      };
    }
    return { ok: true, user: data.user, response: null };
  } catch {
    return {
      ok: false,
      user: null,
      response: NextResponse.json(
        { error: "Authentication check failed" },
        { status: 401 },
      ),
    };
  }
}
