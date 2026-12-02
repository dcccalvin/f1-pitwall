// Your favourite driver: one per screen, saved in this browser. Matched by their
// three-letter code first, because race numbers can change between seasons (the
// champion may run #1), then by number.
const KEY = 'favourite';

/** The saved favourite: { num, tla, name, team, colour }, or null. */
export function loadFavourite() {
  try {
    const f = JSON.parse(localStorage.getItem(KEY) || 'null');
    return f && (f.tla || f.num) ? f : null;
  } catch { return null; }
}

export function saveFavourite(f) {
  if (f) localStorage.setItem(KEY, JSON.stringify(f));
  else localStorage.removeItem(KEY);
}

/** A favourite record from a DriverList entry (the live feed's driver details). */
export function favouriteFrom(d, num) {
  if (!d && num == null) return null;
  return {
    num: String(d?.RacingNumber || num), tla: d?.Tla || '', name: d?.FullName || d?.BroadcastName || '',
    team: d?.TeamName || '', colour: d?.TeamColour || '',
  };
}

/** The favourite's car number in this session, or null when they aren't in it. */
export function favouriteNum(fav, driverList) {
  if (!fav) return null;
  const dl = driverList || {};
  if (fav.tla) {
    const hit = Object.entries(dl).find(([, d]) => d?.Tla === fav.tla);
    if (hit) return hit[0];
  }
  const byNum = fav.num != null ? dl[fav.num] : null;
  return byNum && (!byNum.Tla || !fav.tla || byNum.Tla === fav.tla) ? String(fav.num) : null;
}

/** Is this row (a car number plus, where known, a code) the favourite? */
export function isFavourite(fav, num, tla) {
  if (!fav) return false;
  if (fav.tla && tla) return fav.tla === tla;
  return fav.num != null && String(fav.num) === String(num);
}

export const STAR = '<svg class="star" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.3l2 4.3 4.7.5-3.5 3.2 1 4.6L8 11.5l-4.2 2.4 1-4.6L1.3 6.1 6 5.6z" fill="currentColor"/></svg>';
