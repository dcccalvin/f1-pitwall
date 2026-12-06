// Checks the race classification and championship tally against real cases:
//   - reading the FIA's decision documents (fields and penalties)
//   - which decisions F1's feed never carried (Abu Dhabi 2026: only Norris's, after the race)
//   - the result and championships with them: Norris P4 -> P5, Russell P4, Red Bull back
//     ahead of McLaren (485 to 484)
//   - nothing added twice once Jolpica has it, and nothing from the future in a replay
// Uses tools/fixtures/abu-dhabi-2026.json, and the Abu Dhabi race recording if it's there.
// Run: npm run check:standings [recordings folder]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decisionPenalty, afterFeed, classify, reorder, sameEvent, sessionGroup, settledBy } from '../public/js/classification.js';
import { investigations } from '../public/js/investigations.js';
import { liveStandings } from '../public/js/championship.js';
import { parseDecision, parseList } from '../server/stewards.js';
import { findFix, applyFix } from '../server/standings.js';
import { readRecording } from '../server/replay.js';
import { applyMessage, INIT } from '../public/js/merge.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const fx = JSON.parse(fs.readFileSync(path.join(root, 'tools/fixtures/abu-dhabi-2026.json'), 'utf8'));
const clone = (x) => JSON.parse(JSON.stringify(x));

// ---------------------------------------------------------------- decisions
const pen = (t) => JSON.stringify(decisionPenalty(t));
check(pen('5 second time penalty.') === '{"kind":"time","secs":5}', 'decision: 5 second time penalty');
check(pen('10 second time penalty and 2 penalty points') === '{"kind":"time","secs":10}', 'decision: 10 s and penalty points');
check(pen('Drive through penalty (converted to a 20 second time penalty)') === '{"kind":"time","secs":20}', 'decision: drive-through converted after the race');
check(pen('Disqualified from the results of the Race.') === '{"kind":"dsq","secs":0}', 'decision: disqualified');
check(decisionPenalty('No further action.') === null && decisionPenalty('Driver: Reprimand (Driving).') === null && decisionPenalty('The competitor is fined €5,000.') === null, 'decision: no further action, reprimand and fine change nothing');
check(pen('FIA STEWARDS: 10 SECOND STOP/GO PENALTY FOR CAR 14 (ALO)') === '{"kind":"sg","secs":30}', 'race control: stop-go');

const doc = parseDecision(['2026 ABU DHABI GRAND PRIX', 'Document', '62', 'No', 'Driver', '1 - Lando Norris', 'Competitor', 'McLaren Mastercard F1 Team', 'Time', '18:29', 'Session', 'Race',
  'Fact', 'Car 1 left the track at Turn 6 at 18:29, while defending a position and gained a lasting', 'advantage.', 'Infringement', 'Breach of Article B1.8.6 of the FIA F1 Regulations.',
  'Decision', '5 second time penalty.', 'Reason', 'The Stewards heard from the driver of Car 1 ...'].join('\n'));
check(doc.num === '1' && doc.driver === 'Lando Norris' && doc.session === 'Race' && doc.decision === '5 second time penalty.' && /lasting advantage/.test(doc.fact), 'document: driver, session, decision and fact');
const one = parseDecision('No / Driver\n87 - Oliver Bearman\nSession\nQualifying\nDecision\nThe competitor is fined €5,000.\nReason\n...');
check(one.num === '87' && one.session === 'Qualifying', 'document: "No / Driver" on one line');
const list = parseList(`<div class="event-title active">Abu Dhabi Grand Prix</div><ul>
  <li class="document-row key-62">  <a href="/system/files/decision-document/x_-_infringement_-_car_1.pdf" download><div class="title">
  Doc 62 - Infringement - Car 1 - Leaving the track and gaining an advantage
  </div><div class="published">Published on <span  class="date-display-single">06.12.26 18:35</span> CET  </div></a></li>
  <li class="document-row key-58">  <a href="/system/files/decision-document/x_-_summons.pdf" download><div class="title">Doc 58 - Summons - Car 63 - Leaving the track</div><div class="published">Published on <span  class="date-display-single">06.12.26 16:02</span> CET</div></a></li>
  </ul><div class="event-title">Qatar Grand Prix</div>`);
check(list.event === 'Abu Dhabi Grand Prix' && list.docs.length === 1 && list.docs[0].car === '1' && list.docs[0].published === '2026-12-06T17:35:00.000Z', 'documents page: decisions only, published time in UTC');
check(sameEvent('São Paulo Grand Prix', 'Sao Paulo Grand Prix') && !sameEvent('Qatar Grand Prix', 'Abu Dhabi Grand Prix'), 'event names match without accents');
check(['Race', 'Reconnaissance Laps', 'Formation Lap', 'Sprint', 'Sprint Qualifying', 'Qualifying', 'Free Practice 2', ''].map(sessionGroup).join(',') === 'race,race,race,sprint,sprint qualifying,qualifying,practice,', 'sessions: reconnaissance and formation laps belong to the race');

// ---------------------------------------------------------------- reorder
const rows = [{ num: 'A', laps: 58, time: 0 }, { num: 'B', laps: 58, time: 8.79 }, { num: 'C', laps: 58, time: 9.533 }, { num: 'D', laps: 57, time: null }, { num: 'E', laps: 57, time: null }, { num: 'F', laps: 20, time: null, out: true }];
check(reorder(rows, { B: { secs: 5 } }).join('') === 'ACBDEF', 'reorder: 5 s drops a car behind the one 0.7 s back');
check(reorder(rows, { D: { secs: 30 } }).join('') === 'ABCDEF', 'reorder: a lapped car without a time stays put');
check(reorder(rows, { A: { dsq: true } }).join('') === 'BCDEF', 'reorder: a disqualified car is left out');

// ---------------------------------------------------------------- the Abu Dhabi race
check(fx.standings.drivers.find((d) => d.code === 'LAW').teamId === 'rb', "Lawson's points go to Racing Bulls (his team at the last race), not Red Bull");
const texts = ['FIA STEWARDS: 5 SECOND TIME PENALTY FOR CAR 10 (GAS) - CAUSING A COLLISION (17:04:14)', 'FIA STEWARDS: 5 SECOND TIME PENALTY FOR CAR 18 (STR) - TRACK LIMITS',
  'FIA STEWARDS: PENALTY SERVED - 5 SECOND TIME PENALTY FOR CAR 10 (GAS) (17:04:14)', 'FIA STEWARDS: 5 SECOND TIME PENALTY FOR CAR 30 (LAW) - TRACK LIMITS',
  'FIA STEWARDS: 5 SECOND TIME PENALTY FOR CAR 23 (ALB) - TRACK LIMITS', 'FIA STEWARDS: TURN 6 INCIDENT INVOLVING CAR 1 (NOR) WILL BE INVESTIGATED AFTER THE RACE - LEAVING THE TRACK AND GAINING AN ADVANTAGE (18:28:59)'];
const post = afterFeed(fx.stewards.decisions, texts, 'Race');
check(post.length === 1 && post[0].doc === 62, `after the feed: only Norris's (${post.map((d) => d.doc).join(', ')})`);
check(afterFeed(fx.stewards.decisions, texts, 'Sprint').length === 0, 'after the feed: a race decision is not a sprint one');

const dir = process.argv[2] || path.join(root, 'recordings');
const file = path.join(dir, '2026-12-06_Abu_Dhabi_Grand_Prix_Race.jsonl');
if (fs.existsSync(file)) {
  const entries = readRecording(file);
  const at = (iso) => {
    const until = iso ? Date.parse(iso) : Infinity;
    const st = {};
    for (const e of entries) { if (e.t > until) break; applyMessage(st, e.type === 'init' ? INIT : e.topic, e.data); }
    return st;
  };
  const end = at(null);
  const tla = (n) => end.DriverList?.[n]?.Tla;
  const r = classify(end, { stewards: fx.stewards });
  check(r.post.length === 1 && r.order.slice(3, 5).map(tla).join(' ') === 'RUS NOR', `result: ${r.order.slice(0, 6).map(tla).join(' ')}`);
  check(classify(end, {}).order.slice(3, 5).map(tla).join(' ') === 'NOR RUS', 'result without the documents: F1\'s order');
  const norCase = (st) => investigations(st).find((x) => x.status === 'after' && x.cars.some((c) => c.num === '1'));
  check(settledBy(end, fx.stewards)(norCase(end))?.doc === 62, 'Norris\'s "after the race" case is settled by document 62');
  const recon = investigations(end).find((x) => x.status === 'after' && x.cars.some((c) => c.num === '51'));
  check(recon && settledBy(end, fx.stewards)(recon)?.doc === 60, 'car 51\'s practice start ("Reconnaissance Laps") is settled by document 60');

  const sch = { races: [{ round: 23, name: 'Abu Dhabi Grand Prix', date: '2026-12-06' }], sessions: [] };
  const team = (live, id) => live.teams.get(id);
  // Jolpica without the race (as during it), with it, and with it corrected.
  const before = clone(fx.standings);
  const pts = new Map(before.last.results.map((x) => [x.code, x.points]));
  for (const d of before.drivers) d.points -= pts.get(d.code) || 0;
  for (const t of before.teams) t.points -= before.last.results.filter((x) => x.teamId === t.id).reduce((a, x) => a + x.points, 0);
  before.round = 22; before.last = { ...before.last, round: 22 };
  const prov = liveStandings(end, before, sch, { stewards: fx.stewards });
  check(prov?.mode === 'provisional' && team(prov, 'red_bull').now === 485 && team(prov, 'mclaren').now === 484, `provisional: Red Bull ${team(prov, 'red_bull')?.now}, McLaren ${team(prov, 'mclaren')?.now}`);
  const corr = liveStandings(end, fx.standings, sch, { stewards: fx.stewards });
  check(corr?.mode === 'corrected' && corr.rows.get('NOR').delta === -2 && corr.rows.get('RUS').delta === 2 && team(corr, 'red_bull').newPos < team(corr, 'mclaren').newPos, 'Jolpica without the decision: Norris −2, Russell +2, Red Bull ahead');
  check(liveStandings(end, fx.standings, sch, {}) === null, 'Jolpica and no documents: Jolpica stands');

  const fix = await findFix(fx.standings, fx.stewards, end);
  const done = applyFix(fx.standings, fix);
  const t3 = done.teams.find((t) => t.pos === 3);
  check(done.corrected && t3.id === 'red_bull' && t3.points === 485 && done.last.results.find((x) => x.code === 'NOR').pos === 5, `server: ${done.teams.slice(2, 4).map((t) => `${t.name} ${t.points}`).join(', ')}`);
  check(done.moved.teams.some((m) => m.id === 'mclaren' && m.to === 4), 'server: McLaren down to 4th');
  // Once Jolpica has it: no change, and the app's tally agrees.
  const again = applyFix(done, await findFix(done, fx.stewards, end));
  check(!again.corrected && again.teams.find((t) => t.id === 'mclaren').points === 484, 'Jolpica with the decision: nothing added twice (server)');
  check(liveStandings(end, done, sch, { stewards: fx.stewards }) === null, 'Jolpica with the decision: nothing added twice (app)');

  // During the race: unserved penalties count, the documents don't.
  const mid = at('2026-12-06T14:20:00Z');
  const m = classify(mid, { stewards: fx.stewards });
  check(m.post.length === 0 && m.extra['30']?.secs === 5 && !m.extra['1'], 'lap 50: Lawson\'s unserved 5 s counts, Norris\'s later penalty doesn\'t');
  // (Race control only sent "after the race" once the flag was out: mark the session running.)
  const running = { ...end, SessionStatus: { Status: 'Started' } };
  check(norCase(running) && !settledBy(running, fx.stewards)(norCase(running)), 'before the flag: Norris\'s case stays open');
  const lv = liveStandings(mid, before, sch, { stewards: fx.stewards });
  check(lv?.mode === 'live', 'lap 50: live tally');
} else {
  console.log(`(no Abu Dhabi race recording in ${dir}: skipped the recording checks)`);
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
