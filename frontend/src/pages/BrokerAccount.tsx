import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useCollection } from "../lib/useCollection";
import { brl, num } from "../lib/pb";
import {
  INVESTMENTS,
  accountCategoryOf,
  accountSummary,
  brokerSummary,
  closingBalances,
  matchTransfers,
  type AccountRule,
  type AccountTransaction,
  type BrokerTransaction,
} from "../lib/account";
import { ColumnChart, LineChart } from "../components/charts";
import { CategoryBreakdown, PeriodHeader, StatCards, monthLabel, type PeriodView } from "../components/spending";
import { GapWarnings, ImportModal, InvestmentTransfers, dayMonth } from "../components/statements";
import { Button, Card } from "../components/ui";

const RECEIVED = "var(--viz-s1)";
const APPLIED = "var(--viz-s2)";
const CHART_MONTHS = 6;

export default function BrokerAccount() {
  const records = useCollection<BrokerTransaction>("broker_transactions_invest", { sort: "date,position" });
  const bankRecords = useCollection<AccountTransaction>("account_transactions_invest", { sort: "date,position" });
  const ruleRecords = useCollection<AccountRule>("account_rules_invest", { sort: "party" });
  const [view, setView] = useState<PeriodView>("month");
  const [pickedMonth, setPickedMonth] = useState("");
  const [pickedYear, setPickedYear] = useState("");
  const [importing, setImporting] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    if (searchParams.get("new") === "1") {
      setImporting(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const lists = [records.list, bankRecords.list, ruleRecords.list];
  const ready = lists.every((l) => l.data);
  const failed = lists.some((l) => l.isError);

  const all = records.list.data ?? [];
  const bank = bankRecords.list.data ?? [];
  const months = [...new Set(all.map((t) => t.date.slice(0, 7)))];
  const years = [...new Set(months.map((m) => m.slice(0, 4)))];
  const month = months.includes(pickedMonth) ? pickedMonth : (months.at(-1) ?? "");
  const year = years.includes(pickedYear) ? pickedYear : (years.at(-1) ?? "");
  const period = view === "month" ? month : year;

  const current = all.filter((t) => t.date.startsWith(period));
  const last = current.at(-1);
  const summary = brokerSummary(current);

  const chartMonths =
    view === "year"
      ? months.filter((m) => m.startsWith(year))
      : months.slice(0, months.indexOf(month) + 1).slice(-CHART_MONTHS);
  const flows = chartMonths.map((m) => {
    const s = brokerSummary(all.filter((t) => t.date.startsWith(m)));
    // A month that took out more than it put in has no column to draw.
    return { label: monthLabel(m), values: [Math.max(0, s.received), Math.max(0, s.applied)] };
  });
  const balances = closingBalances(current, view === "month" ? 10 : 7).map((b) => ({
    label: view === "month" ? dayMonth(b.period) : monthLabel(b.period),
    values: [b.balance],
  }));

  const rules = new Map(ruleRecords.list.data?.map((r) => [r.party, r.category]));
  const sent = bank.filter((t) => accountCategoryOf(t, rules) === INVESTMENTS);
  const transfers = matchTransfers(sent, bank, all).filter((t) => t.date.startsWith(period));

  return (
    <div className="viz space-y-6">
      <PeriodHeader
        title="Conta investimento"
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
      >
        <Button className="whitespace-nowrap" disabled={!ready} onClick={() => setImporting(true)}>
          Importar extrato
        </Button>
      </PeriodHeader>

      {!ready || !last ? (
        <Card className="p-10 text-center text-sm text-neutral-500 dark:text-neutral-400">
          {failed ? "Não foi possível carregar o extrato." : ready ? "Nenhum extrato importado." : "Carregando..."}
        </Card>
      ) : (
        <>
          <GapWarnings transactions={all} />
          <StatCards
            items={[
              { label: `Saldo em ${dayMonth(last.date)}`, value: last.balance, icon: "wallet" },
              { label: "Recebido da conta", value: summary.received, icon: "arrowIn" },
              { label: "Aplicado", value: summary.applied, icon: "trend" },
              { label: "Rendimentos", value: summary.earnings, icon: "cash" },
            ]}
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
          <CategoryBreakdown
            title="Aplicações e rendimentos"
            groups={summary.kinds.map((k) => ({
              category: k.kind,
              total: Math.abs(k.total),
              parts: [{ value: Math.abs(k.total), color: k.total < 0 ? APPLIED : RECEIVED }],
              rows: k.transactions.map((t) => ({ id: t.id, date: t.date, name: t.description, amount: t.amount })),
            }))}
          />
          <InvestmentTransfers
            totals={
              accountSummary(
                sent.filter((t) => t.date.startsWith(period)),
                rules,
              ).investments
            }
            transfers={transfers}
          />
        </>
      )}

      {importing && ready && (
        <ImportModal
          account="broker"
          stored={all}
          onClose={() => setImporting(false)}
          onImported={(m) => {
            setPickedMonth(m);
            setView("month");
            setImporting(false);
          }}
        />
      )}
    </div>
  );
}
