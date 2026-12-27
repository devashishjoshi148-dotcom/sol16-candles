// Vercel serverless function: sends the order invoice (PDF) to the customer's WhatsApp
// through the official WhatsApp Business Cloud API.
//
// Set these in Vercel > Project > Settings > Environment Variables:
//   WA_TOKEN       permanent access token (System User token) from Meta
//   WA_PHONE_ID    "Phone number ID" from WhatsApp Manager / Meta developer app
//   WA_TEMPLATE    approved template name (default: order_invoice)
//   WA_LANG        template language code (default: en)
// Until WA_TOKEN and WA_PHONE_ID are set, this endpoint does nothing (returns 503).

const SITE = 'https://sol16-candles.vercel.app/';
const API_VERSION = process.env.WA_API_VERSION || 'v23.0';
const hits = new Map(); // best-effort per-IP limit (per server instance)

const clean = (s, max) => String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, max);
const ascii = s => String(s).replace(/₹/g, 'Rs.').replace(/[×]/g, 'x').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7E]/g, '?');
const pe = s => ascii(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
const inr = n => 'Rs. ' + Number(n).toLocaleString('en-IN');

function readOrder(b) {
  if (!b || typeof b !== 'object') throw new Error('bad body');
  const phone = String(b.phone || '').replace(/\D/g, '').slice(-10);
  if (!/^[6-9]\d{9}$/.test(phone)) throw new Error('bad phone');
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 20).map(i => ({
    name: clean(i && i.name, 80), qty: Math.floor(+(i && i.qty)), price: Math.round(+(i && i.price))
  }));
  if (!items.length || items.some(i => !i.name || !(i.qty >= 1 && i.qty <= 50) || !(i.price >= 1 && i.price <= 100000))) throw new Error('bad items');
  const no = clean(b.no, 30);
  if (!/^SOL16-\d{4,}$/.test(no)) throw new Error('bad order no');
  const pay = ['upi', 'cod', 'online'].includes(b.pay) ? b.pay : 'upi';
  return {
    no, phone, items, pay,
    total: items.reduce((t, i) => t + i.qty * i.price, 0),
    name: clean(b.name, 60) || 'Customer', email: clean(b.email, 80),
    addr: clean(b.addr, 200), city: clean(b.city, 50), state: clean(b.state, 50), pin: clean(b.pin, 6), gift: clean(b.gift, 300),
    date: new Date()
  };
}

function jpegInfo(buf) {
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xFF) return null;
    const m = buf[i + 1], len = buf.readUInt16BE(i + 2);
    if (m >= 0xC0 && m <= 0xC3) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7), c: buf[i + 9] };
    i += 2 + len;
  }
  return null;
}

function buildPdf(o, logo) {
  const W = 595, H = 842, ops = [];
  const BR = '0.36 0.22 0.13', MU = '0.48 0.36 0.28', GD = '0.77 0.60 0.42', BG = '0.95 0.92 0.89', LN = '0.89 0.83 0.77';
  const tw = (s, sz) => ascii(s).length * 0.52 * sz;
  const T = (s, x, y, sz, bold, col, align) => {
    const px = align === 'r' ? x - tw(s, sz) : align === 'c' ? x - tw(s, sz) / 2 : x;
    ops.push(`BT /${bold ? 'F2' : 'F1'} ${sz} Tf ${col || BR} rg ${px.toFixed(1)} ${(H - y).toFixed(1)} Td (${pe(s)}) Tj ET`);
  };
  const R = (x, y, w, h, col) => ops.push(`${col} rg ${x} ${(H - y - h).toFixed(1)} ${w} ${h} re f`);
  const S = (x, y, w, h, col) => ops.push(`${col} RG 0.8 w ${x} ${(H - y - h).toFixed(1)} ${w} ${h} re S`);
  const wrap = (s, max) => { const out = []; let l = ''; ascii(s).split(' ').forEach(w => { const t = l ? l + ' ' + w : w; if (t.length > max && l) { out.push(l); l = w } else l = t }); if (l) out.push(l); return out };
  const d = o.date.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' });

  // header
  R(36, 36, 220, 121, BG);
  if (logo) ops.push(`q 220 0 0 121 36 ${H - 157} cm /Im0 Do Q`); else T('SOL.16', 60, 110, 36, true);
  T('INVOICE', 559, 62, 24, true, BR, 'r');
  ['SOL.16 Candles', 'Town House 24, Alembic West, Gorwa', 'Vadodara, Gujarat', 'Phone: +91 70163 16947', 'Email: sol.16candle@gmail.com', 'sol16-candles.vercel.app']
    .forEach((s, k) => T(s, 559, 84 + k * 14, 9.5, k === 0, MU, 'r'));
  R(36, 172, 523, 1.5, GD);

  // meta
  R(36, 186, 523, 46, BG); S(36, 186, 523, 46, LN);
  const pm = o.pay === 'cod' ? 'Cash on delivery' : o.pay === 'online' ? 'Card / online' : 'UPI';
  [['Invoice No.', 'SOL16-INV-' + o.no.replace(/\D/g, '')], ['Invoice Date', d], ['Order ID', o.no], ['Payment', pm]]
    .forEach((m, k) => { const x = 36 + k * 130.75 + 10; T(m[0], x, 204, 9, true); T(m[1], x, 220, 9, false, MU) });

  // bill to
  S(36, 246, 523, 88, LN);
  T('BILL TO / SHIP TO', 46, 264, 9, true);
  T(o.name + '   |   Phone: +91 ' + o.phone + (o.email ? '   |   ' + o.email : ''), 46, 280, 9.5, false, MU);
  wrap('Address: ' + [o.addr, o.city, o.state].filter(Boolean).join(', ') + (o.pin ? ' - ' + o.pin : ''), 105).slice(0, 3)
    .forEach((s, k) => T(s, 46, 296 + k * 13, 9.5, false, MU));

  // table
  let y = 350;
  R(36, y, 523, 26, BR);
  T('#', 46, y + 17, 9, true, '1 1 1'); T('Product', 70, y + 17, 9, true, '1 1 1'); T('Qty', 360, y + 17, 9, true, '1 1 1', 'c');
  T('Unit price', 400, y + 17, 9, true, '1 1 1'); T('Amount', 549, y + 17, 9, true, '1 1 1', 'r');
  y += 26;
  o.items.forEach((it, k) => {
    R(36, y, 523, 26, k % 2 ? '0.965 0.937 0.91' : '1 1 1'); S(36, y, 523, 26, LN);
    T(String(k + 1), 46, y + 17, 9.5, false, '0.13 0.13 0.13');
    T(ascii(it.name).slice(0, 60), 70, y + 17, 9.5, false, '0.07 0.07 0.07');
    T(String(it.qty), 360, y + 17, 9.5, false, '0.07 0.07 0.07', 'c');
    T(inr(it.price), 400, y + 17, 9.5, false, '0.07 0.07 0.07');
    T(inr(it.price * it.qty), 549, y + 17, 9.5, false, '0.07 0.07 0.07', 'r');
    y += 26;
  });

  // totals
  y += 22;
  [['Subtotal', inr(o.total)], ['Shipping', 'To be confirmed']].forEach((r, k) => { T(r[0], 360, y + k * 18, 9.5, false, MU); T(r[1], 549, y + k * 18, 9.5, false, MU, 'r') });
  R(352, y + 30, 207, 1.2, GD);
  T('GRAND TOTAL', 360, y + 50, 12, true); T(inr(o.total), 549, y + 50, 12, true, BR, 'r');
  T('Payment status:', 46, y, 9.5, true); T(o.pay === 'cod' ? 'Pending (pay on delivery)' : o.pay === 'upi' ? 'Paid via UPI (to be verified)' : 'Pending', 130, y, 9.5, false, MU);
  T('Thank you for shopping with SOL.16.', 46, y + 18, 9.5, false, MU);

  // footer
  const fy = Math.max(y + 90, 770);
  R(36, fy, 523, 0.8, LN);
  T('Thank you for choosing SOL.16.  |  sol16-candles.vercel.app  |  @sol.16candles', 46, fy + 18, 9, true);
  T('This is a computer-generated invoice. Shipping charges, if any, are confirmed separately.', 46, fy + 32, 8, false, MU);

  // assemble
  const content = ops.join('\n');
  const parts = [], offs = []; let len = 0;
  const add = b => { parts.push(b); len += b.length };
  const addS = s => add(Buffer.from(s, 'latin1'));
  const obj = (n, body) => { offs[n] = len; addS(`${n} 0 obj\n${body}\nendobj\n`) };
  addS('%PDF-1.4\n');
  obj(1, '<</Type/Catalog/Pages 2 0 R>>');
  obj(2, '<</Type/Pages/Kids[3 0 R]/Count 1>>');
  obj(3, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Contents 4 0 R/Resources<</Font<</F1 5 0 R/F2 6 0 R>>${logo ? '/XObject<</Im0 7 0 R>>' : ''}>>>>`);
  obj(4, `<</Length ${Buffer.byteLength(content, 'latin1')}>>\nstream\n${content}\nendstream`);
  obj(5, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>');
  obj(6, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>');
  let n = 6;
  if (logo) {
    n = 7; offs[7] = len;
    addS(`7 0 obj\n<</Type/XObject/Subtype/Image/Width ${logo.w}/Height ${logo.h}/ColorSpace/${logo.c === 1 ? 'DeviceGray' : 'DeviceRGB'}/BitsPerComponent 8/Filter/DCTDecode/Length ${logo.buf.length}>>\nstream\n`);
    add(logo.buf); addS('\nendstream\nendobj\n');
  }
  const xr = len;
  let t = `xref\n0 ${n + 1}\n0000000000 65535 f \n`;
  for (let k = 1; k <= n; k++) t += String(offs[k]).padStart(10, '0') + ' 00000 n \n';
  addS(t + `trailer\n<</Size ${n + 1}/Root 1 0 R>>\nstartxref\n${xr}\n%%EOF`);
  return Buffer.concat(parts);
}

async function getLogo() {
  try {
    const r = await fetch(SITE + 'img/invlogo.jpg');
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer()), info = jpegInfo(buf);
    return info && (info.c === 3 || info.c === 1) ? Object.assign({ buf }, info) : null;
  } catch (e) { return null }
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  const TOKEN = process.env.WA_TOKEN, PID = process.env.WA_PHONE_ID;
  if (!TOKEN || !PID) return res.status(503).json({ ok: false, error: 'not configured' });

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0] || 'x', now = Date.now();
  const h = (hits.get(ip) || []).filter(t => now - t < 3600e3);
  if (h.length >= 5) return res.status(429).json({ ok: false, error: 'too many' });
  hits.set(ip, h.concat(now));

  let o;
  try { o = readOrder(typeof req.body === 'string' ? JSON.parse(req.body) : req.body) }
  catch (e) { return res.status(400).json({ ok: false, error: e.message }) }

  try {
    const pdf = buildPdf(o, await getLogo()), fname = o.no + '-invoice.pdf';
    const auth = { Authorization: 'Bearer ' + TOKEN };
    const fd = new FormData();
    fd.append('messaging_product', 'whatsapp');
    fd.append('type', 'application/pdf');
    fd.append('file', new Blob([pdf], { type: 'application/pdf' }), fname);
    const up = await (await fetch(`https://graph.facebook.com/${API_VERSION}/${PID}/media`, { method: 'POST', headers: auth, body: fd })).json();
    if (!up.id) throw new Error('upload: ' + JSON.stringify(up.error || up).slice(0, 300));

    const msg = {
      messaging_product: 'whatsapp', to: '91' + o.phone, type: 'template',
      template: {
        name: process.env.WA_TEMPLATE || 'order_invoice',
        language: { code: process.env.WA_LANG || 'en' },
        components: [
          { type: 'header', parameters: [{ type: 'document', document: { id: up.id, filename: fname } }] },
          { type: 'body', parameters: [
            { type: 'text', text: clean(o.name.split(' ')[0], 30) || 'there' },
            { type: 'text', text: o.no },
            { type: 'text', text: inr(o.total) }
          ] }
        ]
      }
    };
    const sent = await (await fetch(`https://graph.facebook.com/${API_VERSION}/${PID}/messages`, {
      method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, auth), body: JSON.stringify(msg)
    })).json();
    if (!sent.messages) throw new Error('send: ' + JSON.stringify(sent.error || sent).slice(0, 300));
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('send-invoice failed', e.message);
    return res.status(502).json({ ok: false, error: 'send failed' });
  }
};

module.exports.buildPdf = buildPdf;
module.exports.readOrder = readOrder;
module.exports.jpegInfo = jpegInfo;
module.exports.getLogo = getLogo;
