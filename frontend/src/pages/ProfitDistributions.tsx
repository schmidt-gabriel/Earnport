import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useArrival } from "../lib/useArrival";
import { useCollection } from "../lib/useCollection";
import { confirmDelete } from "../lib/confirm";
import { localDay } from "../lib/coverage";
import { isOver, limitNote } from "../lib/limits";
import { WARN } from "../lib/tone";
import { batchFailure } from "../lib/errors";
import { loadOf } from "../lib/load";
import { useSubmit } from "../lib/useSubmit";
import { useYear } from "../lib/year";
import type { ProfitDistribution } from "../lib/types";
import {
  IRRF_ANNUAL_LIMIT,
  IRRF_MONTHLY_LIMIT,
  IRRF_START_YEAR,
  irrfDivergences,
} from "../lib/types";
import { newDate } from "../lib/period";
import { brl, fmtDate } from "../lib/pb";
import CompanyHeader from "../components/CompanyHeader";
import { LoadCard } from "../components/loading";
import { ProfitForm, useProfitChange } from "../components/ProfitForm";
import {
  AddButton,
  Badge,
  Button,
  Card,
  EmptyRow,
  ErrorText,
  TableCard,
} from "../components/ui";

const yearOf = (d: string) => d.slice(0, 4);
const monthOf = (d: string) => d.slice(0, 7);

export default function ProfitDistributions() {
  const { list } = useCollection<ProfitDistribution>("profit_distributions", { sort: "-month" });
  const change = useProfitChange();
  const deleting = useSubmit();
  const [opened, setOpened] = useState<{ editing?: ProfitDistribution; date?: string } | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  // Reacts to the query string, not just to mounting: the sidebar "+" links
  // here with ?new=1, and it has to open the form even when this page is
  // already the one on screen.
  useEffect(() => {
    if (searchParams.get("new") === "1") {
      openNew();
      setSearchParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  function openNew() {
    setOpened({ date: newDate(period.slice(0, 4), localDay(new Date())) });
  }

  function removeOne(d: ProfitDistribution) {
    if (!confirmDelete(`distribuição de ${fmtDate(d.month)}, ${brl(d.amount)}`)) return;
    deleting.run(() => change(d.id), (e) => batchFailure("Não foi possível excluir a distribuição.", e));
  }

  const load = loadOf(list);
  const { period, year, setPeriod } = useYear();
  useArrival(!!list.data, (p, id) => {
    if (p) setPeriod(p);
    const found = list.data?.find((d) => d.id === id);
    if (found) setOpened({ editing: found });
    return !!found;
  });
  const rows = (list.data ?? []).filter((d) => yearOf(d.month) === period.slice(0, 4));

  // Annual total of the selected year, for the R$600k quota.
  const byYear: Record<string, number> = {};
  rows.forEach((d) => {
    const y = yearOf(d.month);
    byYear[y] = (byYear[y] ?? 0) + d.amount;
  });

  // Monthly totals: both the R$50k threshold and the 10% apply to the month as
  // a whole, so a month split across records is judged by its sum.
  const byMonth: Record<string, number> = {};
  rows.forEach((d) => {
    byMonth[monthOf(d.month)] = (byMonth[monthOf(d.month)] ?? 0) + d.amount;
  });

  // The stored value is what we report; flag it when it does not match the 10%
  // rule so a stale or missing one is visible.
  const divergent = new Map(irrfDivergences(list.data ?? []).map((x) => [x.distribution.id, x.expected]));

  const totalIrrf = rows.reduce((s, d) => s + (d.irrf ?? 0), 0);

  return (
    <div className="space-y-6">
      <CompanyHeader annual title="Distribuição de Lucros">
        <AddButton disabled={load.status !== "ready"} onClick={openNew} />
      </CompanyHeader>

      {Object.entries(byYear)
        .filter(([yr]) => Number(yr) >= IRRF_START_YEAR)
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([yr, total]) => {
          const over = isOver(total, IRRF_ANNUAL_LIMIT);
          const pct = Math.min(100, (total / IRRF_ANNUAL_LIMIT) * 100);
          return (
            <Card key={yr} className="p-5">
              <div className="flex items-center justify-between">
                <p className="text-sm text-neutral-500 dark:text-neutral-400">
                  Cota anual · {yr}
                </p>
                <Badge tone={over ? "warn" : "good"}>{over ? "Acima da cota" : "Dentro da cota"}</Badge>
              </div>
              <p
                className={`mt-1 text-2xl font-semibold ${
                  over ? WARN : "text-neutral-900 dark:text-neutral-100"
                }`}
              >
                {brl(total)}
                <span className="text-sm font-normal text-neutral-400 dark:text-neutral-500">
                  {" "}
                  de {brl(IRRF_ANNUAL_LIMIT)}
                </span>
              </p>
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                <div
                  className={`h-full ${over ? "bg-amber-500" : "bg-emerald-500"}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <p className="mt-2 text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
                {limitNote(total, IRRF_ANNUAL_LIMIT)}
              </p>
            </Card>
          );
        })}

      <ErrorText>{deleting.error}</ErrorText>
      {load.status !== "ready" ? (
        <LoadCard load={load} what="as distribuições" />
      ) : (
        <TableCard>
          <thead className="bg-neutral-50 text-neutral-500 dark:bg-neutral-800/50 dark:text-neutral-400">
            <tr>
              <th className="px-4 py-3 text-left">Data</th>
              <th className="px-4 py-3 text-right">Valor</th>
              <th className="px-4 py-3 text-right">Cota do mês</th>
              <th className="px-4 py-3 text-right">IRRF retido</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => {
              const applies = Number(yearOf(d.month)) >= IRRF_START_YEAR;
              const monthTotal = byMonth[monthOf(d.month)] ?? 0;
              const over = applies && isOver(monthTotal, IRRF_MONTHLY_LIMIT);
              const irrf = d.irrf ?? 0;
              const expected = divergent.get(d.id);
              return (
                <tr key={d.id} className="border-t border-neutral-100 dark:border-neutral-800">
                  <td data-cell="main" className="px-4 py-3 font-medium">
                    {fmtDate(d.month)}
                  </td>
                  <td data-cell="value" className="px-4 py-3 text-right">{brl(d.amount)}</td>
                  <td
                    className={`px-4 py-3 text-right ${applies ? "" : "max-lg:hidden"} ${
                      over ? `font-medium ${WARN}` : "text-neutral-600 dark:text-neutral-400"
                    }`}
                  >
                    {applies ? limitNote(monthTotal, IRRF_MONTHLY_LIMIT) : "—"}
                  </td>
                  <td data-label="IRRF" className="px-4 py-3 text-right">
                    {applies ? (
                      <>
                        <span
                          className={
                            irrf > 0
                              ? "font-medium text-amber-600 dark:text-amber-400"
                              : "text-neutral-600 dark:text-neutral-400"
                          }
                        >
                          {brl(irrf)}
                        </span>
                        {expected !== undefined && (
                          <span className="block text-xs text-neutral-400 dark:text-neutral-500">
                            regra: {brl(expected)}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-neutral-600 dark:text-neutral-400">—</span>
                    )}
                  </td>
                  <td data-cell="actions" className="px-4 py-3 text-right whitespace-nowrap">
                    <Button variant="ghost" onClick={() => setOpened({ editing: d })}>
                      Editar
                    </Button>
                    <Button variant="danger" onClick={() => removeOne(d)}>
                      Excluir
                    </Button>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <EmptyRow columns={5} message={`Nenhuma distribuição registrada em ${year}.`}>
                <AddButton onClick={openNew} />
              </EmptyRow>
            )}
          </tbody>
          <tfoot className="bg-neutral-50 font-semibold dark:bg-neutral-800/50">
            <tr className="border-t border-neutral-200 dark:border-neutral-700">
              <td data-cell="main" className="px-4 py-3">Total</td>
              <td data-cell="value" className="px-4 py-3 text-right">{brl(rows.reduce((s, d) => s + d.amount, 0))}</td>
              <td />
              <td data-label="IRRF" className="px-4 py-3 text-right">{year >= IRRF_START_YEAR ? brl(totalIrrf) : null}</td>
              <td />
            </tr>
          </tfoot>
        </TableCard>
      )}

      <p className="text-xs text-neutral-400 dark:text-neutral-500">
        A cota é de R$ 50k por mês, somados todos os registros. Acima dela há retenção de
        10% sobre o mês inteiro (restituível no IRPF se o ano ficar abaixo de R$ 600k). O <strong>IRRF retido</strong> é
        calculado pela regra, nunca digitado: cada registro carrega a sua parte do mês, e
        salvar ou excluir um deles reescreve a parte dos outros do mesmo mês. Se algum registro
        antigo ficou com valor diferente, a linha mostra o esperado ao lado.
      </p>

      {opened && (
        <ProfitForm editing={opened.editing} date={opened.date} onClose={() => setOpened(null)} />
      )}
    </div>
  );
}
