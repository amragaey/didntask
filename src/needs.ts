import { run } from "./proc.ts";
import { CouldNotCheck } from "./types.ts";

const works = (cmd: string, ...args: string[]) => run(cmd, args, { timeoutMs: 20_000 }).then(r => r.code === 0, () => false);

export function nodeTooOld(version: string): boolean {
  const [major = 0, minor = 0] = version.split(".").map(Number);
  return major < 22 || (major === 22 && minor < 18);
}

/** Stops with everything that is missing at once, so nobody fixes one problem only to meet the next. */
export async function requireTools(): Promise<void> {
  const [git, docker, running] = await Promise.all([works("git", "--version"), works("docker", "--version"), works("docker", "version", "--format", "{{.Server.Version}}")]);
  const missing: string[] = [];
  if (nodeTooOld(process.versions.node)) missing.push(`Node 22.18 or later. This is ${process.versions.node}. Get it: https://nodejs.org`);
  if (!git) missing.push("git. Get it: https://git-scm.com/downloads");
  if (!docker) missing.push("Docker. Get it: https://docs.docker.com/get-started/get-docker");
  else if (!running) missing.push("Docker is installed but not running, or you have no access to it. Start it and try again.");
  if (missing.length) throw new CouldNotCheck("Something didntask needs is missing. Nothing was changed.", missing.join("\n"));
}
