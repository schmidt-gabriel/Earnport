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
  alertDeadline,
  alertImport,
  alertText,
  groupBy,
  invoiceAlerts,
  invoicePeriods,
  statementAlerts,
  statementPeriods,
  type CardDays,
  type CoverageAlert,
} from "./coverage";
import { QUESTION, askedLines } from "./origin";
import { heldTitles, NO_CREDIT, missingCredits, titleStates, type TitleStatus } from "./titles";
import { oldPrices, type FiiHolding } from "./fiis";
import {
  RATE_KEYS,
  automaticRates,
  indexerOf,
  isFetched,
  isTesouro,
  oldSince,
  positionOf,
  ratesOf,
  type Investment,
  type Position,
  type StoredRates,
} from "./invest";
import type { Mode } from "./mode";
import { getNumberFormat } from "./numberFormat";
import { fmtDate, monthLabel, monthYear } from "./period";
import { RATES_PAGE, ROUTES } from "./routes";
import { companyDarfs, taxProblems } from "./taxes";
import {
  expenseIsUsd,
  expenseLabel,
  irrfDivergences,
  overduePayments,
  type Expense,
  type ImportRecord,
  type PlatformRecord,
  type ProfitDistribution,
  type RecurringService,
  type TaxPeriod,
} from "./types";

// The dialogs that settle a line, those of the pages (components/PendingForm.tsx).
export type PendingForm =
  | "expense" // an expense, or the month of a recurring service
  | "link" // an entry of the company's statement
  | "profit"
  | "category" // of an entry of the personal account
  | "purchase" // the category of a card purchase
  | "origin" // the asset of a line of the broker's statement
  | "title"
  | "prices"; // of every fund

export interface PendingItem {
  key: string; // unique within its side
  side: Mode;
  page: string; // route of the page that shows it
  kind: string; // what is wrong, in the words of the page
  label: string;
  detail: string;
  amount?: number; // of a difference, how much it is
  usd?: boolean; // `amount` is in USD
  late?: true; // past its day, and not only to check
  to: string; // the page, on the right period, asked to show the item
  // The dialog that opens over the list, and the record it is about. Without one the line is
  // settled on the page it leads to. A line that stands for every entry of a name carries
  // the key of its category rule as `name`.
  opens?: { form: PendingForm; item: string; period?: string; name?: string };
}

// How a row without a form of its own is found on its page (`data-item`). The
// others go by the id of their record.
export const anchor = {
  personal: (m: Pick<PersonalMonth, "month">) => `personal:${m.month}`,
  gap: (g: { to: string }) => `gap:${g.to}`,
  bill: (b: Pick<BillMatch, "month">) => `bill:${b.month}`,
  profit: (p: ProfitMatch) => `profit:${p.date}:${cents(p.received)}`,
  transfer: (t: TransferMatch) => `transfer:${t.date}:${cents(t.amount)}`,
  title: (inv: Pick<Investment, "id">) => `title:${inv.id}`,
  prices: () => "prices",
  asset: (m: Pick<AssetMatch, "group" | "name" | "date" | "statement" | "registered">) => `asset:${m.group}:${m.name}:${m.date}:${cents(m.statement || m.registered)}`,
};

type Line = Omit<PendingItem, "key" | "side" | "to" | "opens"> & {
  period?: string;
  item: string;
  form?: PendingForm;
  name?: string;
  to?: string; // when it is not settled on the page that shows it
};

// As URLSearchParams writes a value, which the backend does not have (pendingBundle.ts).
export const formEncode = (text: string) =>
  encodeURIComponent(text.replace(/[\ud800-\udfff]/gu, "\ufffd")) // half of a character throws
    .replace(/[!'()~]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%20/g, "+");

// Two rows may be alike (the same amount sent twice in a day), so the key counts them.
function finish(side: Mode, lines: Line[]): PendingItem[] {
  const seen = new Map<string, number>();
  return lines.map(({ period, item, to, form, name, ...line }) => {
    const base = `${line.page}:${line.kind}:${period ?? ""}:${item}`;
    const nth = (seen.get(base) ?? 0) + 1;
    seen.set(base, nth);
    const query = `${period ? `p=${formEncode(period)}&` : ""}t=${formEncode(item)}`;
    return {
      ...line,
      key: nth > 1 ? `${base}#${nth}` : base,
      side,
      to: to ?? `${line.page}?${query}`,
      ...(form && { opens: { form, item, ...(period && { period }), ...(name && { name }) } }),
    };
  });
}

const entries = (count: number) => `${count} ${count === 1 ? "lançamento" : "lançamentos"}`;

// Months to import: not the one still running, nor what the bank no longer exports.
const toImport = (alerts: CoverageAlert[], today: string): Line[] =>
  alerts
    .filter((a) => a.state !== "open" && a.download !== "gone")
    .map((a) => ({
      page: a.page,
      kind: "Falta importar",
      label: alertText(a, today),
      detail: alertDeadline(a),
      period: a.month,
      item: a.key,
      to: alertImport(a),
    }));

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
  form: PendingForm,
  rows: T[],
  keyOf: (row: T) => string,
  nameOf: (row: T) => string,
  dateOf: (row: T) => string,
  monthOf: (row: T) => string,
): Line[] {
  const ordered = [...rows].sort((a, b) => monthOf(a).localeCompare(monthOf(b)) || dateOf(a).localeCompare(dateOf(b)));
  return [...groupBy(ordered, keyOf)].map(([name, group]) => {
    const last = group[group.length - 1];
    return {
      page,
      kind: "Não identificado",
      label: nameOf(last),
      detail: group.length > 1 ? entries(group.length) : fmtDate(dateOf(last)),
      amount: group.reduce((sum, row) => sum + cents(row.amount), 0) / 100,
      period: monthOf(last),
      item: last.id,
      form,
      name,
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
  taxes: TaxPeriod[];
}

// `today` is "YYYY-MM-DD".
export function companyPending(data: CompanyData, today: string): PendingItem[] {
  const overdue = overduePayments(data.services, data.expenses, today).map(({ date, service, expense }): Line => ({
    page: ROUTES.pj.expenses,
    kind: "Atrasada",
    label: expense ? expenseLabel(expense) : service!.name,
    detail: fmtDate(date),
    amount: (expense ? expense.amount : service!.default_amount) || undefined,
    usd: !!expense && expenseIsUsd(expense),
    late: true,
    period: date.slice(0, 7),
    item: (expense ?? service!).id,
    form: "expense",
  }));

  const names = new Map(data.platforms.map((p) => [p.id, p.name]));
  const related = relateCompany({ ...data, platformName: (id) => names.get(id ?? "") ?? "" });
  const unmatched = pendingMatches(related.matches).map((m): Line => {
    const { id, date, description, amount } = m.transaction;
    const different = problemOf(m) === "difference";
    return {
      page: ROUTES.pj.account,
      kind: different ? "Diferença" : RELATION_LABEL.unregistered,
      label: companyParty(description),
      detail: fmtDate(date),
      amount: different ? m.difference : amount,
      period: date.slice(0, 7),
      item: id,
      form: "link",
    };
  });
  // Nothing imported is not a statement that disagrees.
  const absent = absentRecords(related.missing).map((r): Line => ({
    page: ROUTES.pj.account,
    kind: "Fora do extrato",
    label: r.label,
    detail: `${KIND_LABEL[r.kind]} · ${recordDate(r)}`,
    amount: r.amounts[0],
    period: r.date.slice(0, 7),
    item: r.key,
  }));
  const personal = personalMonths(related, related.records).map((m): Line => ({
    page: ROUTES.pj.account,
    kind: m.registered ? "Atualizar distribuição" : "Adicionar distribuição",
    label: monthYear(m.month),
    detail: entries(m.count),
    amount: m.amount,
    period: m.month,
    item: anchor.personal(m),
  }));

  const irrf = irrfDivergences(data.profits).map(({ distribution: d, expected }): Line => ({
    page: ROUTES.pj.profits,
    kind: "IRRF fora da regra",
    label: "Distribuição de lucros",
    detail: fmtDate(d.month),
    amount: (cents(d.irrf ?? 0) - cents(expected)) / 100,
    period: d.month.slice(0, 7),
    item: d.id,
    form: "profit",
  }));

  const taxes = taxProblems(data, companyDarfs(data, related.matches, today), today).map((p): Line => ({
    page: ROUTES.pj.taxes,
    kind: p.kind,
    label: p.label,
    detail: p.due ? `Venceu em ${fmtDate(p.due)}` : p.kind === "Destravado" ? "Trave de novo" : "Confira a nota ou destrave e trave de novo",
    amount: p.amount,
    ...(p.due && { late: true }),
    period: String(p.year),
    item: p.item,
  }));

  return finish("pj", [
    ...overdue,
    ...toImport(statementAlerts(statementPeriods(data.transactions, today), today, "pj"), today),
    ...personal,
    ...unmatched,
    ...absent,
    ...irrf,
    ...taxes,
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
  settings: (StoredRates & CardDays)[]; // one record at most
  broker: BrokerTransaction[];
  investments: Investment[];
  fiis: FiiHolding[];
}

export function personalPending(data: PersonalData, today: string): PendingItem[] {
  const settings = data.settings[0] ?? {};
  const statements = statementAlerts(statementPeriods(data.transactions, today), today, "pf");
  const invoices = invoiceAlerts(invoicePeriods(data.invoices, data.purchases, settings, today));

  const states = titleStates(data.investments, data.broker, today);

  return finish("pf", [
    ...toImport(statements, today),
    ...accountLines(data, settings),
    ...toImport(invoices, today),
    ...cardLines(data),
    ...brokerLines(data, states),
    ...titleLines(heldTitles(states), settings, today),
    ...priceLines(data.fiis, today),
  ]);
}

function brokerLines({ broker, investments: titles, fiis }: PersonalData, states: TitleStatus[]): Line[] {
  const page = ROUTES.pf.investmentAccount;
  const matches = matchAssets(broker, { titles, fiis });
  return [
    ...gapLines(broker, page),
    ...assetDifferences(matches).map((m): Line => ({
      page,
      kind: assetNote(m),
      label: m.name,
      detail: [m.group, fmtDate(m.date)].filter(Boolean).join(" · "),
      amount: m.status === "different" ? (cents(m.statement) - cents(m.registered)) / 100 : m.statement || m.registered,
      item: anchor.asset(m),
    })),
    ...askedLines(broker, { titles, fiis }, matches).map((t): Line => ({
      page,
      kind: QUESTION,
      label: t.description,
      detail: fmtDate(t.date),
      amount: t.amount,
      item: t.id,
      form: "origin",
    })),
    ...missingCredits(states).map(({ investment, date }): Line => ({
      page,
      kind: NO_CREDIT,
      label: investment.name,
      detail: fmtDate(date),
      amount: investment.amount || undefined,
      item: anchor.title(investment),
    })),
  ];
}

function accountLines(data: PersonalData, settings: PersonalData["settings"][number]): Line[] {
  const { transactions, profits, broker } = data;
  const page = ROUTES.pf.account;
  const rules = accountRuleMap(transactions, data.rules, profits);
  const of = (category: string) => transactions.filter((t) => accountCategoryOf(t, rules) === category);
  const covered = { from: transactions[0]?.date ?? "", to: transactions.at(-1)?.date ?? "" };
  const months = new Set(transactions.map((t) => t.date.slice(0, 7)));
  // The page offers only months with something in them; the others show in the year.
  const periodOf = (date: string) => (months.has(date.slice(0, 7)) ? date.slice(0, 7) : date.slice(0, 4));
  const { bills, unmatched } = cardBills(transactions, data.invoices, data.purchases);
  const invoice = (b: BillMatch, kind: string, amount: number): Line => ({
    page,
    kind,
    label: `Fatura ${monthLabel(b.month)}`,
    detail: b.paidAt && `Paga em ${fmtDate(b.paidAt)}`,
    amount,
    period: periodOf(billDate(b, covered.to.slice(0, 7))),
    item: anchor.bill(b),
  });
  return [
    ...gapLines(transactions, page),
    ...unidentified(
      page,
      "category",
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
      .filter((b) => billUnpaid(b, covered, settings.card_due_day))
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
    ROUTES.pf.card,
    "purchase",
    purchases.filter((p) => months.has(p.invoice) && purchaseUnidentified(p, rules)),
    (p) => merchantKey(p.merchant),
    (p) => p.merchant,
    (p) => p.date,
    (p) => months.get(p.invoice)!,
  );
}

const titlePage = (inv: Investment) => (isTesouro(inv) ? ROUTES.pf.tesouro : ROUTES.pf.fixedIncome);

const RATE_NAME = { cdi: "CDI", ipca: "IPCA", selic: "Selic" };

// num() needs options of toLocaleString, which goja ignores (pendingBundle.ts).
const rateText = (value: number) => value.toFixed(2).replace(".", getNumberFormat() === "comma" ? "," : ".");

// Rates gone old that a title not matured yet is estimated with, one line each, on the
// first page with such a title.
function rateLines(positions: Position[], settings: StoredRates, today: string): Line[] {
  return RATE_KEYS.flatMap((key): Line[] => {
    const used = positions.filter((p) => !p.matured && indexerOf(p.investment) === key);
    const value = ratesOf(settings)[key];
    const since = oldSince(key, settings, today);
    if (!used.length || value === null || !since) return [];
    const last = !automaticRates(settings)
      ? "Informada em"
      : isFetched(key, settings) ? "Atualizada em" : "Banco Central sem resposta desde";
    return [{
      page: used.some((p) => !isTesouro(p.investment)) ? ROUTES.pf.fixedIncome : ROUTES.pf.tesouro,
      kind: "Taxa antiga",
      label: `${RATE_NAME[key]} de ${rateText(value)}%`,
      detail: `${last} ${fmtDate(since)}`,
      item: key,
      to: RATES_PAGE,
    }];
  });
}

// One line for all of them, as one form updates them together.
function priceLines(fiis: FiiHolding[], today: string): Line[] {
  const old = oldPrices(fiis, today);
  if (!old.length) return [];
  const [oldest] = old.flatMap((f) => f.quoted_at || []).sort();
  const one = old.length === 1;
  return [{
    page: ROUTES.pf.fiis,
    kind: "Cotação antiga",
    label: one ? old[0].ticker : `${old.length} FIIs`,
    detail: !oldest ? "Sem data" : `${one ? "De" : "A mais antiga de"} ${fmtDate(oldest)}`,
    item: anchor.prices(),
    form: "prices",
  }];
}

// `investments` are the titles held: what is past its maturity waits for the statement.
function titleLines(investments: Investment[], settings: StoredRates, today: string): Line[] {
  const rates = ratesOf(settings);
  const all = investments.map((inv) => positionOf(inv, rates, new Date(`${today}T12:00:00`)));
  const lines = all.flatMap(({ investment: inv, amount, matured }): Line[] => {
    const line = { page: titlePage(inv), label: inv.name, amount: amount || undefined, item: inv.id };
    return [
      // Nothing in the form settles this one: the statement does.
      ...(matured ? [{ ...line, kind: "Vencido", detail: `${fmtDate(inv.maturity)} · Importe o extrato` }] : []),
      ...(inv.applied_at ? [] : [{ ...line, kind: "Sem data de aplicação", detail: "", form: "title" as const }]),
    ];
  });
  // The rates are shared by every title, so one line stands for all of a page.
  for (const [page, pending] of groupBy(all.filter((p) => !p.today).map((p) => p.investment), titlePage)) {
    const missing = (indexer: string) => pending.some((inv) => indexerOf(inv) === indexer);
    lines.push({
      page,
      kind: "Estimativa pendente",
      label: !missing("selic")
        ? "Informe IPCA estimado"
        : missing("ipca")
          ? "Informe IPCA e Selic estimados"
          : "Informe Selic estimada",
      detail: `${pending.length} ${pending.length === 1 ? "título" : "títulos"}`,
      item: pending[0].id,
      form: "title",
    });
  }
  lines.push(...rateLines(all, settings, today));
  // Renda Fixa comes before Tesouro in the menu.
  return lines.sort((a, b) => a.page.localeCompare(b.page));
}
