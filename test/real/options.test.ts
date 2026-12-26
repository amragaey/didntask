import assert from "node:assert/strict";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { check } from "../../src/check.ts";
import { exampleRepo } from "../../src/demo.ts";
import { must } from "../../src/proc.ts";
import { app, swap, texts } from "./helpers.ts";

const migration = (more = "") => `import { readFileSync } from "node:fs"; import pg from "pg";
const c = new pg.Client({ connectionString: process.env.DB }); await c.connect();
const { rows } = await c.query("SELECT to_regclass('orders') AS t"); if (!rows[0].t) await c.query(readFileSync("schema.sql", "utf8"));
${more}
await c.end();
`;
test("migrate, env, command, app in a subfolder and openapi work as documented", async () => {
  const dir = await exampleRepo("refactor");
  const git = (...a: string[]) => must("git", "git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...a], { cwd: dir });
  try {
    // Old version: schema by migration, app in api/, a greeting from the environment.
    await git("checkout", "-q", "main");
    await must("mkdir", "mkdir", [join(dir, "api")]);
    await git("mv", "src", "schema.sql", "Dockerfile", ".dockerignore", "package.json", "package-lock.json", "api/");
    await writeFile(join(dir, "api/src/migrate.ts"), migration());
    await swap(dir, "api/Dockerfile", "COPY src ./src", "COPY src ./src\nCOPY schema.sql ./");
    await swap(dir, "api/Dockerfile", '["node", "src/server.ts"]', '["false"]');
    // The app is not the last stage, so app.target has to pick it.
    await swap(dir, "api/Dockerfile", /^FROM (\S+)$/m, "FROM $1 AS web");
    await writeFile(join(dir, "api/Dockerfile"), (await readFile(join(dir, "api/Dockerfile"), "utf8")) + "\nFROM scratch AS other\nCOPY --from=web /etc/hostname /\n");
    await swap(dir, `api/${app}`, "process.env.DATABASE_URL", "process.env.DB");
    await swap(dir, `api/${app}`, "out = await summary()", "out = [200, { ...(await summary())[1], mode: process.env.MODE }]");
    await writeFile(join(dir, "didntask.yml"), `app: { dockerfile: api/Dockerfile, target: web, context: api, port: 3000, health: /health, command: node src/server.ts, env: { MODE: test } }
database: { env: DB, migrate: node src/migrate.ts, seed: [seed.sql] }
services: { PAYMENTS_URL: { "POST /payouts": { status: 200, body: { ok: true } } } }
openapi: openapi.yml
`);
    await writeFile(join(dir, "openapi.yml"), "paths: { /refunds: { get: {}, post: {} }, '/refunds/{id}': { delete: {} } }\n");
    await git("add", "-A"); await git("commit", "-qm", "old"); await git("checkout", "-qB", "change");
    // New version: its migration adds a column.
    await writeFile(join(dir, "api/src/migrate.ts"), migration('await c.query("ALTER TABLE orders ADD COLUMN IF NOT EXISTS country text");'));
    await swap(dir, `api/${app}`, "mode: process.env.MODE", "mode: process.env.MODE + '!'");
    await git("commit", "-qam", "new");
    const r = await check({ cwd: dir, task: "Add a country to orders" });
    const all = texts(r).flat().join("\n");
    assert.match(all, /database column orders\.country: added/);
    assert.match(all, /mode: /);
    assert.ok(r.requests.every(q => q.result !== "failed"));
    assert.deepEqual(r.changes.filter(c => c.label === "asked").map(c => c.differences[0]!.step), ["schema"]);
    assert.ok(r.gaps.some(g => g.text.startsWith("DELETE /refunds/{id}")) && !r.gaps.some(g => g.text.includes("GET /refunds:")));
    assert.ok(!r.gaps.some(g => g.text.includes("without an OpenAPI file")));
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test("a first try works when the setup files are not committed yet, and says so", async () => {
  const dir = await exampleRepo("hidden-approval"), setup = ["Dockerfile", "seed.sql", "didntask.yml", "didntask.requests.yml"];
  const git = (...a: string[]) => must("git", "git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...a], { cwd: dir });
  try {
    await git("checkout", "-qf", "main"); await git("rm", "-q", "--cached", ...setup); await git("commit", "-qm", "old");
    await git("checkout", "-q", "change", "--", app); await git("commit", "-qm", "new");
    const r = await check({ cwd: dir, base: "HEAD~1", task: "Add a currency field to refunds" });
    assert.match(texts(r).flat().join("\n"), /status: pending_approval -> approved/);
    for (const f of ["Dockerfile", "seed.sql"]) assert.ok(r.gaps.some(g => g.text === `${f} is not committed`), f);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
