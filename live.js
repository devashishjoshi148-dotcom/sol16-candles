// Shop page: applies prices and stock from the owner app, and shows live order status.
(function () {
  fetch('/api/catalog').then(r => r.ok ? r.json() : {}).then(c => {
    let changed = false;
    PRODUCTS.forEach(p => {
      const x = c[p.id]; if (!x) return; changed = true;
      p.stock = x.stock || '';
      if (p.opts) { p.opts.size.forEach((s, i) => { if (x.prices[i]) s.price = x.prices[i] }); p.price = p.opts.size[0].price }
      else if (x.prices[0]) p.price = x.prices[0];
      if (p.stock === 'out') Object.keys(cart).forEach(k => { if (k.split('~')[0] === p.id) delete cart[k] });
    });
    if (changed) { grid(); render(); observe() }
  }).catch(() => {});

  const STEPS = ['pending', 'confirmed', 'packed', 'out', 'delivered'];
  const TEXT = { pending: 'We have your order and will approve it soon.', confirmed: 'Confirmed. We are preparing your candles.', packed: 'Packed and ready to go.', out: 'Out for delivery.', delivered: 'Delivered. We hope you love it!', declined: 'Sorry, we could not take this order. Please contact us.' };
  // Returns true when it has answered; false lets the page use its older WhatsApp way.
  window.liveTrack = async (no, phone) => {
    let r, j;
    try { r = await fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ no, phone }) }); j = await r.json() } catch (e) { return false }
    if (!r.ok && r.status !== 404) return false;
    const lis = document.querySelectorAll('#track .tl li');
    lis.forEach(l => l.classList.remove('on'));
    $('trkErr').textContent = ''; $('trkRes').hidden = false;
    if (!r.ok) {
      $('trkMsg').innerHTML = `We could not find <b>${esc(no)}</b> with this phone number. Please check both, or <a href="${wa('Hi Sol.16 Candles! Please update me on my order ' + no)}" target="_blank" rel="noopener">message us on WhatsApp</a>.`;
      return true;
    }
    lis.forEach((l, k) => { if (k <= STEPS.indexOf(j.status)) l.classList.add('on') });
    const n = j.note, note = !n ? '' : /^https?:\/\/\S+$/i.test(n) ? `<br><a href="${esc(n)}" target="_blank" rel="noopener">Track your parcel</a>` : '<br>' + esc(n);
    $('trkMsg').innerHTML = `Order <b>${esc(no)}</b>: ${TEXT[j.status] || ''}${note}`;
    return true;
  };
})();
