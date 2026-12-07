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

const TOPIC_PROMPTS = [
  {
    category: "旅・日本",
    angle: "日本各地のあまり知られていない魅力的な場所、駅、路地裏、または地方のユニークな風習についての読み応えのあるエッセイ",
    imageFallbackQuery: "Japan street lantern alley",
  },
  {
    category: "短編小説",
    angle: "現代の日本を舞台にした、少し不思議で心に残る短編小説（登場人物同士の自然なセリフ「…」を複数回入れること）",
    imageFallbackQuery: "Tokyo rainy night street",
  },
  {
    category: "ゲーム",
    angle: "日本のゲーム史、名作RPGやインディーゲームの設計思想、またはゲーム音楽がプレイヤーの記憶に残る理由についての興味深いコラム",
    imageFallbackQuery: "Akihabara arcade neon Japan",
  },
  {
    category: "テクノロジー",
    angle: "最新のテクノロジー、AI、宇宙開発、または日本のモノづくり・ロボット技術がこれからの暮らしをどう変えるかについての知的な記事",
    imageFallbackQuery: "Tokyo modern architecture night",
  },
  {
    category: "映画・文化",
    angle: "日本映画やアニメーションの演出技法、音響、または「間（ま）」の美学についての読み応えのある特集記事",
    imageFallbackQuery: "Japanese cinema theater retro",
  },
  {
    category: "雑学・科学",
    angle: "思わず誰かに話したくなる科学・心理学・歴史の意外なトリビアや、日本の食文化の裏話についての面白い記事",
    imageFallbackQuery: "Japanese ramen izakaya food",
  },
];

const LEVELS = ["N3", "N2", "N2", "N1"];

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

async function fetchEditorialImage(query) {
  const cleanQuery = String(query || "").trim();
  if (!cleanQuery) return "";
  try {
    const params = new URLSearchParams({
      action: "query",
      generator: "search",
      gsrnamespace: "6",
      gsrsearch: `${cleanQuery} filetype:bitmap`,
      gsrlimit: "6",
      prop: "imageinfo",
      iiprop: "url|mime|dimensions",
      iiurlwidth: "960",
      format: "json",
      origin: "*",
    });
    const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params.toString()}`, {
      headers: { "User-Agent": "KotonohaReader/2.0 (Japanese immersion app)" },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return "";
    const data = await res.json();
    const pages = Object.values(data?.query?.pages || {});
    for (const page of pages) {
      const info = page?.imageinfo?.[0];
      const mime = String(info?.mime || "");
      const width = Number(info?.width || 0);
      const height = Number(info?.height || 0);
      if (
        (mime === "image/jpeg" || mime === "image/png" || mime === "image/webp") &&
        width >= 500 &&
        width >= height * 0.9 &&
        (info?.thumburl || info?.url)
      ) {
        return info.thumburl || info.url;
      }
    }
  } catch {}
  return "";
}

export async function POST() {
  const topic = TOPIC_PROMPTS[Math.floor(Math.random() * TOPIC_PROMPTS.length)];
  const level = LEVELS[Math.floor(Math.random() * LEVELS.length)];

  const apiKey = getOptionalServerEnv("OPENROUTER_API_KEY");
  const configuredModel = getOptionalServerEnv("OPENROUTER_MODEL");

  if (!apiKey) {
    const fallback = MICRO_READINGS[Math.floor(Math.random() * MICRO_READINGS.length)];
    const imageUrl = await fetchEditorialImage(topic.imageFallbackQuery);
    return NextResponse.json({
      source: "fallback",
      story: {
        id: `fb_${Date.now()}`,
        title: fallback.title,
        category: topic.category,
        level: fallback.level,
        readMinutes: 3,
        imageUrl,
        paragraphs: fallback.paragraphs,
      },
    });
  }

  const modelsToTry = [
    ...(configuredModel ? [configuredModel] : []),
    ...FALLBACK_MODELS.filter((m) => m !== configuredModel),
  ];

  const systemPrompt = [
    "あなたは日本の高品質なWebマガジン（BRUTUSやNumber、文藝春秋のような知的好奇心を刺激する媒体）の編集者兼ライターです。",
    "日本語中上級者（JLPT N3〜N1+）が夢中になって読める、2〜5分で読める日本語の読み物を1本作成し、JSONのみで返答してください。",
    "【厳守ルール】",
    `・今回のジャンル: ${topic.category}`,
    `・テーマ方針: ${topic.angle}`,
    `・難易度目安: JLPT ${level}（自然で洗練された生きた日本語。子供っぽい表現や教科書的な単調さは避けること）`,
    "・分量: 5〜6段落、合計700〜1050文字程度のしっかりした読み応え。",
    "・小説や体験記の場合は自然な会話文（「…」）を織り交ぜること。コラムや雑学の場合は具体的なエピソードや意外な視点を盛り込むこと。",
    "・ふりがな括弧や英語訳は本文に一切入れないこと。",
    "・imageQueryには、この文章の雰囲気に合う写真を見つけるための短い英語検索キーワード（3〜4語、例: 'Kyoto evening lantern street'）を入れること。",
    '・出力JSON形式: {"title":"魅力的な日本語タイトル","imageQuery":"3-4 English keywords","paragraphs":["段落1","段落2","段落3","段落4","段落5"]}',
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
          temperature: 0.92,
          max_tokens: 1800,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: `「${topic.category}」の面白くて読み応えのある日本語の記事・物語を1本書いてください。` },
          ],
        }),
        signal: AbortSignal.timeout(22000),
      });

      if (!response.ok) continue;
      const data = await response.json();
      const content = data?.choices?.[0]?.message?.content || "";
      const parsed = extractJsonObject(content);
      const paragraphs = Array.isArray(parsed?.paragraphs)
        ? parsed.paragraphs.map((p) => String(p || "").trim()).filter((p) => p.length > 15)
        : [];

      if (parsed?.title && paragraphs.length >= 3) {
        const totalChars = paragraphs.join("").length;
        const readMinutes = Math.max(2, Math.min(5, Math.round(totalChars / 260)));
        const imageUrl =
          (await fetchEditorialImage(parsed.imageQuery)) ||
          (await fetchEditorialImage(topic.imageFallbackQuery));

        return NextResponse.json({
          source: "openrouter",
          model,
          story: {
            id: `ai_${Date.now()}`,
            title: String(parsed.title).trim(),
            category: topic.category,
            level,
            readMinutes,
            imageUrl,
            paragraphs,
          },
        });
      }
    } catch {
      // Try next fallback model
    }
  }

  const fallback = MICRO_READINGS[Math.floor(Math.random() * MICRO_READINGS.length)];
  const imageUrl = await fetchEditorialImage(topic.imageFallbackQuery);
  return NextResponse.json({
    source: "fallback",
    story: {
      id: `fb_${Date.now()}`,
      title: fallback.title,
      category: topic.category,
      level: fallback.level,
      readMinutes: 3,
      imageUrl,
      paragraphs: fallback.paragraphs,
    },
  });
}
