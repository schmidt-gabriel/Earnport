import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMoneyInput, parsePastedMoney } from "../src/lib/money";

test("typed digits fill from the cents, and deleting the last one empties the field", () => {
  assert.equal(parseMoneyInput("10,995"), 109.95);
  assert.equal(parseMoneyInput("0"), 0);
  assert.equal(parseMoneyInput("0,00", true), null);
});

test("a pasted value is a decimal number in either format", () => {
  const expected: Record<string, number | null> = {
    "250": 250,
    "1099.5": 1099.5,
    "1,234.5": 1234.5,
    "R$ 1.099,55": 1099.55,
    "R$ 1.099": 1099,
    abc: null,
  };
  for (const [text, value] of Object.entries(expected)) assert.equal(parsePastedMoney(text), value, text);
});
