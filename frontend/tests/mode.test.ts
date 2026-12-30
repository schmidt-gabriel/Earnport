import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { MODULE_NAME, savedMode, saveMode } from "../src/lib/mode";

const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const useStorage = (get: () => unknown) =>
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get });
afterEach(() => {
  if (original) Object.defineProperty(globalThis, "localStorage", original);
  else Reflect.deleteProperty(globalThis, "localStorage");
});

test("the sides are named CNPJ and CPF", () => {
  assert.deepEqual(MODULE_NAME, { pj: "CNPJ", pf: "CPF", config: "Config" });
});

test("the last side is remembered, and CNPJ comes first", () => {
  const saved = new Map<string, string>();
  useStorage(() => ({
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
  }));
  assert.equal(savedMode(), "pj");
  saveMode("pf");
  assert.equal(savedMode(), "pf");
  assert.deepEqual([...saved.values()], ["pf"]);
});

test("blocked storage starts on CNPJ and still follows the switch", () => {
  useStorage(() => {
    throw new Error("blocked");
  });
  assert.equal(savedMode(), "pj");
  assert.doesNotThrow(() => saveMode("pf"));
  assert.equal(savedMode(), "pf");
});

test("a full storage does not hold on to the old side", () => {
  useStorage(() => ({
    getItem: () => "pf",
    setItem: () => {
      throw new Error("full");
    },
  }));
  saveMode("pj");
  assert.equal(savedMode(), "pj");
});
