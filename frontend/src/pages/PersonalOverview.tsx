import { useState } from "react";
import { ColumnChart } from "../components/charts";
import { CategoryBreakdown, PeriodHeader, StatCards, SummaryCard, TopSpending, monthLabel } from "../components/spending";
import StatementAlerts from "../components/StatementAlerts";
import { GapWarnings } from "../components/statements";
import { Card } from "../components/ui";
import {
  accountRuleMap,
  accountSummary,
  cardBills,
  partyOf,
  type AccountRule,
  type AccountTransaction,
} from "../lib/account";
import type { CardInvoice, CardRule, CardTransaction } from "../lib/card";
import { invoiceAlerts, statementAlerts } from "../lib/coverage";
import { cardByMonth, cardGap, monthlyAverage, paidPurchases, spentByCategory, topSpent, type SpentRow } from "../lib/overview";
import { brl, num } from "../lib/pb";
import type { ProfitDistribution } from "../lib/types";
import { useArrival } from "../lib/useArrival";
import { useCollection } from "../lib/useCollection";
import { usePersonalCoverage } from "../lib/usePersonalCoverage";
import { currentOrLatestMonth, isMonth, periodOf } from "../lib/period";

const RECEIVED = "var(--viz-s1)";
const SPENT = "var(--viz-s2)";
const CARD = "var(--viz-s3)";
const UNSPLIT = "var(--viz-neutral)";
const CHART_MONTHS = 6;

const rowOf = (r: SpentRow) => ({ ...r, detail: r.source === "card" ? "Cartão" : "Conta" });

// "12% acima", against the average.
function changeText(change: number, soFar: boolean) {
  const percent = Math.round(Math.abs(change) * 100);
  const text = percent ? `${num(percent)}% ${change > 0 ? "acima" : "abaixo"}` : "Na média";
  return soFar ? `${text} até agora` : text;
}

// Landing page of the PF side: what came in and where it was spent. Read only;
// everything is imported and corrected on Conta and Cartão.
export default function PersonalOverview() {
  const transactions = useCollection<AccountTransaction>("account_transactions_invest", { sort: "date,position" });
  const accountRules = useCollection<AccountRule>("account_rules_invest", { sort: "party" });
  const invoices = useCollection<CardInvoice>("card_invoices_invest", { sort: "-month" });
  const purchases = useCollection<CardTransaction>("card_transactions_invest", { sort: "date,merchant" });
  const cardRules = useCollection<CardRule>("card_rules_invest", { sort: "merchant" });
  const profits = useCollection<ProfitDistribution>("profit_distributions", { sort: "month" });
  const [picked, setPicked] = useState("");

  const { today, dueDay, periods, ...coverage } = usePersonalCoverage();
  const alerts = [...statementAlerts(periods.statement, today, true), ...invoiceAlerts(periods.invoices)];

  const lists = [transactions.list, accountRules.list, invoices.list, purchases.list, cardRules.list, profits.list];
  const ready = coverage.ready && lists.every((l) => l.data);
  const failed = coverage.failed || lists.some((l) => l.isError);

  const all = transactions.list.data ?? [];
  const rules = accountRuleMap(all, accountRules.list.data ?? [], profits.list.data ?? []);
  const months = [...new Set(all.map((t) => t.date.slice(0, 7)))];
  const years = [...new Set(months.map((m) => m.slice(0, 4)))];
  const period = periodOf(picked, months, currentOrLatestMonth(months));

  useArrival(ready, (p) => {
    if (p) setPicked(p);
    return false;
  });

  const current = all.filter((t) => t.date.startsWith(period));
  const summary = accountSummary(current, rules);
  const byMerchant = new Map((cardRules.list.data ?? []).map((r) => [r.merchant, r.category]));
  const paid = paidPurchases(all, invoices.list.data ?? [], purchases.list.data ?? []);
  const spent = spentByCategory(current, rules, byMerchant, paid);

  const chartMonths =
    isMonth(period)
      ? months.slice(0, months.indexOf(period) + 1).slice(-CHART_MONTHS)
      : months.filter((m) => m.startsWith(period));
  // Twelve names only fit in half of the page without the year.
  const labelOf = (m: string) => (isMonth(period) ? monthLabel(m) : monthLabel(m).slice(0, 3));
  const summaryOf = (m: string) => accountSummary(all.filter((t) => t.date.startsWith(m)), rules);
  const averageCard = (side: "income" | "spending") => {
    const result = monthlyAverage(period, periods.statement, (m) => summaryOf(m)[side]);
    return (
      result && (
        <SummaryCard
          icon="bars"
          title="Média por mês"
          detail={`${isMonth(period) ? "Últimos " : ""}${num(result.months)} meses`}
          value={result.average}
          note={result.change === null ? undefined : changeText(result.change, result.soFar)}
        />
      )
    );
  };
  const flows = chartMonths.map((m) => {
    const s = summaryOf(m);
    return { label: labelOf(m), values: [s.income, s.spending] };
  });
  const { bills } = cardBills(all, invoices.list.data ?? [], purchases.list.data ?? []);
  const covered = { from: all[0]?.date ?? "", to: all.at(-1)?.date ?? "", today, dueDay };
  const cardMonths = cardByMonth(chartMonths, all, rules, byMerchant, paid, (m) =>
    cardGap(m, bills, periods.invoices, covered),
  );
  const hasCard = cardMonths.some((m) => !m.missing);
  const onlyPaid = cardMonths.some((m) => m.payment);

  return (
    <div className="viz space-y-6">
      <PeriodHeader
        title="Geral"
        subtitle="Conta + Cartão"
        years={years}
        months={months}
        period={period}
        onPeriod={setPicked}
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
            columns
            spare={averageCard("income")}
          />
          <div className="@container">
            <div className="grid items-start gap-x-3 gap-y-6 @4xl:grid-cols-2">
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
                halfWidth={hasCard}
                className="only:col-span-full"
              />
              {hasCard && (
                <ColumnChart
                  title="Cartão por mês"
                  subtitle="No mês em que a fatura foi paga"
                  data={cardMonths.map((m) => ({
                    label: labelOf(m.month),
                    values: onlyPaid ? [m.card, m.payment] : [m.card],
                    missing: m.missing,
                  }))}
                  series={[
                    { key: "card", label: "Cartão", color: CARD },
                    // Known only by what left the account.
                    ...(onlyPaid ? [{ key: "payment", label: "Só o pagamento", color: UNSPLIT }] : []),
                  ]}
                  format={brl}
                  tick={(v) => num(v)}
                  stacked
                  halfWidth
                />
              )}
            </div>
          </div>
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
            columns
            spare={averageCard("spending")}
          />
          <TopSpending
            subtitle="Conta + Cartão"
            items={topSpent(spent).map((s) => ({ ...s, rows: s.rows.map(rowOf) }))}
            total={summary.spending}
          />
        </>
      )}
    </div>
  );
}
