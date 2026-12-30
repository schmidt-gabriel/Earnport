import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { readCollapsed, saveCollapsed } from "../src/lib/sidebar";

const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const useStorage = (get: () => unknown) =>
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get });
afterEach(() => {
  if (original) Object.defineProperty(globalThis, "localStorage", original);
  else Reflect.deleteProperty(globalThis, "localStorage");
});

test("the sidebar starts open and remembers the last choice", () => {
  const saved = new Map<string, string>();
  useStorage(() => ({
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
  }));
  assert.equal(readCollapsed(), false);
  saveCollapsed(true);
  assert.equal(readCollapsed(), true);
  saveCollapsed(false);
  assert.equal(readCollapsed(), false);
});

test("blocked storage leaves the sidebar open instead of failing", () => {
  useStorage(() => {
    throw new Error("blocked");
  });
  assert.doesNotThrow(() => saveCollapsed(true));
  assert.equal(readCollapsed(), false);
});
