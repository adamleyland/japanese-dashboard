export const DAILY_SENTENCES = [
  {
    id: "ds-1",
    level: "N3",
    topic: "習慣",
    text: "毎日少しずつでも日本語に触れ続けることが、一番の近道だと思う。",
    translation: "Continuing to expose yourself to Japanese even a little bit every day is the fastest shortcut.",
  },
  {
    id: "ds-2",
    level: "N3",
    topic: "日常",
    text: "朝の静かな時間にコーヒーを淹れながら、ポッドキャストを聴くのが最近の楽しみだ。",
    translation: "Listening to audio while brewing coffee in the quiet morning has been my favorite routine lately.",
  },
  {
    id: "ds-3",
    level: "N2",
    topic: "旅",
    text: "知らない街の路地裏を歩いていると、地図には載っていない小さな喫茶店を見つけることがある。",
    translation: "When you walk through the back alleys of an unfamiliar town, you sometimes stumble upon tiny cafés not shown on any map.",
  },
  {
    id: "ds-4",
    level: "N3",
    topic: "会話",
    text: "最初は聞き取れなかった表現も、何度も耳にしているうちに自然と意味が分かるようになる。",
    translation: "Even expressions you couldn't catch at first gradually start making sense naturally as you hear them over and over.",
  },
  {
    id: "ds-5",
    level: "N2",
    topic: "映画",
    text: "字幕なしで映画を観て、登場人物の冗談で思わず笑えた瞬間は本当に嬉しい。",
    translation: "The moment you watch a movie without subtitles and genuinely laugh at a character's joke feels amazing.",
  },
  {
    id: "ds-6",
    level: "N4",
    topic: "食事",
    text: "雨が降って肌寒い夜は、駅前のラーメン屋で温かい味噌ラーメンを食べたくなる。",
    translation: "On a chilly, rainy night, I crave a hot bowl of miso ramen from the shop in front of the station.",
  },
  {
    id: "ds-7",
    level: "N2",
    topic: "ゲーム",
    text: "日本語でゲームを遊ぶと、教科書には出てこない自然な言い回しがたくさん覚えられる。",
    translation: "When you play games in Japanese, you pick up tons of natural phrasing that never shows up in textbooks.",
  },
];

export const MICRO_READINGS = [
  {
    id: "mr-cafe",
    title: "雨の日の純喫茶",
    subtitle: "A Rainy Afternoon Café",
    level: "N3",
    readMinutes: 2,
    paragraphs: [
      "梅雨の午後、急な雨を避けるために古い喫茶店に入った。扉を開けると、カランと涼しいベルの音が鳴り、香ばしい珈琲の匂いが店内いっぱいに広がっていた。",
      "カウンターの奥では、白髪のマスターが丁寧にハンドドリップでお湯を注いでいる。窓際の席に座って外を眺めると、傘を差した人々が足早に通り過ぎていく。",
      "スマホをポケットにしまい、手帳を開いて今日覚えた日本語の言葉をいくつか書き留めた。慌ただしい日常の中で、こうして静かに過ごす三十分が心を落ち着かせてくれる。",
    ],
  },
  {
    id: "mr-convenience",
    title: "深夜のコンビニ",
    subtitle: "Late-Night Konbini Run",
    level: "N4",
    readMinutes: 2,
    paragraphs: [
      "夜の十一時過ぎ、少しお腹が空いたので近所のコンビニまで歩いて行った。昼間は賑やかな通りも、この時間になると驚くほど静かだ。",
      "明るい店内に入ると、温かいおでんと肉まんの匂いがして、つい予定になかったものまで手に取ってしまう。レジの前で季節限定のプリンを見つけて、それも買うことにした。",
      "帰り道、袋をぶら下げながら夜空を見上げると、雲の隙間から小さな月が見えた。こういう何気ない瞬間が一番記憶に残る気がする。",
    ],
  },
  {
    id: "mr-train",
    title: "始発電車と新しい街",
    subtitle: "The First Train Out",
    level: "N2",
    readMinutes: 3,
    paragraphs: [
      "週末の朝、まだ街が眠っている時間に始発電車へ飛び乗った。車内はがらんとしていて、窓から差し込む淡い朝日が座席を柔らかく照らしている。",
      "目的地は特に決めていない。気になった駅で降りて、地元の商店街を歩いたり、海沿いの公園で風に当たったりするだけの小さな旅だ。",
      "言葉が完璧に通じなくても、笑顔で挨拶を交わすだけで距離はぐっと縮まる。遠くへ行くことよりも、普段と違う景色に目を向けること自体が贅沢なのかもしれない。",
    ],
  },
  {
    id: "mr-gaming",
    title: "RPGで覚えた日本語",
    subtitle: "Learning Through Games",
    level: "N3",
    readMinutes: 2,
    paragraphs: [
      "初めて日本語のままロールプレイングゲームを遊んだとき、村人の会話を読むだけで何時間もかかった。知らない漢字が出るたびに辞書を引き、少しずつ物語を進めていった。",
      "ところが、中盤に差し掛かる頃には、よく出てくる単語や言い回しを自然と覚えている自分に気づいた。勉強しているという感覚よりも、冒険を楽しんでいる気持ちの方がずっと強かった。",
      "好きなことと言語学習を結びつけると、努力が習慣に変わる。今日もまた、新しい世界の中でたくさんの言葉に出会えるはずだ。",
    ],
  },
];

export function getDailySentence(offset = 0) {
  const dayNumber = Math.floor(Date.now() / (24 * 60 * 60 * 1000));
  const index = ((dayNumber + offset) % DAILY_SENTENCES.length + DAILY_SENTENCES.length) % DAILY_SENTENCES.length;
  return DAILY_SENTENCES[index];
}
