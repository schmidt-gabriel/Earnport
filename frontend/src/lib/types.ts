import { addMonths } from "./card";
import { addDays, createdDay, groupBy, monthsBetween } from "./coverage";
import { isMonth } from "./period";

// A platform reference is the id of a `platforms` record (a relation), so a
// rename in Config reaches every record. Resolve it with usePlatforms().name.
export type Platform = string;

export interface BaseRecord {
  id: string;
  created?: string;
  updated?: string;
}

export interface PlatformRecord extends BaseRecord {
  name: string;
  active?: boolean;
}

export type BillingType = "monthly" | "hourly";
export type PayFrequency = "monthly" | "weekly";

export interface Client extends BaseRecord {
  name: string;
  default_platform?: Platform;
  monthly_amount?: number;
  billing_type?: BillingType;
  pay_frequency?: PayFrequency;
  active?: boolean;
}

export interface Remittance extends BaseRecord {
  client: string;
  platform: Platform;
  amount_usd: number;
  pay_day: string;
  notes?: string;
  expand?: { client?: Client };
}

export interface ImportRecord extends BaseRecord {
  platform: Platform;
  amount_usd: number;
  convert_day: string;
  rate: number;
  amount_brl: number;
  notes?: string;
}

export interface Expense extends BaseRecord {
  date: string; // for scheduled expenses this is the due date
  // Who was paid ("Saúde Sol"); the category groups it ("Health insurance").
  // Optional: records created before the field existed only carry a category.
  payee?: string;
  category: string;
  amount: number;
  notes?: string;
  // Created as a future expense ("a pagar"); shows in Geral
  // "Próximos pagamentos" card. Regular expenses (scheduled=false) are
  // treated as paid regardless of `paid`.
  scheduled?: boolean;
  paid?: boolean;
  // Auto-debited vs paid manually. Empty (legacy records) is treated as manual.
  payment_type?: "auto" | "manual";
  // Currency of `amount`. Empty (legacy records) means BRL. A USD expense is
  // paid from USD received and not yet converted: it stays out of every BRL
  // total and only reduces the USD balance ("A trazer").
  currency?: "BRL" | "USD" | "";
  // Not paid from the company's account, marked by hand. It only matters to the
  // statement check: the expense counts in every total all the same.
  paid_elsewhere?: boolean;
}

// Label of the `paid_elsewhere` mark.
export const PAID_ELSEWHERE = "Paga por outra conta";

// Human label for a payment_type; empty defaults to manual.
export const paymentLabel = (t?: "auto" | "manual") =>
  t === "auto" ? "Automático" : "Manual";

// A regular expense counts as paid; a scheduled one only after being marked.
export const expensePaid = (e: Expense) => !e.scheduled || !!e.paid;

// Paid from the USD balance instead of in BRL.
export const expenseIsUsd = (e: Expense) => e.currency === "USD";

// A paid expense that belongs in the BRL totals (meters, KPIs, charts).
export const expenseCountsInBrl = (e: Expense) => expensePaid(e) && !expenseIsUsd(e);

// The name an expense goes by when compared with others: its payee, or the category for
// records saved before expenses had a payee of their own.
export const expenseName = (e: Expense) => e.payee?.trim() || e.category;

// How an expense is labelled on every page: its payee, else its note, else its category.
export const expenseLabel = (e: Expense) => e.payee?.trim() || e.notes?.trim() || e.category;

// A recurring service is marked paid by an expense whose payee is the service.
// The category still counts because that is how they matched before the payee
// existed (and how a service without its own category fills one in).
export const expenseMatchesService = (e: Expense, service: string) => {
  const s = service.trim().toUpperCase();
  return (e.payee ?? "").trim().toUpperCase() === s || e.category.trim().toUpperCase() === s;
};

// A service is only due from its first expense on, or from when it was added:
// months before that never had it. `ym` is "YYYY-MM".
export const serviceStarted = (service: RecurringService, expenses: Expense[], ym: string) =>
  !service.created ||
  createdDay(service.created).slice(0, 7) <= ym ||
  expenses.some((e) => e.date.slice(0, 7) <= ym && expenseMatchesService(e, service.name));

// Due today is not late yet. `today` is "YYYY-MM-DD".
export const isOverdue = (due: string, today: string) => due.slice(0, 10) < today;

// The day of a month something falls on: its last one when it has no such day, as the
// backend does for the services it registers (autoregister.go).
export function dayInMonth(month: string, day: number) {
  const date = `${month}-${String(day).padStart(2, "0")}`;
  const last = addDays(`${addMonths(month, 1)}-01`, -1);
  return date < last ? date : last;
}

export interface DuePayment {
  date: string; // "YYYY-MM-DD"
  paid: boolean;
  overdue: boolean;
  service?: RecurringService; // one of the two
  expense?: Expense;
  settled?: { amount: number; usd: boolean }; // what a paid service really cost
}

// What the expenses of a service add up to: those naming it as payee, or else those under
// its category. The ones in BRL, or in USD when there is no other.
function settledBy(own: Expense[], service: string) {
  const named = own.filter((e) => expenseMatchesService({ ...e, category: "" }, service));
  const paid = named.length ? named : own;
  const inBrl = paid.filter((e) => !expenseIsUsd(e));
  const counted = inBrl.length ? inBrl : paid;
  return { amount: Math.round(counted.reduce((sum, e) => sum + e.amount, 0) * 100) / 100, usd: !inBrl.length };
}

// What is or was to be paid in a period: a month, a year or, with "", any time.
// The expenses entered as "a pagar" are those due in it. A recurring service is due
// every month, so a whole year or no period only has the current month's.
export function duePayments(
  services: RecurringService[],
  expenses: Expense[],
  period: string,
  today: string,
): DuePayment[] {
  const ym = isMonth(period) ? period : today.slice(0, 7);
  const entry = (date: string, paid: boolean) => ({ date, paid, overdue: !paid && isOverdue(date, today) });
  return [
    ...(ym.startsWith(period) ? services : [])
      .filter((s) => serviceStarted(s, expenses, ym))
      .map((service) => {
        const own = expenses.filter(
          (e) => expensePaid(e) && expenseMatchesService(e, service.name) && e.date.startsWith(ym),
        );
        return {
          ...entry(dayInMonth(ym, service.exp_day), own.length > 0),
          service,
          ...(own.length && { settled: settledBy(own, service.name) }),
        };
      }),
    ...expenses
      .filter((e) => e.scheduled && e.date.startsWith(period))
      .map((expense) => ({ ...entry(expense.date.slice(0, 10), expensePaid(expense)), expense })),
  ];
}

// A month of a recurring service still to be paid, as the expense that settles it starts.
export interface ServiceToPay {
  key: string; // id of the service
  date: string; // "YYYY-MM-DD"
  overdue: boolean;
  payee: string;
  category: string;
  notes: string;
  amount: number;
  payment_type: "auto" | "manual";
}

// The services without an expense in the period yet, nearest first. As in duePayments, a
// whole year only has those of the current month, so a past year has none.
export const servicesToPay = (services: RecurringService[], expenses: Expense[], period: string, today: string) =>
  duePayments(services, expenses, period, today)
    .flatMap(({ service: s, date, paid, overdue }): ServiceToPay[] =>
      !s || paid
        ? []
        : [
            {
              key: s.id,
              date,
              overdue,
              payee: s.name,
              // A service without its own category names the category after itself,
              // which is what expenses did before they had a payee.
              category: s.category?.trim() || s.name,
              notes: "",
              amount: s.default_amount ?? 0,
              payment_type: s.payment_type === "auto" ? "auto" : "manual",
            },
          ],
    )
    .sort((a, b) => (a.date < b.date ? -1 : 1));

// The date to register a payment on: today or, for one due in a past month, its due
// day, as only an expense of that month settles it.
export const paymentDate = (due: string, today: string) => (due.slice(0, 7) >= today.slice(0, 7) ? today : due);

// Everything late, of any month, oldest first. A service counts from the day it was
// added, so a new one never brings up what was due before it; when that is not known,
// only in the current month. A bill entered in the month under the name of
// its service is the same payment, even when it is not due yet.
export function overduePayments(services: RecurringService[], expenses: Expense[], today: string): DuePayment[] {
  const current = today.slice(0, 7);
  const late = services.flatMap((service) => {
    const own = expenses.filter((e) => expenseMatchesService(e, service.name));
    const added = service.created ? createdDay(service.created) : current;
    return monthsBetween(added.slice(0, 7), current)
      .filter((month) => !own.some((e) => e.date.startsWith(month)))
      .flatMap((month) => duePayments([service], [], month, today))
      .filter((d) => d.date >= added);
  });
  return [...late, ...duePayments([], expenses, "", today)]
    .filter((d) => d.overdue)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export interface ProfitDistribution extends BaseRecord {
  month: string;
  amount: number;
  // IRRF alta renda on this record, in BRL (DARF cód. 1841). Derived, never
  // typed: the law taxes the month as a whole, so the form computes 10% of the
  // month's total and stores each record's share of it, and saving or deleting
  // one record rewrites the share of the others in that month. Summing the
  // records of a month gives the month's withholding.
  irrf?: number;
  notes?: string;
}

// IRRF alta renda (Lei 15.270/2025): a month distributing more than R$50k to
// the same PF is taxed 10% on the *full* month's amount, from 2026 on.
export const IRRF_MONTHLY_LIMIT = 50000;
export const IRRF_RATE = 0.1;
export const IRRF_START_YEAR = 2026;
// What a person may receive in a year with the IRRF withheld still refundable in the
// annual return.
export const IRRF_ANNUAL_LIMIT = 600000;

// Invoices of a month from which the accountant charges the next tier. Not a tax rule,
// though the amount is the same as the IRRF's.
export const INVOICE_MONTHLY_LIMIT = 50000;

// Notes of the distribution that stands for a month's personal expenses paid by
// the company, created on the CNPJ Conta. From IRRF_START_YEAR on the note means
// nothing: another distribution in the month would move its IRRF.
export const PERSONAL_NOTES = "Gastos pessoais";
export const isPersonalDistribution = (d: Pick<ProfitDistribution, "month" | "notes">) =>
  d.notes?.trim() === PERSONAL_NOTES && Number(d.month.slice(0, 4)) < IRRF_START_YEAR;

// Notes to save when a distribution is edited: a personal one moved to a year
// where its note means nothing loses it. Any other edit keeps what was typed.
export const notesAfterEdit = (before: Pick<ProfitDistribution, "month" | "notes">, month: string, notes: string) =>
  isPersonalDistribution(before) && Number(month.slice(0, 4)) >= IRRF_START_YEAR ? "" : notes;

// What the law charges on a month's total. Every stored `irrf` is a share of
// this, and it is what flags a stored value that diverges from the rule. To the cent,
// as the DARF.
const round2 = (v: number) => Math.round(v * 100) / 100;
export const suggestedIrrf = (monthTotal: number, year: number) =>
  year >= IRRF_START_YEAR && monthTotal > IRRF_MONTHLY_LIMIT ? round2(monthTotal * IRRF_RATE) : 0;

type Distributed = Pick<ProfitDistribution, "id" | "month" | "amount">;

// What each distribution of one month owes, by id, always adding up to the month's
// DARF: each its share to the cent and the last one, by date, what is left.
export function irrfShares(records: Distributed[]): Map<string, number> {
  const total = records.reduce((s, d) => s + d.amount, 0);
  const monthIrrf = records.length ? suggestedIrrf(total, Number(records[0].month.slice(0, 4))) : 0;
  const ordered = [...records].sort((a, b) => a.month.slice(0, 10).localeCompare(b.month.slice(0, 10)) || (a.id < b.id ? -1 : 1));
  let left = monthIrrf;
  return new Map(
    ordered.map((d, i) => {
      const share = !monthIrrf ? 0 : i === ordered.length - 1 ? round2(left) : round2((monthIrrf * d.amount) / total);
      left -= share;
      return [d.id, share];
    }),
  );
}

// After any id: a record not stored yet comes last among those of its day.
export const NEW_RECORD = "~";

// What one distribution owes, the other records of its month included. `excludeId` is
// the record itself, when stored.
export function irrfShare(month: string, amount: number, distributions: Distributed[], excludeId?: string) {
  if (!month || !amount) return 0;
  const id = excludeId ?? NEW_RECORD;
  const others = distributions.filter((d) => d.id !== id && d.month.slice(0, 7) === month.slice(0, 7));
  return irrfShares([...others, { id, month, amount }]).get(id)!;
}

// Whether the IRRF stored, of a record or added up, is not what the rule gives.
export const irrfDiverges = (stored: number, expected: number, year: number) =>
  year >= IRRF_START_YEAR && Math.abs(stored - expected) >= 0.01;

// Whether a month's distributions carry IRRF: some was stored, or the rule charges it
// on their total and none was.
export const irrfApplies = (monthTotal: number, stored: number, year: number) =>
  year >= IRRF_START_YEAR && (stored > 0 || suggestedIrrf(monthTotal, year) > 0);

// The distributions, of any year, whose stored IRRF is not their share of the month's.
// What rounding each share may have moved, before the last took the remainder, is not
// a divergence: half a cent for each record of the month.
export const irrfDivergences = (distributions: ProfitDistribution[]) =>
  [...groupBy(distributions, (d) => d.month.slice(0, 7))].flatMap(([month, records]) => {
    if (Number(month.slice(0, 4)) < IRRF_START_YEAR) return [];
    const shares = irrfShares(records);
    return records
      .map((distribution) => ({ distribution, expected: shares.get(distribution.id)! }))
      .filter(({ distribution: d, expected }) =>
        Math.round(Math.abs((d.irrf ?? 0) - expected) * 100) > Math.floor(records.length / 2));
  });

// Easter Sunday, in days counted on from the start of March (35 is April 4th).
// Carter's method, good from 1900 to 2099.
function easterInMarch(year: number): number {
  let moon = ((204 - 11 * (year % 19)) % 30) + 21;
  if (moon > 48) moon -= 1;
  return moon + 7 - ((year + Math.floor(year / 4) + moon + 1) % 7);
}

// Days from Easter to Carnival Monday and Tuesday, Good Friday and Corpus Christi.
const EASTER_HOLIDAYS = [-48, -47, -2, 60];

/**
 * Due date of the IRRF DARF (code 1841): the last business day up to the 20th of
 * the month after the distribution (Lei 11.196/2005, art. 70, I). A 20th without
 * banks moves it earlier, never later. The only holidays it can meet are Nov 20th
 * and those that follow Easter: walking back from the 20th reaches no other.
 *
 * Not the rule of the quarterly DARF, the last business day of the month
 * (`dueDate` in `backend/internal/api/tax_periods.go`).
 *
 * `ym` is "YYYY-MM"; returns "YYYY-MM-DD".
 */
export function irrfDueDate(ym: string): string {
  // Months count from 0 here, so the number in `ym` is already the next month.
  const due = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 20));
  const year = due.getUTCFullYear();
  const holidays = [
    Date.UTC(year, 10, 20),
    ...EASTER_HOLIDAYS.map((days) => Date.UTC(year, 2, easterInMarch(year) + days)),
  ];
  while (due.getUTCDay() % 6 === 0 || holidays.includes(due.getTime())) due.setUTCDate(due.getUTCDate() - 1);
  return due.toISOString().slice(0, 10);
}

// Snapshot of a quarter's IRPJ/CSLL assessment, written by the backend when it locks.
export interface TaxPeriod extends BaseRecord {
  year: number;
  quarter: number; // 1..4
  revenue: number;
  locked: boolean; // false: reopened for correction, the figures are of before that
  base_irpj?: number;
  base_csll?: number;
  irpj: number;
  irpj_adicional: number;
  csll: number;
}

export interface RecurringService extends BaseRecord {
  name: string;
  // Category given to the expense this service posts; empty falls back to the
  // service name.
  category?: string;
  exp_day: number;
  default_amount?: number;
  // Empty (legacy records) is treated as manual.
  payment_type?: "auto" | "manual";
}

// The category new taxes go under.
export const TAX_CATEGORY = "Imposto";

const EXPENSE_CATEGORIES = [
  "HealthInsurance",
  "Internet",
  "Contabilizei",
  "GoWork",
  TAX_CATEGORY,
  "Outros",
];

// Categories that are taxes. Free text, so the case does not count;
// new ones go under TAX_CATEGORY and the other names are what older records carry.
const TAX_CATEGORIES = ["DARF INSS", "DARF CSLL", "DARF IRPJ", "IMPOSTOS", "IMPOSTO"];
const isTaxCategory = (category: string) => TAX_CATEGORIES.includes(category.trim().toUpperCase());
export const isTaxExpense = (e: Expense) => isTaxCategory(e.category);

// What the forms suggest: the known categories plus those already in use. A tax
// is only offered as "Imposto", whatever name the older records carry.
export const expenseCategories = (used: (string | undefined)[]) => [
  ...EXPENSE_CATEGORIES,
  ...used.filter((c) => !isTaxCategory(c ?? "")),
];
