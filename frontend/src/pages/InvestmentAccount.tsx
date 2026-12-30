import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AssetDifferences, BrokerMovements } from "../components/BrokerMovements";
import { ImportButton } from "../components/importing";
import { GapWarnings, ImportModal, dayMonth } from "../components/statements";
import { LoadCard } from "../components/loading";
import { loadOf } from "../lib/load";
import { Card, PageHeader } from "../components/ui";
import { useRates } from "../components/invest";
import type { AccountRule, AccountTransaction, BrokerTransaction } from "../lib/account";
import { matchAssets } from "../lib/assets";
import { fiiTotals, holdingChange, sortFiis, type FiiDividend, type FiiHolding } from "../lib/fiis";
import {
  currentValueOf,
  indexerOf,
  isTesouro,
  portfolioTotals,
  positionResult,
  positions,
  type Investment,
  type Position,
} from "../lib/invest";
import { ROUTES } from "../lib/routes";
import { readSortPref } from "../lib/useSortPref";
import { brl, fmtDate } from "../lib/pb";
import { useArrival } from "../lib/useArrival";
import { useCollection } from "../lib/useCollection";

const resultTone = (value: number) =>
  value < 0 ? "text-red-600 dark:text-red-400" : value > 0 ? "text-emerald-600 dark:text-emerald-400" : "";

// Head of Investimentos: what the portfolio is worth today, then what moved
// through the account at the broker.
export default function InvestmentAccount() {
  const broker = useCollection<BrokerTransaction>("broker_transactions_invest", { sort: "date,position" });
  const bank = useCollection<AccountTransaction>("account_transactions_invest", { sort: "date,position" });
  const rules = useCollection<AccountRule>("account_rules_invest", { sort: "party" });
  const investments = useCollection<Investment>("investments_invest", { sort: "name" });
  const fiis = useCollection<FiiHolding>("fiis_invest", { sort: "ticker" });
  const dividends = useCollection<FiiDividend>("fii_dividends_invest", { sort: "-payment_date" });
  const { list: settings, rates } = useRates();
  const [importing, setImporting] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();

  // The sidebar "+" links here with ?new=1.
  useEffect(() => {
    if (searchParams.get("new") === "1") {
      setImporting(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // Same order each page was last left in.
  const titles = investments.list.data ?? [];
  const privatePositions = positions(
    titles.filter((i) => !isTesouro(i)),
    rates,
    undefined,
    readSortPref("renda-fixa"),
  );
  const tesouroPositions = positions(titles.filter(isTesouro), rates, undefined, readSortPref("tesouro"));
  const fixedPositions = [...privatePositions, ...tesouroPositions];
  const holdings = sortFiis(fiis.list.data ?? [], readSortPref("fiis"));
  const fixed = portfolioTotals(fixedPositions);
  const daily = fixedPositions.filter(
    (p) => p.investment.liquidity === "daily" && !p.pending && p.amount > 0,
  );
  const dailyPrincipal = daily.reduce((sum, p) => sum + p.amount, 0);
  const upcoming = fixedPositions
    .filter(
      (p) =>
        p.investment.liquidity === "maturity" &&
        !p.pending &&
        !p.matured &&
        p.daysUntilMaturity !== null &&
        !!p.investment.maturity,
    )
    .sort((a, b) =>
      (a.daysUntilMaturity ?? 0) - (b.daysUntilMaturity ?? 0) ||
      a.investment.name.localeCompare(b.investment.name),
    );
  const variable = fiiTotals(fiis.list.data ?? [], dividends.list.data ?? []);
  const titleRows = (list: Position[]) =>
    list.map((p) => ({
      id: p.investment.id,
      name: p.investment.name,
      detail: currentValueOf(p.investment) !== null
        ? "Valor atual informado"
        : p.pending ? "Aplicação pendente" : "Ganho líquido estimado",
      value: positionResult(p),
    }));
  const privateTotals = portfolioTotals(privatePositions);
  const tesouroTotals = portfolioTotals(tesouroPositions);
  const groups = [
    { label: "Renda Fixa", to: ROUTES.pf.fixedIncome, ...privateTotals, rows: titleRows(privatePositions) },
    { label: "Tesouro Direto", to: ROUTES.pf.tesouro, ...tesouroTotals, rows: titleRows(tesouroPositions) },
    {
      label: "Fundos Imobiliários",
      to: ROUTES.pf.fiis,
      amount: variable.cost,
      value: variable.value,
      result: variable.change,
      incomplete: false,
      rows: holdings.map((fii) => ({
        id: fii.id,
        name: fii.ticker,
        detail: "Variação da cotação",
        value: holdingChange(fii),
      })),
    },
  ];
  const applied = fixed.amount + variable.cost;
  // Idle at the broker, from the last imported statement.
  const statement = broker.list.data ?? [];
  const lastEntry = statement.at(-1);
  const cashBalance = lastEntry?.balance ?? 0;
  // Fixed income at the value typed in, else its principal (never the
  // estimate); FIIs at market value; plus the cash balance.
  const current = fixed.value + variable.value + cashBalance;
  const result = fixed.result + variable.change;
  const incomplete = fixed.incomplete;
  // Which estimate is missing: only IPCA and Selic positions can lack one.
  const missingResult = fixedPositions.filter((p) => positionResult(p) === null);
  const missingSelic = missingResult.some((p) => indexerOf(p.investment) === "selic");
  const missingIpca = missingResult.some((p) => indexerOf(p.investment) === "ipca");
  const missingLabel = [missingIpca && "o IPCA estimado", missingSelic && "a Selic estimada"]
    .filter(Boolean)
    .join(" e ");
  const missingPages = [
    missingResult.some((p) => !isTesouro(p.investment)) && "Renda Fixa",
    missingResult.some((p) => isTesouro(p.investment)) && "Tesouro Direto",
  ]
    .filter(Boolean)
    .join(" e ");
  const lists = [broker.list, bank.list, rules.list, investments.list, fiis.list, dividends.list];
  const load = loadOf(...lists, settings);
  const ready = load.status === "ready";

  useArrival(ready, () => false);

  if (!ready) {
    return (
      <div className="space-y-6">
        <PageHeader title="Conta investimento" subtitle="Carteira e movimentação" />
        <LoadCard load={load} what="a carteira" />
      </div>
    );
  }

  const summary = [
    { label: "Valor atual", value: brl(current), detail: "Atual ou aplicado + saldo" },
    { label: "Valor aplicado", value: brl(applied) },
    { label: "Resultado", value: incomplete ? "Estimativa pendente" : brl(result) },
    { label: "Proventos recebidos", value: brl(variable.dividends) },
    { label: "Saldo parado", value: brl(cashBalance), detail: lastEntry && `Em ${dayMonth(lastEntry.date)}` },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Conta investimento" subtitle="Carteira e movimentação">
        <ImportButton onClick={() => setImporting(true)}>Importar extrato</ImportButton>
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-5">
        {summary.map((item) => (
          <Card key={item.label} className="p-3 sm:p-4">
            <p className="text-xs text-neutral-500 dark:text-neutral-400">{item.label}</p>
            <p className="mt-1 font-semibold tabular-nums sm:text-lg">{item.value}</p>
            {item.detail && (
              <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">{item.detail}</p>
            )}
          </Card>
        ))}
      </div>
      {incomplete && (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          Informe {missingLabel || "o IPCA estimado"} em {missingPages} para completar a estimativa.
        </p>
      )}

      <GapWarnings transactions={statement} />
      <AssetDifferences
        matches={matchAssets(statement, {
          titles,
          fiis: fiis.list.data ?? [],
          dividends: dividends.list.data ?? [],
        })}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {groups.map((group) => (
          <Card key={group.label} className="p-4">
            <h2 className="font-semibold">
              <Link to={group.to} className="flex items-center justify-between gap-4 hover:underline max-lg:-my-2 max-lg:py-2">
                {group.label}
                <span aria-hidden="true">→</span>
              </Link>
            </h2>
            <p className="mt-3 text-xl font-semibold tabular-nums">{brl(group.value)}</p>
            <p className="mt-1 text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
              {brl(group.amount)} aplicados
              {!group.incomplete && group.amount > 0 && (
                <span className={resultTone(group.result)}> · {brl(group.result)}</span>
              )}
            </p>
            {group.rows.length > 0 ? (
              <ul className="mt-3 divide-y divide-neutral-100 border-t border-neutral-100 dark:divide-neutral-800 dark:border-neutral-800">
                {group.rows.map((row) => (
                  <li key={row.id} className="flex justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="block lg:truncate">{row.name}</span>
                      <span className="block text-xs text-neutral-500 dark:text-neutral-400">{row.detail}</span>
                    </span>
                    <span
                      className={`shrink-0 self-center text-right tabular-nums ${
                        row.value === null ? "text-amber-700 dark:text-amber-400" : resultTone(row.value)
                      }`}
                    >
                      {row.value === null ? "Estimativa pendente" : brl(row.value)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">Nenhum ativo cadastrado.</p>
            )}
          </Card>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="p-4">
          <h2 className="font-semibold">Disponível para resgate</h2>
          <p className="mt-3 text-xl font-semibold tabular-nums">{brl(dailyPrincipal)}</p>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            Principal aplicado · liquidez diária
          </p>
          {daily.length > 0 ? (
            <ul className="mt-4 divide-y divide-neutral-100 dark:divide-neutral-800">
              {daily.map((p) => (
                <li key={p.investment.id} className="flex justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 lg:truncate">{p.investment.name}</span>
                  <span className="shrink-0 tabular-nums">{brl(p.amount)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-sm text-neutral-500 dark:text-neutral-400">
              Nenhum título com liquidez diária.
            </p>
          )}
        </Card>
        <Card className="p-4">
          <h2 className="font-semibold">Próximas datas de resgate</h2>
          {upcoming.length > 0 ? (
            <ul className="mt-3 divide-y divide-neutral-100 dark:divide-neutral-800">
              {upcoming.map((p) => (
                <li key={p.investment.id} className="flex justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="block lg:truncate">{p.investment.name}</span>
                    <span className="block tabular-nums text-xs text-neutral-500 dark:text-neutral-400">
                      {fmtDate(p.investment.maturity!)}
                      {p.daysUntilMaturity === 0 && " · hoje"}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block tabular-nums">
                      {p.atMaturity ? brl(p.atMaturity.net) : "Estimativa pendente"}
                    </span>
                    {p.atMaturity && (
                      <span className="block text-xs text-neutral-500 dark:text-neutral-400">
                        Líquido estimado
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">
              Nenhum resgate agendado.
            </p>
          )}
        </Card>
      </div>

      {statement.length > 0 ? (
        <BrokerMovements
          broker={statement}
          bank={bank.list.data ?? []}
          rules={new Map(rules.list.data?.map((r) => [r.party, r.category]))}
        />
      ) : (
        <Card className="p-10 text-center text-sm text-neutral-500 dark:text-neutral-400">
          Nenhum extrato importado.
        </Card>
      )}

      {importing && (
        <ImportModal
          account="broker"
          stored={statement}
          onClose={() => setImporting(false)}
          onImported={() => setImporting(false)}
        />
      )}
    </div>
  );
}
