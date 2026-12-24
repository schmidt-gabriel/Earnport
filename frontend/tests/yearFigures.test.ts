import assert from "node:assert/strict";
import { test } from "node:test";
import { yearFigures } from "../src/lib/yearFigures";

test("a year adds up its own invoices, paid expenses in BRL and registered distributions", () => {
  const nota = (convert_day: string, amount_brl: number) => ({ id: convert_day, platform: "p", amount_usd: 1, rate: 1, convert_day, amount_brl });
  const expense = (date: string, amount: number, more = {}) => ({ id: date, date, category: "Outros", amount, ...more });
  const imports = [nota("2024-12-31 12:00:00.000Z", 1000), nota("2025-01-01 12:00:00.000Z", 700)];
  const expenses = [
    expense("2024-02-01", 200),
    expense("2024-02-02", 50, { currency: "USD" as const }),
    expense("2024-02-03", 30, { scheduled: true }),
    expense("2025-02-01", 900),
  ];
  const profits = [{ id: "a", month: "2024-05-01", amount: 300 }, { id: "b", month: "2025-05-01", amount: 10 }];
  assert.deepEqual(yearFigures(2024, imports, expenses, profits), { invoiced: 1000, spent: 200, net: 800, distributed: 300 });
  assert.deepEqual(yearFigures(2025, imports, expenses, profits), { invoiced: 700, spent: 900, net: -200, distributed: 10 });
  assert.deepEqual(yearFigures(2023), { invoiced: 0, spent: 0, net: 0, distributed: 0 });
});
