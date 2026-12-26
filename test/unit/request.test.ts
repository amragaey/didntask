import assert from "node:assert/strict";
import { test } from "node:test";
import { Request, situations } from "../../src/request.ts";
import type { Difference, Json, Recording, Step } from "../../src/types.ts";

const d = (at: string, kind: Difference["kind"] = "added", now: Json = "USD", old: Json = null): Difference => ({ step: "s/1", at, kind, old, new: now });
const label = (task: string | null, ...ds: Difference[]) => new Request(task).label(ds);
const CURRENCY = d("response.body.refunds[0].currency"), STATUS = d("response.body.status", "changed", "approved", "pending");

test("without a request nothing is labelled", () => { assert.equal(label(null, CURRENCY), "unclear"); });
test("a new field the request names is asked for, wherever it shows up", () => {
  for (const at of ["response.body.currency", "response.body.refunds[2].currency", "writes.refunds.insert[0].after.currency", "tables.refunds.currency"]) assert.equal(label("Add a currency field to refunds", d(at)), "asked", at);
  assert.equal(label("add the expiry dates: expires at", d("response.body.expires_at")), "asked" );
  assert.equal(label("Show each order's id", d("response.body.orderId")), "asked");
});
test("a new message the request quotes is for the developer to judge, any other message is not mentioned", () => {
  const to = (now: string) => d("response.body.detail", "changed", now, "Data conflict"), task = 'Return "Schedule slugs must be unique" for a duplicate';
  assert.equal(label(task, to("Schedule slugs must be unique within a deployment.")), "unclear");
  assert.equal(label(task, to("Something went wrong")), "unasked");
});
test("a new error the request describes is for the developer to judge, any other new error is not mentioned", () => {
  const to = (old: number, now: number, text: string) => [d("response.status", "changed", now, old), d("response.body", "changed", { message: text }, { id: 1 }), d("writes.watches.insert[0]", "removed", null, { id: 1 })];
  assert.equal(label("Return 422 instead of 500 when dates overflow", ...to(500, 422, "bad")), "unclear");
  assert.equal(label("Return 422 instead of 500 when dates overflow", ...to(201, 422, "bad")), "unasked");
  assert.equal(label("Reject broken templates in the url", ...to(201, 400, "Invalid template syntax")), "unclear");
  assert.equal(label("Reject broken templates in the url", ...to(201, 400, "Title is too long")), "unasked");
  assert.equal(label("Add templates to the url", ...to(201, 400, "Invalid template syntax")), "unasked");
  assert.equal(label("Reject broken templates in the url", ...to(201, 400, "Invalid template syntax"), d("writes.logs.insert[0]", "added", { id: 2 })), "unasked");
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

const ask = (id: string, body: Json, scenario = id): Step => ({ id, scenario, source: "t", method: "POST", path: "/parcels", headers: {}, body, save: {} });
/** Four parcels: two swift, two ground. The old version refused the last one. */
const PARCELS = situations([ask("a", { service: "swift", grams: 9000 }), ask("b", { service: "swift", grams: 9500 }), ask("c", { service: "ground" }), ask("d", { service: "ground" }), ask("e", { service: "air" })],
  { steps: [{}, {}, {}, {}, { body: { error: "invalid duration" } }] } as unknown as Recording);
const refused = (...steps: string[]) => steps.map(step => ({ ...d("response.status", "changed", 422, 201), step }));
const inCase = (task: string, ds: Difference[]) => { const r = new Request(task, PARCELS); return [r.label(ds), r.situation(ds)]; };

test("a change only where the request's words are involved is for the developer to judge", () => {
  assert.deepEqual(inCase("Cap swift parcels at 8000 grams", refused("a", "b")), ["unclear", "swift"]);
  assert.deepEqual(inCase("Raise the maximum duration", refused("e")), ["unclear", "duration"], "the old answer names it");
});
test("it is still not mentioned when it reaches further, or when the word is everywhere", () => {
  assert.deepEqual(inCase("Cap swift parcels at 8000 grams", refused("a", "c")), ["unasked", null], "a ground parcel changed too");
  assert.deepEqual(inCase("Show parcels in green", refused("a", "b")), ["unasked", null], "every request is about parcels");
  assert.deepEqual(inCase("Cap swift parcels", [...refused("a"), { ...refused("a")[0]!, step: "a new request" }]), ["unasked", null], "requests from the new version prove nothing");
  assert.deepEqual(inCase("Cap swift parcels", refused("startup")), ["unasked", null]);
});
test("what the request wants left alone never excuses a change to it", () => {
  for (const t of ["Cap swift parcels and keep the ground limit as it is", "Cap swift parcels without touching ground", "Add air, preserving ground prices"]) assert.deepEqual(inCase(t, refused("c", "d")), ["unasked", null], t);
});
test("a request that starts with Change still has its words, and numbers must match exactly", () => {
  assert.deepEqual(inCase("Change the swift limit to 8000 grams", refused("a", "b")), ["unclear", "swift"]);
  const amounts = situations([ask("a", { cents: 100001 }), ask("b", { cents: 5 })], { steps: [] } as unknown as Recording);
  assert.equal(new Request("Cap it at 100000", amounts).situation(refused("a")), null);
  assert.equal(new Request("Cap it at 100001", amounts).situation(refused("a")), "100001");
});
test("a word inside a long text doesn't name a case", () => {
  const texts = situations([ask("a", { note: "Mark every finding you can explain" }), ask("b", { note: "ok" }), ask("c", {})], { steps: [] } as unknown as Recording);
  assert.equal(new Request("Fix audit findings", texts).situation(refused("a")), null);
});
test("a long description has too many words for one of them to excuse a change", () => {
  const more = "alpha bravo charlie delta echoes foxtrot golfing hotel india juliet kilos limas mikes november oscar papas quebec romeo sierra tango";
  assert.deepEqual(inCase(`Cap swift parcels. ${more}`, refused("a", "b")), ["unasked", null]);
});
test("a matching situation never makes a change asked for", () => {
  assert.equal(inCase("Cap swift parcels", [{ ...d("response.body.discount"), step: "a" }])[0], "unclear");
});
test("field names and addresses are not situations, a used id is, and later reads follow the write", () => {
  const post = ask("s/1", { service: "swift", price_cents: 5 }, "s"); post.save = { parcel: "id" };
  const read = (id: string, path: string, scenario = "s"): Step => ({ ...ask(id, undefined as unknown as Json, scenario), method: "GET", path });
  const list = [post, read("s/2", "/parcels/{parcel}"), read("s/3", "/parcels"), ask("x/1", { service: "ground" }, "x"), ask("x/2", { service: "air" }, "x"), read("x/3", "/zones", "x")];
  const r = (task: string, ...steps: string[]) => new Request(task, situations(list, { steps: [] } as unknown as Recording)).situation(refused(...steps));
  assert.equal(r("Round the price to cents", "s/1"), null);
  assert.equal(r("List the zones", "x/3"), null);
  assert.equal(r("Cap swift parcels", "s/2"), "swift", "it reads the swift parcel");
  assert.equal(r("Cap swift parcels", "s/1", "s/3"), "swift", "the list changed because the write did");
  assert.equal(r("Cap swift parcels", "s/3"), null, "only the list changed");
  assert.equal(r("Cap swift parcels", "s/1", "x/1"), null);
});
