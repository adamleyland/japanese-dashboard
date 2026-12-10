import { NextResponse } from "next/server";
import { getDifficultyLevel, VOICE_QUESTS } from "@/data/voiceQuests";
import { requireAuthenticatedUser } from "@/lib/apiAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function trimPcm16Silence(pcmBuf, sampleRate = 24000, threshold = 260) {
  const sampleCount = Math.floor(pcmBuf.length / 2);
  if (sampleCount < 400) return pcmBuf;
  let start = 0;
  let end = sampleCount - 1;
  while (start < sampleCount && Math.abs(pcmBuf.readInt16LE(start * 2)) < threshold) start += 1;
  while (end > start && Math.abs(pcmBuf.readInt16LE(end * 2)) < threshold) end -= 1;
  if (start >= end) return pcmBuf;
  const padStart = Math.max(0, start - Math.round(sampleRate * 0.025));
  const padEnd = Math.min(sampleCount - 1, end + Math.round(sampleRate * 0.14));
  return pcmBuf.subarray(padStart * 2, (padEnd + 1) * 2);
}

function wrapPcm16AsWav(pcmBuf, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const trimmed = trimPcm16Silence(pcmBuf, sampleRate, 260);
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + trimmed.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(trimmed.length, 40);
  return Buffer.concat([header, trimmed]);
}

async function callOpenRouterVoiceModel({ apiKey, voice, messages }) {
  // Default to openai/gpt-audio-mini (27x cheaper audio-out & 53x cheaper audio-in than openai/gpt-audio!)
  const models = [
    process.env.OPENROUTER_VOICE_QUEST_MODEL,
    "openai/gpt-audio-mini",
  ].filter(Boolean);

  for (const model of models) {
    try {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://www.jpdashboard.app",
          "X-Title": "Kotonoha Voice Quest",
        },
        body: JSON.stringify({
          model,
          modalities: ["text", "audio"],
          audio: { voice, format: "pcm16" },
          max_tokens: 550,
          stream: true,
          temperature: 0.55,
          messages,
        }),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        console.error(`[VoiceQuest] ${model} HTTP ${res.status}:`, errText.slice(0, 220));
        continue;
      }

      const rawText = await res.text();
      const pcmChunks = [];
      let transcript = "";

      for (const line of rawText.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payloadStr = trimmed.slice(5).trim();
        if (!payloadStr || payloadStr === "[DONE]") continue;
        try {
          const parsed = JSON.parse(payloadStr);
          const delta = parsed?.choices?.[0]?.delta;
          if (delta?.audio?.data) pcmChunks.push(Buffer.from(delta.audio.data, "base64"));
          if (delta?.audio?.transcript) transcript += delta.audio.transcript;
          if (typeof delta?.content === "string") transcript += delta.content;
        } catch {}
      }

      if (pcmChunks.length > 0) {
        const wavBuf = wrapPcm16AsWav(Buffer.concat(pcmChunks), 24000, 1, 16);
        return {
          audioBase64: wavBuf.toString("base64"),
          transcript: transcript.trim(),
          model,
        };
      }
    } catch (err) {
      console.error(`[VoiceQuest] ${model} exception:`, err?.message || err);
    }
  }
  return null;
}

// Fast Quest Monitor: transcribes user's spoken Japanese + updates objective checklist + optional concise coach tip
async function evaluateQuestTurn({
  apiKey,
  quest,
  history,
  completedPrev,
  audioBase64,
  format,
}) {
  const monitorModels = ["google/gemini-3-flash-preview", "google/gemini-2.5-flash-lite"];
  const historySummary = (history || [])
    .slice(-10)
    .map((m) => `${m.role === "user" ? "Learner" : quest.npcName}: ${m.text}`)
    .join("\n");

  const objectivesText = quest.objectives
    .map((obj, idx) => `${idx + 1}. [${completedPrev?.[idx] ? "ALREADY DONE" : "TODO"}] ${obj}`)
    .join("\n");

  const prompt = `You are a Japanese conversation quest monitor.
Quest: ${quest.title} (${quest.setting})
Objectives:
${objectivesText}

Prior conversation:
${historySummary || "(Opening turn)"}

Listen carefully to the learner's latest audio recording and return STRICT JSON ONLY (no markdown fences):
{
  "userTranscript": "Exact Japanese the learner spoke (empty string if silent/unintelligible)",
  "completed": [${quest.objectives.map((_, i) => (completedPrev?.[i] ? "true" : "false")).join(", ")}],
  "coachTip": "Optional 1-sentence helpful tip or natural Japanese phrasing upgrade (empty string if they spoke well and no tip is needed)"
}
Rules:
- Preserve any ALREADY DONE objective as true.
- Mark a TODO objective true ONLY if the learner clearly attempted or accomplished it in Japanese in this turn or prior turns.
- Keep coachTip super concise (<= 16 words) and encouraging.`;

  for (const model of monitorModels) {
    try {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://www.jpdashboard.app",
          "X-Title": "Kotonoha Voice Quest Monitor",
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          max_tokens: 220,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                {
                  type: "input_audio",
                  input_audio: { data: audioBase64, format },
                },
              ],
            },
          ],
        }),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const raw = String(data?.choices?.[0]?.message?.content || "").trim();
      const match = raw.match(/\{[\s\S]*\}/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        const nextCompleted = quest.objectives.map(
          (_, idx) => Boolean(completedPrev?.[idx]) || Boolean(parsed?.completed?.[idx]),
        );
        return {
          userTranscript: String(parsed?.userTranscript || "").trim(),
          completed: nextCompleted,
          coachTip: String(parsed?.coachTip || "").trim(),
        };
      }
    } catch {}
  }

  return {
    userTranscript: "",
    completed: quest.objectives.map((_, idx) => Boolean(completedPrev?.[idx])),
    coachTip: "",
  };
}

export async function POST(request) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    const apiKey = process.env.OPENROUTER_API_KEY || "";
    if (!apiKey) {
      return NextResponse.json({ error: "OPENROUTER_API_KEY not configured" }, { status: 503 });
    }

    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || "turn");
    const questId = String(body?.questId || "");
    const levelCfg = getDifficultyLevel(String(body?.level || "n3").toLowerCase());
    const quest = VOICE_QUESTS.find((q) => q.id === questId);
    if (!quest) {
      return NextResponse.json({ error: "Unknown questId" }, { status: 400 });
    }

    // ACTION 1: Speak the quest's opening greeting on-demand (never called automatically!)
    if (action === "start") {
      const voiceRes = await callOpenRouterVoiceModel({
        apiKey,
        voice: quest.voice,
        messages: [
          {
            role: "system",
            content:
              `You are ${quest.npcName} in a Japanese immersion roleplay. ${quest.npcInstructions} ` +
              `Speak ONLY the exact Japanese opening line below naturally and warmly, verbatim, with zero extra words.`,
          },
          { role: "user", content: `Speak this exact opening line:\n${quest.openingLine}` },
        ],
      });

      return NextResponse.json({
        npcReply: quest.openingLine,
        npcAudioBase64: voiceRes?.audioBase64 || "",
        model: voiceRes?.model || "openai/gpt-audio-mini",
      });
    }

    // ACTION 2: Full speech-to-speech quest turn + monitored objective evaluation!
    const audioBase64 = String(body?.audioBase64 || "").trim();
    const rawFormat = String(body?.format || "webm").toLowerCase();
    const safeFormat = ["wav", "mp3", "webm", "ogg", "m4a", "mp4"].includes(rawFormat) ? rawFormat : "webm";
    const history = Array.isArray(body?.history) ? body.history.slice(-12) : [];
    const completedPrev = Array.isArray(body?.completed) ? body.completed : quest.objectives.map(() => false);

    if (!audioBase64 || audioBase64.length < 100) {
      return NextResponse.json({ error: "No speech audio received" }, { status: 400 });
    }

    const remainingList = quest.objectives
      .map((obj, idx) => (completedPrev[idx] ? null : `- ${obj}`))
      .filter(Boolean)
      .join("\n");

    const systemPrompt =
      `You are ${quest.npcName}. Setting: ${quest.setting}\n` +
      `${quest.npcInstructions}\n` +
      `${levelCfg.promptGuidance}\n` +
      `Learner's remaining quest objectives:\n${remainingList || "(All objectives nearly complete — wrap up warmly in character!)"}\n` +
      `STRICT RULES:\n` +
      `- Respond ONLY in natural spoken Japanese (never English, never romaji, never stage directions or brackets).\n` +
      `- Keep your response concise (1–2 natural sentences) so the learner can speak often.\n` +
      `- Gently steer the conversation toward the remaining objectives if helpful.\n` +
      `- If the audio is silent or unclear, politely ask them to repeat in Japanese (e.g. すみません、もう一度お願いします).`;

    const voiceMessages = [
      { role: "system", content: systemPrompt },
      ...history.map((m) => ({
        role: m.role === "user" ? "user" : "assistant",
        content: String(m.text || ""),
      })),
      {
        role: "user",
        content: [
          {
            type: "input_audio",
            input_audio: { data: audioBase64, format: safeFormat },
          },
        ],
      },
    ];

    // Run speech-to-speech NPC voice reply AND quest objective monitor in parallel for ultra-low latency!
    const [voiceRes, evalRes] = await Promise.all([
      callOpenRouterVoiceModel({ apiKey, voice: quest.voice, messages: voiceMessages }),
      evaluateQuestTurn({ apiKey, quest, history, completedPrev, audioBase64, format: safeFormat }),
    ]);

    if (!voiceRes) {
      return NextResponse.json({ error: "Voice model temporarily unavailable" }, { status: 502 });
    }

    const questCleared = evalRes.completed.every(Boolean);

    return NextResponse.json({
      userTranscript: evalRes.userTranscript,
      npcReply: voiceRes.transcript || "すみません、もう一度お願いできますか？",
      npcAudioBase64: voiceRes.audioBase64,
      completed: evalRes.completed,
      questCleared,
      coachTip: evalRes.coachTip,
      model: voiceRes.model,
    });
  } catch (err) {
    console.error("[VoiceQuest API] error:", err);
    return NextResponse.json({ error: "Voice Quest failed" }, { status: 500 });
  }
}
