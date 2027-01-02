// Pessoa Física forecast: what repeats every month, averaged over the complete
// periods, plus the card installments still to come. Pure, no React/IO.
import {
  BILLS,
  CARD_BILL,
  POWER,
  WATER,
  accountCategoryOf,
  cents,
  partyOf,
  sideOf,
  type AccountTransaction,
} from "./account";
import { addMonths, byPayee, categoryOf, installmentForecast, payeeOf, type MonthInvoice } from "./card";
import { groupBy } from "./coverage";

export type RecurringMark = "repeat" | "once";

export interface RecurringRule {
  id: string;
  key: string; // categoryRule() or nameRule()
  mark: RecurringMark;
}

export const categoryRule = (category: string) => `category:${category}`;
export const nameRule = (nameKey: string) => `name:${nameKey}`;
// Rules saved before payeeOf() carry one spelling of the name.
export const currentKey = (key: string) =>
  key.startsWith(nameRule("")) ? nameRule(payeeOf(key.slice(nameRule("").length)).key) : key;

export type Source = "account" | "card";

export interface ForecastName {
  key: string; // nameRule()
  name: string;
  average: number;
  sources: Source[];
}

export interface ForecastGroup {
  key: string; // categoryRule()
  category: string;
  average: number;
  names: ForecastName[];
}

const FORECAST_MONTHS = 6;
const HISTORY = 12; // periods averaged, at most: a year
const HABIT = 3; // periods a name has to show up in to repeat by default...
const HABIT_WINDOW = 6; // ...among the latest ones, or 3 times a year would do

const MONTHLY_BILLS = [WATER, POWER, BILLS];
const REPEATING = new Set([...MONTHLY_BILLS, "Mercado", "Combustível", "Assinaturas"]);
// One-off by nature, however many months it takes: works and trips end, and a
// shop seen every month did not sell the same thing.
const ONE_OFF = new Set(["Obra/Reforma", "Viagem", "Compras"]);

interface Spent {
  source: Source;
  period: string;
  date: string;
  category: string;
  name: string;
  nameKey: string; // payeeOf()
  amount: number; // negative when it came back
}

const total = (list: { amount: number }[]) => list.reduce((s, i) => s + i.amount, 0);

const grouped = <T>(list: T[], keyOf: (item: T) => string) => [...groupBy(list, keyOf).values()];

// Periods of a source in which this was really spent: a payment returned in the
// same month never happened.
const paidPeriods = (list: Spent[], source: Source) =>
  grouped(list.filter((s) => s.source === source), (s) => s.period)
    .filter((period) => cents(total(period)) > 0)
    .map(([first]) => first.period);

// Installments due in a month: those of its own invoice when it is already
// stored, else what the invoice before it still has to come.
function installmentsOf(month: string, invoices: MonthInvoice[]) {
  const base = invoices
    .filter((i) => i.month <= month)
    .reduce<MonthInvoice | null>((last, i) => (last && last.month > i.month ? last : i), null);
  if (!base) return 0;
  return base.month === month
    ? total(base.transactions.filter((t) => t.installments))
    : (installmentForecast(base.month, base.transactions).find((f) => f.month === month)?.amount ?? 0);
}

// `months` are the complete ones of each source (wholeMonths in coverage.ts).
// The account counts by calendar month and the card by invoice month, each over
// its own periods, and the two averages add up.
export function forecast({
  transactions,
  accountRules,
  invoices,
  cardRules,
  marks,
  months,
  today,
}: {
  transactions: AccountTransaction[];
  accountRules: Map<string, string>;
  invoices: MonthInvoice[];
  cardRules: Map<string, string>;
  marks: Map<string, RecurringMark>;
  months: Record<Source, string[]>;
  today: string; // "YYYY-MM-DD"
}) {
  const periods: Record<Source, string[]> = {
    account: [...months.account].sort().slice(-HISTORY),
    card: [...months.card].sort().slice(-HISTORY),
  };
  const account = transactions.flatMap((t): Spent[] => {
    const period = t.date.slice(0, 7);
    if (!periods.account.includes(period)) return [];
    const category = accountCategoryOf(t, accountRules);
    // The card is counted from its invoices, not from the payment.
    if (sideOf(t, category) !== "out" || category === CARD_BILL) return [];
    const name = partyOf(t.description);
    return [
      { source: "account", period, date: t.date, category, name, nameKey: payeeOf(name).key, amount: -t.amount },
    ];
  });
  const card = invoices
    .filter((i) => periods.card.includes(i.month))
    .flatMap((i) =>
      i.transactions
        .filter((t) => !t.installments && t.amount > 0)
        .map((t): Spent => ({
          source: "card",
          period: i.month,
          date: t.date,
          category: categoryOf(t, cardRules),
          name: t.merchant,
          nameKey: payeeOf(t.merchant).key,
          amount: t.amount,
        })),
    );
  const spent = [...account, ...card];

  // Still a habit: enough periods, the latest one among them.
  const habits = new Set(
    grouped(spent, (s) => s.nameKey)
      .filter((list) =>
        (["account", "card"] as const).some((source) => {
          const recent = periods[source].slice(-HABIT_WINDOW);
          const seen = paidPeriods(list, source).filter((period) => recent.includes(period));
          return seen.length >= HABIT && seen.includes(recent.at(-1) ?? "");
        }),
      )
      .map(([first]) => first.nameKey),
  );
  const repeats = (category: string, nameKey: string) => {
    const mark = marks.get(nameRule(nameKey)) ?? marks.get(categoryRule(category));
    if (mark) return mark === "repeat";
    return REPEATING.has(category) || (!ONE_OFF.has(category) && habits.has(nameKey));
  };

  const recurring: ForecastGroup[] = [];
  const oneOff: ForecastGroup[] = [];
  for (const list of grouped(spent, (s) => s.category)) {
    const { category } = list[0];
    // A bill paid on the 1st of the next month leaves a month without one, which
    // is no month without water.
    const divisor = (source: Source) =>
      MONTHLY_BILLS.includes(category) ? paidPeriods(list, source).length : periods[source].length;
    const divisors = { account: divisor("account"), card: divisor("card") };
    const average = (items: Spent[]) => items.reduce((s, i) => s + i.amount / (divisors[i.source] || 1), 0);
    const names = byPayee(list, (s) => s.name)
      .map(({ key, name, rows }) => ({
        nameKey: key,
        key: nameRule(key),
        name,
        average: average(rows),
        sources: [...new Set(rows.map((r) => r.source))],
      }))
      .filter((n) => cents(n.average) !== 0)
      .sort((a, b) => b.average - a.average);
    for (const [groups, repeating] of [[recurring, true], [oneOff, false]] as const) {
      const own = names.filter((n) => repeats(category, n.nameKey) === repeating);
      if (!own.length) continue;
      groups.push({
        key: categoryRule(category),
        category,
        average: own.reduce((s, n) => s + n.average, 0),
        names: own.map(({ key, name, average, sources }) => ({ key, name, average, sources })),
      });
    }
  }
  const sorted = (groups: ForecastGroup[]) => groups.sort((a, b) => b.average - a.average);
  const sum = (groups: ForecastGroup[]) => groups.reduce((s, g) => s + g.average, 0);
  const recurringAverage = sum(recurring);

  return {
    periods: { account: periods.account.length, card: periods.card.length },
    recurring: sorted(recurring),
    oneOff: sorted(oneOff),
    recurringAverage,
    oneOffAverage: sum(oneOff),
    months: Array.from({ length: FORECAST_MONTHS }, (_, i) => {
      const month = addMonths(today.slice(0, 7), i + 1);
      const installments = installmentsOf(month, invoices);
      return { month, installments, recurring: recurringAverage, total: recurringAverage + installments };
    }),
  };
}
