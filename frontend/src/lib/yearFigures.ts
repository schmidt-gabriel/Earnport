// The company's years: their totals in BRL, shared by the Dashboard's strip and
// the Comparativo page so both always agree, and what that page charts. Pure, no
// React/IO.
import { dateLimits, periodOptions } from "./period";
import { expenseCountsInBrl, expenseIsUsd, expensePaid, isTaxExpense, type Expense, type ImportRecord, type ProfitDistribution, type Remittance } from "./types";

// The years Comparativo sets side by side: those of the period lists plus any other with
// something to compare. One out of the limits of the date fields is a typing mistake.
export function comparedYears(
  imports: ImportRecord[] = [],
  expenses: Expense[] = [],
  profits: ProfitDistribution[] = [],
  remittances: Remittance[] = [],
  today = new Date(),
): number[] {
  const dates = [
    ...imports.map((i) => i.convert_day),
    ...expenses.filter(expenseCountsInBrl).map((e) => e.date),
    ...profits.map((d) => d.month),
    ...remittances.map((r) => r.pay_day),
  ];
  const { min, max } = dateLimits("date")!;
  return periodOptions(dates.filter((d) => d >= min && d.slice(0, 10) <= max), today).years.map(Number);
}

const sumOf = <T,>(rows: T[], amount: (r: T) => number) => rows.reduce((s, r) => s + amount(r), 0);
const inPeriod = <T,>(rows: T[], date: (r: T) => string, period: string | number) =>
  rows.filter((r) => date(r).startsWith(String(period)));

export function yearFigures(
  year: number,
  imports: ImportRecord[] = [],
  expenses: Expense[] = [],
  profits: ProfitDistribution[] = [],
) {
  const invoiced = sumOf(inPeriod(imports, (i) => i.convert_day, year), (i) => i.amount_brl);
  const spent = sumOf(inPeriod(expenses.filter(expenseCountsInBrl), (e) => e.date, year), (e) => e.amount);
  return {
    invoiced,
    spent,
    net: invoiced - spent,
    distributed: sumOf(inPeriod(profits, (d) => d.month, year), (d) => d.amount), // registered ones only
  };
}

// USD received and not converted yet at the end of a year, whatever year it came in,
// less the expenses paid straight from it. To the cent.
export function usdToBring(
  year: number,
  remittances: Remittance[] = [],
  imports: ImportRecord[] = [],
  expenses: Expense[] = [],
) {
  const upTo = <T,>(rows: T[], date: (r: T) => string) => rows.filter((r) => date(r).slice(0, 4) <= String(year));
  const received = sumOf(upTo(remittances, (r) => r.pay_day), (r) => r.amount_usd);
  const converted = sumOf(upTo(imports, (i) => i.convert_day), (i) => i.amount_usd);
  const spent = sumOf(upTo(expenses, (e) => e.date).filter((e) => expensePaid(e) && expenseIsUsd(e)), (e) => e.amount);
  return Math.round((received - converted - spent) * 100) / 100;
}

// The rows of a year up to today's day and month, that day included, so a year
// in progress compares with the same stretch of another.
function toSameDay<T>(rows: T[], date: (r: T) => string, year: number, today: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  const end = `${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  return inPeriod(rows, date, year).filter((r) => date(r).slice(5, 10) <= end);
}

// Percent change, or null with nothing to compare with.
export const changePct = (now: number, before: number) => (before > 0 ? (now / before - 1) * 100 : null);

// Invoiced since January at the end of each month; null in the months to come.
export function cumulativeInvoiced(year: number, imports: ImportRecord[] = [], today = new Date()): (number | null)[] {
  const last = year === today.getFullYear() ? today.getMonth() : 11;
  const rows = inPeriod(imports, (i) => i.convert_day, year);
  return Array.from({ length: 12 }, (_, m) =>
    m > last ? null : sumOf(rows.filter((i) => Number(i.convert_day.slice(5, 7)) <= m + 1), (i) => i.amount_brl),
  );
}

export const invoicedToDate = (year: number, imports: ImportRecord[] = [], today = new Date()) =>
  sumOf(toSameDay(imports, (i) => i.convert_day, year, today), (i) => i.amount_brl);

// Where the revenue of a year went, in % of it; null without revenue. The three
// always add up to 100: expenses above the revenue leave `left` negative.
export function revenueSplit(year: number, imports: ImportRecord[] = [], expenses: Expense[] = []) {
  const { invoiced, spent } = yearFigures(year, imports, expenses);
  if (!(invoiced > 0)) return null;
  const taxes = yearFigures(year, [], expenses.filter(isTaxExpense)).spent;
  const share = (v: number) => (v / invoiced) * 100;
  const other = share(spent - taxes);
  return { taxes: share(taxes), other, left: 100 - share(taxes) - other };
}

// BRL received per dollar sent over the year, so a large import weighs more than
// a small one; null without dollars.
export function averageRate(year: number, imports: ImportRecord[] = []) {
  const rows = inPeriod(imports, (i) => i.convert_day, year).filter((i) => i.amount_usd > 0);
  return rows.length ? sumOf(rows, (i) => i.amount_brl) / sumOf(rows, (i) => i.amount_usd) : null;
}

// USD received per client in each period ("2026" or "2026-03"). The top clients
// are those of all these periods together, so they are the same in each one; the
// others, if any, are added up in one last value.
export function receivedByClient(rows: Remittance[], periods: string[], limit: number) {
  const totals = new Map<string, number>();
  const charted = rows.filter((r) => periods.some((p) => r.pay_day.startsWith(p)));
  charted.forEach((r) => totals.set(r.client, (totals.get(r.client) ?? 0) + r.amount_usd));
  const top = [...totals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id]) => id);
  const hasOthers = totals.size > top.length;
  const values = periods.map((period) => {
    const received = inPeriod(charted, (r) => r.pay_day, period);
    const of = (match: (r: Remittance) => boolean) => sumOf(received.filter(match), (r) => r.amount_usd);
    return [
      ...top.map((id) => of((r) => r.client === id)),
      ...(hasOthers ? [of((r) => !top.includes(r.client))] : []),
    ];
  });
  return { top, hasOthers, values };
}

const OTHERS = "Outros";
const TOP_CATEGORIES = 8;

// Free text, so neither the case nor the spaces around make another category.
const keyOf = (category: string) => category.trim().toLowerCase();

// Each category by its key, under the spelling of its latest expense.
function spellings(rows: Expense[]) {
  const latest = new Map<string, Expense>();
  rows.forEach((e) => {
    const known = latest.get(keyOf(e.category));
    if (!known || e.date > known.date) latest.set(keyOf(e.category), e);
  });
  return new Map([...latest].map(([key, e]) => [key, e.category.trim()]));
}

// The rows of a list of category keys already in order, each with the ones it
// adds up. Those beyond `limit` fold into "Outros", with the ones filed there,
// so it never shows twice.
function foldCategories(sorted: string[], limit: number): { key: string; of: string[] }[] {
  const others = keyOf(OTHERS);
  const named = sorted.filter((key) => key !== others);
  if (named.length <= limit) return sorted.map((key) => ({ key, of: [key] }));
  return [
    ...named.slice(0, limit).map((key) => ({ key, of: [key] })),
    { key: others, of: [others, ...named.slice(limit)] },
  ];
}

const totalOf = (rows: Expense[], keys: string[]) =>
  sumOf(rows.filter((e) => keys.includes(keyOf(e.category))), (e) => e.amount);

// The expenses given by category, biggest first.
export function categoryTotals(rows: Expense[], limit = TOP_CATEGORIES) {
  const names = spellings(rows);
  const row = (key: string, of = [key]) => ({ category: names.get(key) ?? OTHERS, amount: totalOf(rows, of) });
  const sorted = [...names.keys()].sort((a, b) => row(b).amount - row(a).amount);
  return foldCategories(sorted, limit).map(({ key, of }) => row(key, of));
}

// Expenses of a year by category, biggest first, against the year before. The
// current year stops at today and so does the one it is compared with.
export function categoryChanges(year: number, expenses: Expense[] = [], today = new Date(), limit = TOP_CATEGORIES) {
  const paid = expenses.filter(expenseCountsInBrl);
  const rowsOf = (y: number) =>
    year === today.getFullYear() ? toSameDay(paid, (e) => e.date, y, today) : inPeriod(paid, (e) => e.date, y);
  const current = rowsOf(year);
  const before = rowsOf(year - 1);
  const wholeBefore = inPeriod(paid, (e) => e.date, year - 1);
  const names = spellings([...current, ...before]);
  const row = (key: string, of = [key]) => {
    const amount = totalOf(current, of);
    const previous = totalOf(before, of);
    return {
      category: names.get(key) ?? OTHERS,
      amount,
      previous,
      change: changePct(amount, previous),
      // Not in the year before at all, rather than only later in it.
      isNew: wholeBefore.length > 0 && !wholeBefore.some((e) => of.includes(keyOf(e.category))),
    };
  };
  const sorted = [...names.keys()]
    .map((key) => ({ key, ...row(key) }))
    .sort((a, b) => b.amount - a.amount || b.previous - a.previous)
    .map((r) => r.key);
  return foldCategories(sorted, limit).map(({ key, of }) => row(key, of));
}
