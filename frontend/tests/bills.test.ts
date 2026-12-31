import assert from "node:assert/strict";
import { test } from "node:test";
import { billsToAnnounce, monthBills } from "../src/lib/bills";
import type { CompanyData } from "../src/lib/pending";
import { checkDarfs, forecastYear, type TaxYear } from "../src/lib/taxes";
import type { Expense, ProfitDistribution, RecurringService } from "../src/lib/types";
import { LONG_AFTER } from "./helpers";

const noon = (day: string) => `${day} 12:00:00.000Z`;
const NOTHING: CompanyData = {
  transactions: [], rules: [], imports: [], expenses: [], profits: [], platforms: [], services: [], taxes: [],
};
const bill = (id: string, day: string, more: Partial<Expense> = {}): Expense => ({
  id, date: noon(day), payee: id, category: "Outros", amount: 10, scheduled: true, paid: false, ...more,
});
const service = (id: string, exp_day: number, more: Partial<RecurringService> = {}): RecurringService => ({
  id, name: id, exp_day, created: "2025-01-10 12:00:00.000Z", ...more,
});
const told = (data: Partial<CompanyData>, today: string, forecast?: TaxYear) =>
  billsToAnnounce({ ...NOTHING, ...data }, today, forecast).map((b) => `${b.key} ${b.days}`);

test("a bill is announced 3 days before and on the day, and on no other", () => {
  const expenses = [bill("curso", "2026-10-15")];
  const days = Array.from({ length: 8 }, (_, i) => `2026-10-${10 + i}`);
  assert.deepEqual(days.map((day) => told({ expenses }, day)), [[], [], ["expense:curso 3"], [], [], ["expense:curso 0"], [], []]);
  // What is due today comes first.
  assert.deepEqual(told({ expenses: [bill("later", "2026-10-18"), ...expenses] }, "2026-10-15"), ["expense:curso 0", "expense:later 3"]);
  assert.deepEqual(told({}, "2026-10-15"), []);
});

test("the days are counted across months, years, weekends and a change of the clocks", () => {
  const before = (due: string, today: string) => assert.deepEqual(told({ expenses: [bill("x", due)] }, today), ["expense:x 3"]);
  before("2026-11-02", "2026-10-30"); // Friday to Monday
  before("2026-10-17", "2026-10-14"); // a Saturday stays the due date
  before("2027-01-01", "2026-12-29");
  before("2027-03-02", "2027-02-27");
  before("2028-03-01", "2028-02-27"); // a leap year
  before("2018-11-05", "2018-11-02"); // summer time began on the 4th in São Paulo
});

test("a service is due every month, on the last day of one that is too short", () => {
  const services = [service("contador", 31), service("aluguel", 1)];
  assert.deepEqual(told({ services }, "2026-12-28"), ["service:contador 3"]);
  assert.deepEqual(told({ services }, "2026-12-29"), ["service:aluguel 3"]); // of January
  assert.deepEqual(told({ services }, "2027-02-25"), ["service:contador 3"]);
  assert.deepEqual(told({ services }, "2027-02-26"), ["service:aluguel 3"]);
  assert.deepEqual(told({ services }, "2027-02-28"), ["service:contador 0"]);
});

test("what is paid, automatic or late is left out", () => {
  const on = (data: Partial<CompanyData>) => told(data, "2026-10-15");
  assert.deepEqual(on({ expenses: [bill("paid", "2026-10-15", { paid: true })] }), []);
  assert.deepEqual(on({ expenses: [bill("plain", "2026-10-15", { scheduled: false })] }), []);
  assert.deepEqual(on({ expenses: [bill("auto", "2026-10-15", { payment_type: "auto" })] }), []);
  assert.deepEqual(on({ expenses: [bill("late", "2026-10-14")] }), []);
  assert.deepEqual(on({ expenses: [bill("dollars", "2026-10-15", { currency: "USD" })] }), ["expense:dollars 0"]);
  assert.deepEqual(on({ services: [service("auto", 15, { payment_type: "auto" })] }), []);
  // Paid earlier in the month, or only entered as "a pagar" for later.
  const services = [service("internet", 15)];
  assert.deepEqual(on({ services, expenses: [bill("e", "2026-10-02", { payee: "Internet", scheduled: false })] }), []);
  assert.deepEqual(on({ services, expenses: [bill("e", "2026-10-28", { payee: "Internet" })] }), ["service:internet 0"]);
  assert.deepEqual(on({ services, expenses: [bill("e", "2026-09-15", { payee: "Internet", scheduled: false })] }), ["service:internet 0"]);
});

// The last quarter of 2026, with R$ 5.500 of IRPJ and R$ 3.300 of CSLL, due on 2027-01-29.
const imports = [{ id: "i", platform: "p", amount_usd: 1, convert_day: noon("2026-11-10"), rate: 5, amount_brl: 114_583 }];
const ASSESSED: TaxYear = {
  year: 2026,
  year_total: 8800,
  quarters: [1, 2, 3, 4].map((quarter) => ({
    quarter, revenue: 0, live_revenue: 0, base_irpj: 0, irpj: quarter === 4 ? 5500 : 0, irpj_adicional: 0,
    csll: quarter === 4 ? 3300 : 0, total: 0, status: "forecast", due_date: "", reopened: false,
  })),
};
const tax = (id: string, day: string, amount: number, more: Partial<Expense> = {}) =>
  bill(id, day, { payee: "DARF IRPJ", category: "Imposto", amount, scheduled: false, ...more });

test("the DARFs of the quarter are announced, unless paid or entered as a pagar", () => {
  assert.equal(forecastYear("2027-01-26"), 2026);
  assert.equal(forecastYear("2026-10-27"), 2026);
  const on = (today: string, expenses: Expense[] = []) => told({ imports, expenses }, today, ASSESSED);
  assert.deepEqual(on("2027-01-26"), ["darf:2026-4:CSLL 3", "darf:2026-4:IRPJ 3"]);
  assert.deepEqual(on("2027-01-29"), ["darf:2026-4:CSLL 0", "darf:2026-4:IRPJ 0"]);
  assert.deepEqual(on("2027-01-30"), []);
  // Paid early, which only its forecast tells.
  assert.deepEqual(on("2027-01-26", [tax("t", "2027-01-20", 5500)]), ["darf:2026-4:CSLL 3"]);
  // Its expense is the bill, on the day it has.
  const listed = tax("t", "2027-01-29", 5500, { scheduled: true });
  assert.deepEqual(on("2027-01-26", [listed]), ["expense:t 3", "darf:2026-4:CSLL 3"]);
  assert.deepEqual(on("2027-01-26", [{ ...listed, paid: true }]), ["darf:2026-4:CSLL 3"]);
});

test("the IRRF of a month is announced", () => {
  const profits: ProfitDistribution[] = [{ id: "p", month: noon("2026-09-10"), amount: 60_000, irrf: 6000 }];
  assert.deepEqual(told({ profits }, "2026-10-17"), ["darf:2026-09:IRRF 3"]);
  assert.deepEqual(told({ profits }, "2026-10-20"), ["darf:2026-09:IRRF 0"]);
  const transactions = [{ id: "s", date: noon("2026-10-15"), position: 0, created: LONG_AFTER, description: "Boleto pago - Ministério da Fazenda", amount: -6000 }];
  assert.deepEqual(told({ profits, transactions }, "2026-10-17"), []);
});

test("Geral lists each bill of the month with its state", () => {
  const today = "2027-01-26";
  const data = {
    ...NOTHING,
    imports,
    services: [service("aluguel", 5), service("internet", 29)],
    expenses: [bill("curso", "2027-01-26"), bill("old", "2026-12-26"), tax("t", "2027-01-20", 5500)],
  };
  const listed = monthBills(data, checkDarfs(data, today, ASSESSED), "2027-01", today);
  assert.deepEqual(listed.map((b) => [b.key, b.date, b.paid ? "paid" : b.overdue ? "late" : "due"]), [
    ["service:aluguel", "2027-01-05", "late"],
    ["service:internet", "2027-01-29", "due"],
    ["expense:curso", "2027-01-26", "due"],
    ["darf:2026-4:CSLL", "2027-01-29", "due"],
    ["darf:2026-4:IRPJ", "2027-01-29", "paid"],
  ]);
  const late = "2027-02-01";
  const after = monthBills(data, checkDarfs(data, late, ASSESSED), "2027-01", late);
  assert.deepEqual(after.filter((b) => b.darf).map((b) => b.overdue), [true, false]);
});
