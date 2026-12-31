import assert from "node:assert/strict";
import { test } from "node:test";
import type { BrokerTransaction } from "../src/lib/account";
import type { Investment } from "../src/lib/invest";
import {
  askedLines,
  candidatesFor,
  heldTitles,
  linkOf,
  mayBeOfTitle,
  redemptionTotals,
  redemptions,
  titleProblems,
  titleStates,
} from "../src/lib/titles";

const RATES = { cdi: 14, ipca: null, selic: null };
const noon = (day: string) => `${day} 12:00:00.000Z`;
const title = (id: string, more: Partial<Investment> = {}): Investment => ({
  id,
  name: id,
  kind: "cdb",
  indexer: "cdi",
  rate_pct: 100,
  amount: 1000,
  applied_at: noon("2025-10-01"),
  maturity: noon("2026-10-07"), // a Wednesday
  ...more,
});

// The statement, whose balances follow unless `jump` says something is missing before the line.
type Row = [day: string, description: string, amount: number, link?: string, jump?: number];
function statement(...rows: Row[]): BrokerTransaction[] {
  let balance = 0;
  return rows.map(([day, description, amount, link = "", jump = 0], i) => ({
    id: `l${i}`, date: noon(day), description, amount, balance: (balance += amount + jump), link,
  }));
}
const START: Row = ["2026-09-01", "TED RECEBIDA", 5000];
const TODAY = "2026-10-20";
const one = (inv: Investment, rows: Row[], today = TODAY) => {
  const [s] = titleStates([inv], rows.length ? statement(...rows) : [], today);
  return [s.state, s.received, s.date, s.problem];
};
const HELD = ["held", null, "", null];
const WAITING = ["waiting", null, "", null];
const MISSING = ["redeemed", null, "2026-10-07", "missing"];

test("a title is held through its maturity day, and then waits for the statement to go past it", () => {
  const past: Row = ["2026-10-08", "TED RECEBIDA", 1];
  assert.deepEqual(one(title("a"), [START, past], "2026-10-07"), HELD);
  assert.deepEqual(one(title("a"), []), WAITING);
  assert.deepEqual(one(title("a"), [START, ["2026-10-06", "TED RECEBIDA", 1]]), WAITING);
  // On its last day the file may have been exported before the credit.
  assert.deepEqual(one(title("a"), [START, ["2026-10-07", "TED RECEBIDA", 1]]), WAITING);
  assert.deepEqual(one(title("a"), [START, past]), MISSING);
  // Matured before the statement begins: it cannot tell.
  assert.deepEqual(one(title("a"), [["2026-10-09", "X", 1], ["2026-10-12", "X", 1]]), WAITING);
});

test("a maturity on a weekend is paid on Monday, across the year too", () => {
  const saturday = title("a", { maturity: noon("2026-10-10") });
  assert.deepEqual(one(saturday, [START, ["2026-10-12", "X", 1]]), WAITING);
  assert.equal(one(saturday, [START, ["2026-10-13", "X", 1]])[0], "redeemed");
  // 2027-01-02 is a Saturday.
  const turn = title("a", { maturity: noon("2027-01-02") });
  assert.deepEqual(one(turn, [START, ["2026-12-30", "X", 1], ["2027-01-04", "X", 1]], "2027-01-10"), WAITING);
  assert.deepEqual(one(turn, [START, ["2027-01-05", "X", 1]], "2027-01-10"), ["redeemed", null, "2027-01-02", "missing"]);
  assert.deepEqual(one(turn, [START, ["2027-01-04", "CREDITO", 1100, "a"]], "2027-01-10"), ["redeemed", 1100, "2027-01-04", null]);
});

test("weeks without an import around the maturity leave it waiting until they come", () => {
  const before: Row = ["2026-10-02", "X", 1];
  assert.deepEqual(one(title("a"), [START, before, ["2026-10-16", "X", 1, "", 900]]), WAITING);
  assert.deepEqual(one(title("a"), [START, before, ["2026-10-08", "CREDITO", 900], ["2026-10-16", "X", 1]]), MISSING);
  // Missing days elsewhere say nothing of this one.
  assert.deepEqual(one(title("a"), [START, ["2026-09-15", "X", 1, "", 50], before, ["2026-10-16", "X", 1]]), MISSING);
});

test("the credit and the taxes tied to a title add up, whatever day each came", () => {
  const rows: Row[] = [START, ["2026-10-07", "CREDITO", 1140, "a"], ["2026-10-07", "IMPOSTO", -21.35, "a"], ["2026-10-09", "IOF", -0.3, "a"]];
  assert.deepEqual(one(title("a"), rows), ["redeemed", 1118.35, "2026-10-07", null]);
  // Tied on the last day of the statement, it needs to wait no more.
  assert.deepEqual(one(title("a"), rows.slice(0, 2)), ["redeemed", 1140, "2026-10-07", null]);
  // Only the tax: the credit is still to be found.
  assert.deepEqual(one(title("a"), [START, rows[2], ["2026-10-09", "X", 1]]), MISSING);
});

test("a line tied before the maturity is an early redemption, and one without maturity ends the same way", () => {
  const early: Row[] = [START, ["2026-09-10", "CREDITO", 950, "a"]];
  assert.deepEqual(one(title("a", { maturity: noon("2028-01-03") }), early), ["redeemed", 950, "2026-09-10", null]);
  assert.deepEqual(one(title("a", { maturity: "" }), early), ["redeemed", 950, "2026-09-10", null]);
  assert.deepEqual(one(title("a", { maturity: "" }), [START, ["2026-10-19", "X", 1]]), HELD);
});

test("much less than what was applied keeps the title held and is told", () => {
  const inv = title("a", { maturity: noon("2028-01-03") });
  const part: Row[] = [START, ["2026-09-10", "CREDITO", 400, "a"], ["2026-09-10", "IMPOSTO", -10, "a"]];
  assert.deepEqual(one(inv, part), ["held", 390, "", "below"]);
  const [problem] = titleProblems(titleStates([inv], statement(...part), TODAY));
  assert.deepEqual([problem.note, problem.amount, problem.date], ["Abaixo do aplicado", 390, noon("2026-09-10")]);
  // The rest arrives.
  assert.deepEqual(one(inv, [...part, ["2026-10-01", "CREDITO", 700, "a"]]), ["redeemed", 1090, "2026-10-01", null]);
  // Past the maturity it is all there will be.
  assert.deepEqual(one(title("a"), [...part, ["2026-10-08", "X", 1]]), ["redeemed", 390, "2026-09-10", null]);
});

test("nothing is tied by itself, and a link to a title that is gone asks again", () => {
  const rows = statement(START, ["2026-10-07", "CREDITO", 1100], ["2026-10-08", "CREDITO", 9, "none"], ["2026-10-09", "CREDITO", 8, "gone"], ["2026-10-10", "CREDITO", 7, "a"]);
  assert.deepEqual(askedLines(rows, [title("a")]).map((t) => t.id), ["l1", "l3"]);
  assert.deepEqual(rows.map((t) => linkOf(t, [title("a")])), ["", "", "none", "", "a"]);
  assert.equal(titleStates([title("a", { maturity: "" })], rows.slice(0, 4), TODAY)[0].state, "held");
});

test("what may be of a title: not a transfer, a fund, nor a purchase", () => {
  const rows = statement(
    ["2026-09-01", "TED RECEBIDA", 1],
    ["2026-09-02", "NOTA BOLSA", 1],
    ["2026-09-02", "NOTA BOLSA", -1],
    ["2026-09-03", "RENDIMENTO ABCD11", 1],
    ["2026-09-04", "JUROS", 1],
    ["2026-09-05", "QUALQUER COISA", -1],
    ["2026-09-06", "COMPRA | CDB X", -1],
    ["2026-09-07", "TESOURO", -1],
    ["2026-09-08", "TESOURO", 1],
    ["2026-09-09", "NADA", 0],
  );
  assert.deepEqual(askedLines(rows, []).map((t) => t.date.slice(8, 10)), ["04", "05", "08"]);
  // The purchases are not asked, but may be tied: a tax could go by the same name.
  assert.deepEqual(rows.filter(mayBeOfTitle).map((t) => t.date.slice(8, 10)), ["04", "05", "06", "07", "08"]);
});

test("the likeliest title comes first", () => {
  const titles = [
    title("far", { maturity: noon("2027-10-07") }),
    title("small", { amount: 300 }),
    title("tesouro", { kind: "tesouro", indexer: "fixed", rate_pct: 12 }),
    title("right"),
    title("later", { applied_at: noon("2026-10-08"), maturity: noon("2028-10-07") }),
  ];
  const order = (line: Row, ...more: Row[]) => {
    const rows = statement(line, ...more);
    return candidatesFor(rows[0], titleStates(titles, rows, TODAY), RATES).map((i) => i.id);
  };
  assert.equal(order(["2026-10-07", "CREDITO CDB", 1130])[0], "right");
  assert.equal(order(["2026-10-07", "CREDITO TESOURO", 1100])[0], "tesouro");
  assert.equal(order(["2026-10-07", "CREDITO", 330])[0], "small");
  assert.ok(!order(["2026-10-07", "CREDITO", 330]).includes("later"));
  // The one already credited gives way to its twin.
  assert.notEqual(order(["2026-10-07", "CREDITO CDB", 330], ["2026-10-07", "CREDITO CDB", 330, "small"])[0], "small");
  // A tax goes with the title credited around that day.
  assert.equal(order(["2026-10-08", "IMPOSTO", -20], ["2026-10-07", "CREDITO", 330, "small"])[0], "small");
});

test("several titles of a kind on one day are told apart by what is tied to each", () => {
  const titles = [title("a"), title("b"), title("c", { amount: 2000 })];
  const rows = statement(START, ["2026-10-07", "CREDITO CDB", 1100, "b"], ["2026-10-07", "CREDITO CDB", 1100], ["2026-10-07", "CREDITO CDB", 2200, "c"]);
  const states = titleStates(titles, rows, TODAY);
  assert.deepEqual(states.map((s) => [s.state, s.received]), [["waiting", null], ["redeemed", 1100], ["redeemed", 2200]]);
  assert.deepEqual(heldTitles(states).map((i) => i.id), ["a"]);
  assert.deepEqual(askedLines(rows, titles).map((t) => t.id), ["l2"]);
});

test("the redeemed ones come newest first, and a missing credit leaves the total open", () => {
  const titles = [title("b"), title("a"), title("late", { amount: 0.1, maturity: noon("2028-01-03") }), title("held", { maturity: "" })];
  const rows: Row[] = [START, ["2026-10-07", "C", 1100, "a"], ["2026-10-07", "C", 990, "b"], ["2026-10-09", "C", 0.3, "late"]];
  const list = redemptions(titleStates(titles, statement(...rows), TODAY));
  assert.deepEqual(list.map((r) => [r.investment.id, r.date, r.amount, r.received, r.result]), [
    ["late", "2026-10-09", 0.1, 0.3, 0.2],
    ["a", "2026-10-07", 1000, 1100, 100],
    ["b", "2026-10-07", 1000, 990, -10],
  ]);
  assert.deepEqual(redemptionTotals(list), { amount: 2000.1, received: 2090.3, result: 90.2 });
  const open = redemptions(titleStates(titles, statement(...rows.filter((r) => r[3] !== "b")), TODAY));
  assert.deepEqual(redemptionTotals(open), { amount: 2000.1, received: null, result: null });
});
