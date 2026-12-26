import { SPORTS, SPORT_KEYS, ranking, pointsFor, speed, suspicious, isoDate, parseNumber } from './scoring.js';

const $ = s => document.querySelector(s);
const app = $('#app'), dialog = $('#dialog');
const nf = (n, d = 1) => n.toLocaleString('de-DE', { maximumFractionDigits: d });

// Baut Elemente; Texte landen immer als reiner Text im Dokument, nie als HTML.
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') Object.assign(el.style, v);
    else if (k in el && !['list', 'form'].includes(k)) el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(9).filter(x => x !== null && x !== undefined && x !== false));
  return el;
}
const ICONS = {
  laufen: '<circle cx="15" cy="4" r="2"/><path d="M6 11l3-3 4 0-2 6 4 2.5V22M11 14l-2 3.500H4.500M13 8l2.500 3H19"/>',
  schwimmen: '<circle cx="18" cy="8.500" r="2"/><path d="M4 13l6-6 5 5M2 17c2-1.800 4-1.800 6 0s4 1.800 6 0 4-1.800 8 0M2 21c2-1.800 4-1.800 6 0s4 1.800 6 0 4-1.800 8 0"/>',
  rad: '<circle cx="5.500" cy="16.500" r="3.700"/><circle cx="18.500" cy="16.500" r="3.700"/><path d="M5.500 16.500L9 9.500h6.500l3 7M9 9.500l3.500 7h-7M12.500 16.500l3-7L14.500 6H17M7.500 7h3"/>',
  inliner: '<path d="M7 3h5.500v6.500l5 2.200c1 .5 1.500 1.300 1.500 2.300v1H6V3zM7 7h5"/><circle cx="7.500" cy="19" r="1.900"/><circle cx="12.500" cy="19" r="1.900"/><circle cx="17.500" cy="19" r="1.900"/>',
};
function icon(sport) { // nur feste Zeichnungen von oben
  const t = document.createElement('template');
  t.innerHTML = `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[sport]}</svg>`;
  return t.content.firstChild;
}
const dot = k => h('i', { className: 'dot', style: { background: `var(--${k})` } });

// Auf GitHub Pages gibt es keinen Server, dort übernimmt local.js.
const LOCAL = document.documentElement.dataset.mode === 'local';
const local = LOCAL ? await import('./local.js') : null;
const HOME = LOCAL ? './' : '/';
const groupUrl = c => (LOCAL ? './#g-' + c : '/g/' + c);
const localNote = () => LOCAL && h('p', { className: 'notice', role: 'note' }, h('b', {}, 'Testversion: '), 'Alles, was du hier einträgst, bleibt nur in diesem Browser. Andere Personen können deiner Gruppe hier nicht beitreten.');

async function call(method, url, body) {
  if (LOCAL) return local.call(method, url, body);
  const opt = { method, headers: {} };
  if (body instanceof FormData) opt.body = body;
  else if (body) { opt.body = JSON.stringify(body); opt.headers['Content-Type'] = 'application/json'; }
  let r;
  try { r = await fetch('/api/' + url, opt); }
  catch { throw new Error('Keine Verbindung zum Server. Bitte noch einmal versuchen.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Das hat nicht geklappt.'), { status: r.status });
  return j;
}
let toastTimer;
function toast(msg) { // als Popover, damit der Hinweis auch über offenen Dialogen liegt
  const t = $('#toast');
  t.textContent = msg;
  if (t.showPopover) { if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.textContent = ''; if (t.showPopover) t.hidePopover(); }, 4500);
}
async function guarded(btn, errEl, fn) {
  btn.disabled = true; if (errEl) errEl.textContent = '';
  try { await fn(); } catch (e) { if (errEl) errEl.textContent = e.message; else toast(e.message); } finally { btn.disabled = false; }
}
function openDialog(title, ...body) {
  dialog.replaceChildren(h('div', { className: 'dlg' },
    h('header', {}, h('h2', { id: 'dialog-title' }, title), h('button', { type: 'button', className: 'plain', onclick: () => dialog.close() }, 'Schließen')), ...body));
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
function ask(title, text, yes, fn) {
  const err = h('p', { className: 'error' });
  openDialog(title, h('p', {}, text), err, h('div', { className: 'row' },
    h('button', { type: 'button', className: 'go', onclick: e => guarded(e.target, err, async () => { await fn(); dialog.close(); await refresh(); }) }, yes),
    h('button', { type: 'button', onclick: () => dialog.close() }, 'Abbrechen')));
}
async function copy(input) {
  input.select();
  try { await navigator.clipboard.writeText(input.value); }
  catch { if (!document.execCommand('copy')) return toast('Bitte den markierten Link von Hand kopieren.'); }
  toast('Link kopiert.');
}
const copyField = (id, label, value, hint) => {
  const i = h('input', { id, value, readOnly: true, onfocus: e => e.target.select() });
  return h('div', { className: 'field' }, h('label', { htmlFor: id }, label), h('div', { className: 'copy' }, i, h('button', { type: 'button', onclick: () => copy(i) }, 'Kopieren')), hint && h('p', { className: 'hint' }, hint));
};

// ---------- Gemerkte Gruppen auf diesem Gerät ----------
const saved = () => { try { return JSON.parse(localStorage.getItem('gruppen') || '[]'); } catch { return []; } };
function remember(code, name) { try { localStorage.setItem('gruppen', JSON.stringify([...(name ? [{ code, name }] : []), ...saved().filter(g => g.code !== code)].slice(0, 20))); } catch { /* ohne Speicher geht es auch */ } }

// ---------- Start und Beitritt ----------
const fairPanel = (title, text) => h('section', { className: 'track' }, h('h1', {}, title), h('p', {}, text),
  h('div', {}, h('p', { className: 'soft', style: { marginBottom: '14px' } }, 'So weit musst du für 40 Punkte:'),
    h('ul', { className: 'fair' }, [['schwimmen', 1], ['laufen', 4], ['inliner', 8], ['rad', 10]].map(([k, km]) =>
      h('li', {}, icon(k), SPORTS[k].name, h('span', {}, h('i', { style: { width: km * 10 + '%', background: `var(--${k})` } }), h('b', {}, `${km} km`)))))));

function nameField(id, label, hint, max = 30, auto) {
  return h('div', { className: 'field' }, h('label', { htmlFor: id }, label), h('input', { id, maxLength: max, required: true, autocomplete: auto || 'off' }), hint && h('p', { className: 'hint' }, hint));
}
function showHome() {
  const err = h('p', { className: 'error', role: 'alert' });
  const demo = h('div', { hidden: true }, h('button', { type: 'button', onclick: e => guarded(e.target, err, async () => { location.href = groupUrl((await call('POST', 'demo')).code); }) }, 'Beispielgruppe ausprobieren'),
    h('p', { className: 'hint', style: { marginTop: '6px' } }, LOCAL ? 'Mit erfundenen Teilnehmern und Einträgen.' : 'Mit erfundenen Teilnehmern und Einträgen. Diesen Knopf siehst nur du auf diesem Computer.'));
  const list = saved();
  app.replaceChildren(h('main', { className: 'start' },
    fairPanel('Sportgruppe', 'Lade deine Leute ein, sammelt zusammen Kilometer und seht jederzeit, wer vorne liegt.'),
    h('div', { className: 'side' },
      localNote(),
      list.length > 0 && h('section', {}, h('h2', { style: { marginBottom: '12px' } }, 'Deine Gruppen'), h('ul', { className: 'groups' }, list.map(g => h('li', {}, h('a', { href: groupUrl(g.code) }, g.name))))),
      h('form', { onsubmit: e => { e.preventDefault(); guarded(e.submitter, err, async () => { location.href = groupUrl((await call('POST', 'groups', { name: $('#gname').value, person: $('#pname').value })).code); }); } },
        h('h2', {}, 'Neue Gruppe erstellen'),
        nameField('gname', 'Name der Gruppe', null, 60), nameField('pname', 'Dein Name', 'So stehst du in der Rangliste. Du leitest die Gruppe.', 30, 'name'),
        err, h('button', { className: 'go' }, 'Gruppe erstellen')), demo)));
  call('GET', 'info').then(i => { demo.hidden = !i.demo; }).catch(() => {});
}
function showJoin(g) {
  document.title = g.name;
  const err = h('p', { className: 'error', role: 'alert' });
  app.replaceChildren(h('main', { className: 'start' },
    fairPanel(g.name, `Du bist eingeladen. ${g.count === 1 ? 'Eine Person ist' : `${g.count} Personen sind`} schon dabei.`),
    h('div', { className: 'side' }, h('form', { onsubmit: e => { e.preventDefault(); guarded(e.submitter, err, async () => { await call('POST', `g/${code}/join`, { name: $('#jname').value }); await refresh(); toast('Willkommen in der Gruppe!'); }); } },
      h('h2', {}, 'Mitmachen'), nameField('jname', 'Dein Name', 'So sehen dich die anderen in der Rangliste.', 30, 'name'), err,
      h('button', { className: 'go' }, 'Der Gruppe beitreten'),
      h('p', { className: 'hint' }, 'Alle in der Gruppe sehen deine Einträge und Screenshots. Schneide den Kartenausschnitt weg, wenn du deinen Wohnort nicht zeigen möchtest.'),
      !LOCAL && h('p', { className: 'hint' }, 'Schon Mitglied auf einem anderen Gerät? Öffne dort „Mein Zugang“ und schick dir den persönlichen Link.')))));
}

// ---------- Gruppe ----------
const code = LOCAL ? location.hash.match(/^#g-([a-z0-9]+)$/)?.[1] : location.pathname.match(/^\/g\/([a-z0-9]+)/)?.[1];
let state = null, last = '', person = null, shown = 15;
const view = { period: 'woche', metric: 'punkte', sport: 'alle' };
try { Object.assign(view, JSON.parse(localStorage.getItem('ansicht') || '{}')); } catch { /* Standardansicht */ }
if (view.sport !== 'alle' && !SPORTS[view.sport]) view.sport = 'alle';

async function refresh() {
  const s = await call('GET', 'g/' + code), key = JSON.stringify(s) + isoDate(new Date());
  if (key === last) return;
  last = key;
  if (!s.joined) { state = null; document.body.classList.remove('ingroup'); return showJoin(s); }
  state = s; remember(code, s.name); render();
}
const imgSrc = a => a.src || `/api/g/${code}/img/${a.img}`;
const unit = () => (view.metric === 'km' ? 'km' : 'Punkte');
const fmtVal = v => nf(v, 1);
const dateText = d => {
  const today = new Date(), y = new Date(); y.setDate(y.getDate() - 1);
  if (d === isoDate(today)) return 'Heute';
  if (d === isoDate(y)) return 'Gestern';
  const [a, b, c] = d.split('-').map(Number);
  return new Date(a, b - 1, c).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long', year: a === today.getFullYear() ? undefined : 'numeric' });
};
const duration = m => (m >= 60 ? `${Math.floor(m / 60)} Std ${m % 60 ? `${m % 60} Min` : ''}`.trim() : `${m} Min`);
const dist = (sport, km) => (sport === 'schwimmen' && km < 10 ? `${nf(km * 1000, 0)} m` : `${nf(km, 2)} km`);

function render() {
  document.title = state.name; document.body.classList.add('ingroup');
  const focus = document.activeElement?.id, openTable = $('#table')?.open;
  if (person && !state.members.some(m => m.id === person)) person = null;
  app.replaceChildren(
    h('header', { className: 'band top' },
      h('div', {}, h('a', { href: HOME }, 'Alle Gruppen'), h('h1', {}, state.name)),
      h('div', { className: 'row' },
        h('button', { type: 'button', id: 'b-invite', onclick: inviteDialog }, 'Einladen'),
        h('button', { type: 'button', id: 'b-access', onclick: accessDialog }, LOCAL ? 'Person wechseln' : 'Mein Zugang'),
        state.me.admin && h('button', { type: 'button', id: 'b-admin', onclick: adminDialog }, 'Verwalten'),
        h('button', { type: 'button', id: 'b-add', className: 'go', onclick: () => activityDialog() }, 'Aktivität eintragen'))),
    LOCAL && h('div', { className: 'band slim' }, localNote()),
    h('main', {}, board(openTable), feed(), explain()),
    h('button', { type: 'button', id: 'b-fab', className: 'go fab', onclick: () => activityDialog() }, 'Aktivität eintragen'));
  if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
}
function set(k, v) { view[k] = v; try { localStorage.setItem('ansicht', JSON.stringify(view)); } catch { /* egal */ } render(); }
const seg = (k, label, opts) => h('div', { className: 'seg', role: 'group', 'aria-label': label }, opts.map(([v, t]) => h('button', { type: 'button', id: `f-${v}`, 'aria-pressed': String(view[k] === v), onclick: () => set(k, v) }, t)));

function headline(list) {
  const act = list.filter(r => r.value > 0);
  if (!act.length) return { woche: 'Diese Woche ist noch alles offen', monat: 'Diesen Monat ist noch alles offen' }[view.period] || 'Noch ist alles offen';
  const top = act.filter(r => r.rank === 1);
  if (top.length > 1) return `Gleichstand an der Spitze: ${top.map(r => r.member.name).join(' und ')}`;
  if (act.length === 1) return `${top[0].member.name} liegt vorne`;
  return `${top[0].member.name} führt mit ${fmtVal(top[0].value - act[1].value)} ${view.metric === 'km' ? 'km' : 'Punkten'} Vorsprung`;
}
function board(openTable) {
  const list = ranking(state, view), max = list[0]?.value || 0, keys = view.sport === 'alle' ? SPORT_KEYS : [view.sport];
  const part = (r, k) => (view.metric === 'km' ? r.sports[k].km : r.sports[k].points);
  const sum = list.reduce((s, r) => s + r.value, 0);
  return h('section', { className: 'band track' },
    h('h2', {}, headline(list)),
    h('div', { className: 'filters' },
      seg('period', 'Zeitraum', [['woche', 'Woche'], ['monat', 'Monat'], ['gesamt', 'Gesamt']]),
      seg('metric', 'Wertung', [['punkte', 'Punkte'], ['km', 'Kilometer']]),
      h('select', { id: 'f-sport', 'aria-label': 'Sportart', onchange: e => set('sport', e.target.value) }, [['alle', 'Alle Sportarten'], ...SPORT_KEYS.map(k => [k, SPORTS[k].name])].map(([v, t]) => h('option', { value: v, selected: view.sport === v }, t)))),
    h('div', { className: 'legend' }, keys.map(k => h('span', {}, dot(k), SPORTS[k].name))),
    h('ol', { className: 'lanes' }, list.map(r => h('li', {}, h('button', { type: 'button', id: 'm-' + r.member.id, 'aria-pressed': String(person === r.member.id), title: `Einträge von ${r.member.name} zeigen`, onclick: () => { person = person === r.member.id ? null : r.member.id; shown = 15; render(); if (person) $('#feed').scrollIntoView({ block: 'start' }); } },
      h('span', { className: 'pos' }, r.value > 0 ? r.rank : '–'),
      h('span', {}, h('span', { className: 'who' }, h('b', {}, r.member.name + (r.member.id === state.me.id && !/^du\b/i.test(r.member.name) ? ' (du)' : '')),
        h('small', {}, keys.filter(k => r.sports[k].km > 0).map(k => `${SPORTS[k].name} ${dist(k, r.sports[k].km)}`).join(', ') || 'noch nichts gewertet')),
      h('span', { className: 'bar' }, max > 0 && keys.filter(k => part(r, k) > 0).map(k => h('i', { title: `${SPORTS[k].name}: ${fmtVal(part(r, k))} ${unit()}`, style: { width: (part(r, k) / max) * 100 + '%', background: `var(--${k})` } })))),
      h('span', { className: 'val' }, fmtVal(r.value), h('small', {}, unit())))))),
    h('p', { className: 'soft', style: { marginTop: '14px' } }, sum > 0 ? `Zusammen habt ihr ${fmtVal(sum)} ${unit()} geschafft.` : 'Tragt eure erste Aktivität ein, dann geht es hier los.'),
    h('details', { id: 'table', open: !!openTable }, h('summary', {}, 'Kilometer je Sportart als Tabelle'),
      h('div', { className: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Name'), keys.map(k => h('th', {}, SPORTS[k].name)), h('th', {}, 'Punkte'))),
        h('tbody', {}, list.map(r => h('tr', {}, h('td', {}, r.member.name), keys.map(k => h('td', {}, nf(r.sports[k].km, 2))), h('td', {}, nf(r.points)))))))));
}
function feed() {
  const who = Object.fromEntries(state.members.map(m => [m.id, m.name]));
  const items = state.activities.filter(a => !person || a.member === person);
  return h('section', { className: 'band', id: 'feed' },
    h('div', { className: 'head' }, h('h2', {}, person ? `Einträge von ${who[person]}` : 'Letzte Einträge'), person && h('button', { type: 'button', id: 'b-all', onclick: () => { person = null; render(); } }, 'Alle zeigen')),
    items.length === 0 ? h('div', { className: 'empty' }, h('p', {}, person ? 'Hier gibt es noch keinen Eintrag.' : 'Noch keine Einträge. Trag deine erste Aktivität ein oder lade jemanden ein.'))
      : h('ul', { className: 'feed' }, items.slice(0, shown).map(a => {
        const mine = a.member === state.me.id, src = imgSrc(a), title = `${SPORTS[a.sport].name}, ${dist(a.sport, a.km)}`, v = speed(a);
        return h('li', { className: a.counted ? '' : 'off' },
          h('button', { type: 'button', id: 't-' + a.id, className: 'thumb', 'aria-label': `Screenshot von ${who[a.member]} ansehen`, onclick: () => openDialog(`${who[a.member]}: ${title}`, h('img', { className: 'full', src, alt: `Screenshot zu ${title}` })) }, h('img', { src, alt: '', loading: 'lazy' })),
          h('div', {}, h('div', { className: 'what' }, icon(a.sport), title),
            h('p', {}, `${who[a.member]}, ${dateText(a.date)}`),
            a.minutes && h('p', { className: 'soft' }, `${duration(a.minutes)}, im Schnitt ${nf(v)} km/h`),
            a.note && h('p', { className: 'note' }, a.note),
            !a.counted ? h('span', { className: 'tag' }, 'Von der Leitung nicht gewertet') : suspicious(a) && h('span', { className: 'tag' }, 'Ungewöhnlich schnell, bitte prüfen')),
          h('p', { className: 'pts' }, nf(pointsFor(a.sport, a.km, state.factors)), h('small', {}, 'Punkte')),
          (mine || state.me.admin) && h('div', { className: 'row acts' },
            mine && h('button', { type: 'button', id: 'e-' + a.id, className: 'plain', onclick: () => activityDialog(a) }, 'Bearbeiten'),
            state.me.admin && h('button', { type: 'button', id: 'c-' + a.id, className: 'plain', onclick: e => guarded(e.target, null, async () => { await call('POST', `g/${code}/activities/${a.id}/counted`, { counted: !a.counted }); await refresh(); }) }, a.counted ? 'Nicht werten' : 'Wieder werten'),
            h('button', { type: 'button', id: 'd-' + a.id, className: 'plain danger', onclick: () => ask('Eintrag löschen?', `${title} von ${who[a.member]} und der Screenshot werden endgültig gelöscht.`, 'Eintrag löschen', () => call('DELETE', `g/${code}/activities/${a.id}`)) }, 'Löschen')));
      })),
    items.length > shown && h('button', { type: 'button', id: 'b-more', onclick: () => { shown += 15; render(); } }, 'Weitere Einträge zeigen'));
}
function explain() {
  const f = state.factors;
  return h('section', { className: 'band explain' }, h('h2', {}, 'So werden Punkte berechnet'),
    h('p', {}, 'Punkte = Kilometer mal Wert der Sportart. Die Standardwerte sind so gewählt, dass eine Stunde im normalen Hobbytempo überall ähnlich viel bringt. Schwimmen zählt pro Kilometer am meisten, weil ein Kilometer im Wasser viel länger dauert und mehr Kraft kostet.'),
    h('div', { className: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Sportart'), h('th', {}, 'Punkte pro km'), h('th', {}, '1 Stunde Hobbytempo'))),
      h('tbody', {}, [...SPORT_KEYS].sort((a, b) => f[b] - f[a]).map(k => h('tr', {}, h('td', {}, h('div', { className: 'what' }, icon(k), SPORTS[k].name)), h('td', {}, nf(f[k], 2)), h('td', {}, `${nf(SPORTS[k].hobby)} km = ${nf(SPORTS[k].hobby * f[k], 0)} Punkte`)))))),
    h('p', { className: 'soft' }, 'Es sind Richtwerte: Höhenmeter, Wind, Alter und Gewicht fließen nicht ein.'));
}

// ---------- Dialoge ----------
function inviteDialog() {
  if (LOCAL) return openDialog('Teilnehmer einladen',
    h('p', {}, 'In dieser Testversion geht das noch nicht: Es gibt keinen gemeinsamen Speicher, deshalb würde ein Einladungslink bei anderen ins Leere führen.'),
    h('p', {}, 'So siehst du trotzdem, wie es für Teilnehmer aussieht: Tritt der Gruppe hier im Browser als weitere Person bei.'),
    h('button', { type: 'button', className: 'go', onclick: e => guarded(e.target, null, newPerson) }, 'Als neue Person beitreten'));
  const link = `${state.lan || location.origin}/g/${code}`;
  openDialog('Teilnehmer einladen', h('p', {}, 'Schick diesen Link an alle, die mitmachen sollen. Sie geben nur ihren Namen ein und sind dabei.'),
    copyField('invite', 'Einladungslink', link, state.lan ? 'Die App läuft gerade nur auf deinem Computer. Der Link funktioniert deshalb nur auf Geräten im gleichen WLAN und solange die App läuft.' : null),
    navigator.share && h('button', { type: 'button', className: 'go', onclick: () => navigator.share({ title: state.name, text: `Mach mit in der Sportgruppe „${state.name}“:`, url: link }).catch(() => {}) }, 'Link teilen'));
}
async function newPerson() { await call('POST', `g/${code}/logout`); dialog.close(); await refresh(); }
function accessDialog() {
  if (LOCAL) return openDialog('Person wechseln', h('p', {}, `Du bist gerade ${state.me.name}. Zum Testen kannst du in jede Rolle schlüpfen.`),
    h('ul', { className: 'people' }, state.members.map(m => h('li', {}, m.name + (m.admin ? ', Leitung' : ''), m.id === state.me.id ? h('span', { className: 'soft' }, 'Aktiv')
      : h('button', { type: 'button', className: 'plain', onclick: e => guarded(e.target, null, async () => { await call('POST', `g/${code}/login`, { token: m.id }); dialog.close(); await refresh(); toast(`Du bist jetzt ${m.name}.`); }) }, 'Wechseln')))),
    h('button', { type: 'button', onclick: e => guarded(e.target, null, newPerson) }, 'Als neue Person beitreten'));
  openDialog('Mein Zugang', h('p', {}, `Du bist als ${state.me.name} angemeldet. Mit deinem persönlichen Link meldest du dich auf einem anderen Gerät an. Bewahre ihn auf: Ohne ihn kommst du nicht mehr in deinen Zugang, wenn dieser Browser seine Daten verliert.`),
    copyField('mylink', 'Persönlicher Link', `${state.lan || location.origin}/g/${code}#ich=${state.me.token}`, 'Nur für dich. Wer ihn hat, kann in deinem Namen eintragen.'),
    h('button', { type: 'button', className: 'danger', onclick: () => ask('Auf diesem Gerät abmelden?', 'Danach brauchst du deinen persönlichen Link, um wieder hineinzukommen. Hast du ihn gespeichert?', 'Abmelden', async () => { await call('POST', `g/${code}/logout`); remember(code, null); }) }, 'Auf diesem Gerät abmelden'));
}
function adminDialog() {
  const err = h('p', { className: 'error', role: 'alert' });
  openDialog('Gruppe verwalten',
    h('form', { noValidate: true, onsubmit: e => { e.preventDefault(); guarded(e.submitter, err, async () => {
      const factors = Object.fromEntries(SPORT_KEYS.map(k => [k, parseNumber($('#w-' + k).value)]));
      await call('PATCH', 'g/' + code, { name: $('#a-name').value, factors }); dialog.close(); await refresh(); toast('Gespeichert.'); }); } },
      h('div', { className: 'field' }, h('label', { htmlFor: 'a-name' }, 'Name der Gruppe'), h('input', { id: 'a-name', maxLength: 60, value: state.name })),
      h('fieldset', {}, h('legend', {}, 'Punkte pro Kilometer'), h('p', { className: 'hint', style: { marginBottom: '10px' } }, 'Änderungen gelten sofort, auch für alle bisherigen Einträge.'),
        h('div', { className: 'two' }, SPORT_KEYS.map(k => h('div', { className: 'field' }, h('label', { htmlFor: 'w-' + k }, SPORTS[k].name), h('input', { id: 'w-' + k, inputMode: 'decimal', value: nf(state.factors[k], 2).replace(/\./g, '') }))))),
      err, h('button', { className: 'go' }, 'Speichern')),
    h('section', {}, h('h3', { style: { marginBottom: '8px' } }, 'Teilnehmer'), h('ul', { className: 'people' }, state.members.map(m => h('li', {}, m.name, m.admin ? h('span', { className: 'soft' }, 'Leitung')
      : h('button', { type: 'button', className: 'plain danger', onclick: () => ask(`${m.name} entfernen?`, 'Alle Einträge und Screenshots dieser Person werden endgültig gelöscht.', 'Entfernen', () => call('DELETE', `g/${code}/members/${m.id}`)) }, 'Entfernen'))))));
}

async function prepareImage(file) {
  if (/^image\/(jpeg|png|webp|gif)$/.test(file.type) && file.size < 4e6) return file;
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { throw new Error('Diese Datei lässt sich nicht als Bild lesen. Bitte einen Screenshot als JPG oder PNG anhängen.'); }
  const s = Math.min(1, 2200 / Math.max(bmp.width, bmp.height)), c = h('canvas', { width: Math.round(bmp.width * s), height: Math.round(bmp.height * s) });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('Das Bild konnte nicht verkleinert werden.'))), 'image/jpeg', 0.86));
}
function activityDialog(old) {
  let file = null, sport = old?.sport || null;
  const swim = () => sport === 'schwimmen';
  const err = h('p', { className: 'error', role: 'alert' }), out = h('b', {}, '–'), how = h('span', {});
  const distLabel = h('label', { htmlFor: 'x-dist' }), distIn = h('input', { id: 'x-dist', inputMode: 'decimal', autocomplete: 'off', oninput: () => update() });
  const hh = h('input', { id: 'x-h', inputMode: 'numeric', autocomplete: 'off', placeholder: 'Std', 'aria-label': 'Stunden', value: old?.minutes ? String(Math.floor(old.minutes / 60)) : '' });
  const mm = h('input', { id: 'x-m', inputMode: 'numeric', autocomplete: 'off', placeholder: 'Min', 'aria-label': 'Minuten', value: old?.minutes ? String(old.minutes % 60) : '' });
  const date = h('input', { id: 'x-date', type: 'date', max: isoDate(new Date()), value: old?.date || isoDate(new Date()) });
  const note = h('input', { id: 'x-note', maxLength: 200, value: old?.note || '', autocomplete: 'off' });
  const preview = h('img', { alt: 'Vorschau deines Screenshots', hidden: !old, src: old ? imgSrc(old) : undefined });
  const pick = f => { if (!f) return; file = f; err.textContent = ''; if (preview.src.startsWith('blob:')) URL.revokeObjectURL(preview.src); preview.src = URL.createObjectURL(f); preview.hidden = false; };
  preview.addEventListener('error', () => { preview.hidden = true; });
  const input = h('input', { id: 'x-file', type: 'file', accept: 'image/*', onchange: e => pick(e.target.files[0]) });
  const drop = h('div', { className: 'drop', ondragover: e => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
    ondrop: e => { e.preventDefault(); drop.classList.remove('over'); pick(e.dataTransfer.files[0]); } }, preview, input,
    h('p', { className: 'hint' }, 'Zum Beispiel aus Strava, Garmin, Komoot oder von deiner Uhr. Alle in der Gruppe können das Bild sehen.'));
  const km = () => { const n = parseNumber(distIn.value, swim()); return swim() ? n / 1000 : n; };
  function update() {
    distLabel.textContent = swim() ? 'Strecke (Meter)' : 'Strecke (km)';
    distIn.placeholder = swim() ? 'z. B. 1000' : 'z. B. 7,5';
    const k = km(), ok = sport && k > 0;
    out.textContent = ok ? `${nf(pointsFor(sport, k, state.factors))} Punkte` : '–';
    how.textContent = ok ? `${nf(k, 3)} km × ${nf(state.factors[sport], 2)}` : 'Sportart und Strecke wählen';
  }
  if (old) distIn.value = String(swim() ? Math.round(old.km * 1000) : old.km).replace('.', ',');
  const form = h('form', { noValidate: true, onsubmit: e => { e.preventDefault(); guarded(e.submitter, err, async () => {
    if (!sport) throw new Error('Bitte eine Sportart wählen.');
    if (!(km() > 0)) throw new Error('Bitte die Strecke als Zahl eingeben.');
    const a = hh.value.trim() || '0', b = mm.value.trim() || '0';
    if (!/^\d+$/.test(a) || !/^\d+$/.test(b)) throw new Error('Bitte die Dauer in ganzen Stunden und Minuten angeben.');
    if (!date.value) throw new Error('Bitte ein Datum wählen.');
    if (!file && !old) throw new Error('Bitte einen Screenshot als Nachweis anhängen.');
    const fd = new FormData(), min = Number(a) * 60 + Number(b);
    fd.set('sport', sport); fd.set('km', String(km())); fd.set('date', date.value); fd.set('note', note.value);
    if (min) fd.set('minutes', String(min));
    if (file) fd.set('file', await prepareImage(file), 'screenshot');
    const pts = nf(pointsFor(sport, km(), state.factors));
    await call('POST', `g/${code}/activities${old ? '/' + old.id : ''}`, fd);
    dialog.close(); await refresh(); toast(old ? 'Eintrag geändert.' : `Eingetragen: ${pts} Punkte!`); }); } },
    h('fieldset', {}, h('legend', {}, 'Sportart'), h('div', { className: 'sports' }, SPORT_KEYS.map(k => h('label', {}, h('input', { type: 'radio', name: 'sport', id: 'x-' + k, value: k, checked: sport === k, onchange: () => { if (swim() !== (k === 'schwimmen')) distIn.value = ''; sport = k; update(); } }), icon(k), SPORTS[k].name)))),
    h('div', { className: 'two' }, h('div', { className: 'field' }, distLabel, distIn), h('div', { className: 'field' }, h('label', { htmlFor: 'x-h' }, 'Dauer (freiwillig)'), h('div', { className: 'two', style: { gap: '8px' } }, hh, mm))),
    h('div', { className: 'two' }, h('div', { className: 'field' }, h('label', { htmlFor: 'x-date' }, 'Datum'), date), h('div', { className: 'field' }, h('label', { htmlFor: 'x-note' }, 'Notiz (freiwillig)'), note)),
    h('div', { className: 'field' }, h('label', { htmlFor: 'x-file' }, old ? 'Screenshot (nur bei Bedarf ersetzen)' : 'Screenshot als Nachweis'), drop),
    h('div', { className: 'calc', 'aria-live': 'polite' }, how, out), err,
    h('button', { className: 'go' }, old ? 'Änderungen speichern' : 'Eintragen'));
  update();
  openDialog(old ? 'Eintrag bearbeiten' : 'Aktivität eintragen', form);
}

// ---------- Start ----------
async function start() {
  if (!code) return showHome();
  const token = location.hash.match(/^#ich=([\w-]+)$/)?.[1];
  let bad = null;
  if (token) {
    history.replaceState(null, '', location.pathname);
    try { await call('POST', `g/${code}/login`, { token }); } catch (e) { bad = e; }
  }
  try { await refresh(); if (bad) toast(bad.message); }
  catch (e) {
    if (e.status === 404) remember(code, null);
    app.replaceChildren(h('main', { className: 'band empty' }, h('h1', {}, e.status === 404 ? 'Gruppe nicht gefunden' : 'Das hat nicht geklappt'), h('p', {}, e.message), h('a', { href: HOME }, 'Zur Startseite')));
    if (e.status === 404) return;
  }
  const poll = () => { if (!document.hidden) refresh().catch(() => {}); };
  setInterval(poll, 8000); document.addEventListener('visibilitychange', poll);
}
window.addEventListener('hashchange', () => { if (LOCAL || location.hash.startsWith('#ich=')) location.reload(); });
start();
