// What explains each line of the broker's statement. The app never guesses the words of a
// line it does not know, and never drops one either: what nothing explains is asked, "De
// qual ativo?", and the answer is the `link` of the line. Pure, no React/IO; the backend runs it too.
import {
  EARNINGS,
  FIXED_INCOME,
  FUND_NOTES,
  TESOURO,
  TRANSFER,
  brokerKind,
  cents,
  dayOf,
  type BrokerTransaction,
} from "./account";
import { NO_ASSET, linkOf, matchAssets, type AssetMatch } from "./assets";
import { holdingCost, readDividends, tickerKey, type FiiHolding } from "./fiis";
import { contractedRateOf, isTesouro, yieldFor, type Investment, type Rates } from "./invest";
import type { TitleStatus } from "./titles";

export const QUESTION = "De qual ativo?";
export const NO_ANSWER = "De nenhum";

export type Origin =
  | "answered" // said by hand to be of a title, of a fund or of none
  | "transfer"
  | "dividend" // of a fund registered, or a payment and the line that took it back
  | "purchase" // paired with a title or a fund
  | "listed" // in the differences already: a purchase or a fund not registered, or a wrong amount
  | "empty" // no money moved
  | "asked";

interface Assets {
  titles: Investment[];
  fiis: FiiHolding[];
}

/** One origin for each line, by id: whatever has no other is asked. */
export function lineOrigins(
  broker: BrokerTransaction[],
  { titles, fiis }: Assets,
  matches: AssetMatch[] = matchAssets(broker, { titles, fiis }),
): Map<string, Origin> {
  const assets = [...titles, ...fiis];
  const { paid, undone } = readDividends(broker, fiis);
  const dividends = new Set([...paid.map((d) => d.id), ...undone]);
  const inMatch = new Map(matches.flatMap((m) => m.lines.map((id) => [id, m.status] as const)));
  const originOf = (t: BrokerTransaction): Origin => {
    const match = inMatch.get(t.id);
    if (linkOf(t, assets)) return "answered";
    if (!cents(t.amount)) return "empty";
    if (match === "ok") return "purchase";
    // "unknown": bought before a sale, so no cost tells whether it is right.
    if (match) return match === "unknown" ? "asked" : "listed";
    if (dividends.has(t.id)) return "dividend";
    return brokerKind(t) === TRANSFER ? "transfer" : "asked";
  };
  return new Map(broker.map((t) => [t.id, originOf(t)]));
}

export function askedLines(broker: BrokerTransaction[], assets: Assets, matches?: AssetMatch[]) {
  const origins = lineOrigins(broker, assets, matches);
  return broker.filter((t) => origins.get(t.id) === "asked");
}

/** Whether its answer can be given or changed: not what the statement itself explains. */
export const answerable = (origin?: Origin) => origin === "answered" || origin === "asked" || origin === "listed";

/** How an answer is shown, the question itself while there is none. */
export function answerLabel(link: string, { titles, fiis }: Assets) {
  if (link === NO_ASSET) return NO_ANSWER;
  return titles.find((i) => i.id === link)?.name ?? fiis.find((f) => f.id === link)?.ticker ?? QUESTION;
}

// ---------------------------------------------------------------------------
// The likeliest assets
// ---------------------------------------------------------------------------

const NEAR = 7; // days after the maturity, or between a credit and its tax
const TITLE_KINDS = [FIXED_INCOME, TESOURO];
// More than a fund pays at once, over what it cost.
const DIVIDEND = 0.03;

// More than any title gives, for one whose estimate has no rate: 25% a year.
const mostWorth = (amount: number, days: number) => amount * Math.pow(1.25, days / 365);

function titlePoints(line: BrokerTransaction, { investment: inv, lines, problem }: TitleStatus, rates: Rates) {
  const day = dayOf(line.date);
  const kind = brokerKind(line);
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
}

function fundPoints(line: BrokerTransaction, fii: FiiHolding) {
  const ticker = tickerKey(fii.ticker);
  const text = line.description.toUpperCase();
  let points = 0;
  if (text.includes(ticker)) points += 12;
  else if (text.includes(ticker.slice(0, 4))) points += 8; // of another class, or badly written
  if (brokerKind(line) === EARNINGS) points += 3;
  if (Math.abs(line.amount) <= holdingCost(fii) * DIVIDEND) points += 2;
  return points;
}

export interface Candidate {
  id: string;
  name: string;
  amount?: number; // applied, for a title
  maturity?: string;
}

/**
 * What a line may be of, the likeliest first. A title: of its kind, matured on that day or a
 * little before, with an amount between what was applied and the estimate, and with no
 * credit yet; money going out goes with the title that got a credit around that day. A
 * fund: named in the text, or with an amount it could pay. Never tied without being picked.
 */
export function candidatesFor(line: BrokerTransaction, states: TitleStatus[], fiis: FiiHolding[], rates: Rates): Candidate[] {
  const day = dayOf(line.date);
  const titles = states
    .filter(({ investment: inv }) => !inv.applied_at || dayOf(inv.applied_at) <= day)
    .map((s) => ({
      points: titlePoints(line, s, rates),
      apart: s.investment.maturity ? Math.abs(dayOf(s.investment.maturity) - day) : Infinity,
      candidate: { id: s.investment.id, name: s.investment.name, amount: s.investment.amount ?? 0, maturity: s.investment.maturity },
    }));
  const funds = fiis.map((f) => ({ points: fundPoints(line, f), apart: Infinity, candidate: { id: f.id, name: f.ticker } }));
  return [...titles, ...funds]
    .sort(
      (a, b) =>
        b.points - a.points ||
        (a.apart === b.apart ? 0 : a.apart - b.apart) ||
        (a.candidate.name < b.candidate.name ? -1 : 1),
    )
    .map((c) => c.candidate);
}

/** Those worth a tap of their own. A note of the stock exchange buys or sells, and is no dividend. */
export const likeliest = (line: BrokerTransaction, candidates: Candidate[]) =>
  brokerKind(line) === FUND_NOTES ? [] : candidates.slice(0, 3);
