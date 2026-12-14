// What an order text says a site belongs to: the contracts it names and the sites it names. One rule for the
// build (scripts/sites.mjs) and the live sites read (site/sites-store.mjs). Text only, no DOM.

const ADDR = /0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g;
const HOST = /https?:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi;
/** {addrs, hosts}: every address and every site host the texts name, lowercased, in order, once each. */
export function orderNames(texts) {
  const t = (texts || []).filter((x) => typeof x === 'string').join('\n');
  return { addrs: [...new Set((t.match(ADDR) || []).map((a) => a.toLowerCase()))],
    hosts: [...new Set([...t.matchAll(HOST)].map((m) => m[1].toLowerCase()))] };
}
/** The existing sites a site's order says it continues: hosts it names, other than its own, that known(host) lists. */
export function replacedHosts(s, known) {
  return (s?.hosts || []).filter((h) => h !== s.host && known(h));
}
/**
 * A page's <title> as a site name: entities decoded, the tagline after the first ":", "|", "–", "—" or "·" left out
 * ("IMD Christmas Tree: hang an ornament with a wish" -> "IMD Christmas Tree"), at most 48 characters
 * cut at a word. null when the page has none or only a framework's default.
 */
export function pageTitle(html) {
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', mdash: '—', ndash: '–', hellip: '…' };
  const raw = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(String(html || ''))?.[1];
  if (!raw) return null;
  let s = raw.replace(/<[^>]*>/g, '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n > 31 && n < 0x110000 ? String.fromCodePoint(n) : '';
  }).replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]+/g, ' ').replace(/\s+/g, ' ').trim();
  const head = s.split(/\s*(?::\s|\s[|–—·•-]\s|\s[|–—·•]|[|—]\s)/)[0].trim();
  if (head.length >= 3) s = head;
  if (!s || /^(?:home|index|untitled|document|vite(?: \+ .*)?|react app|create next app|app|404.*|not found.*|page not found.*|.*error.*)$/i.test(s)) return null;
  const c = Array.from(s);
  return c.length > 48 ? `${c.slice(0, 48).join('').replace(/\s+\S*$/, '')}…` : s;
}
