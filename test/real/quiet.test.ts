import assert from "node:assert/strict";
import { test } from "node:test";
import { exitCode } from "../../src/card.ts";
import { compare, count, texts } from "./helpers.ts";

test("a pure refactor is quiet, including the list whose order is random", async () => {
  const r = await compare("refactor");
  assert.deepEqual(texts(r), []);
  assert.equal(count(r, "identical"), r.requests.length);
  assert.ok(r.gaps.some(g => g.text.includes("GET /summary")), "the uncompared order is stated");
  assert.equal(exitCode(r), 0);
});
test("a change that does only what was asked shows only that", async () => {
  const r = await compare("only-asked");
  assert.equal(r.changes.length, 1);
  assert.ok(texts(r)[0]!.every(t => t.includes("currency added")));
});
