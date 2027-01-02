import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { pageName } from "../components/Layout";
import { PendingForm } from "../components/PendingForm";
import { LoadCard } from "../components/loading";
import { TONE, WARN } from "../lib/tone";
import { Card, CardTitle, PageHeader } from "../components/ui";
import { groupBy } from "../lib/coverage";
import { MODULE_NAME } from "../lib/mode";
import { brl, num, usd } from "../lib/pb";
import type { PendingItem } from "../lib/pending";
import { FORECAST, forecastOf, type TaxYear } from "../lib/taxes";
import { useTaxForecasts } from "../lib/useTaxYear";
import { ROUTES } from "../lib/routes";
import { CHECK_FAILED, useFreshItem, usePending, type PendingSide } from "../lib/usePending";

// Of a tax without an amount, the item and the year Impostos opens on.
function taxOf(i: PendingItem) {
  if (i.page !== ROUTES.pj.taxes || i.amount !== undefined) return undefined;
  const item = new URLSearchParams(i.to.split("?")[1]).get("t") ?? "";
  const year = Number(item.match(/:(\d{4})-/)?.[1]);
  return year ? { item, year } : undefined;
}

const ROW = "-mx-2 flex items-center justify-between gap-4 rounded-lg px-2 py-2 text-left text-sm tabular-nums hover:bg-neutral-50 dark:hover:bg-neutral-800/50";

interface Opening {
  onOpen: (item: PendingItem) => void;
  checking: string; // key of the line being asked about before its form opens
  failed: string; // and of the one that could not be
}

function PageItems({ page, items, assessed, onOpen, checking, failed }: { page: string; items: PendingItem[]; assessed: TaxYear[] } & Opening) {
  // The arrow of the lines that leave the list, whose room the others keep so the amounts stay lined up.
  const leaves = items.some((i) => !i.opens);
  return (
    <Card className="p-4">
      <div className="flex items-baseline justify-between gap-4 text-sm">
        <CardTitle as="h3">{pageName(page)}</CardTitle>
        <span className="tabular-nums text-neutral-500 dark:text-neutral-400">{num(items.length)}</span>
      </div>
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
  const freshItem = useFreshItem();
  const [opened, setOpened] = useState<PendingItem>();
  const [checking, setChecking] = useState("");
  const [failed, setFailed] = useState("");
  const turn = useRef(0); // only the last line chosen opens
  const at = useRef(-1); // the line chosen, when it was with the keyboard
  const settled = useRef(false); // it was already, and is about to leave the list

  async function open(item: PendingItem) {
    at.current = rows().findIndex((row) => row.matches(":focus-visible"));
    settled.current = false;
    const mine = ++turn.current;
    setFailed("");
    setChecking(item.key);
    try {
      const fresh = await freshItem(item);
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

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title="Pendências"
        subtitle={status === "ready" && total ? `${num(total)} para conferir` : undefined}
      />
      {status === "ready" && !total ? (
        <Card className="p-10 text-center text-sm text-neutral-500 dark:text-neutral-400">Nada pendente.</Card>
      ) : (
        sides.map((s) => <Side key={s.side} {...s} onRetry={retry} onOpen={open} checking={checking} failed={failed} />)
      )}
      {opened?.opens && <PendingForm key={opened.key} {...opened.opens} onClose={() => setOpened(undefined)} />}
    </div>
  );
}
