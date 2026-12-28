import assert from "node:assert/strict";
import { test } from "node:test";
import { irrfByMonth, nextPayment, type TaxYear } from "../src/lib/taxes";
import type { ProfitDistribution } from "../src/lib/types";

// A year as the backend assesses it: a quarter locks on its due date.
const assessed = (year: number, today: string, total = 7000): TaxYear => ({
  year,
  year_total: 4 * total,
  quarters: [`${year}-04-30`, `${year}-07-30`, `${year}-10-29`, `${year + 1}-01-29`].map((due_date, i) => ({
    quarter: i + 1,
    revenue: 0,
    base_irpj: 0,
    irpj: 0,
    irpj_adicional: 0,
    csll: 0,
    total,
    status: due_date <= today ? "locked" : "forecast",
    due_date,
  })),
});

const profit = (month: string, amount: number, irrf: number): ProfitDistribution => ({
  id: month,
  month: `${month} 12:00:00.000Z`,
  amount,
  irrf,
});

const DECEMBER = [profit("2026-11-05", 52_000, 5200), profit("2026-12-05", 61_000, 6100)];
const NOTHING_IN_2027 = (today: string) => assessed(2027, today, 0);

const next = (today: string, year = 2027, profits = DECEMBER) =>
  nextPayment(year, today, [assessed(2026, today), NOTHING_IN_2027(today)], profits);

test("early in January the December IRRF comes before last year's Q4", () => {
  const irrf = { label: "IRRF · Dezembro de 2026", due: "2027-01-20", amount: 6100 };
  assert.deepEqual(next("2027-01-05"), irrf);
  assert.deepEqual(next("2027-01-20"), irrf); // still due on the day
});

test("after it, last year's Q4 is next through its due date", () => {
  const q4 = { label: "Imposto T4 de 2026 (out-dez)", due: "2027-01-29", amount: 7000 };
  assert.deepEqual(next("2027-01-21"), q4);
  assert.deepEqual(next("2027-01-28"), q4);
  assert.deepEqual(next("2027-01-29"), q4); // already locked, still due on the day
  assert.equal(next("2027-01-30"), undefined);
});

test("a month without IRRF is not a payment", () => {
  assert.equal(next("2027-01-05", 2027, [profit("2026-12-05", 40_000, 0)])?.due, "2027-01-29");
});

test("after the Q4 due date only the current year counts", () => {
  const today = "2027-02-01";
  assert.equal(next(today), undefined);
  assert.deepEqual(nextPayment(2027, today, [assessed(2027, today)], DECEMBER), {
    label: "Imposto T1 (jan-mar)",
    due: "2027-04-30",
    amount: 7000,
  });
});

test("mid-year the nearest of both taxes shows, without the year", () => {
  const profits = [profit("2027-06-05", 60_000, 4000), profit("2027-06-20", 20_000, 4000)];
  const on = (today: string) => nextPayment(2027, today, [assessed(2027, today)], profits);
  assert.deepEqual(on("2027-07-01"), { label: "IRRF · Junho", due: "2027-07-20", amount: 8000 });
  assert.equal(on("2027-07-21")?.label, "Imposto T2 (abr-jun)");
});

test("a locked quarter shows on its due date only", () => {
  const on = (today: string, taxes = assessed(2026, today)) => nextPayment(2026, today, [taxes])?.label;
  assert.equal(on("2026-04-29"), "Imposto T1 (jan-mar)");
  assert.equal(on("2026-04-30"), "Imposto T1 (jan-mar)");
  assert.equal(on("2026-05-01"), "Imposto T2 (abr-jun)");
  assert.equal(on("2026-04-29", assessed(2026, "2026-04-30")), "Imposto T2 (abr-jun)"); // locked early
});

test("a past year shows only what is its own", () => {
  assert.equal(next("2027-01-05", 2026)?.label, "IRRF · Dezembro");
  assert.equal(next("2027-02-01", 2026), undefined);
  assert.equal(next("2027-01-05", 2025), undefined);
});

test("a payment already past is never the next one", () => {
  const reopened = assessed(2026, "2026-01-01"); // every quarter unlocked
  assert.equal(nextPayment(2026, "2027-03-01", [reopened], DECEMBER), undefined);
  assert.equal(nextPayment(2027, "2027-03-01", [], []), undefined);
});

test("the IRRF is one row per month, latest first, from 2026 on", () => {
  const profits = [profit("2026-03-05", 30_000, 3000), profit("2026-03-25", 30_000, 3000), ...DECEMBER];
  assert.deepEqual(irrfByMonth(2026, profits).map((r) => [r.ym, r.amount, r.irrf]), [
    ["2026-12", 61_000, 6100],
    ["2026-11", 52_000, 5200],
    ["2026-03", 60_000, 6000],
  ]);
  assert.deepEqual(irrfByMonth(2025, [profit("2025-12-05", 90_000, 0)]), []);
});
