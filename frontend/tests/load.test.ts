import assert from "node:assert/strict";
import { test } from "node:test";
import { loadOf } from "../src/lib/load";

const loading = { data: undefined, isError: false, refetch: () => {} };
const loaded = { ...loading, data: [] };
const failed = { ...loading, isError: true };

test("a page is ready with all its lists, empty ones included", () => {
  assert.equal(loadOf(loaded, loaded).status, "ready");
  assert.equal(loadOf(loaded, loading).status, "loading");
});

test("one list that fails is enough, unless it had loaded before", () => {
  assert.equal(loadOf(loaded, loading, failed).status, "failed");
  assert.equal(loadOf(loaded, { ...failed, data: [] }).status, "ready");
});

test("trying again asks only for what failed", () => {
  const asked: string[] = [];
  const named = (name: string, list: typeof loading) => ({ ...list, refetch: () => asked.push(name) });
  loadOf(named("a", loaded), named("b", failed), named("c", failed), named("d", loading)).retry();
  assert.deepEqual(asked, ["b", "c"]);
});
