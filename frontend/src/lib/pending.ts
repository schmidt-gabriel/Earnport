// What needs attention across the app, one line each, built on the rules the pages
// themselves use. It takes everything stored, whatever the period on screen. Pure,
// no React/IO.
import {
  INVESTMENTS,
  PROFITS,
  TRANSFER_STATUS,
  accountCategoryOf,
  accountRuleMap,
  accountUnidentified,
  balanceCheck,
  billDate,
  billUnpaid,
  cardBills,
  cents,
  matchProfits,
  matchTransfers,
  partyKey,
  partyOf,
  statementGaps,
  type AccountRule,
  type AccountTransaction,
  type BillMatch,
  type BrokerTransaction,
  type ProfitMatch,
  type TransferMatch,
} from "./account";
import { assetDifferences, assetNote, matchAssets, type AssetMatch } from "./assets";
import { merchantKey, purchaseUnidentified, type CardInvoice, type CardRule, type CardTransaction } from "./card";
import {
  KIND_LABEL,
  RELATION_LABEL,
  absentRecords,
  companyParty,
  pendingMatches,
  personalMonths,
  problemOf,
  recordDate,
  relateCompany,
  type CompanyRule,
  type CompanyTransaction,
  type PersonalMonth,
} from "./companyAccount";
import {
  alertText,
  groupBy,
  invoiceAlerts,
  invoicePeriods,
  statementAlerts,
  statementPeriods,
  type CardDays,
  type CoverageAlert,
} from "./coverage";
import type { FiiDividend, FiiHolding } from "./fiis";
import { indexerOf, isTesouro, positionOf, ratesOf, type Investment, type StoredRates } from "./invest";
import type { Mode } from "./mode";
import { fmtDate, monthLabel, monthYear } from "./period";
import {
  duePayments,
  expenseIsUsd,
  expenseLabel,
  expenseMatchesService,
  irrfDivergences,
  type Expense,
  type ImportRecord,
  type PlatformRecord,
  type ProfitDistribution,
  type RecurringService,
} from "./types";

export interface PendingItem {
  key: string; // unique within its side
  side: Mode;
  page: string; // route of the page that shows it
  kind: string; // what is wrong, in the words of the page
  label: string;
  detail: string;
  amount?: number; // of a difference, how much it is
  usd?: boolean; // `amount` is in USD
  count: number; // records behind the line
  to: string; // the page, on the right period, asked to show the item
}

// How a row without a form of its own is found on its page (`data-item`). The
// others go by the id of their record.
export const anchor = {
  personal: (m: Pick<PersonalMonth, "month">) => `personal:${m.month}`,
  gap: (g: { to: string }) => `gap:${g.to}`,
  bill: (b: Pick<BillMatch, "month">) => `bill:${b.month}`,
  profit: (p: ProfitMatch) => `profit:${p.date}:${cents(p.received)}`,
  transfer: (t: TransferMatch) => `transfer:${t.date}:${cents(t.amount)}`,
  asset: (m: AssetMatch) => `asset:${m.group}:${m.name}:${m.date}:${cents(m.statement || m.registered)}`,
  balance: "balance",
};

type Line = Omit<PendingItem, "key" | "side" | "count" | "to"> & { count?: number; period?: string; item: string };

// Two rows may be alike (the same amount sent twice in a day), so the key counts them.
function finish(side: Mode, lines: Line[]): PendingItem[] {
  const seen = new Map<string, number>();
  return lines.map(({ period, item, count = 1, ...line }) => {
    const base = `${line.page}:${line.kind}:${item}`;
    const nth = (seen.get(base) ?? 0) + 1;
    seen.set(base, nth);
    const query = new URLSearchParams({ ...(period && { p: period }), t: item });
    return { ...line, key: nth > 1 ? `${base}#${nth}` : base, side, count, to: `${line.page}?${query}` };
  });
}

const entries = (count: number) => `${count} ${count === 1 ? "lançamento" : "lançamentos"}`;

// Months to import: not the one still running, nor what the bank no longer exports.
const toImport = (alerts: CoverageAlert[], page: string, today: string): Line[] =>
  alerts
    .filter((a) => a.state !== "open" && a.download !== "gone")
    .map((a) => ({ page, kind: "Falta importar", label: alertText(a, today), detail: "", period: a.month, item: a.key }));

const gapLines = (rows: Parameters<typeof statementGaps>[0], page: string): Line[] =>
  statementGaps(rows).map((g) => ({
    page,
    kind: "Faltam lançamentos",
    label: `Entre ${fmtDate(g.from)} e ${fmtDate(g.to)}`,
    detail: "",
    amount: g.amount,
    item: anchor.gap(g),
  }));

// What nobody identified, one line per name, as correcting one settles them all.
// It opens the latest.
function unidentified<T extends { id: string; amount: number }>(
  page: string,
  rows: T[],
  keyOf: (row: T) => string,
  nameOf: (row: T) => string,
  dateOf: (row: T) => string,
  monthOf: (row: T) => string,
): Line[] {
  const ordered = [...rows].sort((a, b) => monthOf(a).localeCompare(monthOf(b)) || dateOf(a).localeCompare(dateOf(b)));
  return [...groupBy(ordered, keyOf).values()].map((group) => {
    const last = group[group.length - 1];
    return {
      page,
      kind: "Não identificado",
      label: nameOf(last),
      detail: group.length > 1 ? entries(group.length) : fmtDate(dateOf(last)),
      amount: group.reduce((sum, row) => sum + cents(row.amount), 0) / 100,
      count: group.length,
      period: monthOf(last),
      item: last.id,
    };
  });
}

// Everything stored on the CNPJ side that the checks need. The lists come in the
// order of the page they are checked on: transactions by date and position, the
// records by date.
export interface CompanyData {
  transactions: CompanyTransaction[];
  rules: CompanyRule[];
  imports: ImportRecord[];
  expenses: Expense[];
  profits: ProfitDistribution[];
  platforms: PlatformRecord[];
  services: RecurringService[];
}

// `today` is "YYYY-MM-DD".
export function companyPending(data: CompanyData, today: string): PendingItem[] {
  const late = duePayments(data.services, data.expenses, "", today).filter((d) => d.overdue);
  const overdue = late
    // A bill registered under the name of its service is the same payment.
    .filter(
      ({ service, date }) =>
        !service ||
        !late.some((o) => o.expense && o.date.slice(0, 7) === date.slice(0, 7) && expenseMatchesService(o.expense, service.name)),
    )
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(({ date, service, expense }): Line => ({
      page: "/despesas",
      kind: "Atrasada",
      label: expense ? expenseLabel(expense) : service!.name,
      detail: fmtDate(date),
      amount: (expense ? expense.amount : service!.default_amount) || undefined,
      usd: !!expense && expenseIsUsd(expense),
      period: date.slice(0, 7),
      item: (expense ?? service!).id,
    }));

  const names = new Map(data.platforms.map((p) => [p.id, p.name]));
  const related = relateCompany({ ...data, platformName: (id) => names.get(id ?? "") ?? "" });
  const unmatched = pendingMatches(related.matches).map((m): Line => {
    const { id, date, description, amount } = m.transaction;
    const different = problemOf(m) === "difference";
    return {
      page: "/conta",
      kind: different ? "Diferença" : RELATION_LABEL.unregistered,
      label: companyParty(description),
      detail: fmtDate(date),
      amount: different ? m.difference : amount,
      period: date.slice(0, 7),
      item: id,
    };
  });
  // Nothing imported is not a statement that disagrees.
  const absent = absentRecords(related.missing).map((r): Line => ({
    page: "/conta",
    kind: "Fora do extrato",
    label: r.label,
    detail: `${KIND_LABEL[r.kind]} · ${recordDate(r)}`,
    amount: r.amounts[0],
    period: r.date.slice(0, 7),
    item: r.key,
  }));
  const personal = personalMonths(related, related.records).map((m): Line => ({
    page: "/conta",
    kind: m.registered ? "Atualizar distribuição" : "Adicionar distribuição",
    label: monthYear(m.month),
    detail: entries(m.count),
    amount: m.amount,
    count: m.count,
    period: m.month,
    item: anchor.personal(m),
  }));

  const irrf = irrfDivergences(data.profits).map(({ distribution: d, expected }): Line => ({
    page: "/lucros",
    kind: "IRRF fora da regra",
    label: "Distribuição de lucros",
    detail: fmtDate(d.month),
    amount: (cents(d.irrf ?? 0) - cents(expected)) / 100,
    period: d.month.slice(0, 7),
    item: d.id,
  }));

  return finish("pj", [
    ...overdue,
    ...toImport(statementAlerts(statementPeriods(data.transactions, today), today), "/conta", today),
    ...personal,
    ...unmatched,
    ...absent,
    ...irrf,
  ]);
}

// The same for the PF side.
export interface PersonalData {
  transactions: AccountTransaction[];
  rules: AccountRule[];
  profits: ProfitDistribution[]; // of the CNPJ side
  invoices: CardInvoice[];
  purchases: CardTransaction[];
  cardRules: CardRule[];
  settings: (StoredRates & CardDays & { account_balance?: number; account_balance_at?: string })[]; // one record at most
  broker: BrokerTransaction[];
  investments: Investment[];
  fiis: FiiHolding[];
  dividends: FiiDividend[];
}

export function personalPending(data: PersonalData, today: string): PendingItem[] {
  const settings = data.settings[0] ?? {};
  const alerts = [
    ...statementAlerts(statementPeriods(data.transactions, today), today, true),
    ...invoiceAlerts(invoicePeriods(data.invoices, data.purchases, settings, today)),
  ];

  return finish("pf", [
    ...toImport(alerts, "/pf/geral", today),
    ...brokerLines(data),
    ...titleLines(data.investments, settings, today),
    ...accountLines(data, settings),
    ...cardLines(data),
  ]);
}

function brokerLines({ broker, investments: titles, fiis, dividends }: PersonalData): Line[] {
  const page = "/pf/conta-investimento";
  return [
    ...gapLines(broker, page),
    ...assetDifferences(matchAssets(broker, { titles, fiis, dividends })).map((m): Line => ({
      page,
      kind: assetNote(m),
      label: m.name,
      detail: [m.group, fmtDate(m.date)].filter(Boolean).join(" · "),
      amount: m.status === "different" ? (cents(m.statement) - cents(m.registered)) / 100 : m.statement || m.registered,
      item: anchor.asset(m),
    })),
  ];
}

function accountLines(data: PersonalData, settings: PersonalData["settings"][number]): Line[] {
  const { transactions, profits, broker } = data;
  const page = "/pf/conta";
  const rules = accountRuleMap(transactions, data.rules, profits);
  const of = (category: string) => transactions.filter((t) => accountCategoryOf(t, rules) === category);
  const latest = transactions.at(-1)?.date ?? "";
  const months = new Set(transactions.map((t) => t.date.slice(0, 7)));
  // The page offers only months with something in them; the others show in the year.
  const periodOf = (date: string) => (months.has(date.slice(0, 7)) ? date.slice(0, 7) : date.slice(0, 4));
  const balance = balanceCheck(transactions, settings);
  const { bills, unmatched } = cardBills(transactions, data.invoices, data.purchases);
  const invoice = (b: BillMatch, kind: string, amount: number): Line => ({
    page,
    kind,
    label: `Fatura ${monthLabel(b.month)}`,
    detail: b.paidAt && `Paga em ${fmtDate(b.paidAt)}`,
    amount,
    period: periodOf(billDate(b, latest.slice(0, 7))),
    item: anchor.bill(b),
  });
  return [
    ...gapLines(transactions, page),
    ...(balance.reached && balance.difference
      ? [{ page, kind: "Diferença", label: "Saldo atual", detail: fmtDate(balance.at), amount: balance.difference, item: anchor.balance }]
      : []),
    ...unidentified(
      page,
      transactions.filter((t) => accountUnidentified(t, rules)),
      partyKey,
      (t) => partyOf(t.description),
      (t) => t.date,
      (t) => t.date.slice(0, 7),
    ),
    ...matchProfits(transactions, of(PROFITS), profits)
      .filter((p) => !p.registered)
      .map((p): Line => ({
        page,
        kind: "Sem registro no CNPJ",
        label: "Distribuição de lucros",
        detail: fmtDate(p.date),
        amount: p.received,
        period: periodOf(p.date),
        item: anchor.profit(p),
      })),
    ...bills
      .filter((b) => b.paidAt && cents(b.paid) !== cents(b.total))
      .map((b) => invoice(b, "Diferença", (cents(b.paid) - cents(b.total)) / 100)),
    ...bills
      .filter((b) => billUnpaid(b, latest, settings.card_due_day))
      .map((b) => invoice(b, "Sem pagamento no extrato", b.total)),
    ...unmatched.map((t): Line => ({
      page,
      kind: "Fatura não importada",
      label: "Cartão",
      detail: `Paga em ${fmtDate(t.date)}`,
      amount: -t.amount,
      period: t.date.slice(0, 7),
      item: t.id,
    })),
    ...matchTransfers(of(INVESTMENTS), transactions, broker)
      .filter((t) => t.status === "not-in-broker" || t.status === "not-in-bank")
      .map((t): Line => ({
        page,
        kind: TRANSFER_STATUS[t.status],
        label: t.amount < 0 ? "Enviado" : "Resgatado",
        detail: fmtDate(t.date),
        amount: Math.abs(t.amount),
        period: periodOf(t.date),
        item: anchor.transfer(t),
      })),
  ];
}

function cardLines({ invoices, purchases, cardRules }: PersonalData): Line[] {
  const rules = new Map(cardRules.map((r) => [r.merchant, r.category]));
  const months = new Map(invoices.map((i) => [i.id, i.month]));
  return unidentified(
    "/pf/cartao",
    purchases.filter((p) => months.has(p.invoice) && purchaseUnidentified(p, rules)),
    (p) => merchantKey(p.merchant),
    (p) => p.merchant,
    (p) => p.date,
    (p) => months.get(p.invoice)!,
  );
}

const titlePage = (inv: Investment) => (isTesouro(inv) ? "/pf/tesouro" : "/pf");

function titleLines(investments: Investment[], settings: StoredRates, today: string): Line[] {
  const rates = ratesOf(settings);
  const all = investments.map((inv) => positionOf(inv, rates, new Date(`${today}T12:00:00`)));
  const lines = all.flatMap(({ investment: inv, amount, matured }): Line[] => {
    const line = { page: titlePage(inv), label: inv.name, amount: amount || undefined, item: inv.id };
    return [
      ...(matured ? [{ ...line, kind: "Vencido", detail: fmtDate(inv.maturity) }] : []),
      ...(inv.applied_at ? [] : [{ ...line, kind: "Sem data de aplicação", detail: "" }]),
    ];
  });
  // The rates are shared by every title, so one line stands for them all.
  const pending = all.filter((p) => !p.today).map((p) => p.investment);
  if (pending.length) {
    const missing = (indexer: string) => pending.some((inv) => indexerOf(inv) === indexer);
    lines.push({
      page: titlePage(pending[0]),
      kind: "Estimativa pendente",
      label: !missing("selic")
        ? "Informe IPCA estimado"
        : missing("ipca")
          ? "Informe IPCA e Selic estimados"
          : "Informe Selic estimada",
      detail: `${pending.length} ${pending.length === 1 ? "título" : "títulos"}`,
      count: pending.length,
      item: pending[0].id,
    });
  }
  // Renda Fixa comes before Tesouro in the menu.
  return lines.sort((a, b) => a.page.localeCompare(b.page));
}
