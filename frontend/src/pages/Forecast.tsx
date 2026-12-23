import { useState } from "react";
import { ColumnChart } from "../components/charts";
import { CategoryBreakdown, StatCards, monthLabel } from "../components/spending";
import { Button, Card } from "../components/ui";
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
  const transactions = useCollection<AccountTransaction>("account_transactions_invest", { sort: "date,position" });
  const accountRules = useCollection<AccountRule>("account_rules_invest", { sort: "party" });
  const invoices = useCollection<CardInvoice>("card_invoices_invest", { sort: "-month" });
  const purchases = useCollection<CardTransaction>("card_transactions_invest", { sort: "date,merchant" });
  const cardRules = useCollection<CardRule>("card_rules_invest", { sort: "merchant" });
  const profits = useCollection<ProfitDistribution>("profit_distributions", { sort: "month" });
  const settings = useCollection("settings_invest", { sort: "-updated" });
  const recurringRules = useCollection<RecurringRule>("recurring_rules_invest", { sort: "updated" });
  const { today, periods } = usePersonalCoverage();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const lists = [
    transactions.list, accountRules.list, invoices.list, purchases.list, cardRules.list, profits.list,
    settings.list, recurringRules.list,
  ];
  const ready = lists.every((l) => l.data);
  const failed = lists.some((l) => l.isError);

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
  const [first] = next.months;

  async function run(action: () => Promise<unknown>) {
    setSaving(true);
    setError("");
    try {
      await action();
    } catch {
      setError("Não foi possível salvar.");
    } finally {
      setSaving(false);
    }
  }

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
            onClick={() => run(() => dropMarks(own))}
          >
            Automático
          </Button>
        )}
        <Button
          variant="ghost"
          disabled={saving}
          aria-label={`${label}: ${mark === "once" ? "avulso" : "repete"}`}
          onClick={() => run(move)}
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
      <div>
        <h1 className="text-2xl font-semibold">Previsão</h1>
        <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
          {ready && history ? `Média de ${history}` : "Próximos meses"}
        </p>
      </div>

      {!ready || !history ? (
        <Card className="p-10 text-center text-sm text-neutral-500 dark:text-neutral-400">
          {failed ? "Não foi possível carregar os dados." : ready ? "Nenhum mês completo importado." : "Carregando..."}
        </Card>
      ) : (
        <>
          <StatCards
            items={[
              { label: "Recorrentes por mês", value: next.recurringAverage, icon: "repeat" },
              { label: `Parcelas em ${monthLabel(first.month)}`, value: first.installments, icon: "calendar" },
              { label: `Previsto em ${monthLabel(first.month)}`, value: first.total, icon: "wallet" },
              { label: "Avulsos (média)", value: next.oneOffAverage, icon: "dots" },
            ]}
          />
          <ColumnChart
            title="Próximos meses"
            subtitle="Recorrentes + parcelas do cartão"
            data={next.months.map((m) => ({ label: monthLabel(m.month), values: [m.installments, m.recurring] }))}
            series={[
              { key: "installments", label: "Parcelas", color: INSTALLMENTS },
              { key: "recurring", label: "Recorrentes", color: RECURRING },
            ]}
            format={brl}
            tick={(v) => num(v)}
            stacked
          />
          {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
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
