// Podium celebration: when a driver with a mascot (Verstappen's sloth, see mascot.js) takes
// the chequered flag in the top three of a race or sprint, the mascot comes down on a vine,
// slowly, as a sloth would, says so, and climbs back up.
import { esc, teamColor } from '../format.js';
import { mascotFor, mascotArt, mascotLine } from '../mascot.js';

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export class Celebrate {
  constructor(store) {
    this.store = store;
    this.el = document.getElementById('mascotshow');
    this.queue = [];
    this.el?.addEventListener('click', (e) => { if (e.target.closest('.ms-drop')) this.#leave(); });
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
