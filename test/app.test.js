import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_SPORTS, ranking, pointsFor, parseNumber, periodStart, streak, weekly, records, suspicious } from '../public/scoring.js';
import { interpret } from '../src/recognize.js';

// Der Server läuft für die Tests lokal mit einer eigenen, leeren Datenbank.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-'));
let proc, base;
before(async () => {
  const port = await new Promise(ok => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
  proc = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--config', 'test/wrangler.jsonc', '--port', String(port), '--ip', '127.0.0.1', '--persist-to', dir, '--log-level', 'error', '--show-interactive-dev-session=false'],
    { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' } });
  base = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    try { if ((await fetch(base + '/api/x')).status === 404) break; } catch { /* startet noch */ }
    if (i > 240) throw new Error('Der Testserver startet nicht.');
    await new Promise(r => setTimeout(r, 250));
  }
});
after(async () => {
  if (proc) { // unter Windows den ganzen Prozessbaum beenden, sonst bleibt die Datenbank gesperrt
    const gone = new Promise(r => proc.once('exit', r));
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F']); else proc.kill();
    await Promise.race([gone, new Promise(r => setTimeout(r, 5000))]);
  }
  for (let i = 0; i < 20; i++) {
    try { fs.rmSync(dir, { recursive: true, force: true }); break; } catch { await new Promise(r => setTimeout(r, 250)); }
  }
});

const png = n => new Blob([Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('bild' + n)])], { type: 'image/png' });
function client(ip = '10.0.0.1') {
  let cookie = '';
  return async (method, url, body) => {
    const headers = { cookie, 'CF-Connecting-IP': ip };
    if (body && !(body instanceof FormData)) { headers['content-type'] = 'application/json'; body = JSON.stringify(body); }
    const r = await fetch(base + url, { method, headers, body });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const type = r.headers.get('content-type') || '';
    return { status: r.status, type, body: type.startsWith('application/json') ? await r.json() : await r.arrayBuffer() };
  };
}
const act = (o, file) => { const f = new FormData(); for (const [k, v] of Object.entries({ km: 10, date: '2026-01-05', ...o })) f.set(k, v); if (file) f.set('file', file, 'a.png'); return f; };
const S = DEFAULT_SPORTS.map((s, i) => ({ ...s, id: 's' + i }));
const byName = n => S.find(s => s.name === n).id;

test('Gewichtung: Inliner 1, Joggen 1,5, Schwimmen 5, Fahrrad 0,5, E-Bike 0,2', () => {
  assert.deepEqual(S.map(s => [s.name, pointsFor(10, s.weight)]), [['Inliner', 10], ['Joggen', 15], ['Schwimmen', 50], ['Fahrrad', 5], ['E-Bike', 2]]);
  assert.equal(pointsFor(3.3, 0.2), 0.66);
});
test('Zahleneingabe', () => {
  assert.equal(parseNumber('10,5'), 10.5); assert.equal(parseNumber('10.5'), 10.5);
  assert.equal(parseNumber('1.500', true), 1500); assert.equal(parseNumber('750', true), 750);
  assert.ok(Number.isNaN(parseNumber('abc'))); assert.ok(Number.isNaN(parseNumber('-3')));
});
test('Rangliste, Serie, Wochen und Bestmarken', () => {
  const now = new Date(2026, 11, 26); // Samstag
  assert.equal(periodStart('woche', now), '2026-12-21');
  const A = (member, sport, km, date, counted = true) => ({ member, sport: byName(sport), km, date, counted });
  const g = { sports: S, members: ['a', 'b', 'c'].map(id => ({ id, name: id })), activities: [
    A('a', 'Joggen', 10, '2026-12-21'), A('b', 'Schwimmen', 3, '2026-12-22'), A('c', 'Joggen', 50, '2026-12-22', false),
    A('a', 'Fahrrad', 100, '2026-12-20'), A('a', 'E-Bike', 10, '2026-12-08'), A('b', 'Inliner', 4, '2026-11-30')] };
  assert.deepEqual(ranking(g, { period: 'woche' }, now).map(r => [r.member.id, r.value, r.rank]), [['a', 15, 1], ['b', 15, 1], ['c', 0, 3]]);
  assert.deepEqual(ranking(g, {}, now).map(r => [r.member.id, r.value]), [['a', 67], ['b', 19], ['c', 0]]);
  assert.equal(ranking(g, { metric: 'km' }, now)[0].value, 120);
  assert.equal(ranking(g, { before: '2026-12-21' }, now)[0].value, 52);
  assert.equal(ranking(g, { sport: byName('Schwimmen') }, now)[0].member.id, 'b');
  assert.equal(streak('a', g.activities, now), 3); // 21.12., 20.12. (Vorwoche), 8.12.
  assert.equal(streak('b', g.activities, now), 1);
  assert.equal(streak('c', g.activities, now), 0);
  const w = weekly(g, 4, now);
  assert.deepEqual(w.map(x => [x.start, x.total]), [['2026-11-30', 4], ['2026-12-07', 2], ['2026-12-14', 50], ['2026-12-21', 30]]);
  assert.deepEqual(weekly(g, 2, now, 'b').map(x => x.total), [0, 15]);
  const r = records(g, now);
  assert.deepEqual(r.find(x => x.kind === 'woche'), { kind: 'woche', member: 'a', week: '2026-12-14', points: 50 });
  assert.deepEqual(r.find(x => x.kind === 'serie'), { kind: 'serie', member: 'a', weeks: 3 });
  assert.equal(r.find(x => x.kind === 'weit' && x.sport === byName('Joggen')).km, 10);
  assert.ok(suspicious({ km: 30, minutes: 60 }, S[1])); assert.ok(!suspicious({ km: 30, minutes: 60 }, { maxSpeed: null }));
});

test('Ausgelesene Werte umrechnen und prüfen', () => {
  const read = (o, taken = '2027-01-01', today = taken) => { const r = interpret({ sport: 'Joggen', distance: '10', unit: 'km', ...o }, S, taken, today); return [r.sport, r.km, r.minutes, r.date]; };
  const km = (distance, unit) => read({ distance, unit })[1];
  assert.deepEqual([km('8,42', 'km'), km('10.05', 'km'), km('1.234,5', 'm'), km('1.500', 'm'), km('2,150', 'm'), km('750', 'Meter'), km('6.20', 'Miles'), km('24,9', 'Kilometer')],
    [8.42, 10.05, 1.235, 1.5, 2.15, 0.75, 9.978, 24.9]);
  assert.deepEqual([km('8', 'kcal'), km('', 'km'), km(null, null), km('5000', 'km')], [null, null, null, null]);
  assert.equal(read({ hours: 1, minutes: 5, seconds: 43 })[2], 66); assert.equal(read({ hours: 99 })[2], null);
  const date = (o, ...d) => read(o, ...d)[3];
  assert.equal(date({ relative_day: 'heute' }), '2027-01-01'); assert.equal(date({ relative_day: 'Yesterday' }), '2026-12-31');
  assert.equal(date({ relative_day: 'heute' }, '2026-12-20', '2027-01-01'), '2026-12-20', 'älterer Screenshot');
  assert.equal(date({ day: 26, month: 12 }), '2026-12-26', 'ohne Jahr: letztes Jahr'); assert.equal(date({ day: 28, month: 12, year: 26 }), '2026-12-28');
  assert.equal(date({ day: 31, month: 2, year: 2026 }), null); assert.equal(date({ day: 5, month: 1, year: 2027 }), null, 'Zukunft'); assert.equal(date({}), null);
  assert.equal(read({ sport: 'Tauchen' })[0], null);
  for (const x of [null, 'Unsinn', {}, { sport: null, distance: null, minutes: 20, relative_day: 'heute' }]) assert.deepEqual(interpret(x, S, '2027-01-01', '2027-01-01'), { sport: null, km: null, minutes: null, date: null });
});
test('Auslesen: nur für Mitglieder, speichert nichts, mit Tagesgrenze', async () => {
  const c = client('10.0.0.7'), { code } = (await c('POST', '/api/groups', { name: 'Lesen', person: 'Ada' })).body, g = `/api/g/${code}`;
  const form = (file, o = {}) => { const f = new FormData(); for (const [k, v] of Object.entries({ today: '2026-12-31', taken: '2026-12-30', ...o })) f.set(k, v); if (file) f.set('file', file, 'a.png'); return f; };
  const s = (await c('GET', g)).body, run = s.sports.find(x => x.name === 'Joggen').id;
  assert.deepEqual((await c('POST', g + '/read', form(png(1)))).body, { sport: run, km: 8.42, minutes: 46, date: '2026-12-29' });
  assert.equal((await client('10.0.0.8')('POST', g + '/read', form(png(1)))).status, 401);
  assert.equal((await c('POST', g + '/read', form())).status, 400);
  assert.equal((await c('POST', g + '/read', form(new Blob(['<svg onload=1>'.repeat(3)])))).status, 400);
  assert.equal((await c('POST', g + '/read', form(png('kaputt')))).status, 503);
  const after = (await c('GET', g)).body;
  assert.equal(after.version, s.version); assert.equal(after.activities.length, 0);
  const rest = await Promise.all(Array.from({ length: 39 }, () => c('POST', g + '/read', form(png(1))).then(r => r.status)));
  assert.equal(rest.filter(x => x === 200).length, 38); assert.equal(rest.filter(x => x === 429).length, 1);
});

test('Ablauf: Gruppe, Beitritt, Einträge, Nachweis und Rechte', async () => {
  const chef = client(), eva = client(), fremd = client();
  const { code } = (await chef('POST', '/api/groups', { name: 'Test', person: 'Chef' })).body, g = `/api/g/${code}`;
  assert.deepEqual((await eva('GET', g)).body, { code, name: 'Test', joined: false, open: true, count: 1 });
  assert.equal((await eva('POST', g + '/join', { name: 'chef' })).status, 409);
  assert.equal((await eva('POST', g + '/join', { name: 'Eva' })).status, 200);
  const s0 = (await chef('GET', g)).body, sp = n => s0.sports.find(s => s.name === n).id;
  assert.deepEqual(s0.sports.map(s => [s.name, s.weight, s.unit]), [['Inliner', 1, 'km'], ['Joggen', 1.5, 'km'], ['Schwimmen', 5, 'm'], ['Fahrrad', 0.5, 'km'], ['E-Bike', 0.2, 'km']]);
  assert.deepEqual((await chef('GET', `${g}?v=${s0.version}`)).body, { same: true });
  const run = sp('Joggen');
  assert.equal((await eva('POST', g + '/activities', act({ sport: run }))).status, 400, 'ohne Screenshot');
  assert.equal((await eva('POST', g + '/activities', act({ sport: run }, new Blob(['<svg onload=1>'.repeat(3)])))).status, 400, 'kein Bild');
  assert.equal((await eva('POST', g + '/activities', act({ sport: run, date: '2999-01-01' }, png(1)))).status, 400);
  assert.equal((await eva('POST', g + '/activities', act({ sport: run, km: -2 }, png(1)))).status, 400);
  assert.equal((await eva('POST', g + '/activities', act({ sport: 'gibtsnicht' }, png(1)))).status, 400);
  assert.equal((await eva('POST', g + '/activities', act({ sport: run }, png(1)))).status, 200);
  assert.equal((await chef('POST', g + '/activities', act({ sport: run }, png(1)))).status, 409, 'doppelter Screenshot');
  assert.equal((await fremd('POST', g + '/activities', act({ sport: run }, png(9)))).status, 401);
  const s = (await eva('GET', g)).body, a = s.activities[0];
  assert.equal(s.me.admin, false); assert.notEqual(s.version, s0.version);
  const img = await chef('GET', `${g}/img/${a.img}`);
  assert.equal(img.type, 'image/png'); assert.equal(img.body.byteLength, 13);
  assert.equal((await fremd('GET', `${g}/img/${a.img}`)).status, 401, 'Bilder nur für Mitglieder');
  assert.equal((await chef('POST', `${g}/activities/${a.id}`, act({ sport: run }))).status, 403);
  assert.equal((await eva('POST', `${g}/activities/${a.id}`, act({ sport: run, km: 12 }))).status, 200);
  assert.equal((await eva('POST', `${g}/activities/${a.id}/kudos`, { on: true })).status, 400, 'kein Eigenlob');
  assert.equal((await chef('POST', `${g}/activities/${a.id}/kudos`, { on: true })).status, 200);
  assert.equal((await eva('POST', `${g}/activities/${a.id}/counted`, { counted: false })).status, 403);
  assert.equal((await chef('POST', `${g}/activities/${a.id}/counted`, { counted: false })).status, 200);
  const s2 = (await chef('GET', g)).body;
  assert.equal(s2.activities[0].km, 12); assert.equal(s2.activities[0].counted, false); assert.deepEqual(s2.activities[0].kudos, [s2.me.id]);

  // Sportarten und Gewichte: nur die Leitung
  const velo = { name: 'Rudern', weight: 2, unit: 'km', icon: 'rudern', maxSpeed: null };
  assert.equal((await eva('POST', g + '/sports', velo)).status, 403);
  assert.equal((await chef('POST', g + '/sports', velo)).status, 200);
  assert.equal((await chef('POST', g + '/sports', { ...velo, name: 'rudern' })).status, 409);
  assert.equal((await chef('POST', g + '/sports', { ...velo, name: 'Ski', weight: 0 })).status, 400);
  const s3 = (await chef('GET', g)).body, row = s3.sports.find(x => x.name === 'Rudern');
  assert.deepEqual([row.weight, row.slot, row.active], [2, 5, true]);
  assert.equal((await eva('PATCH', `${g}/sports/${run}`, { ...s0.sports[1], weight: 9 })).status, 403);
  assert.equal((await chef('PATCH', `${g}/sports/${run}`, { ...s0.sports[1], weight: 2.5 })).status, 200);
  assert.equal((await chef('DELETE', `${g}/sports/${run}`)).status, 409, 'hat Einträge');
  assert.equal((await chef('PATCH', `${g}/sports/${run}`, { ...s0.sports[1], active: false })).status, 200);
  assert.equal((await eva('POST', g + '/activities', act({ sport: run }, png(2)))).status, 400, 'ausgeblendet');
  assert.equal((await eva('POST', `${g}/activities/${a.id}`, act({ sport: run, km: 13 }))).status, 200, 'alter Eintrag bleibt änderbar');
  assert.equal((await chef('DELETE', `${g}/sports/${row.id}`)).status, 200);
  for (const n of ['A', 'B', 'C']) assert.equal((await chef('POST', g + '/sports', { ...velo, name: n })).status, 200);
  assert.equal((await chef('POST', g + '/sports', { ...velo, name: 'D' })).status, 409, 'höchstens 8');

  // Einstellungen, Ziel, Beitritt
  assert.equal((await eva('PATCH', g, { name: 'x' })).status, 403);
  assert.equal((await chef('PATCH', g, { name: 'Neu', open: false, goal: { name: 'Ziel', points: 500, date: '2027-03-01' } })).status, 200);
  const s4 = (await chef('GET', g)).body;
  assert.deepEqual([s4.name, s4.open, s4.goal], ['Neu', false, { name: 'Ziel', points: 500, date: '2027-03-01' }]);
  assert.equal((await fremd('POST', g + '/join', { name: 'Spät' })).status, 403, 'Beitritt geschlossen');

  // Zugang: persönlicher Link, neuer Link, Leitung weitergeben
  const handy = client();
  assert.equal((await handy('POST', g + '/login', { token: 'falsch' })).status, 403);
  assert.equal((await handy('POST', g + '/login', { token: s.me.token })).status, 200);
  assert.equal((await handy('GET', g)).body.me.name, 'Eva');
  assert.equal((await eva('POST', `${g}/members/${s.me.id}/link`)).status, 403);
  const neu = (await chef('POST', `${g}/members/${s.me.id}/link`)).body.token;
  assert.equal((await eva('GET', g)).body.joined, false, 'alter Link gilt nicht mehr');
  assert.equal((await eva('POST', g + '/login', { token: neu })).status, 200);
  assert.equal((await chef('PATCH', `${g}/members/${s4.me.id}`, { admin: false })).status, 409, 'letzte Leitung');
  assert.equal((await chef('DELETE', `${g}/members/${s4.me.id}`)).status, 409);
  assert.equal((await chef('PATCH', `${g}/members/${s.me.id}`, { admin: true })).status, 200);
  assert.equal((await eva('GET', g)).body.me.admin, true);
  assert.equal((await chef('PATCH', `${g}/members/${s.me.id}`, { admin: false })).status, 200);

  // Entfernen und löschen
  assert.equal((await eva('DELETE', `${g}/members/${s4.me.id}`)).status, 403);
  assert.equal((await chef('DELETE', `${g}/members/${s.me.id}`)).status, 200);
  assert.equal((await eva('GET', g)).body.joined, false);
  assert.equal((await chef('GET', g)).body.activities.length, 0);
  assert.equal((await chef('GET', `${g}/img/${a.img}`)).status, 404, 'Bild mit gelöscht');
  assert.equal((await chef('DELETE', g)).status, 200);
  assert.equal((await chef('GET', g)).status, 404);
});
test('Beispielgruppe und Begrenzung neuer Gruppen', async () => {
  const c = client('10.0.0.2'), { code } = (await c('POST', '/api/demo')).body, s = (await c('GET', `/api/g/${code}`)).body;
  assert.equal(s.members.length, 5); assert.equal(s.activities.length, 35); assert.equal(s.goal.points, 600);
  assert.ok(s.activities.some(a => a.kudos.length));
  assert.equal((await c('GET', `/api/g/${code}/img/${s.activities[0].img}`)).type, 'image/svg+xml');
  const codes = [];
  for (let i = 0; i < 19; i++) codes.push((await c('POST', '/api/groups', { name: 'G' + i, person: 'P' })).status);
  assert.ok(codes.every(x => x === 200));
  assert.equal((await c('POST', '/api/groups', { name: 'zu viel', person: 'P' })).status, 429);
  assert.equal((await client('10.0.0.3')('POST', '/api/groups', { name: 'anderer Anschluss', person: 'P' })).status, 200);
  const other = client('10.0.0.1'); // fremde Seite darf nichts ändern
  const r = await fetch(base + '/api/groups', { method: 'POST', headers: { origin: 'https://boese.example', 'content-type': 'application/json' }, body: '{"name":"x","person":"y"}' });
  assert.equal(r.status, 403); void other;
});
