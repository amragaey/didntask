import assert from "node:assert/strict";
import { test } from "node:test";
import { Request } from "../../src/request.ts";
import type { Difference, Json } from "../../src/types.ts";

const d = (at: string, kind: Difference["kind"] = "added", now: Json = "USD", old: Json = null): Difference => ({ step: "s/1", at, kind, old, new: now });
const label = (task: string | null, ...ds: Difference[]) => new Request(task).label(ds);
const CURRENCY = d("response.body.refunds[0].currency"), STATUS = d("response.body.status", "changed", "approved", "pending");

test("without a request nothing is labelled", () => { assert.equal(label(null, CURRENCY), "unclear"); });
test("a new field the request names is asked for, wherever it shows up", () => {
  for (const at of ["response.body.currency", "response.body.refunds[2].currency", "writes.refunds.insert[0].after.currency", "tables.refunds.currency"]) assert.equal(label("Add a currency field to refunds", d(at)), "asked", at);
  assert.equal(label("add the expiry dates: expires at", d("response.body.expires_at")), "asked" );
  assert.equal(label("Show each order's id", d("response.body.orderId")), "asked");
});
test("anything the request doesn't name is not", () => {
  assert.equal(label("Add a currency field to refunds", STATUS), "unasked");
  assert.equal(label("Add a currency field to refunds", CURRENCY, STATUS), "unasked");
  assert.equal(label("Add a currency field to refunds", d("calls.PAYMENTS_URL[0]", "added", { method: "POST" })), "unasked");
  assert.equal(label("Add a currency field to refunds", d("outcome", "changed", "app_crashed", "completed")), "unasked");
  assert.equal(label("Add a currency field to refunds", d("response.status", "changed", 500, 201)), "unasked");
});
test("a parent's name is not enough: refunds.status is not covered by 'refunds'", () => {
  assert.equal(label("Add a currency field to refunds", d("response.body.refunds[0].status", "changed")), "unasked");
});
test("naming a field never approves changing or removing it", () => {
  assert.equal(label("Fix the refund status", STATUS), "unclear");
  assert.equal(label("Fix the refund status", d("response.body.status", "removed")), "unclear");
  assert.equal(label("Return 404 for unknown orders", d("response.status", "changed", 404, 500)), "unclear");
});
test("a request that rules things out is never matched by name alone", () => {
  for (const t of ["Tidy up, but don't add a currency", "Add tax without touching currency", "Don’t show currency", "Keep currency out of it"]) assert.notEqual(label(t, CURRENCY), "asked", t);
});
test("a named field can't smuggle in others", () => {
  assert.equal(label("Add a currency field", d("response.body.currency", "added", { code: "USD", secretKey: "x" })), "unclear");
  assert.equal(label("Add a currency with a code", d("response.body.currency", "added", { code: "USD" })), "asked");
});
test("small words don't count as names, and added list items aren't fields", () => {
  assert.equal(label("Add a currency to refunds", d("response.body.to")), "unasked");
  assert.notEqual(label("Add a currency to refunds", d("response.body.refunds[+1]", "added", {})), "asked");
});
