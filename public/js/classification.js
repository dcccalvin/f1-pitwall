// The race result as it will stand: F1's running order plus
//   - time penalties not served yet: added to the car's race time, as the stewards will at
//     the flag (drive-throughs and stop-gos count as 20 s more, as they do after a race);
//   - the stewards' decisions F1's feed never carried: given after the feed closed and only
//     on the FIA's documents page (Norris in Abu Dhabi 2026: 5 s, P4 -> P5).
// Shared by the results card, the live championship and the server, so they all agree.
// Plain functions, no DOM: tools/check-standings.mjs runs them against recordings.
import { penalties } from './penalties.js';
import { raceGaps } from './racegaps.js';
import { driverOrder, sessionPhase, sessionStartUtc } from './format.js';

/**
 * What a decision does to a race result, from its wording (an FIA "Decision" line or a race
 * control message): { kind: 'time'|'dt'|'sg'|'dsq', secs } or null for no further action,
 * a reprimand, a fine or a grid drop (those are for another session).
 */
export function decisionPenalty(text) {
  const t = String(text || '');
  if (/disqualif/i.test(t)) return { kind: 'dsq', secs: 0 };
  let m;
  if ((m = /(\d+)[\s-]*seconds?\s+time\s+penalty/i.exec(t))) return { kind: 'time', secs: Number(m[1]) };
  if (/drive[\s-]*through/i.test(t)) return { kind: 'dt', secs: 20 };
  if ((m = /(\d+)[\s-]*seconds?\s+stop[\s/-]*(?:and[\s-]*)?go/i.exec(t))) return { kind: 'sg', secs: Number(m[1]) + 20 };
  return null;
}

const plain = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');

/** "São Paulo Grand Prix" and "Sao Paulo Grand Prix" are the same event. */
export const sameEvent = (a, b) => !!a && !!b && plain(a) === plain(b);

/**
 * Which session a document's "Session" line is about, as one of practice, qualifying,
 * sprint qualifying, sprint or race. The reconnaissance and formation laps belong to the
 * race (Abu Dhabi 2026: car 51's practice start, "Reconnaissance Laps"). Null if unknown.
 */
export function sessionGroup(name) {
  const n = String(name || '');
  if (!n.trim()) return null;
  const sprint = /sprint/i.test(n);
  if (/qualifying|shootout/i.test(n)) return sprint ? 'sprint qualifying' : 'qualifying';
  if (/practice|\bFP\d/i.test(n)) return 'practice';
  return sprint ? 'sprint' : 'race';
}

/** The race control messages' text. */
export function rcTexts(state) {
  const raw = state?.RaceControlMessages?.Messages;
  return (Array.isArray(raw) ? raw : Object.values(raw || {})).filter(Boolean).map((m) => String(m.Message || ''));
}

/** Penalties race control announced, per car: { [num]: [{ kind, secs }] } (served or not). */
function announced(texts) {
  const out = {};
  const seen = new Set();
  for (const t of texts) {
    if (seen.has(t)) continue;
    seen.add(t);
    const car = /\bCARS? (\d+)/.exec(t)?.[1];
    if (!car || /SERVED|RESCINDED|WITHDRAWN|CANCELLED|REVOKED|OVERTURNED|INVESTIGAT|NOTED|REVIEWED/.test(t)) continue;
    const p = /PENALTY|DISQUALIFIED/.test(t) ? decisionPenalty(t) : null;
    if (p) (out[car] ||= []).push(p);
  }
  return out;
}

/**
 * The stewards' decisions about this session that race control never announced: the ones the
 * feed's order can't include. Matched by car and penalty, so a penalty given during the race
 * (it is in the feed and also gets a document) isn't counted twice.
 */
export function afterFeed(decisions, texts, session = 'Race') {
  const told = announced(texts);
  const out = [];
  for (const d of [...(decisions || [])].sort((a, b) => a.doc - b.doc)) {
    if (!d?.penalty || !sessionGroup(d.session) || sessionGroup(d.session) !== sessionGroup(session)) continue;
    const list = told[d.car] || [];
    const i = list.findIndex((k) => k.kind === d.penalty.kind && (k.kind !== 'time' || k.secs === d.penalty.secs));
    if (i >= 0) { list.splice(i, 1); continue; }
    out.push(d);
  }
  return out;
}

/**
 * Which FIA document settled a stewards' case from this session (investigations.js:
 * { cars: [{ num }] }): a function from the case to its latest decision, or undefined while
 * it is still open. Only once the flag is out, for this event, and published after the start.
 */
export function settledBy(state, stewards) {
  const info = state?.SessionInfo;
  const began = sessionStartUtc(info) || 0;
  const docs = sessionPhase(state) === 'finished' && stewards && sameEvent(stewards.event, info?.Meeting?.Name)
    ? (stewards.decisions || []).filter((d) => Date.parse(d.published) >= began && (!sessionGroup(d.session) || sessionGroup(d.session) === sessionGroup(info?.Name))) : [];
  return (x) => docs.filter((d) => x.cars.some((c) => c.num === d.car)).sort((a, b) => b.doc - a.doc)[0];
}

/**
 * A finishing order with penalties applied. rows: the feed's order, [{ num, laps, time, out }]
 * (time: seconds, comparable between cars on the same number of laps, null if unknown; out:
 * retired). extra: { [num]: { secs, dsq } }. Disqualified cars are left out; a car without a
 * time keeps its place among the cars on its lap.
 */
export function reorder(rows, extra = {}) {
  const pen = (r) => extra[r.num]?.secs || 0;
  const idx = new Map(rows.map((r, i) => [r.num, i]));
  const keep = rows.filter((r) => !extra[r.num]?.dsq);
  const running = keep.filter((r) => !r.out);
  // Groups of cars on the same lap, each sorted by time; the groups keep their order.
  const groups = [];
  for (const r of running) {
    const g = groups.find((x) => x.laps === (r.laps ?? 0));
    if (g) g.rows.push(r); else groups.push({ laps: r.laps ?? 0, rows: [r] });
  }
  groups.sort((a, b) => b.laps - a.laps);
  const out = [];
  for (const g of groups) {
    const timed = g.rows.every((r) => r.time != null);
    if (timed) g.rows.sort((a, b) => a.time + pen(a) - (b.time + pen(b)) || idx.get(a.num) - idx.get(b.num));
    out.push(...g.rows);
  }
  return [...out, ...keep.filter((r) => r.out)].map((r) => r.num);
}

/**
 * The result if the race ended now (or as it stands after the flag):
 * { order, feedOrder, official, extra: { [num]: { secs, dsq, items } }, post: [decisions],
 *   changed: [{ num, from, to }] }.
 * stewards: { event, decisions } from /api/standings (the FIA's decisions for the latest event).
 */
export function classify(state, { history = null, stewards = null } = {}) {
  const lines = state?.TimingData?.Lines || {};
  const order = driverOrder(state).filter((n) => lines[n]);
  // Once F1 finalises the result its order already has the penalties race control gave (in
  // Las Vegas 2026 Leclerc's 10 s dropped him from P6 to P10 in F1's own order), so don't add them again.
  const official = ['Finalised', 'Ends'].includes(state?.SessionStatus?.Status);
  const extra = {};
  const owe = (num, secs, item) => {
    const x = (extra[num] ||= { secs: 0, dsq: false, items: [] });
    if (item.kind === 'dsq') x.dsq = true; else x.secs += secs;
    x.items.push(item);
  };
  if (!official) {
    const pens = penalties(state, history);
    for (const n of order) {
      const p = pens[n];
      if (!p?.any) continue;
      if (p.pending) owe(n, p.pending, { kind: 'time', secs: p.pending, source: 'feed' });
      if (p.driveThrough) owe(n, 20 * p.driveThrough, { kind: 'dt', secs: 20 * p.driveThrough, source: 'feed' });
      if (p.stopGo) owe(n, p.stopGo + 20, { kind: 'sg', secs: p.stopGo + 20, source: 'feed' });
    }
  }
  // The documents only count once the flag is out: during a race every penalty comes through
  // race control, and a replay shouldn't know what the stewards decide later.
  const meeting = state?.SessionInfo?.Meeting?.Name;
  const done = sessionPhase(state) === 'finished';
  const post = done && stewards && sameEvent(stewards.event, meeting) ? afterFeed(stewards.decisions, rcTexts(state), state?.SessionInfo?.Name) : [];
  for (const d of post) if (lines[d.car]) owe(d.car, d.penalty.secs, { ...d.penalty, source: 'stewards', doc: d.doc, why: d.title, decision: d.decision });
  if (!Object.keys(extra).length) return { order, feedOrder: order, official, extra, post, changed: [], dsq: [] };
  // Everyone's time behind the leader; a car without one stays where it is.
  const gaps = raceGaps(state);
  let last = 0;
  const rows = order.map((n) => {
    const l = lines[n];
    const out = !!(l.Retired || l.Stopped);
    const time = out ? null : gaps[n] ?? last;
    if (!out) last = time;
    return { num: n, laps: 0, time, out };
  });
  const final = reorder(rows, extra);
  const gone = order.filter((n) => !final.includes(n));
  const changed = final.map((n, i) => ({ num: n, from: order.indexOf(n) + 1, to: i + 1 })).filter((x) => x.from !== x.to);
  return { order: [...final, ...gone], feedOrder: order, official, extra, post, changed, dsq: gone };
}
