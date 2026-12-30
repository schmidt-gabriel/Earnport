import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BROKER_COLUMNS,
  STATEMENT_EXAMPLE,
  accountCategoryOf,
  accountCategoryOptions,
  accountRuleMap,
  accountSummary,
  accountUnidentified,
  balanceAt,
  balanceCheck,
  brokerSummary,
  closingBalances,
  matchCardBills,
  matchProfits,
  matchTransfers,
  parseBrokerRows,
  parseStatementCsv,
  partyKey,
  statementGaps,
  topRecipients,
} from "../src/lib/account";
import { bank } from "./helpers";

const HEADER = "Data;Hora;Descricao;Valor;Saldo";
const csv = (...lines: string[]) => [HEADER, ...lines].join("\r\n");

test("the import shows what it accepts", () => {
  assert.deepEqual(parseStatementCsv(STATEMENT_EXAMPLE), [
    { date: "2026-03-01 09:15:00.000Z", description: "Pix recebido de Fulano", amount: 500, balance: 1500 },
    { date: "2026-03-02 18:40:12.000Z", description: "Pix enviado para Padaria Sol", amount: -35.9, balance: 1464.1 },
  ]);
  assert.equal(parseBrokerRows([BROKER_COLUMNS, [46370, "TED RECEBIDA", 10, 10]]).length, 1);
});

test("reads the statement oldest first, whatever the order of the file", () => {
  const lines = [
    "02/10/26;09:30:00;Pix enviado para Fulano;-R$ 34,50;R$ 1.200,00",
    "01/10/2026;08:00:00;Pix recebido de Beltrano;1.234,50;1.234,50",
  ];
  const expected = [
    { date: "2026-10-01 08:00:00.000Z", description: "Pix recebido de Beltrano", amount: 1234.5, balance: 1234.5 },
    { date: "2026-10-02 09:30:00.000Z", description: "Pix enviado para Fulano", amount: -34.5, balance: 1200 },
  ];
  assert.deepEqual(parseStatementCsv(`\uFEFF${csv(...lines)}`), expected);
  assert.deepEqual(parseStatementCsv(csv(...lines.reverse(), "")), expected);
});

test("refuses a statement with a missing or changed row", () => {
  const good = "01/10/2026;08:00:00;A;10,00;10,00";
  assert.throws(() => parseStatementCsv(csv(good, "02/10/2026;08:00:00;B;-3,00;6,00")), /saldo não fecha/);
  assert.throws(() => parseStatementCsv(csv(good, "02/10/2026;08:00:00;B;-3,00;sete")), /Linha 3/);
  assert.throws(() => parseStatementCsv(csv(good, "02/10/2026;8h;B;-3,00;7,00")), /Linha 3/);
  assert.throws(() => parseStatementCsv("Data;Valor\n01/10/2026;1,00"), /sem as colunas/);
  assert.throws(() => parseStatementCsv(HEADER), /Nenhum lançamento/);
});

test("reads the first table of the broker's sheet, up to its first empty row", () => {
  const head = ["Liquidação", null, "Lançamento", "Valor (R$)", "Saldo (R$)"];
  const sheet = [
    ["Extrato"],
    head,
    [46297, null, "COMPRA  CDB", -40.004, 60],
    [46296, null, "TED RECEBIDA", 100, 100],
    [null, null, null, null, null],
    [46400, null, "FUTURO", 1, 1],
  ];
  assert.deepEqual(parseBrokerRows(sheet), [
    { date: "2026-10-01 12:00:00.000Z", description: "TED RECEBIDA", amount: 100, balance: 100 },
    { date: "2026-10-02 12:00:00.000Z", description: "COMPRA CDB", amount: -40, balance: 60 },
  ]);
  assert.throws(() => parseBrokerRows([["Data", "Valor"]]), /sem as colunas/);
  assert.throws(() => parseBrokerRows([head, ["01/10/2026", null, "A", 1, 1]]), /Lançamento 1/);
  assert.throws(() => parseBrokerRows([head]), /Nenhum lançamento/);
});

test("the description tells the category, water before power", () => {
  const expected: Record<string, string> = {
    "Pagamento efetuado COPASA": "Água",
    "Pix enviado para CIA SANEAMENTO ENERGIA": "Água",
    "CEMIG DISTRIBUICAO": "Luz",
    GASMIG: "Contas da casa",
    "Pix enviado para AUTO POSTO X": "Combustível",
    "PAGAMENTO DE FATURA": "Cartão",
    "Saque - TERMINAL": "Saque",
    "Transferência para conta investimento": "Investimentos",
  };
  for (const [description, category] of Object.entries(expected)) {
    assert.equal(accountCategoryOf(bank("2026-10-01", description, -1), new Map()), category, description);
  }
  assert.equal(accountCategoryOf(bank("2026-10-01", "Rendimento automático", 1), new Map()), "Rendimento");
  for (const name of ["Água", "Luz", "Contas da casa"]) assert.ok(accountCategoryOptions("out", []).includes(name));
});

test("a rule is per direction and exact spelling, and a correction wins over it", () => {
  const sent = bank("2026-10-01", "Pix enviado para Padaria Sol Ltda", -1);
  assert.equal(partyKey(sent), "out:PADARIA SOL LTDA");
  const rules = new Map([["out:PADARIA SOL LTDA", "Restaurantes"]]);
  assert.equal(accountCategoryOf(sent, rules), "Restaurantes");
  assert.equal(accountCategoryOf({ ...sent, category: "Outros" }, rules), "Outros");
  assert.equal(accountCategoryOf(bank("2026-10-01", "Pix enviado para Padaria Sol", -1), rules), "Mercado");
  assert.equal(accountCategoryOf(bank("2026-10-01", "Pix recebido de Padaria Sol Ltda", 1), rules), "Não identificado");
});

test("moving money is neither income nor spending, and a returned Pix undoes its side", () => {
  const summary = accountSummary(
    [
      bank("2026-10-01", "Pix recebido de Beltrano", 1000),
      bank("2026-10-02", "Pix enviado para Fulano", -300),
      bank("2026-10-03", "Pix devolvido de Fulano", 100),
      bank("2026-10-04", "Transferência para conta investimento", -500),
      bank("2026-10-05", "Resgate conta investimento", 200),
    ],
    new Map(),
  );
  assert.deepEqual([summary.income, summary.spending], [1000, 200]);
  assert.deepEqual(summary.investments, { sent: 500, redeemed: 200, net: 300 });
});

test("the top recipients join spellings, net of what came back", () => {
  const top = topRecipients(
    [
      bank("2026-10-01", "Pix enviado para Oficina Sol Ltda", -10),
      bank("2026-10-03", "OFICINA SOL", -20),
      bank("2026-10-04", "Pix devolvido de Oficina Sol S.A.", 5),
      bank("2026-10-05", "OFICINA SOL NORTE", -1),
    ],
    new Map(),
  );
  assert.deepEqual(
    top.map((p) => [p.name, p.total, p.transactions.length]),
    [["Oficina Sol S.A.", 25, 3], ["OFICINA SOL NORTE", 1, 1]],
  );
});

test("balances: end of the period, at a moment, and the jumps between statements", () => {
  const rows = [
    bank("2026-10-01 08:00", "A", 100, { balance: 100 }),
    bank("2026-10-01 18:00", "B", -30, { balance: 70 }),
    bank("2026-11-05 09:00", "C", -10, { balance: 40 }),
  ];
  assert.deepEqual(closingBalances(rows, 10).map((b) => b.balance), [70, 40]);
  assert.deepEqual(closingBalances(rows, 7), [{ period: "2026-10", balance: 70 }, { period: "2026-11", balance: 40 }]);
  assert.equal(balanceAt(rows, "2026-10-01 12:00:00.000Z")?.balance, 100);
  assert.equal(balanceAt(rows, "2026-09-30 12:00:00.000Z"), undefined);
  assert.deepEqual(statementGaps(rows), [{ from: rows[1].date, to: rows[2].date, amount: -20 }]);
});

const start = bank("2026-10-01", "A", -1);
const payment = (date: string, amount: number) => bank(date, "PAGAMENTO DE FATURA", -amount);
const bills = (payments: ReturnType<typeof bank>[], ...invoices: [month: string, total: number, elsewhere?: boolean][]) => {
  const result = matchCardBills([start, ...payments], invoices.map(([month, total, elsewhere]) => ({ month, total, elsewhere })));
  return { bills: result.bills.map((b) => [b.month, b.paid, b.paidAt.slice(0, 10)]), unmatched: result.unmatched.length };
};

test("a card payment goes to the invoice of its amount, then to the nearest one", () => {
  assert.deepEqual(bills([payment("2026-12-20", 100)], ["2026-11", 100], ["2027-01", 90]), {
    bills: [["2026-11", 100, "2026-12-20"], ["2027-01", 0, ""]],
    unmatched: 0,
  });
  assert.deepEqual(bills([payment("2026-12-20", 40), payment("2026-12-21", 60)], ["2027-01", 100]), {
    bills: [["2027-01", 100, "2026-12-21"]],
    unmatched: 0,
  });
  assert.deepEqual(bills([payment("2026-12-20", 40)], ["2026-11", 100]), { bills: [["2026-11", 0, ""]], unmatched: 1 });
});

test("an invoice paid elsewhere only takes a payment of its exact amount", () => {
  assert.deepEqual(bills([payment("2026-12-20", 100)], ["2027-01", 100, true]).bills, [["2027-01", 100, "2026-12-20"]]);
  assert.deepEqual(bills([payment("2026-12-20", 40)], ["2027-01", 100, true]), {
    bills: [["2027-01", 0, ""]],
    unmatched: 1,
  });
  assert.deepEqual(bills([payment("2026-12-20", 40)], ["2026-12", 100], ["2027-01", 100, true]).bills, [
    ["2026-12", 40, "2026-12-20"],
    ["2027-01", 0, ""],
  ]);
});

test("an invoice older than the statement is left out", () => {
  assert.deepEqual(bills([], ["2026-09", 100], ["2026-10", 100]).bills, [["2026-10", 0, ""]]);
});

test("a distribution pairs with the transfer of its net amount, up to 5 days apart", () => {
  const received = [bank("2026-10-10", "Pix recebido de Empresa", 54_000), bank("2026-10-26", "Pix recebido de Empresa", 700)];
  const statement = [start, ...received, bank("2026-10-31", "Z", -1)];
  const profits = [
    { month: "2026-10-05 12:00:00.000Z", amount: 60_000, irrf: 6000 },
    { month: "2026-10-20 12:00:00.000Z", amount: 700 },
    { month: "2026-11-20 12:00:00.000Z", amount: 900 }, // after the statement
  ];
  assert.deepEqual(
    matchProfits(statement, received, profits).map((p) => [p.date.slice(0, 10), p.registered, p.received]),
    [["2026-10-10", 54_000, 54_000], ["2026-10-20", 700, 0], ["2026-10-26", 0, 700]],
  );
});

test("whoever sent exactly a registered distribution on its day pays profits, unless a rule says otherwise", () => {
  const transactions = [bank("2026-10-05", "Pix recebido de Empresa", 700), bank("2026-10-09", "Pix recebido de Fulano", 700)];
  const profits = [{ month: "2026-10-05 12:00:00.000Z", amount: 700 }];
  assert.deepEqual([...accountRuleMap(transactions, [], profits)], [["in:EMPRESA", "Distribuição de lucros"]]);
  const rule = { id: "1", party: "in:EMPRESA", category: "Renda" };
  assert.deepEqual([...accountRuleMap(transactions, [rule], profits)], [["in:EMPRESA", "Renda"]]);
});

test("transfers pair with the broker up to 3 days apart, and say nothing beyond its statement", () => {
  const sent = [bank("2026-10-05", "X", -100), bank("2026-10-12", "X", -200), bank("2026-11-20", "X", -300)];
  const broker = [
    bank("2026-10-01", "TED RECEBIDA", 1),
    bank("2026-10-08", "TED RECEBIDA", 100),
    bank("2026-10-16", "TED RECEBIDA", 200),
  ];
  assert.deepEqual(
    matchTransfers(sent, [bank("2026-10-05", "X", -1), ...sent], broker).map((t) => [t.date.slice(0, 10), t.amount, t.status]),
    [
      ["2026-10-05", -100, "ok"],
      ["2026-10-12", -200, "not-in-broker"],
      ["2026-10-16", -200, "not-in-bank"],
      ["2026-11-20", -300, "unknown"],
    ],
  );
});

test("the broker's movements split into received, applied and earned", () => {
  const { received, applied, earnings } = brokerSummary([
    bank("2026-10-01", "TED RECEBIDA", 1000),
    bank("2026-10-02", "COMPRA CDB", -600),
    bank("2026-10-03", "RESGATE CDB", 100),
    bank("2026-10-04", "RENDIMENTO ABCD11", 7),
  ]);
  assert.deepEqual({ received, applied, earnings }, { received: 1000, applied: 500, earnings: 7 });
});

test("a personal distribution of the company is not expected here, nor tells who pays profits", () => {
  const profits = [{ month: "2025-10-01 12:00:00.000Z", amount: 700, notes: "Gastos pessoais" }];
  const statement = [bank("2025-10-01", "PIX RECEBIDO Fulano", 700), bank("2025-10-31", "Z", -1)];
  assert.deepEqual(matchProfits(statement, [], profits), []);
  assert.equal(accountRuleMap(statement, [], profits).size, 0);
});

test("the typed balance is compared with the statement of that moment", () => {
  const statement = [
    bank("2026-10-01 08:00", "A", 100, { balance: 100.1 }),
    bank("2026-10-02 08:00", "B", -30, { balance: 70.1 }),
    bank("2026-10-03 08:00", "C", 5, { balance: 75.1 }),
  ];
  const check = (day: string, account_balance: number) => {
    const { statement: at, difference, reached } = balanceCheck(statement, {
      account_balance,
      account_balance_at: `${day}:00.000Z`,
    });
    return [at?.description, difference, reached];
  };
  assert.deepEqual(check("2026-10-02 12:00", 70.1), ["B", 0, true]);
  assert.deepEqual(check("2026-10-02 12:00", 70.3), ["B", 0.2, true]);
  assert.deepEqual(check("2026-10-04 12:00", 60.1), ["C", -15, false]); // nothing later imported yet
  assert.deepEqual(check("2026-10-03 08:00", 75.1), ["C", 0, false]);
  assert.deepEqual(check("2026-10-03 07:00", 60.1), ["B", -10, false]); // typed on the last day imported
  assert.deepEqual(check("2026-09-30 12:00", 50), [undefined, 0, true]); // typed before the statement starts
  assert.deepEqual(check("2026-10-02 12:00", 0), ["B", -70.1, true]); // a typed zero counts
});

test("with no typed balance there is nothing to compare", () => {
  const last = bank("2026-10-01", "A", 100, { balance: 100 });
  const nothing = { at: "", typed: 0, statement: last, difference: 0, reached: false };
  assert.deepEqual(balanceCheck([last]), nothing);
  assert.deepEqual(balanceCheck([last], { account_balance: 0, account_balance_at: "" }), nothing);
  assert.equal(balanceCheck([], { account_balance: 9, account_balance_at: "2026-10-01 10:00:00.000Z" }).difference, 0);
});

test("unidentified is what nobody named, not what was left so by hand", () => {
  const t = bank("2026-10-01", "Pix enviado para Fulano", -10);
  const none = new Map<string, string>();
  assert.ok(accountUnidentified(t, none));
  assert.ok(accountUnidentified(bank("2026-10-01", "Pix recebido de Fulano", 10), none));
  assert.ok(!accountUnidentified(bank("2026-10-01", "Saque", -10), none));
  assert.ok(!accountUnidentified({ ...t, category: "Não identificado" }, none));
  assert.ok(!accountUnidentified(t, new Map([[partyKey(t), "Não identificado"]])));
  assert.ok(!accountUnidentified(t, new Map([[partyKey(t), "Mercado"]])));
});
