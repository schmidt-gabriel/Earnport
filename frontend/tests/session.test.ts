import assert from "node:assert/strict";
import { test } from "node:test";
import { answerTimeout, endsSession, refreshDue } from "../src/lib/session";

const MINUTE = 60_000;

test("the login is renewed on load, on coming back and now and then", () => {
  assert.equal(refreshDue(0, 100 * MINUTE, true), true);
  assert.equal(refreshDue(100 * MINUTE, 100.5 * MINUTE, true), false);
  assert.equal(refreshDue(100 * MINUTE, 102 * MINUTE, true), true);
  assert.equal(refreshDue(100 * MINUTE, 102 * MINUTE, false), false);
  assert.equal(refreshDue(100 * MINUTE, 110 * MINUTE, false), true);
});

test("only the refusal of the token in use ends the session", () => {
  assert.equal(endsSession(401, "a", "a"), true);
  assert.equal(endsSession(401, "old", "a"), false);
  assert.equal(endsSession(401, undefined, ""), false);
  for (const status of [200, 400, 403, 502]) assert.equal(endsSession(status, "a", "a"), false);
});

test("an import waits longer for its answer than a record", () => {
  const record = answerTimeout("/api/collections/imports/records");
  for (const light of ["/api/batch", "/api/tax/compute", "/api/fx/usd-brl", "/api/invest/notifications/test"])
    assert.equal(answerTimeout(light), record);
  for (const heavy of ["/api/card/import", "/api/account/import", "/api/maintenance/auto-register", "/api/import/backup", "/api/maintenance/copy", "/api/export/backup"])
    assert.ok(answerTimeout(heavy) > record);
});
