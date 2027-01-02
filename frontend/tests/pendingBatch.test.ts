import assert from "node:assert/strict";
import { test } from "node:test";
import { accountCategories, cardCategories, partyKey, type AccountTransaction } from "../src/lib/account";
import { personalPending, type PendingItem, type PersonalData } from "../src/lib/pending";
import { NEW_CATEGORY, batchDone, batchRules, batchText, chosenCategory, isNamed, landed, nameOf, sidesOf } from "../src/lib/pendingBatch";
import { bank, purchase } from "./helpers";

const TODAY = "2026-10-15";
const EMPTY: PersonalData = {
  transactions: [], rules: [], profits: [], invoices: [], purchases: [], cardRules: [], settings: [], broker: [], investments: [], fiis: [],
};
const pending = (data: Partial<PersonalData>) => personalPending({ ...EMPTY, ...data }, TODAY);

const transactions = [
  bank("2026-10-01", "Pix enviado para Loja Azul", -10),
  bank("2026-10-02", "Pix enviado para LOJA AZUL", -20),
  bank("2026-10-03", "Pix enviado para Fulano", -30),
  bank("2026-10-04", "Pix recebido de Fulano", 40),
  bank("2026-10-05", "Pix enviado para Casa Verde", -50),
].map((t, n) => ({ ...t, id: `t${n}` })) as AccountTransaction[];
const named = (rules: PersonalData["rules"] = []) => pending({ transactions, rules }).filter(isNamed);
const side = (items: PendingItem[], of: string) => sidesOf(items).find((s) => s.side === of)?.items ?? [];

test("only a name without a category can be selected, once however many entries it has", () => {
  const all = pending({ transactions: transactions.map((t, n) => (n === 4 ? { ...t, balance: 999 } : t)) });
  assert.ok(all.some((i) => i.kind === "Faltam lançamentos" && !isNamed(i)));
  assert.deepEqual(named().map(nameOf), ["out:LOJA AZUL", "out:FULANO", "in:FULANO", "out:CASA VERDE"]);
});

test("income never takes the category of the spending", () => {
  const chosen = named();
  assert.deepEqual(sidesOf(chosen).map((s) => [s.side, s.items.length]), [["out", 3], ["in", 1]]);
  const out = { items: side(chosen, "out"), category: "Compras" };
  const income = side(chosen, "in");
  // Without a category of its own it stays as it is.
  assert.equal(batchText([out, { items: income, category: "" }]), "3 em Compras");
  assert.deepEqual(batchRules([out, { items: income, category: "" }], chosen), [
    { name: "out:LOJA AZUL", category: "Compras" },
    { name: "out:FULANO", category: "Compras" },
    { name: "out:CASA VERDE", category: "Compras" },
  ]);
  const both = [out, { items: income, category: "Renda" }];
  assert.equal(batchText(both), "3 em Compras e 1 em Renda");
  assert.deepEqual(batchRules(both, chosen).at(-1), { name: "in:FULANO", category: "Renda" });
  assert.equal(batchText([]), "");
  // Nor is it offered one.
  assert.ok(accountCategories("out", transactions, []).includes("Compras"));
  assert.ok(!accountCategories("in", transactions, [{ id: "r", party: "out:X", category: "Compras" }]).includes("Compras"));
});

test("the rules saved settle the lines, by the key the form of one uses", () => {
  const chosen = named();
  const rules = batchRules([{ items: side(chosen, "out"), category: "Compras" }], chosen);
  assert.deepEqual(rules.map((r) => r.name).sort(), [...new Set(transactions.filter((t) => t.amount < 0).map(partyKey))].sort());
  const after = named(rules.map((r, n) => ({ id: `r${n}`, party: r.name, category: r.category })));
  assert.deepEqual(after.map(nameOf), ["in:FULANO"]);
});

test("a name settled meanwhile is left alone, and told", () => {
  const chosen = named();
  const parts = [{ items: side(chosen, "out"), category: "Compras" }];
  const now = named([{ id: "r", party: "out:FULANO", category: "Casa" }]);
  const rules = batchRules(parts, now);
  assert.deepEqual(rules.map((r) => r.name), ["out:LOJA AZUL", "out:CASA VERDE"]);
  assert.equal(batchDone(parts, rules, 0), "2 salvos em Compras. 1 já não estava pendente.");
  // One more that the server found with a category.
  assert.equal(batchDone(parts, rules, 1), "1 salvo em Compras. 2 já não estavam pendentes.");
  assert.equal(batchDone(parts, batchRules(parts, chosen), 0), "3 salvos em Compras.");
  assert.equal(batchDone(parts, [], 0), "3 já não estavam pendentes.");
});

test("a save without an answer was made once none of its names is pending", () => {
  const chosen = named();
  const rules = batchRules([{ items: side(chosen, "out"), category: "Compras" }], chosen);
  const stored = rules.map((r, n) => ({ id: `r${n}`, party: r.name, category: r.category }));
  assert.equal(landed(rules, chosen), false);
  assert.equal(landed(rules, named(stored.slice(1))), false);
  assert.equal(landed(rules, named(stored)), true); // the income is still there
});

test("the card has one list, by merchant", () => {
  const purchases = [purchase("Xyz 1", 1, { id: "a", invoice: "i" }), purchase("Abc 2", -1, { id: "b", invoice: "i" })];
  const items = pending({ invoices: [{ id: "i", month: "2026-10" }], purchases }).filter(isNamed);
  assert.deepEqual(sidesOf(items).map((s) => [s.side, s.items.length]), [["card", 2]]);
  assert.deepEqual(batchRules([{ items, category: "Compras" }], items).map((r) => r.name).sort(), ["ABC 2", "XYZ 1"]);
  assert.ok(cardCategories([], [{ id: "r", merchant: "X", category: "Presente" }]).includes("Presente"));
});

test("a category typed again in another case is the one there is", () => {
  const typed = (name: string) => chosenCategory({ selected: NEW_CATEGORY, typed: name }, ["Água", "Compras"]);
  assert.equal(typed(" agua "), "Água");
  assert.equal(typed(" Passeio "), "Passeio");
  assert.equal(typed(" "), "");
  assert.equal(chosenCategory({ selected: "Compras", typed: "x" }, []), "Compras");
});
