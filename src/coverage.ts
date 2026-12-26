import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat } from "node:fs/promises";
import { SourceMap } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "./proc.ts";
import { isPythonCode, readNotes } from "./python.ts";
import type { App } from "./sandbox.ts";

interface Script { url: string; functions: { ranges: { startOffset: number; endOffset: number; count: number }[] }[] }
/** Source file -> line -> the first piece of code on it that never ran. */
export type NeverRan = Map<string, Map<number, string>>;
/** `blind`: some code that ran was built from files we can't name, so a file missing from `loaded` may still have run. */
export interface Coverage { node: boolean; python: boolean; blind: boolean; loaded: Set<string>; neverRan: NeverRan }

/** Whether this file's language gave coverage. */
export const covers = (c: Coverage | null, f: string) => Boolean(c && (isNodeCode(f) ? c.node : isPythonCode(f) && c.python));
export const isNodeCode = (f: string) => /\.[cm]?[jt]sx?$/.test(f) && !/\.d\.[cm]?ts$/.test(f);

/** Paints ranges from the widest to the narrowest, so inner counts win. */
export function unrun(length: number, script: Script): Uint8Array {
  const dead = new Uint8Array(length);
  for (const r of script.functions.flatMap(f => f.ranges).sort((a, b) => b.endOffset - b.startOffset - (a.endOffset - a.startOffset))) dead.fill(r.count ? 0 : 1, r.startOffset, r.endOffset);
  return dead;
}

/** Whether a file in the container is a file of the project itself, wherever the Dockerfile put it. */
export const isSource = (path: string, dir: string) => path.split("/").some((_, i, all) => i > 0 && existsSync(join(dir, ...all.slice(i))));

/** Works out which lines of the project's own files never ran. Null if the app gave no coverage. */
export async function readCoverage(app: App, changed: string[], tmp: string, dir: string): Promise<Coverage | null> {
  await mkdir(tmp, { recursive: true });
  if (!(await app.coverage(join(tmp, "cov")))) return null;
  const names = await readdir(join(tmp, "cov")).catch(() => []);
  const scripts = new Map<string, Script[]>();
  for (const n of names) if (n.endsWith(".json")) {
    const data = JSON.parse(await readFile(join(tmp, "cov", n), "utf8").catch(() => "{}")) as { result?: Script[] };
    for (const s of data.result ?? []) if (s.url.startsWith("file:///") && !s.url.includes("/node_modules/")) scripts.set(s.url, [...(scripts.get(s.url) ?? []), s]);
  }
  const files = changed.filter(isNodeCode), notes = readNotes(await readFile(join(tmp, "cov", "python.txt"), "utf8").catch(() => ""));
  const out: Coverage = { node: scripts.size > 0, python: notes !== null, blind: false, loaded: new Set(), neverRan: new Map() };
  for (const [f, lines] of notes ?? []) { out.loaded.add(f); out.neverRan.set(f, new Map(lines.map(n => [n, ""]))); }
  if (!scripts.size) return notes ? out : null;
  const owner = (path: string) => files.filter(f => path.endsWith("/" + f) || f.endsWith("/" + path.replace(/^(\.\.?\/)+/, "").replace(/^\//, "")) || f === path.replace(/^(\.\.?\/)+/, "")).sort((a, b) => b.length - a.length)[0];
  const direct = [...scripts.keys()].filter(u => owner(fileURLToPath(u)));
  // Built apps (dist/*.js) need their source maps; copy everything only when a changed file wasn't loaded directly.
  const wanted = direct.length === files.length ? direct : [...scripts.keys()].slice(0, 400);
  if (wanted !== direct && wanted.length < scripts.size) out.blind = true;
  await pool(8, wanted.map((url, i) => async () => {
    const path = fileURLToPath(url), local = join(tmp, `s${i}`);
    const unnamed = () => { if (!isSource(path, dir)) out.blind = true; };
    if (!(await app.copyOut(path, local)) || (await stat(local)).size > 5e6) return unnamed();
    const text = await readFile(local, "utf8"), runs = scripts.get(url)!.map(s => unrun(text.length, s));
    const dead = (p: number) => runs.every(r => r[p] === 1);
    const same = owner(path);
    let map: SourceMap | null = null;
    if (!same) {
      const m = /\/\/# sourceMappingURL=(\S+)\s*$/.exec(text)?.[1];
      let raw: string | null = null;
      if (m?.startsWith("data:")) raw = Buffer.from(m.slice(m.indexOf(",") + 1), "base64").toString("utf8");
      else if (m && (await app.copyOut(join(path, "..", decodeURIComponent(m)), local + ".map"))) raw = await readFile(local + ".map", "utf8");
      if (!raw) return unnamed();
      try { map = new SourceMap(JSON.parse(raw)); } catch { return unnamed(); }
      for (const s of map.payload.sources) { const f = s ? owner(s) : undefined; if (f) out.loaded.add(f); }
    } else out.loaded.add(same);
    let offset = 0;
    text.split("\n").forEach((line, row) => {
      const plain = line.trim();
      if (plain && !/^(\/\/|\*|\/\*)/.test(plain)) for (let col = 0; col < line.length; col++) {
        // Look only at the start of each word, and skip bare punctuation.
        if (!dead(offset + col) || !/[\w'"`]/.test(line[col]!) || (col > 0 && /[\w'"`]/.test(line[col - 1]!) && dead(offset + col - 1))) continue;
        let file = same, at = row + 1;
        if (map) { const e = map.findEntry(row, col); if (!("originalSource" in e) || !e.originalSource) continue; file = owner(e.originalSource); at = e.originalLine + 1; }
        if (!file) continue;
        const lines = out.neverRan.get(file) ?? new Map<number, string>();
        if (!lines.has(at)) { let end = col; while (end < line.length && dead(offset + end)) end++; lines.set(at, line.slice(col, end).trim()); }
        out.neverRan.set(file, lines);
      }
      offset += line.length + 1;
    });
  }));
  return out;
}
