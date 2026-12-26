// Prüfregeln und Beispieldaten, gemeinsam für den Server und die Testversion im Browser.
import { SPORTS, SPORT_KEYS, isoDate } from './scoring.js';

const ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789'; // 31 Zeichen, ohne verwechselbare
export function newId(n = 10) {
  let s = '';
  while (s.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n))) if (b < 248 && s.length < n) s += ALPHA[b % 31];
  return s;
}
export function cleanText(v, max, label) {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  if (!s) throw new Error(`${label} fehlt.`);
  if (s.length > max) throw new Error(`${label} ist zu lang (höchstens ${max} Zeichen).`);
  return s;
}
export function checkName(names, name) {
  const low = s => s.toLocaleLowerCase('de');
  if (names.some(n => low(n) === low(name)))
    throw Object.assign(new Error('Diesen Namen gibt es in der Gruppe schon. Bist du das? Dann öffne deinen persönlichen Link. Sonst nimm bitte einen anderen Namen.'), { status: 409 });
}
// Dateityp am Inhalt erkennen, nicht an der Endung
export function imageExt(b) {
  const at = (i, ...v) => v.every((x, j) => b[i + j] === x);
  if (b.length < 12) return null;
  if (at(0, 0xff, 0xd8, 0xff)) return 'jpg';
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'webp';
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return 'gif';
  return null;
}
export function checkActivity(form) {
  const sport = String(form.get('sport') ?? '');
  if (!SPORT_KEYS.includes(sport)) throw new Error('Bitte eine Sportart wählen.');
  const km = Math.round(Number(form.get('km')) * 1000) / 1000;
  if (!(km > 0)) throw new Error('Bitte eine Strecke größer als 0 angeben.');
  if (km > SPORTS[sport].maxKm) throw new Error(`Mehr als ${SPORTS[sport].maxKm} km auf einmal? Bitte die Strecke prüfen.`);
  const raw = form.get('minutes'), minutes = raw ? Math.round(Number(raw)) : null;
  if (minutes !== null && !(minutes > 0 && minutes <= 2880)) throw new Error('Bitte die Dauer prüfen.');
  const date = String(form.get('date') ?? ''), t = new Date(date + 'T00:00:00Z');
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || isNaN(t) || t.toISOString().slice(0, 10) !== date) throw new Error('Bitte ein gültiges Datum angeben.');
  if (t.getTime() > Date.now() + 14 * 3600e3) throw new Error('Das Datum liegt in der Zukunft.');
  return { sport, km, minutes, date, note: String(form.get('note') ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) };
}
export function checkSettings(b) {
  const name = cleanText(b.name, 60, 'Der Gruppenname'), factors = {};
  for (const k of SPORT_KEYS) {
    const f = Number(b.factors?.[k]);
    if (!(f > 0 && f <= 1000)) throw new Error(`Bitte Punkte für ${SPORTS[k].name} zwischen 0,1 und 1000 angeben.`);
    factors[k] = Math.round(f * 100) / 100;
  }
  return { name, factors };
}
export const DUPLICATE = 'Dieser Screenshot wurde in der Gruppe schon einmal eingereicht.';

const DEMO = {
  Lena: [['laufen', 8.2, 47, 0], ['schwimmen', 1.5, 41, 3], ['laufen', 12, 71, 8], ['schwimmen', 1.2, 34, 15]],
  Murat: [['rad', 42.5, 112, 1], ['rad', 28, 75, 6], ['laufen', 5, 31, 12]],
  Sophie: [['inliner', 18.4, 66, 0], ['schwimmen', 0.8, 24, 5], ['inliner', 22, 80, 20]],
  Jonas: [['laufen', 5.5, 36, 2], ['rad', 31, 25, 4]],
};
// Erfundene Einträge mit gezeichneten Beispielbildern
export const demoMembers = () => Object.entries(DEMO).map(([name, list]) => ({ name, activities: list.map(([sport, km, minutes, ago]) => {
  const d = new Date(); d.setDate(d.getDate() - ago);
  const date = isoDate(d);
  return { sport, km, minutes, date, created: new Date(d - 3600e3).toISOString(), svg: `<svg xmlns="http://www.w3.org/2000/svg" width="540" height="960" viewBox="0 0 540 960" font-family="Arial,sans-serif">
<rect width="540" height="960" fill="#f3f5f9"/><rect width="540" height="430" fill="#cfe0d2"/>
<path d="M70 340C120 180 220 330 270 210S420 110 460 240 330 380 200 370" fill="none" stroke="#14306e" stroke-width="10" stroke-linecap="round"/>
<text x="40" y="510" font-size="30" fill="#4b5670">${name}, ${date.split('-').reverse().join('.')}</text>
<text x="40" y="590" font-size="56" font-weight="700" fill="#101a33">${SPORTS[sport].name}</text>
<text x="40" y="700" font-size="84" font-weight="700" fill="#14306e">${String(km).replace('.', ',')} km</text>
<rect x="40" y="800" width="460" height="90" rx="12" fill="#ffe1d8"/><text x="270" y="857" font-size="32" text-anchor="middle" fill="#8a2a10">Beispielbild, kein echter Beleg</text></svg>` };
}) }));
