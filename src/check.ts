import { createHash } from "node:crypto";
import { access, cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { findCauses } from "./cause.ts";
import { Cleaner, codeWords } from "./clean.ts";
import { compareRuns, compareTrees, diffKey, learnNoise, ruleOutChance, stableDifferences, type Noise } from "./compare.ts";
import { CONFIG_FILE, mergeRequests, openapiRoutes, parseConfig, parseRequests } from "./config.ts";
import { covers, isNodeCode, readCoverage, type Coverage } from "./coverage.ts";
import { isPythonCode, pythonProbe } from "./python.ts";
import { Repo, revert, type Hunk } from "./git.ts";
import { pool, sleep } from "./proc.ts";
import { Request, situations } from "./request.ts";
import { replay, sameShape } from "./replay.ts";
import { COVERAGE_DIR, type Database, Sandbox } from "./sandbox.ts";
import { CouldNotCheck, type Change, type Difference, type Gap, type Recording, type Result, type Step } from "./types.ts";

export interface Options { cwd: string; base?: string; head?: string; task?: string; taskFrom?: string; progress?: (text: string) => void; signal?: AbortSignal; /** Names the containers of this run. */ id?: string }
// Each run is a database copy, a gate and an app. Leave room for the rest of the machine.
const PARALLEL = Math.max(2, Math.min(6, Math.floor(availableParallelism() / 2)));
const isDoc = (f: string) => /\.(md|mdx|txt|rst|png|jpe?g|gif|svg)$/i.test(f) || /(^|\/)(LICENSE|\.gitignore|\.github\/.*|\.gitlab-ci\.yml)$/.test(f);
export const isTest = (f: string) => /(^|\/)(tests?|__tests__|spec)\//.test(f) || /\.(test|spec)\.[^/]+$|(^|\/)(tests?_[^/]*|conftest)\.py$|_test\.(py|go)$/.test(f);

export async function check(o: Options): Promise<Result> {
  const started = Date.now(), say = o.progress ?? (() => {}), gaps: Gap[] = [], gap = (rank: number, text: string) => { if (!gaps.some(g => g.text === text)) gaps.push({ rank, text }); };
  const repo = await Repo.open(o.cwd), headRef = o.head ?? "HEAD", head = await repo.sha(headRef);
  const baseRef = o.base ?? (await repo.defaultBase(head)), base = await repo.sha(baseRef);
  if (base === head) throw new CouldNotCheck("Both versions are the same commit, so there is nothing to compare.", "Commit your change first, or choose versions with --base and --head.");
  if (!o.head && (await repo.dirty())) gap(0, "uncommitted edits in your folder were not included");

  // Settings come from the old version, so a change can't loosen its own check.
  let text = await repo.read(base, CONFIG_FILE);
  const headText = await repo.read(head, CONFIG_FILE), settingsEdited = text !== null && text !== headText;
  if (text === null) {
    text = headText ?? (await readFile(join(repo.dir, CONFIG_FILE), "utf8").catch(() => null));
    if (text === null) throw new CouldNotCheck(`There is no ${CONFIG_FILE} yet.`, "Run: didntask init");
    gap(0, `${CONFIG_FILE} is new, so this change chose its own settings`);
  }
  const config = parseConfig(text);
  const requestsAt = async (sha: string) => { const t = await repo.read(sha, config.requests); return t === null ? null : parseRequests(t, config.requests); };
  let [mine, theirs] = await Promise.all([requestsAt(base), requestsAt(head)]);
  if (!mine && !theirs) { const t = await readFile(join(repo.dir, config.requests), "utf8").catch(() => null); if (t !== null) { theirs = parseRequests(t, config.requests); gap(0, `${config.requests} is not committed`); } }
  const steps = mergeRequests(mine, theirs);
  if (!steps.length) throw new CouldNotCheck(`No requests to replay. Add some to ${config.requests}.`);

  const tmp = await mkdtemp(join(tmpdir(), "didntask-")), box = new Sandbox(config, o.id);
  const stop = () => { void box.close(); };
  o.signal?.addEventListener("abort", stop);
  try {
    say("Building both versions");
    const oldDir = join(tmp, "old"), newDir = join(tmp, "new");
    await Promise.all([repo.export(base, oldDir), repo.export(head, newDir), box.open()]);
    // On a first try the Dockerfile and starting data were often written just now. Lend them to both versions, and say so.
    const has = (dir: string, f: string) => access(join(dir, f)).then(() => true, () => false);
    for (const f of [config.app.dockerfile, ...(config.database?.seed ?? []), ...(config.database?.schema ?? [])]) {
      if (await has(oldDir, f)) continue;
      const inNew = await has(newDir, f);
      if (inNew ? config.database?.schema.includes(f) : !(await has(repo.dir, f))) continue;
      for (const dir of inNew ? [oldDir] : [oldDir, newDir]) await cp(join(inNew ? newDir : repo.dir, f), join(dir, f), { recursive: true });
      gap(0, inNew ? `${f} is new, so this change chose its own setup` : `${f} is not committed`);
    }
    // The first build downloads all the app's packages, which can take most of an hour on a slow connection.
    const since = Date.now(), waiting = setInterval(() => say(`Still building after ${Math.round((Date.now() - since) / 60_000)} minutes. You can keep working: both versions are already copied, and later runs reuse the downloads`), 120_000);
    const [oldImage, newImage] = await Promise.all([box.build(oldDir, "old", 90), box.build(newDir, "new", 90)]).finally(() => clearInterval(waiting));
    const hunks = (await repo.hunks(base, head)).filter(h => !isDoc(h.file) && !isTest(h.file) && h.file !== CONFIG_FILE && h.file !== config.requests);

    const extra: Difference[] = [];
    if (settingsEdited) extra.push({ step: "settings", at: CONFIG_FILE, kind: "changed", old: null, new: null });
    let oldDb: Database | null = null;
    /** The starting data for a version: its own schema, the old version's seed data. */
    const prepare = async (dir: string, image: string): Promise<Database | null> => {
      const d = config.database;
      if (!d) return null;
      if (d.migrate && oldDb) { const db = await box.createDatabase(oldDb); await box.migrate(db, image, d.migrate); return db; }
      const db = await box.createDatabase();
      await box.sql(db, dir, d.schema);
      if (d.migrate) await box.migrate(db, image, d.migrate);
      await box.sql(db, oldDir, d.seed);
      return db;
    };
    oldDb = await prepare(oldDir, oldImage);
    const newDb = await prepare(newDir, newImage);
    if (oldDb && newDb) extra.push(...compareTrees("schema", await box.schema(oldDb), await box.schema(newDb)));

    const cleanup: Promise<void>[] = [];
    const files = [...new Set(hunks.map(h => h.file))].filter(f => isNodeCode(f) || isPythonCode(f));
    box.pythonProbe = await pythonProbe(files, [oldDir, newDir], tmp, COVERAGE_DIR);
    let lineUp = false;
    const once = async (which: string, image: string, db: Database | null, cover?: (c: Coverage | null) => void, later = 0): Promise<Recording> => {
      const app = await box.startApp(image, db && (await box.createDatabase(db)));
      try {
        await app.ready(which);
        await sleep(later);
        const r = await replay(app, steps, config.timeoutMs, lineUp);
        if (cover) cover(files.length ? await readCoverage(app, files, join(tmp, `cov-${which}`), which === "old" ? oldDir : newDir) : null);
        return r;
      } finally { cleanup.push(app.stop().catch(() => {})); }
    };
    say(`Replaying ${steps.length} requests on both versions`);
    let oldCover: Coverage | null = null, newCover: Coverage | null = null;
    const old = (c?: (x: Coverage | null) => void) => () => once("old", oldImage, oldDb, c), fresh = (c?: (x: Coverage | null) => void) => () => once("new", newImage, newDb, c);
    // One old run starts later. Otherwise a time saved in whole seconds looks like a fixed value.
    const five = async () => (await pool(PARALLEL, [old(c => (oldCover = c)), () => once("old", oldImage, oldDb, undefined, 2000), old(), fresh(c => (newCover = c)), fresh()])) as [Recording, Recording, Recording, Recording, Recording];
    let runs = await five();
    // One row more or fewer in the new version shifts every later ID, which would look like changes everywhere.
    if (runs[0].counters.some((c, i) => i > 0 && c !== runs[3].counters[i])) {
      say("Replaying again with new IDs lined up");
      const covers = [oldCover, newCover] as const;
      lineUp = true;
      const again = await five();
      if (sameShape(runs[0], again[0])) runs = again;
      else { lineUp = false; [oldCover, newCover] = covers; gap(1, "the versions create different numbers of rows, so later IDs may differ: use save instead of fixed IDs in your requests"); }
    }
    const [o1, o2, o3, n1, n2] = runs;

    // Old against old: whatever differs is noise. If the third run still surprises us, run twice more.
    const noise: Noise = new Map(), olds = [o1, o2, o3];
    learnNoise(steps, o1, o2, noise);
    let surprises = compareRuns(steps, o1, o3, noise);
    if (surprises.length) {
      learnNoise(steps, o1, o3, noise);
      for (const r of await pool(2, [old(), old()])) { surprises = compareRuns(steps, o1, r, noise); learnNoise(steps, o1, r, noise); olds.push(r); }
      const unstable = new Set(surprises.map(d => d.step)).size;
      if (unstable > Math.max(1, steps.length / 10)) throw new CouldNotCheck("The old version gives different results every time, so changes can't be told from noise.", [...new Set(surprises.map(d => `${d.step} ${d.at}`))].slice(0, 15).join("\n"));
    }

    olds.push(...(await ruleOutChance(steps, o1, [n1, n2], noise, () => pool(PARALLEL, [old(), old(), old(), old()]))));

    const requests: Result["requests"] = steps.map((s, i) => {
      const a = olds.map(r => r.steps[i]!), b = [n1.steps[i]!, n2.steps[i]!], q = { id: s.id, method: s.method, path: s.path };
      const lost = a.find(x => x.outcome !== "completed");
      if (lost) return { ...q, result: "failed", why: lost.outcome === "not_replayed" ? "an earlier step did not return the value it needs" : `the old version ${lost.outcome === "timeout" ? "did not answer in time" : "dropped the connection"}` };
      if (s.expect !== undefined && a[0]!.status !== s.expect) return { ...q, result: "failed", why: `expected ${s.expect}, but the old version answered ${a[0]!.status}` };
      if (b.every(x => x.outcome === "not_replayed")) return { ...q, result: "failed", why: "an earlier difference in the new version prevented this step" };
      return { ...q, result: "identical" };
    });
    const skip = new Set(requests.filter(q => q.result === "failed").map(q => q.id));
    const diffs = stableDifferences(compareRuns(steps, o1, n1, noise, skip), compareRuns(steps, o1, n2, noise, skip));
    const changed = new Set(diffs.map(d => d.step));
    requests.forEach((q, i) => {
      if (q.result === "failed") return;
      const st = o1.steps[i]!.status;
      if (changed.has(q.id)) q.result = "changed";
      else if (steps[i]!.expect === undefined && st !== null && st >= 400) { q.result = "same_error"; q.why = `both versions answered ${st}; add "expect: ${st}" if that is right`; }
      else if ([...noise].some(([key, rule]) => rule === "ignored" && key.startsWith(`${q.id} `))) q.result = "partly";
    });

    say(diffs.length ? "Finding what caused each difference" : "Listing what was not checked");
    const deadline = Date.now() + config.causeSeconds * 1000; let n = 0, late = false;
    const inBuild = hunks.filter(h => config.app.context === "." || h.file.startsWith(config.app.context + "/") || h.file === config.app.dockerfile);
    const attempt = async (hs: Hunk[]): Promise<Difference[] | "failed" | "no time"> => {
      if (Date.now() > deadline) { late = true; return "no time"; }
      const tag = `try${++n}`, dir = join(tmp, tag);
      try {
        await revert(oldDir, newDir, dir, hs);
        const image = await box.build(dir, tag);
        const db = config.database && hs.some(h => config.database!.schema.includes(h.file) || h.file.endsWith(".sql")) ? await prepare(dir, image) : newDb;
        return compareRuns(steps, o1, await once(tag, image, db), noise, skip);
      } catch (e) { if (e instanceof CouldNotCheck) return "failed"; throw e; } finally { await rm(dir, { recursive: true, force: true }); }
    };
    const steady = diffs.filter(d => d.kind !== "inconsistent");
    const groups = steady.length ? await findCauses(steady, inBuild, attempt, jobs => pool(PARALLEL, jobs)) : [];
    if (late) gap(1, "ran out of time looking for causes; raise cause_seconds for more");
    for (const ds of Map.groupBy([...extra, ...diffs.filter(d => d.kind === "inconsistent")], d => (d.kind === "inconsistent" ? "inconsistent" : d.step)).values()) groups.push({ differences: ds, edits: [], strength: "unknown" });

    await Promise.all(cleanup);
    if (!box.hostIsolated) gap(5, "services on this computer: the app could have reached them, Docker is older than version 28");
    collectGaps(gap, { steps, noise, olds, news: [n1, n2], hunks, files, oldCover, newCover, failed: skip.size });
    const spec = config.openapi ? ((await repo.read(base, config.openapi)) ?? (await repo.read(head, config.openapi))) : null;
    if (spec) {
      for (const { method, path, bases } of openapiRoutes(spec)) if (!steps.some(s => s.method === method && ["", ...bases].some(b => sameRoute(b + path, s.path)))) gap(3, `${method} ${path}: no request reached it`);
    } else gap(3, "routes no request reached: unknown without an OpenAPI file");

    const cleaner = new Cleaner(await codeWords([oldDir, newDir], (config.database?.schema ?? []).flatMap(f => [join(oldDir, f), join(newDir, f)])));
    const at = (id: string) => steps.findIndex(s => s.id === id);
    const request = new Request(o.task ?? null, situations(mine ?? [], o1));
    // One edit can do both what was asked and something else. Show those as two changes.
    const parts = groups.flatMap(g => [g.differences.filter(d => !request.asked(d)), g.differences.filter(d => request.asked(d))].filter(ds => ds.length).map(ds => ({ ...g, differences: ds, label: request.label(ds), about: request.situation(ds) })));
    const rank = { unasked: 0, unclear: 2, asked: 4 };
    const mild = (g: (typeof parts)[number]) => rank[g.label] + (g.differences.every(d => d.kind === "added" && d.at.startsWith("response.body")) ? 1 : 0);
    const changes: Change[] = parts.map(g => ({ ...g, differences: g.differences.toSorted((a, b) => at(a.step) - at(b.step)).map(d => cleaner.difference(d)) }))
      .sort((a, b) => mild(a) - mild(b) || at(a.differences[0]!.step) - at(b.differences[0]!.step))
      .map((g, i) => ({
        id: `C${i + 1}`, requests: [...new Set(g.differences.map(d => d.step))].filter(s => at(s) >= 0), differences: g.differences,
        fingerprint: "sha256:" + createHash("sha256").update(JSON.stringify(g.differences.map(d => [diffKey(d), d.old, d.new]).sort())).digest("hex"),
        cause: { edits: g.edits, strength: g.strength }, label: g.label, ...(g.label === "unclear" && g.about ? { about: g.about } : {}), judgedBy: o.task ? "names" : "none",
      }));
    return { version: 1, base: { ref: baseRef, sha: base }, head: { ref: headRef, sha: head }, task: o.task ?? null, ...(o.taskFrom ? { taskFrom: o.taskFrom } : {}), requests, changes, gaps, seconds: (Date.now() - started) / 1000 };
  } catch (e) {
    if (o.signal?.aborted) throw new CouldNotCheck("Stopped before finishing.");
    throw e;
  } finally {
    o.signal?.removeEventListener("abort", stop);
    await box.close();
    await rm(tmp, { recursive: true, force: true });
  }
}

export function sameRoute(template: string, path: string): boolean {
  const a = template.split("/"), b = path.split("?")[0]!.split("/");
  return a.length === b.length && a.every((x, i) => x === b[i] || (/^\{.*\}$/.test(x) && b[i] !== ""));
}

interface GapInput { steps: Step[]; noise: Noise; olds: Recording[]; news: Recording[]; hunks: Hunk[]; files: string[]; oldCover: Coverage | null; newCover: Coverage | null; failed: number }
function collectGaps(gap: (rank: number, text: string) => void, g: GapInput): void {
  if (g.failed * 10 > g.steps.length) gap(1, `${g.failed} requests could not be replayed`);
  const code = [...new Set(g.hunks.map(h => h.file))].filter(f => isNodeCode(f) || /\.(py|rb|go|rs|java|kt|cs|php|exs?|scala|swift)$/.test(f));
  const unknown = code.filter(f => !covers(g.newCover, f));
  if (unknown.length) gap(2, `whether the changed lines ran, in ${unknown[0]}${unknown.length > 1 ? ` and ${unknown.length - 1} more` : ""}: unknown, the app gave no coverage (works with Node and Python 3.12+)`);
  const missed = (cover: Coverage | null, f: string) => Boolean(cover?.blind && isNodeCode(f) && !cover.loaded.has(f));
  const built = code.filter(f => covers(g.newCover, f) && missed(g.newCover, f));
  if (built.length) gap(2, `whether the changed lines ran, in ${built[0]}${built.length > 1 ? ` and ${built.length - 1} more` : ""}: unknown, the app runs built code without a source map for it`);
  for (const h of g.hunks) {
    if (!g.files.includes(h.file) || !covers(g.newCover, h.file) || built.includes(h.file)) continue;
    const report = (cover: Coverage | null, start: number, count: number, old: boolean): boolean => {
      if (!cover || missed(cover, h.file)) return false;
      if (!cover.loaded.has(h.file)) { if (count) gap(2, `${old ? "old " : ""}${h.file}: never loaded by the app`); return count > 0; }
      const lines = [...(cover.neverRan.get(h.file) ?? [])].filter(([n]) => n >= start && n < start + count).sort((a, b) => a[0] - b[0]);
      if (lines.length) gap(2, `${h.file}:${lines[0]![0]}${old ? " (removed code)" : ""}: ${lines.length > 1 ? `${lines.length} changed lines` : `${(lines[0]![1] || (old ? h.oldLines : h.newLines)[lines[0]![0] - start]!.trim()).slice(0, 40)}`} never ran`);
      return lines.length > 0;
    };
    if (!report(g.newCover, h.newStart, h.newLines.length, false)) report(g.oldCover, h.oldStart, h.oldLines.length, true);
  }
  for (const [key, rule] of g.noise) {
    const order = key.endsWith(" order") && rule === "order", [, step, at] = /^(.*?\/\d+|startup) (.*?)(?: order)?$/.exec(key) ?? [];
    if (!at || (rule !== "ignored" && !order)) continue;
    const s = g.steps.find(x => x.id === step), what = at.replace(/^response\.body\.?/, "") || "response body";
    gap(4, `${s ? `${s.method} ${s.path}` : "at startup"}: ${what} ${order ? "changes order between runs, order not compared" : "varies between runs, not compared"}`);
  }
  for (const r of [...g.olds, ...g.news]) {
    for (const h of r.blockedHosts) gap(5, `${h}: the app tried to reach it and was blocked`);
    for (const c of [r.startup, ...r.steps].flatMap(s => s.calls)) if (!c.answered) gap(5, `${c.service}: no sample reply for ${c.method} ${c.path.split("?")[0]!.replace(/[0-9a-f-]{16,}|\d+/gi, "*")}`);
    for (const t of r.tablesCreatedWhileRunning) gap(5, `table ${t}: created while running, old row values not recorded`);
    r.steps.forEach((s, i) => { if (!s.settled) gap(5, `${g.steps[i]!.id}: still working after 5 seconds, later effects not compared`); });
  }
}

export async function save(dir: string, r: Result): Promise<void> {
  const d = join(dir, ".didntask");
  await mkdir(d, { recursive: true });
  await writeFile(join(d, ".gitignore"), "*\n");
  await writeFile(join(d, "last.json"), JSON.stringify(r, null, 1));
}
