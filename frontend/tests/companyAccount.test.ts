import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PRO_LABORE,
  companyKey,
  companyRecords,
  correctionFor,
  matchCompany,
  paidExpenses,
  parseCompanyCsv,
  type CompanyTransaction,
  type Mark,
} from "../src/lib/companyAccount";
import type { Expense, ImportRecord, ProfitDistribution, TaxPeriod } from "../src/lib/types";

const csv = (...lines: string[]) => ["Data,Lançamento,Descrição,Entrada,Saída,Saldo do dia", ...lines].join("\n");

test("reads the statement, with cells that span lines", () => {
  const rows = parseCompanyCsv(
    csv(
      '03/10/2026,Compra,"Compra pre-pago visa\nLOJA  X",-,"R$ 20,00","-R$ 20,00"',
      '02/10/2026,Pix,"Pix recebido - Plataforma\n00.000",\"R$ 1.500,00\",-,"R$ 1.400,00"',
      '02/10/2026,Pix,"Pix enviado - Fulano\n***.000",-,"R$ 100,00","R$ 1.400,00"',
    ),
  );
  assert.deepEqual(
    rows.map((r) => [r.date, r.description, r.amount]),
    [
      ["2026-10-02 12:00:00.000Z", "Pix recebido - Plataforma", 1500],
      ["2026-10-02 12:00:00.000Z", "Pix enviado - Fulano", -100],
      ["2026-10-03 12:00:00.000Z", "Compra pre-pago visa LOJA X", -20],
    ],
  );
});

test("a row the bank did not count is left out", () => {
  const rows = parseCompanyCsv(
    csv(
      '02/10/2026,Boleto,[Não contabilizado] Boleto devolvido,-,"R$ 80,00","-R$ 20,00"',
      '02/10/2026,Boleto,Boleto pago - Internet,-,"R$ 20,00","-R$ 20,00"',
    ),
  );
  assert.deepEqual(rows.map((r) => r.amount), [-20]);
});

test("refuses a day that does not add up and a file it cannot read", () => {
  assert.throws(() => parseCompanyCsv(csv('02/10/2026,Pix,A,-,"R$ 100,00","-R$ 90,00"')), /02\/10\/2026 não fecha/);
  assert.throws(() => parseCompanyCsv(csv("02/10/2026,Pix,A,-,cem,-")), /lançamento 1/);
  assert.throws(() => parseCompanyCsv("Data,Valor\n02/10/2026,1"), /extrato da conta CNPJ/);
  assert.throws(() => parseCompanyCsv(csv()), /Nenhum lançamento/);
});

const paid = (id: string, date: string, description: string, amount: number, link?: string): CompanyTransaction => ({
  id,
  date: `${date} 12:00:00.000Z`,
  position: 0,
  created: "",
  description,
  amount,
  link,
});
const nota = (id: string, day: string, amount_brl: number): ImportRecord => ({
  id,
  platform: "p1",
  amount_usd: 1,
  rate: 1,
  convert_day: day,
  amount_brl,
});
const expense = (id: string, date: string, payee: string, amount: number, more: Partial<Expense> = {}): Expense => ({
  id,
  date,
  payee,
  category: "Outros",
  amount,
  ...more,
});
const records = (given: {
  imports?: ImportRecord[];
  expenses?: Expense[];
  profits?: ProfitDistribution[];
  taxes?: TaxPeriod[];
}) => companyRecords(given.imports ?? [], given.expenses ?? [], given.profits ?? [], given.taxes ?? [], () => "Plataforma");
const match = (transactions: CompanyTransaction[], given: Parameters<typeof records>[0], marks?: Map<string, Mark>) => {
  const { matches, missing } = matchCompany(transactions, records(given), marks);
  return { ties: matches.map((m) => [m.record?.key, m.difference]), matches, missing: missing.map((r) => r.key) };
};

test("an invoice is the same amount up to 10 days apart", () => {
  const imports = [nota("a", "2026-10-05", 1000)];
  const end = paid("z", "2026-10-31", "Z", -1);
  assert.deepEqual(match([paid("1", "2026-10-15", "Pix recebido - Plataforma", 1000), end], { imports }).ties[0], ["imports:a", 0]);
  const far = match([paid("0", "2026-10-01", "Y", -1), paid("1", "2026-10-16", "Pix recebido - Plataforma", 1000), end], { imports });
  assert.equal(far.ties[1][0], undefined);
  assert.deepEqual(far.missing, ["imports:a"]);
});

test("an expense of the exact amount may be anywhere in its month", () => {
  const expenses = [expense("e", "2026-10-30", "DARF INSS", 200)];
  assert.deepEqual(match([paid("1", "2026-10-02", "Boleto pago - Ministério da Fazenda", -200)], { expenses }).ties, [["expenses:e", 0]]);
  assert.deepEqual(match([paid("1", "2026-09-10", "Boleto pago - Ministério da Fazenda", -200)], { expenses }).ties, [[undefined, 0]]);
});

test("between two of the same amount, the name decides", () => {
  const expenses = [expense("a", "2026-10-05", "Internet", 100), expense("b", "2026-10-09", "Contador", 100)];
  const transactions = [paid("1", "2026-10-05", "Boleto pago - Contador", -100), paid("2", "2026-10-09", "Boleto pago - Internet", -100)];
  assert.deepEqual(match(transactions, { expenses }).ties, [["expenses:b", 0], ["expenses:a", 0]]);
});

test("a bill of the same name may change up to 5%, and the difference is told", () => {
  const expenses = [expense("e", "2026-10-05", "Internet Sol", 100)];
  const bill = (name: string, amount: number) => match([paid("1", "2026-10-06", `Boleto pago - ${name}`, -amount)], { expenses }).ties[0];
  assert.deepEqual(bill("Internet Sol", 104), ["expenses:e", -4]);
  assert.equal(bill("Internet Sol", 106)[0], undefined);
  assert.equal(bill("Outra Coisa", 104)[0], undefined);
});

test("a distribution of the month may be paid net and in parts", () => {
  const profits = [{ id: "p", month: "2026-10-01", amount: 60_000, irrf: 6000 }];
  const parts = [paid("1", "2026-10-03", "Pix enviado - Dono", -50_000), paid("2", "2026-10-20", "Pix enviado - Dono", -4000)];
  assert.deepEqual(match(parts, { profits }).ties, [["profit_distributions:p", 0], ["profit_distributions:p", 0]]);
});

test("what a transfer has beyond the distribution is settled by a pró-labore of exactly that", () => {
  const profits = [{ id: "p", month: "2026-10-05", amount: 1000 }];
  const transfer = [paid("1", "2026-10-05", "Pix enviado - Dono", -1300, "profit_distributions:p"), paid("2", "2026-10-31", "Z", -1)];
  const settled = match(transfer, { profits, expenses: [expense("e", "2026-10-05", PRO_LABORE, 300)] });
  assert.deepEqual([settled.matches[0].record?.label, settled.ties[0][1]], ["Distribuição de lucros + pró-labore", 0]);
  assert.deepEqual(settled.missing, []);
  const short = match(transfer, { profits, expenses: [expense("e", "2026-10-05", PRO_LABORE, 299)] });
  assert.deepEqual([short.ties[0][1], short.missing], [-300, ["expenses:e"]]);
});

test("a tax assessment tolerates one cent, is due a month after the quarter and is never missing", () => {
  const tax = (id: string, year: number, quarter: number): TaxPeriod => ({ id, year, quarter, irpj: 500, irpj_adicional: 50, csll: 100.01 });
  assert.deepEqual(records({ taxes: [tax("a", 2026, 3), tax("b", 2026, 4)] }).map((r) => r.date), ["2026-10-30", "2026-10-30", "2027-01-30", "2027-01-30"]);
  const result = match([paid("1", "2026-10-29", "Boleto pago - Ministério da Fazenda", -100), paid("2", "2026-10-31", "Z", -1)], { taxes: [tax("a", 2026, 3)] });
  assert.deepEqual(result.ties[0], ["tax_periods:a:csll", 0]);
  assert.deepEqual(result.missing, []);
});

test("what came back explains itself, and neither side takes a mark", () => {
  const transactions = [paid("1", "2026-10-05", "Pix enviado - Fulano", -50), paid("2", "2026-10-07", "Pix recebido - Fulano", 50)];
  const marks = new Map<string, Mark>([["out:FULANO", "personal"]]);
  assert.deepEqual(match(transactions, {}, marks).matches.map((m) => [m.refunded, m.mark]), [[true, undefined], [true, undefined]]);
});

test("a mark by hand wins over a record; the mark of a name only covers what nothing explains", () => {
  const expenses = [expense("e", "2026-10-05", "Fulano", 100)];
  assert.equal(companyKey(paid("1", "2026-10-05", "Pix enviado - Fulano S/A", -1)), "out:FULANO SA");
  const marks = new Map<string, Mark>([["out:FULANO", "personal"]]);
  const transactions = [paid("1", "2026-10-05", "Pix enviado - Fulano", -100), paid("2", "2026-10-06", "Pix enviado - Fulano", -7)];
  assert.deepEqual(match(transactions, { expenses }, marks).matches.map((m) => [m.record?.key, m.mark]), [
    ["expenses:e", undefined],
    [undefined, "personal"],
  ]);
  const [none] = match([paid("1", "2026-10-05", "Pix enviado - Fulano", -100, "none")], { expenses }, marks).matches;
  assert.deepEqual([none.record, none.mark], [undefined, "none"]);
});

test("only what the statement covers and was paid in BRL can be missing", () => {
  const expenses = [
    expense("in", "2026-10-10", "A", 11),
    expense("before", "2026-09-10", "B", 12),
    expense("usd", "2026-10-10", "C", 13, { currency: "USD" }),
    expense("due", "2026-10-10", "D", 14, { scheduled: true }),
  ];
  const transactions = [paid("1", "2026-10-01", "Y", -1), paid("2", "2026-10-31", "Z", -1)];
  assert.deepEqual(match(transactions, { expenses: paidExpenses(expenses) }).missing, ["expenses:in"]);
});

test("a correction takes what the statement shows, for invoices and expenses only", () => {
  const given = { expenses: [expense("e", "2026-10-05", "Internet Sol", 100)], profits: [{ id: "p", month: "2026-10-01", amount: 900 }] };
  const [bill, profit] = records(given);
  const one = [paid("1", "2026-10-06", "Boleto pago - Internet Sol", -104)];
  const [near] = match(one, given).matches;
  const correction = correctionFor(near, one);
  assert.deepEqual([correction?.registered, correction?.paid], [100, 104]);
  assert.equal(correctionFor(near, one, profit), null);
  // Picked by hand, along with what is already tied to the same record.
  const two = [paid("1", "2026-10-06", "Pix enviado - Fulano", -60), paid("2", "2026-10-07", "Pix enviado - Fulano", -50, bill.key)];
  const [picked] = matchCompany(two, []).matches;
  assert.equal(correctionFor(picked, two, bill)?.paid, 110);
  const [back] = matchCompany([paid("1", "2026-10-06", "Pix recebido - Fulano", 100)], []).matches;
  assert.equal(correctionFor(back, [back.transaction], bill), null);
});
