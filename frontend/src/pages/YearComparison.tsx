import { useState } from "react";
import { loadOf } from "../lib/load";
import { useCollection } from "../lib/useCollection";
import { MONTH_SHORT } from "../lib/period";
import type { Client, Expense, ImportRecord, ProfitDistribution, Remittance } from "../lib/types";
import {
  averageRate,
  categoryChanges,
  changePct,
  comparedYears,
  cumulativeInvoiced,
  invoicedToDate,
  receivedByClient,
  revenueSplit,
  yearFigures,
} from "../lib/yearFigures";
import { brl, pct, quote, usd } from "../lib/pb";
import { BarChart, brlTick, clientSeries, ColumnChart, LineChart, TOP_CLIENTS, usdTick } from "../components/charts";
import { LoadCard } from "../components/loading";
import { Segmented } from "../components/spending";
import { PageHeader, TableCard } from "../components/ui";

// The years side by side. It always shows all of them, so it has no period
// picker and ignores the one of the other pages. It must never ask for
// /api/tax/compute: that writes the snapshot of a past quarter without one. The
// taxes here are the expenses paid.

const signed = (v: number) => `${v > 0 ? "+" : ""}${pct(v)}%`;

export default function YearComparison() {
  const importsList = useCollection<ImportRecord>("imports", { sort: "-convert_day" }).list;
  const expensesList = useCollection<Expense>("expenses", { sort: "-date" }).list;
  const distList = useCollection<ProfitDistribution>("profit_distributions", { sort: "-month" }).list;
  const remittancesList = useCollection<Remittance>("remittances", { sort: "pay_day" }).list;
  const clientsList = useCollection<Client>("clients", { sort: "name" }).list;

  const load = loadOf(importsList, expensesList, distList, remittancesList, clientsList);
  const { data: imports } = importsList;
  const { data: expenses } = expensesList;
  const { data: dist } = distList;
  const { data: remittances } = remittancesList;
  const { data: clients } = clientsList;

  const today = new Date();
  const thisYear = today.getFullYear();
  const years = comparedYears(imports, expenses, dist, remittances, today);
  const nameOf = (y: number) => (y === thisYear ? `${y}*` : String(y));
  const sameDay = `${String(today.getDate()).padStart(2, "0")}/${String(today.getMonth() + 1).padStart(2, "0")}`;
  const [year, setYear] = useState(thisYear);

  // A year without invoices has no line; the current one always does.
  const invoicedYears = imports?.length
    ? years.filter((y) => y === thisYear || yearFigures(y, imports).invoiced > 0)
    : [];
  const lines = invoicedYears.map((y) => cumulativeInvoiced(y, imports, today));
  const soFar = invoicedToDate(thisYear, imports, today);
  const change = changePct(soFar, invoicedToDate(thisYear - 1, imports, today));

  const splits = years.flatMap((y) => {
    const s = revenueSplit(y, imports, expenses);
    return s ? [{ label: nameOf(y), values: [s.taxes, s.other, s.left] }] : [];
  });
  const rates = years.flatMap((y) => {
    const rate = averageRate(y, imports);
    return rate === null ? [] : [{ label: nameOf(y), values: [rate] }];
  });
  const byClient = receivedByClient(remittances ?? [], years.map(String), TOP_CLIENTS);
  const received = byClient.top.length ? years.map((y, i) => ({ label: nameOf(y), values: byClient.values[i] })) : [];
  const categories = categoryChanges(year, expenses, today);
  const upTo = year === thisYear ? ` até ${sameDay}` : "";

  if (load.status !== "ready")
    return (
      <div className="space-y-4">
        <PageHeader title="Comparativo" subtitle="* ano em andamento" />
        <LoadCard load={load} what="o comparativo" />
      </div>
    );

  return (
    <div className="space-y-4">
      <PageHeader title="Comparativo" subtitle="* ano em andamento" />

      <TableCard title="Comparativo anual">
        <thead className="bg-neutral-50 text-neutral-500 dark:bg-neutral-800/50 dark:text-neutral-400">
          <tr>
            <th className="px-4 py-3 text-left">Ano</th>
            <th className="px-4 py-3 text-right">Faturamento</th>
            <th className="px-4 py-3 text-right">Despesas</th>
            <th className="px-4 py-3 text-right">Líquido</th>
            <th className="px-4 py-3 text-right">Lucro dist.</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {years.map((y) => {
            const f = yearFigures(y, imports, expenses, dist);
            return (
              <tr
                key={y}
                aria-current={y === thisYear || undefined}
                className="border-t border-neutral-100 aria-[current]:font-bold dark:border-neutral-800"
              >
                <td data-cell="main" className="px-4 py-3">{nameOf(y)}</td>
                <td data-cell="value" data-label="Faturamento" className="px-4 py-3 text-right">{brl(f.invoiced)}</td>
                <td data-label="Despesas" className="px-4 py-3 text-right">{brl(f.spent)}</td>
                <td data-label="Líquido" className="px-4 py-3 text-right">{brl(f.net)}</td>
                <td data-label="Lucro dist." className="px-4 py-3 text-right">{brl(f.distributed)}</td>
              </tr>
            );
          })}
        </tbody>
      </TableCard>

      <LineChart
        title="Faturamento acumulado"
        subtitle={`Até ${sameDay}: ${brl(soFar)}${change === null ? "" : ` · ${signed(change)} sobre ${thisYear - 1}`}`}
        data={invoicedYears.length ? MONTH_SHORT.map((label, m) => ({ label, values: lines.map((l) => l[m]) })) : []}
        lines={invoicedYears.map((y) => ({
          key: String(y),
          label: nameOf(y),
          color: y === thisYear ? "var(--viz-s1)" : "var(--viz-muted)",
          muted: y !== thisYear,
        }))}
        format={brl}
        tick={brlTick}
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <ColumnChart
          title="Para onde foi o faturamento"
          subtitle="% do faturamento · despesas pagas no ano"
          data={splits}
          series={[
            { key: "taxes", label: "Impostos", color: "var(--viz-s1)" },
            { key: "other", label: "Outras despesas", color: "var(--viz-s2)" },
            { key: "left", label: "Sobra", color: "var(--viz-s3)" },
          ]}
          format={(v) => `${pct(v)}%`}
          tick={(v) => `${v}%`}
          stacked
          halfWidth
          // Expenses above the revenue leave no "Sobra" to draw: the column goes
          // past this line instead, and the negative value is in the tooltip. The
          // axis already names it.
          threshold={{ value: 100, label: "" }}
        />
        <ColumnChart
          title="Cotação média"
          subtitle="BRL recebido ÷ USD enviado, com taxas"
          data={rates}
          series={[{ key: "rate", label: "Cotação média", color: "var(--viz-s1)" }]}
          format={quote}
          tick={quote}
          directLabels
        />
        <ColumnChart
          title="Recebido por cliente (USD)"
          subtitle="Remessas por ano de pagamento"
          data={received}
          series={clientSeries(byClient, clients)}
          format={usd}
          tick={usdTick}
          stacked
          halfWidth
          height={300}
        />
        <BarChart
          title="Despesas por categoria"
          subtitle={`${year}${upTo}, contra ${year - 1}${upTo && " no mesmo período"}`}
          data={categories.map((c) => ({ label: c.category, values: [c.amount, c.previous] }))}
          color="var(--viz-s2)"
          format={brl}
          halfWidth
          height={262} // the year list takes the rest: level with the card beside it
          columns={[`${year}${upTo}`, `${year - 1}${upTo}`]}
          note={{
            label: "Variação",
            values: categories.map((c) => (c.change !== null ? signed(c.change) : c.isNew ? "novo" : "")),
          }}
          controls={
            <Segmented
              label="Ano"
              options={years.map((y) => ({ key: String(y), label: nameOf(y) }))}
              value={String(year)}
              onChange={(y) => setYear(Number(y))}
              optionClass="px-3"
            />
          }
        />
      </div>
    </div>
  );
}
