import { createServer, request, type IncomingMessage } from "node:http";
import { stringify } from "yaml";
import { CouldNotCheck, type Json } from "./types.ts";

export const RECORDED_FILE = "didntask.recorded.yml";
const LIMIT = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Obj = { [k: string]: Json };
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const parse = (b: Buffer): Json | undefined => { try { return JSON.parse(b.toString("utf8")) as Json; } catch { return undefined; } };

/** Turns traffic into requests to replay. Text that isn't written in the project's own code is replaced, because it may be private. */
export class Recorder {
  private steps: Obj[] = [];
  private made = new Map<Json, { name: string; step: number; at: string }>();
  private stand = new Map<string, string>();
  private words: Set<string>;
  private parts: Set<string>;
  skipped = 0;
  constructor(words: Set<string>, paths: string[] = []) {
    this.words = words;
    this.parts = new Set([...words, ...paths].flatMap(w => w.split(/[/?]/)).map(p => p.replace(/\.\w+$/, "")));
  }
  get size(): number { return this.steps.length; }

  add(method: string, url: string, body: Json | undefined, status: number, reply: Json | undefined): void {
    if (this.steps.length >= LIMIT) { this.skipped++; return; }
    const step: Obj = { request: `${method} ${this.path(url)}` };
    if (body !== undefined) step.body = this.clean(body, "");
    step.expect = status;
    this.steps.push(step);
    if (method === "POST" && status < 300) this.remember(reply, "", this.steps.length - 1);
  }

  yaml(): string {
    return `# Recorded by didntask. Read it before you use it: unknown text was replaced, but check numbers and dates yourself.\n# Then move what you need to your requests file. Logins and headers were not recorded.\n${stringify({ scenarios: { recorded: this.steps } }, { lineWidth: 0 })}`;
  }

  /** IDs that a request created. Later requests that use one get it from the replay, not from the recording. */
  private remember(v: Json | undefined, at: string, step: number): void {
    if (!isObj(v)) return;
    for (const [k, x] of Object.entries(v)) {
      const here = at ? `${at}.${k}` : k;
      if (isObj(x)) this.remember(x, here, step);
      else if (/(^|_)id$|Id$/.test(k) && (typeof x === "string" || typeof x === "number") && !this.made.has(x)) this.made.set(x, { name: "", step, at: here });
    }
  }
  private use(v: Json): string | undefined {
    const m = this.made.get(v);
    if (!m) return undefined;
    if (!m.name) {
      m.name = `id${[...this.made.values()].filter(x => x.name).length + 1}`;
      const step = this.steps[m.step]!;
      step.save = { ...(isObj(step.save) ? step.save : {}), [m.name]: m.at };
    }
    return `{${m.name}}`;
  }
  private path(url: string): string {
    const u = new URL(`http://x${url}`), segment = (s: string) => {
      const t = decodeURIComponent(s), n = Number(t);
      const made = this.use(t) ?? (t !== "" && Number.isSafeInteger(n) ? this.use(n) : undefined);
      return made ?? (this.parts.has(t) || /^\d{1,8}$/.test(t) ? s : encodeURIComponent(this.text(t)));
    };
    const query = [...u.searchParams].map(([k, v]) => `${encodeURIComponent(k)}=${this.use(v) ?? (/^\d{1,8}$/.test(v) ? v : encodeURIComponent(this.text(v)))}`).join("&");
    return u.pathname.split("/").map(segment).join("/") + (query ? `?${query}` : "");
  }
  private clean(v: Json, key: string): Json {
    if (typeof v === "string") return this.use(v) ?? this.text(v);
    if (typeof v === "number") return (/id$/i.test(key) ? this.use(v) : undefined) ?? (Number.isInteger(v) && Math.abs(v) >= 1e8 ? 100_000_000 : v);
    if (Array.isArray(v)) return v.map(x => this.clean(x, key));
    if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [/^[\w$.-]{1,60}$/.test(k) ? k : this.text(k), this.clean(x, k)]));
    return v;
  }
  private text(v: string): string {
    if (v === "" || (this.words.has(v) && !/[{}]/.test(v)) || /^\d{4}-\d\d-\d\d(T[\d:.]+(Z|[+-][\d:]+)?)?$/.test(v)) return v;
    let s = this.stand.get(v);
    if (!s) {
      const n = this.stand.size + 1;
      s = UUID.test(v) ? `00000000-0000-4000-8000-${String(n).padStart(12, "0")}` : v.includes("@") ? `person${n}@example.com` : /^https?:/.test(v) ? `https://example.com/${n}` : `text ${n}`;
      this.stand.set(v, s);
    }
    return s;
  }
}

/** Passes requests on to an app on this computer and records them until stopped. */
export async function record(to: string, port: number, recorder: Recorder, signal: AbortSignal, ready: (port: number) => void): Promise<void> {
  const target = URL.canParse(to) ? new URL(to) : null;
  if (target?.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname)) throw new CouldNotCheck("didntask only records an app on this computer, such as http://localhost:3000.", "Never record from production.");
  const read = async (m: IncomingMessage) => { const b: Buffer[] = []; for await (const c of m) b.push(c as Buffer); return Buffer.concat(b); };
  const server = createServer((q, r) => void (async () => {
    const sent = await read(q);
    const answer = await new Promise<IncomingMessage>((ok, no) => request({ hostname: target.hostname.replace(/[[\]]/g, ""), port: target.port || 80, method: q.method, path: q.url, headers: { ...q.headers, host: target.host, "accept-encoding": "identity" } }, ok).on("error", no).end(sent));
    const back = await read(answer), body = sent.length ? parse(sent) : undefined;
    if (/^(GET|POST|PUT|PATCH|DELETE)$/.test(q.method!)) {
      if (sent.length && body === undefined) recorder.skipped++;
      else try { recorder.add(q.method!, q.url!, body, answer.statusCode!, parse(back)); } catch { recorder.skipped++; }
    }
    r.writeHead(answer.statusCode!, answer.rawHeaders.length ? answer.headers : {}).end(back);
  })().catch(() => { if (!r.headersSent) r.writeHead(502); r.end("didntask could not reach the app"); }));
  await new Promise<void>((ok, no) => server.once("error", no).listen(port, "127.0.0.1", ok));
  ready((server.address() as { port: number }).port);
  await new Promise<void>(ok => (signal.aborted ? ok() : signal.addEventListener("abort", () => ok(), { once: true })));
  server.closeAllConnections(); server.close();
}
