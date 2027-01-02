import assert from "node:assert/strict";
import { test } from "node:test";
import { companyPending, personalPending, type CompanyData, type PendingForm, type PendingItem, type PersonalData } from "../src/lib/pending";
import { FORM_LISTS, currentItem } from "../src/lib/pendingForms";
import { DATA, DAYS } from "./pendingFixture";

const SIDE = { expense: "pj", link: "pj", profit: "pj", category: "pf", purchase: "pf", origin: "pf", title: "pf", prices: "pf" } as const;
const FORMS = Object.keys(FORM_LISTS) as PendingForm[];
const pendingOf = (side: "pj" | "pf", data: object, today: string) =>
  side === "pj" ? companyPending(data as CompanyData, today) : personalPending(data as PersonalData, today);
const today = DAYS[0];
const pj = (more: Partial<CompanyData> = {}) => companyPending({ ...DATA.pj, ...more }, today);
const pf = (more: Partial<PersonalData> = {}) => personalPending({ ...DATA.pf, ...more }, today);
const one = (items: PendingItem[], kind: string, label?: string) => items.find((i) => i.kind === kind && (!label || i.label === label))!;

test("the lists asked for again are all that decides whether the line of a form is pending", () => {
  for (const form of FORMS) {
    const side = SIDE[form];
    const lists: string[] = FORM_LISTS[form];
    const rest = Object.fromEntries(Object.entries(DATA[side]).map(([name, rows]) => [name, lists.includes(name) ? rows : []]));
    for (const day of DAYS) {
      const of = (data: object) => pendingOf(side, data, day).filter((i) => i.opens?.form === form);
      assert.ok(of(DATA[side]).length, form);
      assert.deepEqual(of(rest), of(DATA[side]), form);
    }
  }
});

test("a line opens on what is stored now", () => {
  const chosen = one(pj(), "Atrasada", "Curso");
  const changed = DATA.pj.expenses.map((x) => (x.payee === "Curso" ? { ...x, amount: 95 } : x));
  assert.equal(currentItem(chosen, pj({ expenses: changed }))?.amount, 95);
});

test("a line settled meanwhile opens nothing", () => {
  const rentOf = (more: object = {}) => companyPending({ ...DATA.pj, ...more }, DAYS[1]);
  const rent = rentOf().find((i) => i.label === "Aluguel" && i.opens?.period === "2026-10")!;
  const registered = { ...DATA.pj.expenses[0], id: "rentpaid0000000", date: "2026-10-30 12:00:00.000Z", payee: "Aluguel", paid: true };
  assert.equal(currentItem(rent, rentOf({ expenses: [...DATA.pj.expenses, registered] })), undefined);

  const irrf = one(pj(), "IRRF fora da regra");
  assert.equal(currentItem(irrf, pj({ profits: [] })), undefined);

  const undated = one(pf(), "Sem data de aplicação");
  const dated = DATA.pf.investments.map((i) => (i.id === undated.opens!.item ? { ...i, applied_at: "2026-08-03 12:00:00.000Z" } : i));
  assert.equal(currentItem(undated, pf({ investments: dated })), undefined);
});

test("a file imported again changes the ids, not the line", () => {
  const renew = <T extends { id: string }>(rows: T[]) => rows.map((r) => ({ ...r, id: `n${r.id.slice(1)}` }));
  const entry = one(pj(), "Sem registro");
  const again = currentItem(entry, pj({ transactions: renew(DATA.pj.transactions) }))!;
  assert.notEqual(again.opens!.item, entry.opens!.item);
  assert.equal(again.label, entry.label);

  // A name goes by itself, however many entries it has now.
  const name = one(pf(), "Não identificado");
  const last = DATA.pf.transactions.find((t) => t.id === name.opens!.item)!;
  const more = pf({ transactions: [...DATA.pf.transactions, { ...last, id: "another00000000", date: "2026-10-14 20:00:00.000Z" }] });
  assert.equal(currentItem(name, more)?.opens!.item, "another00000000");
});

test("who was paid is not taken for the same name paying", () => {
  const entry = { position: 0, created: "2026-10-14 15:00:00.000Z", balance: 0, category: "" };
  const transactions = [
    { ...entry, id: "paid", date: "2026-10-01 12:00:00.000Z", description: "Pix enviado para Fulano", amount: -5 },
    { ...entry, id: "received", date: "2026-10-02 12:00:00.000Z", description: "Pix recebido de Fulano", amount: 5 },
  ];
  const of = (rules: object[]) => personalPending({ ...DATA.pf, transactions, rules: rules as PersonalData["rules"] }, today).filter((i) => i.opens?.name);
  const [paid, received] = of([]).filter((i) => i.label === "Fulano");
  assert.deepEqual([paid.opens!.name, received.opens!.name], ["out:FULANO", "in:FULANO"]);
  const settled = of([{ id: "r", party: "out:FULANO", category: "Compras" }]);
  assert.equal(currentItem(paid, settled), undefined);
  assert.equal(currentItem(received, settled)?.opens!.item, "received");
});
