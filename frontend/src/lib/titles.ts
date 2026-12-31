// Where each title of Renda Fixa and Tesouro stands, told by the broker's statement:
// nothing about a redemption is typed. All there is stored is the `link` of its lines, the
// answer to "De qual ativo?" (origin.ts). Pure, no React/IO; the backend runs it too.
import { cents, dayOf, type BrokerTransaction } from "./account";
import { statementCover } from "./coverage";
import type { Investment } from "./invest";
import { creditsOf, isTaxOf } from "./links";
import { newestFirst } from "./period";

// ---------------------------------------------------------------------------
// States
// ---------------------------------------------------------------------------

/** "waiting": past its maturity, on a day the imported statement does not cover yet. */
export type TitleState = "held" | "waiting" | "redeemed";

export interface TitleStatus {
  investment: Investment;
  state: TitleState;
  credits: BrokerTransaction[]; // tied to it: the redemption and what it paid along the way
  received: number | null; // its credits less their taxes; null while no credit is a redemption
  date: string; // of the redemption, "" while there is none
}

// One credit of this many tenths of what was applied redeems the title. A smaller one is
// something it paid, and several never add up to a redemption.
const FULL = 7;

const isoDay = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);

// The day itself, or the Monday after it on a weekend.
function businessDay(day: number) {
  const weekday = (((day + 4) % 7) + 7) % 7; // 1970-01-01 was a Thursday
  return day + (weekday === 6 ? 2 : weekday === 0 ? 1 : 0);
}

/** The state of every title. `broker` is the whole statement, oldest first; `today` is "YYYY-MM-DD". */
export function titleStates(titles: Investment[], broker: BrokerTransaction[], today: string): TitleStatus[] {
  const cover = statementCover(broker);
  // Paid on the maturity or, after a holiday or by a slow bank, on the business day after it.
  const paid = (maturity: string) => {
    const due = businessDay(dayOf(maturity));
    return [due, businessDay(due + 1)].every((day) => cover(isoDay(day)) === "full");
  };
  return titles.map((investment): TitleStatus => {
    const credits = creditsOf(investment.id, broker);
    const taxes = broker.filter((t) => t.link === investment.id && isTaxOf(t, credits));
    const maturity = investment.maturity?.slice(0, 10) ?? "";
    const matured = !!maturity && maturity < today;
    const over = matured && paid(maturity);
    const full = credits.filter((t) => cents(t.amount) * 10 >= cents(investment.amount ?? 0) * FULL);
    // Past the maturity, whatever came then is all there will be.
    const redemption = full.length || !over ? full : credits.filter((t) => t.date.slice(0, 10) >= maturity);
    const [largest] = [...redemption].sort((a, b) => b.amount - a.amount);
    const total = [...credits, ...taxes].reduce((sum, t) => sum + cents(t.amount), 0);
    return {
      investment,
      state: largest || over ? "redeemed" : matured ? "waiting" : "held",
      credits,
      received: largest ? total / 100 : null,
      date: largest ? largest.date.slice(0, 10) : over ? maturity : "",
    };
  });
}

/** The titles still held, those waiting for the statement included. All about the carteira of today starts here. */
export const heldTitles = (states: TitleStatus[]) =>
  states.filter((s) => s.state !== "redeemed").map((s) => s.investment);

export const NO_CREDIT = "Crédito não encontrado";

/** The titles redeemed with no credit in the statement, but for those told to have it elsewhere. */
export const missingCredits = (states: TitleStatus[]) =>
  states.filter((s) => s.state === "redeemed" && s.received === null && !s.investment.credit_elsewhere);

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
