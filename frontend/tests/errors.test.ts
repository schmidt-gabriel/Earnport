import assert from "node:assert/strict";
import { test } from "node:test";
import { batchFailure, failureText, loginError } from "../src/lib/errors";

test("a failure says when it was the server that did not answer", () => {
  const text = "Não foi possível salvar a remessa.";
  assert.equal(failureText(text, { status: 0 }), `${text} Servidor sem resposta.`);
  assert.equal(failureText(text, { status: 502 }), `${text} Servidor sem resposta.`);
  assert.equal(failureText(text, { status: 400 }), text);
  assert.equal(failureText(text, new Error("x")), text);
});

test("only a refusal of the server blames the credentials", () => {
  assert.equal(loginError({ status: 400 }), "Credenciais inválidas.");
  assert.equal(loginError({ status: 400 }, "Senha atual incorreta."), "Senha atual incorreta.");
  for (const status of [0, 502, 504]) assert.match(loginError({ status }), /Servidor sem resposta/);
  assert.equal(loginError({ status: 500 }), "Não foi possível entrar.");
  assert.match(loginError({ status: 429 }), /Muitas tentativas/);
});

test("a batch refused says what to do about it", () => {
  const text = "Não foi possível salvar.";
  const refused = (requests: unknown) => ({ status: 400, response: { data: { requests } } });
  assert.equal(batchFailure(text, { status: 403 }), `${text} Atualize o servidor.`);
  assert.equal(batchFailure(text, refused({ code: "validation_length_out_of_range" })), `${text} Registros demais no mês.`);
  assert.equal(batchFailure(text, refused({ 0: { code: "batch_request_failed" } })), text);
  assert.equal(batchFailure(text, { status: 0 }), `${text} Servidor sem resposta.`);
});
