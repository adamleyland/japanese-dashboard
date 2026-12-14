import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/apiAuth";

// Reliable iPhone/PWA Japanese Speech-to-Text via OpenRouter Gemini 2.5 Flash audio input
// Works cleanly even where iOS Safari webkitSpeechRecognition fails in standalone PWA mode!

export async function POST(request) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;
    const body = await request.json().catch(() => ({}));
    const audioBase64 = String(body?.audioBase64 || "").trim();
    const format = String(body?.format || "webm").toLowerCase();
    const expectedWord = String(body?.expectedWord || "").trim();
    const expectedReading = String(body?.expectedReading || "").trim();
    const isRetelling = body?.mode === "retelling";

    if (!audioBase64 || audioBase64.length < 100) {
      return NextResponse.json({ error: "No audio recorded" }, { status: 400 });
    }
    if (isRetelling && audioBase64.length > 3_500_000) {
      return NextResponse.json({ error: "Recording is too large. Try a shorter retelling." }, { status: 413 });
    }

    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: "OPENROUTER_API_KEY not configured" }, { status: 503 });
    }

    const safeFormat = ["wav", "mp3", "webm", "ogg", "m4a", "mp4"].includes(format) ? format : "webm";

    const candidateModels = [
      process.env.OPENROUTER_STT_MODEL,
      "google/gemini-2.5-flash-lite",
      "google/gemini-3-flash-preview",
      "openai/gpt-audio-mini",
    ].filter(Boolean);

    let data = null;
    let authFailed = false;
    for (const model of candidateModels) {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://www.jpdashboard.app",
          "X-Title": "Kaiten Kotoba STT",
        },
        body: JSON.stringify({
          model,
          temperature: 0,
          max_tokens: isRetelling ? 3000 : 80,
          messages: [
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: isRetelling
                    ? 'Transcribe the full Japanese speech verbatim with normal Japanese spelling and punctuation. Return only JSON with a string field "transcript". Use an empty string if there is no clear Japanese speech. Do not translate, correct, summarize or invent speech.'
                    : `Listen carefully to the audio. If a human clearly speaks a Japanese word, transcribe ONLY what was actually spoken into Hiragana and Kanji as strict JSON: {"transcript":"...","hiragana":"..."}. If there is only silence, background noise, or no clear Japanese speech, you MUST return {"transcript":"","hiragana":""}. Never guess or invent words.`,
                },
                {
                  type: "input_audio",
                  input_audio: {
                    data: audioBase64,
                    format: safeFormat,
                  },
                },
              ],
            },
          ],
        }),
        ...(isRetelling ? { signal: AbortSignal.timeout(30000) } : {}),
      }).catch((error) => {
        if (!isRetelling) throw error;
        return null;
      });

      if (!res) continue;
      if (res.ok) {
        data = await res.json();
        break;
      }
      if (res.status === 401 || res.status === 403) {
        authFailed = true;
        break;
      }
      const errText = await res.text().catch(() => "");
      console.error(`[Transcribe API] ${model} error:`, res.status, errText.slice(0, 180));
    }

    if (!data) {
      return NextResponse.json(
        { transcript: "", hiragana: "", error: authFailed ? "stt_auth_error" : "stt_unavailable" },
        { status: authFailed ? 503 : 200 },
      );
    }
    const content = String(data?.choices?.[0]?.message?.content || "").trim();
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]);
        const transcript = String(parsed.transcript || "").trim();
        const hiragana = String(parsed.hiragana || transcript || "").trim();
        // Reject non-Japanese chatter / English explanations
        const hasJapanese = /[\u3040-\u30ff\u4e00-\u9faf]/.test(`${transcript}${hiragana}`);
        if (!hasJapanese) {
          return NextResponse.json({ transcript: "", hiragana: "" });
        }
        return NextResponse.json({ transcript, hiragana });
      } catch {}
    }

    return NextResponse.json({ transcript: "", hiragana: "" });
  } catch (err) {
    console.error("[Transcribe API] error:", err);
    return NextResponse.json({ transcript: "", hiragana: "" }, { status: 200 });
  }
}
