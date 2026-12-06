// The championships "if it ended now" (the standings plus the points each car would score
// from its place in a race or sprint that is running, penalties included), the points left
// in the season, and who can still win each title.
import { sessionKind, sessionPhase, sessionStartUtc } from './format.js';
import { classify } from './classification.js';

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
 * The championships with this race's or sprint's points in, from the result as it stands
 * (unserved time penalties added, and the stewards' decisions F1's feed missed; see
 * classification.js):
 *   { round, mode, sprint, result, rows: Map code -> { pos, points, wins, add, now, delta,
 *     newPos }, teams: Map constructorId -> the same }
 * mode: 'live' while racing ("if it ended now"), 'provisional' after the flag until Jolpica
 * has the result, 'corrected' when Jolpica has it but not a penalty given after the feed
 * closed. add: this session's points; delta: the change from Jolpica's standings.
 * Null when there is nothing to add: not a race or sprint, before the start, or Jolpica
 * already agrees.
 */
export function liveStandings(state, standings, schedule, { history = null, stewards = null } = {}) {
  // Only once the cars are racing: before lights out the order is just the grid.
  if (sessionKind(state) !== 'race' || sessionPhase(state) === 'pre' || !standings?.drivers?.length) return null;
  const round = sessionRound(state, schedule);
  if (!round) return null;
  const sprint = /sprint/i.test(state.SessionInfo?.Name || '');
  // Has Jolpica counted this session yet? On a sprint weekend the sprint is counted first (its
  // round is in the standings before the race is), so for a race look at the last race's round.
  const lastRace = standings.last?.round ?? standings.round;
  const counted = sprint ? standings.round >= round : lastRace >= round;
  // An older race (a replay) or a sprint already counted can't be taken back out.
  if (counted && (sprint || lastRace !== round || !standings.last?.results?.length)) return null;
  // The standings before this race: Jolpica's, less what it gave for this race.
  const before = new Map(counted ? standings.last.results.map((r) => [r.code, r.points]) : []);
  const wonBefore = counted ? standings.last.results.find((r) => r.pos === 1)?.code : null;
  const result = classify(state, { history, stewards });
  // Once Jolpica has the race, its result is the official one: only a stewards' decision the
  // feed never carried can make it out of date.
  if (counted && !result.post.length) return null;
  const pts = sprint ? SPRINT_POINTS : RACE_POINTS;
  const lines = state.TimingData?.Lines || {};
  const dl = state.DriverList || {};
  const dsq = new Set(result.dsq);
  const add = new Map();
  result.order.forEach((num, i) => {
    const l = lines[num];
    const code = dl[num]?.Tla;
    if (!code || !l || l.Retired || l.Stopped || dsq.has(num)) return;
    add.set(code, pts[i] || 0);
  });
  const winner = sprint ? null : dl[result.order[0]]?.Tla;
  const rows = standings.drivers.map((d) => ({ ...d, add: add.get(d.code) || 0 }));
  for (const [code, a] of add) if (!rows.some((r) => r.code === code)) rows.push({ code, pos: null, points: 0, wins: 0, add: a });
  for (const r of rows) {
    r.now = r.points - (before.get(r.code) || 0) + r.add;
    r.delta = r.now - r.points;
    r.winsNow = r.wins - (r.code === wonBefore ? 1 : 0) + (r.code === winner ? 1 : 0);
  }
  if (counted && rows.every((r) => r.delta === 0)) return null; // Jolpica already has it right
  [...rows].sort((a, b) => b.now - a.now || b.winsNow - a.winsNow || (a.pos ?? 99) - (b.pos ?? 99)).forEach((r, i) => { r.newPos = i + 1; });
  // Constructors: each team adds what its drivers score (matched through the drivers' standings).
  const teams = (standings.teams || []).map((t) => {
    const mine = rows.filter((r) => r.teamId === t.id);
    const delta = mine.reduce((a, r) => a + r.delta, 0);
    return { ...t, add: mine.reduce((a, r) => a + r.add, 0), now: t.points + delta, delta, winsNow: t.wins + mine.reduce((a, r) => a + r.winsNow - r.wins, 0) };
  });
  [...teams].sort((a, b) => b.now - a.now || b.winsNow - a.winsNow || (a.pos ?? 99) - (b.pos ?? 99)).forEach((t, i) => { t.newPos = i + 1; });
  const mode = counted ? 'corrected' : sessionPhase(state) === 'finished' ? 'provisional' : 'live';
  return { round, mode, sprint, result, rows: new Map(rows.map((r) => [r.code, r])), teams: new Map(teams.map((t) => [t.id, t])) };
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
