import { brl, fmtDate, num } from "../lib/pb";
import {
  INVESTMENTS,
  accountCategoryOf,
  accountSummary,
  brokerSummary,
  closingBalances,
  matchTransfers,
  type AccountTransaction,
  type BrokerTransaction,
} from "../lib/account";
import { assetDifferences, assetNote, type AssetMatch } from "../lib/assets";
import { anchor } from "../lib/pending";
import { isMonth, latestYear, newestFirst, periodOf } from "../lib/period";
import { usePicked } from "../lib/usePicked";
import { ColumnChart, LineChart } from "./charts";
import { brlTick, monthTicks } from "../lib/labels";
import { WARN } from "../lib/tone";
import { PeriodHeader } from "./spending";
import { InvestmentTransfers, dayMonth } from "./statements";
import { Card, CardTitle } from "./ui";

// The parts of Conta investimento that come from the broker's statement.

const RECEIVED = "var(--viz-s1)";
const APPLIED = "var(--viz-s2)";
const CHART_MONTHS = 6;

const noteOf = (m: AssetMatch) =>
  m.status === "different" ? `${assetNote(m)} ${brl(m.statement - m.registered)}` : assetNote(m);

// Statement against what is registered: only what does not match, whatever the
// period, and nothing at all when everything does.
export function AssetDifferences({ matches }: { matches: AssetMatch[] }) {
  const wrong = assetDifferences(matches);
  if (!wrong.length) return null;
  return (
    <Card className="p-4">
      <CardTitle>Não bate com o extrato</CardTitle>
      <ul className="mt-2 divide-y divide-neutral-100 dark:divide-neutral-800">
        {newestFirst(wrong, (m) => m.date).map((m, i) => (
          <li key={i} data-item={anchor.asset(m)} className="flex items-center justify-between gap-4 py-2 text-sm tabular-nums">
            <div className="min-w-0">
              <p>{m.name}</p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                {m.group}
                {m.date && ` · ${fmtDate(m.date)}`}
              </p>
            </div>
            <div className="text-right sm:shrink-0">
              <p className="font-medium">{brl(m.statement || m.registered)}</p>
              <p className={`text-xs ${WARN}`}>{noteOf(m)}</p>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Purchases({ kinds }: { kinds: ReturnType<typeof brokerSummary>["kinds"] }) {
  return (
    <Card className="p-4">
      <CardTitle note="Por tipo">Aplicações e rendimentos</CardTitle>
      {!kinds.length && <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">Nada no período.</p>}
      <div className="mt-3 divide-y divide-neutral-100 text-sm tabular-nums dark:divide-neutral-800">
        {kinds.map((k) => (
          <details key={k.kind}>
            <summary className="flex cursor-pointer items-center justify-between gap-4 py-2 max-lg:py-2.5">
              <span>
                {k.kind}{" "}
                <span className="text-xs text-neutral-500 dark:text-neutral-400">({num(k.transactions.length)})</span>
              </span>
              <span className="font-medium">{brl(Math.abs(k.total))}</span>
            </summary>
            <ul className="pb-2 text-xs text-neutral-500 dark:text-neutral-400">
              {newestFirst(k.transactions, (t) => t.date).map((t) => (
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

export function BrokerMovements({
  broker,
  bank,
  rules,
}: {
  broker: BrokerTransaction[];
  bank: AccountTransaction[];
  rules: Map<string, string>;
}) {
  const [picked, setPicked] = usePicked();

  const months = [...new Set(broker.map((t) => t.date.slice(0, 7)))];
  const years = [...new Set(months.map((m) => m.slice(0, 4)))];
  const period = periodOf(picked, months, latestYear(months));
  const current = broker.filter((t) => t.date.startsWith(period));

  const chartMonths =
    isMonth(period)
      ? months.slice(0, months.indexOf(period) + 1).slice(-CHART_MONTHS)
      : months.filter((m) => m.startsWith(period));
  const flowLabels = monthTicks(chartMonths);
  const flows = chartMonths.map((m, i) => {
    const s = brokerSummary(broker.filter((t) => t.date.startsWith(m)));
    // A month that took out more than it put in has no column to draw.
    return { label: flowLabels[i], values: [Math.max(0, s.received), Math.max(0, s.applied)] };
  });
  const closing = closingBalances(current, isMonth(period) ? 10 : 7);
  const closingLabels = isMonth(period) ? closing.map((b) => dayMonth(b.period)) : monthTicks(closing.map((b) => b.period));
  const balances = closing.map((b, i) => ({
    label: closingLabels[i],
    values: [b.balance],
  }));

  const sent = bank.filter((t) => accountCategoryOf(t, rules) === INVESTMENTS);
  const sentNow = sent.filter((t) => t.date.startsWith(period));

  return (
    <section className="viz space-y-4">
      <PeriodHeader
        section
        title="Movimentação"
        subtitle="Extrato da corretora"
        years={years}
        months={months}
        period={period}
        onPeriod={setPicked}
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ColumnChart
          title="Recebido e aplicado"
          subtitle="Por mês, líquido"
          data={flows}
          series={[
            { key: "received", label: "Recebido", color: RECEIVED },
            { key: "applied", label: "Aplicado", color: APPLIED },
          ]}
          format={brl}
          tick={brlTick}
          height={320}
        />
        <LineChart
          title="Saldo parado"
          subtitle={isMonth(period) ? "No fim do dia" : "No fim do mês"}
          data={balances}
          color={RECEIVED}
          label="Saldo"
          format={brl}
          tick={brlTick}
          height={320}
        />
      </div>
      <div className="grid items-start grid-cols-1 gap-4 lg:grid-cols-2">
        <InvestmentTransfers
          title="Transferências"
          totals={accountSummary(sentNow, rules).investments}
          transfers={matchTransfers(sent, bank, broker).filter((t) => t.date.startsWith(period))}
        />
        <Purchases kinds={brokerSummary(current).kinds} />
      </div>
    </section>
  );
}
