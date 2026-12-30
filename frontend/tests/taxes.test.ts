import assert from "node:assert/strict";
import { test } from "node:test";
import { companyRecords, matchCompany, paidExpenses, type CompanyTransaction } from "../src/lib/companyAccount";
import { companyDarfs, darfOverdue, irrfByMonth, nextPayment, quarterDueDate, type TaxYear } from "../src/lib/taxes";
import type { Expense, ProfitDistribution, TaxPeriod } from "../src/lib/types";
import { LONG_AFTER } from "./helpers";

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
    live_revenue: 0,
    reopened: false,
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

test("what was already paid is not the next payment", () => {
  const today = "2026-10-05";
  const profits = [profit("2026-09-10", 60_000, 6000)];
  const label = (statement: CompanyTransaction[]) =>
    nextPayment(2026, today, [assessed(2026, today)], profits, darfs({ taxes: [], revenue: [["2026-08-10", 1]], profits, statement }, today))?.label;
  assert.equal(label([]), "IRRF · Setembro");
  assert.equal(label([onStatement("2026-10-02", 6000)]), "Imposto T3 (jul-set)");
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

test("the quarterly DARF is due on the last business day of the next month", () => {
  assert.deepEqual([1, 2, 3, 4].map((q) => quarterDueDate(2026, q)), ["2026-04-30", "2026-07-31", "2026-10-30", "2027-01-29"]);
  assert.equal(quarterDueDate(2027, 2), "2027-07-30"); // the 31st is a Saturday
  assert.equal(quarterDueDate(2027, 3), "2027-10-29"); // a Sunday
});

const noon = (day: string) => `${day} 12:00:00.000Z`;
const period = (year: number, quarter: number, irpj: number, csll: number, more: Partial<TaxPeriod> = {}): TaxPeriod => ({
  id: `${year}${quarter}`, year, quarter, revenue: 0, irpj, irpj_adicional: 0, csll, locked: true, ...more,
});
const paidTax = (date: string, amount: number, payee = "", more: Partial<Expense> = {}): Expense => ({
  id: `${date}${amount}${payee}`, date: noon(date), payee, category: "Imposto", amount, ...more,
});
const onStatement = (date: string, amount: number, description = "Boleto pago - Ministério da Fazenda"): CompanyTransaction => ({
  id: `${date}${amount}`, date: noon(date), position: 0, created: LONG_AFTER, description, amount: -amount,
});

interface Given {
  taxes?: TaxPeriod[];
  expenses?: Expense[];
  statement?: CompanyTransaction[];
  profits?: ProfitDistribution[];
  revenue?: [day: string, amount: number][];
}
const Q3 = [period(2026, 3, 5500, 3300)];

function darfs({ taxes = Q3, expenses = [], statement = [], profits = [], revenue = [] }: Given, today = "2026-11-15") {
  const imports = revenue.map(([day, amount_brl], i) => ({
    id: `i${i}`, platform: "p", amount_usd: 1, convert_day: noon(day), rate: 5, amount_brl,
  }));
  const { matches } = matchCompany(statement, companyRecords(imports, paidExpenses(expenses), profits, () => ""));
  return companyDarfs({ taxes, imports, expenses, profits }, matches, today);
}
const overdue = (given: Given, today = "2026-11-15") =>
  darfs(given, today).filter((d) => darfOverdue(d, today)).map((d) => d.label);
const BOTH = ["CSLL T3 de 2026", "IRPJ T3 de 2026"];

test("a DARF is overdue from the day after, unless an expense or the statement settles it", () => {
  assert.deepEqual(overdue({}, "2026-10-30"), []);
  assert.deepEqual(overdue({}, "2026-10-31"), BOTH);
  assert.deepEqual(overdue({ expenses: [paidTax("2026-10-30", 5500, "DARF IRPJ")] }), ["CSLL T3 de 2026"]);
  assert.deepEqual(overdue({ statement: [onStatement("2026-10-20", 3300)] }), ["IRPJ T3 de 2026"]);
  assert.deepEqual(overdue({ statement: [onStatement("2026-10-20", 3300)], expenses: [paidTax("2026-10-30", 5500, "DARF IRPJ")] }), []);
  // The category of older records names it too.
  assert.deepEqual(overdue({ expenses: [paidTax("2026-10-30", 5500, "", { category: "DARF IRPJ" })] }), ["CSLL T3 de 2026"]);
});

test("what was paid may differ from the forecast", () => {
  const quiet = (given: Given, today?: string) => assert.deepEqual(overdue(given, today), []);
  // Another revenue at the accountant's, by a little or, when it names the tax, by a lot.
  quiet({ statement: [onStatement("2026-10-30", 5230.4), onStatement("2026-10-30", 3101.2)] });
  quiet({ expenses: [paidTax("2026-10-30", 900, "DARF IRPJ"), paidTax("2026-10-30", 9000, "DARF CSLL")] });
  // Late, with fine and interest: in the quarter and after the next one is due.
  quiet({ statement: [onStatement("2026-11-12", 5760.1), onStatement("2026-11-12", 3450.7)] });
  quiet({ statement: [onStatement("2027-02-10", 6100), onStatement("2027-02-10", 3700)] }, "2027-02-15");
  // Both at once, with or without interest, whatever it is called.
  quiet({ statement: [onStatement("2026-10-30", 8800)] });
  quiet({ expenses: [paidTax("2026-11-03", 8950, "DARF IRPJ")] });
  quiet({ expenses: [paidTax("2026-10-30", 8800, "DARF IRPJ e CSLL")] });
  // In parts, or with a complement.
  quiet({ statement: [onStatement("2026-10-29", 2700), onStatement("2026-10-30", 2800), onStatement("2026-10-30", 3300)] });
  quiet({ expenses: [paidTax("2026-10-30", 5000, "DARF IRPJ"), paidTax("2026-11-10", 500, "DARF IRPJ"), paidTax("2026-10-30", 3300, "DARF CSLL")] });
  // Entered as still to be paid: Despesas tells it when it is late.
  quiet({ expenses: [paidTax("2026-10-30", 5500, "DARF IRPJ", { scheduled: true }), paidTax("2026-10-30", 3300, "DARF CSLL", { scheduled: true })] });
});

test("another tax does not pass for it", () => {
  assert.deepEqual(overdue({ expenses: [paidTax("2026-10-20", 5500, "DARF INSS"), paidTax("2026-10-20", 3300, "TFE")] }), BOTH);
  assert.deepEqual(overdue({ statement: [onStatement("2026-10-20", 180)] }), BOTH); // too little
  assert.deepEqual(overdue({ statement: [onStatement("2026-10-20", 5500, "Pix enviado - Fulano")] }), BOTH);
  // The IRRF of the month, paid from the same account to the same place.
  const profits = [profit("2026-09-10", 60_000, 6000)];
  assert.deepEqual(overdue({ profits, statement: [onStatement("2026-10-20", 6000)] }), BOTH);
  assert.deepEqual(overdue({ profits, statement: [onStatement("2026-10-30", 5500), onStatement("2026-10-30", 3300)] }), ["IRRF Setembro/2026"]);
});

test("each quarter has its own payments", () => {
  const taxes = [period(2026, 2, 5400, 3200), ...Q3];
  const july = [onStatement("2026-07-31", 5400), onStatement("2026-07-31", 3200)];
  const october = [onStatement("2026-10-30", 5500), onStatement("2026-10-30", 3300)];
  assert.deepEqual(overdue({ taxes, statement: [...july, ...october] }), []);
  assert.deepEqual(overdue({ taxes, statement: july }), BOTH);
  assert.deepEqual(overdue({ taxes, statement: october }), ["CSLL T2 de 2026", "IRPJ T2 de 2026"]);
});

test("a quarter not locked is told only when no tax was paid, and without an amount", () => {
  const revenue: Given["revenue"] = [["2026-08-10", 100_000]];
  const [csll] = darfs({ taxes: [], revenue });
  assert.deepEqual([csll.label, csll.due, csll.amount], ["CSLL T3 de 2026", "2026-10-30", undefined]);
  assert.deepEqual(overdue({ taxes: [], revenue }), BOTH);
  assert.deepEqual(overdue({ taxes: [], revenue, statement: [onStatement("2026-10-30", 7000)] }), []);
  assert.deepEqual(overdue({ taxes: [], revenue, expenses: [paidTax("2026-10-30", 7000, "DARF CSLL")] }), ["IRPJ T3 de 2026"]);
  // Reopened: its figures are of before the correction.
  assert.equal(darfs({ taxes: [period(2026, 3, 5500, 3300, { locked: false })] })[0].amount, undefined);
  // Not over yet, or without invoices.
  assert.deepEqual(darfs({ taxes: [], revenue: [["2026-11-10", 100_000]] }), []);
});

test("neither an old quarter nor one too small for a DARF is told", () => {
  assert.deepEqual(overdue({}, "2027-10-30"), BOTH);
  assert.deepEqual(overdue({}, "2027-10-31"), []);
  assert.deepEqual(overdue({ taxes: [period(2026, 3, 9.99, 12)] }), ["CSLL T3 de 2026"]);
});

test("a settled DARF carries what was paid, when that can be told", () => {
  const paid = (given: Given) => darfs(given).map((d) => [d.tax, d.state, d.paid]);
  assert.deepEqual(paid({ statement: [onStatement("2026-10-30", 5512.3), onStatement("2026-10-30", 3300)] }), [
    ["CSLL", "settled", 3300], ["IRPJ", "settled", 5512.3],
  ]);
  assert.deepEqual(paid({ statement: [onStatement("2026-10-30", 8800)] }), [["CSLL", "settled", undefined], ["IRPJ", "settled", undefined]]);
});
