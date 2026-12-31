import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { parseBrokerCsv, parseStatementCsv } from "../src/lib/account";
import { parseCardCsv } from "../src/lib/card";
import { parseCompanyCsv } from "../src/lib/companyAccount";
import { decodeText } from "../src/lib/importFile";

// The files "Baixar exemplo" gives, each read as its import reads it.
const FOLDER = new URL("../public/exemplos/", import.meta.url);
const PARSERS = {
  "exemplo-conta.csv": parseStatementCsv,
  "exemplo-conta-cnpj.csv": parseCompanyCsv,
  "exemplo-cartao.csv": parseCardCsv,
  "exemplo-conta-investimento.csv": parseBrokerCsv,
};
const textOf = (name: string) => decodeText(readFileSync(new URL(name, FOLDER)));

test("every example is accepted by its own import, and only by it", () => {
  assert.deepEqual(readdirSync(FOLDER).sort(), Object.keys(PARSERS).sort());
  for (const name of Object.keys(PARSERS)) {
    for (const [other, parse] of Object.entries(PARSERS)) {
      if (other === name) assert.equal(parse(textOf(name)).length, 3, name);
      else assert.throws(() => parse(textOf(name)), /sem as colunas .*Valor|Envie o CSV do extrato da conta CNPJ/, `${name} as ${other}`);
    }
  }
});

// The server only removes what is stored strictly between the first and last dates of a statement.
test("an example says so in every row, and has nothing between its first and last dates", () => {
  for (const name of Object.keys(PARSERS)) {
    const [, ...rows] = textOf(name).trim().split("\n");
    for (const row of rows) assert.match(row, /exemplo/i);
  }
  for (const name of ["exemplo-conta.csv", "exemplo-conta-cnpj.csv", "exemplo-conta-investimento.csv"] as const) {
    assert.equal(new Set(PARSERS[name](textOf(name)).map((r) => r.date)).size, 2, name);
  }
});
