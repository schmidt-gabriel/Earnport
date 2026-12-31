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
import { QUESTION, answerable, type Candidate, type Origin } from "../lib/origin";
import type { Investment } from "../lib/invest";
import { NO_CREDIT, missingCredits, type TitleStatus } from "../lib/titles";
import { OriginChips, TieButton, chip, useAnswer } from "./origin";
import { isMonth, latestYear, newestFirst, periodOf } from "../lib/period";
import { usePicked } from "../lib/usePicked";
import { ColumnChart, LineChart } from "./charts";
import { brlTick, monthTicks } from "../lib/labels";
import { WARN } from "../lib/tone";
import { PeriodHeader } from "./spending";
import { InvestmentTransfers, dayMonth } from "./statements";
import { ELSEWHERE } from "./titles";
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
  line?: BrokerTransaction; // to be answered; a purchase not registered may be a tax
  missing?: Investment; // whose credit was not found
}

/** What the answers need: the origin of each line, how an answer reads and where to pick one. */
export interface Answers {
  origins: Map<string, Origin>;
  links: Map<string, string>; // the answers that count
  labelOf: (link: string) => string;
  onPick: (line: BrokerTransaction) => void;
}

// Statement against what is registered: only what does not match or nobody answered yet,
// whatever the period, and nothing at all when everything does.
export function AssetDifferences({
  matches,
  broker,
  states,
  candidates,
  confirmed,
  onTie,
  onElsewhere,
  origins,
  links,
  labelOf,
  onPick,
}: {
  matches: AssetMatch[];
  broker: BrokerTransaction[];
  states: TitleStatus[];
  candidates: (line: BrokerTransaction) => Candidate[];
  confirmed: (line: BrokerTransaction, link: string) => boolean;
  onTie: (line: BrokerTransaction, link: string) => Promise<unknown>;
  onElsewhere: (inv: Investment, elsewhere: boolean) => Promise<unknown>;
} & Answers) {
  const { answer, undo, saving, error, last } = useAnswer();
  const tie = (line: BrokerTransaction, link: string) =>
    confirmed(line, link) &&
    answer(`${line.description}: ${labelOf(link)}`, () => onTie(line, link), () => onTie(line, links.get(line.id) ?? ""));
  const wrong: Row[] = [
    ...assetDifferences(matches).map((m): Row => {
      const line = m.status === "not-registered" && m.group !== "Rendimentos" ? broker.find((t) => t.id === m.lines[0]) : undefined;
      return {
        key: anchor.asset(m),
        date: m.date,
        name: m.name,
        detail: [m.group, m.date && fmtDate(m.date)].filter(Boolean).join(" · "),
        amount: m.statement || m.registered,
        note: noteOf(m),
        line,
      };
    }),
    ...broker.filter((t) => origins.get(t.id) === "asked").map((t): Row => ({
      key: t.id,
      date: t.date,
      name: t.description,
      detail: fmtDate(t.date),
      amount: t.amount,
      note: QUESTION,
      line: t,
    })),
    ...missingCredits(states).map(({ investment, date }): Row => ({
      key: anchor.title(investment),
      date,
      name: investment.name,
      detail: fmtDate(date),
      amount: investment.amount ?? 0,
      note: NO_CREDIT,
      missing: investment,
    })),
  ];
  if (!wrong.length && !last) return null;
  return (
    <Card className="p-4">
      <CardTitle>Não bate com o extrato</CardTitle>
      {last && (
        <p role="status" className="mt-2 flex flex-wrap items-center gap-x-1 text-sm text-neutral-600 dark:text-neutral-400">
          <span className="min-w-0 break-words">
            {last.text}
          </span>
          <TieButton disabled={saving} onClick={undo}>Desfazer</TieButton>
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
            {m.line && (
              <OriginChips
                candidates={candidates(m.line)}
                disabled={saving}
                onTie={(link) => tie(m.line!, link)}
                onMore={() => onPick(m.line!)}
              />
            )}
            {m.missing && (
              <button
                type="button"
                className={`mt-2 ${chip}`}
                disabled={saving}
                onClick={() => answer(`${m.name}: ${ELSEWHERE}`, () => onElsewhere(m.missing!, true), () => onElsewhere(m.missing!, false))}
              >
                {ELSEWHERE}
              </button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

// Here any answer can be changed.
function Purchases({
  kinds,
  origins,
  links,
  labelOf,
  onPick,
}: { kinds: ReturnType<typeof brokerSummary>["kinds"] } & Answers) {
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
                    {answerable(origins.get(t.id)) && (
                      <span className="block">
                        <TieButton onClick={() => onPick(t)}>
                          {labelOf(links.get(t.id) ?? "")}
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
  kindOf,
  ...answers
}: {
  broker: BrokerTransaction[];
  bank: AccountTransaction[];
  rules: Map<string, string>;
  kindOf: (t: BrokerTransaction) => string;
} & Answers) {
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
    const s = brokerSummary(broker.filter((t) => t.date.startsWith(m)), kindOf);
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
        <Purchases kinds={brokerSummary(current, kindOf).kinds} {...answers} />
      </div>
    </section>
  );
}
