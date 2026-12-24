// The company's year in BRL, shared by the Dashboard's strip and its comparison of
// the years so both always agree. Pure, no React/IO.
import { expenseCountsInBrl, type Expense, type ImportRecord, type ProfitDistribution } from "./types";

export function yearFigures(
  year: number,
  imports: ImportRecord[] = [],
  expenses: Expense[] = [],
  profits: ProfitDistribution[] = [],
) {
  const sum = <T,>(rows: T[], date: (r: T) => string, amount: (r: T) => number) =>
    rows.reduce((s, r) => s + (date(r).startsWith(String(year)) ? amount(r) : 0), 0);
  const invoiced = sum(imports, (i) => i.convert_day, (i) => i.amount_brl);
  const spent = sum(expenses.filter(expenseCountsInBrl), (e) => e.date, (e) => e.amount);
  return {
    invoiced,
    spent,
    net: invoiced - spent,
    distributed: sum(profits, (d) => d.month, (d) => d.amount), // registered ones only
  };
}
