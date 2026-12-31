// Company (CNPJ) bank statement: CSV parsing and what each transaction relates
// to among the records of the CNPJ side. Pure, no React/IO.
import { cents, type StatementRow } from "./account";
import { addMonths, merchantKey } from "./card";
import { MAX_DESCRIPTION, calendarDay, checkLength } from "./importFile";
import { fmtDate, monthYear } from "./period";
import {
  IRRF_START_YEAR,
  TAX_CATEGORY,
  expenseIsUsd,
  expenseLabel,
  expenseName,
  expensePaid,
  isPersonalDistribution,
  isTaxExpense,
  type Expense,
  type ImportRecord,
  type ProfitDistribution,
  type TaxPeriod,
} from "./types";

export interface CompanyTransaction {
  id: string;
  date: string;
  position: number;
  created: string; // UTC, when it was imported
  description: string;
  amount: number; // negative when money leaves the account
  link?: string; // chosen by hand: a record key or a Mark; empty = automatic
}

// Instead of a record: nothing to relate, or an expense of the owner's paid by
// the company, which counts as distributed profit.
export type Mark = "none" | "personal";
export const MARK_LABEL: Record<Mark, string> = { none: "Não relacionar", personal: "Gasto pessoal" };
export const isMark = (link?: string): link is Mark => link === "none" || link === "personal";

// The mark of everything with a name.
export interface CompanyRule {
  id: string;
  party: string; // companyKey()
  mark: Mark;
}

const HEADERS = ["DATA", "LANCAMENTO", "DESCRICAO", "ENTRADA", "SAIDA", "SALDO DO DIA"];

// What the import shows as the expected file.
export const COMPANY_EXAMPLE = `Data,Lançamento,Descrição,Entrada,Saída,Saldo do dia
03/03/2026,Pix,Pix recebido - Fulano,"R$ 800,00",-,"R$ 800,00"
04/03/2026,Pix,Pix enviado - Beltrano,-,"R$ 120,00","-R$ 120,00"`;

// Comma separated, with quoted cells that may span lines. `line` is where the row
// starts in the file.
function readCsv(text: string): { line: number; cells: string[] }[] {
  const rows: { line: number; cells: string[] }[] = [{ line: 1, cells: [] }];
  let line = 1;
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\n") line++;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === "," || ch === "\n") {
      rows.at(-1)!.cells.push(cell.trim());
      cell = "";
      if (ch === "\n") rows.push({ line, cells: [] });
    } else cell += ch;
  }
  if (cell || rows.at(-1)!.cells.length) rows.at(-1)!.cells.push(cell.trim());
  return rows.filter((r) => r.cells.some(Boolean));
}

// Reads Data,Lançamento,Descrição,Entrada,Saída,Saldo do dia. Despite its name
// the last column is what moved in the day, so every day has to add up to it and
// a file with a missing or changed row is refused. Rows the bank marks as "[Não
// contabilizado]" (returned boletos) never moved money and are left out. Throws a
// message ready for the user.
export function parseCompanyCsv(text: string): StatementRow[] {
  const [header, ...lines] = readCsv(text.replace(/^\uFEFF/, ""));
  if (HEADERS.some((h, i) => merchantKey(header?.cells[i] ?? "") !== h)) {
    throw new Error("Envie o CSV do extrato da conta CNPJ.");
  }
  const money = (cell = "") => {
    if (cell === "-") return 0;
    const value = cell.replace(/[R$\s]/g, "");
    return /^-?[\d.]+,\d{2}$/.test(value) ? Number(value.replace(/\./g, "").replace(",", ".")) : NaN;
  };
  const days = new Map<string, { net: number; sum: number }>();
  const rows: StatementRow[] = [];
  lines.forEach(({ line, cells }) => {
    const where = `Linha ${line}`;
    const day = cells[0]?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    const amount = money(cells[3]) - money(cells[4]);
    const net = money(cells[5]);
    const text = (cells[2] ?? "").split("\n").map((l) => l.trim().replace(/\s+/g, " "));
    if (!day || Number.isNaN(amount) || Number.isNaN(net) || !text[0]) {
      throw new Error(`${where} do CSV não foi reconhecida.`);
    }
    const date = calendarDay(where, day[1], day[2], day[3]);
    const entry = days.get(date) ?? { net: cents(net), sum: 0 };
    days.set(date, entry);
    if (/^\[N[ÃA]O CONTABILIZADO\]/i.test(text[0])) return;
    entry.sum += cents(amount);
    // The second line is the store of a card purchase; for a Pix, the document.
    const description = /^compra/i.test(text[0]) ? text.join(" ") : text[0];
    checkLength(where, "descrição", description, MAX_DESCRIPTION);
    rows.push({ date: `${date} 12:00:00.000Z`, description, amount, balance: 0 });
  });
  for (const [date, { net, sum }] of days) {
    if (net !== sum) throw new Error(`O dia ${date.split("-").reverse().join("/")} não fecha. Exporte de novo.`);
  }
  if (!rows.length) throw new Error("Nenhum lançamento no arquivo.");
  return rows.sort((a, b) => a.date.localeCompare(b.date));
}

// "Pix enviado - Fulano" -> "Fulano"
export const companyParty = (description: string) =>
  description.replace(/^(pix (enviado|recebido)|boleto pago|compra pre-pago visa)\s*-?\s*/i, "") || description;

// Paying someone and being paid by them are apart; "S/A" and "SA" are not.
export const companyKey = (t: CompanyTransaction) =>
  `${t.amount > 0 ? "in" : "out"}:${merchantKey(companyParty(t.description)).replace(/[^A-Z0-9 ]/g, "")}`;

// "Pix enviado", "Boleto pago", "Compra"
export const companyMeans = (description: string) =>
  description.match(/^(pix \w+|boleto pago|compra)/i)?.[0] ?? "";

export type RecordKind = "imports" | "expenses" | "profit_distributions";

export const KIND_LABEL: Record<RecordKind, string> = {
  imports: "Notas Fiscais",
  expenses: "Despesas",
  profit_distributions: "Distribuição de Lucros",
};

export interface CompanyRecord {
  key: string;
  kind: RecordKind;
  date: string;
  wholeMonth: boolean; // dated on the 1st: registered for the month, not the day
  label: string;
  name?: string; // what matching compares, when not the label: a note never ties a payment
  amounts: number[]; // signed as in the statement; any of them settles it
  personal?: boolean; // the distribution of its month's personal expenses
  tax?: boolean; // an expense under a tax category
  elsewhere?: boolean; // an expense paid from another account: only a link by hand finds it
}

// The tax assessments are not here: they are a forecast. A tax the statement shows
// as paid needs an expense like any other payment.
export function companyRecords(
  imports: ImportRecord[],
  expenses: Expense[],
  profits: ProfitDistribution[],
  platformName: (id?: string) => string,
): CompanyRecord[] {
  const make = (kind: RecordKind, id: string, day: string, label: string, ...amounts: number[]) => {
    const date = day.slice(0, 10);
    return { key: `${kind}:${id}`, kind, date, wholeMonth: date.endsWith("-01"), label, amounts };
  };
  return [
    ...imports.map((i) => make("imports", i.id, i.convert_day, `Nota ${platformName(i.platform)}`.trim(), i.amount_brl)),
    ...expenses
      .filter((e) => !expenseIsUsd(e))
      .map((e) => ({
        ...make("expenses", e.id, e.date, expenseLabel(e), -e.amount),
        name: expenseName(e),
        tax: isTaxExpense(e),
        elsewhere: !!e.paid_elsewhere,
      })),
    ...profits.map((p) =>
      isPersonalDistribution(p)
        ? { ...make("profit_distributions", p.id, p.month, "Distribuição · gastos pessoais", -p.amount), personal: true }
        : make("profit_distributions", p.id, p.month, "Distribuição de lucros", -p.amount, -(p.amount - (p.irrf ?? 0))),
    ),
  ];
}

const monthOf = (r: CompanyRecord) => r.date.slice(0, 7);

const DAY = 86_400_000;
const MAX_DAYS = 10;
const NEAR = 0.05; // how far a bill may be from its registered amount
const MAX_PARTS = 12;

// Matching compares the same days over and over, so each is parsed once.
const parsedDays = new Map<string, number>();
function timeOf(date: string) {
  const day = date.slice(0, 10);
  let time = parsedDays.get(day);
  if (time === undefined) parsedDays.set(day, (time = Date.parse(day)));
  return time;
}

export const daysApart = (a: string, b: string) => Math.abs(timeOf(a) - timeOf(b)) / DAY;

// null when they are too far apart to be the same thing, which is always so beyond
// the months beside the transaction's: `pair` looks no further.
function distance(t: CompanyTransaction, r: CompanyRecord) {
  if (r.wholeMonth) return r.date.slice(0, 7) === t.date.slice(0, 7) ? MAX_DAYS : null;
  const days = daysApart(t.date, r.date);
  return days <= MAX_DAYS ? days : null;
}

const words = (text: string) =>
  new Set(
    merchantKey(text.replace(/minist[eé]rio da fazenda/i, "DARF"))
      .split(/[^A-Z0-9]+/)
      .filter((w) => w.length >= 4),
  );
const sameName = (t: CompanyTransaction, r: CompanyRecord) => {
  const name = words(r.name ?? r.label);
  return [...words(t.description)].some((w) => name.has(w));
};

// A payment to the tax authority, by what the bank writes on it.
export const isTaxPayment = (t: CompanyTransaction) =>
  t.amount < 0 && /MINISTERIO DA FAZENDA|RECEITA FEDERAL|\b(DARF|IRPJ|CSLL)\b/.test(merchantKey(t.description));

// What to fill in the expense of a tax payment; null when it is not one. Which tax
// it is comes from the statement's text or, within a cent, from the assessment of
// the quarter due that month, which is paid until a few days into the next one.
export function taxExpense(t: CompanyTransaction, taxes: TaxPeriod[]): { category: string; payee?: string } | null {
  if (t.amount >= 0) return null;
  const written = merchantKey(t.description).match(/\b(IRPJ|CSLL)\b/)?.[1];
  const off = (amount: number) => Math.abs(cents(amount) + cents(t.amount));
  const [best, next] = taxes
    .filter((q) => {
      const due = `${q.quarter === 4 ? q.year + 1 : q.year}-${String((q.quarter % 4) * 3 + 1).padStart(2, "0")}`;
      return t.date.startsWith(due) || daysApart(t.date, `${due}-30`) <= MAX_DAYS;
    })
    .flatMap((q) => [
      { name: "IRPJ", off: off(q.irpj + q.irpj_adicional) },
      { name: "CSLL", off: off(q.csll) },
    ])
    .filter((x) => x.off <= 1)
    .sort((a, b) => a.off - b.off);
  // Two equal amounts do not tell which.
  const name = written ?? (best && best.off !== next?.off ? best.name : undefined);
  if (name) return { category: TAX_CATEGORY, payee: `DARF ${name}` };
  return best || isTaxPayment(t) ? { category: TAX_CATEGORY } : null;
}

// What was chosen by hand and still stands: a mark or a record that is there. A
// link to a deleted record, or to a tax assessment as older ones may be, is none.
export const standingLink = (t: CompanyTransaction, records: CompanyRecord[]) =>
  isMark(t.link) || records.some((r) => r.key === t.link) ? t.link! : "";

// Up to `limit` transactions adding up to exactly `target` cents, if any.
function partsOf(target: number, items: CompanyTransaction[], limit: number, from = 0): CompanyTransaction[] | null {
  if (target === 0) return [];
  if (limit === 0) return null;
  for (let i = from; i < items.length; i++) {
    const rest = target - cents(items[i].amount);
    if (rest > 0) continue; // amounts are negative: this one alone is too much
    const found = partsOf(rest, items, limit - 1, i + 1);
    if (found) return [items[i], ...found];
  }
  return null;
}

// The expense that explains what a transfer to the owner has beyond the profit.
export const PRO_LABORE = "Pró-labore";

export interface CompanyMatch {
  transaction: CompanyTransaction;
  record?: CompanyRecord;
  mark?: Mark; // set by hand, on itself or on its name, when no record explains it
  refunded: boolean; // came back, or is what came back
  difference: number; // paid minus registered, over everything tied to the record
}

// Ties each transaction to a record. By hand first; then the exact amount within
// a few days (an expense, in the month: a DARF may be registered on its due date
// and paid well before), or a cent from it for a tax; then a bill of the same name
// that changed a little; then a distribution or expense paid in parts within the month. What is left and came
// back is a refund. The marks by name only apply to what nothing explains, and the
// personal expenses left go to the personal distribution of their month, if any.
// An expense paid from another account is only ever tied by hand.
// `missing` are the records the statement should show and does not.
export function matchCompany(
  transactions: CompanyTransaction[],
  records: CompanyRecord[],
  marks: Map<string, Mark> = new Map(),
) {
  const byKey = new Map(records.map((r) => [r.key, r]));
  const tied = new Map<string, CompanyRecord>();
  const used = new Set<string>();
  const tie = (t: CompanyTransaction, r: CompanyRecord) => {
    tied.set(t.id, r);
    used.add(r.key);
  };
  for (const t of transactions) {
    const chosen = t.link ? byKey.get(t.link) : undefined;
    if (chosen) tie(t, chosen);
  }
  const open = () => transactions.filter((t) => !tied.has(t.id) && !isMark(t.link));

  // Best pairs first, each side used once.
  const pair = (score: (t: CompanyTransaction, r: CompanyRecord) => number | null) => {
    const free = new Map<string, { r: CompanyRecord; nth: number }[]>();
    records.forEach((r, nth) => {
      if (used.has(r.key) || r.personal || r.elsewhere) return;
      const month = free.get(monthOf(r)) ?? [];
      free.set(monthOf(r), month);
      month.push({ r, nth });
    });
    open()
      .flatMap((t) => {
        const month = t.date.slice(0, 7);
        return [addMonths(month, -1), month, addMonths(month, 1)]
          .flatMap((m) => free.get(m) ?? [])
          .flatMap(({ r, nth }) => {
            const s = score(t, r);
            return s === null ? [] : [{ t, r, nth, s }];
          })
          .sort((a, b) => a.nth - b.nth); // a tie goes to the record listed first
      })
      .sort((a, b) => a.s - b.s)
      .forEach(({ t, r }) => {
        if (!tied.has(t.id) && !used.has(r.key)) tie(t, r);
      });
  };
  pair((t, r) => {
    // The amount rules out nearly every pair, so it comes before the dates.
    const off = Math.min(...r.amounts.map((a) => Math.abs(cents(a) - cents(t.amount))));
    // An expense typed from the assessment is not rounded as the DARF is.
    if (off > 1 || (off > 0 && !(r.tax && isTaxPayment(t)))) return null;
    const sameMonth = r.kind === "expenses" && r.date.slice(0, 7) === t.date.slice(0, 7);
    const days = distance(t, r) ?? (sameMonth ? daysApart(t.date, r.date) : null);
    if (days === null) return null;
    return days + (sameName(t, r) ? 0 : 100) + off * 1000;
  });
  pair((t, r) => {
    const [amount] = r.amounts;
    if (r.kind !== "expenses" || !(Math.abs(t.amount - amount) <= Math.abs(amount) * NEAR)) return null;
    const days = distance(t, r);
    return days !== null && sameName(t, r) ? days : null;
  });
  for (const r of records) {
    const distribution = r.kind === "profit_distributions" && r.wholeMonth;
    if (used.has(r.key) || r.personal || r.elsewhere || !(distribution || r.kind === "expenses")) continue;
    // A tax is no part of what was distributed, not even the one withheld from it.
    const month = open().filter(
      (t) => t.amount < 0 && t.date.startsWith(r.date.slice(0, 7)) && !(distribution && isTaxPayment(t)),
    );
    if (distribution && month.length > MAX_PARTS) continue;
    // Two at most for an expense: more would match by chance.
    const parts = r.amounts.map((a) => partsOf(cents(a), month, distribution ? MAX_PARTS : 2)).find((p) => p?.length);
    parts?.forEach((t) => tie(t, r));
  }

  const refunded = new Set<string>();
  for (const back of open().filter((t) => t.amount > 0)) {
    const out = open()
      .filter((t) => !refunded.has(t.id) && cents(t.amount) === -cents(back.amount) && daysApart(t.date, back.date) <= MAX_DAYS)
      .sort((a, b) => daysApart(a.date, back.date) - daysApart(b.date, back.date))[0];
    if (out) refunded.add(out.id).add(back.id);
  }

  const markOf = (t: CompanyTransaction) => {
    if (tied.has(t.id) || refunded.has(t.id)) return undefined;
    return isMark(t.link) ? t.link : marks.get(companyKey(t));
  };
  for (const t of transactions) {
    if (t.amount >= 0 || markOf(t) !== "personal") continue;
    const [own, ...rest] = records.filter((r) => r.personal && monthOf(r) === t.date.slice(0, 7));
    if (!own) continue;
    tie(t, own);
    rest.forEach((r) => used.add(r.key));
  }

  const paid = new Map<string, number>();
  for (const t of transactions) {
    const r = tied.get(t.id);
    if (r) paid.set(r.key, (paid.get(r.key) ?? 0) + cents(t.amount));
  }
  const differenceOf = (r: CompanyRecord) => {
    if (r.personal) return 0; // told by personalMonths, for the month as a whole
    const all = r.amounts.map((a) => paid.get(r.key)! - cents(a)).sort((a, b) => Math.abs(a) - Math.abs(b));
    return all[0] / 100;
  };
  // Transfers may carry the pró-labore along with a distribution: an expense of
  // that name, in the same month, for exactly what was paid beyond it.
  const withProLabore = new Set<string>();
  for (const r of records) {
    if (r.kind !== "profit_distributions" || r.personal || !paid.has(r.key)) continue;
    const extra = cents(differenceOf(r));
    const salary = records.find(
      (e) =>
        e.kind === "expenses" &&
        !used.has(e.key) &&
        !e.elsewhere &&
        (e.name ?? e.label) === PRO_LABORE &&
        e.date.slice(0, 7) === r.date.slice(0, 7) &&
        cents(e.amounts[0]) === extra,
    );
    if (!salary) continue;
    used.add(salary.key);
    withProLabore.add(r.key);
  }
  const matches: CompanyMatch[] = transactions.map((transaction) => {
    const found = tied.get(transaction.id);
    const settled = !!found && withProLabore.has(found.key);
    const record = settled ? { ...found, label: `${found.label} + pró-labore` } : found;
    return {
      transaction,
      record,
      mark: markOf(transaction),
      refunded: refunded.has(transaction.id),
      difference: record && !settled ? differenceOf(record) : 0,
    };
  });

  const first = transactions[0]?.date.slice(0, 10) ?? "";
  const last = transactions.at(-1)?.date.slice(0, 10) ?? "";
  const covered = (r: CompanyRecord) =>
    r.wholeMonth ? r.date.slice(0, 7) >= first.slice(0, 7) && r.date <= last : r.date >= first && r.date <= last;
  const missing = records.filter((r) => !used.has(r.key) && !r.elsewhere && !!first && covered(r));
  return { matches, missing };
}

// Everything stored of the company: its records and what each transaction relates to.
export function relateCompany(stored: {
  transactions: CompanyTransaction[];
  rules: CompanyRule[];
  imports: ImportRecord[];
  expenses: Expense[];
  profits: ProfitDistribution[];
  platformName: (id?: string) => string;
}) {
  const records = companyRecords(stored.imports, paidExpenses(stored.expenses), stored.profits, stored.platformName);
  const marks = new Map(stored.rules.map((r) => [r.party, r.mark]));
  return { records, ...matchCompany(stored.transactions, records, marks) };
}

// The day of a record, or its month when it was registered for the month.
export const recordDate = (r: CompanyRecord) => (r.wholeMonth ? monthYear(r.date) : fmtDate(r.date));

export interface PersonalMonth {
  month: string; // "YYYY-MM"
  count: number;
  amount: number; // what its personal expenses add up to
  registered: number; // 0 when there is no personal distribution yet
}

// The months, oldest first, whose personal expenses do not add up to their
// personal distribution. Only before the IRRF, which a distribution would move.
export function personalMonths(
  { matches, missing }: ReturnType<typeof matchCompany>,
  records: CompanyRecord[],
): PersonalMonth[] {
  const months = new Map<string, { count: number; amount: number; registered: number }>();
  const entry = (month: string) => {
    const found = months.get(month) ?? { count: 0, amount: 0, registered: 0 };
    months.set(month, found);
    return found;
  };
  for (const { transaction: t, record, mark } of matches) {
    if (!record?.personal && !(mark === "personal" && t.amount < 0)) continue;
    const month = entry(record ? monthOf(record) : t.date.slice(0, 7));
    month.count += 1;
    month.amount -= cents(t.amount);
  }
  for (const r of records) {
    // With no expenses left it only counts where the statement covers it.
    if (r.personal && (months.has(monthOf(r)) || missing.includes(r))) entry(monthOf(r)).registered -= cents(r.amounts[0]);
  }
  return [...months]
    .filter(([month, m]) => Number(month.slice(0, 4)) < IRRF_START_YEAR && m.amount !== m.registered)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, m]) => ({ month, count: m.count, amount: m.amount / 100, registered: m.registered / 100 }));
}

// Personal expenses of a year that no distribution covers. With a stale one, only
// what it is off by, so registering a month never changes the year's total.
export function personalUncovered(matches: CompanyMatch[], months: PersonalMonth[], year: number) {
  const inYear = (date: string) => date.startsWith(String(year));
  const marked = matches.reduce(
    (s, m) => s - (m.mark === "personal" && inYear(m.transaction.date) ? cents(m.transaction.amount) : 0),
    0,
  );
  const stale = months.filter((m) => m.registered && inYear(m.month));
  return stale.reduce((s, m) => s + cents(m.amount) - cents(m.registered), marked) / 100;
}

export type Relation = RecordKind | Mark | "refunded" | "unregistered" | "difference";

export const RELATION_LABEL: Record<Relation, string> = {
  ...KIND_LABEL,
  personal: MARK_LABEL.personal,
  none: MARK_LABEL.none,
  refunded: "Estornado",
  unregistered: "Sem registro",
  difference: "Com diferença",
};

// A personal expense stays one once a distribution covers it.
export function relationsOf(m: CompanyMatch): Relation[] {
  if (m.refunded) return ["refunded"];
  if (!m.record) return [m.mark ?? "unregistered"];
  return [
    m.record.kind,
    ...(m.record.personal ? (["personal"] as const) : []),
    ...(m.difference ? (["difference"] as const) : []),
  ];
}

// What a transaction still needs: a record, or an amount that agrees with it. ""
// when nothing: a mark or a refund settles it.
export function problemOf(m: CompanyMatch): "" | "unregistered" | "difference" {
  if (m.mark || m.refunded) return "";
  if (!m.record) return "unregistered";
  return m.difference ? "difference" : "";
}

// "Não bate" and "Fora do extrato": in a year ("2026"), a month or, with no
// period, everything stored.
export const pendingMatches = (matches: CompanyMatch[], period = "") =>
  matches.filter((m) => m.transaction.date.startsWith(period) && problemOf(m));
export const absentRecords = (missing: CompanyRecord[], period = "") =>
  missing.filter((r) => r.date.startsWith(period));

export interface MovementFilter {
  side: "" | "in" | "out";
  relation: "" | Relation;
}

export const NO_FILTER: MovementFilter = { side: "", relation: "" };

export function filterMovements(matches: CompanyMatch[], { side, relation }: MovementFilter) {
  return matches.filter(
    (m) =>
      (!side || m.transaction.amount > 0 === (side === "in")) &&
      (!relation || relationsOf(m).includes(relation)),
  );
}

// What the statement shows for a record once `t` is tied to it, when that differs
// from what is registered; null when they agree. `chosen` is the record picked by
// hand; without it, the automatic one. Only invoices and expenses can be corrected
// from here: a distribution's amount also moves its month's IRRF.
export function correctionFor(match: CompanyMatch, transactions: CompanyTransaction[], chosen?: CompanyRecord) {
  const record = chosen ?? match.record;
  if (!record || (record.kind !== "imports" && record.kind !== "expenses")) return null;
  const [registered] = record.amounts;
  const { transaction: t } = match;
  const paid = chosen
    ? transactions.reduce((s, o) => s + (o.id === t.id || o.link === chosen.key ? cents(o.amount) : 0), 0)
    : cents(registered) + cents(match.difference);
  if (paid === cents(registered) || paid > 0 !== registered > 0) return null;
  return { record, registered: Math.abs(registered), paid: Math.abs(paid) / 100 };
}

// Expenses still to be paid are not expected in the statement.
export const paidExpenses = (expenses: Expense[]) => expenses.filter(expensePaid);
