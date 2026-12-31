import { irrfShares, NEW_RECORD, type ProfitDistribution } from "./types";

type Change = {
  // The record as it will stand; absent when it is deleted.
  saved?: { month: string; amount: number };
  // The stored record that is edited or deleted; absent for a new one.
  id?: string;
};

// The IRRF that a change of one distribution leaves: `own`, of the one saved, and that of
// each other record that changes with it, in the month it is in and in the one it left.
// The shares of a month add up to its DARF, so all are to be saved at once.
export function irrfAfter(stored: ProfitDistribution[], { saved, id = NEW_RECORD }: Change) {
  const others = stored.filter((d) => d.id !== id);
  const after = saved ? [...others, { id, ...saved }] : others;
  const months = new Set([saved?.month, stored.find((d) => d.id === id)?.month].map((m) => m?.slice(0, 7)));
  const shares = new Map(
    [...months].flatMap((month) => [...irrfShares(after.filter((d) => d.month.slice(0, 7) === month))]),
  );
  return {
    own: shares.get(id) ?? 0,
    others: others
      .filter((d) => shares.has(d.id) && Math.round(((d.irrf ?? 0) - shares.get(d.id)!) * 100) !== 0)
      .map((d) => ({ id: d.id, irrf: shares.get(d.id)! })),
  };
}
