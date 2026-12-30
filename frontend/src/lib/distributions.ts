import { irrfShare, type ProfitDistribution } from "./types";

type Change = {
  // The record as it will stand; absent when it is deleted.
  saved?: { month: string; amount: number };
  // The stored record that is edited or deleted; absent for a new one.
  id?: string;
};

// What a change of one distribution does to the IRRF of the others, which are shares of
// the same month: those that no longer match their share, of the month it is in and of
// the one it left. To be saved along with the change, never after it.
export function irrfRewrites(stored: ProfitDistribution[], { saved, id }: Change): { id: string; irrf: number }[] {
  const others = stored.filter((d) => d.id !== id);
  const after = saved ? [...others, { id: "", ...saved }] : others;
  const months = [saved?.month, stored.find((d) => d.id === id)?.month].map((m) => m?.slice(0, 7));
  return others
    .filter((d) => months.includes(d.month.slice(0, 7)))
    .map((d) => ({ id: d.id, before: d.irrf ?? 0, irrf: irrfShare(d.month, d.amount, after, d.id) }))
    .filter((d) => Math.abs(d.before - d.irrf) >= 0.01)
    .map((d) => ({ id: d.id, irrf: d.irrf }));
}
