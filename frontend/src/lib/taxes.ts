// What the Impostos page lists as due, the quarterly IRPJ/CSLL and the monthly IRRF on
// distributed profits, and which of it was paid. The assessment is only a forecast: what
// was paid comes from the statement and the expenses. Pure, no React/IO.
import { cents } from "./account";
import { addMonths, merchantKey } from "./card";
import {
  daysApart,
  isTaxPayment,
  relateCompany,
  type CompanyMatch,
  type CompanyRule,
  type CompanyTransaction,
} from "./companyAccount";
import { addDays, createdDay, groupBy } from "./coverage";
import { MONTHS, monthYear } from "./period";
import {
  IRRF_START_YEAR,
  expenseIsUsd,
  expensePaid,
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
  base_csll?: number;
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
  amount?: number; // the forecast; undefined for a quarter not locked, unless not due yet
  expected: number[]; // what a payment is compared with, the forecast first; empty when unknown
  least: number; // with nothing expected, the least a payment of it may be
  from: string; // the first day its payment may have
  next: string; // the day from which a payment is rather of the DARF after it
  state: "open" | "settled";
  paid?: number; // what was paid for it, when that is known apart from others
  scheduled?: boolean; // an expense "a pagar" stands for it, not paid yet
  listed?: boolean; // entered "a pagar", paid or not: the expense shows among the payments on its own
}

export interface TaxData {
  transactions: { date: string; created: string }[]; // of the statement, oldest first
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

type Figures = Pick<TaxPeriod, "irpj" | "irpj_adicional" | "csll" | "base_irpj" | "base_csll">;

// What the DARF may be of: the forecast and, for the IRPJ, all of the revenue at the full
// presumption (the one of the CSLL) instead of the reduced one of the start of the year.
function expectedOf(tax: "IRPJ" | "CSLL", f: Figures): number[] {
  const amounts = [tax === "IRPJ" ? f.irpj + f.irpj_adicional : f.csll];
  if (tax === "IRPJ" && f.base_irpj && f.base_csll && f.base_csll > f.base_irpj) {
    amounts.push((f.irpj * f.base_csll) / f.base_irpj + f.irpj_adicional);
  }
  return amounts.map((a) => cents(a) / 100).filter((a) => a > 0);
}

const LEAST_SHARE = 0.01; // of the revenue: both taxes are over twice that

// Every DARF of the quarters that are over and of the months with IRRF. `forecast` has the
// amounts of the quarter not due yet, which is not stored.
function assessedDarfs({ taxes, imports, profits }: TaxData, today: string, forecast?: TaxYear): Darf[] {
  const stored = new Map(taxes.map((t) => [quarterKey(t.year, t.quarter), t]));
  const live = liveRevenue(imports);
  const quarters = [...new Set([...stored.keys(), ...live.keys()])].flatMap((key) => {
    const [year, quarter] = key.split("-").map(Number);
    const snapshot = stored.get(key);
    const due = quarterDueDate(year, quarter);
    const first = `${due.slice(0, 7)}-01`; // the quarter was over the day before
    if (first > today || !(snapshot || live.get(key)! > 0)) return [];
    const open = due >= today && forecast?.year === year ? forecast.quarters.find((q) => q.quarter === quarter) : undefined;
    // Reopened, its figures are of before the correction: close, but not to be shown.
    const figures = snapshot?.locked ? snapshot : (open ?? snapshot);
    const isKnown = !!snapshot?.locked || !!open;
    const expected = { IRPJ: figures ? expectedOf("IRPJ", figures) : [], CSLL: figures ? expectedOf("CSLL", figures) : [] };
    return (["IRPJ", "CSLL"] as const)
      .filter((tax) => !isKnown || (expected[tax][0] ?? 0) >= MIN_DARF)
      .map((tax): Darf => ({
        key: `${key}:${tax}`,
        tax,
        year,
        quarter,
        label: `${tax} T${quarter} de ${year}`,
        due,
        amount: isKnown ? expected[tax][0] : undefined,
        expected: expected[tax],
        least: ((live.get(key) ?? 0) / 100) * LEAST_SHARE,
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
      expected: [cents(m.irrf) / 100],
      least: 0,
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
  complement: boolean; // what was missing from a DARF, never one by itself
  mixed: boolean; // named along with another tax
  scheduled: boolean; // still to be paid
  listed: boolean; // entered "a pagar", even if paid since
}

const OTHER_TAX = /\b(INSS|GPS|FGTS|IRPF|ISS|IPTU|IPVA|TFE|DCTFWEB|PIS|COFINS|PREVIDENCIA|PREVIDENCIARI[OA]S?)\b/;
const IRRF_NAME = /\bIRRF\b|\b(DARF|COD|CODIGO|RECEITA)\W{0,3}1841\b(?![.,]?\d)/;

function taxNamed(text: string): TaxPayment["tax"] {
  const named = (["IRPJ", "CSLL"] as const).filter((tax) => new RegExp(`\\b${tax}\\b`).test(text));
  if (IRRF_NAME.test(text)) return named.length ? "" : "IRRF";
  if (named.length) return named.length === 1 ? named[0] : "";
  return OTHER_TAX.test(text) ? "other" : "";
}

const COMPLEMENT = /\bCOMPL(EM\w*)?\b/;
// In the notes it is only one next to its tax ("IRPJ COMPL"), when they say nothing else about
// it: "falta o compl. do IRPJ" is of the DARF itself.
const NOTED_COMPLEMENT = /\b(IRPJ|CSLL|IRRF)\W{1,3}COMPL(EM\w*)?\b|\bCOMPL(EM\w*)?\W{1,3}((DO|DA|DE|DARF)\W+)*(IRPJ|CSLL|IRRF)\b/;
const OF_ANOTHER =
  /\b(FALT\w*|SEM|COM|MAIS|MENOS|INCLU\w*|JUNTO|DEPOIS|ANTES|SEPARAD\w*|FICA\w*|VEM|VAI|SAI|SERA|VENCE\w*|PENDENTE|PAGAR|NAO|JA|OUTR\w*|AGUARD\w*)\b|\b(IRPJ|CSLL|IRRF)\W+(E\W+)?(IRPJ|CSLL|IRRF)\b/;
const isNotedComplement = (notes: string) => NOTED_COMPLEMENT.test(notes) && !OF_ANOTHER.test(notes);

// `name` is what the payment is called; the notes may also tell which tax it is, or that it
// is a complement.
const describe = (name: string, notes = "") => ({
  tax: taxNamed(merchantKey(`${name} ${notes}`)),
  complement: COMPLEMENT.test(merchantKey(name)) || isNotedComplement(merchantKey(notes)),
  mixed: OTHER_TAX.test(merchantKey(name)),
});

// Every tax paid: the tax expenses, the ones still to be paid included, and what the
// statement shows as paid to the tax authority without one.
function taxPayments(expenses: Expense[], matches: CompanyMatch[]): TaxPayment[] {
  const taxes = expenses
    .filter((e) => !expenseIsUsd(e))
    .map((e) => ({ e, named: describe([e.payee, e.category].filter(Boolean).join(" "), e.notes) }))
    .filter(({ e, named: { tax } }) => isTaxExpense(e) || (tax && tax !== "other"));
  const registered = new Set(taxes.map(({ e }) => `expenses:${e.id}`));
  return [
    ...taxes.map(({ e, named }) => ({ ...named, date: e.date.slice(0, 10), amount: e.amount, scheduled: !expensePaid(e), listed: !!e.scheduled })),
    ...matches
      .filter((m) => isTaxPayment(m.transaction) && !m.refunded && !registered.has(m.record?.key ?? ""))
      .map(({ transaction: t }) => ({
        ...describe(t.description),
        date: t.date.slice(0, 10),
        amount: -t.amount,
        scheduled: false,
        listed: false,
      })),
  ];
}

const MAX_LATE = 365;
const NAMED = 2.5; // how many times the forecast, or how much less, when it names its tax
const LEAST = 0.5; // of the forecast, when it does not
const MOST = 1.5;
const NEAR = 0.05; // how far from a figure is still that figure
const PUNCTUAL = 5; // days before the due date, when most are paid
const MAX_PARTS = 3;
const MIN_PART = 1000; // the least an instalment may be, by law

/**
 * Which DARFs are settled: paid, or entered in Despesas as still to be paid. A payment
 * that names its tax may be up to 2.5 times more or less than the forecast; one that does
 * not, from half to one and a half of it. Paid after the DARF that follows, it had
 * interest, so it is never less than the forecast.
 *
 * The closest pairs go first, and the DARFs past due before the ones that are not, so that a late
 * payment is not taken for an early one. IRPJ and CSLL of a quarter may be paid at once
 * and one DARF in up to three parts. A complement settles nothing by itself: it adds to
 * what was paid. In doubt a DARF counts as settled.
 */
export function settleDarfs(darfs: Darf[], payments: TaxPayment[], today: string): Darf[] {
  const result = new Map(darfs.map((d) => [d.key, d]));
  const isOpen = (d: Darf) => result.get(d.key)!.state === "open";
  const inTime = (d: Darf, p: TaxPayment, late = false) =>
    late ? p.date >= d.next && p.date <= addDays(d.due, MAX_LATE) : p.date >= d.from && p.date < d.next;
  const offBy = (amount: number, expected: number[]) => Math.min(...expected.map((e) => Math.abs(amount / e - 1)));
  const isNear = (p: TaxPayment, d: Darf) => offBy(p.amount, d.expected) <= NEAR;
  const pastDue = darfs.filter((d) => isOverdue(d.due, today));
  const notDue = darfs.filter((d) => !isOverdue(d.due, today) && d.expected.length);

  // The names of IRPJ and CSLL get swapped: up to the due date, a payment with the amount of
  // the other tax is of that one, unless another has it, and so is what was paid along with it.
  const ofQuarter = darfs.filter((d) => d.quarter);
  const ownOf = (p: TaxPayment) => ofQuarter.find((d) => d.tax === p.tax && inTime(d, p) && p.date <= d.due && !p.complement);
  const twinOf = (d: Darf) => ofQuarter.find((o) => o.due === d.due && o.tax !== d.tax);
  const isSwapped = (p: TaxPayment) => {
    const own = ownOf(p);
    const twin = own && twinOf(own);
    return !!twin && !isNear(p, own) && isNear(p, twin) && !payments.some((q) => ownOf(q) === twin && isNear(q, twin));
  };
  const taxOf = (p: TaxPayment): TaxPayment["tax"] => {
    const own = ownOf(p);
    const twin = own && twinOf(own);
    if (!twin || isNear(p, own)) return p.tax;
    return isSwapped(p) || payments.some((q) => q.date === p.date && ownOf(q) === twin && isSwapped(q)) ? twin.tax : p.tax;
  };
  // Named along with another tax after the DARF was due, it is what was missing from it.
  const isLate = (p: TaxPayment) => darfs.some((d) => d.tax === p.tax && inTime(d, p) && p.date > d.due);
  const free = new Set(
    payments
      .filter((p) => p.tax !== "other")
      .map((p) => ({ ...p, tax: taxOf(p), complement: p.complement || (p.mixed && isLate(p)) })),
  );
  const whole = () => [...free].filter((p) => !p.complement);

  const takenBy = new Map<string, TaxPayment | undefined>(); // the one payment of a DARF
  const settle = (d: Darf, by: TaxPayment[], paid?: number) => {
    by.forEach((p) => free.delete(p));
    takenBy.set(d.key, by.length === 1 && paid !== undefined ? by[0] : undefined);
    result.set(d.key, { ...d, state: "settled", paid, scheduled: by.some((p) => p.scheduled), listed: by.some((p) => p.listed) });
  };
  const isExactly = (p: TaxPayment, amount: number) => Math.abs(cents(p.amount) - cents(amount)) <= 1;
  // To the cent the amount of a DARF not due yet, it is of that one.
  const isOfNext = (p: TaxPayment, amount: number) =>
    !isExactly(p, amount) &&
    notDue.some((d) => inTime(d, p) && (!p.tax || p.tax === d.tax) && isExactly(p, d.expected[0]));

  // `late`: which of the group a payment made after the DARF that follows may also be of.
  const closest = (group: Darf[], late: (d: Darf, p: TaxPayment) => boolean = () => false) => {
    const early = group === notDue;
    const pairs = [...groupBy(group.filter((d) => d.quarter), (d) => d.due).values()].filter((of) => of.length === 2);
    const candidates = [...group.map((d) => [d]), ...pairs].flatMap((of) => {
      if (of.some((d) => !d.expected.length)) return [];
      const forecast = of.reduce((sum, d) => sum + d.expected[0], 0);
      const full = of.reduce((sum, d) => sum + d.expected.at(-1)!, 0);
      const [{ tax, due }] = of;
      return whole().flatMap((p) => {
        const isLater = late(of[0], p) && inTime(of[0], p, true);
        if (!(isLater || inTime(of[0], p)) || (!early && isOfNext(p, forecast))) return [];
        const off = offBy(p.amount, [forecast, full]);
        const isNamed = of.length === 1 && p.tax === tax;
        if (of.length === 1 ? p.tax && !isNamed : p.tax === "IRRF") return [];
        // Of what is not due yet there is no interest: without a name, only its amount tells.
        if (early && !isNamed && off > NEAR) return [];
        const least = isLater || of.length === 2 ? 1 - NEAR : isNamed ? 1 / NAMED : LEAST;
        const most = isNamed ? NAMED * forecast : Math.min(MOST * full, NAMED * forecast);
        if (p.amount < least * forecast || p.amount > most) return [];
        // Next to as close, the DARF of that time before an older one, and one before two at once.
        return [{ of, p, off: off + (isLater ? NEAR : 0) + (of.length === 1 ? 0 : NEAR), days: daysApart(p.date, due) }];
      });
    });
    for (const { of, p } of candidates.sort((a, b) => a.off - b.off || a.days - b.days)) {
      if (free.has(p) && of.every(isOpen)) of.forEach((d) => settle(d, [p], of.length === 1 ? p.amount : undefined));
    }
    // What the closest took may be all another DARF had, with one left that fits the first.
    const single = candidates.filter((c) => c.of.length === 1).map(({ of: [d], p }) => ({ d, p }));
    for (const { d, p } of single) {
      if (!isOpen(d)) continue;
      const holder = single.find((c) => c.p === p && c.d !== d && takenBy.get(c.d.key) === p);
      const instead = holder && single.find((c) => c.d === holder.d && free.has(c.p));
      if (!holder || !instead) continue;
      settle(holder.d, [instead.p], instead.p.amount);
      settle(d, [p], p.amount);
    }
  };

  const inParts = (group: Darf[]) => {
    for (const d of group.filter((d) => isOpen(d) && d.expected.length)) {
      const items = whole().filter((p) => inTime(d, p) && (p.tax === d.tax || (!p.tax && p.amount >= MIN_PART)));
      let best: { parts: TaxPayment[]; sum: number; off: number } | undefined;
      const add = (parts: TaxPayment[], from: number) => {
        const sum = parts.reduce((s, p) => s + cents(p.amount), 0) / 100;
        const off = offBy(sum, d.expected);
        if (parts.length > 1 && off <= NEAR && off < (best?.off ?? Infinity)) best = { parts, sum, off };
        if (parts.length < MAX_PARTS) for (let i = from; i < items.length; i++) add([...parts, items[i]], i + 1);
      };
      add([], 0);
      if (best) settle(d, best.parts, best.sum);
    }
  };

  // One too old to be told may never have been registered here: it only gets what is left.
  // So does one that was due before a payment made on the week another falls due.
  const isPunctual = (p: TaxPayment) =>
    darfs.some((d) => (!p.tax || p.tax === d.tax) && p.date <= d.due && p.date >= addDays(d.due, -PUNCTUAL));
  closest(pastDue, (d, p) => d.due >= addDays(today, -CHECKED_DAYS) && !isPunctual(p));
  inParts(pastDue);
  closest(pastDue, () => true);
  // Of a quarter that was never locked only the revenue is known: any payment left that is
  // not too small may be of either, or of both.
  for (const pair of groupBy(pastDue.filter((d) => !d.expected.length), (d) => d.due).values()) {
    const left = whole().filter((p) => inTime(pair[0], p) && p.amount >= pair[0].least);
    for (const d of pair) {
      const by = left.filter((p) => !p.tax || p.tax === d.tax);
      if (by.length) settle(d, by, by.length === 1 && by[0].tax ? by[0].amount : undefined);
    }
  }
  closest(notDue);
  inParts(notDue);

  // What else was paid of the same tax: a complement is of the last one that was due.
  for (const p of [...free].filter((p) => p.tax && !p.scheduled)) {
    const of = darfs.filter((d) => d.tax === p.tax && (p.complement ? d.due <= p.date : inTime(d, p))).at(-1);
    const d = of && result.get(of.key)!;
    if (d?.paid !== undefined) result.set(d.key, { ...d, paid: (cents(d.paid) + cents(p.amount)) / 100 });
  }
  return darfs.map((d) => result.get(d.key)!);
}

export const companyDarfs = (data: TaxData, matches: CompanyMatch[], today: string, forecast?: TaxYear) =>
  settleDarfs(assessedDarfs(data, today, forecast), taxPayments(data.expenses, matches), today);

// An older DARF without a payment is not told: its records may be from before the taxes
// were registered here.
const CHECKED_DAYS = 365;
const darfOverdue = (d: Darf, today: string) =>
  d.state === "open" && isOverdue(d.due, today) && d.due >= addDays(today, -CHECKED_DAYS);

const BANK_DELAY = 1; // days until a payment shows on the statement
const MAX_WAIT = 15;

// Whether the payment may be on a part of the statement still to be imported. It does not
// wait forever: a statement left behind is told on its own, and the DARF along with it.
function awaitsStatement(d: Darf, transactions: TaxData["transactions"], today: string) {
  const last = transactions.at(-1);
  if (!last || today > addDays(d.due, MAX_WAIT)) return false;
  const nextMonth = `${addMonths(last.date.slice(0, 7), 1)}-01`;
  // Imported after its month was over, it has all of it.
  const until = createdDay(last.created) >= nextMonth ? addDays(nextMonth, -1) : last.date.slice(0, 10);
  return until < addDays(d.due, BANK_DELAY);
}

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
export function taxProblems({ taxes, imports, transactions }: TaxData, darfs: Darf[], today: string): TaxProblem[] {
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
      .filter((d) => darfOverdue(d, today) && !awaitsStatement(d, transactions, today))
      .map((d): TaxProblem => ({ item: `darf:${d.key}`, kind: "Sem pagamento", year: d.year, label: d.label, due: d.due, amount: d.amount })),
    ...quarters,
  ];
}

// The year with the quarter that closed last, whose amounts are not stored until it is due:
// `checkDarfs` wants its assessment, or it cannot tell a DARF of it paid early.
export const forecastYear = (today: string) => Number(today.slice(0, 4)) - (today.slice(5, 7) === "01" ? 1 : 0);

// Every DARF with whether it was paid, and what Impostos asks to be checked.
export function checkDarfs(
  data: TaxData & { transactions: CompanyTransaction[]; rules: CompanyRule[] },
  today: string,
  forecast?: TaxYear,
) {
  const { matches } = relateCompany({ ...data, platformName: () => "" });
  const darfs = companyDarfs(data, matches, today, forecast);
  return { darfs, problems: taxProblems(data, darfs, today) };
}

// Beside an amount that is not what was assessed.
export const FORECAST = "valor previsto";

// The amount to show on a line of `taxProblems` that has none, of a quarter that is not
// locked: what `assessed`, the year it is of, makes of the invoices now.
export function forecastOf(item: string, assessed?: TaxYear): number | undefined {
  const [, year, quarter, tax] = item.match(/^(?:darf|quarter):(\d{4})-([1-4])(?::(IRPJ|CSLL))?$/) ?? [];
  const q = assessed?.year === Number(year) ? assessed.quarters.find((x) => x.quarter === Number(quarter)) : undefined;
  if (!q) return undefined;
  if (!tax) return q.total;
  return tax === "IRPJ" ? cents(q.irpj + q.irpj_adicional) / 100 : q.csll;
}
