// Several names of Pendências given a category at once: what can be selected, how it is
// told apart and what is saved. Pure.
import { merchantKey } from "./card";
import type { PendingItem } from "./pending";
import { currentItem } from "./pendingForms";

// Income and spending have categories of their own (partyKey); the card has one list.
export type BatchSide = "out" | "in" | "card";

export const SIDE_LABEL: Record<BatchSide, string> = { out: "Saídas", in: "Entradas", card: "Nomes" };

// A name without a category, the only lines answered together.
export const isNamed = (i: PendingItem) => !!i.opens?.name;
export const nameOf = (i: PendingItem) => i.opens!.name!;

const sideOf = (i: PendingItem): BatchSide =>
  i.opens!.form === "purchase" ? "card" : nameOf(i).startsWith("in:") ? "in" : "out";

// The selected lines, those with a category of their own side apart.
export const sidesOf = (chosen: PendingItem[]) =>
  (["out", "in", "card"] as const)
    .map((side) => ({ side, items: chosen.filter((i) => sideOf(i) === side) }))
    .filter((s) => s.items.length);

// What a category picker holds: one of the list, or NEW_CATEGORY and the name typed.
export interface CategoryChoice {
  selected: string; // "" for none yet
  typed: string;
}
export const NEW_CATEGORY = "\u0000new";
export const NO_CHOICE: CategoryChoice = { selected: "", typed: "" };

// Typing an existing name in another case must not split the category.
export function chosenCategory({ selected, typed }: CategoryChoice, categories: string[]) {
  if (selected !== NEW_CATEGORY) return selected;
  const name = typed.trim();
  return categories.find((c) => merchantKey(c) === merchantKey(name)) ?? name;
}

export interface BatchPart {
  category: string; // "" while none was picked: that side stays as it is
  items: PendingItem[];
}

const picked = (parts: BatchPart[]) => parts.filter((p) => p.category && p.items.length);

// "105 em Compras e 4 em Renda", "" with nothing to save.
export const batchText = (parts: BatchPart[]) =>
  picked(parts).map((p) => `${p.items.length} em ${p.category}`).join(" e ");

// The rules to create, of the names still without a category in the lines of now. The one of
// each name is what the form of a single line saves.
export const batchRules = (parts: BatchPart[], now: PendingItem[]) =>
  picked(parts).flatMap((p) =>
    p.items.filter((i) => currentItem(i, now)).map((i) => ({ name: nameOf(i), category: p.category })),
  );

// Whether the names of a save without an answer have all left the lines of now: it was made.
export const landed = (rules: { name: string }[], now: PendingItem[]) =>
  !now.some((i) => isNamed(i) && rules.some((r) => r.name === nameOf(i)));

// What is told afterwards, with how many were left alone for being settled meanwhile.
export function batchDone(parts: BatchPart[], rules: { category: string }[], kept: number) {
  const asked = picked(parts).reduce((sum, p) => sum + p.items.length, 0);
  const skipped = asked - rules.length + kept;
  const left = skipped === 1 ? "1 já não estava pendente." : skipped ? `${skipped} já não estavam pendentes.` : "";
  const saved = rules.length - kept;
  if (!saved) return left;
  const categories = [...new Set(rules.map((r) => r.category))];
  return [`${saved} ${saved === 1 ? "salvo" : "salvos"} em ${categories.join(" e ")}.`, left].filter(Boolean).join(" ");
}
