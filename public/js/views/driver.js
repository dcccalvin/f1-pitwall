// Driver focus: everything about one driver in one place. Click a driver anywhere
// (timing tower, map, battles, radio, moments, race control) to follow them here.
import { esc, teamColor, sessionKind, segClass, driverOrder, currentStint, stintList, compoundLetter, parseLap, fmtLap, sessionLocalTime, trackState, sessionPhase } from '../format.js';
import { rejoinEstimate, raceGaps } from '../racegaps.js';
import { penalties, penaltyBadge } from '../penalties.js';
import { investigations, STATUS_LABEL } from '../investigations.js';
import { avatar, teamLogo, carImage, img } from '../media.js';
import { isFavourite, STAR } from '../favourite.js';
import { liveStandings, ord } from '../championship.js';
import { settledBy } from '../classification.js';
import { trackLimits, deletionFor, describe, onFinalWarning } from '../tracklimits.js';

const COMP_COLOR = { SOFT: 'var(--tyre-soft)', MEDIUM: 'var(--tyre-medium)', HARD: 'var(--tyre-hard)', INTERMEDIATE: 'var(--tyre-inter)', WET: 'var(--tyre-wet)' };
const list = (raw) => (Array.isArray(raw) ? raw : Object.values(raw || {})).filter(Boolean);
const signed = (v) => (v == null || !isFinite(v) ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(3)}`);

export class DriverPanel {
  constructor(store) {
    this.store = store;
    this.root = document.getElementById('driver');
    this.key = '';
    this.root.addEventListener('click', (e) => {
      const t = e.target.closest('[data-pick],[data-act],[data-radio],[data-num]');
      if (!t) return;
      if (t.dataset.pick) store.select(t.dataset.pick);
      else if (t.dataset.radio) store.playRadio?.(t.dataset.radio);
      else if (t.dataset.act === 'follow') { store.map?.setFollow(!store.map.follow); this.key = ''; store.dirty(); }
      else if (t.dataset.act === 'alerts') { store.setAlerts(!store.alerts); this.key = ''; store.dirty(); }
      else if (t.dataset.act === 'fav') {
        const num = store.selected, d = store.state.DriverList?.[num];
        const was = isFavourite(store.fav, num, d?.Tla);
        store.setFavourite(was ? null : num);
        store.toast(was ? `${d?.Tla || num} is no longer your favourite` : `${d?.Tla || num} is your favourite driver: starred everywhere, in the top bar, and followed when a session starts`, was ? '' : 'fav');
      }
      else if (t.dataset.act === 'clear') store.select(null);
      else if (t.dataset.num) store.select(t.dataset.num);
    });
  }

  update() {
    const s = this.store.state;
    const num = this.store.selected;
    const lines = s.TimingData?.Lines || {};
    if (!num || !lines[num]) return this.#empty(s);

    const kind = sessionKind(s);
    const order = driverOrder(s);
    const i = order.indexOf(num);
    const l = lines[num];
    const d = s.DriverList?.[num] || {};
    const dl = s.DriverList || {};
    const stats = s.TimingStats?.Lines?.[num] || {};
    const st = currentStint(s, num);
    const now = this.store.playNow();
    const laps = this.store.history?.of(num, now) || [];
    const part = Number(s.TimingData?.SessionPart) || 1;

    // neighbours
    const ahead = order[i - 1], behind = order[i + 1];
    let gap, intAhead, intBehind;
    if (kind === 'race') {
      gap = l.GapToLeader; intAhead = l.IntervalToPositionAhead?.Value; intBehind = lines[behind]?.IntervalToPositionAhead?.Value;
    } else {
      const q = (x) => (kind === 'quali' ? list(x?.Stats)[part - 1] : null);
      gap = q(l)?.TimeDiffToFastest ?? l.TimeDiffToFastest; intAhead = q(l)?.TimeDiffToPositionAhead ?? l.TimeDiffToPositionAhead;
      intBehind = q(lines[behind])?.TimeDiffToPositionAhead ?? lines[behind]?.TimeDiffToPositionAhead;
    }

    // laps
    const bestLap = kind === 'quali' ? (list(l.BestLapTimes)[part - 1]?.Value || l.BestLapTime?.Value) : l.BestLapTime?.Value;
    const bestSecs = list(stats.BestSectors).map((x) => parseLap(x?.Value));
    const ideal = bestSecs.length === 3 && bestSecs.every((x) => x) ? bestSecs.reduce((a, b) => a + b, 0) : null;
    const bestS = parseLap(bestLap);

    // race control mentions of this car
    // "CAR 63 (RUS) ..." or "CARS 6 (HAD) AND 30 (LAW) ..."
    const mention = new RegExp(`\\b${num} \\([A-Z]{3}\\)`);
    const rcm = list(s.RaceControlMessages?.Messages).filter((m) => mention.test(m.Message || ''));
    const seenMsg = new Set();
    const mentions = rcm.filter((m) => { const k = m.Utc + m.Message; if (seenMsg.has(k)) return false; seenMsg.add(k); return true; });
    // Deleted laps and track-limits strikes (reinstated laps given back).
    const tl = trackLimits(s)[num];
    const strikes = tl?.strikes || 0;
    const bw = !!tl?.bw.some((x) => x.limits);
    const lastDel = deletionFor(tl, Number(l.NumberOfLaps), parseLap(l.LastLapTime?.Value));
    // In qualifying: where a deleted lap would have put them, against everyone's best now.
    const rankOf = (secs) => {
      if (kind !== 'quali' || !secs) return null;
      const q = (x) => list(x?.BestLapTimes)[part - 1]?.Value || x?.BestLapTime?.Value;
      return 1 + order.filter((n) => n !== num && parseLap(q(lines[n])) && parseLap(q(lines[n])) < secs).length;
    };

    // team radio from this driver
    const clips = list(s.TeamRadio?.Captures).filter((c) => String(c.RacingNumber) === String(num)).slice(-6).reverse();

    const pens = penalties(s, this.store.history);
    const settled = settledBy(s, this.store.standings?.stewards);
    const grid = Number(s.TimingAppData?.Lines?.[num]?.GridPos);
    const gained = kind === 'race' && grid ? grid - Number(l.Position) : null;
    const status = l.Retired ? 'Retired' : l.Stopped ? 'Stopped' : l.KnockedOut ? `Out in Q${part - 1 || 1}` : l.InPit ? 'In the pits' : l.PitOut ? 'Out lap' : '';

    const model = {
      num, pos: l.Position, tla: d.Tla, name: d.FullName || d.BroadcastName, team: d.TeamName, color: teamColor(d), status,
      gap, intAhead, intBehind, ahead: ahead && dl[ahead]?.Tla, behind: behind && dl[behind]?.Tla, aheadNum: ahead, behindNum: behind,
      last: l.LastLapTime?.Value, lastCls: lastDel ? 'deleted' : l.LastLapTime?.OverallFastest ? 'purple' : l.LastLapTime?.PersonalFastest ? 'green' : '', lastDel: lastDel && describe(lastDel),
      best: bestLap, bestRank: stats.PersonalBestLapTime?.Position, ideal: ideal && fmtLap(ideal), idealGain: ideal && bestS ? bestS - ideal : null,
      comp: st?.Compound, age: st?.TotalLaps, fresh: st?.New === 'true' || st?.New === true, pits: l.NumberOfPitStops, lapsDone: l.NumberOfLaps,
      trap: l.Speeds?.ST?.Value, trapBest: stats.BestSpeeds?.ST?.Value, trapRank: stats.BestSpeeds?.ST?.Position, gained, strikes, bw,
      warned: onFinalWarning(tl), tlPens: (tl?.penalties || []).map((x) => x.text),
      deleted: (tl?.laps || []).map((e) => [e.lap, e.time, describe(e), e.strike, e.pit, !!e.reinstated, e.utc, e.secs && e.secs < (bestS || Infinity) ? rankOf(e.secs) : null]),
      sectors: list(l.Sectors).map((x, k) => ({ v: x?.Value, cls: x?.OverallFastest ? 'purple' : x?.PersonalFastest ? 'green' : '', segs: list(x?.Segments).map((g) => segClass(g?.Status)), pb: list(stats.BestSectors)[k]?.Value, pbRank: list(stats.BestSectors)[k]?.Position })),
      laps: laps.map((x) => { const del = deletionFor(tl, x.lap, x.time); return [x.lap, x.time, x.pb && !del, x.purple && !del, x.pit, x.comp, del ? describe(del) : '']; }),
      stints: stintList(s, num).map((x) => [x.Compound, Math.max(0, (Number(x.TotalLaps) || 0) - (Number(x.StartLaps) || 0)), x.New === 'true' || x.New === true]),
      mentions: mentions.filter((m) => !/\bDELETED\b|\bREINSTATED\b/.test(m.Message)).slice(-6).reverse().map((m) => [m.Utc, m.Message]),
      clips: clips.map((c) => [c.Path, c.Utc]),
      context: this.#context(s, kind, num, l, part, order, bestLap, kind === 'race' ? pens : {}),
      penalty: penaltyBadge(pens[num]),
      // A case left for after the session is settled by the FIA's document once it is out.
      cases: investigations(s).filter((x) => x.cars.some((c) => c.num === String(num))).map((x) => {
        const doc = settled(x);
        return doc ? [doc.penalty ? 'penalty' : 'cleared', x.reason, x.where, `${(doc.decision || 'Decided').replace(/\.$/, '')}, FIA document ${doc.doc}`, x.cars.map((c) => c.tla).join(' & ')]
          : [x.status, x.reason, x.where, x.decision, x.cars.map((c) => c.tla).join(' & ')];
      }),
      penaltyItems: (pens[num]?.items || []).map((x) => [x.kind, x.secs, x.served || '']),
      pid: d.PublicIdRight || d.HeadshotUrl || '', theme: document.body.dataset.theme,
      follow: !!this.store.map?.follow, alerts: !!this.store.alerts, fav: isFavourite(this.store.fav, num, d.Tla),
      champ: this.#champ(s, d.Tla),
    };
    const key = JSON.stringify(model);
    if (key === this.key) return;
    this.key = key;
    this.root.innerHTML = this.#render(model, s, kind);
  }

  /** Championship place and points, and in a race what this result would make them. */
  #champ(s, code) {
    const st = this.store.standings;
    if (!code || !st?.drivers?.length) return null;
    const all = liveStandings(s, st, this.store.schedule, { history: this.store.history, stewards: st.stewards });
    const live = all?.rows.get(code);
    const base = st.drivers.find((x) => x.code === code);
    if (live) return { pos: live.newPos, points: live.now, add: all.mode === 'corrected' ? live.delta : live.add, mode: all.mode, was: live.pos, wasPoints: live.points };
    const fix = st.corrections?.find((x) => x.code === code);
    return base ? { pos: base.pos, points: base.points, wins: base.wins, round: st.round, fix: fix ? `${fix.dsq ? 'disqualified' : (fix.decision || 'penalised').replace(/\.$/, '').toLowerCase()} after the race` : null } : null;
  }

  /** Session-specific insight: qualifying cut-off margin, or race pit-stop rejoin estimate. */
  #context(s, kind, num, l, part, order, bestLap, pens = {}) {
    const lines = s.TimingData?.Lines || {};
    const dl = s.DriverList || {};
    if (kind === 'quali') {
      const cut = parseLap(s.TimingData?.CutOffTime);
      const mine = parseLap(bestLap);
      if (l.KnockedOut) return { kind: 'quali', text: 'Knocked out', tone: 'bad' };
      if (part >= 3) return { kind: 'quali', text: `Q3: fighting for pole · ${mine ? `best ${fmtLap(mine)}` : 'no time yet'}` };
      if (!cut) return null;
      const n = list(s.TimingData?.NoEntries)[part] || (part === 1 ? 16 : 10);
      if (!mine) return { kind: 'quali', text: `No time set yet · cut-off is ${fmtLap(cut)} (P${n})`, tone: 'warn' };
      const d = mine - cut;
      return d <= 0
        ? { kind: 'quali', text: `Safe by ${Math.abs(d).toFixed(3)} s · cut-off ${fmtLap(cut)} (P${n})`, tone: 'good' }
        : { kind: 'quali', text: `In the drop zone · needs ${d.toFixed(3)} s to reach the cut-off ${fmtLap(cut)} (P${n})`, tone: 'bad' };
    }
    if (kind === 'race') {
      const pl = this.store.circuit?.pitLoss;
      // After the chequered flag there is no stop left to make.
      if (!pl || l.InPit || l.Retired || l.Stopped || sessionPhase(s) === 'finished') return null;
      const ts = trackState(s).key;
      // Cheap stops only while the VSC is fully on: once it's ending, racing resumes before the
      // car is out of the pit lane (Qatar 2026: Norris and Hadjar lost a full stop on lap 11).
      const loss = Number(ts === 'sc' ? pl.sc : ts === 'vsc' ? pl.vsc : pl.normal);
      // An unserved time penalty is served stationary at the next stop: it adds to the loss.
      const owed = pens[num]?.pending || 0;
      const est = rejoinEstimate(s, num, loss, owed);
      if (!est) return null;
      const { pos, front, back, target } = est;
      const parts = [`Pit now → rejoin around P${pos}`];
      if (front) parts.push(`${(target - front.g).toFixed(1)} s behind ${dl[front.n]?.Tla || front.n}`);
      if (back) parts.push(`${(back.g - target).toFixed(1)} s ahead of ${dl[back.n]?.Tla || back.n}`);
      // Several cars just stopped (rain, slicks...): the others ahead may well follow.
      if (est.wave && est.wave.pos !== pos) parts.push(`${est.wave.cars} cars just pitted: if the rest come in too, P${est.wave.pos}`);
      // Where they'd finish if the race ended now, with everyone's unserved time penalties added.
      let finish = '';
      if (Object.values(pens).some((p) => p.pending)) {
        const gaps = raceGaps(s);
        const eff = gaps[num] + owed;
        let p2 = 1;
        for (const n of order) {
          if (n === num) continue;
          const o = lines[n];
          if (!o || o.Retired) continue;
          const g = gaps[n];
          if (g != null && g + (pens[n]?.pending || 0) < eff) p2++;
        }
        finish = ` · if it ended now with penalties applied: P${p2}`;
      }
      const under = ts === 'sc' ? ' under the safety car' : ts === 'vsc' ? ' under the VSC' : ts === 'vsc-ending' ? ' (VSC ending: a full stop)' : '';
      const note = `Pit loss ${loss.toFixed(1)} s${under}${owed ? ` + ${owed} s penalty served at the stop` : ''} · estimate${finish}`;
      return { kind: 'race', text: parts.join(' · '), note };
    }
    return null;
  }

  #render(m, s, kind) {
    const off = s.SessionInfo?.GmtOffset;
    const cell = (k, v, cls = '', sub = '') => `<div class="dv-cell"><div class="dv-k">${k}</div><div class="dv-v ${cls}">${v ?? '–'}</div>${sub ? `<div class="dv-sub">${sub}</div>` : ''}</div>`;
    const tyre = m.comp ? `<span class="tyre sm ${esc(m.comp)}">${compoundLetter(m.comp)}</span> ${esc(m.age ?? 0)} laps${m.fresh ? '' : ' · used'}` : '–';
    const lapsTimed = m.laps.filter((x) => x[1]);
    return `
      <div class="dv-head" style="--tc:${m.color}">
        ${img(carImage(s.DriverList?.[m.num]), 'dv-car')}
        <div class="dv-pos">${esc(m.pos || '–')}</div>
        ${avatar(s.DriverList?.[m.num], 'av av-lg')}
        <div class="dv-who"><b>${m.fav ? `<span class="dv-star" title="Your favourite driver">${STAR}</span>` : ''}${esc(m.tla || m.num)}${m.penalty ? ` <em class="d-pen">${esc(m.penalty)}</em>` : ''}</b><span>${esc(m.name || '')} · #${esc(m.num)} · ${img(teamLogo(s.DriverList?.[m.num]), 'dv-logo')}${esc(m.team || '')}</span></div>
        ${m.status ? `<span class="dv-status">${esc(m.status)}</span>` : ''}
        <div class="dv-actions">
          <button class="mini-btn fav-btn${m.fav ? ' on' : ''}" data-act="fav" title="${m.fav ? 'Your favourite driver. Click to clear.' : 'Make this your favourite driver: starred everywhere, shown in the top bar, followed when a session starts, with alerts for them'}">${STAR}<span class="dv-lbl">Favourite</span></button>
          <button class="mini-btn${m.follow ? ' on' : ''}" data-act="follow" title="Zoom the track map onto this driver">Follow<span class="dv-lbl"> on map</span></button>
          <button class="mini-btn${m.alerts ? ' on' : ''}" data-act="alerts" title="Pop-ups for this driver's pit stops, overtakes, fastest laps, penalties and radio">Alerts</button>
          <button class="icon-btn" data-act="clear" title="Stop following" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>
        </div>
      </div>
      ${m.context ? `<div class="dv-context ${m.context.tone || ''}"><b>${esc(m.context.text)}</b>${m.context.note ? `<span>${esc(m.context.note)}</span>` : ''}</div>` : ''}
      <div class="dv-grid">
        ${cell(kind === 'race' ? 'Gap to leader' : 'Gap to fastest', esc(m.gap || (m.pos === '1' ? 'Leader' : '–')))}
        ${cell('Car ahead', m.ahead ? `<button class="dv-link" data-num="${esc(m.aheadNum)}">${esc(m.ahead)}</button> ${esc(m.intAhead || '')}` : '–')}
        ${cell('Car behind', m.behind ? `<button class="dv-link" data-num="${esc(m.behindNum)}">${esc(m.behind)}</button> ${esc(m.intBehind || '')}` : '–')}
        ${cell('Last lap', m.lastDel ? `<s>${esc(m.last)}</s>` : esc(m.last || '–'), m.lastCls, m.lastDel ? `Deleted · ${esc(m.lastDel.toLowerCase())}` : '')}
        ${cell('Best lap', esc(m.best || '–'), '', m.bestRank ? `P${esc(m.bestRank)} on best laps` : '')}
        ${cell('Ideal lap', esc(m.ideal || '–'), '', m.idealGain > 0.001 ? `${m.idealGain.toFixed(3)} s left on the table` : m.ideal ? 'Best lap = best sectors' : 'Sum of best sectors')}
        ${cell('Tyre', tyre)}
        ${cell(kind === 'race' ? 'Pit stops' : 'Laps', esc(kind === 'race' ? m.pits ?? 0 : m.lapsDone ?? 0), '', kind === 'race' ? `${esc(m.lapsDone ?? 0)} laps done` : '')}
        ${cell('Speed trap', m.trapBest ? `${esc(m.trapBest)} km/h` : '–', '', m.trapRank ? `P${esc(m.trapRank)} fastest · last ${esc(m.trap || '–')}` : '')}
        ${kind === 'race' ? cell('Since start', m.gained == null ? '–' : m.gained > 0 ? `▲ ${m.gained}` : m.gained < 0 ? `▼ ${-m.gained}` : 'No change', m.gained > 0 ? 'up' : m.gained < 0 ? 'down' : '') : ''}
        ${(() => {
          // Strikes matter in races (three: black-and-white flag; the next one: a penalty).
          const n = m.deleted.filter((x) => !x[5]).length;
          if (kind !== 'race') return cell('Deleted laps', n ? String(n) : 'None', '', n ? `${m.strikes} for track limits` : 'No laps deleted');
          const sub = m.tlPens.length ? `${m.tlPens.join(', ')} for track limits` : m.warned ? 'Black-and-white flag · the next one is reported' : m.bw ? 'Black-and-white flag shown' : n ? `${n} lap${n > 1 ? 's' : ''} deleted` : '';
          return cell('Track limits', m.strikes ? `${m.strikes} strike${m.strikes > 1 ? 's' : ''}${m.bw ? ' <span class="bw-flag" title="Black-and-white flag"></span>' : ''}` : 'Clean', m.tlPens.length || m.warned ? 'bad' : m.strikes >= 2 ? 'warn' : '', sub);
        })()}
        ${m.cases.length ? (() => {
          const open = m.cases.filter(([st]) => st === 'investigating' || st === 'after' || st === 'noted');
          const head = open.length ? `${open.length} open` : 'All settled';
          const lines = m.cases.map(([st, reason, where, decision, who]) => `${STATUS_LABEL[st]}${decision && decision !== STATUS_LABEL[st] ? ` (${decision})` : ''}: ${reason || 'incident'}${where ? `, ${where.toLowerCase()}` : ''}${who.includes('&') ? ` · ${who}` : ''}`);
          return cell('Stewards', esc(head), open.some(([st]) => st !== 'noted') ? 'warn' : '', esc(lines.join(' · ')));
        })() : ''}
        ${m.champ ? cell('Championship', `${ord(m.champ.pos)} · ${m.champ.points} pts`, m.champ.add != null && m.champ.was && m.champ.pos < m.champ.was ? 'up' : m.champ.add != null && m.champ.was && m.champ.pos > m.champ.was ? 'down' : '',
          m.champ.add != null ? `${{ live: 'If it ended now', provisional: 'With this result', corrected: "With the stewards' later decision" }[m.champ.mode]}: ${m.champ.add < 0 ? '−' : '+'}${Math.abs(m.champ.add)} (from ${m.champ.was ? ord(m.champ.was) : 'no points'}, ${m.champ.wasPoints} pts)`
            : `${m.champ.wins} win${m.champ.wins === 1 ? '' : 's'} · after round ${m.champ.round}${m.champ.fix ? ` · ${m.champ.fix}` : ''}`) : ''}
        ${m.penaltyItems.length ? cell('Penalties', m.penalty ? `${esc(m.penalty)} owed` : 'All served', m.penalty ? 'bad' : '', m.penaltyItems.map(([k, sec, served]) => `${k === 'time' ? `${sec} s time` : k === 'dt' ? 'Drive-through' : `${sec} s stop/go`}${served === 'withdrawn' ? ' (withdrawn)' : served ? ' (served)' : ''}`).join(' · ')) : ''}
      </div>
      <div class="dv-sec"><div class="dv-h">Sectors</div><div class="dv-sectors">
        ${[0, 1, 2].map((k) => { const x = m.sectors[k] || { segs: [] }; return `<div><div class="dv-k">S${k + 1}</div><div class="segs">${x.segs.map((c) => `<i class="${c}"></i>`).join('')}</div><div class="dv-v ${x.cls}">${esc(x.v || '–')}</div><div class="dv-sub">best ${esc(x.pb || '–')}${x.pbRank ? ` · P${esc(x.pbRank)}` : ''}</div></div>`; }).join('')}
      </div></div>
      <div class="dv-sec"><div class="dv-h">Lap times <span>${lapsTimed.length ? `${lapsTimed.length} timed laps this session` : 'appear as laps are completed'}</span></div>${lapChart(m.laps)}</div>
      ${m.deleted.length ? `<div class="dv-sec"><div class="dv-h">Deleted laps <span>${m.deleted.filter((x) => !x[5]).length} this session${m.deleted.some((x) => x[5]) ? ` · ${m.deleted.filter((x) => x[5]).length} given back` : ''}</span></div>
        ${m.deleted.slice().reverse().map(([lap, time, why, strike, pit, back, utc, would]) => `<div class="dv-del${back ? ' back' : ''}">
          <span class="dv-del-lap">${lap ? `L${esc(lap)}` : '–'}</span>
          <span class="dv-del-time">${time ? (back ? esc(time) : `<s>${esc(time)}</s>`) : pit ? 'pit lap' : 'no time'}</span>
          <span class="dv-del-why">${esc(why)}${would ? ` · would be P${would}` : ''}</span>
          <span class="dv-del-tag">${back ? 'Reinstated' : strike && kind === 'race' ? `Strike ${strike}` : ''}</span>
          <span class="dv-del-at">${esc(sessionLocalTime(utc, off).slice(0, 5))}</span></div>`).join('')}</div>` : ''}
      ${m.stints.length ? `<div class="dv-sec"><div class="dv-h">Tyres this session</div><div class="dv-stints">${m.stints.map(([c, n, fresh]) => `<span class="dv-stint" style="--c:${COMP_COLOR[c] || 'var(--tyre-unknown)'};flex:${Math.max(1, n)}" title="${esc(c)} · ${n} laps${fresh ? '' : ' (used set)'}">${compoundLetter(c)} ${n}</span>`).join('')}</div></div>` : ''}
      ${m.clips.length ? `<div class="dv-sec"><div class="dv-h">Team radio</div>${m.clips.map(([p, u]) => `<button class="dv-clip" data-radio="${esc(p)}"><svg viewBox="0 0 16 16"><path d="M4 2.5v11l9-5.5z" fill="currentColor"/></svg>${esc(sessionLocalTime(u, off))}</button>`).join('')}</div>` : ''}
      ${m.mentions.length ? `<div class="dv-sec"><div class="dv-h">Race control</div>${m.mentions.map(([u, t]) => `<div class="dv-rc"><span>${esc(sessionLocalTime(u, off).slice(0, 5))}</span>${esc(t)}</div>`).join('')}</div>` : ''}`;
  }

  #empty(s) {
    const order = driverOrder(s);
    const dl = s.DriverList || {};
    const fav = this.store.favNum?.();
    const key = `empty|${order.join()}|${fav}`;
    if (key === this.key) return;
    this.key = key;
    this.root.innerHTML = order.length
      ? `<div class="dv-empty"><b>Pick a driver to follow</b><span>Or click one anywhere: timing tower, track map, battles, radio or moments.</span>
          <div class="dv-pick">${order.map((n) => `<button data-pick="${esc(n)}" class="${n === fav ? 'fav' : ''}" style="--tc:${teamColor(dl[n])}">${avatar(dl[n], 'av')}<span>${n === fav ? STAR : ''}${esc(dl[n]?.Tla || n)}</span></button>`).join('')}</div></div>`
      : '<div class="feed-empty">Waiting for a session…</div>';
  }
}

/** Little bar chart of lap times: taller = faster, coloured by tyre, pit laps faded. */
function lapChart(laps) {
  const timed = laps.filter((x) => x[1]);
  if (!timed.length) return '<div class="dv-chart-empty">No lap times yet.</div>';
  const clean = timed.filter((x) => !x[4] && !x[6]).map((x) => x[1]).sort((a, b) => a - b);
  const best = clean[0] ?? Math.min(...timed.map((x) => x[1]));
  const top = best * 1.08;
  const n = laps.length;
  const W = Math.max(n * 12, 120), H = 70;
  const bars = laps.map(([lap, t, pb, purple, pit, comp, del], i) => {
    if (!t) return '';
    const h = Math.max(3, ((top - Math.min(t, top)) / (top - best * 0.995)) * H);
    const fill = purple ? 'var(--purple)' : COMP_COLOR[comp] || 'var(--text-3)';
    const tip = `<title>Lap ${lap}: ${fmtLap(t)}${pit ? ' (pit)' : ''}${del ? ` · deleted (${esc(del.toLowerCase())})` : purple ? ' · fastest overall' : pb ? ' · personal best' : ''}</title>`;
    // A deleted lap: hollow, outlined in red.
    if (del) return `<rect class="del" x="${i * 12 + 1.75}" y="${H - h + 0.75}" width="8.5" height="${Math.max(1, h - 1.5)}">${tip}</rect>`;
    return `<rect x="${i * 12 + 1}" y="${H - h}" width="10" height="${h}" fill="${fill}" opacity="${pit || t > top ? 0.3 : 0.85}"${pb && !purple ? ' stroke="var(--green)" stroke-width="1.5"' : ''}>${tip}</rect>`;
  }).join('');
  return `<div class="dv-chart"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${bars}</svg>
    <div class="dv-chart-axis"><span>Lap ${laps[0]?.[0] ?? ''}</span><span>best ${fmtLap(best)} · faster laps are taller</span><span>Lap ${laps.at(-1)?.[0] ?? ''}</span></div></div>`;
}
