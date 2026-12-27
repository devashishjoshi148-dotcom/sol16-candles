// Orders and shop settings, kept in Upstash Redis (added from Vercel > Storage).
// Vercel sets the two connection variables itself when the database is connected to the project.
const crypto = require('crypto');
const PRODUCTS = require('../products.js');
const env = ends => { const k = Object.keys(process.env).find(k => ends.some(e => k.endsWith(e)) && process.env[k]); return k ? process.env[k] : '' };
const URL_ = () => env(['KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL']);
const TOKEN = () => env(['KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN']);
const ready = () => !!(URL_() && TOKEN());
const STATUSES = ['pending', 'confirmed', 'packed', 'out', 'delivered', 'declined'];

async function cmd(...args) {
  const r = await fetch(URL_(), { method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN(), 'Content-Type': 'application/json' }, body: JSON.stringify(args.map(String)) });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error('store: ' + (j.error || r.status));
  return j.result;
}
const parse = s => { try { return s ? JSON.parse(s) : null } catch (e) { return null } };
const digits = p => String(p || '').replace(/\D/g, '').slice(-10);

// true if this key was used more than `max` times in `secs` seconds
async function limited(key, max, secs) {
  const n = await cmd('INCR', 'rl:' + key);
  if (n === 1) await cmd('EXPIRE', 'rl:' + key, secs);
  return n > max;
}

async function catalog() { return (ready() && parse(await cmd('GET', 'catalog'))) || {} }
const saveCatalog = c => cmd('SET', 'catalog', JSON.stringify(c));

const basePrices = p => p.opts ? p.opts.size.map(s => s.price) : [p.price];
function priceOf(name, cat) {
  for (const p of PRODUCTS) {
    const i = p.opts ? p.opts.size.findIndex(s => name.startsWith(`${p.name} (${s.n}, `)) : name === p.name ? 0 : -1;
    if (i < 0) continue;
    const c = cat[p.id]; return (c && c.prices && c.prices[i]) || basePrices(p)[i];
  }
  return null;
}

async function addOrder(o) {
  const cat = await catalog();
  const rec = {
    id: o.no, no: o.no, ts: Date.now(), status: 'pending', note: '', name: o.name, phone: o.phone, email: o.email,
    addr: o.addr, city: o.city, state: o.state, pin: o.pin, gift: o.gift, pay: o.pay, items: o.items, total: o.total,
    priceAlert: o.items.some(i => priceOf(i.name, cat) !== i.price)
  };
  // never overwrite an existing order that happens to have the same number
  if (!await cmd('SET', 'order:' + rec.id, JSON.stringify(rec), 'NX')) {
    rec.id = o.no + '-' + crypto.randomBytes(3).toString('hex');
    await cmd('SET', 'order:' + rec.id, JSON.stringify(rec));
  }
  await cmd('ZADD', 'orders', rec.ts, rec.id);
  return { id: rec.id, priceAlert: rec.priceAlert };
}
const getOrder = async id => parse(await cmd('GET', 'order:' + id));
async function listOrders(n) {
  const ids = await cmd('ZRANGE', 'orders', 0, n - 1, 'REV');
  return ids.length ? (await cmd('MGET', ...ids.map(i => 'order:' + i))).map(parse).filter(Boolean) : [];
}
async function setStatus(id, status, note) {
  const o = await getOrder(id);
  if (!o) return null;
  const from = o.status;
  if (status) { if (!STATUSES.includes(status)) throw new Error('bad status'); o.status = status }
  if (note != null) o.note = note;
  o.updated = Date.now();
  await cmd('SET', 'order:' + id, JSON.stringify(o));
  return { order: o, from };
}
async function removeOrder(id) { await cmd('DEL', 'order:' + id); await cmd('ZREM', 'orders', id) }

module.exports = { ready, limited, catalog, saveCatalog, addOrder, getOrder, listOrders, setStatus, removeOrder, digits, basePrices, PRODUCTS, STATUSES };
