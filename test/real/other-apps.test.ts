import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { check } from "../../src/check.ts";
import { must } from "../../src/proc.ts";
import type { Result } from "../../src/types.ts";
import { compare, count, swap, texts } from "./helpers.ts";

type Files = Record<string, string>;
async function versions(old: Files, now: Files): Promise<Result> {
  const dir = await mkdtemp(join(tmpdir(), "didntask-test-"));
  const git = (...a: string[]) => must("git", "git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...a], { cwd: dir });
  const write = async (f: Files) => { for (const [n, t] of Object.entries(f)) await writeFile(join(dir, n), t); await git("add", "-A"); await git("commit", "-qm", "x"); };
  try { await git("init", "-q", "-b", "main"); await write(old); await git("checkout", "-qb", "change"); await write(now); return await check({ cwd: dir }); } finally { await rm(dir, { recursive: true, force: true }); }
}

test("a Python app without a database: the change is found, and a changed line that never ran is named", async () => {
  const py = (limit: number) => `import json
from http.server import BaseHTTPRequestHandler, HTTPServer
class H(BaseHTTPRequestHandler):
    def do_DELETE(self):
        self.send_response(${limit * 10})
    def do_GET(self):
        n = int(self.path.split("/")[-1]) if self.path[1:] else 0
        body = json.dumps({"n": n, "size": "large" if n > ${limit} else "small"}).encode()
        self.send_response(200); self.send_header("content-type", "application/json"); self.end_headers(); self.wfile.write(body)
    def log_message(self, *a): pass
HTTPServer(("", 8000), H).serve_forever()
`;
  const r = await versions({
    Dockerfile: 'FROM python:3.13-alpine\nCOPY app.py /app.py\nCMD ["python", "/app.py"]\n', "app.py": py(10),
    "didntask.yml": "app: { port: 8000 }\n", "didntask.requests.yml": "scenarios: { sizes: [GET /5, GET /15, GET /25] }\n",
  }, { "app.py": py(20) });
  assert.deepEqual(texts(r), [["size: large -> small"]]);
  assert.deepEqual(r.changes[0]!.requests, ["sizes/2"]);
  assert.equal(count(r, "identical"), 2);
  assert.deepEqual(r.gaps.map(g => g.text).filter(t => t.includes("app.py")), ["app.py:5: self.send_response(200) never ran"]);
});
test("an app that reaches for the internet is blocked, and the card says so", async () => {
  const js = (word: string) => `const http = require("node:http");
http.createServer(async (q, r) => {
  let out; try { await fetch(q.url === "/ip" ? "http://1.1.1.1/" : "http://api.example.com/", { signal: AbortSignal.timeout(1500) }); out = "reached"; } catch { out = "blocked"; }
  r.setHeader("content-type", "application/json"); r.end(JSON.stringify({ out, word: "${word}" }));
}).listen(3000);
`;
  const r = await versions({
    Dockerfile: 'FROM node:24-alpine\nCOPY app.js /app.js\nCMD ["node", "/app.js"]\n', "app.js": js("a"),
    "didntask.yml": "app: { port: 3000 }\n", "didntask.requests.yml": "scenarios: { out: [GET /name, GET /ip] }\n",
  }, { "app.js": js("b") });
  assert.deepEqual(texts(r), [["word: a -> b"]]);
  assert.ok(r.gaps.some(g => g.text.startsWith("api.example.com")));
  assert.ok(!JSON.stringify(r).includes("reached\""));
});
test("a time in whole seconds is not a change, and doesn't hide the causes", async () => {
  const js = (a: number, b: number) => `const http = require("node:http");
const a = ${a};


const b = ${b};
http.createServer((_, res) => res.end(JSON.stringify({ a, b, expires: new Date(Math.floor(Date.now() / 1000) * 1000 + 6048e5).toISOString() }))).listen(3000);
`;
  const r = await versions({
    Dockerfile: 'FROM node:24-alpine\nCOPY app.js /app.js\nCMD ["node", "/app.js"]\n', "app.js": js(1, 1),
    "didntask.yml": "app: { port: 3000 }\n", "didntask.requests.yml": "scenarios: { one: [GET /] }\n",
  }, { "app.js": js(2, 2) });
  assert.deepEqual(texts(r), [["a: 1 -> 2"], ["b: 1 -> 2"]]);
  assert.deepEqual(r.changes.map(c => c.cause.edits), [["app.js:2"], ["app.js:5"]]);
});
test("a changed file that isn't seen running: unknown in a built app, never loaded in a plain one", async () => {
  const unused = (d: string) => writeFile(join(d, "src/unused.ts"), "export const unused = 1;\n");
  const [plain, built] = await Promise.all([
    compare("hidden-approval", unused),
    compare("hidden-approval", async d => {
      await unused(d);
      await swap(d, "Dockerfile", "USER node", `RUN mkdir dist && node -e "const f=require('fs');f.writeFileSync('dist/main.js',require('module').stripTypeScriptTypes(f.readFileSync('src/server.ts','utf8')))"\nUSER node`);
      await swap(d, "Dockerfile", "src/server.ts\"]", "dist/main.js\"]");
    }),
  ]);
  const about = (r: Result) => r.gaps.map(g => g.text).filter(t => /never loaded|whether the changed lines ran/.test(t));
  assert.deepEqual(about(plain), ["src/unused.ts: never loaded by the app"]);
  assert.equal(about(built).length, 1); assert.match(about(built)[0]!, /unknown, the app runs built code/);
});
