import assert from "node:assert/strict";
import { test } from "node:test";
import { paidPurchases, spentByCategory, topSpent } from "../src/lib/overview";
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
