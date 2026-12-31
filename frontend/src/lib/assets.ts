import { brokerKind, cents, dayOf, type BrokerTransaction } from "./account";
import { holdingCost, readDividends, tickerKey, type FiiHolding } from "./fiis";
import { isTesouro, type Investment } from "./invest";

// The last link of Distribuição de lucros -> Conta -> Conta investimento ->
// Ativos: what the broker's statement shows as bought or received against what is
// registered in Renda Fixa, Tesouro and FIIs. A redeemed title counts like any other, as
// its purchase is still there. Dividends come from the statement itself, so only their
// fund is looked for. Read only.

export type AssetGroup = "Tesouro Direto" | "Renda Fixa" | "Bolsa" | "Rendimentos";

/** `link` of a line that is of no asset. */
export const NO_ASSET = "none";

/** The answer given for a line, "" when nobody did or when the asset it names is gone. */
export const linkOf = (t: BrokerTransaction, assets: { id: string }[]) =>
  t.link === NO_ASSET || assets.some((a) => a.id === t.link) ? (t.link ?? "") : "";

export interface AssetMatch {
  group: AssetGroup;
  name: string;
  date: string; // empty: the record has no date of its own
  statement: number;
  registered: number;
  // "unknown": the statement cannot tell (bought before it, or a cost after a sale).
  status: "ok" | "not-registered" | "not-in-statement" | "different" | "unknown";
  lines: string[]; // ids of the purchases it is about
}

// What the statement and the records disagree on.
export const assetDifferences = (matches: AssetMatch[]) =>
  matches.filter((m) => m.status !== "ok" && m.status !== "unknown");

export const assetNote = (m: AssetMatch) => {
  if (m.status === "not-in-statement") return "Não está no extrato";
  if (m.status === "different") return "Diferença";
  if (m.group === "Tesouro Direto" || m.group === "Renda Fixa") return `Não está em ${m.group}`;
  return "Não está em Fundos Imobiliários";
};

interface Side {
  id?: string; // of the line
  name: string;
  date: string;
  amount: number;
}

const MATCH_DAYS = 5;
// Bolsa notes carry fees and the average price is rounded, so they never match a
// holding's cost to the cent.
const FEES = 0.001;

const sum = (list: Side[]) => list.reduce((total, s) => total + s.amount, 0);
const ids = (list: Side[]) => list.flatMap((s) => s.id ?? []);
const near = (a: string, b: string) => !a || !b || Math.abs(dayOf(a) - dayOf(b)) <= MATCH_DAYS;

// Pairs purchases with records: one to one first, then a record made of several
// purchases (a Tesouro title bought in parts). What is left on both sides is a
// difference, not two unrelated lines.
function pair(
  group: AssetGroup,
  bought: Side[],
  records: Side[],
  // `sold`: funds were sold, so what is held says nothing of all that was bought.
  options: { tolerance: number; from: string; sold: boolean },
): AssetMatch[] {
  const same = (a: number, b: number) => Math.abs(cents(a) - cents(b)) <= Math.round(cents(b) * options.tolerance);
  const matches: AssetMatch[] = [];
  let purchases = [...bought];
  let left: Side[] = [];

  for (const r of records) {
    const p = purchases.find((x) => same(x.amount, r.amount) && near(x.date, r.date));
    if (!p) {
      left.push(r);
      continue;
    }
    purchases = purchases.filter((x) => x !== p);
    matches.push({ group, name: r.name, date: p.date, statement: p.amount, registered: r.amount, status: "ok", lines: ids([p]) });
  }

  left = left.filter((r) => {
    const parts: Side[] = [];
    for (const p of purchases) {
      if (r.date && dayOf(p.date) < dayOf(r.date) - MATCH_DAYS) continue;
      parts.push(p);
      if (same(sum(parts), r.amount)) break;
    }
    if (parts.length < 2 || !same(sum(parts), r.amount)) return true;
    purchases = purchases.filter((p) => !parts.includes(p));
    matches.push({
      group,
      name: r.name,
      date: parts[parts.length - 1].date,
      statement: sum(parts),
      registered: r.amount,
      status: "ok",
      lines: ids(parts),
    });
    return false;
  });

  // Bought before the statement starts, so its purchase cannot be there.
  const older = left.filter((r) => r.date && dayOf(r.date) < dayOf(options.from));
  left = left.filter((r) => !older.includes(r));

  // Each private title is one purchase, so a wrong amount belongs to the one
  // bought around that day.
  if (group === "Renda Fixa") {
    left = left.filter((r) => {
      const p = purchases.find((x) => r.date && near(x.date, r.date));
      if (!p) return true;
      purchases = purchases.filter((x) => x !== p);
      matches.push({ group, name: r.name, date: p.date, statement: p.amount, registered: r.amount, status: "different", lines: ids([p]) });
      return false;
    });
  } else if (purchases.length && left.length) {
    const statement = sum(purchases);
    const registered = sum(left);
    matches.push({
      group,
      name: left.map((r) => r.name).join(", "),
      date: purchases[purchases.length - 1].date,
      statement,
      registered,
      status: same(statement, registered) ? "ok" : options.sold ? "unknown" : "different",
      lines: ids(purchases),
    });
    return matches;
  }
  for (const p of purchases) {
    matches.push({
      group,
      name: p.name,
      date: p.date,
      statement: p.amount,
      registered: 0,
      status: options.sold ? "unknown" : "not-registered",
      lines: ids([p]),
    });
  }
  for (const r of left) {
    // Without a date it may well be older than the statement.
    const status = r.date ? "not-in-statement" : "unknown";
    matches.push({ group, name: r.name, date: r.date, statement: 0, registered: r.amount, status, lines: [] });
  }
  return matches;
}

const titleOf = (t: BrokerTransaction) => t.description.split("|").pop()!.trim();

export function matchAssets(
  broker: BrokerTransaction[],
  assets: { titles: Investment[]; fiis: FiiHolding[] },
): AssetMatch[] {
  const last = broker[broker.length - 1];
  if (!last) return [];
  const from = broker[0].date;
  // What somebody answered for is no purchase to look for, nor is a dividend.
  const income = readDividends(broker, assets.fiis);
  const dividends = new Set([...income.paid.map((d) => d.id), ...income.undone]);
  const rows = (kind: string) =>
    broker.filter((t) => brokerKind(t) === kind && !dividends.has(t.id) && !linkOf(t, [...assets.titles, ...assets.fiis]));
  const compare = (group: AssetGroup, records: Side[], tolerance = 0) => {
    const all = rows(group);
    return pair(
      group,
      all.filter((t) => t.amount < 0).map((t) => ({ id: t.id, name: titleOf(t), date: t.date, amount: -t.amount })),
      [...records].sort((a, b) => a.date.localeCompare(b.date)),
      { tolerance, from, sold: group === "Bolsa" && broker.some((t) => brokerKind(t) === group && t.amount > 0) },
    );
  };
  // A purchase after the last imported statement is simply not there yet.
  const covered = (s: Side) => !s.date || dayOf(s.date) <= dayOf(last.date);
  const titles = (tesouro: boolean) =>
    assets.titles
      .filter((i) => isTesouro(i) === tesouro && (i.amount ?? 0) > 0)
      .map((i) => ({ name: i.name, date: i.applied_at ?? "", amount: i.amount ?? 0 }))
      .filter(covered);

  // The dividends are the statement's own; what may lack is the fund that pays them.
  // Registering it settles them all, so they are one line.
  const registered = new Set(assets.fiis.map((f) => tickerKey(f.ticker)));
  const unknown = new Map<string, AssetMatch>();
  for (const { id, ticker, date, amount } of income.paid) {
    if (registered.has(ticker)) continue;
    const known = unknown.get(ticker);
    const statement = (cents(known?.statement ?? 0) + cents(amount)) / 100;
    const lines = [...(known?.lines ?? []), id];
    unknown.set(ticker, { group: "Rendimentos", name: ticker, date, statement, registered: 0, status: "not-registered", lines });
  }

  return [
    ...compare("Tesouro Direto", titles(true)),
    ...compare("Renda Fixa", titles(false)),
    ...compare(
      "Bolsa",
      assets.fiis.filter((f) => holdingCost(f) > 0).map((f) => ({ name: f.ticker, date: "", amount: holdingCost(f) })),
      FEES,
    ),
    ...unknown.values(),
  ];
}
