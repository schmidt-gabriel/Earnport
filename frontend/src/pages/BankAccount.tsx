import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useCollection } from "../lib/useCollection";
import { brl, fmtDate, num } from "../lib/pb";
import type { ProfitDistribution } from "../lib/types";
import { DEFAULT_CDI } from "../lib/invest";
import { type CardInvoice, type CardTransaction } from "../lib/card";
import {
  INVESTMENTS,
  PROFITS,
  accountCategoryOf,
  accountCategoryOptions,
  accountRuleMap,
  accountSummary,
  balanceAt,
  closingBalances,
  directionOf,
  matchCardBills,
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
import {
  CategoryBreakdown,
  CategoryModal,
  PeriodHeader,
  StatCards,
  TopSpending,
  monthLabel,
  type PeriodView,
} from "../components/spending";
import {
  Figure,
  GapWarnings,
  ImportModal,
  InvestmentTransfers,
  WARN,
  dayMonth,
  same,
} from "../components/statements";
import { Button, Card, Field, Modal, MoneyInput } from "../components/ui";

const IN = "var(--viz-s1)";
const OUT = "var(--viz-s2)";
const OWN = "var(--viz-neutral)";
const FLOW_MONTHS = 6;

type AccountSettings = { id: string; account_balance?: number; account_balance_at?: string };

// The device's wall clock, comparable with the statement's.
function now() {
  const d = new Date();
  return `${new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace("T", " ")}.000Z`;
}

function BalanceModal({
  initial,
  onSave,
  onClose,
}: {
  initial: number | null;
  onSave: (balance: number | null) => Promise<void>;
  onClose: () => void;
}) {
  const [balance, setBalance] = useState(initial);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function run(value: number | null) {
    setSaving(true);
    setError("");
    try {
      await onSave(value);
      onClose();
    } catch {
      setError("Não foi possível salvar o saldo.");
      setSaving(false);
    }
  }

  return (
    <Modal title="Saldo atual" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (balance !== null) run(balance);
        }}
      >
        <Field label="Saldo no banco agora">
          <MoneyInput required autoFocus value={balance} onChange={setBalance} />
        </Field>
        {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          {initial !== null && (
            <Button type="button" variant="ghost" className="mr-auto" disabled={saving} onClick={() => run(null)}>
              Limpar
            </Button>
          )}
          <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={saving || balance === null}>Salvar</Button>
        </div>
      </form>
    </Modal>
  );
}

// The balance typed in by hand against the statement's at that same moment.
function BalanceCheck({
  transactions,
  settings,
  onEdit,
}: {
  transactions: AccountTransaction[];
  settings?: AccountSettings;
  onEdit: () => void;
}) {
  const at = settings?.account_balance_at || "";
  const typed = settings?.account_balance ?? 0;
  const statement = at ? balanceAt(transactions, at) : transactions.at(-1);
  const difference = statement ? typed - statement.balance : 0;
  return (
    <Card className="flex flex-wrap items-center gap-x-12 gap-y-4 p-4">
      <Figure
        label={statement ? `Extrato em ${fmtDate(statement.date)}` : "Extrato"}
        value={statement ? brl(statement.balance) : "-"}
      />
      {at && (
        <>
          <Figure label={`Saldo atual em ${fmtDate(at)}`} value={brl(typed)} />
          {statement && !same(difference, 0) && <Figure label="Diferença" value={brl(difference)} tone={WARN} />}
        </>
      )}
      <Button variant="ghost" className="ml-auto" onClick={onEdit}>
        {at ? "Atualizar saldo" : "Informar saldo atual"}
      </Button>
    </Card>
  );
}

function CardBills({
  bills,
  unmatched,
  onMark,
}: {
  bills: BillMatch[];
  unmatched: AccountTransaction[];
  onMark: (month: string, elsewhere: boolean) => Promise<unknown>;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const row = "flex items-center justify-between gap-4 py-2";

  async function mark(bill: BillMatch) {
    setSaving(true);
    setError("");
    try {
      await onMark(bill.month, !bill.elsewhere);
    } catch {
      setError("Não foi possível salvar.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="p-4">
      <h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">Faturas do cartão</h2>
      <p className="mt-0.5 text-[11px] text-neutral-400 dark:text-neutral-500">Fatura x saída da conta</p>
      {!bills.length && !unmatched.length && (
        <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">Nenhuma fatura no período.</p>
      )}
      <ul className="mt-2 divide-y divide-neutral-100 dark:divide-neutral-800">
        {bills.map((b) => {
          const action = b.elsewhere ? "Desfazer" : "Paga de outra forma";
          return (
            <li key={b.month} className={row}>
              <div>
                <p className="text-sm">{monthLabel(b.month)}</p>
                <p className="text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
                  {b.paidAt ? `Paga em ${fmtDate(b.paidAt)}` : b.elsewhere ? "Outra forma" : "Sem pagamento no extrato"}
                </p>
              </div>
              {!b.paidAt && (
                <Button
                  variant="ghost"
                  className="ml-auto"
                  disabled={saving}
                  aria-label={`${monthLabel(b.month)}: ${action}`}
                  onClick={() => mark(b)}
                >
                  {action}
                </Button>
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
        {unmatched.map((t) => (
          <li key={t.id} className={row}>
            <div>
              <p className="text-sm">Fatura não importada</p>
              <p className="text-xs tabular-nums text-neutral-500 dark:text-neutral-400">Paga em {fmtDate(t.date)}</p>
            </div>
            <p className="text-sm font-medium tabular-nums">{brl(-t.amount)}</p>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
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
      <h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">Distribuição de lucros</h2>
      <p className="mt-0.5 text-[11px] text-neutral-400 dark:text-neutral-500">CNPJ x entrada na conta</p>
      {!items.length ? (
        <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">Nenhuma distribuição no período.</p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-3 gap-4">
            <Figure label="CNPJ" value={brl(registered)} />
            <Figure label="Conta" value={brl(received)} />
            {elsewhere > 0 && <Figure label="Outra conta" value={brl(elsewhere)} />}
            {!same(difference, 0) && <Figure label="Diferença" value={brl(difference)} tone={WARN} />}
          </div>
          <ul className="mt-3 divide-y divide-neutral-100 dark:divide-neutral-800">
            {items.map((i, at) => (
              <li key={`${i.date}-${at}`} className="flex items-center justify-between gap-4 py-2 text-sm tabular-nums">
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
    rows: g.transactions.map(rowOf),
  }));

export default function BankAccount() {
  const transactions = useCollection<AccountTransaction>("account_transactions_invest", { sort: "date,position" });
  const brokerRecords = useCollection<BrokerTransaction>("broker_transactions_invest", { sort: "date,position" });
  const ruleRecords = useCollection<AccountRule>("account_rules_invest", { sort: "party" });
  // Singleton without a `created` field, so the default sort would fail.
  const settings = useCollection<AccountSettings>("settings_invest", { sort: "-updated" });
  const invoices = useCollection<CardInvoice>("card_invoices_invest", { sort: "-month" });
  const purchases = useCollection<CardTransaction>("card_transactions_invest", { sort: "date,merchant" });
  const profits = useCollection<ProfitDistribution>("profit_distributions", { sort: "month" });
  const [view, setView] = useState<PeriodView>("year");
  const [pickedMonth, setPickedMonth] = useState("");
  const [pickedYear, setPickedYear] = useState("");
  const [importing, setImporting] = useState(false);
  const [typing, setTyping] = useState(false);
  const [editing, setEditing] = useState<AccountTransaction | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    if (searchParams.get("new") === "1") {
      setImporting(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const lists = [transactions.list, ruleRecords.list, settings.list, invoices.list, purchases.list, profits.list, brokerRecords.list];
  const ready = lists.every((l) => l.data);
  const failed = lists.some((l) => l.isError);

  const all = transactions.list.data ?? [];
  const allRules = ruleRecords.list.data ?? [];
  const distributions = profits.list.data ?? [];
  const rules = accountRuleMap(all, allRules, distributions);
  const months = [...new Set(all.map((t) => t.date.slice(0, 7)))];
  const years = [...new Set(months.map((m) => m.slice(0, 4)))];
  const month = months.includes(pickedMonth) ? pickedMonth : (months.at(-1) ?? "");
  const year = years.includes(pickedYear) ? pickedYear : (years.at(-1) ?? "");
  const period = view === "month" ? month : year;

  const current = all.filter((t) => t.date.startsWith(period));
  const last = current.at(-1);
  const summary = accountSummary(current, rules);
  const broker = brokerRecords.list.data ?? [];

  const flowMonths =
    view === "year" ? months.filter((m) => m.startsWith(year)) : months.slice(0, months.indexOf(month) + 1).slice(-FLOW_MONTHS);
  const flows = flowMonths.map((m) => {
    const s = accountSummary(all.filter((t) => t.date.startsWith(m)), rules);
    return { label: monthLabel(m), values: [s.income, s.spending] };
  });
  const balances = closingBalances(current, view === "month" ? 10 : 7).map((b) => ({
    label: view === "month" ? dayMonth(b.period) : monthLabel(b.period),
    values: [b.balance],
  }));

  const { bills, unmatched } = matchCardBills(
    all,
    (invoices.list.data ?? []).map((i) => ({
      month: i.month,
      elsewhere: i.paid_elsewhere,
      total: (purchases.list.data ?? []).filter((p) => p.invoice === i.id).reduce((s, p) => s + p.amount, 0),
    })),
  );

  // With no payment to date it, a bill waits in the latest period; one paid
  // elsewhere goes back to its own month once that is past.
  const latest = months.at(-1) ?? "";
  const billDate = (b: BillMatch) => b.paidAt || (b.elsewhere && b.month < latest ? b.month : latest);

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

  const stored = settings.list.data?.[0];

  async function saveBalance(balance: number | null) {
    const data = { account_balance: balance ?? 0, account_balance_at: balance === null ? "" : now() };
    if (stored) await settings.update.mutateAsync({ id: stored.id, data });
    // The first record of the singleton also carries the CDI the other pages read.
    else await settings.create.mutateAsync({ ...data, cdi_rate: DEFAULT_CDI });
  }

  return (
    <div className="viz space-y-6">
      <PeriodHeader
        yearFirst
        title="Conta"
        subtitle="Extrato importado"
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
          <BalanceCheck transactions={all} settings={stored} onEdit={() => setTyping(true)} />
          <StatCards
            items={[
              { label: `Saldo em ${dayMonth(last.date)}`, value: last.balance, icon: "wallet" },
              { label: "Entradas", value: summary.income, icon: "arrowIn" },
              { label: "Saídas", value: summary.spending, icon: "arrowOut" },
              { label: "Investido", value: summary.investments.net, icon: "trend" },
            ]}
          />
          <div className="grid gap-4 lg:grid-cols-2">
            <ColumnChart
              title="Entradas e saídas"
              subtitle="Por mês"
              data={flows}
              series={[
                { key: "in", label: "Entradas", color: IN },
                { key: "out", label: "Saídas", color: OUT },
              ]}
              format={brl}
              tick={(v) => num(v)}
              halfWidth
              height={320}
            />
            <LineChart
              title="Saldo"
              subtitle={view === "month" ? "No fim do dia" : "No fim do mês"}
              data={balances}
              color={IN}
              label="Saldo"
              format={brl}
              tick={(v) => num(Math.round(v))}
              halfWidth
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
            items={topRecipients(current, rules).map((p) => ({ ...p, rows: p.transactions.map(rowOf) }))}
            total={summary.spending}
          />
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <div className="space-y-4">
              <Profits items={profitMatches.filter((i) => i.date.startsWith(period))} />
              <CardBills
                bills={bills.filter((b) => billDate(b).startsWith(period))}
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
          stored={all}
          onClose={() => setImporting(false)}
          onImported={(m) => {
            setPickedMonth(m);
            setView("month");
            setImporting(false);
          }}
        />
      )}
      {typing && (
        <BalanceModal
          initial={stored?.account_balance_at ? (stored.account_balance ?? 0) : null}
          onSave={saveBalance}
          onClose={() => setTyping(false)}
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
