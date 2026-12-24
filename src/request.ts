import { general } from "./compare.ts";
import type { Difference, Json } from "./types.ts";

export type Label = "asked" | "unasked" | "unclear";

const STOP = new Set("a an and are as at be by for from if in is it its of on or per so than that the then this to url was were when with you your i we".split(" "));
// After one of these, naming a field may mean leaving it alone.
const NEGATION = /\b(no|not|never|without|except|avoid|keep|unchanged|leave|instead|cannot|\w+n['’]t|dont|remove|drop|delete)\b/i;

const words = (s: string) => s.replace(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(w => (w.length > 3 ? w.replace(/(?<!s)s$/, "") : w));

/** Compares changes with the developer's own words. No model: a name is either in the request or it isn't. */
export class Request {
  private said: Set<string> | null;
  private negated: boolean;
  constructor(task: string | null) { this.said = task ? new Set(words(task)) : null; this.negated = NEGATION.test(task ?? ""); }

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
  label(ds: Difference[]): Label {
    if (this.said === null) return "unclear";
    if (ds.every(d => this.asked(d))) return "asked";
    return ds.every(d => this.mentions(d)) ? "unclear" : "unasked";
  }
}
