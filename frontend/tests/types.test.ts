import assert from "node:assert/strict";
import { test } from "node:test";
import {
  duePayments,
  expenseLabel,
  expenseCategories,
  expenseCountsInBrl,
  irrfApplies,
  irrfDivergences,
  irrfDiverges,
  irrfDueDate,
  irrfShare,
  irrfShares,
  isTaxExpense,
  notesAfterEdit,
  overduePayments,
  servicesToPay,
  paymentDate,
  serviceStarted,
  suggestedIrrf,
  type Expense,
  type ProfitDistribution,
} from "../src/lib/types";
import { importedAt } from "./helpers";

const expense = (date: string, more: Partial<Expense> = {}): Expense => ({ id: date, date, category: "Internet", amount: 1, ...more });

test("a service is due from when it was added, or from its first expense", () => {
  const service = { id: "s", name: "Internet Sol", exp_day: 5, created: "2026-05-15 12:00:00.000Z" };
  assert.ok(!serviceStarted(service, [], "2026-04"));
  assert.ok(serviceStarted(service, [], "2026-05"));
  const expenses = [expense("2026-02-05", { payee: " internet sol " })];
  assert.ok(serviceStarted(service, expenses, "2026-02"));
  assert.ok(!serviceStarted(service, expenses, "2026-01"));
});

test("the month a service was added is the local one, up to the last night", () => {
  const added = (created?: string) => ({ id: "s", name: "Internet Sol", exp_day: 5, created });
  const lastNight = added(importedAt("2026-05-31 22:00"));
  assert.ok(serviceStarted(lastNight, [], "2026-05"));
  assert.ok(!serviceStarted(lastNight, [], "2026-04"));
  assert.ok(!serviceStarted(added(importedAt("2026-06-01 00:00")), [], "2026-05"));
  assert.ok(serviceStarted(added(""), [], "2026-04"));
  assert.ok(serviceStarted(added(), [], "2026-04"));

  // 22:00 in São Paulo as PocketBase stores it, whatever zone the tests run in.
  const zone = process.env.TZ;
  process.env.TZ = "America/Sao_Paulo";
  try {
    assert.ok(serviceStarted(added("2026-06-01 01:00:00.000Z"), [], "2026-05"));
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});

test("an expense counts in BRL once paid, never in USD", () => {
  assert.ok(expenseCountsInBrl(expense("2026-10-01")));
  assert.ok(!expenseCountsInBrl(expense("2026-10-01", { scheduled: true })));
  assert.ok(expenseCountsInBrl(expense("2026-10-01", { scheduled: true, paid: true })));
  assert.ok(!expenseCountsInBrl(expense("2026-10-01", { currency: "USD" })));
});

test("the IRRF takes the whole month above the limit, from 2026 on", () => {
  assert.equal(suggestedIrrf(50_000, 2026), 0);
  assert.equal(suggestedIrrf(60_000, 2026), 6000);
  assert.equal(suggestedIrrf(60_000, 2025), 0);
});

test("its DARF is due by the 20th of the next month, or the business day before", () => {
  const cases = {
    "2026-01": "2026-02-20",
    "2026-03": "2026-04-20",
    "2026-05": "2026-06-19", // Saturday
    "2026-08": "2026-09-18", // Sunday
    "2026-10": "2026-11-19", // Nov 20th
    "2026-11": "2026-12-18", // Sunday
    "2026-12": "2027-01-20", // the next year
    "2028-10": "2028-11-17", // Nov 20th on a Monday
    "2030-03": "2030-04-18", // Saturday after Good Friday
    "2030-05": "2030-06-19", // Corpus Christi
    "2034-01": "2034-02-17", // Carnival Monday
    "2080-01": "2080-02-16", // Carnival Tuesday
  };
  for (const [month, due] of Object.entries(cases)) assert.equal(irrfDueDate(month), due, month);
});

test("a personal distribution loses its note only when moved to 2026 or later", () => {
  const personal = { month: "2025-10-01 12:00:00.000Z", notes: "Gastos pessoais" };
  assert.equal(notesAfterEdit(personal, "2026-01-01", personal.notes), "");
  assert.equal(notesAfterEdit(personal, "2025-12-31", personal.notes), personal.notes);
  assert.equal(notesAfterEdit({ ...personal, notes: "Lucro" }, "2026-01-01", "Lucro"), "Lucro");
});

test("taxes are told by their category, the names of older records included", () => {
  for (const category of ["DARF INSS", "DARF CSLL", "DARF IRPJ", "Impostos", "IMPOSTO", " imposto "])
    assert.ok(isTaxExpense(expense("2026-01-01", { category })), category);
  for (const category of ["Internet", "Outros", "Imposto de renda PF"])
    assert.ok(!isTaxExpense(expense("2026-01-01", { category })), category);
});

test("the forms suggest one name for taxes and leave the other categories in use as they are", () => {
  const known = expenseCategories([]);
  assert.deepEqual(known.filter((category) => isTaxExpense(expense("2026-01-01", { category }))), ["Imposto"]);
  assert.deepEqual(
    expenseCategories(["Imposto", "IMPOSTO", " impostos ", "DARF INSS", "Coworking", "INTERNET", undefined]),
    [...known, "Coworking", "INTERNET", undefined],
  );
});

const TODAY = "2026-10-15";
const service = (name: string, exp_day: number) => ({ id: name, name, exp_day, created: "2026-08-20 12:00:00.000Z" });
const SERVICES = [service("Aluguel", 5), service("Internet Sol", 15), service("Contador", 31)];
const due = (period: string, expenses: Expense[] = [], services = SERVICES) =>
  duePayments(services, expenses, period, TODAY).map((d) => [
    d.service?.name ?? d.expense?.id,
    d.date,
    d.paid ? "paid" : d.overdue ? "overdue" : "due",
  ]);

test("a payment is late from the day after it was due", () => {
  assert.deepEqual(due("2026-10"), [
    ["Aluguel", "2026-10-05", "overdue"],
    ["Internet Sol", "2026-10-15", "due"],
    ["Contador", "2026-10-31", "due"],
  ]);
  assert.ok(due("2026-09").every(([, , state]) => state === "overdue"));
  assert.ok(due("2026-11").every(([, , state]) => state === "due"));
});

test("a service to pay starts the expense that settles it, until the month has one", () => {
  const services = [
    { ...service("Contador", 31), default_amount: 90, category: " Contabilidade ", payment_type: "auto" as const },
    service("Aluguel", 5),
  ];
  const toPay = (period: string, expenses: Expense[] = []) => servicesToPay(services, expenses, period, TODAY);
  assert.deepEqual(toPay("2026-09"), [
    { key: "Aluguel", date: "2026-09-05", overdue: true, payee: "Aluguel", category: "Aluguel", notes: "", amount: 0, payment_type: "manual" },
    { key: "Contador", date: "2026-09-30", overdue: true, payee: "Contador", category: "Contabilidade", notes: "", amount: 90, payment_type: "auto" },
  ]);
  const paid = expense("2026-09-06", { payee: "aluguel", paid: true });
  assert.deepEqual(toPay("2026-09", [paid]).map((s) => s.key), ["Contador"]);
  assert.deepEqual(toPay("2026", [paid]).map((s) => s.date), ["2026-10-05", "2026-10-31"]);
  assert.deepEqual(toPay("2025"), []);
});

test("a service is not late for what was due before the day it was added", () => {
  const late = (exp_day: number, created: string) =>
    overduePayments([{ id: "s", name: "Curso", exp_day, created }], [], "2026-10-15").map((d) => d.date);
  const added = importedAt("2026-08-20 12:00");
  assert.deepEqual(late(5, added), ["2026-09-05", "2026-10-05"]);
  assert.deepEqual(late(19, added), ["2026-09-19"]);
  assert.deepEqual(late(20, added), ["2026-08-20", "2026-09-20"]);
  assert.deepEqual(late(21, added), ["2026-08-21", "2026-09-21"]);
  // Added on the local day, whatever the date in UTC.
  assert.deepEqual(late(20, importedAt("2026-08-20 23:30")), ["2026-08-20", "2026-09-20"]);
  assert.deepEqual(late(20, importedAt("2026-08-21 00:30")), ["2026-09-20"]);
  assert.deepEqual(late(31, importedAt("2026-08-31 23:30")), ["2026-08-31", "2026-09-30"]);
  // 01:30 UTC on the 21st is still the 20th in São Paulo.
  const west = new Date("2026-08-21T01:30:00Z").getDate() === 20;
  assert.deepEqual(late(20, "2026-08-21 01:30:00.000Z"), [...(west ? ["2026-08-20"] : []), "2026-09-20"]);
});

test("a service due on a day its month does not have is due on the last one", () => {
  const on = (exp_day: number, month: string) => due(month, [], [service("Contador", exp_day)])[0][1];
  assert.equal(on(31, "2026-09"), "2026-09-30");
  assert.equal(on(30, "2027-02"), "2027-02-28");
  assert.equal(on(29, "2028-02"), "2028-02-29");
  assert.equal(on(31, "2026-12"), "2026-12-31");
  assert.equal(on(5, "2026-12"), "2026-12-05");
});

test("a payment is registered today, or in its own month once that is past", () => {
  const on = (due: string) => paymentDate(due, "2026-10-15");
  assert.equal(on("2026-10-05"), "2026-10-15");
  assert.equal(on("2026-10-28"), "2026-10-15");
  assert.equal(on("2026-11-05"), "2026-10-15");
  assert.equal(on("2026-09-05"), "2026-09-05");
  assert.equal(on("2025-12-31"), "2025-12-31");
});

test("a service is paid by its expense of that month, once that one is paid", () => {
  const aluguel = (more: Partial<Expense>) => due("2026-10", [expense("2026-10-09", { payee: "aluguel", ...more })], [SERVICES[0]])[0][2];
  assert.equal(aluguel({}), "paid");
  assert.equal(aluguel({ scheduled: true }), "overdue");
  assert.equal(aluguel({ date: "2026-09-09" }), "overdue");
});

test("scheduled expenses are found in any month, services only in the current one", () => {
  const expenses = [
    expense("2025-12-10 12:00:00.000Z", { scheduled: true }),
    expense("2026-02-10 12:00:00.000Z", { scheduled: true, paid: true }),
    expense("2026-03-10 12:00:00.000Z"), // a regular one was never due
    expense("2026-10-15 12:00:00.000Z", { scheduled: true }),
  ];
  const [old, settled, , now] = expenses.map((e) => e.id);
  const inOctober = due("2026-10");
  assert.deepEqual(due("", expenses), [
    ...inOctober,
    [old, "2025-12-10", "overdue"],
    [settled, "2026-02-10", "paid"],
    [now, "2026-10-15", "due"],
  ]);
  assert.deepEqual(due("2026", expenses), [
    ...inOctober,
    [settled, "2026-02-10", "paid"],
    [now, "2026-10-15", "due"],
  ]);
  assert.deepEqual(due("2025", expenses), [[old, "2025-12-10", "overdue"]]);
});

const profit = (id: string, month: string, amount: number, irrf?: number): ProfitDistribution => ({ id, month, amount, irrf });

test("each distribution owes its share of the month's IRRF", () => {
  const stored = [profit("a", "2026-10-05", 40_000), profit("b", "2026-11-05", 90_000)];
  assert.equal(irrfShare("2026-10-20", 20_000, stored), 2000); // new, over the limit with "a"
  assert.equal(irrfShare("2026-10-05", 40_000, stored, "a"), 0); // itself is not another
  assert.equal(irrfShare("2025-10-20", 90_000, stored), 0);
  assert.equal(irrfShare("", 90_000, stored), 0);
  assert.equal(irrfShare("2026-10-20", 0, stored), 0);
});

test("the shares of a month always add up to its DARF, the last one taking what is left", () => {
  const thirds = ["2026-10-20", "2026-10-05", "2026-10-05"].map((day, i) => profit(`d${i}`, `${day} 12:00:00.000Z`, 20_000.01));
  const shares = irrfShares(thirds);
  assert.deepEqual([shares.get("d1"), shares.get("d2"), shares.get("d0")], [2000, 2000, 2000]);
  const uneven = [profit("a", "2026-10-01", 33_333.33), profit("b", "2026-10-02", 33_333.33), profit("c", "2026-10-03", 33_333.38)];
  assert.deepEqual([...irrfShares(uneven).values()], [3333.33, 3333.33, 3333.34]);
  const total = [...irrfShares(uneven).values()].reduce((s, v) => s + Math.round(v * 100), 0);
  assert.equal(total, 1_000_000); // R$ 10.000,00
  // The form asks for one, new or stored, and gets the same.
  assert.equal(irrfShare("2026-10-03", 33_333.38, uneven.slice(0, 2)), 3333.34);
  assert.equal(irrfShare("2026-10-03", 33_333.38, uneven, "c"), 3333.34);
  assert.deepEqual([...irrfShares([profit("a", "2026-10-01", 100)]).values()], [0]);
  assert.equal(irrfShares([]).size, 0);
});

test("a cent of rounding between the records of a month is not a divergence", () => {
  const stored = (last: number) =>
    [profit("a", "2026-10-01", 33_333.33, 3333.33), profit("b", "2026-10-02", 33_333.33, 3333.33), profit("c", "2026-10-03", 33_333.38, last)];
  assert.deepEqual(irrfDivergences(stored(3333.33)), []);
  assert.deepEqual(irrfDivergences(stored(3333.3)).map((x) => [x.distribution.id, x.expected]), [["c", 3333.34]]);
  assert.equal(irrfDivergences([profit("a", "2026-10-01", 60_000, 5999.99)]).length, 1);
});

test("a stored IRRF that is not its share is told, whatever the year", () => {
  const distributions = [
    profit("right", "2026-10-05", 40_000, 4000),
    profit("missing", "2026-10-20", 20_000),
    profit("exempt", "2026-11-05", 30_000, 3000),
    profit("next", "2027-01-05", 60_000, 5999.98),
    profit("before", "2025-10-05", 90_000, 9000), // no such tax then
  ];
  assert.deepEqual(
    irrfDivergences(distributions).map((x) => [x.distribution.id, x.expected]),
    [["missing", 2000], ["exempt", 0], ["next", 6000]],
  );
  assert.ok(!irrfDiverges(6000, 6000.004, 2026));
  assert.ok(irrfDiverges(6000, 6000.02, 2026));
  assert.ok(!irrfDiverges(6000, 0, 2025));
});

test("a month above the limit is not exempt because nothing was stored", () => {
  assert.ok(irrfApplies(60_000, 0, 2026));
  assert.ok(irrfApplies(60_000, 6000, 2026));
  assert.ok(irrfApplies(30_000, 3000, 2026)); // withheld all the same
  assert.ok(!irrfApplies(50_000, 0, 2026));
  assert.ok(!irrfApplies(0, 0, 2026));
  assert.ok(!irrfApplies(90_000, 9000, 2025));
});

test("an expense goes by its payee, then its note, then its category", () => {
  const label = (more: Partial<Expense>) => expenseLabel(expense("2026-10-01", more));
  assert.equal(label({ payee: "Provedor Sol", notes: "Fibra" }), "Provedor Sol");
  assert.equal(label({ payee: " ", notes: "Fibra" }), "Fibra");
  assert.equal(label({ notes: "  " }), "Internet");
});

test("a paid service tells what was paid, not its usual amount", () => {
  const service = { id: "s", name: "Internet", exp_day: 5, default_amount: 100, created: "2026-01-01 12:00:00.000Z" };
  const settled = (...list: Expense[]) => duePayments([service], list, "2026-10", "2026-10-15")[0].settled;
  assert.equal(settled(), undefined);
  assert.deepEqual(settled(expense("2026-10-04", { payee: "Internet", amount: 119.9 })), { amount: 119.9, usd: false });
  // Another payment under the same category is not part of the service's.
  assert.deepEqual(settled(expense("2026-10-04", { payee: "Internet", amount: 119.9 }), expense("2026-10-09", { payee: "Outra", amount: 30 })), { amount: 119.9, usd: false });
  assert.deepEqual(settled(expense("2026-10-04", { amount: 10.1 }), expense("2026-10-09", { amount: 0.2 })), { amount: 10.3, usd: false });
  assert.deepEqual(settled(expense("2026-10-04", { currency: "USD", amount: 20 })), { amount: 20, usd: true });
});
