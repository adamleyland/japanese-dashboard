// Lightweight Yomitan-inspired Japanese deinflector & conjugated token merger.
// Runs in both browser (for instant tokenization & SRS highlighting) and Node (for dictionary lookup).

const DEINFLECT_RULES = [
  // Polite / copula / compound auxiliaries
  ["ませんでした", "る", "polite negative past"],
  ["ませんでした", "う", "polite negative past"],
  ["ませんでした", "く", "polite negative past"],
  ["ませんでした", "ぐ", "polite negative past"],
  ["ませんでした", "す", "polite negative past"],
  ["ませんでした", "つ", "polite negative past"],
  ["ませんでした", "ぬ", "polite negative past"],
  ["ませんでした", "ぶ", "polite negative past"],
  ["ませんでした", "む", "polite negative past"],
  ["ませんでした", "する", "polite negative past"],
  ["ませんでした", "くる", "polite negative past"],

  ["いませんでした", "う", "polite negative past"],
  ["きませんでした", "く", "polite negative past"],
  ["ぎませんでした", "ぐ", "polite negative past"],
  ["しませんでした", "す", "polite negative past"],
  ["しませんでした", "する", "polite negative past"],
  ["ちませんでした", "つ", "polite negative past"],
  ["にませんでした", "ぬ", "polite negative past"],
  ["びませんでした", "ぶ", "polite negative past"],
  ["みませんでした", "む", "polite negative past"],
  ["りませんでした", "る", "polite negative past"],

  // Progressive / auxiliary te-compounds (reduce to te-form so recursion finishes to base!)
  ["ている", "て", "progressive"],
  ["でいる", "で", "progressive"],
  ["ていた", "て", "past progressive"],
  ["でいた", "で", "past progressive"],
  ["ています", "て", "polite progressive"],
  ["でいます", "で", "polite progressive"],
  ["ていました", "て", "polite past progressive"],
  ["でいました", "で", "polite past progressive"],
  ["ていない", "て", "negative progressive"],
  ["でいない", "で", "negative progressive"],
  ["ていなかった", "て", "negative past progressive"],
  ["でいなかった", "で", "negative past progressive"],
  ["てる", "て", "progressive (casual)"],
  ["でる", "で", "progressive (casual)"],
  ["てた", "て", "past progressive (casual)"],
  ["でた", "で", "past progressive (casual)"],
  ["てない", "て", "negative progressive (casual)"],
  ["でない", "で", "negative progressive (casual)"],
  ["てしまう", "て", "-te shimau"],
  ["でしまう", "で", "-te shimau"],
  ["てしまった", "て", "-te shimatta"],
  ["でしまった", "で", "-te shimatta"],
  ["ちゃう", "て", "-te shimau (casual)"],
  ["じゃう", "で", "-te shimau (casual)"],
  ["ちゃった", "て", "-te shimatta (casual)"],
  ["じゃった", "で", "-te shimatta (casual)"],
  ["ておく", "て", "-te oku"],
  ["でおく", "で", "-te oku"],
  ["ておいた", "て", "-te oita"],
  ["てみる", "て", "-te miru"],
  ["でみる", "で", "-te miru"],
  ["てみた", "て", "-te mita"],
  ["でみた", "で", "-te mita"],
  ["てくる", "て", "-te kuru"],
  ["でくる", "で", "-te kuru"],
  ["てきた", "て", "-te kita"],
  ["できた", "で", "-te kita"],
  ["ていく", "て", "-te iku"],
  ["でいく", "で", "-te iku"],
  ["ていった", "て", "-te itta"],
  ["でいった", "で", "-te itta"],
  ["てくれる", "て", "-te kureru"],
  ["てくれた", "て", "-te kureta"],
  ["てもらう", "て", "-te morau"],
  ["てもらった", "て", "-te moratta"],
  ["てあげる", "て", "-te ageru"],
  ["てあげた", "て", "-te ageta"],

  // Causative-passive
  ["させられる", "る", "causative-passive"],
  ["させられた", "る", "causative-passive past"],
  ["させられない", "る", "causative-passive negative"],
  ["させられなかった", "る", "causative-passive negative past"],
  ["される", "す", "passive"],
  ["される", "する", "passive"],
  ["された", "する", "passive past"],
  ["されない", "する", "passive negative"],
  ["されなかった", "する", "passive negative past"],

  // Passive / potential / causative -> dictionary form
  ["られる", "る", "passive / potential"],
  ["られた", "る", "passive / potential past"],
  ["られない", "る", "passive / potential negative"],
  ["られなかった", "る", "passive / potential negative past"],
  ["させる", "る", "causative"],
  ["させた", "る", "causative past"],
  ["させない", "る", "causative negative"],
  ["させなかった", "る", "causative negative past"],
  ["わせる", "う", "causative"],
  ["かせる", "く", "causative"],
  ["がせる", "ぐ", "causative"],
  ["たせる", "つ", "causative"],
  ["なせる", "ぬ", "causative"],
  ["ばせる", "ぶ", "causative"],
  ["ませる", "む", "causative"],
  ["らせる", "る", "causative"],
  ["われる", "う", "passive"],
  ["かれる", "く", "passive"],
  ["がれる", "ぐ", "passive"],
  ["たれる", "つ", "passive"],
  ["なれる", "ぬ", "passive"],
  ["ばれる", "ぶ", "passive"],
  ["まれる", "む", "passive"],
  ["られる", "る", "passive"],

  // Polite present / past / negative
  ["いません", "う", "polite negative"],
  ["きません", "く", "polite negative"],
  ["ぎません", "ぐ", "polite negative"],
  ["しません", "す", "polite negative"],
  ["しません", "する", "polite negative"],
  ["ちません", "つ", "polite negative"],
  ["にません", "ぬ", "polite negative"],
  ["びません", "ぶ", "polite negative"],
  ["みません", "む", "polite negative"],
  ["りません", "る", "polite negative"],
  ["ません", "る", "polite negative"],

  ["いました", "う", "polite past"],
  ["きました", "く", "polite past"],
  ["ぎました", "ぐ", "polite past"],
  ["しました", "す", "polite past"],
  ["しました", "する", "polite past"],
  ["ちました", "つ", "polite past"],
  ["にました", "ぬ", "polite past"],
  ["びました", "ぶ", "polite past"],
  ["みました", "む", "polite past"],
  ["りました", "る", "polite past"],
  ["ました", "る", "polite past"],

  ["います", "う", "polite"],
  ["きます", "く", "polite"],
  ["ぎます", "ぐ", "polite"],
  ["します", "す", "polite"],
  ["します", "する", "polite"],
  ["ちます", "つ", "polite"],
  ["にます", "ぬ", "polite"],
  ["びます", "ぶ", "polite"],
  ["みます", "む", "polite"],
  ["ります", "る", "polite"],
  ["ます", "る", "polite"],

  // Desire (-tai) & excess (-sugiru)
  ["たかった", "たい", "past"],
  ["たくない", "たい", "negative"],
  ["たくなかった", "たい", "negative past"],
  ["いたい", "う", "desire (-tai)"],
  ["きたい", "く", "desire (-tai)"],
  ["ぎたい", "ぐ", "desire (-tai)"],
  ["したい", "す", "desire (-tai)"],
  ["したい", "する", "desire (-tai)"],
  ["ちたい", "つ", "desire (-tai)"],
  ["びたい", "ぶ", "desire (-tai)"],
  ["みたい", "む", "desire (-tai)"],
  ["りたい", "る", "desire (-tai)"],
  ["たい", "る", "desire (-tai)"],
  ["すぎる", "る", "excessive (-sugiru)"],
  ["すぎた", "る", "excessive past"],

  // i-adjective inflections (check multi-char compound endings before generic verb -なかった)
  ["くなかった", "い", "negative past"],
  ["くなければ", "い", "negative conditional"],
  ["くなくて", "い", "negative te-form"],
  ["かった", "い", "past"],
  ["くない", "い", "negative"],
  ["くて", "い", "te-form"],
  ["く", "い", "adverbial"],
  ["さ", "い", "noun form (-sa)"],

  // Negative & negative past
  ["なかった", "ない", "past"],
  ["なければ", "ない", "conditional"],
  ["なくて", "ない", "te-form"],
  ["わない", "う", "negative"],
  ["かない", "く", "negative"],
  ["がない", "ぐ", "negative"],
  ["さない", "す", "negative"],
  ["たない", "つ", "negative"],
  ["なない", "ぬ", "negative"],
  ["ばない", "ぶ", "negative"],
  ["まない", "む", "negative"],
  ["らない", "る", "negative"],
  ["しない", "する", "negative"],
  ["こない", "くる", "negative"],
  ["ない", "る", "negative"],

  // Negative -zu / -nu / -n
  ["わず", "う", "negative (-zu)"],
  ["かず", "く", "negative (-zu)"],
  ["がず", "ぐ", "negative (-zu)"],
  ["さず", "す", "negative (-zu)"],
  ["たず", "つ", "negative (-zu)"],
  ["ばず", "ぶ", "negative (-zu)"],
  ["まず", "む", "negative (-zu)"],
  ["らず", "る", "negative (-zu)"],
  ["せず", "する", "negative (-zu)"],
  ["ず", "る", "negative (-zu)"],

  // Conditional -tara / -dara / -ba
  ["ったら", "う", "conditional (-tara)"],
  ["ったら", "つ", "conditional (-tara)"],
  ["ったら", "る", "conditional (-tara)"],
  ["いたら", "く", "conditional (-tara)"],
  ["いだら", "ぐ", "conditional (-tara)"],
  ["したら", "す", "conditional (-tara)"],
  ["したら", "する", "conditional (-tara)"],
  ["んだら", "ぬ", "conditional (-tara)"],
  ["んだら", "ぶ", "conditional (-tara)"],
  ["んだら", "む", "conditional (-tara)"],
  ["たら", "る", "conditional (-tara)"],
  ["れば", "る", "conditional (-ba)"],
  ["えば", "う", "conditional (-ba)"],
  ["けば", "く", "conditional (-ba)"],
  ["げば", "ぐ", "conditional (-ba)"],
  ["せば", "す", "conditional (-ba)"],
  ["てば", "つ", "conditional (-ba)"],
  ["べば", "ぶ", "conditional (-ba)"],
  ["めば", "む", "conditional (-ba)"],
  ["ければ", "い", "conditional (-ba)"],

  // Past plain (-ta / -da) & Te-form (-te / -de)
  ["った", "う", "past"],
  ["った", "つ", "past"],
  ["った", "る", "past"],
  ["いた", "く", "past"],
  ["いだ", "ぐ", "past"],
  ["した", "す", "past"],
  ["した", "する", "past"],
  ["んだ", "む", "past"],
  ["んだ", "ぶ", "past"],
  ["んだ", "ぬ", "past"],
  ["た", "る", "past"],

  ["って", "う", "te-form"],
  ["って", "つ", "te-form"],
  ["って", "る", "te-form"],
  ["いて", "く", "te-form"],
  ["いで", "ぐ", "te-form"],
  ["して", "す", "te-form"],
  ["して", "する", "te-form"],
  ["んで", "む", "te-form"],
  ["んで", "ぶ", "te-form"],
  ["んで", "ぬ", "te-form"],
  ["て", "る", "te-form"],

  // Volitional (-you / -ou)
  ["よう", "る", "volitional"],
  ["おう", "う", "volitional"],
  ["こう", "く", "volitional"],
  ["ごう", "ぐ", "volitional"],
  ["そう", "す", "volitional"],
  ["とう", "つ", "volitional"],
  ["ぼう", "ぶ", "volitional"],
  ["もう", "む", "volitional"],
  ["ろう", "る", "volitional"],
  ["しよう", "する", "volitional"],

  // Potential godan (-eru)
  ["える", "う", "potential"],
  ["ける", "く", "potential"],
  ["げる", "ぐ", "potential"],
  ["せる", "す", "potential"],
  ["てる", "つ", "potential"],
  ["べる", "ぶ", "potential"],
  ["める", "む", "potential"],
  ["れる", "る", "potential"],
];

// Auxiliary / inflection pieces that Intl.Segmenter frequently splits off from verb/adj stems
const TRAILING_INFLECTION_PIECES = new Set([
  "た", "だ", "て", "で", "ない", "なかっ", "なく", "なけれ",
  "ます", "まし", "ませ", "ません", "んでし", "でし",
  "れる", "れ", "られる", "られ", "せる", "せ", "させる", "させ",
  "たい", "たかっ", "たく", "よう", "おう",
  "ば", "たら", "だら", "ず", "ぬ", "ん",
  "いる", "い", "いた", "いて", "てる", "てた", "でる", "でた",
  "しまう", "しまっ", "ちゃう", "ちゃっ", "じゃう", "じゃっ",
  "おく", "おい", "みる", "み", "くる", "き", "いく", "いっ",
  "すぎる", "すぎ", "かった", "くない", "くなく", "くて", "けれ",
  "そう", "らしい",
]);

const HAS_KANJI_OR_KANA = /[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9faf]/;
const ONLY_HIRAGANA = /^[\u3040-\u309fー]+$/;
const PARTICLES_NO_MERGE = new Set([
  "は", "が", "を", "に", "へ", "と", "や", "の", "も", "か", "ね", "よ", "わ", "ぞ", "さ",
  "から", "まで", "より", "だけ", "ほど", "くらい", "ぐらい", "など", "ので", "のに", "けど", "けれど", "けれども", "しかし", "そして", "でも", "また", "もし",
]);

/**
 * Recursively deinflects a Japanese word into candidate dictionary base forms.
 * Returns array of { term, reasons } ordered from most likely to least likely.
 */
export function deinflectJapanese(surface = "") {
  const clean = String(surface || "").trim();
  if (!clean || clean.length < 2 || !HAS_KANJI_OR_KANA.test(clean)) {
    return clean ? [{ term: clean, reasons: [] }] : [];
  }

  const results = [{ term: clean, reasons: [] }];
  const seen = new Set([clean]);
  const queue = [{ term: clean, reasons: [], depth: 0 }];

  // Handle common irregulars directly
  const irregulars = {
    行った: ["行く", "past"],
    行って: ["行く", "te-form"],
    行ったら: ["行く", "conditional"],
    きた: ["来る", "past"],
    きて: ["来る", "te-form"],
    来た: ["来る", "past"],
    来て: ["来る", "te-form"],
    来ない: ["来る", "negative"],
    来なかった: ["来る", "negative past"],
    いい: ["良い", "variant"],
    よかった: ["良い", "past"],
    よくない: ["良い", "negative"],
    よくなかった: ["良い", "negative past"],
    よくて: ["良い", "te-form"],
    した: ["する", "past"],
    して: ["する", "te-form"],
    しない: ["する", "negative"],
    しなかった: ["する", "negative past"],
    できる: ["出来る", "potential"],
    できた: ["出来る", "past"],
  };

  if (irregulars[clean]) {
    const [base, reason] = irregulars[clean];
    seen.add(base);
    results.push({ term: base, reasons: [reason] });
  }

  while (queue.length > 0 && results.length < 28) {
    const current = queue.shift();
    if (current.depth >= 3) continue;

    let matchedLongCompound = false;
    for (const [kanaIn, kanaOut, reason] of DEINFLECT_RULES) {
      if (matchedLongCompound && kanaIn.length === 1) continue;
      if (
        current.term.length > kanaIn.length &&
        current.term.endsWith(kanaIn)
      ) {
        const stem = current.term.slice(0, current.term.length - kanaIn.length);
        // Avoid over-stripping down to a single hiragana char unless stem has kanji
        if (!/[\u4e00-\u9faf]/.test(stem) && stem.length < 1) continue;
        const candidate = stem + kanaOut;
        if (candidate.length < 2 || seen.has(candidate)) continue;

        if (kanaIn.length >= 3) matchedLongCompound = true;
        seen.add(candidate);
        const nextReasons = [...current.reasons, reason];
        results.push({ term: candidate, reasons: nextReasons });
        queue.push({ term: candidate, reasons: nextReasons, depth: current.depth + 1 });
      }
    }
  }

  // Prefer dictionary-form candidates (ending in valid verb/adj endings) ahead of intermediate te-forms
  const dictEndings = /[うくぐすつぬぶむるい]$/;
  const [first, ...rest] = results;
  rest.sort((a, b) => {
    const aDict = dictEndings.test(a.term) ? 0 : 1;
    const bDict = dictEndings.test(b.term) ? 0 : 1;
    return aDict - bDict;
  });

  return [first, ...rest];
}

/**
 * Merges Intl.Segmenter fragments so conjugated verbs/adjectives stay together as single tappable words
 * (e.g. 食べ + させ + られ + なかっ + た -> 食べさせられなかった) and attaches candidate base lemmas.
 */
export function mergeConjugatedSegments(rawSegments = []) {
  const merged = [];

  for (let i = 0; i < rawSegments.length; i += 1) {
    const seg = rawSegments[i];
    if (!seg?.tappable) {
      merged.push(seg);
      continue;
    }

    let combined = seg.text;
    const startsWithParticle = PARTICLES_NO_MERGE.has(combined);

    if (!startsWithParticle) {
      let j = i + 1;
      let mergeCount = 0;
      while (j < rawSegments.length && mergeCount < 5) {
        const next = rawSegments[j];
        if (!next?.tappable) break;
        const nextText = next.text;
        // Only merge trailing hiragana inflection/auxiliary pieces
        if (
          ONLY_HIRAGANA.test(nextText) &&
          !PARTICLES_NO_MERGE.has(nextText) &&
          TRAILING_INFLECTION_PIECES.has(nextText) &&
          combined.length + nextText.length <= 14
        ) {
          combined += nextText;
          j += 1;
          mergeCount += 1;
        } else {
          break;
        }
      }
      i = j - 1;
    }

    const lemmas =
      combined.length >= 2 && !PARTICLES_NO_MERGE.has(combined)
        ? deinflectJapanese(combined).map((entry) => entry.term)
        : [combined];

    merged.push({
      id: `${merged.length}-${combined}`,
      text: combined,
      tappable: true,
      lemmas,
    });
  }

  return merged;
}
