import { useNavigate } from "react-router-dom";
import { ColumnChart } from "../components/charts";
import { ImportButton } from "../components/importing";
import { brlTick, monthTicks } from "../lib/labels";
import { monthInText } from "../lib/period";
import { ROUTES } from "../lib/routes";
import { CategoryBreakdown, StatCards } from "../components/spending";
import { LoadCard } from "../components/loading";
import { loadOf } from "../lib/load";
import { useSubmit } from "../lib/useSubmit";
import { Button, EmptyCard, ErrorText, PageHeader } from "../components/ui";
import { accountRuleMap, type AccountRule, type AccountTransaction } from "../lib/account";
import type { CardInvoice, CardRule, CardTransaction } from "../lib/card";
import { wholeMonths } from "../lib/coverage";
import {
  currentKey,
  forecast,
  type ForecastGroup,
  type RecurringMark,
  type RecurringRule,
  type Source,
} from "../lib/forecast";
import { brl, num } from "../lib/pb";
import type { ProfitDistribution } from "../lib/types";
import { useCollection } from "../lib/useCollection";
import { usePersonalCoverage } from "../lib/usePersonalCoverage";

const RECURRING = "var(--viz-s1)";
const INSTALLMENTS = "var(--viz-s2)";
const ONE_OFF = "var(--viz-neutral)";
const SOURCE: Record<Source, string> = { account: "Conta", card: "Cartão" };

const FAILURE = "Não foi possível salvar.";

const historyOf = ({ account, card }: Record<Source, number>) =>
  [
    account && `${num(account)} ${account === 1 ? "mês" : "meses"} da conta`,
    card && `${num(card)} ${card === 1 ? "fatura" : "faturas"}`,
  ]
    .filter(Boolean)
    .join(" e ");

// What the next months should cost: the average of what repeats plus the card
// installments still to come. What counts as repeating can be changed here.
export default function Forecast() {
  const navigate = useNavigate();
  const transactions = useCollection<AccountTransaction>("account_transactions_invest", { sort: "date,position" });
  const accountRules = useCollection<AccountRule>("account_rules_invest", { sort: "party" });
  const invoices = useCollection<CardInvoice>("card_invoices_invest", { sort: "-month" });
  const purchases = useCollection<CardTransaction>("card_transactions_invest", { sort: "date,merchant" });
  const cardRules = useCollection<CardRule>("card_rules_invest", { sort: "merchant" });
  const profits = useCollection<ProfitDistribution>("profit_distributions", { sort: "month" });
  const settings = useCollection("settings_invest", { sort: "-updated" });
  const recurringRules = useCollection<RecurringRule>("recurring_rules_invest", { sort: "updated" });
  const { today, periods, ...coverage } = usePersonalCoverage();
  const { saving, error, run } = useSubmit();

  const lists = [
    transactions.list, accountRules.list, invoices.list, purchases.list, cardRules.list, profits.list,
    settings.list, recurringRules.list,
  ];
  const load = loadOf(...lists, ...coverage.lists);

  const all = transactions.list.data ?? [];
  // Two spellings of a name may each have a rule: the latest one counts.
  const rules = (recurringRules.list.data ?? []).map((r) => ({ ...r, key: currentKey(r.key) }));
  const next = forecast({
    transactions: all,
    accountRules: accountRuleMap(all, accountRules.list.data ?? [], profits.list.data ?? []),
    invoices: (invoices.list.data ?? []).map((i) => ({
      month: i.month,
      transactions: (purchases.list.data ?? []).filter((p) => p.invoice === i.id),
    })),
    cardRules: new Map((cardRules.list.data ?? []).map((r) => [r.merchant, r.category])),
    marks: new Map(rules.map((r) => [r.key, r.mark])),
    months: { account: wholeMonths(periods.statement), card: wholeMonths(periods.invoices) },
    today,
  });
  const history = historyOf(next.periods);
  const chartLabels = monthTicks(next.months.map((m) => m.month));
  const [first] = next.months;

  async function dropMarks(dropped: RecurringRule[]) {
    for (const rule of dropped) await recurringRules.remove.mutateAsync(rule.id);
  }

  async function setMark(key: string, mark: RecurringMark) {
    const [rule, ...others] = rules.filter((r) => r.key === key);
    await dropMarks(others);
    if (rule) await recurringRules.update.mutateAsync({ id: rule.id, data: { mark } });
    else await recurringRules.create.mutateAsync({ key, mark });
  }

  // The whole category moves, so the names listed with a mark of their own lose it:
  // it would keep them behind.
  async function moveGroup(group: ForecastGroup, mark: RecurringMark) {
    const keys = new Set(group.names.map((n) => n.key));
    await dropMarks(rules.filter((r) => keys.has(r.key) && r.mark !== mark));
    await setMark(group.key, mark);
  }

  // `mark` is what the row would become.
  const actions = (key: string, label: string, mark: RecurringMark, move: () => Promise<unknown>) => {
    const own = rules.filter((r) => r.key === key);
    return (
      <span className="whitespace-nowrap">
        {own.length > 0 && (
          <Button
            variant="ghost"
            disabled={saving}
            aria-label={`${label}: automático`}
            onClick={() => run(() => dropMarks(own), FAILURE)}
          >
            Automático
          </Button>
        )}
        <Button
          variant="ghost"
          disabled={saving}
          aria-label={`${label}: ${mark === "once" ? "avulso" : "repete"}`}
          onClick={() => run(move, FAILURE)}
        >
          {mark === "once" ? "Avulso" : "Repete"}
        </Button>
      </span>
    );
  };

  const groupsOf = (groups: ForecastGroup[], color: string, mark: RecurringMark) =>
    groups.map((g) => ({
      category: g.category,
      total: g.average,
      parts: [{ value: g.average, color }],
      action: actions(g.key, g.category, mark, () => moveGroup(g, mark)),
      rows: g.names.map((n) => ({
        id: n.key,
        name: n.name,
        detail: n.sources.map((s) => SOURCE[s]).join(" + "),
        amount: n.average,
        action: actions(n.key, n.name, mark, () => setMark(n.key, mark)),
      })),
    }));

  return (
    <div className="viz space-y-6">
      <PageHeader title="Previsão" subtitle={load.status === "ready" && history ? `Média de ${history}` : "Próximos meses"} />

      {load.status !== "ready" ? (
        <LoadCard load={load} what="os dados" />
      ) : !history ? (
        <EmptyCard message="Nenhum mês completo importado.">
          <ImportButton onClick={() => navigate(`${ROUTES.pf.account}?new=1`)}>Importar extrato</ImportButton>
        </EmptyCard>
      ) : (
        <>
          <StatCards
            items={[
              { label: "Recorrentes por mês", value: next.recurringAverage, icon: "repeat" },
              { label: `Parcelas em ${monthInText(first.month)}`, value: first.installments, icon: "calendar" },
              { label: `Previsto em ${monthInText(first.month)}`, value: first.total, icon: "wallet" },
              { label: "Avulsos (média)", value: next.oneOffAverage, icon: "dots" },
            ]}
          />
          <ColumnChart
            title="Próximos meses"
            subtitle="Recorrentes + parcelas do cartão"
            data={next.months.map((m, i) => ({ label: chartLabels[i], values: [m.installments, m.recurring] }))}
            series={[
              { key: "installments", label: "Parcelas", color: INSTALLMENTS },
              { key: "recurring", label: "Recorrentes", color: RECURRING },
            ]}
            format={brl}
            tick={brlTick}
            stacked
          />
          <ErrorText>{error}</ErrorText>
          <CategoryBreakdown
            title="Repetem todo mês"
            groups={groupsOf(next.recurring, RECURRING, "once")}
            total={next.recurringAverage}
          />
          <CategoryBreakdown
            title="Avulsos"
            groups={groupsOf(next.oneOff, ONE_OFF, "repeat")}
            total={next.oneOffAverage}
          />
        </>
      )}
    </div>
  );
}
