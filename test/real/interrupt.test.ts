import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { rm } from "node:fs/promises";
import { test } from "node:test";
import { check } from "../../src/check.ts";
import { exampleRepo } from "../../src/demo.ts";
import { run } from "../../src/proc.ts";

for (const [when, ms] of [["Building", 300], ["Replaying", 1200]] as const) test(`stopping while ${when.toLowerCase()} is not a result and leaves nothing behind`, async () => {
  const dir = await exampleRepo("refactor"), stop = new AbortController(), id = "t" + randomBytes(4).toString("hex");
  const mine = async () => (await Promise.all([["ps", "-aq"], ["network", "ls", "-q"], ["images", "-q"]].map(list => run("docker", [...list, "--filter", `label=sidecommit=${id}`])))).map(r => r.out.trim()).join("");
  let before = "";
  const job = check({ cwd: dir, id, signal: stop.signal, progress: t => { if (t.startsWith(when)) setTimeout(() => void mine().then(x => { before = x; stop.abort(); }), ms); } });
  await assert.rejects(job, /Stopped before finishing/);
  if (when === "Replaying") assert.notEqual(before, "", "the test should interrupt something real");
  assert.equal(await mine(), "");
  await rm(dir, { recursive: true, force: true });
});
