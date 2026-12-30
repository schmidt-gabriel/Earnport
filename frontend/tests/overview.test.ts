import assert from "node:assert/strict";
import { test } from "node:test";
import { cardByMonth, paidPurchases, spentByCategory, topSpent } from "../src/lib/overview";
import { bank, purchase } from "./helpers";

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

test("the card's columns are its part of the breakdown, in the month each invoice is paid", () => {
  const invoices = [
    { id: "a", month: "2026-07" }, // with a refund and an installment
    { id: "b", month: "2026-08" }, // paid at the end of the month before it
    { id: "c", month: "2026-09" }, // paid another amount
    { id: "d", month: "2026-10", paid_elsewhere: true },
    { id: "e", month: "2026-12" }, // not paid yet
  ];
  const purchases = [
    purchase("LOJA X", 120, { invoice: "a", date: "2026-06-20" }),
    purchase("LOJA X", -20, { invoice: "a", date: "2026-06-25" }),
    purchase("SUPERMERCADO SOL", 50, { invoice: "a", date: "2026-03-02", installment: 4, installments: 6 }),
    purchase("LOJA X", 80, { invoice: "b", date: "2026-07-20" }),
    purchase("LOJA X", 60, { invoice: "c", date: "2026-08-20" }),
    purchase("LOJA X", 40, { invoice: "d", date: "2026-09-20" }),
    purchase("LOJA X", 30, { invoice: "e", date: "2026-11-20" }),
  ];
  const transactions = [
    bank("2026-07-10", "PAGAMENTO DE FATURA", -150),
    bank("2026-07-30", "PAGAMENTO DE FATURA", -80),
    bank("2026-08-15", "Pix enviado para Fulano", -10),
    bank("2026-09-10", "PAGAMENTO DE FATURA", -45),
    bank("2026-10-15", "Pix enviado para Fulano", -10),
    bank("2026-11-15", "Pix enviado para Fulano", -10),
    bank("2026-12-01", "Pix enviado para Fulano", -10),
  ];
  const months = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
  const paid = paidPurchases(transactions, invoices, purchases);
  const states = ["complete", "complete", "complete", "complete", "missing", "open"] as const;
  const periods = months.map((month, i) => ({ month, state: states[i], whole: false, lastDay: "" }));
  const columns = cardByMonth(months, transactions, NO_RULES, NO_RULES, paid, invoices, periods);
  assert.deepEqual(columns.map((c) => [c.card, c.payment, c.missing]), [
    [230, 0, ""],
    [0, 0, "Sem pagamento na conta"],
    [0, 45, ""],
    [0, 0, "Paga de outra forma"],
    [0, 0, "Fatura não importada"],
    [0, 0, "Fatura em aberto"],
  ]);
  for (const { month, card } of columns) {
    const groups = spentByCategory(transactions.filter((t) => t.date.startsWith(month)), NO_RULES, NO_RULES, paid);
    assert.equal(card, groups.reduce((s, g) => s + g.card, 0));
  }
  // And a whole year is the sum of its months.
  const year = spentByCategory(transactions, NO_RULES, NO_RULES, paid);
  assert.equal(columns.reduce((s, c) => s + c.card, 0), year.reduce((s, g) => s + g.card, 0));
});
