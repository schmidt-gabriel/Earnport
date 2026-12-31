import assert from "node:assert/strict";
import { test } from "node:test";
import type { BrokerTransaction } from "../src/lib/account";
import type { Investment } from "../src/lib/invest";
import {
  heldTitles,
  redemptionTotals,
  redemptions,
  missingCredits,
  titleStates,
} from "../src/lib/titles";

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
  return [s.state, s.received, s.date];
};
const HELD = ["held", null, ""];
const WAITING = ["waiting", null, ""];
const MISSING = ["redeemed", null, "2026-10-07"];

test("a title is held through its maturity day, and then waits for the statement to go past it", () => {
  const past: Row = ["2026-10-09", "TED RECEBIDA", 1];
  assert.deepEqual(one(title("a"), [START, past], "2026-10-07"), HELD);
  assert.deepEqual(one(title("a"), []), WAITING);
  assert.deepEqual(one(title("a"), [START, ["2026-10-06", "TED RECEBIDA", 1]]), WAITING);
  // On its last day the file may have been exported before the credit.
  assert.deepEqual(one(title("a"), [START, ["2026-10-07", "TED RECEBIDA", 1]]), WAITING);
  // Nor before the business day after it, when a holiday or the bank puts it off.
  assert.deepEqual(one(title("a"), [START, ["2026-10-08", "TED RECEBIDA", 1]]), WAITING);
  const friday = title("a", { maturity: noon("2026-10-09") });
  assert.deepEqual(one(friday, [START, ["2026-10-12", "X", 1]]), WAITING);
  assert.equal(one(friday, [START, ["2026-10-13", "X", 1]])[0], "redeemed");
  assert.deepEqual(one(title("a"), [START, past]), MISSING);
  // Matured before the statement begins: it cannot tell.
  assert.deepEqual(one(title("a"), [["2026-10-09", "X", 1], ["2026-10-12", "X", 1]]), WAITING);
});

test("a maturity on a weekend is paid on Monday, across the year too", () => {
  const saturday = title("a", { maturity: noon("2026-10-10") });
  assert.deepEqual(one(saturday, [START, ["2026-10-12", "X", 1]]), WAITING);
  assert.equal(one(saturday, [START, ["2026-10-13", "X", 1]])[0], "waiting");
  assert.equal(one(saturday, [START, ["2026-10-14", "X", 1]])[0], "redeemed");
  // 2027-01-02 is a Saturday.
  const turn = title("a", { maturity: noon("2027-01-02") });
  assert.deepEqual(one(turn, [START, ["2026-12-30", "X", 1], ["2027-01-04", "X", 1]], "2027-01-10"), WAITING);
  assert.deepEqual(one(turn, [START, ["2027-01-06", "X", 1]], "2027-01-10"), ["redeemed", null, "2027-01-02"]);
  assert.deepEqual(one(turn, [START, ["2027-01-04", "CREDITO", 1100, "a"]], "2027-01-10"), ["redeemed", 1100, "2027-01-04"]);
});

test("weeks without an import around the maturity leave it waiting until they come", () => {
  const before: Row = ["2026-10-02", "X", 1];
  assert.deepEqual(one(title("a"), [START, before, ["2026-10-16", "X", 1, "", 900]]), WAITING);
  assert.deepEqual(one(title("a"), [START, before, ["2026-10-08", "CREDITO", 900], ["2026-10-16", "X", 1]]), MISSING);
  // The balance may be the same on both sides: a month with nothing stored is not covered.
  const september = title("a", { maturity: noon("2026-09-16") });
  assert.deepEqual(one(september, [["2026-08-20", "X", 1], ["2026-10-05", "X", 1]]), WAITING);
  // Missing days elsewhere say nothing of this one.
  assert.deepEqual(one(title("a"), [START, ["2026-09-15", "X", 1, "", 50], before, ["2026-10-16", "X", 1]]), MISSING);
});

test("the credit and the taxes tied to a title add up, whatever day each came", () => {
  const rows: Row[] = [START, ["2026-10-07", "CREDITO", 1140, "a"], ["2026-10-07", "IMPOSTO", -21.35, "a"], ["2026-10-09", "IOF", -0.3, "a"]];
  assert.deepEqual(one(title("a"), rows), ["redeemed", 1118.35, "2026-10-07"]);
  // Tied on the last day of the statement, it needs to wait no more.
  assert.deepEqual(one(title("a"), rows.slice(0, 2)), ["redeemed", 1140, "2026-10-07"]);
  // Only the tax: the credit is still to be found.
  assert.deepEqual(one(title("a"), [START, rows[2], ["2026-10-09", "X", 1]]), MISSING);
  // A week later it is no tax of that credit, nor is what is more than it.
  assert.equal(one(title("a"), [rows[0], rows[1], ["2026-10-15", "TAXA", -5, "a"]])[1], 1140);
  assert.equal(one(title("a"), [rows[0], rows[1], ["2026-10-07", "DEBITO", -1140, "a"]])[1], 1140);
});

test("a line tied before the maturity is an early redemption, and one without maturity ends the same way", () => {
  const early: Row[] = [START, ["2026-09-10", "CREDITO", 950, "a"]];
  assert.deepEqual(one(title("a", { maturity: noon("2028-01-03") }), early), ["redeemed", 950, "2026-09-10"]);
  assert.deepEqual(one(title("a", { maturity: "" }), early), ["redeemed", 950, "2026-09-10"]);
  assert.deepEqual(one(title("a", { maturity: "" }), [START, ["2026-10-19", "X", 1]]), HELD);
});

test("a purchase tied to a title is no money received", () => {
  const inv = title("a", { maturity: noon("2028-01-03") });
  for (const text of ["COMPRA | CDB A", "CDB A NOV/2028"]) {
    const bought: Row = ["2026-09-02", text, -1005, "a"];
    assert.deepEqual(one(inv, [START, bought]), HELD);
    const [row] = redemptions(titleStates([inv], statement(START, bought, ["2026-10-05", "CREDITO", 1100, "a"]), TODAY));
    assert.deepEqual([row.received, row.result], [1100, 100]);
  }
  // Bought again beside a coupon: the word says it is no tax.
  assert.equal(one(inv, [START, ["2026-09-10", "CREDITO", 1100, "a"], ["2026-09-10", "COMPRA CDB", -1000, "a"]])[1], 1100);
  // A sale of funds redeems no title.
  assert.deepEqual(one(inv, [START, ["2026-09-10", "NOTA BOLSA", 1500, "a"]]), HELD);
});

test("only one credit of 70% of what was applied redeems before the maturity", () => {
  const inv = title("a", { maturity: noon("2028-01-03") });
  assert.deepEqual(one(inv, [START, ["2026-09-10", "CREDITO", 699.99, "a"]]), HELD);
  assert.deepEqual(one(inv, [START, ["2026-09-10", "CREDITO", 700, "a"]]), ["redeemed", 700, "2026-09-10"]);
});

test("what a title pays along the way never adds up to a redemption, and counts when it comes", () => {
  const inv = title("a", { maturity: noon("2028-01-03") });
  const coupons: Row[] = [START, ...[3, 8, 14, 21, 28].map((d): Row => [`2026-09-${String(d).padStart(2, "0")}`, "JUROS", 200, "a"]), ["2026-09-28", "TAXA", -5, "a"]];
  const states = titleStates([inv], statement(...coupons), TODAY);
  assert.deepEqual([states[0].state, states[0].received, missingCredits(states)], ["held", null, []]);
  assert.deepEqual(one(inv, [...coupons, ["2026-10-01", "CREDITO", 1010, "a"]]), ["redeemed", 2005, "2026-10-01"]);
  // Past the maturity the coupons do not stand for the credit still to be found.
  assert.deepEqual(one(title("a"), [...coupons, ["2026-10-09", "X", 1]]), MISSING);
  // One on the day or after it does, however small: it is all there will be.
  assert.deepEqual(one(title("a"), [START, ["2026-10-07", "CREDITO", 390, "a"], ["2026-10-09", "X", 1]]), ["redeemed", 390, "2026-10-07"]);
});

test("a credit that fell elsewhere is no longer looked for, unless one is tied", () => {
  const rows = statement(START, ["2026-10-09", "X", 1]);
  const missing = (more: Partial<Investment>, broker = rows) => missingCredits(titleStates([title("a", more)], broker, TODAY)).length;
  assert.equal(missing({}), 1);
  assert.equal(missing({ credit_elsewhere: true }), 0);
  // It says nothing of a title still held.
  assert.equal(titleStates([title("a", { credit_elsewhere: true, maturity: "" })], rows, TODAY)[0].state, "held");
});

test("several titles of a kind on one day are told apart by what is tied to each", () => {
  const titles = [title("a"), title("b"), title("c", { amount: 2000 })];
  const rows = statement(START, ["2026-10-07", "CREDITO CDB", 1100, "b"], ["2026-10-07", "CREDITO CDB", 1100], ["2026-10-07", "CREDITO CDB", 2200, "c"]);
  const states = titleStates(titles, rows, TODAY);
  assert.deepEqual(states.map((s) => [s.state, s.received]), [["waiting", null], ["redeemed", 1100], ["redeemed", 2200]]);
  assert.deepEqual(heldTitles(states).map((i) => i.id), ["a"]);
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
