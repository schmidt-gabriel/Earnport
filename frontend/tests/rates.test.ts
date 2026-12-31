import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_CDI, isFetched, monthsAgo, oldSince, ratesOf, ratesToSave, storedRates, typedRate, type StoredRates } from "../src/lib/invest";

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
