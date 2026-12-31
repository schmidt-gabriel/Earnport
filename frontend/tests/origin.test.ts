import assert from "node:assert/strict";
import { test } from "node:test";
import { brokerSummary, cents, type BrokerTransaction } from "../src/lib/account";
import { assetDifferences, matchAssets } from "../src/lib/assets";
import { readDividends, receivedDividends, type FiiHolding } from "../src/lib/fiis";
import type { Investment } from "../src/lib/invest";
import { answersOf } from "../src/lib/links";
import { answerLabel, askedLines, candidatesFor, doubtOf, lineKinds, lineOrigins, type Origin } from "../src/lib/origin";
import { personalPending } from "../src/lib/pending";
import { titleStates } from "../src/lib/titles";

const RATES = { cdi: 14, ipca: null, selic: null };
const TODAY = "2026-10-20";
const noon = (day: string) => `${day} 12:00:00.000Z`;
const title = (id: string, more: Partial<Investment> = {}): Investment => ({
  id, name: id, kind: "cdb", indexer: "cdi", rate_pct: 100, amount: 1000,
  applied_at: noon("2025-10-01"), maturity: noon("2026-10-07"), ...more,
});
const fund = (id: string, ticker: string, quantity = 10): FiiHolding =>
  ({ id, ticker, quantity, average_price: 10, current_price: 11 });

type Row = [day: string, description: string, amount: number, link?: string];
function statement(...rows: Row[]): BrokerTransaction[] {
  let total = 0;
  return rows.map(([day, description, amount, link = ""], i) => {
    total += cents(amount);
    return { id: `l${i}`, date: noon(day), description, amount, balance: total / 100, link };
  });
}
const ABCD = fund("f1", "ABCD11");
const pending = (broker: BrokerTransaction[], investments: Investment[], fiis: FiiHolding[]) =>
  personalPending(
    { transactions: [], rules: [], profits: [], invoices: [], purchases: [], cardRules: [], settings: [], broker, investments, fiis },
    TODAY,
  );

test("each line has one origin, and what nothing explains is asked", () => {
  const rows: [Row, Origin][] = [
    [["2026-10-01", "TED RECEBIDA", 500], "transfer"],
    [["2026-10-02", "COMPRA | CDB A", -100], "purchase"],
    [["2026-10-02", "COMPRA | CDB B", -70], "listed"],
    [["2026-10-02", "NOTA BOLSA", -100], "purchase"],
    [["2026-10-05", "RENDIMENTO ABCD11 10", 1], "dividend"],
    [["2026-10-05", "RENDIMENTO WXYZ11 10", 1], "listed"], // its fund is not registered
    [["2026-10-05", "RENDIMENTO ABCD11 10", 2], "dividend"],
    [["2026-10-06", "ESTORNO RENDIMENTO ABCD11 10", -2], "dividend"],
    [["2026-10-06", "ESTORNO RENDIMENTO ABCD11 10", -3], "asked"], // undoes nothing
    [["2026-10-06", "RENDIMENTO", 4], "asked"],
    [["2026-10-06", "RENDIMENTO ABCD 10", 4], "asked"],
    [["2026-10-06", "RENDIMENTO ABCD11 E WXYZ11", 4], "asked"],
    [["2026-10-06", "IRRF S/ RENDIMENTO ABCD11", -0.5], "asked"],
    [["2026-10-06", "AMORTIZACAO ABCD11", 5], "asked"],
    [["2026-10-06", "JUROS SOBRE CAPITAL PROPRIO EFGH3", 5], "asked"],
    [["2026-10-06", "TAXA DE CUSTODIA", -1], "asked"],
    [["2026-10-06", "RESGATE CDB", 110], "asked"],
    [["2026-10-06", "TESOURO", 110], "asked"],
    [["2026-10-06", "IR CDB", -2], "listed"], // looks like a purchase of a title
    [["2026-10-07", "QUALQUER COISA", 1], "asked"],
    [["2026-10-07", "QUALQUER COISA", 1, "f1"], "answered"],
    [["2026-10-07", "QUALQUER COISA", 1, "none"], "answered"],
    [["2026-10-07", "QUALQUER COISA", 1, "gone"], "asked"],
    [["2026-10-07", "RENDIMENTO DEBENTURE ABCD11", 6], "dividend"], // its fund is registered
    [["2026-10-07", "ESTORNO RENDIMENTO DEBENTURE ABCD11", -6], "dividend"], // no purchase, as the word would say
    [["2026-10-08", "SALDO", 0], "empty"],
  ];
  const broker = statement(...rows.map(([row]) => row));
  const titles = [title("CDB A", { amount: 100, applied_at: noon("2026-10-02"), maturity: "" })];
  const origins = lineOrigins(broker, { titles, fiis: [ABCD] });
  assert.deepEqual(broker.map((t) => [t.description, t.amount, origins.get(t.id)]), rows.map(([row, origin]) => [row[1], row[2], origin]));
});

test("after a sale of funds the purchases it leaves unexplained are asked, not silenced", () => {
  const broker = statement(["2026-10-01", "NOTA BOLSA", -300], ["2026-10-02", "NOTA BOLSA", 120]);
  const asked = (rows: BrokerTransaction[]) => askedLines(rows, { titles: [], fiis: [ABCD] }).map((t) => t.id);
  assert.deepEqual(asked(broker), ["l0", "l1"]);
  assert.deepEqual(asked(broker.map((t) => ({ ...t, link: "none" }))), []);
  // Buying or selling is no dividend: no fund is one tap away.
  assert.deepEqual(broker.map((t) => candidatesFor(t, [], [ABCD])), [[], []]);
  // Nor does an answer make it one.
  const tied = broker.map((t) => ({ ...t, link: "f1" }));
  assert.deepEqual(receivedDividends(tied, [ABCD], []), []);
  assert.deepEqual(asked(tied), ["l0", "l1"]);
});

test("a line answered with a fund is a dividend of it, whatever its sign", () => {
  const rows: Row[] = [["2026-10-01", "TED RECEBIDA", 500], ["2026-10-05", "PROVENTO", 7, "f1"], ["2026-10-06", "IMPOSTO", -2, "f1"], ["2026-10-20", "TED RECEBIDA", 1]];
  const seen = (broker: BrokerTransaction[], fiis = [ABCD]) =>
    receivedDividends(broker, fiis, []).map((d) => [d.ticker, d.date.slice(0, 10), d.amount]);
  assert.deepEqual(seen(statement(...rows)), [["ABCD11", "2026-10-06", -2], ["ABCD11", "2026-10-05", 7]]);
  // The fund deleted: asked again.
  assert.deepEqual(seen(statement(...rows), []), []);
  assert.deepEqual(askedLines(statement(...rows), { titles: [], fiis: [] }).map((t) => t.id), ["l1", "l2"]);
  // The answer wins over the text.
  assert.deepEqual(seen(statement(["2026-10-05", "RENDIMENTO ABCD11 10", 7, "none"])), []);
  assert.deepEqual(seen(statement(["2026-10-05", "RENDIMENTO WXYZ11 10", 7, "f1"])), [["ABCD11", "2026-10-05", 7]]);
  // A correction undoes a payment that was answered, too.
  assert.deepEqual(seen(statement(["2026-10-05", "PROVENTO", 7, "f1"], ["2026-10-06", "ESTORNO RENDIMENTO ABCD11", -7])), []);
  // A tax taken on the day the file ends does not replace a payment typed for that day.
  const typed = { id: "t", fii: "f1", payment_date: noon("2026-10-06"), amount: 9 };
  const cut = statement(["2026-10-01", "TED RECEBIDA", 1], ["2026-10-06", "IMPOSTO", -2, "f1"]);
  assert.deepEqual(receivedDividends(cut, [ABCD], [typed]).map((d) => d.amount).sort(), [-2, 9]);
});

test("the likeliest asset comes first", () => {
  const titles = [
    title("far", { maturity: noon("2027-10-07") }),
    title("small", { amount: 300 }),
    title("early", { amount: 5000, maturity: noon("2029-03-01") }),
    title("tesouro", { kind: "tesouro", indexer: "fixed", rate_pct: 12 }),
    title("right"),
    title("later", { applied_at: noon("2026-10-08"), maturity: noon("2028-10-07") }),
  ];
  const fiis = [ABCD, fund("f2", "WXYZ11", 1000)];
  const order = (line: Row, ...more: Row[]) => {
    const rows = statement(line, ...more);
    return candidatesFor(rows[0], titleStates(titles, rows, TODAY), fiis).map((c) => c.name);
  };
  assert.equal(order(["2026-10-07", "CREDITO CDB", 1130])[0], "right");
  assert.equal(order(["2026-10-07", "CREDITO TESOURO", 1100])[0], "tesouro");
  assert.equal(order(["2026-10-07", "CREDITO", 330])[0], "small");
  assert.ok(!order(["2026-10-07", "CREDITO", 330]).includes("later"));
  assert.equal(order(["2026-10-07", "CREDITO", 330]).length, 7);
  // Redeemed early: by the amount, though others mature that day.
  assert.equal(order(["2026-10-07", "CREDITO", 5480])[0], "early");
  // Nor one that would have grown 37% in a year.
  const young = [title("ripe", { amount: 4000 }), title("early", { amount: 5000, applied_at: noon("2026-02-10"), maturity: noon("2029-03-01") })];
  const credit = statement(["2026-10-07", "CREDITO", 5480]);
  assert.equal(candidatesFor(credit[0], titleStates(young, credit, TODAY), [])[0].name, "early");
  // The one already credited gives way.
  assert.notEqual(order(["2026-10-07", "CREDITO CDB", 330], ["2026-10-07", "CREDITO CDB", 330, "small"])[0], "small");
  // A tax goes with the title credited around that day.
  assert.equal(order(["2026-10-08", "IMPOSTO", -20], ["2026-10-07", "CREDITO", 330, "small"])[0], "small");
  // One worded as a purchase has that title only, and none without the credit.
  assert.deepEqual(order(["2026-10-08", "IR CDB", -20], ["2026-10-07", "CREDITO", 330, "small"]), ["small"]);
  assert.deepEqual(order(["2026-10-08", "IR CDB", -20]), []);
  assert.deepEqual(order(["2026-10-08", "COMPRA CDB", -20], ["2026-10-07", "CREDITO", 330, "small"]), []);
  // A fund by its ticker, by the start of it, or by the word.
  assert.equal(order(["2026-10-07", "AMORTIZACAO ABCD11", 330])[0], "ABCD11");
  assert.equal(order(["2026-10-07", "RENDIMENTO WXYZ12B", 30])[0], "WXYZ11");
  assert.match(order(["2026-09-15", "RENDIMENTO", 90])[0], /11$/);
});

test("an answer is shown by its name, and the question while there is none", () => {
  const assets = { titles: [title("CDB A")], fiis: [ABCD] };
  assert.deepEqual(["CDB A", "f1", "none", "", "gone"].map((l) => answerLabel(l, assets)),
    ["CDB A", "ABCD11", "De nenhum", "De qual ativo?", "De qual ativo?"]);
});

test("a credit that is not like a full redemption is confirmed first", () => {
  const doubt = (amount: number, more: Partial<Investment> = {}, day = "2026-10-01") =>
    doubtOf(statement([day, "CREDITO", amount])[0], title("a", { amount: 10000, ...more }), RATES);
  assert.equal(doubt(31700), "above");
  assert.equal(doubt(11300), null);
  // Part of one worth twice what was applied would take the whole title out of the carteira.
  assert.equal(doubt(8000), "part");
  assert.equal(doubt(12000, { current_value: 20000 }), "part");
  assert.equal(doubt(12000, { current_value: 20000 }, "2026-10-07"), null); // matured
  assert.equal(doubt(300), null); // income
  assert.equal(doubt(-300), null);
  assert.equal(doubt(24000, { applied_at: noon("2019-10-01") }), null); // seven years
});

test("the answer decides where a line is summed, and Rendimentos is what the funds paid", () => {
  const titles = [title("a"), title("t", { kind: "tesouro" })];
  const broker = statement(
    ["2026-09-05", "RENDIMENTO ABCD11 10", 7],
    ["2026-10-07", "RENDIMENTO RESGATE", 1100, "a"],
    ["2026-10-07", "RENDIMENTO RESGATE", 1200, "t"],
    ["2026-10-07", "IRRF RENDIMENTO", -20, "a"],
    ["2026-10-08", "CREDITO", 5, "f1"],
    ["2026-10-08", "JUROS", 3, "none"],
    ["2026-10-08", "JUROS", 4],
    ["2026-10-08", "COMPRA | CDB X", -50, "none"],
  );
  const { kinds, earnings } = brokerSummary(broker, lineKinds(broker, { titles, fiis: [ABCD] }));
  assert.equal(earnings, 12);
  assert.deepEqual(Object.fromEntries(kinds.map((k) => [k.kind, k.total])),
    { Rendimentos: 12, "Renda Fixa": 1030, "Tesouro Direto": 1200, Outros: 7 });
});

// Thousands of lines with every wording, sign, order and answer at random (the same ones
// each run): none may be left without an explanation, an answer or a line in Pendências.
test("no line of the statement can vanish", () => {
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const pick = <T>(list: readonly T[]) => list[random(list.length)];
  const TEXTS = [
    "TED RECEBIDA", "TRANSFERENCIA ENVIADA", "COMPRA | CDB A", "COMPRA | LCI X NOV/2026", "COMPRA TESOURO DIRETO", "TESOURO", "NOTA BOLSA",
    "RENDIMENTO ABCD11 10", "RENDIMENTO WXYZ11 5", "RENDIMENTO", "RENDIMENTO ABCD11 E WXYZ11", "RENDIMENTO ABCD4", "DIVIDENDOS ABCD11 10",
    "RENDIMENTO DEBENTURE WXYZ11", "ESTORNO RENDIMENTO ABCD11 10", "ESTORNO RENDIMENTO DEBENTURE WXYZ11", "IRRF S/ RENDIMENTO ABCD11", "JUROS S/ CAPITAL EFGH3",
    "AMORTIZACAO ABCD11", "IR CDB", "RESGATE CDB", "TAXA", "AJUSTE", "???", "",
  ];
  const AMOUNTS = [100, -100, 100.01, -100.01, 7, -7, 0.01, -0.01, 0, 200, -200];
  const LINKS = ["", "", "", "", "none", "a", "t", "f1", "f2", "gone"];
  const met = new Set<Origin>();
  for (let round = 0; round < 1500; round++) {
    const days = Array.from({ length: 1 + random(12) }, () => 1 + random(28)).sort((a, b) => a - b);
    const broker = statement(...days.map((d): Row => [`2026-09-${String(d).padStart(2, "0")}`, pick(TEXTS), pick(AMOUNTS), pick(LINKS)]));
    const titles = [
      title("a", { amount: 100, applied_at: pick(["", noon("2026-09-10"), noon("2026-08-01")]), maturity: pick(["", noon("2026-09-15"), noon("2026-12-01")]) }),
      title("t", { kind: "tesouro", amount: 200, applied_at: noon("2026-09-12"), maturity: "" }),
    ].filter(() => random(3) > 0);
    const fiis = [fund("f1", "ABCD11"), fund("f2", "WXYZ11", 20)].filter(() => random(3) > 0);

    const matches = matchAssets(broker, { titles, fiis });
    const origins = lineOrigins(broker, { titles, fiis }, matches);
    const inPending = new Set(pending(broker, titles, fiis).map((i) => new URL(i.to, "http://x").searchParams.get("t")));
    const told = new Set(assetDifferences(matches).flatMap((m) => m.lines));
    const { paid, undone } = readDividends(broker, fiis);
    const links = answersOf(broker, { titles, fiis });
    for (const t of broker) {
      const origin = origins.get(t.id)!;
      met.add(origin);
      const why = `${round} ${t.description} ${t.amount} ${t.link}: ${origin}`;
      if (origin === "asked") assert.ok(inPending.has(t.id), why);
      else if (origin === "listed") assert.ok(told.has(t.id), why);
      else if (origin === "answered") assert.ok(links.has(t.id), why);
      else if (origin === "dividend") assert.ok(undone.includes(t.id) || paid.some((d) => d.id === t.id), why);
      else if (origin === "purchase") assert.ok(t.amount < 0 && matches.some((m) => m.status === "ok" && m.lines.includes(t.id)), why);
      else if (origin === "transfer") assert.match(t.description, /TED|TRANSFERENCIA/, why);
      else assert.equal(t.amount, 0, why);
    }
    // What the funds received is the same seen from the lines and from the list of dividends.
    const total = (list: { amount: number }[]) => list.reduce((sum, { amount }) => sum + cents(amount), 0);
    const { earnings, kinds, received } = brokerSummary(broker, lineKinds(broker, { titles, fiis }));
    assert.equal(cents(earnings), total(receivedDividends(broker, fiis, [])), `${round}`);
    assert.equal(cents(received + kinds.reduce((sum, k) => sum + k.total, 0)), total(broker), `${round}`);
    // And nothing bought or sold is money received.
    assert.ok(paid.every((d) => !/COMPRA|BOLSA/.test(broker.find((t) => t.id === d.id)!.description)), `${round}`);
  }
  assert.equal(met.size, 7);
});
