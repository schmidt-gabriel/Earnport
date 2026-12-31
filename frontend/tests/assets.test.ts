import assert from "node:assert/strict";
import { test } from "node:test";
import { assetDifferences, assetNote, matchAssets, type AssetMatch } from "../src/lib/assets";
import type { Investment } from "../src/lib/invest";
import { bank } from "./helpers";

const title = (name: string, kind: Investment["kind"], applied_at: string, amount: number): Investment => ({
  id: name,
  name,
  kind,
  applied_at,
  amount,
});
const start = bank("2026-10-01", "TED RECEBIDA", 9999);
const end = bank("2026-10-31", "TED RECEBIDA", 1);
const compare = (broker: ReturnType<typeof bank>[], titles: Investment[]) =>
  matchAssets([start, ...broker, end], { titles, fiis: [] }).map((m) => [m.name, m.statement, m.registered, m.status]);

test("purchases match the registered titles, alone or in parts", () => {
  const broker = [
    bank("2026-10-05", "COMPRA | CDB A", -500),
    bank("2026-10-06", "COMPRA TESOURO | Selic", -100),
    bank("2026-10-07", "COMPRA TESOURO | Selic", -150),
  ];
  const titles = [title("CDB A", "cdb", "2026-10-05", 500), title("Selic", "tesouro", "2026-10-06", 250)];
  assert.deepEqual(compare(broker, titles), [["Selic", 250, 250, "ok"], ["CDB A", 500, 500, "ok"]]);
});

test("what does not match is told, except when the statement cannot know", () => {
  const bought = bank("2026-10-05", "COMPRA | CDB A", -500);
  assert.deepEqual(compare([bought], []), [["CDB A", 500, 0, "not-registered"]]);
  assert.deepEqual(compare([bought], [title("CDB A", "cdb", "2026-10-05", 510)]), [["CDB A", 500, 510, "different"]]);
  assert.deepEqual(compare([], [title("CDB A", "cdb", "2026-10-05", 500)]), [["CDB A", 0, 500, "not-in-statement"]]);
  assert.deepEqual(compare([], [title("CDB A", "cdb", "2026-11-05", 500)]), []);
});

test("a redeemed title still explains its purchase, and only its own", () => {
  const bought = bank("2026-10-05", "COMPRA | CDB A", -500);
  const other = bank("2026-10-06", "COMPRA | CDB B", -300);
  const credit = { ...bank("2026-10-20", "RESGATE | CDB A", 510), link: "CDB A" };
  const titles = [title("CDB A", "cdb", "2026-10-05", 500)];
  assert.deepEqual(compare([bought, other, credit], titles), [
    ["CDB A", 500, 500, "ok"],
    ["CDB B", 300, 0, "not-registered"],
  ]);
  // Nor does a credit hide a wrong amount.
  assert.deepEqual(compare([bought, credit], [title("CDB A", "cdb", "2026-10-05", 490)]), [["CDB A", 500, 490, "different"]]);
});

test("no credit hides a purchase that is not registered, until somebody answers for it", () => {
  const bought = bank("2026-10-05", "COMPRA | CDB A", -500);
  const credit = bank("2026-10-20", "RESGATE CDB", 503);
  assert.deepEqual(compare([bought, credit], []), [["CDB A", 500, 0, "not-registered"]]);
  assert.deepEqual(compare([{ ...bought, link: "none" }, credit], []), []);
});

test("a tax worded as a title is no purchase once tied beside its credit, or said to be of none", () => {
  const credit = { ...bank("2026-10-20", "CREDITO", 510), link: "CDB A" };
  const tax = bank("2026-10-21", "IMPOSTO CDB", -5);
  const titles = [title("CDB A", "cdb", "2026-09-05", 500)];
  const told = [["IMPOSTO CDB", 5, 0, "not-registered"]];
  assert.deepEqual(compare([credit, tax], titles), told);
  assert.deepEqual(compare([credit, { ...tax, link: "CDB A" }], titles), []);
  assert.deepEqual(compare([{ ...tax, link: "none" }], titles), []);
  // With no credit beside it nothing says it is a tax.
  assert.deepEqual(compare([{ ...tax, link: "CDB A" }], titles), told);
});

test("a purchase tied to its title is compared all the same", () => {
  const titles = [title("CDB A", "cdb", "2026-10-05", 1000)];
  for (const text of ["COMPRA | CDB A", "CDB A NOV/2028"]) {
    const bought = { ...bank("2026-10-05", text, -1005), link: "CDB A" };
    assert.deepEqual(compare([bought], titles), [["CDB A", 1005, 1000, "different"]]);
  }
});

test("a fund that pays and is not registered is one line, however many payments", () => {
  const broker = [
    start,
    bank("2026-10-10", "RENDIMENTO ABCD11 10", 7.1),
    bank("2026-10-10", "RENDIMENTO WXYZ11 5", 3),
    bank("2026-10-15", "RENDIMENTO ABCD11 10", 7.2),
    bank("2026-10-16", "JUROS SOBRE CAPITAL PROPRIO EFGH11 5", 9),
    end,
  ];
  const fund = (ticker: string) => ({ id: ticker, ticker, quantity: 0, average_price: 0, current_price: 0 });
  const differences = (tickers: string[]) =>
    assetDifferences(matchAssets(broker, { titles: [], fiis: tickers.map(fund) }))
      .map((m) => [m.name, m.date.slice(0, 10), m.statement, assetNote(m)]);
  assert.deepEqual(differences(["wxyz11"]), [["ABCD11", "2026-10-15", 14.3, "Não está em Fundos Imobiliários"]]);
  assert.deepEqual(differences(["ABCD11", "WXYZ11"]), []);
});

test("only what disagrees is a difference, not what the statement cannot tell", () => {
  const statuses: AssetMatch["status"][] = ["ok", "not-registered", "unknown", "not-in-statement", "different"];
  const matches = statuses.map((status): AssetMatch => ({ group: "Bolsa", name: status, date: "", statement: 1, registered: 1, status, lines: [] }));
  assert.deepEqual(assetDifferences(matches).map((m) => m.name), ["not-registered", "not-in-statement", "different"]);
});
