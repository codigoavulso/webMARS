// The unreleased changelog section carries forward translations for the
// previous English bullets. New bullets are added at the top of that list.
// A localized list longer than English cannot be aligned safely and must not
// be allowed to produce a misleading release entry.
export function newChangelogBullets(englishBullets, carriedBullets) {
  if (!Array.isArray(englishBullets) || !Array.isArray(carriedBullets)) {
    throw new TypeError("English and carried changelog bullets must be arrays.");
  }
  if (carriedBullets.length > englishBullets.length) {
    throw new RangeError("Localized changelog has more carried bullets than English.");
  }
  return englishBullets.slice(0, englishBullets.length - carriedBullets.length);
}
