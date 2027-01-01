// Sportgruppe: Server als Cloudflare Worker. Alle Daten und Screenshots liegen in der D1-Datenbank.
import { DEFAULT_SPORTS, ICONS, MAX_SPORTS, isoDate } from '../public/scoring.js';
import { recognize } from './recognize.js';

const MAX_IMAGE = 800 * 1024; // die App verkleinert Bilder vor dem Hochladen
const MAX_MEMBERS = 200;
const MAX_ENTRIES_PER_DAY = 30;
const MAX_READS_PER_DAY = 40; // Screenshots auslesen, je Person
const MAX_READS_TOTAL = 800; // alle Gruppen zusammen, bleibt so im kostenlosen Tageskontingent von Workers AI
const DUPLICATE = 'Dieser Screenshot wurde in der Gruppe schon einmal eingereicht.';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS groups (code TEXT PRIMARY KEY, name TEXT NOT NULL, open INTEGER NOT NULL DEFAULT 1,
    goal_name TEXT, goal_points REAL, goal_date TEXT, version INTEGER NOT NULL DEFAULT 1, created TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sports (id TEXT PRIMARY KEY, code TEXT NOT NULL, name TEXT NOT NULL, weight REAL NOT NULL,
    unit TEXT NOT NULL, icon TEXT NOT NULL, slot INTEGER NOT NULL, max_speed REAL, active INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS members (id TEXT PRIMARY KEY, code TEXT NOT NULL, name TEXT NOT NULL,
    admin INTEGER NOT NULL DEFAULT 0, token_hash TEXT NOT NULL, created TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS activities (id TEXT PRIMARY KEY, code TEXT NOT NULL, member TEXT NOT NULL, sport TEXT NOT NULL,
    km REAL NOT NULL, minutes INTEGER, date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', img TEXT NOT NULL,
    img_hash TEXT NOT NULL, counted INTEGER NOT NULL DEFAULT 1, created TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS images (id TEXT PRIMARY KEY, code TEXT NOT NULL, type TEXT NOT NULL, data BLOB NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS kudos (activity TEXT NOT NULL, member TEXT NOT NULL, code TEXT NOT NULL, PRIMARY KEY (activity, member))`,
  `CREATE TABLE IF NOT EXISTS limits (key TEXT PRIMARY KEY, day TEXT NOT NULL, n INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS i_sports ON sports(code)`,
  `CREATE INDEX IF NOT EXISTS i_members ON members(code)`,
  `CREATE INDEX IF NOT EXISTS i_token ON members(token_hash)`,
  `CREATE INDEX IF NOT EXISTS i_activities ON activities(code, date)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS i_hash ON activities(code, img_hash)`,
  `CREATE INDEX IF NOT EXISTS i_images ON images(code)`,
  `CREATE INDEX IF NOT EXISTS i_kudos ON kudos(code)`,
];
let ready; // Tabellen einmal je Serverstart anlegen
const init = db => (ready ??= db.batch(SCHEMA.map(s => db.prepare(s))).catch(e => { ready = undefined; throw e; }));

class Fail extends Error { constructor(status, message) { super(message); this.status = status; } }

// ---------- Hilfen ----------
const q = (db, sql, ...args) => db.prepare(sql).bind(...args);
const one = (db, sql, ...args) => q(db, sql, ...args).first();
const all = async (db, sql, ...args) => (await q(db, sql, ...args).all()).results;
const bump = (db, code) => q(db, 'UPDATE groups SET version=version+1 WHERE code=?', code); // meldet offenen Apps: es gibt Neues

const enc = new TextEncoder();
async function sha(data) {
  const d = await crypto.subtle.digest('SHA-256', typeof data === 'string' ? enc.encode(data) : data);
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789'; // 31 Zeichen, ohne verwechselbare
function newId(n = 10) {
  let s = '';
  while (s.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n))) if (b < 248 && s.length < n) s += ALPHA[b % 31];
  return s;
}
const newToken = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replace(/\+/g, '-').replace(/\//g, '_');
const same = (a, b) => a.toLocaleLowerCase('de') === b.toLocaleLowerCase('de');
const clean = v => String(v ?? '').replace(/\s+/g, ' ').trim();

function text(v, max, label) {
  const s = clean(v);
  if (!s) throw new Fail(400, `${label} fehlt.`);
  if (s.length > max) throw new Fail(400, `${label} ist zu lang (höchstens ${max} Zeichen).`);
  return s;
}
async function body(ctx) {
  if (Number(ctx.req.headers.get('Content-Length') || 0) > 20000) throw new Fail(413, 'Die Anfrage ist zu groß.');
  try { const b = JSON.parse((await ctx.req.text()) || '{}'); return b && typeof b === 'object' ? b : {}; }
  catch { throw new Fail(400, 'Ungültige Anfrage.'); }
}
function validDate(s) {
  const t = new Date(s + 'T00:00:00Z');
  return /^\d{4}-\d\d-\d\d$/.test(s) && !isNaN(t) && t.toISOString().slice(0, 10) === s ? t : null;
}
// Dateityp am Inhalt erkennen, nicht an der Endung
function imageType(b) {
  const at = (i, ...v) => v.every((x, j) => b[i + j] === x);
  if (b.length < 12) return null;
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  return null;
}

// ---------- Anmeldung und Schutz vor Missbrauch ----------
const cookie = (req, name) => (req.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`))?.[1];
function login(ctx, code, token) {
  ctx.headers.append('Set-Cookie', `sg_${code}=${token}; Path=/; Max-Age=${token ? 31536000 : 0}; HttpOnly; SameSite=Lax${ctx.url.protocol === 'https:' ? '; Secure' : ''}`);
}
async function memberStmt(db, code, name, admin) {
  const id = newId(), token = newToken();
  return { id, token, stmt: q(db, 'INSERT INTO members (id, code, name, admin, token_hash, created) VALUES (?,?,?,?,?,?)', id, code, name, admin, await sha(token), new Date().toISOString()) };
}
// Zählt Versuche je Tag. Gespeichert wird nur ein Prüfwert.
async function tally(ctx, what, who) {
  const day = new Date().toISOString().slice(0, 10), key = await sha(`${what}|${who}|${day}`);
  const r = await one(ctx.db, 'INSERT INTO limits (key, day, n) VALUES (?,?,1) ON CONFLICT(key) DO UPDATE SET n=n+1 RETURNING n', key, day);
  if (r.n === 1) ctx.wait(q(ctx.db, 'DELETE FROM limits WHERE day < ?', day).run());
  return r.n;
}
async function throttle(ctx, what, max) {
  if (await tally(ctx, what, ctx.req.headers.get('CF-Connecting-IP') || 'lokal') > max)
    throw new Fail(429, 'Zu viele Versuche von diesem Anschluss. Bitte morgen noch einmal probieren.');
}

// ---------- Eingaben prüfen ----------
function sportInput(b) {
  const name = text(b.name, 24, 'Der Name der Sportart');
  const weight = Math.round(Number(b.weight) * 100) / 100;
  if (!(weight > 0 && weight <= 100)) throw new Fail(400, 'Bitte eine Gewichtung zwischen 0,01 und 100 angeben.');
  const maxSpeed = b.maxSpeed === null || b.maxSpeed === undefined || b.maxSpeed === '' ? null : Number(b.maxSpeed);
  if (maxSpeed !== null && !(maxSpeed > 0 && maxSpeed <= 300)) throw new Fail(400, 'Bitte die Tempo-Grenze prüfen.');
  return { name, weight, unit: b.unit === 'm' ? 'm' : 'km', icon: ICONS.includes(b.icon) ? b.icon : 'stern', maxSpeed, active: b.active === false ? 0 : 1 };
}
async function readForm(ctx) {
  if (Number(ctx.req.headers.get('Content-Length') || 0) > MAX_IMAGE + 20000) throw new Fail(413, 'Das Bild ist zu groß.');
  try { return await ctx.req.formData(); } catch { throw new Fail(400, 'Ungültige Anfrage.'); }
}
async function readImage(form) {
  const f = form.get('file');
  if (!f || typeof f === 'string' || !f.size) return null;
  if (f.size > MAX_IMAGE) throw new Fail(413, 'Das Bild ist zu groß.');
  const data = await f.arrayBuffer(), type = imageType(new Uint8Array(data));
  if (!type) throw new Fail(400, 'Bitte einen Screenshot als JPG, PNG, WebP oder GIF anhängen.');
  return { data, type };
}
async function readActivity(ctx, sports, old) {
  const form = await readForm(ctx);
  const sport = sports.find(s => s.id === form.get('sport'));
  if (!sport || (!sport.active && sport.id !== old?.sport)) throw new Fail(400, 'Bitte eine Sportart wählen.');
  const km = Math.round(Number(form.get('km')) * 1000) / 1000, maxKm = sport.unit === 'm' ? 100 : 1000;
  if (!(km > 0)) throw new Fail(400, 'Bitte eine Strecke größer als 0 angeben.');
  if (km > maxKm) throw new Fail(400, `Mehr als ${maxKm} km auf einmal? Bitte die Strecke prüfen.`);
  const rawMin = form.get('minutes'), minutes = rawMin ? Math.round(Number(rawMin)) : null;
  if (minutes !== null && !(minutes > 0 && minutes <= 2880)) throw new Fail(400, 'Bitte die Dauer prüfen.');
  const date = String(form.get('date') ?? ''), t = validDate(date);
  if (!t) throw new Fail(400, 'Bitte ein gültiges Datum angeben.');
  if (t.getTime() > Date.now() + 14 * 3600e3) throw new Fail(400, 'Das Datum liegt in der Zukunft.');
  const file = await readImage(form);
  if (file) file.hash = await sha(file.data);
  else if (!old) throw new Fail(400, 'Bitte einen Screenshot als Nachweis anhängen.');
  return { sport: sport.id, km, minutes, date, note: clean(form.get('note')).slice(0, 200), file };
}

// ---------- Gruppe anlegen ----------
async function createGroup(ctx, name, person, demo = false) {
  const { db } = ctx, code = newId(8);
  const sports = DEFAULT_SPORTS.map((s, i) => ({ ...s, id: newId(6), slot: i }));
  const me = await memberStmt(db, code, person, 1);
  const stmts = [
    q(db, 'INSERT INTO groups (code, name, created) VALUES (?,?,?)', code, name, new Date().toISOString()),
    ...sports.map(s => q(db, 'INSERT INTO sports (id, code, name, weight, unit, icon, slot, max_speed) VALUES (?,?,?,?,?,?,?,?)', s.id, code, s.name, s.weight, s.unit, s.icon, s.slot, s.maxSpeed)),
    me.stmt,
  ];
  if (demo) stmts.push(...await demoStmts(db, code, sports));
  await db.batch(stmts);
  login(ctx, code, me.token);
  return { code };
}

// Beispielgruppe: erfundene Personen. Je Eintrag [Sportart, km, Minuten, vor wie vielen Tagen].
const DEMO = {
  Lena: [[1, 8.2, 47, 0], [2, 1.5, 41, 2], [1, 12, 71, 6], [2, 1.2, 34, 9], [1, 10, 58, 13], [1, 6.5, 38, 17], [2, 2, 55, 22], [1, 14, 84, 27], [1, 7, 41, 33], [2, 1, 28, 40], [1, 9, 52, 47]],
  Murat: [[3, 42.5, 112, 1], [3, 28, 75, 5], [1, 5, 31, 8], [3, 61, 160, 12], [3, 35, 92, 19], [4, 48, 120, 24], [3, 52, 140, 30], [3, 30, 80, 38], [3, 44, 118, 45]],
  Sophie: [[0, 18.4, 66, 0], [2, 0.8, 24, 3], [0, 22, 80, 7], [0, 15, 55, 11], [0, 25, 88, 16], [2, 1, 30, 21], [0, 19, 70, 29], [0, 12, 44, 36], [0, 21, 76, 50]],
  Jonas: [[1, 5.5, 36, 2], [4, 31, 35, 4], [1, 4, 27, 10], [3, 20, 58, 18], [1, 6, 40, 26], [0, 10, 42, 41]],
};
async function demoStmts(db, code, sports) {
  const out = [], people = [], ids = [];
  const goal = new Date(); goal.setDate(goal.getDate() + 24);
  out.push(q(db, 'UPDATE groups SET goal_name=?, goal_points=?, goal_date=? WHERE code=?', 'Gemeinsam 600 Punkte', 600, isoDate(goal), code));
  for (const [name, list] of Object.entries(DEMO)) {
    const m = await memberStmt(db, code, name, 0);
    out.push(m.stmt); people.push(m.id);
    for (const [s, km, minutes, ago] of list) {
      const d = new Date(); d.setDate(d.getDate() - ago);
      const date = isoDate(d), id = newId(), img = newId(20), sport = sports[s];
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="540" height="960" viewBox="0 0 540 960" font-family="Arial,sans-serif">
<rect width="540" height="960" fill="#f4f1ee"/><rect width="540" height="430" fill="#d9e3d4"/>
<path d="M70 340C120 180 220 330 270 210S420 110 460 240 330 380 200 370" fill="none" stroke="#c73e27" stroke-width="10" stroke-linecap="round"/>
<text x="40" y="510" font-size="30" fill="#6b625b">${name}, ${date.split('-').reverse().join('.')}</text>
<text x="40" y="590" font-size="56" font-weight="700" fill="#1b1613">${sport.name}</text>
<text x="40" y="700" font-size="84" font-weight="700" fill="#c73e27">${String(km).replace('.', ',')} km</text>
<rect x="40" y="800" width="460" height="90" rx="12" fill="#1b1613"/><text x="270" y="857" font-size="30" text-anchor="middle" fill="#fff">Beispielbild, kein echter Beleg</text></svg>`;
      ids.push([id, m.id]);
      out.push(q(db, 'INSERT INTO images (id, code, type, data) VALUES (?,?,?,?)', img, code, 'image/svg+xml', enc.encode(svg).buffer));
      out.push(q(db, 'INSERT INTO activities (id, code, member, sport, km, minutes, date, img, img_hash, created) VALUES (?,?,?,?,?,?,?,?,?,?)',
        id, code, m.id, sport.id, km, minutes, date, img, await sha(svg), new Date(d - 3600e3).toISOString()));
    }
  }
  ids.forEach(([id, owner], i) => { // ein wenig Applaus untereinander
    people.filter((p, j) => p !== owner && (i + j) % 3 === 0).forEach(p => out.push(q(db, 'INSERT INTO kudos (activity, member, code) VALUES (?,?,?)', id, p, code)));
  });
  return out;
}

async function groupState(ctx, g, me, token) {
  const { db } = ctx, c = g.code;
  const [s, m, a, k] = await db.batch([
    q(db, 'SELECT * FROM sports WHERE code=? ORDER BY rowid', c),
    q(db, 'SELECT id, name, admin, created FROM members WHERE code=? ORDER BY created, rowid', c),
    q(db, 'SELECT id, member, sport, km, minutes, date, note, img, counted, created FROM activities WHERE code=? ORDER BY date DESC, created DESC', c),
    q(db, 'SELECT activity, member FROM kudos WHERE code=?', c),
  ]);
  const kudos = {};
  for (const r of k.results) (kudos[r.activity] ??= []).push(r.member);
  return {
    code: c, name: g.name, joined: true, version: g.version, open: !!g.open,
    goal: g.goal_points ? { name: g.goal_name || '', points: g.goal_points, date: g.goal_date || '' } : null,
    me: { id: me.id, name: me.name, admin: !!me.admin, token },
    sports: s.results.map(x => ({ id: x.id, name: x.name, weight: x.weight, unit: x.unit, icon: x.icon, slot: x.slot, maxSpeed: x.max_speed, active: !!x.active })),
    members: m.results.map(x => ({ id: x.id, name: x.name, admin: !!x.admin, since: x.created.slice(0, 10) })),
    activities: a.results.map(x => ({ ...x, counted: !!x.counted, kudos: kudos[x.id] || [] })),
  };
}

// ---------- Schnittstelle ----------
async function api(ctx, p) {
  const { db, req } = ctx, M = req.method;
  if (p[0] === 'demo' && M === 'POST') {
    await throttle(ctx, 'neu', 20);
    return createGroup(ctx, 'Beispielgruppe', 'Du (Leitung)', true);
  }
  if (p[0] === 'groups' && p.length === 1 && M === 'POST') {
    const b = await body(ctx), name = text(b.name, 60, 'Der Gruppenname'), person = text(b.person, 30, 'Dein Name');
    await throttle(ctx, 'neu', 20);
    return createGroup(ctx, name, person);
  }
  const [, code, what, id, sub] = p;
  if (p[0] !== 'g' || !/^[a-z0-9]{6,12}$/.test(code || '')) throw new Fail(404, 'Nicht gefunden.');

  const token = cookie(req, `sg_${code}`);
  const [gr, mr] = await db.batch([
    q(db, 'SELECT * FROM groups WHERE code=?', code),
    q(db, 'SELECT * FROM members WHERE code=? AND token_hash=?', code, token ? await sha(token) : ''),
  ]);
  const g = gr.results[0], me = mr.results[0];
  if (!g) throw new Fail(404, 'Diese Gruppe gibt es nicht (mehr). Prüfe bitte den Link.');

  if (!what && M === 'GET') {
    if (!me) return { code, name: g.name, joined: false, open: !!g.open, count: (await one(db, 'SELECT COUNT(*) n FROM members WHERE code=?', code)).n };
    if (ctx.url.searchParams.get('v') === String(g.version)) return { same: true };
    return groupState(ctx, g, me, token);
  }
  if (what === 'join' && M === 'POST') {
    if (me) return { ok: true };
    if (!g.open) throw new Fail(403, 'Die Gruppe nimmt gerade keine neuen Teilnehmer auf. Frag bitte die Leitung.');
    const name = text((await body(ctx)).name, 30, 'Dein Name');
    await throttle(ctx, 'beitritt', 40);
    const names = await all(db, 'SELECT name FROM members WHERE code=?', code);
    if (names.length >= MAX_MEMBERS) throw new Fail(409, 'Die Gruppe ist voll.');
    if (names.some(n => same(n.name, name))) throw new Fail(409, 'Diesen Namen gibt es in der Gruppe schon. Bist du das? Dann öffne deinen persönlichen Link. Sonst nimm bitte einen anderen Namen.');
    const m = await memberStmt(db, code, name, 0);
    await db.batch([m.stmt, bump(db, code)]);
    login(ctx, code, m.token);
    return { ok: true };
  }
  if (what === 'login' && M === 'POST') {
    await throttle(ctx, 'login', 60);
    const t = String((await body(ctx)).token ?? '');
    if (!t || !(await one(db, 'SELECT 1 x FROM members WHERE code=? AND token_hash=?', code, await sha(t))))
      throw new Fail(403, 'Dieser persönliche Link ist nicht mehr gültig. Bitte die Leitung um einen neuen.');
    login(ctx, code, t);
    return { ok: true };
  }
  if (what === 'logout' && M === 'POST') { login(ctx, code, ''); return { ok: true }; }

  if (!me) throw new Fail(401, 'Bitte tritt der Gruppe zuerst bei.');
  const admin = () => { if (!me.admin) throw new Fail(403, 'Das darf nur die Gruppenleitung.'); };

  if (what === 'img' && id && M === 'GET') {
    const r = await one(db, 'SELECT type, data FROM images WHERE code=? AND id=?', code, id);
    if (!r) throw new Fail(404, 'Bild nicht gefunden.');
    return new Response(new Uint8Array(r.data), { headers: {
      'Content-Type': r.type, 'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" } });
  }

  // Gruppe: Name, Beitritt, Ziel (nur Leitung)
  if (!what && M === 'PATCH') {
    admin();
    const b = await body(ctx), name = text(b.name, 60, 'Der Gruppenname');
    let goal = [null, null, null];
    if (b.goal) {
      const points = Math.round(Number(b.goal.points)), date = b.goal.date ? String(b.goal.date) : null;
      if (!(points > 0 && points <= 1e7)) throw new Fail(400, 'Bitte ein Ziel in Punkten angeben.');
      if (date && !validDate(date)) throw new Fail(400, 'Bitte ein gültiges Zieldatum angeben.');
      goal = [clean(b.goal.name).slice(0, 40) || null, points, date];
    }
    await q(db, 'UPDATE groups SET name=?, open=?, goal_name=?, goal_points=?, goal_date=?, version=version+1 WHERE code=?', name, b.open === false ? 0 : 1, ...goal, code).run();
    return { ok: true };
  }
  if (!what && M === 'DELETE') {
    admin();
    await db.batch(['kudos', 'images', 'activities', 'members', 'sports', 'groups'].map(t => q(db, `DELETE FROM ${t} WHERE code=?`, code)));
    login(ctx, code, '');
    return { ok: true };
  }

  // Sportarten und Gewichtung (nur Leitung)
  if (what === 'sports' && !sub) {
    admin();
    const sports = await all(db, 'SELECT * FROM sports WHERE code=?', code), old = id ? sports.find(s => s.id === id) : null;
    if (id && !old) throw new Fail(404, 'Diese Sportart gibt es nicht mehr.');
    const keepOne = () => { if (old.active && sports.filter(s => s.active).length < 2) throw new Fail(409, 'Mindestens eine Sportart muss wählbar bleiben.'); };
    if (old && M === 'DELETE') {
      if (await one(db, 'SELECT 1 x FROM activities WHERE code=? AND sport=? LIMIT 1', code, id))
        throw new Fail(409, 'Zu dieser Sportart gibt es schon Einträge. Blende sie aus, dann bleibt die Wertung erhalten.');
      keepOne();
      await db.batch([q(db, 'DELETE FROM sports WHERE id=?', id), bump(db, code)]);
      return { ok: true };
    }
    if ((old && M === 'PATCH') || (!id && M === 'POST')) {
      const s = sportInput(await body(ctx));
      if (sports.some(x => x.id !== id && same(x.name, s.name))) throw new Fail(409, 'Eine Sportart mit diesem Namen gibt es schon.');
      if (old) {
        if (!s.active) keepOne();
        await db.batch([q(db, 'UPDATE sports SET name=?, weight=?, unit=?, icon=?, max_speed=?, active=? WHERE id=?', s.name, s.weight, s.unit, s.icon, s.maxSpeed, s.active, id), bump(db, code)]);
      } else {
        if (sports.length >= MAX_SPORTS) throw new Fail(409, `Mehr als ${MAX_SPORTS} Sportarten gehen nicht. Lösche zuerst eine, die niemand benutzt.`);
        const slot = [...Array(MAX_SPORTS).keys()].find(i => !sports.some(x => x.slot === i)); // freie Farbe
        await db.batch([q(db, 'INSERT INTO sports (id, code, name, weight, unit, icon, slot, max_speed, active) VALUES (?,?,?,?,?,?,?,?,?)', newId(6), code, s.name, s.weight, s.unit, s.icon, slot, s.maxSpeed, s.active), bump(db, code)]);
      }
      return { ok: true };
    }
  }

  // Teilnehmer
  if (what === 'members' && id) {
    const target = await one(db, 'SELECT * FROM members WHERE code=? AND id=?', code, id), self = id === me.id;
    if (!target) throw new Fail(404, 'Diese Person ist nicht mehr in der Gruppe.');
    const keepAdmin = async () => {
      if (target.admin && (await one(db, 'SELECT COUNT(*) n FROM members WHERE code=? AND admin=1', code)).n < 2)
        throw new Fail(409, 'Die Gruppe braucht eine Leitung. Bestimme zuerst eine andere Person dazu.');
    };
    if (!sub && M === 'PATCH') {
      admin();
      const on = !!(await body(ctx)).admin;
      if (!on) await keepAdmin();
      await db.batch([q(db, 'UPDATE members SET admin=? WHERE id=?', on ? 1 : 0, id), bump(db, code)]);
      return { ok: true };
    }
    if (sub === 'link' && M === 'POST') { // neuer persönlicher Link, der alte gilt nicht mehr
      admin();
      const t = newToken();
      await q(db, 'UPDATE members SET token_hash=? WHERE id=?', await sha(t), id).run();
      if (self) login(ctx, code, t);
      return { token: t };
    }
    if (!sub && M === 'DELETE') { // Leitung entfernt jemanden, oder man verlässt die Gruppe selbst
      if (!self) admin();
      await keepAdmin();
      await db.batch([
        q(db, 'DELETE FROM kudos WHERE code=? AND (member=? OR activity IN (SELECT id FROM activities WHERE member=?))', code, id, id),
        q(db, 'DELETE FROM images WHERE code=? AND id IN (SELECT img FROM activities WHERE member=?)', code, id),
        q(db, 'DELETE FROM activities WHERE code=? AND member=?', code, id),
        q(db, 'DELETE FROM members WHERE id=?', id),
        bump(db, code),
      ]);
      if (self) login(ctx, code, '');
      return { ok: true };
    }
  }

  // Screenshot auslesen: liefert nur Vorschläge fürs Formular und speichert nichts
  if (what === 'read' && M === 'POST') {
    const form = await readForm(ctx), file = await readImage(form);
    if (!file) throw new Fail(400, 'Es fehlt ein Screenshot.');
    const latest = new Date(Date.now() + 14 * 3600e3).toISOString().slice(0, 10); // „heute“ je nach Zeitzone
    const day = (v, max) => { const s = String(v ?? ''); return validDate(s) && s <= max ? s : max; };
    const today = day(form.get('today'), latest), taken = day(form.get('taken'), today);
    if (await tally(ctx, 'lesen', me.id) > MAX_READS_PER_DAY || await tally(ctx, 'lesen', 'alle') > MAX_READS_TOTAL)
      throw new Fail(429, 'Für heute ist das automatische Auslesen aufgebraucht. Bitte die Werte selbst eintragen.');
    const sports = await all(db, 'SELECT * FROM sports WHERE code=? AND active=1', code);
    let timer;
    try {
      return await Promise.race([recognize(ctx.ai, file, sports, taken, today),
        new Promise((_, no) => { timer = setTimeout(() => no(new Error('Auslesen dauert zu lange')), 20000); })]);
    } catch (e) {
      console.error('Auslesen fehlgeschlagen:', e.message);
      throw new Fail(503, 'Das automatische Auslesen klappt gerade nicht. Bitte die Werte selbst eintragen.');
    } finally { clearTimeout(timer); }
  }

  // Einträge
  if (what === 'activities') {
    const old = id ? await one(db, 'SELECT * FROM activities WHERE code=? AND id=?', code, id) : null, mine = old?.member === me.id;
    if (id && !old) throw new Fail(404, 'Dieser Eintrag wurde schon gelöscht.');
    if (old && sub === 'counted' && M === 'POST') {
      admin();
      await db.batch([q(db, 'UPDATE activities SET counted=? WHERE id=?', (await body(ctx)).counted ? 1 : 0, id), bump(db, code)]);
      return { ok: true };
    }
    if (old && sub === 'kudos' && M === 'POST') {
      if (mine) throw new Fail(400, 'Eigenen Einträgen kannst du keinen Applaus geben.');
      const on = !!(await body(ctx)).on;
      await db.batch([on ? q(db, 'INSERT OR IGNORE INTO kudos (activity, member, code) VALUES (?,?,?)', id, me.id, code)
        : q(db, 'DELETE FROM kudos WHERE activity=? AND member=?', id, me.id), bump(db, code)]);
      return { ok: true };
    }
    if (old && !sub && M === 'DELETE') {
      if (!mine) admin();
      await db.batch([q(db, 'DELETE FROM kudos WHERE activity=?', id), q(db, 'DELETE FROM images WHERE id=?', old.img), q(db, 'DELETE FROM activities WHERE id=?', id), bump(db, code)]);
      return { ok: true };
    }
    if (!sub && M === 'POST') { // neu anlegen oder eigenen Eintrag ändern
      if (old && !mine) throw new Fail(403, 'Du kannst nur eigene Einträge ändern.');
      const a = await readActivity(ctx, await all(db, 'SELECT * FROM sports WHERE code=?', code), old);
      if (a.file && await one(db, 'SELECT 1 x FROM activities WHERE code=? AND img_hash=? AND id<>?', code, a.file.hash, id || '')) throw new Fail(409, DUPLICATE);
      const img = a.file ? newId(20) : old.img, stmts = [];
      if (a.file) stmts.push(q(db, 'INSERT INTO images (id, code, type, data) VALUES (?,?,?,?)', img, code, a.file.type, a.file.data));
      if (old) {
        stmts.push(q(db, 'UPDATE activities SET sport=?, km=?, minutes=?, date=?, note=?, img=?, img_hash=? WHERE id=?', a.sport, a.km, a.minutes, a.date, a.note, img, a.file ? a.file.hash : old.img_hash, id));
        if (a.file) stmts.push(q(db, 'DELETE FROM images WHERE id=?', old.img));
      } else {
        const today = new Date().toISOString().slice(0, 10);
        if ((await one(db, 'SELECT COUNT(*) n FROM activities WHERE member=? AND created>=?', me.id, today)).n >= MAX_ENTRIES_PER_DAY)
          throw new Fail(429, `Mehr als ${MAX_ENTRIES_PER_DAY} Einträge an einem Tag gehen nicht.`);
        stmts.push(q(db, 'INSERT INTO activities (id, code, member, sport, km, minutes, date, note, img, img_hash, created) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
          newId(), code, me.id, a.sport, a.km, a.minutes, a.date, a.note, img, a.file.hash, new Date().toISOString()));
      }
      await db.batch([...stmts, bump(db, code)]);
      return { ok: true };
    }
  }
  throw new Fail(404, 'Nicht gefunden.');
}

export default {
  async fetch(req, env, ectx) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' });
    const ctx = { req, url, db: env.DB, ai: env.AI, headers, wait: p => ectx.waitUntil(p.catch(() => {})) };
    try {
      // Änderungen nur von der eigenen Seite annehmen
      const origin = req.headers.get('Origin');
      if (req.method !== 'GET' && origin && new URL(origin).host !== url.host) throw new Fail(403, 'Nicht erlaubt.');
      await init(env.DB);
      const out = await api(ctx, url.pathname.slice(5).split('/').filter(Boolean));
      return out instanceof Response ? out : new Response(JSON.stringify(out), { headers });
    } catch (e) {
      const status = e instanceof Fail ? e.status : /UNIQUE constraint failed: activities/.test(e.message) ? 409 : 500;
      if (status === 500) console.error(e);
      const error = e instanceof Fail ? e.message : status === 409 ? DUPLICATE : 'Da ist etwas schiefgegangen. Bitte noch einmal versuchen.';
      return new Response(JSON.stringify({ error }), { status, headers });
    }
  },
};
