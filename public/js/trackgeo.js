// Circuit outlines (MultiViewer's public circuit data) turned into screen coordinates.
//
// F1's x/y coordinates have y pointing up; on screen y points down. So the outline is
// turned by MultiViewer's rotation (which lines it up with F1's own track graphics) and
// then y is flipped. Without that flip every circuit comes out as its mirror image: an
// anti-clockwise track like Yas Marina drawn running clockwise.

const rad = (d) => (d * Math.PI) / 180;

/**
 * Which way each circuit runs (by F1's circuit key). The map checks every outline it draws
 * against this, and puts it right if it ever comes out mirrored again.
 * `npm run check:maps` checks them all.
 */
export const DIRECTION = {
  2: 'cw', // Silverstone
  4: 'cw', // Hungaroring
  6: 'anti', // Imola
  7: 'cw', // Spa-Francorchamps
  9: 'anti', // Austin
  10: 'cw', // Melbourne
  14: 'anti', // Interlagos
  15: 'cw', // Catalunya
  19: 'cw', // Spielberg
  22: 'cw', // Monaco
  23: 'cw', // Montreal
  39: 'cw', // Monza
  46: 'cw', // Suzuka (a figure of eight: its bigger loop)
  49: 'cw', // Shanghai
  55: 'cw', // Zandvoort
  61: 'anti', // Singapore
  63: 'cw', // Sakhir
  65: 'cw', // Mexico City
  70: 'anti', // Yas Marina
  144: 'anti', // Baku
  149: 'anti', // Jeddah
  150: 'cw', // Lusail
  151: 'anti', // Miami
  152: 'anti', // Las Vegas
};

/** 'cw' or 'anti': which way a closed outline (in its driving order) goes round on screen. */
export function screenDirection(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a > 0 ? 'cw' : 'anti'; // screen y points down, so a positive area is clockwise
}

/** Track coordinates -> screen, for an outline `c` and your own turn (degrees) and mirror. */
function transform(c, turn, mirror) {
  const mx = (Math.max(...c.x) + Math.min(...c.x)) / 2;
  const my = (Math.max(...c.y) + Math.min(...c.y)) / 2;
  const r = rad(c.rotation || 0), t = rad(turn);
  const cr = Math.cos(r), sr = Math.sin(r), ct = Math.cos(t), st = Math.sin(t);
  return (x, y) => {
    x -= mx; y -= my;
    const u = x * cr - y * sr; // MultiViewer's rotation...
    const v = -(x * sr + y * cr); // ...then y flipped for the screen
    const sx = u * ct - v * st, sy = u * st + v * ct; // your turn, clockwise on screen
    return { x: mirror ? -sx : sx, y: sy };
  };
}

/**
 * A projection for outline `c`: { project(x, y) -> {x, y}, corrected }. `corrected` is
 * true when the outline came out mirrored against DIRECTION and was put right.
 * `view` is your own setting for this circuit: { turn: 0 | 90 | 180 | 270, mirror }.
 */
export function projector(c, view = {}, key = c?.circuitKey) {
  const base = transform(c, 0, false);
  const want = DIRECTION[key];
  const corrected = !!want && screenDirection(c.x.map((x, i) => base(x, c.y[i]))) !== want;
  return { project: transform(c, Number(view.turn) || 0, !!view.mirror !== corrected), corrected };
}
