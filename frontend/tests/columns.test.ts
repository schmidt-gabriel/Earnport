import assert from "node:assert/strict";
import { test } from "node:test";
import { inColumns } from "../src/lib/columns";

const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

test("an even number of cards fills two columns, read top to bottom", () => {
  assert.deepEqual(inColumns(upTo(2)), { columns: [[1], [2]], row: [] });
  assert.deepEqual(inColumns(upTo(6)), { columns: [[1, 2, 3], [4, 5, 6]], row: [] });
});

test("an odd number ends in a row of three", () => {
  assert.deepEqual(inColumns(upTo(3)), { columns: [], row: [1, 2, 3] });
  assert.deepEqual(inColumns(upTo(5)), { columns: [[1], [2]], row: [3, 4, 5] });
  assert.deepEqual(inColumns(upTo(13)), { columns: [upTo(5), [6, 7, 8, 9, 10]], row: [11, 12, 13] });
});

test("one card has no columns", () => {
  assert.deepEqual(inColumns([1]), { columns: [[1]], row: [] });
});

test("the order never changes", () => {
  for (let n = 1; n < 20; n++) {
    const { columns, row } = inColumns(upTo(n));
    assert.deepEqual([...columns.flat(), ...row], upTo(n));
  }
});
