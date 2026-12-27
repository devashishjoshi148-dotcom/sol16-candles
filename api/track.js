// Public: order status, only when the order number AND the phone number match.
const store = require('./_store');
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  if (!store.ready()) return res.status(503).json({ ok: false });
  try {
    const ip = String(req.headers['x-forwarded-for'] || 'x').split(',')[0];
    if (await store.limited('track:' + ip, 30, 3600)) return res.status(429).json({ ok: false });
    const b = req.body || {}, no = String(b.no || '').trim().toUpperCase();
    const o = /^SOL16-\d{4,}$/.test(no) ? await store.getOrder(no) : null;
    if (!o || o.phone !== store.digits(b.phone)) return res.status(404).json({ ok: false });
    return res.status(200).json({ ok: true, status: o.status, note: o.note || '' });
  } catch (e) { console.error('track', e.message); return res.status(502).json({ ok: false }) }
};
