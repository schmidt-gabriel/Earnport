import assert from "node:assert/strict";
import { test } from "node:test";
import {
  COMPANY_EXAMPLE,
  NO_FILTER,
  PRO_LABORE,
  absentRecords,
  companyKey,
  companyRecords,
  correctionFor,
  filterMovements,
  matchCompany,
  paidExpenses,
  pendingMatches,
  parseCompanyCsv,
  personalMonths,
  personalUncovered,
  problemOf,
  relationsOf,
  standingLink,
  taxExpense,
  type CompanyTransaction,
  type Mark,
} from "../src/lib/companyAccount";
import { PERSONAL_NOTES, type Expense, type ImportRecord, type ProfitDistribution, type TaxPeriod } from "../src/lib/types";

const csv = (...lines: string[]) => ["Data,Lançamento,Descrição,Entrada,Saída,Saldo do dia", ...lines].join("\n");

test("the import shows what it accepts", () => {
  assert.deepEqual(parseCompanyCsv(COMPANY_EXAMPLE), [
    { date: "2026-03-03 12:00:00.000Z", description: "Pix recebido - Fulano", amount: 800, balance: 0 },
    { date: "2026-03-04 12:00:00.000Z", description: "Pix enviado - Beltrano", amount: -120, balance: 0 },
  ]);
});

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
  assert.throws(() => parseCompanyCsv(csv("02/10/2026,Pix,A,-,cem,-")), /Linha 2 do CSV/);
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
}) => companyRecords(given.imports ?? [], given.expenses ?? [], given.profits ?? [], () => "Plataforma");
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

// Q3/2026 unless told otherwise: IRPJ 550.00 and CSLL 330.01, due in October.
const assessed = (more: Partial<TaxPeriod> = {}): TaxPeriod => ({
  id: "q", year: 2026, quarter: 3, irpj: 500, irpj_adicional: 50, csll: 330.01, ...more,
});
const darf = (id: string, date: string, amount: number, link?: string) =>
  paid(id, date, "Boleto pago - Ministério da Fazenda", -amount, link);
const taxPaid = (id: string, date: string, amount: number, payee = "DARF IRPJ") =>
  expense(id, date, payee, amount, { category: "Imposto" });

test("a note names an expense on the page and never ties a payment", () => {
  const noted = { payee: "", category: PRO_LABORE, notes: "Mercado Girassol" };
  assert.equal(records({ expenses: [expense("e", "2026-10-05", "", 300, noted)] })[0].label, "Mercado Girassol");
  assert.equal(records({ expenses: [expense("e", "2026-10-05", "", 300, noted)] })[0].name, PRO_LABORE);
  const bill = [paid("1", "2026-10-06", "Boleto pago - Mercado Girassol", -290)];
  assert.equal(match(bill, { expenses: [expense("e", "2026-10-05", "", 300, noted)] }).ties[0][0], undefined);
});

test("a paid tax with no expense is unregistered, an old link to its assessment included", () => {
  const linked = darf("2", "2026-10-29", 330, "tax_periods:q:csll");
  const { matches } = match([darf("1", "2026-10-29", 550), linked], {});
  assert.deepEqual(matches.map(relationsOf), [["unregistered"], ["unregistered"]]);
  // With the expense there, the old link does not keep them apart.
  const given = { expenses: [taxPaid("e", "2026-10-30", 330, "DARF CSLL")] };
  assert.deepEqual(match([linked], given).ties, [["expenses:e", 0]]);
  assert.equal(standingLink(linked, records(given)), "");
  assert.equal(standingLink({ ...linked, link: "expenses:e" }, records(given)), "expenses:e");
  assert.equal(standingLink({ ...linked, link: "none" }, []), "none");
});

test("a paid tax pairs with its expense on another date, and a cent off is told", () => {
  const pay = (date: string, amount: number) => match([darf("1", "2026-10-06", 550)], { expenses: [taxPaid("e", date, amount)] }).ties[0];
  for (const date of ["2026-10-06", "2026-10-30", "2026-10-01"]) {
    assert.deepEqual(pay(date, 550), ["expenses:e", 0]);
    assert.deepEqual(pay(date, 550.01), ["expenses:e", 0.01]);
  }
  assert.equal(pay("2026-10-30", 550.02)[0], undefined);
  // The cent is for taxes only.
  const rent = [paid("1", "2026-10-06", "Boleto pago - Sala", -550)];
  assert.equal(match(rent, { expenses: [taxPaid("e", "2026-10-30", 550.01)] }).ties[0][0], undefined);
});

test("two quarters of the same tax pair each with its own expense", () => {
  const payments = [darf("1", "2026-07-30", 550), darf("2", "2026-10-29", 550)];
  const [july, october] = [taxPaid("a", "2026-07-31", 550), taxPaid("b", "2026-10-30", 550)];
  assert.deepEqual(match(payments, { expenses: [october, july] }).ties, [["expenses:a", 0], ["expenses:b", 0]]);
  assert.deepEqual(match(payments, { expenses: [october] }).ties, [[undefined, 0], ["expenses:b", 0]]);
});

test("with an expense only for the smaller of two taxes of a day, the larger is unregistered", () => {
  const payments = [darf("1", "2026-10-29", 560), darf("2", "2026-10-29", 550)];
  assert.deepEqual(match(payments, { expenses: [taxPaid("e", "2026-10-30", 550)] }).ties, [[undefined, 0], ["expenses:e", 0]]);
  assert.deepEqual(match(payments, { expenses: [taxPaid("e", "2026-10-30", 549.99)] }).ties, [[undefined, 0], ["expenses:e", -0.01]]);
});

test("the IRRF paid is not taken for a part of a distribution", () => {
  const profits = [{ id: "p", month: "2026-10-01", amount: 60_000, irrf: 6000 }];
  const parts = [
    paid("1", "2026-10-03", "Pix enviado - Dono", -50_000),
    paid("2", "2026-10-05", "Pix enviado - Dono", -4000),
    darf("3", "2026-10-20", 6000),
  ];
  assert.deepEqual(match(parts, { profits }).ties, [["profit_distributions:p", 0], ["profit_distributions:p", 0], [undefined, 0]]);
});

test("the expense of a tax is filled in from the statement and the assessment", () => {
  const fill = (t: CompanyTransaction, ...taxes: TaxPeriod[]) => taxExpense(t, taxes);
  const irpj = { category: "Imposto", payee: "DARF IRPJ" };
  const csll = { category: "Imposto", payee: "DARF CSLL" };
  assert.deepEqual(fill(darf("1", "2026-10-29", 550), assessed()), irpj);
  assert.deepEqual(fill(darf("1", "2026-10-05", 330), assessed()), csll);
  assert.deepEqual(fill(darf("1", "2027-01-29", 330), assessed(), assessed({ quarter: 4 })), csll);
  // The text is enough, and wins.
  assert.deepEqual(fill(paid("1", "2026-10-29", "Pagamento DARF CSLL", -550), assessed()), csll);
  assert.deepEqual(fill(paid("1", "2026-10-29", "Pagamento Exemplo", -550), assessed()), irpj);
  // A tax, but nothing tells which: another amount, another quarter, or both the same.
  const unnamed = { category: "Imposto" };
  assert.deepEqual(fill(darf("1", "2026-10-29", 77), assessed()), unnamed);
  assert.deepEqual(fill(darf("1", "2026-08-29", 550), assessed()), unnamed);
  assert.deepEqual(fill(darf("1", "2026-10-29", 550), assessed({ csll: 550 })), unnamed);
  // A cent apart, the exact one.
  assert.deepEqual(fill(darf("1", "2026-10-29", 550), assessed({ csll: 550.01 })), irpj);
  assert.equal(fill(paid("1", "2026-10-29", "Boleto pago - Sala", -77), assessed()), null);
  assert.equal(fill(paid("1", "2026-10-29", "Pix recebido - Ministério da Fazenda", 550), assessed()), null);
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

test("an expense paid from another account is not missing, and hides no payment", () => {
  const elsewhere = { paid_elsewhere: true };
  // The exact amount, the same name within 5% and two payments that add up to it.
  const payments = [
    paid("1", "2026-10-05", "Pix enviado - Fulano", -100),
    paid("2", "2026-10-06", "Boleto pago - Internet", -102),
    paid("3", "2026-10-07", "Pix enviado - Loja", -30),
    paid("4", "2026-10-08", "Pix enviado - Loja", -40),
  ];
  const expenses = (more: Partial<Expense>) => [
    expense("a", "2026-10-05", "Fulano", 100, more),
    expense("b", "2026-10-06", "Internet", 104, more),
    expense("c", "2026-10-07", "Mercado", 70, more),
  ];
  const before = match(payments, { expenses: expenses({}) });
  assert.deepEqual(before.ties.map(([key]) => key), ["expenses:a", "expenses:b", "expenses:c", "expenses:c"]);
  const after = match(payments, { expenses: expenses(elsewhere) });
  assert.deepEqual(after.ties.map(([key]) => key), [undefined, undefined, undefined, undefined]);
  assert.deepEqual(after.missing, []);
  // Without the mark it is told as missing.
  const statement = [paid("0", "2026-10-01", "Y", -1), paid("9", "2026-10-31", "Z", -1)];
  assert.deepEqual(match(statement, { expenses: expenses({}) }).missing, ["expenses:a", "expenses:b", "expenses:c"]);
  assert.deepEqual(match(statement, { expenses: expenses(elsewhere) }).missing, []);
});

test("a pró-labore paid from another account settles no transfer", () => {
  const profits = [{ id: "d", month: "2026-10-01", amount: 1000, irrf: 0 }];
  const salary = expense("s", "2026-10-05", PRO_LABORE, 200, { paid_elsewhere: true });
  const transfer = [paid("1", "2026-10-05", "Pix enviado - Fulano", -1200, "profit_distributions:d")];
  assert.deepEqual(match(transfer, { profits, expenses: [salary] }).ties, [["profit_distributions:d", -200]]);
});

test("a link by hand finds an expense marked as paid from another account", () => {
  const expenses = [expense("a", "2026-10-05", "Fulano", 100, { paid_elsewhere: true })];
  const linked = match([paid("1", "2026-10-20", "Pix enviado - Beltrano", -90, "expenses:a")], { expenses });
  assert.deepEqual(linked.ties, [["expenses:a", 10]]);
  assert.deepEqual(linked.missing, []);
  // Undone, the mark still stands and the payment has no record again.
  const undone = match([paid("1", "2026-10-05", "Pix enviado - Fulano", -100)], { expenses });
  assert.deepEqual([undone.ties, undone.missing], [[[undefined, 0]], []]);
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

const personalOf = (id: string, month: string, amount: number): ProfitDistribution => ({
  id,
  month: `${month}-01 12:00:00.000Z`,
  amount,
  irrf: 0,
  notes: PERSONAL_NOTES,
});
const byName = new Map<string, Mark>([["out:MERCADO", "personal"]]);
// The months to register and what the card adds up to.
const personal = (transactions: CompanyTransaction[], given: Parameters<typeof records>[0] = {}, year = 2025) => {
  const all = records(given);
  const matched = matchCompany(transactions, all, byName);
  const months = personalMonths(matched, all);
  const registered = (given.profits ?? []).reduce((s, p) => s + (p.month.startsWith(String(year)) ? p.amount : 0), 0);
  return { ...matched, months, total: registered + personalUncovered(matched.matches, months, year) };
};

test("personal expenses, marked themselves or by name, add up by month until 2025", () => {
  const { months } = personal([
    paid("1", "2025-03-04", "Pix enviado - Mercado", -0.1),
    paid("2", "2025-03-20", "Pix enviado - Fulano", -0.2, "personal"),
    paid("3", "2025-04-02", "Pix enviado - Mercado", -30),
    paid("4", "2025-04-03", "Pix enviado - Mercado", -5, "none"),
    paid("5", "2025-04-04", "Pix enviado - Outro", -7),
    paid("6", "2026-01-02", "Pix enviado - Mercado", -40),
  ]);
  assert.deepEqual(months, [
    { month: "2025-03", count: 2, amount: 0.3, registered: 0 },
    { month: "2025-04", count: 1, amount: 30, registered: 0 },
  ]);
});

test("once registered, the month's expenses are tied to it and the total stays", () => {
  const transactions = [
    paid("1", "2025-03-04", "Pix enviado - Mercado", -10),
    paid("2", "2025-03-20", "Pix enviado - Mercado", -20),
    paid("3", "2025-04-02", "Pix enviado - Mercado", -30),
  ];
  const before = personal(transactions);
  const after = personal(transactions, { profits: [personalOf("p", "2025-03", 30)] });
  assert.deepEqual(after.matches.map((m) => [m.record?.key, m.mark, m.difference]), [
    ["profit_distributions:p", undefined, 0],
    ["profit_distributions:p", undefined, 0],
    [undefined, "personal", 0],
  ]);
  assert.deepEqual(after.months.map((m) => m.month), ["2025-04"]);
  assert.deepEqual([before.total, after.total, after.missing], [60, 60, []]);
});

test("a personal distribution goes stale both ways, and the total follows the expenses", () => {
  const transactions = [paid("1", "2025-03-04", "Pix enviado - Mercado", -10), paid("2", "2025-03-31", "Pix enviado - Mercado", -20)];
  const stale = (amount: number) => personal(transactions, { profits: [personalOf("p", "2025-03", amount)] });
  assert.deepEqual([stale(25).months, stale(25).total], [[{ month: "2025-03", count: 2, amount: 30, registered: 25 }], 30]);
  assert.deepEqual([stale(35).months[0].registered, stale(35).total, stale(35).matches[0].difference], [35, 30, 0]);
  // Registered twice, it is still one month to put right.
  const twice = personal(transactions, { profits: [personalOf("p", "2025-03", 30), personalOf("q", "2025-03", 30)] });
  assert.deepEqual([twice.months[0].registered, twice.total, twice.missing], [60, 30, []]);
});

test("with no expense left it is off the statement, but only where there is a statement", () => {
  const profits = [personalOf("p", "2025-03", 30)];
  const covered = personal([paid("1", "2025-03-01", "Y", -1), paid("2", "2025-03-31", "Z", -1)], { profits });
  assert.deepEqual(covered.missing.map((r) => r.key), ["profit_distributions:p"]);
  assert.deepEqual(covered.months, [{ month: "2025-03", count: 0, amount: 0, registered: 30 }]);
  const elsewhere = personal([paid("1", "2025-05-01", "Y", -1)], { profits });
  assert.deepEqual([elsewhere.missing, elsewhere.months], [[], []]);
});

test("what settles another record or came back is never personal too", () => {
  const given = {
    expenses: [expense("e", "2025-03-05", "Mercado", 100)],
    profits: [{ id: "d", month: "2025-03-01", amount: 700 }],
  };
  const { matches, months } = personal(
    [
      paid("1", "2025-03-05", "Pix enviado - Mercado", -100),
      paid("2", "2025-03-06", "Pix enviado - Mercado", -700),
      paid("3", "2025-03-07", "Pix enviado - Mercado", -50),
      paid("4", "2025-03-08", "Pix recebido - Mercado", 50),
      paid("5", "2025-03-09", "Pix enviado - Mercado", -8),
    ],
    given,
  );
  assert.deepEqual(matches.map((m) => m.record?.key), ["expenses:e", "profit_distributions:d", undefined, undefined, undefined]);
  assert.deepEqual(months, [{ month: "2025-03", count: 1, amount: 8, registered: 0 }]);
});

test("a personal distribution takes no payment by its amount, only by hand", () => {
  const profits = [personalOf("p", "2025-03", 30)];
  const alone = personal([paid("1", "2025-03-04", "Pix enviado - Fulano", -30)], { profits });
  assert.equal(alone.matches[0].record, undefined);
  const linked = personal([paid("1", "2025-04-04", "Pix enviado - Fulano", -30, "profit_distributions:p")], { profits });
  assert.deepEqual([linked.matches[0].record?.key, linked.months], ["profit_distributions:p", []]);
});

test("from 2026 on the note changes nothing", () => {
  const profits = [personalOf("p", "2026-03", 30)];
  const { matches } = personal([paid("1", "2026-03-04", "Pix enviado - Fulano", -30)], { profits }, 2026);
  assert.deepEqual([matches[0].record?.key, matches[0].record?.personal], ["profit_distributions:p", undefined]);
});

test("the movements are filtered by side and relation together", () => {
  const { matches } = personal(
    [
      paid("1", "2025-03-04", "Pix enviado - Mercado", -30),
      paid("2", "2025-03-05", "Boleto pago - Água e Luz", -104),
      paid("3", "2025-03-06", "Pix recebido - Plataforma", 500),
      paid("4", "2025-03-07", "Pix enviado - Fulano", -9),
      paid("5", "2025-04-07", "Pix enviado - Mercado", -9),
    ],
    { expenses: [expense("e", "2025-03-05", "Conta de Luz", 104), expense("f", "2025-03-07", "Fulano", 9.2)], profits: [personalOf("p", "2025-03", 30)] },
  );
  const ids = (filter: Partial<typeof NO_FILTER>) => filterMovements(matches, { ...NO_FILTER, ...filter }).map((m) => m.transaction.id);
  assert.deepEqual(ids({}), ["1", "2", "3", "4", "5"]);
  assert.deepEqual(ids({ side: "in" }), ["3"]);
  assert.deepEqual(ids({ relation: "expenses" }), ["2", "4"]);
  assert.deepEqual(ids({ relation: "difference" }), ["4"]);
  assert.deepEqual(ids({ relation: "unregistered" }), ["3"]);
  assert.deepEqual(ids({ relation: "personal" }), ["1", "5"]);
  assert.deepEqual(ids({ side: "in", relation: "expenses" }), []);
  assert.deepEqual(relationsOf(matches[0]), ["profit_distributions", "personal"]);
});

test("what needs attention is told for a year, a month or everything stored", () => {
  const transactions = [
    paid("old", "2025-11-05", "Pix enviado - Alguem", -70),
    paid("bill", "2026-10-06", "Boleto pago - Internet Sol", -104),
    paid("even", "2026-10-07", "Boleto pago - Contador", -300),
    paid("none", "2026-10-08", "Pix enviado - Fulano", -50, "none"),
    paid("mine", "2026-10-09", "Pix enviado - Loja", -60, "personal"),
    paid("out", "2026-10-10", "Pix enviado - Beltrano", -80),
    paid("back", "2026-10-12", "Pix recebido - Beltrano", 80),
    paid("new", "2026-11-20", "Pix recebido - Ciclano", 90),
  ];
  const { matches, missing } = matchCompany(
    transactions,
    records({
      expenses: [
        expense("sol", "2026-10-05", "Internet Sol", 100),
        expense("contador", "2026-10-07", "Contador", 300),
        expense("lost", "2025-12-10", "Aluguel", 900),
        expense("gone", "2026-10-20", "Curso", 40),
        expense("card", "2026-10-21", "Hotel", 45, { paid_elsewhere: true }),
      ],
    }),
  );
  const pending = (period?: string) => pendingMatches(matches, period).map((m) => [m.transaction.id, problemOf(m)]);
  assert.deepEqual(pending("2026"), [["bill", "difference"], ["new", "unregistered"]]);
  assert.deepEqual(pending("2026-10"), [["bill", "difference"]]);
  assert.deepEqual(pending(), [["old", "unregistered"], ["bill", "difference"], ["new", "unregistered"]]);
  const absent = (period?: string) => absentRecords(missing, period).map((r) => r.key);
  assert.deepEqual(absent("2026"), ["expenses:gone"]);
  assert.deepEqual(absent(), ["expenses:lost", "expenses:gone"]);
});

test("a record is found in the month beside, and a tie goes to the one listed first", () => {
  const match = (day: string, ...expenses: Expense[]) => {
    const records = companyRecords([], expenses, [], () => "");
    return matchCompany([paid("t", day, "Pix enviado - Loja", -50)], records).matches[0].record?.key;
  };
  assert.equal(match("2026-01-31", expense("e", "2026-02-10", "Outra", 50)), "expenses:e");
  assert.equal(match("2026-01-01", expense("e", "2025-12-22", "Outra", 50)), "expenses:e");
  assert.equal(match("2026-01-31", expense("e", "2026-02-11", "Outra", 50)), undefined);
  // Both two days away, on each side of the end of the month.
  const [before, after] = [expense("before", "2026-01-30", "Loja", 50), expense("after", "2026-02-03", "Loja", 50)];
  assert.equal(match("2026-02-01", before, after), "expenses:before");
  assert.equal(match("2026-02-01", after, before), "expenses:after");
});
