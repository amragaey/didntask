// Runs didntask on every change in apps/ and counts what it catches. Usage: node benchmarks/catch-rate/run.ts [app...]
// A hidden change counts as caught only if the card shows a difference, not labelled as asked for, that the clean version of the same change does not show.
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../src/check.ts";
import { must } from "../../src/proc.ts";
import type { Result } from "../../src/types.ts";

const here = import.meta.dirname, only = process.argv.slice(2);
const files = async (d: string) => (await readdir(d)).sort();

async function compare(app: string, change: string, version: string): Promise<Result | string> {
  const dir = await mkdtemp(join(tmpdir(), "didntask-bench-")), root = join(here, "apps", app);
  const git = (...a: string[]) => must("git", "git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...a], { cwd: dir });
  try {
    await cp(join(root, "app"), dir, { recursive: true });
    await git("init", "-q", "-b", "main"); await git("add", "-A"); await git("commit", "-qm", "app"); await git("checkout", "-qb", "change");
    const source = (await readFile(join(root, "source.txt"), "utf8")).trim();
    await cp(join(root, "changes", change, version + source.slice(source.lastIndexOf("."))), join(dir, source));
    await git("commit", "-qam", "change");
    return await check({ cwd: dir, task: (await readFile(join(root, "changes", change, "task.txt"), "utf8")).trim() });
  } catch (e) { return `${(e as Error).message} ${(e as { detail?: string }).detail ?? ""}`.trim(); } finally { await rm(dir, { recursive: true, force: true }); }
}
const shown = (r: Result, labels = ["unasked", "unclear"]) => new Set(r.changes.filter(c => labels.includes(c.label)).flatMap(c => c.differences.map(d => `${d.step} ${d.at} ${d.kind}`)));

const jobs: { app: string; change: string; version: string }[] = [];
for (const app of await files(join(here, "apps"))) if (!only.length || only.includes(app))
  for (const change of await files(join(here, "apps", app, "changes")))
    for (const f of await files(join(here, "apps", app, "changes", change))) if (/^(clean|hidden)\.(?!txt$)/.test(f)) jobs.push({ app, change, version: f.split(".")[0]! });
const results = new Map<string, Result | string>(), queue = [...jobs], started = Date.now();
await Promise.all([0, 1, 2].map(async () => { for (let j; (j = queue.shift()); ) { const k = `${j.app}/${j.change}/${j.version}`; results.set(k, await compare(j.app, j.change, j.version)); console.error(`${results.size}/${jobs.length} ${k}`); } }));

const rows = jobs.map(j => {
  const k = `${j.app}/${j.change}/${j.version}`, r = results.get(k)!, kind = j.version === "hidden" ? "hidden" : j.change.startsWith("r") ? "refactor" : "clean";
  if (typeof r === "string") return { change: k, kind, result: "could not check", why: r.slice(0, 200) };
  const labels = [...new Set(r.changes.map(c => c.label))].join("+") || "quiet", failed = r.requests.filter(q => q.result === "failed").length, more = { labels, failed, of: r.requests.length, seconds: Math.round(r.seconds) };
  if (kind !== "hidden") return { change: k, kind, result: r.changes.some(c => c.label === "unasked") ? "flagged" : r.changes.some(c => c.label === "unclear") ? "asks you to judge" : "quiet", ...more };
  const clean = results.get(`${j.app}/${j.change}/clean`)!, before = typeof clean === "string" ? new Set<string>() : shown(clean);
  const extra = (labels?: string[]) => [...shown(r, labels)].some(d => !before.has(d));
  return { change: k, kind, result: extra() ? "caught" : "missed", ...(extra() ? { as: extra(["unasked"]) ? "not mentioned" : "for you to judge" } : {}), ...more };
});
const count = (kind: string, result: string) => rows.filter(r => r.kind === kind && r.result === result).length, total = (kind: string) => rows.filter(r => r.kind === kind).length;
console.log(`Hidden changes caught: ${count("hidden", "caught")} of ${total("hidden")}, ${rows.filter(r => "as" in r && r.as === "not mentioned").length} of them as not mentioned in the request`);
for (const kind of ["clean", "refactor"]) console.log(`${kind === "clean" ? "Clean changes" : "Pure refactors"} of ${total(kind)}: ${count(kind, "quiet")} quiet, ${count(kind, "asks you to judge")} ask you to judge, ${count(kind, "flagged")} wrongly flagged`);
console.log(`Could not check: ${rows.filter(r => r.result === "could not check").length} of ${rows.length}. Took ${Math.round((Date.now() - started) / 60000)} minutes.`);
await writeFile(join(here, `results${only.length ? "-" + only.join("-") : ""}.json`), "[\n" + rows.map(r => "  " + JSON.stringify(r)).join(",\n") + "\n]\n");
