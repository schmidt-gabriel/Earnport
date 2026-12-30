import assert from "node:assert/strict";
import { test } from "node:test";
import { backupLoss, copyIsOld, megabytes } from "../src/lib/backup";

const row = (file: number, stored: number) => ({ name: "x", label: "X", file, stored });

test("warns when the file holds much less than the app", () => {
  assert.deepEqual(backupLoss([row(10, 12), row(3, 0)]), { file: 13, stored: 12, muchLess: false });
  assert.equal(backupLoss([row(10, 100)]).muchLess, true);
  // One kind gone, though the total looks alright.
  assert.equal(backupLoss([row(500, 500), row(0, 8)]).muchLess, true);
  assert.equal(backupLoss([row(500, 500), row(0, 2)]).muchLess, false);
  assert.equal(backupLoss([row(9, 0)]).muchLess, false);
});

test("a copy is old after two days", () => {
  const now = new Date("2026-12-30T12:00:00Z");
  assert.equal(copyIsOld(null, now), true);
  assert.equal(copyIsOld({ at: "2026-12-29T08:00:00Z" }, now), false);
  assert.equal(copyIsOld({ at: "2026-12-28T11:00:00Z" }, now), true);
});

test("sizes are in megabytes with one decimal", () => {
  assert.deepEqual([0, 20_000, 1_540_000].map(megabytes), [0.1, 0.1, 1.5]);
});
