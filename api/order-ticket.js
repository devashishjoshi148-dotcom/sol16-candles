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
const { pack } = require('./_approve');
const store = require('./_store');
const hits = new Map(); // best-effort per-IP limit (per server instance)
const inr = n => 'Rs. ' + Number(n).toLocaleString('en-IN');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const okMail = s => /^[^\s@<>",;]+@[^\s@<>",;]+\.[A-Za-z]{2,}$/.test(s || '');

// Short owner ticket: candle names + quantities + customer details (no prices).
const asc = s => String(s).replace(/[×]/g, 'x').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7E]/g, '?');
const pe = s => asc(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
function buildTicketPdf(o) {
  const W = 595, H = 842, ops = [];
  const T = (s, x, y, sz, bold, col) => ops.push(`BT /${bold ? 'F2' : 'F1'} ${sz} Tf ${col || '0.13 0.13 0.13'} rg ${x} ${(H - y).toFixed(1)} Td (${pe(s)}) Tj ET`);
  const R = (x, y, w, h, col) => ops.push(`${col} rg ${x} ${(H - y - h).toFixed(1)} ${w} ${h} re f`);
  const wrap = (s, max) => { const out = []; let l = ''; asc(s).split(' ').forEach(w => { const t = l ? l + ' ' + w : w; if (t.length > max && l) { out.push(l); l = w } else l = t }); if (l) out.push(l); return out };
  const BR = '0.36 0.22 0.13', MU = '0.48 0.36 0.28';
  const d = o.date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  R(36, 36, 523, 64, '0.95 0.92 0.89');
  T('ORDER TICKET', 52, 66, 22, true, BR);
  T(o.no, 52, 88, 12, true, MU);
  T(d, 543 - asc(d).length * 5.4, 88, 10, false, MU);
  let y = 134;
  T('CANDLES', 40, y, 10, true, MU); T('QTY', 520, y, 10, true, MU);
  R(36, y + 8, 523, 1.2, '0.77 0.60 0.42'); y += 34;
  o.items.forEach(it => {
    const ls = wrap(it.name, 52);
    ls.forEach((l, k) => T(l, 40, y + k * 18, 14, k === 0));
    T('x ' + it.qty, 516, y, 16, true, BR);
    y += Math.max(1, ls.length) * 18 + 14;
    R(36, y - 12, 523, 0.6, '0.89 0.83 0.77');
  });
  y += 24;
  T('CUSTOMER', 40, y, 10, true, MU); R(36, y + 8, 523, 1.2, '0.77 0.60 0.42'); y += 34;
  T(o.name, 40, y, 14, true); y += 22;
  T('Phone: +91 ' + o.phone, 40, y, 12); y += 22;
  wrap([o.addr, o.city, o.state].filter(Boolean).join(', ') + (o.pin ? ' - ' + o.pin : ''), 78).forEach(l => { T(l, 40, y, 12); y += 18 });
  y += 10; T('Payment: ' + (o.pay === 'upi' ? 'UPI - customer says PAID, please verify' : o.pay === 'cod' ? 'Cash on delivery' : 'Card / online'), 40, y, 12, true, BR);
  const content = ops.join('\n');
  const parts = [], offs = []; let len = 0;
  const add = b => { parts.push(b); len += b.length };
  const addS = x => add(Buffer.from(x, 'latin1'));
  const obj = (n, body) => { offs[n] = len; addS(`${n} 0 obj\n${body}\nendobj\n`) };
  addS('%PDF-1.4\n');
  obj(1, '<</Type/Catalog/Pages 2 0 R>>');
  obj(2, '<</Type/Pages/Kids[3 0 R]/Count 1>>');
  obj(3, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Contents 4 0 R/Resources<</Font<</F1 5 0 R/F2 6 0 R>>>>>>`);
  obj(4, `<</Length ${Buffer.byteLength(content, 'latin1')}>>\nstream\n${content}\nendstream`);
  obj(5, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>');
  obj(6, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>');
  const xr = len;
  let t = `xref\n0 7\n0000000000 65535 f \n`;
  for (let k = 1; k <= 6; k++) t += String(offs[k]).padStart(10, '0') + ' 00000 n \n';
  addS(t + `trailer\n<</Size 7/Root 1 0 R>>\nstartxref\n${xr}\n%%EOF`);
  return Buffer.concat(parts);
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  const PASS = process.env.GMAIL_APP_PASSWORD;
  if (!PASS && !store.ready()) return res.status(503).json({ ok: false, error: 'not configured' });
  const USER = process.env.GMAIL_USER || 'sol.16candle@gmail.com';
  const OWNER = process.env.ORDER_EMAIL_TO || USER;

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0] || 'x', now = Date.now();
  const h = (hits.get(ip) || []).filter(t => now - t < 3600e3);
  if (h.length >= 10) return res.status(429).json({ ok: false, error: 'too many' });
  hits.set(ip, h.concat(now));

  let o;
  try { o = readOrder(typeof req.body === 'string' ? JSON.parse(req.body) : req.body) }
  catch (e) { return res.status(400).json({ ok: false, error: e.message }) }

  // Save the order for the owner app first. If the email then fails, the order is still not lost.
  let saved = false;
  if (store.ready()) {
    try { Object.assign(o, await store.addOrder(o)); saved = true; }
    catch (e) { console.error('order save failed', String(e.message).slice(0, 200)) }
  }
  if (!PASS) return saved ? res.status(200).json({ ok: true, awaitingApproval: true }) : res.status(502).json({ ok: false, error: 'save failed' });

  try {
    const pdf = buildPdf(o, await getLogo()), fname = o.no + '-invoice.pdf';
    const tr = module.exports._transport || nodemailer.createTransport({ service: 'gmail', auth: { user: USER, pass: PASS } });
    const from = `"Sol.16 Candles" <${USER}>`;
    const attach = [{ filename: fname, content: pdf, contentType: 'application/pdf' }];
    const pm = o.pay === 'cod' ? 'Cash on delivery' : o.pay === 'online' ? 'Card / online' : 'UPI';
    const lines = o.items.map(i => `${i.name} x ${i.qty} = ${inr(i.price * i.qty)}`);
    const addr = [o.addr, o.city, o.state].filter(Boolean).join(', ') + (o.pin ? ' - ' + o.pin : '');
    const cust = okMail(o.email) ? o.email : '';

    const ticket = [{ filename: o.no + '-order.pdf', content: buildTicketPdf(o), contentType: 'application/pdf' }];
    const short = o.items.map(i => `${i.name} x ${i.qty}`);
    const { d: ad, s: as } = pack(o);
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'sol16-candles.vercel.app');
    const link = `https://${host}/api/approve?d=${ad}&s=${as}`;
    const jobs = [tr.sendMail({
      from, to: OWNER, replyTo: cust || undefined,
      subject: `Approve order ${o.no} - ${short.join(', ').slice(0, 90)}`,
      text: [`New order ${o.no}`, '', ...short, '', `${o.name}`, `+91 ${o.phone}`, addr, ...(o.gift ? ['Gift message: ' + o.gift] : []), ...(o.priceAlert ? ['CHECK PRICE: a price in this order is different from the shop price.'] : []), `Payment: ${o.pay === 'upi' ? 'UPI - customer says paid, please verify' : o.pay === 'cod' ? 'Cash on delivery' : 'Card / online'}`, '', 'APPROVE or DECLINE this order: ' + link, '', 'Order ticket PDF attached.'].join('\n'),
      html: `<h3>New order ${esc(o.no)}</h3><p>${short.map(esc).join('<br>')}</p><p><b>${esc(o.name)}</b><br>+91 ${o.phone}<br>${esc(addr)}</p>${o.gift ? `<p>Gift message: ${esc(o.gift)}</p>` : ''}${o.priceAlert ? '<p><b>Check price:</b> a price in this order is different from the shop price.</p>' : ''}<p><a href="${link}" style="display:inline-block;background:#1f8f4e;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:bold">Approve or decline this order</a></p><p>Order ticket PDF attached.</p>`,
      attachments: ticket
    })];
    // Optional: also send the short ticket PDF to the owner's WhatsApp (WhatsApp Business Cloud API).
    // Needs WA_TOKEN + WA_PHONE_ID (same as send-invoice) and an approved template with a document header
    // named WA_OWNER_TEMPLATE (default: order_ticket) whose body has 2 variables: {{1}} order no, {{2}} customer name.
    if (process.env.WA_TOKEN && process.env.WA_PHONE_ID) jobs.push((async () => {
      const auth = { Authorization: 'Bearer ' + process.env.WA_TOKEN }, ver = process.env.WA_API_VERSION || 'v23.0', pid = process.env.WA_PHONE_ID;
      const fd = new FormData();
      fd.append('messaging_product', 'whatsapp'); fd.append('type', 'application/pdf');
      fd.append('file', new Blob([ticket[0].content], { type: 'application/pdf' }), ticket[0].filename);
      const up = await (await fetch(`https://graph.facebook.com/${ver}/${pid}/media`, { method: 'POST', headers: auth, body: fd })).json();
      if (!up.id) throw new Error('wa upload ' + JSON.stringify(up.error || up).slice(0, 200));
      const sent = await (await fetch(`https://graph.facebook.com/${ver}/${pid}/messages`, {
        method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, auth),
        body: JSON.stringify({ messaging_product: 'whatsapp', to: process.env.OWNER_WA || '917016316947', type: 'template', template: {
          name: process.env.WA_OWNER_TEMPLATE || 'order_ticket', language: { code: process.env.WA_LANG || 'en' },
          components: [
            { type: 'header', parameters: [{ type: 'document', document: { id: up.id, filename: ticket[0].filename } }] },
            { type: 'body', parameters: [{ type: 'text', text: o.no }, { type: 'text', text: o.name.split(' ')[0].slice(0, 30) || 'Customer' }] }
          ] } })
      })).json();
      if (!sent.messages) throw new Error('wa send ' + JSON.stringify(sent.error || sent).slice(0, 200));
    })());
    const rs = await Promise.allSettled(jobs);
    rs.forEach(r => { if (r.status === 'rejected') console.error('order-ticket mail failed', String(r.reason && r.reason.message).slice(0, 200)) });
    if (rs[0].status === 'rejected' && !saved) return res.status(502).json({ ok: false, error: 'send failed' });
    return res.status(200).json({ ok: true, awaitingApproval: true });
  } catch (e) {
    console.error('order-ticket failed', e.message);
    if (saved) return res.status(200).json({ ok: true, awaitingApproval: true });
    return res.status(502).json({ ok: false, error: 'send failed' });
  }
};
