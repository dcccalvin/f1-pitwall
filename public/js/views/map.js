// Track map: circuit outline (MultiViewer's public circuit data) with a dot per car.
// Positions are estimated from timing loops (free) or real GPS (F1 TV).
import { esc, teamColor, driverOrder, trackState, sessionPhase, sessionOver } from '../format.js';
import { projector } from '../trackgeo.js';

const NS = 'http://www.w3.org/2000/svg';
const rad = (d) => (d * Math.PI) / 180;
const VIEW_KEY = 'mapView'; // your turn and mirror for each circuit, on this screen

function loadViews() {
  try { return JSON.parse(localStorage.getItem(VIEW_KEY) || '{}') || {}; } catch { return {}; }
}

function svg(tag, attrs = {}) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

export class TrackMap {
  constructor(store, estimated, gps) {
    this.store = store;
    this.est = estimated;
    this.gps = gps;
    this.wrap = document.getElementById('map-wrap');
    this.foot = document.getElementById('map-foot');
    this.modeEl = document.getElementById('map-mode');
    this.key = null;
    this.circuit = null;
    this.dots = new Map();
    this.display = new Map(); // num -> smoothed progress (laps)
    this.gone = new Set(); // cars currently faded out (pits, garage)
    this.follow = localStorage.getItem("mapFollow") === "1";
    this.followBtn = document.getElementById("map-follow");
    this.followBtn?.classList.toggle("on", this.follow);
    this.followBtn?.addEventListener("click", () => { if (!store.selected) { store.toast("Pick a driver first: click one in the timing tower or on the map."); return; } this.setFollow(!this.follow); });
    // Turn the map a quarter at a time, or mirror it; kept for each circuit.
    this.turnBtn = document.getElementById('map-turn');
    this.mirrorBtn = document.getElementById('map-mirror');
    this.turnBtn?.addEventListener('click', () => this.#setView({ turn: ((Number(this.#view().turn) || 0) + 90) % 360 }));
    this.mirrorBtn?.addEventListener('click', () => this.#setView({ mirror: !this.#view().mirror }));
    this.flagged = new Map(); // marshal sector -> 'yellow' | 'red'
    this.lastFrame = performance.now();
    this.wrap.addEventListener('click', (e) => {
      const g = e.target.closest('.car-dot');
      if (g) store.select(g.dataset.num);
    });
  }

  async #load(state) {
    let key = state?.SessionInfo?.Meeting?.Circuit?.Key;
    let year = Number(String(state?.SessionInfo?.StartDate || '').slice(0, 4)) || new Date().getFullYear();
    // Between sessions, show the circuit of the next event rather than the last one.
    const next = this.store.nextup?.meeting;
    if (next?.circuitKey && this.store.status?.mode === 'live' && (!key || sessionOver(state, this.store.dataNow()))) {
      key = next.circuitKey;
      year = next.year || year;
    }
    if (!key || `${key}-${year}` === this.key) return;
    this.key = `${key}-${year}`;
    this.circuitKey = key;
    try {
      const r = await fetch(`/api/circuit?key=${key}&year=${year}`);
      if (!r.ok) throw new Error('no outline');
      this.#build(await r.json());
    } catch {
      this.wrap.innerHTML = '<div class="map-placeholder">Circuit outline unavailable</div>';
    }
  }

  #view() {
    return loadViews()[this.circuitKey] || {};
  }

  #setView(patch) {
    if (!this.circuit) return;
    const all = loadViews();
    const v = { ...all[this.circuitKey], ...patch };
    if (!v.turn && !v.mirror) delete all[this.circuitKey];
    else all[this.circuitKey] = v;
    localStorage.setItem(VIEW_KEY, JSON.stringify(all));
    this.#build(this.circuit.raw);
  }

  #viewButtons() {
    const v = this.#view();
    const turn = Number(v.turn) || 0;
    if (this.turnBtn) {
      this.turnBtn.classList.toggle('on', !!turn);
      this.turnBtn.querySelector('span').textContent = turn ? `${turn}°` : '';
      this.turnBtn.title = turn ? `Turned ${turn}°. Click to turn it another quarter (four clicks puts it back).` : 'Turn the map a quarter turn';
    }
    if (this.mirrorBtn) {
      this.mirrorBtn.classList.toggle('on', !!v.mirror);
      this.mirrorBtn.title = v.mirror ? 'Mirrored. Click to show the circuit the right way round.' : 'Mirror the map';
    }
  }

  #build(c) {
    const { project, corrected } = projector(c, this.#view(), this.circuitKey);
    // The outline came out the wrong way round for this circuit: it's been put right.
    if (corrected) console.warn(`[map] circuit ${this.circuitKey}'s outline came out mirrored; corrected`);
    const pts = c.x.map((x, i) => project(x, c.y[i]));
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const size = Math.max(maxX - minX, maxY - minY);
    const pad = size * 0.07;
    const padR = pad + size * 0.05; // car labels sit to the right of their dots: room for them at the edge
    const tt = c.trackPositionTime || pts.map((_, i) => i);
    const lapT = tt.at(-1) || 1;
    this.circuit = { raw: c, pts, project, tt, lapT, size };
    this.store.circuit = c; // pit-loss figures for the driver panel

    const root = svg('svg', { viewBox: `${minX - pad} ${minY - pad} ${maxX - minX + pad + padR} ${maxY - minY + pad * 2}`, preserveAspectRatio: 'xMidYMid meet' });
    const d = `M${pts.map((p) => `${p.x.toFixed(0)},${p.y.toFixed(0)}`).join('L')}Z`;
    const w = size * 0.022;
    root.append(svg('path', { d, class: 'trk-edge', 'stroke-width': w * 2.1 }));
    root.append(svg('path', { d, class: 'trk-main', 'stroke-width': w }));

    // marshal sectors (to colour yellow-flag zones)
    this.sectorPaths = new Map();
    const ms = (c.marshalSectors || []).map((m) => ({ n: m.number, i: this.#nearest(project(m.trackPosition.x, m.trackPosition.y)) })).sort((a, b) => a.i - b.i);
    ms.forEach((m, k) => {
      const end = ms[(k + 1) % ms.length].i;
      const seg = end > m.i ? pts.slice(m.i, end + 1) : [...pts.slice(m.i), ...pts.slice(0, end + 1)];
      if (seg.length < 2) return;
      const p = svg('path', { d: `M${seg.map((q) => `${q.x.toFixed(0)},${q.y.toFixed(0)}`).join('L')}`, class: 'trk-sector', 'stroke-width': w * 1.15 });
      root.append(p);
      this.sectorPaths.set(m.n, p);
    });

    // finish line
    const a = pts[0], b = pts[1];
    const ang = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2;
    const L = w * 1.6;
    root.append(svg('line', { x1: a.x - Math.cos(ang) * L, y1: a.y - Math.sin(ang) * L, x2: a.x + Math.cos(ang) * L, y2: a.y + Math.sin(ang) * L, class: 'trk-finish', 'stroke-width': w * 0.45 }));

    // corner numbers
    for (const cn of c.corners || []) {
      const off = size * 0.045;
      const p = project(cn.trackPosition.x + off * Math.cos(rad(cn.angle)), cn.trackPosition.y + off * Math.sin(rad(cn.angle)));
      const t = svg('text', { x: p.x, y: p.y, class: 'corner', 'font-size': size * 0.03 });
      t.textContent = cn.number;
      root.append(t);
    }

    this.carLayer = svg('g');
    root.append(this.carLayer);
    this.dots.clear();
    this.wrap.innerHTML = '';
    this.wrap.append(root);
    this.svg = root;
    this.fullVB = [minX - pad, minY - pad, maxX - minX + pad + padR, maxY - minY + pad * 2];
    this.vb = null;
    this.#applyFlags();
    this.#viewButtons();
  }

  #nearest(p) {
    let best = 0, bd = Infinity;
    this.circuit.pts.forEach((q, i) => { const dd = (q.x - p.x) ** 2 + (q.y - p.y) ** 2; if (dd < bd) { bd = dd; best = i; } });
    return best;
  }

  /**
   * Grid slot behind the start line: two staggered columns, pole on one side. Spaced
   * so the dots stay readable (a real grid is tighter than a dot is wide at this scale).
   * Returns { x, y, back } where back is how far behind the line, as a lap fraction.
   */
  #gridPoint(slot) {
    const { pts, tt, lapT, size } = this.circuit;
    const r = size * 0.019;
    let need = r * 0.9 + slot * r * 1.15;
    let i = pts.length - 1;
    let a = pts[0];
    while (i > 0) {
      const b = pts[i];
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d >= need) {
        const k = need / (d || 1);
        const x = a.x + (b.x - a.x) * k, y = a.y + (b.y - a.y) * k;
        const nx = -(b.y - a.y) / (d || 1), ny = (b.x - a.x) / (d || 1);
        const side = (slot % 2 ? -1 : 1) * r * 0.75;
        const tNext = i + 1 < tt.length ? tt[i + 1] : lapT;
        return { x: x + nx * side, y: y + ny * side, back: Math.max(0, 1 - (tt[i] + (tNext - tt[i]) * (1 - k)) / lapT) };
      }
      need -= d;
      a = b;
      i--;
    }
    return { ...pts[0], back: 0 };
  }

  #pointAt(frac) {
    const { tt, lapT, pts } = this.circuit;
    const t = frac * lapT;
    let lo = 0, hi = tt.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tt[m] <= t) lo = m; else hi = m; }
    const k = (t - tt[lo]) / ((tt[hi] - tt[lo]) || 1);
    return { x: pts[lo].x + (pts[hi].x - pts[lo].x) * k, y: pts[lo].y + (pts[hi].y - pts[lo].y) * k };
  }

  #dot(num, d) {
    let g = this.dots.get(num);
    if (g) return g;
    const r = this.circuit.size * 0.019;
    g = svg('g', { class: 'car-dot', 'data-num': num });
    const halo = svg('circle', { r: r * 1.5, class: 'halo', 'stroke-width': r * 0.28 });
    const ring = svg('circle', { r: r * 1.75, class: 'fav-ring', 'stroke-width': r * 0.32 }); // your favourite
    const circle = svg('circle', { r, fill: teamColor(d), 'stroke-width': r * 0.35 });
    const text = svg('text', { x: r * 1.45, y: r * 0.55, 'font-size': r * 2.1, 'stroke-width': r * 0.55 });
    text.textContent = d?.Tla || num;
    g.append(halo, ring, circle, text);
    this.carLayer.append(g);
    this.dots.set(num, g);
    return g;
  }

  /** Race control messages -> coloured marshal sectors. */
  onMessage(t, topic, data) {
    if (topic !== 'RaceControlMessages') return;
    const msgs = Array.isArray(data?.Messages) ? data.Messages : Object.values(data?.Messages || {});
    for (const m of msgs) this.#flag(m);
    this.#applyFlags();
  }

  reset(state) {
    this.flagged.clear();
    const msgs = state?.RaceControlMessages?.Messages;
    for (const m of (Array.isArray(msgs) ? msgs : Object.values(msgs || {}))) this.#flag(m);
    this.display.clear();
    this.#applyFlags();
  }

  #flag(m) {
    if (!m || m.Category !== 'Flag') return;
    if (m.Scope === 'Track' && (m.Flag === 'GREEN' || m.Flag === 'CLEAR' || m.Flag === 'CHEQUERED')) { this.flagged.clear(); return; }
    if (m.Scope !== 'Sector' || !m.Sector) return;
    if (m.Flag === 'CLEAR') this.flagged.delete(m.Sector);
    else if (/YELLOW/.test(m.Flag)) this.flagged.set(m.Sector, 'yellow');
    else if (m.Flag === 'RED') this.flagged.set(m.Sector, 'red');
  }

  #applyFlags() {
    if (!this.sectorPaths) return;
    for (const [n, p] of this.sectorPaths) p.setAttribute('class', `trk-sector ${this.flagged.get(n) || ''}`);
  }

  update() {
    const s = this.store.state;
    this.#load(s);
    const live = this.gps.active;
    this.modeEl.textContent = live ? 'Live GPS' : 'Estimated positions';
    this.modeEl.classList.toggle('live', live);
    this.modeEl.title = live ? 'Real car positions (F1 TV)' : 'Estimated from timing loops. Connect F1 TV for real GPS positions.';

    // F1's track status is the authority: when it says all clear, no sector is yellow.
    if (trackState(s).key === 'green' && this.flagged.size) { this.flagged.clear(); this.#applyFlags(); }

    const lines = s.TimingData?.Lines || {};
    const over = this.store.status?.mode === 'live' && sessionOver(s, this.store.dataNow());
    const inPit = over ? [] : driverOrder(s).filter((n) => lines[n]?.InPit && !lines[n]?.Retired);
    const dl = s.DriverList || {};
    const yellow = [...this.flagged].filter(([, f]) => f === 'yellow').map(([n]) => n).sort((a, b) => a - b);
    const red = [...this.flagged].filter(([, f]) => f === 'red').map(([n]) => n);
    const flagTxt = yellow.length || red.length
      ? `<span class="flaglist${red.length ? ' red' : ''}"><i></i>${red.length ? `Red flag in marshal sector${red.length > 1 ? 's' : ''} ${red.join(', ')}` : `Yellow flag in marshal sector${yellow.length > 1 ? 's' : ''} ${yellow.join(', ')}`}: slow down, no overtaking there</span>`
      : '';
    const txt = flagTxt + (inPit.length ? `<span class="pitlist">In pit lane: <b>${inPit.map((n) => esc(dl[n]?.Tla || n)).join(', ')}</b></span>` : '');
    if (this.foot.dataset.k !== txt) { this.foot.dataset.k = txt; this.foot.innerHTML = txt; }
  }

  frame(now) {
    if (!this.circuit) return;
    const s = this.store.state;
    const dt = Math.min(0.25, (performance.now() - this.lastFrame) / 1000);
    this.lastFrame = performance.now();
    const order = driverOrder(s);
    const lines = s.TimingData?.Lines || {};
    const dl = s.DriverList || {};
    const live = this.gps.active;
    const ts = trackState(s).key;
    const slow = ts === 'sc' ? 1.4 : ts === 'vsc' || ts === 'vsc-ending' ? 1.32 : ts === 'red' ? 50 : 1;
    // Before lights out the cars sit on the grid (F1's free feed has nothing while they
    // do the formation lap); a car only leaves its slot if the timing shows it moving.
    const onGrid = !live && kind(s) === 'race' && sessionPhase(s) === 'pre';
    // An old session the feed keeps re-sending: no cars on the map.
    const over = this.store.status?.mode === 'live' && sessionOver(s, this.store.dataNow());
    const seen = new Set();
    const labels = []; // placed label boxes, so crowded labels can be hidden
    const lw = this.circuit.size * 0.075, lh = this.circuit.size * 0.04;
    const sel = this.store.selected;
    const fav = this.store.favNum?.();
    // Labels are placed in this order, so the followed car's and your favourite's always show.
    const first = [sel, fav].filter((n, k, a) => n && order.includes(n) && a.indexOf(n) === k);
    const prio = [...first, ...order.filter((n) => !first.includes(n))];

    const zoomK = this.#zoomK();
    const dotScale = 1 / zoomK ** 0.65; // dots grow a little when zoomed in, not hugely
    let selPoint = null;

    prio.forEach((num) => {
      const i = order.indexOf(num);
      const l = lines[num];
      if (!l) return;
      let p = null;
      if (over) { /* nothing running */ } else if (live) {
        const g = this.gps.pos(num, now);
        if (g && !(g.x === 0 && g.y === 0) && !(kind(s) !== 'race' && l.InPit)) p = this.circuit.project(g.x, g.y);
      } else if (onGrid && !l.InPit && !l.Retired && !l.Stopped && !l.PitOut && !(this.est.last(num)?.t > now - 25000)) {
        const slot = (Number(s.TimingAppData?.Lines?.[num]?.GridPos) || Number(l.Line) || i + 1) - 1;
        const gp = this.#gridPoint(slot);
        // Remember it as 'just behind the line' so the first loop after lights out eases forward.
        const lastP = this.est.last(num)?.p;
        this.display.set(num, (lastP != null ? Math.round(lastP) : 0) - gp.back);
        p = gp;
      } else if (this.est.visible(num) && !l.Retired && !l.Stopped) {
        // Continuous progress in laps (never wraps), so easing never runs the wrong way round.
        const target = this.est.progress(num, now, s, slow);
        if (target != null) {
          let disp = this.display.get(num);
          if (disp == null || this.gone.has(num) || target - disp > 0.35 || disp - target > 0.25) {
            disp = target; // genuinely new position (first sight, back from the pits): place it there
          } else if (target > disp) {
            // Ease towards the target, but never faster than ~2x the car's real pace.
            const vmax = this.est.pace(num, s) * 1000 * 2.2 * dt;
            disp += Math.min((target - disp) * (1 - Math.exp(-dt * 6)), vmax);
          } // target slightly behind: hold still rather than drive backwards
          this.display.set(num, disp);
          p = this.#pointAt(((disp % 1) + 1) % 1);
        }
      }
      const g = this.#dot(num, dl[num]);
      if (!p) { // fade out (pits, garage, retired) and remember it was gone
        if (!this.gone.has(num)) { this.gone.add(num); g.classList.add('gone'); }
        return;
      }
      seen.add(num);
      g.setAttribute('transform', `translate(${p.x.toFixed(0)},${p.y.toFixed(0)}) scale(${dotScale.toFixed(3)})`);
      if (sel === num) selPoint = p;
      const clash = labels.some((b) => Math.abs(b.x - p.x) < lw * dotScale && Math.abs(b.y - p.y) < lh * dotScale);
      if (!clash) labels.push(p);
      const faded = sel && sel !== num && this.follow;
      const cls = `car-dot${i === 0 ? ' leader' : ''}${sel === num ? ' selected' : ''}${fav === num ? ' fav' : ''}${l.Retired || l.Stopped ? ' dim' : ''}${clash ? ' nolabel' : ''}${faded ? ' faded' : ''}`;
      if (g.getAttribute('class') !== cls) g.setAttribute('class', cls);
      this.gone.delete(num); // fades back in at its new place
    });
    for (const [num, g] of this.dots) if (!seen.has(num) && !g.classList.contains('gone')) { g.classList.add('gone'); this.gone.add(num); }
    // draw the leader, your favourite and the followed car on top
    const top = [order[0], fav, this.store.selected].filter((n) => n && this.dots.get(n));
    for (const n of top) if (this.carLayer.lastChild !== this.dots.get(n)) this.carLayer.append(this.dots.get(n));
    this.#camera(selPoint, dt);
  }

  /** Follow mode: glide the view to keep the selected car centred and zoomed in. */
  #camera(p, dt) {
    const full = this.fullVB;
    if (!full) return;
    let target = full;
    if (this.follow && p) {
      const w = this.circuit.size * 0.42;
      const box = this.wrap.getBoundingClientRect();
      const h = box.width ? (w * box.height) / box.width : w;
      target = [p.x - w / 2, p.y - h / 2, w, h];
    }
    const k = 1 - Math.exp(-dt * 3.5);
    this.vb = this.vb ? this.vb.map((v, i) => v + (target[i] - v) * k) : [...full];
    this.svg.setAttribute('viewBox', this.vb.map((v) => v.toFixed(1)).join(' '));
  }

  #zoomK() {
    return this.fullVB && this.vb ? this.fullVB[2] / this.vb[2] : 1;
  }

  setFollow(on) {
    this.follow = !!on;
    localStorage.setItem('mapFollow', this.follow ? '1' : '0');
    this.followBtn?.classList.toggle('on', this.follow);
  }
}

function kind(s) {
  return s?.SessionInfo?.Type === 'Race' ? 'race' : 'other';
}
