// Podium mascots: a bit of personality for a driver's podium. Verstappen's is a sloth: Daniel
// Ricciardo started comparing Max to Sid, the sloth from Ice Age, fans have brought Sid
// banners to the Red Bull Ring since, and Max laughed about it on his Team Redline stream.

export const MASCOTS = {
  VER: {
    name: 'the sloth',
    why: 'Ricciardo started the Max-as-Sid-the-sloth joke, and fans have brought Sid to the track ever since',
    win: ['Slowest animal, quickest car.', 'Not so slow after all.'],
    podium: ['On the podium. Not bad for a sloth.', 'Hanging on to a podium place.'],
  },
};

const GENERIC = { win: ['What a drive.'], podium: ['On the podium.'] };

/** Podium celebrations are on unless switched off in the Layout menu (per device). */
export const mascotsOn = () => localStorage.getItem('podiumMascot') !== '0';
export const setMascotsOn = (on) => localStorage.setItem('podiumMascot', on ? '1' : '0');

/** The mascot for a driver (by three-letter code): Pit Wall's own, your picture, or null. */
export function mascotFor(code, custom = null) {
  if (!code) return null;
  const own = MASCOTS[code];
  const img = custom?.[code] || null;
  if (!own && !img) return null;
  return { code, img, sloth: !!own, ...(own || GENERIC) };
}

/** A line for the celebration: the same one for the same race, so it doesn't change on redraw. */
export function mascotLine(m, pos, seed = 0) {
  const list = pos === 1 ? m.win : m.podium;
  return list[Math.abs(seed) % list.length];
}

const FUR = '#8c7055', FUR_D = '#6a503a', BELLY = '#a98c6c', FACE = '#efe1c6', MASK = '#3f2d1f', EYE = '#140d08', NOSE = '#2b1d13', CLAW = '#f3eadb', CLAW_EDGE = '#5a4331';
const MEDAL = { 1: ['#f5c518', '#a77a06'], 2: ['#d9dde3', '#8a9099'], 3: ['#d58a4a', '#8c5222'] };

/** The sloth's head, centred on (0, 0): about 68 wide and 66 tall with its tufts. */
function head({ crown = false } = {}) {
  return `
    <path d="M-15 -26 l3 -10 l5 7 l5 -11 l5 11 l5 -8 l3 11 Z" fill="${FUR_D}"/>
    <ellipse rx="34" ry="30" fill="${FUR}"/>
    <ellipse cy="6" rx="25" ry="19.5" fill="${FACE}"/>
    <ellipse cx="-13" cy="1" rx="9.5" ry="5.6" transform="rotate(-20 -13 1)" fill="${MASK}"/>
    <ellipse cx="13" cy="1" rx="9.5" ry="5.6" transform="rotate(20 13 1)" fill="${MASK}"/>
    <circle cx="-11" cy="0" r="3.4" fill="${EYE}"/><circle cx="-9.9" cy="-1.2" r="1.1" fill="#fff"/>
    <circle cx="11" cy="0" r="3.4" fill="${EYE}"/><circle cx="12.1" cy="-1.2" r="1.1" fill="#fff"/>
    <ellipse cx="-19" cy="12" rx="4.6" ry="2.6" fill="#e3947f" opacity=".45"/>
    <ellipse cx="19" cy="12" rx="4.6" ry="2.6" fill="#e3947f" opacity=".45"/>
    <ellipse cy="10" rx="5.4" ry="3.8" fill="${NOSE}"/><ellipse cx="-1.6" cy="8.8" rx="1.6" ry=".9" fill="#fff" opacity=".35"/>
    <path d="M-8 16 Q0 23 8 16" fill="none" stroke="${NOSE}" stroke-width="2.2" stroke-linecap="round"/>
    ${crown ? `<path d="M-13 -27 L-14 -39 L-6.5 -32 L0 -42 L6.5 -32 L14 -39 L13 -27 Z" transform="rotate(-8)" fill="${MEDAL[1][0]}" stroke="${MEDAL[1][1]}" stroke-width="1.3" stroke-linejoin="round"/>` : ''}`;
}

/** Three claws hooked over something at (x, y), pointing down. */
const claws = (x, y) => {
  const d = `M${x - 6} ${y} q-1 7 2 9 M${x} ${y + 1} q-1 7 2 9 M${x + 6} ${y} q-1 7 2 9`;
  // A dark edge first, so the claws show on the paper theme too.
  return `<path d="${d}" fill="none" stroke="${CLAW_EDGE}" stroke-width="4" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${CLAW}" stroke-width="2.2" stroke-linecap="round"/>`;
};

/**
 * Pit Wall's sloth, as SVG markup.
 *   'peek': head and paws over an edge (the top of a podium card is at y = 72 of 80); a crown for a win
 */
export function slothSvg(pose = 'peek', place = null) {
  return `<svg class="sloth" viewBox="0 0 100 80" aria-hidden="true">
    <g transform="translate(50 44)">${head({ crown: place === 1 })}</g>
    <ellipse cx="26" cy="68" rx="11.5" ry="7" fill="${FUR_D}"/>
    <ellipse cx="74" cy="68" rx="11.5" ry="7" fill="${FUR_D}"/>
    ${claws(26, 71)}${claws(74, 71)}
  </svg>`;
}
