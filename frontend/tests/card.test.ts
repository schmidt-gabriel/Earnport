import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CARD_EXAMPLE,
  addMonths,
  barParts,
  categoryOf,
  categoryOptions,
  inferCategory,
  installmentForecast,
  invoiceSummary,
  merchantKey,
  monthFromFilename,
  openInstallments,
  parseCardCsv,
  payeeOf,
  projection,
  purchaseUnidentified,
  samePurchase,
  topMerchants,
} from "../src/lib/card";
import { purchase } from "./helpers";

const HEADER = "Data;Estabelecimento;Portador;Valor;Parcela";
const csv = (...lines: string[]) => [HEADER, ...lines].join("\n");

test("the import shows what it accepts", () => {
  assert.deepEqual(parseCardCsv(CARD_EXAMPLE), [
    { date: "2026-03-05", merchant: "PADARIA SOL", holder: "FULANO", amount: 35.9, installment: 0, installments: 0 },
    { date: "2026-03-06", merchant: "LOJA LUA", holder: "FULANO", amount: 120, installment: 2, installments: 6 },
  ]);
});

test("reads the invoice, without the payment of the previous one", () => {
  const rows = parseCardCsv(
    `\uFEFF${csv(
      '01/10/2026;"LOJA A";FULANO;R$ 1.234,50;2 de 3',
      "02/10/2026;LOJA B;FULANO;R$ -10,00;-",
      "03/10/2026;Pagamento de fatura;FULANO;R$ -900,00;-",
      "",
    )}`,
  );
  assert.deepEqual(rows, [
    { date: "2026-10-01", merchant: "LOJA A", holder: "FULANO", amount: 1234.5, installment: 2, installments: 3 },
    { date: "2026-10-02", merchant: "LOJA B", holder: "FULANO", amount: -10, installment: 0, installments: 0 },
  ]);
});

test("refuses a file it cannot read in full", () => {
  assert.throws(() => parseCardCsv("a;b\n1;2"), /sem as colunas/);
  assert.throws(() => parseCardCsv(csv("01/10/2026;LOJA A;X;10,00;-", "02/10/2026;LOJA B;X;abc;-")), /Linha 3/);
  assert.throws(() => parseCardCsv(csv("2026-10-01;LOJA A;X;10,00;-")), /Linha 2/);
  assert.throws(() => parseCardCsv(HEADER), /Nenhuma compra/);
});

test("the month comes from the file name", () => {
  assert.equal(monthFromFilename("Fatura2027-01-01 (1).csv"), "2027-01");
  assert.equal(monthFromFilename("Fatura2027-13-01.csv"), "");
  assert.equal(monthFromFilename("fatura.csv"), "");
});

test("categories come from the purchase, then the merchant's rule, then the name", () => {
  const rules = new Map([[merchantKey("Loja  Açaí"), "Mercado"]]);
  assert.equal(categoryOf(purchase("LOJA ACAI", 1, { category: "Outros" }), rules), "Outros");
  assert.equal(categoryOf(purchase("LOJA ACAI", 1), rules), "Mercado");
  assert.equal(categoryOf(purchase("LOJA ACAI LTDA", 1), rules), "Não identificado");
});

test("the name tells the category, the first match winning", () => {
  const expected: Record<string, string> = {
    "POSTO CENTRAL": "Combustível",
    "SHELL BOX": "Combustível",
    "BR 040": "Carro",
    "PNEUS X": "Carro",
    "DROGARIA IPIRANGA": "Farmácia e beleza",
    "AMAZON PRIME": "Assinaturas",
    "SHOPEE *CASADASTINTAS": "Compras",
    "IMPOSTO X": "Não identificado",
    MICHELLE: "Não identificado",
  };
  for (const [name, category] of Object.entries(expected)) assert.equal(inferCategory(name), category, name);
  assert.deepEqual(categoryOptions(["Pets"]).slice(-2), ["Outros", "Não identificado"]);
  assert.ok(categoryOptions(["Pets"]).includes("Pets"));
});

const key = (name: string) => payeeOf(name).key;

test("the spellings of one company share a key", () => {
  const same = [
    ["Padaria Sol", "PADARIA SOL LTDA", "Padaria Sol S.A.", "Padaria Sol S/A", "PADARIA SOL S A", "Padaria Sol Ltda - ME"],
    ["ABC    *LOJA", "ABC*LOJA"],
    ["Açaí", "ACAI"],
    ["COPASA MG", "Companhia de Saneamento de Minas Gerais Copasa Mg"],
    ["CEMIG", "Cemig Distribuição S.A"],
    ["LIGHT S.A.", "Light Servicos de Eletricidade S/A"],
  ];
  for (const names of same) assert.equal(new Set(names.map(key)).size, 1, names.join(" | "));
  assert.equal(payeeOf("COPASA MG").name, "Copasa");
  assert.equal(payeeOf("Padaria Sol Ltda").name, "Padaria Sol Ltda");
});

test("similar names stay apart, and none becomes empty", () => {
  const apart = ["CASA FLOR", "CASA FLOR PISCINAS LTDA", "CASA AZUL", "LOJA", "LOJA12", "LOJA34", "ABC*LOJ", "ABC*LOJA", "PADARIA SOL S.A. FILIAL", "PADARIA SOL", "SANEAMENTO X", "SANEAMENTO Y", "LIGHT STORE"];
  assert.equal(new Set(apart.map(key)).size, apart.length);
  for (const name of ["LTDA", "S.A.", "ME", "S A LTDA", "***"]) assert.ok(key(name), name);
});

test("the top merchants join spellings, net of refunds, under the latest one", () => {
  const top = topMerchants(
    [
      purchase("ABC    *LOJA", 10, { date: "2026-10-09" }),
      purchase("ABC*LOJA", 25, { date: "2026-10-02" }),
      purchase("ABC*LOJA", -5, { date: "2026-10-03" }),
      purchase("DEVOLVIDA", -8),
    ],
    new Map(),
  );
  assert.deepEqual(top.map((m) => [m.name, m.total, m.transactions.length]), [["ABC    *LOJA", 30, 3]]);
});

test("a purchase is recognized on its other installments", () => {
  const first = purchase("Loja A", 33.34, { installment: 1, installments: 3 });
  assert.ok(samePurchase(first, purchase("LOJA  A", 33.33, { installment: 2, installments: 3 })));
  assert.ok(!samePurchase(first, purchase("Loja A", 33.46, { installment: 2, installments: 3 })));
  assert.ok(!samePurchase(first, purchase("Loja A", 33.34, { installment: 1, installments: 4 })));
  assert.ok(!samePurchase(first, purchase("Loja A", 33.34, { installment: 2, installments: 3, date: "2026-10-02" })));
});

const INVOICE = [
  purchase("LOJA A", 50, { installment: 2, installments: 4 }),
  purchase("LOJA B", 20, { installment: 1, installments: 2 }),
  purchase("LOJA C", 30, { installment: 3, installments: 3 }),
  purchase("SUPERMERCADO", 100),
];

test("installments fall on the next invoices until they end", () => {
  assert.deepEqual(installmentForecast("2026-12", INVOICE), [
    { month: "2027-01", amount: 70 },
    { month: "2027-02", amount: 50 },
  ]);
  assert.deepEqual(
    openInstallments("2026-12", INVOICE).map((i) => [i.merchant, i.left, i.lastMonth, i.amount]),
    [["LOJA A", 2, "2027-02", 100], ["LOJA B", 1, "2027-01", 20]],
  );
  assert.equal(addMonths("2027-01", -13), "2025-12");
  assert.equal(addMonths("2027-11", 3), "2028-02");
});

test("the invoice splits into cash and installments", () => {
  const { total, cash, installments, upcoming } = invoiceSummary(INVOICE, new Map());
  assert.deepEqual({ total, cash, installments, upcoming }, { total: 200, cash: 100, installments: 100, upcoming: 120 });
  assert.deepEqual(barParts({ cash: -30, installments: 100 }), { cash: 0, installments: 70 });
  assert.deepEqual(barParts({ cash: 10, installments: -4 }), { cash: 6, installments: 0 });
});

test("the next invoices are the installments plus the average cash of the last 3, refunds out", () => {
  const cash = (month: string, amount: number) => ({ month, transactions: [purchase("SUPERMERCADO", amount)] });
  const last = { month: "2026-12", transactions: [...INVOICE, purchase("SUPERMERCADO", -40)] };
  const next = projection([cash("2026-09", 9999), cash("2026-10", 50), cash("2026-11", 150), last]);
  assert.equal(next.invoices, 3);
  assert.deepEqual(next.months.slice(0, 3), [
    { month: "2027-01", installments: 70, cash: 100 },
    { month: "2027-02", installments: 50, cash: 100 },
    { month: "2027-03", installments: 0, cash: 100 },
  ]);
  assert.deepEqual(projection([]).months, []);
});

test("unidentified is what nobody named, not what was left so by hand", () => {
  const p = purchase("XYZ 123", 10);
  const none = new Map<string, string>();
  assert.ok(purchaseUnidentified(p, none));
  assert.ok(!purchaseUnidentified(purchase("PADARIA X", 10), none));
  assert.ok(!purchaseUnidentified({ ...p, category: "Não identificado" }, none));
  assert.ok(!purchaseUnidentified(p, new Map([[merchantKey("XYZ 123"), "Não identificado"]])));
});
