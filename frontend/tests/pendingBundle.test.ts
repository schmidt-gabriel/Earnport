import assert from "node:assert/strict";
import { test } from "node:test";
import { formEncode } from "../src/lib/pending";
import { bills, count, held, items, lists } from "../src/lib/pendingBundle";
import { ASSESSED, BILL_DAYS, DATA, DAYS } from "./pendingFixture";

const run = <T>(answer: (side: "pj" | "pf", data: string, today: string) => T, side: "pj" | "pf") =>
  answer(side, JSON.stringify(DATA[side]), DAYS[0]);

test("the data the backend is checked with has every kind of line", () => {
  const kinds = DAYS.flatMap((today) =>
    (["pj", "pf"] as const).flatMap((side) => items(side, JSON.stringify(DATA[side]), today).map((i) => `${i.page} ${i.kind}`)),
  );
  assert.deepEqual([...new Set(kinds)].sort(), [
    "/pf/cartao Falta importar",
    "/pf/cartao Não identificado",
    "/pf/conta Diferença",
    "/pf/conta Falta importar",
    "/pf/conta Faltam lançamentos",
    "/pf/conta Fatura não importada",
    "/pf/conta Não chegou na corretora",
    "/pf/conta Não está na conta",
    "/pf/conta Não identificado",
    "/pf/conta Sem pagamento no extrato",
    "/pf/conta Sem registro no CNPJ",
    "/pf/conta-investimento Crédito não encontrado",
    "/pf/conta-investimento De qual ativo?",
    "/pf/conta-investimento Diferença",
    "/pf/conta-investimento Faltam lançamentos",
    "/pf/conta-investimento Não está em Fundos Imobiliários",
    "/pf/conta-investimento Não está em Renda Fixa",
    "/pf/conta-investimento Não está em Tesouro Direto",
    "/pf/conta-investimento Não está no extrato",
    "/pf/fiis Cotação antiga",
    "/pf/renda-fixa Estimativa pendente",
    "/pf/renda-fixa Sem data de aplicação",
    "/pf/renda-fixa Taxa antiga",
    "/pf/renda-fixa Vencido",
    "/pf/tesouro Estimativa pendente",
    "/pf/tesouro Sem data de aplicação",
    "/pf/tesouro Vencido",
    "/pj/conta Adicionar distribuição",
    "/pj/conta Atualizar distribuição",
    "/pj/conta Diferença",
    "/pj/conta Falta importar",
    "/pj/conta Fora do extrato",
    "/pj/conta Sem registro",
    "/pj/despesas Atrasada",
    "/pj/impostos Destravado",
    "/pj/impostos Receita mudou",
    "/pj/impostos Sem pagamento",
    "/pj/lucros IRRF fora da regra",
  ]);
});

test("what a form settles opens it over the list, and the rest leads to its page", () => {
  const all = (["pj", "pf"] as const).flatMap((side) => run(items, side));
  const forms = new Set(all.flatMap((i) => (i.opens ? [`${i.page} ${i.kind}: ${i.opens.form}`] : [])));
  assert.deepEqual([...forms].sort(), [
    "/pf/cartao Não identificado: purchase",
    "/pf/conta Não identificado: category",
    "/pf/conta-investimento De qual ativo?: origin",
    "/pf/fiis Cotação antiga: prices",
    "/pf/renda-fixa Estimativa pendente: title",
    "/pf/renda-fixa Sem data de aplicação: title",
    "/pf/tesouro Estimativa pendente: title",
    "/pf/tesouro Sem data de aplicação: title",
    "/pj/conta Diferença: link",
    "/pj/conta Sem registro: link",
    "/pj/despesas Atrasada: expense",
    "/pj/lucros IRRF fora da regra: profit",
  ]);
  // The same record the page would show, which the address still asks for.
  for (const { to, opens } of all) {
    if (!opens) continue;
    const query = new URLSearchParams(to.split("?")[1]);
    assert.equal(opens.item, query.get("t"));
    assert.equal(opens.period ?? null, query.get("p"));
  }
});

test("the notice gets the lines of each page and nothing about them", () => {
  const { pages, ...side } = run(count, "pj");
  assert.deepEqual(side, { name: "CNPJ", route: "/pj/pendencias" });
  assert.deepEqual(pages.map((p) => p.page), ["Despesas", "Conta", "Distribuição de Lucros", "Impostos"]);
  assert.equal(pages.reduce((sum, p) => sum + p.count, 0), run(items, "pj").length);
  assert.deepEqual(Object.keys(pages[0]), ["page", "count"]);
  assert.equal(run(count, "pf").route, "/pf/pendencias");
  const nothing = Object.fromEntries(lists("pf").map((l) => [l.name, []]));
  assert.deepEqual(count("pf", JSON.stringify(nothing), DAYS[0]).pages, []);
});

test("a bill is told by its id, day and nothing else", () => {
  const on = (today: string) => bills(JSON.stringify(DATA.pj), today, JSON.stringify(ASSESSED));
  assert.deepEqual(on(BILL_DAYS[0]), {
    route: "/pj/geral",
    bills: [{ key: "expense:overdue00000000", date: "2026-07-06", days: 3 }],
  });
  assert.deepEqual(on(BILL_DAYS[3]).bills.map((b) => b.key), ["service:service00000000", "darf:2026-3:CSLL", "darf:2026-3:IRPJ"]);
});

test("the backend is told which titles are still held", () => {
  const ids = held(JSON.stringify(DATA.pf), DAYS[0]);
  assert.deepEqual(DATA.pf.investments.map((i) => i.id).filter((i) => !ids.includes(i)), ["cdbearly0000000", "cdbnocredit0000"]);
  assert.ok(ids.includes("cdbpast00000000")); // its maturity is past the statement
});

test("an address is written as URLSearchParams does", () => {
  for (const text of ["asset:Renda Fixa:João & Cia (ME) d'Ávila!*~-._+%/#", "😀\ud83d a", "expenses:abc"]) {
    assert.equal(`t=${formEncode(text)}`, new URLSearchParams({ t: text }).toString());
  }
});
