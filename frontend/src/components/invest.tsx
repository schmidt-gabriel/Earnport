import { Link } from "react-router-dom";
import { brl } from "../lib/pb";
import { localDay } from "../lib/coverage";
import { useInvestSettings } from "../lib/useInvestSettings";
import {
  currentValueOf,
  kindLabel,
  liquidityLabel,
  rateLabel,
  indexerOf,
  isFetched,
  ratesOf,
  typedRate,
  type Position,
} from "../lib/invest";
import { fmtDate, pct } from "../lib/pb";
import { ROUTES } from "../lib/routes";
import { WARN } from "../lib/tone";
import { Badge, Card } from "./ui";

// Shared pieces of the Pessoa Física module: reference rates persisted in
// `settings_invest` and the card each position is rendered as.

/**
 * Rates of `settings_invest`. All of them are edited in Config → Taxas; the
 * IPCA and Selic estimates also in the investment modal, through `saveReference`,
 * unless they come from Banco Central (`fetched`).
 */
export function useRates(staleTime?: number) {
  const { list, record, save } = useInvestSettings(staleTime);
  const rates = ratesOf(record);

  async function saveReference(indexer: "ipca" | "selic", value: number | null) {
    if (value === rates[indexer]) return;
    await save(typedRate(indexer, value, localDay(new Date())));
  }

  return { list, rates, fetched: (indexer: "ipca" | "selic") => isFetched(indexer, record), saveReference };
}

/**
 * A real position led by its invested principal, with a maturity estimate.
 * A maturity-only investment is not available for redemption today. One past its
 * maturity waits for the statement that shows the redemption.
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
    <Card data-item={inv.id} className="flex flex-col p-4">
      <div>
        <h2 className="font-semibold leading-tight">{inv.name}</h2>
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
        {p.atMaturity && (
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
      {p.matured && (
        <Link
          to={`${ROUTES.pf.investmentAccount}?new=1`}
          className={`mt-2 self-start text-xs underline underline-offset-2 max-lg:py-2 ${WARN}`}
        >
          Importe o extrato para ver o resgate
        </Link>
      )}

      {actions && (
        <div className="mt-4 flex justify-end gap-1 border-t border-neutral-100 pt-3 dark:border-neutral-800">
          {actions}
        </div>
      )}
    </Card>
  );
}
