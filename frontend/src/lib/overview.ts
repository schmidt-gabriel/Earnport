// Pessoa Física overview: bank statement and card put together. Pure, no React/IO.
import {
  CARD_BILL,
  accountCategoryOf,
  cents,
  matchCardBills,
  partyOf,
  sideOf,
  type AccountTransaction,
} from "./account";
import { byPayee, categoryOf, type CardInvoice, type CardTransaction } from "./card";
import type { Period } from "./coverage";

export interface SpentRow {
  id: string;
  date: string;
  name: string;
  source: "account" | "card";
  amount: number; // negative when money came back
}

export interface SpentGroup {
  category: string;
  total: number;
  account: number;
  card: number;
  rows: SpentRow[];
}

// Payment id -> the purchases it paid for. Only a payment of exactly the
// invoice's total can be split, so what is spent always adds up to what left the
// account. Expects every transaction, oldest first.
export function paidPurchases(
  transactions: AccountTransaction[],
  invoices: CardInvoice[],
  purchases: CardTransaction[],
) {
  const byInvoice = invoices.map((i) => {
    const rows = purchases.filter((p) => p.invoice === i.id);
    return { month: i.month, rows, total: rows.reduce((s, p) => s + p.amount, 0) };
  });
  const { bills } = matchCardBills(transactions, byInvoice);
  const paid = new Map<string, CardTransaction[]>();
  for (const bill of bills) {
    if (!bill.paidAt || cents(bill.paid) !== cents(bill.total)) continue;
    const payment = transactions.find((t) => t.date === bill.paidAt && cents(t.amount) === -cents(bill.total));
    const invoice = byInvoice.find((i) => i.month === bill.month);
    if (payment && invoice) paid.set(payment.id, invoice.rows);
  }
  return paid;
}

// Where the money went, by category, across the account and the card. The card
// counts when its invoice is paid; a payment with no matching invoice stays as
// one line under CARD_BILL.
export function spentByCategory(
  transactions: AccountTransaction[],
  accountRules: Map<string, string>,
  cardRules: Map<string, string>,
  paid: Map<string, CardTransaction[]>,
) {
  const groups = new Map<string, SpentGroup>();
  const add = (category: string, row: SpentRow) => {
    const group = groups.get(category) ?? { category, total: 0, account: 0, card: 0, rows: [] };
    groups.set(category, group);
    group.total += row.amount;
    group[row.source] += row.amount;
    group.rows.push(row);
  };
  for (const t of transactions) {
    const category = accountCategoryOf(t, accountRules);
    if (sideOf(t, category) !== "out") continue;
    const purchases = category === CARD_BILL ? paid.get(t.id) : undefined;
    if (purchases) {
      for (const p of purchases) {
        add(categoryOf(p, cardRules), { id: p.id, date: p.date, name: p.merchant, source: "card", amount: p.amount });
      }
    } else {
      add(category, { id: t.id, date: t.date, name: partyOf(t.description), source: "account", amount: -t.amount });
    }
  }
  for (const g of groups.values()) g.rows.sort((a, b) => a.date.localeCompare(b.date));
  return [...groups.values()].sort((a, b) => b.total - a.total);
}

export interface CardMonth {
  month: string;
  card: number; // the purchases, exactly the card's part of spentByCategory
  payment: number; // paid, but with no invoice of that total to split
  missing: string; // why there is neither, "" otherwise
}

// What went on the card in each month, by the same rule: an invoice counts, net of
// refunds, in the month it is paid.
export function cardByMonth(
  months: string[],
  transactions: AccountTransaction[],
  accountRules: Map<string, string>,
  cardRules: Map<string, string>,
  paid: Map<string, CardTransaction[]>,
  invoices: CardInvoice[],
  periods: Period[], // of the invoices
): CardMonth[] {
  return months.map((month) => {
    const ofMonth = transactions.filter((t) => t.date.startsWith(month));
    const groups = spentByCategory(ofMonth, accountRules, cardRules, paid);
    const card = groups.reduce((s, g) => s + g.card, 0);
    const bill = groups.find((g) => g.category === CARD_BILL)?.account ?? 0;
    const found = bill || groups.some((g) => g.rows.some((r) => r.source === "card"));
    return { month, card, payment: bill, missing: found ? "" : whyMissing(month, invoices, periods) };
  });
}

function whyMissing(month: string, invoices: CardInvoice[], periods: Period[]) {
  const state = periods.find((p) => p.month === month)?.state;
  const invoice = invoices.find((i) => i.month === month);
  if (invoice?.paid_elsewhere) return "Paga de outra forma";
  // Not listed after the first one: it has not closed yet.
  if (state === "open" || (!state && periods.length && month > periods[0].month)) return "Fatura em aberto";
  return invoice ? "Sem pagamento na conta" : "Fatura não importada";
}

// Where the most money went, by name and net of what came back, whether paid
// from the account or on the card.
export function topSpent(groups: SpentGroup[], limit = 10) {
  const spent = groups.flatMap(({ category, rows }) => rows.map((row) => ({ ...row, category })));
  return byPayee(spent, (row) => row.name)
    .map(({ key, name, rows }) => ({
      key,
      name,
      category: rows[0].category,
      total: rows.reduce((s, r) => s + r.amount, 0),
      rows: rows.sort((a, b) => a.date.localeCompare(b.date)),
    }))
    .filter((e) => e.total > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, limit);
}
