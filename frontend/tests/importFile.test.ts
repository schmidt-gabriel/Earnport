import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBrokerRows, parseStatementCsv } from "../src/lib/account";
import { parseCardCsv } from "../src/lib/card";
import { parseCompanyCsv } from "../src/lib/companyAccount";
import { decodeBackup, decodeText, failureReason, unsureReason } from "../src/lib/importFile";

const TEXT = "Descrição;Padaria São João";
const latin1 = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

test("reads the accents of a CSV whatever it was saved in", () => {
  const utf8 = new TextEncoder().encode(TEXT);
  const utf16 = Uint8Array.from([0xff, 0xfe, ...[...TEXT].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])]);
  const swapped = Uint8Array.from([0xfe, 0xff, ...[...TEXT].flatMap((c) => [c.charCodeAt(0) >> 8, c.charCodeAt(0) & 255])]);
  for (const bytes of [utf8, Uint8Array.from([0xef, 0xbb, 0xbf, ...utf8]), latin1(TEXT), utf16, swapped]) {
    assert.equal(decodeText(bytes), TEXT);
  }
  // The euro sign and the curly quotes are where Windows-1252 differs from Latin-1.
  assert.equal(decodeText(Uint8Array.from([0x80, 0x93, 0xe1, 0x94])), "€“á”");
  assert.equal(decodeText(new Uint8Array()), "");
});

const bank = (...lines: string[]) => ["Data;Hora;Descricao;Valor;Saldo", ...lines].join("\n");
const card = (...lines: string[]) => ["Data;Estabelecimento;Portador;Valor;Parcela", ...lines].join("\n");
const company = (...lines: string[]) => ["Data,Lançamento,Descrição,Entrada,Saída,Saldo do dia", ...lines].join("\n");

test("a day that does not exist is told with its line", () => {
  assert.throws(
    () => parseStatementCsv(bank("28/02/2026;08:00:00;A;1,00;1,00", "31/02/2026;08:00:00;B;1,00;2,00")),
    /^Error: Linha 3: a data 31\/02\/2026 não existe\.$/,
  );
  assert.throws(() => parseStatementCsv(bank("28/02/2026;25:00:00;A;1,00;1,00")), /Linha 2 do CSV/);
  assert.throws(() => parseCardCsv(card("29/02/2027;A;B;1,00;-")), /Linha 2: a data 29\/02\/2027/);
  // A description of two lines counts as two.
  assert.throws(
    () => parseCompanyCsv(company('03/03/2026,Cartão,"Compra\nLOJA",-,"R$ 1,00","-R$ 1,00"', '32/03/2026,Pix,A,-,"R$ 1,00","-R$ 1,00"')),
    /Linha 4: a data 32\/03\/2026/,
  );
  assert.equal(parseCardCsv(card("29/02/2028;A;B;1,00;-"))[0].date, "2028-02-29");
});

test("a text longer than the database takes is told with its line", () => {
  const long = "é".repeat(301);
  assert.throws(() => parseStatementCsv(bank(`28/02/2026;08:00:00;${long};1,00;1,00`)), /Linha 2: descrição com mais de 300/);
  assert.throws(() => parseCompanyCsv(company(`03/03/2026,Pix,${long},"R$ 1,00",-,"R$ 1,00"`)), /Linha 2: descrição/);
  assert.throws(() => parseCardCsv(card(`28/02/2026;${long};B;1,00;-`)), /Linha 2: estabelecimento com mais de 200/);
  assert.throws(() => parseCardCsv(card(`28/02/2026;A;${long};1,00;-`)), /Linha 2: portador com mais de 100/);
  const head = ["Liquidação", "Lançamento", "Valor (R$)", "Saldo (R$)"];
  assert.throws(() => parseBrokerRows([head, [46297, long, 1, 1]]), /Lançamento 1: descrição/);
  assert.throws(() => parseBrokerRows([head, [46297, "  ", 1, 1]]), /Lançamento 1 da planilha/);
  assert.equal(parseStatementCsv(bank(`28/02/2026;08:00:00;${long.slice(1)};1,00;1,00`)).length, 1);
});

test("a failure tells the reason only when it is for the user", () => {
  const of = (error: unknown) => failureReason(error, "Não deu.");
  assert.equal(of({ status: 422, response: { message: "Lançamento 3: data inválida." } }), "Não deu. Lançamento 3: data inválida.");
  assert.equal(of({ status: 500, response: { message: "Something went wrong." } }), "Não deu.");
  assert.equal(of({ status: 401, response: { message: "The request requires..." } }), "Não deu. Entre de novo.");
  assert.equal(of({ status: 413 }), "Não deu. Arquivo grande demais: o limite é 32 MB.");
  assert.equal(of({ status: 0, response: {} }), "Não deu. Servidor sem resposta.");
  assert.equal(of(new Error("x")), "Não deu.");
  assert.equal(of(undefined), "Não deu.");
});

test("an import without an answer may have been done", () => {
  const of = (error: unknown) => unsureReason(error, "Não deu.", "A importação");
  for (const status of [0, 504]) assert.match(of({ status }), /pode ter sido feita: confira antes de repetir/);
  assert.equal(of({ status: 422, response: { message: "Data inválida." } }), "Não deu. Data inválida.");
});

test("a backup is read only in UTF-8", () => {
  assert.equal(decodeBackup(new TextEncoder().encode('{"a":"João"}')), '{"a":"João"}');
  assert.throws(() => decodeBackup(new Uint8Array([0x7b, 0x4a, 0x6f, 0xe3, 0x6f, 0x7d])), /UTF-8/);
});
