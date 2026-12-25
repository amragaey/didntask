import assert from "node:assert/strict";
import { test } from "node:test";
import { exitCode } from "../../src/card.ts";
import { compare, count, texts } from "./helpers.ts";

// Coding agents' sandboxes block Docker's build folder in the home directory. Everything here must work without it.
process.env.BUILDX_CONFIG = "/dev/null/blocked";

test("a pure refactor is quiet, including the list whose order is random", async () => {
  const r = await compare("refactor");
  assert.deepEqual(texts(r), []);
  assert.equal(count(r, "identical"), r.requests.length);
  assert.ok(r.gaps.some(g => g.text.includes("GET /summary")), "the uncompared order is stated");
  assert.equal(exitCode(r), 0);
});
test("a change that does only what was asked shows only that", async () => {
  const r = await compare("only-asked", undefined, "Add a currency field to refunds");
  assert.deepEqual(r.changes.map(c => c.label), ["asked"]);
  assert.equal(exitCode(r), 0);
  assert.ok(texts(r)[0]!.every(t => t.includes("currency added")));
});
