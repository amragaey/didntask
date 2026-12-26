import { createHash } from "node:crypto";
import type { Difference, Json, Obj, Observation, Recording, Step } from "./types.ts";
import { equivalent, opaque, Pairing, UUID, type Clock } from "./values.ts";

/**
 * How a value that varies between identical runs is still checked.
 * "moment": IDs must pair up and times must keep their distance from the request.
 * "code": a random code must stand for the same thing everywhere.
 * "order": list items are matched, their order is not checked.
 * "ignored": nothing is checked, so the card must say so.
 * "count": a list whose number of items varies too.
 */
export type NoiseRule = "moment" | "code" | "order" | "ignored" | "count";
export type Noise = Map<string, NoiseRule>; // key: step id + general path

const isObj = (v: Json | undefined): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
/** Names that don't look like field names may be personal data (an email used as a key), so only a hash is kept. */
const safeKey = (k: string) => (/^[\w$.-]{1,60}$/.test(k) && !/\d{6}/.test(k) ? k : `<name ${createHash("sha256").update(k).digest("hex").slice(0, 6)}>`);
export const general = (path: string) => path.replace(/\[[^\]]*\]/g, "[*]");
export const noiseKey = (step: string, path: string) => `${step} ${general(path)}`;

interface Ctx { step: string; noise: Noise; pairing: Pairing; clock: Clock; out: Difference[]; learn: boolean; limit: number }

function walk(a: Json | undefined, b: Json | undefined, at: string, c: Ctx, unordered = false): void {
  if (c.out.length >= c.limit) return;
  const key = noiseKey(c.step, at), rule = c.noise.get(key);
  if (rule === "ignored") return;
  if (a === undefined || b === undefined) {
    if (a === b) return;
    if (c.learn) { c.noise.set(key, "ignored"); return; }
    c.out.push({ step: c.step, at, kind: a === undefined ? "added" : "removed", old: a ?? null, new: b ?? null });
    return;
  }
  if (Array.isArray(a) && Array.isArray(b)) return walkList(a, b, at, c, unordered);
  if (isObj(a) && isObj(b)) {
    // Entries stored under a random ID are paired like list items; their order is not checked.
    const byId = (x: Obj, y: Obj) => Object.keys(x).filter(k => UUID.test(k) && !(k in y));
    const ids = byId(a, b), others = byId(b, a), skip = new Set([...ids, ...others]);
    if (skip.size) walkList(ids.map(id => ({ entry: id, value: a[id]! })), others.map(id => ({ entry: id, value: b[id]! })), at, c, true);
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!skip.has(k)) walk(a[k], b[k], at ? `${at}.${safeKey(k)}` : safeKey(k), c);
    return;
  }
  if (a === b) return;
  if (c.learn) {
    if (rule !== "code" && equivalent(a, b, c.pairing, c.clock)) c.noise.set(key, "moment");
    else if (rule !== "moment" && opaque(a, b) && c.pairing.match(a as string, b as string)) c.noise.set(key, "code");
    else c.noise.set(key, "ignored");
    return;
  }
  if (rule === "moment" && equivalent(a, b, c.pairing, c.clock)) return;
  if (rule === "code" && opaque(a, b) && c.pairing.match(a as string, b as string)) return;
  c.out.push({ step: c.step, at, kind: "changed", old: a, new: b });
}

/** How different two list items are, ignoring values that only differ by random ID or time. */
function cost(a: Json, b: Json, at: string, c: Ctx): number {
  // While learning, random IDs that aren't UUIDs may still stand for each other.
  const maybe = (x: Json, y: Json) => c.learn && opaque(x, y) && c.pairing.clone().match(x as string, y as string);
  if (isObj(a) && isObj(b) && "id" in a && "id" in b && a.id !== b.id && !c.noise.has(noiseKey(c.step, `${at}.id`)) && !equivalent(a.id!, b.id!, c.pairing.clone(), c.clock) && !maybe(a.id!, b.id!)) return Infinity;
  const pairing = c.pairing.clone(), noise: Noise = new Map(c.noise);
  let n = 0;
  const count = (x: Json | undefined, y: Json | undefined, p: string): void => {
    if (n > 50 || noise.get(noiseKey(c.step, p)) === "ignored") return;
    if (isObj(x!) && isObj(y!)) { for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) count(x[k], y[k], `${p}.${safeKey(k)}`); return; }
    if (Array.isArray(x) && Array.isArray(y)) { if (JSON.stringify(x) !== JSON.stringify(y)) n += 1; return; }
    if (x === y) return;
    if (x === undefined || y === undefined) { n += 1; return; }
    if (equivalent(x, y, pairing, c.clock)) return;
    if ((c.learn || noise.get(noiseKey(c.step, p)) === "code") && opaque(x, y) && pairing.match(x as string, y as string)) return;
    n += 1;
  };
  count(a, b, at);
  return n;
}

function walkList(a: Json[], b: Json[], at: string, c: Ctx, unordered: boolean): void {
  const pairs: [number, number][] = [], usedA = new Set<number>(), usedB = new Set<number>();
  const take = (i: number, j: number) => { pairs.push([i, j]); usedA.add(i); usedB.add(j); };
  if (a.length * b.length > 10_000) {
    // Large lists: match by id where possible, otherwise by position.
    const index = new Map<Json, number>();
    b.forEach((x, j) => { if (isObj(x) && "id" in x) index.set(x.id!, j); });
    a.forEach((x, i) => { const j = isObj(x) ? index.get(x.id ?? null) : undefined; if (j !== undefined && !usedB.has(j)) take(i, j); });
    a.forEach((_, i) => { if (!usedA.has(i) && i < b.length && !usedB.has(i)) take(i, i); });
  } else {
    const options: [number, number, number][] = [];
    a.forEach((x, i) => b.forEach((y, j) => { const n = cost(x, y, `${at}[${i}]`, c); if (n < Infinity) options.push([n, i, j]); }));
    options.sort((x, y) => x[0] - y[0] || Math.abs(x[1] - x[2]) - Math.abs(y[1] - y[2]) || x[1] - y[1]);
    for (const [n, i, j] of options) {
      if (usedA.has(i) || usedB.has(j)) continue;
      // Plain values only pair when equal; an object pairs unless nothing in it matches.
      const x = a[i]!, size = isObj(x) ? Object.keys(x).length : 1;
      if (n > 0 && (!isObj(x) ? a.length !== b.length : n >= size && a.length !== b.length)) continue;
      take(i, j);
    }
  }
  pairs.sort((x, y) => x[0] - y[0]);
  const moved = pairs.some(([, j], k) => k > 0 && j < pairs[k - 1]![1]);
  if (moved && !unordered) {
    const key = noiseKey(c.step, at) + " order";
    if (c.learn) c.noise.set(key, "order");
    else if (!c.noise.has(key)) c.out.push({ step: c.step, at, kind: "order", old: null, new: null });
  }
  // Items that can't be compared can still be counted.
  if (a.length !== b.length) {
    const key = noiseKey(c.step, at) + " count";
    if (c.learn) c.noise.set(key, "count");
    else if (!c.noise.has(key) && c.noise.get(noiseKey(c.step, `${at}[*]`)) === "ignored") c.out.push({ step: c.step, at: `${at}.length`, kind: "changed", old: a.length, new: b.length });
  }
  for (const [i, j] of pairs) walk(a[i], b[j], `${at}[${i}]`, c);
  let extra = 0;
  a.forEach((x, i) => { if (!usedA.has(i)) walk(x, undefined, `${at}[${i}]`, c); });
  b.forEach((x, j) => { if (!usedB.has(j)) walk(undefined, x, `${at}[+${extra++}]`, c); });
}

// These follow from the body or the connection, so comparing them adds nothing.
const SKIP_HEADERS = new Set(["date", "connection", "keep-alive", "transfer-encoding", "content-length", "etag"]);

function groupBy<T>(items: T[], key: (t: T) => string, value: (t: T) => Json): Record<string, Json[]> {
  const out: Record<string, Json[]> = {};
  for (const i of items) (out[key(i)] ??= []).push(value(i));
  return out;
}

function compareObservation(step: string, a: Observation, b: Observation, c: Omit<Ctx, "step">): void {
  const ctx: Ctx = { ...c, step };
  walk(a.outcome, b.outcome, "outcome", ctx);
  if (a.outcome !== "completed" || b.outcome !== "completed") return;
  walk(a.status, b.status, "response.status", ctx);
  const heads = (o: Observation) => Object.fromEntries(Object.entries(o.headers).filter(([k]) => !SKIP_HEADERS.has(k)));
  walk(heads(a), heads(b), "response.headers", ctx);
  walk(a.body, b.body, "response.body", ctx);
  const w = (o: Observation) => groupBy(o.writes, x => `${x.table}.${x.op}`, x => (x.op === "insert" ? x.after : x.op === "delete" ? x.before : { before: x.before, after: x.after }) as Json);
  const k = (o: Observation) => groupBy(o.calls, x => x.service, x => ({ method: x.method, path: x.path, body: x.body }));
  for (const [name, x, y] of [["writes", w(a), w(b)], ["calls", k(a), k(b)]] as const)
    for (const g of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[g] ?? [], y[g] ?? [], `${name}.${g}`, ctx, true);
}

function each(steps: Step[], a: Recording, b: Recording, noise: Noise, learn: boolean, skip: Set<string> = new Set()): Difference[] {
  const out: Difference[] = [], pairing = new Pairing(), clock: Clock = { a: [a.startup.sentAt], b: [b.startup.sentAt] };
  compareObservation("startup", a.startup, b.startup, { noise, pairing, clock, out, learn, limit: Infinity });
  steps.forEach((s, i) => {
    const x = a.steps[i]!, y = b.steps[i]!;
    clock.a.push(x.sentAt); clock.b.push(y.sentAt);
    // A run that stalls midway saves its times late, so they may also be measured from the answer.
    if (x.doneAt !== undefined && y.doneAt !== undefined) { clock.a.push(x.doneAt); clock.b.push(y.doneAt); }
    if (!skip.has(s.id)) compareObservation(s.id, x, y, { noise, pairing, clock, out, learn, limit: Infinity });
  });
  return out;
}

/** Adds what differs between two runs of the same version. */
export function learnNoise(steps: Step[], a: Recording, b: Recording, noise: Noise): void { each(steps, a, b, noise, true); }

export function compareRuns(steps: Step[], a: Recording, b: Recording, noise: Noise, skip?: Set<string>): Difference[] {
  return each(steps, a, b, new Map(noise), false, skip);
}

export const diffKey = (d: Difference) => `${d.step} ${d.at} ${d.kind}`;

/** Differences seen in both new runs are real; ones seen in only one mean the new version is inconsistent. */
export function stableDifferences(first: Difference[], second: Difference[]): Difference[] {
  const one = new Set(first.map(diffKey)), two = new Set(second.map(diffKey));
  return [...first.map(d => (two.has(diffKey(d)) ? d : { ...d, kind: "inconsistent" as const })), ...second.filter(d => !one.has(diffKey(d))).map(d => ({ ...d, kind: "inconsistent" as const }))];
}

/** Any two JSON trees, compared exactly. Used for the database schema. */
export function compareTrees(step: string, a: Json, b: Json): Difference[] {
  const out: Difference[] = [];
  walk(a, b, "", { step, noise: new Map(), pairing: new Pairing(), clock: { a: [], b: [] }, out, learn: false, limit: Infinity });
  return out;
}

/** A changed order, or new runs that disagree, can be chance. The old version runs again before those count. */
export async function ruleOutChance(steps: Step[], old: Recording, now: [Recording, Recording], noise: Noise, again: () => Promise<Recording[]>): Promise<Recording[]> {
  const both = () => now.map(r => compareRuns(steps, old, r, noise)) as [Difference[], Difference[]], [first, second] = both();
  if (![...first, ...second].some(d => d.kind === "order") && !stableDifferences(first, second).some(d => d.kind === "inconsistent")) return [];
  const more = await again();
  for (const r of more) learnNoise(steps, old, r, noise);
  // An order only one new run shows goes on the card as not compared. Both must show it to count as a change.
  const [a, b] = both(), one = new Set(a.map(diffKey)), two = new Set(b.map(diffKey));
  for (const d of [...a, ...b]) if (d.kind === "order" && !(one.has(diffKey(d)) && two.has(diffKey(d)))) noise.set(noiseKey(d.step, d.at) + " order", "order");
  return more;
}
