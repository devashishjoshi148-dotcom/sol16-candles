// Turns the website into the Sol.16 app: offline support for everyone,
// plus a bottom menu and working Back button when it is opened as an installed app.
(function () {
  if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));

  let app = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true || /[?&]source=app\b/.test(location.search);
  try { if (app) sessionStorage.setItem('sol16app', '1'); else app = sessionStorage.getItem('sol16app') === '1'; } catch (e) {}
  if (!app) return;
  document.documentElement.classList.add('app');

  const $ = id => document.getElementById(id);
  const TABS = [
    ['top', 'Home', '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>'],
    ['shop', 'Shop', '<path d="M8 10h8v10H8zM12 10V8"/><path d="M12 8c-2-2-1.5-3.500 0-5 1.5 1.5 2 3 0 5z"/>'],
    ['cart', 'Cart', '<path d="M5 8h14l-1 12H6zM9 8V7a3 3 0 0 1 6 0v1"/>'],
    ['track', 'Track', '<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7z"/><circle cx="7" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/>'],
    ['contact', 'Help', '<path d="M4 5h16v11H11l-4 4v-4H4z"/>']
  ];
  const nav = document.createElement('nav');
  nav.id = 'appnav'; nav.setAttribute('aria-label', 'App menu');
  nav.innerHTML = TABS.map(t => `<button type="button" data-tab="${t[0]}"><svg viewBox="0 0 24 24" aria-hidden="true">${t[2]}</svg>${t[1]}${t[0] === 'cart' ? '<b id="appCount" hidden></b>' : ''}</button>`).join('');
  document.body.appendChild(nav);

  nav.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.tab === 'cart') { $('open').click(); return; }
    if (b.dataset.tab === 'top') scrollTo({ top: 0, behavior: 'smooth' });
    else $(b.dataset.tab).scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // Number on the Cart tab
  const count = $('count'), badge = $('appCount');
  const sync = () => { badge.textContent = count.textContent; badge.hidden = !+count.textContent; };
  new MutationObserver(sync).observe(count, { childList: true, characterData: true, subtree: true }); sync();

  // Highlight the tab for the part of the page on screen
  const secs = ['top', 'shop', 'order', 'track', 'enquiry', 'contact'];
  const tabOf = { top: 'top', shop: 'shop', order: '', track: 'track', enquiry: '', contact: 'contact' };
  let tick = false;
  const mark = () => {
    tick = false; let cur = 'top';
    secs.forEach(id => { if (id !== 'top' && $(id).getBoundingClientRect().top < innerHeight * .45) cur = id; });
    nav.querySelectorAll('button').forEach(b => b.dataset.tab === tabOf[cur] ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'));
  };
  addEventListener('scroll', () => { if (!tick) { tick = true; requestAnimationFrame(mark); } }, { passive: true }); mark();

  // Phone Back button closes an open cart, product or message instead of leaving the app
  const drawer = $('drawer'), qv = $('qv'), thanks = $('thanks');
  const isOpen = () => drawer.classList.contains('on') || qv.open || !thanks.hidden;
  let was = isOpen();
  const watch = () => {
    const now = isOpen(); if (now === was) return; was = now;
    if (now) history.pushState({ sol16: 1 }, '');
    else if (history.state && history.state.sol16) history.back();
  };
  const mo = new MutationObserver(watch);
  mo.observe(drawer, { attributes: true, attributeFilter: ['class'] });
  mo.observe(qv, { attributes: true, attributeFilter: ['open'] });
  mo.observe(thanks, { attributes: true, attributeFilter: ['hidden'] });
  addEventListener('popstate', () => {
    if (!isOpen()) return;
    if (qv.open) qv.close();
    if (drawer.classList.contains('on')) $('close').click();
    thanks.hidden = true;
  });

  // No internet message
  const off = document.createElement('div');
  off.id = 'offline'; off.setAttribute('role', 'status');
  off.textContent = 'You are offline. You can look around, but please connect to the internet to place an order.';
  document.body.appendChild(off);
  const net = () => off.classList.toggle('on', !navigator.onLine);
  addEventListener('online', net); addEventListener('offline', net); net();
})();
