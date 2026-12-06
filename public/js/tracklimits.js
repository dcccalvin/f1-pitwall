// Deleted laps and track-limits strikes, followed through race control's messages.
// Shared by the views (driver panel, timing tower, pace, moments, results) and tools.
//
// The messages, as F1 sent them in 2026:
//   "CAR 30 (LAW) TIME 1:31.134 DELETED - TRACK LIMITS AT TURN 1 LAP 5 17:10:13"
//   "CAR 1 (NOR) LAP DELETED - TRACK LIMITS AT TURN 7 LAP 31 17:49:40 (PIT)"   a lap with no time (in or out lap)
//   "CAR 81 (PIA) TIME 2:11.977 DELETED - TRACK LIMITS AT TURN 16 (NEXT LAP)"  the lap after an offence at
//   "CAR 27 (HUL) LAP DELETED - TRACK LIMITS AT TURN 16 (NEXT LAP PIT)"         the last corner goes too
//   "CAR 87 (BEA) - TIME 2:58.815 DELETED - TRACK LIMITS AT TURN 16 (NEXT LAP)"
//   "CAR 51 (CAM) TIME 2:40.878 DELETED - DOUBLE YELLOW AT TURN 11 LAP 8 17:13:25"  (not a track-limits strike)
//   "CAR 16 (LEC) TIME 1:40.101 WILL BE REINSTATED" / "CAR 27 (HUL) LAP 4 WILL BE REINSTATED"
//   "BLACK AND WHITE FLAG FOR CAR 18 (STR) - TRACK LIMITS"
//   "FIA STEWARDS: 5 SECOND TIME PENALTY FOR CAR 18 (STR) - TRACK LIMITS"
//
// A strike is one track-limits offence. A "(NEXT LAP)" deletion comes from the offence
// before it, so it is not a strike of its own; two corners on one lap are two strikes
// (Albon, Abu Dhabi 2026, lap 23: turns 1 and 4, then the black-and-white flag).
// The lap number in the message is the driver's own lap, the same number the lap history
// uses (TimingData NumberOfLaps when it was completed).

const list = (raw) => (Array.isArray(raw) ? raw : Object.values(raw || {})).filter((m) => m?.Message);
const utcMs = (s) => Date.parse(String(s || '').endsWith('Z') ? s : `${s}Z`) || 0;
export const lapSecs = (s) => {
  const m = /^(?:(\d+):)?(\d+(?:\.\d+)?)$/.exec(String(s ?? '').trim());
  return m ? (m[1] ? Number(m[1]) * 60 : 0) + Number(m[2]) : null;
};
const title = (s) => { const t = String(s || '').trim().toLowerCase(); return t ? t[0].toUpperCase() + t.slice(1) : ''; };

const DELETED = /^CAR (\d+) \(([A-Z]{3})\)\s*-?\s*(?:(?:LAP )?TIME ([\d:.]+)|LAP(?: (\d+))?)\s+(?:HAS BEEN |WAS )?DELETED\b\s*-?\s*(.*)$/;
const REINSTATED = /^CAR (\d+) \(([A-Z]{3})\)\s*-?\s*(.*?)\b(?:WILL BE |HAS BEEN |WAS )?REINSTATED\b/;
const BLACK_WHITE = /BLACK AND WHITE FLAG FOR CAR (\d+) \(([A-Z]{3})\)\s*(?:-\s*(.*))?$/;
const LIMITS_PENALTY = /^(?:FIA STEWARDS:\s*)?(?!.*\bSERVED\b)(.*PENALTY) FOR CAR (\d+) \(([A-Z]{3})\).*-\s*TRACK LIMITS/;

let memo = { ref: null, key: '', out: {} };

/**
 * Everything race control has said about deleted laps, per car:
 *   { [num]: { num, tla, laps: [entry], strikes, bw: [{utc, at, limits, reason}], penalties: [{utc, at, text}] } }
 * entry = { lap, time, secs, turn, reason, limits, pit, next, utc, at, strike, reinstated }
 *   lap        the driver's lap number (null when race control didn't say)
 *   time       the deleted lap time as sent ("1:24.940"), null for a lap with no time
 *   limits     a track-limits deletion (others: double yellow, ...)
 *   next       the lap after an offence at the last corner (same offence, no extra strike)
 *   strike     which track-limits strike this was (null if it wasn't one, or was reinstated)
 *   reinstated when the stewards gave it back (utc) or null
 *   text       race control's message
 */
export function trackLimits(state) {
  const msgs = list(state?.RaceControlMessages?.Messages);
  const last = msgs.at(-1);
  const key = `${msgs.length}|${last?.Utc}|${last?.Message}`;
  if (memo.ref === state?.RaceControlMessages && memo.key === key) return memo.out;
  const out = {};
  const car = (num, tla) => (out[num] ||= { num, tla, laps: [], strikes: 0, bw: [], penalties: [] });
  const seen = new Set();
  for (const m of msgs) {
    const text = String(m.Message).trim();
    const k = `${m.Utc}|${text}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const at = utcMs(m.Utc);
    let r;
    if ((r = DELETED.exec(text))) {
      const [, num, tla, time, lapNo, rest] = r;
      const c = car(num, tla);
      const reason = title(/^(.*?)(?=\s+AT TURN\b|\s+LAP \d|\s+\d{1,2}:\d{2}:\d{2}|\s*\(|$)/.exec(rest)?.[1] || '');
      const e = {
        lap: Number(lapNo || /\bLAP (\d+)\b/.exec(rest)?.[1]) || null,
        time: time || null, secs: lapSecs(time), turn: Number(/\bTURN (\d+)/.exec(rest)?.[1]) || null,
        reason: reason || 'Track limits', limits: !reason || /TRACK LIMITS/i.test(reason),
        pit: /\(PIT\)|NEXT LAP PIT/.test(rest), next: /\(NEXT LAP/.test(rest), utc: m.Utc, at, strike: null, reinstated: null, text,
      };
      if (e.next) {
        // The lap after the last deletion at the same corner (if that's what came before).
        const prev = c.laps.at(-1);
        if (prev && !prev.next && prev.turn === e.turn) { if (!e.lap && prev.lap) e.lap = prev.lap + 1; }
        else e.next = false; // nothing to pair it with: count it as an offence of its own
      }
      c.laps.push(e);
    } else if ((r = REINSTATED.exec(text))) {
      const c = out[r[1]];
      if (!c) continue;
      const what = r[3] || '';
      const time = /(\d+:\d{2}\.\d+)/.exec(what)?.[1];
      const lap = Number(/\bLAP (\d+)\b/.exec(what)?.[1]) || null;
      const open = c.laps.filter((x) => !x.reinstated);
      const hit = (time && [...open].reverse().find((x) => x.time === time))
        || (lap && [...open].reverse().find((x) => x.lap === lap))
        || (!time && !lap ? open.at(-1) : null);
      if (hit) {
        hit.reinstated = m.Utc;
        // "(NEXT LAP)" deletions go with it.
        for (const x of open) if (x.next && x.turn === hit.turn && hit.lap && x.lap === hit.lap + 1) x.reinstated = m.Utc;
      }
    } else if ((r = BLACK_WHITE.exec(text))) {
      car(r[1], r[2]).bw.push({ utc: m.Utc, at, limits: !r[3] || /TRACK LIMITS/.test(r[3]), reason: title(r[3] || 'Track limits') });
    } else if ((r = LIMITS_PENALTY.exec(text))) {
      car(r[2], r[3]).penalties.push({ utc: m.Utc, at, text: title(r[1].replace(/(\d+) SECOND/, '$1 s')) });
    }
  }
  for (const c of Object.values(out)) {
    let n = 0;
    for (const e of c.laps) e.strike = e.limits && !e.next && !e.reinstated ? ++n : null;
    c.strikes = n;
  }
  memo = { ref: state?.RaceControlMessages, key, out };
  return out;
}

/**
 * The deletion that covers one lap of the lap history ({lap, time} with time in seconds),
 * or null. Matches the lap number, or the lap time when race control gave no number.
 */
export function deletionFor(c, lap, secs) {
  if (!c?.laps?.length) return null;
  return c.laps.find((e) => !e.reinstated && ((e.lap && e.lap === lap) || (!e.lap && e.secs != null && secs != null && Math.abs(e.secs - secs) < 0.0005))) || null;
}

/** "Track limits, turn 7" · "Double yellow, turn 11" · "(pit lap)" */
export function describe(e) {
  return `${e.reason}${e.turn ? `, turn ${e.turn}` : ''}${e.next ? ' (the lap after)' : ''}`;
}

/**
 * Black-and-white flag still standing: shown for track limits, and no track-limits penalty
 * since (the next offence is reported to the stewards).
 */
export function onFinalWarning(c) {
  const flag = c?.bw?.filter((x) => x.limits).at(-1);
  return !!flag && !c.penalties.some((p) => p.at >= flag.at);
}

/** Whole-session summary: { deleted, strikes, flagged:[tla], penalised:[tla], top:[{num,tla,n}] } */
export function summary(all) {
  const cars = Object.values(all || {});
  const live = (c) => c.laps.filter((e) => !e.reinstated);
  return {
    deleted: cars.reduce((a, c) => a + live(c).length, 0),
    strikes: cars.reduce((a, c) => a + c.strikes, 0),
    flagged: cars.filter((c) => c.bw.some((x) => x.limits)).map((c) => c.tla),
    penalised: cars.filter((c) => c.penalties.length).map((c) => c.tla),
    top: cars.map((c) => ({ num: c.num, tla: c.tla, n: live(c).length })).filter((x) => x.n).sort((a, b) => b.n - a.n),
  };
}
