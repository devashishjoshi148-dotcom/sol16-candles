// Owner approval page. GET shows the order with Approve / Decline buttons (so mail scanners that
// open links cannot approve by accident). POST does the action: emails the customer (if they gave an
// email) and shows a WhatsApp button to message the customer.
const nodemailer = require('nodemailer');
const { buildPdf, readOrder, getLogo } = require('./send-invoice');
const { unpack } = require('./_approve');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = n => 'Rs. ' + Number(n).toLocaleString('en-IN');
const okMail = s => /^[^\s@<>",;]+@[^\s@<>",;]+\.[A-Za-z]{2,}$/.test(s || '');
const page = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>body{font-family:system-ui,sans-serif;background:#f6efe7;margin:0;padding:1rem;color:#3a2618}.c{max-width:460px;margin:1rem auto;background:#fff;border-radius:16px;padding:1.3rem;box-shadow:0 4px 20px #0001}h2{margin:.2rem 0 .8rem}table{width:100%;border-collapse:collapse}td{padding:.25rem 0}.b{display:block;width:100%;box-sizing:border-box;text-align:center;padding:.85rem;border-radius:999px;border:0;font:inherit;font-weight:600;font-size:1rem;margin-top:.7rem;cursor:pointer;text-decoration:none}.g{background:#1f8f4e;color:#fff}.r{background:#fff;color:#a33;border:1.5px solid #a33}.w{background:#25d366;color:#fff}.m{color:#7a6050;font-size:.9rem}</style></head><body><div class="c">${body}</div></body></html>`;
const summary = o => `<table>${o.items.map(i => `<tr><td>${esc(i.name)}</td><td>x${i.qty}</td><td align="right">${esc(inr(i.price * i.qty))}</td></tr>`).join('')}<tr><td colspan="2"><b>Total</b></td><td align="right"><b>${esc(inr(o.total))}</b></td></tr></table><p><b>${esc(o.name)}</b><br>+91 ${esc(o.phone)}${o.email ? '<br>' + esc(o.email) : ''}<br>${esc([o.addr, o.city, o.state].filter(Boolean).join(', '))}${o.pin ? ' - ' + esc(o.pin) : ''}</p><p class="m">Payment: ${o.pay === 'cod' ? 'Cash on delivery' : o.pay === 'online' ? 'Card / online (call the customer)' : 'UPI'}</p>`;

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
  let q = req.method === 'POST' ? (typeof req.body === 'string' ? Object.fromEntries(new URLSearchParams(req.body)) : (req.body || {})) : (req.query || {});
  const raw = unpack(q.d, q.s);
  if (!raw) return res.status(400).send(page('Invalid link', '<h2>Link not valid</h2><p>This approval link is invalid or has expired (links work for 30 days).</p>'));
  let o; try { o = readOrder(raw) } catch (e) { return res.status(400).send(page('Invalid order', '<h2>Order not valid</h2>')) }
  const first = o.name.split(' ')[0];
  if (req.method !== 'POST') {
    return res.status(200).send(page('Approve order ' + o.no, `<h2>Order ${esc(o.no)}</h2>${summary(o)}<form method="POST"><input type="hidden" name="d" value="${esc(q.d)}"><input type="hidden" name="s" value="${esc(q.s)}"><button class="b g" name="act" value="approve">Approve and place this order</button><button class="b r" name="act" value="decline">Decline</button></form>`));
  }
  const approve = q.act !== 'decline';
  const USER = process.env.GMAIL_USER || 'sol.16candle@gmail.com', PASS = process.env.GMAIL_APP_PASSWORD;
  const cust = okMail(o.email) ? o.email : '';
  let mailed = false;
  if (cust && (PASS || module.exports._transport)) {
    try {
      const tr = module.exports._transport || nodemailer.createTransport({ service: 'gmail', auth: { user: USER, pass: PASS } });
      const from = `"Sol.16 Candles" <${USER}>`, OWNER = process.env.ORDER_EMAIL_TO || USER;
      if (approve) {
        const pm = o.pay === 'cod' ? 'Cash on delivery' : o.pay === 'online' ? 'Card / online' : 'UPI';
        const lines = o.items.map(i => `${i.name} x ${i.qty} = ${inr(i.price * i.qty)}`);
        await tr.sendMail({ from, to: cust, replyTo: OWNER, subject: `Your order is confirmed - ${o.no} | Sol.16 Candles`,
          text: `Hi ${first},\n\nGood news! Your order ${o.no} is approved and placed.\n\n${lines.join('\n')}\nTotal: ${inr(o.total)}\nPayment: ${pm}\n\nYour invoice is attached as a PDF. We will contact you on +91 ${o.phone} about delivery.\n\nWith love,\nSol.16 Candles\n+91 70163 16947 | sol16-candles.vercel.app | @sol.16candles`,
          attachments: [{ filename: o.no + '-invoice.pdf', content: buildPdf(o, await getLogo()), contentType: 'application/pdf' }] });
      } else {
        await tr.sendMail({ from, to: cust, replyTo: OWNER, subject: `About your order ${o.no} | Sol.16 Candles`,
          text: `Hi ${first},\n\nSorry, we could not take your order ${o.no} right now. Please contact us on +91 70163 16947 and we will help you.\n\nSol.16 Candles` });
      }
      mailed = true;
    } catch (e) { console.error('approve mail failed', String(e.message).slice(0, 200)) }
  }
  const wtxt = approve
    ? `Hi ${first}! Your Sol.16 Candles order ${o.no} is approved and placed.\n${o.items.map(i => `${i.name} x ${i.qty}`).join('\n')}\nTotal: ${inr(o.total)}\nThank you!`
    : `Hi ${first}, sorry, we could not take your Sol.16 Candles order ${o.no} right now. Please message us and we will help.`;
  const wa = `https://wa.me/91${o.phone}?text=${encodeURIComponent(wtxt)}`;
  return res.status(200).send(page(approve ? 'Approved' : 'Declined', `<h2>${approve ? '&#10003; Order approved' : 'Order declined'}</h2><p>${esc(o.no)} - ${esc(o.name)}</p><p class="m">${cust ? (mailed ? 'Email sent to ' + esc(cust) + '.' : 'Could not email ' + esc(cust) + '. Please use WhatsApp below.') : 'Customer gave no email. Please message them on WhatsApp.'}</p><a class="b w" href="${esc(wa)}">Message ${esc(first)} on WhatsApp</a>`));
};
