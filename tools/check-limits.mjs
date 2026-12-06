// Checks the deleted-lap reader (public/js/tracklimits.js) against race control
// messages F1 really sent, then reads every recording in recordings/ and lists what it
// finds, so a new wording shows up as "not understood".
//   npm run check:limits                  (or: node tools/check-limits.mjs <recordings folder>)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { trackLimits, deletionFor, onFinalWarning, summary } from '../public/js/tracklimits.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;
const check = (ok, what) => { if (!ok) { failed++; console.log(`  FAIL ${what}`); } };
const state = (msgs) => ({ RaceControlMessages: { Messages: msgs.map(([Utc, Message]) => ({ Utc: `2026-12-06T${Utc}`, Category: 'Other', Message })) } });

// Abu Dhabi 2026 race: Albon's three strikes (two on lap 23), the flag, a fourth, the penalty.
{
  const t = trackLimits(state([
    ['13:15:57', 'CAR 23 (ALB) TIME 1:51.165 DELETED - TRACK LIMITS AT TURN 1 LAP 2 17:05:21'],
    ['13:39:30', 'CAR 23 (ALB) TIME 1:30.732 DELETED - TRACK LIMITS AT TURN 1 LAP 23 17:38:04'],
    ['13:39:38', 'CAR 23 (ALB) TIME 1:30.732 DELETED - TRACK LIMITS AT TURN 4 LAP 23 17:38:12'],
    ['13:39:51', 'BLACK AND WHITE FLAG FOR CAR 23 (ALB) - TRACK LIMITS'],
    ['14:07:16', 'CAR 23 (ALB) TIME 1:31.406 DELETED - TRACK LIMITS AT TURN 1 LAP 41 18:05:48'],
    ['14:07:29', 'INCIDENT INVOLVING CAR 23 (ALB) NOTED - TRACK LIMITS'],
    ['14:08:13', 'FIA STEWARDS: 5 SECOND TIME PENALTY FOR CAR 23 (ALB) - TRACK LIMITS'],
    ['14:12:20', 'FIA STEWARDS: PENALTY SERVED - 5 SECOND TIME PENALTY FOR CAR 23 (ALB) - TRACK LIMITS'],
  ]))['23'];
  check(t?.laps.length === 4, 'Albon: four deletions');
  check(t?.strikes === 4, `Albon: four strikes (got ${t?.strikes})`);
  check(t?.laps[2].strike === 3 && t?.laps[2].turn === 4 && t?.laps[2].lap === 23, 'Albon: lap 23 at turn 4 is strike 3');
  check(t?.bw.length === 1 && t.bw[0].limits, 'Albon: black-and-white flag for track limits');
  check(t?.penalties.length === 1 && t.penalties[0].text === '5 s time penalty', `Albon: one 5 s penalty (got ${JSON.stringify(t?.penalties)})`);
  check(!onFinalWarning(t), 'Albon: penalised, so no longer on the final warning');
  check(deletionFor(t, 23, 90.732)?.strike === 2, 'Albon: lap 23 found in the lap history');
  check(deletionFor(t, 24, 90.1) === null, 'Albon: lap 24 not deleted');
}

// Pit laps, a lap number only, next-lap pairs and reinstatements (Abu Dhabi 2026 qualifying).
{
  const all = trackLimits(state([
    ['14:10:35', 'CAR 27 (HUL) LAP DELETED - TRACK LIMITS AT TURN 1 LAP 4 18:08:25'],
    ['14:12:22', 'CAR 27 (HUL) LAP 4 WILL BE REINSTATED'],
    ['14:16:47', 'CAR 12 (ANT) TIME 1:24.940 DELETED - TRACK LIMITS AT TURN 1 LAP 6 18:15:27'],
    ['14:17:42', 'CAR 51 (CAM) LAP DELETED - TRACK LIMITS AT TURN 2 LAP 9 18:15:53 (PIT)'],
    ['14:32:27', 'CAR 27 (HUL) TIME 1:25.196 DELETED - TRACK LIMITS AT TURN 16 LAP 9 18:30:43'],
    ['14:32:57', 'CAR 27 (HUL) LAP DELETED - TRACK LIMITS AT TURN 16 (NEXT LAP PIT)'],
  ]));
  const hul = all['27'], ant = all['12'], cam = all['51'];
  check(hul.laps[0].reinstated && hul.laps[0].strike === null, 'Hülkenberg: lap 4 reinstated, no strike');
  check(hul.laps[2].next && hul.laps[2].lap === 10 && hul.laps[2].pit, 'Hülkenberg: the next-lap deletion is lap 10, a pit lap');
  check(hul.strikes === 1, `Hülkenberg: one strike (got ${hul.strikes})`);
  check(deletionFor(hul, 4, null) === null && deletionFor(hul, 10, null)?.next, 'Hülkenberg: lap 4 is back, lap 10 is gone');
  check(ant.laps[0].secs === 84.94 && ant.laps[0].time === '1:24.940', 'Antonelli: the deleted time');
  check(cam.laps[0].pit && cam.laps[0].time === null && cam.laps[0].lap === 9, 'Colapinto: pit lap 9 with no time');
}

// Reinstated by time (Las Vegas 2026), a next lap with no number, other reasons, "CAR n (X) - TIME".
{
  const all = trackLimits(state([
    ['05:13:58', 'CAR 16 (LEC) TIME 1:40.101 DELETED - TRACK LIMITS AT TURN 8 LAP 38 21:11:08'],
    ['05:18:52', 'CAR 16 (LEC) TIME 1:40.101 WILL BE REINSTATED'],
    ['09:35:52', 'CAR 87 (BEA) TIME 1:30.992 DELETED - TRACK LIMITS AT TURN 16 LAP 3 13:34:51'],
    ['09:47:39', 'CAR 87 (BEA) - TIME 2:58.815 DELETED - TRACK LIMITS AT TURN 16 (NEXT LAP)'],
    ['13:16:21', 'CAR 51 (CAM) TIME 2:40.878 DELETED - DOUBLE YELLOW AT TURN 11 LAP 8 17:13:25'],
    ['13:21:33', 'CAR 1 (NOR) TIME 2:28.191 DELETED - TRACK LIMITS AT TURN 16 (NEXT LAP)'],
    ['14:28:26', 'BLACK AND WHITE FLAG FOR CAR 1 (NOR) - TRACK LIMITS'],
  ]));
  check(all['16'].strikes === 0 && all['16'].laps[0].reinstated, 'Leclerc: reinstated by time');
  check(all['87'].laps[1].lap === 4 && all['87'].laps[1].secs === 178.815 && all['87'].strikes === 1, 'Bearman: "CAR 87 (BEA) - TIME" read, next lap is lap 4');
  check(all['51'].laps[0].reason === 'Double yellow' && !all['51'].laps[0].limits && all['51'].strikes === 0, 'Colapinto: double yellow is not a strike');
  check(!all['1'].laps[0].next && all['1'].laps[0].lap === null && all['1'].strikes === 1, 'Norris: an unpaired next-lap deletion counts as an offence');
  check(deletionFor(all['1'], 5, 148.191) && !deletionFor(all['1'], 5, 148.2), 'Norris: matched by lap time when there is no lap number');
  check(onFinalWarning(all['1']), 'Norris: on the final warning after the flag');
}

console.log(failed ? `${failed} check(s) failed` : 'All deleted-lap checks passed');

// Every recording: what was understood, and any deletion wording that wasn't.
const dir = process.argv[2] || path.join(root, 'recordings');
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort() : [];
for (const f of files) {
  const msgs = new Map();
  for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
    if (!line.includes('RaceControlMessages')) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    const rc = e.type === 'init' ? e.data?.RaceControlMessages : e.topic === 'RaceControlMessages' ? e.data : null;
    const raw = rc?.Messages;
    for (const m of (Array.isArray(raw) ? raw : Object.values(raw || {}))) if (m?.Message) msgs.set(`${m.Utc}|${m.Message}`, m);
  }
  const all = trackLimits({ RaceControlMessages: { Messages: [...msgs.values()] } });
  const got = Object.values(all).reduce((a, c) => a + c.laps.length, 0);
  const said = [...msgs.values()].filter((m) => /DELETED/.test(m.Message)).length;
  if (!said) continue;
  const s = summary(all);
  console.log(`${f.replace(/\.jsonl$/, '').padEnd(48)} ${String(got).padStart(3)}/${String(said).padEnd(3)} deletions · ${s.strikes} strikes${s.flagged.length ? ` · flagged ${s.flagged.join(' ')}` : ''}${s.penalised.length ? ` · penalised ${s.penalised.join(' ')}` : ''}`);
  if (got !== said) {
    failed++;
    const known = new Set(Object.values(all).flatMap((c) => c.laps.map((e) => e.utc)));
    for (const m of msgs.values()) if (/DELETED/.test(m.Message) && !known.has(m.Utc)) console.log(`  not understood: ${m.Message}`);
  }
}
process.exit(failed ? 1 : 0);
