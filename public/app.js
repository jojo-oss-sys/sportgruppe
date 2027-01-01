// Sportgruppe: Ansichten der App. Formulare und Verwaltung liegen in forms.js.
import { DEFAULT_SPORTS, ranking, pointsFor, speed, suspicious, isoDate, parseDate, weekStart, addDays, streak, weekly, records, round } from './scoring.js';
import { $, h, svg, icon, logo, trackArt, avatar, nf, call, toast, guarded, openDialog, closeDialog, ask, field, dateText, shortDate, duration, dist, saved, remember } from './ui.js';
import { activityDialog, inviteDialog, accessDialog, goalDialog, adminView } from './forms.js';

const app = $('#app');
const code = location.pathname.match(/^\/g\/([a-z0-9]+)/)?.[1];
const TABS = ['start', 'rangliste', 'eintraege', 'statistik', 'verwalten'];
const PERIOD = { woche: 'diese Woche', monat: 'diesen Monat', gesamt: 'insgesamt' };
const ctx = { code, state: null, refresh, render }; // teilt den Stand mit forms.js
const view = { period: 'woche', metric: 'punkte', sport: 'alle', person: '', feedSport: '', check: '', shown: 12 };
try { const v = JSON.parse(localStorage.getItem('ansicht') || '{}'); if (PERIOD[v.period]) view.period = v.period; if (v.metric === 'km') view.metric = 'km'; } catch { /* Standardansicht */ }

const S = () => ctx.state;
const sportOf = id => S().sports.find(s => s.id === id);
const memberOf = id => S().members.find(m => m.id === id);
const pts = a => { const s = sportOf(a.sport); return s ? pointsFor(a.km, s.weight) : 0; };
const col = s => `var(--s${s.slot})`;
const isMe = m => m.id === S().me.id;
const label = m => m.name + (isMe(m) && !/^du\b/i.test(m.name) ? ' (du)' : '');
const unit = () => (view.metric === 'km' ? 'km' : 'Punkte');
const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);
const dot = k => h('i', { className: 'dot', style: { background: col(k) } });
const sic = k => h('span', { className: 'sic', style: { '--c': col(k) } }, icon(k.icon));
const legend = keys => keys.length > 0 && h('div', { className: 'legend' }, keys.map(k => h('span', {}, dot(k), k.name)));
const fig = (n, text) => h('div', {}, h('span', { className: 'n' }, n), text);
const tab = () => { const t = location.hash.slice(1); return TABS.includes(t) && (t !== 'verwalten' || S().me.admin) ? t : 'start'; };

function set(k, v) {
  view[k] = v;
  try { localStorage.setItem('ansicht', JSON.stringify({ period: view.period, metric: view.metric })); } catch { /* egal */ }
  render();
}
const seg = (k, text, opts) => h('div', { className: 'seg', role: 'group', 'aria-label': text },
  opts.map(([v, t]) => h('button', { type: 'button', id: `f-${v}`, 'aria-pressed': String(view[k] === v), onclick: () => set(k, v) }, t)));
const select = (id, text, opts, value, on) => h('select', { id, 'aria-label': text, onchange: e => on(e.target.value) },
  opts.map(([v, t]) => h('option', { value: v, selected: value === v }, t)));

// ---------- Start und Beitritt ----------
function intro(title, text, extra) {
  return h('section', { className: 'intro' }, trackArt(), h('h1', {}, title), h('p', {}, text), extra);
}
function showHome() {
  document.title = 'Sportgruppe';
  const err = h('p', { className: 'error', role: 'alert' }), list = saved(), max = Math.max(...DEFAULT_SPORTS.map(s => s.weight));
  const go = (btn, what, body) => guarded(btn, err, async () => { location.href = '/g/' + (await call('POST', what, body)).code; });
  app.replaceChildren(h('main', { className: 'start' },
    intro('Sportgruppe', 'Sammelt zusammen Kilometer. Jede Sportart zählt nach ihrer Anstrengung, und die Rangliste zeigt jederzeit, wer vorne liegt.',
      h('div', {}, h('p', { style: { marginBottom: '14px' } }, 'So viel zählt ein Kilometer:'),
        h('ul', { className: 'weights' }, [...DEFAULT_SPORTS].sort((a, b) => b.weight - a.weight).map(s =>
          h('li', {}, icon(s.icon), s.name, h('i', { style: { width: (s.weight / max) * 100 + '%' } }), h('small', {}, `${nf(s.weight, 2)} ${s.weight === 1 ? 'Punkt' : 'Punkte'}`)))))),
    h('div', { className: 'side' },
      list.length > 0 && h('section', {}, h('h2', {}, 'Deine Gruppen'), h('ul', { className: 'groups' }, list.map(g => h('li', {}, h('a', { href: '/g/' + g.code }, g.name, icon('pfeil')))))),
      h('form', { onsubmit: e => { e.preventDefault(); go(e.submitter, 'groups', { name: $('#gname').value, person: $('#pname').value }); } },
        h('h2', {}, 'Neue Gruppe erstellen'),
        field('gname', 'Name der Gruppe', h('input', { maxLength: 60, required: true, autocomplete: 'off' })),
        field('pname', 'Dein Name', h('input', { maxLength: 30, required: true, autocomplete: 'name' }), 'So stehst du in der Rangliste. Du leitest die Gruppe und legst Sportarten und Gewichtung fest.'),
        err, h('button', { className: 'btn primary' }, 'Gruppe erstellen')),
      h('div', {}, h('button', { type: 'button', id: 'b-demo', className: 'btn', onclick: e => go(e.currentTarget, 'demo') }, 'Beispielgruppe ansehen'),
        h('p', { className: 'hint', style: { marginTop: '8px' } }, 'Mit erfundenen Teilnehmern und Einträgen, zum Ausprobieren.')))));
}
function showJoin(g) {
  document.title = g.name;
  const err = h('p', { className: 'error', role: 'alert' });
  app.replaceChildren(h('main', { className: 'start' },
    intro(g.name, `Du bist eingeladen. ${g.count === 1 ? 'Eine Person ist' : `${g.count} Personen sind`} schon dabei.`,
      h('ol', { className: 'steps' }, h('li', {}, 'Namen eingeben und beitreten'), h('li', {}, 'Aktivität mit Screenshot eintragen'), h('li', {}, 'Punkte sammeln und in der Rangliste aufsteigen'))),
    h('div', { className: 'side' }, g.open
      ? h('form', { onsubmit: e => { e.preventDefault(); guarded(e.submitter, err, async () => { await call('POST', `g/${code}/join`, { name: $('#jname').value }); await refresh(); toast('Willkommen in der Gruppe!'); }); } },
        h('h2', {}, 'Mitmachen'),
        field('jname', 'Dein Name', h('input', { maxLength: 30, required: true, autocomplete: 'name' }), 'So sehen dich die anderen in der Rangliste.'),
        err, h('button', { className: 'btn primary' }, 'Der Gruppe beitreten'),
        h('p', { className: 'hint' }, 'Alle in der Gruppe sehen deine Einträge und Screenshots. Schneide den Kartenausschnitt weg, wenn du deinen Wohnort nicht zeigen möchtest.'),
        h('p', { className: 'hint' }, 'Schon Mitglied auf einem anderen Gerät? Öffne dort „Mein Zugang“ und schick dir den persönlichen Link.'))
      : h('section', {}, h('h2', {}, 'Beitritt geschlossen'), h('p', { style: { marginTop: '10px' } }, 'Die Gruppe nimmt gerade keine neuen Teilnehmer auf. Frag die Leitung, ob sie den Beitritt wieder öffnet.'),
        h('p', { className: 'hint', style: { marginTop: '10px' } }, 'Schon Mitglied? Öffne deinen persönlichen Link.')))));
}

// ---------- Gerüst der Gruppe ----------
let screen = '', day = isoDate(new Date());
async function refresh() {
  const s = await call('GET', `g/${code}${ctx.state ? `?v=${ctx.state.version}` : ''}`);
  if (s.same) { if (day !== isoDate(new Date())) { day = isoDate(new Date()); render(); } return; }
  if (!s.joined) {
    ctx.state = null; document.body.className = '';
    if (screen !== 'join' + s.open) { screen = 'join' + s.open; if ($('#dialog').open) closeDialog(); showJoin(s); }
    return;
  }
  ctx.state = s; screen = 'group'; remember(code, s.name); render();
}
function render() {
  const s = S(), t = tab(), focus = document.activeElement?.id, open = [...document.querySelectorAll('details[open][id]')].map(d => d.id);
  if (view.sport !== 'alle' && !sportOf(view.sport)) view.sport = 'alle';
  if (view.feedSport && !sportOf(view.feedSport)) view.feedSport = '';
  if (view.person && !memberOf(view.person)) view.person = '';
  document.title = s.name; document.body.className = 'ingroup';
  const content = { start: overview, rangliste: board, eintraege: feed, statistik: stats, verwalten: () => adminView(ctx) }[t]();
  app.replaceChildren(header(t), h('main', {}, content), dock(t));
  open.forEach(id => { const d = document.getElementById(id); if (d) d.open = true; });
  if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
}
const NAV = [['start', 'Übersicht', 'home'], ['rangliste', 'Rangliste', 'pokal'], ['eintraege', 'Einträge', 'liste'], ['statistik', 'Statistik', 'chart']];
function header(t) {
  const tool = (id, text, ic, on) => h('button', { type: 'button', id, className: 'tool', title: text, 'aria-label': text, onclick: on }, icon(ic));
  return h('header', { className: 'top' }, h('div', { className: 'wrap bar' },
    h('a', { className: 'logo', href: '/', title: 'Alle Gruppen', 'aria-label': 'Alle Gruppen' }, logo()),
    h('h1', { title: S().name }, S().name),
    h('nav', { className: 'tabs', 'aria-label': 'Bereiche' }, NAV.map(([id, text]) => h('a', { href: '#' + id, 'aria-current': t === id ? 'page' : undefined }, text))),
    h('div', { className: 'tools' },
      tool('b-invite', 'Einladen', 'einladen', () => inviteDialog(ctx)),
      tool('b-access', 'Mein Zugang', 'schluessel', () => accessDialog(ctx)),
      S().me.admin && h('a', { id: 'b-admin', className: 'tool', href: '#verwalten', title: 'Verwalten', 'aria-label': 'Verwalten', 'aria-current': t === 'verwalten' ? 'page' : undefined }, icon('zahnrad')),
      h('button', { type: 'button', id: 'b-add', className: 'btn light add', onclick: () => activityDialog(ctx) }, icon('plus'), 'Eintragen'))));
}
function dock(t) {
  const a = ([id, text, ic]) => h('a', { href: '#' + id, 'aria-current': t === id ? 'page' : undefined }, icon(ic), text);
  return h('nav', { className: 'dock', 'aria-label': 'Bereiche' }, a(NAV[0]), a(NAV[1]),
    h('button', { type: 'button', id: 'b-fab', className: 'fab', title: 'Aktivität eintragen', 'aria-label': 'Aktivität eintragen', onclick: () => activityDialog(ctx) }, icon('plus')),
    a(NAV[2]), a(NAV[3]));
}

// ---------- Übersicht ----------
function headline(list, word = 'Punkten') {
  const act = list.filter(r => r.value > 0);
  if (!act.length) return { woche: 'Diese Woche ist noch alles offen', monat: 'Diesen Monat ist noch alles offen' }[view.period] || 'Noch ist alles offen';
  const top = act.filter(r => r.rank === 1);
  if (top.length > 1) return `Gleichstand an der Spitze: ${top.map(r => r.member.name).join(' und ')}`;
  if (act.length === 1) return `${top[0].member.name} liegt vorne`;
  return `${top[0].member.name} führt mit ${nf(round(top[0].value - act[1].value, 1))} ${word} Vorsprung`;
}
const periods = () => seg('period', 'Zeitraum', [['woche', 'Woche'], ['monat', 'Monat'], ['gesamt', 'Gesamt']]);
function overview() {
  const list = ranking(S(), { period: view.period }), top = list.filter(r => r.value > 0).slice(0, 3);
  return [
    h('section', { className: 'hero' }, trackArt(), h('div', { className: 'wrap' },
      h('div', { className: 'lead' }, periods(), h('h2', {}, headline(list))),
      top.length ? h('ol', { className: 'podium' }, top.map((r, i) => h('li', { className: 'p' + (i + 1) },
        h('button', { type: 'button', id: 'p-' + r.member.id, className: 'pbtn', title: `Profil von ${r.member.name}`, onclick: () => profile(r.member) },
          avatar(r.member, 'l'), h('b', {}, label(r.member)), h('span', { className: 'pv' }, nf(r.value), ' ', h('small', {}, 'Punkte'))),
        h('div', { className: 'step', 'aria-hidden': 'true' }, r.rank))))
        : h('div', { className: 'blank' }, h('p', {}, 'Trag die erste Aktivität ein, dann füllt sich das Treppchen.'),
          h('button', { type: 'button', id: 'b-first', className: 'btn light', onclick: () => activityDialog(ctx) }, 'Aktivität eintragen')))),
    h('div', { className: 'wrap grid' }, meCard(list), goalCard(), groupCard(list)),
    recent(),
  ];
}
function meCard(list) {
  const s = S(), i = list.findIndex(r => isMe(r.member)), me = list[i], n = streak(s.me.id, s.activities);
  const ahead = list.slice(0, i).reverse().find(r => r.value > me.value), behind = list.slice(i + 1).find(r => r.value > 0 && r.value < me.value);
  const gap = r => h('b', {}, `${nf(round(Math.abs(r.value - me.value), 1))} Punkte`);
  const chase = !me.value ? h('p', {}, `Du hast ${PERIOD[view.period]} noch nichts eingetragen.`)
    : ahead ? [h('p', {}, 'Noch ', gap(ahead), ` bis ${ahead.member.name}`), h('span', { className: 'meter', 'aria-hidden': 'true' }, h('i', { style: { width: (me.value / ahead.value) * 100 + '%' } }))]
      : h('p', {}, behind ? ['Du liegst vorne, ', gap(behind), ` vor ${behind.member.name}.`] : 'Du liegst vorne.');
  return h('section', { className: 'card me' },
    h('h3', {}, 'Dein Stand ', h('small', {}, PERIOD[view.period])),
    h('div', { className: 'big' },
      h('span', { className: 'n' }, me.value ? me.rank + '.' : '–'), h('span', {}, 'Platz', h('small', {}, `von ${list.length}`)),
      h('span', { className: 'n' }, nf(me.value)), h('span', {}, 'Punkte', h('small', {}, `${me.count} ${me.count === 1 ? 'Eintrag' : 'Einträge'}`))),
    chase,
    h('div', { className: 'streak' }, h('div', {}, icon('flamme'), h('b', {}, n), n === 1 ? 'Woche in Folge aktiv' : 'Wochen in Folge aktiv'), calendar(s.me.id, 4)));
}
// Kästchen je Tag, je kräftiger desto mehr Punkte
function calendar(id, weeks, cls = '') {
  const today = isoDate(new Date()), first = addDays(weekStart(today), -7 * (weeks - 1)), days = new Map();
  for (const a of S().activities) if (a.member === id && a.counted && a.date >= first) days.set(a.date, (days.get(a.date) || 0) + pts(a));
  const max = Math.max(1, ...days.values());
  return h('div', { className: `cal ${cls}`.trim(), role: 'img', 'aria-label': `Aktiv an ${days.size} der letzten ${weeks * 7} Tage` },
    Array.from({ length: weeks * 7 }, (_, i) => {
      const d = addDays(first, i), p = days.get(d) || 0;
      return h('i', { className: [p && 'on' + Math.min(3, Math.ceil((p / max) * 3)), d === today && 'today', d > today && 'future'].filter(Boolean).join(' '), title: `${dateText(d)}: ${p ? nf(p) + ' Punkte' : 'kein Eintrag'}` });
    }));
}
function goalCard() {
  const s = S(), g = s.goal;
  if (!g) return h('section', { className: 'card' }, h('h3', {}, 'Gruppenziel'),
    h('p', { className: 'soft' }, s.me.admin ? 'Ein gemeinsames Ziel spornt an, zum Beispiel 1.000 Punkte bis zum Monatsende.' : 'Die Leitung hat noch kein gemeinsames Ziel festgelegt.'),
    s.me.admin && h('button', { type: 'button', id: 'b-goal', className: 'btn', onclick: () => goalDialog(ctx) }, 'Ziel festlegen'));
  const total = round(sum(ranking(s), r => r.points), 1), f = Math.min(1, total / g.points), C = 2 * Math.PI * 52;
  const days = g.date ? Math.round((parseDate(g.date) - parseDate(isoDate(new Date()))) / 864e5) : null;
  const when = f >= 1 ? 'Ziel erreicht!' : days === null ? `Es fehlen noch ${nf(round(g.points - total, 1))} Punkte.`
    : days < 0 ? `Der Zieltag war ${dateText(g.date)}.` : days === 0 ? 'Heute ist Zieltag.' : `Noch ${days} ${days === 1 ? 'Tag' : 'Tage'}, bis ${dateText(g.date)}.`;
  return h('section', { className: 'card' }, h('h3', {}, 'Gruppenziel'),
    h('div', { className: 'ringrow' },
      svg('svg', { class: 'ring', viewBox: '0 0 120 120', role: 'img', 'aria-label': `${Math.floor(f * 100)} Prozent erreicht` },
        svg('circle', { cx: 60, cy: 60, r: 52, class: 'rt' }),
        f > 0 && svg('circle', { cx: 60, cy: 60, r: 52, class: 'rv', 'stroke-dasharray': `${f * C} ${C}`, transform: 'rotate(-90 60 60)' }),
        svg('text', { x: 60, y: 69, 'text-anchor': 'middle', class: 'rn' }, `${Math.floor(f * 100)} %`)),
      h('div', {}, g.name && h('b', {}, g.name), h('p', { className: 'gn' }, h('span', { className: 'n' }, nf(total)), ` von ${nf(g.points, 0)} Punkten`),
        h('p', { className: 'soft' }, when),
        f < 1 && days > 0 && h('p', { className: 'soft' }, `Dafür braucht ihr ${nf((g.points - total) / days)} Punkte pro Tag.`))));
}
function groupCard(list) {
  const active = list.filter(r => r.count).length;
  return h('section', { className: 'card wide' }, h('h3', {}, 'Die Gruppe ', h('small', {}, PERIOD[view.period])),
    h('div', { className: 'fig four' }, fig(nf(sum(list, r => r.points)), 'Punkte'), fig(nf(sum(list, r => r.km), 0), 'Kilometer'),
      fig(sum(list, r => r.count), 'Einträge'), fig(`${active} von ${list.length}`, active === 1 ? 'war aktiv' : 'waren aktiv')));
}
function recent() {
  const items = S().activities.slice(0, 4);
  return h('section', { className: 'wrap sec' },
    h('div', { className: 'head' }, h('h2', {}, 'Letzte Einträge'), items.length > 0 && h('a', { className: 'more', href: '#eintraege' }, 'Alle Einträge', icon('pfeil'))),
    items.length ? h('ul', { className: 'feed' }, items.map(entry)) : h('p', { className: 'soft' }, 'Noch keine Einträge. Trag deine erste Aktivität ein oder lade jemanden ein.'));
}

// ---------- Einträge ----------
function entry(a) {
  const s = S(), m = memberOf(a.member), sp = sportOf(a.sport), mine = isMe(m), src = `/api/g/${code}/img/${a.img}`;
  const title = `${sp.name}, ${dist(sp, a.km)}`, clapped = a.kudos.includes(s.me.id), fans = a.kudos.map(id => memberOf(id)?.name).filter(Boolean);
  const lnk = (id, text, on, cls = '') => h('button', { type: 'button', id, className: `lnk ${cls}`.trim(), onclick: on }, text);
  return h('li', { className: 'entry card' + (a.counted ? '' : ' off') },
    h('button', { type: 'button', id: 't-' + a.id, className: 'thumb', 'aria-label': `Screenshot von ${m.name} ansehen`,
      onclick: () => openDialog(`${m.name}: ${title}`, h('img', { className: 'full', src, alt: `Screenshot zu ${title}` })) }, h('img', { src, alt: '', loading: 'lazy' })),
    h('div', { className: 'ebody' },
      h('div', { className: 'ewho' }, avatar(m, 's', mine), h('span', {}, h('b', {}, m.name), `, ${dateText(a.date)}`)),
      h('div', { className: 'chip' }, sic(sp), title),
      a.minutes && h('p', { className: 'soft' }, `${duration(a.minutes)}, im Schnitt ${nf(speed(a))} km/h`),
      a.note && h('p', { className: 'note' }, a.note),
      !a.counted ? h('span', { className: 'tag' }, 'Von der Leitung nicht gewertet') : suspicious(a, sp) && h('span', { className: 'tag' }, 'Ungewöhnlich schnell, bitte prüfen')),
    h('p', { className: 'pts' }, nf(pts(a)), h('small', {}, 'Punkte')),
    h('div', { className: 'acts' },
      h('button', { type: 'button', id: 'k-' + a.id, className: 'clap', disabled: mine, 'aria-pressed': mine ? undefined : String(clapped),
        title: fans.length ? 'Applaus von ' + fans.join(', ') : mine ? 'Noch kein Applaus' : 'Applaus geben',
        onclick: e => guarded(e.currentTarget, null, async () => { await call('POST', `g/${code}/activities/${a.id}/kudos`, { on: !clapped }); await refresh(); }) },
        icon('daumen'), a.kudos.length > 0 && h('span', {}, a.kudos.length), h('span', { className: a.kudos.length ? 'sr' : '' }, 'Applaus')),
      mine && lnk('e-' + a.id, 'Bearbeiten', () => activityDialog(ctx, a)),
      s.me.admin && lnk('c-' + a.id, a.counted ? 'Nicht werten' : 'Wieder werten', e => guarded(e.currentTarget, null, async () => { await call('POST', `g/${code}/activities/${a.id}/counted`, { counted: !a.counted }); await refresh(); }), 'quiet'),
      (mine || s.me.admin) && lnk('d-' + a.id, 'Löschen', () => ask('Eintrag löschen?', `${title} von ${m.name} und der Screenshot werden endgültig gelöscht.`, 'Eintrag löschen',
        async () => { await call('DELETE', `g/${code}/activities/${a.id}`); await refresh(); }), 'quiet')));
}
function feed() {
  const s = S(), pick = k => v => { view[k] = v; view.shown = 12; render(); };
  let items = s.activities.filter(a => (!view.person || a.member === view.person) && (!view.feedSport || a.sport === view.feedSport));
  if (view.check === 'schnell') items = items.filter(a => a.counted && suspicious(a, sportOf(a.sport)));
  if (view.check === 'aus') items = items.filter(a => !a.counted);
  return h('section', { className: 'wrap sec' }, h('h2', {}, 'Einträge'),
    h('div', { className: 'filters' },
      select('f-person', 'Person', [['', 'Alle Personen'], ...s.members.map(m => [m.id, m.name])], view.person, pick('person')),
      select('f-fsport', 'Sportart', [['', 'Alle Sportarten'], ...s.sports.map(k => [k.id, k.name])], view.feedSport, pick('feedSport')),
      s.me.admin && select('f-check', 'Prüfung', [['', 'Alle Einträge'], ['schnell', 'Ungewöhnlich schnell'], ['aus', 'Nicht gewertet']], view.check, pick('check'))),
    items.length ? h('ul', { className: 'feed' }, items.slice(0, view.shown).map(entry))
      : h('p', { className: 'soft' }, s.activities.length ? 'Dazu gibt es keine Einträge.' : 'Noch keine Einträge. Trag deine erste Aktivität ein oder lade jemanden ein.'),
    items.length > view.shown && h('div', {}, h('button', { type: 'button', id: 'b-more', className: 'btn', onclick: () => { view.shown += 12; render(); } }, 'Weitere Einträge zeigen')));
}

// ---------- Rangliste ----------
function board() {
  const s = S(), opts = { period: view.period, metric: view.metric, sport: view.sport }, list = ranking(s, opts), max = list[0]?.value || 0;
  const keys = s.sports.filter(k => (view.sport === 'alle' ? list.some(r => r.sports[k.id]) : k.id === view.sport));
  const part = (r, k) => (r.sports[k.id] ? (view.metric === 'km' ? r.sports[k.id].km : r.sports[k.id].points) : 0);
  // Platz vor Beginn dieser Woche, für die Pfeile
  const before = view.period === 'woche' ? null : new Map(ranking(s, { ...opts, before: weekStart(new Date()) }).filter(r => r.value > 0).map(r => [r.member.id, r.rank]));
  const trend = r => {
    const d = r.value > 0 && before?.has(r.member.id) ? before.get(r.member.id) - r.rank : 0;
    return d !== 0 && h('span', { className: 'trend ' + (d > 0 ? 'up' : 'down'), title: `${Math.abs(d)} ${Math.abs(d) === 1 ? 'Platz' : 'Plätze'} ${d > 0 ? 'gewonnen' : 'verloren'} seit Montag` }, icon(d > 0 ? 'hoch' : 'runter'), Math.abs(d));
  };
  return h('section', { className: 'wrap sec' },
    h('h2', {}, headline(list, view.metric === 'km' ? 'km' : 'Punkten')),
    h('div', { className: 'filters' }, periods(), seg('metric', 'Wertung', [['punkte', 'Punkte'], ['km', 'Kilometer']]),
      select('f-sport', 'Sportart', [['alle', 'Alle Sportarten'], ...s.sports.map(k => [k.id, k.name])], view.sport, v => set('sport', v))),
    h('div', { className: 'card' }, legend(keys),
      h('ol', { className: 'lanes' }, list.map(r => h('li', {}, h('button', { type: 'button', id: 'm-' + r.member.id, className: 'lane', title: `Profil von ${r.member.name}`, onclick: () => profile(r.member) },
        r.value > 0 && r.rank <= 3 ? h('span', { className: 'medal r' + r.rank }, r.rank) : h('span', { className: 'pos' }, r.value > 0 ? r.rank : '–'),
        avatar(r.member, '', isMe(r.member)),
        h('span', { className: 'who' }, h('b', {}, label(r.member)),
          h('small', {}, keys.filter(k => r.sports[k.id]).map(k => `${k.name} ${dist(k, r.sports[k.id].km)}`).join(', ') || 'noch nichts gewertet'),
          max > 0 && r.value > 0 && h('span', { className: 'sbar' }, keys.filter(k => part(r, k) > 0).map(k =>
            h('i', { title: `${k.name}: ${nf(part(r, k))} ${unit()}`, style: { width: (part(r, k) / max) * 100 + '%', background: col(k) } })))),
        h('span', { className: 'val' }, nf(r.value), h('small', {}, unit(), trend(r)))))))),
    h('details', { id: 'table' }, h('summary', {}, 'Kilometer je Sportart als Tabelle'),
      h('div', { className: 'scroll' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Name'), keys.map(k => h('th', {}, k.name)), h('th', {}, 'Punkte'))),
        h('tbody', {}, list.map(r => h('tr', {}, h('td', {}, r.member.name), keys.map(k => h('td', {}, nf(r.sports[k.id]?.km || 0, 2))), h('td', {}, nf(r.points)))))))));
}
function profile(m) {
  const s = S(), all = ranking(s), row = all.find(r => r.member.id === m.id), n = streak(m.id, s.activities);
  const parts = s.sports.filter(k => row.sports[k.id]).sort((a, b) => row.sports[b.id].points - row.sports[a.id].points);
  openDialog(m.name,
    h('div', { className: 'phead' }, avatar(m, 'l', isMe(m)), h('p', { className: 'soft' }, `${m.admin ? 'Leitung, dabei' : 'Dabei'} seit ${dateText(m.since)}`)),
    h('div', { className: 'fig four' }, fig(row.value > 0 ? row.rank + '.' : '–', 'Platz gesamt'), fig(nf(row.points), 'Punkte'), fig(nf(row.km, 0), 'Kilometer'), fig(n, n === 1 ? 'Woche in Folge' : 'Wochen in Folge')),
    parts.length > 0 && h('ul', { className: 'share', style: { marginTop: '0' } }, parts.map(k => h('li', {}, h('span', { className: 'chip' }, sic(k), k.name),
      h('span', { className: 'sv' }, h('b', {}, `${nf(row.sports[k.id].points)} Punkte`), `, ${dist(k, row.sports[k.id].km)}`),
      h('span', { className: 'meter', 'aria-hidden': 'true' }, h('i', { style: { width: (row.sports[k.id].points / row.sports[parts[0].id].points) * 100 + '%', background: col(k) } }))))),
    h('div', {}, h('h3', { style: { marginBottom: '10px' } }, 'Die letzten 12 Wochen'), calendar(m.id, 12, 'wide')),
    h('div', {}, h('button', { type: 'button', className: 'btn', onclick: () => { Object.assign(view, { person: m.id, feedSport: '', check: '', shown: 12 }); closeDialog(); if (tab() === 'eintraege') render(); else location.hash = 'eintraege'; } }, 'Einträge ansehen')));
}

// ---------- Statistik ----------
const niceMax = v => { const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 2.5, 5, 10].map(x => x * p).find(x => x >= v); };
function weekChart() {
  const s = S(), weeks = weekly(s, 8), peak = Math.max(...weeks.map(w => w.total)), keys = s.sports.filter(k => weeks.some(w => w.sports[k.id]));
  if (!peak) return h('section', { className: 'card wide' }, h('h3', {}, 'Punkte pro Woche'), h('p', { className: 'soft' }, 'In den letzten acht Wochen gibt es noch keine gewerteten Einträge.'));
  const top = niceMax(peak), tip = h('div', { className: 'tip', hidden: true }), hide = () => { tip.hidden = true; };
  const range = w => `${shortDate(w.start)} bis ${shortDate(addDays(w.start, 6))}`;
  const show = (el, w) => {
    tip.replaceChildren(h('b', {}, range(w)), keys.filter(k => w.sports[k.id]).map(k => h('span', {}, dot(k), k.name, h('b', {}, nf(round(w.sports[k.id], 1))))).concat(
      w.total ? h('span', { className: 'sum' }, 'Zusammen', h('b', {}, nf(round(w.total, 1)))) : h('span', {}, 'Keine Einträge')));
    tip.hidden = false;
    const box = tip.parentElement.getBoundingClientRect(), r = el.getBoundingClientRect(), half = tip.offsetWidth / 2;
    tip.style.left = Math.max(half, Math.min(box.width - half, r.left - box.left + r.width / 2)) + 'px';
    tip.style.top = Math.max(tip.offsetHeight, el.querySelector('.stack').getBoundingClientRect().top - box.top - 8) + 'px';
  };
  return h('section', { className: 'card wide' }, h('h3', {}, 'Punkte pro Woche ', h('small', {}, 'ganze Gruppe, letzte acht Wochen')), legend(keys),
    h('div', { className: 'chart' },
      h('div', { className: 'yax', 'aria-hidden': 'true' }, h('span', {}, nf(top)), h('span', {}, nf(top / 2)), h('span', {}, '0')),
      h('div', { className: 'plot' }, weeks.map((w, i) => h('button', { type: 'button', className: 'colb', 'aria-label': `${range(w)}: ${nf(round(w.total, 1))} Punkte`,
        onpointerenter: e => show(e.currentTarget, w), onpointerleave: hide, onfocus: e => show(e.currentTarget, w), onblur: hide },
        w.total > 0 && (w.total === peak || i === weeks.length - 1) && h('span', { className: 'toplbl' }, nf(round(w.total, 1))),
        h('span', { className: 'stack', style: { height: (w.total / top) * 100 + '%' } }, keys.filter(k => w.sports[k.id]).map(k => h('i', { style: { flexGrow: w.sports[k.id], background: col(k) } })))))),
      h('div', { className: 'xax', 'aria-hidden': 'true' }, weeks.map(w => h('span', {}, shortDate(w.start)))), tip),
    h('details', { id: 'wtable' }, h('summary', {}, 'Als Tabelle'), h('div', { className: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Woche ab'), keys.map(k => h('th', {}, k.name)), h('th', {}, 'Zusammen'))),
      h('tbody', {}, weeks.map(w => h('tr', {}, h('td', {}, shortDate(w.start)), keys.map(k => h('td', {}, nf(round(w.sports[k.id] || 0, 1)))), h('td', {}, nf(round(w.total, 1))))))))));
}
function stats() {
  const s = S(), all = ranking(s), total = sum(all, r => r.points);
  const share = s.sports.map(k => ({ k, points: sum(all, r => r.sports[k.id]?.points || 0), km: sum(all, r => r.sports[k.id]?.km || 0) })).filter(x => x.points > 0).sort((a, b) => b.points - a.points);
  const active = s.sports.filter(k => k.active).sort((a, b) => b.weight - a.weight), maxW = Math.max(...active.map(k => k.weight));
  const best = (tile, title, who, n, small) => h('li', {}, tile, h('span', {}, h('small', {}, title), h('b', {}, who)), h('span', { className: 'n' }, n, h('small', {}, small)));
  const plain = ic => h('span', { className: 'sic' }, icon(ic)), name = id => memberOf(id)?.name;
  const rec = records(s).map(r => r.kind === 'woche' ? best(plain('pokal'), `Beste Woche, ab ${shortDate(r.week)}`, name(r.member), nf(r.points), 'Punkte')
    : r.kind === 'serie' ? best(plain('flamme'), 'Längste Serie', name(r.member), r.weeks, 'Wochen in Folge')
      : r.kind === 'oft' ? best(plain('liste'), 'Die meisten Einträge', name(r.member), r.count, r.count === 1 ? 'Eintrag' : 'Einträge')
        : best(sic(sportOf(r.sport)), `Weiteste Strecke ${sportOf(r.sport).name}`, name(r.member), ...dist(sportOf(r.sport), r.km).split(' ')));
  return h('section', { className: 'wrap sec' }, h('h2', {}, 'Statistik'), h('div', { className: 'cols' },
    weekChart(),
    h('section', { className: 'card' }, h('h3', {}, 'Anteil der Sportarten'),
      share.length ? h('ul', { className: 'share' }, share.map(x => h('li', {}, h('span', { className: 'chip' }, sic(x.k), x.k.name),
        h('span', { className: 'sv' }, h('b', {}, `${nf((x.points / total) * 100, 0)} %`), `, ${nf(round(x.points, 1))} Punkte, ${dist(x.k, x.km)}`),
        h('span', { className: 'meter', 'aria-hidden': 'true' }, h('i', { style: { width: (x.points / share[0].points) * 100 + '%', background: col(x.k) } })))))
        : h('p', { className: 'soft' }, 'Noch keine gewerteten Einträge.')),
    h('section', { className: 'card' }, h('h3', {}, 'So zählen die Punkte'),
      h('p', { className: 'soft' }, 'Punkte = Kilometer mal Gewichtung der Sportart.'),
      h('ul', { className: 'share' }, active.map(k => h('li', {}, h('span', { className: 'chip' }, sic(k), k.name),
        h('span', { className: 'sv' }, '1 km = ', h('b', {}, `${nf(k.weight, 2)} ${k.weight === 1 ? 'Punkt' : 'Punkte'}`)),
        h('span', { className: 'meter', 'aria-hidden': 'true' }, h('i', { style: { width: (k.weight / maxW) * 100 + '%', background: col(k) } }))))),
      s.me.admin ? h('a', { className: 'more', href: '#verwalten' }, 'Sportarten und Gewichtung ändern', icon('pfeil')) : h('p', { className: 'soft' }, 'Sportarten und Gewichtung legt die Gruppenleitung fest.')),
    h('section', { className: 'card wide' }, h('h3', {}, 'Bestmarken'), rec.length ? h('ul', { className: 'best' }, rec) : h('p', { className: 'soft' }, 'Noch keine gewerteten Einträge.'))));
}

// ---------- Start ----------
async function start() {
  if (!code) return showHome();
  const token = location.hash.match(/^#ich=([\w-]+)$/)?.[1];
  let bad = null;
  if (token) { // persönlicher Link: anmelden und den Schlüssel aus der Adresse nehmen
    history.replaceState(null, '', location.pathname);
    try { await call('POST', `g/${code}/login`, { token }); } catch (e) { bad = e; }
  }
  try { await refresh(); if (bad) toast(bad.message); }
  catch (e) {
    if (e.status === 404) remember(code, null);
    app.replaceChildren(h('main', { className: 'wrap sec' }, h('h2', {}, e.status === 404 ? 'Gruppe nicht gefunden' : 'Das hat nicht geklappt'), h('p', {}, e.message), h('div', {}, h('a', { className: 'btn', href: '/' }, 'Zur Startseite'))));
    if (e.status === 404) return;
  }
  const poll = () => { if (!document.hidden) refresh().catch(() => {}); };
  setInterval(poll, 10000);
  document.addEventListener('visibilitychange', poll);
}
addEventListener('hashchange', () => {
  if (location.hash.startsWith('#ich=')) return location.reload();
  if (ctx.state) { render(); scrollTo(0, 0); }
});
start();
