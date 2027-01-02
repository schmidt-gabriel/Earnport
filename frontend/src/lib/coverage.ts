// Which months have their statement (or invoice) stored in full. Feeds the
// alerts and tells the forecast what it can average. Pure, no React/IO.
//
// Transaction dates are the bank's wall clock stored as if it were UTC, so their
// text is already the local day. `created` is real UTC and has to be converted.
import { statementGaps, type StatementRow } from "./account";
import { addMonths, type CardInvoice, type CardTransaction } from "./card";
import { MODULE_NAME, moduleOf, type Mode } from "./mode";
import { MONTHS, fmtDate, monthYear } from "./period";
import { PAGE_NAME, ROUTES } from "./routes";

// "open" is still running: the current month, or an invoice that has not closed.
export type PeriodState = "complete" | "partial" | "missing" | "open";

export interface Period {
  month: string; // "YYYY-MM"
  state: PeriodState;
  whole: boolean; // complete from its first day on, so it can be averaged
  lastDay: string; // of what is stored, "" when nothing is
}

const pad = (n: number) => String(n).padStart(2, "0");

// The device's calendar day of a moment.
export const localDay = (moment: Date) =>
  `${moment.getFullYear()}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}`;

// The same for a stored `created` ("2026-06-01 01:00:00.000Z").
export const createdDay = (created: string) => localDay(new Date(created.replace(" ", "T")));

const importedOn = (rows: { created: string }[]) =>
  createdDay(rows.reduce((last, r) => (r.created > last ? r.created : last), ""));

export const monthsBetween = (first: string, last: string) => {
  const months: string[] = [];
  for (let m = first; m <= last; m = addMonths(m, 1)) months.push(m);
  return months;
};

export function groupBy<T>(rows: T[], keyOf: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(keyOf(row));
    if (group) group.push(row);
    else groups.set(keyOf(row), [row]);
  }
  return groups;
}

// A bank statement, month by month from the first one stored to the current one.
// A past month is complete when something later is stored, or when it was
// imported after it ended. Expects oldest first; `today` is "YYYY-MM-DD".
export function statementPeriods(rows: { date: string; created: string }[], today: string): Period[] {
  if (!rows.length) return [];
  const byMonth = groupBy(rows, (r) => r.date.slice(0, 7));
  const first = rows[0].date;
  const latest = rows[rows.length - 1].date.slice(0, 7);
  const current = today.slice(0, 7);
  return monthsBetween(first.slice(0, 7), current).map((month) => {
    const stored = byMonth.get(month) ?? [];
    const ended = () => latest > month || importedOn(stored) >= `${addMonths(month, 1)}-01`;
    const state = month === current ? "open" : !stored.length ? "missing" : ended() ? "complete" : "partial";
    return {
      month,
      state,
      whole: state === "complete" && (month > first.slice(0, 7) || first.slice(8, 10) === "01"),
      lastDay: stored.at(-1)?.date.slice(0, 10) ?? "",
    };
  });
}

// How much of a day the stored statements cover. "part": the first or last day of a
// stretch, which a file may have cut partway. "none": before, after, in a gap told by
// the balance or in a month with nothing stored. Expects oldest first.
export function statementCover(rows: StatementRow[]): (date: string) => "full" | "part" | "none" {
  const day = (date: string) => date.slice(0, 10);
  const first = day(rows[0]?.date ?? "");
  const last = day(rows.at(-1)?.date ?? "");
  const gaps = statementGaps(rows).map((g) => ({ from: day(g.from), to: day(g.to) }));
  const edges = new Set([first, last, ...gaps.flatMap((g) => [g.from, g.to])]);
  const months = new Set(rows.map((r) => r.date.slice(0, 7)));
  return (date) => {
    const d = day(date);
    if (edges.has(d)) return "part";
    const stored = d > first && d < last && months.has(d.slice(0, 7));
    return stored && !gaps.some((g) => d > g.from && d < g.to) ? "full" : "none";
  };
}

export interface CardDays {
  card_closing_day?: number; // 0 or missing = not set
  card_due_day?: number;
}

// The day the invoice due in `month` closes, "" without both days. Closing on or
// after the due day means it closed in the month before.
export function closingDate(month: string, { card_closing_day: closing, card_due_day: due }: CardDays) {
  if (!closing || !due) return "";
  const at = closing >= due ? addMonths(month, -1) : month;
  const length = new Date(Number(at.slice(0, 4)), Number(at.slice(5, 7)), 0).getDate();
  return `${at}-${pad(Math.min(closing, length))}`;
}

// Card invoices by month, from the first one stored. With the closing day known,
// an invoice is due once that day has passed and partial when imported before
// that. Without it only a missing one can be told, and an invoice counts as
// closed when its month is over or a later one is stored.
export function invoicePeriods(
  invoices: CardInvoice[],
  purchases: CardTransaction[],
  days: CardDays,
  today: string,
): Period[] {
  if (!invoices.length) return [];
  const byInvoice = groupBy(purchases, (p) => p.invoice);
  const stored = new Map(invoices.map((i) => [i.month, byInvoice.get(i.id) ?? []]));
  const months = [...stored.keys()].sort();
  const latest = months[months.length - 1];
  const current = today.slice(0, 7);
  // An invoice closes at most one month before the one it is due in.
  const next = addMonths(current, 1);
  return monthsBetween(months[0], latest > next ? latest : next).flatMap((month): Period[] => {
    const rows = stored.get(month) ?? [];
    const closing = closingDate(month, days);
    const closed = closing ? closing < today : month < current || (month === current && latest > month);
    let state: PeriodState;
    if (rows.length) state = !closed ? "open" : closing && importedOn(rows) <= closing ? "partial" : "complete";
    else if (closing ? closed : month <= current) state = "missing";
    else return [];
    return [{ month, state, whole: state === "complete", lastDay: rows.reduce((d, r) => (r.date > d ? r.date : d), "").slice(0, 10) }];
  });
}

export const wholeMonths = (periods: Period[]) => periods.filter((p) => p.whole).map((p) => p.month);

export interface CoverageAlert {
  key: string;
  source: "statement" | "invoice";
  page: string; // route of the page that imports it
  month: string;
  state: "partial" | "missing" | "open"; // open: nothing yet for the current month, not a problem
  lastDay: string; // of what is stored, on a partial one
  // Last day the bank still exports all that is missing; "part" when only the
  // end of it is still there, "gone" when none is. Unset when it does not apply.
  download?: string;
}

const EXPORT_DAYS = 90;

const dayMonth = (day: string) => fmtDate(day).slice(0, 5);

export const addDays = (day: string, count: number) =>
  new Date(Date.parse(day) + count * 86_400_000).toISOString().slice(0, 10);

// Of the account of a side. The bank of the CPF one only exports the last 90 days.
export function statementAlerts(periods: Period[], today: string, side: Mode): CoverageAlert[] {
  return periods.flatMap((p): CoverageAlert[] => {
    if (p.state === "complete" || (p.state === "open" && p.lastDay)) return [];
    const alert = { key: `statement:${p.month}`, source: "statement" as const, page: ROUTES[side].account, month: p.month, state: p.state, lastDay: p.lastDay };
    if (side === "pj" || p.state === "open") return [alert];
    // The last day stored may itself be cut short.
    const until = addDays(p.lastDay || `${p.month}-01`, EXPORT_DAYS);
    const lastUntil = addDays(`${addMonths(p.month, 1)}-01`, EXPORT_DAYS - 1);
    return [{ ...alert, download: until >= today ? until : lastUntil >= today ? "part" : "gone" }];
  });
}

// What is missing: "Extrato de novembro só até 12/11", with the year when it is not today's.
export function alertText({ source, month, state, lastDay }: CoverageAlert, today: string) {
  const name = (month.slice(0, 4) === today.slice(0, 4) ? MONTHS[Number(month.slice(5, 7)) - 1] : monthYear(month)).toLowerCase();
  if (source === "invoice") return `Fatura de ${name} ${state === "missing" ? "não importada" : "importada antes de fechar"}`;
  if (state === "partial") return `Extrato de ${name} só até ${dayMonth(lastDay)}`;
  return `Extrato de ${name} ${state === "open" ? "ainda " : ""}não importado`;
}

// How long the bank still has it, "" when that does not apply.
export function alertDeadline({ download }: CoverageAlert) {
  if (!download) return "";
  if (download === "part") return "O banco só tem uma parte";
  if (download === "gone") return "O banco não exporta mais";
  return `Prazo para baixar: ${dayMonth(download)}`;
}

// What it is missing from, as the menu names it: "Conta CPF", "Cartão CPF" or "Conta CNPJ".
export const alertSource = ({ page }: CoverageAlert) => `${PAGE_NAME[page]} ${MODULE_NAME[moduleOf(page)]}`;

// Where its file is imported, with the form open.
export const alertImport = ({ page }: CoverageAlert) => `${page}?new=1`;

export const invoiceAlerts = (periods: Period[]): CoverageAlert[] =>
  periods.flatMap((p) =>
    p.state === "missing" || p.state === "partial"
      ? [{ key: `invoice:${p.month}`, source: "invoice" as const, page: ROUTES.pf.card, month: p.month, state: p.state, lastDay: p.lastDay }]
      : [],
  );
