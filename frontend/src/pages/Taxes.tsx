import { useMutation, useQueryClient } from "@tanstack/react-query";
import { brl, fmtDate } from "../lib/pb";
import { localDay } from "../lib/coverage";
import { MONTHS } from "../lib/period";
import { useYear } from "../lib/year";
import { useCollection } from "../lib/useCollection";
import { irrfByMonth, nextPayment, QUARTER_MONTHS, type IrrfMonth, type TaxProblem } from "../lib/taxes";
import type { ProfitDistribution } from "../lib/types";
import { useArrival } from "../lib/useArrival";
import { taxFetch, useDarfs, useTaxYear } from "../lib/useTaxYear";
import CompanyHeader from "../components/CompanyHeader";
import { QueryState, queryState } from "../components/QueryState";
import { WARN } from "../components/statements";
import { Button, Card, TableCard } from "../components/ui";

// What does not agree, by the rules of Pendências, whose lines lead here.
function Problems({ rows }: { rows: TaxProblem[] }) {
  if (!rows.length) return null;
  const detail = (p: TaxProblem) => {
    if (p.due) return `Venceu em ${fmtDate(p.due)}, sem despesa nem lançamento no extrato`;
    if (!p.revenue) return "Confira e trave de novo";
    return `Travada com ${brl(p.revenue.locked)}, hoje ${brl(p.revenue.live)}. Confira a nota ou destrave e trave de novo`;
  };
  return (
    <Card className="p-4">
      <h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">Para conferir</h2>
      <ul className="mt-2 divide-y divide-neutral-100 dark:divide-neutral-800">
        {rows.map((p) => (
          <li
            key={`${p.kind}:${p.item}`}
            data-item={p.item}
            className="flex items-center justify-between gap-4 py-2 text-sm tabular-nums"
          >
            <span className="min-w-0">
              <span className="block">{p.label}</span>
              <span className="block text-xs text-neutral-500 dark:text-neutral-400">
                <span className={WARN}>{p.kind}</span> · {detail(p)}
              </span>
            </span>
            {p.amount !== undefined && (
              <span className="shrink-0 font-medium">
                {p.revenue && p.amount > 0 ? "+" : ""}
                {brl(p.amount)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function IrrfSection({ rows }: { rows: IrrfMonth[] }) {
  if (rows.length === 0) return null;
  const total = rows.reduce((sum, r) => sum + r.irrf, 0);

  return (
    <>
      <h2 className="pt-2 text-lg font-semibold">IRRF sobre lucros</h2>
      <TableCard>
        <thead className="bg-neutral-50 text-neutral-500 dark:bg-neutral-800/50 dark:text-neutral-400">
          <tr>
            <th className="px-4 py-3 text-left">Mês</th>
            <th className="px-4 py-3 text-left">Vencimento</th>
            <th className="px-4 py-3 text-right">Distribuído</th>
            <th className="px-4 py-3 text-right">IRRF (cód. 1841)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.ym} className="border-t border-neutral-100 dark:border-neutral-800">
              <td data-cell="main" className="px-4 py-3 font-medium">
                {MONTHS[Number(r.ym.slice(5, 7)) - 1]}
              </td>
              <td
                data-label="Vence"
                className={`px-4 py-3 text-neutral-600 dark:text-neutral-400 ${r.irrf > 0 ? "" : "max-lg:hidden"}`}
              >
                {r.irrf > 0 ? fmtDate(r.due) : "—"}
              </td>
              <td data-label="Distribuído" className="px-4 py-3 text-right">{brl(r.amount)}</td>
              <td
                data-cell="value"
                className={`px-4 py-3 text-right ${
                  r.irrf > 0
                    ? "font-medium text-amber-600 dark:text-amber-400"
                    : "text-neutral-500 dark:text-neutral-400"
                }`}
              >
                {brl(r.irrf)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="bg-neutral-50 font-semibold dark:bg-neutral-800/50">
          <tr className="border-t border-neutral-200 dark:border-neutral-700">
            <td data-cell="main" className="px-4 py-3" colSpan={3}>
              Total do ano
            </td>
            <td data-cell="value" className="px-4 py-3 text-right">{brl(total)}</td>
          </tr>
        </tfoot>
      </TableCard>
      <p className="text-xs text-neutral-400 dark:text-neutral-500">
        Retido na distribuição, 10% sobre o mês que passa de R$50k, recolhido até o
        dia 20 do mês seguinte, ou o dia útil anterior. O valor é o guardado em
        Distribuição de Lucros, onde é calculado pela regra.
      </p>
    </>
  );
}

export default function Taxes() {
  const { year, setPeriod } = useYear();
  const today = localDay(new Date());
  const qc = useQueryClient();

  const assessed = useTaxYear(year);
  const { data } = assessed;

  // In January the previous year still has a quarter to pay. `preview` only reads:
  // without it the request would lock the quarters of that year already due.
  const inJanuary = today.startsWith(`${year}-01-`);
  const previous = useTaxYear(year - 1, { preview: true, enabled: inJanuary });

  const lock = useMutation({
    mutationFn: (v: { quarter: number; locked: boolean }) =>
      taxFetch(v.locked ? "lock" : "unlock", { year, quarter: v.quarter }),
    onSuccess: () =>
      Promise.all(["tax", "tax_periods"].map((key) => qc.invalidateQueries({ queryKey: [key] }))),
  });

  const profits = useCollection<ProfitDistribution>("profit_distributions", { sort: "-month" }).list;
  const distributions = profits.data;
  const { data: checked, lists } = useDarfs(today);
  useArrival(!!checked, (p) => {
    if (p) setPeriod(p);
    return false;
  });

  // Both DARFs count: the quarterly IRPJ/CSLL and the monthly IRRF on distributed
  // profits. One-off taxes (TFE, IPTU, ...) are plain expenses, tracked in
  // Despesas. Nothing shows until all it weighs has loaded, or a later payment
  // could pass for the next one.
  const next =
    data && distributions && checked && (previous.data || !inJanuary)
      ? nextPayment(year, today, previous.data ? [previous.data, data] : [data], distributions, checked.darfs)
      : undefined;
  const state = queryState([assessed, profits, ...lists, ...(inJanuary ? [previous] : [])]);

  return (
    <div className="space-y-6">
      <CompanyHeader annual title="Impostos" />

      <QueryState state={state} what="os impostos" />
      <Problems rows={(checked?.problems ?? []).filter((p) => p.year === year)} />

      {next && (
        <Card className="p-5">
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Próximo pagamento · {next.label}
          </p>
          <p className="mt-1 text-3xl font-semibold">{brl(next.amount)}</p>
          <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
            vence em {fmtDate(next.due)}
          </p>
        </Card>
      )}

      {lock.isError && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          Não foi possível {lock.variables.locked ? "travar" : "destravar"} o T{lock.variables.quarter}. Tente de novo.
        </p>
      )}
      {data && (
        <TableCard>
          <thead className="bg-neutral-50 text-neutral-500 dark:bg-neutral-800/50 dark:text-neutral-400">
            <tr>
              <th className="px-4 py-3 text-left">Trimestre</th>
              <th className="px-4 py-3 text-left">Status</th>
              <th className="px-4 py-3 text-left">Vencimento</th>
              <th className="px-4 py-3 text-right">Receita</th>
              <th className="px-4 py-3 text-right">IRPJ</th>
              <th className="px-4 py-3 text-right">CSLL</th>
              <th className="px-4 py-3 text-right">Total</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {data.quarters.map((q) => {
              const locked = q.status === "locked";
              return (
                <tr key={q.quarter} className="border-t border-neutral-100 dark:border-neutral-800">
                  <td data-cell="main" className="px-4 py-3 font-medium">
                    T{q.quarter}{" "}
                    <span className="font-normal text-neutral-400 dark:text-neutral-500">
                      ({QUARTER_MONTHS[q.quarter - 1]})
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        locked
                          ? "bg-neutral-200 text-neutral-700 dark:bg-neutral-700 dark:text-neutral-200"
                          : "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400"
                      }`}
                    >
                      {locked ? "Travado" : q.reopened ? "Destravado" : "Previsão"}
                    </span>
                  </td>
                  <td data-label="Vence" className="px-4 py-3 text-neutral-600 dark:text-neutral-400">
                    {fmtDate(q.due_date)}
                  </td>
                  <td data-label="Receita" className="px-4 py-3 text-right">
                    {brl(q.revenue)}
                    {q.live_revenue !== q.revenue && (
                      <span className={`block text-xs max-lg:ml-1 max-lg:inline ${WARN}`}>hoje {brl(q.live_revenue)}</span>
                    )}
                  </td>
                  <td data-label="IRPJ" className="px-4 py-3 text-right">{brl(q.irpj + q.irpj_adicional)}</td>
                  <td data-label="CSLL" className="px-4 py-3 text-right">{brl(q.csll)}</td>
                  <td data-cell="value" className="px-4 py-3 text-right font-semibold">{brl(q.total)}</td>
                  <td data-cell="actions" className="px-4 py-3 text-right whitespace-nowrap">
                    {(locked || q.reopened) && (
                      <Button
                        variant="ghost"
                        disabled={lock.isPending}
                        onClick={() => lock.mutate({ quarter: q.quarter, locked: !locked })}
                      >
                        {locked ? "Destravar" : "Travar"}
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="bg-neutral-50 font-semibold dark:bg-neutral-800/50">
            <tr className="border-t border-neutral-200 dark:border-neutral-700">
              <td data-cell="main" className="px-4 py-3" colSpan={6}>
                Total do ano
              </td>
              <td data-cell="value" className="px-4 py-3 text-right">{brl(data.year_total)}</td>
              <td />
            </tr>
          </tfoot>
        </TableCard>
      )}

      <p className="text-xs text-neutral-400 dark:text-neutral-500">
        Os valores são uma previsão: o que foi pago vem do extrato e de Despesas. Cada
        trimestre trava no vencimento, com a receita daquele dia. Para corrigir, destrave
        e trave de novo.
      </p>

      {distributions && <IrrfSection rows={irrfByMonth(year, distributions)} />}
    </div>
  );
}
