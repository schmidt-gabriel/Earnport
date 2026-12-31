import assert from "node:assert/strict";
import { test } from "node:test";
import { brlTick, endLabelY, monthTicks, niceTicks, rangeTicks, spreadLabels, textWidth, usdTick } from "../src/lib/labels";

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
  assert.deepEqual([0, 850, 1500, 20000, 999_600, 1_250_000, -5000].map((v) => brlTick(v)), ["R$ 0", "R$ 850", "R$ 1,5k", "R$ 20k", "R$ 1M", "R$ 1,3M", "-R$ 5k"]);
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

test("the ticks of an axis never read the same, however little its values move", () => {
  const read = (ticks: number[], tick = brlTick) => ticks.map((t) => tick(t, ticks[1] - ticks[0]));
  for (const height of [60, 100, 200]) {
    for (const v of [0, 0.03, 0.5, 9.99, 1500, 1234.56, 99_950, 234_567.89, 999_990, 1_234_567, -1500]) {
      for (const spread of [0, 0.01, 0.4, 3, 12, 170, 4000]) {
        const ticks = rangeTicks(v, v + spread, height);
        assert.ok(ticks.length >= 2 && ticks.length <= 5, `${ticks}`);
        assert.ok(ticks[0] <= v && ticks[ticks.length - 1] >= v + spread, `${ticks}`);
        assert.equal(new Set(read(ticks)).size, ticks.length, `${read(ticks)}`);
        assert.equal(new Set(read(ticks, usdTick)).size, ticks.length);
      }
      if (v > 0) assert.equal(new Set(read(niceTicks(v, height))).size, niceTicks(v, height).length, `${read(niceTicks(v, height))}`);
    }
  }
  assert.deepEqual(read(rangeTicks(1500, 1500, 200)), ["R$ 1.460", "R$ 1.480", "R$ 1.500", "R$ 1.520", "R$ 1.540"]);
  assert.deepEqual(rangeTicks(5.1601, 5.1604, 200), [5.16, 5.17]);
});

test("an axis that does not start at zero goes below it only for values that do", () => {
  assert.equal(rangeTicks(10, 100, 200)[0], 0);
  assert.ok(rangeTicks(-10, 100, 200)[0] < -10);
});

test("the value of the last point is over it, clear of the line under the text", () => {
  assert.equal(endLabelY([{ x: 100, y: 80 }], 160), 70);
  assert.equal(endLabelY([{ x: 0, y: 20 }, { x: 100, y: 50 }, { x: 200, y: 80 }], 160), 40);
  assert.equal(endLabelY([{ x: 0, y: 20 }, { x: 200, y: 16 }], 160), 12);
});

test("an axis with a bound that is not a number, or without end, is still drawn", () => {
  for (const bad of [NaN, Infinity, -Infinity]) {
    assert.deepEqual(niceTicks(bad, 200), [0, 1]);
    assert.deepEqual(rangeTicks(bad, 100, 200), [0, 1]);
    assert.deepEqual(rangeTicks(0, bad, 200), [0, 1]);
    assert.deepEqual(rangeTicks(bad, bad, 200), [0, 1]);
  }
  assert.deepEqual([niceTicks(100, NaN), rangeTicks(0, 100, NaN)], [[0, 1], [0, 1]]);
});
