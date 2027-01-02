import assert from "node:assert/strict";
import { test } from "node:test";
import type { BrokerTransaction } from "../src/lib/account";
import type { CompanyTransaction } from "../src/lib/companyAccount";
import type { Investment } from "../src/lib/invest";
import { companyPending, personalPending, type CompanyData, type PendingItem, type PersonalData } from "../src/lib/pending";
import type { Expense } from "../src/lib/types";
import { LONG_AFTER, bank, importedAt, purchase } from "./helpers";

const TODAY = "2026-10-15";

const company = (more: Partial<CompanyData> = {}) =>
  companyPending(
    { transactions: [], rules: [], imports: [], expenses: [], profits: [], platforms: [], services: [], taxes: [], ...more },
    TODAY,
  );
const personal = (more: Partial<PersonalData> = {}, today = TODAY) =>
  personalPending(
    {
      transactions: [], rules: [], profits: [], invoices: [], purchases: [], cardRules: [], settings: [],
      broker: [], investments: [], fiis: [], ...more,
    },
    today,
  );
const lines = (items: PendingItem[]) => items.map((i) => [i.page, i.kind, i.label, i.detail, i.amount]);
const only = (items: PendingItem[], kind: string) => items.filter((i) => i.kind === kind);

const row = (id: string, date: string, description: string, amount: number, more: Partial<CompanyTransaction> = {}) =>
  ({ id, date: `${date} 12:00:00.000Z`, position: 0, created: LONG_AFTER, description, amount, ...more });
const expense = (id: string, date: string, more: Partial<Expense> = {}): Expense =>
  ({ id, date: `${date} 12:00:00.000Z`, category: "Outros", amount: 10, ...more });

test("nothing stored is nothing pending", () => {
  assert.deepEqual(company(), []);
  assert.deepEqual(personal(), []);
});

test("the company statement tells what does not match, whatever the year", () => {
  const items = company({
    transactions: [
      row("old", "2025-09-10", "Pix enviado - Fulano", -30),
      row("bill", "2026-09-10", "Boleto pago - Energia Lua", -206),
      row("back", "2026-09-20", "Pix enviado - Marcado", -5, { link: "none" }),
      row("last", "2026-10-14", "Pix recebido - Plataforma", 100),
    ],
    platforms: [{ id: "p", name: "Exemplo" }],
    imports: [
      { id: "i", platform: "p", amount_usd: 20, convert_day: "2026-10-14 12:00:00.000Z", rate: 5, amount_brl: 100 },
      { id: "j", platform: "p", amount_usd: 20, convert_day: "2026-08-14 12:00:00.000Z", rate: 5, amount_brl: 101 },
    ],
    expenses: [
      expense("e", "2026-09-09", { payee: "Energia Lua", amount: 200 }),
      expense("f", "2026-09-09", { payee: "Hotel", amount: 90 }),
      expense("g", "2026-09-09", { payee: "Passagem", amount: 80, paid_elsewhere: true }),
    ],
  });
  assert.deepEqual(lines(items).filter(([, kind]) => kind !== "Falta importar"), [
    ["/pj/conta", "Sem registro", "Fulano", "10/09/2025", -30],
    ["/pj/conta", "Diferença", "Energia Lua", "10/09/2026", -6],
    ["/pj/conta", "Fora do extrato", "Nota Exemplo", "Notas Fiscais · 14/08/2026", 101],
    ["/pj/conta", "Fora do extrato", "Hotel", "Despesas · 09/09/2026", -90],
  ]);
  assert.equal(only(items, "Sem registro")[0].to, "/pj/conta?p=2025-09&t=old");
  assert.equal(only(items, "Fora do extrato")[1].to, "/pj/conta?p=2026-09&t=expenses%3Af");
  // From Oct 2025 to Aug 2026.
  assert.equal(only(items, "Falta importar").length, 11);
  assert.equal(only(items, "Falta importar")[0].label, "Extrato de outubro/2025 não importado");
});

test("personal expenses wait for their distribution before 2026 only", () => {
  const rules = [{ id: "r", party: "out:LOJA", mark: "personal" as const }];
  const transactions = [row("a", "2025-12-05", "Pix enviado - Loja", -40), row("b", "2026-01-05", "Pix enviado - Loja", -50)];
  const months = (profits: CompanyData["profits"]) =>
    company({ transactions, rules, profits }).filter((i) => i.kind.endsWith("distribuição"));
  assert.deepEqual(lines(months([])), [["/pj/conta", "Adicionar distribuição", "Dezembro/2025", "1 lançamento", 40]]);
  const registered = (amount: number) => [{ id: "d", month: "2025-12-01 12:00:00.000Z", amount, notes: "Gastos pessoais" }];
  assert.deepEqual(months(registered(30)).map((i) => i.kind), ["Atualizar distribuição"]);
  assert.deepEqual(months(registered(40)), []);
});

test("only what is overdue and unpaid, once per bill", () => {
  const service = (id: string, name: string, exp_day: number, default_amount = 100) =>
    ({ id, name, exp_day, default_amount, created: importedAt("2026-10-01 12:00") });
  const items = company({
    services: [service("s1", "Aluguel", 5), service("s2", "Internet", 9, 0), service("s3", "Contador", 15), service("s4", "Curso", 2)],
    expenses: [
      expense("same", "2026-10-06", { payee: "aluguel", amount: 1500, scheduled: true }),
      expense("old", "2025-03-06", { payee: "Taxa", scheduled: true, currency: "USD" }),
      expense("paid", "2026-03-06", { scheduled: true, paid: true }),
      expense("today", TODAY, { scheduled: true }),
      expense("course", "2026-10-02", { payee: "Curso" }),
    ],
  });
  assert.deepEqual(lines(items), [
    ["/pj/despesas", "Atrasada", "Taxa", "06/03/2025", 10],
    ["/pj/despesas", "Atrasada", "aluguel", "06/10/2026", 1500],
    ["/pj/despesas", "Atrasada", "Internet", "09/10/2026", undefined],
  ]);
  assert.deepEqual(items.map((i) => i.usd), [true, false, false]);
  assert.equal(items[2].to, "/pj/despesas?p=2026-10&t=s2");
});

test("a service stays, a line per month, until each one is settled", () => {
  const service = { id: "s", name: "Aluguel", exp_day: 31, default_amount: 100, created: importedAt("2026-07-20 12:00") };
  const run = (expenses: Expense[] = [], more: object = {}) =>
    company({ services: [{ ...service, ...more }], expenses }).map((i) => [i.detail, i.to]);
  assert.deepEqual(run(), [
    ["31/07/2026", "/pj/despesas?p=2026-07&t=s"],
    ["31/08/2026", "/pj/despesas?p=2026-08&t=s"],
    ["30/09/2026", "/pj/despesas?p=2026-09&t=s"], // the last day of the month
  ]);
  assert.equal(new Set(company({ services: [service] }).map((i) => i.key)).size, 3);
  // Neither an older expense nor an unknown date brings up older months.
  assert.equal(run([expense("e", "2026-03-31", { payee: "Aluguel" })]).length, 3);
  assert.deepEqual(run([], { created: undefined, exp_day: 5 }), [["05/10/2026", "/pj/despesas?p=2026-10&t=s"]]);
  assert.deepEqual(run([expense("e", "2026-08-02", { payee: "ALUGUEL" })]).map(([day]) => day), ["31/07/2026", "30/09/2026"]);
  // The bill of the month stands for the service, late or not due yet.
  assert.deepEqual(run([expense("e", "2026-08-02", { payee: "Aluguel", scheduled: true })]).map(([, to]) => to), [
    "/pj/despesas?p=2026-07&t=s", "/pj/despesas?p=2026-08&t=e", "/pj/despesas?p=2026-09&t=s",
  ]);
  const later = expense("e", "2026-10-28", { payee: "Aluguel", scheduled: true });
  assert.deepEqual(run([later], { exp_day: 5, created: importedAt("2026-10-01 12:00") }), []);
});

test("an IRRF off the rule tells by how much", () => {
  const items = company({
    profits: [
      { id: "d", month: "2026-05-10 12:00:00.000Z", amount: 60_000, irrf: 5000 },
      { id: "ok", month: "2026-06-10 12:00:00.000Z", amount: 60_000, irrf: 6000 },
    ],
  });
  assert.deepEqual(lines(items).filter(([page]) => page === "/pj/lucros"), [
    ["/pj/lucros", "IRRF fora da regra", "Distribuição de lucros", "10/05/2026", -1000],
  ]);
});

test("a DARF past due without a payment, and a quarter that no longer agrees with its invoices", () => {
  const quarter = (quarter: number, more: object = {}) =>
    ({ id: `q${quarter}`, year: 2026, quarter, revenue: 1000, irpj: 24, irpj_adicional: 0, csll: 28.8, locked: true, ...more });
  const invoice = (id: string, day: string, amount_brl: number) =>
    ({ id, platform: "p", amount_usd: 200, convert_day: `${day} 12:00:00.000Z`, rate: 5, amount_brl });
  const items = company({
    taxes: [quarter(1), quarter(2, { locked: false })],
    imports: [invoice("a", "2026-02-10", 1000), invoice("b", "2026-03-10", 230.5), invoice("c", "2026-05-10", 1000)],
    expenses: [
      expense("e", "2026-04-29", { payee: "DARF IRPJ", category: "Imposto", amount: 25.1 }),
      expense("f", "2026-07-30", { payee: "DARF", category: "Imposto", amount: 60 }),
    ],
    profits: [{ id: "d", month: "2026-08-10 12:00:00.000Z", amount: 60_000, irrf: 6000 }],
  });
  assert.deepEqual(lines(items), [
    ["/pj/impostos", "Sem pagamento", "CSLL T1 de 2026", "Venceu em 30/04/2026", 28.8],
    ["/pj/impostos", "Sem pagamento", "IRRF Agosto/2026", "Venceu em 18/09/2026", 6000],
    ["/pj/impostos", "Receita mudou", "T1 de 2026", "Confira a nota ou destrave e trave de novo", 230.5],
    ["/pj/impostos", "Destravado", "T2 de 2026", "Trave de novo", undefined],
  ]);
  assert.equal(items[0].to, "/pj/impostos?p=2026&t=darf%3A2026-1%3ACSLL");
  // Red on the page: past the day to pay. The rest is only to check.
  assert.deepEqual(items.map((i) => !!i.late), [true, true, false, false]);
});

// Balances that follow, so only the test at hand has something to say.
const statement = (...rows: [date: string, description: string, amount: number, more?: object][]) => {
  let balance = 1000;
  return rows.map(([date, description, amount, more], i) =>
    bank(date, description, amount, { id: `t${i}`, balance: (balance += amount), ...more }));
};
const noImport = (items: PendingItem[]) => items.filter((i) => i.kind !== "Falta importar");

test("what nobody identified is one line per name, opening the latest", () => {
  const transactions = statement(
    ["2026-09-01", "Pix enviado para Fulano", -10],
    ["2026-09-02", "Pix recebido de Fulano", 7],
    ["2026-10-01", "Pix enviado para Fulano", -15.1],
    ["2026-10-02", "Pix enviado para Beltrano", -3, { category: "Não identificado" }],
  );
  const items = personal({ transactions });
  assert.deepEqual(lines(items), [
    ["/pf/conta", "Não identificado", "Fulano", "2 lançamentos", -25.1],
    ["/pf/conta", "Não identificado", "Fulano", "02/09/2026", 7],
  ]);
  assert.deepEqual(items.map((i) => i.to), ["/pf/conta?p=2026-10&t=t2", "/pf/conta?p=2026-09&t=t1"]);
  const rules = [{ id: "r", party: "out:FULANO", category: "Não identificado" }];
  assert.equal(personal({ transactions, rules }).length, 1);
});

test("the card groups by store and opens its latest invoice", () => {
  const invoices = [{ id: "sep", month: "2026-09" }, { id: "oct", month: "2026-10" }];
  const purchases = [
    purchase("Xyz 1", 30, { id: "b", invoice: "oct", date: "2026-08-20" }),
    purchase("Xyz 1", 20, { id: "a", invoice: "sep", date: "2026-08-20" }),
    purchase("Padaria", 5, { invoice: "sep" }),
    purchase("Abc", 5, { invoice: "sep", category: "Não identificado" }),
    purchase("Zzz", 5, { invoice: "oct" }),
  ];
  const cardRules = [{ id: "r", merchant: "ZZZ", category: "Não identificado" }];
  const items = personal({ invoices, purchases, cardRules });
  assert.deepEqual(lines(items), [["/pf/cartao", "Não identificado", "Xyz 1", "2 lançamentos", 50]]);
  assert.equal(items[0].to, "/pf/cartao?p=2026-10&t=b");
});

test("months to import leave out the one running and what the bank no longer has", () => {
  const transactions = statement(["2026-05-10", "Saque", -1], ["2026-07-10", "Saque", -1], ["2026-09-10", "Saque", -1, { created: importedAt("2026-09-12 10:00") }]);
  assert.deepEqual(lines(personal({ transactions })), [
    ["/pf/conta", "Falta importar", "Extrato de agosto não importado", "Prazo para baixar: 30/10", undefined],
    ["/pf/conta", "Falta importar", "Extrato de setembro só até 10/09", "Prazo para baixar: 09/12", undefined],
  ]);
  assert.equal(personal({ transactions })[0].to, "/pf/conta?new=1");
});

test("an invoice to import is of Cartão, after what Conta has", () => {
  const transactions = statement(["2026-10-01", "Pix enviado para Fulano", -5]);
  const invoices = [{ id: "aug", month: "2026-08" }, { id: "oct", month: "2026-10" }];
  const purchases = [purchase("Loja", 1, { invoice: "aug", category: "Casa" }), purchase("Loja", 1, { invoice: "oct", category: "Casa" })];
  const items = personal({ transactions, invoices, purchases }).filter((i) => i.kind !== "Sem pagamento no extrato");
  assert.deepEqual(lines(items).map((l) => l.slice(0, 3)), [
    ["/pf/conta", "Não identificado", "Fulano"],
    ["/pf/cartao", "Falta importar", "Fatura de setembro não importada"],
  ]);
  assert.equal(items[1].to, "/pf/cartao?new=1");
});

test("a jump in the balance is told on the page of its statement", () => {
  const transactions = statement(["2026-10-01", "Saque", -1], ["2026-10-02", "Saque", -1]);
  transactions[1].balance += 50;
  assert.deepEqual(lines(personal({ transactions })), [
    ["/pf/conta", "Faltam lançamentos", "Entre 01/10/2026 e 02/10/2026", "", 50],
  ]);
});

test("money from the company without a distribution, not the other way round", () => {
  const transactions = statement(["2026-10-01", "Pix recebido de Empresa", 500], ["2026-10-09", "Pix recebido de Empresa", 70]);
  const profits = [
    { id: "d", month: "2026-10-01 12:00:00.000Z", amount: 500 },
    { id: "elsewhere", month: "2026-10-02 12:00:00.000Z", amount: 90 },
  ];
  assert.deepEqual(lines(personal({ transactions, profits })), [
    ["/pf/conta", "Sem registro no CNPJ", "Distribuição de lucros", "09/10/2026", 70],
  ]);
});

test("invoices against their payments", () => {
  const invoices = [
    { id: "sep", month: "2026-09" },
    { id: "oct", month: "2026-10" },
  ];
  const purchases = invoices.map((i) => purchase("Padaria", 100, { invoice: i.id }));
  const run = (last: string, more: object = {}, due = 10) =>
    noImport(personal({
      transactions: statement(["2026-08-31", "Pagamento de fatura", -90], [last, "Saque", -1]),
      invoices: invoices.map((i) => (i.id === "oct" ? { ...i, ...more } : i)),
      purchases,
      settings: [{ card_due_day: due }],
    }));
  assert.deepEqual(lines(run("2026-10-12")), [["/pf/conta", "Diferença", "Fatura Set/26", "Paga em 31/08/2026", -10]]);
  // The 10th is a Saturday, so it could be paid until Monday.
  assert.deepEqual(lines(run("2026-10-13"))[1], ["/pf/conta", "Sem pagamento no extrato", "Fatura Out/26", "", 100]);
  assert.equal(run("2026-10-13")[1].to, "/pf/conta?p=2026-10&t=bill%3A2026-10");
  assert.equal(run("2026-10-13", { paid_elsewhere: true }).length, 1);
  assert.equal(run("2026-10-13", {}, 0).length, 1); // with no due day, once the month is over

  // Due before the first day of the statement, which cannot tell.
  const from = (first: string) =>
    noImport(personal({ transactions: statement([first, "Saque", -1], ["2026-10-20", "Saque", -1]), invoices, purchases, settings: [{ card_due_day: 10 }] }))
      .map((i) => i.label);
  assert.deepEqual(from("2026-10-12"), ["Fatura Out/26"]);
  assert.deepEqual(from("2026-10-13"), []);

  const unknown = statement(["2026-10-10", "Pagamento de fatura", -70]);
  assert.deepEqual(lines(personal({ transactions: unknown })), [
    ["/pf/conta", "Fatura não importada", "Cartão", "Paga em 10/10/2026", 70],
  ]);
});

test("transfers that only one of the statements shows", () => {
  let idle = 0;
  const broker = ([["2026-10-01", "TED RECEBIDA", 40], ["2026-10-08", "TED RECEBIDA", 40], ["2026-10-08", "TED RECEBIDA", 40]] as const).map(
    ([date, description, amount], i): BrokerTransaction =>
      ({ id: `b${i}`, date: `${date} 12:00:00.000Z`, description, amount, balance: (idle += amount) }));
  const sent = "Transferência para conta investimento";
  const transactions = statement(["2026-10-01", sent, -40], ["2026-10-04", sent, -25], ["2026-10-09", "Saque", -1], ["2026-10-12", sent, -33]);
  const items = personal({ transactions, broker });
  assert.deepEqual(lines(items), [
    ["/pf/conta", "Não chegou na corretora", "Enviado", "04/10/2026", 25],
    ["/pf/conta", "Não está na conta", "Enviado", "08/10/2026", 40],
    ["/pf/conta", "Não está na conta", "Enviado", "08/10/2026", 40],
  ]); // nothing on the 12th, which the broker's statement does not reach
  assert.equal(new Set(items.map((i) => i.key)).size, 3);
});

test("assets against the broker, and the titles themselves", () => {
  const title = (id: string, more: Partial<Investment>): Investment =>
    ({ id, name: id, kind: "cdb", indexer: "cdi", rate_pct: 100, amount: 100, applied_at: "2026-10-01 12:00:00.000Z", ...more });
  const broker = [
    { id: "x", date: "2026-10-01 12:00:00.000Z", description: "COMPRA | CDB UM", amount: -90, balance: 0 },
    { id: "y", date: "2026-10-14 12:00:00.000Z", description: "OUTRO", amount: 0, balance: 0 },
  ];
  assert.deepEqual(lines(personal({ broker, investments: [title("CDB UM", {})] })), [
    ["/pf/conta-investimento", "Diferença", "CDB UM", "Renda Fixa · 01/10/2026", -10],
  ]);

  const investments = [
    title("past", { maturity: "2026-10-14 12:00:00.000Z" }),
    title("today", { maturity: `${TODAY} 12:00:00.000Z` }),
    title("undated", { applied_at: "" }),
    title("ipca", { indexer: "ipca" }),
    title("selic", { kind: "tesouro", indexer: "selic" }),
  ];
  assert.deepEqual(lines(personal({ investments })), [
    ["/pf/renda-fixa", "Vencido", "past", "14/10/2026 · Importe o extrato", 100],
    ["/pf/renda-fixa", "Sem data de aplicação", "undated", "", 100],
    ["/pf/renda-fixa", "Estimativa pendente", "Informe IPCA estimado", "1 título", undefined],
    ["/pf/tesouro", "Estimativa pendente", "Informe Selic estimada", "1 título", undefined],
  ]);
  // The statement goes on after the maturity: redeemed, with nothing left to estimate or import.
  const line = (id: string, day: string, description: string, amount: number, balance: number, link = "") =>
    ({ id, date: `${day} 12:00:00.000Z`, description, amount, balance, link });
  const matured = [title("CDB UM", { indexer: "ipca", applied_at: "2026-09-01 12:00:00.000Z", maturity: "2026-10-06 12:00:00.000Z" })];
  const start = line("a", "2026-10-01", "TED RECEBIDA", 5, 5);
  assert.deepEqual(lines(personal({ broker: [start, line("b", "2026-10-07", "CREDITO", 101, 106), line("c", "2026-10-08", "TED RECEBIDA", 1, 107)], investments: matured })), [
    ["/pf/conta-investimento", "De qual ativo?", "CREDITO", "07/10/2026", 101],
    ["/pf/conta-investimento", "Crédito não encontrado", "CDB UM", "06/10/2026", 100],
  ]);
  assert.deepEqual(personal({ broker: [start, line("b", "2026-10-07", "CREDITO", 101, 106, "CDB UM")], investments: matured }), []);

  const settings = [{ ipca_rate: 0, ipca_rate_set: true }];
  const [, , rate] = personal({ investments, settings });
  assert.deepEqual([rate.label, rate.to], ["Informe Selic estimada", "/pf/tesouro?t=selic"]);
});

test("a rate gone old is told once, and only while a title is estimated with it", () => {
  const title = (id: string, more: Partial<Investment>): Investment =>
    ({ id, name: id, kind: "cdb", indexer: "cdi", rate_pct: 100, amount: 100, applied_at: "2026-01-02 12:00:00.000Z", ...more });
  const day = (date: string) => `${date} 12:00:00.000Z`;
  const investments = [
    title("cdi", {}),
    title("cdi2", {}),
    title("fixed", { indexer: "fixed" }),
    title("tesouro", { kind: "tesouro", indexer: "ipca" }),
    title("past", { kind: "tesouro", indexer: "selic", maturity: day("2026-10-01") }),
  ];
  const old = (settings: PersonalData["settings"][number], titles = investments) =>
    only(personal({ investments: titles, settings: [settings] }), "Taxa antiga");
  const typed = {
    rates_mode: "manual", cdi_rate: 14.9, ipca_rate: 4.5, ipca_rate_set: true, selic_rate: 15, selic_rate_set: true,
    cdi_typed_at: day("2026-03-12"), ipca_typed_at: day("2026-07-16"), selic_typed_at: day("2026-03-12"),
  } as const;
  const items = old(typed);
  assert.deepEqual(lines(items), [
    ["/pf/renda-fixa", "Taxa antiga", "CDI de 14,90%", "Informada em 12/03/2026", undefined],
    ["/pf/tesouro", "Taxa antiga", "IPCA de 4,50%", "Informada em 16/07/2026", undefined],
  ]); // no title in force follows the Selic
  assert.deepEqual(items.map((i) => i.to), ["/config/taxas", "/config/taxas"]);
  assert.deepEqual(old({ ...typed, cdi_typed_at: day("2026-07-17"), ipca_typed_at: "" }), []); // 90 days, and not known
  assert.deepEqual(old(typed, []), []);

  // Neither a redeemed title nor one waiting for the statement uses a rate. A redemption untied does again.
  const line = (id: string, date: string, amount: number, balance: number, link: string) =>
    ({ id, date: day(date), description: "CREDITO", amount, balance, link });
  const cdis = [title("early", {}), title("waiting", { maturity: day("2026-10-14") })];
  const kinds = (link: string) =>
    personal({ investments: cdis, settings: [typed], broker: [line("a", "2026-10-08", 101, 101, link), line("b", "2026-10-09", 0, 101, "none")] })
      .map((i) => `${i.kind}: ${i.label}`);
  assert.deepEqual(kinds("early"), ["Vencido: waiting"]);
  assert.deepEqual(kinds("none"), ["Vencido: waiting", "Taxa antiga: CDI de 14,90%"]);

  // On a rate both pages use there is still one line.
  const both = [...investments, title("lci", { kind: "lci_lca", indexer: "ipca" })];
  assert.deepEqual(old(typed, both).map((i) => i.page), ["/pf/renda-fixa", "/pf/renda-fixa"]);

  // Automatic: only the last answer counts, not the day the rate is of nor the typed one.
  const automatic = {
    ...typed, rates_mode: "", bcb_cdi: 13.65, bcb_cdi_date: day("2026-10-02"), bcb_cdi_at: day("2026-10-04"),
    bcb_ipca: 4.82, bcb_ipca_date: day("2026-08-01"), bcb_ipca_at: day("2026-10-05"),
  } as const;
  assert.deepEqual(lines(old(automatic)), [["/pf/renda-fixa", "Taxa antiga", "CDI de 13,65%", "Atualizada em 04/10/2026", undefined]]);
  const never = { ...typed, rates_mode: "auto" } as const;
  assert.deepEqual(old(never), []);
  assert.deepEqual(lines(old({ ...never, bcb_waiting_since: day("2026-10-04") }, [title("cdi", {})])), [
    ["/pf/renda-fixa", "Taxa antiga", "CDI de 14,90%", "Banco Central sem resposta desde 04/10/2026", undefined],
  ]);
  // Without any value there is only what asks for it.
  const missing = personal({ investments: [title("ipca", { indexer: "ipca" })], settings: [{ bcb_waiting_since: day("2026-01-01") }] });
  assert.deepEqual(missing.map((i) => i.kind), ["Estimativa pendente"]);
});

test("old prices of funds are one line, which leads to the button that updates them", () => {
  const fund = (ticker: string, day: string, quantity = 1) =>
    ({ id: ticker, ticker, quantity, average_price: 10, current_price: 11, quoted_at: day && `${day} 12:00:00.000Z` });
  const of = (...fiis: PersonalData["fiis"]) => personal({ fiis });
  assert.deepEqual(of(fund("ABCD11", "2026-09-15"), fund("EFGH11", "2026-01-02", 0)), []); // 30 days, and none held
  const one = of(fund("ABCD11", "2026-09-14"), fund("EFGH11", "2026-10-01"));
  assert.deepEqual(lines(one), [["/pf/fiis", "Cotação antiga", "ABCD11", "De 14/09/2026", undefined]]);
  assert.equal(one[0].to, "/pf/fiis?t=prices");
  assert.deepEqual(lines(of(fund("ABCD11", "2026-09-14"), fund("EFGH11", ""), fund("IJKL11", "2026-08-02"))), [
    ["/pf/fiis", "Cotação antiga", "3 FIIs", "A mais antiga de 02/08/2026", undefined],
  ]);
  assert.deepEqual(of(fund("ABCD11", "")).map((i) => i.detail), ["Sem data"]);
});

test("the pages come in the order of the menu", () => {
  const transactions = statement(["2026-10-01", "Pix enviado para Fulano", -5]);
  const invoices = [{ id: "oct", month: "2026-10" }];
  const purchases = [purchase("Xyz 1", 30, { invoice: "oct" })];
  const broker = [{ id: "x", date: "2026-10-01 12:00:00.000Z", description: "COMPRA | CDB UM", amount: -90, balance: 0 }];
  const title = { name: "Vencido", indexer: "cdi", rate_pct: 100, amount: 100, applied_at: "2026-09-01 12:00:00.000Z", maturity: "2026-10-01 12:00:00.000Z" } as const;
  const investments: Investment[] = [{ ...title, id: "t", kind: "tesouro" }, { ...title, id: "c", kind: "cdb" }];
  const pages = personal({ transactions, invoices, purchases, broker, investments }).map((i) => i.page);
  assert.deepEqual([...new Set(pages)], [
    "/pf/conta", "/pf/cartao", "/pf/conta-investimento", "/pf/renda-fixa", "/pf/tesouro",
  ]);
});
