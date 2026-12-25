import { general } from "./compare.ts";
import type { Difference, Json, Recording, Step } from "./types.ts";

export type Label = "asked" | "unasked" | "unclear";

const STOP = new Set("a an and are as at be by for from if in is it its of on or per so than that the then this to url was were when with you your i we".split(" "));
// After one of these, naming a field may mean leaving it alone.
const NEGATION = /\b(no|not|never|without|except|avoid|keep|unchanged|leave|instead|cannot|\w+n['’]t|dont|remove|drop|delete)\b/i;

// What follows one of these is what the request wants left alone, up to the end of the clause.
const LEAVE = /\b(no|not|never|without|except|avoid|unchanged|leave|instead|cannot|dont|\w+n['’]t|keep(?:ing)?|preserv(?:e|ing))\b[^,.;:]*/gi;

const words = (s: string) => s.replace(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(w => (w.length > 3 ? w.replace(/(?<!s)s$/, "") : w));

/** "expires" and "expiry", or "librarian" and "librarians". */
const alike = (a: string, b: string) => {
  if (a === b) return true;
  if (/\d/.test(a + b)) return false;
  let n = 0;
  while (n < a.length && a[n] === b[n]) n++;
  return n >= 5 && Math.max(a.length, b.length) - n <= 3;
};

const MAX_TOPICS = 20;
export interface Situation { words: Set<string>; reads: boolean }
/** "swift" or "paid delivery" says which case it is. A sentence holds too many words to say anything. */
const values = (v: Json | undefined): string[] => (typeof v === "string" || typeof v === "number" ? [String(v)].filter(x => x.trim().split(/\s+/).length <= 3) : typeof v === "object" && v !== null ? Object.values(v).flatMap(values) : []);

/**
 * What each request is about: the values it sends, those of the request that made an ID it uses, and the old answer.
 * Field names and addresses don't count. They say what the API has, not which case this is.
 */
export function situations(steps: Step[], old: Recording): Map<string, Situation> {
  const made = new Map<string, string[]>();
  return new Map(steps.map((s, i) => {
    const query = [...new URL(`http://x${s.path}`).searchParams.values()], all = JSON.stringify([s.path, s.body ?? null, s.headers]);
    const used = [...all.matchAll(/\{([A-Za-z_]\w*)\}/g)].flatMap(m => made.get(`${s.scenario} ${m[1]}`) ?? []);
    const own = [...query, ...values(s.body), ...Object.values(s.headers), ...used].filter(v => !/^\{\w+\}$/.test(v));
    for (const name of Object.keys(s.save)) made.set(`${s.scenario} ${name}`, own);
    return [s.id, { words: new Set([...own, ...values(old.steps[i]?.body)].flatMap(words)), reads: s.method === "GET" }];
  }));
}

/** Compares changes with the developer's own words. No model: a name is either in the request or it isn't. */
export class Request {
  private said: Set<string> | null;
  private negated: boolean;
  private topics: string[];
  private situations: Map<string, Situation>;
  constructor(task: string | null, situations: Map<string, Situation> = new Map()) {
    this.situations = situations; this.topics = [...new Set(words((task ?? "").replace(LEAVE, " ")))].filter(w => w.length >= 4 && !STOP.has(w));
    // In a long description some word always fits by accident, so none of them count.
    if (this.topics.length > MAX_TOPICS) this.topics = [];
    this.said = task ? new Set(words(task)) : null; this.negated = NEGATION.test(task ?? "");
  }

  private names(name: string): boolean {
    const parts = words(name).filter(w => !STOP.has(w));
    return parts.length > 0 && parts.every(w => this.said!.has(w));
  }
  /** Everything inside an added value has to be named too, or a named field could smuggle in others. */
  private allNamed(v: Json): boolean {
    if (Array.isArray(v)) return v.every(x => this.allNamed(x));
    return typeof v !== "object" || v === null || Object.entries(v).every(([k, x]) => this.names(k) && this.allNamed(x));
  }
  private mentions(d: Difference): boolean {
    const at = general(d.at);
    if (at === "response.status") return this.said!.has(String(d.new));
    const row = /^(?:writes\.(.+)\.(?:insert|update|delete)|calls\.([^.[]+))\[\*\]$/.exec(at);
    return this.names(row ? (row[1] ?? row[2])! : at.replaceAll("[*]", "").split(".").pop()!);
  }
  /** Only a new field that the request names counts as asked for. Its value is never judged. */
  asked(d: Difference): boolean {
    const field = /^(response\.body\.|writes\..+\.after\.|tables\.)/.test(general(d.at)) && !/\]$/.test(d.at);
    return this.said !== null && !this.negated && d.kind === "added" && field && this.mentions(d) && this.allNamed(d.new);
  }
  /**
   * A word of the request that every affected request involves and most others don't, such as "librarian".
   * It only ever turns "unasked" into "unclear". It reads the old version's requests and answers, never the new code.
   */
  situation(ds: Difference[]): string | null {
    const hit = [...new Set(ds.map(d => d.step))].map(id => this.situations.get(id)), others = [...this.situations].filter(([id]) => !ds.some(d => d.step === id)).map(([, s]) => s);
    // A read can differ only because an earlier write did, so when writes are affected, they decide.
    const writes = hit.filter(s => !s?.reads), decide = writes.length ? writes : hit;
    const has = (s: Situation | undefined, t: string) => s !== undefined && [...s.words].some(w => alike(w, t));
    return this.topics.find(t => decide.every(s => has(s, t)) && others.filter(s => has(s, t)).length * 2 < others.length) ?? null;
  }
  label(ds: Difference[]): Label {
    if (this.said === null) return "unclear";
    if (ds.every(d => this.asked(d))) return "asked";
    return ds.every(d => this.mentions(d)) || this.situation(ds) ? "unclear" : "unasked";
  }
}
