import { NextResponse } from "next/server";
import { getOptionalServerEnv } from "@/lib/serverEnv";
import { requireAuthenticatedUser } from "@/lib/apiAuth";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const OPENROUTER_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const TEXT_MODELS = [
  "openrouter/free",
  "google/gemma-3-27b-it:free",
  "google/gemma-3-12b-it:free",
];

function extractJson(raw = "") {
  const cleaned = String(raw || "")
    .replace(/```json\s*/gi, "")
    .replace(/```/g, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

export async function POST(request) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;
    const body = await request.json().catch(() => ({}));
    const text = String(body?.text || "").trim().slice(0, 1200);
    const prompt = String(body?.prompt || "").trim().slice(0, 240);
    const sourcePassage = typeof body?.sourcePassage === "string" ? body.sourcePassage.trim().slice(0, 600) : "";

    if (!text || text.length < 4) {
      return NextResponse.json({ error: "Write a short Japanese sentence first." }, { status: 400 });
    }

    const apiKey = getOptionalServerEnv("OPENROUTER_API_KEY");
    const configuredModel = getOptionalServerEnv("OPENROUTER_MODEL");
    if (!apiKey) {
      return NextResponse.json({ error: "OPENROUTER_API_KEY is not configured." }, { status: 500 });
    }

    const modelsToTry = [
      ...(configuredModel ? [configuredModel] : []),
      ...TEXT_MODELS.filter((m) => m !== configuredModel),
    ];

    const systemPrompt = [
      "You are a warm, encouraging native Japanese editor helping an intermediate/advanced learner notice the gap between their writing and natural native Japanese.",
      "Preserve their exact intended meaning, tone, and politeness register.",
      ...(sourcePassage ? [
        "The learner is retelling a passage in their own words. Use the passage only to understand the context. Focus on the naturalness of the learner's own Japanese and explain the most useful changes. Do not add omitted details or copy wording from the source to replace an already natural paraphrase.",
      ] : []),
      "Reply ONLY with strict JSON in this exact format:",
      '{"natural":"Natural native Japanese version","praise":"1 short encouraging sentence in English","takeaways":[{"original":"short phrase from learner","better":"more natural Japanese phrase","why":"brief 1-line explanation in English"}]}',
      "Keep takeaways to at most 2 high-value points (if their Japanese is already completely natural, return 0 or 1 subtle stylistic polish).",
    ].join("\n");

    const userPrompt = [
      prompt ? `Journal prompt: ${prompt}` : "",
      sourcePassage ? `Source passage for context:\n${sourcePassage}` : "",
      `Learner's Japanese entry:\n${text}`,
    ]
      .filter(Boolean)
      .join("\n\n");

    for (const model of modelsToTry) {
      try {
        const res = await fetch(OPENROUTER_ENDPOINT, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "HTTP-Referer": "https://www.jpdashboard.app",
            "X-Title": "Kotonoha Journal Polish",
          },
          body: JSON.stringify({
            model,
            temperature: 0.35,
            max_tokens: sourcePassage ? 1200 : 550,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userPrompt },
            ],
          }),
          signal: AbortSignal.timeout(15000),
        });

        if (!res.ok) continue;
        const data = await res.json();
        const parsed = extractJson(data?.choices?.[0]?.message?.content || "");
        if (parsed?.natural) {
          return NextResponse.json({
            natural: String(parsed.natural).trim(),
            praise: String(parsed.praise || "Great Japanese output!").trim(),
            takeaways: Array.isArray(parsed.takeaways)
              ? parsed.takeaways.slice(0, 2).map((t) => ({
                  original: String(t?.original || "").trim(),
                  better: String(t?.better || "").trim(),
                  why: String(t?.why || "").trim(),
                }))
              : [],
          });
        }
      } catch {
        // try next model
      }
    }

    return NextResponse.json({ error: "Could not check right now — try again in a moment." }, { status: 502 });
  } catch (err) {
    return NextResponse.json({ error: err?.message || "Unexpected error" }, { status: 500 });
  }
}
