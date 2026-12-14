import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/apiAuth";
import { getOptionalServerEnv } from "@/lib/serverEnv";
import { MICRO_READINGS } from "@/data/kotonohaContent";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const OPENROUTER_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const FALLBACK_MODELS = [
  "openrouter/free",
  "google/gemma-3-27b-it:free",
  "meta-llama/llama-3.3-70b-instruct:free",
  "google/gemma-3-12b-it:free",
];

const NHK_RSS_FEEDS = [
  { url: "https://www3.nhk.or.jp/rss/news/cat0.xml", label: "主要ニュース", imageQuery: "Tokyo skyline Japan news" },
  { url: "https://www3.nhk.or.jp/rss/news/cat1.xml", label: "社会ニュース", imageQuery: "Shibuya crossing Tokyo street" },
  { url: "https://www3.nhk.or.jp/rss/news/cat2.xml", label: "文化・エンタメ", imageQuery: "Kyoto traditional stage art Japan" },
  { url: "https://www3.nhk.or.jp/rss/news/cat3.xml", label: "科学・医療", imageQuery: "Japan science observatory technology" },
  { url: "https://www3.nhk.or.jp/rss/news/cat5.xml", label: "経済・ビジネス", imageQuery: "Marunouchi Tokyo financial district" },
  { url: "https://www3.nhk.or.jp/rss/news/cat6.xml", label: "国際ニュース", imageQuery: "Tokyo tower twilight cityscape" },
  { url: "https://www3.nhk.or.jp/rss/news/cat7.xml", label: "スポーツ", imageQuery: "Japan baseball stadium evening" },
];

const JA_WIKI_CATEGORIES = [
  { cmtitle: "Category:良質な記事", label: "特集・百科", imageFallbackQuery: "Japan historic landscape architecture" },
  { cmtitle: "Category:秀逸な記事", label: "特集・教養", imageFallbackQuery: "Kyoto temple garden autumn" },
  { cmtitle: "Category:日本の食文化", label: "食文化", imageFallbackQuery: "Japanese cuisine ramen sushi izakaya" },
  { cmtitle: "Category:日本の観光地", label: "旅・日本", imageFallbackQuery: "Japan scenic town mountains" },
  { cmtitle: "Category:日本の鉄道", label: "鉄道・旅", imageFallbackQuery: "Japanese train station shinkansen" },
  { cmtitle: "Category:日本映画", label: "映画・文化", imageFallbackQuery: "Japanese cinema theater retro" },
  { cmtitle: "Category:コンピュータゲーム", label: "ゲーム", imageFallbackQuery: "Akihabara neon arcade Tokyo" },
  { cmtitle: "Category:日本の伝統芸能", label: "伝統・文化", imageFallbackQuery: "Japanese kabuki lantern festival" },
  { cmtitle: "Category:日本の建築", label: "建築・街", imageFallbackQuery: "Japanese wooden architecture castle" },
  { cmtitle: "Category:日本の自然", label: "自然・地理", imageFallbackQuery: "Mount Fuji Japanese mountain forest" },
];

const TOPIC_PROMPTS = [
  {
    category: "最新ニュース",
    isNews: true,
    angles: [
      "実際の最新NHKニュースをもとにした、背景や注目ポイントがよく分かる日本語ニュース解説記事",
      "実際の最新NHKニュースを軸に、生活や社会への影響を分かりやすく整理した読み応えのあるコラム",
    ],
    imageFallbackQuery: "Tokyo cityscape Japan news",
  },
  {
    category: "旅・日本",
    angles: [
      "北海道や東北の小さな港町・ローカル線の終着駅をめぐる、空気感たっぷりの紀行エッセイ",
      "瀬戸内海の小さな島や九州の温泉街で見つけた、ガイドブックに載らない路地裏と人々の暮らし",
      "北陸や信州の古い宿場町・朝市を早朝に歩いたときの風景と音の記憶を描いたエッセイ",
      "東京の下町や京都の鴨川沿いで、観光ルートを一本外れた先にある静かな名所の紹介",
      "日本の離島フェリーや夜行バスで移動する時間そのものの魅力を語る旅コラム",
    ],
    imageFallbackQuery: "Japan street lantern alley",
  },
  {
    category: "短編小説",
    angles: [
      "雪の降る北海道の小さな駅舎で、終電を逃した二人の旅人が交わす静かで不思議な会話劇",
      "京都の古い古書店で、前の持ち主のメモが挟まれた一冊の本を巡る心温まる短編小説",
      "夏の瀬戸内海のフェリー甲板で、十年ぶりに再会した幼なじみとの少し切ない会話",
      "深夜のラーメン屋台のカウンターで、常連客と店主の間で交わされるユーモラスで人間味ある物語",
      "東京の雨の夕方、忘れ物の傘を届けに行った先で起こる少し不思議な出来事",
    ],
    imageFallbackQuery: "Tokyo rainy night street",
  },
  {
    category: "ゲーム",
    angles: [
      "日本のRPGやアクションゲームのレベルデザインと、プレイヤーを迷わせない視線誘導の巧みさ",
      "ゲーム音楽（チップチューンからオーケストラまで）が記憶と感情を強く結びつける理由",
      "日本のインディーゲーム開発者たちが少人数で生み出す独創的な世界観と挑戦",
      "アーケードゲーム文化と対戦格闘・シューティングが築いたコミュニティの歴史",
      "ゲームのローカライズや日本語のセリフ回しがキャラクターの個性をどう変えるか",
    ],
    imageFallbackQuery: "Akihabara arcade neon Japan",
  },
  {
    category: "テクノロジー",
    angles: [
      "日本の精密なモノづくりや町工場の技術が、宇宙開発や医療機器の分野でどう活躍しているか",
      "新幹線や日本の鉄道運行を支える制御システム・保守技術と安全の哲学",
      "日常の道具（文房具・調理器具・傘など）に隠された日本の驚くべきプロダクトデザイン",
      "AIや翻訳ツールが進化する時代だからこそ、自分の言葉で外国語を学ぶ価値とは何か",
      "防災技術や耐震建築など、自然災害と向き合いながら発展してきた日本の科学技術",
    ],
    imageFallbackQuery: "Tokyo modern architecture night",
  },
  {
    category: "映画・文化",
    angles: [
      "日本映画やアニメーションにおける「間（ま）」の演出と、無音や環境音が生み出す余韻",
      "黒澤明や小津安二郎から現代監督まで受け継がれるカメラワークと構図の美学",
      "日本のミニシアター文化や名画座が映画ファンにとって特別な場所であり続ける理由",
      "浮世絵の構図や色彩が、現代の漫画・アニメ・グラフィックデザインに与えた影響",
      "日本の声優文化と、声のニュアンスだけで感情を伝える表現技術の奥深さ",
    ],
    imageFallbackQuery: "Japanese cinema theater retro",
  },
  {
    category: "食文化",
    angles: [
      "昆布・鰹節・煮干しなど、日本の「出汁」文化とうま味の相乗効果をめぐる奥深い話",
      "立ち食い蕎麦や駅弁など、日本の移動文化とともに独自進化したファストフードの歴史",
      "発酵食品（味噌・醤油・納豆・日本酒）と地域ごとの気候風土が生み出した味の違い",
      "日本の喫茶店文化（ナポリタン・プリン・モーニング）が生まれた昭和のストーリー",
      "季節の和菓子に込められた色彩感覚と、五感で味わう日本の菓子の美学",
    ],
    imageFallbackQuery: "Japanese ramen izakaya food",
  },
  {
    category: "雑学・科学",
    angles: [
      "睡眠・記憶・習慣形成に関する心理学と脳科学の意外なメカニズム",
      "日本語のオノマトペ（擬音語・擬態語）が人間の感覚をどれほど繊細に捉えているか",
      "日本の四季・七十二候・梅雨など、独特の気候が生んだ自然現象と暮らしの知恵",
      "建築の音響設計や街のサウンドスケープが人の集中力や心地よさに与える影響",
      "深海生物や火山島など、日本列島周辺の自然が持つ驚くべき生態系と地質学",
    ],
    imageFallbackQuery: "Japan nature science observatory",
  },
  {
    category: "音楽・カルチャー",
    angles: [
      "1970〜80年代の日本のシティポップやジャズ喫茶文化が、いま世界中で再評価される理由",
      "レコードやカセットテープなど、アナログ音源ならではの質感に惹かれる若い世代の文化",
      "日本の夏祭りや盆踊りのリズム、和太鼓の響きが持つ身体的な高揚感",
      "渋谷や下北沢のライブハウスシーンが育ててきた日本のインディーズ音楽の系譜",
    ],
    imageFallbackQuery: "Tokyo vinyl record cafe night",
  },
  {
    category: "歴史・建築",
    angles: [
      "釘を一本も使わない日本の伝統木造建築（木組み）の知恵と、数百年残る構造の秘密",
      "江戸時代の庶民の暮らし・リサイクル社会・長屋のコミュニティに学ぶサステナビリティ",
      "日本各地の城下町や蔵造りの街並みが、現代の街づくりにどう活かされているか",
      "戦国時代から明治維新にかけて、街道と宿場町が日本の情報と文化をどう運んだか",
    ],
    imageFallbackQuery: "Japanese castle traditional architecture",
  },
];

const LEVELS = ["N3", "N2", "N2", "N1"];

const XML_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function pickRandom(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function shuffle(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function decodeXml(value = "") {
  return String(value)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, entity) => XML_ENTITIES[entity] || _)
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/<[^>]+>/g, "")
    .trim();
}

async function fetchNhkFeedItems(excludeTitlesSet = new Set()) {
  const shuffledFeeds = shuffle(NHK_RSS_FEEDS);
  for (const feed of shuffledFeeds.slice(0, 3)) {
    try {
      const res = await fetch(feed.url, {
        headers: { "Accept-Language": "ja,en;q=0.5" },
        signal: AbortSignal.timeout(5000),
        cache: "no-store",
      });
      if (!res.ok) continue;
      const xml = await res.text();
      const items = [];
      for (const [, block] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
        const title = decodeXml(block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || "");
        const summary = decodeXml(block.match(/<description>([\s\S]*?)<\/description>/)?.[1] || "");
        const link = decodeXml(block.match(/<link>([\s\S]*?)<\/link>/)?.[1] || "");
        if (title && summary && !excludeTitlesSet.has(title)) {
          items.push({ title, summary, link });
        }
      }
      if (items.length) {
        return { feed, items };
      }
    } catch {
      // Try next feed
    }
  }
  return null;
}

function cleanWikiTextToParagraphs(rawExtract = "", lengthKey = "medium") {
  const targetParas = lengthKey === "short" ? 3 : lengthKey === "long" ? 6 : 4;
  const maxChars = lengthKey === "short" ? 560 : lengthKey === "long" ? 1500 : 980;

  const lines = String(rawExtract || "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => {
      if (!line || line.length < 35) return false;
      if (/^=+\s*.*\s*=+$/.test(line)) return false; // Strip == Headings ==
      if (/^(関連項目|脚注|出典|参考文献|外部リンク|注釈)/.test(line)) return false;
      return true;
    })
    .map((line) =>
      line
        .replace(/\[\d+\]/g, "")
        .replace(/（[^（）]{45,}）/g, "") // Drop overly long pronunciation/etymology parentheticals
        .trim(),
    )
    .filter((line) => line.length >= 35);

  const selected = [];
  let charTotal = 0;
  for (const para of lines) {
    if (selected.length >= targetParas && charTotal >= maxChars * 0.65) break;
    selected.push(para);
    charTotal += para.length;
    if (charTotal >= maxChars && selected.length >= 2) break;
  }

  return selected;
}

async function fetchLiveWikipediaArticle(lengthKey, excludeTitlesSet, excludeCategoriesSet) {
  const eligibleCats = JA_WIKI_CATEGORIES.filter((c) => !excludeCategoriesSet.has(c.label));
  const pool = shuffle(eligibleCats.length ? eligibleCats : JA_WIKI_CATEGORIES);

  for (const cat of pool.slice(0, 3)) {
    try {
      const sortDirs = ["asc", "desc"];
      const listParams = new URLSearchParams({
        action: "query",
        list: "categorymembers",
        cmtitle: cat.cmtitle,
        cmnamespace: "0",
        cmlimit: "50",
        cmsort: Math.random() < 0.5 ? "timestamp" : "sortkey",
        cmdir: pickRandom(sortDirs),
        format: "json",
      });
      const listRes = await fetch(`https://ja.wikipedia.org/w/api.php?${listParams.toString()}`, {
        headers: { "User-Agent": "KotonohaReader/2.0 (Japanese immersion app)" },
        signal: AbortSignal.timeout(5000),
        cache: "no-store",
      });
      if (!listRes.ok) continue;
      const listData = await listRes.json();
      const members = shuffle(listData?.query?.categorymembers || []).filter(
        (m) => m?.title && !excludeTitlesSet.has(m.title) && !m.title.includes("一覧") && !m.title.includes("曖昧さ回避"),
      );
      if (!members.length) continue;

      const batch = members.slice(0, 6);
      const artParams = new URLSearchParams({
        action: "query",
        pageids: batch.map((m) => String(m.pageid)).join("|"),
        prop: "extracts|pageimages",
        explaintext: "1",
        exchars: "2200",
        exlimit: "max",
        piprop: "thumbnail",
        pithumbsize: "960",
        pilimit: "max",
        format: "json",
      });
      const artRes = await fetch(`https://ja.wikipedia.org/w/api.php?${artParams.toString()}`, {
        headers: { "User-Agent": "KotonohaReader/2.0 (Japanese immersion app)" },
        signal: AbortSignal.timeout(5500),
        cache: "no-store",
      });
      if (!artRes.ok) continue;
      const artData = await artRes.json();
      const pages = shuffle(Object.values(artData?.query?.pages || {}));

      // Prefer articles with thumbnails and rich Japanese prose
      pages.sort((a, b) => Number(Boolean(b?.thumbnail?.source)) - Number(Boolean(a?.thumbnail?.source)));

      for (const page of pages) {
        if (!page?.title || excludeTitlesSet.has(page.title)) continue;
        const paragraphs = cleanWikiTextToParagraphs(page.extract || "", lengthKey);
        const totalChars = paragraphs.join("").length;
        if (paragraphs.length >= 2 && totalChars >= 240) {
          const imageUrl = page?.thumbnail?.source || (await fetchEditorialImage(cat.imageFallbackQuery));
          return {
            source: "wikipedia",
            story: {
              id: `wiki_${page.pageid}_${Date.now()}`,
              title: page.title,
              category: cat.label,
              level: "N2",
              readMinutes: Math.max(1, Math.min(8, Math.round(totalChars / 250))),
              imageUrl,
              paragraphs,
              sourceLabel: "日本語百科",
            },
          };
        }
      }
    } catch {
      // Try next category
    }
  }
  return null;
}

async function fetchLiveNhkDigestArticle(lengthKey, excludeTitlesSet) {
  const result = await fetchNhkFeedItems(excludeTitlesSet);
  if (!result || !result.items.length) return null;

  const { feed, items } = result;
  const count = lengthKey === "short" ? 2 : lengthKey === "long" ? 5 : 3;
  const chosen = shuffle(items.slice(0, 12)).slice(0, Math.min(count, items.length));
  if (!chosen.length) return null;

  const headline = chosen[0].title;
  const paragraphs = chosen.map((item, idx) =>
    idx === 0 ? item.summary : `【${item.title}】${item.summary}`,
  );
  const totalChars = paragraphs.join("").length;
  const imageUrl = await fetchEditorialImage(feed.imageQuery);

  return {
    source: "nhk",
    story: {
      id: `nhk_${Date.now()}`,
      title: headline,
      category: feed.label,
      level: "N2",
      readMinutes: Math.max(1, Math.min(6, Math.round(totalChars / 240))),
      imageUrl,
      paragraphs,
      sourceLabel: "NHK ニュース",
    },
  };
}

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
      gsrlimit: "8",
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
    const pages = shuffle(Object.values(data?.query?.pages || {}));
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
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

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
  const excludeTitles = Array.isArray(reqBody?.excludeTitles)
    ? reqBody.excludeTitles.map((t) => String(t || "").trim()).filter(Boolean).slice(0, 40)
    : [];
  const excludeIds = Array.isArray(reqBody?.excludeIds)
    ? reqBody.excludeIds.map((id) => String(id || "").trim()).filter(Boolean).slice(0, 40)
    : [];
  const excludeCategories = Array.isArray(reqBody?.excludeCategories)
    ? reqBody.excludeCategories.map((c) => String(c || "").trim()).filter(Boolean).slice(0, 4)
    : [];

  const excludeTitlesSet = new Set(excludeTitles);
  const excludeIdsSet = new Set(excludeIds);
  const excludeCategoriesSet = new Set(excludeCategories);

  // Choose a topic whose category wasn't just read
  const freshTopics = TOPIC_PROMPTS.filter((t) => !excludeCategoriesSet.has(t.category));
  const topic = pickRandom(freshTopics.length ? freshTopics : TOPIC_PROMPTS);
  const selectedAngle = pickRandom(topic.angles);
  const level = requestedLevel || pickRandom(LEVELS);

  const nhkFeedResult = topic.isNews ? await fetchNhkFeedItems(excludeTitlesSet) : null;
  const nhkItem = nhkFeedResult?.items?.length ? pickRandom(nhkFeedResult.items.slice(0, 8)) : null;

  const apiKey = getOptionalServerEnv("OPENROUTER_API_KEY");
  const configuredModel = getOptionalServerEnv("OPENROUTER_MODEL");

  // TIER 1: OpenRouter AI Editorial Writer (with strict anti-repeat & vivid sub-angles)
  if (apiKey) {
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
      ? `・復習語彙: 内容に自然に合う場合に限り、次の単語から最大2語を、それぞれ1回だけ使うこと。合う単語がなければ使わなくてよい → ${focusWords.join("、")}`
      : "";

    const avoidContext = excludeTitles.length
      ? `・既出記事の回避: 読者は最近「${excludeTitles.slice(0, 12).join("」「")}」を読んでいるため、これらと題材・設定・タイトルが重複しない全く新しい切り口にすること。`
      : "";

    const todayStr = new Date().toISOString().slice(0, 10);
    const systemPrompt = [
      "あなたは日本の高品質なWebマガジン（BRUTUSやNumber、文藝春秋のような知的好奇心を刺激する媒体）の編集者兼ライターです。",
      `日本語中上級者（JLPT N3〜N1+）が夢中になって読める、${lengthProfile.label}の日本語読み物を1本作成し、JSONのみで返答してください。`,
      "【厳守ルール】",
      `・掲載日シード: ${todayStr}（毎回新鮮で意外性のある切り口にすること）`,
      `・今回のジャンル: ${topic.category}`,
      `・今回の具体的な切り口: ${selectedAngle}`,
      `・難易度目安: JLPT ${level}（自然で洗練された生きた日本語。子供っぽい表現や教科書的な単調さは避けること）`,
      `・分量: ${lengthProfile.spec}`,
      focusContext,
      avoidContext,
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
      : `「${topic.category}」をテーマに、「${selectedAngle}」の切り口で面白くて読み応えのある日本語の記事・物語を1本書いてください。`;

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
            max_tokens: lengthProfile.maxTokens,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userPrompt },
            ],
          }),
          signal: AbortSignal.timeout(20000),
        });

        // If the API key itself is invalid (401/403), skip straight to live Japanese web articles!
        if (response.status === 401 || response.status === 403) break;
        if (!response.ok) continue;

        const data = await response.json();
        const content = data?.choices?.[0]?.message?.content || "";
        const parsed = extractJsonObject(content);
        const paragraphs = Array.isArray(parsed?.paragraphs)
          ? parsed.paragraphs.map((p) => String(p || "").trim()).filter((p) => p.length > 15)
          : [];

        if (parsed?.title && !excludeTitlesSet.has(String(parsed.title).trim()) && paragraphs.length >= lengthProfile.minParas) {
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
              sourceLabel: "AI 読み物",
            },
          });
        }
      } catch {
        // Try next fallback model
      }
    }
  }

  // TIER 2: Live Free Unlimited Japanese Articles (Japanese Wikipedia Good/Curated Articles + Live NHK News)
  const preferNhk = topic.isNews || Math.random() < 0.32;
  const liveOrder = preferNhk ? ["nhk", "wikipedia"] : ["wikipedia", "nhk"];
  for (const liveKind of liveOrder) {
    const liveArticle =
      liveKind === "nhk"
        ? await fetchLiveNhkDigestArticle(lengthKey, excludeTitlesSet)
        : await fetchLiveWikipediaArticle(lengthKey, excludeTitlesSet, excludeCategoriesSet);
    if (liveArticle) {
      return NextResponse.json(liveArticle);
    }
  }

  // TIER 3: Non-repeating Expanded Offline Pool (12 curated N3–N1 essays)
  const unseenFallbacks = MICRO_READINGS.filter(
    (item) => !excludeIdsSet.has(item.id) && !excludeTitlesSet.has(item.title),
  );
  const fallbackPool = unseenFallbacks.length ? unseenFallbacks : MICRO_READINGS;
  const fallback = pickRandom(fallbackPool);
  const imageUrl = await fetchEditorialImage(topic.imageFallbackQuery);

  return NextResponse.json({
    source: "fallback",
    story: {
      id: fallback.id,
      title: fallback.title,
      category: fallback.category || topic.category,
      level: fallback.level,
      readMinutes: fallback.readMinutes || 3,
      imageUrl,
      paragraphs: fallback.paragraphs,
      sourceLabel: "厳選読み物",
    },
  });
}
