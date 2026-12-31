import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AssetDifferences, BrokerMovements } from "../components/BrokerMovements";
import { OriginModal, confirmTie } from "../components/origin";
import { ImportButton } from "../components/importing";
import { GapWarnings, ImportModal, dayMonth } from "../components/statements";
import { LoadCard } from "../components/loading";
import { loadOf } from "../lib/load";
import { Card, CardTitle, EmptyCard, PageHeader } from "../components/ui";
import { useRates } from "../components/invest";
import type { AccountRule, AccountTransaction, BrokerTransaction } from "../lib/account";
import { matchAssets } from "../lib/assets";
import { answersOf } from "../lib/links";
import { answerLabel, candidatesFor, lineKinds, lineOrigins } from "../lib/origin";
import { localDay } from "../lib/coverage";
import { fiiTotals, holdingChange, receivedDividends, sortFiis, type FiiDividend, type FiiHolding } from "../lib/fiis";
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
import { heldTitles, titleStates } from "../lib/titles";
import { ROUTES } from "../lib/routes";
import { readSortPref } from "../lib/useSortPref";
import { brl, fmtDate } from "../lib/pb";
import { WARN, resultTone } from "../lib/tone";
import { StatCards } from "../components/spending";
import { useArrival } from "../lib/useArrival";
import { useCollection } from "../lib/useCollection";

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
  // The line whose asset is being picked.
  const [tying, setTying] = useState<BrokerTransaction | null>(null);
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
  // The broker's statement also tells which titles were redeemed.
  const statement = broker.list.data ?? [];
  const states = titleStates(titles, statement, localDay(new Date()));
  const held = heldTitles(states);
  const privatePositions = positions(
    held.filter((i) => !isTesouro(i)),
    rates,
    undefined,
    readSortPref("renda-fixa"),
  );
  const tesouroPositions = positions(held.filter(isTesouro), rates, undefined, readSortPref("tesouro"));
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
  const funds = fiis.list.data ?? [];
  const variable = fiiTotals(funds, receivedDividends(statement, funds, dividends.list.data ?? []));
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

  const matches = matchAssets(statement, {
    titles, // the redeemed ones too: they were bought all the same
    fiis: funds,
  });
  const answers = {
    origins: lineOrigins(statement, { titles, fiis: funds }, matches),
    links: answersOf(statement, { titles, fiis: funds }),
    labelOf: (link: string) => answerLabel(link, { titles, fiis: funds }),
    onPick: setTying,
  };
  const candidates = (t: BrokerTransaction) => candidatesFor(t, states, funds);
  const confirmed = (t: BrokerTransaction, link: string) => confirmTie(t, titles.find((i) => i.id === link), rates);
  const tie = (t: BrokerTransaction, link: string) => broker.update.mutateAsync({ id: t.id, data: { link } });

  if (!ready) {
    return (
      <div className="space-y-6">
        <PageHeader title="Conta investimento" subtitle="Carteira e movimentação" />
        <LoadCard load={load} what="a carteira" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Conta investimento" subtitle="Carteira e movimentação">
        <ImportButton onClick={() => setImporting(true)}>Importar extrato</ImportButton>
      </PageHeader>

      <StatCards
        items={[
          { label: "Valor atual", value: current, icon: "wallet", note: ["Atual ou aplicado", " + saldo"] },
          { label: "Valor aplicado", value: applied, icon: "arrowIn" },
          {
            label: "Resultado",
            value: incomplete ? "Estimativa pendente" : result,
            icon: "trend",
            tone: incomplete ? WARN : resultTone(result),
          },
          { label: "Proventos recebidos", value: variable.dividends, icon: "cash" },
          {
            label: "Saldo parado",
            value: cashBalance,
            icon: "clock",
            note: lastEntry && [`Em ${dayMonth(lastEntry.date)}`],
          },
        ]}
      />
      {incomplete && (
        <p className={`text-sm ${WARN}`}>
          Informe {missingLabel || "o IPCA estimado"} em {missingPages} para completar a estimativa.
        </p>
      )}

      <GapWarnings transactions={statement} />
      <AssetDifferences
        matches={matches}
        broker={statement}
        states={states}
        candidates={candidates}
        confirmed={confirmed}
        onTie={tie}
        onElsewhere={(inv, credit_elsewhere) => investments.update.mutateAsync({ id: inv.id, data: { credit_elsewhere } })}
        {...answers}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {groups.map((group) => (
          <Card key={group.label} className="p-4">
            <CardTitle>
              <Link to={group.to} className="flex items-center justify-between gap-4 hover:underline max-lg:-my-2 max-lg:py-2">
                {group.label}
                <span aria-hidden="true">→</span>
              </Link>
            </CardTitle>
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
                        row.value === null ? WARN : resultTone(row.value)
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
          <CardTitle>Disponível para resgate</CardTitle>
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
          <CardTitle>Próximas datas de resgate</CardTitle>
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
          kindOf={lineKinds(statement, { titles, fiis: funds })}
          {...answers}
        />
      ) : (
        <EmptyCard message="Nenhum extrato importado.">
          <ImportButton onClick={() => setImporting(true)}>Importar extrato</ImportButton>
        </EmptyCard>
      )}

      {tying && (
        <OriginModal
          line={tying}
          candidates={candidates(tying)}
          current={answers.links.get(tying.id) ?? ""}
          confirmed={confirmed}
          onTie={tie}
          onClose={() => setTying(null)}
        />
      )}
      {importing && (
        <ImportModal
          account="broker"
          onClose={() => setImporting(false)}
          onImported={() => setImporting(false)}
        />
      )}
    </div>
  );
}
