import assert from "node:assert/strict";
import { test } from "node:test";
import { brlTick, monthTicks, niceTicks, spreadLabels, textWidth, usdTick } from "../src/lib/labels";

test("labels far apart stay where they are", () => {
  assert.deepEqual(spreadLabels([80, 20, 50], 12, 0, 100), [80, 20, 50]);
});

test("labels that would touch are pushed apart, in the order of their lines", () => {
  assert.deepEqual(spreadLabels([50, 52, 51], 12, 0, 100), [50, 74, 62]);
});

test("the stack never leaves the plot, at either end", () => {
  assert.deepEqual(spreadLabels([98, 99, 100], 12, 0, 100), [76, 88, 100]);
  assert.deepEqual(spreadLabels([-5, 0], 12, 0, 100), [0, 12]);
  assert.deepEqual(spreadLabels([], 12, 0, 100), []);
});

test("the ticks of an axis are compact, with the currency", () => {
  assert.deepEqual([0, 850, 1500, 20000, 999_600, 1_250_000, -5000].map(brlTick), ["R$ 0", "R$ 850", "R$ 1,5k", "R$ 20k", "R$ 1M", "R$ 1,3M", "-R$ 5k"]);
  assert.equal(usdTick(120_000), "$120k");
});

test("months say the year only when there is more than one", () => {
  assert.deepEqual(monthTicks(["2026-01", "2026-12"]), ["Jan", "Dez"]);
  assert.deepEqual(monthTicks(["2025-12", "2026-01"]), ["Dez/25", "Jan/26"]);
  assert.deepEqual(monthTicks([]), []);
});

test("an axis reaches its largest value in round steps, with room for each", () => {
  assert.deepEqual(niceTicks(52_000, 200), [0, 20_000, 40_000, 60_000]);
  assert.ok(niceTicks(52_000, 60).length <= 4);
  assert.deepEqual(niceTicks(0, 200), [0, 1]);
  assert.ok(textWidth("R$ 60k", 11) >= 30);
});
