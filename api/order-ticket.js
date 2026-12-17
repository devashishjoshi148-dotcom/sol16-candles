// Vercel serverless function: emails every new order to the shop owner as a PDF ticket (invoice).
//
// Set these in Vercel > Project > Settings > Environment Variables:
//   RESEND_API_KEY      API key from resend.com (free plan is enough)
//   ORDER_EMAIL_TO      where tickets go (default: sol.16candle@gmail.com)
//   ORDER_EMAIL_FROM    optional sender, e.g. "Sol.16 Orders <orders@yourdomain.com>"
//                       (default: Sol.16 Orders <onboarding@resend.dev>, which Resend only
//                        delivers to the email address of your own Resend account)
// Until RESEND_API_KEY is set, this endpoint does nothing (returns 503).

const { buildPdf, readOrder, getLogo } = require('./send-invoice');
const hits = new Map(); // best-effort per-IP limit (per server instance)
const inr = n => 'Rs. ' + Number(n).toLocaleString('en-IN');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  const KEY = process.env.RESEND_API_KEY;
  if (!KEY) return res.status(503).json({ ok: false, error: 'not configured' });

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0] || 'x', now = Date.now();
  const h = (hits.get(ip) || []).filter(t => now - t < 3600e3);
  if (h.length >= 10) return res.status(429).json({ ok: false, error: 'too many' });
  hits.set(ip, h.concat(now));

  let o;
  try { o = readOrder(typeof req.body === 'string' ? JSON.parse(req.body) : req.body) }
  catch (e) { return res.status(400).json({ ok: false, error: e.message }) }

  try {
    const pdf = buildPdf(o, await getLogo()), fname = o.no + '-invoice.pdf';
    const pm = o.pay === 'cod' ? 'Cash on delivery' : o.pay === 'online' ? 'Card / online' : 'UPI';
    const lines = o.items.map(i => `${i.name} x ${i.qty} = ${inr(i.price * i.qty)}`);
    const addr = [o.addr, o.city, o.state].filter(Boolean).join(', ') + (o.pin ? ' - ' + o.pin : '');
    const text = [`New order ${o.no}`, '', ...lines, `Total: ${inr(o.total)}`, `Payment: ${pm}`, '',
      `Customer: ${o.name}`, `Phone: +91 ${o.phone}`, o.email ? `Email: ${o.email}` : '', `Address: ${addr}`, '', 'The invoice PDF is attached.']
      .filter((l, k, a) => l !== '' || a[k - 1] !== '').join('\n');
    const html = `<h2>New order ${esc(o.no)}</h2><p>${lines.map(esc).join('<br>')}<br><b>Total: ${esc(inr(o.total))}</b><br>Payment: ${esc(pm)}</p>`
      + `<p><b>${esc(o.name)}</b><br>Phone: <a href="tel:+91${o.phone}">+91 ${o.phone}</a>${o.email ? '<br>Email: ' + esc(o.email) : ''}<br>${esc(addr)}</p><p>The invoice PDF is attached.</p>`;
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.ORDER_EMAIL_FROM || 'Sol.16 Orders <onboarding@resend.dev>',
        to: [process.env.ORDER_EMAIL_TO || 'sol.16candle@gmail.com'],
        subject: `New order ${o.no} - ${inr(o.total)} - ${o.name}`,
        text, html,
        attachments: [{ filename: fname, content: pdf.toString('base64') }]
      })
    });
    if (!r.ok) throw new Error('resend ' + r.status + ' ' + (await r.text()).slice(0, 200));
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('order-ticket failed', e.message);
    return res.status(502).json({ ok: false, error: 'send failed' });
  }
};
