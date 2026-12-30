import assert from "node:assert/strict";
import { test } from "node:test";
import { companyRecords, matchCompany, paidExpenses, type CompanyTransaction } from "../src/lib/companyAccount";
import { companyDarfs, forecastOf, irrfByMonth, nextPayment, quarterDueDate, taxProblems, type TaxYear } from "../src/lib/taxes";
import { irrfDueDate, type Expense, type ProfitDistribution, type TaxPeriod } from "../src/lib/types";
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
  forecast?: TaxYear;
}
const Q3 = [period(2026, 3, 5500, 3300)];

function check({ taxes = Q3, expenses = [], statement = [], profits = [], revenue = [], forecast }: Given, today = "2026-11-15") {
  const imports = revenue.map(([day, amount_brl], i) => ({
    id: `i${i}`, platform: "p", amount_usd: 1, convert_day: noon(day), rate: 5, amount_brl,
  }));
  const { matches } = matchCompany(statement, companyRecords(imports, paidExpenses(expenses), profits, () => ""));
  const data = { transactions: statement, taxes, imports, expenses, profits };
  const all = companyDarfs(data, matches, today, forecast);
  return { all, told: taxProblems(data, all, today).filter((p) => p.kind === "Sem pagamento").map((p) => p.label) };
}
const darfs = (given: Given, today?: string) => check(given, today).all;
const overdue = (given: Given, today?: string) => check(given, today).told;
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
  // Another revenue at the accountant's, by a little or, when it names the tax, by more.
  quiet({ statement: [onStatement("2026-10-30", 5230.4), onStatement("2026-10-30", 3101.2)] });
  quiet({ expenses: [paidTax("2026-10-30", 2300, "DARF IRPJ"), paidTax("2026-10-30", 8000, "DARF CSLL")] });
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

const labels = (all: ReturnType<typeof darfs>) => all.map((d) => [d.label, d.state, d.paid]);

test("a DARF not due yet is only settled by a payment of its amount", () => {
  const today = "2026-10-22";
  const revenue: Given["revenue"] = [["2026-08-10", 100_000]];
  const year = assessed(2026, today);
  const forecast = { ...year, quarters: year.quarters.map((q) => ({ ...q, irpj: 5500, csll: 3300 })) };
  const states = (statement: CompanyTransaction[], more: Given = {}) =>
    darfs({ taxes: [], revenue, statement, forecast, ...more }, today).map((d) => d.state);
  const small = [onStatement("2026-10-20", 520)];
  assert.deepEqual(states(small), ["open", "open"]);
  assert.deepEqual(states(small, { forecast: undefined }), ["open", "open"]);
  assert.deepEqual(states([onStatement("2026-10-20", 2700)]), ["open", "open"]); // without a name, not close enough
  assert.deepEqual(states([onStatement("2026-10-20", 3300)]), ["settled", "open"]);
  assert.deepEqual(states([onStatement("2026-10-20", 8800)]), ["settled", "settled"]);
  assert.deepEqual(states([], { expenses: [paidTax("2026-10-20", 5100, "DARF IRPJ")] }), ["open", "settled"]);
  // The next payment stays on Impostos.
  const all = darfs({ taxes: [], revenue, statement: small, forecast }, today);
  assert.equal(nextPayment(2026, today, [forecast], [], all)?.due, "2026-10-29");
  assert.deepEqual(all.map((d) => d.amount), [3300, 5500]);
});

test("a late payment is of the DARF past due, not of the next one", () => {
  const profits = [profit("2026-01-10", 60_000, 6000), profit("2026-02-10", 70_000, 7000)];
  const january = paidTax("2026-03-02", 6250, "DARF IRRF");
  assert.deepEqual(overdue({ taxes: [], profits }, "2026-03-10"), ["IRRF Janeiro/2026"]);
  assert.deepEqual(overdue({ taxes: [], profits, expenses: [january] }, "2026-03-10"), []);
  assert.deepEqual(overdue({ taxes: [], profits, expenses: [january] }, "2026-03-21"), ["IRRF Fevereiro/2026"]);
  assert.deepEqual(overdue({ taxes: [], profits, expenses: [january, paidTax("2026-03-20", 7000, "DARF IRRF")] }, "2026-03-25"), []);
  // To the cent the amount of the next one, it is of that one.
  assert.deepEqual(overdue({ taxes: [], profits, expenses: [paidTax("2026-03-02", 7000, "DARF IRRF")] }, "2026-03-10"), ["IRRF Janeiro/2026"]);

  const taxes = [period(2026, 1, 5000, 3000)];
  const revenue: Given["revenue"] = [["2026-05-10", 110_000]];
  const expenses = [paidTax("2026-04-30", 3000, "DARF CSLL"), paidTax("2026-07-10", 5400, "DARF IRPJ")];
  assert.deepEqual(overdue({ taxes, revenue, expenses }, "2026-07-15"), []);
  assert.deepEqual(overdue({ taxes, revenue, expenses: expenses.slice(0, 1) }, "2026-07-15"), ["IRPJ T1 de 2026"]);
});

test("a payment that names its tax still has to be about its size", () => {
  const csll = paidTax("2026-10-30", 3300, "DARF CSLL");
  assert.deepEqual(overdue({ expenses: [csll, paidTax("2026-10-30", 10, "DARF IRPJ")] }), ["IRPJ T3 de 2026"]);
  // A complement is not the DARF, whatever its amount.
  for (const [day, name] of [["2026-10-30", "IRPJ COMPL"], ["2026-11-30", "IRPJ complementar"], ["2026-11-30", "DARF IRPJ + TFE"]]) {
    assert.deepEqual(overdue({ expenses: [csll, paidTax(day, 5400, name)] }, "2026-12-05"), ["IRPJ T3 de 2026"], name);
  }
  // Up to the due date it is the DARF, with something else.
  assert.deepEqual(overdue({ expenses: [csll, paidTax("2026-10-30", 5650, "DARF IRPJ + TFE")] }), []);
  // The notes do not make a complement of it.
  assert.deepEqual(overdue({ expenses: [csll, paidTax("2026-10-30", 5500, "DARF IRPJ", { notes: "Falta o compl. e a TFE" })] }), []);
});

test("the notes tell a complement when they name it, not when they mention it", () => {
  const csll = paidTax("2026-10-30", 3300, "DARF CSLL");
  const told = (notes: string) => overdue({ expenses: [csll, paidTax("2026-10-30", 5400, "DARF IRPJ", { notes })] });
  for (const notes of ["IRPJ COMPL", "irpj compl. T2", "Complemento do IRPJ", "DARF IRPJ - complementar 2T2026"]) {
    assert.deepEqual(told(notes), ["IRPJ T3 de 2026"], notes);
  }
  for (const notes of ["Falta o IRPJ compl.", "IRPJ compl. fica para novembro", "IRPJ + IRPJ COMPL", "Sem complemento do IRPJ", "Valor completo do IRPJ", "Guia com complemento de IRPJ"]) {
    assert.deepEqual(told(notes), [], notes);
  }
});

test("an expense entered as still to be paid is a payment once it is paid", () => {
  const later = { scheduled: true, paid: true };
  const expenses = [
    paidTax("2026-10-30", 5500, "DARF IRPJ", later),
    paidTax("2026-10-30", 3300, "DARF CSLL", { scheduled: true }),
    paidTax("2026-11-30", 500, "DARF IRPJ", { ...later, notes: "IRPJ COMPL" }),
  ];
  assert.deepEqual(darfs({ expenses }, "2026-12-05").map((d) => [d.tax, d.paid, d.scheduled, d.listed]), [
    ["CSLL", 3300, true, true], ["IRPJ", 6000, false, true],
  ]);
});

test("the IRPJ at the full presumption, with its complement, is one DARF", () => {
  // The first 100 thousand of the year at half the presumption.
  const taxes = [period(2026, 1, 2400, 2880, { base_irpj: 16_000, base_csll: 32_000 })];
  const main = paidTax("2026-04-30", 4800, "DARF IRPJ");
  const csll = paidTax("2026-04-30", 2880, "DARF CSLL");
  const extra = [paidTax("2026-05-29", 2500, "DARF IRPJ + TFE"), paidTax("2026-05-29", 10, "DARF IRPJ")];
  assert.deepEqual(labels(darfs({ taxes, expenses: [main, csll, ...extra] }, "2026-06-10")), [
    ["CSLL T1 de 2026", "settled", 2880], ["IRPJ T1 de 2026", "settled", 7310],
  ]);
  assert.deepEqual(overdue({ taxes, expenses: [csll, ...extra] }, "2026-06-10"), ["IRPJ T1 de 2026"]);
  // The same without names, on the statement.
  const paid = [onStatement("2026-04-30", 4800), onStatement("2026-04-30", 2880)];
  assert.deepEqual(overdue({ taxes, statement: paid }, "2026-06-10"), []);
  assert.deepEqual(overdue({ taxes, statement: paid.slice(0, 1) }, "2026-06-10"), ["CSLL T1 de 2026"]);
  assert.deepEqual(overdue({ taxes, statement: paid.slice(1) }, "2026-06-10"), ["IRPJ T1 de 2026"]);
});

test("IRPJ and CSLL with their names swapped each keep their amount", () => {
  const swapped = [paidTax("2026-10-30", 3301.5, "DARF IRPJ"), paidTax("2026-10-30", 5498, "DARF CSLL")];
  assert.deepEqual(labels(darfs({ expenses: swapped })), [["CSLL T3 de 2026", "settled", 3301.5], ["IRPJ T3 de 2026", "settled", 5498]]);
  assert.deepEqual(overdue({ expenses: swapped.slice(0, 1) }), ["IRPJ T3 de 2026"]);
  assert.deepEqual(overdue({ expenses: swapped.slice(1) }), ["CSLL T3 de 2026"]);
  // With interest on one of them, or a complement that is close to the other.
  assert.deepEqual(labels(darfs({ expenses: [swapped[0], paidTax("2026-10-30", 7000, "DARF CSLL")] })), [
    ["CSLL T3 de 2026", "settled", 3301.5], ["IRPJ T3 de 2026", "settled", 7000],
  ]);
  assert.deepEqual(overdue({ expenses: [...swapped, paidTax("2026-11-30", 5400, "IRPJ COMPL")] }, "2026-12-05"), []);
  // With another forecast stored, both are still paid.
  assert.deepEqual(overdue({ taxes: [period(2026, 3, 4600, 2760)], expenses: swapped }), []);
});

test("the closest payment goes to another DARF when that settles both", () => {
  const taxes = [period(2026, 3, 6000, 5000)];
  assert.deepEqual(overdue({ taxes, statement: [onStatement("2026-10-30", 8800), onStatement("2026-10-30", 5600)] }), []);
});

test("small payments do not add up to a DARF, nor do other taxes count", () => {
  const irpj = paidTax("2026-10-30", 5500, "DARF IRPJ");
  const taxes = [period(2026, 3, 5500, 1000)];
  const small = ["2026-10-05", "2026-10-20", "2026-11-05"].map((day) => onStatement(day, 340));
  assert.deepEqual(overdue({ taxes, expenses: [irpj], statement: small }), ["CSLL T3 de 2026"]);
  // Instalments, with interest.
  const parts = [onStatement("2026-10-30", 1100), onStatement("2026-11-12", 1111), onStatement("2026-11-13", 1122)];
  assert.deepEqual(overdue({ expenses: [irpj], statement: parts }), []);
  for (const name of ["DARF DCTFWEB", "DARF Previdência", "Contribuição previdenciária"]) {
    assert.deepEqual(overdue({ expenses: [irpj, paidTax("2026-10-20", 3300, name)] }), ["CSLL T3 de 2026"], name);
  }
  // 1841 is a code only next to a word that says so.
  const profits = [profit("2026-09-10", 60_000, 6000)];
  const irrf = (payee: string) => overdue({ taxes: [], profits, expenses: [paidTax("2026-10-20", 2500, payee)] });
  for (const name of ["DARF 1841", "Imposto (cód. 1841)", "IRRF"]) assert.deepEqual(irrf(name), [], name);
  for (const name of ["Protocolo 1841", "DARF 1841,00"]) assert.deepEqual(irrf(name), ["IRRF Setembro/2026"], name);
});

test("a DARF is told once the statement reaches it, or is left behind", () => {
  const until = (day: string, today: string, created = `${today} 15:00:00.000Z`) =>
    overdue({ statement: [{ ...onStatement(day, 50, "Pix enviado - Fulano"), created }] }, today);
  assert.deepEqual(until("2026-10-20", "2026-10-31"), []);
  assert.deepEqual(until("2026-10-30", "2026-10-31"), []); // the day itself may not be whole
  assert.deepEqual(until("2026-10-31", "2026-10-31"), BOTH);
  assert.deepEqual(until("2026-10-20", "2026-11-03"), BOTH); // imported after the month was over
  assert.deepEqual(until("2026-10-20", "2026-11-14", "2026-10-20 15:00:00.000Z"), []);
  assert.deepEqual(until("2026-10-20", "2026-11-15", "2026-10-20 15:00:00.000Z"), BOTH);
  // Without a statement there is nothing to wait for.
  assert.deepEqual(overdue({}, "2026-10-31"), BOTH);
});

// Two years as they happen: the start of each at half the presumption but paid in full, a
// stale forecast, swapped names, complements, leftovers, a DARF paid late and INSS all along.
const HISTORY = (() => {
  const taxes: TaxPeriod[] = [];
  const main: { label: string; due: string; e: Expense }[] = [];
  const rest: Expense[] = [];
  const revenues = [101_000, 118_000, 97_000, 125_000, 109_000, 121_000, 93_000, 131_000];
  revenues.forEach((revenue, i) => {
    const year = 2025 + Math.floor(i / 4);
    const quarter = (i % 4) + 1;
    const before = revenues.slice(i - (i % 4), i).reduce((a, b) => a + b, 0);
    const reduced = Math.max(0, Math.min(revenue, 120_000 - before));
    const base_csll = revenue * 0.32;
    const base_irpj = base_csll - reduced * 0.16;
    const [irpj, csll] = [base_irpj * 0.15, base_csll * 0.09];
    taxes.push(period(year, quarter, i === 2 ? irpj * 0.9 : irpj, csll, { base_irpj, base_csll }));
    const due = quarterDueDate(year, quarter);
    const swap = i === 5;
    const pay = (tax: string, amount: number, day = due) =>
      main.push({ label: `${tax} T${quarter} de ${year}`, due, e: paidTax(day, Math.round(amount * 100) / 100, `DARF ${swap ? (tax === "IRPJ" ? "CSLL" : "IRPJ") : tax}`) });
    pay("IRPJ", base_csll * 0.15);
    pay("CSLL", i === 6 ? csll * 1.04 : csll, i === 6 ? `${due.slice(0, 5)}11-13` : due);
    const month = Number(due.slice(5, 7)) + 1;
    const next = `${due.slice(0, 5)}${String(month).padStart(2, "0")}-28`;
    if (i % 4 < 2) rest.push(paidTax(next, 2900 - i * 20, i % 2 ? "IRPJ COMPL" : "DARF IRPJ + TFE"));
    // One paid the day the next DARFs are, called as the DARF itself, entered "a pagar" and paid since.
    if (i === 5) rest.push(paidTax(due, 2811, "DARF IRPJ", { notes: "IRPJ COMPL", scheduled: true, paid: true }));
    if (i === 3) rest.push(paidTax(next, 10, "DARF IRPJ"), paidTax(next, 10, "DARF CSLL"));
    for (const m of [0, 1, 2]) rest.push(paidTax(`${due.slice(0, 5)}${String(month - 1 + m).padStart(2, "0")}-20`, 520, "DARF INSS"));
  });
  const profits = ["02", "03", "07", "11"].map((m, i) => profit(`2026-${m}-10`, 60_000 + i * 1000, 6000 + i * 100));
  for (const { month, irrf } of profits) {
    const next = `2026-${String(Number(month.slice(5, 7)) + 1).padStart(2, "0")}`;
    main.push({ label: `IRRF ${["Fevereiro", "Março", "Julho", "Novembro"][profits.findIndex((p) => p.irrf === irrf)]}/2026`, due: irrfDueDate(month.slice(0, 7)), e: paidTax(`${next}-18`, irrf!, "DARF 1841") });
  }
  return { taxes, profits, main, rest };
})();
const dayAfter = (day: string, count: number) => new Date(Date.parse(day) + count * 86_400_000).toISOString().slice(0, 10);

test("two years paid are silent every day, and any payment that is missing is told", () => {
  const { taxes, profits, main, rest } = HISTORY;
  const at = (today: string, without?: Expense) =>
    overdue({
      taxes: taxes.filter((t) => quarterDueDate(t.year, t.quarter) <= today),
      profits: profits.filter((p) => p.month.slice(0, 10) <= today),
      expenses: [...main.map((m) => m.e), ...rest].filter((e) => e !== without && e.date.slice(0, 10) <= today),
    }, today);
  const LATE = ["2026-10-31", "2026-11-12"]; // while the CSLL paid late was not
  for (let day = "2025-04-01"; day <= "2027-03-31"; day = dayAfter(day, 1)) {
    assert.deepEqual(at(day), day >= LATE[0] && day <= LATE[1] ? ["CSLL T3 de 2026"] : [], day);
  }
  assert.equal(main.length, 20);
  for (const { label, due, e } of main) {
    for (const days of [1, 5, 20, 40, 70, 100, 200, 300, 364]) {
      const today = dayAfter(due, days);
      const told = at(today, e);
      assert.ok(told.includes(label), `${label} after ${days} days: ${told}`);
    }
  }
});

test("the same without a name, on the statement", () => {
  const { taxes, profits, main } = HISTORY;
  const rows = main.map(({ label, due, e }) => ({ label, due, t: { ...onStatement(e.date.slice(0, 10), e.amount), id: label } }));
  const at = (today: string, without?: string) =>
    overdue({
      taxes: taxes.filter((t) => quarterDueDate(t.year, t.quarter) <= today),
      profits: profits.filter((p) => p.month.slice(0, 10) <= today),
      statement: rows.filter((r) => r.label !== without && r.t.date.slice(0, 10) <= today).map((r) => r.t).sort((a, b) => a.date.localeCompare(b.date)),
    }, today);
  assert.deepEqual(at("2027-02-20"), []);
  for (const { label, due } of rows) {
    for (const days of [20, 70, 200, 364]) {
      const told = at(dayAfter(due, days), label);
      assert.ok(told.length > 0, `${label} after ${days} days`);
    }
  }
});

test("a tax without an amount shows what the quarter adds up to now", () => {
  const assessed = { year: 2026, year_total: 0, quarters: [{ quarter: 3, irpj: 1500, irpj_adicional: 100.1, csll: 900, total: 2500.1 }] } as unknown as TaxYear;
  assert.equal(forecastOf("darf:2026-3:IRPJ", assessed), 1600.1);
  assert.equal(forecastOf("darf:2026-3:CSLL", assessed), 900);
  assert.equal(forecastOf("quarter:2026-3", assessed), 2500.1);
  for (const item of ["darf:2025-3:IRPJ", "darf:2026-2:CSLL", "darf:2026-08:IRRF", ""]) assert.equal(forecastOf(item, assessed), undefined);
  assert.equal(forecastOf("quarter:2026-3", undefined), undefined);
});
