import { NextResponse } from "next/server";
import { getDifficultyLevel, VOICE_QUESTS } from "@/data/voiceQuests";
import { requireAuthenticatedUser } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REALTIME_MODELS = {
  "live-mini": "gpt-realtime-mini",
  "live-full": "gpt-realtime",
};

const SUPPORTED_REALTIME_VOICES = new Set([
  "alloy",
  "ash",
  "ballad",
  "coral",
  "echo",
  "sage",
  "shimmer",
  "verse",
  "marin",
  "cedar",
]);

function resolveRealtimeVoice(voice) {
  const clean = String(voice || "").trim().toLowerCase();
  if (SUPPORTED_REALTIME_VOICES.has(clean)) return clean;
  if (clean === "onyx") return "cedar";
  return "ash";
}

export async function POST(request) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    const apiKey = process.env.OPENAI_API_KEY || "";
    if (!apiKey) {
      return NextResponse.json(
        { error: "OPENAI_API_KEY is not configured on the server yet." },
        { status: 503 },
      );
    }

    const body = await request.json().catch(() => ({}));
    const questId = String(body?.questId || "");
    const engine = String(body?.engine || "live-mini");
    const levelCfg = getDifficultyLevel(String(body?.level || "n3").toLowerCase());
    const quest = VOICE_QUESTS.find((q) => q.id === questId);
    if (!quest) {
      return NextResponse.json({ error: "Unknown questId" }, { status: 400 });
    }

    const model = REALTIME_MODELS[engine] || "gpt-realtime-mini";
    const voice = resolveRealtimeVoice(quest.voice);
    const totalObjectives = quest.objectives.length;

    const objectivesList = quest.objectives
      .map((obj, idx) => `${idx + 1}. ${obj}`)
      .join("\n");

    const instructions = [
      `You are ${quest.npcName} in an interactive Japanese immersion roleplay lesson.`,
      `Setting: ${quest.setting}`,
      quest.npcInstructions,
      "",
      levelCfg.promptGuidance,
      "",
      `Learner's ${totalObjectives} Mission Objectives (guide them through these naturally, one step at a time):`,
      objectivesList,
      "",
      "STRICT IMMERSION & LESSON GUARDRAILS:",
      "- Speak ONLY in natural, warm, spoken Japanese (never English, never romaji, never meta commentary or stage directions). Even if the learner hesitates or slips into English, stay 100% in character and reply gently in simpler Japanese.",
      "- Keep every reply engaging, reactive, and concise so the learner speaks often.",
      "- Focus on ONE uncompleted objective at a time. If the conversation drifts off-topic for more than 1–2 turns, warmly bridge back in character with a natural question that nudges them toward the next uncompleted objective.",
      "- If the learner seems stuck or gives a very brief/unclear reply, help them naturally in character by offering a simple 2-choice Japanese question (e.g. 「〇〇と〇〇、どちらがいいですか？」) or subtly recasting their phrase into natural Japanese.",
      `- The INSTANT the learner clearly accomplishes or genuinely attempts one of the ${totalObjectives} numbered objectives in Japanese, immediately call \`complete_quest_objective\` with its 1-based \`objective_index\` and an optional ultra-short phrasing upgrade in \`coach_tip\` (<= 14 words, or empty string if natural), while continuing your in-character Japanese reply seamlessly.`,
      "- Never mark an objective complete unless the learner actually spoke it in Japanese.",
      `- Once all ${totalObjectives} objectives are complete, react warmly in character and wrap up the scene naturally.`,
    ].join("\n");

    const res = await fetch("https://api.openai.com/v1/realtime/client_secrets", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        session: {
          type: "realtime",
          model,
          instructions,
          audio: {
            input: {
              transcription: {
                model: "gpt-4o-mini-transcribe",
                language: "ja",
              },
              turn_detection: {
                type: "semantic_vad",
                eagerness: "medium",
                create_response: true,
                interrupt_response: true,
              },
            },
            output: {
              voice,
            },
          },
          tools: [
            {
              type: "function",
              name: "complete_quest_objective",
              description:
                `Call this silently whenever the learner accomplishes one of the ${totalObjectives} numbered mission objectives in Japanese.`,
              parameters: {
                type: "object",
                properties: {
                  objective_index: {
                    type: "integer",
                    minimum: 1,
                    maximum: quest.objectives.length,
                    description: "1-based index of the objective just accomplished.",
                  },
                  coach_tip: {
                    type: "string",
                    description:
                      "Optional concise phrasing upgrade or encouraging tip (<= 14 words, empty string if none needed).",
                  },
                },
                required: ["objective_index"],
              },
            },
          ],
          tool_choice: "auto",
        },
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `OpenAI Realtime error (${res.status})`;
      console.error("[RealtimeSession] OpenAI error:", res.status, msg);
      return NextResponse.json({ error: msg }, { status: res.status === 401 ? 502 : res.status });
    }

    const clientSecret = data?.value || data?.client_secret?.value || "";
    if (!clientSecret) {
      return NextResponse.json({ error: "No ephemeral session token returned by OpenAI." }, { status: 502 });
    }

    return NextResponse.json({
      clientSecret,
      expiresAt: data?.expires_at || data?.client_secret?.expires_at || null,
      model,
      voice,
      openingLine: quest.openingLine,
    });
  } catch (err) {
    console.error("[RealtimeSession] exception:", err);
    return NextResponse.json({ error: "Failed to initialize GPT Live session." }, { status: 500 });
  }
}
