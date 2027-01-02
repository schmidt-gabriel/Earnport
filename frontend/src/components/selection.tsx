import { useState, type ReactNode } from "react";
import { brl, num } from "../lib/pb";
import { useSubmit } from "../lib/useSubmit";
import { CardTitle, ErrorText } from "./ui";

// Rows picked by checkbox to be changed together. What is no longer offered leaves
// the selection by itself, so after a failure only what is left stays selected.
export function useSelection<T>(items: T[], idOf: (item: T) => string) {
  const [ids, setIds] = useState<Set<string>>(new Set());
  const { saving, error, setError, run } = useSubmit();
  const chosen = items.filter((item) => ids.has(idOf(item)));

  function toggle(id: string) {
    const next = new Set(ids);
    if (!next.delete(id)) next.add(id);
    setIds(next);
  }
  async function save(change: (chosen: T[]) => Promise<unknown>) {
    if (await run(() => change(chosen), "Não foi possível salvar tudo.")) setIds(new Set());
  }
  return {
    ids,
    chosen,
    saving,
    error,
    setError,
    run,
    toggle,
    save,
    all: items.length > 0 && chosen.length === items.length,
    several: items.length > 1,
    toggleAll: (on: boolean) => setIds(new Set(on ? items.map(idOf) : [])),
  };
}

// What can be done with the selection, in reach wherever the list is.
export const SELECTION_BAR =
  "rounded-lg border border-neutral-200 bg-white p-3 text-sm dark:border-neutral-700 dark:bg-neutral-900";

// The heading of a list with checkboxes and, once something is selected, what can be
// done with it. `children` are the buttons, beside the total or, with `options` there, below.
export function SelectionHeader({
  title,
  selection,
  total,
  options,
  children,
}: {
  title: string;
  selection: ReturnType<typeof useSelection>;
  total: number;
  options?: ReactNode;
  children: ReactNode;
}) {
  const { chosen, all, several, toggleAll, error } = selection;
  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <CardTitle>{title}</CardTitle>
        {several && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              aria-label={`Selecionar todos: ${title}`}
              checked={all}
              onChange={(e) => toggleAll(e.target.checked)}
            />
            Selecionar todos
          </label>
        )}
      </div>
      {chosen.length > 0 && (
        <div className={`sticky top-2 z-10 max-lg:top-16 mt-3 space-y-2 ${SELECTION_BAR}`}>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <span className="tabular-nums">
              {num(chosen.length, 0)} · {brl(total)}
            </span>
            {options ?? children}
          </div>
          {options && <div className="flex flex-wrap justify-end gap-2">{children}</div>}
        </div>
      )}
      <ErrorText className="mt-2">{error}</ErrorText>
    </>
  );
}
