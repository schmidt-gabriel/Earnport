import assert from "node:assert/strict";
import { test } from "node:test";
import { isOver, limitNote } from "../src/lib/limits";
import { counted } from "../src/lib/numberFormat";
import { monthInText, newestFirst } from "../src/lib/period";
import { TONE, resultTone } from "../src/lib/tone";

test("a result is green above zero, red below and neutral at what shows as zero", () => {
  assert.equal(resultTone(0.01), TONE.good);
  assert.equal(resultTone(-0.01), TONE.bad);
  for (const v of [0, -0, 0.004, -0.004]) assert.equal(resultTone(v), "");
});

const plain = (text: string) => text.replace(/\u00a0/g, " ");

test("a total against a limit says how far it is, on either side", () => {
  assert.equal(plain(limitNote(58_000, 50_000)), "R$ 8.000,00 acima de R$ 50k");
  assert.equal(plain(limitNote(42_000.5, 50_000)), "faltam R$ 7.999,50 para R$ 50k");
  assert.equal(plain(limitNote(50_000, 50_000)), "faltam R$ 0,00 para R$ 50k");
  assert.equal(isOver(50_000.000001, 50_000), false);
  assert.equal(isOver(600_000.01, 600_000), true);
});

test("a count agrees with its noun", () => {
  assert.equal(counted(1, "despesa", "despesas"), "1 despesa");
  assert.equal(counted(0, "despesa", "despesas"), "0 despesas");
  assert.equal(counted(1200, "despesa", "despesas"), "1.200 despesas");
});

test("newest first, whatever the order it came in, without touching the list", () => {
  const rows = [{ d: "2026-01-02", n: 1 }, { d: "2026-03-01", n: 2 }, { d: "2026-01-02", n: 3 }];
  assert.deepEqual(newestFirst(rows, (r) => r.d).map((r) => r.n), [2, 1, 3]);
  assert.deepEqual(rows.map((r) => r.n), [1, 2, 3]);
  assert.equal(monthInText("2026-11"), "nov/26");
});
