// "Up next": what the timing panel shows when nothing is running. Instead of the
// last session's stale timing (F1's feed keeps re-sending it between sessions):
// a countdown to the next session, the weather forecast for its start and, before
// a race or sprint, the starting grid after penalties and why it differs from
// qualifying.
import { esc, fmtClock, sessionOver, startProcedure, sessionKind, sessionPhase, sessionLocalTime, currentStint, compoundLetter, driverOrder, teamColor } from '../format.js';
import { avatar } from '../media.js';
import { penalties } from '../penalties.js';
import { investigations, STATUS_LABEL } from '../investigations.js';
import { raceGaps } from '../racegaps.js';
import { classify, settledBy } from '../classification.js';
import { STAR, isFavourite } from '../favourite.js';
import { ord, liveStandings } from '../championship.js';
import { trackLimits, summary as limitsSummary } from '../tracklimits.js';

const SHORT = { 'Practice 1': 'FP1', 'Practice 2': 'FP2', 'Practice 3': 'FP3', Qualifying: 'Quali', 'Sprint Qualifying': 'SQ', 'Sprint Shootout': 'SQ', Sprint: 'Sprint', Race: 'Race' };

const DROP = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5C6 4.6 3.8 7 3.8 9.6a4.2 4.2 0 0 0 8.4 0C12.2 7 10 4.6 8 1.5Z" fill="currentColor"/></svg>';

const countdown = (ms) => {
  if (ms <= 0) return 'Starting';
  const days = Math.floor(ms / 86400e3);
  return days >= 1 ? `${days}d ${fmtClock((ms / 1000) % 86400)}` : fmtClock(ms / 1000);
};

function verdict(w) {
  if (!w) return null;
  const later = Math.max(...(w.later || []).map((x) => x.rainChance ?? 0), 0);
  if ((w.rainChance ?? 0) >= 60 && (w.rain ?? 0) >= 0.2) return { cls: 'wet', text: 'Wet start likely' };
  if ((w.rainChance ?? 0) >= 35) return { cls: 'risk', text: 'Rain possible at the start' };
  if (later >= 50) return { cls: 'risk', text: 'Dry start, rain possible later' };
  return { cls: 'dry', text: 'Dry start expected' };
}

export class NextUp {
  constructor(store) {
    this.store = store;
    this.data = null;
    this.fetchedAt = 0;
    this.drawn = '';
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-hub]');
      if (!b) return;
      if (b.dataset.hub === 'show') this.store.showTiming = this.store.state.SessionInfo?.Key ?? 'none';
      if (b.dataset.hub === 'back') this.store.showTiming = null;
      if (b.dataset.hub === 'demo') document.getElementById('settings-btn').click();
      this.store.dirty();
    });
  }

  /** Is there nothing current to time? (no session, an old finished one, or a race still to start) */
  idle() {
    const s = this.store.state;
    const mode = this.store.status?.mode;
    if (!Object.keys(s.TimingData?.Lines || {}).length) return true;
    if (this.results()) return true;
    if (mode !== 'live') return false;
    const now = this.store.dataNow();
    return sessionOver(s, now) || startProcedure(s, now)?.stage === 'countdown';
  }

  /** A race or sprint has just finished (chequered flag shown, not yet an old session). */
  results() {
    const s = this.store.state;
    if (sessionKind(s) !== 'race' || sessionPhase(s) !== 'finished') return false;
    return !(this.store.status?.mode === 'live' && sessionOver(s, this.store.dataNow()));
  }

  /** Show it in place of the timing tower? (the user can switch to the timing and back) */
  wanted() {
    if (!this.idle()) return false;
    const key = this.store.state.SessionInfo?.Key ?? 'none';
    return !(this.store.showTiming != null && this.store.showTiming === key && Object.keys(this.store.state.TimingData?.Lines || {}).length);
  }

  async load(force = false) {
    if (this.loading || (!force && Date.now() - this.fetchedAt < 4 * 60000)) return;
    this.loading = true;
    try {
      const r = await fetch(`/api/nextup${force ? '?fresh' : ''}`);
      if (r.ok) { this.data = await r.json(); this.store.nextup = this.data; this.fetchedAt = Date.now(); this.store.dirty(); }
    } catch { /* keep the last one */ }
    this.loading = false;
  }

  /** The panel content (redrawn only when the data changes; the countdown ticks in frame()). */
  render(el) {
    this.el = el;
    if (this.results()) { this.#renderResults(el); return; }
    this.load();
    const d = this.data;
    const s = this.store.state;
    const over = sessionOver(s, this.store.dataNow());
    const lastName = Object.keys(s.TimingData?.Lines || {}).length ? s.SessionInfo?.Name : null;
    const key = `${d?.generated}|${this.store.connected}|${this.store.selected}|${lastName}|${over}|${document.body.dataset.theme}|${s.SessionInfo?.Key}|${JSON.stringify(this.store.fav)}|${this.store.standings?.generated}`;
    if (key === this.drawn) return;
    this.drawn = key;
    el.classList.add('hub');

    if (!this.store.connected) { el.innerHTML = '<div class="nu"><h3>Connecting to Pit Wall…</h3><p class="muted">Make sure Pit Wall is running on your laptop.</p></div>'; return; }
    const next = d?.next;
    const start = next ? Date.parse(next.start) : null;
    const off = d?.meeting?.gmtOffset;
    const yours = start ? new Date(start).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
    const track = start && off ? sessionLocalTime(new Date(start).toISOString(), off).slice(0, 5) : '';
    const w = d?.weather;
    const v = verdict(w);

    const top = next ? `<div class="nu-top">
        <div class="nu-when">
          <div class="nu-k">Up next</div>
          <div class="nu-title">${esc(d.meeting?.name || next.race || '')}${d.meeting?.name || next.race ? ' · ' : ''}<b>${esc(next.name)}</b></div>
          <div class="nu-cd" data-to="${start}">${countdown(start - Date.now())}</div>
          <div class="nu-sub">${esc(yours)} your time${track ? ` · ${esc(track)} at the track` : ''}</div>
        </div>
        ${w ? `<div class="nu-wx ${v?.cls || ''}">
          <div class="nu-k">Forecast for the start</div>
          <div class="nu-wx-main">${w.rainChance >= 35 ? DROP : ''}<b>${Math.round(w.temp)}°</b><span>${w.rainChance ?? '–'}% chance of rain${w.rain > 0 ? ` · ${w.rain} mm/h` : ''}</span></div>
          <div class="nu-wx-sub">Wind ${Math.round(w.wind ?? 0)} km/h · cloud ${w.cloud ?? '–'}%${(w.later || []).length ? ` · next 2 h: ${w.later.map((x) => `${x.rainChance ?? '–'}%`).join(', ')} rain` : ''}</div>
          ${v ? `<div class="nu-verdict">${esc(v.text)}</div>` : ''}
        </div>` : ''}
      </div>` : `<div class="nu-top"><div class="nu-when"><div class="nu-k">No live session right now</div><div class="nu-title">${d ? 'No upcoming session found' : 'Loading the schedule…'}</div></div></div>`;

    const grid = d?.grid ? this.#grid(d.grid) : '';
    const last = !lastName ? '' : over
      ? `<div class="nu-last">${esc(lastName)} is over. <button class="btn" data-hub="show">Show ${esc(lastName)} timing</button></div>`
      : `<div class="nu-last">Timing fills in once the session starts. <button class="btn" data-hub="show">Show the timing now</button></div>`;
    el.innerHTML = `<div class="nu">${top}${this.#favCard(d)}${grid}${last}
      <div class="actions"><button class="btn" data-show-panel="champ">Championship standings</button><button class="btn" data-open-replays>Watch a replay</button><button class="btn" data-hub="demo">Try the demo race</button></div></div>`;
  }

  /** Your favourite's car number this weekend: the feed's, else the grid's, else the standings'. */
  #favNum(d) {
    const fav = this.store.fav;
    if (!fav) return null;
    return this.store.favNum() || d?.grid?.rows?.find((r) => fav.tla && r.driver?.tla === fav.tla)?.num
      || this.store.standings?.drivers?.find((x) => fav.tla && x.code === fav.tla)?.num || fav.num;
  }

  /** Your favourite between sessions: championship, this weekend so far, grid slot, or the last race. */
  #favCard(d) {
    const fav = this.store.fav;
    if (!fav) return d ? '<div class="nu-fav none"><span>Pick a favourite driver to see their weekend and championship here.</span><button class="btn" data-open-fav>Choose</button></div>' : '';
    const num = this.#favNum(d);
    const st = this.store.standings;
    const me = st?.drivers?.find((x) => x.code === fav.tla);
    const live = this.store.state.DriverList?.[num];
    const who = live?.Tla ? live : { RacingNumber: num, Tla: fav.tla, TeamName: fav.team, TeamColour: fav.colour, FullName: fav.name };
    const lines = [];
    if (me) {
      const ahead = st.drivers.find((x) => x.pos === me.pos - 1);
      const behind = st.drivers.find((x) => x.pos === me.pos + 1);
      const gap = me.pos === 1 ? (behind ? `leads ${behind.code} by ${me.points - behind.points}` : 'leads') : ahead ? `${ahead.points - me.points} behind ${ahead.code}` : '';
      lines.push(['<span data-show-panel="champ" title="Open the Championship panel">Championship</span>', `<b>${ord(me.pos)}</b> · ${me.points} pts${gap ? ` · ${esc(gap)}` : ''}${me.wins ? ` · ${me.wins} win${me.wins > 1 ? 's' : ''}` : ''}`, `after round ${st.round}`]);
    }
    const done = (d?.weekend || []).map((w) => {
      const r = w.results.find((x) => x.num === String(num));
      if (!r) return null;
      const res = r.dsq ? 'DSQ' : r.dns ? 'DNS' : r.dnf ? 'DNF' : r.pos ? `P${r.pos}` : '–';
      return `<span class="nu-fav-s"><small>${esc(SHORT[w.name] || w.name)}</small><b>${res}</b></span>`;
    }).filter(Boolean);
    if (done.length) lines.push(['This weekend', done.join('')]);
    const slot = d?.grid?.rows?.find((r) => r.num === String(num));
    if (slot) lines.push([d.grid.for === 'Sprint' ? 'Sprint grid' : 'Grid', `<b>P${slot.pos}</b>${slot.quali && slot.quali !== slot.pos ? ` · qualified P${slot.quali}` : ''}${slot.reason?.what && !slot.reason.inherited ? ` · ${esc(slot.reason.what)}` : ''}`, d.grid.status === 'official' ? '' : 'provisional']);
    const lr = !done.length && st?.last?.results?.find((x) => x.code === fav.tla);
    if (lr) {
      const moved = lr.grid && lr.pos ? lr.grid - lr.pos : 0;
      const res = /^\d+$/.test(lr.text) ? `P${lr.pos}` : lr.text === 'R' ? 'DNF' : esc(lr.text);
      lines.push(['Last time out', `${esc(st.last.name.replace(/ Grand Prix$/, ' GP'))} · <b>${res}</b>${lr.grid ? ` from P${lr.grid}` : ' from the pit lane'}${moved > 0 ? ` <span class="nu-chg up">▲${moved}</span>` : moved < 0 ? ` <span class="nu-chg down">▼${-moved}</span>` : ''}${lr.points ? ` · +${lr.points} pts` : ''}${lr.fastest ? ' · fastest lap' : ''}`]);
    }
    return `<div class="nu-fav" data-select="${esc(num || '')}" style="--tc:${teamColor(who)}">
        <div class="nu-fav-who">${avatar(who, 'av')}<div><div class="nu-k">${STAR} Your driver</div><b>${esc(who.Tla || fav.tla)}</b><small>${esc(who.FullName || fav.name || '')}${who.TeamName || fav.team ? ` · ${esc(who.TeamName || fav.team)}` : ''}</small></div></div>
        <div class="nu-fav-lines">${lines.map(([k, v, sub]) => `<div><span class="nu-fav-k">${k}</span><span class="nu-fav-v">${v}${sub ? ` <em>${esc(sub)}</em>` : ''}</span></div>`).join('') || '<div class="muted">Their weekend fills in here once sessions are done.</div>'}</div>
      </div>`;
  }

  #driver(row) {
    const live = this.store.state.DriverList?.[row.num];
    const d = row.driver || {};
    // Prefer the feed's own entry (it has the current photo); OpenF1 otherwise.
    return live?.Tla ? live : { RacingNumber: row.num, Tla: d.tla, TeamName: d.team, TeamColour: d.colour, HeadshotUrl: d.headshot, FullName: `${d.first || ''} ${d.last || ''}`.trim() };
  }

  #grid(g) {
    const sel = this.store.selected;
    const s = this.store.state;
    const raceState = sessionKind(s) === 'race' && !sessionOver(s, this.store.dataNow());
    const slots = g.rows.map((r) => {
      const d = this.#driver(r);
      const pen = r.reason && !r.reason.inherited && r.change !== 0;
      const chg = r.change > 0 ? `<span class="nu-chg up" title="Qualified P${r.quali}">▲${r.change}</span>`
        : r.change < 0 ? `<span class="nu-chg down" title="Qualified P${r.quali}">▼${-r.change}</span>` : '<span class="nu-chg">–</span>';
      const stint = raceState ? currentStint(s, r.num) : null; // starting tyre, once the race session is live
      const fav = isFavourite(this.store.fav, r.num, d.Tla);
      return `<div class="nu-slot ${r.pos % 2 ? 'gl' : 'gr'}${sel === r.num ? ' mine' : ''}${fav ? ' fav' : ''}${pen ? ' pen' : ''}" data-select="${esc(r.num)}" style="--tc:#${esc(d.TeamColour || '777')}" title="${esc(d.FullName || d.Tla || '')}${r.quali ? ` · qualified P${r.quali}` : ''}${r.reason?.text ? ` · ${r.reason.text}` : ''}">
        <span class="nu-pos">${r.pos}</span>${avatar(d, 'av')}<span class="nu-who"><b>${fav ? STAR : ''}${esc(d.Tla || r.num)}</b><small>${esc(d.TeamName || '')}</small></span>
        ${stint?.Compound ? `<span class="tyre ${esc(stint.Compound)}" title="Starting tyre: ${esc(stint.Compound.toLowerCase())}">${esc(compoundLetter(stint.Compound))}</span>` : ''}${chg}</div>`;
    }).join('');
    const moved = g.rows.filter((r) => r.reason && !r.reason.inherited && r.change !== 0 || r.change < 0);
    const ups = g.rows.filter((r) => r.reason?.inherited).length;
    const why = moved.length ? `<div class="nu-why"><h4>Why the grid differs from ${esc(g.from.toLowerCase())}</h4>
        ${moved.map((r) => {
          const d = this.#driver(r);
          const what = [r.reason?.what, r.reason?.why].filter(Boolean).join(' · ') || 'Moved back';
          return `<div class="nu-wrow" data-select="${esc(r.num)}">${avatar(d, 'av av-sm')}<b>${esc(d.Tla || r.num)}</b><span class="nu-from">${r.quali ? `P${r.quali} → P${r.pos}` : `P${r.pos}`}</span><em>${esc(what)}</em></div>`;
        }).join('')}
        ${ups ? `<p class="nu-note">${ups} other driver${ups > 1 ? 's' : ''} moved up because of these penalties.</p>` : ''}
        ${g.note ? `<p class="nu-note">F1: “${esc(g.note)}”</p>` : ''}
      </div>` : `<p class="nu-note">${g.status === 'official' ? `Same order as ${esc(g.from.toLowerCase())}.` : ''}</p>`;
    return `<div class="nu-sec"><h4>${g.for === 'Sprint' ? 'Sprint grid' : 'Starting grid'}</h4>
        <span class="tag${g.status === 'official' ? ' ok' : ''}">${g.status === 'official' ? 'After penalties' : 'Provisional · qualifying order'}</span>
        <span class="muted nu-src">from ${esc(g.from)}${g.status !== 'official' ? ' · penalties may still change it' : ''}</span></div>
      <div class="nu-gridwrap"><div class="nu-line" aria-hidden="true"></div><div class="nu-grid">${slots}</div></div>${why}`;
  }

  /**
   * After the chequered flag: podium, classification (places gained from the grid,
   * gaps, stops, best laps), the fastest lap, unserved time penalties added, track
   * limits (laps deleted, black-and-white flags, penalties) and the stewards' cases still open.
   */
  #renderResults(el) {
    const s = this.store.state;
    const lines = s.TimingData?.Lines || {};
    const dl = s.DriverList || {};
    const app = s.TimingAppData?.Lines || {};
    const order = driverOrder(s).filter((n) => lines[n]);
    const pens = penalties(s, this.store.history);
    const cases = investigations(s).filter((x) => x.status === 'after' || x.status === 'investigating');
    // Fastest lap: the quickest personal best in the field.
    let fl = null;
    for (const n of order) {
      const v = lines[n]?.BestLapTime?.Value;
      const sec = v && /^(\d+):(\d+\.\d+)$/.exec(v);
      const t = sec ? Number(sec[1]) * 60 + Number(sec[2]) : null;
      if (t && (!fl || t < fl.t)) fl = { n, t, v, lap: lines[n].BestLapTime.Lap };
    }
    // The order with the penalties it doesn't have yet: unserved ones (until F1 finalises
    // the result, which adds them itself) and the stewards' decisions after the feed closed.
    const sw = this.store.standings?.stewards;
    const cls = classify(s, { history: this.store.history, stewards: sw });
    const official = cls.official;
    const finalOrder = cls.order;
    const dsq = new Set(cls.dsq);
    const owedBy = (n, src) => (cls.extra[n]?.items || []).filter((x) => x.source === src && x.kind !== 'dsq').reduce((a, x) => a + x.secs, 0);
    const feedOwed = order.some((n) => owedBy(n, 'feed'));
    const inOrder = official && order.some((n) => pens[n]?.pending);
    // Each car's time behind the winner, with its added penalty.
    const gaps = Object.keys(cls.extra).length ? raceGaps(s) : {};
    const total = (n) => (gaps[n] ?? NaN) + (cls.extra[n]?.secs || 0);
    // The stewards' documents for this race, to settle cases left "after the race".
    const outcome = settledBy(s, sw);
    const tl = trackLimits(s);
    const tls = limitsSummary(tl);
    const favNum = this.store.favNum();
    const key = `res|${finalOrder.join(',')}|${order.map((n) => lines[n]?.GapToLeader).join(',')}|${cases.map((x) => outcome(x)?.doc ?? '-').join(',')}|${tls.deleted}|${tls.flagged.length}|${this.store.selected}|${document.body.dataset.theme}|${favNum}|${this.store.standings?.generated}`;
    if (key === this.drawn) return;
    this.drawn = key;
    el.classList.add('hub');
    const who = (n) => dl[n] || { RacingNumber: n, Tla: n };
    const gapText = (n) => {
      const l = lines[n];
      if (l.Retired) return 'DNF';
      if (l.Stopped) return 'Stopped';
      if (dsq.has(n)) return 'Disqualified';
      const g = String(l.GapToLeader || '');
      if (finalOrder[0] === n) return 'Winner';
      const lead = finalOrder[0];
      // A penalty moves the gap: work it out again from the race time (cars on the lead lap).
      if ((cls.extra[n] || cls.extra[lead]) && !/L/i.test(g) && Number.isFinite(total(n) - total(lead))) return `+${(total(n) - total(lead)).toFixed(3)}`;
      const lapped = /^(\d+)\s*L$/i.exec(g);
      if (lapped) return `+${lapped[1]} lap${lapped[1] === '1' ? '' : 's'}`;
      return g || '–';
    };
    const podium = finalOrder.slice(0, 3).map((n, i) => {
      const d = who(n);
      return `<div class="rs-pod p${i + 1}${n === favNum ? ' fav' : ''}" data-select="${esc(n)}" style="--tc:${teamColor(d)}">
        <span class="rs-place">${i + 1}</span>${avatar(d, 'av')}<b>${esc(d.Tla || n)}</b><small>${esc(d.TeamName || '')}</small><em>${esc(gapText(n))}</em></div>`;
    });
    const rows = finalOrder.map((n, i) => {
      const d = who(n);
      const l = lines[n];
      const grid = Number(app[n]?.GridPos) || null;
      const pos = i + 1;
      const moved = grid && !l.Retired && !dsq.has(n) ? grid - pos : null;
      const chg = moved > 0 ? `<span class="nu-chg up">▲${moved}</span>` : moved < 0 ? `<span class="nu-chg down">▼${-moved}</span>` : '<span class="nu-chg">–</span>';
      const late = (cls.extra[n]?.items || []).filter((x) => x.source === 'stewards');
      const pen = [
        owedBy(n, 'feed') ? `<span class="d-pen" title="Time penalty not served: added to the order here">+${owedBy(n, 'feed')}s</span>` : '',
        official && pens[n]?.pending ? `<span class="d-pen" title="Time penalty, already in the official order">+${pens[n].pending}s</span>` : '',
        ...late.map((x) => `<span class="d-pen late" title="The stewards after the race: ${esc(x.decision || '')} (FIA document ${esc(x.doc)})">${x.kind === 'dsq' ? 'DSQ' : `+${x.secs}s`}</span>`),
      ].join('');
      const open = cases.some((x) => !outcome(x) && x.cars.some((c) => c.num === n)) ?'<span class="d-inv after" title="Still with the stewards">INV</span>' : '';
      const t = tl[n];
      const bw = t?.bw.some((x) => x.limits) ? `<span class="bw-flag" title="Black-and-white flag for track limits (${t.strikes} strikes${t.penalties.length ? `, then a ${t.penalties.map((x) => x.text.toLowerCase()).join(' and a ')}` : ''})"></span>` : '';
      return `<div class="rs-row${this.store.selected === n ? ' mine' : ''}${n === favNum ? ' fav' : ''}${l.Retired || l.Stopped || dsq.has(n) ? ' out' : ''}" data-select="${esc(n)}" style="--tc:${teamColor(d)}">
        <span class="rs-pos">${l.Retired || l.Stopped || dsq.has(n) ? '–' : pos}</span>${avatar(d, 'av av-sm')}<b>${n === favNum ? STAR : ''}${esc(d.Tla || n)}</b><span class="rs-team">${esc(d.TeamName || '')}</span><span class="rs-tags">${pen}${open}${bw}</span>
        <span class="rs-grid">${grid ? `P${grid}` : ''}</span>${chg}<span class="rs-gap">${esc(gapText(n))}</span>
        <span class="rs-stops">${esc(l.NumberOfPitStops ?? '')}</span><span class="rs-best${fl?.n === n ? ' purple' : ''}">${esc(l.BestLapTime?.Value || '')}</span></div>`;
    }).join('');
    // Your favourite's race in one line: result, places from the grid, stops, best lap, points.
    let favLine = '';
    if (favNum && lines[favNum]) {
      const l = lines[favNum];
      const d = who(favNum);
      const pos = finalOrder.indexOf(favNum) + 1;
      const grid = Number(app[favNum]?.GridPos) || null;
      const out = l.Retired || l.Stopped;
      const bits = [dsq.has(favNum) ? `${esc(d.Tla || favNum)} was <b>disqualified</b>` : out ? `${esc(d.Tla || favNum)} retired${l.NumberOfLaps ? ` after ${esc(l.NumberOfLaps)} laps` : ''}` : `${esc(d.Tla || favNum)} finished <b>P${pos}</b>`];
      if (grid) bits.push(`started P${grid}${!out && grid !== pos ? ` (${grid > pos ? `up ${grid - pos}` : `down ${pos - grid}`})` : ''}`);
      if (l.NumberOfPitStops != null) bits.push(`${esc(l.NumberOfPitStops)} stop${Number(l.NumberOfPitStops) === 1 ? '' : 's'}`);
      if (l.BestLapTime?.Value) bits.push(`best lap ${esc(l.BestLapTime.Value)}${fl?.n === favNum ? ' (fastest)' : ''}`);
      const gone = tl[favNum]?.laps.filter((e) => !e.reinstated).length;
      if (gone) bits.push(`${gone} lap${gone === 1 ? '' : 's'} deleted${tl[favNum].bw.some((x) => x.limits) ? ', black-and-white flag' : ''}`);
      const ch = liveStandings(s, this.store.standings, this.store.schedule, { history: this.store.history, stewards: sw })?.rows.get(d.Tla);
      if (ch) bits.push(`+${ch.add} pts → ${ord(ch.newPos)} in the championship (${ch.now} pts)`);
      favLine = `<p class="rs-fav" data-select="${esc(favNum)}">${STAR}<span>${bits.join(' · ')}</span></p>`;
    }
    const name = s.SessionInfo?.Meeting?.Name || '';
    el.innerHTML = `<div class="nu rs">
      <div class="rs-head"><div><div class="nu-k">${cls.post.length ? 'Result with the stewards\' later decisions' : official ? 'Official result' : 'Provisional result'}${feedOwed ? ' · time penalties added' : inOrder ? ' · includes time penalties' : ''}</div>
        <div class="nu-title">${esc(name)}${name ? ' · ' : ''}<b>${esc(s.SessionInfo?.Name || 'Race')}</b>${s.LapCount?.TotalLaps ? ` · ${esc(s.LapCount.TotalLaps)} laps` : ''}</div></div>
        <div class="rs-btns"><button class="btn" data-show-panel="champ">Standings after it</button><button class="btn" data-hub="show">Show timing</button></div></div>
      <div class="rs-podium">${[podium[1], podium[0], podium[2]].filter(Boolean).join('')}</div>
      ${favLine}
      ${fl ? `<p class="rs-fl"><span class="rs-flag">Fastest lap</span> <b data-select="${esc(fl.n)}">${esc(who(fl.n).Tla || fl.n)}</b> ${esc(fl.v)}${fl.lap ? ` · lap ${esc(fl.lap)}` : ''}</p>` : ''}
      ${tls.deleted ? `<p class="rs-tl"><span class="rs-flag tl">Track limits</span> ${tls.deleted} lap${tls.deleted === 1 ? '' : 's'} deleted${tls.top.length ? ` · most: ${tls.top.slice(0, 3).map((x) => `<b data-select="${esc(x.num)}">${esc(x.tla)}</b> ${x.n}`).join(', ')}` : ''}${tls.flagged.length ? ` · black-and-white flag: ${tls.flagged.map(esc).join(', ')}` : ''}${tls.penalised.length ? ` · penalised: ${tls.penalised.map(esc).join(', ')}` : ''}</p>` : ''}
      ${cls.changed.length ? `<p class="nu-note">Places changed by penalties: ${cls.changed.map((x) => `${esc(who(x.num).Tla || x.num)} P${x.from} → P${x.to}`).join(', ')}.</p>` : ''}
      <div class="rs-table"><div class="rs-row rs-th"><span class="rs-pos">Pos</span><span></span><b>Driver</b><span class="rs-team"></span><span class="rs-tags"></span><span class="rs-grid">Grid</span><span class="nu-chg">+/−</span><span class="rs-gap">Gap</span><span class="rs-stops">Stops</span><span class="rs-best">Best lap</span></div>${rows}</div>
      ${this.#cases(cases, outcome, who)}
    </div>`;
  }

  /** Cases the stewards took after the race: settled (from the FIA's documents) or still open. */
  #cases(cases, outcome, who) {
    if (!cases.length) return '';
    const settled = cases.map((x) => ({ x, d: outcome(x) })).filter((c) => c.d);
    const open = cases.filter((x) => !settled.some((c) => c.x === x));
    const row = (x, right) => `<div class="rs-case"><b>${x.cars.map((c) => esc(c.tla)).join(' & ')}</b>${right}<em>${esc(x.reason || 'Incident')}${x.where ? ` · ${esc(x.where.toLowerCase())}` : ''}</em></div>`;
    return `<div class="nu-why">
      ${settled.length ? `<h4>The stewards decided</h4>${settled.map(({ x, d }) => row(x, `<span class="${d.penalty ? 'rs-pen' : 'rs-nfa'}" title="${esc(d.title)}">${esc((d.decision || 'Decided').replace(/\.$/, ''))} <small>FIA document ${esc(d.doc)}</small></span>`)).join('')}` : ''}
      ${open.length ? `<h4>Still with the stewards</h4>${open.map((x) => row(x, `<span>${esc(STATUS_LABEL[x.status])}</span>`)).join('')}<p class="nu-note">These can still change the result.</p>` : ''}
    </div>`;
  }

  frame() {
    const cd = this.el && !this.el.hidden ? this.el.querySelector('.nu-cd') : null;
    if (!cd) return;
    const ms = Number(cd.dataset.to) - Date.now();
    const txt = countdown(ms);
    if (cd.textContent !== txt) cd.textContent = txt;
    // Once it has started (or the time is past), check what's next again.
    if (ms < -60000 && Date.now() - this.fetchedAt > 60000) this.load(true);
  }
}
