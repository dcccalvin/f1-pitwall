// Drivers' and constructors' championship standings and the last race's result, from
// Jolpica (the free successor to the Ergast API; no account). Used by the Championship
// panel, your favourite driver's card and the live "if it ended now" points.
const UA = { 'user-agent': 'pitwall-dashboard' };
const KEEP_MS = 30 * 60000; // Jolpica updates a few hours after each race

let cache = { at: 0, data: null };

async function get(path) {
  const r = await fetch(`https://api.jolpi.ca/ergast/f1/${path}`, { headers: UA, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`${r.status} ${path}`);
  return (await r.json()).MRData || {};
}

const fullName = (d) => `${d?.givenName || ''} ${d?.familyName || ''}`.trim();

/**
 * { season, round, drivers: [{ pos, points, wins, code, num, name, team, teamId }],
 *   teams: [{ pos, points, wins, id, name }],
 *   last: { round, name, date, results: [{ code, num, pos, text, grid, points, status, fastest }] } }
 */
export async function standings({ force = false } = {}) {
  if (!force && cache.data && Date.now() - cache.at < KEEP_MS) return cache.data;
  try {
    const [st, ct, last] = await Promise.all([
      get('current/driverStandings.json'),
      get('current/constructorStandings.json').catch(() => null),
      get('current/last/results.json').catch(() => null),
    ]);
    const list = st.StandingsTable?.StandingsLists?.[0];
    const teams = ct?.StandingsTable?.StandingsLists?.[0]?.ConstructorStandings || [];
    const race = last?.RaceTable?.Races?.[0];
    cache = {
      at: Date.now(),
      data: {
        generated: Date.now(), season: Number(list?.season) || null, round: Number(list?.round) || 0,
        drivers: (list?.DriverStandings || []).map((x) => ({
          pos: Number(x.position) || null, points: Number(x.points) || 0, wins: Number(x.wins) || 0,
          code: x.Driver?.code || '', num: x.Driver?.permanentNumber || '', name: fullName(x.Driver),
          team: x.Constructors?.at(-1)?.name || '', teamId: x.Constructors?.at(-1)?.constructorId || '',
        })),
        teams: teams.map((x) => ({
          pos: Number(x.position) || null, points: Number(x.points) || 0, wins: Number(x.wins) || 0,
          id: x.Constructor?.constructorId || '', name: x.Constructor?.name || '',
        })),
        last: race ? {
          round: Number(race.round), name: race.raceName, date: race.date,
          results: (race.Results || []).map((r) => ({
            code: r.Driver?.code || '', num: r.number, pos: Number(r.position) || null, text: r.positionText, grid: Number(r.grid) || null,
            points: Number(r.points) || 0, status: r.status, fastest: r.FastestLap?.rank === '1',
          })),
        } : null,
      },
    };
  } catch (e) {
    // Keep the last good answer and try again in a minute.
    if (cache.data?.drivers?.length) cache.at = Date.now() - KEEP_MS + 60000;
    else cache = { at: Date.now() - KEEP_MS + 60000, data: { error: e.message, drivers: [], teams: [], last: null } };
  }
  return cache.data;
}
