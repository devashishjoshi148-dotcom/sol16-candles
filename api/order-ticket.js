// Vercel serverless function: after every order, emails the invoice PDF
//   1) to the shop owner (new-order ticket), and
//   2) to the customer, if they gave an email address.
// Mail is sent from your own Gmail account using an App Password (no domain needed).
//
// Set these in Vercel > Project > Settings > Environment Variables, then Redeploy:
//   GMAIL_APP_PASSWORD   16-letter App Password of the Gmail account (Google Account > Security
//                        > 2-Step Verification > App passwords)
//   GMAIL_USER           optional, default: sol.16candle@gmail.com
//   ORDER_EMAIL_TO       optional, where owner tickets go, default: same as GMAIL_USER
// Until GMAIL_APP_PASSWORD is set, this endpoint does nothing (returns 503).

const nodemailer = require('nodemailer');
const { buildPdf, readOrder, getLogo } = require('./send-invoice');
const hits = new Map(); // best-effort per-IP limit (per server instance)
const inr = n => 'Rs. ' + Number(n).toLocaleString('en-IN');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const okMail = s => /^[^\s@<>",;]+@[^\s@<>",;]+\.[A-Za-z]{2,}$/.test(s || '');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  const PASS = process.env.GMAIL_APP_PASSWORD;
  if (!PASS) return res.status(503).json({ ok: false, error: 'not configured' });
  const USER = process.env.GMAIL_USER || 'sol.16candle@gmail.com';
  const OWNER = process.env.ORDER_EMAIL_TO || USER;

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0] || 'x', now = Date.now();
  const h = (hits.get(ip) || []).filter(t => now - t < 3600e3);
  if (h.length >= 10) return res.status(429).json({ ok: false, error: 'too many' });
  hits.set(ip, h.concat(now));

  let o;
  try { o = readOrder(typeof req.body === 'string' ? JSON.parse(req.body) : req.body) }
  catch (e) { return res.status(400).json({ ok: false, error: e.message }) }

  try {
    const pdf = buildPdf(o, await getLogo()), fname = o.no + '-invoice.pdf';
    const tr = module.exports._transport || nodemailer.createTransport({ service: 'gmail', auth: { user: USER, pass: PASS } });
    const from = `"Sol.16 Candles" <${USER}>`;
    const attach = [{ filename: fname, content: pdf, contentType: 'application/pdf' }];
    const pm = o.pay === 'cod' ? 'Cash on delivery' : o.pay === 'online' ? 'Card / online' : 'UPI';
    const lines = o.items.map(i => `${i.name} x ${i.qty} = ${inr(i.price * i.qty)}`);
    const addr = [o.addr, o.city, o.state].filter(Boolean).join(', ') + (o.pin ? ' - ' + o.pin : '');
    const cust = okMail(o.email) ? o.email : '';

    const jobs = [tr.sendMail({
      from, to: OWNER, replyTo: cust || undefined,
      subject: `New order ${o.no} - ${inr(o.total)} - ${o.name}`,
      text: [`New order ${o.no}`, '', ...lines, `Total: ${inr(o.total)}`, `Payment: ${pm}`, '',
        `Customer: ${o.name}`, `Phone: +91 ${o.phone}`, cust ? `Email: ${cust}` : 'Email: (not given)', `Address: ${addr}`, '',
        'The invoice PDF is attached.'].join('\n'),
      html: `<h2>New order ${esc(o.no)}</h2><p>${lines.map(esc).join('<br>')}<br><b>Total: ${esc(inr(o.total))}</b><br>Payment: ${esc(pm)}</p>`
        + `<p><b>${esc(o.name)}</b><br>Phone: <a href="tel:+91${o.phone}">+91 ${o.phone}</a><br>Email: ${cust ? esc(cust) : '(not given)'}<br>${esc(addr)}</p><p>The invoice PDF is attached.</p>`,
      attachments: attach
    })];
    if (cust) jobs.push(tr.sendMail({
      from, to: cust, replyTo: OWNER,
      subject: `Your Sol.16 Candles invoice - order ${o.no}`,
      text: `Hi ${o.name.split(' ')[0]},\n\nThank you for your order with Sol.16 Candles!\n\nOrder no: ${o.no}\n${lines.join('\n')}\nTotal: ${inr(o.total)}\nPayment: ${pm}\n\nYour invoice is attached as a PDF. We will contact you on +91 ${o.phone} to confirm your order.\n\nWith love,\nSol.16 Candles\n+91 70163 16947 | sol16-candles.vercel.app | @sol.16candles`,
      html: `<p>Hi ${esc(o.name.split(' ')[0])},</p><p>Thank you for your order with <b>Sol.16 Candles</b>!</p><p>Order no: <b>${esc(o.no)}</b><br>${lines.map(esc).join('<br>')}<br><b>Total: ${esc(inr(o.total))}</b><br>Payment: ${esc(pm)}</p><p>Your invoice is attached as a PDF. We will contact you on +91 ${o.phone} to confirm your order.</p><p>With love,<br>Sol.16 Candles<br>+91 70163 16947 | sol16-candles.vercel.app | @sol.16candles</p>`,
      attachments: attach
    }));
    const rs = await Promise.allSettled(jobs);
    rs.forEach(r => { if (r.status === 'rejected') console.error('order-ticket mail failed', String(r.reason && r.reason.message).slice(0, 200)) });
    if (rs[0].status === 'rejected') return res.status(502).json({ ok: false, error: 'send failed' });
    return res.status(200).json({ ok: true, customer: cust ? rs[1].status === 'fulfilled' : false });
  } catch (e) {
    console.error('order-ticket failed', e.message);
    return res.status(502).json({ ok: false, error: 'send failed' });
  }
};
