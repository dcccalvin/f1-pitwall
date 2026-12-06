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
