import assert from "node:assert/strict";
import { test } from "node:test";
import { addMonths } from "../src/lib/card";
import { statementPeriods, wholeMonths } from "../src/lib/coverage";
import { currentKey, forecast, type ForecastGroup, type RecurringMark } from "../src/lib/forecast";
import { bank, purchase } from "./helpers";

type Input = Parameters<typeof forecast>[0];
const run = (input: Partial<Input>) =>
  forecast({
    transactions: [],
    accountRules: new Map(),
    invoices: [],
    cardRules: new Map(),
    marks: new Map(),
    months: { account: [], card: [] },
    today: "2026-12-23",
    ...input,
  });
// [category, average, names]
const show = (groups: ForecastGroup[]) =>
  groups.map((g) => [g.category, Math.round(g.average * 100) / 100, g.names.map((n) => n.name)]);
const split = (input: Partial<Input>) => {
  const next = run(input);
  return { repeats: show(next.recurring), oneOff: show(next.oneOff) };
};
const marks = (...list: [string, RecurringMark][]) => new Map(list);
const monthsFrom = (first: string, count: number) => Array.from({ length: count }, (_, i) => addMonths(first, i));

const MONTHS = ["2026-09", "2026-10", "2026-11"];
const ACCOUNT = { account: MONTHS, card: [] };
const CARD = { account: [], card: MONTHS };

test("bills, groceries and habits repeat; what showed up twice does not", () => {
  const transactions = [
    ...MONTHS.flatMap((m) => [bank(`${m}-05`, "Pix enviado para Fulano", -30), bank(`${m}-06`, "SUPERMERCADO A", -90)]),
    bank("2026-09-10", "Pix enviado para Beltrano", -300),
    bank("2026-10-10", "Pix enviado para Beltrano", -300),
  ];
  assert.deepEqual(split({ transactions, months: ACCOUNT }), {
    repeats: [["Mercado", 90, ["SUPERMERCADO A"]], ["Não identificado", 30, ["Fulano"]]],
    oneOff: [["Não identificado", 200, ["Beltrano"]]],
  });
});

test("the card payment, transfers, income and what came back stay out", () => {
  const transactions = [
    bank("2026-10-11", "Pix enviado para Fulano", -60),
    bank("2026-10-12", "Pix devolvido de Fulano", 60),
    bank("2026-10-13", "PAGAMENTO DE FATURA", -999),
    bank("2026-10-14", "Transferência para conta investimento", -5000),
    bank("2026-10-15", "Pix recebido de Beltrano", 700),
  ];
  assert.deepEqual(split({ transactions, months: ACCOUNT }), { repeats: [], oneOff: [] });
});

test("a monthly bill is averaged over the months it was paid in", () => {
  const paidTwice = [bank("2026-09-10", "COPASA", -100), bank("2026-11-01", "COPASA", -120)];
  assert.deepEqual(split({ transactions: paidTwice, months: ACCOUNT }).repeats, [["Água", 110, ["Copasa"]]]);
  const year = monthsFrom("2025-12", 12);
  const allButOne = year.slice(1).map((m) => bank(`${m}-05`, "CEMIG", -110));
  assert.equal(run({ transactions: allButOne, months: { account: year, card: [] } }).recurringAverage, 110);
});

test("a habit is a name seen in 3 of the latest 6 periods, the latest among them", () => {
  const year = monthsFrom("2025-12", 12);
  const isHabit = (seen: string[]) =>
    split({
      transactions: seen.map((m) => bank(`${m}-05`, "ACADEMIA", -120)),
      months: { account: year, card: [] },
    }).repeats.length > 0;
  assert.ok(isHabit(["2026-06", "2026-08", "2026-11"]));
  assert.ok(!isHabit(["2026-06", "2026-11"]));
  assert.ok(!isHabit(["2026-01", "2026-05", "2026-11"]));
  assert.ok(!isHabit(["2026-08", "2026-09", "2026-10"]));
});

test("works, trips and purchases are one-off however often they show up", () => {
  for (const [merchant, category] of [["LEROY X", "Obra/Reforma"], ["HOTEL Y", "Viagem"], ["SHOPEE Z", "Compras"]]) {
    const invoices = MONTHS.map((month) => ({ month, transactions: [purchase(merchant, 30)] }));
    assert.deepEqual(split({ invoices, months: CARD }), { repeats: [], oneOff: [[category, 30, [merchant]]] });
    const marked = split({ invoices, months: CARD, marks: marks([`category:${category}`, "repeat"]) });
    assert.deepEqual(marked, { repeats: [[category, 30, [merchant]]], oneOff: [] });
  }
});

test("the rule of the name wins over the category's, which wins over the default", () => {
  const transactions = MONTHS.flatMap((m) => [
    bank(`${m}-05`, "SUPERMERCADO A", -30),
    bank(`${m}-06`, "SUPERMERCADO B", -60),
  ]);
  const given = (...list: [string, RecurringMark][]) => split({ transactions, months: ACCOUNT, marks: marks(...list) });
  assert.deepEqual(given(["category:Mercado", "once"]), {
    repeats: [],
    oneOff: [["Mercado", 90, ["SUPERMERCADO B", "SUPERMERCADO A"]]],
  });
  assert.deepEqual(given(["category:Mercado", "once"], ["name:SUPERMERCADO A", "repeat"]), {
    repeats: [["Mercado", 30, ["SUPERMERCADO A"]]],
    oneOff: [["Mercado", 60, ["SUPERMERCADO B"]]],
  });
});

test("the spellings of a name add up, make one habit and share one rule", () => {
  const transactions = [
    bank("2026-09-10", "Pix enviado para Academia Sol Ltda", -30),
    bank("2026-10-10", "ACADEMIA SOL", -60),
    bank("2026-11-10", "Pagamento enviado para Academia Sol S.A.", -90),
  ];
  const [group] = run({ transactions, months: ACCOUNT }).recurring;
  assert.deepEqual(show([group]), [["Não identificado", 60, ["Academia Sol S.A."]]]);
  assert.equal(group.names[0].key, "name:ACADEMIA SOL");
  assert.deepEqual(split({ transactions, months: ACCOUNT, marks: marks(["name:ACADEMIA SOL", "once"]) }).repeats, []);
});

test("a shared word does not make a habit", () => {
  const names = ["CASA FLOR", "CASA FLOR PISCINAS LTDA", "CASA AZUL"];
  const transactions = names.map((name, i) => bank(`${MONTHS[i]}-10`, name, -30));
  assert.deepEqual(split({ transactions, months: ACCOUNT }).repeats, []);
});

test("a rule saved under one spelling reaches the joined name", () => {
  assert.equal(currentKey("name:COMPANHIA DE SANEAMENTO COPASA MG"), "name:COPASA");
  assert.equal(currentKey("name:ACADEMIA SOL S.A."), "name:ACADEMIA SOL");
  assert.equal(currentKey("name:ABC *LOJA"), "name:ABC LOJA");
  assert.equal(currentKey("category:Contas da casa"), "category:Contas da casa");
  assert.equal(currentKey(currentKey("name:ABC *LOJA")), "name:ABC LOJA");
});

test("averages cover the latest 12 periods, or as many as there are", () => {
  const long = monthsFrom("2025-10", 14);
  const next = run({
    transactions: long.map((m, i) => bank(`${m}-05`, "SUPERMERCADO A", i < 2 ? -9999 : -120)),
    invoices: long.map((month, i) => ({ month, transactions: [purchase("SUPERMERCADO B", i < 2 ? 9999 : 60)] })),
    months: { account: long, card: long },
  });
  assert.deepEqual(next.periods, { account: 12, card: 12 });
  assert.equal(next.recurringAverage, 180);
  const short = MONTHS.map((m, i) => bank(`${m}-05`, "SUPERMERCADO A", -100 * (i + 1)));
  assert.equal(run({ transactions: short, months: ACCOUNT }).recurringAverage, 200);
});

test("a month with no statement is not a month without spending", () => {
  const months = monthsFrom("2025-12", 12).filter((m) => m !== "2026-05" && m !== "2026-08");
  const transactions = months.map((m) => bank(`${m}-01`, "SUPERMERCADO A", -100));
  const whole = wholeMonths(statementPeriods(transactions, "2026-12-23"));
  assert.deepEqual(whole, months);
  assert.equal(run({ transactions, months: { account: whole, card: [] } }).recurringAverage, 100);
});

test("the next 6 months add the installments still to come, from the invoice of the month when stored", () => {
  const invoices = [
    { month: "2026-11", transactions: [purchase("SUPERMERCADO A", 100), purchase("LOJA", 50, { installment: 1, installments: 4 })] },
    {
      month: "2026-12",
      transactions: [
        purchase("SUPERMERCADO A", 200),
        purchase("SUPERMERCADO A", -80), // a refund is no habit
        purchase("LOJA", 50, { installment: 2, installments: 4 }),
      ],
    },
  ];
  const months = { account: [], card: ["2026-11", "2026-12"] };
  const next = run({ invoices, months });
  assert.deepEqual(next.months.map((m) => m.month), monthsFrom("2027-01", 6));
  assert.deepEqual(next.months.map((m) => m.installments), [50, 50, 0, 0, 0, 0]);
  assert.deepEqual(next.months.map((m) => m.total), [200, 200, 150, 150, 150, 150]);
  const january = {
    month: "2027-01",
    transactions: [
      purchase("LOJA", 50, { installment: 3, installments: 4 }),
      purchase("OUTRA", 20, { installment: 1, installments: 2 }),
    ],
  };
  const stored = run({ invoices: [...invoices, january], months });
  assert.deepEqual(stored.months.map((m) => m.installments), [70, 70, 0, 0, 0, 0]);
});

test("no complete period, no averages", () => {
  const next = run({ transactions: [bank("2026-11-05", "SUPERMERCADO A", -30)] });
  assert.deepEqual([next.recurring, next.oneOff, next.recurringAverage], [[], [], 0]);
});
