import assert from "node:assert/strict";
import { test } from "node:test";
import { currentMonth, currentOrLatestMonth, invoicesLabel, latestMonth, latestYear, monthOf, monthOptions, periodLabel, periodOf, yearOptions } from "../src/lib/period";

const months = ["2025-11", "2025-12", "2026-01", "2026-02"];
const on = (y: number, m: number, d = 1) => new Date(y, m - 1, d);

test("the first day of a month or year already opens on it", () => {
  assert.equal(currentMonth(on(2027, 1)), "2027-01");
  assert.equal(yearOptions(on(2027, 1)).at(-1), 2027);
  assert.equal(monthOptions(on(2027, 1)).at(-1), "2027-01");
  assert.equal(monthOptions(on(2026, 12, 31)).at(-1), "2026-12");
});

test("month of a period", () => {
  assert.equal(monthOf("2025-03", on(2026, 2)), "2025-03");
  assert.equal(monthOf("2026", on(2026, 2)), "2026-02");
  assert.equal(monthOf("2025", on(2026, 2)), "2025-12");
});

test("the period in words, a month or the whole year", () => {
  assert.equal(periodLabel("2026-12"), "Dezembro de 2026");
  assert.equal(periodLabel("2026"), "Ano de 2026");
  assert.equal(invoicesLabel("2026-03"), "Fatura de março de 2026");
  assert.equal(invoicesLabel("2026"), "Faturas de 2026");
  // Nothing loaded yet.
  assert.equal(periodLabel(""), "");
  assert.equal(invoicesLabel(""), "");
});

test("opening on the current month, or the latest one with data", () => {
  assert.equal(currentOrLatestMonth(months, on(2026, 1)), "2026-01");
  assert.equal(currentOrLatestMonth(months, on(2026, 3)), "2026-02");
  assert.equal(currentOrLatestMonth([], on(2026, 3)), "");
});

test("opening on the latest year or month", () => {
  assert.equal(latestYear(months), "2026");
  assert.equal(latestMonth(months), "2026-02");
  assert.equal(latestYear([]), "");
});

test("a picked year is not the same as nothing picked", () => {
  assert.equal(periodOf("", months, "2026-02"), "2026-02");
  assert.equal(periodOf("2026", months, "2026-02"), "2026");
  assert.equal(periodOf("2025-12", months, "2026"), "2025-12");
  // No data in it any more.
  assert.equal(periodOf("2024", months, "2026"), "2026");
});
