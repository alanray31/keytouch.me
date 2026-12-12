/* Keytouch storefront. Shared by / and /cards/ (served as both /app.js and /cards/app.js).
   Prices and availability come only from the API; the browser total is a display estimate and
   the server recomputes every price from the catalog table before creating the Stripe session. */
(() => {
  'use strict';
  const API = (window.KEYTOUCH_API || '').replace(/\/$/, '');
  const MAX_CART = 5;
  const $ = id => document.getElementById(id);
  const page = document.body.dataset.page;
  let items = [];          // merged: live API items + draft previews
  let sport = '';

  const el = (tag, cls, txt) => {
    const x = document.createElement(tag);
    if (cls) x.className = cls;
    if (txt !== undefined && txt !== null) x.textContent = txt;
    return x;
  };
  const safeImg = s => typeof s === 'string' && /^\/cards\/[a-z0-9/_-]+\.(webp|jpg|png)$/i.test(s) ? s : '';
  const money = c => '$' + (Number(c) / 100).toFixed(2);
  const sideOf = (c, i) => (c.imageSides && c.imageSides[i]) || (i === 0 ? 'front' : 'back');
  const store = {
    get() { try { return JSON.parse(localStorage.getItem('keytouch-cart') || '[]').filter(x => typeof x === 'string'); } catch { return []; } },
    set(v) { try { localStorage.setItem('keytouch-cart', JSON.stringify(v)); } catch { /* private mode: cart lives for this page only */ } },
  };
  let cart = store.get();

  function banner(msg) { $('banner-text').textContent = msg; $('banner').hidden = !msg; }

  // ---------- data
  function normalize(c, live) {
    const imgs = (c.images || []).map(i => typeof i === 'string' ? {src: i} : i);
    const d = c.details || {};
    return {
      id: c.id, name: c.name || '', category: c.category || 'sports-cards',
      sport: c.sport || d.sport || '', year: c.year || d.year || '', set: c.set || d.set || '',
      insert: c.insert || d.insert || '', parallel: c.parallel || d.parallel || '',
      number: c.card_number || d.card_number || '', serial: c.serial || d.serial || '',
      auto: c.autograph || d.autograph || '', team: c.team || d.team || '', rookie: !!c.rookie,
      grade: c.grade || 'Raw', cert: c.cert || '', notes: c.condition_notes || d.condition_notes || '',
      description: c.description || '', comp: c.comp || null,
      images: imgs.map(i => safeImg(i.src)).filter(Boolean),
      imageSides: imgs.map(i => i.side || ''),
      sides: c.sides || imgs.map(i => i.side).filter(Boolean),
      status: live ? c.status : 'preview', price: live ? Number(c.price) : null,
    };
  }

  async function load() {
    const [live, preview] = await Promise.all([
      fetch(API + '/catalog', {cache: 'no-store'}).then(r => r.ok ? r.json() : {items: []}).then(j => j.items || []).catch(() => null),
      fetch('/catalog.json').then(r => r.json()).then(j => Array.isArray(j) ? j : (j.cards || [])).catch(() => []),
    ]);
    const byId = new Map();
    for (const c of preview) byId.set(c.id, normalize(c, false));
    for (const c of live || []) {
      const merged = normalize({...(preview.find(p => p.id === c.id) || {}), ...c}, true);
      byId.set(c.id, merged);
    }
    items = [...byId.values()].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
    if (live === null) banner('Live prices are temporarily unavailable. You can still browse; please try checkout again shortly.');
    cart = cart.filter(id => items.some(c => c.id === id && c.status === 'active'));
    store.set(cart);
    render();
    renderCount();
    const want = new URLSearchParams(location.search).get('item');
    if (want && items.some(c => c.id === want)) openDetail(want);
  }
  const rank = c => ({active: 0, on_hold: 1, preview: 2, sold: 3}[c.status] ?? 4);

  // ---------- grid
  function subtitle(c) {
    return [c.year, c.set, c.parallel && !/^base/i.test(c.parallel) ? c.parallel : '', c.number ? '#' + c.number.split(' ')[0] : '', c.serial]
      .filter(Boolean).join(' · ');
  }
  function statusText(c) {
    return {active: '', on_hold: 'On hold', sold: 'Sold', preview: 'Coming soon'}[c.status] ?? 'Unavailable';
  }

  function card(c) {
    const a = el('article', 'product');
    const open = el('button', 'open');
    open.type = 'button';
    open.setAttribute('aria-label', `View ${c.name}, ${subtitle(c)}`);
    open.onclick = () => openDetail(c.id);
    const p = el('div', 'photo');
    if (c.images[0]) { const im = el('img'); im.src = c.images[0]; im.alt = `${c.name} card, ${sideOf(c, 0)}`; im.loading = 'lazy'; im.decoding = 'async'; p.append(im); }
    const st = statusText(c);
    if (st) p.append(el('span', 'badge' + (c.status === 'sold' ? ' sold' : ''), st));
    else if (c.rookie) p.append(el('span', 'badge', 'Rookie'));
    open.append(p);
    a.append(open);
    const info = el('div', 'info');
    info.append(el('h3', '', c.name), el('p', 'sub', subtitle(c) || c.description));
    if (c.sides.length === 1) info.append(el('p', 'small', `${cap(c.sides[0])} photo only`));
    if (c.status === 'active') info.append(el('span', 'ship', 'Free U.S. shipping'));
    const row = el('div', 'row');
    if (c.status === 'active') {
      row.append(el('span', 'price', money(c.price)));
      row.append(addButton(c));
    } else {
      row.append(el('span', 'small', c.status === 'preview' ? 'Not for sale yet' : st));
      const v = el('button', 'btn ghost add', 'Details'); v.type = 'button'; v.onclick = () => openDetail(c.id); row.append(v);
    }
    info.append(row);
    a.append(info);
    return a;
  }
  const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;

  function addButton(c) {
    const b = el('button', 'btn primary add');
    b.type = 'button';
    const sync = () => { const inCart = cart.includes(c.id); b.textContent = inCart ? 'In cart' : 'Add to cart'; b.disabled = inCart; };
    b.onclick = () => { addToCart(c.id); sync(); };
    sync();
    return b;
  }

  function render() {
    const grid = $('grid');
    if (!grid) return;
    const q = ($('search') ? $('search').value : '').toLowerCase().trim();
    let shown = items.filter(c => c.category === 'sports-cards' && c.images.length)
      .filter(c => !sport || c.sport === sport)
      .filter(c => [c.name, c.set, c.team, c.parallel, c.year, c.description].join(' ').toLowerCase().includes(q));
    const limit = Number(grid.dataset.limit || 0);
    if (limit) shown = shown.slice(0, limit);
    grid.replaceChildren(...shown.map(card));
    if (!shown.length) grid.append(el('p', 'empty', items.length ? 'No cards match that search.' : 'New cards are on the way. Check back soon.'));
  }

  // ---------- detail
  function openDetail(id) {
    const c = items.find(x => x.id === id);
    if (!c) return;
    const dlg = $('detail');
    const close = el('button', 'close', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Close'); close.onclick = () => dlg.close();
    const wrap = el('div', 'detail');
    const stage = el('div', 'stage');
    const big = el('img');
    const show = i => { big.src = c.images[i]; big.alt = `${c.name} card, ${sideOf(c, i)}`; btns.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j))); };
    const btns = c.images.map((_, i) => { const b = el('button', 'chip', cap(sideOf(c, i))); b.type = 'button'; b.onclick = () => show(i); return b; });
    stage.append(big);
    if (btns.length > 1) { const s = el('div', 'sidebtns'); s.append(...btns); stage.append(s); }
    else if (c.sides.length === 1) stage.append(el('p', 'small', `Only the ${c.sides[0]} was photographed. The ${c.sides[0] === 'front' ? 'back' : 'front'} photo is not available yet.`));
    if (c.images.length) show(0);
    const body = el('div', 'body');
    body.append(el('span', 'eyebrow', c.sport || 'Sports card'), el('h2', '', c.name), el('p', 'small', subtitle(c)));
    const specs = el('dl', 'specs');
    for (const [k, v] of [['Year', c.year], ['Set', c.set], ['Insert', c.insert], ['Parallel', c.parallel], ['Card #', c.number],
                          ['Serial', c.serial], ['Autograph', c.auto], ['Team', c.team], ['Rookie', c.rookie ? 'Yes' : ''],
                          ['Condition', c.grade === 'Raw' ? 'Raw (ungraded)' : c.grade], ['Cert #', c.cert]]) {
      if (v) specs.append(el('dt', '', k), el('dd', '', v));
    }
    const row = el('div', 'row');
    if (c.status === 'active') {
      row.append(el('span', 'price', money(c.price)), addButton(c));
      body.append(row, el('span', 'ship', 'Free U.S. shipping, included in the price. U.S. addresses only.'));
    } else {
      row.append(el('span', 'small', c.status === 'preview' ? 'Coming soon: not for sale yet.' : statusText(c)));
      body.append(row);
    }
    body.append(compBlock(c), specs);
    if (c.notes) body.append(el('p', 'small', c.notes));
    wrap.append(stage, body);
    dlg.replaceChildren(close, wrap);
    if (!dlg.open) dlg.showModal();
    if (page === 'shop') history.replaceState(null, '', '?item=' + encodeURIComponent(c.id));
    dlg.onclose = () => { if (page === 'shop') history.replaceState(null, '', location.pathname); };
  }

  function compBlock(c) {
    const box = el('div', 'comp');
    const comp = c.comp || {};
    const ls = comp.last_sold;
    if (ls && ls.price) {
      box.append(el('strong', '', `Last verified sale: ${money(ls.price)}`));
      box.append(el('div', 'small', [ls.date, ls.type, ls.grade].filter(Boolean).join(' · ')));
      if (comp.range && comp.range.count > 1) box.append(el('div', 'small', `${comp.range.count} sales found from ${money(comp.range.low)} to ${money(comp.range.high)} (${comp.range.from} to ${comp.range.to}).`));
      if (ls.url && /^https:\/\//.test(ls.url)) { const a = el('a', '', 'Source: ' + (ls.source || 'sales record')); a.href = ls.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; box.append(a); }
    } else {
      box.append(el('strong', '', 'No verified recent sale found'));
    }
    if (comp.market_note) box.append(el('div', 'small', comp.market_note));
    return box;
  }

  // ---------- cart
  function renderCount() { const n = $('cart-count'); if (n) n.textContent = String(cart.length); }
  function addToCart(id) {
    if (cart.includes(id)) return;
    if (cart.length >= MAX_CART) { banner(`Checkout holds up to ${MAX_CART} cards at a time.`); return; }
    cart.push(id); store.set(cart); renderCount(); openCart();
  }
  function removeFromCart(id) { cart = cart.filter(x => x !== id); store.set(cart); renderCount(); render(); openCart(); }

  function openCart() {
    const dlg = $('cart');
    const inner = el('div', 'inner');
    const close = el('button', 'close', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Close cart'); close.onclick = () => dlg.close();
    inner.append(el('h2', '', 'Your cart'));
    const lines = cart.map(id => items.find(c => c.id === id)).filter(Boolean);
    if (!lines.length) inner.append(el('p', 'note', 'Your cart is empty.'));
    let total = 0;
    for (const c of lines) {
      total += c.price;
      const line = el('div', 'line');
      const im = el('img'); im.src = c.images[0] || ''; im.alt = '';
      const txt = el('div'); txt.append(el('strong', '', c.name), el('div', 'small', subtitle(c)), el('div', '', money(c.price)));
      const rm = el('button', '', 'Remove'); rm.type = 'button'; rm.setAttribute('aria-label', `Remove ${c.name}`); rm.onclick = () => removeFromCart(c.id);
      line.append(im, txt, rm);
      inner.append(line);
    }
    if (lines.length) {
      const t = el('div', 'total'); t.append(el('span', '', 'Total'), el('span', '', money(total)));
      inner.append(el('div', 'small', 'Shipping: Free (U.S. only)'), t);
      const go = el('button', 'btn primary', 'Secure checkout'); go.type = 'button'; go.onclick = () => checkout(go);
      inner.append(el('p', 'final-note', 'All sales are final. No returns or exchanges.'), go, el('p', 'note', 'You will finish on Stripe\'s secure checkout page. Cards are held for you for about 30 minutes while you pay.'));
    }
    dlg.replaceChildren(close, inner);
    if (!dlg.open) dlg.showModal();
  }

  async function checkout(btn) {
    btn.disabled = true; btn.textContent = 'Starting checkout…';
    try {
      const r = await fetch(API + '/checkout', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({ids: cart})});
      const j = await r.json().catch(() => ({}));
      if (r.status === 409 && j.unavailable) {
        cart = cart.filter(x => x !== j.unavailable); store.set(cart); renderCount();
        throw new Error('One card was just reserved or sold by someone else, so it was removed from your cart. Please try again.');
      }
      if (!r.ok || !j.url || !/^https:\/\/checkout\.stripe\.com\//.test(j.url)) throw new Error(j.error || 'Checkout is unavailable right now.');
      location.assign(j.url);
    } catch (e) {
      $('cart').close();
      banner(e.message);
      load();
    }
  }

  // ---------- page wiring
  const qs = new URLSearchParams(location.search);
  if (qs.get('payment') === 'success') { cart = []; store.set(cart); banner('Thank you! Your payment went through. Stripe will email your receipt, and we will email you when your cards ship.'); }
  if (qs.get('payment') === 'cancel') banner('Checkout cancelled. Your cards are still in your cart and will be released for others shortly.');
  if ($('search')) $('search').addEventListener('input', render);
  document.querySelectorAll('.chip[data-sport]').forEach(b => b.addEventListener('click', () => {
    sport = b.dataset.sport;
    document.querySelectorAll('.chip[data-sport]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    render();
  }));
  if ($('cart-open')) $('cart-open').onclick = openCart;
  for (const d of ['detail', 'cart']) {
    const dlg = $(d);
    if (dlg) dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  }
  // ---------- Maggie, the virtual assistant
  const SUGGEST = ['What does Keytouch sell?', 'How does shipping work?', 'What cards are for sale right now?', 'Is checkout secure?', 'What is Im A Daisy?', 'How do I contact Keytouch?'];
  let asking = false;
  function say(who, text) {
    const p = el('p', 'msg ' + who, text);
    $('history').append(p);
    $('history').scrollTop = $('history').scrollHeight;
    return p;
  }
  function suggest(list) {
    const box = $('suggest');
    box.replaceChildren(...(list || []).slice(0, 4).map(q => {
      const b = el('button', 'chip', q); b.type = 'button';
      b.onclick = () => ask(q);
      return b;
    }));
  }
  async function ask(m) {
    m = (m || '').trim();
    if (!m || asking) return;
    asking = true;
    $('message').value = '';
    say('me', m);
    const wait = say('bot typing', 'Maggie is typing…');
    try {
      const r = await fetch(API + '/assistant', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({message: m})});
      const j = await r.json().catch(() => ({}));
      wait.remove();
      say('bot', j.reply || j.error || 'Maggie is unavailable right now. You can call or text Keytouch at 707-818-2526.');
      suggest(j.suggestions && j.suggestions.length ? SUGGEST.filter(q => q !== m).slice(0, 3) : []);
    } catch {
      wait.remove();
      say('bot', 'Maggie is unavailable right now. You can call or text Keytouch at 707-818-2526.');
    }
    asking = false;
  }
  $('chat-toggle').onclick = () => { $('chat').hidden = false; $('message').focus(); };
  $('close').onclick = () => { $('chat').hidden = true; $('chat-toggle').focus(); };
  $('chat-form').onsubmit = e => { e.preventDefault(); ask($('message').value); };
  suggest(SUGGEST);
  load();
})();
