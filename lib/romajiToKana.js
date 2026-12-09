// Live Romaji -> Hiragana IME converter so users never need to switch mobile keyboards!
// Preserves existing Japanese (Hiragana/Katakana/Kanji) untouched while converting Latin romaji live.

const ROMAJI_TABLE = [
  // 4-char
  ["ltsu", "っ"],
  ["xtsu", "っ"],
  // 3-char combos
  ["kya", "きゃ"], ["kyu", "きゅ"], ["kyo", "きょ"],
  ["gya", "ぎゃ"], ["gyu", "ぎゅ"], ["gyo", "ぎょ"],
  ["sha", "しゃ"], ["shu", "しゅ"], ["sho", "しょ"], ["shi", "し"],
  ["sya", "しゃ"], ["syu", "しゅ"], ["syo", "しょ"],
  ["zha", "じゃ"], ["zhu", "じゅ"], ["zho", "じょ"],
  ["jya", "じゃ"], ["jyu", "じゅ"], ["jyo", "じょ"],
  ["zya", "じゃ"], ["zyu", "じゅ"], ["zyo", "じょ"],
  ["cha", "ちゃ"], ["chu", "ちゅ"], ["cho", "ちょ"], ["chi", "ち"],
  ["tya", "ちゃ"], ["tyu", "ちゅ"], ["tyo", "ちょ"], ["tsu", "つ"],
  ["cya", "ちゃ"], ["cyu", "ちゅ"], ["cyo", "ちょ"],
  ["dya", "ぢゃ"], ["dyu", "ぢゅ"], ["dyo", "ぢょ"],
  ["nya", "にゃ"], ["nyu", "にゅ"], ["nyo", "にょ"],
  ["hya", "ひゃ"], ["hyu", "ひゅ"], ["hyo", "ひょ"],
  ["bya", "びゃ"], ["byu", "びゅ"], ["byo", "びょ"],
  ["pya", "ぴゃ"], ["pyu", "ぴゅ"], ["pyo", "ぴょ"],
  ["mya", "みゃ"], ["myu", "みゅ"], ["myo", "みょ"],
  ["rya", "りゃ"], ["ryu", "りゅ"], ["ryo", "りょ"],
  ["fya", "ふゃ"], ["fyu", "ふゅ"], ["fyo", "ふょ"],
  ["dzu", "づ"], ["tsa", "つぁ"], ["tsi", "つぃ"], ["tse", "つぇ"], ["tso", "つぉ"],
  ["xtu", "っ"], ["ltu", "っ"],
  // 2-char
  ["ka", "か"], ["ki", "き"], ["ku", "く"], ["ke", "け"], ["ko", "こ"],
  ["ga", "が"], ["gi", "ぎ"], ["gu", "ぐ"], ["ge", "げ"], ["go", "ご"],
  ["sa", "さ"], ["si", "し"], ["su", "す"], ["se", "せ"], ["so", "そ"],
  ["za", "ざ"], ["zi", "じ"], ["zu", "ず"], ["ze", "ぜ"], ["zo", "ぞ"],
  ["ja", "じゃ"], ["ji", "じ"], ["ju", "じゅ"], ["je", "じぇ"], ["jo", "じょ"],
  ["ta", "た"], ["ti", "ち"], ["tu", "つ"], ["te", "て"], ["to", "と"],
  ["da", "だ"], ["di", "ぢ"], ["du", "づ"], ["de", "で"], ["do", "ど"],
  ["na", "な"], ["ni", "に"], ["nu", "ぬ"], ["ne", "ね"], ["no", "の"],
  ["ha", "は"], ["hi", "ひ"], ["hu", "ふ"], ["he", "へ"], ["ho", "ほ"],
  ["fu", "ふ"], ["fa", "ふぁ"], ["fi", "ふぃ"], ["fe", "ふぇ"], ["fo", "ふぉ"],
  ["ba", "ば"], ["bi", "び"], ["bu", "ぶ"], ["be", "べ"], ["bo", "ぼ"],
  ["pa", "ぱ"], ["pi", "ぴ"], ["pu", "ぷ"], ["pe", "ぺ"], ["po", "ぽ"],
  ["ma", "ま"], ["mi", "み"], ["mu", "む"], ["me", "め"], ["mo", "も"],
  ["ya", "や"], ["yu", "ゆ"], ["yo", "よ"],
  ["ra", "ら"], ["ri", "り"], ["ru", "る"], ["re", "れ"], ["ro", "ろ"],
  ["wa", "わ"], ["wi", "うぃ"], ["we", "うぇ"], ["wo", "を"],
  ["va", "ゔぁ"], ["vi", "ゔぃ"], ["vu", "ゔ"], ["ve", "ゔぇ"], ["vo", "ゔぉ"],
  ["nn", "ん"], ["n'", "ん"],
  ["xa", "ぁ"], ["xi", "ぃ"], ["xu", "ぅ"], ["xe", "ぇ"], ["xo", "ぉ"],
  ["la", "ぁ"], ["li", "ぃ"], ["lu", "ぅ"], ["le", "ぇ"], ["lo", "ぉ"],
  ["xya", "ゃ"], ["xyu", "ゅ"], ["xyo", "ょ"],
  ["lya", "ゃ"], ["lyu", "ゅ"], ["lyo", "ょ"],
  // 1-char vowels & punctuation
  ["a", "あ"], ["i", "い"], ["u", "う"], ["e", "え"], ["o", "お"],
  ["-", "ー"],
];

const ROMAJI_MAP = new Map(ROMAJI_TABLE);
const DOUBLE_CONSONANTS = new Set([
  "k", "g", "s", "z", "j", "t", "d", "h", "f", "b", "p", "m", "y", "r", "w", "c",
]);

/**
 * Converts Latin romaji into Hiragana live as the user types.
 * Keeps incomplete trailing consonants (like "k", "sh", "n") intact until completed.
 */
export function convertRomajiLive(input = "") {
  const src = String(input || "");
  let out = "";
  let i = 0;

  while (i < src.length) {
    const ch = src[i];
    // Pass non-ASCII (already Hiragana/Katakana/Kanji) straight through
    if (!/[a-zA-Z\-']/.test(ch)) {
      out += ch;
      i += 1;
      continue;
    }

    const lower = src.slice(i, i + 4).toLowerCase();

    // Handle Hepburn "tch" -> small tsu + "ch" (e.g. "matcha" -> "まっちゃ", "ketchaku" -> "けっちゃく")
    if (lower.startsWith("tch")) {
      out += "っ";
      i += 1;
      continue;
    }

    // Handle double consonant -> small tsu (っ), e.g. "kitte" -> "きって"
    if (
      lower.length >= 2 &&
      lower[0] === lower[1] &&
      DOUBLE_CONSONANTS.has(lower[0])
    ) {
      out += "っ";
      i += 1;
      continue;
    }

    // Handle "n" followed by a non-vowel/non-y/non-n consonant -> "ん" (e.g. "kantan" -> "かんたん")
    if (
      lower[0] === "n" &&
      lower.length >= 2 &&
      /[a-z]/.test(lower[1]) &&
      !"aiueoyn".includes(lower[1])
    ) {
      out += "ん";
      i += 1;
      continue;
    }

    // Longest-match lookup (4 -> 3 -> 2 -> 1)
    let matched = false;
    for (let len = Math.min(4, lower.length); len >= 1; len -= 1) {
      const sub = lower.slice(0, len);
      const kana = ROMAJI_MAP.get(sub);
      if (kana) {
        out += kana;
        i += len;
        matched = true;
        break;
      }
    }

    if (!matched) {
      out += ch;
      i += 1;
    }
  }

  return out;
}

/**
 * Finalizes trailing "n" -> "ん" on submit check.
 */
export function finalizeRomaji(input = "") {
  return convertRomajiLive(input).replace(/n$/i, "ん");
}
