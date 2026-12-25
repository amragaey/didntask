const http = require('node:http');

const menu = [
  { sku: 'reed-bowl', name: 'Reed Bowl', cents: 875, vegetarian: true },
  { sku: 'ember-pie', name: 'Ember Pie', cents: 1250, vegetarian: false },
  { sku: 'cloud-tart', name: 'Cloud Tart', cents: 425, vegetarian: true }
];
const orders = new Map();
let nextId = 1;

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8192) fail(413, 'Body too large');
    chunks.push(chunk);
  }
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    fail(400, 'Invalid JSON');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400, 'Expected object');
  return data;
}

function deliveryTime(value) {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  if (!Number.isFinite(time) || new Date(time).toISOString() !== value) fail(422, 'Use UTC ISO timestamp');
  const now = Date.now();
  if (time < now + 15 * 60000 || time > now + 7 * 86400000) fail(422, 'Outside booking window');
  const hour = new Date(time).getUTCHours();
  if (hour < 11 || hour >= 21) fail(422, 'Kitchen closed');
  return value;
}

function quote(items, distanceKm) {
  if (!Array.isArray(items) || items.length === 0) fail(422, 'Empty basket');
  if (!Number.isFinite(distanceKm) || distanceKm <= 0 || distanceKm > 8) fail(422, 'Outside delivery area');
  const seen = new Set();
  let count = 0;
  let subtotal = 0;
  for (const item of items) {
    const dish = menu.find(row => row.sku === item?.sku);
    if (!dish || seen.has(dish.sku)) fail(422, 'Unknown or repeated dish');
    if (!Number.isInteger(item.quantity) || item.quantity < 1) fail(422, 'Invalid quantity');
    seen.add(dish.sku);
    count += item.quantity;
    subtotal += dish.cents * item.quantity;
  }
  if (count > 20) fail(422, 'Basket limit exceeded');
  const fee = subtotal >= 5000 ? 0 : 200 + Math.round(distanceKm * 45);
  return { subtotal, fee, total: subtotal + fee };
}

async function bookPickup(order) {
  try {
    const url = new URL('/pickups', process.env.COURIER_URL);
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderId: order.id, deliverAt: order.deliverAt }),
      signal: AbortSignal.timeout(3000)
    });
    if (!response.ok) throw new Error('Pickup rejected');
  } catch {
    fail(502, 'Courier unavailable');
  }
}

const transitions = {
  placed: { cooking: 'kitchen', cancelled: 'manager' },
  cooking: { ready: 'kitchen' },
  ready: { delivered: 'courier' }
};
const pending = new Set();

async function transition(order, data) {
  if (typeof data.status !== 'string') fail(409, 'Invalid transition');
  const role = Object.hasOwn(transitions[order.status] || {}, data.status) &&
    transitions[order.status][data.status];
  if (!role) fail(409, 'Invalid transition');
  if (data.role !== role) fail(403, 'Wrong role');
  if (pending.has(order.id)) fail(409, 'Update in progress');
  if (data.status === 'ready') {
    pending.add(order.id);
    try {
      await bookPickup(order);
    } finally {
      pending.delete(order.id);
    }
  }
  order.status = data.status;
  return order;
}

async function route(req, res) {
  const url = new URL(req.url, 'http://restaurant.local');
  if (req.method === 'GET' && url.pathname === '/health') return { ok: true };
  if (req.method === 'GET' && url.pathname === '/menu') {
    return [...menu].sort((a, b) => a.name.localeCompare(b.name));
  }
  if (req.method === 'POST' && url.pathname === '/orders') {
    const data = await readBody(req);
    const deliverAt = deliveryTime(data.deliverAt);
    const price = quote(data.items, data.distanceKm);
    const order = { id: nextId++, status: 'placed', deliverAt, items: data.items, ...price };
    orders.set(order.id, order);
    res.statusCode = 201;
    return order;
  }
  if (req.method === 'GET' && url.pathname === '/orders') {
    const status = url.searchParams.get('status');
    const cursor = url.searchParams.get('beforeId');
    if (cursor !== null && (!/^\d+$/.test(cursor) || !Number.isSafeInteger(Number(cursor)) || Number(cursor) < 1)) {
      fail(400, 'Invalid cursor');
    }
    return [...orders.values()]
      .filter(o => (cursor === null || o.id < Number(cursor)) && (cursor !== null || !status || o.status === status))
      .sort((a, b) => b.id - a.id);
  }
  const match = /^\/orders\/(\d+)\/status$/.exec(url.pathname);
  if (req.method === 'PATCH' && match) {
    const order = orders.get(Number(match[1]));
    if (!order) fail(404, 'Unknown order');
    return transition(order, await readBody(req));
  }
  fail(404, 'Unknown route');
}

http.createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json');
  try {
    res.end(JSON.stringify(await route(req, res)));
  } catch (error) {
    res.statusCode = error.status || 500;
    res.end(JSON.stringify({ error: error.status ? error.message : 'Internal error' }));
  }
}).listen(3000);
