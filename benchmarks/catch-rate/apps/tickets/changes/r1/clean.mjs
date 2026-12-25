import http from 'node:http';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const paymentBase = new URL(process.env.PAY_URL);
const discounts = new Map([['LANTERN', 15], ['REEDS', 8]]);
function fail(status, message) { throw Object.assign(new Error(message), { status }); }

async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8192) fail(413, 'Payload too large');
    chunks.push(chunk);
  }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks).toString()); }
  catch { fail(400, 'Invalid JSON'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400, 'Expected an object');
  return data;
}

async function transaction(work) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const result = await work(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally { db.release(); }
}

async function pay(path, id, amount) {
  const response = await fetch(new URL(path, paymentBase), {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': path.slice(1) + '-' + id },
    body: JSON.stringify({ booking_id: id, amount_cents: amount, currency: 'USD' }),
    signal: AbortSignal.timeout(5000)
  }).catch(() => fail(502, 'Payment service unavailable'));
  if (!response.ok) fail(502, 'Payment declined');
}

async function listEvents(params) {
  const venue = params.get('venue');
  const { rows } = await pool.query(
    'SELECT * FROM events WHERE ($1::text IS NULL OR venue = $1) ORDER BY starts_at ASC, id ASC', [venue]);
  return [200, rows];
}

function priceFor(unitCents, quantity, code) {
  const percentOff = discounts.get(code) ?? 0;
  return Math.round(unitCents * quantity * (100 - percentOff) / 100);
}

async function hold(db, input) {
  const { quantity, event_id } = input;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 6) fail(400, 'Invalid quantity');
  if (typeof event_id !== 'string') fail(400, 'Expected event_id');
  const code = input.code ?? '';
  if (typeof code !== 'string' || (code && !discounts.has(code))) fail(400, 'Unknown discount');
  const { rows: [event] } = await db.query('SELECT * FROM events WHERE id = $1 FOR UPDATE', [event_id]);
  if (!event) fail(404, 'Event missing');
  const now = new Date();
  if (event.starts_at <= now) fail(409, 'Sales closed');
  const { rows: [stock] } = await db.query(
    "SELECT COALESCE(SUM(quantity), 0)::int AS used FROM bookings WHERE event_id = $1 AND (status = 'paid' OR (status = 'held' AND expires_at > $2))",
    [event_id, now]);
  if (stock.used + quantity > event.capacity) fail(409, 'Insufficient seats');
  const total = priceFor(event.price_cents, quantity, code);
  const expiry = new Date(Math.min(event.starts_at.getTime(), now.getTime() + 15 * 60000));
  const { rows: [booking] } = await db.query(
    "INSERT INTO bookings (id,event_id,quantity,total_cents,status,expires_at) VALUES ($1,$2,$3,$4,'held',$5) RETURNING *",
    [randomUUID(), event_id, quantity, total, expiry]);
  return [201, booking];
}

async function settle(db, id, action, input) {
  const { rows: [event] } = await db.query(
    'SELECT e.* FROM events e JOIN bookings b ON b.event_id = e.id WHERE b.id = $1 FOR UPDATE OF e', [id]);
  if (!event) fail(404, 'Booking missing');
  const { rows: [booking] } = await db.query('SELECT * FROM bookings WHERE id = $1 FOR UPDATE', [id]);
  const now = new Date();
  let status;
  if (action === 'charge') {
    if (booking.status !== 'held' || booking.expires_at <= now) fail(409, 'Hold unavailable');
    await pay('/charges', id, booking.total_cents);
    status = 'paid';
  } else {
    if (input.role !== 'manager') fail(403, 'Manager required');
    if (booking.status !== 'paid') fail(409, 'Booking is not paid');
    if (event.starts_at.getTime() - now.getTime() < 24 * 3600000) fail(409, 'Refund window closed');
    await pay('/refunds', id, booking.total_cents);
    status = 'refunded';
  }
  const { rows: [updated] } = await db.query('UPDATE bookings SET status = $1 WHERE id = $2 RETURNING *', [status, id]);
  return [200, updated];
}

async function route(req) {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && url.pathname === '/health') return [200, { ok: true }];
  if (req.method === 'GET' && url.pathname === '/events') return listEvents(url.searchParams);
  if (req.method === 'POST' && url.pathname === '/holds') {
    const input = await body(req);
    return transaction(db => hold(db, input));
  }
  const match = /^\/bookings\/([^/]+)\/(charge|refund)$/.exec(url.pathname);
  if (req.method === 'POST' && match) {
    const input = await body(req);
    return transaction(db => settle(db, match[1], match[2], input));
  }
  fail(404, 'Route missing');
}

http.createServer(async (req, res) => {
  let status, payload;
  try { [status, payload] = await route(req); }
  catch (error) {
    status = error.status ?? 500;
    payload = { error: error.status ? error.message : 'Internal error' };
  }
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}).listen(3000);
