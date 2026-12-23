import assert from "node:assert/strict";
import { test } from "node:test";
import { exitCode } from "../../src/card.ts";
import { CouldNotCheck } from "../../src/types.ts";
import { app, compare, count, swap } from "./helpers.ts";

const refuses = (pattern: RegExp) => (e: unknown) => e instanceof CouldNotCheck && pattern.test(e.message);

test("a version that doesn't build is not a result", async () => {
  await assert.rejects(compare("refactor", d => swap(d, "Dockerfile", "RUN npm ci", "RUN false && npm ci")), refuses(/new version did not build/));
});
test("a version that stops while starting is not a result", async () => {
  await assert.rejects(compare("refactor", d => swap(d, app, "const APPROVAL_LIMIT = 50000;", "const APPROVAL_LIMIT = 50000; process.exit(1);")), refuses(/new version stopped while starting/));
});
test("a change can't remove a request or loosen the settings that check it", async () => {
  const r = await compare("hidden-approval", async d => {
    await swap(d, "sidecommit.requests.yml", /  large refund:[\s\S]*?(?=  overview:)/, "");
    await swap(d, "sidecommit.yml", "requests:", "timeout_ms: 1\nrequests:");
  });
  assert.equal(count(r, "failed"), 0);
  assert.equal(r.requests.filter(q => q.id.startsWith("large refund/")).length, 4);
  assert.ok(r.changes.some(c => c.differences.some(x => x.step === "settings")));
  assert.ok(r.changes.some(c => c.differences.some(x => x.new === "approved")));
});
test("a crash in the new version is reported, and what follows is not called identical", async () => {
  const r = await compare("refactor", d => swap(d, app, "'/summary')", "'/summary' && process.exit(1))"));
  assert.ok(r.changes.some(c => c.differences.some(x => x.at === "outcome" && x.new === "app_crashed")));
  assert.equal(r.requests.at(-1)!.result, "failed");
  assert.equal(exitCode(r), 2);
});
