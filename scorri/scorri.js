'use strict';
// Swipe di gruppo dal browser, senza app. Stesse regole di features/menus/swipeModel.js.
const el = id => document.getElementById(id);
const uid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const messages = { CLOSED: 'Lo swipe è chiuso.', FULL: 'Lo swipe ha raggiunto il limite di partecipanti.' };
let roomId = '', voter = '', data = null, at = 0, liked = [], busy = false, timer = null, lastSpin = null;

async function rpc(name, body) {
  const r = await fetch(LUME_API + '/rest/v1/rpc/lume_swipe_' + name, { method: 'POST', headers: { apikey: LUME_PUBLIC_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(12000) });
  const out = await r.json();
  if (!r.ok) throw Error(messages[out?.message] || 'Il servizio non è disponibile. Riprova.');
  return out;
}
function keyFor(k) { let v = localStorage.getItem(k); if (!uid.test(v || '')) { v = crypto.randomUUID(); localStorage.setItem(k, v); } return v; }
const note = t => { el('notice').textContent = t; };
const node = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };
const norm = t => String(t || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
const ART = [[/pizz/, '🍕', '#C0462B'], [/pesce|seafood|fish|crudo/, '🐟', '#1F6F8B'], [/sushi|giappon|ramen|poke/, '🍣', '#2F4B8F'], [/cines|chinese/, '🥟', '#B3261E'],
  [/indian|curry/, '🍛', '#C98A1B'], [/thai|vietnam|asiat|corean|korean/, '🍜', '#1F7A4D'], [/messican|mexican|tacos|latin|sudameric/, '🌮', '#D2691E'], [/burger|american/, '🍔', '#8C2F3F'],
  [/kebab|turk|libanes|greek|grec|falafel/, '🥙', '#7A5C2E'], [/steak|griglia|grill|carne|bbq/, '🥩', '#6B2A2A'], [/gelat/, '🍨', '#1F9AA8'], [/panin|piadin|focacc/, '🥪', '#B07A20'],
  [/vegan|vegetar|insalat/, '🥗', '#3E8E5A'], [/caff|colazion|pasticc|forno|cornett/, '🥐', '#A0672E'], [/\bbar\b|pub|aperitiv|cocktail|vino|enotec|birr/, '🍸', '#6B3FA0'],
  [/italian|trattor|osteria|pasta|cucina/, '🍝', '#B5651D']];
function cover(v) { const t = norm(v.name + ' ' + v.detail); for (const [re, e, c] of ART) if (re.test(t)) return { e, c }; return { e: '🍽️', c: '#5B4A3F' }; }

function card(v, back) {
  const c = cover(v), d = node('div', c.e, 'card-s' + (back ? ' back' : ''));
  d.style.background = c.c; d.setAttribute('aria-hidden', back ? 'true' : 'false');
  const txt = node('div', null, 'txt'); txt.append(node('h2', v.name));
  const line = [String(v.detail || '').split(' · ').slice(0, 2).join(' · '), String(v.address || '').split(',').slice(-1)[0].trim()].filter(Boolean).join(' · ');
  if (line) txt.append(node('p', line));
  d.append(txt);
  if (!back) { d.append(node('span', 'Sì', 'stamp yes'), node('span', 'No', 'stamp no')); }
  return d;
}

function showDeck() {
  const opts = data.options;
  el('result').hidden = true; el('deck').hidden = false; note('');
  el('bars').replaceChildren(...opts.map((_, i) => node('i', null, i < at ? 'on' : '')));
  el('counter').textContent = Math.min(at + 1, opts.length) + '/' + opts.length;
  const stack = el('stack'); stack.replaceChildren();
  if (opts[at + 1]) stack.append(card(opts[at + 1], true));
  const top = card(opts[at], false); stack.append(top);
  el('like').setAttribute('aria-label', 'Sì: ' + opts[at].name); el('nope').setAttribute('aria-label', 'No: ' + opts[at].name);
  drag(top);
}
function drag(top) {
  let x0 = 0, y0 = 0, dx = 0, dy = 0, on = false;
  const yes = top.querySelector('.yes'), no = top.querySelector('.no');
  const move = (x, y) => { dx = x; dy = y; top.style.transform = `translate(${dx}px,${dy * 0.3}px) rotate(${dx / 18}deg)`; yes.style.opacity = Math.max(0, Math.min(1, dx / 100)); no.style.opacity = Math.max(0, Math.min(1, -dx / 100)); };
  top.addEventListener('pointerdown', e => { on = true; x0 = e.clientX; y0 = e.clientY; top.setPointerCapture(e.pointerId); top.style.transition = 'none'; });
  top.addEventListener('pointermove', e => { if (on) move(e.clientX - x0, e.clientY - y0); });
  const end = () => { if (!on) return; on = false; if (Math.abs(dx) > 100) decide(dx > 0); else { top.style.transition = 'transform .2s'; move(0, 0); } };
  top.addEventListener('pointerup', end); top.addEventListener('pointercancel', end);
}
async function decide(like) {
  if (busy || !data || at >= data.options.length) return;
  busy = true;
  const top = el('stack').lastChild;
  if (top) { top.style.transition = 'transform .22s ease-in'; top.style.transform = `translate(${like ? 600 : -600}px,40px) rotate(${like ? 24 : -24}deg)`; }
  if (navigator.vibrate) navigator.vibrate(10);
  if (like) liked = [...liked, at];
  at += 1;
  const finished = at >= data.options.length;
  try {
    const next = await rpc('save', { room_id: roomId, voter_key: voter, liked, seen: at });
    data = next;
  } catch (e) { if (finished) { at -= 1; if (like) liked = liked.slice(0, -1); note(e.message); busy = false; el('retry').hidden = false; return; } }
  busy = false;
  setTimeout(() => finished ? showResult() : showDeck(), 200);
}

function result(s) {
  const people = Number(s.people) || 0, likes = s.options.map((_, i) => Number(s.likes[i]) || 0), matches = s.matches || [];
  const rows = s.options.map((o, i) => ({ i, name: o.name, likes: likes[i], match: matches.includes(i) })).sort((a, b) => b.match - a.match || b.likes - a.likes || a.i - b.i);
  const best = rows[0]?.likes ? rows.filter(r => r.likes === rows[0].likes) : [];
  const headline = people < 2 ? 'Aspetta gli altri' : matches.length === 1 ? 'È un match: ' + s.options[matches[0]].name : matches.length > 1 ? matches.length + ' match' : best.length ? 'Nessun match. Il più amato: ' + best.map(r => r.name).join(' e ') : 'Nessun match';
  return { people, rows, headline, picks: matches.length ? matches : best.map(r => r.i) };
}
function showResult() {
  el('deck').hidden = true; el('result').hidden = false; el('retry').hidden = true; note('');
  const r = result(data);
  el('headline').textContent = r.headline;
  el('people').textContent = r.people === 1 ? '1 persona ha finito' : r.people + ' persone hanno finito';
  el('rows').replaceChildren(...r.rows.map(x => { const li = node('li', null, x.match ? 'match' : ''); li.append(node('span', x.name), node('span', '♥ ' + x.likes)); return li; }));
  const picks = r.people >= 2 ? r.picks.map(i => ({ i, name: data.options[i].name })) : [];
  el('spinBox').hidden = picks.length < 2;
  if (picks.length >= 2 && !el('wheelName').textContent) el('wheelName').textContent = 'Scuoti il telefono';
  el('spin').onclick = () => spin(picks);
  el('whatsapp').href = 'https://wa.me/?text=' + encodeURIComponent(['Scorri e scegli dove mangiamo 👇', data.options.length + ' posti: sì o no, il match vince.', location.href].join('\n\n'));
  clearTimeout(timer);
  if (!data.closed) timer = setTimeout(() => rpc('status', { room_id: roomId, voter_key: voter }).then(d => { if (d) { data = d; if (!el('result').hidden) showResult(); } }).catch(() => {}), 8000);
}
function spin(picks) {
  if (picks.length < 2 || el('spin').disabled) return;
  const pool = picks.filter(p => p.i !== lastSpin), win = pool[Math.floor(Math.random() * pool.length)];
  el('spin').disabled = true; let k = 14, idx = picks.indexOf(win) - k;
  const step = () => {
    const p = picks[((idx % picks.length) + picks.length) % picks.length]; el('wheelName').textContent = p.name; idx++;
    if (navigator.vibrate) navigator.vibrate(6);
    if (k-- > 0) setTimeout(step, 50 + 260 * Math.pow((14 - k) / 14, 2.2));
    else { lastSpin = win.i; el('spin').disabled = false; el('spin').textContent = 'Gira ancora'; if (navigator.vibrate) navigator.vibrate([20, 40, 30]); }
  };
  step();
}
// Scuoti il telefono per girare (dove il browser dà i sensori).
let shakes = [];
window.addEventListener('devicemotion', e => {
  const a = e.accelerationIncludingGravity; if (!a || el('spinBox').hidden) return;
  const t = Date.now(), g = Math.hypot(a.x || 0, a.y || 0, a.z || 0) / 9.81;
  shakes = shakes.filter(x => t - x < 800); if (g > 2.2) shakes.push(t);
  if (shakes.length >= 2) { shakes = []; el('spin').click(); }
});

async function open() {
  roomId = location.hash.slice(1);
  if (!uid.test(roomId)) { note('Il link è incompleto. Chiedi di rimandarlo.'); return; }
  try { voter = keyFor('mangiu.swipe.' + roomId); } catch { voter = ''; note('Per scorrere, consenti i dati locali in questo browser.'); return; }
  el('retry').hidden = true; note('Caricamento…');
  try {
    data = await rpc('status', { room_id: roomId, voter_key: voter });
    if (!data) throw Error('Questo swipe è scaduto o il link è incompleto.');
    liked = (data.mine?.liked || []).map(Number); at = Number(data.mine?.seen) || 0;
    if (at >= data.options.length || data.closed) showResult(); else showDeck();
  } catch (e) { note(e.message); el('retry').hidden = false; }
}
el('like').onclick = () => decide(true);
el('nope').onclick = () => decide(false);
document.addEventListener('keydown', e => { if (el('deck').hidden) return; if (e.key === 'ArrowRight') decide(true); if (e.key === 'ArrowLeft') decide(false); });
el('again').onclick = () => { at = 0; liked = []; showDeck(); };
el('retry').onclick = open;
window.addEventListener('hashchange', open);
open();
