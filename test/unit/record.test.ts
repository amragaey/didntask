import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { parseRequests } from "../../src/config.ts";
import { record, Recorder } from "../../src/record.ts";

const words = new Set(["/refunds", "/users", "damaged"]);
const steps = (r: Recorder) => parseRequests(r.yaml(), "recorded").map(({ method, path, body, expect, save }) => ({ request: `${method} ${path}`, body, expect, save }));

test("nothing private reaches the file, and equal text stays equal", () => {
  const r = new Recorder(words);
  r.add("POST", "/users", { email: "ada@corp.test", name: "Ada Lovelace", card: 4111111111111111, note: "damaged", "ada@corp.test": 1, url: "https://corp.test/ada", tags: ["sk_live_abc"] }, 201, { id: 7 });
  r.add("GET", "/users/ada%40corp.test?q=Ada+Lovelace&page=2", undefined, 200, []);
  assert.doesNotMatch(r.yaml(), /ada|corp|lovelace|4111|sk_live/i);
  const [a, b] = steps(r);
  assert.equal((a!.body as { note: string }).note, "damaged");
  assert.equal(b!.request, `GET /users/${encodeURIComponent((a!.body as { email: string }).email)}?q=text%202&page=2`);
});
test("an address with a double slash keeps every part", () => {
  const r = new Recorder(words);
  r.add("GET", "//refunds/1", undefined, 200, {});
  assert.equal(steps(r)[0]!.request, "GET //refunds/1");
});
test("an id made by an earlier request is taken from the replay, not the recording", () => {
  const r = new Recorder(words), id = "3f0c2c1e-5b7a-4c0e-9d59-0a6f5d0f7a11";
  r.add("POST", "/refunds", { orderId: 1, amount: 7 }, 201, { data: { id }, n: 7 });
  r.add("POST", "/users", {}, 201, { id: 7 });
  r.add("GET", `/refunds/${id}`, undefined, 200, {});
  r.add("POST", "/refunds", { userId: 7, amount: 7 }, 201, {});
  const [a, b, c, d] = steps(r);
  assert.deepEqual(a!.save, { id1: "data.id" }); assert.equal(c!.request, "GET /refunds/{id1}");
  assert.deepEqual(b!.save, { id2: "id" }); assert.deepEqual(d!.body, { userId: "{id2}", amount: 7 });
});
test("records real traffic without changing the answers, and refuses apps elsewhere", async () => {
  const app = createServer((q, s) => { s.writeHead(q.url === "/refunds" ? 201 : 404, { "content-type": "application/json", "x-test": "1" }); s.end('{"id":5}'); });
  await new Promise<void>(ok => app.listen(0, "127.0.0.1", ok));
  const r = new Recorder(words), stop = new AbortController(), port = await new Promise<number>((ok, no) => { record(`http://127.0.0.1:${(app.address() as { port: number }).port}`, 0, r, stop.signal, ok).catch(no); });
  const a = await fetch(`http://127.0.0.1:${port}/refunds`, { method: "POST", body: '{"amount":3}', headers: { authorization: "Bearer secret" } });
  assert.deepEqual([a.status, a.headers.get("x-test"), await a.json()], [201, "1", { id: 5 }]);
  await (await fetch(`http://127.0.0.1:${port}/refunds/5`)).text();
  stop.abort(); app.close();
  assert.deepEqual(steps(r).map(s => [s.request, s.expect]), [["POST /refunds", 201], ["GET /refunds/{id1}", 404]]);
  assert.doesNotMatch(r.yaml(), /secret/);
  for (const to of ["https://api.example.com", "http://10.0.0.5:3000", "nonsense"]) await assert.rejects(record(to, 0, r, stop.signal, () => {}), /only records an app on this computer/);
});
test("the command keeps the project's own path words, replaces others, and never overwrites a recording", async () => {
  const dir = mkdtempSync(join(tmpdir(), "didntask-record-")), app = createServer((_, s) => s.end("{}"));
  await new Promise<void>(ok => app.listen(0, "127.0.0.1", ok));
  try {
    writeFileSync(join(dir, "app.js"), "const route = /^\\/refunds\\/(\\w+)\\/approve$/;"); writeFileSync(join(dir, "seed.sql"), "-- /lovelace");
    execFileSync("git", ["init", "-q"], { cwd: dir }); execFileSync("git", ["add", "."], { cwd: dir });
    const start = () => spawn(process.execPath, [resolve("src/cli.ts"), "record", "--port", "0", "--to", `http://127.0.0.1:${(app.address() as { port: number }).port}`], { cwd: dir });
    const p = start(), port = await new Promise<string>(ok => p.stdout.on("data", d => { const m = /localhost:(\d+)/.exec(String(d)); if (m) ok(m[1]!); }));
    await fetch(`http://127.0.0.1:${port}/refunds/4/approve`, { method: "POST" }); await fetch(`http://127.0.0.1:${port}/refunds/lovelace`);
    const done = new Promise(ok => p.on("exit", ok)); p.kill("SIGINT");
    assert.equal(await done, 0);
    const text = readFileSync(join(dir, "didntask.recorded.yml"), "utf8");
    assert.match(text, /POST \/refunds\/4\/approve/); assert.doesNotMatch(text, /lovelace/);
    assert.equal(await new Promise(ok => start().on("exit", ok)), 2);
  } finally { app.close(); rmSync(dir, { recursive: true }); }
});
