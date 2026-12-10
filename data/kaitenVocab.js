// KAITEN KOTOBA (回転ことば) — Progressive Japanese Vocabulary, Clue & Cloze Library
// 160+ curated real Japanese words across 6 Tiers (N4 -> N3 -> N2 -> N1) + 20 RPG Levels + 6 Talking Characters

export const KAITEN_CHARACTERS = [
  {
    id: "salaryman",
    name: "Kenji",
    jpName: "健二",
    role: "Late-Night Salaryman",
    sprite: "/sprites/kaiten/cust-salaryman.png",
    eatSprite: "/sprites/kaiten/cust-salaryman-eat.png",
    greet: "こんばんは！今日も残業だったよ、大将！",
    happyLines: ["うまい！疲れが全部吹き飛ぶなぁ！", "最高だ…もう一皿頼もうかな！", "染みるなぁ、やっぱりここが一番だ！"],
    sadLines: ["うっ…残業明けにこれはちょっと厳しいな…", "あらら、ちょっと違うみたいだよ大将…"],
  },
  {
    id: "shiba",
    name: "Mame",
    jpName: "まめ",
    role: "Shiba Regular",
    sprite: "/sprites/kaiten/cust-shiba.png",
    eatSprite: "/sprites/kaiten/cust-shiba-eat.png",
    greet: "わん！こんばんは！お寿司まだかな？",
    happyLines: ["わんわん！おいしすぎるわん！", "しっぽが止まらないよ〜！最高！", "大将、やっぱり天才だわん！"],
    sadLines: ["くぅーん…しょんぼりだわん…", "わん…これじゃない気がするわん…"],
  },
  {
    id: "gamer",
    name: "Rina",
    jpName: "リナ",
    role: "Midnight Gamer",
    sprite: "/sprites/kaiten/cust-gamer.png",
    eatSprite: "/sprites/kaiten/cust-gamer-eat.png",
    greet: "やっほー！ランクマ休憩、腹ペコ〜！",
    happyLines: ["神回すぎる！！完全にGGじゃん！", "バフかかった！めっちゃうまい〜！", "推し寿司すぎる！配信で紹介しよ！"],
    sadLines: ["うわっ、デバフ食らったんだけど…", "これ完全に沼ったやつじゃん…"],
  },
  {
    id: "granny",
    name: "Ume-san",
    jpName: "ウメさん",
    role: "Neighborhood Legend",
    sprite: "/sprites/kaiten/cust-granny.png",
    eatSprite: "/sprites/kaiten/cust-granny-eat.png",
    greet: "こんばんは、今夜もいい香りね。",
    happyLines: ["あらまあ、なんて上品なお味なのかしら。", "昔ながらの職人技ね、ほっぺが落ちそうよ。", "本当に美味しいわ、ありがとうね。"],
    sadLines: ["あらら、今夜はちょっと残念ね。", "次はきっとうまくいくわよ、頑張ってね。"],
  },
  {
    id: "sumo",
    name: "Daiki",
    jpName: "大輝関",
    role: "Sumo Champion",
    sprite: "/sprites/kaiten/cust-sumo.png",
    eatSprite: "/sprites/kaiten/cust-sumo-eat.png",
    greet: "どすこい！こんばんは！腹が減ったぞ！",
    happyLines: ["ごっつぁんです！横綱級のうまさだ！", "力が出るなぁ！この調子でもう十皿！", "豪快で絶品だ！大将、見事だぞ！"],
    sadLines: ["むむっ…これは土俵際だな…", "うーむ、もう一番やり直しだ！"],
  },
  {
    id: "vip",
    name: "Chef Moreau",
    jpName: "モロー審査員",
    role: "VIP Michelin Critic",
    sprite: "/sprites/kaiten/cust-vip.png",
    eatSprite: "/sprites/kaiten/cust-vip-eat.png",
    isVip: true,
    greet: "こんばんは。今夜の腕前、拝見しよう。",
    happyLines: ["見事だ…文句なしの三つ星に値する！", "ブラボー！まさに芸術的な一貫だ！", "これぞ東京の深夜に輝く至宝だな。"],
    sadLines: ["論外だ…期待外れと言わざるを得ない。", "残念だが、星を一つ下げさせてもらうよ。"],
  },
];

// Deep 50-level long-term RPG progression curve (0 XP -> 900,000 XP)
// Designed for months of progression: Day 1 ~Lv.3-5, Week 1 ~Lv.8-12, Month 1 ~Lv.20-28, Endgame Lv.50
const RANK_TITLES = [
  ["Dishwasher", "皿洗い"],
  ["Pot Scrubber", "洗い場"],
  ["Rice Washer", "米研ぎ"],
  ["Apprentice", "見習い"],
  ["Prep Hand", "仕込み"],
  ["Vegetable Cutter", "切り方"],
  ["Soup Tender", "椀方"],
  ["Rice Apprentice", "飯炊き"],
  ["Tamago Crafter", "玉子焼き"],
  ["Counter Hand", "二番手"], // Lv.10 -> Tier 2 Shop (Neon Izakaya) + Chef Form 2
  ["Roll Specialist", "巻き職人"],
  ["Gunkan Maker", "軍艦師"],
  ["Salmon Carver", "サーモン師"],
  ["Junior Itamae", "若板前"],
  ["Itamae", "板前"], // Lv.15
  ["Sashimi Blade", "刺身師"],
  ["Aburi Specialist", "炙り師"],
  ["Dashi Alchemist", "出汁職人"],
  ["Counter Lead", "花板見習い"],
  ["Hana-ita", "花板"], // Lv.20 -> Tier 3 Shop (Koi Aquarium Bar)
  ["Tuna Trimmer", "鮪捌き"],
  ["Otoro Sculptor", "大トロ師"],
  ["Night Shift Ace", "深夜の星"],
  ["Blade Artist", "包丁師"],
  ["Master Itamae", "名板前"], // Lv.25 -> Chef Form 3
  ["Head Chef", "大将"],
  ["Shibuya Staple", "渋谷の名店"],
  ["Tsukiji Buyer", "築地目利き"],
  ["Toyosu Scout", "豊洲の目"],
  ["Ginza Artisan", "銀座職人"], // Lv.30 -> N1 Tier
  ["Tuna Baron", "鮪大王"],
  ["Omakase Host", "おまかせ主"],
  ["Sea Urchin Lord", "雲丹奉行"],
  ["Sake Sommelier", "利き酒師"],
  ["One-Star Chef", "一つ星"], // Lv.35 -> Tier 4 Shop (Golden Omakase)
  ["Two-Star Chef", "二つ星"],
  ["Three-Star Icon", "三つ星"],
  ["Tokyo Landmark", "東京名所"],
  ["Culinary Virtuoso", "料理の鬼"],
  ["Kaiten Shogun", "回転将軍"], // Lv.40 -> Chef Form 4 + Literary Tier
  ["Grandmaster", "大達人"],
  ["Edo Heir", "江戸前継承"],
  ["Golden Blade", "黄金包丁"],
  ["Sovereign Itamae", "至高の板前"],
  ["Living Treasure", "人間国宝"], // Lv.45
  ["Sushi Sage", "寿司仙人"],
  ["Midnight Legend", "深夜伝説"],
  ["Celestial Chef", "天上の大将"],
  ["Immortal Artisan", "不滅の匠"],
  ["Kaiten Myth", "回転神"], // Lv.50
];

function xpForLevel(level) {
  if (level <= 1) return 0;
  // Gradual months-long RPG curve: Lv.2=600, Lv.5=4.5k, Lv.10=22k, Lv.20=115k, Lv.35=480k, Lv.50=1.35M
  const n = level - 1;
  return Math.round((450 * n + 150 * n * n + 8.0 * n * n * n) / 50) * 50;
}

function vocabTierForLevel(level) {
  if (level >= 40) return 6;
  if (level >= 30) return 5;
  if (level >= 20) return 4;
  if (level >= 12) return 3;
  if (level >= 5) return 2;
  return 1;
}

export const KAITEN_RANKS = RANK_TITLES.map(([title, jp], idx) => {
  const level = idx + 1;
  return {
    level,
    minXp: xpForLevel(level),
    title,
    jp,
    tier: vocabTierForLevel(level),
  };
});

export const KAITEN_UPGRADES = [
  { key: "knife", name: "Yanagiba Knife", stat: "+10% ¥ / plate", baseCost: 2500, maxLevel: 12, color: "#f43f5e", sprite: "/sprites/kaiten/shop-knife.png" },
  { key: "kettle", name: "Matcha Kettle", stat: "+1.2s patience", baseCost: 3000, maxLevel: 12, color: "#10b981", sprite: "/sprites/kaiten/shop-kettle.png" },
  { key: "cat", name: "Maneki-neko", stat: "+VIP & Fever", baseCost: 4000, maxLevel: 12, color: "#f59e0b", sprite: "/sprites/kaiten/shop-cat.png" },
  { key: "belt", name: "Golden Belt", stat: "+8% XP gain", baseCost: 3500, maxLevel: 12, color: "#6366f1", sprite: "/sprites/kaiten/shop-belt.png" },
];

export const CHEF_FORMS = [
  { tier: 1, minLevel: 1, src: "/sprites/kaiten/chef-idle.png", badge: "Apprentice", jp: "見習い" },
  { tier: 2, minLevel: 5, src: "/sprites/kaiten/chef-tier2-prep.png", badge: "Prep Hand", jp: "仕込み" },
  { tier: 3, minLevel: 10, src: "/sprites/kaiten/chef-tier2.png", badge: "Counter Hand", jp: "二番手" },
  { tier: 4, minLevel: 16, src: "/sprites/kaiten/chef-tier3-itamae.png", badge: "Itamae Blade", jp: "板前" },
  { tier: 5, minLevel: 22, src: "/sprites/kaiten/chef-tier3.png", badge: "Master Itamae", jp: "名板前" },
  { tier: 6, minLevel: 30, src: "/sprites/kaiten/chef-tier4-ginza.png", badge: "Ginza Artisan", jp: "銀座職人" },
  { tier: 7, minLevel: 40, src: "/sprites/kaiten/chef-tier4.png", badge: "Kaiten Shogun", jp: "回転将軍" },
  { tier: 8, minLevel: 50, src: "/sprites/kaiten/chef-tier5-myth.png", badge: "Kaiten Myth", jp: "回転神" },
];

export function getChefPortraitForLevel(level = 1) {
  let active = CHEF_FORMS[0];
  let next = CHEF_FORMS[1] || null;
  for (let i = 0; i < CHEF_FORMS.length; i += 1) {
    if (level >= CHEF_FORMS[i].minLevel) {
      active = CHEF_FORMS[i];
      next = CHEF_FORMS[i + 1] || null;
    }
  }
  return {
    ...active,
    nextLevel: next?.minLevel ?? null,
    nextBadge: next?.badge ?? null,
    nextSrc: next?.src ?? null,
  };
}

export const RESTAURANT_TIERS = [
  { tier: 1, minLevel: 1, name: "Alleyway Counter", jp: "路地裏の回転寿司", perk: "Cozy cedar counter & classic paper lanterns" },
  { tier: 2, minLevel: 6, name: "Lantern Izakaya", jp: "提灯横丁", perk: "Warm eaves bulb garland & festive red-cream bunting" },
  { tier: 3, minLevel: 12, name: "Neon Sushi Bar", jp: "ネオン名店", perk: "Glowing kanji neon signboard & golden noren tassels" },
  { tier: 4, minLevel: 20, name: "Koi Aquarium Bar", jp: "錦鯉の特等席", perk: "Recessed blue koi tank, gold belt rails & welcome carpet" },
  { tier: 5, minLevel: 30, name: "Ginza Flagship", jp: "銀座の老舗", perk: "Imperial balcony banners, stone lantern pillars & sakura vase" },
  { tier: 6, minLevel: 42, name: "Three-Star Omakase", jp: "三つ星・極上", perk: "3 Michelin Gold Stars, gold roof trim & velvet stools" },
];

export function getRestaurantTierForLevel(level = 1) {
  let active = RESTAURANT_TIERS[0];
  let next = RESTAURANT_TIERS[1] || null;
  for (let i = 0; i < RESTAURANT_TIERS.length; i += 1) {
    if (level >= RESTAURANT_TIERS[i].minLevel) {
      active = RESTAURANT_TIERS[i];
      next = RESTAURANT_TIERS[i + 1] || null;
    }
  }
  return { current: active, next };
}

const KANJI_RE = /[\u4e00-\u9faf\u3400-\u4dbf]/;
const INVALID_WORD_RE = /[〜～~・()（）「」『』\[\]\s…\-—\/\\.,!?0-9A-Za-z]/;
const CLEAN_KANA_RE = /^[\u3040-\u309f\u30a0-\u30ffー]+$/;

/**
 * Sanitizes a dictionary or user-mined entry for KaitenKotoba:
 *  - Rejects hiragana-only / katakana-only words (must contain at least one Kanji!)
 *  - Rejects squiggle affixes / prefixes / suffixes (～円, お～, etc.)
 *  - Cleanly splits semicolon-separated variants ("足; 脚" -> "足", "いく; ゆく" -> reading "いく", altReadings ["ゆく"])
 */
export function sanitizeKaitenWordEntry(raw) {
  if (!raw || !raw.word || !raw.reading) return null;
  const rawWord = String(raw.word).trim();
  const rawReading = String(raw.reading).trim();

  // Reject any prefix/suffix squiggle entries immediately
  if (/[〜～~]/.test(rawWord) || /[〜～~]/.test(rawReading)) return null;

  const wordCandidates = rawWord
    .split(/[;；、,/]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const validWord = wordCandidates.find((w) => KANJI_RE.test(w) && !INVALID_WORD_RE.test(w));
  if (!validWord) return null;

  const readingCandidates = rawReading
    .split(/[;；、,/]/)
    .map((s) => s.trim())
    .map((r) => (!validWord.endsWith("る") && r.endsWith("する") && r.length > 2 ? r.slice(0, -2) : r))
    .filter((r) => r && CLEAN_KANA_RE.test(r));
  if (!readingCandidates.length) return null;

  const dedupedReadings = [...new Set(readingCandidates)];
  return {
    ...raw,
    word: validWord,
    reading: dedupedReadings[0],
    altReadings: dedupedReadings.slice(1),
  };
}

// Progressive vocabulary with Japanese Clues + Cloze Sentences for rich varied sushi orders
export const KAITEN_VOCAB = [
  // ===== TIER 1 (Lv.1+ · N4 Core) =====
  { tier: 1, word: "約束", reading: "やくそく", meaning: "promise, appointment", clue: "人と決めたことを守ること", cloze: "友達と土曜日に会う＿＿＿をした。" },
  { tier: 1, word: "季節", reading: "きせつ", meaning: "season", clue: "春・夏・秋・冬のこと", cloze: "日本には美しい四つの＿＿＿がある。" },
  { tier: 1, word: "景色", reading: "けしき", meaning: "scenery, view", clue: "山や海など、目に見える風景", cloze: "山頂から見た＿＿＿が忘れられない。" },
  { tier: 1, word: "準備", reading: "じゅんび", meaning: "preparation", clue: "始める前に必要なものをそろえること", cloze: "旅行の＿＿＿はもう終わりましたか？" },
  { tier: 1, word: "相談", reading: "そうだん", meaning: "consultation, talk over", clue: "困ったときに誰かに意見を聞くこと", cloze: "進路について先生に＿＿＿した。" },
  { tier: 1, word: "連絡", reading: "れんらく", meaning: "contact, message", clue: "電話やメッセージで知らせること", cloze: "駅に着いたらすぐ＿＿＿してね。" },
  { tier: 1, word: "安心", reading: "あんしん", meaning: "relief, peace of mind", clue: "心配がなくなってほっとすること", cloze: "無事に着いたと聞いて＿＿＿した。" },
  { tier: 1, word: "予定", reading: "よてい", meaning: "plan, schedule", clue: "これから何をするか決めた計画", cloze: "今週末は何か＿＿＿がありますか？" },
  { tier: 1, word: "気持ち", reading: "きもち", meaning: "feeling, mood", clue: "心の中に浮かぶ感情や気分", cloze: "相手の＿＿＿を考えることが大切だ。" },
  { tier: 1, word: "笑顔", reading: "えがお", meaning: "smiling face", clue: "楽しそうににっこり笑った顔", cloze: "店員さんの＿＿＿がとても素敵だった。" },
  { tier: 1, word: "経験", reading: "けいけん", meaning: "experience", clue: "実際にやってみて身についたこと", cloze: "海外で働いた＿＿＿が役に立った。" },
  { tier: 1, word: "習慣", reading: "しゅうかん", meaning: "habit, custom", clue: "毎日決まって続けている行動", cloze: "朝ランニングする＿＿＿を身につけた。" },
  { tier: 1, word: "興味", reading: "きょうみ", meaning: "interest", clue: "もっと知りたい・やってみたいと思う気持ち", cloze: "最近、日本料理に＿＿＿が出てきた。" },
  { tier: 1, word: "最近", reading: "さいきん", meaning: "recently", clue: "今の少し前、ここ数日や数週間のこと", cloze: "＿＿＿、夜が少し涼しくなってきたね。" },
  { tier: 1, word: "親切", reading: "しんせつ", meaning: "kind, helpful", clue: "他の人に優しく手を差し伸べること", cloze: "道に迷ったら＿＿＿な人が教えてくれた。" },
  { tier: 1, word: "便利", reading: "べんり", meaning: "convenient", clue: "使いやすくて生活が楽になること", cloze: "駅の近くにコンビニがあって＿＿＿だ。" },
  { tier: 1, word: "理由", reading: "りゆう", meaning: "reason", clue: "なぜそうなったかのわけ", cloze: "遅刻した＿＿＿を正直に話した。" },
  { tier: 1, word: "失敗", reading: "しっぱい", meaning: "failure, mistake", clue: "うまくいかず間違えてしまうこと", cloze: "＿＿＿を恐れずに挑戦してみよう。" },
  { tier: 1, word: "成功", reading: "せいこう", meaning: "success", clue: "目標どおりにうまくいくこと", cloze: "新しいプロジェクトが大＿＿＿した。" },
  { tier: 1, word: "応援", reading: "おうえん", meaning: "cheering, support", clue: "頑張っている人にエールを送ること", cloze: "最後まで全力で＿＿＿しているよ！" },
  { tier: 1, word: "挨拶", reading: "あいさつ", meaning: "greeting", clue: "おはよう、こんにちはなどの言葉", cloze: "毎朝ご近所さんに明るく＿＿＿する。" },
  { tier: 1, word: "参加", reading: "さんか", meaning: "participation", clue: "イベントや活動にメンバーとして加わること", cloze: "来週の交流会に＿＿＿するつもりだ。" },
  { tier: 1, word: "紹介", reading: "しょうかい", meaning: "introduction", clue: "人やお店を他の人に知らせること", cloze: "美味しいラーメン屋を友達に＿＿＿した。" },
  { tier: 1, word: "説明", reading: "せつめい", meaning: "explanation", clue: "分かりやすく相手に伝えること", cloze: "ルールの＿＿＿がとても分かりやすかった。" },

  // ===== TIER 2 (Lv.3+ · N3 Everyday) =====
  { tier: 2, word: "雰囲気", reading: "ふんいき", meaning: "atmosphere, vibe", clue: "その場所や人が持つ空気感やムード", cloze: "この喫茶店は落ち着いた＿＿＿が好きだ。" },
  { tier: 2, word: "感動", reading: "かんどう", meaning: "deeply moved", clue: "心が強く揺さぶられて涙が出るほど嬉しくなること", cloze: "映画のラストシーンに深く＿＿＿した。" },
  { tier: 2, word: "発見", reading: "はっけん", meaning: "discovery", clue: "今まで知らなかったものを新しく見つけること", cloze: "裏道で隠れた名店を＿＿＿した。" },
  { tier: 2, word: "努力", reading: "どりょく", meaning: "effort, hard work", clue: "目標のためにコツコツ頑張り続けること", cloze: "毎日の小さな＿＿＿が大きな結果になる。" },
  { tier: 2, word: "記憶", reading: "きおく", meaning: "memory", clue: "過去の出来事を頭の中に覚えていること", cloze: "子供の頃の夏の＿＿＿がよみがえった。" },
  { tier: 2, word: "近道", reading: "ちかみち", meaning: "shortcut", clue: "普通より早く目的地に着ける道", cloze: "公園を抜ける＿＿＿を教えてもらった。" },
  { tier: 2, word: "不思議", reading: "ふしぎ", meaning: "mysterious, strange", clue: "理由が分からず驚くようなこと", cloze: "あの古い時計には＿＿＿な話がある。" },
  { tier: 2, word: "冗談", reading: "じょうだん", meaning: "joke", clue: "相手を笑わせるための軽い嘘や言葉", cloze: "本気にしないでよ、ただの＿＿＿だよ。" },
  { tier: 2, word: "偶然", reading: "ぐうぜん", meaning: "coincidence", clue: "予定していないのにたまたま起きること", cloze: "渋谷で昔の同級生に＿＿＿出会った。" },
  { tier: 2, word: "緊張", reading: "きんちょう", meaning: "nervousness, tension", clue: "大事な場面でドキドキして体が硬くなること", cloze: "スピーチの前はいつも＿＿＿してしまう。" },
  { tier: 2, word: "影響", reading: "えいきょう", meaning: "influence, impact", clue: "他のものや人の行動・考えを変える力", cloze: "あの本は私の人生に大きな＿＿＿を与えた。" },
  { tier: 2, word: "満足", reading: "まんぞく", meaning: "satisfaction", clue: "十分でこれ以上ないくらい満たされること", cloze: "お腹いっぱいで大＿＿＿のディナーだった。" },
  { tier: 2, word: "印象", reading: "いんしょう", meaning: "impression", clue: "見たとき・会ったときに心に残る感じ", cloze: "第一＿＿＿がとても爽やかな人だった。" },
  { tier: 2, word: "期待", reading: "きたい", meaning: "expectation, hope", clue: "きっと良い結果になるだろうと楽しみにすること", cloze: "新作ゲームの発売をすごく＿＿＿している。" },
  { tier: 2, word: "想像", reading: "そうぞう", meaning: "imagination", clue: "実際に見ていないことを頭の中で思い描くこと", cloze: "思っていたよりずっと＿＿＿以上だった。" },
  { tier: 2, word: "表現", reading: "ひょうげん", meaning: "expression", clue: "気持ちや考えを言葉や絵などで表すこと", cloze: "日本語の自然な＿＿＿をたくさん覚えたい。" },
  { tier: 2, word: "集中", reading: "しゅうちゅう", meaning: "concentration", clue: "一つのことに意識をぎゅっと向けること", cloze: "静かなカフェだと勉強に＿＿＿できる。" },
  { tier: 2, word: "成長", reading: "せいちょう", meaning: "growth", clue: "前より大きく上手になっていくこと", cloze: "一年前と比べるとすごく＿＿＿したね。" },
  { tier: 2, word: "挑戦", reading: "ちょうせん", meaning: "challenge", clue: "難しいことや新しいことに向かっていくこと", cloze: "今年はフルマラソンに＿＿＿したい。" },
  { tier: 2, word: "解決", reading: "かいけつ", meaning: "solution, resolution", clue: "困っていた問題がすっきり片づくこと", cloze: "みんなで話し合って問題が＿＿＿した。" },
  { tier: 2, word: "話題", reading: "わだい", meaning: "topic of conversation", clue: "みんなが話しているテーマやニュース", cloze: "その映画は今SNSで大きな＿＿＿になっている。" },
  { tier: 2, word: "比較", reading: "ひかく", meaning: "comparison", clue: "二つ以上のものを並べて違いを見ること", cloze: "買う前に値段と性能を＿＿＿してみた。" },
  { tier: 2, word: "感謝", reading: "かんしゃ", meaning: "gratitude, thanks", clue: "ありがとうと心から思う気持ち", cloze: "いつも支えてくれる家族に＿＿＿している。" },
  { tier: 2, word: "確認", reading: "かくにん", meaning: "confirmation, check", clue: "間違いがないかもう一度確かめること", cloze: "出発前にパスポートを＿＿＿しておこう。" },

  // ===== TIER 3 (Lv.6+ · N3/N2 Natural) =====
  { tier: 3, word: "贅沢", reading: "ぜいたく", meaning: "luxury, indulgence", clue: "普段よりずっと豪華で特別な楽しみ", cloze: "たまには高級寿司を食べる＿＿＿もいいよね。" },
  { tier: 3, word: "冒険", reading: "ぼうけん", meaning: "adventure", clue: "ワクワクしながら未知の世界へ飛び出すこと", cloze: "地図を持たずに歩くのも小さな＿＿＿だ。" },
  { tier: 3, word: "当然", reading: "とうぜん", meaning: "natural, of course", clue: "当たり前で疑う余地がないこと", cloze: "あれだけ練習したんだから優勝は＿＿＿だ。" },
  { tier: 3, word: "始発", reading: "しはつ", meaning: "first train of the day", clue: "朝いちばん最初に出る電車やバス", cloze: "カラオケで朝まで歌って＿＿＿で帰った。" },
  { tier: 3, word: "終電", reading: "しゅうでん", meaning: "last train of the night", clue: "その日の夜に最後に出る電車", cloze: "急がないと＿＿＿に間に合わないよ！" },
  { tier: 3, word: "馴染む", reading: "なじむ", meaning: "to grow familiar with", clue: "新しい環境や人にしっくり慣れてくること", cloze: "引っ越して一ヶ月、やっと町に＿＿＿できた。" },
  { tier: 3, word: "何気ない", reading: "なにげない", meaning: "casual, everyday", clue: "特別な意味はないけれど自然で優しい様子", cloze: "友達の＿＿＿一言にすごく救われた。" },
  { tier: 3, word: "言い回し", reading: "いいまわし", meaning: "phrasing, expression", clue: "言葉の選び方やユニークな話し方", cloze: "小説家の独特の＿＿＿がクセになる。" },
  { tier: 3, word: "落ち着く", reading: "おちつく", meaning: "to calm down, settle", clue: "焦りや緊張が引いて穏やかな気分になること", cloze: "温かい緑茶を飲むとホッと＿＿＿。" },
  { tier: 3, word: "喫茶店", reading: "きっさてん", meaning: "retro coffee shop", clue: "昭和の香りが残る昔ながらのカフェ", cloze: "休日はレトロな＿＿＿でナポリタンを食べる。" },
  { tier: 3, word: "手応え", reading: "てごたえ", meaning: "solid response / feel", clue: "うまくできたと実感できる確かな感覚", cloze: "今日の面接はかなり良い＿＿＿があった。" },
  { tier: 3, word: "余裕", reading: "よゆう", meaning: "leeway, composure", clue: "時間や心にゆとりがあって焦らない状態", cloze: "30分前に着いたのでコーヒーを飲む＿＿＿がある。" },
  { tier: 3, word: "本音", reading: "ほんね", meaning: "true feelings", clue: "建前ではなく心から本当に思っていること", cloze: "お酒を飲むとつい＿＿＿が出てしまう。" },
  { tier: 3, word: "建前", reading: "たてまえ", meaning: "public stance, facade", clue: "礼儀や立場のために表向き言うこと", cloze: "＿＿＿と本音を使い分けるのは難しい。" },
  { tier: 3, word: "気配", reading: "けはい", meaning: "sign, presence, hint", clue: "目には見えなくても何かが近くにある感じ", cloze: "朝方の風に秋の＿＿＿を感じた。" },
  { tier: 3, word: "きっかけ", reading: "きっかけ", meaning: "catalyst, trigger", clue: "何かを始める原因やチャンスになった出来事", cloze: "アニメが日本語を始めた＿＿＿だった。" },
  { tier: 3, word: "こだわり", reading: "こだわり", meaning: "particularity, craft", clue: "妥協せず細部まで大切にしているポイント", cloze: "この店の大将はシャリへの＿＿＿がすごい。" },
  { tier: 3, word: "やりがい", reading: "やりがい", meaning: "worth doing, fulfillment", clue: "大変でもやってよかったと思える充実感", cloze: "人の役に立つ仕事には大きな＿＿＿がある。" },
  { tier: 3, word: "懐メロ", reading: "なつめろ", meaning: "nostalgic oldie song", clue: "昔流行った懐かしいメロディの曲", cloze: "ドライブ中に＿＿＿が流れて盛り上がった。" },
  { tier: 3, word: "穴場", reading: "あなば", meaning: "hidden gem spot", clue: "あまり知られていないけれど最高な場所", cloze: "観光客が少ない＿＿＿の温泉を見つけた。" },

  // ===== TIER 4 (Lv.9+ · N2 Expressive) =====
  { tier: 4, word: "絶品", reading: "ぜっぴん", meaning: "exquisite delicacy", clue: "これ以上ないほど最高に美味しい料理", cloze: "この店の大トロは本当に＿＿＿だ！" },
  { tier: 4, word: "職人", reading: "しょくにん", meaning: "artisan, craftsman", clue: "長い年月をかけて技を磨いたプロ", cloze: "カウンター越しに＿＿＿の手さばきに見入った。" },
  { tier: 4, word: "洗練", reading: "せんれん", meaning: "refined, sophisticated", clue: "無駄がなく美しく磨き上げられていること", cloze: "とても＿＿＿されたデザインで使いやすい。" },
  { tier: 4, word: "鮮やか", reading: "あざやか", meaning: "vivid, brilliant", clue: "色がハッキリして目が覚めるように美しい様子", cloze: "秋の紅葉が＿＿＿な赤に染まっている。" },
  { tier: 4, word: "柔軟", reading: "じゅうなん", meaning: "flexible", clue: "考え方や体が柔らかく変化に対応できること", cloze: "トラブルのときは＿＿＿な対応が求められる。" },
  { tier: 4, word: "的確", reading: "てきかく", meaning: "precise, spot-on", clue: "ポイントをピタリと外さず合っていること", cloze: "先輩の＿＿＿なアドバイスのおかげで助かった。" },
  { tier: 4, word: "大胆", reading: "だいたん", meaning: "bold, daring", clue: "怖がらず思い切って大きな行動をとること", cloze: "予想もしない＿＿＿な作戦で逆転した。" },
  { tier: 4, word: "慎重", reading: "しんちょう", meaning: "cautious, careful", clue: "失敗しないようにじっくり気をつけて進むこと", cloze: "大事な決断なので＿＿＿に考えたい。" },
  { tier: 4, word: "率直", reading: "そっちょく", meaning: "frank, candid", clue: "飾らず思ったことをストレートに伝えること", cloze: "＿＿＿な意見を聞かせてくれてありがとう。" },
  { tier: 4, word: "微妙", reading: "びみょう", meaning: "subtle, tricky, borderline", clue: "ちょっとした違いや、はっきり言えない感じ", cloze: "味の＿＿＿な違いが分かるようになった。" },
  { tier: 4, word: "迫力", reading: "はくりょく", meaning: "impact, sheer force", clue: "圧倒されるほどのすごいパワーや勢い", cloze: "映画館の大画面はやっぱり＿＿＿が違う。" },
  { tier: 4, word: "魅力", reading: "みりょく", meaning: "charm, appeal", clue: "人の心をグッと引きつける素敵なところ", cloze: "京都の街には何度行っても新しい＿＿＿がある。" },
  { tier: 4, word: "工夫", reading: "くふう", meaning: "ingenuity, clever twist", clue: "もっと良くなるようにアイデアを考えること", cloze: "少しの＿＿＿で毎日の勉強が楽しくなる。" },
  { tier: 4, word: "把握", reading: "はあく", meaning: "grasp, understand fully", clue: "全体の状況や内容をしっかりつかむこと", cloze: "まずは現状を正確に＿＿＿しよう。" },
  { tier: 4, word: "発揮", reading: "はっき", meaning: "demonstrate, unleash", clue: "持っている実力や才能を思い切り出すこと", cloze: "本番でこれまでの実力を＿＿＿できた。" },
  { tier: 4, word: "充実", reading: "じゅうじつ", meaning: "fulfilling, rich", clue: "中身がぎっしり詰まって満ち足りていること", cloze: "とても＿＿＿した週末を過ごせた。" },

  // ===== TIER 5 (Lv.12+ · N2/N1 Nuance) =====
  { tier: 5, word: "醍醐味", reading: "だいごみ", meaning: "the true thrill / charm", clue: "その物事ならではの最高に面白いところ", cloze: "現地の人と話すのが一人旅の＿＿＿だ。" },
  { tier: 5, word: "潔い", reading: "いさぎよい", meaning: "graceful, gallant", clue: "未練を残さずサッと決断するカッコいい態度", cloze: "負けを素直に認める姿が＿＿＿。" },
  { tier: 5, word: "繊細", reading: "せんさい", meaning: "delicate, subtle", clue: "とても細かくて丁寧で傷つきやすい美しさ", cloze: "和食の魅力はその＿＿＿な出汁の香りにある。" },
  { tier: 5, word: "斬新", reading: "ざんしん", meaning: "novel, groundbreaking", clue: "今までにない新しくて驚くようなアイデア", cloze: "誰も思いつかない＿＿＿なゲームシステムだ。" },
  { tier: 5, word: "圧倒的", reading: "あっとうてき", meaning: "overwhelming", clue: "他と比べて比べものにならないほどすごいこと", cloze: "ライブの熱気は＿＿＿なスケールだった。" },
  { tier: 5, word: "風情", reading: "ふぜい", meaning: "elegance, rustic charm", clue: "季節や古い建物が持つしみじみとした美しさ", cloze: "提灯の明かりが夜の路地に＿＿＿を添える。" },
  { tier: 5, word: "余韻", reading: "よいん", meaning: "lingering resonance", clue: "終わったあとも心に残る心地よい響き", cloze: "名作を読み終えたあとの＿＿＿に浸っている。" },
  { tier: 5, word: "執着", reading: "しゅうちゃく", meaning: "attachment, obsession", clue: "一つのことに強くこだわり続けて離れられないこと", cloze: "過去の結果への＿＿＿を手放すと楽になる。" },
  { tier: 5, word: "見極める", reading: "みきわめる", meaning: "to discern, ascertain", clue: "本当の価値やタイミングをしっかり見抜くこと", cloze: "良い魚の鮮度を＿＿＿のが職人の目だ。" },
  { tier: 5, word: "洗練", reading: "せんれん", meaning: "polished elegance", clue: "余計なものを削ぎ落として美しくすること", cloze: "回を重ねるごとに技が＿＿＿されていく。" },
  { tier: 5, word: "至福", reading: "しふく", meaning: "supreme bliss", clue: "この上ない最高の幸せを感じる瞬間", cloze: "風呂上がりの冷たいお茶は＿＿＿のひとときだ。" },
  { tier: 5, word: "貫禄", reading: "かんろく", meaning: "dignity, commanding presence", clue: "ベテランならではの堂々としたオーラ", cloze: "大将の立ち姿にはすごい＿＿＿がある。" },

  // ===== TIER 6 (Lv.15+ · N1 Mastery) =====
  { tier: 6, word: "粋", reading: "いき", meaning: "chic, stylish, refined", clue: "気取らずスマートでセンスがいい江戸の美学", cloze: "さりげない気遣いがなんとも＿＿＿だね。" },
  { tier: 6, word: "真骨頂", reading: "しんこっちょう", meaning: "true worth / forte", clue: "その人の本来の実力が最も輝く場面", cloze: "ピンチのときこそ彼の＿＿＿が発揮される。" },
  { tier: 6, word: "渾身", reading: "こんしん", meaning: "with all one's might", clue: "全身の力と魂をすべて注ぎ込むこと", cloze: "＿＿＿の一貫をカウンターに差し出した。" },
  { tier: 6, word: "一期一会", reading: "いちごいちえ", meaning: "once-in-a-lifetime encounter", clue: "この出会いは二度とないから大切にしようという心", cloze: "旅先での出会いはまさに＿＿＿だ。" },
  { tier: 6, word: "試行錯誤", reading: "しこうさくご", meaning: "trial and error", clue: "何度も試して失敗しながらベストを探すこと", cloze: "＿＿＿を重ねて理想の味にたどり着いた。" },
  { tier: 6, word: "臨場感", reading: "りんじょうかん", meaning: "sense of being right there", clue: "まるでその場にいるかのようなリアルな迫力", cloze: "音とアニメーションで＿＿＿が一気に高まった。" },
  { tier: 6, word: "一筋", reading: "ひとすじ", meaning: "single-minded devotion", clue: "脇目も振らず一つの道だけを極めること", cloze: "寿司＿＿＿30年のベテラン職人だ。" },
  { tier: 6, word: "極上", reading: "ごくじょう", meaning: "finest, top-grade", clue: "これ以上ないほど最高ランクの品質", cloze: "今夜だけの＿＿＿のウニが入ったよ。" },
  { tier: 6, word: "余念がない", reading: "よねんがない", meaning: "absorbed, leaving no stone unturned", clue: "他のことを考えず準備に全力集中していること", cloze: "開店前の仕込みに＿＿＿。" },
  { tier: 6, word: "心意気", reading: "こころいき", meaning: "spirit, proud attitude", clue: "プライドと情熱にあふれた前向きな気概", cloze: "客を喜ばせたいという大将の＿＿＿が伝わる。" },
];

export function getKaitenRankForXp(xp = 0) {
  let current = KAITEN_RANKS[0];
  let next = KAITEN_RANKS[1] || null;
  for (let i = 0; i < KAITEN_RANKS.length; i += 1) {
    if (xp >= KAITEN_RANKS[i].minXp) {
      current = KAITEN_RANKS[i];
      next = KAITEN_RANKS[i + 1] || null;
    }
  }
  const progress = next
    ? Math.min(100, Math.round(((xp - current.minXp) / (next.minXp - current.minXp)) * 100))
    : 100;
  return { current, next, progress };
}
