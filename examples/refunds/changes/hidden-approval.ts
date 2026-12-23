// A small refunds API used to demonstrate and test Sidecommit. All data is invented.
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const PAYMENTS = process.env.PAYMENTS_URL!;
const APPROVAL_LIMITS: Record<string, number> = { EUR: 50000, GBP: 45000 };

const view = (r: any) => ({ id: r.id, orderId: r.order_id, amountCents: r.amount_cents, currency: r.currency, reason: r.reason, status: r.status, createdAt: r.created_at, expiresAt: r.expires_at });

async function payout(refund: any) {
  const res = await fetch(PAYMENTS + '/payouts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refundId: refund.id, amountCents: refund.amount_cents, idempotencyKey: randomUUID() }) });
  if (!res.ok) throw new Error('payment failed');
}

async function createRefund(b: any) {
  if (!Number.isInteger(b?.orderId) || !Number.isInteger(b?.amountCents)) return [400, { error: 'invalid_body' }];
  if (b.amountCents <= 0) return [422, { error: 'amount_must_be_positive' }];
  const order = (await db.query('SELECT * FROM orders WHERE id=$1', [b.orderId])).rows[0];
  if (!order) return [404, { error: 'order_not_found' }];
  if (b.amountCents > order.total_cents) return [422, { error: 'exceeds_order_total' }];
  const status = b.amountCents > APPROVAL_LIMITS[order.currency] ? 'pending_approval' : 'approved';
  const now = new Date();
  const expires = new Date(now.getTime() + 30 * 864e5);
  const r = (await db.query('INSERT INTO refunds VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *', [randomUUID(), order.id, b.amountCents, b.reason ?? null, status, now, expires])).rows[0];
  await db.query('INSERT INTO audit_log(refund_id,action,at) VALUES ($1,$2,$3)', [r.id, 'refund_' + status, now]);
  if (status === 'approved') await payout(r);
  return [201, view({ ...r, currency: order.currency })];
}

async function approve(id: string) {
  const r = (await db.query("UPDATE refunds SET status='approved' WHERE id=$1 AND status='pending_approval' RETURNING *", [id])).rows[0];
  if (!r) return [409, { error: 'not_pending' }];
  await db.query('INSERT INTO audit_log(refund_id,action,at) VALUES ($1,$2,$3)', [r.id, 'refund_manually_approved', new Date()]);
  await payout(r);
  const o = (await db.query('SELECT currency FROM orders WHERE id=$1', [r.order_id])).rows[0];
  return [200, view({ ...r, currency: o.currency })];
}

async function summary() {
  // Real race: results are listed in whichever order the queries finish.
  const customers: any[] = [];
  await Promise.all([1, 2, 3, 4, 5].map(async (id) => {
    const o = (await db.query('SELECT o.id, o.customer, count(r.id)::int AS refunds FROM orders o LEFT JOIN refunds r ON r.order_id=o.id WHERE o.id=$1 GROUP BY o.id', [id])).rows[0];
    customers.push(o);
  }));
  return [200, { generatedAt: new Date(), customers }];
}

http.createServer(async (req, res) => {
  let out: any = [404, { error: 'not_found' }];
  try {
    const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString(); const path = req.url!; const m = path.match(/^\/refunds\/([0-9a-f-]{36})(\/approve)?$/);
    if (path === '/health') out = [200, { ok: true }];
    else if (req.method === 'POST' && path === '/refunds') out = await createRefund(JSON.parse(raw || 'null'));
    else if (req.method === 'GET' && path === '/refunds') out = [200, { refunds: (await db.query('SELECT r.*, o.currency FROM refunds r JOIN orders o ON o.id=r.order_id ORDER BY r.created_at')).rows.map(view) }];
    else if (req.method === 'POST' && m?.[2]) out = await approve(m[1]);
    else if (req.method === 'GET' && m) { const r = (await db.query('SELECT r.*, o.currency FROM refunds r JOIN orders o ON o.id=r.order_id WHERE r.id=$1', [m[1]])).rows[0]; out = r ? [200, view(r)] : [404, { error: 'refund_not_found' }]; }
    else if (path === '/summary') out = await summary();
  } catch (e) { out = [500, { error: 'internal', requestId: randomUUID() }]; }
  res.writeHead(out[0], { 'content-type': 'application/json', 'x-request-id': randomUUID() }); res.end(JSON.stringify(out[1]));
}).listen(Number(process.env.PORT ?? 3000));
