import { brl } from "../lib/pb";
import { useInvestSettings } from "../lib/useInvestSettings";
import {
  currentValueOf,
  kindLabel,
  liquidityLabel,
  rateLabel,
  indexerOf,
  ratesOf,
  type Position,
} from "../lib/invest";
import { fmtDate, pct } from "../lib/pb";
import { Button, Card } from "./ui";

// Shared pieces of the Pessoa Física module: reference rates persisted in
// `settings_invest` and the card each position is rendered as.

/**
 * Rates of `settings_invest`. All of them are edited in Config → Taxas; the
 * IPCA and Selic estimates also in the investment modal, through `saveReference`.
 */
export function useRates() {
  const { list, record, save } = useInvestSettings();
  const rates = ratesOf(record);

  async function saveReference(indexer: "ipca" | "selic", value: number | null) {
    if (value === rates[indexer]) return;
    await save({ [`${indexer}_rate`]: value ?? 0, [`${indexer}_rate_set`]: value !== null });
  }

  return { rates, ready: !!list.data, error: list.isError, saveReference };
}

function Badge({
  children,
  tone = "neutral",
}: {
  children: React.ReactNode;
  tone?: "neutral" | "win" | "warn";
}) {
  const styles = {
    neutral:
      "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400",
    win: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400",
    warn: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-400",
  }[tone];
  return (
    <span className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${styles}`}>
      {children}
    </span>
  );
}

/**
 * A real position led by its invested principal, with a maturity estimate.
 * A maturity-only investment is not available for redemption today.
 */
export function PositionCard({
  position: p,
  actions,
}: {
  position: Position;
  actions?: React.ReactNode;
}) {
  const inv = p.investment;
  return (
    <Card className="flex flex-col p-4">
      <div>
        <h3 className="font-semibold leading-tight">{inv.name}</h3>
        <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
          {inv.broker ? `${inv.broker} · ` : ""}
          {kindLabel(inv.kind)}
        </p>
      </div>

      <div className="mt-4 space-y-1">
        <p className="text-2xl font-semibold tabular-nums">
          {brl(p.amount)}
        </p>
        {inv.applied_at && (
          <p className="text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
            Aplicado em {fmtDate(inv.applied_at)}
          </p>
        )}
        {currentValueOf(inv) !== null && (
          <p className="text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
            Valor atual: {brl(currentValueOf(inv)!)}
          </p>
        )}
        {/* A taxa contratada, como ela foi digitada no formulário. */}
        <p className="text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
          {rateLabel(inv)}
          {p.today && p.today.taxRate > 0 && ` · IR ${pct(p.today.taxRate * 100)}%`}
        </p>
        {p.today && p.today.custody > 0 && (
          <p className="text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
            Custódia estimada: {brl(p.today.custody)}
          </p>
        )}
        {p.atMaturity && !p.matured && (
          <p className="text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
            Estimativa no vencimento: {brl(p.atMaturity.net)}
          </p>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-1.5">
        <Badge>{liquidityLabel(inv.liquidity)}</Badge>
        {indexerOf(inv) === "ipca" && !p.today && <Badge tone="warn">Informe IPCA estimado</Badge>}
        {indexerOf(inv) === "selic" && !p.today && <Badge tone="warn">Informe Selic estimada</Badge>}
        {inv.maturity && (
          <Badge>
            Vence {fmtDate(inv.maturity)}
            {inv.liquidity === "maturity" && !p.matured && p.daysUntilMaturity !== null && (
              p.daysUntilMaturity === 0
                ? " · hoje"
                : ` · faltam ${p.daysUntilMaturity} ${p.daysUntilMaturity === 1 ? "dia" : "dias"}`
            )}
          </Badge>
        )}
        {p.matured && <Badge tone="warn">Vencido</Badge>}
        {p.pending && (
          <Badge tone="warn">
            {inv.applied_at ? "Aplicação futura" : "Sem data de aplicação"}
          </Badge>
        )}
      </div>

      {actions && (
        <div className="mt-4 flex justify-end gap-1 border-t border-neutral-100 pt-3 dark:border-neutral-800">
          {actions}
        </div>
      )}
    </Card>
  );
}

/** Empty state of the Investimentos page. */
export function NoInvestments({ onAdd }: { onAdd?: () => void }) {
  return (
    <Card className="p-10 text-center">
      <p className="text-sm text-neutral-500 dark:text-neutral-400">
        Nenhum investimento cadastrado.
      </p>
      {onAdd && (
        <Button className="mt-4" onClick={onAdd}>
          + Adicionar
        </Button>
      )}
    </Card>
  );
}
