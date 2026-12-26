// Punktesystem und Auswertung. Wird von Server, Browser und Tests gemeinsam benutzt.
//
// Grundidee: Eine Stunde in normalem Hobbytempo soll in jeder Sportart ungefähr
// gleich viel wert sein (85 bis 100 Punkte). Daraus ergeben sich die Punkte pro km.
export const SPORTS = {
  laufen:     { name: 'Laufen',     points: 10, hobby: 10,  maxSpeed: 22, maxKm: 200 },
  schwimmen:  { name: 'Schwimmen',  points: 40, hobby: 2.3, maxSpeed: 6,  maxKm: 40 },
  rad:        { name: 'Fahrrad',    points: 4,  hobby: 22,  maxSpeed: 48, maxKm: 600 },
  inliner:    { name: 'Inliner',    points: 5,  hobby: 17,  maxSpeed: 38, maxKm: 300 },
};
export const SPORT_KEYS = Object.keys(SPORTS);
export const defaultFactors = () => Object.fromEntries(SPORT_KEYS.map(k => [k, SPORTS[k].points]));

export const round1 = n => Math.round((n + Number.EPSILON) * 10) / 10;
export const pointsFor = (sport, km, factors) => round1(km * factors[sport]);

export const speed = a => (a.minutes ? a.km / (a.minutes / 60) : null);
export const suspicious = a => { const v = speed(a); return v !== null && v > SPORTS[a.sport].maxSpeed; };

// Datum immer als lokales JJJJ-MM-TT
export const isoDate = d =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function periodStart(period, now = new Date()) {
  if (period === 'woche') {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Montag
    return isoDate(d);
  }
  if (period === 'monat') return isoDate(new Date(now.getFullYear(), now.getMonth(), 1));
  return '';
}

export function ranking({ members, activities, factors }, { period = 'gesamt', metric = 'punkte', sport = 'alle' } = {}, now) {
  const from = periodStart(period, now);
  const rows = new Map(members.map(m => [m.id, {
    member: m, count: 0, points: 0, km: 0,
    sports: Object.fromEntries(SPORT_KEYS.map(k => [k, { km: 0, points: 0 }])),
  }]));
  for (const a of activities) {
    const r = rows.get(a.member);
    if (!r || !a.counted || a.date < from || (sport !== 'alle' && a.sport !== sport)) continue;
    const p = pointsFor(a.sport, a.km, factors);
    r.count++; r.points += p; r.km += a.km;
    r.sports[a.sport].km += a.km; r.sports[a.sport].points += p;
  }
  const val = r => (metric === 'km' ? Math.round(r.km * 100) / 100 : round1(r.points));
  const list = [...rows.values()].map(r => ({ ...r, value: val(r) }))
    .sort((a, b) => b.value - a.value || a.member.name.localeCompare(b.member.name, 'de'));
  list.forEach((r, i) => { r.rank = i && list[i - 1].value === r.value ? list[i - 1].rank : i + 1; });
  return list;
}

// Deutsche Zahleneingabe: "10,5" und "10.5" sind 10,5; bei Metern ist "1.500" tausendfünfhundert.
export function parseNumber(text, meters = false) {
  let s = String(text).trim().replace(/\s/g, '');
  if (meters && /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '');
  s = s.replace(',', '.');
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}
