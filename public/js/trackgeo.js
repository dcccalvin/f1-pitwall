// Circuit outlines (MultiViewer's public circuit data) turned into screen coordinates.
//
// F1's x/y coordinates have y pointing up; on screen y points down. So the outline is
// turned by MultiViewer's rotation (which lines it up with F1's own track graphics) and
// then y is flipped. Without that flip every circuit comes out as its mirror image: an
// anti-clockwise track like Yas Marina drawn running clockwise.

const rad = (d) => (d * Math.PI) / 180;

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

/** A projection for outline `c`: { project(x, y) -> {x, y} }. */
export function projector(c) {
  return { project: transform(c, 0, false) };
}
