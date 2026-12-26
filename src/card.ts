import { general } from "./compare.ts";
import type { Change, Difference, Json, Obj, Result } from "./types.ts";

// Recorded data can contain terminal control codes. None may reach the screen.
// eslint-disable-next-line no-control-regex
export const plain = (s: string) => s.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/\s*\n\s*/g, " ");
const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const show = (v: Json) => short(plain(typeof v === "string" ? v : JSON.stringify(v)), 60);

const VERB = { insert: ["new row in", "no new row in"], update: ["now updates a row in", "no longer updates a row in"], delete: ["now deletes a row from", "no longer deletes a row from"] } as const;

/** One difference in plain words. */
export function describe(d: Difference): string {
  const at = general(d.at), name = at.replace(/^response\.body\.?/, "") || "response body";
  if (d.kind === "inconsistent") return `${name.replace(/^response\./, "")}: new version gives different results for the same request`;
  if (d.kind === "order") return `${name}: order changed`;
  if (d.step === "settings") return `${d.at} was edited; the old version's settings were used`;
  if (d.step === "schema") return `database ${at.replace(/^(tables|rules|indexes)\./, (_, x: string) => ({ tables: "column ", rules: "rule ", indexes: "index " })[x]!)}: ${d.kind === "added" ? "added" : d.kind === "removed" ? "removed" : `${show(d.old)} -> ${show(d.new)}`}`;
  if (at === "outcome") return d.new === "app_crashed" ? "the app crashes" : d.new === "timeout" ? "no answer in time" : `${show(d.old)} -> ${show(d.new)}`;
  const call = /^calls\.([^.[]+)\[\*\]$/.exec(at);
  if (call && (d.kind === "added" || d.kind === "removed")) { const c = (d.new ?? d.old) as Obj; return `${d.kind === "added" ? "new call" : "no longer calls"} to ${call[1]}: ${show(c.method ?? null)}`; }
  const row = /^writes\.(.+)\.(insert|update|delete)\[\*\]$/.exec(at);
  if (row && (d.kind === "added" || d.kind === "removed")) return `${VERB[row[2] as keyof typeof VERB][d.kind === "added" ? 0 : 1]} ${row[1]}`;
  const label = at === "response.status" ? "HTTP status" : at.startsWith("response.headers.") ? `header ${at.slice(17)}` : at.startsWith("writes.") ? `saved ${at.slice(7).replace(/\.(insert|update|delete)\[\*\]/, "").replace(".after.", ".")}` : at.startsWith("calls.") ? `sent to ${at.slice(6).replace("[*]", "")}` : name;
  if (d.kind === "added") return typeof d.new === "object" && d.new !== null ? `${label} added` : `${label} added (${show(d.new)})`;
  if (d.kind === "removed") return `${label} removed`;
  return `${label}: ${show(d.old)} -> ${show(d.new)}`;
}

export interface Effect { text: string; requests: number; weight: number }
/** The different things a change does, most important first. */
export function effects(c: Change): Effect[] {
  const weight = (d: Difference) => (d.kind === "added" && d.at.startsWith("response.body") ? 5 : d.at === "outcome" || d.at === "response.status" ? 0 : d.at.startsWith("response.body") || d.step === "settings" || d.step === "schema" ? 1 : d.at.startsWith("calls") ? 2 : 4);
  const first = c.differences[0]?.step;
  return [...Map.groupBy(c.differences, describe)].map(([text, ds]) => ({ text, requests: new Set(ds.map(d => d.step)).size, weight: Math.min(...ds.map(d => weight(d) + (d.step === first || d.at.startsWith("calls") ? 0 : weight(d) === 0 ? 3 : 6))) })).sort((a, b) => a.weight - b.weight);
}

export function exitCode(r: Result): number {
  if (r.requests.some(x => x.result === "failed")) return 2;
  return r.changes.some(c => c.label !== "asked") ? 1 : 0;
}

export interface Style { color: boolean }
const paint = (s: Style) => { const f = (n: string) => (t: string) => (s.color ? `\u001b[${n}m${t}\u001b[0m` : t); return { bold: f("1"), dim: f("2"), hot: f("1;31"), ok: f("32"), warn: f("33") }; };
const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const LEFT = 30;

export function card(r: Result, style: Style): string {
  const p = paint(style), out: string[] = [], count = (x: string) => r.requests.filter(q => q.result === x).length;
  const row = (left: string, right: string, how = (t: string) => t) => out.push(`  ${how(left.padEnd(LEFT))}${right}`);
  const under = (t: string) => out.push(`  ${" ".repeat(LEFT)}${t}`);
  const total = r.requests.length, failed = count("failed"), ran = total - failed;
  out.push("", p.bold(r.task ? `Task: "${short(plain(r.task), 90)}"` : "Task: none given, so changes can't be matched to a request"));
  if (r.task) out.push(p.dim(`      from ${short(plain(r.taskFrom ?? "the command line"), 60)}, not verified`));
  out.push("");
  if (ran * 2 < total) out.push(p.hot(`! MOSTLY NOT CHECKED: ${ran} of ${total} requests ran`), "");
  const labelled = (l: Change["label"]) => r.changes.filter(c => c.label === l).length, unasked = labelled("unasked"), unclear = labelled("unclear");
  if (unasked) out.push(p.hot(`! ${plural(unasked, "change")} your request doesn't mention`));
  if (unclear) out.push(p.warn(`! ${plural(unclear, "change")} for you to judge`));
  if (unasked + unclear) out.push("");
  for (const c of r.changes) {
    const e = effects(c), n = c.requests.length;
    row(`${c.id}  ${n ? plural(n, "request") : "outside requests"}`, p.bold(e[0]!.text), c.label === "unasked" ? p.hot : c.label === "asked" ? p.ok : p.warn);
    if (c.label === "asked") under(p.dim("your request names this; the value was not judged"));
    if (c.about) under(p.dim(`only where "${plain(c.about)}" is involved, which your request names`));
    for (const x of e.slice(1, 3)) under(`also: ${x.text}`);
    if (e.length > 3) under(p.dim(`+${e.length - 3} more effects: didntask show ${c.id}`));
    under(p.dim(c.cause.strength === "proven" ? `cause: ${short(c.cause.edits.join(", "), 90)}  [proven]` : "cause: unknown"));
    out.push("");
  }
  row(`${count("identical")} of ${total} identical`, p.dim("for the requests that ran"), r.changes.length ? t => t : p.ok);
  if (count("partly")) row(`${count("partly")} only partly compared`, "some values vary between runs; no other difference seen", p.warn);
  if (count("same_error")) row(`${count("same_error")} same error from both`, p.dim("may not have been tested"));
  if (failed) row(`${failed} could not be replayed`, plain(r.requests.find(q => q.result === "failed")!.why ?? ""), p.hot);
  const gaps = r.gaps.toSorted((a, b) => a.rank - b.rank);
  row(gaps.length ? plural(gaps.length, "area") + " not checked" : "0 known gaps", gaps.length ? plain(gaps[0]!.text) : p.dim("unknown gaps are still possible"));
  for (const g of gaps.slice(1, 4)) under(plain(g.text));
  if (gaps.length > 4) under(p.dim(`+${gaps.length - 4} more: didntask show`));
  out.push("", p.dim(`  Covers only the ${ran} requests that ran. ${r.base.sha.slice(0, 7)} -> ${r.head.sha.slice(0, 7)}, ${Math.round(r.seconds)}s.`));
  if (r.changes.length) out.push(p.dim(`  Evidence: didntask show ${r.changes[0]!.id}`));
  return out.join("\n") + "\n";
}

/** Everything behind one change, or the full list of gaps. */
export function detail(r: Result, id: string | null, style: Style): string {
  const p = paint(style), out: string[] = [""];
  if (id) {
    const c = r.changes.find(x => x.id.toLowerCase() === id.toLowerCase());
    if (!c) return `There is no change ${id}. Known: ${r.changes.map(x => x.id).join(", ") || "none"}\n`;
    out.push(p.bold(`${c.id}  ${effects(c)[0]!.text}`), "", `Cause: ${c.cause.edits.join(", ") || "unknown"}`);
    if (r.task) out.push(`Your request: ${{ asked: "names this; the value was not judged", unasked: "doesn't mention this", unclear: "mentions this, so you decide" }[c.label]}`);
    out.push(p.dim(c.cause.strength === "proven" ? "Proven: putting these edits back made the differences below disappear." : "No single edit could be shown to cause this."));
    for (const [step, ds] of Map.groupBy(c.differences, d => d.step)) {
      const q = r.requests.find(x => x.id === step);
      out.push("", p.bold(q ? `${step}  ${q.method} ${plain(q.path)}` : step));
      for (const d of ds) { out.push(`  ${plain(d.at)}  ${p.dim(d.kind)}`); if (d.kind !== "order") { if (d.kind !== "added") out.push(`    old  ${short(plain(JSON.stringify(d.old)), 300)}`); if (d.kind !== "removed") out.push(`    new  ${short(plain(JSON.stringify(d.new)), 300)}`); } }
    }
  } else {
    out.push(p.bold("Not checked in this run"), ...r.gaps.toSorted((a, b) => a.rank - b.rank).map(g => `  - ${plain(g.text)}`));
    for (const q of r.requests.filter(x => x.result === "failed" || x.result === "same_error")) out.push(`  - ${q.id} ${q.method} ${plain(q.path)}: ${plain(q.why ?? "")}`);
    out.push("", p.bold("Never checked by this version"), "  - speed, memory use and anything that needs several requests at once", "  - sequences, unlogged tables and other databases", "  - work that starts more than a few seconds after a response", "  - headers that follow from others: date, etag, content-length, connection");
  }
  return out.join("\n") + "\n";
}
