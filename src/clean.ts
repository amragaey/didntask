import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Difference, Json } from "./types.ts";

const CODE = /\.([cm]?[jt]sx?|py|rb|go|rs|java|kt|cs|php|ex|exs|scala|swift)$/;

/** Short text written in the project's own code, such as a status name. It is safe to show. */
export async function codeWords(dirs: string[], extra: string[]): Promise<Set<string>> {
  const words = new Set<string>();
  const scan = (t: string) => { for (const m of t.matchAll(/'([^'\\\n]{1,60})'|"([^"\\\n]{1,60})"|`([^`\\\n$]{1,60})`/g)) words.add((m[1] ?? m[2] ?? m[3])!); };
  const walk = async (d: string): Promise<void> => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      if (e.isDirectory() && !/^(node_modules|\.git|dist|build|tests?|__tests__|fixtures?|seeds?|examples?)$/.test(e.name)) await walk(join(d, e.name));
      else if (e.isFile() && CODE.test(e.name) && !/\.(test|spec|seed|fixture)s?\./.test(e.name)) scan(await readFile(join(d, e.name), "utf8"));
    }
  };
  for (const d of dirs) await walk(d);
  for (const f of extra) scan(await readFile(f, "utf8").catch(() => ""));
  return words;
}

export class Cleaner {
  private words: Set<string>;
  private seen = new Map<string, number>();
  constructor(words: Set<string>) { this.words = words; }
  /** Replaces text that isn't from the code with a stand-in. Equal text gets the same stand-in. */
  value(v: Json): Json {
    if (typeof v === "string") {
      if (v === "" || /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(v) || this.words.has(v) || /^\d{4}-\d\d-\d\d([T ][\d:.]+(Z|[+-][\d:]+)?)?$/.test(v)) return v;
      if (!this.seen.has(v)) this.seen.set(v, this.seen.size + 1);
      return `<text ${this.seen.get(v)}, ${v.length} chars>`;
    }
    if (typeof v === "number") { const digits = String(Math.abs(v)).replace(/\D/g, "").length; return digits >= 9 && Number.isInteger(v) ? `<number, ${digits} digits>` : v; }
    if (Array.isArray(v)) return v.map(x => this.value(x));
    if (typeof v === "object" && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [/^[\w$-]{1,60}$/.test(k) && !/\d{6}/.test(k) ? k : "<name>", this.value(x)]));
    return v;
  }
  /** Outcomes are our own words, not recorded data. */
  difference(d: Difference): Difference { return d.at === "outcome" ? d : { ...d, old: this.value(d.old), new: this.value(d.new) }; }
}
