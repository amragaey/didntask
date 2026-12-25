import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { nodeTooOld } from "../../src/needs.ts";

/** Runs one command in an empty folder where only these programs exist. */
function init(programs: Record<string, string>, ...command: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "didntask-needs-")), bin = mkdtempSync(join(tmpdir(), "didntask-bin-"));
  symlinkSync(process.execPath, join(bin, "node"));
  for (const [name, body] of Object.entries(programs)) { writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`); chmodSync(join(bin, name), 0o755); }
  const r = spawnSync(process.execPath, [resolve("src/cli.ts"), ...(command.length ? command : ["init"])], { cwd: dir, env: { PATH: bin }, encoding: "utf8" });
  const files = readdirSync(dir);
  rmSync(dir, { recursive: true }); rmSync(bin, { recursive: true });
  return { code: r.status, text: r.stderr, out: r.stdout, files };
}

test("Node versions", () => {
  assert.deepEqual(["18.20.0", "20.19.0", "22.17.9", "22.18.0", "24.0.0"].map(nodeTooOld), [true, true, true, false, false]);
});
test("setup refuses, lists everything missing at once, and writes nothing", () => {
  const r = init({});
  assert.equal(r.code, 2); assert.match(r.text, /git-scm/); assert.match(r.text, /get-docker/); assert.deepEqual(r.files, []);
});
test("Docker that is installed but stopped is told apart from missing Docker", () => {
  const r = init({ git: "exit 0", docker: '[ "$1" = --version ]' });
  assert.equal(r.code, 2); assert.match(r.text, /installed but not running/); assert.doesNotMatch(r.text, /git-scm|get-docker/); assert.deepEqual(r.files, []);
});
test("install adds the skill only when everything is there, and passes options on", () => {
  const npx = 'echo "added: $*"', all = { git: "exit 0", docker: "exit 0", npx };
  const refused = init({ git: "exit 0", npx }, "install", "-a", "cursor");
  assert.equal(refused.code, 2); assert.match(refused.text, /get-docker/); assert.doesNotMatch(refused.out, /added/);
  const ok = init(all, "install", "-a", "cursor");
  assert.equal(ok.code, 0); assert.match(ok.out, /added: -y skills add amragaey\/didntask -a cursor/);
  assert.equal(init({ ...all, npx: "exit 1" }, "install").code, 2);
});
