import { type App, type Sent } from "./sandbox.ts";
import type { Json, Observation, Recording, Step } from "./types.ts";

function pick(body: Json, path: string): Json | undefined {
  let v: Json | undefined = body;
  for (const k of path.replace(/^\$\.?/, "").split(".").filter(Boolean)) v = typeof v === "object" && v !== null ? (v as { [k: string]: Json })[k] : undefined;
  return v;
}
const HOLE = /\{([A-Za-z_]\w*)\}/g;
/** Fills {name} with a value saved earlier in the same run. Returns undefined if one is missing. */
export function fill(v: Json, saved: Map<string, Json>): Json | undefined {
  if (typeof v === "string") {
    const whole = /^\{([A-Za-z_]\w*)\}$/.exec(v);
    if (whole) return saved.get(whole[1]!);
    let ok = true;
    const s = v.replace(HOLE, (_, n: string) => { const x = saved.get(n); if (x === undefined || typeof x === "object") ok = false; return String(x); });
    return ok ? s : undefined;
  }
  if (Array.isArray(v)) { const a = v.map(x => fill(x, saved)); return a.includes(undefined) ? undefined : (a as Json[]); }
  if (typeof v === "object" && v !== null) { const o: { [k: string]: Json } = {}; for (const [k, x] of Object.entries(v)) { const y = fill(x, saved); if (y === undefined) return undefined; o[k] = y; } return o; }
  return v;
}

const blank = (outcome: Observation["outcome"], sentAt: number): Observation => ({ outcome, sentAt, status: null, headers: {}, body: null, bodyKind: "empty", writes: [], calls: [], settled: true });

function read(r: Sent): Pick<Observation, "status" | "headers" | "body" | "bodyKind"> {
  const headers = Object.fromEntries(Object.entries(r.headers ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v.join("; ") : v]));
  const text = r.body ?? "";
  if (!text) return { status: r.status!, headers, body: null, bodyKind: "empty" };
  try { return { status: r.status!, headers, body: JSON.parse(text) as Json, bodyKind: "json" }; } catch { return { status: r.status!, headers, body: text, bodyKind: "text" }; }
}

const shape = (v: unknown): unknown => (Array.isArray(v) ? v.map(shape) : typeof v === "object" && v !== null ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)])) : null);
/** True when both runs did the same things, whatever the values were. */
export const sameShape = (a: Recording, b: Recording): boolean => a.steps.every((s, i) => { const t = b.steps[i]!; return s.outcome === t.outcome && s.status === t.status && JSON.stringify(shape([s.body, s.writes])) === JSON.stringify(shape([t.body, t.writes])); });
const GAP = 1_000_000;

/**
 * Sends every request in order and records what each one caused.
 * With `lineUp`, new IDs start at the same number in each later scenario, however many rows came before.
 */
export async function replay(app: App, steps: Step[], timeoutMs: number, lineUp = false): Promise<Recording> {
  const first = await app.settle();
  const startup: Observation = { ...blank("completed", first.now), writes: first.writes, calls: first.calls, settled: first.settled };
  const out: Observation[] = [], saved = new Map<string, Json>(), counters: string[] = [];
  let hosts = first.hosts, dead = false, scenario = "";
  for (const s of steps) {
    if (s.scenario !== scenario) { saved.clear(); scenario = s.scenario; counters.push(await app.counters(lineUp ? counters.length * GAP : 0)); }
    const path = fill(s.path, saved), body = s.body === undefined ? undefined : fill(s.body, saved), headers = fill(s.headers, saved);
    if (dead || path === undefined || headers === undefined || (s.body !== undefined && body === undefined)) { out.push(blank("not_replayed", out.at(-1)?.sentAt ?? startup.sentAt)); continue; }
    const r = await app.send({ method: s.method, path: path as string, headers: headers as Record<string, string>, ...(body === undefined ? {} : { body }) }, timeoutMs);
    const e = await app.settle();
    hosts = e.hosts;
    const o = blank("completed", r.sentAt); o.doneAt = r.doneAt;
    if (r.error) { dead = !(await app.running()); o.outcome = r.error === "timeout" ? "timeout" : "app_crashed"; }
    else Object.assign(o, read(r));
    Object.assign(o, { writes: e.writes, calls: e.calls, settled: e.settled });
    for (const [name, at] of Object.entries(s.save)) { const v = pick(o.body, at); if (v !== undefined) saved.set(name, v); }
    out.push(o);
  }
  return { startup, steps: out, blockedHosts: hosts, tablesCreatedWhileRunning: await app.tables(), counters, log: "" };
}
