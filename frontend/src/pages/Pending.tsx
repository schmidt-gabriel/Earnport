import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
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
import { usePending, type PendingSide } from "../lib/usePending";

// Of a tax without an amount, the item and the year Impostos opens on.
function taxOf(i: PendingItem) {
  if (i.page !== ROUTES.pj.taxes || i.amount !== undefined) return undefined;
  const item = new URLSearchParams(i.to.split("?")[1]).get("t") ?? "";
  const year = Number(item.match(/:(\d{4})-/)?.[1]);
  return year ? { item, year } : undefined;
}

const ROW = "-mx-2 flex items-center justify-between gap-4 rounded-lg px-2 py-2 text-left text-sm tabular-nums hover:bg-neutral-50 dark:hover:bg-neutral-800/50";

type OnOpen = (item: PendingItem) => void;

function PageItems({ page, items, assessed, onOpen }: { page: string; items: PendingItem[]; assessed: TaxYear[]; onOpen: OnOpen }) {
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
                <button type="button" aria-haspopup="dialog" data-opens className={`w-[calc(100%+1rem)] ${ROW}`} onClick={() => onOpen(i)}>
                  {content}
                </button>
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

function Side({ side, status, items, onRetry, onOpen }: PendingSide & { onRetry: () => void; onOpen: OnOpen }) {
  const assessed = useTaxForecasts([...new Set(items.flatMap((i) => taxOf(i)?.year ?? []))]);
  if (status === "ready" && !items.length) return null;
  return (
    <section aria-label={MODULE_NAME[side]} className="space-y-3">
      <h2 className="text-lg font-semibold">{MODULE_NAME[side]}</h2>
      {status === "ready" ? (
        [...groupBy(items, (i) => i.page)].map(([page, list]) => <PageItems key={page} page={page} items={list} assessed={assessed} onOpen={onOpen} />)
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
  const qc = useQueryClient();
  const [opened, setOpened] = useState<PendingItem["opens"]>();
  const at = useRef(-1); // the line that opened the dialog, when it was with the keyboard

  function open(item: PendingItem) {
    at.current = rows().findIndex((row) => row.matches(":focus-visible"));
    setOpened(item.opens);
  }
  function close() {
    setOpened(undefined);
    // An invoice added or corrected changes what the taxes here are expected to be.
    void qc.invalidateQueries({ queryKey: ["tax"] });
  }
  // The focus goes back to the line, by itself, or to the one that took the place of a settled one.
  useEffect(() => {
    if (opened || at.current < 0) return;
    if (document.activeElement === document.body) rows()[at.current]?.focus({ preventScroll: true });
    at.current = -1;
  }, [opened]);

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title="Pendências"
        subtitle={status === "ready" && total ? `${num(total)} para conferir` : undefined}
      />
      {status === "ready" && !total ? (
        <Card className="p-10 text-center text-sm text-neutral-500 dark:text-neutral-400">Nada pendente.</Card>
      ) : (
        sides.map((s) => <Side key={s.side} {...s} onRetry={retry} onOpen={open} />)
      )}
      {opened && <PendingForm {...opened} onClose={close} />}
    </div>
  );
}
