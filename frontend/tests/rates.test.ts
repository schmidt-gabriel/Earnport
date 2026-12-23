import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_CDI, ratesOf, storedRates } from "../src/lib/invest";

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
