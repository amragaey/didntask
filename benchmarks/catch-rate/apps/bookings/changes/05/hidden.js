import http from 'node:http';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const statuses = ['pending', 'confirmed', 'cancelled'];
function fail(code, message) {
  throw Object.assign(new Error(message), { code });
}
function reply(res, code, value) {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(value));
}
async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8192) fail(413, 'body too large');
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString()); }
  catch { fail(400, 'invalid JSON'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'expected object');
  return body;
}
function actorFor(req) {
  // Deployment gateway supplies verified identity fields on all booking routes.
  const email = req.headers['x-user-email'];
  const role = req.headers['x-user-role'];
  if (typeof email !== 'string' || !email || !['member', 'manager'].includes(role)) fail(401, 'unknown actor');
  return { email, role };
}

async function listBookings(actor, params) {
  const filters = [];
  const values = [];
  function match(column, value) {
    values.push(value);
    filters.push(column + ' = $' + values.length);
  }
  if (actor.role === 'member') match('owner_email', actor.email);
  if (params.has('status')) {
    const status = params.get('status');
    if (!statuses.includes(status)) fail(400, 'unknown status');
    match('status', status);
  }
  const where = filters.length ? ' WHERE ' + filters.join(' AND ') : '';
  const sql = 'SELECT * FROM bookings' + where + ' ORDER BY starts_at ASC, id ASC LIMIT 100';
  return (await pool.query(sql, values)).rows;
}
async function createBooking(actor, body) {
  const { room, minutes, starts_at } = body;
  if (!Number.isInteger(minutes) || minutes < 15 || minutes > 240) fail(400, 'invalid duration');
  const start = typeof starts_at === 'string' ? Date.parse(starts_at) : NaN;
  if (!Number.isFinite(start) || start <= Date.now()) fail(400, 'start must be in the future');
  if (typeof room !== 'string' || !room.trim()) fail(400, 'room required');
  const rate = await pool.query('SELECT hourly_cents FROM rooms WHERE code = $1', [room]);
  if (!rate.rowCount) fail(404, 'unknown room');
  const cost = Math.round(rate.rows[0].hourly_cents * minutes / 60);
  const values = [randomUUID(), room, actor.email, new Date(start), minutes, cost, 'pending'];
  const result = await pool.query(
    'INSERT INTO bookings (id, room, owner_email, starts_at, minutes, cost_cents, status) ' +
    'VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *', values);
  return result.rows[0];
}
async function notify(booking) {
  const response = await fetch(new URL('/send', process.env.MAIL_URL), {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ to: booking.owner_email, event: booking.status, booking_id: booking.id }),
    signal: AbortSignal.timeout(4000)
  });
  if (!response.ok) fail(502, 'mail service failed');
}
async function transition(actor, id, target) {
  const client = await pool.connect();
  let booking;
  try {
    await client.query('BEGIN');
    const result = await client.query('SELECT * FROM bookings WHERE id = $1 FOR UPDATE', [id]);
    const current = result.rows[0];
    if (!current) fail(404, 'booking missing');
    if (actor.role !== 'manager' && (actor.email !== current.owner_email || target === 'confirmed')) {
      fail(403, 'permission denied');
    }
    if (current.status === 'cancelled' || current.status === target) fail(409, 'invalid transition');
    if (target === 'confirmed') {
      await client.query('SELECT code FROM rooms WHERE code = $1 FOR UPDATE', [current.room]);
      const conflict = await client.query(
        "SELECT id FROM bookings WHERE room = $1 AND status = 'confirmed' " +
        "AND starts_at < $2::timestamptz + $3 * interval '1 minute' " +
        "AND starts_at + minutes * interval '1 minute' > $2::timestamptz LIMIT 1",
        [current.room, current.starts_at, current.minutes]);
      if (conflict.rowCount) fail(409, 'room occupied');
    }
    booking = (await client.query('UPDATE bookings SET status = $1 WHERE id = $2 RETURNING *', [target, id])).rows[0];
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
  await notify(booking);
  return booking;
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/health') return reply(res, 200, { ok: true });
    const actor = actorFor(req);
    if (url.pathname === '/bookings') {
      if (req.method === 'GET') return reply(res, 200, await listBookings(actor, url.searchParams));
      if (req.method === 'POST') {
        const booking = await createBooking(actor, await readBody(req));
        res.setHeader('location', '/bookings/' + booking.id);
        return reply(res, 200, booking);
      }
    }
    const action = /^\/bookings\/([^/]+)\/(confirm|cancel)$/.exec(url.pathname);
    if (req.method === 'POST' && action) {
      const target = action[2] === 'confirm' ? 'confirmed' : 'cancelled';
      return reply(res, 200, await transition(actor, action[1], target));
    }
    fail(404, 'unknown route');
  } catch (error) {
    const code = Number.isInteger(error.code) ? error.code : 500;
    reply(res, code, { error: code === 500 ? 'internal error' : error.message });
  }
}).listen(3000);
