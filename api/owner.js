// Owner app API. Needs OWNER_PASSWORD (at least 8 characters) in Vercel > Settings > Environment Variables.
// Changing OWNER_PASSWORD signs out every phone.
const crypto = require('crypto');
const store = require('./_store');
const { readOrder } = require('./send-invoice');
const { notify } = require('./_notify');
const DAYS = 60, NAME = 'sol16owner';
const PW = () => process.env.OWNER_PASSWORD || '';
const sha = s => crypto.createHash('sha256').update(String(s)).digest();
const sign = exp => crypto.createHmac('sha256', sha('sol16-owner:' + PW())).update(String(exp)).digest('base64url');
const cookie = (v, age) => `${NAME}=${v}; Path=/api/owner; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;
function signedIn(req) {
  const m = String(req.headers.cookie || '').match(/(?:^|;\s*)sol16owner=(\d+)\.([\w-]+)/);
  return !!m && +m[1] > Date.now() && crypto.timingSafeEqual(sha(m[2]), sha(sign(m[1])));
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST' || !String(req.headers['content-type'] || '').startsWith('application/json')) return res.status(405).json({ ok: false });
  if (!store.ready() || PW().length < 8) return res.status(503).json({ ok: false, error: 'setup', db: store.ready(), password: PW().length >= 8 });
  const b = req.body || {};
  try {
    if (b.action === 'login') {
      const ip = String(req.headers['x-forwarded-for'] || 'x').split(',')[0];
      if (await store.limited('login:' + ip, 8, 900)) return res.status(429).json({ ok: false, error: 'wait' });
      if (!crypto.timingSafeEqual(sha(b.password || ''), sha(PW()))) return res.status(401).json({ ok: false, error: 'wrong' });
      const exp = Date.now() + DAYS * 864e5;
      res.setHeader('Set-Cookie', cookie(exp + '.' + sign(exp), DAYS * 86400));
      return res.status(200).json({ ok: true });
    }
    if (!signedIn(req)) return res.status(401).json({ ok: false, error: 'login' });

    if (b.action === 'logout') { res.setHeader('Set-Cookie', cookie('', 0)); return res.status(200).json({ ok: true }) }
    if (b.action === 'load') return res.status(200).json({ ok: true, orders: await store.listOrders(300), catalog: await store.catalog() });

    if (b.action === 'status') {
      const note = b.note == null ? null : String(b.note).replace(/\s+/g, ' ').trim().slice(0, 300);
      const r = await store.setStatus(String(b.id), b.status || null, note);
      if (!r) return res.status(404).json({ ok: false, error: 'gone' });
      // the first approve / decline emails the customer
      let sent = null;
      if (r.from === 'pending' && (b.status === 'confirmed' || b.status === 'declined')) sent = await notify(readOrder(r.order), b.status === 'confirmed');
      return res.status(200).json({ ok: true, order: r.order, sent });
    }
    if (b.action === 'delete') { await store.removeOrder(String(b.id)); return res.status(200).json({ ok: true }) }

    if (b.action === 'catalog') {
      const p = store.PRODUCTS.find(x => x.id === b.id);
      const prices = Array.isArray(b.prices) ? b.prices.map(Number) : [];
      if (!p || prices.length !== store.basePrices(p).length || prices.some(n => !Number.isInteger(n) || n < 1 || n > 100000) || !['', 'low', 'out'].includes(b.stock)) return res.status(400).json({ ok: false, error: 'bad' });
      const c = await store.catalog();
      // 0 = same as products.js, so later edits there still show
      const base = store.basePrices(p);
      c[p.id] = { prices: prices.map((n, i) => n === base[i] ? 0 : n), stock: b.stock };
      await store.saveCatalog(c);
      return res.status(200).json({ ok: true, catalog: c });
    }
    return res.status(400).json({ ok: false });
  } catch (e) { console.error('owner', e.message); return res.status(502).json({ ok: false, error: 'server' }) }
};
