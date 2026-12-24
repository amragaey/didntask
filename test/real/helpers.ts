import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { effects } from "../../src/card.ts";
import { check } from "../../src/check.ts";
import { exampleRepo } from "../../src/demo.ts";
import type { Result } from "../../src/types.ts";

/** Runs the whole tool on the real example app, in Docker, with a real Postgres. */
export async function compare(change: string, edit?: (dir: string) => Promise<void>, task?: string): Promise<Result> {
  const dir = await exampleRepo(change, edit);
  try { return await check({ cwd: dir, ...(task ? { task } : {}) }); } finally { await rm(dir, { recursive: true, force: true }); }
}
export async function swap(dir: string, file: string, from: string | RegExp, to: string): Promise<void> {
  const p = join(dir, file), before = await readFile(p, "utf8"), after = before.replace(from, to);
  if (after === before) throw new Error(`nothing to replace in ${file}`);
  await writeFile(p, after);
}
export const texts = (r: Result) => r.changes.map(c => effects(c).map(e => e.text));
export const count = (r: Result, x: string) => r.requests.filter(q => q.result === x).length;
export const app = "src/server.ts";
