// The championships "if it ended now" (the standings plus the points each car would score
// from its place in a race or sprint that is running), the points left in the season, and
// who can still win each title.
import { sessionKind, sessionPhase, sessionStartUtc } from './format.js';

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
 * Standings with this session's points added: { round, rows: Map code -> { pos, points, wins,
 * add, now, newPos }, teams: Map constructorId -> the same }, or null when the session isn't a race or sprint of a round still to be counted.
 * (On a sprint weekend, once Jolpica has counted the sprint, the race isn't projected.)
 */
export function liveStandings(state, standings, schedule) {
  // Only once the cars are racing: before lights out the order is just the grid.
  if (sessionKind(state) !== 'race' || sessionPhase(state) === 'pre' || !standings?.drivers?.length) return null;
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
  // Constructors: each team adds what its drivers score (matched through the drivers' standings).
  const teams = (standings.teams || []).map((t) => ({ ...t, add: rows.filter((r) => r.teamId === t.id).reduce((a, r) => a + r.add, 0) }));
  for (const t of teams) t.now = t.points + t.add;
  [...teams].sort((a, b) => b.now - a.now || b.wins - a.wins).forEach((t, i) => { t.newPos = i + 1; });
  return { round, rows: new Map(rows.map((r) => [r.code, r])), teams: new Map(teams.map((t) => [t.id, t])) };
}

/**
 * Points still to be won after `round`: the races and sprints left in the season's
 * schedule. A driver can score 25 a race and 8 a sprint; a team 43 and 15 (first and second).
 */
export function pointsLeft(round, schedule) {
  const races = (schedule?.races || []).filter((r) => r.round > round);
  const sprints = races.filter((r) => (schedule.sessions || []).some((s) => s.race === r.name && s.name === 'Sprint')).length;
  return { races: races.length, sprints, driver: races.length * RACE_POINTS[0] + sprints * SPRINT_POINTS[0], team: races.length * (RACE_POINTS[0] + RACE_POINTS[1]) + sprints * (SPRINT_POINTS[0] + SPRINT_POINTS[1]) };
}

/**
 * Who can still be champion: rows sorted by points, each marked canWin; decided when only
 * the leader can (ties are settled on wins, so an equal total still counts as a chance).
 */
export function titleRace(rows, left) {
  const sorted = [...rows].sort((a, b) => b.pts - a.pts || b.wins - a.wins);
  const top = sorted[0]?.pts ?? 0;
  for (const r of sorted) r.canWin = r.pts + left >= top;
  return { rows: sorted, decided: sorted.length > 1 && sorted.filter((r) => r.canWin).length === 1 };
}

/** 1 -> "1st", 22 -> "22nd", 13 -> "13th". */
export function ord(n) {
  const t = n % 100, u = n % 10;
  return `${n}${t >= 11 && t <= 13 ? 'th' : u === 1 ? 'st' : u === 2 ? 'nd' : u === 3 ? 'rd' : 'th'}`;
}
