import assert from "node:assert/strict";
import { test } from "node:test";
import { irrfAfter } from "../src/lib/distributions";

const stored = (id: string, day: string, amount: number, irrf = 0) => ({ id, month: `${day} 12:00:00.000Z`, amount, irrf });

test("a new distribution that takes the month over the limit charges the others", () => {
  const list = [stored("a", "2026-03-05", 30000), stored("b", "2026-04-05", 30000)];
  assert.deepEqual(irrfAfter(list, { saved: { month: "2026-03-20", amount: 30000 } }).others, [{ id: "a", irrf: 3000 }]);
  assert.deepEqual(irrfAfter(list, { saved: { month: "2026-03-20", amount: 20000 } }).others, []);
});

test("deleting one takes the charge off the others", () => {
  const list = [stored("a", "2026-03-05", 30000, 3000), stored("b", "2026-03-20", 30000, 3000)];
  assert.deepEqual(irrfAfter(list, { id: "b" }).others, [{ id: "a", irrf: 0 }]);
});

test("moving one between months settles both", () => {
  const list = [
    stored("a", "2026-03-05", 30000, 3000),
    stored("b", "2026-03-20", 30000, 3000),
    stored("c", "2026-04-05", 40000),
  ];
  assert.deepEqual(irrfAfter(list, { id: "b", saved: { month: "2026-04-20", amount: 30000 } }).others, [
    { id: "a", irrf: 0 },
    { id: "c", irrf: 4000 },
  ]);
});

test("the record itself is not among them, nor any before 2026", () => {
  const list = [stored("a", "2026-03-05", 60000, 6000), stored("b", "2025-03-05", 60000)];
  assert.deepEqual(irrfAfter(list, { id: "a", saved: { month: "2026-03-05", amount: 80000 } }).others, []);
  assert.deepEqual(irrfAfter(list, { saved: { month: "2025-03-20", amount: 60000 } }).others, []);
});

test("the shares saved add up to the DARF of the month, to the cent", () => {
  const list = [stored("a", "2026-10-01", 33333.33, 0), stored("b", "2026-10-02", 33333.33, 0)];
  const { own, others } = irrfAfter(list, { saved: { month: "2026-10-03", amount: 33333.38 } });
  assert.equal(own, 3333.34);
  assert.deepEqual(others, [{ id: "a", irrf: 3333.33 }, { id: "b", irrf: 3333.33 }]);
  assert.equal(irrfAfter(list, { id: "a" }).own, 0);
});

// The last one of the month takes what rounding leaves, so a cent alone moves it.
test("a share a cent away is saved again", () => {
  const list = [stored("a", "2026-10-01", 33333.33, 3333.33), stored("b", "2026-10-02", 33333.38, 3333.33)];
  const { others } = irrfAfter(list, { saved: { month: "2026-10-01", amount: 33333.33 } });
  assert.deepEqual(others, [{ id: "b", irrf: 3333.34 }]);
});
