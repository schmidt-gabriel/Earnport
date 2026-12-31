// The periods picked at the top of the pages. A period is a whole year ("2026")
// or one month of it ("2026-03"), which is what the dates in it start with. Pure.

const FIRST_YEAR = 2023; // first year with data

// Limits of the date and month fields (Input in components/ui.tsx), as a year typed
// halfway ("0206") is a valid date.
const DATE_LIMITS = { min: "2000-01-01", max: "2099-12-31" };
export function dateLimits(type?: string) {
  if (type === "month") return { min: DATE_LIMITS.min.slice(0, 7), max: DATE_LIMITS.max.slice(0, 7) };
  return type === "date" ? DATE_LIMITS : undefined;
}

export const MONTHS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

export const MONTH_SHORT = MONTHS.map((m) => m.slice(0, 3));

// "2026-11" -> "Nov/26" and, from any date in it, "Novembro/2026"
export const monthLabel = (month: string) =>
  `${MONTH_SHORT[Number(month.slice(5, 7)) - 1]}/${month.slice(2, 4)}`;
// The same inside a sentence, where a month is in lower case: "nov/26".
export const monthInText = (month: string) => monthLabel(month).toLowerCase();
export const monthYear = (date: string) => `${MONTHS[Number(date.slice(5, 7)) - 1]}/${date.slice(0, 4)}`;

// The date a new record starts with: today, or none when the period on screen does not hold
// it, as the record would then be saved out of sight.
export const newDate = (period: string, today: string) => (today.startsWith(period) ? today : "");

// "2026-06-26 ..." -> "26/06/2026" for display.
export const fmtDate = (pbDate?: string) => {
  if (!pbDate) return "";
  const [y, m, d] = pbDate.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};

export const isMonth = (period: string) => period.length > 4;

// What the header of a page says it shows: "Dezembro de 2026", "Ano de 2026".
export const periodLabel = (period: string) => {
  if (!period) return "";
  const year = period.slice(0, 4);
  return isMonth(period) ? `${MONTHS[Number(period.slice(5, 7)) - 1]} de ${year}` : `Ano de ${year}`;
};

// The same for the card, whose months are those of its invoices.
export const invoicesLabel = (period: string) => {
  if (!period) return "";
  return isMonth(period) ? `Fatura de ${periodLabel(period).toLowerCase()}` : `Faturas de ${period}`;
};

const ymOf = (year: number, index: number) => `${year}-${String(index + 1).padStart(2, "0")}`;

export const currentMonth = (today = new Date()) => ymOf(today.getFullYear(), today.getMonth());

// Oldest first, up to the current year.
export function yearOptions(today = new Date()): number[] {
  const years: number[] = [];
  for (let y = FIRST_YEAR; y <= today.getFullYear(); y++) years.push(y);
  return years;
}

// "YYYY-MM", oldest first, up to the current month.
export const monthOptions = (today = new Date()) =>
  yearOptions(today)
    .flatMap((y) => MONTHS.map((_, i) => ymOf(y, i)))
    .filter((m) => m <= currentMonth(today));

// What a page may be set to: the years and months above, plus any other its records
// are dated in, so that none is out of reach for being dated ahead or mistyped.
export function periodOptions(dates: string[], today = new Date()) {
  const months = new Set([...monthOptions(today), ...dates.filter(Boolean).map((d) => d.slice(0, 7))]);
  const years = new Set([...months].map((m) => m.slice(0, 4)));
  return { years: [...years].sort(), months: [...months].sort() };
}

// The month of a period: the one picked or, in a whole year, the current month
// (December in past years).
export const monthOf = (period: string, today = new Date()) => {
  if (isMonth(period)) return period;
  return Number(period) === today.getFullYear() ? currentMonth(today) : `${period}-12`;
};

// What a page opens on, among the months with data (oldest first).
export const latestMonth = (months: string[]) => months.at(-1) ?? "";
export const latestYear = (months: string[]) => latestMonth(months).slice(0, 4);
export const currentOrLatestMonth = (months: string[], today = new Date()) =>
  months.includes(currentMonth(today)) ? currentMonth(today) : latestMonth(months);

// The period picked while there is data in it, else what the page opens on.
// Nothing picked yet is "", which a picked year never is.
export const periodOf = (picked: string, months: string[], opening: string) =>
  picked && months.some((m) => m.startsWith(picked)) ? picked : opening;

// A list with dates as the pages show it, whatever the order it came in. Those of the
// same day keep theirs.
export const newestFirst = <T>(rows: T[], dateOf: (row: T) => string): T[] =>
  [...rows].sort((a, b) => dateOf(b).localeCompare(dateOf(a)));
