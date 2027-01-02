import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { accountCategories, cardCategories, type AccountRule, type AccountTransaction } from "../lib/account";
import type { CardRule, CardTransaction } from "../lib/card";
import { failureText, isUnreachable } from "../lib/errors";
import { num, pb } from "../lib/pb";
import type { PendingItem } from "../lib/pending";
import { NO_CHOICE, SIDE_LABEL, batchDone, batchRules, batchText, chosenCategory, sidesOf, type BatchSide } from "../lib/pendingBatch";
import { LISTS } from "../lib/pendingLists";
import { RECENT, reload, useCollection } from "../lib/useCollection";
import { useFreshItems } from "../lib/usePending";
import { CategoryField } from "./CategoryField";
import { SELECTION_BAR, type useSelection } from "./selection";
import { Button, ErrorText } from "./ui";

const { transactions, rules, purchases, cardRules } = LISTS.pf;
const stale = { staleTime: RECENT };

// The categories of each side, as the form of a single line offers them.
function useCategories(): Record<BatchSide, string[]> {
  const entries = useCollection<AccountTransaction>(transactions.collection, { ...transactions, ...stale }).list.data;
  const names = useCollection<AccountRule>(rules.collection, { ...rules, ...stale }).list.data;
  const bought = useCollection<CardTransaction>(purchases.collection, { ...purchases, ...stale }).list.data;
  const merchants = useCollection<CardRule>(cardRules.collection, { ...cardRules, ...stale }).list.data;
  return useMemo(
    () => ({
      out: accountCategories("out", entries ?? [], names ?? []),
      in: accountCategories("in", entries ?? [], names ?? []),
      card: cardCategories(bought ?? [], merchants ?? []),
    }),
    [entries, names, bought, merchants],
  );
}

const reason = (error: unknown) =>
  (error as { status?: number }).status === 404
    ? "Não foi possível salvar. Atualize o servidor."
    : failureText("Não foi possível salvar.", error);

// The bar of a group of Pendências while its names are being selected: all of them at once,
// the category and how many will take it. Income and spending are picked apart, and a side
// without a category stays as it is. It saves all or nothing.
// A save without an answer may have been made: `onLost` has what to tell once the list shows it.
export function CategoryBatch({
  selection,
  total,
  onCancel,
  onSaved,
  onLost,
}: {
  selection: ReturnType<typeof useSelection<PendingItem>>;
  total: number;
  onCancel: () => void;
  onSaved: (text: string, finished: boolean) => void;
  onLost: (attempt?: { rules: { name: string }[]; text: string; finished: boolean }) => void;
}) {
  const qc = useQueryClient();
  const freshItems = useFreshItems();
  const categories = useCategories();
  const [choices, setChoices] = useState<Partial<Record<BatchSide, typeof NO_CHOICE>>>({});
  const { chosen, all, saving, error, run, toggleAll } = selection;
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus({ preventScroll: true }), []);

  const parts = sidesOf(chosen).map(({ side, items }) => {
    const choice = choices[side] ?? NO_CHOICE;
    return { side, items, choice, category: chosenCategory(choice, categories[side]) };
  });
  const text = batchText(parts);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!text) return;
    let done = "";
    const finished = parts.every((p) => p.category);
    const went = await run(async () => {
      const created = batchRules(parts, await freshItems(chosen[0]));
      let kept = 0;
      if (created.length) {
        const card = chosen[0].opens!.form === "purchase";
        const load = () => reload(qc, (card ? cardRules : rules).collection);
        onLost(undefined);
        try {
          ({ kept } = await pb.send(`/api/${card ? "card" : "account"}/rules`, { method: "POST", body: { rules: created }, requestKey: null }));
        } catch (failure) {
          if (isUnreachable(failure)) {
            onLost({ rules: created, text: batchDone(parts, created, 0), finished });
            void load();
          }
          throw failure;
        }
        await load();
      }
      done = batchDone(parts, created, kept);
    }, reason);
    if (went) onSaved(done, finished);
  }

  return (
    <form
      onSubmit={save}
      aria-label="Categorizar selecionados"
      className={`sticky bottom-[calc(0.5rem+env(safe-area-inset-bottom))] z-10 mt-3 space-y-3 shadow-lg ${SELECTION_BAR}`}
    >
      <div className="flex items-center justify-between gap-4">
        <label className="flex items-center gap-2">
          <input ref={first} type="checkbox" disabled={saving} checked={all} onChange={(e) => toggleAll(e.target.checked)} />
          Selecionar todos
        </label>
        <span role="status" className="tabular-nums text-neutral-500 dark:text-neutral-400">
          {num(chosen.length, 0)} de {num(total, 0)}
        </span>
      </div>
      {parts.length > 0 && (
        <div className={`grid gap-3 ${parts.length > 1 ? "sm:grid-cols-2" : ""}`}>
          {parts.map(({ side, items, choice }) => (
            <div key={side} className="space-y-3">
              <CategoryField
                label={`${SIDE_LABEL[side]} · ${num(items.length, 0)}`}
                none={parts.length > 1 ? "Não mudar" : "Escolha a categoria"}
                categories={categories[side]}
                value={choice}
                disabled={saving}
                onChange={(value) => setChoices({ ...choices, [side]: value })}
              />
            </div>
          ))}
        </div>
      )}
      <ErrorText className="scroll-my-0!">{error}</ErrorText>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" disabled={saving} onClick={onCancel}>Cancelar</Button>
        <Button type="submit" className="min-w-0 wrap-anywhere max-sm:flex-1" disabled={saving || !text}>
          {saving ? "Salvando..." : text ? `Salvar ${text}` : "Salvar"}
        </Button>
      </div>
    </form>
  );
}
