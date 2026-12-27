// Tells the customer that the order is approved or declined: email (if they gave one) + a ready WhatsApp link.
const nodemailer = require('nodemailer');
const { buildPdf, getLogo } = require('./send-invoice');
const inr = n => 'Rs. ' + Number(n).toLocaleString('en-IN');
const okMail = s => /^[^\s@<>",;]+@[^\s@<>",;]+\.[A-Za-z]{2,}$/.test(s || '');

async function notify(o, approve) {
  const first = o.name.split(' ')[0];
  const USER = process.env.GMAIL_USER || 'sol.16candle@gmail.com', PASS = process.env.GMAIL_APP_PASSWORD;
  const cust = okMail(o.email) ? o.email : '';
  let mailed = false;
  if (cust && (PASS || notify._transport)) {
    try {
      const tr = notify._transport || nodemailer.createTransport({ service: 'gmail', auth: { user: USER, pass: PASS } });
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
  return { mailed, cust, wa };
}
module.exports = { notify };
