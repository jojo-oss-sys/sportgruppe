// Baut aus public/ die Testversion für GitHub Pages: relative Pfade, Daten nur im Browser.
import fs from 'node:fs';
fs.rmSync('dist', { recursive: true, force: true });
fs.cpSync('public', 'dist', { recursive: true });
const csp = "default-src 'self'; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'";
const src = fs.readFileSync('public/index.html', 'utf8');
const html = src.replace('<html lang="de">', '<html lang="de" data-mode="local">')
  .replaceAll('="/', '="./')
  .replace('<title>', `<meta http-equiv="Content-Security-Policy" content="${csp}">\n<title>`);
if (!html.includes('data-mode="local"')) throw new Error('index.html passt nicht mehr zum Bauskript');
fs.writeFileSync('dist/index.html', html);
console.log('dist/ ist fertig');
