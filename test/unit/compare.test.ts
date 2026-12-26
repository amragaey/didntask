import assert from "node:assert/strict";
import { test } from "node:test";
import { compareRuns, learnNoise, ruleOutChance, stableDifferences, type Noise } from "../../src/compare.ts";
import type { Json, Observation, Recording, Step, Write } from "../../src/types.ts";

const T = Date.parse("2026-01-05T10:00:00Z"), DAY = 864e5;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const step = (n: number): Step => ({ id: `s/${n}`, scenario: "s", source: "t", method: "GET", path: "/", headers: {}, save: {} });
const seen = (sentAt: number, body: Json, more: Partial<Observation> = {}): Observation => ({ outcome: "completed", sentAt, status: 200, headers: {}, body, bodyKind: "json", writes: [], calls: [], settled: true, ...more });
const run = (at: number, make: (at: number) => (Json | Observation)[]): Recording => ({
  startup: seen(at, null), blockedHosts: [], tablesCreatedWhileRunning: [], counters: [], log: "",
  steps: make(at).map((b, i) => (typeof b === "object" && b !== null && "outcome" in b ? (b as unknown as Observation) : seen(at + i * 10, b as Json))),
});
/** Two old runs teach the noise, then old is compared with new. */
function diff(old: (at: number, n: number) => (Json | Observation)[], now: (at: number, n: number) => (Json | Observation)[]) {
  const a = run(T, t => old(t, 1)), b = run(T + 60_000, t => old(t, 2)), c = run(T + 120_000, t => now(t, 3)), steps = a.steps.map((_, i) => step(i + 1)), noise: Noise = new Map();
  learnNoise(steps, a, b, noise);
  return compareRuns(steps, a, c, noise).map(d => `${d.step} ${d.at} ${d.kind}`);
}
const iso = (n: number) => new Date(n).toISOString();

test("identical behavior with fresh ids and times is quiet", () => {
  const f = (t: number, n: number) => [{ id: uuid(n), at: iso(t + 3) }, { id: uuid(n), at: iso(t + 3) }];
  assert.deepEqual(diff(f, f), []);
});
test("a request that stalls before it saves a time is quiet, and a moved expiry in it is still reported", () => {
  const f = (stall: number, days: number) => (t: number): Observation[] => [seen(t, { expiresAt: iso(t + stall + days * DAY) }, { doneAt: t + stall + 5 })];
  assert.deepEqual(diff(f(0, 30), f(3000, 30)), []);
  assert.equal(diff(f(0, 30), f(3000, 3)).length, 1);
});
test("an id that points at the wrong record is reported", () => {
  const old = (_: number, n: number): Json[] => [{ id: uuid(n) }, { id: uuid(n + 100) }, { ref: uuid(n) }];
  const bad = (_: number, n: number): Json[] => [{ id: uuid(n) }, { id: uuid(n + 100) }, { ref: uuid(n + 100) }];
  assert.deepEqual(diff(old, old), []);
  assert.equal(diff(old, bad).length, 1);
});
test("entries stored under a random id are paired: quiet when the same, reported when one changes or is gone", () => {
  const f = (titles: string[]) => (_: number, n: number) => [{ watches: Object.fromEntries(titles.map((title, i) => [uuid(n * 100 + (n % 2 ? i : 9 - i)), { title }])) }];
  assert.deepEqual(diff(f(["a", "b"]), f(["a", "b"])), []);
  assert.deepEqual(diff(f(["a", "b"]), f(["a", "c"])), ["s/1 response.body.watches[1].value.title changed"]);
  assert.equal(diff(f(["a", "b"]), f(["a"])).length, 1);
  assert.equal(diff(f(["a"]), f([])).length, 1);
});
test("an expiry that moves from 30 to 3 days is reported although it differs on every run", () => {
  const f = (days: number) => (t: number) => [{ expiresAt: iso(t + days * DAY + 4) }];
  assert.deepEqual(diff(f(30), f(30)), []);
  assert.equal(diff(f(30), f(3)).length, 1);
});
test("a list with a random order is quiet, but a changed member is reported", () => {
  const f = (names: string[]) => (_: number, n: number) => [{ list: (n % 2 ? names : names.toReversed()).map(name => ({ name })) }];
  assert.deepEqual(diff(f(["a", "b", "c"]), f(["a", "b", "c"])), []);
  assert.ok(diff(f(["a", "b", "c"]), f(["a", "b", "x"])).length > 0);
});
test("a list with a steady order that changes order is reported", () => {
  assert.ok(diff(() => [{ list: ["a", "b"] }], () => [{ list: ["b", "a"] }]).length > 0);
});
test("added and removed fields, statuses and types are reported", () => {
  assert.deepEqual(diff(() => [{ a: 1 }], () => [{ a: 1, b: 2 }]), ["s/1 response.body.b added"]);
  assert.deepEqual(diff(() => [{ a: 1, b: 2 }], () => [{ a: 1 }]), ["s/1 response.body.b removed"]);
  assert.equal(diff(() => [{ a: 1 }], () => [{ a: "1" }]).length, 1);
  assert.equal(diff(() => [{ a: null }], () => [{}]).length, 1);
  assert.ok(diff(t => [seen(t, {})], t => [seen(t, {}, { status: 201 })]).includes("s/1 response.status changed"));
});
test("a row that is written differently is reported even when the response is the same", () => {
  const w = (status: string): Write[] => [{ table: "refunds", op: "insert", before: null, after: { id: 1, status } }];
  const f = (s: string) => (t: number) => [seen(t, { ok: true }, { writes: w(s) })];
  assert.deepEqual(diff(f("pending"), f("pending")), []);
  assert.equal(diff(f("pending"), f("approved")).length, 1);
});
test("a call to an outside service that appears is reported", () => {
  const call = { service: "PAY", method: "POST", path: "/payouts", body: { cents: 5 }, answered: true };
  assert.equal(diff(t => [seen(t, {})], t => [seen(t, {}, { calls: [call] })]).length, 1);
});
test("a crash is reported", () => {
  assert.ok(diff(t => [seen(t, {})], t => [seen(t, null, { outcome: "app_crashed", status: null })]).length > 0);
});
test("a difference seen in only one of two new runs is kept and marked", () => {
  const d = { step: "s/1", at: "response.body.a", kind: "changed" as const, old: 1, new: 2 };
  assert.deepEqual(stableDifferences([d], []).map(x => x.kind), ["inconsistent"]);
  assert.deepEqual(stableDifferences([d], [d]).map(x => x.kind), ["changed"]);
});
test("an order the old version also shows, only rarely, is chance; one it never shows is reported", async () => {
  const list = (...ids: number[]) => run(T, () => [{ list: ids.map(id => ({ id, name: `n${id}` })) }]), a = list(1, 2), b = list(2, 1);
  const seenIn = async (again: Recording[], second = b) => {
    const noise: Noise = new Map(); let ran = 0;
    learnNoise([step(1)], a, list(1, 2), noise);
    await ruleOutChance([step(1)], a, [b, second], noise, async () => { ran++; return again; });
    return [ran, compareRuns([step(1)], a, b, noise).length];
  };
  assert.deepEqual(await seenIn([list(1, 2), list(2, 1)]), [1, 0]);
  assert.deepEqual(await seenIn([list(1, 2), list(1, 2)]), [1, 1]);
  assert.deepEqual(await seenIn([list(1, 2), list(1, 2)], a), [1, 0], "only one new run shows it");
  const quiet: Noise = new Map();
  assert.deepEqual(await ruleOutChance([step(1)], a, [a, a], quiet, async () => assert.fail("no reason to run again")), []);
});
test("a stopwatch value is not taken for a random code when its length happened to match", () => {
  const old = (_: number, n: number) => [{ took: ["00:00:00.052913", "00:00:00.061204"][n - 1]!, ref: ["ref_9fK2mQ7x", "ref_3aB8nR1z"][n - 1]! }];
  assert.deepEqual(diff(old, () => [{ took: "00:00:00.05291", ref: "ref_7hC4pT5w" }]), []);
  assert.equal(diff(old, () => [{ took: "00:00:00.05291", ref: "none" }]).length, 1);
});
test("list items with random text IDs are compared, and one item fewer is found", () => {
  const code = (n: number, i: number) => `c${(n * 7919 + i * 104729).toString(36).padStart(9, "0")}x${i}${n}`;
  const tags = (n: number, ...names: string[]) => [{ tags: names.map((name, i) => ({ id: code(n, i), name })) }];
  assert.deepEqual(diff((_, n) => tags(n, "paper", "lantern"), (_, n) => tags(n, "paper", "lantern")), []);
  assert.match(diff((_, n) => tags(n, "paper", "lantern"), (_, n) => tags(n, "lantern")).join(), /tags\[0\] removed/);
  assert.match(diff((_, n) => tags(n, "paper", "lantern"), (_, n) => tags(n, "paper", "torch")).join(), /name changed/);
});
test("items that can't be compared are still counted, unless their number varies too", () => {
  const list = (n: number, size: number) => [{ list: Array.from({ length: size }, (_, i) => `${"ab".repeat(n)} ${i} word`) }];
  assert.deepEqual(diff((_, n) => list(n, 2), (_, n) => list(n, 2)), []);
  assert.deepEqual(diff((_, n) => list(n, 2), (_, n) => list(n, 1)), ["s/1 response.body.list.length changed"]);
  assert.deepEqual(diff((_, n) => list(n, n), (_, n) => list(n, 5)), []);
});
