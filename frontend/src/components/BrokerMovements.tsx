import { useState } from "react";
import { brl, fmtDate, num } from "../lib/pb";
import {
  INVESTMENTS,
  accountCategoryOf,
  accountSummary,
  brokerSummary,
  closingBalances,
  matchTransfers,
  type AccountTransaction,
  type BrokerTransaction,
} from "../lib/account";
import type { AssetMatch } from "../lib/assets";
import { ColumnChart, LineChart } from "./charts";
import { PeriodHeader, monthLabel, type PeriodView } from "./spending";
import { InvestmentTransfers, WARN, dayMonth } from "./statements";
import { Card } from "./ui";

// The parts of Conta investimento that come from the broker's statement.

const RECEIVED = "var(--viz-s1)";
const APPLIED = "var(--viz-s2)";
const CHART_MONTHS = 6;

const noteOf = (m: AssetMatch) => {
  if (m.status === "not-in-statement") return "Não está no extrato";
  if (m.status === "different") return `Diferença ${brl(m.statement - m.registered)}`;
  if (m.group === "Tesouro Direto" || m.group === "Renda Fixa") return `Não está em ${m.group}`;
  return "Não está em Fundos Imobiliários";
};

// Statement against what is registered: only what does not match, whatever the
// period, and nothing at all when everything does.
export function AssetDifferences({ matches }: { matches: AssetMatch[] }) {
  const wrong = matches.filter((m) => m.status !== "ok" && m.status !== "unknown");
  if (!wrong.length) return null;
  return (
    <Card className="p-4">
      <h2 className="font-semibold">Não bate com o extrato</h2>
      <ul className="mt-2 divide-y divide-neutral-100 dark:divide-neutral-800">
        {wrong.map((m, i) => (
          <li key={i} className="flex items-center justify-between gap-4 py-2 text-sm tabular-nums">
            <div className="min-w-0">
              <p>{m.name}</p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                {m.group}
                {m.date && ` · ${fmtDate(m.date)}`}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="font-medium">{brl(m.statement || m.registered)}</p>
              <p className={`text-xs ${WARN}`}>{noteOf(m)}</p>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Purchases({ kinds }: { kinds: ReturnType<typeof brokerSummary>["kinds"] }) {
  return (
    <Card className="p-4">
      <h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">Aplicações e rendimentos</h2>
      <p className="mt-0.5 text-[11px] text-neutral-400 dark:text-neutral-500">Por tipo</p>
      <div className="mt-3 divide-y divide-neutral-100 text-sm tabular-nums dark:divide-neutral-800">
        {kinds.map((k) => (
          <details key={k.kind}>
            <summary className="flex cursor-pointer items-center justify-between gap-4 py-2">
              <span>
                {k.kind}{" "}
                <span className="text-xs text-neutral-500 dark:text-neutral-400">({num(k.transactions.length)})</span>
              </span>
              <span className="font-medium">{brl(Math.abs(k.total))}</span>
            </summary>
            <ul className="pb-2 text-xs text-neutral-500 dark:text-neutral-400">
              {k.transactions.map((t) => (
                <li key={t.id} className="flex justify-between gap-4 py-1">
                  <span className="shrink-0">{fmtDate(t.date)}</span>
                  <span className="min-w-0 flex-1">{t.description}</span>
                  <span className="shrink-0">{brl(t.amount)}</span>
                </li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    </Card>
  );
}

export function BrokerMovements({
  broker,
  bank,
  rules,
}: {
  broker: BrokerTransaction[];
  bank: AccountTransaction[];
  rules: Map<string, string>;
}) {
  const [view, setView] = useState<PeriodView>("year");
  const [pickedMonth, setPickedMonth] = useState("");
  const [pickedYear, setPickedYear] = useState("");

  const months = [...new Set(broker.map((t) => t.date.slice(0, 7)))];
  const years = [...new Set(months.map((m) => m.slice(0, 4)))];
  const month = months.includes(pickedMonth) ? pickedMonth : (months.at(-1) ?? "");
  const year = years.includes(pickedYear) ? pickedYear : (years.at(-1) ?? "");
  const period = view === "month" ? month : year;
  const current = broker.filter((t) => t.date.startsWith(period));

  const chartMonths =
    view === "year"
      ? months.filter((m) => m.startsWith(year))
      : months.slice(0, months.indexOf(month) + 1).slice(-CHART_MONTHS);
  const flows = chartMonths.map((m) => {
    const s = brokerSummary(broker.filter((t) => t.date.startsWith(m)));
    // A month that took out more than it put in has no column to draw.
    return { label: monthLabel(m), values: [Math.max(0, s.received), Math.max(0, s.applied)] };
  });
  const balances = closingBalances(current, view === "month" ? 10 : 7).map((b) => ({
    label: view === "month" ? dayMonth(b.period) : monthLabel(b.period),
    values: [b.balance],
  }));

  const sent = bank.filter((t) => accountCategoryOf(t, rules) === INVESTMENTS);
  const sentNow = sent.filter((t) => t.date.startsWith(period));

  return (
    <section className="viz space-y-4">
      <PeriodHeader
        section
        yearFirst
        title="Movimentação"
        subtitle="Extrato da corretora"
        monthLabel="Mês"
        months={months}
        years={years}
        view={view}
        month={month}
        year={year}
        onView={setView}
        onMonth={setPickedMonth}
        onYear={setPickedYear}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <ColumnChart
          title="Recebido e aplicado"
          subtitle="Por mês, líquido"
          data={flows}
          series={[
            { key: "received", label: "Recebido", color: RECEIVED },
            { key: "applied", label: "Aplicado", color: APPLIED },
          ]}
          format={brl}
          tick={(v) => num(v)}
          halfWidth
          height={320}
        />
        <LineChart
          title="Saldo parado"
          subtitle={view === "month" ? "No fim do dia" : "No fim do mês"}
          data={balances}
          color={RECEIVED}
          label="Saldo"
          format={brl}
          tick={(v) => num(Math.round(v))}
          halfWidth
          height={320}
        />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <InvestmentTransfers
          title="Transferências"
          totals={accountSummary(sentNow, rules).investments}
          transfers={matchTransfers(sent, bank, broker).filter((t) => t.date.startsWith(period))}
        />
        <Purchases kinds={brokerSummary(current).kinds} />
      </div>
    </section>
  );
}
