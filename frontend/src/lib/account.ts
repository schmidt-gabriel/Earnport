// Bank account statement (Pessoa Física): CSV parsing, category inference and
// the figures of the Conta page. Pure, no React/IO.
import {
  OTHER,
  UNKNOWN,
  byPayee,
  categoryOptions,
  inferCategory,
  merchantKey,
  type CardInvoice,
  type CardRule,
  type CardTransaction,
} from "./card";
import { MAX_DESCRIPTION, calendarDay, checkLength, readCsv } from "./importFile";
import { isPersonalDistribution } from "./types";
import { dateToSerial, serialToDate, type Cell } from "./xlsx";

export interface StatementRow {
  date: string; // "YYYY-MM-DD HH:MM:SS.000Z", the bank's own wall clock
  description: string;
  amount: number; // negative when money leaves the account
  balance: number; // right after this transaction
}

export interface AccountTransaction extends StatementRow {
  id: string;
  position: number;
  created: string; // UTC, when it was imported
  // Set only when this transaction was corrected on its own.
  category?: string;
}

export interface AccountRule {
  id: string;
  party: string; // partyKey()
  category: string;
}

// Money that only changes place: neither income nor spending.
export const INVESTMENTS = "Investimentos";
export const OWN_ACCOUNTS = "Entre contas";
export const CARD_BILL = "Cartão";
export const PROFITS = "Distribuição de lucros";
// Paid from the account or on the card, so both pickers offer them.
export const WATER = "Água";
export const POWER = "Luz";
export const BILLS = "Contas da casa";
const CASH = "Saque";
const YIELD = "Rendimento";
const INCOME = "Renda";

export type Side = "in" | "out" | "own";

export const cents = (v: number) => Math.round(v * 100);

const HEADERS = ["DATA", "HORA", "DESCRICAO", "VALOR", "SALDO"];

const follows = (previous: StatementRow, next: StatementRow) =>
  cents(previous.balance) + cents(next.amount) === cents(next.balance);

const continuous = (rows: StatementRow[]) => rows.every((r, i) => i === 0 || follows(rows[i - 1], r));

// Reads the bank's CSV (Data;Hora;Descricao;Valor;Saldo) and returns it oldest
// first, whatever the order in the file. Each balance has to follow from the one
// before, so a file with a missing or changed row is refused. Throws a message
// ready for the user.
export function parseStatementCsv(text: string): StatementRow[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const cells = (line: string) => line.split(";").map((c) => c.trim().replace(/^"(.*)"$/, "$1").trim());
  const header = cells(lines[0]).map(merchantKey);
  const [iDate, iTime, iDescription, iAmount, iBalance] = HEADERS.map((h) => header.indexOf(h));
  if ([iDate, iTime, iDescription, iAmount, iBalance].some((i) => i < 0)) {
    throw new Error("CSV sem as colunas Data, Hora, Descricao, Valor e Saldo.");
  }
  const money = (cell = "") => {
    const value = cell.replace(/[R$\s]/g, "");
    return /^-?(\d+|\d{1,3}(\.\d{3})+)(,\d{1,2})?$/.test(value)
      ? Number(value.replace(/\./g, "").replace(",", "."))
      : NaN;
  };

  const rows: StatementRow[] = [];
  lines.slice(1).forEach((line, i) => {
    if (!line.trim()) return;
    const c = cells(line);
    const date = c[iDate]?.match(/^(\d{2})\/(\d{2})\/(\d{2}|\d{4})$/);
    const time = c[iTime]?.match(/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/);
    const description = c[iDescription];
    const amount = money(c[iAmount]);
    const balance = money(c[iBalance]);
    const where = `Linha ${i + 2}`;
    if (!date || !time || !description || Number.isNaN(amount) || Number.isNaN(balance)) {
      throw new Error(`${where} do CSV não foi reconhecida.`);
    }
    const day = calendarDay(where, date[1], date[2], date[3].length === 2 ? `20${date[3]}` : date[3]);
    checkLength(where, "descrição", description, MAX_DESCRIPTION);
    rows.push({ date: `${day} ${time[0]}.000Z`, description, amount, balance });
  });
  if (!rows.length) throw new Error("Nenhum lançamento no CSV.");

  return oldestFirst(rows);
}

function oldestFirst(rows: StatementRow[]) {
  const ordered = [[...rows].reverse(), rows].find(
    (list) => continuous(list) && list.every((r, i) => i === 0 || list[i - 1].date <= r.date),
  );
  if (!ordered) throw new Error("O saldo não fecha neste arquivo.");
  return ordered;
}

// As the import names them.
export const BROKER_COLUMNS = ["Liquidação", "Lançamento", "Valor (R$)", "Saldo (R$)"];
const BROKER_HEADERS = BROKER_COLUMNS.map(merchantKey);

// Reads the broker's spreadsheet: the first table with those columns, up to its
// first empty row (future entries come in another table below). Same guarantees
// as parseStatementCsv.
export function parseBrokerRows(sheet: Cell[][]): StatementRow[] {
  const columns = (row: Cell[]) =>
    BROKER_HEADERS.map((h) => row.findIndex((c) => typeof c === "string" && merchantKey(c) === h));
  const top = sheet.findIndex((row) => columns(row).every((i) => i >= 0));
  if (top < 0) throw new Error("Planilha sem as colunas Liquidação, Lançamento, Valor e Saldo.");
  const [iDate, iDescription, iAmount, iBalance] = columns(sheet[top]);
  const rows: StatementRow[] = [];
  for (const row of sheet.slice(top + 1)) {
    const [date, description, amount, balance] = [row[iDate], row[iDescription], row[iAmount], row[iBalance]];
    if (date == null && amount == null) break;
    const where = `Lançamento ${rows.length + 1}`;
    const text = typeof description === "string" ? description.replace(/\s+/g, " ").trim() : "";
    if (typeof date !== "number" || !text || typeof amount !== "number" || typeof balance !== "number") {
      throw new Error(`${where} da planilha não foi reconhecido.`);
    }
    checkLength(where, "descrição", text, MAX_DESCRIPTION);
    rows.push({
      date: `${serialToDate(date)} 12:00:00.000Z`,
      description: text,
      amount: cents(amount) / 100,
      balance: cents(balance) / 100,
    });
  }
  if (!rows.length) throw new Error("Nenhum lançamento na planilha.");
  return oldestFirst(rows);
}

// Reads the same columns from a CSV, separated by ";" or ",", as the cells the spreadsheet
// would have: from there on parseBrokerRows does it all, so the same statement gives the
// same rows in both formats. "R$" may be missing from the header.
export function parseBrokerCsv(text: string): StatementRow[] {
  const named = (cell: string) => BROKER_COLUMNS.find((c) => merchantKey(c).split(" (")[0] === merchantKey(cell).split(" (")[0]);
  const found = ([";", ","] as const).flatMap((separator) => {
    const rows = readCsv(text, separator);
    const top = rows.findIndex(({ cells }) => BROKER_COLUMNS.every((c) => cells.some((cell) => named(cell) === c)));
    return top < 0 ? [] : [rows.slice(top)];
  })[0];
  if (!found) throw new Error("Arquivo sem as colunas Liquidação, Lançamento, Valor e Saldo.");
  const header = found[0].cells.map((c) => named(c) ?? c);
  const [iDate, iDescription, iAmount, iBalance] = BROKER_COLUMNS.map((c) => header.indexOf(c));
  const money = (cell = "") => {
    const value = cell.replace(/[R$\s]/g, "");
    if (/^-?(\d+|\d{1,3}(\.\d{3})+)(,\d{1,2})?$/.test(value)) return Number(value.replace(/\./g, "").replace(",", "."));
    return /^-?\d+\.\d{1,2}$/.test(value) ? Number(value) : NaN;
  };
  const dateOf = (cell = "") => cell.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);

  const sheet: Cell[][] = [header];
  for (const [i, { line, cells }] of found.entries()) {
    if (!i) continue;
    // The table ends at a row with neither, as in the spreadsheet, but one with more of the
    // statement below it is a mistake, not the end.
    if (!cells[iDate] && !cells[iAmount]) {
      const next = found.slice(i + 1).find((r) => r.cells.some(Boolean));
      if (next && dateOf(next.cells[iDate])) throw new Error(`Linha ${line} do CSV sem data nem valor no meio do extrato.`);
      break;
    }
    const where = `Linha ${line}`;
    const day = dateOf(cells[iDate]);
    const [amount, balance] = [money(cells[iAmount]), money(cells[iBalance])];
    // More cells than columns: an unquoted decimal comma in a file separated by commas.
    if (!day || !cells[iDescription] || Number.isNaN(amount) || Number.isNaN(balance) || cells.slice(header.length).some(Boolean)) {
      throw new Error(`${where} do CSV não foi reconhecida.`);
    }
    checkLength(where, "descrição", cells[iDescription].replace(/\s+/g, " "), MAX_DESCRIPTION);
    const row: Cell[] = [...cells];
    row[iDate] = dateToSerial(calendarDay(where, day[1], day[2], day[3]));
    row[iAmount] = amount;
    row[iBalance] = balance;
    sheet.push(row);
  }
  if (sheet.length < 2) throw new Error("Nenhum lançamento no CSV.");
  return parseBrokerRows(sheet);
}

const isReturned = (description: string) => /DEVOLVID|ESTORN/.test(merchantKey(description));

// Which way the money was meant to go: a returned Pix belongs to the spending
// (or income) it undoes.
export const directionOf = (t: StatementRow): "in" | "out" =>
  t.amount > 0 !== isReturned(t.description) ? "in" : "out";

// "Pix enviado para Fulano" -> "Fulano"
export const partyOf = (description: string) =>
  description
    .replace(/^(pix|pagamento|transfer[eê]ncia|ted|doc)\s+(enviad|recebid|devolvid)[oa]\s+(para|de|da|do)\s+(a\s+)?/i, "")
    .replace(/^(rendimento autom[aá]tico) do dia .*$/i, "$1")
    .trim() || description;

// Paying someone and being paid by them are categorized apart.
export const partyKey = (t: StatementRow) => `${directionOf(t)}:${merchantKey(partyOf(t.description))}`;

export const isCardBill = (t: StatementRow) => t.amount < 0 && /^PAGAMENTO D[EA] FATURA/.test(merchantKey(t.description));

function inferAccountCategory(t: StatementRow): string {
  const description = merchantKey(t.description);
  if (/^(TRANSFERENCIA|APLICACAO|RESGATE)\b.*INVESTIMENTO/.test(description)) return INVESTMENTS;
  if (directionOf(t) === "in") return /^RENDIMENTO/.test(description) ? YIELD : UNKNOWN;
  if (isCardBill(t)) return CARD_BILL;
  if (/^SAQUE\b/.test(description)) return CASH;
  // Water first: a sanitation company may carry "energia" in its name.
  if (/COPASA|SANEAMENTO|SABESP/.test(description)) return WATER;
  if (/CEMIG|ENERGIA|\bENEL\b|LIGHT S|\bCPFL\b/.test(description)) return POWER;
  if (/COMGAS|GASMIG|CONDOMINIO/.test(description)) return BILLS;
  return inferCategory(partyOf(t.description));
}

export const accountCategoryOf = (t: AccountTransaction, rules: Map<string, string>) =>
  t.category || rules.get(partyKey(t)) || inferAccountCategory(t);

// Nobody said what it is: neither the inference nor the user, who may also have
// picked "Não identificado" on purpose.
export const accountUnidentified = (t: AccountTransaction, rules: Map<string, string>) =>
  !t.category && !rules.get(partyKey(t)) && inferAccountCategory(t) === UNKNOWN;

export const sideOf = (t: AccountTransaction, category: string): Side =>
  category === INVESTMENTS || category === OWN_ACCOUNTS ? "own" : directionOf(t);

// What can be picked for a transaction: income has its own short list.
export function accountCategoryOptions(direction: "in" | "out", used: (string | undefined)[]) {
  if (direction === "out") return categoryOptions([CARD_BILL, WATER, POWER, BILLS, CASH, INVESTMENTS, OWN_ACCOUNTS, ...used]);
  const names = new Set([PROFITS, INCOME, YIELD, INVESTMENTS, OWN_ACCOUNTS, ...used.filter((c): c is string => !!c)]);
  names.delete(OTHER);
  names.delete(UNKNOWN);
  return [...[...names].sort((a, b) => a.localeCompare(b, "pt-BR")), OTHER, UNKNOWN];
}

// The same with the categories already in use, as every form offers them.
export const accountCategories = (direction: "in" | "out", transactions: AccountTransaction[], rules: AccountRule[]) =>
  accountCategoryOptions(direction, [
    ...rules.filter((r) => r.party.startsWith(`${direction}:`)).map((r) => r.category),
    ...transactions.filter((t) => directionOf(t) === direction).map((t) => t.category),
  ]);
export const cardCategories = (purchases: CardTransaction[], rules: CardRule[]) =>
  categoryOptions([WATER, POWER, BILLS, ...[...rules, ...purchases].map((r) => r.category)]);

export interface AccountGroup {
  category: string;
  total: number; // positive in the direction of its side
  transactions: AccountTransaction[];
}

export function accountSummary(transactions: AccountTransaction[], rules: Map<string, string>) {
  const sides: Record<Side, Map<string, AccountGroup>> = { in: new Map(), out: new Map(), own: new Map() };
  const totals: Record<Side, number> = { in: 0, out: 0, own: 0 };
  let sent = 0;
  let redeemed = 0;
  for (const t of transactions) {
    const category = accountCategoryOf(t, rules);
    const side = sideOf(t, category);
    const value = side === "in" ? t.amount : -t.amount;
    const group = sides[side].get(category) ?? { category, total: 0, transactions: [] };
    sides[side].set(category, group);
    group.total += value;
    group.transactions.push(t);
    totals[side] += value;
    if (category === INVESTMENTS) {
      if (t.amount < 0) sent -= t.amount;
      else redeemed += t.amount;
    }
  }
  const sorted = (side: Side) => [...sides[side].values()].sort((a, b) => b.total - a.total);
  return {
    income: totals.in,
    spending: totals.out,
    investments: { sent, redeemed, net: sent - redeemed },
    incomeGroups: sorted("in"),
    spendingGroups: sorted("out"),
    ownGroups: sorted("own"),
  };
}

// Where the most money went, by recipient and net of what was returned.
export function topRecipients(transactions: AccountTransaction[], rules: Map<string, string>, limit = 10) {
  const spent = transactions.filter((t) => sideOf(t, accountCategoryOf(t, rules)) === "out");
  return byPayee(spent, (t) => partyOf(t.description))
    .map(({ key, name, rows }) => ({
      key,
      name,
      category: accountCategoryOf(rows[0], rules),
      total: rows.reduce((s, t) => s - t.amount, 0),
      transactions: rows,
    }))
    .filter((p) => p.total > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, limit);
}

// The balance after the last transaction of each day (10) or month (7), the
// length being how much of the date identifies the period. Expects oldest first.
export function closingBalances(transactions: StatementRow[], length: 7 | 10) {
  const closing = new Map<string, number>();
  for (const t of transactions) closing.set(t.date.slice(0, length), t.balance);
  return [...closing].map(([period, balance]) => ({ period, balance }));
}

// Stretches with no statement: the balance jumps from one transaction to the
// next. `amount` is how much moved unseen. Expects oldest first.
export function statementGaps(transactions: StatementRow[]) {
  return transactions.flatMap((t, i) => {
    const previous = transactions[i - 1];
    if (!previous || follows(previous, t)) return [];
    return [{ from: previous.date, to: t.date, amount: (cents(t.balance) - cents(t.amount) - cents(previous.balance)) / 100 }];
  });
}

export interface BillMatch {
  month: string; // invoice month
  total: number;
  paid: number;
  paidAt: string; // "" while no payment was found
  elsewhere: boolean; // marked as paid another way
}

// Ties each card payment to an invoice: the same amount first, then the invoice
// due in the month of the payment or the one after. Invoices older than the
// statement are left out, as their payment cannot be seen. One marked as paid
// elsewhere only takes a payment of its exact amount, which proves otherwise. A
// payment with no invoice imported comes back in `unmatched`.
export function matchCardBills(
  transactions: AccountTransaction[],
  invoices: { month: string; total: number; elsewhere?: boolean }[],
) {
  const first = transactions[0]?.date.slice(0, 7) ?? "";
  const bills: BillMatch[] = invoices
    .filter((i) => first && i.month >= first)
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((i) => ({ ...i, paid: 0, paidAt: "", elsewhere: !!i.elsewhere }));
  const pay = (bill: BillMatch, t: AccountTransaction) => {
    bill.paid -= t.amount;
    bill.paidAt = t.date;
  };
  const rest = transactions.filter(isCardBill).filter((t) => {
    const exact = bills.find((b) => !b.paidAt && cents(b.total) === -cents(t.amount));
    if (exact) pay(exact, t);
    return !exact;
  });
  const unmatched = rest.filter((t) => {
    const [year, month] = t.date.split("-").map(Number);
    const next = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
    const near = [next, t.date.slice(0, 7)]
      .map((m) => bills.find((b) => b.month === m && !b.elsewhere && cents(b.paid) < cents(b.total)))
      .find(Boolean);
    if (near) pay(near, t);
    return !near;
  });
  return { bills, unmatched };
}

export const cardBills = (transactions: AccountTransaction[], invoices: CardInvoice[], purchases: CardTransaction[]) =>
  matchCardBills(
    transactions,
    invoices.map((i) => ({
      month: i.month,
      elsewhere: i.paid_elsewhere,
      total: purchases.filter((p) => p.invoice === i.id).reduce((s, p) => s + p.amount, 0),
    })),
  );

// The date a bill is listed under. With no payment to date it, it waits in the
// latest month of the statement; one paid elsewhere goes back to its own month once
// that is past.
export const billDate = (b: BillMatch, latest: string) =>
  b.paidAt || (b.elsewhere && b.month < latest ? b.month : latest);

// The day the bill of a month is due: the month's last one when not set, and a
// weekend moves it to Monday.
export function billDueDate(billMonth: string, dueDay = 0) {
  const [year, month] = billMonth.split("-").map(Number);
  const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const due = new Date(Date.UTC(year, month - 1, Math.min(dueDay || length, length)));
  while (due.getUTCDay() % 6 === 0) due.setUTCDate(due.getUTCDate() + 1);
  return due.toISOString().slice(0, 10);
}

// Whether the statement should show the payment of a bill and does not: it covers the
// due day and goes on after it.
export function billUnpaid(b: BillMatch, statement: { from: string; to: string }, dueDay = 0) {
  if (b.paidAt || b.elsewhere || cents(b.total) <= 0) return false;
  const day = billDueDate(b.month, dueDay);
  return statement.from.slice(0, 10) <= day && statement.to.slice(0, 10) > day;
}

export interface ProfitRecord {
  month: string; // the day it was distributed, despite the name
  amount: number;
  irrf?: number;
  notes?: string;
}

const netOf = (p: ProfitRecord) => p.amount - (p.irrf ?? 0);
export const dayOf = (date: string) => Date.parse(date.slice(0, 10)) / 86_400_000;

// Who pays the profits, learned from the data: anyone who sent exactly what the
// CNPJ side registered on that day. Everything else they send then counts as
// profit too, so a distribution nobody registered stands out.
export const profitPayers = (transactions: AccountTransaction[], profits: ProfitRecord[]) =>
  new Set(
    transactions
      .filter(
        (t) =>
          directionOf(t) === "in" &&
          profits.some((p) => !isPersonalDistribution(p) && p.month.slice(0, 10) === t.date.slice(0, 10) && cents(netOf(p)) === cents(t.amount)),
      )
      .map(partyKey),
  );

// Category per party. A rule saved by hand wins over what the distributions suggest.
export const accountRuleMap = (transactions: AccountTransaction[], rules: AccountRule[], profits: ProfitRecord[]) =>
  new Map([
    ...[...profitPayers(transactions, profits)].map((party): [string, string] => [party, PROFITS]),
    ...rules.map((r): [string, string] => [r.party, r.category]),
  ]);

export interface ProfitMatch {
  date: string;
  registered: number; // net of the IRRF withheld; 0 when missing on the CNPJ side
  received: number; // 0 when it was paid into another account
}

const PROFIT_DAYS = 5;

// Pairs each distribution registered on the CNPJ side with a transfer of the same
// net amount up to a few days apart, the closest first. `received` is what
// was categorized as profit; distributions outside the statement are left out, and
// so are the personal ones, which the company paid to someone else.
export function matchProfits(
  statement: AccountTransaction[],
  received: AccountTransaction[],
  profits: ProfitRecord[],
): ProfitMatch[] {
  const first = statement[0]?.date.slice(0, 10) ?? "";
  const last = statement.at(-1)?.date.slice(0, 10) ?? "";
  const left = [...received];
  const matches = profits.flatMap((p): ProfitMatch[] => {
    if (isPersonalDistribution(p)) return [];
    const distance = (t: AccountTransaction) => Math.abs(dayOf(t.date) - dayOf(p.month));
    const [pair] = left
      .filter((t) => cents(t.amount) === cents(netOf(p)) && distance(t) <= PROFIT_DAYS)
      .sort((a, b) => distance(a) - distance(b));
    if (pair) {
      left.splice(left.indexOf(pair), 1);
      return [{ date: pair.date, registered: netOf(p), received: pair.amount }];
    }
    const day = p.month.slice(0, 10);
    return first && day >= first && day <= last ? [{ date: p.month, registered: netOf(p), received: 0 }] : [];
  });
  return [...matches, ...left.map((t) => ({ date: t.date, registered: 0, received: t.amount }))].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
}

export interface BrokerTransaction extends StatementRow {
  id: string;
  /** Chosen by hand: the id of the title or fund it is of, or "none" (lib/origin.ts). */
  link?: string;
}

export const TRANSFER = "Transferências";
export const EARNINGS = "Rendimentos";
export const TESOURO = "Tesouro Direto";
export const FIXED_INCOME = "Renda Fixa";
export const FUND_NOTES = "Bolsa";

const BROKER_KINDS: [kind: string, pattern: RegExp][] = [
  [TRANSFER, /^TRANSFERENCIA|\bTED\b|\bPIX\b/],
  [TESOURO, /TESOURO/],
  [FUND_NOTES, /BOLSA/],
  [FIXED_INCOME, /\b(CDB|LCI|LCA|CRI|CRA|LF|DEBENTURE)/],
  [EARNINGS, /RENDIMENTO|DIVIDENDO|JUROS|PROVENTO/],
];

export interface FundIncome {
  ticker: string;
  sure: boolean; // false: another paper by its name, so only a registered fund makes it one
}

// The fund a line of the broker's statement pays income of: a "Rendimento" with one ticker,
// which for funds ends in 11 to 15. Whatever else a fund may pay is asked (origin.ts).
export function fundIncome(description: string): FundIncome | null {
  const text = merchantKey(description);
  const tickers = [...new Set(text.match(/\b[A-Z][A-Z0-9]{3}1[1-5]\b/g))];
  if (tickers.length !== 1 || !/\bRENDIMENTOS?\b/.test(text)) return null;
  const rest = text.replaceAll(tickers[0], "");
  const other = BROKER_KINDS.some(([kind, pattern]) => kind !== EARNINGS && pattern.test(rest));
  return { ticker: tickers[0], sure: /\bFII\b/.test(text) || !other };
}

// Dividends first: a ticker may start like the name of another kind.
export const brokerKind = (t: StatementRow) =>
  fundIncome(t.description)?.sure
    ? EARNINGS
    : (BROKER_KINDS.find(([, pattern]) => pattern.test(merchantKey(t.description)))?.[0] ?? OTHER);

// What the broker did with the money: how much arrived (net), how much went into each kind of
// investment (net of what came back) and what they paid.
// `kindOf` says what the text does not: the answers (lineKinds in origin.ts).
export function brokerSummary(transactions: BrokerTransaction[], kindOf: (t: BrokerTransaction) => string = brokerKind) {
  const byKind = new Map<string, { kind: string; total: number; transactions: BrokerTransaction[] }>();
  let received = 0;
  let applied = 0;
  let earnings = 0;
  for (const t of transactions) {
    const kind = kindOf(t);
    if (kind === TRANSFER) {
      received += t.amount;
      continue;
    }
    const group = byKind.get(kind) ?? { kind, total: 0, transactions: [] };
    byKind.set(kind, group);
    group.total += t.amount;
    group.transactions.push(t);
    if (kind === EARNINGS) earnings += t.amount;
    else applied -= t.amount;
  }
  return { received, applied, earnings, kinds: [...byKind.values()].sort((a, b) => a.total - b.total) };
}

export interface TransferMatch {
  date: string;
  amount: number; // as the bank account sees it: negative when sent
  status: "ok" | "not-in-broker" | "not-in-bank" | "unknown";
}

export const TRANSFER_STATUS: Record<TransferMatch["status"], string> = {
  ok: "", // only what does not match is worth a word
  "not-in-broker": "Não chegou na corretora",
  "not-in-bank": "Não está na conta",
  unknown: "Sem extrato da corretora",
};

const TRANSFER_DAYS = 3;

// Pairs what left (or came back to) the bank account with what the broker shows,
// same amount a few days apart at most. "unknown" when the other statement does
// not reach that day, so nothing can be said.
export function matchTransfers(
  sent: AccountTransaction[],
  bank: StatementRow[],
  broker: BrokerTransaction[],
): TransferMatch[] {
  const covers = (statement: StatementRow[], date: string) =>
    statement.length > 0 &&
    date.slice(0, 10) >= statement[0].date.slice(0, 10) &&
    date.slice(0, 10) <= statement[statement.length - 1].date.slice(0, 10);
  const left = broker.filter((t) => brokerKind(t) === TRANSFER);
  const matches = sent.map((t): TransferMatch => {
    const distance = (b: StatementRow) => Math.abs(dayOf(b.date) - dayOf(t.date));
    const [pair] = left
      .filter((b) => cents(b.amount) === -cents(t.amount) && distance(b) <= TRANSFER_DAYS)
      .sort((a, b) => distance(a) - distance(b));
    if (pair) left.splice(left.indexOf(pair), 1);
    return { date: t.date, amount: t.amount, status: pair ? "ok" : covers(broker, t.date) ? "not-in-broker" : "unknown" };
  });
  const orphans = left
    .filter((b) => covers(bank, b.date))
    .map((b): TransferMatch => ({ date: b.date, amount: -b.amount, status: "not-in-bank" }));
  return [...matches, ...orphans].sort((a, b) => a.date.localeCompare(b.date));
}
