import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { anchor } from "../lib/pending";
import { useArrival } from "../lib/useArrival";
import { useCollection } from "../lib/useCollection";
import { brl, fmtDate } from "../lib/pb";
import type { ProfitDistribution } from "../lib/types";
import { isMonth, latestYear, newestFirst, periodOf } from "../lib/period";
import { usePicked } from "../lib/usePicked";
import { type CardInvoice, type CardTransaction } from "../lib/card";
import {
  INVESTMENTS,
  PROFITS,
  accountCategoryOf,
  accountCategoryOptions,
  accountRuleMap,
  accountSummary,
  accountUnidentified,
  billDate,
  cardBills,
  closingBalances,
  directionOf,
  matchProfits,
  matchTransfers,
  partyKey,
  partyOf,
  topRecipients,
  type AccountGroup,
  type AccountRule,
  type AccountTransaction,
  type BillMatch,
  type BrokerTransaction,
  type ProfitMatch,
} from "../lib/account";
import { ColumnChart, LineChart } from "../components/charts";
import { ImportButton } from "../components/importing";
import {
  CategoryBreakdown,
  CategoryModal,
  PeriodHeader,
  StatCards,
  TopSpending,
  monthLabel,
} from "../components/spending";
import {
  Figure,
  GapWarnings,
  ImportModal,
  InvestmentTransfers,
  dayMonth,
  same,
} from "../components/statements";
import { LoadCard } from "../components/loading";
import { brlTick, monthTicks } from "../lib/labels";
import { loadOf } from "../lib/load";
import { WARN } from "../lib/tone";
import { useSubmit } from "../lib/useSubmit";
import { Button, Card, CardTitle, EmptyCard, ErrorText } from "../components/ui";

const IN = "var(--viz-s1)";
const OUT = "var(--viz-s2)";
const OWN = "var(--viz-neutral)";
const FLOW_MONTHS = 6;

function CardBills({
  bills,
  unmatched,
  onMark,
}: {
  bills: BillMatch[];
  unmatched: AccountTransaction[];
  onMark: (month: string, elsewhere: boolean) => Promise<unknown>;
}) {
  const { saving, error, run } = useSubmit();
  const row = "flex flex-wrap items-center gap-x-4 py-2 sm:flex-nowrap";

  const mark = (bill: BillMatch) => run(() => onMark(bill.month, !bill.elsewhere), "Não foi possível salvar.");

  return (
    <Card className="p-4">
      <CardTitle note="Fatura x saída da conta">Faturas do cartão</CardTitle>
      {!bills.length && !unmatched.length && (
        <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">Nenhuma fatura no período.</p>
      )}
      <ul className="mt-2 divide-y divide-neutral-100 dark:divide-neutral-800">
        {newestFirst(bills, (b) => b.month).map((b) => {
          const action = b.elsewhere ? "Desfazer" : "Paga de outra forma";
          return (
            <li key={b.month} data-item={anchor.bill(b)} className={row}>
              <div className="min-w-0 flex-1">
                <p className="text-sm">{monthLabel(b.month)}</p>
                <p className="text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
                  {b.paidAt ? `Paga em ${fmtDate(b.paidAt)}` : b.elsewhere ? "Outra forma" : "Sem pagamento no extrato"}
                </p>
              </div>
              {!b.paidAt && (
                // On a phone below the amount, which stays lined up with the others.
                <div className="max-sm:order-last max-sm:-mb-1 max-sm:translate-x-3 max-sm:basis-full max-sm:text-right">
                  <Button
                    variant="ghost"
                    disabled={saving}
                    aria-label={`${monthLabel(b.month)}: ${action}`}
                    onClick={() => mark(b)}
                  >
                    {action}
                  </Button>
                </div>
              )}
              <div className="text-right tabular-nums">
                <p className="text-sm font-medium">{brl(b.total)}</p>
                {b.paidAt && !same(b.paid, b.total) && (
                  <p className={`text-xs ${WARN}`}>Diferença {brl(b.paid - b.total)}</p>
                )}
              </div>
            </li>
          );
        })}
        {newestFirst(unmatched, (t) => t.date).map((t) => (
          <li key={t.id} data-item={t.id} className={row}>
            <div className="min-w-0 flex-1">
              <p className="text-sm">Fatura não importada</p>
              <p className="text-xs tabular-nums text-neutral-500 dark:text-neutral-400">Paga em {fmtDate(t.date)}</p>
            </div>
            <p className="text-sm font-medium tabular-nums">{brl(-t.amount)}</p>
          </li>
        ))}
      </ul>
      <ErrorText className="mt-2">{error}</ErrorText>
    </Card>
  );
}

// What the company registered as distributed against what reached the account.
// One that never arrived was paid into an account that is not imported.
function Profits({ items }: { items: ProfitMatch[] }) {
  const registered = items.reduce((s, i) => s + i.registered, 0);
  const received = items.reduce((s, i) => s + i.received, 0);
  const elsewhere = items.reduce((s, i) => s + (i.received ? 0 : i.registered), 0);
  const difference = received + elsewhere - registered;
  return (
    <Card className="p-4">
      <CardTitle note="CNPJ x entrada na conta">Distribuição de lucros</CardTitle>
      {!items.length ? (
        <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">Nenhuma distribuição no período.</p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Figure label="CNPJ" value={brl(registered)} />
            <Figure label="Conta" value={brl(received)} />
            {elsewhere > 0 && <Figure label="Outra conta" value={brl(elsewhere)} />}
            {!same(difference, 0) && <Figure label="Diferença" value={brl(difference)} tone={WARN} />}
          </div>
          <ul className="mt-3 divide-y divide-neutral-100 dark:divide-neutral-800">
            {newestFirst(items, (i) => i.date).map((i, at) => (
              <li key={`${i.date}-${at}`} data-item={anchor.profit(i)} className="flex items-center justify-between gap-4 py-2 text-sm tabular-nums">
                <span className="text-neutral-500 dark:text-neutral-400">{fmtDate(i.date)}</span>
                <span className={`flex-1 ${i.registered ? "text-neutral-500 dark:text-neutral-400" : WARN}`}>
                  {!i.registered ? "Sem registro no CNPJ" : !i.received ? "Outra conta" : ""}
                </span>
                <span className="font-medium">{brl(i.received || i.registered)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

const rowOf = (t: AccountTransaction) => ({
  id: t.id,
  date: t.date,
  name: partyOf(t.description),
  detail: t.date.slice(11, 16),
  amount: t.amount,
});

const groupsOf = (groups: AccountGroup[], color: string) =>
  groups.map((g) => ({
    category: g.category,
    total: g.total,
    parts: [{ value: g.total, color }],
    rows: newestFirst(g.transactions, (t) => t.date).map(rowOf),
  }));

export default function BankAccount() {
  const transactions = useCollection<AccountTransaction>("account_transactions_invest", { sort: "date,position" });
  const brokerRecords = useCollection<BrokerTransaction>("broker_transactions_invest", { sort: "date,position" });
  const ruleRecords = useCollection<AccountRule>("account_rules_invest", { sort: "party" });
  const invoices = useCollection<CardInvoice>("card_invoices_invest", { sort: "-month" });
  const purchases = useCollection<CardTransaction>("card_transactions_invest", { sort: "date,merchant" });
  const profits = useCollection<ProfitDistribution>("profit_distributions", { sort: "month" });
  const [picked, setPicked] = usePicked();
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<AccountTransaction | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    if (searchParams.get("new") === "1") {
      setImporting(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const lists = [transactions.list, ruleRecords.list, invoices.list, purchases.list, profits.list, brokerRecords.list];
  const load = loadOf(...lists);
  const ready = load.status === "ready";

  const all = transactions.list.data ?? [];
  const allRules = ruleRecords.list.data ?? [];
  const distributions = profits.list.data ?? [];
  const rules = accountRuleMap(all, allRules, distributions);
  const months = [...new Set(all.map((t) => t.date.slice(0, 7)))];
  const years = [...new Set(months.map((m) => m.slice(0, 4)))];
  const period = periodOf(picked, months, latestYear(months));

  const current = all.filter((t) => t.date.startsWith(period));
  const last = current.at(-1);
  const summary = accountSummary(current, rules);
  const broker = brokerRecords.list.data ?? [];

  const flowMonths =
    isMonth(period)
      ? months.slice(0, months.indexOf(period) + 1).slice(-FLOW_MONTHS)
      : months.filter((m) => m.startsWith(period));
  const flowLabels = monthTicks(flowMonths);
  const flows = flowMonths.map((m, i) => {
    const s = accountSummary(all.filter((t) => t.date.startsWith(m)), rules);
    return { label: flowLabels[i], values: [s.income, s.spending] };
  });
  const closing = closingBalances(current, isMonth(period) ? 10 : 7);
  const closingLabels = isMonth(period) ? closing.map((b) => dayMonth(b.period)) : monthTicks(closing.map((b) => b.period));
  const balances = closing.map((b, i) => ({
    label: closingLabels[i],
    values: [b.balance],
  }));

  const { bills, unmatched } = cardBills(all, invoices.list.data ?? [], purchases.list.data ?? []);
  const latest = months.at(-1) ?? "";

  async function markBill(billMonth: string, elsewhere: boolean) {
    const invoice = invoices.list.data?.find((i) => i.month === billMonth);
    if (invoice) await invoices.update.mutateAsync({ id: invoice.id, data: { paid_elsewhere: elsewhere } });
  }

  const profitMatches = matchProfits(
    all,
    all.filter((t) => accountCategoryOf(t, rules) === PROFITS),
    distributions,
  );

  const transfers = matchTransfers(
    all.filter((t) => accountCategoryOf(t, rules) === INVESTMENTS),
    all,
    broker,
  );

  useArrival(ready, (p, id) => {
    if (p) setPicked(p);
    // A card payment is shown in its own list, not to be categorized.
    const found = all.find((t) => t.id === id && accountUnidentified(t, rules));
    if (found) setEditing(found);
    return !!found;
  });

  const edit = (id: string) => setEditing(all.find((t) => t.id === id) ?? null);
  const ruleOf = (t: AccountTransaction) => allRules.find((r) => r.party === partyKey(t));
  const usedCategories = (direction: "in" | "out") => [
    ...allRules.filter((r) => r.party.startsWith(`${direction}:`)).map((r) => r.category),
    ...all.filter((t) => directionOf(t) === direction).map((t) => t.category),
  ];

  async function setOwnCategory(t: AccountTransaction, category: string) {
    if ((t.category ?? "") !== category) await transactions.update.mutateAsync({ id: t.id, data: { category } });
  }

  async function saveCategory(t: AccountTransaction, category: string, onlyThis: boolean) {
    if (onlyThis) return setOwnCategory(t, category);
    const rule = ruleOf(t);
    if (rule) await ruleRecords.update.mutateAsync({ id: rule.id, data: { category } });
    else await ruleRecords.create.mutateAsync({ party: partyKey(t), category });
    // Its own correction would keep hiding the rule.
    await setOwnCategory(t, "");
  }

  async function resetCategory(t: AccountTransaction) {
    if (t.category) return setOwnCategory(t, "");
    const rule = ruleOf(t);
    if (rule) await ruleRecords.remove.mutateAsync(rule.id);
  }

  return (
    <div className="viz space-y-6">
      <PeriodHeader
        title="Conta"
        subtitle={all.length ? "Extrato importado" : undefined}
        years={years}
        months={months}
        period={period}
        onPeriod={setPicked}
      >
        <ImportButton disabled={!ready} onClick={() => setImporting(true)}>Importar extrato</ImportButton>
      </PeriodHeader>

      {load.status !== "ready" ? (
        <LoadCard load={load} what="o extrato" />
      ) : !last ? (
        <EmptyCard message="Nenhum extrato importado.">
          <ImportButton onClick={() => setImporting(true)}>Importar extrato</ImportButton>
        </EmptyCard>
      ) : (
        <>
          <GapWarnings transactions={all} />
          <StatCards
            items={[
              { label: `Saldo em ${dayMonth(last.date)}`, value: last.balance, icon: "wallet" },
              { label: "Entradas", value: summary.income, icon: "arrowIn" },
              { label: "Saídas", value: summary.spending, icon: "arrowOut" },
              { label: "Investido", value: summary.investments.net, icon: "trend" },
            ]}
          />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ColumnChart
              title="Entradas e saídas"
              subtitle="Por mês"
              data={flows}
              series={[
                { key: "in", label: "Entradas", color: IN },
                { key: "out", label: "Saídas", color: OUT },
              ]}
              format={brl}
              tick={brlTick}
              height={320}
            />
            <LineChart
              title="Saldo"
              subtitle={isMonth(period) ? "No fim do dia" : "No fim do mês"}
              data={balances}
              color={IN}
              label="Saldo"
              format={brl}
              tick={brlTick}
              height={320}
            />
          </div>
          <CategoryBreakdown
            title="Saídas por categoria"
            groups={groupsOf(summary.spendingGroups, OUT)}
            total={summary.spending}
            onEdit={edit}
          />
          <TopSpending
            subtitle="Por destino"
            items={topRecipients(current, rules).map((p) => ({ ...p, rows: newestFirst(p.transactions, (t) => t.date).map(rowOf) }))}
            total={summary.spending}
          />
          <div className="grid items-start grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-4">
              <Profits items={profitMatches.filter((i) => i.date.startsWith(period))} />
              <CardBills
                bills={bills.filter((b) => billDate(b, latest).startsWith(period))}
                unmatched={unmatched.filter((t) => t.date.startsWith(period))}
                onMark={markBill}
              />
            </div>
            <InvestmentTransfers
              title="Conta investimento"
              totals={summary.investments}
              transfers={transfers.filter((t) => t.date.startsWith(period))}
            />
          </div>
          <CategoryBreakdown
            title="Entradas por categoria"
            groups={groupsOf(summary.incomeGroups, IN)}
            total={summary.income}
            onEdit={edit}
          />
          <CategoryBreakdown
            title="Entre contas suas"
            groups={groupsOf(summary.ownGroups, OWN)}
            onEdit={edit}
          />
        </>
      )}

      {importing && ready && (
        <ImportModal
          account="bank"
          onClose={() => setImporting(false)}
          onImported={(m) => {
            setPicked(m);
            setImporting(false);
          }}
        />
      )}
      {editing && (
        <CategoryModal
          name={partyOf(editing.description)}
          amount={editing.amount}
          own={!!editing.category}
          ownLabel="Só este lançamento"
          current={accountCategoryOf(editing, rules)}
          categories={accountCategoryOptions(directionOf(editing), usedCategories(directionOf(editing)))}
          corrected={!!editing.category || !!ruleOf(editing)}
          onSave={(category, onlyThis) => saveCategory(editing, category, onlyThis)}
          onReset={() => resetCategory(editing)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
