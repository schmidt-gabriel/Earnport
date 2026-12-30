import assert from "node:assert/strict";
import { test } from "node:test";
import { irrfRewrites } from "../src/lib/distributions";

const stored = (id: string, day: string, amount: number, irrf = 0) => ({ id, month: `${day} 12:00:00.000Z`, amount, irrf });

test("a new distribution that takes the month over the limit charges the others", () => {
  const list = [stored("a", "2026-03-05", 30000), stored("b", "2026-04-05", 30000)];
  assert.deepEqual(irrfRewrites(list, { saved: { month: "2026-03-20", amount: 30000 } }), [{ id: "a", irrf: 3000 }]);
  assert.deepEqual(irrfRewrites(list, { saved: { month: "2026-03-20", amount: 20000 } }), []);
});

test("deleting one takes the charge off the others", () => {
  const list = [stored("a", "2026-03-05", 30000, 3000), stored("b", "2026-03-20", 30000, 3000)];
  assert.deepEqual(irrfRewrites(list, { id: "b" }), [{ id: "a", irrf: 0 }]);
});

test("moving one between months settles both", () => {
  const list = [
    stored("a", "2026-03-05", 30000, 3000),
    stored("b", "2026-03-20", 30000, 3000),
    stored("c", "2026-04-05", 40000),
  ];
  assert.deepEqual(irrfRewrites(list, { id: "b", saved: { month: "2026-04-20", amount: 30000 } }), [
    { id: "a", irrf: 0 },
    { id: "c", irrf: 4000 },
  ]);
});

test("the record itself is not among them, nor any before 2026", () => {
  const list = [stored("a", "2026-03-05", 60000, 6000), stored("b", "2025-03-05", 60000)];
  assert.deepEqual(irrfRewrites(list, { id: "a", saved: { month: "2026-03-05", amount: 80000 } }), []);
  assert.deepEqual(irrfRewrites(list, { saved: { month: "2025-03-20", amount: 60000 } }), []);
});
