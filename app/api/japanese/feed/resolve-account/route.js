import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    const body = await request.json().catch(() => ({}));
    const rawHandle = String(body?.handle || "")
      .trim()
      .replace(/^https?:\/\/bsky\.app\/profile\//i, "")
      .replace(/\/.*$/, "")
      .replace(/^@/, "");

    if (!rawHandle || !rawHandle.includes(".")) {
      return NextResponse.json(
        { error: "Enter a full Bluesky handle like famitsu.com or name.bsky.social" },
        { status: 400 },
      );
    }

    const res = await fetch(
      `https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(rawHandle)}`,
      { headers: { Accept: "application/json" }, cache: "no-store" },
    );

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.handle) {
      return NextResponse.json(
        { error: "Bluesky account not found. Double-check the @handle." },
        { status: 404 },
      );
    }

    return NextResponse.json({
      account: {
        handle: String(data.handle),
        label: String(data.displayName || data.handle).trim(),
        avatar: String(data.avatar || ""),
        tag: "Custom",
      },
    });
  } catch (err) {
    console.error("[FeedResolveAccount] error:", err);
    return NextResponse.json({ error: "Could not verify Bluesky account right now." }, { status: 500 });
  }
}
