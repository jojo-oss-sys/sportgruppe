// Derselbe Server wie im Betrieb, nur mit einer nachgestellten KI. So laufen die Tests ohne Internet und ohne Kosten.
import app from '../src/worker.js';
const ANSWER = { sport: 'joggen', distance: '8,42', unit: 'km', duration_text: '46:28', hours: null, minutes: 46, seconds: 28, date_text: 'Gestern um 07:12', relative_day: 'gestern', day: null, month: null, year: null };
const AI = { run: async (model, input) => {
  const image = atob(input.messages[0].content[0].image_url.url.split(',')[1]);
  if (image.includes('kaputt')) throw new Error('Testfehler');
  return { choices: [{ message: { content: JSON.stringify(ANSWER) } }] };
} };
export default { fetch: (req, env, ctx) => app.fetch(req, { ...env, AI }, ctx) };
