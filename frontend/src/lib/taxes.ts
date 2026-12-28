// What the Impostos page lists as due: the quarterly IRPJ/CSLL and the monthly
// IRRF on distributed profits. Pure, no React/IO.
import { MONTHS } from "./period";
import { IRRF_START_YEAR, irrfDueDate, type ProfitDistribution } from "./types";

export type Quarter = {
  quarter: number;
  revenue: number;
  base_irpj: number;
  irpj: number;
  irpj_adicional: number;
  csll: number;
  total: number;
  status: "locked" | "forecast";
  due_date: string;
};

export type TaxYear = { year: number; quarters: Quarter[]; year_total: number };

export const QUARTER_MONTHS = ["jan-mar", "abr-jun", "jul-set", "out-dez"];

export type IrrfMonth = { ym: string; amount: number; irrf: number; due: string };

/**
 * The year's IRRF, one row per month, latest first: that is how it is charged and
 * paid. The values are the ones stored on the distributions, never recomputed here.
 */
export function irrfByMonth(year: number, distributions: ProfitDistribution[] = []): IrrfMonth[] {
  if (year < IRRF_START_YEAR) return [];
  const byMonth = new Map<string, { amount: number; irrf: number }>();
  for (const d of distributions) {
    if (d.month.slice(0, 4) !== String(year)) continue;
    const ym = d.month.slice(0, 7);
    const acc = byMonth.get(ym) ?? { amount: 0, irrf: 0 };
    byMonth.set(ym, { amount: acc.amount + d.amount, irrf: acc.irrf + (d.irrf ?? 0) });
  }
  return [...byMonth.entries()]
    .map(([ym, v]) => ({ ym, ...v, due: irrfDueDate(ym) }))
    .sort((a, b) => b.ym.localeCompare(a.ym));
}

const isCurrentYear = (year: number, today: string) => today.startsWith(`${year}-`);

/**
 * Whether the year before the selected one may still have a quarter to pay: only in
 * the current year, up to the due date of its Q4, the last weekday of January (same
 * as `dueDate` in `backend/internal/api/tax_periods.go`). `today` is "YYYY-MM-DD".
 */
export function previousYearOpen(year: number, today: string): boolean {
  const due = new Date(Date.UTC(year, 0, 31));
  while (due.getUTCDay() % 6 === 0) due.setUTCDate(due.getUTCDate() - 1);
  return isCurrentYear(year, today) && today <= due.toISOString().slice(0, 10);
}

/**
 * The nearest payment from `today` on, or undefined. In the current year it also
 * weighs what the previous one left to pay in January, naming its year; any other
 * year weighs only its own. A locked quarter counts as paid.
 */
export function nextPayment(
  year: number,
  today: string,
  assessed: TaxYear[],
  distributions: ProfitDistribution[] = [],
): { label: string; due: string; amount: number } | undefined {
  const years = isCurrentYear(year, today) ? [year - 1, year] : [year];
  return years
    .flatMap((y) => {
      const of = y === year ? "" : ` de ${y}`;
      return [
        ...assessed
          .filter((a) => a.year === y)
          .flatMap((a) => a.quarters)
          .filter((q) => q.status === "forecast")
          .map((q) => ({
            label: `Imposto T${q.quarter}${of} (${QUARTER_MONTHS[q.quarter - 1]})`,
            due: q.due_date,
            amount: q.total,
          })),
        ...irrfByMonth(y, distributions).map((r) => ({
          label: `IRRF · ${MONTHS[Number(r.ym.slice(5, 7)) - 1]}${of}`,
          due: r.due,
          amount: r.irrf,
        })),
      ];
    })
    .filter((o) => o.amount > 0 && o.due >= today)
    .sort((a, b) => a.due.localeCompare(b.due))[0];
}
