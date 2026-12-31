import assert from "node:assert/strict";
import { test } from "node:test";
import { assetDifferences, matchAssets, type AssetMatch } from "../src/lib/assets";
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
  matchAssets([start, ...broker, end], { titles, fiis: [], dividends: [] }).map((m) => [m.name, m.statement, m.registered, m.status]);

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

test("a purchase of a title no longer registered is told by its redemption", () => {
  const bought = bank("2026-10-05", "COMPRA | CDB A", -500);
  const twice = bank("2026-10-05", "COMPRA | CDB C", -500);
  for (const link of ["", "none", "gone"]) {
    const credit = { ...bank("2026-10-20", "CREDITO", 503), link };
    assert.deepEqual(compare([bought, credit], []), [["CDB A", 500, 0, "unknown"]]);
    assert.deepEqual(compare([bought, twice, credit], []).map((m) => m[3]), ["unknown", "not-registered"]);
  }
  // Too little, too much for the time or before it: another thing.
  for (const [day, amount] of [["2026-10-20", 400], ["2026-10-20", 600], ["2026-10-03", 503]] as const) {
    const [match] = compare([bank(day, "CREDITO", amount), bought].sort((a, b) => a.date.localeCompare(b.date)), []);
    assert.equal(match[3], "not-registered");
  }
});

test("a line said to be of a title, or of none, is no purchase", () => {
  const tax = bank("2026-10-20", "IMPOSTO CDB", -5);
  const titles = [title("CDB A", "cdb", "2026-09-05", 500)];
  assert.deepEqual(compare([tax], titles), [["IMPOSTO CDB", 5, 0, "not-registered"]]);
  assert.deepEqual(compare([{ ...tax, link: "CDB A" }], titles), []);
  assert.deepEqual(compare([{ ...tax, link: "none" }], titles), []);
});

test("earnings pair by fund, not only by amount", () => {
  const fund = (id: string, ticker: string) => ({ id, ticker, quantity: 0, average_price: 0, current_price: 0 });
  const matches = matchAssets([start, bank("2026-10-15", "RENDIMENTO ABCD11", 7), end], {
    titles: [],
    fiis: [fund("a", "ABCD11"), fund("b", "WXYZ11")],
    dividends: [{ id: "d", fii: "b", payment_date: "2026-10-15", amount: 7 }],
  });
  assert.deepEqual(matches.map((m) => [m.name, m.status]), [["ABCD11", "not-registered"], ["WXYZ11", "not-in-statement"]]);
});

test("only what disagrees is a difference, not what the statement cannot tell", () => {
  const statuses: AssetMatch["status"][] = ["ok", "not-registered", "unknown", "not-in-statement", "different"];
  const matches = statuses.map((status): AssetMatch => ({ group: "Bolsa", name: status, date: "", statement: 1, registered: 1, status, lines: [] }));
  assert.deepEqual(assetDifferences(matches).map((m) => m.name), ["not-registered", "not-in-statement", "different"]);
});
