import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_CDI, isFetched, isTesouro, monthsAgo, oldSince, portfolioTotals, positions, ratesOf, ratesToSave,
  storedRates, typedRate, type Investment, type StoredRates,
} from "../src/lib/invest";
import { heldTitles, titleStates } from "../src/lib/titles";

test("a CDI of 0 or missing is not informed, and estimates use the default", () => {
  for (const settings of [undefined, {}, { cdi_rate: 0 }]) {
    assert.equal(storedRates(settings).cdi, null);
    assert.equal(ratesOf(settings).cdi, DEFAULT_CDI);
  }
  assert.equal(storedRates({ cdi_rate: 10.5 }).cdi, 10.5);
  assert.equal(ratesOf({ cdi_rate: 10.5 }).cdi, 10.5);
});

test("an IPCA or Selic of 0 is a real 0% only with its flag", () => {
  const cdi = 10;
  assert.deepEqual(ratesOf({ cdi_rate: cdi }), { cdi, ipca: null, selic: null });
  assert.deepEqual(ratesOf({ cdi_rate: cdi, ipca_rate: 0, selic_rate: 0 }), { cdi, ipca: null, selic: null });
  assert.deepEqual(ratesOf({ cdi_rate: cdi, ipca_rate: 0, ipca_rate_set: true, selic_rate_set: true }), { cdi, ipca: 0, selic: 0 });
  assert.deepEqual(ratesOf({ cdi_rate: cdi, ipca_rate: 4.5, ipca_rate_set: true }), { cdi, ipca: 4.5, selic: null });
});

const day = (date: string) => `${date} 12:00:00.000Z`;
const TODAY = "2026-10-15";
const TYPED: StoredRates = { cdi_rate: 14.9, ipca_rate: 4.5, ipca_rate_set: true, selic_rate: 15, selic_rate_set: true };

test("the rates of Banco Central are used, each once it has come, unless turned off", () => {
  const typed = { cdi: 14.9, ipca: 4.5, selic: 15 };
  assert.deepEqual(ratesOf(TYPED), typed); // automatic, and nothing fetched yet
  const some = { ...TYPED, bcb_cdi: 13.65, bcb_cdi_at: day("2026-10-15"), bcb_ipca: 0, bcb_ipca_at: day("2026-10-15") };
  assert.deepEqual(ratesOf(some), { cdi: 13.65, ipca: 0, selic: 15 });
  assert.deepEqual(ratesOf({ ...some, rates_mode: "auto" }), { cdi: 13.65, ipca: 0, selic: 15 });
  assert.deepEqual(ratesOf({ ...some, rates_mode: "manual" }), typed);
  assert.deepEqual([isFetched("cdi", some), isFetched("selic", some), isFetched("cdi", undefined)], [true, false, false]);
  // What PocketBase answers for a record without any of it.
  assert.deepEqual(ratesOf({ ...TYPED, rates_mode: "", bcb_cdi: 0, bcb_cdi_at: "", bcb_cdi_date: "" }), typed);
});

test("a typed rate is old after 90 days, a fetched one 10 days after the last answer", () => {
  const typed = (date: string): StoredRates => ({ ...TYPED, rates_mode: "manual", cdi_typed_at: date });
  assert.equal(oldSince("cdi", typed(day("2026-07-17")), TODAY), "");
  assert.equal(oldSince("cdi", typed(day("2026-07-16")), TODAY), "2026-07-16");
  assert.equal(oldSince("cdi", typed(""), TODAY), "");
  const fetched = (at: string): StoredRates => ({ ...TYPED, cdi_typed_at: day("2026-01-01"), bcb_cdi: 13, bcb_cdi_date: day("2026-01-01"), bcb_cdi_at: at });
  assert.equal(oldSince("cdi", fetched(day("2026-10-05")), TODAY), "");
  assert.equal(oldSince("cdi", fetched(day("2026-10-04")), TODAY), "2026-10-04");
  assert.equal(oldSince("cdi", { ...TYPED, cdi_typed_at: day("2026-01-01") }, TODAY), "");
  assert.equal(oldSince("cdi", { ...TYPED, bcb_waiting_since: day("2026-10-04") }, TODAY), "2026-10-04");
  assert.equal(oldSince("cdi", undefined, TODAY), "");
  assert.equal(monthsAgo("2026-02-10", TODAY), "há 8 meses");
});

test("saving dates what was typed, and turning the update on or off loses nothing", () => {
  const manual: StoredRates = { ...TYPED, rates_mode: "manual", cdi_typed_at: day("2026-01-10"), ipca_typed_at: day("2026-02-10") };
  const today = day(TODAY);
  // Only the CDI changes; the Selic had no date, and starts to count.
  assert.deepEqual(ratesToSave(manual, false, { cdi: 13 }, TODAY), { cdi_rate: 13, cdi_typed_at: today, selic_typed_at: today });
  assert.deepEqual(ratesToSave(manual, false, { ipca: null }, TODAY), {
    ipca_rate: 0, ipca_rate_set: false, ipca_typed_at: "", selic_typed_at: today,
  });
  // Nothing changed: they all still hold.
  assert.deepEqual(ratesToSave(manual, false, {}, TODAY), { cdi_typed_at: today, ipca_typed_at: today, selic_typed_at: today });
  assert.deepEqual(ratesToSave({ rates_mode: "manual", cdi_rate: 13 }, false, {}, TODAY), { cdi_typed_at: today });

  const on = ratesToSave(manual, true, {}, TODAY);
  assert.deepEqual(on, { rates_mode: "auto", bcb_waiting_since: "" });
  const automatic = { ...manual, ...on, bcb_cdi: 12, bcb_cdi_at: today };
  assert.equal(ratesOf(automatic).cdi, 12);
  assert.deepEqual(ratesToSave(automatic, true, {}, TODAY), {});
  // Off again, an old rate is not made new.
  const off = ratesToSave(automatic, false, {}, TODAY);
  assert.deepEqual(off, { rates_mode: "manual", bcb_waiting_since: "", selic_typed_at: today });
  assert.deepEqual(ratesOf({ ...automatic, ...off }), { cdi: 14.9, ipca: 4.5, selic: 15 });
  assert.deepEqual(typedRate("cdi", 0, TODAY), { cdi_rate: 0, cdi_typed_at: "" });
  assert.deepEqual(typedRate("ipca", 0, TODAY), { ipca_rate: 0, ipca_rate_set: true, ipca_typed_at: today });
});

// Renda Fixa, Tesouro Direto and Conta investimento estimate the titles with ratesOf.
test("the pages agree on the titles and their rates", () => {
  const title = (id: string, more: Partial<Investment>): Investment => ({
    id, name: id, kind: "cdb", indexer: "cdi", rate_pct: 100, amount: 1000, applied_at: day("2026-01-05"), maturity: day("2027-01-05"), ...more,
  });
  const all = [
    title("cdb", {}), title("lci", { kind: "lci_lca", indexer: "ipca", rate_pct: 5 }), title("tesouro", { kind: "tesouro", indexer: "selic", rate_pct: 0 }),
  ];
  const fetched: StoredRates = {
    ...TYPED, bcb_cdi: 13.65, bcb_cdi_at: day(TODAY), bcb_ipca: 4.82, bcb_ipca_at: day(TODAY), bcb_selic: 13.75, bcb_selic_at: day(TODAY),
  };
  const now = new Date(2026, 9, 15, 12);
  const total = (titles: Investment[], s: StoredRates) => portfolioTotals(positions(titles, ratesOf(s), now));
  const results = [fetched, { ...fetched, rates_mode: "manual" as const }].map((s) => {
    const [fixed, tesouro, account] = [all.filter((i) => !isTesouro(i)), all.filter(isTesouro), all].map((titles) => total(titles, s));
    assert.equal(account.amount, 3000);
    assert.ok(Math.abs(fixed.result + tesouro.result - account.result) < 1e-9);
    return account.result;
  });
  assert.notEqual(results[0], results[1]); // they do follow them
});

test("a title waiting for the statement is worth what the rates in use give on its maturity", () => {
  const title: Investment = {
    id: "t", name: "t", kind: "lci_lca", indexer: "cdi", rate_pct: 100, amount: 1000, applied_at: day("2025-10-13"), maturity: day("2026-10-13"),
  };
  const settings: StoredRates = { ...TYPED, bcb_cdi: 13.65, bcb_cdi_at: day(TODAY) };
  const worth = (s: StoredRates, on: string) => {
    const [p] = positions(heldTitles(titleStates([title], [], on)), ratesOf(s), new Date(`${on}T12:00:00`));
    return [p.matured, p.today!.net, p.atMaturity!.net];
  };
  const [matured, now, atMaturity] = worth(settings, TODAY);
  assert.equal(matured, true);
  assert.equal(now, atMaturity); // it stopped growing there
  assert.deepEqual(worth(settings, "2026-12-15"), [true, now, atMaturity]);
  assert.deepEqual(worth(settings, "2026-10-13"), [false, now, atMaturity]);
  assert.deepEqual(worth({ cdi_rate: 13.65 }, TODAY), [true, now, atMaturity]);
  assert.notEqual(worth({ ...settings, rates_mode: "manual" }, TODAY)[1], now);
});

test("saving Taxas sends nothing of the notices nor of Banco Central", () => {
  for (const automatic of [true, false])
    for (const rates_mode of ["auto", "manual"] as const)
      for (const typed of [{}, { cdi: 13, ipca: null, selic: 14 }])
        for (const key of Object.keys(ratesToSave({ ...TYPED, rates_mode }, automatic, typed, TODAY)))
          assert.match(key, /^(rates_mode|bcb_waiting_since|(cdi|ipca|selic)_(rate|rate_set|typed_at))$/);
});
