import { cents, dayOf, fundIncome, type BrokerTransaction } from "./account";
import { statementCover } from "./coverage";
import { looksBought } from "./links";
import { fmtDate, newestFirst } from "./period";
import type { BaseRecord } from "./types";

export interface FiiHolding extends BaseRecord {
  ticker: string;
  name?: string;
  broker?: string;
  quantity: number;
  average_price: number;
  current_price: number;
  quoted_at?: string;
  notes?: string;
}

/** Typed by hand, from before dividends were read from the statement. */
export interface FiiDividend extends BaseRecord {
  fii: string;
  payment_date: string;
  amount: number;
  notes?: string;
}

export interface Dividend {
  id: string;
  ticker: string;
  date: string;
  amount: number;
  typed?: FiiDividend; // set when the statement does not reach its day
}

/** How a ticker is compared: typed as "abcd11" it is still ABCD11. */
export const tickerKey = (ticker: string) => ticker.trim().toUpperCase();

/**
 * The dividends the broker's statement shows, oldest first. One taken back later is left
 * out with its reversal, a negative line of the same fund and amount: both are `undone`.
 * A line somebody answered for counts as told, whatever its text or sign, unless it bought or sold.
 */
export function readDividends(broker: BrokerTransaction[], fiis: Pick<FiiHolding, "id" | "ticker">[]) {
  const registered = new Set(fiis.map((f) => tickerKey(f.ticker)));
  const tickers = new Map(fiis.map((f) => [f.id, tickerKey(f.ticker)]));
  let paid: Dividend[] = [];
  const reversed: Dividend[] = [];
  const undone: string[] = [];
  for (const t of broker) {
    const { id, date, amount, description, link } = t;
    if (link) {
      const ticker = tickers.get(link);
      if (ticker !== undefined && cents(amount) && !looksBought(t)) paid.push({ id, ticker, date, amount });
      continue;
    }
    const income = fundIncome(description);
    if (!income || !(income.sure || registered.has(income.ticker))) continue;
    const line = { id, ticker: income.ticker, date, amount };
    if (amount < 0) reversed.push(line);
    else if (amount > 0) paid.push(line);
  }
  for (const r of reversed) {
    const payment = paid
      .filter((d) => d.ticker === r.ticker && cents(d.amount) === -cents(r.amount) && dayOf(d.date) <= dayOf(r.date))
      .at(-1);
    if (!payment) continue;
    paid = paid.filter((d) => d !== payment);
    undone.push(payment.id, r.id);
  }
  return { paid, undone };
}

export const statementDividends = (broker: BrokerTransaction[], fiis: Pick<FiiHolding, "id" | "ticker">[]) =>
  readDividends(broker, fiis).paid;

// The payment day typed may be off by a weekend or a holiday.
const SAME_PAYMENT_DAYS = 5;
// And the amount, by a rounding or a cota more or less.
const SAME_PAYMENT = 0.1;

/**
 * Every dividend received, newest first. The statement is the only source for the days it
 * covers; a typed record counts only outside them. On a day that may be cut short, and
 * around it, it gives way to the line of the same payment.
 */
export function receivedDividends(broker: BrokerTransaction[], fiis: FiiHolding[], typed: FiiDividend[]): Dividend[] {
  const lines = statementDividends(broker, fiis);
  const cover = statementCover(broker);
  const tickers = new Map(fiis.map((f) => [f.id, tickerKey(f.ticker)]));
  const used = typed.flatMap((record): Dividend[] => {
    const { id, payment_date: date, amount } = record;
    const ticker = tickers.get(record.fii) ?? "";
    const told = lines.some((l) => {
      const apart = Math.abs(dayOf(l.date) - dayOf(date));
      const close = Math.abs(l.amount - amount) <= amount * SAME_PAYMENT;
      return l.amount > 0 && l.ticker === ticker && (apart === 0 || (apart <= SAME_PAYMENT_DAYS && close));
    });
    return told || cover(date) === "full" ? [] : [{ id, ticker, date, amount, typed: record }];
  });
  return newestFirst([...lines, ...used], (d) => d.date);
}

/** Said until the first import of the month (`today` is "YYYY-MM-DD"), "" after it. */
export function dividendNotice(broker: BrokerTransaction[], today: string) {
  const last = broker.at(-1)?.date;
  if (!last) return "Os proventos chegam com o extrato da corretora.";
  return last.slice(0, 7) < today.slice(0, 7) ? `Proventos depois de ${fmtDate(last)} chegam com o extrato.` : "";
}

export const holdingCost = (fii: FiiHolding) => fii.quantity * fii.average_price;
/** Market value; without a quote, the cost (quantity × average price). */
export const holdingValue = (fii: FiiHolding) =>
  fii.quantity * (fii.current_price > 0 ? fii.current_price : fii.average_price);
export const holdingChange = (fii: FiiHolding) => holdingValue(fii) - holdingCost(fii);
export const holdingChangePct = (fii: FiiHolding) =>
  holdingCost(fii) > 0 ? (holdingChange(fii) / holdingCost(fii)) * 100 : 0;

const PRICE_DAYS = 30;

/**
 * Held funds whose price is to be updated (`today` is "YYYY-MM-DD"): older than 30 days, or
 * of a day nobody told. One without a price counts whatever its date, as `holdingValue`
 * shows its cost in silence.
 */
export const oldPrices = (fiis: FiiHolding[], today: string) =>
  fiis.filter(
    ({ quantity, current_price, quoted_at }) =>
      quantity > 0 && (!(current_price > 0) || !quoted_at || dayOf(today) - dayOf(quoted_at) > PRICE_DAYS),
  );

/**
 * The day a price being edited is of, as "YYYY-MM-DD", while nobody picks another: today
 * once it changes, and the one stored when it is back to what it was.
 */
export const priceDay = (stored: Pick<FiiHolding, "current_price" | "quoted_at">, price: number | null, today: string) =>
  price === stored.current_price ? (stored.quoted_at ?? "").slice(0, 10) : today;

export type FiiSort = "date" | "name";

/** "date": order of registration (`created`), oldest first, missing last; "name": ticker A-Z. */
export function sortFiis(list: FiiHolding[], sort: FiiSort = "date"): FiiHolding[] {
  const ticker = (a: FiiHolding, b: FiiHolding) =>
    a.ticker.localeCompare(b.ticker, "pt-BR", { sensitivity: "base" });
  // Missing `created` sorts last, like positions() in lib/invest.ts.
  const created = (a: FiiHolding, b: FiiHolding) => {
    const x = a.created ?? "";
    const y = b.created ?? "";
    if (x === y) return 0;
    if (!x) return 1;
    if (!y) return -1;
    return x < y ? -1 : 1;
  };
  return [...list].sort((a, b) =>
    sort === "name" ? ticker(a, b) || created(a, b) : created(a, b) || ticker(a, b),
  );
}

export function fiiTotals(holdings: FiiHolding[], dividends: { amount: number }[]) {
  const cost = holdings.reduce((sum, fii) => sum + holdingCost(fii), 0);
  const value = holdings.reduce((sum, fii) => sum + holdingValue(fii), 0);
  return {
    cost,
    value,
    change: value - cost,
    changePct: cost > 0 ? ((value - cost) / cost) * 100 : 0,
    dividends: dividends.reduce((sum, dividend) => sum + dividend.amount, 0),
  };
}
