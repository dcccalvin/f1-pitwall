// Championship panel: the drivers' and constructors' standings (Jolpica), with the
// points from a race or sprint that is running added live ("if it ended now", unserved
// penalties included), the stewards' decisions given after F1's feed closed, and who can
// still win each title with the points left this season.
import { esc, teamColor } from '../format.js';
import { avatar, teamLogo, img } from '../media.js';
import { liveStandings, pointsLeft, titleRace, ord } from '../championship.js';
import { isFavourite, STAR } from '../favourite.js';

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '');

export class Standings {
  constructor(store) {
    this.store = store;
    this.root = document.getElementById('champ');
    this.tab = localStorage.getItem('champTab') === 'teams' ? 'teams' : 'drivers';
    this.key = '';
    this.root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ch]');
      if (!b) return;
      this.tab = b.dataset.ch;
      localStorage.setItem('champTab', this.tab);
      this.key = '';
      this.update();
    });
  }

  /** A driver's car number and details (for the photo and colours): this session's feed, else the next grid. */
  #driver(code) {
    const hit = Object.entries(this.store.state.DriverList || {}).find(([, d]) => d?.Tla === code);
    if (hit) return { num: hit[0], d: hit[1] };
    const row = this.store.nextup?.grid?.rows?.find((r) => r.driver?.tla === code);
    if (row) return { num: null, d: { RacingNumber: row.num, Tla: code, TeamColour: row.driver.colour, HeadshotUrl: row.driver.headshot, TeamName: row.driver.team } };
    return { num: null, d: { Tla: code } };
  }

  update() {
    const st = this.store.standings;
    const s = this.store.state;
    const live = st?.drivers?.length ? liveStandings(s, st, this.store.schedule, { history: this.store.history, stewards: st.stewards }) : null;
    const key = JSON.stringify([this.tab, st?.generated, this.store.selected, this.store.fav?.tla, document.body.dataset.theme, !!this.store.schedule,
      live ? [live.mode, [...live.rows.values()].map((r) => r.now), Object.keys(live.result.extra)] : 0, st?.corrections, Object.keys(s.DriverList || {}).length, !!this.store.nextup?.grid]);
    if (key === this.key) return;
    this.key = key;
    if (!st?.drivers?.length) {
      this.root.innerHTML = `<div class="feed-empty">${st?.error ? 'The standings could not be loaded. Pit Wall tries again in a minute.' : 'Loading the standings…'}</div>`;
      return;
    }
    const total = this.store.schedule?.races?.length || 0;
    const counted = live ? live.round : st.round; // with a race running, its points are already in
    const left = pointsLeft(counted, this.store.schedule);
    const teams = this.tab === 'teams';
    const body = teams ? this.#teams(st, live, left) : this.#drivers(st, live, left);
    const leftText = left.races ? `${plural(left.races, 'race')}${left.sprints ? ` and ${plural(left.sprints, 'sprint')}` : ''} left · ${teams ? left.team : left.driver} points to play for` : 'Season complete';
    const what = esc((s.SessionInfo?.Name || 'race').toLowerCase());
    const later = '<span class="tag pen">Stewards</span> With the stewards\' later decision · ';
    const tag = {
      live: `<span class="tag live">Live</span> If the ${what} ended now · `,
      provisional: `<span class="tag">Provisional</span> With the ${what} result · `,
      corrected: later,
    }[live?.mode] || (st.corrected ? later : '');
    this.root.innerHTML = `
      <div class="ch-head">
        <div class="seg"><button type="button" data-ch="drivers" class="${teams ? '' : 'on'}">Drivers</button><button type="button" data-ch="teams" class="${teams ? 'on' : ''}">Constructors</button></div>
        <div class="ch-sub">${tag}After round ${counted}${total ? ` of ${total}` : ''} · ${esc(leftText)}</div>
      </div>
      ${this.#penalties(st, live)}${body}`;
  }

  /**
   * Penalties the tally includes: ones not served yet (while racing) and the stewards'
   * decisions given after the feed closed, with who changed places because of them.
   */
  #penalties(st, live) {
    const dl = this.store.state.DriverList || {};
    const items = [];
    const decided = (text) => esc((text || 'penalised').replace(/\.$/, '').toLowerCase());
    if (live) {
      for (const [num, x] of Object.entries(live.result.extra)) {
        const tla = esc(dl[num]?.Tla || num);
        for (const it of x.items) {
          if (it.source === 'stewards') items.push(`<b>${tla}</b> ${it.kind === 'dsq' ? 'disqualified' : decided(it.decision)} after the race <small>(FIA document ${esc(it.doc)})</small>`);
          else items.push(`<b>${tla}</b> +${it.secs} s ${it.kind === 'dt' ? 'for a drive-through not taken' : it.kind === 'sg' ? 'for a stop-go not taken' : 'not served yet'}`);
        }
      }
      for (const c of live.result.changed.slice(0, 6)) items.push(`<b>${esc(dl[c.num]?.Tla || c.num)}</b> P${c.from} → P${c.to}`);
    } else if (st.corrections?.length) {
      for (const c of st.corrections) items.push(`<b>${esc(c.code || c.car)}</b> ${c.dsq ? 'disqualified' : decided(c.decision)} after the race${c.from && c.to && c.from !== c.to ? `: P${c.from} → P${c.to}` : ''} <small>(FIA document ${esc(c.doc)})</small>`);
      for (const m of (this.tab === 'teams' ? st.moved?.teams : st.moved?.drivers) || []) items.push(`<b>${esc(m.name)}</b> ${m.to < m.from ? 'up' : 'down'} to ${ord(m.to)}`);
      if (!st.corrected) items.push('<small>Jolpica\'s standings already include it.</small>');
    }
    if (!items.length) return '';
    return `<p class="ch-note pen"><span class="ch-pen-k">Penalties</span>${items.join('<span class="ch-sep"> · </span>')}</p>`;
  }

  /** "X is champion", "if it ended now X would be", or who is still in the fight. */
  #verdict(base, now, nameOf, season) {
    if (base.decided) return `<p class="ch-note done">${STAR}<span><b>${esc(nameOf(base.rows[0]))}</b> has won the ${esc(season || '')} title.</span></p>`;
    if (now.decided) return `<p class="ch-note done">${STAR}<span>If it ended now, <b>${esc(nameOf(now.rows[0]))}</b> would win the title.</span></p>`;
    const fight = now.rows.filter((r) => r.canWin);
    return `<p class="ch-note">Still in the fight for the title: ${fight.map((r) => `<b>${esc(nameOf(r))}</b>`).join(', ')}</p>`;
  }

  /** The points beside the total: this session's (live), or the change the stewards' decision made. */
  #extra(lv, fix, mode) {
    const v = lv ? (mode === 'corrected' ? lv.delta : lv.add) : fix || 0;
    return `<span class="ch-add${v < 0 ? ' minus' : ''}"${!lv && v ? ' title="The stewards\' later decision"' : ''}>${signed(v)}</span>`;
  }

  #drivers(st, live, left) {
    const sel = this.store.selected;
    const fav = this.store.fav;
    const moved = new Map((st.moved?.drivers || []).map((m) => [m.code, m]));
    const pen = new Map((live ? [] : st.corrections || []).map((c) => [c.code, c]));
    const rows = st.drivers.map((x) => {
      const lv = live?.rows.get(x.code);
      return { ...x, pts: lv ? lv.now : x.points, lv, newPos: lv ? lv.newPos : x.pos };
    });
    const base = titleRace(st.drivers.map((x) => ({ ...x, pts: x.points })), pointsLeft(st.round, this.store.schedule).driver);
    const now = titleRace(rows, left.driver);
    const top = now.rows[0]?.pts ?? 0;
    const html = now.rows.map((r, i) => {
      const { num, d } = this.#driver(r.code);
      const mv = moved.get(r.code);
      const move = live ? (r.pos ? r.pos - r.newPos : 0) : mv ? mv.from - mv.to : 0;
      const isFav = isFavourite(fav, num, r.code);
      const gap = i === 0 ? (now.decided ? '<em class="ch-champ">Champion</em>' : 'Leader') : `−${top - r.pts}`;
      const p = pen.get(r.code);
      return `<div class="ch-row${isFav ? ' fav' : ''}${num && sel === num ? ' mine' : ''}${!now.decided && !r.canWin ? ' outof' : ''}"${num ? ` data-select="${esc(num)}"` : ''} style="--tc:${teamColor(d)}" title="${esc(r.name)} · ${esc(r.team)} · ${plural(r.lv?.winsNow ?? r.wins, 'win')}${p ? ` · ${esc((p.decision || 'penalised').replace(/\.$/, '').toLowerCase())} after the race (FIA document ${esc(p.doc)})` : ''}">
        <span class="ch-pos">${i + 1}</span><span class="ch-move ${move > 0 ? 'up' : move < 0 ? 'down' : ''}">${move > 0 ? `▲${move}` : move < 0 ? `▼${-move}` : ''}</span>
        ${avatar(d, 'av av-sm') || '<span class="av av-sm"></span>'}
        <span class="ch-who"><b>${isFav ? STAR : ''}${esc(r.code)}${p ? '<span class="d-pen">PEN</span>' : ''}</b><small>${esc(r.name)}</small></span>
        <span class="ch-team">${esc(r.team)}</span>
        <span class="ch-pts">${r.pts}</span>${this.#extra(r.lv, !live && r.fix, live?.mode)}<span class="ch-gap">${gap}</span>
      </div>`;
    }).join('');
    return `${this.#verdict(base, now, (r) => r.name || r.code, st.season)}<div class="ch-list">${html}</div>`;
  }

  #teams(st, live, left) {
    const fav = this.store.fav;
    const favTeam = fav && st.drivers.find((x) => x.code === fav.tla)?.teamId;
    const moved = new Map((st.moved?.teams || []).map((m) => [m.id, m]));
    // Each team's line-up at the last race (anyone who drove for it earlier in the season is still in its points).
    const raced = new Set((st.last?.results || []).map((r) => r.code));
    const lineup = (id) => st.drivers.filter((x) => x.teamId === id && (!raced.size || raced.has(x.code)));
    const rows = (st.teams || []).map((t) => {
      const lv = live?.teams.get(t.id);
      return { ...t, pts: lv ? lv.now : t.points, lv, newPos: lv ? lv.newPos : t.pos, drivers: lineup(t.id) };
    });
    if (!rows.length) return '<div class="feed-empty">No constructors\' standings yet.</div>';
    const base = titleRace((st.teams || []).map((t) => ({ ...t, pts: t.points })), pointsLeft(st.round, this.store.schedule).team);
    const now = titleRace(rows, left.team);
    const top = now.rows[0]?.pts ?? 0;
    const html = now.rows.map((t, i) => {
      const d = t.drivers.map((x) => this.#driver(x.code).d).find((x) => x?.TeamColour || x?.PublicIdRight) || {};
      const mv = moved.get(t.id);
      const move = live ? (t.pos ? t.pos - t.newPos : 0) : mv ? mv.from - mv.to : 0;
      const gap = i === 0 ? (now.decided ? '<em class="ch-champ">Champions</em>' : 'Leader') : `−${top - t.pts}`;
      const wins = t.lv?.winsNow ?? t.wins;
      return `<div class="ch-row team${t.id === favTeam ? ' fav' : ''}${!now.decided && !t.canWin ? ' outof' : ''}" style="--tc:${teamColor(d)}" title="${esc(t.name)} · ${plural(wins, 'win')}">
        <span class="ch-pos">${i + 1}</span><span class="ch-move ${move > 0 ? 'up' : move < 0 ? 'down' : ''}">${move > 0 ? `▲${move}` : move < 0 ? `▼${-move}` : ''}</span>
        <span class="ch-logo">${img(teamLogo(d), '')}</span>
        <span class="ch-who"><b>${esc(t.name)}</b><small>${t.drivers.map((x) => esc(x.code)).join(' · ')}</small></span>
        <span class="ch-team">${plural(wins, 'win')}</span>
        <span class="ch-pts">${t.pts}</span>${this.#extra(t.lv, !live && t.fix, live?.mode)}<span class="ch-gap">${gap}</span>
      </div>`;
    }).join('');
    return `${this.#verdict(base, now, (r) => r.name, st.season)}<div class="ch-list">${html}</div>`;
  }
}
