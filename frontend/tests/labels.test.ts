import assert from "node:assert/strict";
import { test } from "node:test";
import { spreadLabels } from "../src/lib/labels";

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
