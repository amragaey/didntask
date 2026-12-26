import { parse } from "yaml";
import { CouldNotCheck, type Json, type Obj, type Step } from "./types.ts";

export interface Reply { method: string; path: string; status: number; body: Json }
export interface Config {
  app: { dockerfile: string; target: string | null; context: string; port: number; health: string; env: Record<string, string>; command: string | null };
  database: { image: string; env: string; scheme: string; schema: string[]; migrate: string | null; seed: string[] } | null;
  services: { env: string; replies: Reply[] }[];
  requests: string;
  openapi: string | null;
  settleMs: number;
  timeoutMs: number;
  startMs: number;
  causeSeconds: number;
}

export const CONFIG_FILE = "didntask.yml";
const bad = (m: string): never => { throw new CouldNotCheck(`Settings problem: ${m}`); };
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** Reads named fields and rejects anything unknown, so a typo can't silently switch something off. */
function fields(v: unknown, where: string, known: string[]): Obj {
  if (v === undefined || v === null) return {};
  if (!isObj(v)) return bad(`${where} must be a group of settings`);
  for (const k of Object.keys(v)) if (!known.includes(k)) bad(`unknown setting "${where === "file" ? "" : where + "."}${k}"`);
  return v;
}
function str(v: Json | undefined, where: string, fallback?: string): string {
  if (v === undefined || v === null) return fallback ?? bad(`${where} is missing`);
  return typeof v === "string" ? v : bad(`${where} must be text`);
}
function num(v: Json | undefined, where: string, fallback?: number): number {
  if (v === undefined || v === null) return fallback ?? bad(`${where} is missing`);
  return typeof v === "number" && v >= 0 && Number.isFinite(v) ? v : bad(`${where} must be a number`);
}
function list(v: Json | undefined, where: string): string[] {
  if (v === undefined || v === null) return [];
  const a = Array.isArray(v) ? v : [v];
  return a.map(x => str(x, where));
}
function inside(p: string, where: string): string {
  if (p.startsWith("/") || p.split(/[\\/]/).includes("..")) bad(`${where} must stay inside the project`);
  return p;
}
function yaml(text: string, name: string): unknown {
  try { return parse(text); } catch (e) { return bad(`${name} is not valid YAML: ${(e as Error).message.split("\n")[0]}`); }
}
function requestLine(line: string, where: string): [string, string] {
  const m = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/\S*)$/.exec(line.trim());
  return m ? [m[1]!, m[2]!] : bad(`${where} must look like "POST /refunds", got "${line}"`);
}

export function parseConfig(text: string): Config {
  const f = fields(yaml(text, CONFIG_FILE), "file", ["app", "database", "services", "requests", "openapi", "settle_ms", "timeout_ms", "start_seconds", "cause_seconds"]);
  const app = fields(f.app, "app", ["dockerfile", "target", "context", "port", "health", "env", "command"]);
  const env = fields(app.env, "app.env", Object.keys(isObj(app.env) ? app.env : {}));
  let database: Config["database"] = null;
  if (f.database) {
    const d = fields(f.database, "database", ["image", "env", "scheme", "schema", "migrate", "seed"]);
    database = {
      image: str(d.image, "database.image", "postgres:17-alpine"), env: str(d.env, "database.env", "DATABASE_URL"),
      // Not "postgres": SQLAlchemy refuses it.
      scheme: str(d.scheme, "database.scheme", "postgresql"),
      schema: list(d.schema, "database.schema").map(p => inside(p, "database.schema")), migrate: d.migrate ? str(d.migrate, "database.migrate") : null,
      seed: list(d.seed, "database.seed").map(p => inside(p, "database.seed")),
    };
  }
  const services = Object.entries(fields(f.services, "services", Object.keys(isObj(f.services) ? f.services : {}))).map(([name, v]) => {
    const replies = Object.entries(fields(v, `services.${name}`, Object.keys(isObj(v) ? v : {}))).map(([line, r]) => {
      const [method, path] = requestLine(line, `services.${name}`);
      const o = fields(r, `services.${name}.${line}`, ["status", "body"]);
      return { method, path, status: num(o.status, "status", 200), body: o.body ?? {} };
    });
    return { env: name, replies };
  });
  return {
    app: {
      dockerfile: inside(str(app.dockerfile, "app.dockerfile", "Dockerfile"), "app.dockerfile"), target: app.target ? str(app.target, "app.target") : null, context: inside(str(app.context, "app.context", "."), "app.context"),
      port: num(app.port, "app.port"), health: str(app.health, "app.health", "/"), env: Object.fromEntries(Object.entries(env).map(([k, v]) => [k, String(v)])), command: app.command ? str(app.command, "app.command") : null,
    },
    database, services, requests: inside(str(f.requests, "requests", "didntask.requests.yml"), "requests"), openapi: f.openapi ? inside(str(f.openapi, "openapi"), "openapi") : null,
    settleMs: num(f.settle_ms, "settle_ms", 100), timeoutMs: num(f.timeout_ms, "timeout_ms", 10_000), startMs: num(f.start_seconds, "start_seconds", 60) * 1000, causeSeconds: num(f.cause_seconds, "cause_seconds", 30),
  };
}

export function parseRequests(text: string, name: string): Step[] {
  const f = fields(yaml(text, name), "file", ["scenarios"]);
  if (!isObj(f.scenarios)) return bad(`${name} needs a "scenarios" group`);
  return Object.entries(f.scenarios).flatMap(([scenario, steps]) => {
    if (!Array.isArray(steps)) return bad(`scenario "${scenario}" must be a list of requests`);
    return steps.map((raw, i) => {
      const where = `${scenario}/${i + 1}`;
      const s = typeof raw === "string" ? { request: raw } as Obj : fields(raw, where, ["request", "body", "headers", "expect", "save"]);
      const [method, path] = requestLine(str(s.request, `${where} request`), where);
      const headers = fields(s.headers, `${where} headers`, Object.keys(isObj(s.headers) ? s.headers : {}));
      const save = fields(s.save, `${where} save`, Object.keys(isObj(s.save) ? s.save : {}));
      const step: Step = { id: where, scenario, source: name, method, path, headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)])), save: Object.fromEntries(Object.entries(save).map(([k, v]) => [k, str(v, `${where} save.${k}`)])) };
      if (s.body !== undefined) step.body = s.body;
      if (s.expect !== undefined) step.expect = num(s.expect, `${where} expect`);
      return step;
    });
  });
}

/** Requests from both versions. Deleting or editing one in the new version never removes the old one. */
export function mergeRequests(base: Step[] | null, head: Step[] | null): Step[] {
  const group = (s: Step[]) => Map.groupBy(s, x => x.scenario);
  const plain = (s: Step[]) => JSON.stringify(s.map(({ method, path, headers, body, expect, save }) => ({ method, path, headers, body, expect, save })));
  const out = [...(base ?? [])], old = group(out);
  for (const [name, steps] of group(head ?? [])) {
    const before = old.get(name);
    if (!before) out.push(...steps);
    else if (plain(before) !== plain(steps)) out.push(...steps.map((s, i) => ({ ...s, scenario: `${name} (new version)`, id: `${name} (new version)/${i + 1}` })));
  }
  return out;
}

/** The routes in an OpenAPI file, and the paths they may start with, such as "/api/v1". */
export function openapiRoutes(text: string): { method: string; path: string; bases: string[] }[] {
  const doc = yaml(text, "openapi file");
  if (!isObj(doc) || !isObj(doc.paths)) return bad("the openapi file has no paths");
  const servers = [...(Array.isArray(doc.servers) ? doc.servers : []), { url: doc.basePath }].filter(isObj);
  const bases = servers.flatMap(({ url, variables: v }) => {
    if (typeof url !== "string") return [];
    const filled = url.replace(/\{([^}]+)\}/g, (_, n: string) => { const x = isObj(v) ? v[n] : undefined; return isObj(x) ? String(x.default ?? "") : ""; });
    try { return [new URL(filled, "http://app").pathname.replace(/\/+$/, "")]; } catch { return []; }
  });
  return Object.entries(doc.paths).flatMap(([p, ops]) => isObj(ops) ? Object.keys(ops).filter(m => /^(get|post|put|patch|delete)$/.test(m)).map(m => ({ method: m.toUpperCase(), path: p, bases })) : []);
}
