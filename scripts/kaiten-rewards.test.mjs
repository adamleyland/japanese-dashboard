import test from "node:test";
import assert from "node:assert/strict";
import { plateRewards, unlocksBetween } from "../lib/kaitenRewards.mjs";
import { KAITEN_RANKS, getKaitenRankForXp } from "../data/kaitenVocab.js";

const order = { word: "経験", isVip: true };
const today = "2026-12-12";

test("daily goals stack once and reset on the next day", () => {
  const save = { dailyDate: today, dailyServed: 9 };
  const result = plateRewards(save, today, order, 5, false);
  assert.equal(result.bountyXp, 195);
  assert.equal(result.bountyYen, 1100);
  assert.equal(plateRewards(result.daily, today, order, 6, false).bountyXp, 0);
  const tomorrow = plateRewards(result.daily, "2026-12-13", order, 1, false);
  assert.equal(tomorrow.bountyXp, 80);
  assert.equal(tomorrow.daily.dailyServed, 1);
});

test("recovery takes precedence over due review and requires unaided recall", () => {
  const save = { fsrs: { 経験: { due: 100 } } };
  const award = (now, hint = false) => plateRewards(save, today, order, 1, hint, now).studyXp;
  assert.equal(award(99), 0);
  assert.equal(award(100), 8);
  assert.equal(award(100, true), 0);
  save.missed = { 経験: 1 };
  assert.equal(award(100), 12);
  assert.equal(award(100, true), 0);
});

test("all thresholds preserve or improve legacy ranks", () => {
  for (const [n, rank] of KAITEN_RANKS.entries()) {
    const legacy = Math.round((450 * n + 150 * n ** 2 + 8 * n ** 3) / 50) * 50;
    assert.ok(rank.minXp <= legacy);
    assert.equal(getKaitenRankForXp(rank.minXp).current.level, n + 1);
    if (n) assert.equal(getKaitenRankForXp(rank.minXp - 1).current.level, n);
  }
  assert.equal(getKaitenRankForXp(Infinity).next, null);
  assert.deepEqual(unlocksBetween(4, 6), ["Chef · Prep Hand", "Lantern Izakaya", "Vocabulary tier 2"]);
  assert.deepEqual(unlocksBetween(6, 6), []);
});
