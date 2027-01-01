// Erzeugt die PNG-Symbole der App (Startbildschirm am Handy) aus derselben Zeichnung wie public/icon.svg.
// Aufruf: node scripts/make-icons.js
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const RED = [199, 62, 39], WHITE = [255, 255, 255];
const BARS = [[17.5, 46.5, 21.5], [17.5, 37.5, 32], [17.5, 28.5, 42.5]]; // x von, x bis, y im 64er Raster
const R = 3.5, SS = 4;

const inBar = (x, y) => BARS.some(([a, b, cy]) => { const dx = Math.max(a, Math.min(b, x)) - x, dy = cy - y; return dx * dx + dy * dy <= R * R; });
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
      for (let i = 0; i < SS; i++) for (let j = 0; j < SS; j++) if (inBar(((px + (i + 0.5) / SS) / size) * 64, ((py + (j + 0.5) / SS) / size) * 64)) hit++;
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
