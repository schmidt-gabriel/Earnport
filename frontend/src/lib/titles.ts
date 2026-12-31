// Where each title of Renda Fixa and Tesouro stands, told by the broker's statement:
// nothing about a redemption is typed. All there is stored is the `link` of its lines, the
// answer to "De qual ativo?" (origin.ts). Pure, no React/IO; the backend runs it too.
import { cents, dayOf, type BrokerTransaction } from "./account";
import { statementCover } from "./coverage";
import type { Investment } from "./invest";
import { newestFirst } from "./period";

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
  const paid = day + (weekday === 6 ? 2 : weekday === 0 ? 1 : 0);
  return new Date(paid * 86_400_000).toISOString().slice(0, 10);
}

/** The state of every title. `broker` is the whole statement, oldest first; `today` is "YYYY-MM-DD". */
export function titleStates(titles: Investment[], broker: BrokerTransaction[], today: string): TitleStatus[] {
  // On the last day of a file the credit may still have been to come.
  const cover = statementCover(broker);
  return titles.map((investment): TitleStatus => {
    const lines = broker.filter((t) => t.link === investment.id);
    const total = lines.reduce((sum, t) => sum + cents(t.amount), 0);
    const maturity = investment.maturity?.slice(0, 10) ?? "";
    const matured = !!maturity && maturity < today;
    const over = matured && cover(payday(maturity)) === "full";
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
