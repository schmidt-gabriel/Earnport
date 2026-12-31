// What explains each line of the broker's statement. The app never guesses the words of a
// line it does not know, and never drops one either: what nothing explains is asked, "De
// qual ativo?", and the answer is the `link` of the line. Pure, no React/IO; the backend runs it too.
import { OTHER } from "./card";
import {
  EARNINGS,
  FIXED_INCOME,
  TESOURO,
  TRANSFER,
  brokerKind,
  cents,
  dayOf,
  type BrokerTransaction,
} from "./account";
import { matchAssets, type AssetMatch } from "./assets";
import { readDividends, tickerKey, type FiiHolding } from "./fiis";
import { contractedRateOf, isTesouro, yieldFor, type Investment, type Rates } from "./invest";
import { NO_ASSET, answersOf, isTaxOf, isTrade, looksBought } from "./links";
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
  const answers = answersOf(broker, { titles, fiis });
  const { paid, undone } = readDividends(broker, fiis);
  const dividends = new Set([...paid.map((d) => d.id), ...undone]);
  const inMatch = new Map(matches.flatMap((m) => m.lines.map((id) => [id, m.status] as const)));
  const originOf = (t: BrokerTransaction): Origin => {
    const match = inMatch.get(t.id);
    if (answers.has(t.id)) return "answered";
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

/**
 * The kind each line is summed under in Movimentação. The answer wins over the text, and only
 * a dividend of a fund is a Rendimento, so the sum is the one of Fundos Imobiliários.
 */
export function lineKinds(broker: BrokerTransaction[], { titles, fiis }: Assets): (t: BrokerTransaction) => string {
  const answers = answersOf(broker, { titles, fiis });
  const { paid, undone } = readDividends(broker, fiis);
  const dividends = new Set([...paid.map((d) => d.id), ...undone]);
  return (t) => {
    if (dividends.has(t.id)) return EARNINGS;
    const answer = answers.get(t.id);
    const title = titles.find((i) => i.id === answer);
    if (title) return isTesouro(title) ? TESOURO : FIXED_INCOME;
    const kind = brokerKind(t);
    return kind === EARNINGS || (answer && !looksBought(t)) ? OTHER : kind;
  };
}

/** How an answer is shown, the question itself while there is none. */
export function answerLabel(link: string, { titles, fiis }: Assets) {
  if (link === NO_ASSET) return NO_ANSWER;
  return titles.find((i) => i.id === link)?.name ?? fiis.find((f) => f.id === link)?.ticker ?? QUESTION;
}

// ---------------------------------------------------------------------------
// The likeliest assets
// ---------------------------------------------------------------------------

export interface Candidate {
  id: string;
  name: string;
  amount?: number; // applied, for a title
  maturity?: string;
}

/**
 * What a line may be of, the likeliest first: the fund its text names, or the title whose
 * credit it taxes; then a title of its kind still to be credited with an amount like this; then by
 * how far the maturity is. Money that bought or sold has none, but for a tax worded as a title.
 */
export function candidatesFor(line: BrokerTransaction, states: TitleStatus[], fiis: FiiHolding[]): Candidate[] {
  if (isTrade(line)) return [];
  const day = dayOf(line.date);
  const kind = brokerKind(line);
  const fits = ({ investment: inv, credits }: TitleStatus) => {
    const like = line.amount / (inv.amount || Infinity);
    const years = inv.applied_at ? (day - dayOf(inv.applied_at)) / 365 : 1;
    const sameKind = ![TESOURO, FIXED_INCOME].includes(kind) || (kind === TESOURO) === isTesouro(inv);
    return sameKind && like >= 0.9 && like <= 1.05 + 0.2 * years && !credits.some((t) => t.id !== line.id && t.amount >= line.amount / 2);
  };
  const titles = states
    .filter((s) => !s.investment.applied_at || dayOf(s.investment.applied_at) <= day)
    .map((s) => {
      const { id, name, amount = 0, maturity } = s.investment;
      const rank = isTaxOf(line, s.credits) ? 0 : fits(s) ? 1 : 3;
      return { rank, apart: maturity ? Math.abs(dayOf(maturity) - day) : Infinity, candidate: { id, name, amount, maturity } };
    });
  if (looksBought(line)) return ranked(titles.filter((t) => t.rank === 0));
  const text = line.description.toUpperCase();
  const funds = fiis.map((f) => {
    // Its first letters too: the ticker may come badly written, or be of another class.
    const rank = text.includes(tickerKey(f.ticker).slice(0, 4)) ? 0 : kind === EARNINGS ? 2 : 3;
    return { rank, apart: Infinity, candidate: { id: f.id, name: f.ticker } };
  });
  return ranked([...titles, ...funds]);
}

const ranked = (list: { rank: number; apart: number; candidate: Candidate }[]) =>
  list
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        (a.apart === b.apart ? 0 : a.apart - b.apart) ||
        (a.candidate.name < b.candidate.name ? -1 : 1),
    )
    .map((c) => c.candidate);

/**
 * What to confirm before a credit is tied to a title: "above" what it could be worth by
 * then or, before the maturity, a redemption of only a "part" of it, as the whole title leaves the carteira.
 */
export function doubtOf(line: BrokerTransaction, inv: Investment, rates: Rates): "above" | "part" | null {
  const amount = inv.amount ?? 0;
  if (line.amount <= 0 || !amount) return null;
  const day = dayOf(line.date);
  const maturity = inv.maturity ? dayOf(inv.maturity) : Infinity;
  const days = Math.max(0, Math.min(day, maturity) - (inv.applied_at ? dayOf(inv.applied_at) : day));
  const gain = contractedRateOf(inv) ? (yieldFor(amount, inv, rates, days)?.grossGain ?? 0) : 0;
  const worth = Math.max(amount + gain, inv.current_value ?? 0);
  if (line.amount > worth * 1.5) return "above";
  return day < maturity && line.amount >= amount * 0.7 && line.amount < worth * 0.9 ? "part" : null;
}
