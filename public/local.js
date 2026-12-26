// Testversion ohne Server (GitHub Pages): gleiche Schnittstelle wie server.js,
// aber alle Daten liegen nur in diesem Browser (IndexedDB).
import { defaultFactors } from './scoring.js';
import { newId, cleanText, checkName, imageExt, checkActivity, checkSettings, demoMembers, DUPLICATE } from './rules.js';

const fail = (status, msg) => { throw Object.assign(new Error(msg), { status }); };
const open = new Promise((ok, no) => {
  const r = indexedDB.open('sportgruppe', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(new Error('Dieser Browser erlaubt keinen Speicher. Bitte kein privates Fenster benutzen.'));
});
open.catch(() => {});
// Eine Transaktion; fn bekommt den Speicher und darf ihn nur synchron oder in Ereignissen benutzen.
async function tx(mode, fn) {
  const t = (await open).transaction('kv', mode), out = {};
  return new Promise((ok, no) => {
    t.oncomplete = () => ok(out.value);
    t.onabort = t.onerror = () => no(out.error || new Error('Speichern hat nicht geklappt. Vielleicht ist der Speicher voll.'));
    fn(t.objectStore('kv'), out, t);
  });
}
const read = key => tx('readonly', (s, out) => { const r = s.get(key); r.onsuccess = () => { out.value = r.result; }; });
const change = (code, fn) => tx('readwrite', (s, out, t) => {
  const r = s.get('g:' + code);
  r.onsuccess = () => { try { fn(r.result, s); s.put(r.result, 'g:' + code); } catch (e) { out.error = e; t.abort(); } };
});
const who = code => { try { return localStorage.getItem('ich:' + code); } catch { return null; } };
const setWho = (code, id) => (id ? localStorage.setItem('ich:' + code, id) : localStorage.removeItem('ich:' + code));
const member = (name, admin = false) => ({ id: newId(), name, admin });
async function sha(blob) {
  const d = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const urls = new Map();
async function imgUrl(id) {
  if (!urls.has(id)) { const b = await read('img:' + id); urls.set(id, b ? URL.createObjectURL(b) : ''); }
  return urls.get(id);
}
async function create(name, me, others = []) {
  const g = { code: newId(8), name, factors: defaultFactors(), members: [me], activities: [] }, images = [];
  for (const o of others) {
    const m = member(o.name); g.members.push(m);
    for (const { svg, ...a } of o.activities) {
      const img = newId(20), blob = new Blob([svg], { type: 'image/svg+xml' });
      images.push([img, blob]);
      g.activities.push({ ...a, id: newId(), member: m.id, note: '', counted: true, img, hash: await sha(blob) });
    }
  }
  await tx('readwrite', s => { s.put(g, 'g:' + g.code); images.forEach(([id, b]) => s.put(b, 'img:' + id)); });
  setWho(g.code, me.id);
  return { code: g.code };
}
async function readActivity(form, needFile) {
  const a = checkActivity(form), f = form.get('file');
  if (!f?.size) { if (needFile) fail(400, 'Bitte einen Screenshot als Nachweis anhängen.'); return { a }; }
  if (!imageExt(new Uint8Array(await f.slice(0, 16).arrayBuffer()))) fail(400, 'Bitte einen Screenshot als JPG, PNG, WebP oder GIF anhängen.');
  return { a: { ...a, img: newId(20), hash: await sha(f) }, blob: new Blob([f], { type: f.type }) };
}

export async function call(method, url, body = {}) {
  const [root, code, what, id, sub] = url.split('/');
  if (root === 'info') return { demo: true };
  if (root === 'demo') return create('Beispielgruppe', member('Du (Leitung)', true), demoMembers());
  if (root === 'groups') return create(cleanText(body.name, 60, 'Der Gruppenname'), member(cleanText(body.person, 30, 'Dein Name'), true));

  const g = await read('g:' + code);
  if (!g) fail(404, 'Diese Gruppe gibt es in diesem Browser nicht. In der Testversion sind Gruppen nur dort sichtbar, wo sie erstellt wurden.');
  const me = g.members.find(m => m.id === who(code));
  if (!what && method === 'GET') {
    if (!me) return { code, name: g.name, joined: false, count: g.members.length };
    const activities = await Promise.all(g.activities.map(async ({ hash, ...a }) => ({ ...a, src: await imgUrl(a.img) })));
    activities.sort((a, b) => b.date.localeCompare(a.date) || b.created.localeCompare(a.created));
    return { ...g, joined: true, me, lan: null, activities };
  }
  if (what === 'join') {
    const m = member(cleanText(body.name, 30, 'Dein Name'));
    await change(code, g => { checkName(g.members.map(x => x.name), m.name); g.members.push(m); });
    setWho(code, m.id); return { ok: true };
  }
  if (what === 'login') { if (!g.members.some(m => m.id === body.token)) fail(403, 'Diese Person gibt es nicht mehr.'); setWho(code, body.token); return { ok: true }; }
  if (what === 'logout') { setWho(code, null); return { ok: true }; }

  if (!me) fail(401, 'Bitte tritt der Gruppe zuerst bei.');
  const adminOnly = () => { if (!me.admin) fail(403, 'Das darf nur die Gruppenleitung.'); };
  if (!what && method === 'PATCH') { adminOnly(); const s = checkSettings(body); await change(code, g => { Object.assign(g, s); }); return { ok: true }; }
  if (what === 'members' && method === 'DELETE') {
    adminOnly(); if (id === me.id) fail(400, 'Dich selbst kannst du nicht entfernen.');
    await change(code, (g, s) => {
      g.activities.filter(a => a.member === id).forEach(a => s.delete('img:' + a.img));
      g.activities = g.activities.filter(a => a.member !== id); g.members = g.members.filter(m => m.id !== id);
    });
    return { ok: true };
  }
  if (what === 'activities') {
    const find = g => g.activities.find(a => a.id === id) || fail(404, 'Dieser Eintrag wurde schon gelöscht.');
    if (sub === 'counted') { adminOnly(); await change(code, g => { find(g).counted = !!body.counted; }); return { ok: true }; }
    if (method === 'DELETE') {
      if (find(g).member !== me.id) adminOnly();
      await change(code, (g, s) => { s.delete('img:' + find(g).img); g.activities = g.activities.filter(a => a.id !== id); });
      return { ok: true };
    }
    if (id && find(g).member !== me.id) fail(403, 'Du kannst nur eigene Einträge ändern.');
    const { a, blob } = await readActivity(body, !id);
    await change(code, (g, s) => {
      if (blob && g.activities.some(x => x.hash === a.hash && x.id !== id)) fail(409, DUPLICATE);
      if (blob) s.put(blob, 'img:' + a.img);
      if (id) { const old = find(g); if (blob) s.delete('img:' + old.img); Object.assign(old, a); }
      else g.activities.push({ ...a, id: newId(), member: me.id, counted: true, created: new Date().toISOString() });
    });
    return { ok: true };
  }
  return fail(404, 'Nicht gefunden.');
}
