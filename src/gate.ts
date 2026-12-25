/**
 * Runs inside a small container next to the app. It is the only thing the app can reach
 * besides its database. It forwards our requests to the app, plays the outside services,
 * and answers name lookups so we learn which other hosts the app tried to reach.
 */
export const GATE_CONTROL = 9000, GATE_SERVICES = 7000;

export const GATE_SCRIPT = `
import http from "node:http"; import dgram from "node:dgram";
const { TOKEN, APP_PORT, SERVICES } = process.env, services = JSON.parse(SERVICES);
let calls = [], hosts = new Set();
const read = async s => { const b = []; for await (const c of s) b.push(c); return Buffer.concat(b); };
const json = b => { try { return JSON.parse(b); } catch { return b.length ? String(b) : null; } };
services.forEach((s, i) => http.createServer(async (q, r) => {
  const body = json(await read(q)), path = q.url.split("?")[0];
  const reply = s.replies.find(x => x.method === q.method && x.path.split("/").length === path.split("/").length && x.path.split("/").every((p, n) => p === "*" || p === path.split("/")[n]));
  calls.push({ service: s.env, method: q.method, path: q.url, body, answered: !!reply });
  r.writeHead(reply ? reply.status : 501, { "content-type": "application/json" });
  r.end(JSON.stringify(reply ? reply.body : { error: "no sample reply configured" }));
}).listen(${GATE_SERVICES} + i));
const send = m => new Promise(done => {
  const sentAt = Date.now(), body = m.body === undefined ? null : Buffer.from(JSON.stringify(m.body));
  const q = http.request({ host: "app", port: APP_PORT, method: m.method, path: m.path, headers: { ...(body ? { "content-type": "application/json", "content-length": body.length } : {}), ...m.headers }, timeout: m.timeoutMs }, async r => {
    try { const b = await read(r); done({ sentAt, doneAt: Date.now(), status: r.statusCode, headers: r.headers, body: b.toString("utf8") }); } catch (e) { done({ sentAt, error: e.code || "broken" }); }
  });
  q.on("timeout", () => { q.destroy(); done({ sentAt, error: "timeout" }); });
  q.on("error", e => done({ sentAt, error: e.code || e.message }));
  q.end(body);
});
http.createServer(async (q, r) => {
  if (q.headers.authorization !== TOKEN) { r.writeHead(403); return r.end(); }
  const m = json(await read(q)); let out;
  if (q.url === "/send") out = await send(m);
  else { out = { calls, hosts: [...hosts], now: Date.now() }; calls = []; }
  r.end(JSON.stringify(out));
}).listen(${GATE_CONTROL}, () => console.log("ready"));
const dns = dgram.createSocket("udp4");
dns.on("message", (m, from) => { let i = 12; const o = []; while (m[i]) { o.push(m.toString("latin1", i + 1, i + 1 + m[i])); i += m[i] + 1; } if (o.length > 1) hosts.add(o.join(".").slice(0, 200)); const a = Buffer.from(m); a[2] = 0x81; a[3] = 0x83; dns.send(a, from.port, from.address); });
dns.bind(53);
`;
