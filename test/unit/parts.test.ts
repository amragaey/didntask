import assert from "node:assert/strict";
import { test } from "node:test";
import { card, exitCode, plain } from "../../src/card.ts";
import { findCauses } from "../../src/cause.ts";
import { isTest, sameRoute } from "../../src/check.ts";
import { Cleaner } from "../../src/clean.ts";
import { mergeRequests, openapiRoutes, parseConfig, parseRequests } from "../../src/config.ts";
import { unrun } from "../../src/coverage.ts";
import { parseChange } from "../../src/decoding.ts";
import type { Hunk } from "../../src/git.ts";
import { offline } from "../../src/sandbox.ts";
import { fill, sameShape } from "../../src/replay.ts";
import type { Difference, Json, Recording, Result } from "../../src/types.ts";

test("decoding: quotes, nulls, json, arrays, odd names and updates", () => {
  assert.deepEqual(parseChange(`table public.orders: INSERT: id[integer]:1 note[text]:'it''s [x]: ok' gone[text]:null data[jsonb]:'{"a": 1}' tags[text[]]:'{a,b}' ok[boolean]:true "Odd ""N"[numeric]:1.50 big[bigint]:9007199254740993`),
    { table: "orders", op: "insert", before: null, after: { id: 1, note: "it's [x]: ok", gone: null, data: { a: 1 }, tags: "{a,b}", ok: true, 'Odd "N': "1.50", big: "9007199254740993" } });
  assert.deepEqual(parseChange("table public.r: UPDATE: old-key: id[integer]:1 s[text]:'new-tuple: x' new-tuple: id[integer]:1 s[text]:'b'"), { table: "r", op: "update", before: { id: 1, s: "new-tuple: x" }, after: { id: 1, s: "b" } });
  assert.deepEqual(parseChange("table public.r: DELETE: id[integer]:1"), { table: "r", op: "delete", before: { id: 1 }, after: null });
  assert.equal(parseChange("COMMIT 12"), null);
});
test("settings: typos and paths outside the project are refused", () => {
  assert.throws(() => parseConfig("app: { port: 3000, prot: 1 }"), /unknown setting "app.prot"/);
  assert.throws(() => parseConfig("app: { port: 3000 }\nrequests: ../x.yml"), /inside the project/);
  assert.throws(() => parseConfig("app: {}"), /app.port is missing/);
  assert.equal(parseConfig("app: { port: 3000 }").database, null);
});
test("requests: a scenario deleted or edited by the change still runs as it was", () => {
  const base = parseRequests("scenarios: { a: [GET /a], b: [GET /b] }", "r"), head = parseRequests("scenarios: { b: [GET /b2], c: [GET /c] }", "r");
  assert.deepEqual(mergeRequests(base, head).map(s => s.path), ["/a", "/b", "/b2", "/c"]);
  assert.deepEqual(mergeRequests(base, base).length, 2);
  assert.equal(new Set(mergeRequests(base, head).map(s => s.id)).size, 4);
});
test("saved values are filled in, and a missing one is noticed", () => {
  const saved = new Map([["id", 7]]);
  assert.equal(fill("/refunds/{id}", saved), "/refunds/7");
  assert.deepEqual(fill({ a: "{id}" }, saved), { a: 7 });
  assert.equal(fill("/refunds/{other}", saved), undefined);
});
test("routes", () => {
  assert.deepEqual(openapiRoutes("paths: { /a: { get: {}, parameters: [] }, '/a/{id}': { post: {} } }").map(r => `${r.method} ${r.path}`), ["GET /a", "POST /a/{id}"]);
  const bases = (s: string) => openapiRoutes(`{ ${s}, paths: { /a: { get: {} } } }`)[0]!.bases;
  assert.deepEqual(bases("servers: [{ url: '{address}/api/v1', variables: { address: { default: 'https://x.example' } } }, { url: /v2/ }]"), ["/api/v1", "/v2"]);
  assert.deepEqual(bases("basePath: /old"), ["/old"]);
  assert.ok(sameRoute("/a/{id}", "/a/5?x=1") && !sameRoute("/a/{id}", "/a") && !sameRoute("/a", "/b"));
});
test("coverage: inner ranges win over outer ones", () => {
  const u = unrun(10, { url: "", functions: [{ ranges: [{ startOffset: 0, endOffset: 10, count: 1 }, { startOffset: 2, endOffset: 8, count: 0 }, { startOffset: 4, endOffset: 5, count: 3 }] }] });
  assert.equal([...u].join(""), "0011011100");
});
test("cleaning: unknown text, long numbers and odd names never come through", () => {
  const c = new Cleaner(new Set(["approved"])), out = JSON.stringify(c.value({ status: "approved", email: "a@b.example", "a@b.example": 1, card: 4242424242424242, n: 25 }));
  assert.ok(!out.includes("a@b") && !out.includes("4242") && out.includes("approved") && out.includes("25"));
  assert.equal(c.value("a@b.example"), c.value("a@b.example"));
  assert.equal(c.difference({ step: "s/1", at: "outcome", kind: "changed", old: "completed", new: "app_crashed" }).new, "app_crashed");
});

const hunk = (n: number): Hunk => ({ file: "a.ts", oldStart: n, oldLines: ["x"], newStart: n, newLines: ["y"], whole: false });
const d = (step: string, at: string): Difference => ({ step, at, kind: "changed", old: 1, new: 2 });
const all = async (jobs: (() => Promise<void>)[]) => { for (const j of jobs) await j(); };

test("causes: separate edits give separate groups, unrelated edits are left out", async () => {
  const x = d("s/1", "response.body.x"), y = d("s/1", "response.body.y");
  const g = await findCauses([x, y], [hunk(1), hunk(5), hunk(9)], async hs => (hs[0]!.newStart === 1 ? [y] : hs[0]!.newStart === 5 ? [x] : [x, y]), all);
  assert.deepEqual(g.map(q => [q.edits, q.strength]), [[["a.ts:1"], "proven"], [["a.ts:5"], "proven"]]);
});
test("causes: edits that only work together are tried together, even if that reveals a hidden effect", async () => {
  const status = d("s/2", "response.status"), z = d("s/1", "response.body.z"), broken = d("s/1", "response.status"), revealed = d("s/2", "response.body.new");
  const g = await findCauses([status, z], [hunk(1), hunk(5), hunk(9)], async hs => (hs.length === 2 ? [z, revealed] : hs[0]!.newStart === 9 ? [status] : [broken, z]), all);
  assert.deepEqual(g.map(q => q.edits).sort(), [["a.ts:1", "a.ts:5"], ["a.ts:9"]]);
});
test("causes: a rule guarded in two places is found by undoing both", async () => {
  const link = d("s/1", "response.status"), invite = d("s/2", "response.status"), other = d("s/3", "response.body.x"), broken = d("s/4", "outcome");
  const answer = (on: number[]): Difference[] => [...(on.includes(1) ? [] : [link]), ...(on.includes(1) && on.includes(5) ? [] : [invite]), ...(on.includes(20) ? [] : [other]), ...(on.includes(9) ? [broken] : [])];
  const g = await findCauses([link, invite, other], [hunk(1), hunk(5), hunk(9), hunk(13), hunk(20)], async hs => answer(hs.map(h => h.newStart)), all);
  assert.deepEqual(g.map(q => [q.edits, q.differences.length, q.strength]), [[["a.ts:1", "a.ts:5"], 2, "proven"], [["a.ts:20"], 1, "proven"]]);
});
test("causes: undoing a guarded rule may show another found change, but not break a request", async () => {
  const link = d("s/1", "response.body.link"), invite = d("s/2", "response.status"), expiry = d("s/3", "response.body.expires"), again = d("s/4", "response.body.expires"), broken = d("s/2", "outcome");
  const answer = (on: number[]): Difference[] => [...(on.includes(1) ? [] : [link]), ...(on.includes(1) && on.includes(5) ? [] : [invite]), ...(on.includes(20) ? [] : [expiry]), ...(on.includes(5) && !on.includes(20) ? [again] : []), ...(on.includes(5) && !on.includes(1) ? [broken] : [])];
  const g = await findCauses([link, invite, expiry], [hunk(20), hunk(1), hunk(5), hunk(9)], async hs => answer(hs.map(h => h.newStart)), all);
  assert.deepEqual(g.map(q => [q.edits, q.differences.length]), [[["a.ts:20"], 1], [["a.ts:1", "a.ts:5"], 2]]);
});
test("causes: edits of one file that only work together point at the file", async () => {
  const x = d("s/1", "response.body.x"), y = d("s/2", "response.body.y"), four = [1, 5, 9, 20].map(hunk), other = { ...hunk(3), file: "b.ts" };
  const only = await findCauses([x, y], four, async () => "failed", all);
  assert.deepEqual(only.map(q => [q.edits, q.differences.length]), [[["a.ts (all 4 edits)"], 2]]);
  const two = await findCauses([x, y], [...four, other], async hs => (hs.length === 4 && hs.every(h => h.file === "a.ts") ? [y] : "failed"), all);
  assert.deepEqual(two.map(q => [q.edits, q.strength]), [[["a.ts (all 4 edits)"], "proven"], [[], "unknown"]]);
});
test("causes: when nothing can be put back, the cause stays unknown and nothing is dropped", async () => {
  const x = d("s/1", "response.body.x"), y = d("s/2", "response.body.y");
  for (const answer of ["failed", "no time"] as const) {
    const g = await findCauses([x, y], [hunk(1), { ...hunk(5), file: "b.ts" }], async () => answer, all);
    assert.equal(g.flatMap(q => q.differences).length, 2);
    assert.ok(g.every(q => q.strength === "unknown" && !q.edits.length));
  }
});

const result = (r: Partial<Result>): Result => ({ version: 1, base: { ref: "main", sha: "a".repeat(40) }, head: { ref: "HEAD", sha: "b".repeat(40) }, task: null, requests: [{ id: "s/1", method: "GET", path: "/", result: "identical" }], changes: [], gaps: [], seconds: 3, ...r });
test("card: a quiet result still states its limits and never claims safety", () => {
  const t = card(result({}), { color: false });
  assert.match(t, /1 of 1 identical/); assert.match(t, /Covers only the 1 requests? that ran/); assert.match(t, /unknown gaps/);
  assert.doesNotMatch(t, /\b(safe|pass|passed|looks good)\b/i);
});
test("card: failed replays are never a clean result", () => {
  const r = result({ requests: [{ id: "s/1", method: "GET", path: "/", result: "failed", why: "expected 200, but the old version answered 401" }] });
  assert.equal(exitCode(r), 2);
  assert.match(card(r, { color: false }), /MOSTLY NOT CHECKED: 0 of 1/);
});
test("recorded text can't control the terminal", () => { assert.equal(plain("a\u001b[2Jb\nc\u202e"), "a[2Jb c"); });
test("Python and Go tests are not app code", () => {
  assert.deepEqual(["app/test_orders.py", "app/tests_orders.py", "app/orders_test.go", "app/conftest.py", "app/latest_orders.py", "app/testing.py"].map(isTest), [true, true, true, true, false, false]);
});
test("runs have the same shape when only values differ, not when a request finds nothing", () => {
  const run = (status: number, body: Json) => ({ steps: [{ outcome: "completed", status, body, writes: [] }] }) as unknown as Recording;
  assert.equal(sameShape(run(200, { id: 3, tags: ["a"] }), run(200, { id: 1000003, tags: ["b"] })), true);
  assert.equal(sameShape(run(200, { id: 3 }), run(404, { id: 3 })), false);
  assert.equal(sameShape(run(200, [{ id: 3 }]), run(200, [])), false);
});
test("start errors: a failed download is explained, other errors are left alone", () => {
  assert.match(offline("[ERROR] GET https://registry.npmjs.org/pnpm: fetch failed"), /runs without internet/);
  assert.equal(offline("SyntaxError: oops"), "SyntaxError: oops");
});
test("card: a request that was only partly compared is not counted as identical", () => {
  const q = { method: "GET", path: "/" }, t = card(result({ requests: [{ id: "s/1", ...q, result: "identical" }, { id: "s/2", ...q, result: "partly" }] }), { color: false });
  assert.match(t, /1 of 2 identical/); assert.match(t, /1 only partly compared/);
});
