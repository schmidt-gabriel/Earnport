// What the Impostos page lists as due, the quarterly IRPJ/CSLL and the monthly IRRF on
// distributed profits, and which of it was paid. The assessment is only a forecast: what
// was paid comes from the statement and the expenses. Pure, no React/IO.
import { cents } from "./account";
import { addMonths, merchantKey } from "./card";
import { daysApart, isTaxPayment, type CompanyMatch } from "./companyAccount";
import { addDays, groupBy } from "./coverage";
import { MONTHS, monthYear } from "./period";
import {
  IRRF_START_YEAR,
  expenseIsUsd,
  irrfDueDate,
  isOverdue,
  isTaxExpense,
  type Expense,
  type ImportRecord,
  type ProfitDistribution,
  type TaxPeriod,
} from "./types";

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
  live_revenue: number; // what its invoices add up to now; `revenue` stays as locked
  reopened: boolean; // unlocked and not locked again yet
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
 * The nearest payment from `today` on, or undefined. In the current year it also
 * weighs what the previous one left to pay in January, naming its year; any other
 * year weighs only its own. A locked quarter counts as paid, except on its due
 * date: it locks that day, maybe before it is paid. What `darfs` says was already paid is
 * left out.
 */
export function nextPayment(
  year: number,
  today: string,
  assessed: TaxYear[],
  distributions: ProfitDistribution[] = [],
  darfs: Darf[] = [],
): { label: string; due: string; amount: number } | undefined {
  // Told by its due date, as no other quarter, nor another month's IRRF, has the same.
  const isPaid = (due: string, irrf: boolean) => {
    const same = darfs.filter((d) => d.due === due && (d.tax === "IRRF") === irrf);
    return same.length > 0 && same.every((d) => d.state === "settled" && !d.scheduled);
  };
  const years = isCurrentYear(year, today) ? [year - 1, year] : [year];
  return years
    .flatMap((y) => {
      const of = y === year ? "" : ` de ${y}`;
      return [
        ...assessed
          .filter((a) => a.year === y)
          .flatMap((a) => a.quarters)
          .filter((q) => (q.status === "forecast" || q.due_date === today) && !isPaid(q.due_date, false))
          .map((q) => ({
            label: `Imposto T${q.quarter}${of} (${QUARTER_MONTHS[q.quarter - 1]})`,
            due: q.due_date,
            amount: q.total,
          })),
        ...irrfByMonth(y, distributions).filter((r) => !isPaid(r.due, true)).map((r) => ({
          label: `IRRF · ${MONTHS[Number(r.ym.slice(5, 7)) - 1]}${of}`,
          due: r.due,
          amount: r.irrf,
        })),
      ];
    })
    .filter((o) => o.amount > 0 && o.due >= today)
    .sort((a, b) => a.due.localeCompare(b.due))[0];
}

/** The last business day of a month: when the DARFs of the quarter that ended before it
 * are due. The same rule as `dueDate` in `backend/internal/api/tax_periods.go`. */
export function quarterDueDate(year: number, quarter: number): string {
  // Months count from 0 here: day 0 of the one after the due month.
  const due = new Date(Date.UTC(year, quarter * 3 + 1, 0));
  while (due.getUTCDay() % 6 === 0) due.setUTCDate(due.getUTCDate() - 1);
  return due.toISOString().slice(0, 10);
}

type Tax = "IRPJ" | "CSLL" | "IRRF";

export interface Darf {
  key: string; // "2026-3:IRPJ", "2026-09:IRRF"
  tax: Tax;
  year: number; // of the assessment
  quarter?: number;
  label: string;
  due: string;
  amount?: number; // the forecast; undefined for a quarter not locked
  from: string; // the first day its payment may have
  next: string; // the day from which a payment is rather of the DARF after it
  state: "open" | "settled";
  paid?: number; // what was paid for it, when that is known apart from others
  scheduled?: boolean; // an expense "a pagar" stands for it, which shows on its own
}

export interface TaxData {
  taxes: TaxPeriod[];
  imports: ImportRecord[];
  expenses: Expense[];
  profits: ProfitDistribution[];
}

const quarterKey = (year: number, quarter: number) => `${year}-${quarter}`;
const quarterOf = (day: string) => quarterKey(Number(day.slice(0, 4)), Math.ceil(Number(day.slice(5, 7)) / 3));

// What the invoices of each quarter add up to now, in cents, by quarterKey.
function liveRevenue(imports: ImportRecord[]) {
  const revenue = new Map<string, number>();
  for (const i of imports) {
    const key = quarterOf(i.convert_day);
    revenue.set(key, (revenue.get(key) ?? 0) + i.amount_brl);
  }
  return new Map([...revenue].map(([key, amount]) => [key, cents(amount)]));
}

const MIN_DARF = 10; // a smaller one is not issued, its amount waits for the next
const MAX_EARLY = 10; // days: an expense dated at the end of the quarter

// Every DARF of the quarters that are over and of the months with IRRF.
function assessedDarfs({ taxes, imports, profits }: TaxData, today: string): Darf[] {
  const stored = new Map(taxes.map((t) => [quarterKey(t.year, t.quarter), t]));
  const live = liveRevenue(imports);
  const quarters = [...new Set([...stored.keys(), ...live.keys()])].flatMap((key) => {
    const [year, quarter] = key.split("-").map(Number);
    const snapshot = stored.get(key);
    const due = quarterDueDate(year, quarter);
    const first = `${due.slice(0, 7)}-01`; // the quarter was over the day before
    if (first > today || !(snapshot || live.get(key)! > 0)) return [];
    // Reopened, its figures are of before the correction.
    const amounts = snapshot?.locked ? { IRPJ: snapshot.irpj + snapshot.irpj_adicional, CSLL: snapshot.csll } : null;
    return (["IRPJ", "CSLL"] as const)
      .filter((tax) => !amounts || amounts[tax] >= MIN_DARF)
      .map((tax): Darf => ({
        key: `${key}:${tax}`,
        tax,
        year,
        quarter,
        label: `${tax} T${quarter} de ${year}`,
        due,
        amount: amounts ? cents(amounts[tax]) / 100 : undefined,
        from: addDays(first, -MAX_EARLY),
        next: addDays(`${addMonths(due.slice(0, 7), 3)}-01`, -MAX_EARLY),
        state: "open",
      }));
  });
  const years = [...new Set(profits.map((p) => Number(p.month.slice(0, 4))))];
  const months = years.flatMap((year) => irrfByMonth(year, profits)).filter((m) => m.irrf >= MIN_DARF);
  return [
    ...quarters,
    ...months.map((m): Darf => ({
      key: `${m.ym}:IRRF`,
      tax: "IRRF",
      year: Number(m.ym.slice(0, 4)),
      label: `IRRF ${monthYear(m.ym)}`,
      due: m.due,
      amount: cents(m.irrf) / 100,
      from: `${m.ym}-01`,
      next: `${addMonths(m.ym, 2)}-01`,
      state: "open",
    })),
  ].sort((a, b) => a.due.localeCompare(b.due) || a.key.localeCompare(b.key));
}

interface TaxPayment {
  date: string;
  amount: number;
  tax: Tax | "" | "other"; // "" when nothing tells which
  scheduled: boolean;
}

function taxNamed(text: string): TaxPayment["tax"] {
  const named = (["IRPJ", "CSLL"] as const).filter((tax) => new RegExp(`\\b${tax}\\b`).test(text));
  if (/\b(IRRF|1841)\b/.test(text)) return named.length ? "" : "IRRF";
  if (named.length) return named.length === 1 ? named[0] : "";
  return /\b(INSS|GPS|FGTS|IRPF|ISS|IPTU|IPVA|TFE)\b/.test(text) ? "other" : "";
}

// Every tax paid: the tax expenses, the ones still to be paid included, and what the
// statement shows as paid to the tax authority without one.
function taxPayments(expenses: Expense[], matches: CompanyMatch[]): TaxPayment[] {
  const taxes = expenses
    .filter((e) => !expenseIsUsd(e))
    .map((e) => ({ e, tax: taxNamed(merchantKey([e.payee, e.category, e.notes].filter(Boolean).join(" "))) }))
    .filter(({ e, tax }) => isTaxExpense(e) || (tax && tax !== "other"));
  const registered = new Set(taxes.map(({ e }) => `expenses:${e.id}`));
  return [
    ...taxes.map(({ e, tax }) => ({ date: e.date.slice(0, 10), amount: e.amount, tax, scheduled: !!e.scheduled })),
    ...matches
      .filter((m) => isTaxPayment(m.transaction) && !m.refunded && !registered.has(m.record?.key ?? ""))
      .map(({ transaction: t }) => ({
        date: t.date.slice(0, 10),
        amount: -t.amount,
        tax: taxNamed(merchantKey(t.description)),
        scheduled: false,
      })),
  ];
}

const MAX_LATE = 365;
const LEAST = 0.5; // of the forecast, for a payment that does not name its tax
const MOST = 1.5; // fine, interest or a complement
const NEAR = 0.95; // for payments that settle together, which add up to about it

/**
 * Which DARFs are settled: paid, or entered in Despesas as still to be paid. The amount paid is rarely the forecast to the cent, so each
 * payment goes to the DARF it is closest to: one that names its tax whatever the amount,
 * one that does not from half to one and a half of it. IRPJ and CSLL of a quarter may be
 * paid at once, whatever name that has, and one DARF in parts. The payments between a
 * DARF and the one after it are looked at first, then the later ones, for what was
 * paid late. In doubt it counts as settled.
 */
export function settleDarfs(darfs: Darf[], payments: TaxPayment[]): Darf[] {
  const result = new Map(darfs.map((d) => [d.key, d]));
  const free = new Set(payments.filter((p) => p.tax !== "other"));
  const isOpen = (d: Darf) => result.get(d.key)!.state === "open";
  const settle = (d: Darf, by: TaxPayment[], paid?: number) => {
    by.forEach((p) => free.delete(p));
    result.set(d.key, { ...d, state: "settled", paid, scheduled: by.some((p) => p.scheduled) });
  };
  const inTime = (d: Darf, p: TaxPayment, late: boolean) =>
    late ? p.date >= d.next && p.date <= addDays(d.due, MAX_LATE) : p.date >= d.from && p.date < d.next;
  const together = [...groupBy(darfs.filter((d) => d.quarter), (d) => quarterKey(d.year, d.quarter!)).values()].filter(
    (pair) => pair.length === 2,
  );
  const amountOf = (of: Darf[]) => of.reduce((sum, d) => sum + (d.amount ?? NaN), 0);

  const closest = (late: boolean) =>
    [...darfs.map((d) => [d]), ...together]
      .filter((of) => amountOf(of) > 0)
      .flatMap((of) =>
        [...free].flatMap((p) => {
          const [{ tax, due }] = of;
          const single = of.length === 1;
          const ratio = p.amount / amountOf(of);
          const fits = single
            ? p.tax === tax || (!p.tax && ratio >= LEAST && ratio <= MOST)
            : p.tax !== "IRRF" && ratio >= NEAR && ratio <= MOST;
          return fits && inTime(of[0], p, late) ? [{ of, p, off: Math.abs(ratio - 1), days: daysApart(p.date, due) }] : [];
        }),
      )
      .sort((a, b) => a.off - b.off || a.days - b.days)
      .forEach(({ of, p }) => {
        if (free.has(p) && of.every(isOpen)) of.forEach((d) => settle(d, [p], of.length === 1 ? p.amount : undefined));
      });

  closest(false);
  // In parts.
  for (const of of [...together, ...darfs.map((d) => [d])]) {
    if (!of.every(isOpen)) continue;
    const parts = [...free].filter((p) => inTime(of[0], p, false) && (!p.tax || of.some((d) => d.tax === p.tax)));
    const sum = parts.reduce((s, p) => s + cents(p.amount), 0) / 100;
    if (parts.length && sum >= amountOf(of) * NEAR) of.forEach((d) => settle(d, parts, of.length === 1 ? sum : undefined));
  }
  // Without a forecast any payment left may be it, or both.
  for (const pair of groupBy(darfs.filter((d) => d.amount === undefined), (d) => d.due).values()) {
    const left = [...free].filter((p) => inTime(pair[0], p, false));
    for (const d of pair) {
      const by = left.filter((p) => !p.tax || p.tax === d.tax);
      if (by.length) settle(d, by, by.length === 1 && by[0].tax ? by[0].amount : undefined);
    }
  }
  closest(true);
  return darfs.map((d) => result.get(d.key)!);
}

export const companyDarfs = (data: TaxData, matches: CompanyMatch[], today: string) =>
  settleDarfs(assessedDarfs(data, today), taxPayments(data.expenses, matches));

// An older DARF without a payment is not told: its records may be from before the taxes
// were registered here.
const CHECKED_DAYS = 365;
export const darfOverdue = (d: Darf, today: string) =>
  d.state === "open" && isOverdue(d.due, today) && d.due >= addDays(today, -CHECKED_DAYS);

export interface TaxProblem {
  item: string; // where it is on Impostos
  kind: "Sem pagamento" | "Receita mudou" | "Destravado";
  year: number;
  label: string;
  due?: string; // of a DARF without a payment
  amount?: number; // of a DARF, the forecast; of a revenue, how much it changed
  revenue?: { locked: number; live: number };
}

// What Impostos asks to be checked, of any year.
export function taxProblems({ taxes, imports }: TaxData, darfs: Darf[], today: string): TaxProblem[] {
  const live = liveRevenue(imports);
  const quarters = taxes.flatMap((t): TaxProblem[] => {
    const item = `quarter:${quarterKey(t.year, t.quarter)}`;
    const line = { item, year: t.year, label: `T${t.quarter} de ${t.year}` };
    if (!t.locked) return [{ ...line, kind: "Destravado" }];
    const now = live.get(quarterKey(t.year, t.quarter)) ?? 0;
    const change = now - cents(t.revenue);
    if (!change) return [];
    return [{ ...line, kind: "Receita mudou", amount: change / 100, revenue: { locked: t.revenue, live: now / 100 } }];
  });
  return [
    ...darfs
      .filter((d) => darfOverdue(d, today))
      .map((d): TaxProblem => ({ item: `darf:${d.key}`, kind: "Sem pagamento", year: d.year, label: d.label, due: d.due, amount: d.amount })),
    ...quarters,
  ];
}
