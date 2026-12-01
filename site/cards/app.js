(() => {
  'use strict';
  const API = (window.KEYTOUCH_API || '').replace(/\/$/, '');
  const $ = id => document.getElementById(id);
  let catalog = [];

  function el(tag, cls, txt) {
    const x = document.createElement(tag);
    if (cls) x.className = cls;
    if (txt !== undefined) x.textContent = txt;
    return x;
  }
  const safeImg = s => typeof s === 'string' && (s.startsWith('/cards/img/') || s.startsWith('https://')) ? s : '';
  const money = c => '$' + (Number(c) / 100).toFixed(2);
  const LABEL = {active: 'Buy now', on_hold: 'On hold', sold: 'Sold'};

  function banner(msg) { const b = $('banner'); b.textContent = msg; b.hidden = false; }

  function render() {
    const q = $('search').value.toLowerCase().trim();
    const grid = $('grid');
    grid.replaceChildren();
    const shown = catalog.filter(c => [c.name, c.description, c.grade].join(' ').toLowerCase().includes(q));
    if (!catalog.length) { grid.append(el('p', 'empty', 'New inventory is on the way. Check back soon.')); return; }
    if (!shown.length) { grid.append(el('p', 'empty', 'No cards match that search.')); return; }
    for (const c of shown) {
      const a = el('article', 'product' + (c.status === 'sold' ? ' sold' : ''));
      const p = el('div', 'photo');
      const src = safeImg((c.images || [])[0]);
      if (src) { const im = el('img'); im.src = src; im.alt = `${c.name} ${c.grade} graded card`; im.loading = 'lazy'; p.append(im); }
      a.append(p);
      const info = el('div', 'info');
      info.append(el('span', 'pill', c.grade || 'Raw'), el('h3', '', c.name), el('p', '', c.description || ''));
      if (c.cert) info.append(el('small', '', `Cert #${c.cert}`));
      const buy = el('div', 'purchase');
      buy.append(el('strong', '', money(c.price)));
      const b = el('button', '', LABEL[c.status] || 'Unavailable');
      b.disabled = c.status !== 'active';
      b.onclick = () => checkout(c, b);
      buy.append(b);
      info.append(buy);
      a.append(info);
      grid.append(a);
    }
  }

  async function checkout(c, b) {
    b.disabled = true; b.textContent = 'Starting checkout…';
    try {
      const r = await fetch(API + '/checkout', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({id: c.id})});
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.url) throw new Error(j.error || 'Checkout unavailable');
      location.assign(j.url);
    } catch (e) {
      banner(e.message + (e.message.includes('reserved') ? ' Someone else is checking out with this card right now.' : ''));
      b.textContent = 'Buy now'; b.disabled = false;
      load();
    }
  }

  async function load() {
    try {
      const r = await fetch(API + '/catalog', {cache: 'no-store'});
      if (!r.ok) throw new Error();
      catalog = (await r.json()).items || [];
      render();
    } catch {
      $('grid').replaceChildren(el('p', 'empty', 'The vault is temporarily unavailable. Please refresh in a moment.'));
    }
  }

  const qs = new URLSearchParams(location.search);
  if (qs.get('payment') === 'success') banner('Thank you! Your payment was received. Stripe will email your receipt, and we will be in touch about shipping.');
  if (qs.get('payment') === 'cancel') banner('Checkout cancelled. The card will be released for sale again shortly.');

  $('search').addEventListener('input', render);
  $('chat-toggle').onclick = () => { $('chat').hidden = false; $('message').focus(); };
  $('close').onclick = () => { $('chat').hidden = true; };
  $('chat-form').onsubmit = async e => {
    e.preventDefault();
    const m = $('message').value.trim();
    if (!m) return;
    $('message').value = '';
    const h = $('history');
    h.textContent += '\n\nYou: ' + m;
    try {
      const r = await fetch(API + '/assistant', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({message: m})});
      const j = await r.json();
      h.textContent += '\n\nKeytouch: ' + (j.reply || j.error || 'Unavailable');
    } catch { h.textContent += '\n\nKeytouch: The assistant is temporarily unavailable.'; }
    h.scrollTop = h.scrollHeight;
  };
  load();
})();
