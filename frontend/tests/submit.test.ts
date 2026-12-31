import assert from "node:assert/strict";
import { test } from "node:test";
import { createOnce, newId, submitter } from "../src/lib/submit";

const recorder = () => {
  const shown: { saving: boolean; error: string }[] = [];
  return { shown, run: submitter((s) => shown.push(s)) };
};

test("a second click while saving does nothing", async () => {
  const { run, shown } = recorder();
  let saved = 0;
  let answer = () => {};
  const save = () => new Promise<void>((r) => { saved += 1; answer = r; });
  const first = run(save, "x");
  assert.equal(await run(save, "x"), false);
  answer();
  assert.equal(await first, true);
  assert.equal(saved, 1);
  assert.deepEqual(shown, [{ saving: true, error: "" }, { saving: false, error: "" }]);
});

test("a failure is said, and what comes next goes through", async () => {
  const { run, shown } = recorder();
  const fail = () => Promise.reject({ status: 0 });
  assert.equal(await run(fail, "Não foi possível salvar."), false);
  assert.deepEqual(shown.at(-1), { saving: false, error: "Não foi possível salvar. Servidor sem resposta." });
  assert.equal(await run(fail, () => "Outra coisa."), false);
  assert.equal(shown.at(-1)?.error, "Outra coisa.");
  assert.equal(await run(async () => {}, "x"), true);
  assert.equal(shown.at(-1)?.error, "");
});

test("ids are as PocketBase makes them", () => {
  assert.match(newId(), /^[a-z0-9]{15}$/);
  assert.notEqual(newId(), newId());
});

test("a record already stored takes the data instead of repeating", async () => {
  const taken = { status: 400, response: { data: { id: { code: "validation_not_unique" } } } };
  const store = (error?: unknown) => {
    const calls: unknown[] = [];
    return {
      calls,
      create: async (data: object) => { calls.push(["create", data]); if (error) throw error; return "created"; },
      update: async (id: string, data: object) => { calls.push(["update", id, data]); return "updated"; },
    };
  };
  const fresh = store();
  assert.equal(await createOnce(fresh, { id: "a", name: "x" }), "created");
  const repeated = store(taken);
  assert.equal(await createOnce(repeated, { id: "a", name: "x" }), "updated");
  assert.deepEqual(repeated.calls[1], ["update", "a", { name: "x" }]);
  // Refused for the field of another record: the reason stays.
  const ticker = { status: 400, response: { data: { ticker: { code: "validation_not_unique" } } } };
  assert.equal(await createOnce(store(ticker), { id: "a", ticker: "X" }), "updated");
  const another = { ...store(ticker), update: () => Promise.reject({ status: 404 }) };
  await assert.rejects(createOnce(another, { id: "a", ticker: "X" }), (e) => e === ticker);
  // Any other refusal, or a record without an id of its own, is a failure.
  await assert.rejects(createOnce(store({ status: 400 }), { id: "a" }));
  await assert.rejects(createOnce(store(taken), { name: "x" }));
});
