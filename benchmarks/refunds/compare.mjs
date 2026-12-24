// Runs old, old again and a candidate; reports raw and de-noised differences.
import { spawn } from 'node:child_process'; import http from 'node:http'; import { readFileSync, writeFileSync } from 'node:fs'; import pg from 'pg';
const PG = process.env.PG; const admin = new pg.Client({ connectionString: PG + '/postgres' }); await admin.connect();
const inputs = JSON.parse(readFileSync('inputs.json')); let port = 9000, seq = 0; const calls = {};
const gw = http.createServer(async (q, s) => { let b = ''; for await (const c of q) b += c; const [, k, ...p] = q.url.split('/'); (calls[k] ??= []).push({ method: q.method, path: '/' + p.join('/'), body: JSON.parse(b || 'null') }); s.end('{}'); }).listen(8999);
await admin.query('DROP DATABASE IF EXISTS tpl WITH (FORCE)'); await admin.query('CREATE DATABASE tpl');
{ const c = new pg.Client({ connectionString: PG + '/tpl' }); await c.connect(); await c.query(readFileSync('seed.sql', 'utf8')); await c.end(); }
const flat = (v, p = '', o = {}) => { if (v && typeof v === 'object') { const e = Object.entries(v); if (!e.length) o[p] = '(empty)'; for (const [k, x] of e) flat(x, p + '/' + k, o); } else o[p] = v; return o; };
async function run(file, reqs) {
  const k = 'r' + ++seq, p = ++port; await admin.query(`CREATE DATABASE ${k} TEMPLATE tpl`);
  const app = spawn('node', ['app/' + file + '.ts'], { env: { ...process.env, PORT: p, DATABASE_URL: `${PG}/${k}`, GATEWAY_URL: `http://127.0.0.1:8999/${k}` }, stdio: 'inherit' });
  const base = 'http://127.0.0.1:' + p; for (let i = 0; ; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch {} if (i > 200) throw new Error('app did not start'); await new Promise(r => setTimeout(r, 25)); }
  const db = new pg.Client({ connectionString: `${PG}/${k}` }); await db.connect(); const obs = [], bodies = []; let nc = 0;
  for (const [method, path, body] of reqs) {
    const url = path.replace(/\{\{(\d+)\.(\w+)\}\}/g, (_, i, f) => bodies[i]?.[f]);
    const r = await fetch(base + url, { method, body: body && JSON.stringify(body) }); const j = await r.json(); bodies.push(j);
    const tables = {}; for (const [t, o] of [['orders', 'id'], ['refunds', 'created_at'], ['audit_log', 'id']]) tables[t] = JSON.parse(JSON.stringify((await db.query(`SELECT * FROM ${t} ORDER BY ${o}`)).rows));
    const c = (calls[k] ?? []).slice(nc); nc += c.length; obs.push(flat({ status: r.status, reqid: r.headers.get('x-request-id'), body: j, db: tables, calls: c }));
  }
  await db.end(); app.kill(); await new Promise(r => app.on('exit', r)); await admin.query(`DROP DATABASE ${k} WITH (FORCE)`); return obs;
}
const diff = (a, b) => a.flatMap((x, i) => [...new Set([...Object.keys(x), ...Object.keys(b[i])])].filter(p => x[p] !== b[i][p]).map(p => ({ i, p, old: x[p], new: b[i][p] })));
const gen = p => p.replace(/\/\d+(?=\/|$)/g, '/*'); const key = (reqs, d) => `${reqs[d.i][0]} ${reqs[d.i][1].replace(/\{\{.*?\}\}/, ':id')} ${gen(d.p)}`;
if (process.env.MODE === 'noise') {
  // How many calibration runs until an identical version stops raising false alarms?
  const reqs = [...inputs.existing, ...inputs.edge], runs = []; for (let i = 0; i < 40; i++) runs.push(await run('old', reqs));
  const sorted = o => { const j = {}; const idx = [...new Set(Object.keys(o).filter(p => p.startsWith('/body/customers/')).map(p => p.split('/')[3]))]; for (const [p, v] of Object.entries(o)) if (!p.startsWith('/body/customers/')) j[p] = v; for (const i of idx) for (const f of ['customer', 'refunds']) j[`/body/customers/${o[`/body/customers/${i}/id`]}/${f}`] = o[`/body/customers/${i}/${f}`]; return j; };
  const out = {}; const pick = (n, not) => { const s = new Set(); while (s.size < n) { const r = Math.floor(Math.random() * runs.length); if (r !== not) s.add(r); } return [...s]; };
  for (const [name, rs] of [['lists compared by position', runs], ['lists matched by id', runs.map(r => r.map(sorted))]]) for (const k of [2, 3, 5, 10]) { let bad = 0; const T = 1000;
    for (let t = 0; t < T; t++) { const c = pick(k + 1), cand = rs[c.pop()], ref = rs[c[0]]; const N = new Set(c.slice(1).flatMap(i => diff(ref, rs[i]).map(d => key(reqs, d)))); if (diff(ref, cand).some(d => !N.has(key(reqs, d)))) bad++; }
    out[`${name}, ${k} old runs`] = (bad / T * 100).toFixed(1) + '% false alarms'; }
  writeFileSync('out/noise.json', JSON.stringify(out, null, 1)); console.log(out); process.exit(0);
}
const report = {};
for (const [set, reqs] of [['existing', inputs.existing], ['existing+edge', [...inputs.existing, ...inputs.edge]]]) {
  const [a, a2, a3] = [await run('old', reqs), await run('old', reqs), await run('old', reqs)];
  const N1 = new Set(diff(a, a2).map(d => key(reqs, d)));
  const res = { requests: reqs.length, observedFields: a.reduce((n, o) => n + Object.keys(o).length, 0), noiseRules: [...N1].length, selfCheck: { raw: diff(a, a3).length, afterNoise: diff(a, a3).filter(d => !N1.has(key(reqs, d))).length } };
  for (const f of ['new-clean', 'new-hidden', 'new-masked']) {
    const raw = diff(a, await run(f, reqs)), left = raw.filter(d => !N1.has(key(reqs, d))); const g = {};
    for (const d of left) (g[`${gen(d.p)}: ${JSON.stringify(d.old)} -> ${JSON.stringify(d.new)}`] ??= new Set()).add(d.i);
    res[f] = { rawDiffs: raw.length, afterNoise: left.length, requestsChanged: new Set(left.map(d => d.i)).size, groups: Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.size + ' request(s)'])) };
  }
  report[set] = res;
}
writeFileSync('out/report.json', JSON.stringify(report, null, 1)); gw.close(); await admin.end(); process.exit(0);
