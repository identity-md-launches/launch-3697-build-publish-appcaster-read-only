// Sites hidden by default on the apps page and in the "new sites" box (behind "show all"), whatever their
// version count:
// - a label or address containing "test" or "preview";
// - a label that is an address or a random id (fr-e09dc114, 0x3f…);
// - sites sharing a label once it is lowercased and stripped of spaces, dashes and trailing version
//   numbers ("imd picks", "imdpicks", "imd-picks", "imd picks v18" are one label): only the one with the
//   most versions stays (then the newest), chosen among the sites the rules above leave shown.
// One rule for the build (scripts/split.mjs) and the live sites read (site/sites-store.mjs).
export const RANDOM_ID = /(?:^|[-.])(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-f])[0-9a-f]{6,}(?:[-.]|$)/i;
const hostLabel = (s) => String(s?.host || '').split('.')[0].toLowerCase();
/** The label sites are compared by: lowercased, no spaces, dashes or underscores, no trailing version number. */
export function labelKey(s) {
  const raw = String(s?.name || '').trim() || hostLabel(s);
  let k = raw.toLowerCase().replace(/[\s\-_]+/g, '');
  for (let i = 0; i < 3; i++) k = k.replace(/(?:v|version)?\d+(?:\.\d+)*$/, '');
  return k || raw.toLowerCase();
}
export function hideReason(s) {
  const name = String(s?.name || '').trim().toLowerCase();
  const host = hostLabel(s);
  if (/test|preview/.test(`${name} ${host}`)) return 'test';
  if (/^0x[0-9a-f]{6,}/i.test(name) || /^0x[0-9a-f]{6,}/i.test(host)) return 'address';
  // a random id as the label or the address ("fr-e09dc114" as either)
  if (RANDOM_ID.test(host) || name.split(/\s+/).some((w) => RANDOM_ID.test(w))) return 'random';
  return null;
}
/** Sets s.hide = 1 on the hidden sites (clears it on the rest) and returns the list. */
export function markHidden(sites) {
  const byLabel = new Map();
  for (const s of sites) {
    // a site hidden for its own label or address (test, preview, an address, a random id) never
    // stands for its label group: the group keeps its strongest member that is not hidden
    if (hideReason(s)) { s.hide = 1; continue; }
    delete s.hide;
    const k = labelKey(s);
    if (!k) continue;
    if (!byLabel.has(k)) byLabel.set(k, []);
    byLabel.get(k).push(s);
  }
  for (const list of byLabel.values()) {
    if (list.length < 2) continue;
    const keep = [...list].sort((a, b) => (b.n || 1) - (a.n || 1) || (b.last ?? 0) - (a.last ?? 0))[0];
    for (const s of list) if (s !== keep) s.hide = 1;
  }
  return sites;
}
