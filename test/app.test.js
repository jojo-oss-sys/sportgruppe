import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ranking, parseNumber, periodStart, pointsFor, defaultFactors, suspicious } from '../public/scoring.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-'));
process.env.DATA_DIR = dir; process.env.PORT = '0';
const { server, close } = await import('../server.js');
let base;
before(async () => { if (!server.listening) await new Promise(r => server.once('listening', r)); base = `http://localhost:${server.address().port}`; });
after(() => { close(); fs.rmSync(dir, { recursive: true, force: true }); });

const png = n => new Blob([Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('bild' + n)])], { type: 'image/png' });
function client() {
  let cookie = '';
  return async (method, url, body) => {
    const headers = { cookie };
    if (body && !(body instanceof FormData)) { headers['content-type'] = 'application/json'; body = JSON.stringify(body); }
    const r = await fetch(base + url, { method, headers, body });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const type = r.headers.get('content-type');
    return { status: r.status, type, body: type === 'application/json' ? await r.json() : await r.arrayBuffer() };
  };
}
const act = (o, file) => { const f = new FormData(); for (const [k, v] of Object.entries({ sport: 'laufen', km: 10, date: '2026-01-05', ...o })) f.set(k, v); if (file) f.set('file', file, 'a.png'); return f; };

test('Punkte: 1 km Schwimmen = 4 km Laufen = 8 km Inliner = 10 km Rad', () => {
  const f = defaultFactors();
  assert.deepEqual([['schwimmen', 1], ['laufen', 4], ['inliner', 8], ['rad', 10]].map(([s, k]) => pointsFor(s, k, f)), [40, 40, 40, 40]);
});
test('Zahleneingabe', () => {
  assert.equal(parseNumber('10,5'), 10.5); assert.equal(parseNumber('10.5'), 10.5);
  assert.equal(parseNumber('1.500', true), 1500); assert.equal(parseNumber('750', true), 750);
  assert.ok(Number.isNaN(parseNumber('abc'))); assert.ok(Number.isNaN(parseNumber('-3')));
});
test('Rangliste: Zeitraum, Gleichstand, nicht gewertete Einträge', () => {
  const now = new Date(2026, 11, 26); // Samstag
  assert.equal(periodStart('woche', now), '2026-12-21');
  const g = { factors: defaultFactors(), members: ['a', 'b', 'c'].map(id => ({ id, name: id })), activities: [
    { member: 'a', sport: 'laufen', km: 4, date: '2026-12-21', counted: true },
    { member: 'b', sport: 'schwimmen', km: 1, date: '2026-12-22', counted: true },
    { member: 'c', sport: 'laufen', km: 50, date: '2026-12-22', counted: false },
    { member: 'a', sport: 'rad', km: 100, date: '2026-12-20', counted: true }] };
  assert.deepEqual(ranking(g, { period: 'woche' }, now).map(r => [r.member.id, r.value, r.rank]), [['a', 40, 1], ['b', 40, 1], ['c', 0, 3]]);
  assert.equal(ranking(g, {}, now)[0].value, 440);
  assert.equal(ranking(g, { metric: 'km' }, now)[0].value, 104);
  assert.ok(suspicious({ sport: 'laufen', km: 30, minutes: 60 }));
});
test('Ablauf: Gruppe, Beitritt, Eintrag, Rechte, Nachweis', async () => {
  const chef = client(), eva = client(), fremd = client();
  const { code } = (await chef('POST', '/api/groups', { name: 'Test', person: 'Chef' })).body, g = `/api/g/${code}`;
  assert.deepEqual((await eva('GET', g)).body, { code, name: 'Test', joined: false, count: 1 });
  assert.equal((await eva('POST', g + '/join', { name: 'chef' })).status, 409);
  assert.equal((await eva('POST', g + '/join', { name: 'Eva' })).status, 200);
  assert.equal((await eva('POST', g + '/activities', act({}))).status, 400, 'ohne Screenshot');
  assert.equal((await eva('POST', g + '/activities', act({}, new Blob(['<svg onload=1>'.repeat(3)])))).status, 400, 'kein Bild');
  assert.equal((await eva('POST', g + '/activities', act({ date: '2999-01-01' }, png(1)))).status, 400);
  assert.equal((await eva('POST', g + '/activities', act({ km: -2 }, png(1)))).status, 400);
  assert.equal((await eva('POST', g + '/activities', act({}, png(1)))).status, 200);
  assert.equal((await chef('POST', g + '/activities', act({}, png(1)))).status, 409, 'doppelter Screenshot');
  assert.equal((await fremd('POST', g + '/activities', act({}, png(9)))).status, 401);
  const s = (await eva('GET', g)).body, a = s.activities[0];
  assert.equal(s.me.admin, false);
  const img = await chef('GET', `${g}/img/${a.img}`);
  assert.equal(img.type, 'image/png');
  assert.equal((await fremd('GET', `${g}/img/${a.img}`)).status, 401, 'Bilder nur für Mitglieder');
  assert.equal((await chef('POST', `${g}/activities/${a.id}`, act({}))).status, 403);
  assert.equal((await eva('POST', `${g}/activities/${a.id}`, act({ km: 12 }))).status, 200);
  assert.equal((await eva('POST', `${g}/activities/${a.id}/counted`, { counted: false })).status, 403);
  assert.equal((await chef('POST', `${g}/activities/${a.id}/counted`, { counted: false })).status, 200);
  const s2 = (await chef('GET', g)).body;
  assert.equal(s2.activities[0].km, 12); assert.equal(s2.activities[0].counted, false);
  assert.equal((await eva('PATCH', g, { name: 'x', factors: defaultFactors() })).status, 403);
  assert.equal((await chef('PATCH', g, { name: 'Neu', factors: { ...defaultFactors(), rad: 3 } })).status, 200);
  const handy = client();
  assert.equal((await handy('POST', g + '/login', { token: 'falsch' })).status, 403);
  assert.equal((await handy('POST', g + '/login', { token: s.me.token })).status, 200);
  assert.equal((await handy('GET', g)).body.me.name, 'Eva');
  assert.equal((await chef('DELETE', `${g}/members/${s.me.id}`)).status, 200);
  assert.equal((await eva('GET', g)).body.joined, false);
  assert.equal((await chef('GET', g)).body.activities.length, 0);
});
test('Beispielgruppe', async () => {
  const c = client(), { code } = (await c('POST', '/api/demo')).body, s = (await c('GET', `/api/g/${code}`)).body;
  assert.equal(s.members.length, 5); assert.equal(s.activities.length, 12);
});
