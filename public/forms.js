// Sportgruppe: Formulare (Eintrag, Einladung, Zugang, Ziel) und der Bereich „Verwalten“ für die Leitung.
import { ICONS, MAX_SPORTS, pointsFor, parseNumber, isoDate } from './scoring.js';
import { h, icon, avatar, nf, call, toast, guarded, openDialog, closeDialog, ask, field, copyField, dateText, remember } from './ui.js';

const errorLine = () => h('p', { className: 'error', role: 'alert' });
const plain = n => String(n).replace('.', ',');
const points = w => `${nf(w, 2)} ${w === 1 ? 'Punkt' : 'Punkte'}`;
const tile = k => h('span', { className: 'sic', style: { '--c': `var(--s${k.slot})` } }, icon(k.icon));
const buttons = (...b) => h('div', { className: 'row' }, ...b);
const cancel = () => h('button', { type: 'button', className: 'btn', onclick: closeDialog }, 'Abbrechen');

// ---------- Bild vor dem Hochladen verkleinern ----------
async function shrink(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); }
  catch { throw new Error('Dieses Bild lässt sich nicht lesen. Bitte einen Screenshot als JPG oder PNG wählen.'); }
  let k = Math.min(1, 1280 / bmp.width, 2400 / bmp.height);
  for (const quality of [0.82, 0.7, 0.6, 0.6, 0.6, 0.6]) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', quality));
    if (blob && blob.size <= 700 * 1024) return blob;
    if (quality === 0.6) k *= 0.8;
  }
  throw new Error('Das Bild ist zu groß. Bitte einen kleineren Ausschnitt wählen.');
}
function parseMinutes(text) {
  const t = text.trim(), m = t.match(/^(\d{1,2}):([0-5]\d)$/);
  if (!t) return null;
  if (m) return m[1] * 60 + Number(m[2]);
  const n = parseNumber(t);
  return n > 0 ? Math.round(n) : NaN;
}

// ---------- Aktivität eintragen oder ändern ----------
// Neuer Eintrag: Nach der Bildauswahl füllt die App die Felder aus dem Screenshot aus.
// Was jemand selbst eingetippt hat, bleibt unangetastet.
export function activityDialog(ctx, old) {
  const s = ctx.state, code = ctx.code, today = isoDate(new Date());
  const sports = s.sports.filter(k => k.active || k.id === old?.sport);
  const first = old?.sport || s.activities.find(a => a.member === s.me.id && sports.some(k => k.id === a.sport))?.sport || sports[0].id;
  const oldSport = old && sports.find(k => k.id === old.sport);
  let image = null, busy = null, url = '', turn = 0;
  const touched = new Set();

  const err = errorLine(), kmLabel = h('label', { htmlFor: 'a-km' });
  const km = h('input', { id: 'a-km', inputMode: 'decimal', autocomplete: 'off', required: true, oninput: () => { own('km', km); calc(); },
    value: old ? plain(oldSport.unit === 'm' ? Math.round(old.km * 1e6) / 1e3 : old.km) : '' });
  const minutes = h('input', { inputMode: 'numeric', autocomplete: 'off', oninput: () => own('minutes', minutes), value: old?.minutes ? String(old.minutes) : '' });
  const date = h('input', { type: 'date', required: true, max: today, oninput: () => own('date', date), value: old?.date || today });
  const note = h('input', { maxLength: 200, autocomplete: 'off', value: old?.note || '' });
  const left = h('span', {}), right = h('b', {});
  const preview = h('img', { alt: 'Vorschau des Screenshots', hidden: !old, src: old ? `/api/g/${code}/img/${old.img}` : undefined });
  const status = h('p', { className: 'hint', role: 'status' });
  const fileInput = h('input', { type: 'file', id: 'a-file', accept: 'image/*', onchange: e => pick(e.target.files[0]) });
  const save = h('button', { className: 'btn primary' }, old ? 'Änderung speichern' : 'Eintragen');
  const radios = sports.map(k => h('label', {}, h('input', { type: 'radio', name: 'sport', value: k.id, checked: k.id === first, onchange: () => { own('sport', picks); calc(); } }), tile(k), k.name));
  const picks = h('div', { className: 'pick' }, radios);
  const drop = h('div', { className: 'drop',
    ondragover: e => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
    ondrop: e => { e.preventDefault(); drop.classList.remove('over'); pick(e.dataTransfer.files[0]); } }, preview, fileInput, status);

  const sport = () => sports.find(k => k.id === form.querySelector('input[name=sport]:checked').value);
  const distance = () => { const k = sport(), v = parseNumber(km.value, k.unit === 'm'); return k.unit === 'm' ? v / 1000 : v; };
  function calc() {
    const k = sport(), d = distance(), m = k.unit === 'm';
    kmLabel.textContent = m ? 'Strecke in Metern' : 'Strecke in km';
    km.placeholder = m ? 'z. B. 1500' : 'z. B. 8,5';
    left.textContent = `${k.name}: 1 km zählt ${points(k.weight)}`;
    right.textContent = d > 0 ? `${nf(pointsFor(d, k.weight), 2)} Punkte` : '–';
  }
  function own(name, el) { touched.add(name); el.classList.remove('auto'); }
  function pick(f) {
    if (!f) return;
    const mine = ++turn;
    err.textContent = ''; status.textContent = 'Bild wird vorbereitet …'; drop.classList.remove('reading');
    busy = shrink(f).then(b => {
      if (mine !== turn) return;
      image = b; URL.revokeObjectURL(url); url = URL.createObjectURL(b);
      preview.src = url; preview.hidden = false; status.textContent = 'Screenshot ist bereit.';
      if (!old) read(b, f, mine);
    }).catch(e => { if (mine !== turn) return; image = null; fileInput.value = ''; status.textContent = ''; err.textContent = e.message; if (!old) preview.hidden = true; });
  }
  async function read(blob, original, mine) {
    drop.classList.add('reading'); status.textContent = 'Werte werden aus dem Screenshot gelesen …';
    const f = new FormData(), made = original.lastModified ? isoDate(new Date(original.lastModified)) : today;
    f.set('file', blob, 'nachweis.jpg'); f.set('today', today); f.set('taken', made < today ? made : today); // „Heute“ auf dem Bild meint den Aufnahmetag
    let r = null, problem = '';
    try { r = await call('POST', `g/${code}/read`, f); } catch (e) { problem = e.message; }
    if (mine !== turn) return; // inzwischen anderes Bild gewählt oder schon gespeichert
    drop.classList.remove('reading');
    r ??= { sport: null, km: null, minutes: null, date: null };
    const set = (name, el, value, empty) => { if (touched.has(name)) return; el.value = value ?? empty; el.classList.toggle('auto', value !== null); };
    const k = sports.find(x => x.id === r.sport);
    if (!touched.has('sport')) {
      if (k) form.querySelector(`input[name=sport][value="${k.id}"]`).checked = true;
      picks.classList.toggle('auto', !!k);
    }
    set('km', km, r.km === null ? null : plain(sport().unit === 'm' ? Math.round(r.km * 1e6) / 1e3 : r.km), '');
    set('minutes', minutes, r.minutes === null ? null : String(r.minutes), '');
    set('date', date, r.date, today);
    calc();
    const missing = [['sport', 'Sportart', k], ['km', 'Strecke', r.km], ['minutes', 'Dauer', r.minutes], ['date', 'Datum', r.date]]
      .filter(([name, , value]) => !value && !touched.has(name)).map(x => x[1]);
    status.textContent = problem || (!k && r.km === null ? 'Auf dem Bild war keine Aktivität zu erkennen. Bitte die Werte selbst eintragen.'
      : missing.length ? `Ausgelesen. Nicht erkannt: ${missing.join(', ')}. Bitte ergänzen und den Rest kurz prüfen.`
        : 'Ausgelesen. Bitte kurz prüfen, ob alles stimmt.');
  }
  const shot = h('div', { className: 'field' }, h('label', { htmlFor: 'a-file' }, 'Screenshot als Nachweis'), drop,
    h('p', { className: 'hint' }, old ? 'Nur wählen, wenn du den Screenshot ersetzen möchtest.'
      : 'Zum Beispiel aus Strava, Komoot, Garmin oder deiner Uhr. Eine KI bei Cloudflare liest daraus die Werte und füllt das Formular aus. Alle in der Gruppe können das Bild sehen.'));
  const form = h('form', {
    onpaste: e => { const f = [...(e.clipboardData?.files || [])].find(x => x.type.startsWith('image/')); if (f) { e.preventDefault(); pick(f); } },
    onsubmit: e => {
      e.preventDefault();
      guarded(save, err, async () => {
        await busy;
        const k = sport(), d = distance(), min = parseMinutes(minutes.value);
        if (!(d > 0)) throw new Error(k.unit === 'm' ? 'Bitte die Strecke in Metern angeben, zum Beispiel 1500.' : 'Bitte die Strecke in Kilometern angeben, zum Beispiel 8,5.');
        if (Number.isNaN(min)) throw new Error('Bitte die Dauer in Minuten angeben, zum Beispiel 45 oder 1:15.');
        if (!old && !image) throw new Error('Bitte einen Screenshot als Nachweis anhängen.');
        if (drop.classList.contains('reading')) { turn++; drop.classList.remove('reading'); status.textContent = 'Screenshot ist bereit.'; } // es gilt, was jetzt im Formular steht
        const f = new FormData();
        f.set('sport', k.id); f.set('km', String(d)); f.set('date', date.value); f.set('note', note.value);
        if (min) f.set('minutes', String(min));
        if (image) f.set('file', image, 'nachweis.jpg');
        await call('POST', `g/${code}/activities${old ? '/' + old.id : ''}`, f);
        await ctx.refresh(); closeDialog();
        toast(old ? 'Eintrag geändert.' : `Eingetragen: ${nf(pointsFor(d, k.weight), 2)} Punkte für dich.`);
      });
    } },
    !old && shot,
    h('fieldset', {}, h('legend', {}, 'Sportart'), picks),
    h('div', { className: 'two' }, h('div', { className: 'field' }, kmLabel, km), field('a-min', 'Dauer in Minuten', minutes, 'Freiwillig, z. B. 45 oder 1:15')),
    h('div', { className: 'calc', 'aria-live': 'polite' }, left, right),
    h('div', { className: 'two' }, field('a-date', 'Datum', date), field('a-note', 'Notiz', note, 'Freiwillig')),
    old && shot, err, buttons(save, cancel()));
  openDialog(old ? 'Eintrag bearbeiten' : 'Aktivität eintragen', form);
  calc();
}

// ---------- Einladen und eigener Zugang ----------
export function inviteDialog(ctx) {
  const s = ctx.state, url = `${location.origin}/g/${ctx.code}`, n = s.members.length;
  openDialog('Leute einladen',
    h('p', {}, s.open ? 'Schick diesen Link an alle, die mitmachen sollen. Wer ihn öffnet, gibt seinen Namen ein und ist dabei.'
      : 'Der Beitritt ist gerade geschlossen. Neue Leute können erst beitreten, wenn die Leitung ihn unter „Verwalten“ wieder öffnet.'),
    copyField('i-link', 'Link zur Gruppe', url),
    navigator.share && h('div', {}, h('button', { type: 'button', className: 'btn primary', onclick: () => navigator.share({ title: s.name, text: `Mach mit bei „${s.name}“`, url }).catch(() => {}) }, 'Link teilen')),
    h('p', { className: 'hint' }, `${n === 1 ? 'Eine Person ist' : `${n} Personen sind`} schon dabei.`));
}
export function accessDialog(ctx) {
  const s = ctx.state, me = s.me, code = ctx.code, home = () => { remember(code, null); location.href = '/'; };
  openDialog('Mein Zugang',
    h('div', { className: 'phead' }, avatar(me, 'l', true), h('p', {}, h('b', {}, me.name), h('br'), h('span', { className: 'soft' }, me.admin ? 'Du leitest diese Gruppe.' : 'Du machst in dieser Gruppe mit.'))),
    copyField('x-link', 'Dein persönlicher Link', `${location.origin}/g/${code}#ich=${me.token}`,
      'Damit kommst du auf einem anderen Gerät wieder in die Gruppe, auch nach dem Löschen der Browserdaten. Heb ihn gut auf und gib ihn nicht weiter: Wer ihn hat, kann in deinem Namen eintragen.'),
    buttons(
      h('button', { type: 'button', className: 'btn', onclick: () => ask('Auf diesem Gerät abmelden?', 'Zurück in die Gruppe kommst du nur mit deinem persönlichen Link. Hast du ihn gespeichert?', 'Abmelden',
        async () => { await call('POST', `g/${code}/logout`); home(); }) }, 'Auf diesem Gerät abmelden'),
      h('button', { type: 'button', className: 'btn danger', onclick: () => ask('Gruppe verlassen?', 'Du wirst aus der Gruppe entfernt. Deine Einträge und Screenshots werden endgültig gelöscht.', 'Gruppe verlassen',
        async () => { await call('DELETE', `g/${code}/members/${me.id}`); home(); }) }, 'Gruppe verlassen')));
}

// ---------- Gruppenziel und Gruppe ----------
const saveGroup = (ctx, change) => call('PATCH', `g/${ctx.code}`, { name: ctx.state.name, open: ctx.state.open, goal: ctx.state.goal, ...change });
export function goalDialog(ctx) {
  const g = ctx.state.goal, err = errorLine();
  const name = h('input', { maxLength: 40, autocomplete: 'off', value: g?.name || '', placeholder: 'z. B. Gemeinsam 1.000 Punkte' });
  const pts = h('input', { inputMode: 'numeric', autocomplete: 'off', required: true, value: g ? String(g.points) : '', placeholder: 'z. B. 1000' });
  const date = h('input', { type: 'date', value: g?.date || '' });
  const done = async (goal, text) => { await saveGroup(ctx, { goal }); await ctx.refresh(); closeDialog(); toast(text); };
  openDialog('Gruppenziel', h('form', { onsubmit: e => { e.preventDefault(); guarded(e.submitter, err, async () => {
    const p = parseNumber(pts.value, true);
    if (!(p >= 1)) throw new Error('Bitte das Ziel in Punkten angeben, zum Beispiel 1000.');
    await done({ name: name.value, points: p, date: date.value || null }, 'Gruppenziel gespeichert.');
  }); } },
    h('p', {}, 'Alle Punkte der Gruppe zählen zusammen auf dieses Ziel ein.'),
    field('g-points', 'Ziel in Punkten', pts),
    field('g-name', 'Name des Ziels', name, 'Freiwillig'),
    field('g-date', 'Bis wann', date, 'Freiwillig. Mit Datum zeigt die Übersicht, wie viele Punkte pro Tag noch nötig sind.'),
    err, buttons(h('button', { className: 'btn primary' }, 'Ziel speichern'), cancel(),
      g && h('button', { type: 'button', className: 'btn danger', onclick: e => guarded(e.currentTarget, err, () => done(null, 'Gruppenziel entfernt.')) }, 'Ziel entfernen'))));
}
function groupDialog(ctx) {
  const s = ctx.state, err = errorLine();
  const name = h('input', { maxLength: 60, required: true, autocomplete: 'off', value: s.name });
  const open = h('input', { type: 'checkbox', checked: s.open });
  openDialog('Gruppe bearbeiten', h('form', { onsubmit: e => { e.preventDefault(); guarded(e.submitter, err, async () => {
    await saveGroup(ctx, { name: name.value, open: open.checked }); await ctx.refresh(); closeDialog(); toast('Gespeichert.');
  }); } },
    field('n-name', 'Name der Gruppe', name),
    h('div', {}, h('label', { className: 'check' }, open, 'Neue Teilnehmer dürfen beitreten'),
      h('p', { className: 'hint' }, 'Ohne Haken kommt mit dem Einladungslink niemand Neues mehr hinein. Wer schon dabei ist, bleibt dabei.')),
    err, buttons(h('button', { className: 'btn primary' }, 'Speichern'), cancel())));
}

// ---------- Sportarten und Gewichtung ----------
const ICON_NAME = { inliner: 'Inliner', laufen: 'Laufen', schwimmen: 'Schwimmen', rad: 'Fahrrad', ebike: 'E-Bike', wandern: 'Wandern', rudern: 'Boot', ski: 'Ski', stern: 'Stern' };
function sportDialog(ctx, k) {
  const s = ctx.state, url = `g/${ctx.code}/sports${k ? '/' + k.id : ''}`, err = errorLine(), used = k && s.activities.some(a => a.sport === k.id);
  const name = h('input', { maxLength: 24, required: true, autocomplete: 'off', value: k?.name || '' });
  const weight = h('input', { inputMode: 'decimal', required: true, autocomplete: 'off', value: k ? plain(k.weight) : '', placeholder: 'z. B. 1,5', oninput: example });
  const max = h('input', { inputMode: 'decimal', autocomplete: 'off', value: k?.maxSpeed ? plain(k.maxSpeed) : '' });
  const active = h('input', { type: 'checkbox', checked: k ? k.active : true });
  const sample = h('p', { className: 'hint' });
  const radio = (group, value, on, ...label) => h('label', {}, h('input', { type: 'radio', name: group, value, checked: on }), ...label);
  function example() { const w = parseNumber(weight.value); sample.textContent = w > 0 ? `10 km ergeben ${nf(pointsFor(10, w), 2)} Punkte. Inliner ist der Maßstab mit 1 Punkt je Kilometer.` : 'Inliner ist der Maßstab mit 1 Punkt je Kilometer.'; }
  const done = async text => { await ctx.refresh(); closeDialog(); toast(text); };
  const form = h('form', { onsubmit: e => { e.preventDefault(); guarded(e.submitter, err, async () => {
    const w = parseNumber(weight.value), m = max.value.trim() ? parseNumber(max.value) : null;
    if (!(w > 0)) throw new Error('Bitte eine Gewichtung angeben, zum Beispiel 1,5.');
    if (m !== null && !(m > 0)) throw new Error('Bitte die Tempo-Grenze als Zahl angeben oder leer lassen.');
    await call(k ? 'PATCH' : 'POST', url, { name: name.value, weight: w, maxSpeed: m, active: active.checked,
      unit: form.querySelector('input[name=unit]:checked').value, icon: form.querySelector('input[name=icon]:checked').value });
    await done(k ? 'Sportart gespeichert.' : 'Sportart hinzugefügt.');
  }); } },
    field('s-name', 'Name der Sportart', name),
    h('div', {}, field('s-weight', 'Gewichtung: Punkte je Kilometer', weight), sample),
    h('fieldset', {}, h('legend', {}, 'Strecke eintragen in'), h('div', { className: 'pick' }, radio('unit', 'km', k?.unit !== 'm', 'Kilometern'), radio('unit', 'm', k?.unit === 'm', 'Metern'))),
    h('fieldset', {}, h('legend', {}, 'Symbol'), h('div', { className: 'pick icons' }, ICONS.map(i =>
      radio('icon', i, k ? k.icon === i : i === 'stern', icon(i), h('span', { className: 'sr' }, ICON_NAME[i]))))),
    field('s-max', 'Prüfhinweis ab diesem Tempo (km/h)', max, 'Freiwillig. Ist ein Eintrag im Schnitt schneller, wird er zum Prüfen markiert. Gewertet wird er trotzdem.'),
    k && h('div', {}, h('label', { className: 'check' }, active, 'Kann für neue Einträge gewählt werden'),
      h('p', { className: 'hint' }, 'Ohne Haken ist die Sportart ausgeblendet. Bisherige Einträge zählen weiter.')),
    err, buttons(h('button', { className: 'btn primary' }, k ? 'Speichern' : 'Sportart hinzufügen'), cancel(),
      k && !used && h('button', { type: 'button', className: 'btn danger', onclick: e => guarded(e.currentTarget, err, async () => { await call('DELETE', url); await done('Sportart gelöscht.'); }) }, 'Löschen')),
    used && h('p', { className: 'hint' }, 'Zu dieser Sportart gibt es schon Einträge. Sie lässt sich deshalb ausblenden, aber nicht löschen.'));
  openDialog(k ? `${k.name} bearbeiten` : 'Neue Sportart', form);
  example();
}

// ---------- Teilnehmer ----------
function memberDialog(ctx, m) {
  const s = ctx.state, code = ctx.code, self = m.id === s.me.id, err = errorLine(), out = h('div', {});
  const block = (title, text, ...rest) => h('div', { className: 'field' }, h('b', {}, title), h('p', { className: 'hint' }, text), ...rest);
  openDialog(m.name,
    h('div', { className: 'phead' }, avatar(m, 'l', self), h('p', { className: 'soft' }, `${m.admin ? 'Leitung' : 'Teilnehmer'}, dabei seit ${dateText(m.since)}`)),
    block('Leitung', 'Wer leitet, darf Sportarten, Gewichtung, Ziel und Teilnehmer verwalten.',
      h('div', {}, h('button', { type: 'button', className: 'btn', onclick: e => guarded(e.currentTarget, err, async () => {
        await call('PATCH', `g/${code}/members/${m.id}`, { admin: !m.admin }); await ctx.refresh(); closeDialog();
        toast(m.admin ? `${m.name} leitet nicht mehr.` : `${m.name} leitet jetzt mit.`);
      }) }, m.admin ? 'Leitung entziehen' : 'Zur Leitung machen'))),
    block('Zugang', 'Handy gewechselt oder Zugang verloren? Erstelle einen neuen persönlichen Link und schick ihn der Person. Der alte Link gilt dann nicht mehr.',
      h('div', {}, h('button', { type: 'button', className: 'btn', onclick: e => guarded(e.currentTarget, err, async () => {
        const { token } = await call('POST', `g/${code}/members/${m.id}/link`);
        out.replaceChildren(copyField('m-link', `Neuer Link für ${m.name}`, `${location.origin}/g/${code}#ich=${token}`, 'Nur an diese Person schicken.'));
        if (self) { ctx.state.version = -1; await ctx.refresh(); } // eigenen neuen Link in „Mein Zugang“ übernehmen
      }) }, 'Neuen Zugangslink erstellen')), out),
    !self && block('Entfernen', 'Löscht die Person mit allen Einträgen und Screenshots aus der Gruppe.',
      h('div', {}, h('button', { type: 'button', className: 'btn danger', onclick: () => ask(`${m.name} entfernen?`, `${m.name} wird aus der Gruppe entfernt. Alle Einträge und Screenshots dieser Person werden endgültig gelöscht.`, 'Entfernen',
        async () => { await call('DELETE', `g/${code}/members/${m.id}`); await ctx.refresh(); toast(`${m.name} wurde entfernt.`); }) }, 'Aus der Gruppe entfernen'))),
    err);
}

// ---------- Einträge als Tabelle herunterladen ----------
function exportCsv(s) {
  const cell = v => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return /[";\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const sport = new Map(s.sports.map(k => [k.id, k])), member = new Map(s.members.map(m => [m.id, m.name]));
  const rows = [['Datum', 'Name', 'Sportart', 'Kilometer', 'Minuten', 'Gewichtung', 'Punkte', 'Gewertet', 'Applaus', 'Notiz'],
    ...s.activities.map(a => { const k = sport.get(a.sport); return [a.date.split('-').reverse().join('.'), member.get(a.member), k.name, plain(a.km), a.minutes ?? '', plain(k.weight), plain(pointsFor(a.km, k.weight)), a.counted ? 'ja' : 'nein', a.kudos.length, a.note]; })];
  const url = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(cell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const a = h('a', { href: url, download: `sportgruppe-${isoDate(new Date())}.csv` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// ---------- Bereich „Verwalten“ ----------
export function adminView(ctx) {
  const s = ctx.state, g = s.goal, count = new Map();
  for (const a of s.activities) count.set(a.member, (count.get(a.member) || 0) + 1);
  const lnk = (id, text, on) => h('button', { type: 'button', id, className: 'lnk', onclick: on }, text);
  const info = (label, value) => h('li', {}, h('span', { className: 'grow' }, h('small', {}, label), h('b', {}, value)));
  const entries = n => (n === 1 ? '1 Eintrag' : `${n || 0} Einträge`);
  return h('section', { className: 'wrap sec' },
    h('div', {}, h('h2', {}, 'Verwalten'), h('p', { className: 'soft' }, 'Diesen Bereich sieht nur die Gruppenleitung.')),
    h('div', { className: 'cols' },
      h('section', { className: 'card' }, h('h3', {}, 'Sportarten und Gewichtung'),
        h('p', { className: 'soft' }, 'Punkte = Kilometer mal Gewichtung. Eine Änderung gilt sofort, auch für alle bisherigen Einträge.'),
        h('ul', { className: 'rows' }, s.sports.map(k => h('li', {},
          h('span', { className: k.active ? '' : 'dim' }, tile(k)),
          h('span', { className: 'grow' }, h('b', {}, k.name), h('small', {}, `1 km = ${points(k.weight)}${k.unit === 'm' ? ', Eingabe in Metern' : ''}${k.active ? '' : ', ausgeblendet'}`)),
          lnk('s-' + k.id, 'Bearbeiten', () => sportDialog(ctx, k))))),
        s.sports.length < MAX_SPORTS ? h('button', { type: 'button', id: 'b-sport', className: 'btn', onclick: () => sportDialog(ctx) }, icon('plus'), 'Sportart hinzufügen')
          : h('p', { className: 'soft' }, `Mehr als ${MAX_SPORTS} Sportarten gehen nicht.`)),
      h('section', { className: 'card' }, h('h3', {}, 'Teilnehmer ', h('small', {}, String(s.members.length))),
        h('ul', { className: 'rows' }, s.members.map(m => h('li', {}, avatar(m, '', m.id === s.me.id),
          h('span', { className: 'grow' }, h('b', {}, m.name + (m.id === s.me.id && !/^du\b/i.test(m.name) ? ' (du)' : '')), h('small', {}, `${m.admin ? 'Leitung, ' : ''}${entries(count.get(m.id))}`)),
          lnk('u-' + m.id, 'Verwalten', () => memberDialog(ctx, m))))),
        h('button', { type: 'button', id: 'b-invite2', className: 'btn', onclick: () => inviteDialog(ctx) }, icon('einladen'), 'Leute einladen')),
      h('section', { className: 'card' }, h('h3', {}, 'Gruppe'),
        h('ul', { className: 'rows' }, info('Name', s.name), info('Beitritt mit dem Einladungslink', s.open ? 'offen' : 'geschlossen'),
          info('Gruppenziel', g ? `${nf(g.points, 0)} Punkte${g.date ? `, bis ${dateText(g.date)}` : ''}${g.name ? ` (${g.name})` : ''}` : 'keins')),
        h('div', { className: 'row', style: { marginTop: '12px' } },
          h('button', { type: 'button', id: 'b-group', className: 'btn', onclick: () => groupDialog(ctx) }, 'Name und Beitritt ändern'),
          h('button', { type: 'button', id: 'b-goal2', className: 'btn', onclick: () => goalDialog(ctx) }, g ? 'Ziel ändern' : 'Ziel festlegen'))),
      h('section', { className: 'card' }, h('h3', {}, 'Daten'),
        h('p', { className: 'soft' }, 'Alle Einträge als Tabelle, zum Öffnen in Excel.'),
        h('button', { type: 'button', id: 'b-csv', className: 'btn', onclick: () => exportCsv(ctx.state) }, 'Einträge herunterladen'),
        h('p', { className: 'soft', style: { marginTop: '20px' } }, 'Die Gruppe mit allen Teilnehmern, Einträgen und Screenshots endgültig löschen.'),
        h('button', { type: 'button', id: 'b-delete', className: 'btn danger', onclick: () => ask('Gruppe löschen?', `„${s.name}“ wird mit allen Teilnehmern, Einträgen und Screenshots endgültig gelöscht. Das lässt sich nicht rückgängig machen.`, 'Gruppe endgültig löschen',
          async () => { await call('DELETE', `g/${ctx.code}`); remember(ctx.code, null); location.href = '/'; }) }, 'Gruppe löschen'))));
}
