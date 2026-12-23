import { mkdir, readFile, writeFile, rm, cp } from "node:fs/promises";
import { dirname, join } from "node:path";
import { CouldNotCheck } from "./types.ts";
import { must, run } from "./proc.ts";

export interface Hunk { file: string; oldStart: number; oldLines: string[]; newStart: number; newLines: string[]; whole: boolean }

export class Repo {
  dir: string;
  constructor(dir: string) { this.dir = dir; }
  static async open(cwd: string): Promise<Repo> {
    return new Repo(await must("This folder is not inside a git repository.", "git", ["rev-parse", "--show-toplevel"], { cwd }));
  }
  git(what: string, ...args: string[]): Promise<string> { return must(what, "git", args, { cwd: this.dir }); }
  async sha(ref: string): Promise<string> {
    if (ref.startsWith("-")) throw new CouldNotCheck(`Not a git version: ${ref}`);
    return this.git(`Git does not know the version "${ref}".`, "rev-parse", "--verify", `${ref}^{commit}`);
  }
  /** Where the new version branched off from the main line. */
  async defaultBase(head: string): Promise<string> {
    for (const b of ["origin/HEAD", "origin/main", "origin/master", "main", "master"]) {
      const r = await run("git", ["merge-base", b, head], { cwd: this.dir });
      if (r.code === 0) return r.out.trim();
    }
    throw new CouldNotCheck("Could not work out what to compare with. Use --base <version>.");
  }
  async read(sha: string, path: string): Promise<string | null> {
    const r = await run("git", ["show", `${sha}:${path}`], { cwd: this.dir });
    return r.code === 0 ? r.out : null;
  }
  async dirty(): Promise<boolean> { return (await run("git", ["status", "--porcelain", "--untracked-files=no"], { cwd: this.dir })).out.trim() !== ""; }
  async export(sha: string, to: string): Promise<void> {
    await mkdir(to, { recursive: true });
    const tar = to + ".tar";
    await this.git("Could not read that version from git.", "archive", "--format=tar", "-o", tar, sha);
    await must("Could not unpack that version.", "tar", ["-xf", tar, "-C", to]);
    await rm(tar);
  }
  /** Every separate edit between two versions. New, deleted and binary files count as one edit. */
  async hunks(base: string, head: string): Promise<Hunk[]> {
    const names = (await this.git("Could not list the changed files.", "diff", "--no-renames", "--name-status", "-z", base, head)).split("\0").filter(Boolean);
    const out: Hunk[] = [];
    for (let i = 0; i < names.length; i += 2) {
      const status = names[i]!, file = names[i + 1]!;
      if (status !== "M") { const old = status === "D" ? await this.read(base, file) : null, now = status === "A" ? await this.read(head, file) : null; out.push({ file, oldStart: 1, oldLines: old?.split("\n") ?? [], newStart: 1, newLines: now?.split("\n") ?? [], whole: true }); continue; }
      const text = await this.git("Could not read the changes.", "-c", "core.quotepath=off", "diff", "--no-renames", "--no-color", "--no-ext-diff", "--no-textconv", "-U0", base, head, "--", `:(literal)${file}`);
      let h: Hunk | null = null; const before = out.length;
      for (const line of text.split("\n")) {
        const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
        if (m) { h = { file, oldStart: +m[1]!, oldLines: [], newStart: +m[3]!, newLines: [], whole: false }; out.push(h); }
        else if (h && line.startsWith("-")) h.oldLines.push(line.slice(1));
        else if (h && line.startsWith("+")) h.newLines.push(line.slice(1));
      }
      if (out.length === before) out.push({ file, oldStart: 1, oldLines: [], newStart: 1, newLines: [], whole: true });
    }
    return out;
  }
}

export const editName = (h: Hunk) => `${h.file}:${h.newLines.length ? h.newStart : h.newStart + 1}`;

/** Copies the new version with some edits put back to how they were in the old one. */
export async function revert(oldDir: string, newDir: string, to: string, hunks: Hunk[]): Promise<void> {
  await cp(newDir, to, { recursive: true, verbatimSymlinks: true });
  for (const [file, hs] of Map.groupBy(hunks, h => h.file)) {
    const target = join(to, file);
    if (hs.some(h => h.whole)) {
      await rm(target, { force: true });
      await mkdir(dirname(target), { recursive: true });
      await cp(join(oldDir, file), target, { verbatimSymlinks: true }).catch(() => {}); // absent when the file is new
      continue;
    }
    const lines = (await readFile(target, "utf8")).split("\n");
    // From the bottom up, so earlier line numbers stay right.
    for (const h of hs.toSorted((a, b) => b.newStart - a.newStart)) lines.splice(h.newLines.length ? h.newStart - 1 : h.newStart, h.newLines.length, ...h.oldLines);
    await writeFile(target, lines.join("\n"));
  }
}
