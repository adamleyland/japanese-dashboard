import { NextResponse } from "next/server";
import { getOptionalServerEnv } from "@/lib/serverEnv";
import { MICRO_READINGS } from "@/data/kotonohaContent";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const OPENROUTER_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const FALLBACK_MODELS = [
  "openrouter/free",
  "google/gemma-3-27b-it:free",
  "google/gemma-3-12b-it:free",
];

const GENRES = [
  "日常のちょっとした不思議",
  "喫茶店での会話劇",
  "深夜のコンビニでの出来事",
  "旅先での小さな出会い",
  "職場の同僚とのユーモラスなやりとり",
  "近未来のささやかなSF短編",
  "昔懐かしい夏の思い出",
  "ちょっとしたミステリー",
];

const POLITENESS_MODES = [
  { key: "casual", label: "タメ口", instruction: "登場人物同士は自然なタメ口（友達同士・家族の砕けた話し言葉）で話すこと。" },
  { key: "polite", label: "丁寧語", instruction: "地の文・会話ともに自然で現代的なです・ます調（丁寧語）を中心にすること。" },
  { key: "keigo", label: "敬語", instruction: "会話の中に自然な尊敬語・謙譲語（職場や接客などの敬語）を織り交ぜること。" },
  { key: "mixed", label: "会話混じり", instruction: "地の文はだ・である調、会話はキャラクターの性格が出る自然な話し言葉にすること。" },
];

function extractJsonObject(rawText = "") {
  const cleaned = String(rawText)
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
  let body = {};
  try {
    body = await request.json();
  } catch {}

  const genre =
    typeof body?.genre === "string" && body.genre.trim()
      ? body.genre.trim()
      : GENRES[Math.floor(Math.random() * GENRES.length)];
  const politenessPick =
    POLITENESS_MODES.find((p) => p.key === body?.politeness) ||
    POLITENESS_MODES[Math.floor(Math.random() * POLITENESS_MODES.length)];
  const level = ["N4", "N3", "N2"].includes(body?.level) ? body.level : "N3";

  const apiKey = getOptionalServerEnv("OPENROUTER_API_KEY");
  const configuredModel = getOptionalServerEnv("OPENROUTER_MODEL");

  if (!apiKey) {
    const fallback = MICRO_READINGS[Math.floor(Math.random() * MICRO_READINGS.length)];
    return NextResponse.json({
      source: "fallback",
      story: {
        id: `fb_${Date.now()}`,
        title: fallback.title,
        genre: "短編",
        politeness: politenessPick.label,
        level: fallback.level,
        paragraphs: fallback.paragraphs,
      },
    });
  }

  const modelsToTry = [
    ...(configuredModel ? [configuredModel] : []),
    ...FALLBACK_MODELS.filter((m) => m !== configuredModel),
  ];

  const systemPrompt = [
    "あなたは日本語学習者向けの魅力的な短編小説作家です。",
    "以下の条件を必ず守り、JSONのみで返答してください（前置き・解説・英語は一切書かないこと）。",
    `・レベル目安: JLPT ${level}（自然で生きた日本語を使う）`,
    `・ジャンル: ${genre}`,
    `・文体・敬語: ${politenessPick.instruction}`,
    "・構成: 3〜4段落、全体で260〜420文字程度の面白い短編物語。",
    "・必ずキャラクター同士の自然なセリフ（「…」）を2回以上入れること。",
    "・ふりがな括弧や英語訳は入れず、純粋な日本語の物語にすること。",
    '・出力JSON形式: {"title":"物語のタイトル","paragraphs":["段落1","段落2","段落3"]}',
  ].join("\n");

  for (const model of modelsToTry) {
    try {
      const response = await fetch(OPENROUTER_ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://www.jpdashboard.app",
          "X-Title": "Kotonoha Japanese Reader",
        },
        body: JSON.stringify({
          model,
          temperature: 0.95,
          max_tokens: 900,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: `「${genre}」をテーマに、${politenessPick.label}の面白い短い日本語の物語を1つ書いてください。` },
          ],
        }),
        signal: AbortSignal.timeout(16000),
      });

      if (!response.ok) continue;
      const data = await response.json();
      const content = data?.choices?.[0]?.message?.content || "";
      const parsed = extractJsonObject(content);
      const paragraphs = Array.isArray(parsed?.paragraphs)
        ? parsed.paragraphs.map((p) => String(p || "").trim()).filter((p) => p.length > 8)
        : [];

      if (parsed?.title && paragraphs.length >= 2) {
        return NextResponse.json({
          source: "openrouter",
          model,
          story: {
            id: `ai_${Date.now()}`,
            title: String(parsed.title).trim(),
            genre,
            politeness: politenessPick.label,
            level,
            paragraphs,
          },
        });
      }
    } catch {
      // Try next fallback model
    }
  }

  const fallback = MICRO_READINGS[Math.floor(Math.random() * MICRO_READINGS.length)];
  return NextResponse.json({
    source: "fallback",
    story: {
      id: `fb_${Date.now()}`,
      title: fallback.title,
      genre: "短編",
      politeness: politenessPick.label,
      level: fallback.level,
      paragraphs: fallback.paragraphs,
    },
  });
}
