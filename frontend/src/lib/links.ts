// The answers to "De qual ativo?" (origin.ts) that count. A line's `link` is the id of a title
// or fund or NO_ASSET, and money that bought or sold something is never what an asset paid:
// tied to one all the same, it is taken as not answered. Pure, no React/IO.
import {
  FIXED_INCOME,
  FUND_NOTES,
  TESOURO,
  brokerKind,
  cents,
  dayOf,
  type BrokerTransaction,
} from "./account";

/** `link` of a line that is of no asset. */
export const NO_ASSET = "none";

const TAX_DAYS = 7;

/** A note of the stock exchange, bought or sold, or what says it is a purchase, undone or not. */
export const isTrade = (t: BrokerTransaction) => brokerKind(t) === FUND_NOTES || /\bCOMPRA/i.test(t.description);

/** Money out under the name of a title: bought, unless a credit beside it makes it a tax. */
export const looksBought = (t: BrokerTransaction) =>
  isTrade(t) || (t.amount < 0 && [TESOURO, FIXED_INCOME].includes(brokerKind(t)));

/** What a title paid, redemption or not. */
export const creditsOf = (id: string, broker: BrokerTransaction[]) =>
  broker.filter((t) => t.link === id && t.amount > 0 && !isTrade(t));

/** Money out on the day of a credit of the title or in the next ones, and less than it: its tax. */
export const isTaxOf = (t: BrokerTransaction, credits: BrokerTransaction[]) =>
  t.amount < 0 &&
  !isTrade(t) &&
  credits.some((c) => {
    const days = dayOf(t.date) - dayOf(c.date);
    return days >= 0 && days <= TAX_DAYS && cents(-t.amount) < cents(c.amount);
  });

/** The answer of each line that has one, by id. One that names an asset that is gone is none. */
export function answersOf(
  broker: BrokerTransaction[],
  { titles, fiis }: { titles: { id: string }[]; fiis: { id: string }[] },
): Map<string, string> {
  const credits = new Map(titles.map((i) => [i.id, creditsOf(i.id, broker)]));
  const funds = new Set(fiis.map((f) => f.id));
  const counts = (t: BrokerTransaction, link: string) => {
    if (link === NO_ASSET) return true;
    if (funds.has(link)) return !looksBought(t);
    const paid = credits.get(link);
    return !!paid && (!looksBought(t) || isTaxOf(t, paid));
  };
  return new Map(broker.flatMap((t) => (t.link && counts(t, t.link) ? [[t.id, t.link] as const] : [])));
}
