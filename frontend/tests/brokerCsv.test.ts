import assert from "node:assert/strict";
import { test } from "node:test";
import { BROKER_COLUMNS, parseBrokerCsv, parseBrokerRows } from "../src/lib/account";
import { decodeText } from "../src/lib/importFile";
import { dateToSerial, serialToDate, type Cell } from "../src/lib/xlsx";

const HEADER = "Liquidação;Lançamento;Valor (R$);Saldo (R$)";
const csv = (...lines: string[]) => [HEADER, ...lines].join("\r\n");
const A = { date: "2026-10-01 12:00:00.000Z", description: "TED RECEBIDA", amount: 1234.56, balance: 1234.56 };
const B = { date: "2026-10-02 12:00:00.000Z", description: "COMPRA CDB", amount: -34.5, balance: 1200.06 };

test("the same statement gives the same rows as a spreadsheet and as a CSV", () => {
  // Two equal lines on a day, told apart by the balance, and an amount with a tail of a float.
  const entries: [day: string, description: string, amount: number, balance: number][] = [
    ["2026-10-01", "TED RECEBIDA", 1000, 1000],
    ["2026-10-02", "RENDIMENTO  ABCD11 10", 0.1 + 0.2, 1000.3],
    ["2026-10-05", "COMPRA; CDB \"UM\"", -100, 900.3],
    ["2026-10-05", "COMPRA; CDB \"UM\"", -100, 800.3],
    ["2026-10-06", "IMPOSTO", -0.05, 800.25],
  ];
  const text = (v: number) => {
    const [int, dec] = Math.abs(v).toFixed(2).split(".");
    return `${v < 0 ? "-" : ""}${int.replace(/\B(?=(\d{3})+$)/g, ".")},${dec}`;
  };
  const cell = (v: string) => `"${v.replaceAll('"', '""')}"`;
  for (const list of [entries, [...entries].reverse()]) {
    const sheet: Cell[][] = [["Extrato"], BROKER_COLUMNS, ...list.map(([d, ...rest]): Cell[] => [dateToSerial(d), ...rest])];
    const file = ["Extrato;;;", HEADER, ...list.map(([d, t, a, b]) => [d.split("-").reverse().join("/"), cell(t), text(a), text(b)].join(";"))].join("\n");
    const rows = parseBrokerRows(sheet);
    assert.equal(rows.length, 5);
    assert.deepEqual(parseBrokerCsv(file), rows);
    assert.deepEqual(parseBrokerCsv(file.replaceAll("\n", "\r\n")), rows);
  }
  assert.equal(serialToDate(dateToSerial("2026-12-14")), "2026-12-14");
  assert.equal(dateToSerial("2026-12-14"), 46370);
});

test("a CSV of the broker is read whatever it was saved as", () => {
  const good = csv("01/10/2026;TED RECEBIDA;1.234,56;1.234,56", "02/10/2026;COMPRA CDB;-34,50;1.200,06");
  assert.deepEqual(parseBrokerCsv(good), [A, B]);
  assert.deepEqual(parseBrokerCsv(`${good}\n\n\n`), [A, B]);
  const latin1 = Uint8Array.from(good, (c) => c.charCodeAt(0));
  for (const bytes of [new TextEncoder().encode(`\uFEFF${good}`), latin1]) assert.deepEqual(parseBrokerCsv(decodeText(bytes)), [A, B]);
  assert.deepEqual(parseBrokerCsv('LIQUIDACAO,LANCAMENTO,VALOR,SALDO\n01/10/2026,TED RECEBIDA,1234.56,"1.234,56"\n02/10/2026,COMPRA CDB,"-R$ 34,50",1200.06'), [A, B]);
  // Another order, and columns the import does not use.
  assert.deepEqual(parseBrokerCsv("Saldo (R$);Mov;Lançamento;Valor (R$);Liquidação\n1.234,56;x;TED RECEBIDA;1.234,56;01/10/2026"), [A]);
});

test("a table ends at a blank row, but not in the middle of the statement", () => {
  const first = "01/10/2026;TED RECEBIDA;1.234,56;1.234,56";
  assert.deepEqual(parseBrokerCsv(csv(first, ";;;", "Lançamentos futuros;;;", HEADER, "09/10/2026;FUTURO;1,00;1.235,56")), [A]);
  assert.throws(() => parseBrokerCsv(csv(first, "", "02/10/2026;COMPRA CDB;-34,50;1.200,06")), /Linha 3 do CSV sem data nem valor no meio/);
});

test("a CSV of the broker that is wrong is refused with its line", () => {
  const first = "01/10/2026;TED RECEBIDA;10,00;10,00";
  const refused = (line: string, why: RegExp) => assert.throws(() => parseBrokerCsv(csv(first, line)), why);
  refused("2026-10-02;B;1,00;11,00", /Linha 3 do CSV não foi/);
  refused("02/10/2026;;1,00;11,00", /Linha 3 do CSV não foi/);
  refused("02/10/2026;B;um;11,00", /Linha 3 do CSV não foi/);
  refused("31/09/2026;B;1,00;11,00", /Linha 3: a data 31\/09\/2026 não existe/);
  refused(`02/10/2026;${"é".repeat(301)};1,00;11,00`, /Linha 3: descrição com mais de 300/);
  refused("02/10/2026;B;1,00;12,00", /saldo não fecha/);
  assert.throws(() => parseBrokerCsv(csv()), /Nenhum lançamento no CSV/);
  assert.throws(() => parseBrokerCsv("Liquidação,Lançamento,Valor,Saldo\n01/10/2026,TED,10,00,10,00"), /Linha 2 do CSV não foi/); // decimal comma unquoted
  assert.throws(() => parseBrokerCsv("Data;Valor\n01/10/2026;1,00"), /sem as colunas Liquidação/);
});
