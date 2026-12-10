import { NextResponse } from "next/server";
import { getDifficultyLevel, VOICE_QUESTS } from "@/data/voiceQuests";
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

function normalizeReview(parsed) {
  const scoreRaw = Number(parsed?.overallScore);
  const overallScore = Number.isFinite(scoreRaw) ? Math.max(40, Math.min(100, Math.round(scoreRaw))) : 82;
  const ratingLabel = String(parsed?.ratingLabel || "Great Effort").trim().slice(0, 32);
  const summary = String(parsed?.summary || "Nice work staying in Japanese and moving the conversation forward.").trim();
  const nailed = Array.isArray(parsed?.nailed)
    ? parsed.nailed
        .map((item) => ({
          jp: String(item?.jp || "").trim(),
          note: String(item?.note || "").trim(),
        }))
        .filter((item) => item.jp)
        .slice(0, 2)
    : [];
  const upgrades = Array.isArray(parsed?.upgrades)
    ? parsed.upgrades
        .map((item) => ({
          said: String(item?.said || "").trim(),
          native: String(item?.native || "").trim(),
          note: String(item?.note || "").trim(),
        }))
        .filter((item) => item.native)
        .slice(0, 3)
    : [];
  const nextFocus = String(parsed?.nextFocus || "").trim();

  return {
    overallScore,
    ratingLabel,
    summary,
    nailed,
    upgrades,
    nextFocus,
  };
}

export async function POST(request) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    const body = await request.json().catch(() => ({}));
    const questId = String(body?.questId || "");
    const levelCfg = getDifficultyLevel(String(body?.level || "n3").toLowerCase());
    const quest = VOICE_QUESTS.find((q) => q.id === questId);
    const messages = Array.isArray(body?.messages) ? body.messages.slice(-24) : [];
    const completed = Array.isArray(body?.completed) ? body.completed : [];

    const userTurns = messages.filter((m) => m?.role === "user" && String(m?.text || "").trim());
    if (userTurns.length === 0) {
      return NextResponse.json({ error: "No spoken learner turns to review yet." }, { status: 400 });
    }

    const transcript = messages
      .filter((m) => String(m?.text || "").trim())
      .map((m) => `${m.role === "user" ? "Learner" : quest?.npcName || "NPC"}: ${String(m.text).trim()}`)
      .join("\n");

    const completedCount = completed.filter(Boolean).length;
    const totalObjectives = quest?.objectives?.length || completed.length || 4;

    const systemPrompt = `You are a warm, insightful Tokyo Japanese speaking coach reviewing a learner's live roleplay transcript.
Return STRICT JSON ONLY matching this exact schema:
{
  "overallScore": 84,
  "ratingLabel": "Natural Flow",
  "summary": "1 concise encouraging sentence about how they handled the scenario.",
  "nailed": [
    { "jp": "exact or cleaned Japanese line the learner actually said well", "note": "brief 6-12 word English praise" }
  ],
  "upgrades": [
    {
      "said": "what the learner actually said (or tried to say)",
      "native": "more natural Tokyo Japanese way to say it",
      "note": "brief 8-16 word explanation of why it sounds more natural"
    }
  ],
  "nextFocus": "1 concise actionable speaking habit or grammar tip for their next call."
}

Guidelines:
- Calibrate scoring fairly and encouragingly for their target level (${levelCfg.label}): most genuine conversations score 72–96.
- "nailed" should have 1–2 real moments from the learner's turns.
- "upgrades" should have 2–3 high-value "How a Native Would Say It" upgrades grounded in what the learner actually said (or if they spoke flawlessly, show 2 natural casual/polite variations for the same situation).
- Keep all Japanese crisp and natural (normal kanji/kana, NO romaji). Keep English notes super concise and scannable.`;

    const userPrompt = `Scenario: ${quest ? `${quest.title} (${quest.setting})` : "Japanese Roleplay"}
Target Level: ${levelCfg.label} (${levelCfg.sub})
Objectives Cleared: ${completedCount}/${totalObjectives}

Transcript:
${transcript}`;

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
            temperature: 0.35,
            max_tokens: 650,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userPrompt },
            ],
          }),
        });
        if (res.ok) {
          const data = await res.json();
          parsed = parseJsonLoose(data?.choices?.[0]?.message?.content);
        }
      } catch (err) {
        console.error("[VoiceReview] OpenAI error:", err?.message || err);
      }
    }

    if (!parsed && openRouterKey) {
      for (const model of ["google/gemini-2.5-flash", "openai/gpt-4o-mini"]) {
        try {
          const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${openRouterKey}`,
              "Content-Type": "application/json",
              "HTTP-Referer": "https://www.jpdashboard.app",
              "X-Title": "Kotonoha Voice Quest Review",
            },
            body: JSON.stringify({
              model,
              temperature: 0.35,
              max_tokens: 650,
              messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt },
              ],
            }),
          });
          if (res.ok) {
            const data = await res.json();
            parsed = parseJsonLoose(data?.choices?.[0]?.message?.content);
            if (parsed) break;
          }
        } catch (err) {
          console.error(`[VoiceReview] OpenRouter ${model} error:`, err?.message || err);
        }
      }
    }

    if (!parsed) {
      return NextResponse.json({ error: "Feedback generator temporarily unavailable." }, { status: 502 });
    }

    return NextResponse.json({ review: normalizeReview(parsed) });
  } catch (err) {
    console.error("[VoiceReview] exception:", err);
    return NextResponse.json({ error: "Could not generate conversation review." }, { status: 500 });
  }
}
