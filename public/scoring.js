// Gemeinsame Rechenregeln für Server, Browser und Tests.
// Punkte = Kilometer × Gewichtung der Sportart. Inliner ist der Maßstab: 1 km = 1 Punkt.

export const MAX_SPORTS = 8; // so viele gut unterscheidbare Farben gibt es
export const ICONS = ['inliner', 'laufen', 'schwimmen', 'rad', 'ebike', 'wandern', 'rudern', 'ski', 'stern'];

// Vorbelegung jeder neuen Gruppe. Die Leitung kann alles in der App ändern.
// unit: Eingabe in km oder m. maxSpeed: ab diesem Schnitt (km/h) erscheint ein Prüfhinweis.
export const DEFAULT_SPORTS = [
  { name: 'Inliner', weight: 1, unit: 'km', icon: 'inliner', maxSpeed: 38 },
  { name: 'Joggen', weight: 1.5, unit: 'km', icon: 'laufen', maxSpeed: 22 },
  { name: 'Schwimmen', weight: 5, unit: 'm', icon: 'schwimmen', maxSpeed: 6 },
  { name: 'Fahrrad', weight: 0.5, unit: 'km', icon: 'rad', maxSpeed: 48 },
  { name: 'E-Bike', weight: 0.2, unit: 'km', icon: 'ebike', maxSpeed: 45 },
];

export const round = (n, d = 2) => Math.round((n + Number.EPSILON) * 10 ** d) / 10 ** d;
export const pointsFor = (km, weight) => round(km * weight);
export const speed = a => (a.minutes ? a.km / (a.minutes / 60) : null);
export const suspicious = (a, sport) => { const v = speed(a); return !!sport?.maxSpeed && v !== null && v > sport.maxSpeed; };

// Datum immer als lokales JJJJ-MM-TT
export const isoDate = d =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const parseDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (iso, n) => { const d = parseDate(iso); d.setDate(d.getDate() + n); return isoDate(d); };
export function weekStart(day) { // Montag der Woche
  const d = typeof day === 'string' ? parseDate(day) : new Date(day.getFullYear(), day.getMonth(), day.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return isoDate(d);
}
export function periodStart(period, now = new Date()) {
  if (period === 'woche') return weekStart(now);
  if (period === 'monat') return isoDate(new Date(now.getFullYear(), now.getMonth(), 1));
  return '';
}
const weights = sports => new Map(sports.map(s => [s.id, s.weight]));

// Rangliste. before: nur Einträge vor diesem Tag (für den Vergleich mit dem Stand der Vorwoche).
export function ranking({ members, activities, sports }, { period = 'gesamt', metric = 'punkte', sport = 'alle', before = '' } = {}, now = new Date()) {
  const from = periodStart(period, now), weight = weights(sports);
  const rows = new Map(members.map(m => [m.id, { member: m, count: 0, points: 0, km: 0, sports: {} }]));
  for (const a of activities) {
    const r = rows.get(a.member);
    if (!r || !a.counted || !weight.has(a.sport) || a.date < from || (before && a.date >= before) || (sport !== 'alle' && a.sport !== sport)) continue;
    const p = pointsFor(a.km, weight.get(a.sport)), s = (r.sports[a.sport] ??= { km: 0, points: 0 });
    r.count++; r.points += p; r.km += a.km; s.km += a.km; s.points += p;
  }
  const list = [...rows.values()].map(r => ({ ...r, value: metric === 'km' ? round(r.km) : round(r.points, 1) }))
    .sort((a, b) => b.value - a.value || a.member.name.localeCompare(b.member.name, 'de'));
  list.forEach((r, i) => { r.rank = i && list[i - 1].value === r.value ? list[i - 1].rank : i + 1; });
  return list;
}

// Wochen in Folge mit mindestens einem gewerteten Eintrag. Die laufende Woche darf noch leer sein.
export function streak(memberId, activities, now = new Date()) {
  const weeks = new Set(activities.filter(a => a.member === memberId && a.counted).map(a => weekStart(a.date)));
  let w = weekStart(now), n = 0;
  if (!weeks.has(w)) w = addDays(w, -7);
  while (weeks.has(w)) { n++; w = addDays(w, -7); }
  return n;
}

// Punkte je Woche für die letzten n Wochen, älteste zuerst. member: nur diese Person.
export function weekly({ activities, sports }, n = 8, now = new Date(), member = null) {
  const weight = weights(sports), first = addDays(weekStart(now), -7 * (n - 1));
  const weeks = Array.from({ length: n }, (_, i) => ({ start: addDays(first, 7 * i), total: 0, sports: {} }));
  for (const a of activities) {
    if (!a.counted || !weight.has(a.sport) || a.date < first || (member && a.member !== member)) continue;
    const w = weeks[Math.round((parseDate(weekStart(a.date)) - parseDate(first)) / 6048e5)];
    if (!w) continue;
    const p = pointsFor(a.km, weight.get(a.sport));
    w.total += p; w.sports[a.sport] = (w.sports[a.sport] || 0) + p;
  }
  return weeks;
}

// Bestmarken der Gruppe
export function records({ members, activities, sports }, now = new Date()) {
  const known = new Set(members.map(m => m.id)), weight = weights(sports), out = [];
  const ok = activities.filter(a => a.counted && known.has(a.member) && weight.has(a.sport));
  const top = map => [...map].sort((a, b) => b[1] - a[1])[0];
  const week = new Map(), count = new Map();
  for (const a of ok) {
    const k = `${a.member}|${weekStart(a.date)}`;
    week.set(k, (week.get(k) || 0) + pointsFor(a.km, weight.get(a.sport)));
    count.set(a.member, (count.get(a.member) || 0) + 1);
  }
  const w = top(week), c = top(count), s = top(new Map(members.map(m => [m.id, streak(m.id, ok, now)])));
  if (w) out.push({ kind: 'woche', member: w[0].split('|')[0], week: w[0].split('|')[1], points: round(w[1], 1) });
  if (s && s[1] > 1) out.push({ kind: 'serie', member: s[0], weeks: s[1] });
  if (c) out.push({ kind: 'oft', member: c[0], count: c[1] });
  for (const sp of sports) {
    const best = ok.filter(a => a.sport === sp.id).sort((a, b) => b.km - a.km)[0];
    if (best) out.push({ kind: 'weit', sport: sp.id, member: best.member, km: best.km, date: best.date });
  }
  return out;
}

// Deutsche Zahleneingabe: "10,5" und "10.5" sind 10,5; bei Metern ist "1.500" tausendfünfhundert.
export function parseNumber(text, meters = false) {
  let s = String(text).trim().replace(/\s/g, '');
  if (meters && /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '');
  s = s.replace(',', '.');
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}
