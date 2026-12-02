// Championship panel: the drivers' and constructors' standings (Jolpica), with the
// points from a race or sprint that is running added live ("if it ended now"), and
// who can still win each title with the points left this season.
import { esc, teamColor } from '../format.js';
import { avatar, teamLogo, img } from '../media.js';
import { liveStandings, pointsLeft, titleRace } from '../championship.js';
import { isFavourite, STAR } from '../favourite.js';

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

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
    const live = st?.drivers?.length ? liveStandings(s, st, this.store.schedule) : null;
    const key = JSON.stringify([this.tab, st?.generated, this.store.selected, this.store.fav?.tla, document.body.dataset.theme, !!this.store.schedule,
      live ? [...live.rows.values()].map((r) => r.add) : 0, Object.keys(s.DriverList || {}).length, !!this.store.nextup?.grid]);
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
    this.root.innerHTML = `
      <div class="ch-head">
        <div class="seg"><button type="button" data-ch="drivers" class="${teams ? '' : 'on'}">Drivers</button><button type="button" data-ch="teams" class="${teams ? 'on' : ''}">Constructors</button></div>
        <div class="ch-sub">${live ? `<span class="tag live">Live</span> If the ${esc((s.SessionInfo?.Name || 'race').toLowerCase())} ended now · ` : ''}After round ${st.round}${total ? ` of ${total}` : ''} · ${esc(leftText)}</div>
      </div>
      ${body}`;
  }

  /** "X is champion", "if it ended now X would be", or who is still in the fight. */
  #verdict(base, now, nameOf, season) {
    if (base.decided) return `<p class="ch-note done">${STAR}<span><b>${esc(nameOf(base.rows[0]))}</b> has won the ${esc(season || '')} title.</span></p>`;
    if (now.decided) return `<p class="ch-note done">${STAR}<span>If it ended now, <b>${esc(nameOf(now.rows[0]))}</b> would win the title.</span></p>`;
    const fight = now.rows.filter((r) => r.canWin);
    return `<p class="ch-note">Still in the fight for the title: ${fight.map((r) => `<b>${esc(nameOf(r))}</b>`).join(', ')}</p>`;
  }

  #drivers(st, live, left) {
    const sel = this.store.selected;
    const fav = this.store.fav;
    const rows = st.drivers.map((x) => {
      const lv = live?.rows.get(x.code);
      return { ...x, pts: lv ? lv.now : x.points, add: lv ? lv.add : null, newPos: lv ? lv.newPos : x.pos };
    });
    const base = titleRace(st.drivers.map((x) => ({ ...x, pts: x.points })), pointsLeft(st.round, this.store.schedule).driver);
    const now = titleRace(rows, left.driver);
    const top = now.rows[0]?.pts ?? 0;
    const html = now.rows.map((r, i) => {
      const { num, d } = this.#driver(r.code);
      const move = live && r.pos ? r.pos - r.newPos : 0;
      const isFav = isFavourite(fav, num, r.code);
      const gap = i === 0 ? (now.decided ? '<em class="ch-champ">Champion</em>' : 'Leader') : `−${top - r.pts}`;
      return `<div class="ch-row${isFav ? ' fav' : ''}${num && sel === num ? ' mine' : ''}${!now.decided && !r.canWin ? ' outof' : ''}"${num ? ` data-select="${esc(num)}"` : ''} style="--tc:${teamColor(d)}" title="${esc(r.name)} · ${esc(r.team)} · ${plural(r.wins, 'win')}">
        <span class="ch-pos">${i + 1}</span><span class="ch-move ${move > 0 ? 'up' : move < 0 ? 'down' : ''}">${move > 0 ? `▲${move}` : move < 0 ? `▼${-move}` : ''}</span>
        ${avatar(d, 'av av-sm') || '<span class="av av-sm"></span>'}
        <span class="ch-who"><b>${isFav ? STAR : ''}${esc(r.code)}</b><small>${esc(r.name)}</small></span>
        <span class="ch-team">${esc(r.team)}</span>
        <span class="ch-pts">${r.pts}</span><span class="ch-add">${r.add ? `+${r.add}` : ''}</span><span class="ch-gap">${gap}</span>
      </div>`;
    }).join('');
    return `${this.#verdict(base, now, (r) => r.name || r.code, st.season)}<div class="ch-list">${html}</div>`;
  }

  #teams(st, live, left) {
    const fav = this.store.fav;
    const favTeam = fav && st.drivers.find((x) => x.code === fav.tla)?.teamId;
    const rows = (st.teams || []).map((t) => {
      const lv = live?.teams.get(t.id);
      return { ...t, pts: lv ? lv.now : t.points, add: lv ? lv.add : null, newPos: lv ? lv.newPos : t.pos, drivers: st.drivers.filter((x) => x.teamId === t.id) };
    });
    if (!rows.length) return '<div class="feed-empty">No constructors\' standings yet.</div>';
    const base = titleRace((st.teams || []).map((t) => ({ ...t, pts: t.points })), pointsLeft(st.round, this.store.schedule).team);
    const now = titleRace(rows, left.team);
    const top = now.rows[0]?.pts ?? 0;
    const html = now.rows.map((t, i) => {
      const d = t.drivers.map((x) => this.#driver(x.code).d).find((x) => x?.TeamColour || x?.PublicIdRight) || {};
      const move = live && t.pos ? t.pos - t.newPos : 0;
      const gap = i === 0 ? (now.decided ? '<em class="ch-champ">Champions</em>' : 'Leader') : `−${top - t.pts}`;
      return `<div class="ch-row team${t.id === favTeam ? ' fav' : ''}${!now.decided && !t.canWin ? ' outof' : ''}" style="--tc:${teamColor(d)}" title="${esc(t.name)} · ${plural(t.wins, 'win')}">
        <span class="ch-pos">${i + 1}</span><span class="ch-move ${move > 0 ? 'up' : move < 0 ? 'down' : ''}">${move > 0 ? `▲${move}` : move < 0 ? `▼${-move}` : ''}</span>
        <span class="ch-logo">${img(teamLogo(d), '')}</span>
        <span class="ch-who"><b>${esc(t.name)}</b><small>${t.drivers.map((x) => esc(x.code)).join(' · ')}</small></span>
        <span class="ch-team">${plural(t.wins, 'win')}</span>
        <span class="ch-pts">${t.pts}</span><span class="ch-add">${t.add ? `+${t.add}` : ''}</span><span class="ch-gap">${gap}</span>
      </div>`;
    }).join('');
    return `${this.#verdict(base, now, (r) => r.name, st.season)}<div class="ch-list">${html}</div>`;
  }
}
