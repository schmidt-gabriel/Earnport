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
import type { Investment, Rates } from "../lib/invest";
import { anchor } from "../lib/pending";
import { askedLines, linkOf, mayBeOfTitle, titleProblems, type TitleStatus } from "../lib/titles";
import { TieButton, TitleChips, linkLabel, useTie, type Tie } from "./titles";
import { isMonth, latestYear, newestFirst, periodOf } from "../lib/period";
import { usePicked } from "../lib/usePicked";
import { ColumnChart, LineChart } from "./charts";
import { brlTick, monthTicks } from "../lib/labels";
import { WARN } from "../lib/tone";
import { PeriodHeader } from "./spending";
import { InvestmentTransfers, dayMonth } from "./statements";
import { Card, CardTitle, ErrorText } from "./ui";

// The parts of Conta investimento that come from the broker's statement.

const RECEIVED = "var(--viz-s1)";
const APPLIED = "var(--viz-s2)";
const CHART_MONTHS = 6;

const noteOf = (m: AssetMatch) =>
  m.status === "different" ? `${assetNote(m)} ${brl(m.statement - m.registered)}` : assetNote(m);

interface Row {
  key: string; // data-item
  date: string;
  name: string;
  detail: string;
  amount: number;
  note: string;
  asked?: BrokerTransaction; // "De qual título?"
  line?: BrokerTransaction; // may be of a title all the same
}

// Statement against what is registered: only what does not match or nobody answered yet,
// whatever the period, and nothing at all when everything does.
export function AssetDifferences({
  matches,
  broker,
  states,
  rates,
  onTie,
  onPick,
}: {
  matches: AssetMatch[];
  broker: BrokerTransaction[];
  states: TitleStatus[];
  rates: Rates;
  onTie: Tie;
  onPick: (line: BrokerTransaction) => void;
}) {
  const titles = states.map((s) => s.investment);
  const { tie, saving, error, last } = useTie(onTie);
  const wrong: Row[] = [
    ...assetDifferences(matches).map((m): Row => {
      const line = m.status === "not-registered" ? broker.find((t) => t.id === m.lines[0]) : undefined;
      return {
        key: anchor.asset(m),
        date: m.date,
        name: m.name,
        detail: [m.group, m.date && fmtDate(m.date)].filter(Boolean).join(" · "),
        amount: m.statement || m.registered,
        note: noteOf(m),
        line: line && mayBeOfTitle(line) ? line : undefined,
      };
    }),
    ...askedLines(broker, titles).map((t): Row => ({
      key: t.id,
      date: t.date,
      name: t.description,
      detail: fmtDate(t.date),
      amount: t.amount,
      note: "De qual título?",
      asked: t,
    })),
    ...titleProblems(states).map((p): Row => ({
      key: anchor.title(p.investment),
      date: p.date,
      name: p.investment.name,
      detail: fmtDate(p.date),
      amount: p.amount,
      note: p.note,
    })),
  ];
  if (!wrong.length && !last) return null;
  return (
    <Card className="p-4">
      <CardTitle>Não bate com o extrato</CardTitle>
      {last && (
        <p role="status" className="mt-2 flex flex-wrap items-center gap-x-1 text-sm text-neutral-600 dark:text-neutral-400">
          <span className="min-w-0 break-words">
            {last.line.description}: {linkLabel(last.link, titles)}
          </span>
          <TieButton disabled={saving} onClick={() => tie(last.line, last.line.link ?? "")}>Desfazer</TieButton>
        </p>
      )}
      <ErrorText className="mt-2">{error}</ErrorText>
      <ul className="mt-2 divide-y divide-neutral-100 dark:divide-neutral-800">
        {newestFirst(wrong, (m) => m.date).map((m, i) => (
          <li key={`${m.key}#${i}`} data-item={m.key} className="py-2 text-sm tabular-nums">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="break-words">{m.name}</p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">{m.detail}</p>
              </div>
              <div className="shrink-0 text-right max-sm:max-w-1/2">
                <p className="font-medium">{brl(m.amount)}</p>
                <p className={`text-xs ${WARN}`}>{m.note}</p>
              </div>
            </div>
            {m.asked && (
              <TitleChips
                line={m.asked}
                states={states}
                rates={rates}
                disabled={saving}
                onTie={(link) => tie(m.asked!, link)}
                onMore={() => onPick(m.asked!)}
              />
            )}
            {m.line && <TieButton onClick={() => onPick(m.line!)}>É de um título?</TieButton>}
          </li>
        ))}
      </ul>
    </Card>
  );
}

// Here a line of a title, or that may be of one, can have its answer changed.
function Purchases({
  kinds,
  matches,
  titles,
  onPick,
}: {
  kinds: ReturnType<typeof brokerSummary>["kinds"];
  matches: AssetMatch[];
  titles: Investment[];
  onPick: (line: BrokerTransaction) => void;
}) {
  const bought = new Set(matches.filter((m) => m.status === "ok").flatMap((m) => m.lines));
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
                  <span className="min-w-0 flex-1 break-words">
                    {t.description}
                    {mayBeOfTitle(t) && !bought.has(t.id) && (
                      <span className="block">
                        <TieButton onClick={() => onPick(t)}>
                          {linkOf(t, titles) ? linkLabel(linkOf(t, titles), titles) : "É de um título?"}
                        </TieButton>
                      </span>
                    )}
                  </span>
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
  matches,
  titles,
  onPick,
}: {
  broker: BrokerTransaction[];
  bank: AccountTransaction[];
  rules: Map<string, string>;
  matches: AssetMatch[];
  titles: Investment[];
  onPick: (line: BrokerTransaction) => void;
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
        <Purchases kinds={brokerSummary(current).kinds} matches={matches} titles={titles} onPick={onPick} />
      </div>
    </section>
  );
}
