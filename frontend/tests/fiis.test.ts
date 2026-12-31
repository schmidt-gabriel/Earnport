import assert from "node:assert/strict";
import { test } from "node:test";
import { brokerKind, brokerSummary, fundIncome, type BrokerTransaction } from "../src/lib/account";
import { statementCover } from "../src/lib/coverage";
import { dividendNotice, fiiTotals, oldPrices, priceDay, receivedDividends, statementDividends, type FiiHolding } from "../src/lib/fiis";

const fund = (ticker: string): FiiHolding => ({ id: `id-${ticker}`, ticker, quantity: 10, average_price: 10, current_price: 11 });
const ABCD = fund("ABCD11");
const typed = (date: string, amount: number, ticker = "ABCD11") =>
  ({ id: `typed-${date}`, fii: `id-${ticker}`, payment_date: `${date} 12:00:00.000Z`, amount });

// A statement whose balances follow, but for the `jump` before a line.
type Row = [day: string, description: string, amount: number, jump?: number];
function statement(...rows: Row[]): BrokerTransaction[] {
  let balance = 100;
  return rows.map(([day, description, amount, jump = 0], i) => ({
    id: `line${i}`, date: `${day} 12:00:00.000Z`, description, amount, balance: (balance += amount + jump),
  }));
}
const pay = (day: string, amount: number, ticker = "ABCD11"): Row => [day, `RENDIMENTO ${ticker} 10`, amount];
const ted = (day: string, jump = 0): Row => [day, "TED RECEBIDA", 1, jump];
const seen = (broker: BrokerTransaction[], records: ReturnType<typeof typed>[], fiis = [ABCD]) =>
  receivedDividends(broker, fiis, records).map((d) => `${d.date.slice(5, 10)} ${d.ticker} ${d.amount}${d.typed ? " typed" : ""}`);

test("a line is the income of a fund by its text", () => {
  const of = (text: string) => fundIncome(text)?.ticker ?? null;
  assert.equal(of("RENDIMENTO ABCD11 10"), "ABCD11");
  assert.equal(of("Rendimentos de exemplo - ABCD11 S/ 1.000"), "ABCD11");
  assert.equal(of("RENDIMENTO FII EXEMPLO CRI ABCD11 10"), "ABCD11");
  assert.equal(fundIncome("RENDIMENTO FII EXEMPLO CRI ABCD11 10")?.sure, true);
  assert.equal(of("RENDIMENTO ABCD13 10"), "ABCD13"); // a subscription receipt pays too
  for (const text of [
    "RENDIMENTO TESOURO IPCA 2035",
    "JUROS TESOURO PREFIXADO 10",
    "JUROS S/ CAPITAL PRÓPRIO ABCD11 10",
    "JCP ABCD4 10",
    "DIVIDENDOS ABCD3 10",
    "RENDIMENTO ABCD4 10",
    "RENDIMENTO CDB EXEMPLO",
    "DIVIDENDOS ABCD11 10",
    "AMORTIZACAO ABCD11 10",
    "RENDIMENTO ABCD11 E WXYZ11",
    "TED RECEBIDA",
  ]) assert.equal(of(text), null, text);
});

test("what only may be a fund counts when that fund is registered", () => {
  const broker = statement(["2026-10-05", "RENDIMENTO EXEMPLO CRI ABCD11 10", 7], ["2026-10-06", "RENDIMENTO DEBENTURE WXYZ11 10", 8]);
  assert.deepEqual(statementDividends(broker, []), []);
  assert.deepEqual(statementDividends(broker, [ABCD]).map((d) => d.amount), [7]);
});

test("a dividend is a Rendimento even when the ticker starts like another kind", () => {
  assert.equal(brokerKind(statement(["2026-10-05", "RENDIMENTO CRAX11 10", 7])[0]), "Rendimentos");
  assert.equal(brokerKind(statement(["2026-10-05", "COMPRA | CRA EXEMPLO", -7])[0]), "Renda Fixa");
  assert.equal(brokerSummary(statement(pay("2026-10-05", 7))).earnings, 7);
});

test("a payment taken back is left out, with its reversal", () => {
  const broker = statement(
    pay("2026-09-10", 7),
    pay("2026-10-10", 7),
    ["2026-10-12", "ESTORNO RENDIMENTO ABCD11 10", -7],
    pay("2026-10-12", 7.5),
    ["2026-10-14", "RENDIMENTO ABCD11 10", -1],
  );
  assert.deepEqual(seen(broker, []), ["10-12 ABCD11 7.5", "09-10 ABCD11 7"]);
});

test("a typed payment near an edge gives way to a line of almost its amount", () => {
  const cut = statement(ted("2026-10-01"), pay("2026-10-20", 7.05));
  assert.deepEqual(seen(cut, [typed("2026-10-21", 7)]), ["10-20 ABCD11 7.05"]);
  assert.deepEqual(seen(cut, [typed("2026-10-21", 9)]), ["10-21 ABCD11 9 typed", "10-20 ABCD11 7.05"]);
  assert.deepEqual(seen(cut, [typed("2026-10-26", 7)]), ["10-26 ABCD11 7 typed", "10-20 ABCD11 7.05"]);
});

test("one payment in two lines is both", () => {
  assert.deepEqual(seen(statement(ted("2026-10-01"), pay("2026-10-10", 7), pay("2026-10-10", 3), ted("2026-10-20")), [typed("2026-10-10", 10)]),
    ["10-10 ABCD11 7", "10-10 ABCD11 3"]);
});

test("the statement is the only source for the days it covers", () => {
  const broker = statement(ted("2026-10-01"), pay("2026-10-10", 7), ted("2026-10-20"));
  const records = [typed("2026-09-10", 5), typed("2026-10-10", 7), typed("2026-10-15", 99), typed("2026-11-10", 6)];
  assert.deepEqual(seen(broker, records), ["11-10 ABCD11 6 typed", "10-10 ABCD11 7", "09-10 ABCD11 5 typed"]);
  assert.deepEqual(seen([], records.slice(0, 1)), ["09-10 ABCD11 5 typed"]);
});

test("no double count and no hole on the first and last days", () => {
  const cut = statement(pay("2026-10-10", 7), ted("2026-10-15"), pay("2026-11-10", 6));
  // The same payment, on its day or typed a weekend off.
  assert.deepEqual(seen(cut, [typed("2026-10-10", 7), typed("2026-11-12", 6)]), ["11-10 ABCD11 6", "10-10 ABCD11 7"]);
  assert.deepEqual(seen(cut, [typed("2026-10-08", 7), typed("2026-11-10", 6.01)]), ["11-10 ABCD11 6", "10-10 ABCD11 7"]);
  // Another fund paid on the day the file was cut.
  assert.deepEqual(seen(cut, [typed("2026-11-10", 6, "WXYZ11")], [ABCD, fund("WXYZ11")]),
    ["11-10 ABCD11 6", "11-10 WXYZ11 6 typed", "10-10 ABCD11 7"]);
});

test("a gap between statements keeps what was typed in it", () => {
  const gap = statement(ted("2026-08-01"), ted("2026-08-20"), ted("2026-10-05", 50), ted("2026-10-20"));
  const records = [typed("2026-08-10", 1), typed("2026-08-25", 2), typed("2026-09-10", 3), typed("2026-10-10", 4)];
  assert.deepEqual(seen(gap, records), ["09-10 ABCD11 3 typed", "08-25 ABCD11 2 typed"]);
  // The balance may be the same on both sides: a month with nothing stored is not covered.
  const quiet = statement(ted("2026-08-01"), ted("2026-08-20"), ted("2026-10-05"), ted("2026-10-20"));
  assert.deepEqual(seen(quiet, records), ["09-10 ABCD11 3 typed"]);
});

test("the cover of each day", () => {
  const cover = statementCover(statement(ted("2026-08-01"), ted("2026-08-20"), ted("2026-08-25", 50), ted("2026-08-28")));
  const days = ["2026-07-31", "2026-08-01", "2026-08-10", "2026-08-20", "2026-08-22", "2026-08-25", "2026-08-26", "2026-08-28", "2026-08-29"];
  assert.deepEqual(days.map(cover), ["none", "part", "full", "part", "none", "part", "full", "part", "none"]);
  assert.equal(statementCover([])("2026-08-01"), "none");
});

test("a fund that is not registered still counts in the total", () => {
  const broker = statement(pay("2026-10-10", 7), pay("2026-10-11", 3, "WXYZ11"));
  assert.equal(fiiTotals([ABCD], receivedDividends(broker, [ABCD], [])).dividends, 10);
});

test("the notice stays until the month has its first import", () => {
  const broker = statement(ted("2026-10-20"));
  assert.equal(dividendNotice([], "2026-10-01"), "Os proventos chegam com o extrato da corretora.");
  assert.equal(dividendNotice(broker, "2026-10-31"), "");
  assert.equal(dividendNotice(broker, "2026-11-01"), "Proventos depois de 20/10/2026 chegam com o extrato.");
});

test("a price is old after 30 days, or when nobody told its day", () => {
  const isOld = (quoted_at: string | undefined, today: string, more: Partial<FiiHolding> = {}) =>
    oldPrices([{ ...ABCD, quoted_at, ...more }], today).length === 1;
  const noon = (day: string) => `${day} 12:00:00.000Z`;
  assert.equal(isOld(noon("2026-09-15"), "2026-10-15"), false); // 30 days
  assert.equal(isOld(noon("2026-09-14"), "2026-10-15"), true); // 31
  assert.equal(isOld(noon("2026-01-30"), "2026-03-01"), false); // across a short month
  assert.equal(isOld(noon("2026-01-29"), "2026-03-01"), true);
  for (const missing of ["", undefined]) assert.equal(isOld(missing, "2026-10-15"), true);
  assert.equal(isOld(noon("2026-10-15"), "2026-10-15"), false);
  assert.equal(isOld(noon("2027-10-15"), "2026-10-15"), false); // ahead of today
  // Not held, whatever its price; and one with no price is shown at its cost.
  assert.equal(isOld("", "2026-10-15", { quantity: 0 }), false);
  assert.equal(isOld(noon("2026-10-15"), "2026-10-15", { current_price: 0 }), true);
});

test("the day of a price is the one typed, in any time zone", () => {
  const zone = process.env.TZ;
  try {
    for (const tz of ["UTC", "America/Sao_Paulo", "Pacific/Kiritimati", "Pacific/Pago_Pago", "America/New_York"]) {
      process.env.TZ = tz;
      // Any time stored on a day is that day, and a change of the clock in between is not a day.
      for (const time of ["00:00:00.000Z", "12:00:00.000Z", "23:59:59.000Z"]) {
        const old = (day: string, today: string) => oldPrices([{ ...ABCD, quoted_at: `${day} ${time}` }], today).length;
        assert.deepEqual([old("2026-02-20", "2026-03-22"), old("2026-02-20", "2026-03-23")], [0, 1], `${tz} ${time}`);
      }
    }
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});

test("a price that changes is of today, and one put back keeps its day", () => {
  const stored = { current_price: 11, quoted_at: "2026-03-12 12:00:00.000Z" };
  assert.equal(priceDay(stored, 11.5, "2026-10-15"), "2026-10-15");
  assert.equal(priceDay(stored, null, "2026-10-15"), "2026-10-15"); // emptied, on the way to another
  assert.equal(priceDay(stored, 11, "2026-10-15"), "2026-03-12");
  assert.equal(priceDay({ current_price: 11 }, 11, "2026-10-15"), "");
});
