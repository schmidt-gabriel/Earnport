import assert from "node:assert/strict";
import { test } from "node:test";
import { irRate, maturesTooSoon, portfolioTotals, positionOf, positions, type Investment } from "../src/lib/invest";

const RATES = { cdi: 10, ipca: null, selic: null };
const TODAY = new Date(2026, 9, 1, 8);
const title = (more: Partial<Investment>): Investment => ({
  id: "i",
  name: "CDB A",
  kind: "cdb",
  indexer: "cdi",
  rate_pct: 100,
  amount: 1000,
  applied_at: "2025-10-01 12:00:00.000Z",
  ...more,
});
const cents = (v?: number) => Math.round((v ?? 0) * 100) / 100;

test("the income tax falls with time", () => {
  assert.deepEqual([180, 181, 360, 361, 720, 721].map(irRate), [0.225, 0.2, 0.2, 0.175, 0.175, 0.15]);
});

test("a year at 100% of the CDI, taxed on a CDB and exempt on an LCI", () => {
  const cdb = positionOf(title({}), RATES, TODAY);
  assert.deepEqual([cdb.days, cents(cdb.today?.grossGain), cents(cdb.today?.netGain)], [365, 100, 82.5]);
  assert.equal(cents(positionOf(title({ kind: "lci_lca" }), RATES, TODAY).today?.netGain), 100);
});

test("a title stops at its maturity, and one applied later is pending", () => {
  const matured = positionOf(title({ maturity: "2026-04-01 12:00:00.000Z" }), RATES, TODAY);
  assert.deepEqual([matured.matured, matured.days], [true, 182]);
  assert.ok(!positionOf(title({ maturity: "2026-10-01 12:00:00.000Z" }), RATES, TODAY).matured);
  assert.ok(positionOf(title({ applied_at: "2026-10-02 12:00:00.000Z" }), RATES, TODAY).pending);
  assert.ok(!positionOf(title({ applied_at: "2026-10-01 12:00:00.000Z" }), RATES, TODAY).pending);
});

test("the typed value wins over the estimate, and a missing IPCA leaves the total incomplete", () => {
  const list = positions([title({ current_value: 1200 }), title({ indexer: "ipca", rate_pct: 6 })], RATES, TODAY);
  const totals = portfolioTotals(list);
  assert.deepEqual([totals.amount, totals.value, totals.result, totals.incomplete], [2000, 2200, 200, true]);
});

test("a title cannot mature before it was applied", () => {
  assert.equal(maturesTooSoon("2026-03-10", "2026-03-09"), true);
  assert.equal(maturesTooSoon("2026-03-10", "2026-03-10"), false);
  assert.equal(maturesTooSoon("2026-03-10", ""), false);
  assert.equal(maturesTooSoon("", "2026-03-09"), false);
});
