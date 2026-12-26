import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import pg from "pg";
import type { Config } from "./config.ts";
import { parseChange } from "./decoding.ts";
import { GATE_CONTROL, GATE_SCRIPT, GATE_SERVICES } from "./gate.ts";
import { PYTHON_DIR } from "./python.ts";
import { must, run, sleep } from "./proc.ts";
import { CouldNotCheck, type Call, type Json, type Obj, type Write } from "./types.ts";

const GATE_IMAGE = "node:24-alpine";
// Lets us ask Node apps for their coverage before stopping them. Harmless for other languages.
const NODE_PRELOAD = "--import=data:text/javascript,process.on(%22SIGUSR2%22,()=>process.exit(0))";
export const COVERAGE_DIR = "/tmp/didntask-coverage";

const docker = (what: string, ...args: string[]) => must(what, "docker", args, { timeoutMs: 600_000 });
// Builds keep a state file in the home folder, which coding agents' sandboxes block. Keep it with our temporary files.
const buildEnv = (dir: string) => ({ ...process.env, BUILDX_CONFIG: join(dirname(dir), "buildx") });
const q = (name: string) => `"${name.replaceAll('"', '""')}"`;
const secret = () => randomBytes(18).toString("hex");

export interface Database { name: string; user: string; password: string }
export interface Sent { sentAt: number; doneAt?: number; status?: number; headers?: Record<string, string | string[]>; body?: string; error?: string }

export class Sandbox {
  id = randomBytes(4).toString("hex");
  config: Config;
  private admin: pg.Client | null = null;
  private pgPort = 0;
  private count = 0;
  private busy = new Set<Promise<unknown>>();
  private stopped = false;
  /** False on Docker before 28, where a sealed network can still reach services on this computer. */
  hostIsolated = true;
  private queue: Promise<unknown> = Promise.resolve();
  /** A folder that goes into the app's container to note which Python lines run. */
  pythonProbe: string | null = null;

  constructor(config: Config, id?: string) { this.config = config; if (id) this.id = id; }
  private name(part: string) { return `didntask-${this.id}-${part}`; }
  private get label() { return ["--label", `didntask=${this.id}`]; }

  /** Creates something in Docker, remembered so that cleaning up can wait for it. */
  private make(what: string, ...args: string[]): Promise<string> { return this.track(() => docker(what, ...args)); }
  private async track(start: () => Promise<string>): Promise<string> {
    if (this.stopped) throw new CouldNotCheck("Stopped before finishing.");
    const job = start();
    this.busy.add(job);
    try { return await job; } finally { this.busy.delete(job); }
  }

  async open(): Promise<void> {
    this.hostIsolated = parseInt(await docker("Docker is not running. Start Docker and try again.", "version", "--format", "{{.Server.Version}}"), 10) >= 28;
    const jobs = [this.pull(GATE_IMAGE)];
    if (this.config.database) jobs.push(this.pull(this.config.database.image));
    await Promise.all(jobs);
    if (this.config.database) await this.openDatabase(this.config.database.image);
  }
  private async pull(image: string) {
    if ((await run("docker", ["image", "inspect", image])).code !== 0) await docker(`Could not download ${image}.`, "pull", "-q", image);
  }
  private async openDatabase(image: string) {
    const password = secret(), name = this.name("db");
    await this.make("Could not start Postgres.", "run", "-d", "--name", name, ...this.label, "-p", "127.0.0.1::5432", "-e", `POSTGRES_PASSWORD=${password}`, "-e", "TZ=UTC", image,
      "-c", "wal_level=logical", "-c", "max_replication_slots=60", "-c", "max_wal_senders=60", "-c", "max_connections=400", "-c", "fsync=off", "-c", "full_page_writes=off", "-c", "timezone=UTC");
    this.pgPort = await this.port(name, 5432);
    for (let i = 0; i < 600; i++) {
      if (this.stopped) throw new CouldNotCheck("Stopped before finishing.");
      const c = new pg.Client({ host: "127.0.0.1", port: this.pgPort, user: "postgres", password, database: "postgres" });
      c.on("error", () => {});
      try { await c.connect(); await c.query("select 1"); this.admin = c; this.password = password; return; } catch { await c.end().catch(() => {}); await sleep(50); }
    }
    throw new CouldNotCheck("Postgres did not start.", await this.logs(name));
  }
  private password = "";
  private async port(name: string, inner: number): Promise<number> {
    return Number((await docker("Could not reach a container.", "port", name, String(inner))).split("\n")[0]!.split(":").pop());
  }
  async logs(name: string): Promise<string> { const r = await run("docker", ["logs", "--tail", "40", name]); return (r.out + r.err).trim(); }

  async build(dir: string, tag: string, minutes = 10): Promise<string> {
    const image = this.name(tag), { dockerfile, target, context } = this.config.app;
    await this.track(() => must(`The ${tag} version did not build.`, "docker", ["build", "-q", ...this.label, "-t", image, "-f", join(dir, dockerfile), ...(target ? ["--target", target] : []), join(dir, context)], { timeoutMs: minutes * 60_000, env: buildEnv(dir) }));
    return image;
  }

  /** Copying a template fails if two copies start at once, so these run one after another. */
  private oneAtATime<T>(job: () => Promise<T>): Promise<T> { const p = this.queue.then(job, job); this.queue = p.catch(() => {}); return p; }

  connect(database: string, as?: Database): pg.Client {
    const c = new pg.Client({ host: "127.0.0.1", port: this.pgPort, database, user: as?.user ?? "postgres", password: as?.password ?? this.password });
    c.on("error", () => {});
    return c;
  }
  /** Each copy gets its own login that can reach only that copy. */
  async createDatabase(from?: Database): Promise<Database> {
    const n = `sc_${++this.count}`, db = { name: n, user: n, password: secret() };
    await this.oneAtATime(async () => {
      await this.admin!.query(`CREATE ROLE ${q(n)} LOGIN PASSWORD '${db.password}'`);
      // A finished template belongs to no run. Otherwise handing over its tables below would hand over the template too.
      if (from) await this.admin!.query(`ALTER DATABASE ${q(from.name)} OWNER TO postgres`);
      await this.admin!.query(`CREATE DATABASE ${q(n)} OWNER ${q(n)}${from ? ` TEMPLATE ${q(from.name)}` : ""}`);
      await this.admin!.query(`REVOKE ALL ON DATABASE ${q(n)} FROM PUBLIC`);
      if (from) await this.inside(n, c => c.query(`REASSIGN OWNED BY ${q(from.user)} TO ${q(n)}`));
    });
    return db;
  }
  async inside<T>(database: string, job: (c: pg.Client) => Promise<T>, as?: Database): Promise<T> {
    const c = this.connect(database, as);
    await c.connect();
    try { return await job(c); } finally { await c.end(); }
  }
  async sql(db: Database, dir: string, files: string[]): Promise<void> {
    for (const f of files) {
      const text = await readFile(join(dir, f), "utf8").catch(() => { throw new CouldNotCheck(`The SQL file ${f} is missing.`, "Fix the path under database in didntask.yml. If the app has no Postgres database, delete the database part."); });
      await this.inside(db.name, c => c.query(text), db).catch(e => { throw e instanceof CouldNotCheck ? e : new CouldNotCheck(`The SQL file ${f} failed.`, (e as Error).message); });
    }
  }
  /** Runs the project's own migration command, with the database as its only connection. */
  async migrate(db: Database, image: string, command: string): Promise<void> {
    const net = await this.network();
    await this.make("The migration failed.", "run", "--rm", ...this.label, "--network", net, "--security-opt", "no-new-privileges", ...this.appEnv(db), "--entrypoint", "sh", image, "-c", command);
  }
  async schema(db: Database): Promise<Json> {
    return this.inside(db.name, async c => {
      const cols = (await c.query("SELECT table_schema||'.'||table_name t, column_name c, data_type||coalesce('('||character_maximum_length||')','') y, is_nullable n, coalesce(column_default,'') d FROM information_schema.columns WHERE table_schema NOT IN ('pg_catalog','information_schema') ORDER BY 1,2")).rows;
      const rules = (await c.query("SELECT conrelid::regclass::text t, conname n, pg_get_constraintdef(oid) d FROM pg_constraint WHERE connamespace NOT IN ('pg_catalog'::regnamespace,'information_schema'::regnamespace) AND conrelid<>0 ORDER BY 1,2")).rows;
      const idx = (await c.query("SELECT indexname n, indexdef d FROM pg_indexes WHERE schemaname NOT IN ('pg_catalog','information_schema') ORDER BY 1")).rows;
      const out: { [k: string]: Obj } = { tables: {}, rules: {}, indexes: {} };
      for (const r of cols) ((out.tables![r.t.replace(/^public\./, "")] ??= {}) as Obj)[r.c] = `${r.y}${r.n === "NO" ? " not null" : ""}${r.d ? ` default ${r.d}` : ""}`;
      for (const r of rules) out.rules![`${r.t}.${r.n}`] = r.d;
      for (const r of idx) out.indexes![r.n] = r.d;
      return out;
    });
  }

  private async network(): Promise<string> {
    const net = this.name(`net${++this.count}`);
    await this.make("Could not create a sealed network.", "network", "create", "--internal", ...(this.hostIsolated ? ["-o", "com.docker.network.bridge.gateway_mode_ipv4=isolated"] : []), ...this.label, net);
    if (this.config.database) await docker("Could not connect the database.", "network", "connect", "--alias", "database", net, this.name("db"));
    return net;
  }
  private appEnv(db: Database | null): string[] {
    const e: Record<string, string> = { ...this.config.app.env, TZ: "UTC" };
    if (db && this.config.database) e[this.config.database.env] = `${this.config.database.scheme}://${db.user}:${db.password}@database:5432/${db.name}`;
    this.config.services.forEach((s, i) => (e[s.env] = `http://outside:${GATE_SERVICES + i}`));
    e.NODE_V8_COVERAGE = COVERAGE_DIR;
    e.NODE_OPTIONS = [e.NODE_OPTIONS, NODE_PRELOAD].filter(Boolean).join(" ");
    return Object.entries(e).flatMap(([k, v]) => ["-e", `${k}=${v}`]);
  }

  async startApp(image: string, db: Database | null): Promise<App> {
    const net = await this.network(), n = ++this.count, gate = this.name(`gate${n}`), app = this.name(`app${n}`), token = secret();
    await this.make("Could not start the sealed gate.", "run", "-d", "--name", gate, ...this.label, "-p", `127.0.0.1::${GATE_CONTROL}`, "-e", `TOKEN=${token}`, "-e", `APP_PORT=${this.config.app.port}`, "-e", `SERVICES=${JSON.stringify(this.config.services)}`, GATE_IMAGE, "node", "--input-type=module", "-e", GATE_SCRIPT);
    await docker("Could not connect the sealed gate.", "network", "connect", "--alias", "outside", net, gate);
    const [port, ip] = await Promise.all([this.port(gate, GATE_CONTROL), docker("Could not reach the sealed gate.", "inspect", "-f", `{{(index .NetworkSettings.Networks "${net}").IPAddress}}`, gate)]);
    let slot: string | null = null, reader: pg.Client | null = null;
    if (db) {
      reader = this.connect(db.name); slot = `sc_${this.id}_${n}`;
      await reader.connect();
      const tables = (await reader.query("SELECT c.oid::regclass::text t FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace WHERE c.relkind IN ('r','p') AND s.nspname NOT LIKE 'pg\\_%' AND s.nspname<>'information_schema'")).rows;
      for (const { t } of tables) await reader.query(`ALTER TABLE ${t} REPLICA IDENTITY FULL`);
      await reader.query("SELECT pg_create_logical_replication_slot($1,'test_decoding')", [slot]);
    }
    const probe: string[] = [];
    if (this.pythonProbe) {
      const theirs = this.config.app.env.PYTHONPATH ?? /^PYTHONPATH=(.*)$/m.exec(await docker("Could not read the app image.", "inspect", "-f", "{{range .Config.Env}}{{println .}}{{end}}", image))?.[1];
      probe.push("-e", `PYTHONPATH=${[`/${PYTHON_DIR}`, theirs].filter(Boolean).join(":")}`);
    }
    await this.make("The app container did not start.", "create", "--name", app, ...this.label, "--network", net, "--network-alias", "app", "--dns", ip, "--security-opt", "no-new-privileges", "--pids-limit", "512", "--memory", "2g", ...this.appEnv(db), ...probe, image, ...(this.config.app.command ? ["sh", "-c", this.config.app.command] : []));
    if (this.pythonProbe) await docker("Could not prepare the app container.", "cp", this.pythonProbe, `${app}:/`);
    await docker("The app container did not start.", "start", app);
    return new App(this, { app, gate, net, url: `http://127.0.0.1:${port}`, token, reader, slot });
  }

  private closing: Promise<void> | null = null;
  /** Safe to call twice: both callers wait for the same clean-up. */
  close(): Promise<void> { return (this.closing ??= this.cleanUp()); }
  private async cleanUp(): Promise<void> {
    this.stopped = true;
    await Promise.allSettled(this.busy);
    await this.admin?.end().catch(() => {});
    const mine = async (...list: string[]) => [...new Set((await run("docker", [...list, "--filter", `label=didntask=${this.id}`])).out.split("\n").filter(Boolean))];
    const containers = await mine("ps", "-aq");
    if (containers.length) await run("docker", ["rm", "-f", "-v", ...containers]);
    const [networks, images] = await Promise.all([mine("network", "ls", "-q"), mine("images", "-q")]);
    await Promise.all([networks.length ? run("docker", ["network", "rm", ...networks]) : null, images.length ? run("docker", ["rmi", "-f", ...images]) : null]);
  }
}

/** An app that downloads something when it starts can't work here, and its own message rarely says why. */
export const offline = (log: string) => (/ENOTFOUND|EAI_AGAIN|ENETUNREACH|fetch failed|could not resolve host|name resolution/i.test(log) ? `${log}\n\nThe app runs without internet here. If it downloads something when it starts, do that in the Dockerfile, and start the app directly instead of through npx, pnpm or corepack.` : log);

interface Parts { app: string; gate: string; net: string; url: string; token: string; reader: pg.Client | null; slot: string | null }

export class App {
  private box: Sandbox;
  private p: Parts;
  constructor(box: Sandbox, parts: Parts) { this.box = box; this.p = parts; }

  private async control<T>(path: string, body: Json, timeoutMs: number): Promise<T> {
    const r = await fetch(this.p.url + path, { method: "POST", headers: { authorization: this.p.token }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) throw new CouldNotCheck("The sealed gate refused a request.");
    return (await r.json()) as T;
  }
  send(m: { method: string; path: string; headers: Record<string, string>; body?: Json }, timeoutMs: number): Promise<Sent> {
    return this.control("/send", { ...m, timeoutMs } as unknown as Json, timeoutMs + 5000);
  }
  async running(): Promise<boolean> { return (await run("docker", ["inspect", "-f", "{{.State.Running}}", this.p.app])).out.trim() === "true"; }
  logs(): Promise<string> { return this.box.logs(this.p.app); }

  async ready(which: string): Promise<void> {
    const { health, port } = this.box.config.app, end = Date.now() + this.box.config.startMs;
    for (let i = 0; Date.now() < end; i++) {
      const r = await this.send({ method: "GET", path: health, headers: {} }, 2000).catch(() => ({ error: "gate" }) as Sent);
      if (r.status && r.status < 500) return;
      if (i % 5 === 4 && !(await this.running())) throw new CouldNotCheck(`The ${which} version stopped while starting.`, offline(await this.logs()));
      await sleep(50);
    }
    throw new CouldNotCheck(`The ${which} version did not answer on port ${port} at ${health} within ${this.box.config.startMs / 1000} seconds.`, offline(await this.logs()));
  }

  private async effects(): Promise<{ calls: Call[]; hosts: string[]; writes: Write[]; now: number }> {
    const [g, w] = await Promise.all([
      this.control<{ calls: Call[]; hosts: string[]; now: number }>("/effects", {}, 10_000),
      this.p.reader ? this.p.reader.query("SELECT data FROM pg_logical_slot_get_changes($1,NULL,NULL)", [this.p.slot]) : null,
    ]);
    return { ...g, writes: (w?.rows ?? []).map(r => parseChange(r.data)).filter(x => x !== null) };
  }
  /** Waits until the app has been quiet for a moment, so late writes and calls are not missed. */
  async settle(): Promise<{ calls: Call[]; writes: Write[]; hosts: string[]; now: number; settled: boolean }> {
    const calls: Call[] = [], writes: Write[] = [], end = Date.now() + 5000;
    let quietSince = Date.now();
    for (;;) {
      const e = await this.effects();
      calls.push(...e.calls); writes.push(...e.writes);
      if (e.calls.length || e.writes.length) quietSince = Date.now();
      const settled = Date.now() - quietSince >= this.box.config.settleMs;
      if (settled || Date.now() > end) return { calls, writes, hosts: e.hosts, now: e.now, settled };
      await sleep(20);
    }
  }
  /** Where every ID counter stands. With `to`, first moves the ones below it up to it. */
  async counters(to = 0): Promise<string> {
    if (!this.p.reader) return "";
    if (to) await this.p.reader.query("SELECT setval(format('%I.%I',schemaname,sequencename)::regclass,$1::bigint) FROM pg_sequences WHERE increment_by>0 AND coalesce(last_value,0)<$1::bigint AND max_value>$1::bigint*2", [to]);
    return JSON.stringify((await this.p.reader.query("SELECT schemaname||'.'||sequencename s, last_value v FROM pg_sequences ORDER BY 1")).rows);
  }
  async tables(): Promise<string[]> { return this.p.reader ? (await this.p.reader.query("SELECT oid::regclass::text t FROM pg_class WHERE relkind='r' AND relreplident<>'f' AND relnamespace NOT IN ('pg_catalog'::regnamespace,'information_schema'::regnamespace,'pg_toast'::regnamespace)")).rows.map(r => r.t) : []; }

  /** Copies Node's coverage files and the scripts they mention. Null when there is nothing to copy. */
  async coverage(to: string): Promise<boolean> {
    await run("docker", ["exec", "-u", "0", "-e", "NODE_OPTIONS=", "-e", "NODE_V8_COVERAGE=", this.p.app, "sh", "-c", "kill -USR2 -1; kill -USR2 1"], { timeoutMs: 5000 });
    for (let i = 0; i < 20 && (await this.running()); i++) await sleep(50);
    return (await run("docker", ["cp", `${this.p.app}:${COVERAGE_DIR}`, to])).code === 0;
  }
  async copyOut(from: string, to: string): Promise<boolean> { return (await run("docker", ["cp", "-L", `${this.p.app}:${from}`, to])).code === 0; }

  async stop(): Promise<void> {
    await run("docker", ["rm", "-f", "-v", this.p.app, this.p.gate]);
    if (this.p.reader) { await this.p.reader.query("SELECT pg_drop_replication_slot($1)", [this.p.slot]).catch(() => {}); await this.p.reader.end().catch(() => {}); }
    if (this.box.config.database) await run("docker", ["network", "disconnect", "-f", this.p.net, `didntask-${this.box.id}-db`]);
    await run("docker", ["network", "rm", this.p.net]);
  }
}
