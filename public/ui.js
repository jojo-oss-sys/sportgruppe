// Bausteine der Oberfläche: Elemente, Symbole, Dialoge und Formate.
import { isoDate, parseDate } from './scoring.js';

export const $ = s => document.querySelector(s);
export const nf = (n, d = 1) => n.toLocaleString('de-DE', { maximumFractionDigits: d });

// Baut Elemente; Texte landen immer als reiner Text im Dokument, nie als HTML.
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [p, x] of Object.entries(v)) { if (p.startsWith('--')) el.style.setProperty(p, x); else el.style[p] = x; }
    else if (k in el && !['list', 'form'].includes(k)) el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(9).filter(x => x !== null && x !== undefined && x !== false && x !== ''));
  return el;
}
const NS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v);
  el.append(...kids.flat());
  return el;
}

// Symbole als feste Zeichnungen (24er Raster, nur Linien)
const ICON = {
  inliner: '<path d="M7 3h5.500v6.500l5 2.200c1 .5 1.500 1.300 1.500 2.300v1H6V3zM7 7h5"/><circle cx="7.500" cy="19" r="1.900"/><circle cx="12.500" cy="19" r="1.900"/><circle cx="17.500" cy="19" r="1.900"/>',
  laufen: '<circle cx="15" cy="4" r="2"/><path d="M6 11l3-3 4 0-2 6 4 2.500V22M11 14l-2 3.500H4.500M13 8l2.500 3H19"/>',
  schwimmen: '<circle cx="18" cy="8.500" r="2"/><path d="M4 13l6-6 5 5M2 17c2-1.800 4-1.800 6 0s4 1.800 6 0 4-1.800 8 0M2 21c2-1.800 4-1.800 6 0s4 1.800 6 0 4-1.800 8 0"/>',
  rad: '<circle cx="5.500" cy="16.500" r="3.700"/><circle cx="18.500" cy="16.500" r="3.700"/><path d="M5.500 16.500L9 9.500h6.500l3 7M9 9.500l3.500 7h-7M12.500 16.500l3-7L14.500 6H17M7.500 7h3"/>',
  ebike: '<circle cx="5.500" cy="17" r="3.700"/><circle cx="18.500" cy="17" r="3.700"/><path d="M5.500 17L9 10.500h6.500l3 6.500M9 10.500l3.500 6.500h-7M12.500 17l3-6.500M7.500 8.500h3M15.500 1.500L13 5h3.500L14 8.500"/>',
  wandern: '<circle cx="11" cy="4" r="2"/><path d="M11 8l-3 5 4 3 1 6M8 13l-2 9M11 8l4 3.500 3 .5M18.500 9v13"/>',
  rudern: '<path d="M3 14h18l-2.500 4h-13zM12 14V4l5 7h-5M2 21.500c2-1.500 4-1.500 6 0s4 1.500 6 0 4-1.500 8 0"/>',
  ski: '<circle cx="14" cy="4.500" r="2"/><path d="M3 18.500l17 3M9 12.500l4-4 3.500 4-4 3.500 1 4M13 8.500l-5 .5M16.500 12.500l3.500-1M6 9.500l-1 7"/>',
  stern: '<path d="M12 3l2.700 5.600 6.100.8-4.500 4.300 1.100 6.100L12 16.900l-5.400 2.900 1.100-6.100-4.500-4.300 6.100-.8z"/>',
  home: '<path d="M4 11l8-7 8 7v9h-5.500v-6h-5v6H4z"/>',
  pokal: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4.500v1.500A3.500 3.500 0 0 0 8 11M16 6h3.500v1.500A3.500 3.500 0 0 1 16 11M12 13v4M8.500 20.500h7M10 17h4v3.500h-4z"/>',
  liste: '<path d="M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01"/>',
  chart: '<path d="M5.500 20v-8M12 20V5M18.500 20v-5M3 20h18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  einladen: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c.5-3.500 3-5.500 6.500-5.500s6 2 6.500 5.500M18.500 6.500v6M15.500 9.500h6"/>',
  schluessel: '<circle cx="8" cy="15.500" r="4"/><path d="M11 12.500l9-9M16.500 7l2.500 2.500M14 9.500l2 2"/>',
  zahnrad: '<path d="M4 6h10M18 6h2M4 12h2M10 12h10M4 18h8M16 18h4"/><circle cx="16" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="14" cy="18" r="2"/>',
  daumen: '<path d="M7.500 10.500V20H4v-9.500zM7.500 10.500l4-7.500c1.400 0 2.500 1.100 2.500 2.500v3.500h4.500c1.300 0 2.200 1.200 2 2.400l-1.300 6.900c-.2 1-1 1.700-2 1.700H7.500"/>',
  flamme: '<path d="M12 21c3.300 0 6-2.500 6-6 0-2.600-1.500-4.300-3-6-.8 1.500-1.500 2-2.500 2.500C13 8 12 5 9.500 3c.3 3-3.500 5.500-3.500 9.500C6 18 8.700 21 12 21z"/>',
  hoch: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  runter: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  pfeil: '<path d="M9 6l6 6-6 6"/>',
};
export function icon(name, cls = '') {
  const el = svg('svg', { class: `ic ${cls}`.trim(), viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  el.innerHTML = ICON[name] || ICON.stern;
  return el;
}
// Bahnlinien als Hintergrundbild der roten Flächen
export function trackArt() {
  const el = svg('svg', { class: 'art', viewBox: '0 0 600 420', preserveAspectRatio: 'xMaxYMid slice', 'aria-hidden': 'true' });
  el.innerHTML = `<g fill="none" stroke="#fff" stroke-width="2" opacity=".3" transform="rotate(-14 420 210)">${
    [0, 1, 2, 3, 4, 5, 6].map(i => `<rect x="${170 + i * 30}" y="${-90 + i * 30}" width="${760 - i * 60}" height="${600 - i * 60}" rx="${300 - i * 30}"/>`).join('')}</g>`;
  return el;
}
export const logo = () => { const el = svg('svg', { viewBox: '8 8 48 48', fill: 'none', stroke: '#fff', 'stroke-width': 4.5, 'stroke-linecap': 'round', 'aria-hidden': 'true' }); el.innerHTML = '<path d="M45.5 12.65H26.6a11.25 11.25 0 0 0 0 22.5H37.4a4.95 4.95 0 0 1 0 9.9H18.5M45.5 18.95H26.6a4.95 4.95 0 0 0 0 9.9H37.4a11.25 11.25 0 0 1 0 22.5H18.5"/>'; return el; };

export function avatar(member, cls = '', me = false) {
  const words = member.name.replace(/\(.*?\)/g, ' ').trim().split(/[\s-]+/).filter(Boolean);
  const initials = words.slice(0, 2).map(w => Array.from(w)[0]).join('').toLocaleUpperCase('de') || '?';
  return h('span', { className: `ava ${cls}${me ? ' me' : ''}`, 'aria-hidden': 'true' }, initials);
}

// ---------- Server ----------
export async function call(method, url, body) {
  const opt = { method, headers: {} };
  if (body instanceof FormData) opt.body = body;
  else if (body) { opt.body = JSON.stringify(body); opt.headers['Content-Type'] = 'application/json'; }
  let r;
  try { r = await fetch('/api/' + url, opt); }
  catch { throw new Error('Keine Verbindung. Bitte noch einmal versuchen.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Das hat nicht geklappt.'), { status: r.status });
  return j;
}

// ---------- Hinweise und Dialoge ----------
let toastTimer;
export function toast(msg) { // als Popover, damit der Hinweis auch über offenen Dialogen liegt
  const t = $('#toast');
  t.textContent = msg;
  if (t.showPopover) { if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.textContent = ''; if (t.showPopover) t.hidePopover(); }, 4500);
}
// Sperrt den Knopf, solange die Aktion läuft, und zeigt Fehler an.
export async function guarded(btn, errEl, fn) {
  if (btn) btn.disabled = true; if (errEl) errEl.textContent = '';
  try { await fn(); } catch (e) { if (errEl) errEl.textContent = e.message; else toast(e.message); } finally { if (btn) btn.disabled = false; }
}
const dialog = () => $('#dialog');
export const closeDialog = () => dialog().close();
export function openDialog(title, ...body) {
  const d = dialog();
  d.replaceChildren(h('div', { className: 'dlg' },
    h('header', {}, h('h2', { id: 'dialog-title', tabIndex: -1 }, title), h('button', { type: 'button', className: 'x', 'aria-label': 'Schließen', onclick: closeDialog }, icon('x'))), ...body));
  if (!d.open) d.showModal();
  d.scrollTop = 0;
  d.querySelector('h2').focus(); // Überschrift statt Schließen-Knopf, so liest ein Vorleseprogramm zuerst den Titel
}
export function ask(title, text, yes, fn) {
  const err = h('p', { className: 'error', role: 'alert' });
  openDialog(title, h('p', {}, text), err, h('div', { className: 'row' },
    h('button', { type: 'button', className: 'btn primary', onclick: e => guarded(e.currentTarget, err, async () => { await fn(); closeDialog(); }) }, yes),
    h('button', { type: 'button', className: 'btn', onclick: closeDialog }, 'Abbrechen')));
}
async function copy(input) {
  input.select();
  try { await navigator.clipboard.writeText(input.value); }
  catch { if (!document.execCommand('copy')) return toast('Bitte den markierten Link von Hand kopieren.'); }
  toast('Link kopiert.');
}
export function copyField(id, label, value, hint) {
  const i = h('input', { id, value, readOnly: true, onfocus: e => e.target.select() });
  return h('div', { className: 'field' }, h('label', { htmlFor: id }, label),
    h('div', { className: 'copy' }, i, h('button', { type: 'button', className: 'btn', onclick: () => copy(i) }, 'Kopieren')), hint && h('p', { className: 'hint' }, hint));
}
export function field(id, label, input, hint) {
  input.id = id;
  return h('div', { className: 'field' }, h('label', { htmlFor: id }, label), input, hint && h('p', { className: 'hint' }, hint));
}

// ---------- Formate ----------
export function dateText(iso) {
  const today = new Date(), y = new Date(); y.setDate(y.getDate() - 1);
  if (iso === isoDate(today)) return 'heute';
  if (iso === isoDate(y)) return 'gestern';
  const d = parseDate(iso);
  return d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}
export const shortDate = iso => { const [, m, d] = iso.split('-').map(Number); return `${d}.${m}.`; };
export const duration = m => (m >= 60 ? `${Math.floor(m / 60)} Std ${m % 60 ? `${m % 60} Min` : ''}`.trim() : `${m} Min`);
export const dist = (sport, km) => (sport.unit === 'm' && km < 10 ? `${nf(km * 1000, 0)} m` : `${nf(km, 2)} km`);

// ---------- Gemerkte Gruppen auf diesem Gerät ----------
export const saved = () => { try { return JSON.parse(localStorage.getItem('gruppen') || '[]'); } catch { return []; } };
export function remember(code, name) {
  try { localStorage.setItem('gruppen', JSON.stringify([...(name ? [{ code, name }] : []), ...saved().filter(g => g.code !== code)].slice(0, 20))); } catch { /* ohne Speicher geht es auch */ }
}
