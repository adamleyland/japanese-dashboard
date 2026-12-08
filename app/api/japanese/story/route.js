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

const NHK_RSS_URLS = [
  "https://www3.nhk.or.jp/rss/news/cat0.xml", // 主要
  "https://www3.nhk.or.jp/rss/news/cat2.xml", // 文化・エンタメ
  "https://www3.nhk.or.jp/rss/news/cat3.xml", // 科学・医療
  "https://www3.nhk.or.jp/rss/news/cat5.xml", // 経済
  "https://www3.nhk.or.jp/rss/news/cat6.xml", // 国際
];

const XML_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeXml(value = "") {
  return String(value)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, entity) => XML_ENTITIES[entity] || _)
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/<[^>]+>/g, "")
    .trim();
}

async function fetchFreshNhkNewsItem() {
  const feedUrl = NHK_RSS_URLS[Math.floor(Math.random() * NHK_RSS_URLS.length)];
  try {
    const res = await fetch(feedUrl, {
      headers: { "Accept-Language": "ja,en;q=0.5" },
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const xml = await res.text();
    const items = [];
    for (const [, block] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
      const title = decodeXml(block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || "");
      const summary = decodeXml(block.match(/<description>([\s\S]*?)<\/description>/)?.[1] || "");
      const link = decodeXml(block.match(/<link>([\s\S]*?)<\/link>/)?.[1] || "");
      if (title && summary) items.push({ title, summary, link });
    }
    if (!items.length) return null;
    return items[Math.floor(Math.random() * Math.min(8, items.length))];
  } catch {
    return null;
  }
}

const TOPIC_PROMPTS = [
  {
    category: "最新ニュース",
    isNews: true,
    angle: "実際の最新NHKニュースをもとにした、背景やポイントがよく分かる読み応えのある日本語ニュース解説記事",
    imageFallbackQuery: "Tokyo cityscape Japan news",
  },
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

const LENGTH_PROFILES = {
  short: {
    label: "1〜2分で読める短編",
    spec: "2〜3段落、合計320〜480文字程度のテンポ良く読める短い記事。",
    maxTokens: 950,
    minParas: 2,
    fallbackMins: 1,
  },
  medium: {
    label: "2〜4分で読める標準記事",
    spec: "4〜5段落、合計650〜950文字程度の読み応えある記事。",
    maxTokens: 1650,
    minParas: 3,
    fallbackMins: 3,
  },
  long: {
    label: "5〜6分でじっくり読める長編特集",
    spec: "6〜8段落、合計1150〜1550文字程度の充実した長文特集記事。",
    maxTokens: 2400,
    minParas: 4,
    fallbackMins: 5,
  },
};

export async function POST(request) {
  let reqBody = {};
  try {
    reqBody = await request.json();
  } catch {}
  const lengthKey = ["short", "medium", "long"].includes(reqBody?.length) ? reqBody.length : "medium";
  const lengthProfile = LENGTH_PROFILES[lengthKey];
  const requestedLevel = ["N3", "N2", "N1"].includes(reqBody?.level) ? reqBody.level : null;
  const focusWords = Array.isArray(reqBody?.focusWords)
    ? reqBody.focusWords
        .map((w) => String(w || "").trim())
        .filter((w) => w.length >= 1 && w.length <= 12)
        .slice(0, 5)
    : [];

  const topic = TOPIC_PROMPTS[Math.floor(Math.random() * TOPIC_PROMPTS.length)];
  const level = requestedLevel || LEVELS[Math.floor(Math.random() * LEVELS.length)];
  const nhkItem = topic.isNews ? await fetchFreshNhkNewsItem() : null;

  const apiKey = getOptionalServerEnv("OPENROUTER_API_KEY");
  const configuredModel = getOptionalServerEnv("OPENROUTER_MODEL");

  if (!apiKey) {
    const fallback = MICRO_READINGS[Math.floor(Math.random() * MICRO_READINGS.length)];
    const imageUrl = await fetchEditorialImage(topic.imageFallbackQuery);
    return NextResponse.json({
      source: "fallback",
      story: {
        id: `fb_${Date.now()}`,
        title: nhkItem?.title || fallback.title,
        category: topic.category,
        level: fallback.level,
        readMinutes: 3,
        imageUrl,
        paragraphs: nhkItem ? [nhkItem.summary] : fallback.paragraphs,
      },
    });
  }

  const modelsToTry = [
    ...(configuredModel ? [configuredModel] : []),
    ...FALLBACK_MODELS.filter((m) => m !== configuredModel),
  ];

  const newsContext = nhkItem
    ? [
        "【実際の最新NHKニュース素材（事実から逸脱せず、背景や注目ポイントを分かりやすく深掘りすること）】",
        `見出し: ${nhkItem.title}`,
        `概要: ${nhkItem.summary}`,
      ].join("\n")
    : "";

  const focusContext = focusWords.length
    ? `・復習語彙（i+1強化）: 次の単語のうち2〜3語を、文章の流れを壊さない範囲で自然に織り込むこと → ${focusWords.join("、")}`
    : "";

  const systemPrompt = [
    "あなたは日本の高品質なWebマガジン（BRUTUSやNumber、文藝春秋のような知的好奇心を刺激する媒体）の編集者兼ライターです。",
    `日本語中上級者（JLPT N3〜N1+）が夢中になって読める、${lengthProfile.label}の日本語読み物を1本作成し、JSONのみで返答してください。`,
    "【厳守ルール】",
    `・今回のジャンル: ${topic.category}`,
    `・テーマ方針: ${topic.angle}`,
    `・難易度目安: JLPT ${level}（自然で洗練された生きた日本語。子供っぽい表現や教科書的な単調さは避けること）`,
    `・分量: ${lengthProfile.spec}`,
    focusContext,
    "・小説や体験記の場合は自然な会話文（「…」）を織り交ぜること。ニュース解説やコラムの場合は背景・影響・視点を分かりやすく整理すること。",
    "・ふりがな括弧や英語訳は本文に一切入れないこと。",
    "・imageQueryには、この文章の雰囲気に合う写真を見つけるための短い英語検索キーワード（3〜4語、例: 'Kyoto evening lantern street'）を入れること。",
    '・出力JSON形式: {"title":"魅力的な日本語タイトル","imageQuery":"3-4 English keywords","paragraphs":["段落1","段落2","段落3"]}',
    newsContext,
  ]
    .filter(Boolean)
    .join("\n");

  const userPrompt = nhkItem
    ? `次の最新NHKニュースをもとに、背景や注目ポイントが分かる読み応えのある日本語ニュース解説記事を1本書いてください。\n見出し: ${nhkItem.title}\n概要: ${nhkItem.summary}`
    : `「${topic.category}」の面白くて読み応えのある日本語の記事・物語を1本書いてください。`;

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
          max_tokens: lengthProfile.maxTokens,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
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

      if (parsed?.title && paragraphs.length >= lengthProfile.minParas) {
        const totalChars = paragraphs.join("").length;
        const readMinutes = Math.max(1, Math.min(8, Math.round(totalChars / 250)));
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
