// Checks that every circuit with a known direction is drawn the right way round (not as
// its mirror image) and that turning and mirroring the map behave.
//   npm run check:maps            (uses cache/circuits, downloads any that are missing)
//   npm run check:maps -- 2025    (a given season's outlines)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIRECTION, projector, screenDirection } from '../public/js/trackgeo.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'cache', 'circuits');
const year = Number(process.argv[2]) || new Date().getFullYear();

async function outline(key) {
  for (const y of [year, year - 1, year - 2]) {
    const file = path.join(dir, `${key}-${y}.json`);
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  }
  for (const y of [year, year - 1, year - 2]) {
    const r = await fetch(`https://api.multiviewer.app/api/v1/circuits/${key}/${y}`, { headers: { 'user-agent': 'pitwall-dashboard' } }).catch(() => null);
    if (!r?.ok) continue;
    const text = await r.text();
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${key}-${y}.json`), text);
    await new Promise((ok) => setTimeout(ok, 400)); // go easy on MultiViewer
    return JSON.parse(text);
  }
  return null;
}

const way = (c, view) => {
  const { project } = projector(c, view);
  return screenDirection(c.x.map((x, i) => project(x, c.y[i])));
};

let bad = 0;
for (const [key, want] of Object.entries(DIRECTION)) {
  const c = await outline(key);
  if (!c) { console.log(`?    ${key}: no outline (offline?)`); continue; }
  const { corrected } = projector(c);
  const flipped = { ...c, y: c.y.map((y) => -y) }; // the same circuit, mirrored
  const problems = [
    corrected && 'outline comes out mirrored (the check puts it right, but the drawing is wrong)',
    way(c) !== want && `drawn ${way(c)}, should be ${want}`,
    way(flipped) !== want && 'a mirrored outline is not put right',
    [90, 180, 270].some((turn) => way(c, { turn }) !== want) && 'turning the map changes its direction',
    way(c, { mirror: true }) === want && 'mirroring the map does nothing',
  ].filter(Boolean);
  if (problems.length) bad++;
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${key.padStart(3)} ${(c.circuitName || '').padEnd(20)} ${want === 'cw' ? 'clockwise' : 'anti-clockwise'}${problems.length ? `: ${problems.join('; ')}` : ''}`);
}
console.log(bad ? `\n${bad} circuit(s) wrong` : '\nAll circuits the right way round');
process.exit(bad ? 1 : 0);
