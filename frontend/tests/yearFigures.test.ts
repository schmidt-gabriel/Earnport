import assert from "node:assert/strict";
import { test } from "node:test";
import {
  averageRate,
  categoryChanges,
  categoryTotals,
  changePct,
  comparedYears,
  cumulativeInvoiced,
  invoicedToDate,
  receivedByClient,
  revenueSplit,
  usdToBring,
  yearFigures,
} from "../src/lib/yearFigures";

const nota = (convert_day: string, amount_brl: number, amount_usd = 1) => ({
  id: convert_day, platform: "p", amount_usd, rate: 1, convert_day, amount_brl,
});
const expense = (date: string, amount: number, more = {}) => ({ id: date, date, category: "Outros", amount, ...more });
const received = (client: string, pay_day: string, amount_usd: number) => ({
  id: client + pay_day, client, platform: "p", amount_usd, pay_day,
});
const on = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h);

test("a year adds up its own invoices, paid expenses in BRL and registered distributions", () => {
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

test("the cumulative line stops at the current month, and a past year has all twelve", () => {
  const imports = [nota("2025-02-10", 100), nota("2025-12-31", 50), nota("2026-01-05", 10), nota("2026-03-20", 5)];
  const none = null;
  assert.deepEqual(cumulativeInvoiced(2025, imports, on(2026, 3, 25)), [0, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 150]);
  assert.deepEqual(
    cumulativeInvoiced(2026, imports, on(2026, 3, 25)),
    [10, 10, 15, none, none, none, none, none, none, none, none, none],
  );
  // The last point of a past year is its total on the table.
  assert.equal(cumulativeInvoiced(2025, imports, on(2026, 3, 25)).at(-1), yearFigures(2025, imports).invoiced);
});

test("a year with no imports is zero, never missing", () => {
  assert.deepEqual(cumulativeInvoiced(2024, [], on(2026, 3, 25)), Array(12).fill(0));
  assert.equal(invoicedToDate(2024, [], on(2026, 3, 25)), 0);
  assert.equal(revenueSplit(2024, [], [expense("2024-01-01", 10)]), null);
  assert.equal(averageRate(2024, []), null);
});

test("around New Year the day is the local one", () => {
  const imports = [nota("2025-01-01 12:00:00.000Z", 1), nota("2025-12-31 12:00:00.000Z", 2), nota("2026-01-01 12:00:00.000Z", 4)];
  // 23:30 on Dec 31, already January in UTC when in São Paulo.
  const eve = new Date(2025, 11, 31, 23, 30);
  assert.equal(cumulativeInvoiced(2025, imports, eve).at(-1), 3);
  assert.equal(invoicedToDate(2025, imports, eve), 3);
  // 00:30 on Jan 1.
  const newYear = new Date(2026, 0, 1, 0, 30);
  assert.deepEqual(cumulativeInvoiced(2026, imports, newYear), [4, ...Array(11).fill(null)]);
  assert.equal(invoicedToDate(2026, imports, newYear), 4);
  assert.equal(invoicedToDate(2025, imports, newYear), 1);
});

test("two years compare up to the same day, that day included", () => {
  const imports = [nota("2025-03-10 12:00:00.000Z", 100), nota("2025-03-11 12:00:00.000Z", 900), nota("2026-03-10 12:00:00.000Z", 150)];
  assert.equal(invoicedToDate(2025, imports, on(2026, 3, 10)), 100);
  assert.equal(invoicedToDate(2026, imports, on(2026, 3, 10)), 150);
  // Feb 29 takes in the whole February of a common year.
  assert.equal(invoicedToDate(2027, [nota("2027-02-28", 7), nota("2027-03-01", 9)], on(2028, 2, 29)), 7);
});

test("the split adds up to 100% and counts each tax once", () => {
  const split = revenueSplit(2025, [nota("2025-01-05", 1000)], [
    expense("2025-04-30", 60, { category: "DARF IRPJ" }),
    expense("2025-04-30", 30, { category: "DARF CSLL" }),
    expense("2025-02-20", 20, { category: "DARF INSS" }),
    expense("2025-05-10", 10, { category: " impostos " }), // free text
    expense("2025-05-11", 80, { category: "Internet" }),
    expense("2025-05-12", 500, { category: "DARF IRPJ", scheduled: true }), // still due
    expense("2025-05-13", 500, { currency: "USD" as const }),
    expense("2024-05-13", 500),
  ])!;
  assert.deepEqual(split, { taxes: 12, other: 8, left: 80 });
  assert.equal(split.taxes + split.other + split.left, 100);
});

test("expenses above the revenue leave a negative remainder, not a trimmed share", () => {
  const split = revenueSplit(2025, [nota("2025-01-05", 100)], [
    expense("2025-02-01", 25, { category: "Impostos" }),
    expense("2025-02-01", 100),
  ]);
  assert.deepEqual(split, { taxes: 25, other: 100, left: -25 });
});

test("the average rate weighs each import by its dollars", () => {
  const imports = [nota("2025-01-05", 5000, 1000), nota("2025-02-05", 600, 100), nota("2024-02-05", 9, 1)];
  assert.equal(averageRate(2025, imports), 5600 / 1100);
  // No dollars, no rate: neither for the row nor for the year.
  assert.equal(averageRate(2025, [...imports, nota("2025-03-05", 999, 0)]), 5600 / 1100);
  assert.equal(averageRate(2025, [nota("2025-03-05", 999, 0)]), null);
});

test("the top clients are those of the whole range, the same in every bucket", () => {
  const rows = [
    received("a", "2024-01-01", 500), received("b", "2024-02-01", 300),
    received("c", "2024-12-31", 10), received("c", "2025-01-01", 390),
    received("d", "2024-03-01", 200), received("e", "2025-03-01", 50),
  ];
  assert.deepEqual(receivedByClient(rows, ["2023", "2024", "2025"], 3), {
    top: ["a", "c", "b"],
    hasOthers: true,
    values: [[0, 0, 0, 0], [500, 10, 300, 200], [0, 390, 0, 50]],
  });
  assert.deepEqual(receivedByClient(rows.slice(0, 2), ["2024-01", "2024-02"], 3), {
    top: ["a", "b"],
    hasOthers: false,
    values: [[500, 0], [0, 300]],
  });
  assert.deepEqual(receivedByClient([], ["2025"], 3), { top: [], hasOthers: false, values: [[]] });
});

test("only what was received in the periods ranks the clients", () => {
  const rows = [
    received("old", "2022-12-31", 9000), received("next", "2026-01-01", 9000),
    received("a", "2024-01-01", 30), received("b", "2025-01-01", 20),
  ];
  assert.deepEqual(receivedByClient(rows, ["2024", "2025"], 2), { top: ["a", "b"], hasOthers: false, values: [[30, 0], [0, 20]] });
  assert.deepEqual(receivedByClient(rows, ["2024", "2025"], 1), { top: ["a"], hasOthers: true, values: [[30, 0], [0, 20]] });
});

test("a past year compares its categories with the whole year before", () => {
  const expenses = [
    expense("2024-01-10", 100, { category: "Internet" }),
    expense("2024-12-31 12:00:00.000Z", 100, { category: "Internet" }),
    expense("2025-01-01 12:00:00.000Z", 300, { category: "Internet" }),
    expense("2025-06-01", 40, { category: "Curso" }),
    expense("2025-06-02", 999, { category: "Curso", scheduled: true }),
    expense("2025-06-03", 999, { category: "Curso", currency: "USD" as const }),
    expense("2024-06-01", 70, { category: "Viagem" }),
  ];
  assert.deepEqual(categoryChanges(2025, expenses, on(2026, 3, 1)), [
    { category: "Internet", amount: 300, previous: 200, change: 50, isNew: false },
    { category: "Curso", amount: 40, previous: 0, change: null, isNew: true },
    { category: "Viagem", amount: 0, previous: 70, change: -100, isNew: false },
  ]);
});

test("the current year compares its categories up to the same day", () => {
  const expenses = [
    expense("2025-03-10", 50, { category: "Internet" }),
    expense("2025-03-11", 500, { category: "Internet" }),
    expense("2026-03-10", 100, { category: "Internet" }),
    // Paid later last year: nothing to compare yet, and not new either.
    expense("2025-09-01", 80, { category: "Curso" }),
    expense("2026-02-01", 90, { category: "Curso" }),
  ];
  assert.deepEqual(categoryChanges(2026, expenses, on(2026, 3, 10)), [
    { category: "Internet", amount: 100, previous: 50, change: 100, isNew: false },
    { category: "Curso", amount: 90, previous: 0, change: null, isNew: false },
  ]);
});

test("with no expenses the year before nothing is new", () => {
  assert.deepEqual(categoryChanges(2023, [expense("2023-02-01", 90)], on(2026, 3, 10)), [
    { category: "Outros", amount: 90, previous: 0, change: null, isNew: false },
  ]);
});

test("the smallest categories fold into one Outros, along with the real one", () => {
  const expenses = [
    expense("2025-01-01", 50, { category: "A" }),
    expense("2025-01-02", 40, { category: "Outros" }),
    expense("2025-01-03", 30, { category: "B" }),
    expense("2025-01-04", 20, { category: "C" }),
    expense("2024-01-04", 10, { category: "C" }),
    expense("2024-01-05", 20, { category: "Outros" }),
  ];
  assert.deepEqual(categoryChanges(2025, expenses, on(2026, 3, 1), 2), [
    { category: "A", amount: 50, previous: 0, change: null, isNew: true },
    { category: "B", amount: 30, previous: 0, change: null, isNew: true },
    { category: "Outros", amount: 60, previous: 30, change: 100, isNew: false },
  ]);
});

test("category totals show Outros once, even when the real one is among the biggest", () => {
  const expenses = [
    expense("2025-01-01", 40, { category: "Outros" }),
    expense("2025-01-02", 30, { category: "A" }),
    expense("2025-02-02", 25, { category: "A" }),
    expense("2025-01-03", 30, { category: "B" }),
    expense("2025-01-04", 20, { category: "C" }),
  ];
  assert.deepEqual(categoryTotals(expenses, 2), [
    { category: "A", amount: 55 },
    { category: "B", amount: 30 },
    { category: "Outros", amount: 60 },
  ]);
  // With nothing to fold it is a category like the others, in its own place.
  assert.deepEqual(categoryTotals(expenses, 3).map((c) => c.category), ["A", "Outros", "B", "C"]);
  assert.deepEqual(categoryTotals([]), []);
});

test("a category typed in another case or with spaces is the same one, under its latest spelling", () => {
  const expenses = [
    expense("2025-02-01", 60, { category: "Internet " }),
    expense("2025-01-01", 40, { category: "internet" }),
    expense("2024-06-01", 50, { category: "INTERNET" }),
    expense("2024-07-01", 10, { category: "CURSO" }),
  ];
  assert.deepEqual(categoryChanges(2025, expenses, on(2026, 3, 1)), [
    { category: "Internet", amount: 100, previous: 50, change: 100, isNew: false },
    { category: "CURSO", amount: 0, previous: 10, change: -100, isNew: false },
  ]);
  // The order of the rows given does not matter.
  assert.deepEqual(categoryTotals([...expenses].reverse()), [
    { category: "Internet", amount: 150 },
    { category: "CURSO", amount: 10 },
  ]);
});

test("Outros in any spelling is the one the small categories fold into", () => {
  const expenses = [
    expense("2025-01-01", 90, { category: "OUTROS" }),
    expense("2025-02-01", 5, { category: " outros" }),
    expense("2025-03-01", 5, { category: "Outros" }),
    expense("2025-01-02", 50, { category: "A" }),
    expense("2025-01-03", 30, { category: "B" }),
    expense("2024-01-03", 55, { category: "outros" }),
  ];
  assert.deepEqual(categoryTotals(expenses.slice(0, 5), 1), [
    { category: "A", amount: 50 },
    { category: "Outros", amount: 130 },
  ]);
  assert.deepEqual(categoryChanges(2025, expenses, on(2026, 3, 1), 2)[0],
    { category: "Outros", amount: 100, previous: 55, change: changePct(100, 55), isNew: false });
  // None filed there: the name is ours.
  assert.deepEqual(categoryTotals(expenses.slice(3, 5), 1).map((c) => c.category), ["A", "Outros"]);
});

test("the dollars still to bring carry over from one year to the next", () => {
  const remittances = [received("a", "2025-12-20", 1000.1), received("a", "2026-01-20", 500), received("a", "2026-12-20", 300)];
  const imports = [nota("2025-12-28", 1, 400), nota("2026-02-10", 1, 700.1)];
  const expenses = [
    expense("2025-06-01", 100, { currency: "USD" as const }),
    expense("2025-06-02", 40, { currency: "USD" as const, scheduled: true }), // not paid yet
    expense("2025-06-03", 70),
  ];
  assert.equal(usdToBring(2024, remittances, imports, expenses), 0);
  assert.equal(usdToBring(2025, remittances, imports, expenses), 500.1);
  assert.equal(usdToBring(2026, remittances, imports, expenses), 600);
  assert.equal(usdToBring(2027, remittances, imports, expenses), 600); // nothing in January yet
});

test("the years compared include the ones found in the data, but not what is still to pay nor a year mistyped", () => {
  const today = on(2026, 12, 30);
  assert.deepEqual(comparedYears([], [], [], [], today), [2023, 2024, 2025, 2026]);
  const expenses = [expense("2021-05-02", 10), expense("2028-01-05", 10, { scheduled: true }), expense("0206-05-02", 10)];
  assert.deepEqual(
    comparedYears([nota("2020-12-31 12:00:00.000Z", 100)], expenses, [], [received("a", "2027-01-04", 50)], today),
    [2020, 2021, 2023, 2024, 2025, 2026, 2027],
  );
});
