import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { useCollection } from "../lib/useCollection";
import { brl, fmtDate, num, pb } from "../lib/pb";
import type { ProfitDistribution } from "../lib/types";
import { DEFAULT_CDI } from "../lib/invest";
import { type CardInvoice, type CardTransaction } from "../lib/card";
import {
  INVESTMENTS,
  PROFITS,
  accountCategoryOf,
  accountCategoryOptions,
  accountSummary,
  balanceAt,
  brokerSummary,
  closingBalances,
  directionOf,
  matchCardBills,
  matchProfits,
  matchTransfers,
  parseBrokerRows,
  parseStatementCsv,
  partyKey,
  partyOf,
  profitPayers,
  statementGaps,
  topRecipients,
  type AccountGroup,
  type AccountRule,
  type AccountTransaction,
  type BillMatch,
  type BrokerTransaction,
  type ProfitMatch,
  type StatementRow,
  type TransferMatch,
} from "../lib/account";
import { isZip, readXlsx } from "../lib/xlsx";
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
import { Button, Card, Field, Input, Modal, MoneyInput } from "../components/ui";

const IN = "var(--viz-s1)";
const OUT = "var(--viz-s2)";
const OWN = "var(--viz-neutral)";
const FLOW_MONTHS = 6;

type AccountSettings = { id: string; account_balance?: number; account_balance_at?: string };

const same = (a: number, b: number) => Math.round(a * 100) === Math.round(b * 100);
// "2026-12-22 ..." -> "22/12"
const dayMonth = (date: string) => fmtDate(date).slice(0, 5);

// The device's wall clock, comparable with the statement's.
function now() {
  const d = new Date();
  return `${new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace("T", " ")}.000Z`;
}

type Statement = { account: "bank" | "broker"; rows: StatementRow[] };

// The bank exports a CSV and the broker a spreadsheet, so the file itself says
// which account it is.
async function readStatement(file: File): Promise<Statement> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isZip(bytes)) return { account: "bank", rows: parseStatementCsv(new TextDecoder().decode(bytes)) };
  let sheet;
  try {
    sheet = await readXlsx(bytes);
  } catch {
    throw new Error("Não foi possível ler a planilha.");
  }
  return { account: "broker", rows: parseBrokerRows(sheet) };
}

function ImportModal({
  transactions,
  broker,
  onClose,
  onImported,
}: {
  transactions: AccountTransaction[];
  broker: BrokerTransaction[];
  onClose: () => void;
  onImported: (month: string) => void;
}) {
  const qc = useQueryClient();
  const [parsed, setParsed] = useState<Statement | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const first = parsed?.rows[0];
  const last = parsed?.rows.at(-1);
  const stored: StatementRow[] = parsed?.account === "broker" ? broker : transactions;
  const replaced = first && last ? stored.filter((t) => t.date >= first.date && t.date <= last.date).length : 0;

  async function readFile(file?: File) {
    setParsed(null);
    setError("");
    if (!file) return;
    try {
      setParsed(await readStatement(file));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível ler o arquivo.");
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!parsed || !last) return;
    setSaving(true);
    setError("");
    try {
      await pb.send("/api/account/import", { method: "POST", body: { account: parsed.account, transactions: parsed.rows } });
      await qc.invalidateQueries({
        queryKey: [parsed.account === "broker" ? "broker_transactions_invest" : "account_transactions_invest"],
      });
      onImported(last.date.slice(0, 7));
    } catch {
      setError("Não foi possível importar o extrato.");
      setSaving(false);
    }
  }

  return (
    <Modal title="Importar extrato" onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <Field label="CSV da conta ou XLSX da corretora">
          <Input type="file" accept=".csv,text/csv,.xlsx" onChange={(e) => readFile(e.target.files?.[0])} />
        </Field>
        {parsed && first && last && (
          <div className="space-y-1 text-sm tabular-nums text-neutral-500 dark:text-neutral-400">
            <p className="font-medium text-neutral-900 dark:text-neutral-100">
              {parsed.account === "broker" ? "Conta investimento" : "Conta digital"}
            </p>
            <p>
              {num(parsed.rows.length)} lançamentos · {fmtDate(first.date)} a {fmtDate(last.date)}
            </p>
            <p>Saldo final: {brl(last.balance)}</p>
            {replaced > 0 && (
              <p className="text-amber-600 dark:text-amber-400">Atualiza {num(replaced)} já importados.</p>
            )}
          </div>
        )}
        {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={!parsed || saving}>{saving ? "Importando..." : "Importar"}</Button>
        </div>
      </form>
    </Modal>
  );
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

function Figure({ label, value, tone = "" }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <p className="text-xs text-neutral-500 dark:text-neutral-400">{label}</p>
      <p className={`mt-1 text-lg font-semibold tabular-nums ${tone}`}>{value}</p>
    </div>
  );
}

const WARN = "text-amber-600 dark:text-amber-400";
const GOOD = "text-emerald-700 dark:text-emerald-400";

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
          {statement && (
            <Figure
              label="Diferença"
              value={same(difference, 0) ? "Confere" : brl(difference)}
              tone={same(difference, 0) ? GOOD : WARN}
            />
          )}
        </>
      )}
      <Button variant="ghost" className="ml-auto" onClick={onEdit}>
        {at ? "Atualizar saldo" : "Informar saldo atual"}
      </Button>
    </Card>
  );
}

function CardBills({ bills, unmatched }: { bills: BillMatch[]; unmatched: AccountTransaction[] }) {
  const row = "flex items-center justify-between gap-4 py-2";
  return (
    <Card className="p-4">
      <h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">Faturas do cartão</h2>
      <p className="mt-0.5 text-[11px] text-neutral-400 dark:text-neutral-500">Fatura x saída da conta</p>
      {!bills.length && !unmatched.length && (
        <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">Nenhuma fatura no período.</p>
      )}
      <ul className="mt-2 divide-y divide-neutral-100 dark:divide-neutral-800">
        {bills.map((b) => {
          const matches = same(b.paid, b.total);
          return (
            <li key={b.month} className={row}>
              <div>
                <p className="text-sm">{monthLabel(b.month)}</p>
                <p className="text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
                  {b.paidAt ? `Paga em ${fmtDate(b.paidAt)}` : "Sem pagamento no extrato"}
                </p>
              </div>
              <div className="text-right tabular-nums">
                <p className="text-sm font-medium">{brl(b.total)}</p>
                {b.paidAt && (
                  <p className={`text-xs ${matches ? GOOD : WARN}`}>
                    {matches ? "Confere" : `Diferença ${brl(b.paid - b.total)}`}
                  </p>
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
    </Card>
  );
}

// What the company registered as distributed against what reached the account.
function Profits({ items }: { items: ProfitMatch[] }) {
  const registered = items.reduce((s, i) => s + i.registered, 0);
  const received = items.reduce((s, i) => s + i.received, 0);
  const matches = items.every((i) => same(i.registered, i.received));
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
            <Figure
              label="Diferença"
              value={matches ? "Confere" : brl(received - registered)}
              tone={matches ? GOOD : WARN}
            />
          </div>
          <ul className="mt-3 divide-y divide-neutral-100 dark:divide-neutral-800">
            {items.map((i, at) => (
              <li key={`${i.date}-${at}`} className="flex items-center justify-between gap-4 py-2 text-sm tabular-nums">
                <span className="text-neutral-500 dark:text-neutral-400">{fmtDate(i.date)}</span>
                <span className={`flex-1 ${same(i.registered, i.received) ? GOOD : WARN}`}>
                  {!i.registered ? "Sem registro no CNPJ" : !i.received ? "Não entrou na conta" : "Confere"}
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

const TRANSFER_STATUS: Record<TransferMatch["status"], string> = {
  ok: "Confere",
  "not-in-broker": "Não chegou na corretora",
  "not-in-bank": "Não está na conta",
  unknown: "Sem extrato da corretora",
};

function InvestmentTransfers({
  totals,
  transfers,
}: {
  totals: { sent: number; redeemed: number; net: number };
  transfers: TransferMatch[];
}) {
  return (
    <Card className="p-4">
      <h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">Conta investimento</h2>
      <p className="mt-0.5 text-[11px] text-neutral-400 dark:text-neutral-500">Conta x corretora</p>
      <div className="mt-3 grid grid-cols-3 gap-4">
        <Figure label="Enviado" value={brl(totals.sent)} />
        <Figure label="Resgatado" value={brl(totals.redeemed)} />
        <Figure label="Líquido" value={brl(totals.net)} />
      </div>
      <ul className="mt-3 divide-y divide-neutral-100 dark:divide-neutral-800">
        {transfers.map((t, i) => (
          <li key={`${t.date}-${i}`} className="flex items-center justify-between gap-4 py-2 text-sm tabular-nums">
            <span className="text-neutral-500 dark:text-neutral-400">{fmtDate(t.date)}</span>
            <span className="w-20">{t.amount < 0 ? "Enviado" : "Resgatado"}</span>
            <span
              className={`flex-1 ${
                t.status === "ok" ? GOOD : t.status === "unknown" ? "text-neutral-500 dark:text-neutral-400" : WARN
              }`}
            >
              {TRANSFER_STATUS[t.status]}
            </span>
            <span className="font-medium">{brl(Math.abs(t.amount))}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// Where the money went once at the broker.
function BrokerActivity({
  summary,
  balance,
}: {
  summary: ReturnType<typeof brokerSummary>;
  balance: BrokerTransaction;
}) {
  return (
    <Card className="p-4">
      <h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">Na corretora</h2>
      <p className="mt-0.5 text-[11px] text-neutral-400 dark:text-neutral-500">Para onde foi o dinheiro</p>
      <div className="mt-3 grid grid-cols-3 gap-4">
        <Figure label="Aplicado" value={brl(summary.applied)} />
        <Figure label="Rendimentos" value={brl(summary.earnings)} />
        <Figure label={`Parado em ${dayMonth(balance.date)}`} value={brl(balance.balance)} />
      </div>
      <div className="mt-3 divide-y divide-neutral-100 text-sm tabular-nums dark:divide-neutral-800">
        {summary.kinds.map((k) => (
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
  const [view, setView] = useState<PeriodView>("month");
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
  // A rule saved by hand wins over what the distributions suggest.
  const rules = new Map([
    ...[...profitPayers(all, distributions)].map((party): [string, string] => [party, PROFITS]),
    ...allRules.map((r): [string, string] => [r.party, r.category]),
  ]);
  const months = [...new Set(all.map((t) => t.date.slice(0, 7)))];
  const years = [...new Set(months.map((m) => m.slice(0, 4)))];
  const month = months.includes(pickedMonth) ? pickedMonth : (months.at(-1) ?? "");
  const year = years.includes(pickedYear) ? pickedYear : (years.at(-1) ?? "");
  const period = view === "month" ? month : year;
  const isLatest = period === (view === "month" ? months : years).at(-1);

  const current = all.filter((t) => t.date.startsWith(period));
  const last = current.at(-1);
  const summary = accountSummary(current, rules);
  const broker = brokerRecords.list.data ?? [];
  const gaps = [
    ...statementGaps(all).map((g) => ({ ...g, where: "na conta" })),
    ...statementGaps(broker).map((g) => ({ ...g, where: "na corretora" })),
  ];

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
      total: (purchases.list.data ?? []).filter((p) => p.invoice === i.id).reduce((s, p) => s + p.amount, 0),
    })),
  );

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
  const brokerBalance = broker.filter((t) => t.date.slice(0, period.length) <= period).at(-1);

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
        title="Conta"
        subtitle="Extratos importados"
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
          {failed ? "Não foi possível carregar o extrato." : ready ? (broker.length ? "Falta o extrato da conta." : "Nenhum extrato importado.") : "Carregando..."}
        </Card>
      ) : (
        <>
          {gaps.map((g) => (
            <p key={`${g.where}-${g.to}`} role="status" className={`text-sm tabular-nums ${WARN}`}>
              Faltam lançamentos {g.where} entre {fmtDate(g.from)} e {fmtDate(g.to)} ({brl(g.amount)}).
            </p>
          ))}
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
                bills={bills.filter((b) => (b.paidAt ? b.paidAt.startsWith(period) : isLatest))}
                unmatched={unmatched.filter((t) => t.date.startsWith(period))}
              />
            </div>
            <div className="space-y-4">
              <InvestmentTransfers
                totals={summary.investments}
                transfers={transfers.filter((t) => t.date.startsWith(period))}
              />
              {brokerBalance && (
                <BrokerActivity
                  summary={brokerSummary(broker.filter((t) => t.date.startsWith(period)))}
                  balance={brokerBalance}
                />
              )}
            </div>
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
          transactions={all}
          broker={broker}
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
