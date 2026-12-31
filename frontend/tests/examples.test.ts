import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { BROKER_COLUMNS, parseBrokerRows } from "../src/lib/account";
import { EXAMPLES, refuseExample, type ExampleFile } from "../src/lib/examples";
import { decodeText } from "../src/lib/importFile";
import { dateToSerial } from "../src/lib/xlsx";

// The files "Baixar exemplo" gives, each read as its import reads it.
const FOLDER = new URL("../public/exemplos/", import.meta.url);
const NAMES = Object.keys(EXAMPLES) as ExampleFile[];
const textOf = (name: string) => decodeText(readFileSync(new URL(name, FOLDER)));

test("every example is accepted by its own import, and only by it", () => {
  assert.deepEqual(readdirSync(FOLDER).sort(), [...NAMES].sort());
  for (const name of NAMES) {
    for (const [other, { parse }] of Object.entries(EXAMPLES)) {
      if (other === name) assert.equal(parse(textOf(name)).length, 3, name);
      else assert.throws(() => parse(textOf(name)), /sem as colunas .*Valor|Envie o CSV do extrato da conta CNPJ/, `${name} as ${other}`);
    }
  }
});

// The server only removes what is stored strictly between the first and last dates of a statement.
test("an example says so in every row, and has nothing between its first and last dates", () => {
  for (const name of NAMES) {
    const [, ...rows] = textOf(name).trim().split("\n");
    for (const row of rows) assert.match(row, /exemplo/i);
  }
  for (const name of ["exemplo-conta.csv", "exemplo-conta-cnpj.csv", "exemplo-conta-investimento.csv"] as const) {
    assert.equal(new Set(EXAMPLES[name].parse(textOf(name)).map((r) => r.date)).size, 2, name);
  }
});

test("the file given is the one the import knows", () => {
  for (const name of NAMES) assert.equal(textOf(name).replace(/^\uFEFF/, ""), EXAMPLES[name].text, name);
});

test("an example sent back is refused, and only that", () => {
  const why = /Este é o arquivo de exemplo/;
  for (const name of NAMES) {
    const rows: object[] = EXAMPLES[name].parse(textOf(name));
    assert.throws(() => refuseExample(name, rows), why, name);
    assert.throws(() => refuseExample(name, rows.slice(1)), why, name);
    // One row of the user's, or any field of an example row that differs, makes it the user's.
    const [first, ...rest] = rows;
    refuseExample(name, [...rows, { ...first, amount: 1.23 }]);
    for (const other of [{ amount: 1.23 }, { date: "2026-10-01 12:00:00.000Z" }]) refuseExample(name, [{ ...first, ...other }]);
    refuseExample(name, [{ ...first, amount: 1.23 }, ...rest]);
    for (const another of NAMES) if (another !== name) refuseExample(another, rows);
  }
  // The word alone means nothing.
  refuseExample("exemplo-conta.csv", [{ date: "2026-03-02 09:15:00.000Z", description: "Exemplo mercado", amount: -5, balance: 5 }]);
  // The broker's example saved as a spreadsheet is still the example.
  const day = dateToSerial("2026-03-02");
  const sheet = [BROKER_COLUMNS, [day, "TED RECEBIDA EXEMPLO", 1000, 1000], [day, "COMPRA CDB EXEMPLO", -900, 100]];
  assert.throws(() => refuseExample("exemplo-conta-investimento.csv", parseBrokerRows(sheet)), why);
});
