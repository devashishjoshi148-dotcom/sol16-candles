// Owner approval page. GET shows the order with Approve / Decline buttons (so mail scanners that
// open links cannot approve by accident). POST does the action: emails the customer (if they gave an
// email) and shows a WhatsApp button to message the customer.
const { readOrder } = require('./send-invoice');
const { notify } = require('./_notify');
const store = require('./_store');
const { unpack } = require('./_approve');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = n => 'Rs. ' + Number(n).toLocaleString('en-IN');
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
  if (store.ready() && raw.id) {
    try {
      const cur = await store.getOrder(raw.id);
      if (cur && cur.status !== 'pending') return res.status(200).send(page('Already done', `<h2>Already done</h2><p>Order ${esc(o.no)} was already ${cur.status === 'declined' ? 'declined' : 'approved'}. You can change it in the owner app.</p><a class="b g" href="/owner/">Open owner app</a>`));
      await store.setStatus(raw.id, approve ? 'confirmed' : 'declined') } catch (e) { console.error('status save failed', String(e.message).slice(0, 200)) }
  }
  const { mailed, cust, wa } = await notify(o, approve);
  return res.status(200).send(page(approve ? 'Approved' : 'Declined', `<h2>${approve ? '&#10003; Order approved' : 'Order declined'}</h2><p>${esc(o.no)} - ${esc(o.name)}</p><p class="m">${cust ? (mailed ? 'Email sent to ' + esc(cust) + '.' : 'Could not email ' + esc(cust) + '. Please use WhatsApp below.') : 'Customer gave no email. Please message them on WhatsApp.'}</p><a class="b w" href="${esc(wa)}">Message ${esc(first)} on WhatsApp</a>`));
};
