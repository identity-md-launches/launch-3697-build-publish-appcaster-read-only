// Sites hidden by default on the apps page and in the "new sites" box (behind "show all"): one
// version and a label or address with "test" or "preview" or a random id (fr-e09dc114), and older
// copies when several sites share a label (the one with the most versions stays, then the newest).
// One rule for the build (scripts/split.mjs) and the live sites read (site/sites-store.mjs).
export const RANDOM_ID = /(?:^|[-.])(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-f])[0-9a-f]{6,}(?:[-.]|$)/i;
export function hideReason(s) {
  if ((s.n || 1) > 1) return null;
  const label = `${s.name || ''} ${String(s.host || '').split('.')[0]}`.toLowerCase();
  if (/test|preview/.test(label)) return 'test';
  // a random id in the address or in the label ("fr-e09dc114" as either)
  if (RANDOM_ID.test(String(s.host || '').split('.')[0]) || String(s.name || '').trim().split(/\s+/).some((w) => RANDOM_ID.test(w))) return 'random';
  return null;
}
/** Sets s.hide = 1 on the hidden sites (clears it on the rest) and returns the list. */
export function markHidden(sites) {
  const byLabel = new Map();
  for (const s of sites) {
    if (hideReason(s)) s.hide = 1; else delete s.hide;
    const k = String(s.name || '').trim().toLowerCase();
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
