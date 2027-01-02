import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { pageName } from "../components/Layout";
import { CategoryBatch } from "../components/CategoryBatch";
import { PendingForm } from "../components/PendingForm";
import { LoadCard } from "../components/loading";
import { useSelection } from "../components/selection";
import { TONE, WARN } from "../lib/tone";
import { Button, Card, CardTitle, PageHeader } from "../components/ui";
import { groupBy } from "../lib/coverage";
import { MODULE_NAME } from "../lib/mode";
import { brl, num, usd } from "../lib/pb";
import type { PendingItem } from "../lib/pending";
import { isNamed, nameOf } from "../lib/pendingBatch";
import { currentItem } from "../lib/pendingForms";
import { FORECAST, forecastOf, type TaxYear } from "../lib/taxes";
import { useTaxForecasts } from "../lib/useTaxYear";
import { ROUTES } from "../lib/routes";
import { CHECK_FAILED, useFreshItems, usePending, type PendingSide } from "../lib/usePending";

// Of a tax without an amount, the item and the year Impostos opens on.
function taxOf(i: PendingItem) {
  if (i.page !== ROUTES.pj.taxes || i.amount !== undefined) return undefined;
  const item = new URLSearchParams(i.to.split("?")[1]).get("t") ?? "";
  const year = Number(item.match(/:(\d{4})-/)?.[1]);
  return year ? { item, year } : undefined;
}

const LINE = "-mx-2 flex items-center justify-between gap-4 rounded-lg px-2 py-2 text-left text-sm tabular-nums";
const ROW = `${LINE} hover:bg-neutral-50 dark:hover:bg-neutral-800/50`;

interface Opening {
  onOpen: (item: PendingItem) => void;
  checking: string; // key of the line being asked about before its form opens
  failed: string; // and of the one that could not be
  selecting: string; // the page whose names are being selected, one at a time
  onSelect: (page: string) => void; // "" to leave
  saved: { page: string; text: string }; // what the last selection did
  onSaved: (page: string, text: string, finished: boolean) => void;
}

function PageItems({
  page,
  items,
  assessed,
  onOpen,
  checking,
  failed,
  selecting,
  onSelect,
  saved,
  onSaved,
}: { page: string; items: PendingItem[]; assessed: TaxYear[] } & Opening) {
  const named = items.filter(isNamed);
  const selection = useSelection(named, nameOf);
  const on = selecting === page && named.length > 0;
  const start = () => {
    selection.toggleAll(false);
    onSelect(page);
  };
  // The arrow of the lines that leave the list, whose room the others keep so the amounts stay lined up.
  const leaves = items.some((i) => !i.opens);
  return (
    <Card className="scroll-mt-20 p-4" data-group={page}>
      <div className="flex items-center justify-between gap-4 text-sm">
        <CardTitle as="h3">{pageName(page)}</CardTitle>
        <span className="flex items-center gap-2">
          {named.length > 1 && !on && (
            <Button type="button" variant="ghost" data-select className="-my-2.5" aria-label={`Selecionar: ${pageName(page)}`} onClick={start}>
              Selecionar
            </Button>
          )}
          <span className="tabular-nums text-neutral-500 dark:text-neutral-400">{num(items.length)}</span>
        </span>
      </div>
      {saved.page === page && <p className={`mt-1 text-sm ${TONE.good}`}>{saved.text}</p>}
      <ul className="mt-2 divide-y divide-neutral-100 dark:divide-neutral-800">
        {items.map((i) => {
          const tax = taxOf(i);
          const forecast = tax && forecastOf(tax.item, assessed.find((a) => a.year === tax.year));
          const amount = i.amount ?? forecast;
          const content = (
            <>
              <span className="min-w-0 flex-1">
                <span className="block wrap-anywhere">{i.label}</span>
                <span className="block text-xs text-neutral-500 dark:text-neutral-400">
                  <span className={i.late ? TONE.bad : WARN}>{i.kind}</span>
                  {i.detail && ` · ${i.detail}`}
                  {forecast !== undefined && ` · ${FORECAST}`}
                </span>
              </span>
              {amount !== undefined && (
                <span className="shrink-0 font-medium">{i.usd ? usd(amount) : brl(amount)}</span>
              )}
              {leaves && (
                <span aria-hidden="true" className="-ml-2 w-4 shrink-0 text-right text-neutral-500 dark:text-neutral-400">
                  {!i.opens && "→"}
                </span>
              )}
            </>
          );
          if (on) {
            // What has no name to answer waits, out of reach, for the selection to end.
            return (
              <li key={i.key}>
                {isNamed(i) ? (
                  <label className={`cursor-pointer ${ROW}`}>
                    <input
                      type="checkbox"
                      className="shrink-0 scroll-mt-20 scroll-mb-72"
                      disabled={selection.saving}
                      checked={selection.ids.has(nameOf(i))}
                      onChange={() => selection.toggle(nameOf(i))}
                    />
                    {content}
                  </label>
                ) : (
                  <div className={`pl-11 opacity-50 lg:pl-10 ${LINE}`}>{content}</div>
                )}
              </li>
            );
          }
          return (
            <li key={i.key}>
              {i.opens ? (
                <>
                  {/* It only fades when the answer takes long enough to be noticed. */}
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-busy={checking === i.key}
                    data-opens
                    className={`w-[calc(100%+1rem)] aria-busy:opacity-50 aria-busy:transition-opacity aria-busy:delay-300 ${ROW}`}
                    onClick={() => onOpen(i)}
                  >
                    {content}
                  </button>
                  {failed === i.key && <p role="alert" className={`pb-2 text-xs ${TONE.bad}`}>{CHECK_FAILED}. Tente de novo.</p>}
                </>
              ) : (
                <Link to={i.to} className={ROW}>
                  {content}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      {on && (
        <CategoryBatch
          selection={selection}
          total={named.length}
          onCancel={() => onSelect("")}
          onSaved={(text, finished) => onSaved(page, text, finished)}
        />
      )}
    </Card>
  );
}

function Side({ side, status, items, onRetry, ...opening }: PendingSide & { onRetry: () => void } & Opening) {
  const assessed = useTaxForecasts([...new Set(items.flatMap((i) => taxOf(i)?.year ?? []))]);
  if (status === "ready" && !items.length) return null;
  return (
    <section aria-label={MODULE_NAME[side]} className="space-y-3">
      <h2 className="text-lg font-semibold">{MODULE_NAME[side]}</h2>
      {status === "ready" ? (
        [...groupBy(items, (i) => i.page)].map(([page, list]) => <PageItems key={page} page={page} items={list} assessed={assessed} {...opening} />)
      ) : (
        <LoadCard load={{ status, retry: onRetry }} what={`as pendências do ${MODULE_NAME[side]}`} />
      )}
    </section>
  );
}

const rows = () => [...document.querySelectorAll<HTMLElement>("[data-opens]")];

// Everything the pages flag, of both sides and any period. A line opens the dialog that
// settles it over the list or, marked with an arrow, leads to the page where it is settled.
// It leaves once it is.
export default function Pending() {
  const { sides, status, total, retry } = usePending();
  const freshItems = useFreshItems();
  const [opened, setOpened] = useState<PendingItem>();
  const [checking, setChecking] = useState("");
  const [failed, setFailed] = useState("");
  const turn = useRef(0); // only the last line chosen opens
  const at = useRef(-1); // the line chosen, when it was with the keyboard
  const settled = useRef(false); // it was already, and is about to leave the list
  const [selecting, setSelecting] = useState("");
  const [saved, setSaved] = useState({ page: "", text: "" });
  const left = useRef(""); // the group whose selection has just been saved or left

  async function open(item: PendingItem) {
    at.current = rows().findIndex((row) => row.matches(":focus-visible"));
    settled.current = false;
    setSaved({ page: "", text: "" });
    const mine = ++turn.current;
    setFailed("");
    setChecking(item.key);
    try {
      const fresh = currentItem(item, await freshItems(item));
      if (mine !== turn.current) return;
      settled.current = !fresh;
      setOpened(fresh);
    } catch {
      if (mine !== turn.current) return;
      setFailed(item.key);
    }
    setChecking("");
  }
  // The focus goes back to the line, by itself, or to the one that took the place of a settled one.
  useEffect(() => {
    if (opened || checking || at.current < 0) return;
    const lost = document.activeElement === document.body;
    if (lost) rows()[at.current]?.focus({ preventScroll: true });
    if (lost || !settled.current) at.current = -1;
  }, [opened, checking, sides]);

  function select(page: string) {
    left.current = page ? "" : selecting;
    setSaved({ page: "", text: "" });
    setSelecting(page);
  }
  // Income left without a category stays selected, for him to pick one or leave.
  function batchSaved(page: string, text: string, finished: boolean) {
    left.current = page;
    setSaved({ page, text });
    if (finished) setSelecting("");
  }
  // He is still at that group, which may now be much shorter.
  useEffect(() => {
    if (!left.current) return;
    const group = document.querySelector<HTMLElement>(`[data-group="${left.current}"]`);
    left.current = "";
    if (!group) return;
    const { top, bottom } = group.getBoundingClientRect();
    if ((top < 0 && bottom < window.innerHeight / 2) || top > window.innerHeight - 80) group.scrollIntoView({ block: "start" });
    group.querySelector<HTMLElement>(selecting ? "form input" : "[data-select], [data-opens]")?.focus({ preventScroll: true });
  }, [selecting, saved]);

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title="Pendências"
        subtitle={status === "ready" && total ? `${num(total)} para conferir` : undefined}
      />
      <p role="status" className="sr-only">{saved.text}</p>
      {status === "ready" && !total ? (
        <Card className="p-10 text-center text-sm text-neutral-500 dark:text-neutral-400">Nada pendente.</Card>
      ) : (
        sides.map((s) => <Side key={s.side} {...s} onRetry={retry} onOpen={open} checking={checking} failed={failed} selecting={selecting} onSelect={select} saved={saved} onSaved={batchSaved} />)
      )}
      {opened?.opens && <PendingForm key={opened.key} {...opened.opens} onClose={() => setOpened(undefined)} />}
    </div>
  );
}
