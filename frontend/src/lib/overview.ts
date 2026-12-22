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
import { categoryOf, type CardInvoice, type CardTransaction } from "./card";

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
