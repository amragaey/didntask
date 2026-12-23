import { cp, mkdtemp, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { must } from "./proc.ts";

const EXAMPLE = join(dirname(fileURLToPath(import.meta.url)), "..", "examples", "refunds");

/** Makes a throwaway git repository with the example app on main and one change on a branch. */
export async function exampleRepo(change: string, edit?: (dir: string) => Promise<void>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "sidecommit-example-"));
  await cp(join(EXAMPLE, "app"), dir, { recursive: true });
  const git = (...args: string[]) => must("Could not create the example repository.", "git", ["-c", "user.name=Sidecommit", "-c", "user.email=example@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd: dir });
  await git("init", "-q", "-b", "main"); await git("add", "."); await git("commit", "-qm", "Refunds API");
  await git("checkout", "-q", "-b", "change"); await mkdir(join(dir, "src"), { recursive: true });
  await cp(join(EXAMPLE, "changes", `${change}.ts`), join(dir, "src", "server.ts"));
  await edit?.(dir);
  await git("add", "-A"); await git("commit", "-qm", "Add currency to refunds");
  return dir;
}
