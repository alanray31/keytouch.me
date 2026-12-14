import { initSite, prefersReducedMotion } from '../shared/site';
import type { EndData, HudData, PennyGame, PennyState } from './game';
import { CAMPAIGN, LEVELS, LEVEL_ORDER, type LevelId, nextInCampaign } from './levels';
import { LOADOUTS } from './loadouts';
import { type PennySettings, clearRecords, loadRecords, loadSettings, saveCampaign, saveLevel, saveSettings } from './storage';

// Penny & Pigpool page (keytouch.me/penny/): menus, HUD, settings and the WebGL check. The 3D
// engine loads after the page is up, so the title screen appears immediately.

initSite();

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<T>(sel)!;
const canvas = $<HTMLCanvasElement>('[data-canvas]');
const hud = $('[data-hud]');
const touch = $('[data-touch]');
const tip = $('[data-tip]');
const tipText = $('[data-tip-text]');
const crosshair = $('[data-crosshair]');
const scopeEl = $('[data-scope]');
const popfx = $('[data-popfx]');
const countEl = $('[data-count]');
const announcer = $('[data-announce]');
const screens = new Map([...document.querySelectorAll<HTMLElement>('[data-screen]')].map((el) => [el.dataset.screen!, el]));
const params = new URLSearchParams(location.search);
const isTouch = window.matchMedia('(pointer: coarse)').matches;

let settings: PennySettings = loadSettings();
let game: PennyGame | null = null;
let current: LevelId = 'six';
let campaign: { index: number; total: number } | null = null;
let settingsReturn = 'start';
let lastFocus: HTMLElement | null = null;

const reduced = () => settings.motion === 'reduced' || (settings.motion === 'system' && prefersReducedMotion());
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const fmtTime = (s: number) => { const t = Math.max(0, Math.ceil(s)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const starText = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);

function show(name: string | null): void {
  for (const [k, el] of screens) el.hidden = k !== name;
  if (name) {
    const el = screens.get(name)!;
    requestAnimationFrame(() => el.querySelector<HTMLElement>('.btn-primary:not([disabled]), button:not([disabled]), [href], select, input')?.focus({ preventScroll: true }));
  }
}

function announce(text: string): void { announcer.textContent = ''; requestAnimationFrame(() => { announcer.textContent = text; }); }

function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

// ---------- level list and mode descriptions ----------

function renderLevels(): void {
  const rec = loadRecords();
  $('[data-levels]').innerHTML = LEVEL_ORDER.map((id) => {
    const L = LEVELS[id], lo = LOADOUTS[L.loadout], r = rec.levels[id];
    const goal = L.total ? `Pop ${L.goal} of ${L.total}` : `Pop ${L.goal} in ${L.time} s`;
    const best = r ? `<span class="lv-best" aria-label="Best ${r.best} points, ${r.stars} of 3 stars">Best ${r.best.toLocaleString()} · <span aria-hidden="true">${starText(r.stars)}</span></span>` : '<span class="lv-best">Not played yet</span>';
    return `<button type="button" class="level" data-level="${id}" style="--c:${lo.colors[0]}">
      <span class="lv-mode">${esc(L.mode)}</span><span class="lv-name">${esc(L.name)}</span>
      <span class="lv-meta">${esc(lo.name)} · ${goal}</span>${best}</button>`;
  }).join('');
  const cb = $('[data-best="campaign"]');
  cb.textContent = rec.campaignBest ? `Best ${rec.campaignBest.toLocaleString()}${rec.campaignCleared ? ' · cleared' : ''}` : '';
}

function renderModes(): void {
  const html = LEVEL_ORDER.map((id) => {
    const L = LEVELS[id], lo = LOADOUTS[L.loadout];
    return `<li><b>${esc(L.mode)}</b> (${esc(L.name)}): ${esc(lo.blurb)}</li>`;
  }).join('');
  document.querySelectorAll('[data-modes], [data-modes-info]').forEach((el) => { el.innerHTML = html; });
}

function renderBestLine(): void {
  const rec = loadRecords();
  const total = Object.values(rec.levels).reduce((a, r) => a + (r?.stars ?? 0), 0);
  $('[data-best-line]').textContent = total ? `Stars collected: ${total} of 12${rec.campaignBest ? ` · Campaign best ${rec.campaignBest.toLocaleString()}` : ''}` : 'Best scores are saved in this browser only.';
}

// ---------- HUD ----------

const H = (k: string) => hud.querySelector<HTMLElement>(`[data-h="${k}"]`)!;
let lastHud = '';
let lastAnnounceSec = -1;

function renderHud(h: HudData): void {
  const key = [h.score, Math.ceil(h.timeLeft), h.pops, h.ammo, h.reload === null ? -1 : Math.round(h.reload * 20), h.streak, h.scoped, h.oneShotReady, h.remaining].join('|');
  crosshair.hidden = h.scoped || !(game?.state === 'playing' || game?.state === 'countdown');
  scopeEl.hidden = !h.scoped;
  if (key === lastHud) return;
  lastHud = key;
  H('score').textContent = h.score.toLocaleString();
  const sec = Math.ceil(h.timeLeft);
  H('time').textContent = fmtTime(sec);
  H('time').parentElement!.classList.toggle('low', sec <= 10);
  if (sec <= 10 && sec !== lastAnnounceSec && (sec === 10 || sec === 5)) { lastAnnounceSec = sec; announce(`${sec} seconds left`); }
  H('pops').textContent = String(h.pops);
  H('goal').textContent = h.total ? `/${h.goal} · ${h.remaining} left` : `/${h.goal}`;
  const streak = H('streak');
  streak.hidden = h.streak < 3;
  streak.textContent = `Streak ${h.streak} · ×${h.mult}`;
  const ammo = H('ammo');
  if (h.oneShotReady !== null) {
    ammo.innerHTML = `<span class="ammo-lbl">${h.oneShotReady ? 'Dart ready' : 'Waiting for a bot'}</span><span class="pip ${h.oneShotReady ? 'full' : ''}"></span>`;
  } else if (h.hopper === null) {
    ammo.innerHTML = '<span class="ammo-lbl">Darts</span><span class="inf" aria-hidden="true">∞</span>';
  } else if (h.reload !== null) {
    ammo.innerHTML = `<span class="ammo-lbl">Reloading</span><span class="bar"><i style="width:${Math.round(h.reload * 100)}%"></i></span>`;
  } else if (h.hopper <= 8) {
    ammo.innerHTML = `<span class="ammo-lbl">Darts ${h.ammo}/${h.hopper}</span>` + Array.from({ length: h.hopper }, (_, i) => `<span class="pip ${i < (h.ammo ?? 0) ? 'full' : ''}"></span>`).join('');
  } else {
    ammo.innerHTML = `<span class="ammo-lbl">Darts</span><b>${h.ammo}</b><span class="muted">/${h.hopper}</span><span class="bar"><i style="width:${Math.round(((h.ammo ?? 0) / h.hopper) * 100)}%"></i></span>`;
  }
  touch.querySelector<HTMLElement>('[data-btn="scope"]')!.hidden = !h.canScope;
  touch.querySelector<HTMLElement>('[data-btn="reload"]')!.hidden = h.hopper === null;
}

let tipTimer = 0;
function showTip(text: string): void {
  tipText.textContent = text;
  tip.hidden = false;
  clearTimeout(tipTimer);
  tipTimer = window.setTimeout(() => { tip.hidden = true; }, Math.max(3500, text.length * 70));
}

function popText(x: number, y: number, text: string): void {
  const el = document.createElement('span');
  el.className = 'popnum';
  el.textContent = text;
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  popfx.appendChild(el);
  setTimeout(() => el.remove(), 900);
  while (popfx.childElementCount > 12) popfx.firstElementChild?.remove();
}

let markerTimer = 0;
function marker(kind: 'hit' | 'miss'): void {
  if (kind !== 'hit') return;
  crosshair.classList.add('hit');
  clearTimeout(markerTimer);
  markerTimer = window.setTimeout(() => crosshair.classList.remove('hit'), 160);
}

function cursor(x: number, y: number, free: boolean): void {
  if (free) { crosshair.style.left = `${x}px`; crosshair.style.top = `${y}px`; }
  else { crosshair.style.removeProperty('left'); crosshair.style.removeProperty('top'); }
}

function countdown(n: number): void {
  countEl.textContent = n > 0 ? String(n) : 'Pop!';
  countEl.classList.remove('show');
  void countEl.offsetWidth;
  countEl.classList.add('show');
  if (n === 0) setTimeout(() => { if (countEl.textContent === 'Pop!') countEl.textContent = ''; }, 700);
}

function onState(s: PennyState): void {
  const inLevel = s === 'countdown' || s === 'playing' || s === 'paused' || s === 'ended';
  document.body.classList.toggle('is-playing', inLevel);
  hud.hidden = !inLevel;
  touch.hidden = !((s === 'playing' || s === 'countdown') && (isTouch || game?.input.touchMode));
  crosshair.hidden = !(s === 'playing' || s === 'countdown');
  if (s === 'playing' || s === 'countdown') {
    show(null);
    canvas.focus({ preventScroll: true });
  }
  if (s === 'paused') {
    $('[data-pause-info]').textContent = `${LEVELS[current].mode} · ${LEVELS[current].name}${campaign ? ` · Campaign ${campaign.index + 1} of ${CAMPAIGN.length}` : ''}`;
    show('pause');
  }
  if (s === 'title') { tip.hidden = true; scopeEl.hidden = true; renderBestLine(); show('start'); }
  if (s === 'ended') { scopeEl.hidden = true; touch.hidden = true; }
}

// ---------- results ----------

function onEnd(d: EndData): void {
  const { level: L, stats: s, result: r } = d;
  const newBest = saveLevel(L.id, r.total, r.stars);
  const R = (k: string) => $(`[data-r="${k}"]`);
  R('mode').textContent = `${L.mode} · ${L.name}`;
  R('title').textContent = r.passed ? 'Level clear!' : 'So close!';
  R('stars').textContent = starText(r.stars);
  R('stars').setAttribute('aria-label', `${r.stars} of 3 stars`);
  R('newbest').hidden = !newBest;
  R('pops').textContent = L.total ? `${s.pops}/${L.total}` : `${s.pops}/${L.goal}`;
  R('acc').textContent = `${Math.round(r.accuracy * 100)}%`;
  R('score').textContent = s.score.toLocaleString();
  R('tbonus').textContent = r.timeBonus.toLocaleString();
  R('abonus').textContent = r.accuracyBonus.toLocaleString();
  R('total').textContent = r.total.toLocaleString();
  let note = r.passed ? 'Pigpool says: Oink! Great popping.' : `You needed ${L.goal} pops. Pigpool believes in you. Try again!`;
  const actions: [string, string, boolean][] = [];
  if (campaign) {
    if (r.passed) {
      campaign.total += r.total;
      const next = nextInCampaign(L.id);
      if (next) {
        note = `Campaign total so far: ${campaign.total.toLocaleString()}. Next up: ${LEVELS[next].mode} at ${LEVELS[next].name}.`;
        actions.push(['Next challenge', 'camp-next', true]);
      } else {
        const best = saveCampaign(campaign.total, true);
        R('title').textContent = 'Campaign cleared!';
        note = `Solo Campaign total: ${campaign.total.toLocaleString()}${best ? ' (new campaign best!)' : ''}. Penny and Pigpool did it!`;
        campaign = null;
        actions.push(['Play again', 'campaign', true], ['Pick a challenge', 'levels', false]);
      }
    } else {
      saveCampaign(campaign.total, false);
      note = `Campaign total so far: ${campaign.total.toLocaleString()}. Retry this challenge to keep the campaign going.`;
      actions.push(['Retry challenge', 'retry', true], ['End campaign', 'quit', false]);
    }
  } else {
    actions.push(['Play again', 'retry', true], ['Pick a challenge', 'levels', false]);
    if (r.passed) {
      const i = LEVEL_ORDER.indexOf(L.id);
      if (i < LEVEL_ORDER.length - 1) actions.splice(1, 0, ['Next challenge', `level:${LEVEL_ORDER[i + 1]}`, false]);
    }
  }
  R('note').textContent = note;
  R('actions').innerHTML = actions.map(([label, act, primary]) =>
    `<button type="button" class="btn ${primary ? 'btn-primary' : ''}" data-act="${act}">${esc(label)}</button>`).join('');
  show('results');
  announce(`${R('title').textContent} ${s.pops} pops, ${Math.round(r.accuracy * 100)} percent accuracy, total ${r.total} points.`);
}

// ---------- settings ----------

const form = $<HTMLFormElement>('[data-settings]');
const field = <T extends HTMLElement>(n: string) => form.elements.namedItem(n) as unknown as T;
function fillSettings(): void {
  field<HTMLInputElement>('sound').checked = settings.sound;
  field<HTMLInputElement>('volume').value = String(settings.volume);
  field<HTMLSelectElement>('motion').value = settings.motion;
  field<HTMLSelectElement>('quality').value = settings.quality;
  field<HTMLInputElement>('sensitivity').value = String(settings.sensitivity);
  field<HTMLInputElement>('invertY').checked = settings.invertY;
  field<HTMLInputElement>('leftHanded').checked = settings.leftHanded;
}
function applySettings(): void {
  game?.configureAudio(settings.sound, settings.volume);
  if (game) {
    game.reducedMotion = reduced();
    game.input.sensitivity = settings.sensitivity;
    game.input.invertY = settings.invertY;
  }
  document.documentElement.classList.toggle('reduce-motion', reduced());
  touch.classList.toggle('left-handed', settings.leftHanded);
  const snd = hud.querySelector<HTMLButtonElement>('[data-act="sound"]')!;
  snd.setAttribute('aria-pressed', String(settings.sound));
  snd.setAttribute('aria-label', settings.sound ? 'Sound on' : 'Sound off');
}
form.addEventListener('submit', (e) => {
  e.preventDefault();
  const q = field<HTMLSelectElement>('quality').value as PennySettings['quality'];
  const changedQ = q !== settings.quality;
  settings = {
    sound: field<HTMLInputElement>('sound').checked,
    volume: Number(field<HTMLInputElement>('volume').value),
    motion: field<HTMLSelectElement>('motion').value as PennySettings['motion'],
    quality: q,
    sensitivity: Number(field<HTMLInputElement>('sensitivity').value),
    invertY: field<HTMLInputElement>('invertY').checked,
    leftHanded: field<HTMLInputElement>('leftHanded').checked,
  };
  saveSettings(settings);
  if (changedQ) game?.setQuality(q);
  applySettings();
  show(settingsReturn);
  lastFocus?.focus({ preventScroll: true });
});

// ---------- actions ----------

function play(id: LevelId): void {
  if (!game) return;
  current = id;
  lastHud = '';
  lastAnnounceSec = -1;
  tip.hidden = true;
  H('mode').textContent = LEVELS[id].mode;
  touch.classList.remove('aimed');
  show(null);
  game.startLevel(id, params.has('seed') ? Number(params.get('seed')) : undefined);
  announce(`${LEVELS[id].mode} at ${LEVELS[id].name}. Goal: pop ${LEVELS[id].goal}.`);
}

document.addEventListener('click', (e) => {
  const lv = (e.target as HTMLElement).closest<HTMLElement>('[data-level]');
  if (lv) { campaign = null; play(lv.dataset.level as LevelId); return; }
  const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (!btn) return;
  const act = btn.dataset.act!;
  game?.audio.unlock();
  if (act.startsWith('level:')) { campaign = null; play(act.slice(6) as LevelId); return; }
  switch (act) {
    case 'levels':
      campaign = null;
      if (game && game.state !== 'title') game.toTitle();
      renderLevels();
      show('levels');
      break;
    case 'campaign': campaign = { index: 0, total: 0 }; play(CAMPAIGN[0]); break;
    case 'camp-next':
      if (campaign) { campaign.index++; play(CAMPAIGN[campaign.index]); }
      break;
    case 'retry': play(current); break;
    case 'howto': show('howto'); break;
    case 'title': game?.toTitle(); show('start'); break;
    case 'resume': game?.resume(); break;
    case 'pause': game?.pause(); break;
    case 'restart': play(current); break;
    case 'quit':
      if (campaign) saveCampaign(campaign.total, false);
      campaign = null;
      game?.toTitle();
      break;
    case 'settings':
      lastFocus = btn;
      settingsReturn = game?.state === 'paused' ? 'pause' : 'start';
      fillSettings();
      show('settings');
      break;
    case 'reset-scores':
      if (window.confirm('Reset all Penny & Pigpool best scores and stars in this browser?')) {
        clearRecords();
        renderBestLine();
        announce('Best scores reset');
      }
      break;
    case 'sound':
      settings.sound = !settings.sound;
      saveSettings(settings);
      applySettings();
      announce(settings.sound ? 'Sound on' : 'Sound off');
      break;
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!screens.get('settings')!.hidden) { e.preventDefault(); form.requestSubmit(); }
  else if (!screens.get('levels')!.hidden || !screens.get('howto')!.hidden) { e.preventDefault(); show('start'); }
  else if (game?.state === 'paused' && !screens.get('pause')!.hidden) {
    // Stop here so the game's own key handler doesn't read this Escape as "pause" again.
    e.preventDefault();
    e.stopPropagation();
    game.resume();
  }
});

// Keep Penny and Pigpool in the open space beside the title card.
function updateTitleShift(): void {
  if (!game) return;
  const card = screens.get('start')!.querySelector<HTMLElement>('.screen-card');
  const w = canvas.clientWidth;
  if (!card || !w) return;
  const right = card.getBoundingClientRect().right - canvas.getBoundingClientRect().left;
  game.titleShift = Math.min(0.4, Math.max(0, ((right + w) / 2) / w - 0.5));
}
window.addEventListener('resize', () => requestAnimationFrame(updateTitleShift));

// ---------- boot ----------

renderModes();
renderBestLine();
applySettings();
if (prefersReducedMotion()) document.documentElement.classList.add('reduce-motion');

async function boot(): Promise<void> {
  const loading = $('[data-loading]');
  if (!webglAvailable()) { show('nogl'); return; }
  try {
    const { PennyGame } = await import('./game');
    game = new PennyGame(canvas, touch, {
      onHud: renderHud,
      onState,
      onTip: showTip,
      onCountdown: countdown,
      onEnd,
      onPopText: popText,
      onMarker: marker,
      onCursor: cursor,
      onContextLost: (lost) => showTip(lost ? 'The graphics took a nap. Waiting for them to wake up…' : 'Graphics are back! Press Resume.'),
    }, { quality: settings.quality, reducedMotion: reduced(), antialias: !isTouch && (window.devicePixelRatio || 1) < 2 });
    applySettings();
    updateTitleShift();
    loading.textContent = '';
    screens.get('start')!.querySelectorAll<HTMLButtonElement>('button[disabled]').forEach((b) => { b.disabled = false; });
    $<HTMLButtonElement>('[data-act="levels"]').focus({ preventScroll: true });
    if (params.get('test') === '1') (window as unknown as { __penny: unknown }).__penny = { game, play, debug: () => game!.debug() };
  } catch (err) {
    console.error(err);
    $('[data-nogl-title]').textContent = 'The game could not start';
    $('[data-nogl-text]').textContent = 'Something went wrong while loading the 3D arcade on this device. Reloading the page usually helps.';
    show('nogl');
  }
}
void boot();
