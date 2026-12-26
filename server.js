import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { defaultFactors } from './public/scoring.js';
import { newId, cleanText, checkName, imageExt, checkActivity, checkSettings, demoMembers, DUPLICATE } from './public/rules.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3000);
const DATA = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const UPLOADS = path.join(DATA, 'uploads');
const MAX_FILE = 10 * 1024 * 1024;
fs.mkdirSync(UPLOADS, { recursive: true });

const db = new DatabaseSync(path.join(DATA, 'sportgruppe.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS groups (
    code TEXT PRIMARY KEY, name TEXT NOT NULL, factors TEXT NOT NULL, created TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS members (
    id TEXT PRIMARY KEY, code TEXT NOT NULL REFERENCES groups(code), name TEXT NOT NULL,
    admin INTEGER NOT NULL DEFAULT 0, token_hash TEXT NOT NULL, created TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS activities (
    id TEXT PRIMARY KEY, code TEXT NOT NULL REFERENCES groups(code),
    member TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    sport TEXT NOT NULL, km REAL NOT NULL, minutes INTEGER, date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
    file TEXT NOT NULL, file_hash TEXT NOT NULL, counted INTEGER NOT NULL DEFAULT 1, created TEXT NOT NULL,
    UNIQUE (code, file_hash));
  CREATE INDEX IF NOT EXISTS idx_members ON members(code);
  CREATE INDEX IF NOT EXISTS idx_activities ON activities(code, date);
`);
const get = (sql, ...a) => db.prepare(sql).get(...a);
const all = (sql, ...a) => db.prepare(sql).all(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);

class Fail extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const now = () => new Date().toISOString();

// ---------- Eingaben ----------
async function readBody(req, limit) {
  const chunks = []; let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new Fail(413, 'Die Datei ist zu groß (höchstens 10 MB).');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
async function readJson(req) {
  try { return JSON.parse((await readBody(req, 20000)).toString() || '{}') ?? {}; }
  catch (e) { if (e instanceof Fail) throw e; throw new Fail(400, 'Ungültige Anfrage.'); }
}
// Fehler aus den gemeinsamen Regeln sind Eingabefehler
const valid = fn => { try { return fn(); } catch (e) { throw new Fail(e.status || 400, e.message); } };
async function readActivity(req, { needFile }) {
  const buf = await readBody(req, MAX_FILE + 50000);
  let form;
  try { form = await new Response(buf, { headers: { 'content-type': req.headers['content-type'] || '' } }).formData(); }
  catch { throw new Fail(400, 'Ungültige Anfrage.'); }
  const a = valid(() => checkActivity(form));
  let file = null;
  const f = form.get('file');
  if (f && typeof f === 'object' && f.size) {
    if (f.size > MAX_FILE) throw new Fail(413, 'Die Datei ist zu groß (höchstens 10 MB).');
    const data = Buffer.from(await f.arrayBuffer());
    const ext = imageExt(data);
    if (!ext) throw new Fail(400, 'Bitte einen Screenshot als JPG, PNG, WebP oder GIF anhängen.');
    file = { data, ext, hash: sha(data) };
  } else if (needFile) throw new Fail(400, 'Bitte einen Screenshot als Nachweis anhängen.');
  return { ...a, file };
}
function checkDuplicate(code, hash, except = '') {
  if (get('SELECT 1 FROM activities WHERE code=? AND file_hash=? AND id<>?', code, hash, except))
    throw new Fail(409, DUPLICATE);
}
const saveFile = f => { const name = `${newId(20)}.${f.ext}`; fs.writeFileSync(path.join(UPLOADS, name), f.data); return name; };
const dropFile = n => fs.rm(path.join(UPLOADS, path.basename(n)), { force: true }, () => {});

// ---------- Anmeldung ----------
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(p => p.length === 2));
const isLocal = req => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host || '');
function setLogin(req, res, code, token) {
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  const age = token ? 60 * 60 * 24 * 365 : 0;
  res.setHeader('Set-Cookie', `sg_${code}=${token}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Lax${secure}`);
}
const memberByToken = (code, token) => token ? get('SELECT * FROM members WHERE code=? AND token_hash=?', code, sha(token)) : undefined;
function addMember(code, name, admin = 0) {
  valid(() => checkName(all('SELECT name FROM members WHERE code=?', code).map(m => m.name), name));
  const token = crypto.randomBytes(24).toString('base64url'), id = newId();
  run('INSERT INTO members VALUES (?,?,?,?,?,?)', id, code, name, admin, sha(token), now());
  return { id, token };
}
const hits = new Map();
setInterval(() => hits.clear(), 60000).unref();
function throttle(req, what, max) {
  const k = `${what}|${req.socket.remoteAddress}`, n = (hits.get(k) || 0) + 1;
  hits.set(k, n);
  if (n > max) throw new Fail(429, 'Zu viele Versuche. Bitte in einer Minute noch einmal probieren.');
}
function lanOrigin() {
  const ips = Object.entries(os.networkInterfaces())
    .filter(([n]) => !/vethernet|wsl|docker|virtualbox|vmware|vpn|tailscale|loopback/i.test(n))
    .flatMap(([, l]) => l).filter(i => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')).map(i => i.address);
  const ip = ips.find(i => i.startsWith('192.168.')) || ips[0];
  return ip ? `http://${ip}:${server.address().port}` : null;
}

// ---------- Beispielgruppe zum Ausprobieren ----------
function createDemo() {
  const code = newId(8);
  run('INSERT INTO groups VALUES (?,?,?,?)', code, 'Beispielgruppe', JSON.stringify(defaultFactors()), now());
  const me = addMember(code, 'Du (Leitung)', 1);
  for (const { name, activities } of demoMembers()) {
    const m = addMember(code, name);
    for (const a of activities) {
      const svg = Buffer.from(a.svg);
      run('INSERT INTO activities VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', newId(), code, m.id, a.sport, a.km, a.minutes, a.date, '',
        saveFile({ data: svg, ext: 'svg' }), sha(svg), 1, a.created);
    }
  }
  return { code, token: me.token };
}

// ---------- API ----------
function groupState(req, group, me) {
  return {
    code: group.code, name: group.name, joined: true, factors: JSON.parse(group.factors),
    me: { id: me.id, name: me.name, admin: !!me.admin, token: cookies(req)[`sg_${group.code}`] },
    lan: isLocal(req) ? lanOrigin() : null,
    members: all('SELECT id, name, admin FROM members WHERE code=? ORDER BY created', group.code).map(m => ({ ...m, admin: !!m.admin })),
    activities: all('SELECT id, member, sport, km, minutes, date, note, counted, created, file FROM activities WHERE code=? ORDER BY date DESC, created DESC', group.code)
      .map(({ file, ...a }) => ({ ...a, counted: !!a.counted, img: file.split('.')[0] })),
  };
}
async function api(req, res, parts) {
  const M = req.method;
  if (parts[0] === 'info' && M === 'GET') return { demo: isLocal(req) || process.env.DEMO === '1' };
  if (parts[0] === 'demo' && M === 'POST') {
    if (!isLocal(req) && process.env.DEMO !== '1') throw new Fail(404, 'Nicht gefunden.');
    throttle(req, 'create', 10);
    const d = createDemo();
    setLogin(req, res, d.code, d.token);
    return { code: d.code };
  }
  if (parts[0] === 'groups' && parts.length === 1 && M === 'POST') {
    throttle(req, 'create', 10);
    const b = await readJson(req);
    const code = newId(8), [name, person] = valid(() => [cleanText(b.name, 60, 'Der Gruppenname'), cleanText(b.person, 30, 'Dein Name')]);
    run('INSERT INTO groups VALUES (?,?,?,?)', code, name, JSON.stringify(defaultFactors()), now());
    setLogin(req, res, code, addMember(code, person, 1).token);
    return { code };
  }
  if (parts[0] !== 'g' || !parts[1]) throw new Fail(404, 'Nicht gefunden.');

  const code = parts[1], [, , what, id, sub] = parts;
  const group = get('SELECT * FROM groups WHERE code=?', code);
  if (!group) throw new Fail(404, 'Diese Gruppe gibt es nicht. Prüfe bitte den Link.');
  const me = memberByToken(code, cookies(req)[`sg_${code}`]);

  if (!what && M === 'GET') {
    return me ? groupState(req, group, me)
      : { code, name: group.name, joined: false, count: get('SELECT COUNT(*) n FROM members WHERE code=?', code).n };
  }
  if (what === 'join' && M === 'POST') {
    throttle(req, 'join', 30);
    if (me) return { ok: true };
    const b = await readJson(req), person = valid(() => cleanText(b.name, 30, 'Dein Name'));
    if (get('SELECT COUNT(*) n FROM members WHERE code=?', code).n >= 200) throw new Fail(409, 'Die Gruppe ist voll.');
    setLogin(req, res, code, addMember(code, person).token);
    return { ok: true };
  }
  if (what === 'login' && M === 'POST') {
    throttle(req, 'login', 30);
    const token = String((await readJson(req)).token ?? '');
    if (!memberByToken(code, token)) throw new Fail(403, 'Dieser persönliche Link ist nicht mehr gültig.');
    setLogin(req, res, code, token);
    return { ok: true };
  }
  if (what === 'logout' && M === 'POST') { setLogin(req, res, code, ''); return { ok: true }; }

  if (!me) throw new Fail(401, 'Bitte tritt der Gruppe zuerst bei.');
  const adminOnly = () => { if (!me.admin) throw new Fail(403, 'Das darf nur die Gruppenleitung.'); };

  if (what === 'img' && id && M === 'GET') {
    const a = get("SELECT file FROM activities WHERE code=? AND file LIKE ? || '.%'", code, id.replace(/[^a-z0-9]/g, ''));
    const file = a && path.join(UPLOADS, a.file);
    if (!file || !fs.existsSync(file)) throw new Fail(404, 'Bild nicht gefunden.');
    sendFile(res, file, 'private, max-age=31536000, immutable');
    return undefined;
  }
  if (!what && M === 'PATCH') {
    adminOnly();
    const b = await readJson(req), { name, factors } = valid(() => checkSettings(b));
    run('UPDATE groups SET name=?, factors=? WHERE code=?', name, JSON.stringify(factors), code);
    return { ok: true };
  }
  if (what === 'members' && id && M === 'DELETE') {
    adminOnly();
    if (id === me.id) throw new Fail(400, 'Dich selbst kannst du nicht entfernen.');
    const files = all('SELECT file FROM activities WHERE code=? AND member=?', code, id);
    run('DELETE FROM members WHERE code=? AND id=?', code, id);
    files.forEach(f => dropFile(f.file));
    return { ok: true };
  }
  if (what === 'activities' && !id && M === 'POST') {
    const a = await readActivity(req, { needFile: true });
    checkDuplicate(code, a.file.hash);
    const file = saveFile(a.file);
    try {
      run('INSERT INTO activities VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', newId(), code, me.id, a.sport, a.km, a.minutes, a.date, a.note, file, a.file.hash, 1, now());
    } catch (e) { dropFile(file); throw e; }
    return { ok: true };
  }
  if (what === 'activities' && id) {
    const old = get('SELECT * FROM activities WHERE code=? AND id=?', code, id);
    if (!old) throw new Fail(404, 'Dieser Eintrag wurde schon gelöscht.');
    const mine = old.member === me.id;
    if (sub === 'counted' && M === 'POST') {
      adminOnly();
      run('UPDATE activities SET counted=? WHERE id=?', (await readJson(req)).counted ? 1 : 0, id);
      return { ok: true };
    }
    if (!sub && M === 'DELETE') {
      if (!mine) adminOnly();
      run('DELETE FROM activities WHERE id=?', id);
      dropFile(old.file);
      return { ok: true };
    }
    if (!sub && M === 'POST') {
      if (!mine) throw new Fail(403, 'Du kannst nur eigene Einträge ändern.');
      const a = await readActivity(req, { needFile: false });
      if (a.file) checkDuplicate(code, a.file.hash, id);
      const file = a.file ? saveFile(a.file) : old.file;
      run('UPDATE activities SET sport=?, km=?, minutes=?, date=?, note=?, file=?, file_hash=? WHERE id=?',
        a.sport, a.km, a.minutes, a.date, a.note, file, a.file ? a.file.hash : old.file_hash, id);
      if (a.file) dropFile(old.file);
      return { ok: true };
    }
  }
  throw new Fail(404, 'Nicht gefunden.');
}

// ---------- HTTP ----------
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
function sendFile(res, file, cache = 'no-cache') {
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).slice(1)] || 'application/octet-stream', 'Cache-Control': cache });
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
}
const PUBLIC = new Map(fs.readdirSync(path.join(ROOT, 'public')).map(f => ['/' + f, path.join(ROOT, 'public', f)]));

export const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'");
  try {
    const { pathname } = new URL(req.url, 'http://x');
    if (pathname.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store');
      const out = await api(req, res, pathname.slice(5).split('/').filter(Boolean));
      if (out !== undefined) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out)); }
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new Fail(405, 'Nicht erlaubt.');
    if (PUBLIC.has(pathname)) return sendFile(res, PUBLIC.get(pathname));
    if (pathname === '/' || /^\/g\/[a-z0-9]+\/?$/.test(pathname)) return sendFile(res, PUBLIC.get('/index.html'));
    throw new Fail(404, 'Nicht gefunden.');
  } catch (e) {
    const status = e.status || 500;
    if (status === 500) console.error(e);
    if (res.headersSent) return res.destroy();
    if (status === 413) res.setHeader('Connection', 'close');
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: status === 500 ? 'Da ist etwas schiefgegangen. Bitte noch einmal versuchen.' : e.message }));
  }
});
server.listen(PORT, () => {
  console.log(`Sportgruppe läuft: http://localhost:${server.address().port}`);
  const lan = lanOrigin();
  if (lan) console.log(`Im gleichen WLAN:  ${lan}`);
});
export const close = () => { server.closeAllConnections(); server.close(); db.close(); };
