import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseJsonLoose(raw) {
  const txt = String(raw || "").trim();
  if (!txt) return null;
  try {
    return JSON.parse(txt);
  } catch {
    const m = txt.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
      return JSON.parse(m[0]);
    } catch {
      return null;
    }
  }
}

export async function POST(request) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    const body = await request.json().catch(() => ({}));
    const text = String(body?.text || "").trim().slice(0, 800);
    if (!text) {
      return NextResponse.json({ error: "Missing post text" }, { status: 400 });
    }

    const systemPrompt = `Translate the Japanese social media post into crisp, natural English.
Return STRICT JSON ONLY:
{
  "translation": "Natural English translation capturing the tone and vibe",
  "note": "Optional ultra-short 1-sentence note explaining any internet slang, contraction, or cultural nuance (empty string if straightforward)"
}`;

    const openAiKey = process.env.OPENAI_API_KEY || "";
    const openRouterKey = process.env.OPENROUTER_API_KEY || "";
    let parsed = null;

    if (openAiKey) {
      try {
        const res = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${openAiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: "gpt-4o-mini",
            temperature: 0.25,
            max_tokens: 240,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: text },
            ],
          }),
        });
        if (res.ok) {
          const data = await res.json();
          parsed = parseJsonLoose(data?.choices?.[0]?.message?.content);
        }
      } catch {}
    }

    if (!parsed && openRouterKey) {
      try {
        const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${openRouterKey}`,
            "Content-Type": "application/json",
            "HTTP-Referer": "https://www.jpdashboard.app",
            "X-Title": "Kotonoha Feed Translate",
          },
          body: JSON.stringify({
            model: "google/gemini-2.5-flash",
            temperature: 0.25,
            max_tokens: 240,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: text },
            ],
          }),
        });
        if (res.ok) {
          const data = await res.json();
          parsed = parseJsonLoose(data?.choices?.[0]?.message?.content);
        }
      } catch {}
    }

    if (!parsed?.translation) {
      return NextResponse.json({ error: "Translation unavailable right now." }, { status: 502 });
    }

    return NextResponse.json({
      translation: String(parsed.translation).trim(),
      note: String(parsed.note || "").trim(),
    });
  } catch (err) {
    console.error("[FeedTranslate] error:", err);
    return NextResponse.json({ error: "Could not translate post." }, { status: 500 });
  }
}
