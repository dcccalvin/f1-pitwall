// Podium celebration: when a driver with a mascot (Verstappen's sloth, see mascot.js) takes
// the chequered flag in the top three of a race or sprint, the mascot comes down on a vine,
// slowly, as a sloth would, says so, and climbs back up.
//
// Only for things happening now: a full state (a reconnect, a replay jump, an old session)
// never sets it off. The winner is known when the flag comes out; P2 and P3 when they cross
// the line after it (their lap count goes up).
import { esc, teamColor, sessionKind, driverOrder } from '../format.js';
import { mascotFor, mascotArt, mascotLine, mascotsOn } from '../mascot.js';

const FINISHED = ['Finished', 'Finalised', 'Ends'];
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export class Celebrate {
  constructor(store) {
    this.store = store;
    this.el = document.getElementById('mascotshow');
    this.queue = [];
    this.done = new Set();
    this.key = null;
    this.el?.addEventListener('click', (e) => { if (e.target.closest('.ms-drop')) this.#leave(); });
  }

  reset(state) {
    const key = state?.SessionInfo?.Key ?? null;
    if (key !== this.key) { this.key = key; this.done.clear(); }
    this.flag = FINISHED.includes(state?.SessionStatus?.Status);
    // The burst of messages straight after a full state is old news.
    this.ready = false;
    clearTimeout(this.readyT);
    this.readyT = setTimeout(() => { this.ready = true; }, 1500);
  }

  onMessage(t, topic, data, state) {
    if (sessionKind(state) !== 'race') return;
    if (topic === 'SessionStatus' && data?.Status) {
      const fin = FINISHED.includes(data.Status);
      if (fin && !this.flag) {
        this.flag = true;
        const lead = driverOrder(state)[0];
        if (lead) this.#crossed(lead, state, 1);
      } else if (data.Status === 'Started') this.flag = false;
      return;
    }
    if (topic !== 'TimingData' || !this.flag || !data?.Lines) return;
    for (const [num, l] of Object.entries(data.Lines)) {
      if (l && typeof l === 'object' && l.NumberOfLaps !== undefined) this.#crossed(num, state);
    }
  }

  /** A car took the chequered flag: celebrate if it's on the podium and has a mascot. */
  #crossed(num, state, place) {
    const l = state.TimingData?.Lines?.[num];
    const pos = place ?? Number(l?.Position);
    if (!(pos >= 1 && pos <= 3) || l?.Retired || l?.Stopped) return;
    const d = state.DriverList?.[num] || {};
    const m = mascotFor(d.Tla, this.store.mascots);
    if (!m || this.done.has(d.Tla)) return;
    this.done.add(d.Tla);
    if (!this.ready || !mascotsOn()) return;
    const sprint = /sprint/i.test(state.SessionInfo?.Name || '');
    // The winner's flag waves first; then the mascot comes down.
    this.#enqueue({ m, d, pos, sprint, seed: Number(state.SessionInfo?.Key) || 0 }, pos === 1 ? 2600 : 0);
  }

  /** Show it now, as if Verstappen had just won (from the Layout menu, to see what it looks like). */
  demo() {
    const m = mascotFor('VER', this.store.mascots);
    const d = Object.values(this.store.state?.DriverList || {}).find((x) => x?.Tla === 'VER') || { Tla: 'VER', LastName: 'Verstappen', TeamColour: '3671C6' };
    this.queue = [];
    this.#show({ m, d, pos: 1, sprint: false, seed: 0 });
  }

  #enqueue(item, delay) {
    setTimeout(() => {
      this.queue.push(item);
      if (!this.showing) this.#next();
    }, delay);
  }

  #next() {
    const item = this.queue.shift();
    if (item) this.#show(item);
  }

  #show({ m, d, pos, sprint, seed }) {
    if (!this.el) return;
    this.#clear();
    this.showing = true;
    const name = d.LastName || d.Tla;
    const title = pos === 1 ? `${name} wins${sprint ? ' the sprint' : ''}!` : `${name} P${pos}${sprint ? ' in the sprint' : ''}`;
    this.el.innerHTML = `<div class="ms-drop${m.img ? ' own' : ''}" style="--tc:${teamColor(d)}" title="Click to send it back up">
      <div class="ms-swing"><i class="ms-vine"></i>${mascotArt(m, 'hang', pos)}</div>
      <div class="ms-say"><b>${esc(title)}</b><span>${esc(mascotLine(m, pos, seed))}</span></div></div>`;
    this.el.hidden = false;
    this.el.className = `mascotshow in${reduced() ? ' still' : ''}`;
    this.timers = [setTimeout(() => this.#leave(), 8600)];
  }

  #leave() {
    if (!this.showing || this.el.classList.contains('out')) return;
    for (const t of this.timers || []) clearTimeout(t);
    this.el.classList.add('out');
    this.timers = [setTimeout(() => { this.#clear(); this.showing = false; this.#next(); }, reduced() ? 400 : 2100)];
  }

  #clear() {
    for (const t of this.timers || []) clearTimeout(t);
    this.timers = [];
    this.el.hidden = true;
    this.el.className = 'mascotshow';
    this.el.innerHTML = '';
  }
}
