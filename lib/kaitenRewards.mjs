import { CHEF_FORMS, RESTAURANT_TIERS, KAITEN_RANKS } from "../data/kaitenVocab.js";

export function unlocksBetween(from, to) {
  const reached = level => level > from && level <= to;
  return [
    ...CHEF_FORMS.filter(f => reached(f.minLevel)).map(f => "Chef · " + f.badge),
    ...RESTAURANT_TIERS.filter(r => reached(r.minLevel)).map(r => r.name),
    ...KAITEN_RANKS.filter((r, i) => i > 0 && reached(r.level) && r.tier !== KAITEN_RANKS[i - 1].tier)
      .map(r => `Vocabulary tier ${r.tier}`),
  ];
}

export function plateRewards(save, today, order, combo, hinted, now = Date.now()) {
  const sameDay = save.dailyDate === today;
  const dailyServed = (sameDay ? save.dailyServed || 0 : 0) + 1;
  const dailyMaxCombo = Math.max(sameDay ? save.dailyMaxCombo || 0 : 0, combo);
  const dailyVipServed = (sameDay ? save.dailyVipServed || 0 : 0) + Number(Boolean(order.isVip));
  const dailyClaimed = sameDay ? { ...save.dailyClaimed } : {};
  let bountyXp = 0;
  let bountyYen = 0;
  for (const [key, met, xp, yen] of [
    ["serve10", dailyServed >= 10, 50, 250],
    ["combo5", dailyMaxCombo >= 5, 65, 350],
    ["vip1", dailyVipServed >= 1, 80, 500],
  ]) {
    if (met && !dailyClaimed[key]) {
      dailyClaimed[key] = true;
      bountyXp += xp;
      bountyYen += yen;
    }
  }
  const recovery = !hinted && !!save.missed?.[order.word];
  const due = !hinted && save.fsrs?.[order.word]?.due <= now;
  return {
    daily: { dailyDate: today, dailyServed, dailyMaxCombo, dailyVipServed, dailyClaimed },
    bountyXp, bountyYen, recovery, studyXp: recovery ? 12 : due ? 8 : 0,
    label: recovery ? "Recovered" : due ? "Due review" : "",
  };
}
