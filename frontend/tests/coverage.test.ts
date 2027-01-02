import assert from "node:assert/strict";
import { test } from "node:test";
import {
  alertDeadline,
  alertImport,
  alertSource,
  alertText,
  closingDate,
  invoiceAlerts,
  invoicePeriods,
  statementAlerts,
  statementPeriods,
  wholeMonths,
  type CardDays,
} from "../src/lib/coverage";
import { bank, importedAt, purchase } from "./helpers";

const states = (rows: ReturnType<typeof bank>[], today: string) =>
  statementPeriods(rows, today).map((p) => `${p.month} ${p.state}${p.whole ? " whole" : ""}`);
const alerts = (rows: ReturnType<typeof bank>[], today: string) =>
  statementAlerts(statementPeriods(rows, today), today, "pf").map((a) => [a.month, a.state, a.download]);

test("a past month with nothing stored is missing, across the year boundary", () => {
  const rows = [bank("2026-11-01", "A", -1), bank("2027-01-05", "A", -1)];
  assert.deepEqual(states(rows, "2027-01-10"), ["2026-11 complete whole", "2026-12 missing", "2027-01 open"]);
});

test("the bank exports 90 days: whole, then only the end, then nothing", () => {
  const rows = [bank("2026-11-01", "A", -1), bank("2027-01-05", "A", -1)];
  const december = (today: string) => alerts(rows, today).find(([month]) => month === "2026-12")?.[2];
  assert.equal(december("2027-01-10"), "2027-03-01");
  assert.equal(december("2027-03-01"), "2027-03-01");
  assert.equal(december("2027-03-02"), "part");
  assert.equal(december("2027-03-31"), "part");
  assert.equal(december("2027-04-01"), "gone");
});

test("a month imported before it ended is partial until imported again or followed by another", () => {
  const november = (created: string) => [bank("2026-10-01", "A", -1), bank("2026-11-18", "A", -1, { created })];
  assert.equal(states(november(importedAt("2026-11-18 12:00")), "2026-12-05")[1], "2026-11 partial");
  assert.equal(states(november(importedAt("2026-11-30 23:59")), "2026-12-05")[1], "2026-11 partial");
  assert.equal(states(november(importedAt("2026-12-01 00:00")), "2026-12-05")[1], "2026-11 complete whole");
  const later = [...november(importedAt("2026-11-18 12:00")), bank("2026-12-02", "A", -1)];
  assert.equal(states(later, "2026-12-05")[1], "2026-11 complete whole");
});

test("the import time is UTC and is compared as a local day", () => {
  const before = process.env.TZ;
  process.env.TZ = "America/Sao_Paulo";
  try {
    const november = (created: string) => [bank("2026-11-01", "A", -1), bank("2026-11-18", "A", -1, { created })];
    const rows = (created: string) => november(created).map((r) => ({ ...r, created }));
    assert.equal(states(rows("2026-12-01 02:59:00.000Z"), "2026-12-05")[0], "2026-11 partial");
    assert.equal(states(rows("2026-12-01 03:00:00.000Z"), "2026-12-05")[0], "2026-11 complete whole");
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test("a first month that starts after day 1 is never averaged", () => {
  assert.deepEqual(states([bank("2026-10-02", "A", -1)], "2026-11-05"), ["2026-10 complete", "2026-11 open"]);
  assert.deepEqual(wholeMonths(statementPeriods([bank("2026-10-02", "A", -1)], "2026-11-05")), []);
});

test("the current month only alerts while it has nothing", () => {
  const october = bank("2026-10-01", "A", -1);
  assert.deepEqual(alerts([october], "2026-11-25"), [["2026-11", "open", undefined]]);
  assert.deepEqual(alerts([october, bank("2026-11-18", "A", -1)], "2026-11-25"), []);
  assert.deepEqual(statementPeriods([], "2026-11-25"), []);
});

test("a notice says what is missing, of which account or card, until when and where to import it", () => {
  const today = "2027-01-02";
  const told = (list: ReturnType<typeof statementAlerts>) =>
    list.map((a) => [alertText(a, today), alertSource(a), alertDeadline(a), alertImport(a)]);
  const rows = [
    bank("2026-07-05", "A", -1),
    bank("2026-12-29", "A", -1, { created: importedAt("2026-12-29 12:00") }),
  ];
  const periods = statementPeriods(rows, today);
  const of = (side: "pj" | "pf") => told(statementAlerts(periods, today, side));
  const conta = ["Conta CPF", "/pf/conta?new=1"];
  assert.deepEqual(of("pf"), [
    ["Extrato de agosto/2026 não importado", conta[0], "O banco não exporta mais", conta[1]],
    ["Extrato de setembro/2026 não importado", conta[0], "O banco não exporta mais", conta[1]],
    ["Extrato de outubro/2026 não importado", conta[0], "O banco só tem uma parte", conta[1]],
    ["Extrato de novembro/2026 não importado", conta[0], "Prazo para baixar: 30/01", conta[1]],
    ["Extrato de dezembro/2026 só até 29/12", conta[0], "Prazo para baixar: 29/03", conta[1]],
    ["Extrato de janeiro ainda não importado", conta[0], "", conta[1]],
  ]);
  // The company's bank has no such limit.
  assert.deepEqual(of("pj")[4], ["Extrato de dezembro/2026 só até 29/12", "Conta CNPJ", "", "/pj/conta?new=1"]);
  const period = (month: string, state: "missing" | "partial") => ({ month, state, whole: false, lastDay: "" });
  assert.deepEqual(told(invoiceAlerts([period("2026-12", "partial"), period("2027-01", "missing")])), [
    ["Fatura de dezembro/2026 importada antes de fechar", "Cartão CPF", "", "/pf/cartao?new=1"],
    ["Fatura de janeiro não importada", "Cartão CPF", "", "/pf/cartao?new=1"],
  ]);
});

const days = (card_closing_day: number, card_due_day: number): CardDays => ({ card_closing_day, card_due_day });

test("the closing date falls in the month before unless the card closes before it is due", () => {
  assert.equal(closingDate("2027-01", days(25, 5)), "2026-12-25");
  assert.equal(closingDate("2027-01", days(5, 15)), "2027-01-05");
  assert.equal(closingDate("2027-01", days(10, 10)), "2026-12-10");
  assert.equal(closingDate("2027-03", days(31, 10)), "2027-02-28");
  assert.equal(closingDate("2028-03", days(31, 10)), "2028-02-29");
  assert.equal(closingDate("2027-01", days(0, 10)), "");
  assert.equal(closingDate("2027-01", {}), "");
});

const invoices = (stored: Record<string, string>, cardDays: CardDays, today: string) =>
  invoicePeriods(
    Object.keys(stored).map((month) => ({ id: month, month })),
    Object.entries(stored).map(([invoice, created]) => purchase("A", 1, { invoice, created: importedAt(created) })),
    cardDays,
    today,
  );
const describe = (periods: ReturnType<typeof invoices>) => periods.map((p) => `${p.month} ${p.state}`);

test("an invoice is due once its closing day has passed", () => {
  const stored = { "2026-11": "2026-10-26 12:00", "2026-12": "2026-11-26 12:00" };
  assert.deepEqual(describe(invoices(stored, days(25, 5), "2026-12-25")), ["2026-11 complete", "2026-12 complete"]);
  assert.equal(describe(invoices(stored, days(25, 5), "2026-12-26")).at(-1), "2027-01 missing");
});

test("an invoice imported up to its closing day is partial, and open before it", () => {
  const imported = (created: string, today: string) => describe(invoices({ "2026-12": created }, days(25, 5), today))[0];
  assert.equal(imported("2026-11-25 23:59", "2026-12-01"), "2026-12 partial");
  assert.equal(imported("2026-11-26 00:00", "2026-12-01"), "2026-12 complete");
  assert.equal(imported("2026-11-20 12:00", "2026-11-25"), "2026-12 open");
});

test("without the card days only a missing invoice is told", () => {
  const stored = { "2026-10": "2026-09-10 12:00", "2026-12": "2026-11-10 12:00", "2027-01": "2026-12-10 12:00" };
  const periods = invoices(stored, days(0, 5), "2026-12-23");
  assert.deepEqual(describe(periods), ["2026-10 complete", "2026-11 missing", "2026-12 complete", "2027-01 open"]);
  assert.deepEqual(invoiceAlerts(periods).map((a) => a.month), ["2026-11"]);
});
