// Podium mascots: a bit of personality for a driver's podium. Verstappen's is a sloth: Daniel
// Ricciardo started comparing Max to Sid, the sloth from Ice Age, fans have brought Sid
// banners to the Red Bull Ring since, and Max laughed about it on his Team Redline stream.
// The sloth here is Pit Wall's own drawing. Your own picture for any driver goes in the
// mascots/ folder (VER.png, NOR.gif, ...; not in git) and is used instead (/api/mascots).
import { esc } from './format.js';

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
 *   'hang': hanging from a vine by its arms, a medal for its place on its chest
 */
export function slothSvg(pose = 'peek', place = null) {
  if (pose === 'hang') {
    const [gold, rim] = MEDAL[place] || MEDAL[1];
    return `<svg class="sloth" viewBox="0 0 120 190" aria-hidden="true">
      <path d="M60 0 V34" stroke="var(--vine, #4f7a39)" stroke-width="3" stroke-linecap="round"/>
      <path d="M60 12 q9 -3 13 3 q-8 3 -13 -3 Z M60 22 q-9 -3 -13 3 q8 3 13 -3 Z" fill="var(--vine, #4f7a39)"/>
      <path d="M44 86 Q42 50 55 28 M76 86 Q78 50 65 28" fill="none" stroke="${FUR_D}" stroke-width="12" stroke-linecap="round"/>
      <path d="M51 22 q5 -6 9 1 M51 28 q5 -6 9 1 M69 22 q-5 -6 -9 1 M69 28 q-5 -6 -9 1" fill="none" stroke="${CLAW_EDGE}" stroke-width="3.8" stroke-linecap="round"/>
      <path d="M51 22 q5 -6 9 1 M51 28 q5 -6 9 1 M69 22 q-5 -6 -9 1 M69 28 q-5 -6 -9 1" fill="none" stroke="${CLAW}" stroke-width="2" stroke-linecap="round"/>
      <path d="M49 150 L43 176 M71 150 L77 176" stroke="${FUR_D}" stroke-width="11" stroke-linecap="round"/>
      ${claws(43, 178)}${claws(77, 178)}
      <ellipse cx="60" cy="124" rx="28" ry="35" fill="${FUR}"/>
      <ellipse cx="60" cy="130" rx="17" ry="23" fill="${BELLY}"/>
      <path d="M50 94 L60 112 L70 94" fill="none" stroke="var(--tc, #3671c6)" stroke-width="4" stroke-linejoin="round"/>
      <circle cx="60" cy="118" r="9.5" fill="${gold}" stroke="${rim}" stroke-width="1.6"/>
      <text x="60" y="122" text-anchor="middle" font-size="11" font-weight="800" fill="#2a2000" font-family="Inter, system-ui, sans-serif">${place || 1}</text>
      <g transform="translate(60 70) scale(.95)">${head()}</g>
    </svg>`;
  }
  return `<svg class="sloth" viewBox="0 0 100 80" aria-hidden="true">
    <g transform="translate(50 44)">${head({ crown: place === 1 })}</g>
    <ellipse cx="26" cy="68" rx="11.5" ry="7" fill="${FUR_D}"/>
    <ellipse cx="74" cy="68" rx="11.5" ry="7" fill="${FUR_D}"/>
    ${claws(26, 71)}${claws(74, 71)}
  </svg>`;
}

/** The mascot's picture: your own if you gave one, else Pit Wall's drawing. */
export function mascotArt(m, pose, place) {
  return m.img ? `<img class="mascot-img" src="${esc(m.img)}" alt="" draggable="false">` : slothSvg(pose, place);
}

/** A mascot peeking over a podium card (empty when there is none, or they're switched off). */
export function podiumPeek(code, place, custom) {
  const m = mascotsOn() ? mascotFor(code, custom) : null;
  if (!m) return '';
  return `<span class="rs-mascot${m.img ? ' own' : ''}" title="${esc(m.sloth ? `${code}'s ${m.name}: ${m.why}` : `${code}'s mascot`)}">${mascotArt(m, 'peek', place)}</span>`;
}
