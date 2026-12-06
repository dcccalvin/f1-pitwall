// Drivers' and constructors' championship standings and the last race's result, from
// Jolpica (the free successor to the Ergast API; no account). Used by the Championship
// panel, your favourite driver's card, the live "if it ended now" points and the
// "How the last race ended" page.
//
// Jolpica takes the result F1 publishes after the race. A penalty the stewards give later
// can take a day or more to reach it (Norris in Abu Dhabi 2026: 5 s three hours after the
// flag, P4 -> P5, which put Red Bull ahead of McLaren). Until it does, the decision (from the
// FIA's documents, see stewards.js) is applied here to F1's own result (from OpenF1) and
// the points moved to match.
import { stewards } from './stewards.js';
import { openf1 } from './weekend.js';
import { afterFeed, classify, sameEvent, sessionGroup } from '../public/js/classification.js';
import { sessionPhase } from '../public/js/format.js';
import { RACE_POINTS } from '../public/js/championship.js';

const UA = { 'user-agent': 'pitwall-dashboard' };
const KEEP_MS = 30 * 60000; // Jolpica updates a few hours after each race
const RECENT_MS = 3 * 86400e3; // how long after a race the stewards' decisions are checked

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let cache = { at: 0, data: null };
let fixCache = { key: '', at: 0, value: null };
const rounds = new Map(); // "season/round" -> { at, data }

// Jolpica allows a few requests a second: space them out.
let lastCall = 0;
async function get(path) {
  const wait = lastCall + 300 - Date.now();
  lastCall = Math.max(Date.now(), lastCall + 300);
  if (wait > 0) await sleep(wait);
  const r = await fetch(`https://api.jolpi.ca/ergast/f1/${path}`, { headers: UA, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`${r.status} ${path}`);
  return (await r.json()).MRData || {};
}

const fullName = (d) => `${d?.givenName || ''} ${d?.familyName || ''}`.trim();
const driverRow = (x) => ({
  pos: Number(x.position) || null, points: Number(x.points) || 0, wins: Number(x.wins) || 0,
  code: x.Driver?.code || '', num: x.Driver?.permanentNumber || '', name: fullName(x.Driver),
  team: x.Constructors?.at(-1)?.name || '', teamId: x.Constructors?.at(-1)?.constructorId || '',
});
const teamRow = (x) => ({
  pos: Number(x.position) || null, points: Number(x.points) || 0, wins: Number(x.wins) || 0,
  id: x.Constructor?.constructorId || '', name: x.Constructor?.name || '',
});
const resultRow = (r) => ({
  code: r.Driver?.code || '', num: r.number, pos: Number(r.position) || null, text: r.positionText, grid: Number(r.grid) || null,
  points: Number(r.points) || 0, status: r.status, fastest: r.FastestLap?.rank === '1', best: r.FastestLap?.Time?.time || null, laps: Number(r.laps) || 0,
  time: r.Time?.time || null, millis: Number(r.Time?.millis) || null,
  name: fullName(r.Driver), team: r.Constructor?.name || '', teamId: r.Constructor?.constructorId || '',
});
/**
 * Each driver's team as of a race: Jolpica lists every team a driver raced for in the season,
 * not in date order (Lawson 2026: "rb, red_bull" while racing for Racing Bulls), so take the
 * team from that race's result when the driver was in it.
 */
function teamsFrom(drivers, results) {
  const at = new Map((results || []).filter((r) => r.teamId).map((r) => [r.code, r]));
  return drivers.map((d) => (at.has(d.code) ? { ...d, team: at.get(d.code).team, teamId: at.get(d.code).teamId } : d));
}

const raceInfo = (race) => ({ round: Number(race.round), name: race.raceName, date: race.date, circuit: race.Circuit?.circuitName || '', locality: race.Circuit?.Location?.locality || '' });

/** Jolpica's current standings and last race, kept 30 minutes. */
export async function jolpica({ force = false } = {}) {
  if (!force && cache.data && Date.now() - cache.at < KEEP_MS) return cache.data;
  try {
    const st = await get('current/driverStandings.json');
    const ct = await get('current/constructorStandings.json').catch(() => null);
    const last = await get('current/last/results.json').catch(() => null);
    const list = st.StandingsTable?.StandingsLists?.[0];
    const race = last?.RaceTable?.Races?.[0];
    const results = race ? (race.Results || []).map(resultRow) : null;
    cache = {
      at: Date.now(),
      data: {
        generated: Date.now(), season: Number(list?.season) || null, round: Number(list?.round) || 0,
        drivers: teamsFrom((list?.DriverStandings || []).map(driverRow), results),
        teams: (ct?.StandingsTable?.StandingsLists?.[0]?.ConstructorStandings || []).map(teamRow),
        last: race ? { ...raceInfo(race), results } : null,
      },
    };
  } catch (e) {
    // Keep the last good answer and try again in a minute.
    if (cache.data?.drivers?.length) cache.at = Date.now() - KEEP_MS + 60000;
    else cache = { at: Date.now() - KEEP_MS + 60000, data: { error: e.message, drivers: [], teams: [], last: null } };
  }
  return cache.data;
}

/** Was there a race or sprint in the last few days? (Only then are the stewards' decisions worth fetching.) */
function raceRecently(schedule, last) {
  const now = Date.now();
  const starts = (schedule?.sessions || []).filter((s) => s.name === 'Race' || s.name === 'Sprint').map((s) => Date.parse(s.start));
  if (last?.date) starts.push(Date.parse(`${last.date}T12:00:00Z`));
  return starts.some((t) => t && now >= t && now - t < RECENT_MS);
}

const sumExtra = (post) => {
  const extra = {};
  for (const d of post) {
    const x = (extra[d.car] ||= { secs: 0, dsq: false });
    if (d.penalty.kind === 'dsq') x.dsq = true; else x.secs += d.penalty.secs;
  }
  return extra;
};

/** F1's own result and race control messages for the last race, from OpenF1 (kept 10 minutes). */
async function openf1Race(data) {
  const key = `${data.season}/${data.last.date}`;
  if (fixCache.key === key && Date.now() - fixCache.at < 10 * 60000) return fixCache.value;
  let value = null;
  try {
    const sessions = await openf1(`https://api.openf1.org/v1/sessions?year=${data.season}&session_name=Race`);
    const s = sessions.find((x) => String(x.date_start || '').slice(0, 10) === data.last.date);
    if (s) {
      const result = await openf1(`https://api.openf1.org/v1/session_result?session_key=${s.session_key}`);
      const rc = await openf1(`https://api.openf1.org/v1/race_control?session_key=${s.session_key}`);
      value = { result, texts: rc.map((m) => String(m.message || '')) };
    }
    fixCache = { key, at: Date.now(), value };
  } catch (e) {
    console.warn('[standings] OpenF1:', e.message);
    fixCache = { key, at: Date.now() - 9 * 60000, value: null }; // try again in a minute
  }
  return value;
}

/**
 * The stewards' decisions on the last race that F1's feed never carried, and the order with
 * them applied if Jolpica doesn't have them yet:
 *   { post: [decisions], extra: { [num]: { secs, dsq } }, order: [car numbers] | null, feed: [car numbers] }
 * Two ways to know, so a penalty is never added twice:
 *   1. Pit Wall still has F1's feed for that race: its order is the one without them.
 *   2. Otherwise OpenF1, which takes them within a few hours (Norris was P5 there the same
 *      evening): used when its race time for the car is the penalty more than Jolpica's.
 */
export async function findFix(data, sw, state) {
  const last = data.last;
  if (!last?.results?.length || !sw?.decisions?.length || !sameEvent(sw.event, last.name)) return null;
  const race = sw.decisions.filter((d) => d.penalty && sessionGroup(d.session) === 'race');
  if (!race.length) return null;
  const jolpica = last.results.filter((r) => /^\d+$/.test(r.text || '')).sort((a, b) => a.pos - b.pos).map((r) => String(r.num));
  if (state && sameEvent(state.SessionInfo?.Meeting?.Name, last.name) && /^race$/i.test(state.SessionInfo?.Name || '') && sessionPhase(state) === 'finished') {
    const cls = classify(state, { stewards: sw });
    if (!cls.post.length) return null;
    const lines = state.TimingData?.Lines || {};
    const running = (n) => lines[n] && !lines[n].Retired && !lines[n].Stopped && !cls.dsq.includes(n);
    return { post: cls.post, extra: sumExtra(cls.post), order: cls.order.filter(running), dsq: cls.dsq, feed: cls.feedOrder.filter((n) => lines[n] && !lines[n].Retired && !lines[n].Stopped) };
  }
  const o = await openf1Race(data);
  if (!o?.result?.length) return null;
  const post = afterFeed(race, o.texts, 'Race');
  if (!post.length) return null;
  const byNum = new Map(last.results.map((r) => [String(r.num), r]));
  const of1 = new Map(o.result.map((r) => [String(r.driver_number), r]));
  const newer = post.some((d) => {
    const j = byNum.get(String(d.car));
    const x = of1.get(String(d.car));
    if (!j || !x) return false;
    if (d.penalty.kind === 'dsq') return !!x.dsq && j.text !== 'D';
    return typeof x.duration === 'number' && j.millis && Math.abs(x.duration * 1000 - j.millis - d.penalty.secs * 1000) < 50;
  });
  const order = newer ? o.result.filter((r) => r.position != null && !r.dsq).sort((a, b) => a.position - b.position).map((r) => String(r.driver_number)) : null;
  return { post, extra: sumExtra(post), order, dsq: o.result.filter((r) => r.dsq).map((r) => String(r.driver_number)), feed: jolpica };
}

/** Sort and number standings rows by points (Jolpica's order breaks ties). */
function renumber(rows) {
  rows.sort((a, b) => b.points - a.points || b.wins - a.wins || (a.pos ?? 99) - (b.pos ?? 99));
  rows.forEach((r, i) => { r.pos = i + 1; });
  return rows;
}

const gapText = (ms) => `+${(ms / 1000).toFixed(3)}`;

/** Jolpica's standings and last result with the stewards' later decisions applied. */
export function applyFix(data, fix) {
  const last = data.last;
  const feedPos = new Map(fix.feed.map((n, i) => [n, i + 1]));
  const pts = (pos) => (pos ? RACE_POINTS[pos - 1] || 0 : 0);
  const results = last.results.map((r) => ({ ...r }));
  const corrections = () => fix.post.map((d) => {
    const r = results.find((x) => String(x.num) === String(d.car));
    return { doc: d.doc, car: d.car, code: r?.code || '', driver: d.driver, decision: d.decision, title: d.title, published: d.published, url: d.url, from: feedPos.get(String(d.car)) ?? null, to: r?.pos ?? null, dsq: d.penalty.kind === 'dsq' };
  });
  if (!fix.order) return { ...data, corrections: corrections(), corrected: false };
  // The new order first, then the rest of Jolpica's classified cars in its order.
  const classified = results.filter((r) => /^\d+$/.test(r.text || '')).sort((a, b) => a.pos - b.pos).map((r) => String(r.num));
  const dsqSet = new Set(fix.dsq || []);
  const order = [...fix.order.filter((n) => classified.includes(n)), ...classified.filter((n) => !fix.order.includes(n) && !dsqSet.has(n))];
  const newPos = new Map(order.map((n, i) => [n, i + 1]));
  const delta = new Map();
  for (const r of results) {
    const num = String(r.num);
    const pos = newPos.get(num) ?? null;
    const dsq = dsqSet.has(num);
    const after = dsq ? 0 : pos ? pts(pos) : r.points;
    delta.set(r.code, after - r.points);
    if (dsq) Object.assign(r, { pos: null, text: 'D', points: 0, status: 'Disqualified' });
    else if (pos) Object.assign(r, { pos, text: String(pos), points: after });
    const secs = fix.extra[num]?.secs;
    if (secs) r.penalty = secs;
  }
  // Already in Jolpica's result? Then there's nothing to move.
  const changed = [...delta.values()].some((d) => d !== 0) || results.some((r, i) => r.pos !== last.results[i].pos);
  if (!changed) return { ...data, corrections: corrections(), corrected: false };
  // Times: a penalised car's gap includes its penalty; the order is by the new positions.
  results.sort((a, b) => (a.pos ?? 999) - (b.pos ?? 999));
  const lead = results[0];
  for (const r of results) {
    if (r.penalty && r.millis) r.millis += r.penalty * 1000;
    if (r !== lead && r.millis && lead.millis && r.laps === lead.laps) r.time = gapText(r.millis - lead.millis);
  }
  const wonBefore = last.results.find((r) => r.pos === 1)?.code;
  const wonNow = results.find((r) => r.pos === 1)?.code;
  const teamOf = new Map(results.map((r) => [r.code, r.teamId]));
  const drivers = renumber(data.drivers.map((d) => ({
    ...d, points: d.points + (delta.get(d.code) || 0), fix: delta.get(d.code) || 0,
    wins: d.wins + (wonBefore !== wonNow ? (d.code === wonNow ? 1 : 0) - (d.code === wonBefore ? 1 : 0) : 0),
  })));
  const teams = renumber(data.teams.map((t) => {
    let add = 0;
    for (const [code, dl] of delta) if (teamOf.get(code) === t.id) add += dl;
    const w = wonBefore !== wonNow ? (teamOf.get(wonNow) === t.id ? 1 : 0) - (teamOf.get(wonBefore) === t.id ? 1 : 0) : 0;
    return { ...t, points: t.points + add, wins: t.wins + w, fix: add };
  }));
  // Who changed places because of it (Jolpica's place -> the corrected one).
  const moves = (rows, prev, id) => rows.map((r) => ({ id: r[id], name: r.name || r.code, code: r.code, from: prev.find((p) => p[id] === r[id])?.pos ?? null, to: r.pos })).filter((m) => m.from && m.from !== m.to);
  const moved = { drivers: moves(drivers, data.drivers, 'code'), teams: moves(teams, data.teams, 'id') };
  return { ...data, drivers, teams, last: { ...last, results }, corrections: corrections(), corrected: true, moved };
}

/**
 * { season, round, drivers: [{ pos, points, wins, code, num, name, team, teamId }],
 *   teams: [{ pos, points, wins, id, name }],
 *   last: { round, name, date, results: [{ code, num, pos, text, grid, points, status, fastest, laps, time, ... }] },
 *   corrections: [{ doc, code, decision, from, to, ... }] (the stewards' decisions applied here),
 *   corrected: true if Jolpica didn't have them yet,
 *   stewards: { event, decisions } for a few days after a race (the live tally applies them too) }
 */
export async function standings({ force = false, schedule = null, state = null } = {}) {
  const data = await jolpica({ force });
  if (!data.drivers?.length || !raceRecently(schedule, data.last)) return data;
  const sw = await stewards();
  const list = sw.event ? { event: sw.event, decisions: sw.decisions } : null;
  const fix = await findFix(data, sw, state);
  return { ...(fix ? applyFix(data, fix) : data), stewards: list };
}

/**
 * How a round ended: the race result and both championships after it, with each one's
 * change from the round before. { season, round, rounds, name, date, circuit, results,
 * corrections, drivers: [{ ..., prev, gained }], teams: [...], sprint }
 * Older rounds are kept 6 hours, the latest 10 minutes.
 */
export async function roundReport(n, { schedule = null, state = null } = {}) {
  const cur = await standings({ schedule, state });
  if (!cur.drivers?.length) throw new Error(cur.error || 'no standings yet');
  const season = cur.season;
  const latest = cur.last?.round ?? cur.round;
  const round = Math.max(1, Math.min(Number(n) || latest, latest));
  const key = `${season}/${round}`;
  const isLatest = round === latest;
  // The latest round changes with Jolpica's data and the stewards' decisions.
  const sig = isLatest ? `${cur.generated}|${JSON.stringify(cur.corrections || [])}` : '';
  const hit = rounds.get(key);
  if (hit && hit.sig === sig && Date.now() - hit.at < (isLatest ? 10 * 60000 : 6 * 3600e3)) return hit.data;
  let info, results, drivers, teams;
  if (isLatest && cur.last?.round === round) {
    ({ results, ...info } = cur.last);
    drivers = cur.drivers;
    teams = cur.teams;
  } else {
    const res = await get(`${season}/${round}/results.json`);
    const race = res.RaceTable?.Races?.[0];
    if (!race) throw new Error(`no result for round ${round}`);
    info = raceInfo(race);
    results = (race.Results || []).map(resultRow);
    drivers = teamsFrom(((await get(`${season}/${round}/driverStandings.json`)).StandingsTable?.StandingsLists?.[0]?.DriverStandings || []).map(driverRow), results);
    teams = ((await get(`${season}/${round}/constructorStandings.json`).catch(() => null))?.StandingsTable?.StandingsLists?.[0]?.ConstructorStandings || []).map(teamRow);
  }
  let pd = [], pt = [];
  if (round > 1) {
    pd = ((await get(`${season}/${round - 1}/driverStandings.json`)).StandingsTable?.StandingsLists?.[0]?.DriverStandings || []).map(driverRow);
    pt = ((await get(`${season}/${round - 1}/constructorStandings.json`).catch(() => null))?.StandingsTable?.StandingsLists?.[0]?.ConstructorStandings || []).map(teamRow);
  }
  const prevD = new Map(pd.map((d) => [d.code, d]));
  const prevT = new Map(pt.map((t) => [t.id, t]));
  const total = schedule?.races?.length || null;
  const data = {
    generated: cur.generated, season, round, rounds: latest, total, ...info, results,
    corrections: isLatest ? cur.corrections || [] : [], corrected: isLatest ? !!cur.corrected : false,
    sprint: (schedule?.sessions || []).some((s) => s.race === info.name && s.name === 'Sprint' && String(s.start).startsWith(String(season))),
    drivers: drivers.map((d) => ({ ...d, prev: prevD.get(d.code)?.pos ?? null, gained: d.points - (prevD.get(d.code)?.points ?? 0) })),
    teams: teams.map((t) => ({ ...t, prev: prevT.get(t.id)?.pos ?? null, gained: t.points - (prevT.get(t.id)?.points ?? 0) })),
  };
  rounds.set(key, { at: Date.now(), sig, data });
  return data;
}
