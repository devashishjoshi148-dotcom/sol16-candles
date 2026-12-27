// Signed approval links (no database needed). The owner gets a link in the order email;
// opening it shows the order with Approve / Decline buttons. Only the owner's email contains the link.
const crypto = require('crypto');
const secret = () => crypto.createHash('sha256').update('sol16-approve:' + (process.env.APPROVE_SECRET || process.env.GMAIL_APP_PASSWORD || '')).digest();
const b64 = b => Buffer.from(b).toString('base64url');
function pack(o) {
  const d = b64(JSON.stringify({ id: o.id, gift: o.gift, no: o.no, phone: o.phone, items: o.items, pay: o.pay, name: o.name, email: o.email, addr: o.addr, city: o.city, state: o.state, pin: o.pin, ts: Date.now() }));
  return { d, s: crypto.createHmac('sha256', secret()).update(d).digest('base64url') };
}
function unpack(d, s) {
  if (!d || !s || !(process.env.APPROVE_SECRET || process.env.GMAIL_APP_PASSWORD)) return null;
  const want = crypto.createHmac('sha256', secret()).update(String(d)).digest('base64url');
  const a = Buffer.from(String(s)), b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { const j = JSON.parse(Buffer.from(String(d), 'base64url').toString()); if (Date.now() - j.ts > 30 * 864e5) return null; return j } catch (e) { return null }
}
module.exports = { pack, unpack };
