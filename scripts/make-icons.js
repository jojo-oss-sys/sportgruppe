// Zeichnet das App-Symbol, ein S aus zwei Laufbahnen: public/icon.svg und die PNG-Dateien für den Startbildschirm am Handy.
// Das Logo in der Kopfzeile (logo() in public/ui.js) nutzt dieselben Linien.
// Aufruf: node scripts/make-icons.js
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const RED = [199, 62, 39], WHITE = [255, 255, 255];
// Je Bahn die Radien der oberen und unteren Kurve, im 64er Raster
const LANES = [[11.25, 4.95], [4.95, 11.25]], WIDTH = 4.5, SS = 4;
const TOP = [26.6, 23.9], BOTTOM = [37.4, 40.1], RIGHT = 45.5, LEFT = 18.5;

const n = v => String(Math.round(v * 100) / 100);
const svgPath = ([a, b]) => `M${RIGHT} ${n(TOP[1] - a)}H${TOP[0]}a${a} ${a} 0 0 0 0 ${n(2 * a)}H${BOTTOM[0]}a${b} ${b} 0 0 1 0 ${n(2 * b)}H${LEFT}`;
writeFileSync(new URL('../public/icon.svg', import.meta.url), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#c73e27"/><g fill="none" stroke="#fff" stroke-width="${WIDTH}" stroke-linecap="round">${LANES.map(l => `<path d="${svgPath(l)}"/>`).join('')}</g></svg>\n`);

// Für die PNG-Dateien: Ist ein Punkt höchstens eine halbe Linienbreite von einer Bahn entfernt?
const near = (dx, dy) => dx * dx + dy * dy <= (WIDTH / 2) ** 2;
const onLine = (x, y, x1, x2, cy) => near(Math.max(x1, Math.min(x2, x)) - x, cy - y);
const onCurve = (x, y, [cx, cy], r, left) => (left ? x <= cx : x >= cx) && Math.abs(Math.hypot(x - cx, y - cy) - r) <= WIDTH / 2;
const inMark = (x, y) => LANES.some(([a, b]) =>
  onLine(x, y, TOP[0], RIGHT, TOP[1] - a) || onCurve(x, y, TOP, a, true) || onLine(x, y, TOP[0], BOTTOM[0], TOP[1] + a)
  || onCurve(x, y, BOTTOM, b, false) || onLine(x, y, LEFT, BOTTOM[0], BOTTOM[1] + b));
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = buf => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(type, 4, 'latin1');
  const tail = Buffer.alloc(4); tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}
function png(size) {
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let py = 0; py < size; py++) {
    const row = py * (size * 3 + 1);
    for (let px = 0; px < size; px++) {
      let hit = 0;
      for (let i = 0; i < SS; i++) for (let j = 0; j < SS; j++) if (inMark(((px + (i + 0.5) / SS) / size) * 64, ((py + (j + 0.5) / SS) / size) * 64)) hit++;
      const t = hit / (SS * SS);
      for (let c = 0; c < 3; c++) raw[row + 1 + px * 3 + c] = Math.round(RED[c] + (WHITE[c] - RED[c]) * t);
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  writeFileSync(new URL(`../public/${name}`, import.meta.url), png(size));
  console.log(name, size);
}
