// The drivers' championship "if it ended now": the standings plus the points each car
// would score from its place in a race or sprint that is still running.
import { sessionKind, sessionStartUtc } from './format.js';

export const RACE_POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
export const SPRINT_POINTS = [8, 7, 6, 5, 4, 3, 2, 1];

/** The championship round a session belongs to (from the season schedule), or null. */
export function sessionRound(state, schedule) {
  const start = sessionStartUtc(state?.SessionInfo);
  if (!start || !schedule?.races?.length) return null;
  // The race is on the Sunday of the weekend: the session is that day or up to three days before.
  const race = schedule.races.find((r) => {
    const day = Date.parse(r.date);
    return day && day + 86400e3 > start && day - start < 4 * 86400e3;
  });
  return race?.round ?? null;
}

/**
 * Standings with this session's points added: Map code -> { pos, points, wins, add, now, newPos },
 * or null when the session isn't a race or sprint of a round still to be counted.
 * (On a sprint weekend, once Jolpica has counted the sprint, the race isn't projected.)
 */
export function liveStandings(state, standings, schedule) {
  if (sessionKind(state) !== 'race' || !standings?.drivers?.length) return null;
  const round = sessionRound(state, schedule);
  if (!round || standings.round >= round) return null;
  const pts = /sprint/i.test(state.SessionInfo?.Name || '') ? SPRINT_POINTS : RACE_POINTS;
  const dl = state.DriverList || {};
  const add = new Map();
  for (const [num, l] of Object.entries(state.TimingData?.Lines || {})) {
    const pos = Number(l?.Position);
    const code = dl[num]?.Tla;
    if (!code || !pos || l.Retired || l.Stopped) continue;
    add.set(code, pts[pos - 1] || 0);
  }
  const rows = standings.drivers.map((d) => ({ ...d, add: add.get(d.code) || 0 }));
  for (const [code, a] of add) if (!rows.some((r) => r.code === code)) rows.push({ code, pos: null, points: 0, wins: 0, add: a });
  for (const r of rows) r.now = r.points + r.add;
  [...rows].sort((a, b) => b.now - a.now || b.wins - a.wins).forEach((r, i) => { r.newPos = i + 1; });
  return { round, rows: new Map(rows.map((r) => [r.code, r])) };
}

/** 1 -> "1st", 22 -> "22nd", 13 -> "13th". */
export function ord(n) {
  const t = n % 100, u = n % 10;
  return `${n}${t >= 11 && t <= 13 ? 'th' : u === 1 ? 'st' : u === 2 ? 'nd' : u === 3 ? 'rd' : 'th'}`;
}
