import assert from "node:assert/strict";
import { test } from "node:test";
import { expenseCountsInBrl, irrfDueDate, isTaxExpense, notesAfterEdit, serviceStarted, suggestedIrrf, type Expense } from "../src/lib/types";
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

test("its DARF is due on the last weekday of the next month", () => {
  assert.equal(irrfDueDate("2026-01"), "2026-02-27");
  assert.equal(irrfDueDate("2026-12"), "2027-01-29");
  assert.equal(irrfDueDate("2026-05"), "2026-06-30");
});

test("a personal distribution loses its note only when moved to 2026 or later", () => {
  const personal = { month: "2025-10-01 12:00:00.000Z", notes: "Gastos pessoais" };
  assert.equal(notesAfterEdit(personal, "2026-01-01", personal.notes), "");
  assert.equal(notesAfterEdit(personal, "2025-12-31", personal.notes), personal.notes);
  assert.equal(notesAfterEdit({ ...personal, notes: "Lucro" }, "2026-01-01", "Lucro"), "Lucro");
});

test("taxes are told by their category, the old singular included", () => {
  for (const category of ["DARF INSS", "DARF CSLL", "DARF IRPJ", "Impostos", "IMPOSTO", " imposto "])
    assert.ok(isTaxExpense(expense("2026-01-01", { category })), category);
  for (const category of ["Internet", "Outros", "Imposto de renda PF"])
    assert.ok(!isTaxExpense(expense("2026-01-01", { category })), category);
});
