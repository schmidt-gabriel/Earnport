import { Link } from "react-router-dom";
import { pageName } from "../components/Layout";
import { WARN } from "../components/statements";
import { Button, Card, PageHeader } from "../components/ui";
import { groupBy } from "../lib/coverage";
import type { Mode } from "../lib/mode";
import { brl, num, usd } from "../lib/pb";
import type { PendingItem } from "../lib/pending";
import { CHECK_FAILED, usePending, type PendingSide } from "../lib/usePending";

const SIDE: Record<Mode, string> = { pj: "CNPJ", pf: "Pessoa Física" };

function PageItems({ page, items }: { page: string; items: PendingItem[] }) {
  return (
    <Card className="p-4">
      <h3 className="flex items-baseline justify-between gap-4 text-sm font-semibold text-neutral-700 dark:text-neutral-300">
        {pageName(page)}
        <span className="font-normal tabular-nums text-neutral-500 dark:text-neutral-400">{num(items.length)}</span>
      </h3>
      <ul className="mt-2 divide-y divide-neutral-100 dark:divide-neutral-800">
        {items.map((i) => (
          <li key={i.key}>
            <Link
              to={i.to}
              className="-mx-2 flex items-center justify-between gap-4 rounded-lg px-2 py-2 text-sm tabular-nums hover:bg-neutral-50 dark:hover:bg-neutral-800/50"
            >
              <span className="min-w-0">
                <span className="block wrap-anywhere">{i.label}</span>
                <span className="block text-xs text-neutral-500 dark:text-neutral-400">
                  <span className={WARN}>{i.kind}</span>
                  {i.detail && ` · ${i.detail}`}
                </span>
              </span>
              {i.amount !== undefined && (
                <span className="shrink-0 font-medium">{i.usd ? usd(i.amount) : brl(i.amount)}</span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Side({ side, status, items, onRetry }: PendingSide & { onRetry: () => void }) {
  if (status === "ready" && !items.length) return null;
  return (
    <section aria-label={SIDE[side]} className="space-y-3">
      <h2 className="text-lg font-semibold">{SIDE[side]}</h2>
      {status === "ready" ? (
        [...groupBy(items, (i) => i.page)].map(([page, list]) => <PageItems key={page} page={page} items={list} />)
      ) : (
        <Card className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-4 text-sm">
          {status === "failed" ? (
            <>
              <p role="alert" className="text-red-600 dark:text-red-400">{CHECK_FAILED}</p>
              <Button variant="ghost" aria-label={`Tentar de novo: ${SIDE[side]}`} onClick={onRetry}>
                Tentar de novo
              </Button>
            </>
          ) : (
            <p role="status" className="text-neutral-500 dark:text-neutral-400">Carregando...</p>
          )}
        </Card>
      )}
    </section>
  );
}

// Everything the pages flag, of both sides and any period. Each line leads to where
// it is settled, and leaves once it is.
export default function Pending() {
  const { sides, status, total, retry } = usePending();
  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title="Pendências"
        subtitle={status === "ready" && total ? `${num(total)} para conferir` : undefined}
      />
      {status === "ready" && !total ? (
        <Card className="p-10 text-center text-sm text-neutral-500 dark:text-neutral-400">Nada pendente.</Card>
      ) : (
        sides.map((s) => <Side key={s.side} {...s} onRetry={retry} />)
      )}
    </div>
  );
}
