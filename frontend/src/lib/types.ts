import { addMonths } from "./card";
import { addDays, createdDay, monthsBetween } from "./coverage";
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
  // Who was paid ("Unimed"); the category groups it ("Health insurance").
  // Optional: records created before the field existed only carry a category.
  payee?: string;
  category: string;
  amount: number;
  notes?: string;
  // Created as a future expense ("a pagar"); shows in the Overview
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

// How an expense is labelled: its payee, or the category for records saved
// before expenses had a payee of their own.
export const expenseLabel = (e: Expense) => e.payee?.trim() || e.category;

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

export interface DuePayment {
  date: string; // "YYYY-MM-DD"
  paid: boolean;
  overdue: boolean;
  service?: RecurringService; // one of the two
  expense?: Expense;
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
        const paid = expenses.some(
          (e) => expensePaid(e) && expenseMatchesService(e, service.name) && e.date.startsWith(ym),
        );
        return { ...entry(`${ym}-${String(service.exp_day).padStart(2, "0")}`, paid), service };
      }),
    ...expenses
      .filter((e) => e.scheduled && e.date.startsWith(period))
      .map((expense) => ({ ...entry(expense.date.slice(0, 10), expensePaid(expense)), expense })),
  ];
}

// The date to register a payment on: today or, for one due in a past month, its due
// day (the month's last when it has no such day), as only an expense of that month
// settles it.
export function paymentDate(due: string, today: string) {
  if (due.slice(0, 7) >= today.slice(0, 7)) return today;
  const last = addDays(`${addMonths(due.slice(0, 7), 1)}-01`, -1);
  return due < last ? due : last;
}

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
// this, and it is what flags a stored value that diverges from the rule.
export const suggestedIrrf = (monthTotal: number, year: number) =>
  year >= IRRF_START_YEAR && monthTotal > IRRF_MONTHLY_LIMIT ? monthTotal * IRRF_RATE : 0;

// What one distribution owes: its share of what the law charges on its month, the
// other records of the month included. `excludeId` is the record itself, when stored.
export function irrfShare(month: string, amount: number, distributions: ProfitDistribution[], excludeId?: string) {
  if (!month || !amount) return 0;
  const ym = month.slice(0, 7);
  const others = distributions
    .filter((d) => d.id !== excludeId && d.month.slice(0, 7) === ym)
    .reduce((s, d) => s + d.amount, 0);
  const monthIrrf = suggestedIrrf(others + amount, Number(ym.slice(0, 4)));
  return monthIrrf ? Math.round(((monthIrrf * amount) / (others + amount)) * 100) / 100 : 0;
}

// Whether the IRRF stored, of a record or added up, is not what the rule gives.
export const irrfDiverges = (stored: number, expected: number, year: number) =>
  year >= IRRF_START_YEAR && Math.abs(stored - expected) >= 0.01;

// Whether a month's distributions carry IRRF: some was stored, or the rule charges it
// on their total and none was.
export const irrfApplies = (monthTotal: number, stored: number, year: number) =>
  year >= IRRF_START_YEAR && (stored > 0 || suggestedIrrf(monthTotal, year) > 0);

// The distributions, of any year, whose stored IRRF is not their share of the month's.
export const irrfDivergences = (distributions: ProfitDistribution[]) =>
  distributions
    .map((distribution) => {
      const { id, month, amount } = distribution;
      return { distribution, expected: irrfShare(month, amount, distributions, id) };
    })
    .filter(({ distribution: d, expected }) => irrfDiverges(d.irrf ?? 0, expected, Number(d.month.slice(0, 4))));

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
