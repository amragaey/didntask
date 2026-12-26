#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { access, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { card, detail, exitCode, plain } from "./card.ts";
import { check, save } from "./check.ts";
import { codeWords } from "./clean.ts";
import { CONFIG_FILE } from "./config.ts";
import { exampleRepo } from "./demo.ts";
import { Repo } from "./git.ts";
import { requireTools } from "./needs.ts";
import { run } from "./proc.ts";
import { record, RECORDED_FILE, Recorder } from "./record.ts";
import { CouldNotCheck, type Result } from "./types.ts";

const HELP = `didntask shows what your change does that you never asked for.

  didntask install              add the skill to your coding agent
  didntask demo                 see a real card on a small example app
  didntask init                 write starter settings for this project
  didntask record --to <url>    save requests sent to your running app, to replay later
  didntask check                compare this branch with the main one
  didntask show [C1]            evidence for one change, or everything not checked

Options for check
  --task "..."      what you asked for, in your own words
  --base <version>  the old version (default: where this branch started)
  --head <version>  the new version (default: the latest commit)
  --json            print the result as JSON

Exit codes: 0 nothing to decide, 1 changes to judge, 2 could not check everything.
Needs git and Docker.`;

const SETTINGS = `# How didntask runs your app. Guide: README.md
app:
  dockerfile: Dockerfile
  port: 3000
  health: /health          # any address that answers once the app is up
  # env: { FEATURE_X: "on" }

# Delete this part if the app has no Postgres database.
database:
  env: DATABASE_URL        # the variable your app reads
  schema: schema.sql       # or use: migrate: npm run migrate
  # seed: seed.sql         # invented data only

# Outside services your app calls. Each one is replaced by a stand-in.
# services:
#   PAYMENTS_URL:
#     POST /payouts: { status: 200, body: { ok: true } }

requests: didntask.requests.yml
`;
const REQUESTS = `# Requests to replay on both versions, in order.
scenarios:
  first look:
    - { request: GET /health, expect: 200 }
    # - { request: POST /orders, body: { item: 1 }, expect: 201, save: { order: id } }
    # - { request: "GET /orders/{order}", headers: { authorization: Bearer invented-token } }
`;

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const exists = (p: string) => access(p).then(() => true, () => false);

async function main(argv: string[]): Promise<number> {
  if (argv[0] === "install" && !argv.some(a => a === "-h" || a === "--help")) {
    // The skills tool can't check requirements itself, so check them before it adds anything.
    await requireTools();
    const r = spawnSync("npx", ["-y", "skills", "add", "amragaey/didntask", ...argv.slice(1)], { stdio: "inherit", shell: process.platform === "win32" });
    if (r.status !== 0) throw new CouldNotCheck("The skill was not added.", "Try it directly: npx skills add amragaey/didntask");
    return 0;
  }
  const { values: v, positionals: [command = "help", id] } = parseArgs({ args: argv, allowPositionals: true, options: { task: { type: "string" }, "task-from": { type: "string" }, to: { type: "string" }, port: { type: "string" }, base: { type: "string" }, head: { type: "string" }, json: { type: "boolean" }, help: { type: "boolean", short: "h" }, version: { type: "boolean" } } });
  if (v.version) { console.log((JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version); return 0; }
  if (v.help || command === "help") { console.log(HELP); return 0; }
  const say = (t: string) => { if (!v.json) console.error(color ? `\u001b[2m${t}…\u001b[0m` : `${t}...`); };
  const stop = new AbortController();
  for (const s of ["SIGINT", "SIGTERM"] as const) process.once(s, () => { say("Stopping and cleaning up"); stop.abort(); });

  if (command === "check" || command === "demo" || command === "init") await requireTools();
  if (command === "check" || command === "demo") {
    const demo = command === "demo" ? await exampleRepo("hidden-approval") : null;
    if (demo) say("Example: an agent was asked to add a currency to refunds");
    // If this run fails, "show" must not present an older result as this one.
    for (const d of [process.cwd(), await Repo.open(process.cwd()).then(r => r.dir, () => process.cwd())]) await rm(join(d, ".didntask", "last.json"), { force: true });
    try {
      const task = demo ? "Add a currency field to refunds" : v.task;
      const r = await check({ cwd: demo ?? process.cwd(), progress: say, signal: stop.signal, ...(task ? { task } : {}), ...(v["task-from"] ? { taskFrom: v["task-from"] } : {}), ...(v.base ? { base: v.base } : {}), ...(v.head ? { head: v.head } : {}) });
      await save(demo ? process.cwd() : (await Repo.open(process.cwd())).dir, r);
      console.log(v.json ? JSON.stringify(r, null, 1) : card(r, { color }));
      return demo ? 0 : exitCode(r);
    } finally { if (demo) await rm(demo, { recursive: true, force: true }); }
  }
  if (command === "show") {
    const root = await Repo.open(process.cwd()).then(r => r.dir, () => process.cwd());
    const text = (await readFile(join(process.cwd(), ".didntask", "last.json"), "utf8").catch(() => null)) ?? (await readFile(join(root, ".didntask", "last.json"), "utf8").catch(() => null));
    if (!text) throw new CouldNotCheck("Nothing to show yet.", "Run: didntask check");
    console.log(detail(JSON.parse(text) as Result, id ?? null, { color }));
    return 0;
  }
  if (command === "record") {
    const { dir } = await Repo.open(process.cwd()), file = join(dir, RECORDED_FILE);
    if (!v.to) throw new CouldNotCheck("Where is your app running?", "For example: didntask record --to http://localhost:3000");
    if (await exists(file)) throw new CouldNotCheck(`${RECORDED_FILE} already exists.`, "Use it or delete it first, so nothing is overwritten.");
    // Path words the project itself uses: file names, and anything after a slash in its code. Data and test files don't count.
    const paths = await Promise.all([run("git", ["ls-files"], { cwd: dir }), run("git", ["grep", "-IohE", "/[A-Za-z][A-Za-z0-9_-]*", "--", ".", ":!*.sql", ":!*.json", ":!*.csv", ":!*.md", ":!*test*", ":!*spec*", ":!*fixture*", ":!*seed*"], { cwd: dir })]);
    const recorder = new Recorder(await codeWords([dir], []), paths.flatMap(p => p.out.split("\n")));
    await record(v.to, Number(v.port ?? 8080), recorder, stop.signal, port => console.log(`Send requests or point your tests to http://localhost:${port}. Press Ctrl+C to finish.`));
    if (!recorder.size) throw new CouldNotCheck("Nothing was recorded.", `Requests must go to the didntask address, not to ${v.to}.`);
    await writeFile(file, recorder.yaml());
    console.log(`${recorder.size} requests written to ${RECORDED_FILE}${recorder.skipped ? `, ${recorder.skipped} skipped` : ""}. Unknown text was replaced. Read the file, then move what you need to your requests file.`);
    return 0;
  }
  if (command === "init") {
    const { dir } = await Repo.open(process.cwd());
    for (const [name, text] of [[CONFIG_FILE, SETTINGS], ["didntask.requests.yml", REQUESTS]] as const) {
      if (await exists(join(dir, name))) console.log(`${name} already exists, left as it is`);
      else { await writeFile(join(dir, name), text); console.log(`${name} written`); }
    }
    if (!(await exists(join(dir, "Dockerfile")))) console.log("\nThere is no Dockerfile here. didntask needs one that starts your app; set app.dockerfile if it lives elsewhere.");
    console.log(`\nEdit both, then try: didntask check. Once it works, commit them to your main branch.`);
    return 0;
  }
  console.error(`Unknown command "${command}".\n\n${HELP}`);
  return 2;
}

main(process.argv.slice(2)).then(c => { process.exitCode = c; }, (e: unknown) => {
  const known = e instanceof CouldNotCheck;
  console.error(`\nCOULD NOT CHECK: ${plain(e instanceof Error ? e.message : String(e))}`);
  if (known && e.detail) console.error("\n" + e.detail.split("\n").map(l => "  " + plain(l)).join("\n"));
  if (!known && !(e instanceof TypeError && "code" in e)) console.error("\n" + (e as Error).stack);
  process.exitCode = 2;
});
