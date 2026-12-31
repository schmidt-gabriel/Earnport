// Credit card invoices (Pessoa Física): CSV parsing, category inference and the
// figures of the Cartão page. Pure, no React/IO.
import { MAX_HOLDER, MAX_MERCHANT, calendarDay, checkLength } from "./importFile";

export interface CardInvoice {
  id: string;
  month: string; // "YYYY-MM"
  paid_elsewhere?: boolean; // not from the imported account, marked by hand
}

export interface ParsedTransaction {
  date: string; // "YYYY-MM-DD"
  merchant: string;
  holder: string;
  amount: number; // negative for a refund
  installment: number; // "3 de 6" -> 3 and 6; both 0 when paid in full
  installments: number;
}

export interface CardTransaction extends ParsedTransaction {
  id: string;
  invoice: string;
  created: string; // UTC, when it was imported
  // Set only when this purchase was corrected on its own.
  category?: string;
}

export interface CardRule {
  id: string;
  merchant: string; // merchantKey()
  category: string;
}

export const UNKNOWN = "Não identificado";
// Known but not worth a category. Only ever picked by hand, never inferred.
export const OTHER = "Outros";

// Every rule compares names this way and few of them are new, so each is worked out once.
const plainNames = new Map<string, string>();
function plain(s: string) {
  let name = plainNames.get(s);
  if (name === undefined) {
    name = s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase()
      .replace(/\s+/g, " ")
      .trim();
    plainNames.set(s, name);
  }
  return name;
}

// Identity of a merchant across invoices, whatever the spacing or accents.
export const merchantKey = (merchant: string) => plain(merchant);

// Utilities that show up under names sharing nothing but the brand.
const BRANDS: [name: string, pattern: RegExp][] = [
  ["Copasa", /\bCOPASA\b/],
  ["Sabesp", /\bSABESP\b/],
  ["Cemig", /\bCEMIG\b/],
  ["Enel", /\bENEL\b/],
  ["Light", /^LIGHT (S ?A|SERVICOS DE ELETRICIDADE)\b/],
  ["CPFL", /\bCPFL\b/],
  ["Comgás", /\bCOMGAS\b/],
  ["Gasmig", /\bGASMIG\b/],
];

// Who a name stands for when listing: one key for the spellings of a company,
// which differ in punctuation and in the trailing legal form. For display only:
// stored rules match on merchantKey(), and similar names are never joined.
export function payeeOf(name: string) {
  const words = plain(name.replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")) || plain(name);
  const brand = BRANDS.find(([, pattern]) => pattern.test(words))?.[0];
  if (brand) return { key: plain(brand), name: brand };
  return { key: words.replace(/( (S A|SA|LTDA|ME|EIRELI|EPP))+$/, ""), name };
}

// The rows of each payee, named by its most recent spelling.
export function byPayee<T extends { date: string }>(rows: T[], nameOf: (row: T) => string) {
  const payees = new Map<string, { key: string; name: string; date: string; rows: T[] }>();
  for (const row of rows) {
    const { key, name } = payeeOf(nameOf(row));
    const entry = payees.get(key) ?? { key, name, date: row.date, rows: [] };
    payees.set(key, entry);
    entry.rows.push(row);
    if (row.date > entry.date) Object.assign(entry, { name, date: row.date });
  }
  return [...payees.values()].map(({ key, name, rows }) => ({ key, name, rows }));
}

// Checked in order against the normalized name, first match wins: subscriptions
// come before the marketplaces that bill them, and marketplaces before the
// product words a seller's name may carry ("SHOPEE *CASADASTINTAS").
const INFERENCE: [category: string, pattern: RegExp][] = [
  [
    "Assinaturas",
    /APPLE\.COM|MELIMAIS|\bVIVO\b|\bCLARO\b|\bTIM\b|NETFLIX|SPOTIFY|YOUTUBE|GOOGLE ONE|DISNEY|\bHBO|GLOBOPLAY|PRIME VIDEO|AMAZON ?PRIME|ICLOUD|OPENAI|CLAUDE|ANTHROPIC/,
  ],
  ["Compras", /SHOPEE|AMAZON|MERCADO ?LIVRE|MAGALU|MAGAZINE LUIZA|ALIEXPRESS|SHEIN|TEMU/],
  [
    "Viagem",
    /DECOLAR|\bLATAM|\bGOL LINHAS|AZUL LINHAS|AIRBNB|BOOKING|HOTEL|POUSADA|\bCVC\b|123MILHAS|BUSER|LOCALIZA/,
  ],
  ["Seguro", /YELUM|SEGURO|SEGURADORA|PORTO SEG|TOKIO MARINE/],
  [
    "Farmácia e beleza",
    /DROGA|FARMA|RD SAUDE|BOTICARIO|NATURA\b|SEPHORA|PERFUMARIA|BARBEARIA|SALAO/,
  ],
  ["Combustível", /COMBUST|\bPOSTOS?\b|\bSHELL|IPIRANGA|PETROBRAS/],
  [
    "Carro",
    /PNEU|CENTRO AUTO|AUTO ?CENTER|AUTO PECAS|PEDAGIO|SEM PARAR|CONECTCAR|VELOE|ESTACIONAMENTO|ESTAPAR|OFICINA|\bBR ?\d{3}\b/,
  ],
  [
    "Reforma",
    /VIDRAC|PEDRAS|MARMOR|GRANITO|LEROY|TELHANORTE|CONSTRU|\bTINTAS|FERRAGE|MADEIREIRA/,
  ],
  ["Cinema", /CINEMA|CINEPOLIS|KINOPLEX|\bCINE\b|INGRESSO\.COM/],
  [
    "Mercado",
    /SUPERMERCADO|\bMERCADO\b|MERCEARIA|ARMAZEM|SAM ?'?S CLUB|CASA DE CARNE|ACOUGUE|HORTIFRUTI|SACOLAO|PADARIA|ATACAD|ASSAI|CARREFOUR/,
  ],
  [
    "Restaurantes",
    /RESTAURA|BURG(UE)?R|KALZONE|OUTBACK|PIZZ|LANCH|\bBAR\b|\bCAFE\b|CAFETERIA|CHURRASC|SUSHI|SORVET|IFOOD|MCDONALD|SUBWAY/,
  ],
  [
    "Compras",
    /AMERICANAS|RIACHUELO|RENNER|\bC&A\b|\bZARA\b|OUTLET|STANLEY|\bSTORE\b|DECATHLON|CENTAURO|KALUNGA|FLOR\b|FLORES\b|FLORICULTURA/,
  ],
];

// Every category offered when correcting: the inferred ones plus those the user
// created, alphabetical, with the two catch-alls last.
export function categoryOptions(used: (string | undefined)[]) {
  const names = new Set(INFERENCE.map(([category]) => category));
  for (const c of used) if (c) names.add(c);
  names.delete(OTHER);
  names.delete(UNKNOWN);
  return [...[...names].sort((a, b) => a.localeCompare(b, "pt-BR")), OTHER, UNKNOWN];
}

export function inferCategory(merchant: string): string {
  const name = plain(merchant);
  return INFERENCE.find(([, pattern]) => pattern.test(name))?.[0] ?? UNKNOWN;
}

// The purchase's own correction, then the merchant's, then the inference.
export const categoryOf = (t: CardTransaction, rules: Map<string, string>) =>
  t.category || rules.get(merchantKey(t.merchant)) || inferCategory(t.merchant);

// Nobody said what it is: neither the inference nor the user, who may also have
// picked "Não identificado" on purpose.
export const purchaseUnidentified = (t: CardTransaction, rules: Map<string, string>) =>
  !t.category && !rules.get(merchantKey(t.merchant)) && inferCategory(t.merchant) === UNKNOWN;

// The same purchase seen again: the same row, or another installment of it on
// another invoice (banks put the odd cents on one of the installments).
export const samePurchase = (a: ParsedTransaction, b: ParsedTransaction) =>
  a.date.slice(0, 10) === b.date.slice(0, 10) &&
  merchantKey(a.merchant) === merchantKey(b.merchant) &&
  a.installments === b.installments &&
  Math.abs(a.amount - b.amount) < 0.1;

// "Fatura2027-01-01.csv" -> "2027-01"; "" when the name carries no month.
export const monthFromFilename = (name: string) => {
  const m = name.match(/(\d{4})-(0[1-9]|1[0-2])(?!\d)/);
  return m ? `${m[1]}-${m[2]}` : "";
};

const HEADERS = ["DATA", "ESTABELECIMENTO", "PORTADOR", "VALOR", "PARCELA"];

// What the import shows as the expected file.
export const CARD_EXAMPLE = `Data;Estabelecimento;Portador;Valor;Parcela
05/03/2026;PADARIA SOL;FULANO;R$ 35,90;-
06/03/2026;LOJA LUA;FULANO;R$ 120,00;2 de 6`;

// Reads the bank's CSV (Data;Estabelecimento;Portador;Valor;Parcela). The
// payment of the previous invoice is left out: it is not spending. Throws a
// message ready for the user when the file is not what it should be, so a
// partial invoice is never saved.
export function parseCardCsv(text: string): ParsedTransaction[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const cells = (line: string) => line.split(";").map((c) => c.trim().replace(/^"(.*)"$/, "$1").trim());
  const header = cells(lines[0]).map(plain);
  const [iDate, iMerchant, iHolder, iAmount, iInstallment] = HEADERS.map((h) => header.indexOf(h));
  if ([iDate, iMerchant, iAmount, iInstallment].some((i) => i < 0)) {
    throw new Error("CSV sem as colunas Data, Estabelecimento, Valor e Parcela.");
  }

  const out: ParsedTransaction[] = [];
  lines.slice(1).forEach((line, i) => {
    if (!line.trim()) return;
    const c = cells(line);
    const date = c[iDate]?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    const value = c[iAmount]?.replace(/[R$\s]/g, "") ?? "";
    const merchant = c[iMerchant];
    const where = `Linha ${i + 2}`;
    if (!date || !merchant || !/^-?(\d+|\d{1,3}(\.\d{3})+)(,\d{1,2})?$/.test(value)) {
      throw new Error(`${where} do CSV não foi reconhecida.`);
    }
    const amount = Number(value.replace(/\./g, "").replace(",", "."));
    if (amount < 0 && /^PAGAMENTO/.test(plain(merchant))) return;
    const holder = c[iHolder] ?? "";
    checkLength(where, "estabelecimento", merchant, MAX_MERCHANT);
    checkLength(where, "portador", holder, MAX_HOLDER);
    const parts = c[iInstallment]?.match(/^(\d+) de (\d+)$/i);
    out.push({
      date: calendarDay(where, date[1], date[2], date[3]),
      merchant,
      holder,
      amount,
      installment: parts ? Number(parts[1]) : 0,
      installments: parts ? Number(parts[2]) : 0,
    });
  });
  if (!out.length) throw new Error("Nenhuma compra no CSV.");
  return out;
}

const remaining = (t: ParsedTransaction) => Math.max(0, t.installments - t.installment);

export interface CategoryTotal<T> {
  category: string;
  cash: number;
  installments: number;
  total: number;
  transactions: T[];
}

export function invoiceSummary(transactions: CardTransaction[], rules: Map<string, string>) {
  const byCategory = new Map<string, CategoryTotal<CardTransaction>>();
  let cash = 0;
  let installments = 0;
  let upcoming = 0;
  for (const t of transactions) {
    const category = categoryOf(t, rules);
    const group = byCategory.get(category) ?? {
      category,
      cash: 0,
      installments: 0,
      total: 0,
      transactions: [],
    };
    byCategory.set(category, group);
    if (t.installments) {
      installments += t.amount;
      group.installments += t.amount;
    } else {
      cash += t.amount;
      group.cash += t.amount;
    }
    group.total += t.amount;
    group.transactions.push(t);
    upcoming += t.amount * remaining(t);
  }
  const categories = [...byCategory.values()].sort((a, b) => b.total - a.total);
  return { total: cash + installments, cash, installments, upcoming, categories };
}

// Where the most money went, by merchant and net of refunds.
export function topMerchants(transactions: CardTransaction[], rules: Map<string, string>, limit = 10) {
  return byPayee(transactions, (t) => t.merchant)
    .map(({ key, name, rows }) => ({
      key,
      name,
      category: categoryOf(rows[0], rules),
      total: rows.reduce((s, t) => s + t.amount, 0),
      transactions: rows,
    }))
    .filter((m) => m.total > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, limit);
}

// ("2027-11", 3) -> "2028-02"; the count may be negative.
export function addMonths(month: string, count: number) {
  const at = Number(month.slice(5, 7)) - 1 + count;
  const years = Math.floor(at / 12);
  return `${Number(month.slice(0, 4)) + years}-${String(at - years * 12 + 1).padStart(2, "0")}`;
}

// What the installments of this invoice already commit on the next ones.
export function installmentForecast(month: string, transactions: ParsedTransaction[]) {
  const count = Math.max(0, ...transactions.map(remaining));
  return Array.from({ length: count }, (_, i) => ({
    month: addMonths(month, i + 1),
    amount: transactions.reduce((sum, t) => sum + (remaining(t) > i ? t.amount : 0), 0),
  }));
}

// Purchases with installments still to come, the largest balance first.
export function openInstallments(month: string, transactions: CardTransaction[]) {
  return transactions
    .filter((t) => remaining(t) > 0)
    .map((t) => ({
      id: t.id,
      merchant: t.merchant,
      left: remaining(t),
      lastMonth: addMonths(month, remaining(t)),
      amount: t.amount * remaining(t),
    }))
    .sort((a, b) => b.amount - a.amount);
}

export interface MonthInvoice {
  month: string;
  transactions: CardTransaction[];
}

const sum = (transactions: ParsedTransaction[]) => transactions.reduce((s, t) => s + t.amount, 0);

// Lengths for a cash + installments bar. A refund larger than its own part comes
// off the other one, so the bar adds up to the total (none when negative).
export function barParts({ cash, installments }: { cash: number; installments: number }) {
  return {
    cash: Math.max(0, cash + Math.min(0, installments)),
    installments: Math.max(0, installments + Math.min(0, cash)),
  };
}

// One entry per invoice, oldest first, with its parts ready to chart.
export function invoiceTotals(invoices: MonthInvoice[]) {
  return [...invoices]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map(({ month, transactions }) => ({
      month,
      ...barParts({
        cash: sum(transactions.filter((t) => !t.installments)),
        installments: sum(transactions.filter((t) => t.installments)),
      }),
    }));
}

export const PROJECTION_MONTHS = 6;
const AVERAGE_INVOICES = 3;

// The next invoices after the latest one: its installments still to come, which
// are certain, plus the average cash spending of the last invoices, which is an
// estimate. Refunds stay out of the average: they are not a habit.
export function projection(invoices: MonthInvoice[]) {
  const recent = [...invoices].sort((a, b) => b.month.localeCompare(a.month)).slice(0, AVERAGE_INVOICES);
  if (!recent.length) return { invoices: 0, months: [] };
  const cash =
    recent.reduce((s, i) => s + sum(i.transactions.filter((t) => !t.installments && t.amount > 0)), 0) /
    recent.length;
  const [latest] = recent;
  const committed = installmentForecast(latest.month, latest.transactions);
  return {
    invoices: recent.length,
    months: Array.from({ length: PROJECTION_MONTHS }, (_, i) => ({
      month: addMonths(latest.month, i + 1),
      installments: committed[i]?.amount ?? 0,
      cash,
    })),
  };
}
