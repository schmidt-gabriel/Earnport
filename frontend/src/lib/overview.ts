// Pessoa Física overview: bank statement and card put together. Pure, no React/IO.
import {
  CARD_BILL,
  accountCategoryOf,
  billDueDate,
  billUnpaid,
  cardBills,
  cents,
  isCardBill,
  partyOf,
  sideOf,
  type AccountTransaction,
  type BillMatch,
} from "./account";
import { byPayee, categoryOf, type CardInvoice, type CardTransaction } from "./card";
import { wholeMonths, type Period } from "./coverage";
import { isMonth, monthLabel } from "./period";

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
  const { bills } = cardBills(transactions, invoices, purchases);
  const paid = new Map<string, CardTransaction[]>();
  for (const bill of bills) {
    if (!bill.paidAt || cents(bill.paid) !== cents(bill.total)) continue;
    // Two invoices of one total may be paid at the same moment, each by its own payment.
    const payment = transactions.find(
      (t) => isCardBill(t) && !paid.has(t.id) && t.date === bill.paidAt && cents(t.amount) === -cents(bill.total),
    );
    const invoice = invoices.find((i) => i.month === bill.month);
    if (payment && invoice) paid.set(payment.id, purchases.filter((p) => p.invoice === invoice.id));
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
  gapOf: (month: string) => string, // cardGap
): CardMonth[] {
  return months.map((month) => {
    const ofMonth = transactions.filter((t) => t.date.startsWith(month));
    const groups = spentByCategory(ofMonth, accountRules, cardRules, paid);
    const card = groups.reduce((s, g) => s + g.card, 0);
    const bill = groups.find((g) => g.category === CARD_BILL)?.account ?? 0;
    const found = bill || groups.some((g) => g.rows.some((r) => r.source === "card"));
    return { month, card, payment: bill, missing: found ? "" : gapOf(month) };
  });
}

// Why a month has nothing on the card, from what is stored of its invoice.
export function cardGap(
  month: string,
  bills: BillMatch[],
  periods: Period[], // of the invoices
  { from, to, today, dueDay }: { from: string; to: string; today: string; dueDay?: number }, // from, to: the statement
) {
  const state = periods.find((p) => p.month === month)?.state;
  // Before the first invoice stored none is expected, as in the alerts.
  if (!periods.length || month < periods[0].month) return "Sem fatura";
  if (state === "missing") return "Fatura não importada";
  const bill = bills.find((b) => b.month === month);
  if (bill?.paidAt) return `Paga em ${monthLabel(bill.paidAt)}`;
  if (bill?.elsewhere) return "Paga de outra forma";
  // With no state it has not closed yet either.
  if (!bill || !state || state === "open") return "Fatura em aberto";
  if (cents(bill.total) <= 0) return "Sem valor a pagar";
  if (billUnpaid(bill, { from, to }, dueDay)) return "Sem pagamento na conta";
  return billDueDate(month, dueDay) >= today ? "A vencer" : "Extrato incompleto";
}

const AVERAGE_MONTHS = 12; // at most, a year
const MIN_MONTHS = 2; // one alone is not an average

export interface MonthlyAverage {
  average: number;
  months: number; // how many it is made of
  change: number | null; // the month on screen against it: 0.12 is 12% above
  soFar: boolean; // that month is still in progress
}

// The average of a monthly total: of the latest complete months before the one on
// screen, which stays out to be compared, or of the complete ones of the whole year.
// Complete as the forecast sees it (wholeMonths), so never a month in progress,
// missing or imported halfway. Not the forecast's own average, which is only of
// what repeats.
export function monthlyAverage(
  period: string,
  statement: Period[],
  totalOf: (month: string) => number,
): MonthlyAverage | null {
  const whole = wholeMonths(statement);
  const months = isMonth(period)
    ? whole.filter((m) => m < period).slice(-AVERAGE_MONTHS)
    : whole.filter((m) => m.startsWith(period));
  if (months.length < MIN_MONTHS) return null;
  const average = months.reduce((s, m) => s + totalOf(m), 0) / months.length;
  const state = isMonth(period) ? statement.find((p) => p.month === period)?.state : undefined;
  const compared = average > 0 && (state === "complete" || state === "open");
  return {
    average,
    months: months.length,
    change: compared ? totalOf(period) / average - 1 : null,
    soFar: state === "open",
  };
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
