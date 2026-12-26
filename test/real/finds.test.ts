import assert from "node:assert/strict";
import { test } from "node:test";
import { exitCode } from "../../src/card.ts";
import { app, compare, swap, texts } from "./helpers.ts";

test("the hidden approval change is found, separate from the requested field, with its cause", async () => {
  const r = await compare("hidden-approval", undefined, "Add a currency field to refunds");
  assert.deepEqual(r.changes.map(c => c.label), ["unasked", "asked"]);
  const [hidden, asked] = r.changes;
  assert.ok(texts(r)[0]!.includes("status: pending_approval -> approved"));
  assert.ok(texts(r)[0]!.includes("new call to PAYMENTS_URL: POST"));
  assert.deepEqual(hidden!.cause, { edits: ["src/server.ts:8", "src/server.ts:23"], strength: "proven" });
  assert.ok(texts(r)[1]!.every(t => t.includes("currency added")));
  assert.equal(asked!.cause.strength, "proven");
  assert.ok(r.gaps.some(g => g.text.startsWith("src/server.ts:23") && g.text.includes("never ran")));
  assert.ok(r.gaps.some(g => g.text.includes("unknown without an OpenAPI file")));
  assert.equal(exitCode(r), 1);
});
test("an expiry cut from 30 to 3 days is found although the value differs on every run", async () => {
  const r = await compare("hidden-expiry");
  const c = r.changes.find(x => x.differences.some(d => d.at.includes("expiresAt")));
  assert.ok(c);
  assert.ok(c.differences.every(d => !d.at.includes("currency")));
  assert.equal(c.cause.strength, "proven");
});
test("a database column and a write that no response shows are found", async () => {
  const r = await compare("refactor", async dir => {
    await swap(dir, "schema.sql", "expires_at timestamptz NOT NULL)", "expires_at timestamptz NOT NULL, note text)");
    await swap(dir, app, "'refund_' + status", "'refund:' + status");
  });
  const all = texts(r).flat().join("\n");
  assert.match(all, /database column refunds\.note: added/);
  assert.match(all, /saved audit_log\.action/);
  assert.deepEqual(r.changes.flatMap(c => c.differences).filter(d => d.at.startsWith("response")).map(d => `${d.step} ${d.at} ${d.kind}`), []);
});
test("an extra field on the same line as the requested one is shown on its own", async () => {
  const r = await compare("only-asked", dir => swap(dir, app, "currency: r.currency,", "currency: r.currency, internalOrder: r.order_id,"), "Add a currency field to refunds");
  assert.deepEqual(r.changes.map(c => c.label), ["unasked", "asked"]);
  assert.ok(texts(r)[0]!.every(t => t.includes("internalOrder")) && texts(r)[1]!.every(t => t.includes("currency")));
  assert.equal(exitCode(r), 1);
});
test("one extra row doesn't make later scenarios look changed", async () => {
  const r = await compare("refactor", dir => swap(dir, app, "if (!r) return [409,", "if (!r) await db.query(\"INSERT INTO audit_log(action,at) VALUES ('refused',now())\");\n  if (!r) return [409,"));
  assert.deepEqual([...new Set(r.changes.flatMap(c => c.differences).map(d => d.step))], ["small refund/3"]);
});
