// Where each title of Renda Fixa and Tesouro stands, told by the broker's statement:
// nothing about a redemption is typed. The only thing stored is the `link` of a line, the
// id of the title it belongs to or NO_TITLE. Pure, no React/IO; the backend runs it too.
import {
  FUND_NOTES,
  EARNINGS,
  FIXED_INCOME,
  TESOURO,
  TRANSFER,
  brokerKind,
  cents,
  dayOf,
  statementGaps,
  type BrokerTransaction,
} from "./account";
import { contractedRateOf, isTesouro, yieldFor, type Investment, type Rates } from "./invest";
import { newestFirst } from "./period";

/** `link` of a line that belongs to no title. */
export const NO_TITLE = "none";

// ---------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------

const TICKER = /\b[A-Z]{4}\d{1,2}\b/;
const TITLE_KINDS = [FIXED_INCOME, TESOURO];

/**
 * Whether a line may belong to a title: not a transfer, a fund bought or sold, nor what a
 * fund paid. How the broker words a redemption or its tax was never seen, so anything else may.
 */
export function mayBeOfTitle(t: BrokerTransaction): boolean {
  const kind = brokerKind(t);
  if (!cents(t.amount) || kind === TRANSFER || kind === FUND_NOTES) return false;
  return kind !== EARNINGS || !TICKER.test(t.description);
}

/** The link of a line, "" when nobody said or when the title it names is gone. */
export const linkOf = (t: BrokerTransaction, titles: Investment[]) =>
  t.link === NO_TITLE || titles.some((i) => i.id === t.link) ? (t.link ?? "") : "";

/**
 * The lines to ask "De qual título?". Money going out under the name of a title is a
 * purchase, compared with what is registered (assets.ts), and never asked here.
 */
export const askedLines = (broker: BrokerTransaction[], titles: Investment[]) =>
  broker.filter(
    (t) => mayBeOfTitle(t) && !linkOf(t, titles) && (t.amount > 0 || !TITLE_KINDS.includes(brokerKind(t))),
  );

// ---------------------------------------------------------------------------
// States
// ---------------------------------------------------------------------------

/** "waiting": past its maturity, on a day the imported statement does not cover yet. */
export type TitleState = "held" | "waiting" | "redeemed";

export interface TitleStatus {
  investment: Investment;
  state: TitleState;
  lines: BrokerTransaction[]; // tied to it
  received: number | null; // the sum of its lines, taxes included; null when nothing came in
  date: string; // of the redemption, "" while there is none
  /** "missing": redeemed with no credit tied. "below": too little came in for a full redemption. */
  problem: "missing" | "below" | null;
}

// Before the maturity, less than this share of what was applied is a part of the title, or
// something it paid, and not its redemption.
const FULL = 0.7;

// The day a maturity is paid: on a weekend, the Monday after it.
function payday(maturity: string) {
  const day = dayOf(maturity);
  const weekday = (((day + 4) % 7) + 7) % 7; // 1970-01-01 was a Thursday
  return day + (weekday === 6 ? 2 : weekday === 0 ? 1 : 0);
}

/**
 * The statement covers a day when it goes on after it, as the file may have been exported
 * halfway through its last day, and no stretch around that day is missing.
 */
function coverage(broker: BrokerTransaction[]) {
  if (!broker.length) return () => false;
  const first = dayOf(broker[0].date);
  const last = dayOf(broker[broker.length - 1].date);
  const gaps = statementGaps(broker).map((g) => [dayOf(g.from), dayOf(g.to)]);
  return (day: number) => first <= day && day < last && !gaps.some(([from, to]) => from <= day && day <= to);
}

/** The state of every title. `broker` is the whole statement, oldest first; `today` is "YYYY-MM-DD". */
export function titleStates(titles: Investment[], broker: BrokerTransaction[], today: string): TitleStatus[] {
  const covers = coverage(broker);
  return titles.map((investment): TitleStatus => {
    const lines = broker.filter((t) => t.link === investment.id);
    const total = lines.reduce((sum, t) => sum + cents(t.amount), 0);
    const maturity = investment.maturity?.slice(0, 10) ?? "";
    const matured = !!maturity && maturity < today;
    const over = matured && covers(payday(maturity));
    const full = total > 0 && total >= cents(investment.amount ?? 0) * FULL;
    const redeemed = over || full;
    const largest = lines.reduce<BrokerTransaction | null>((a, b) => (a && a.amount >= b.amount ? a : b), null);
    return {
      investment,
      state: redeemed ? "redeemed" : matured ? "waiting" : "held",
      lines,
      received: total > 0 ? total / 100 : null,
      date: !redeemed ? "" : total > 0 ? largest!.date.slice(0, 10) : maturity,
      problem: redeemed ? (total > 0 ? null : "missing") : lines.length ? "below" : null,
    };
  });
}

/** The titles still held, those waiting for the statement included. All about the carteira of today starts here. */
export const heldTitles = (states: TitleStatus[]) =>
  states.filter((s) => s.state !== "redeemed").map((s) => s.investment);

export const PROBLEM_NOTE = { missing: "Crédito não encontrado", below: "Abaixo do aplicado" };

/** What the statement leaves open about the titles, one per title. */
export const titleProblems = (states: TitleStatus[]) =>
  states.flatMap((s) =>
    s.problem
      ? [{
          investment: s.investment,
          note: PROBLEM_NOTE[s.problem],
          date: s.date || s.lines[s.lines.length - 1].date,
          amount: s.problem === "missing"
            ? (s.investment.amount ?? 0)
            : s.lines.reduce((sum, t) => sum + cents(t.amount), 0) / 100,
        }]
      : [],
  );

// ---------------------------------------------------------------------------
// Resgatados
// ---------------------------------------------------------------------------

export interface Redemption {
  investment: Investment;
  date: string;
  amount: number;
  received: number | null;
  result: number | null;
}

const resultOf = (amount: number, received: number | null) =>
  received === null ? null : (cents(received) - cents(amount)) / 100;

/** The redeemed ones, newest first, by name within a day. */
export function redemptions(states: TitleStatus[]): Redemption[] {
  const rows = states
    .filter((s) => s.state === "redeemed")
    .sort((a, b) => a.investment.name.localeCompare(b.investment.name, "pt-BR"));
  return newestFirst(rows, (s) => s.date).map(({ investment, date, received }) => {
    const amount = investment.amount ?? 0;
    return { investment, date, amount, received, result: resultOf(amount, received) };
  });
}

/** One credit missing leaves the total without what came in, not with a part of it. */
export function redemptionTotals(rows: Redemption[]) {
  const sum = (values: number[]) => values.reduce((total, v) => total + cents(v), 0) / 100;
  const amount = sum(rows.map((r) => r.amount));
  const received = rows.some((r) => r.received === null) ? null : sum(rows.map((r) => r.received ?? 0));
  return { amount, received, result: resultOf(amount, received) };
}

// ---------------------------------------------------------------------------
// De qual título?
// ---------------------------------------------------------------------------

const NEAR = 7; // days after the maturity, or between a credit and its tax
const YEAR = 365;

/** More than any title gives, for one whose estimate has no rate: 25% a year. */
export const mostWorth = (amount: number, days: number) => amount * Math.pow(1.25, Math.max(days, 0) / YEAR);

/**
 * The titles a line may be of, the likeliest first: of its kind, matured on that day or a
 * little before, with an amount between what was applied and the estimate, and with no
 * credit yet. Money going out goes with the title that got a credit around that day. Never tied without being picked.
 */
export function candidatesFor(line: BrokerTransaction, states: TitleStatus[], rates: Rates): Investment[] {
  const day = dayOf(line.date);
  const kind = brokerKind(line);
  const score = ({ investment: inv, lines, problem }: TitleStatus) => {
    const amount = inv.amount ?? 0;
    const applied = inv.applied_at ? dayOf(inv.applied_at) : day;
    const maturity = inv.maturity ? dayOf(inv.maturity) : null;
    let points = 0;
    if (TITLE_KINDS.includes(kind)) points += (kind === TESOURO) === isTesouro(inv) ? 4 : -4;
    if (maturity !== null && day >= maturity) points += day - maturity <= NEAR ? 4 : 1;
    if (line.amount > 0) {
      const days = Math.max(0, Math.min(day, maturity ?? day) - applied);
      const estimate = contractedRateOf(inv) ? yieldFor(amount, inv, rates, days) : null;
      const most = estimate ? (amount + estimate.grossGain) * 1.02 : mostWorth(amount, days);
      if (line.amount >= amount * 0.98 && line.amount <= most) points += 4;
      if (problem === "missing") points += 1;
      if (lines.some((t) => t.id !== line.id && t.amount > 0)) points -= 6; // it got its credit
    } else if (lines.some((t) => t.amount > 0 && Math.abs(dayOf(t.date) - day) <= NEAR)) points += 6;
    return points;
  };
  const distance = (inv: Investment) => (inv.maturity ? Math.abs(dayOf(inv.maturity) - day) : Infinity);
  return states
    .filter(({ investment: inv }) => !inv.applied_at || dayOf(inv.applied_at) <= day)
    .map((s) => ({ investment: s.investment, points: score(s) }))
    .sort((a, b) => {
      const [x, y] = [distance(a.investment), distance(b.investment)];
      return b.points - a.points || (x === y ? 0 : x - y) || (a.investment.name < b.investment.name ? -1 : 1);
    })
    .map((c) => c.investment);
}
