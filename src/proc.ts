import { spawn } from "node:child_process";
import { CouldNotCheck } from "./types.ts";

export interface Ran { code: number; out: string; err: string }

/** Runs a program without a shell, so nothing in a name or path can become a command. */
export function run(cmd: string, args: string[], opts: { cwd?: string; input?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv } = {}): Promise<Ran> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd: opts.cwd, env: opts.env ?? process.env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = opts.timeoutMs ? setTimeout(() => { err += "\n(stopped: took too long)"; p.kill("SIGKILL"); }, opts.timeoutMs) : null;
    p.stdout.setEncoding("utf8").on("data", d => (out += d));
    p.stderr.setEncoding("utf8").on("data", d => (err += d));
    p.on("error", e => { if (timer) clearTimeout(timer); reject(new CouldNotCheck(`Could not run ${cmd}. Is it installed?`, e.message)); });
    p.on("close", code => { if (timer) clearTimeout(timer); resolve({ code: code ?? 1, out, err }); });
    p.stdin.on("error", () => {});
    p.stdin.end(opts.input ?? "");
  });
}

export async function must(what: string, cmd: string, args: string[], opts: Parameters<typeof run>[2] = {}): Promise<string> {
  const r = await run(cmd, args, opts);
  if (r.code !== 0) throw new CouldNotCheck(what, (r.err || r.out).trim().split("\n").slice(-25).join("\n"));
  return r.out.trim();
}

export const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/** Runs jobs a few at a time, keeping their order in the result. */
export async function pool<T>(limit: number, jobs: (() => Promise<T>)[]): Promise<T[]> {
  const out: T[] = []; let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, async () => { while (next < jobs.length) { const i = next++; out[i] = await jobs[i]!(); } }));
  return out;
}
