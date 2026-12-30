import assert from "node:assert/strict";
import { test } from "node:test";
import { cardByMonth, cardGap, monthlyAverage, paidPurchases, spentByCategory, topSpent } from "../src/lib/overview";
import { cardBills, type AccountTransaction } from "../src/lib/account";
import type { CardInvoice, CardTransaction } from "../src/lib/card";
import { invoicePeriods, statementPeriods } from "../src/lib/coverage";
import { bank, importedAt, purchase } from "./helpers";

const NO_RULES = new Map<string, string>();
const invoice = { id: "i1", month: "2026-11" };
const bought = [
  purchase("SUPERMERCADO SOL LTDA", 70, { invoice: "i1", date: "2026-10-03" }),
  purchase("LOJA X", 30, { invoice: "i1", date: "2026-10-04" }),
];
const spentWith = (paid: number) => {
  const transactions = [
    bank("2026-10-05", "Pix enviado para Supermercado Sol", -50),
    bank("2026-10-28", "PAGAMENTO DE FATURA", -paid),
  ];
  return spentByCategory(transactions, NO_RULES, NO_RULES, paidPurchases(transactions, [invoice], bought));
};
const show = (groups: ReturnType<typeof spentWith>) => groups.map((g) => [g.category, g.total, g.account, g.card]);

test("a paid invoice is split into its purchases, never counted twice", () => {
  assert.deepEqual(show(spentWith(100)), [["Mercado", 120, 50, 70], ["Não identificado", 30, 0, 30]]);
});

test("a payment of another amount stays as one line, so the total is what left the account", () => {
  assert.deepEqual(show(spentWith(90)), [["Cartão", 90, 90, 0], ["Mercado", 50, 50, 0]]);
});

test("the purchases of an invoice with no payment do not count", () => {
  const transactions = [bank("2026-10-05", "Pix enviado para Fulano", -50)];
  assert.equal(paidPurchases(transactions, [invoice], bought).size, 0);
});

test("the top spending joins the account and the card under one name", () => {
  const [first] = topSpent(spentWith(100));
  assert.deepEqual([first.name, first.total, first.rows.map((r) => r.source)], ["Supermercado Sol", 120, ["card", "account"]]);
});

const AFTER_CLOSING = importedAt("2026-12-06 10:00");
// The card's columns of `months`, closing on the 3rd and due on the 10th, with the
// coverage the page has on `today`.
const columnsOf = (
  months: string[],
  transactions: AccountTransaction[],
  invoices: CardInvoice[],
  purchases: CardTransaction[],
  today: string,
) => {
  const paid = paidPurchases(transactions, invoices, purchases);
  const { bills } = cardBills(transactions, invoices, purchases);
  const periods = invoicePeriods(invoices, purchases, { card_closing_day: 3, card_due_day: 10 }, today);
  const covered = { from: transactions[0].date, to: transactions.at(-1)!.date, today, dueDay: 10 };
  const columns = cardByMonth(months, transactions, NO_RULES, NO_RULES, paid, (m) => cardGap(m, bills, periods, covered));
  // Each one is the card's part of the breakdown of its month.
  for (const { month, card, payment } of columns) {
    const groups = spentByCategory(transactions.filter((t) => t.date.startsWith(month)), NO_RULES, NO_RULES, paid);
    assert.equal(card, groups.reduce((s, g) => s + g.card, 0));
    assert.equal(payment, groups.find((g) => g.category === "Cartão")?.total ?? 0);
  }
  return columns.map((c) => [c.month, c.card, c.payment, c.missing]);
};

test("the card's columns are its part of the breakdown, and an empty one says why", () => {
  const invoices = [
    { id: "a", month: "2026-05" }, // with a refund and an installment
    { id: "b", month: "2026-06" }, // paid at the end of the month before it
    { id: "c", month: "2026-07" }, // paid another amount
    { id: "d", month: "2026-08", paid_elsewhere: true },
    // September was never imported.
    { id: "f", month: "2026-10" }, // refunds took all of it
    { id: "g", month: "2026-11" }, // never paid
    { id: "h", month: "2026-12" }, // closed, due on the 10th
  ];
  const purchases = [
    purchase("LOJA X", 120, { invoice: "a" }),
    purchase("LOJA X", -20, { invoice: "a" }),
    purchase("SUPERMERCADO SOL", 50, { invoice: "a", installment: 4, installments: 6 }),
    purchase("LOJA X", 80, { invoice: "b" }),
    purchase("LOJA X", 60, { invoice: "c" }),
    purchase("LOJA X", 40, { invoice: "d" }),
    purchase("LOJA X", 25, { invoice: "f" }),
    purchase("LOJA X", -25, { invoice: "f" }),
    purchase("LOJA X", 30, { invoice: "g" }),
    purchase("LOJA X", 35, { invoice: "h", created: AFTER_CLOSING }),
  ];
  const transactions = [
    bank("2026-04-15", "Pix enviado para Fulano", -10),
    bank("2026-05-08", "PAGAMENTO DE FATURA", -150),
    bank("2026-05-29", "PAGAMENTO DE FATURA", -80),
    bank("2026-07-10", "PAGAMENTO DE FATURA", -45),
    bank("2026-12-01", "Pix enviado para Fulano", -10),
  ];
  const months = ["04", "05", "06", "07", "08", "09", "10", "11", "12"].map((m) => `2026-${m}`);
  assert.deepEqual(columnsOf(months, transactions, invoices, purchases, "2026-12-07"), [
    ["2026-04", 0, 0, "Sem fatura"],
    ["2026-05", 230, 0, ""],
    ["2026-06", 0, 0, "Paga em Mai/26"],
    ["2026-07", 0, 45, ""],
    ["2026-08", 0, 0, "Paga de outra forma"],
    ["2026-09", 0, 0, "Fatura não importada"],
    ["2026-10", 0, 0, "Sem valor a pagar"],
    ["2026-11", 0, 0, "Sem pagamento na conta"],
    ["2026-12", 0, 0, "A vencer"],
  ]);
  // Past the due day, a statement that stops before it cannot tell.
  assert.deepEqual(columnsOf(["2026-12"], transactions, invoices, purchases, "2026-12-20"), [["2026-12", 0, 0, "Extrato incompleto"]]);
  // Before the closing day the invoice is still open, stored or not.
  for (const stored of [invoices, invoices.slice(0, -1)]) {
    assert.deepEqual(columnsOf(["2026-12"], transactions, stored, purchases, "2026-12-02"), [["2026-12", 0, 0, "Fatura em aberto"]]);
  }
  assert.deepEqual(columnsOf(["2026-12"], transactions, [], [], "2026-12-07"), [["2026-12", 0, 0, "Sem fatura"]]);
});

test("two invoices of the same total paid at the same moment are both split", () => {
  const invoices = [{ id: "a", month: "2026-10" }, { id: "b", month: "2026-11" }];
  const purchases = [purchase("LOJA X", 90, { invoice: "a" }), purchase("SUPERMERCADO SOL", 90, { invoice: "b" })];
  const transactions = [
    // Not a card payment, though of the same amount and moment.
    bank("2026-10-08", "Pix enviado para Fulano", -90),
    bank("2026-10-08", "PAGAMENTO DE FATURA", -90),
    bank("2026-10-08", "PAGAMENTO DE FATURA", -90),
  ];
  assert.deepEqual(columnsOf(["2026-10"], transactions, invoices, purchases, "2026-12-07"), [["2026-10", 180, 0, ""]]);
  const groups = spentByCategory(transactions, NO_RULES, NO_RULES, paidPurchases(transactions, invoices, purchases));
  // As much as left the account.
  assert.equal(groups.reduce((s, g) => s + g.total, 0), 270);
});

const TODAY = "2026-12-20";
// What each month added up to; the months left out have no statement.
const averageOf = (period: string, totals: Record<string, number>) => {
  const rows = Object.keys(totals).sort().map((m) => bank(`${m}-01`, "Pix enviado para Fulano", -1));
  return monthlyAverage(period, statementPeriods(rows, TODAY), (m) => totals[m]);
};

test("a month is compared with the average of the ones before it", () => {
  const totals = { "2026-07": 100, "2026-08": 200, "2026-09": 300, "2026-10": 250, "2026-11": 999 };
  assert.deepEqual(averageOf("2026-10", totals), { average: 200, months: 3, change: 0.25, soFar: false });
});

test("only the latest 12 months before it count, skipping those without a statement", () => {
  const totals: Record<string, number> = { "2025-01": 5000, "2025-02": 5000 };
  for (const m of ["2025-08", "2025-09", "2025-10", "2025-11", "2025-12"]) totals[m] = 100;
  // March 2026 was never imported.
  for (const m of ["2026-01", "2026-02", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08"]) totals[m] = 220;
  const result = averageOf("2026-09", { ...totals, "2026-09": 85 });
  assert.equal(result?.months, 12);
  assert.equal(result?.average, 170);
  assert.equal(result?.change, -0.5);
});

test("the month in progress is compared as such and never averaged", () => {
  const totals = { "2026-10": 100, "2026-11": 300, "2026-12": 50 };
  assert.deepEqual(averageOf("2026-12", totals), { average: 200, months: 2, change: -0.75, soFar: true });
  assert.deepEqual(averageOf("2026", totals), { average: 200, months: 2, change: null, soFar: false });
});

test("a whole year averages its own months, with nothing to compare", () => {
  const totals = { "2025-11": 10, "2025-12": 30, "2026-01": 100, "2026-03": 200 };
  assert.deepEqual(averageOf("2025", totals), { average: 20, months: 2, change: null, soFar: false });
  assert.deepEqual(averageOf("2026", totals), { average: 150, months: 2, change: null, soFar: false });
});

test("no average of fewer than two months", () => {
  const totals = { "2026-10": 100, "2026-11": 300 };
  assert.equal(averageOf("2026-10", totals), null);
  assert.equal(averageOf("2026-11", totals), null);
  assert.equal(averageOf("2025", totals), null);
});

test("a month imported halfway is neither averaged nor compared", () => {
  const rows = ["2026-08-01", "2026-09-01", "2026-10-01"].map((d) => bank(d, "Pix enviado para Fulano", -1));
  rows.push(bank("2026-11-01", "Pix enviado para Fulano", -1, { created: importedAt("2026-11-10 10:00") }));
  const statement = statementPeriods(rows, TODAY);
  const ten = () => 10;
  assert.equal(monthlyAverage("2026-11", statement, ten)?.change, null);
  assert.equal(monthlyAverage("2026", statement, ten)?.months, 3);
});
