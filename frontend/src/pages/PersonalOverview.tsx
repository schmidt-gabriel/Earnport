import { useState } from "react";
import { ColumnChart } from "../components/charts";
import { CategoryBreakdown, PeriodHeader, StatCards, TopSpending, monthLabel, type PeriodView } from "../components/spending";
import StatementAlerts from "../components/StatementAlerts";
import { GapWarnings } from "../components/statements";
import { Card } from "../components/ui";
import {
  accountRuleMap,
  accountSummary,
  partyOf,
  type AccountRule,
  type AccountTransaction,
} from "../lib/account";
import type { CardInvoice, CardRule, CardTransaction } from "../lib/card";
import { invoiceAlerts, statementAlerts } from "../lib/coverage";
import { paidPurchases, spentByCategory, topSpent, type SpentRow } from "../lib/overview";
import { brl, num } from "../lib/pb";
import type { ProfitDistribution } from "../lib/types";
import { useCollection } from "../lib/useCollection";
import { usePersonalCoverage } from "../lib/usePersonalCoverage";

const RECEIVED = "var(--viz-s1)";
const SPENT = "var(--viz-s2)";
const CARD = "var(--viz-s3)";
const CHART_MONTHS = 6;

const rowOf = (r: SpentRow) => ({ ...r, detail: r.source === "card" ? "Cartão" : "Conta" });

// Landing page of the PF side: what came in and where it was spent. Read only;
// everything is imported and corrected on Conta and Cartão.
export default function PersonalOverview() {
  const transactions = useCollection<AccountTransaction>("account_transactions_invest", { sort: "date,position" });
  const accountRules = useCollection<AccountRule>("account_rules_invest", { sort: "party" });
  const invoices = useCollection<CardInvoice>("card_invoices_invest", { sort: "-month" });
  const purchases = useCollection<CardTransaction>("card_transactions_invest", { sort: "date,merchant" });
  const cardRules = useCollection<CardRule>("card_rules_invest", { sort: "merchant" });
  const profits = useCollection<ProfitDistribution>("profit_distributions", { sort: "month" });
  const [view, setView] = useState<PeriodView>("year");
  const [pickedMonth, setPickedMonth] = useState("");
  const [pickedYear, setPickedYear] = useState("");

  const { today, periods } = usePersonalCoverage();
  const alerts = [...statementAlerts(periods.statement, today, true), ...invoiceAlerts(periods.invoices)];

  const lists = [transactions.list, accountRules.list, invoices.list, purchases.list, cardRules.list, profits.list];
  const ready = lists.every((l) => l.data);
  const failed = lists.some((l) => l.isError);

  const all = transactions.list.data ?? [];
  const rules = accountRuleMap(all, accountRules.list.data ?? [], profits.list.data ?? []);
  const months = [...new Set(all.map((t) => t.date.slice(0, 7)))];
  const years = [...new Set(months.map((m) => m.slice(0, 4)))];
  const month = months.includes(pickedMonth) ? pickedMonth : (months.at(-1) ?? "");
  const year = years.includes(pickedYear) ? pickedYear : (years.at(-1) ?? "");
  const period = view === "month" ? month : year;

  const current = all.filter((t) => t.date.startsWith(period));
  const summary = accountSummary(current, rules);
  const spent = spentByCategory(
    current,
    rules,
    new Map((cardRules.list.data ?? []).map((r) => [r.merchant, r.category])),
    paidPurchases(all, invoices.list.data ?? [], purchases.list.data ?? []),
  );

  const chartMonths =
    view === "year"
      ? months.filter((m) => m.startsWith(year))
      : months.slice(0, months.indexOf(month) + 1).slice(-CHART_MONTHS);
  const flows = chartMonths.map((m) => {
    const s = accountSummary(all.filter((t) => t.date.startsWith(m)), rules);
    return { label: monthLabel(m), values: [s.income, s.spending] };
  });

  return (
    <div className="viz space-y-6">
      <PeriodHeader
        yearFirst
        title="Geral"
        subtitle="Conta + Cartão"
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

      {ready && <StatementAlerts items={alerts} />}

      {!ready || !all.length ? (
        <Card className="p-10 text-center text-sm text-neutral-500 dark:text-neutral-400">
          {failed ? "Não foi possível carregar os dados." : ready ? "Nenhum extrato importado." : "Carregando..."}
        </Card>
      ) : (
        <>
          <GapWarnings transactions={all} />
          <StatCards
            items={[
              { label: "Recebido", value: summary.income, icon: "arrowIn" },
              { label: "Gasto", value: summary.spending, icon: "arrowOut" },
              { label: "Sobrou", value: summary.income - summary.spending, icon: "wallet" },
              { label: "Investido", value: summary.investments.net, icon: "trend" },
            ]}
          />
          <CategoryBreakdown
            title="O que recebi"
            groups={summary.incomeGroups.map((g) => ({
              category: g.category,
              total: g.total,
              parts: [{ value: g.total, color: RECEIVED }],
              rows: g.transactions.map((t) => ({
                id: t.id,
                date: t.date,
                name: partyOf(t.description),
                amount: t.amount,
              })),
            }))}
            total={summary.income}
          />
          <CategoryBreakdown
            title="Onde foi gasto"
            legend={[
              { label: "Conta", color: SPENT },
              { label: "Cartão", color: CARD },
            ]}
            groups={spent.map((g) => ({
              category: g.category,
              total: g.total,
              parts: [
                { value: g.account, color: SPENT },
                { value: g.card, color: CARD },
              ],
              rows: g.rows.map(rowOf),
            }))}
            total={summary.spending}
          />
          <TopSpending
            subtitle="Conta + Cartão"
            items={topSpent(spent).map((s) => ({ ...s, rows: s.rows.map(rowOf) }))}
            total={summary.spending}
          />
          <ColumnChart
            title="Recebido e gasto"
            subtitle="Por mês"
            data={flows}
            series={[
              { key: "in", label: "Recebido", color: RECEIVED },
              { key: "out", label: "Gasto", color: SPENT },
            ]}
            format={brl}
            tick={(v) => num(v)}
          />
        </>
      )}
    </div>
  );
}
