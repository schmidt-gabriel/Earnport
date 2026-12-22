import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useCollection } from "../lib/useCollection";
import { brl, fmtDate, num } from "../lib/pb";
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
import { matchAssets, type AssetGroup, type AssetMatch } from "../lib/assets";
import type { FiiDividend, FiiHolding } from "../lib/fiis";
import type { Investment } from "../lib/invest";
import { ColumnChart, LineChart } from "../components/charts";
import { CategoryBreakdown, PeriodHeader, StatCards, monthLabel, type PeriodView } from "../components/spending";
import { GapWarnings, ImportModal, InvestmentTransfers, WARN, dayMonth } from "../components/statements";
import { Button, Card } from "../components/ui";

const RECEIVED = "var(--viz-s1)";
const APPLIED = "var(--viz-s2)";
const CHART_MONTHS = 6;

const ASSET_GROUPS: AssetGroup[] = ["Tesouro Direto", "Renda fixa", "Bolsa", "Rendimentos", "Saldo"];

// Only what does not match is worth a word.
const assetNote = (m: AssetMatch) =>
  ({
    ok: "",
    unknown: m.statement ? "Houve resgate" : "Sem compra no extrato",
    "not-registered": m.group === "Rendimentos" || m.group === "Bolsa" ? "Não está em FIIs" : "Não está em Renda fixa",
    "not-in-statement": "Não está no extrato",
    different: `Diferença ${brl(m.statement - m.registered)}`,
  })[m.status];

// What was bought at the broker against Renda fixa and FIIs.
function Assets({ matches }: { matches: AssetMatch[] }) {
  return (
    <Card className="p-4">
      <h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">Ativos</h2>
      <p className="mt-0.5 text-[11px] text-neutral-400 dark:text-neutral-500">Corretora x cadastro</p>
      <ul className="mt-3 divide-y divide-neutral-100 dark:divide-neutral-800">
        {matches.map((m, i) => (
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
              {m.status !== "ok" && (
                <p className={`text-xs ${m.status === "unknown" ? "text-neutral-500 dark:text-neutral-400" : WARN}`}>
                  {assetNote(m)}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default function BrokerAccount() {
  const records = useCollection<BrokerTransaction>("broker_transactions_invest", { sort: "date,position" });
  const bankRecords = useCollection<AccountTransaction>("account_transactions_invest", { sort: "date,position" });
  const ruleRecords = useCollection<AccountRule>("account_rules_invest", { sort: "party" });
  const titles = useCollection<Investment>("investments_invest", { sort: "applied_at" });
  const fiis = useCollection<FiiHolding>("fiis_invest", { sort: "ticker" });
  const dividends = useCollection<FiiDividend>("fii_dividends_invest", { sort: "payment_date" });
  const settings = useCollection<{ id: string; cash_balance?: number }>("settings_invest", { sort: "-updated" });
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

  const lists = [
    records.list,
    bankRecords.list,
    ruleRecords.list,
    titles.list,
    fiis.list,
    dividends.list,
    settings.list,
  ];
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

  // Matched over the whole statement, then cut to the period. A holding with no
  // date belongs to none, so it always shows.
  const assets = matchAssets(all, {
    titles: titles.list.data ?? [],
    fiis: fiis.list.data ?? [],
    dividends: dividends.list.data ?? [],
    cash: settings.list.data?.[0]?.cash_balance ?? 0,
  })
    .filter((m) => !m.date || m.date.startsWith(period))
    .sort((a, b) => ASSET_GROUPS.indexOf(a.group) - ASSET_GROUPS.indexOf(b.group) || a.date.localeCompare(b.date));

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
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <InvestmentTransfers
              title="Transferências"
              totals={
                accountSummary(
                  sent.filter((t) => t.date.startsWith(period)),
                  rules,
                ).investments
              }
              transfers={transfers}
            />
            <Assets matches={assets} />
          </div>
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
