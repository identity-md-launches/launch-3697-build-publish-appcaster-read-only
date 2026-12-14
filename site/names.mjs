// Names written for people: app names, launch titles, and the wallet avatar.
// Plain strings only; nothing here touches HTML.

// Names the requester wrote out. Keys are contract names as they appear in apps.json.
export const WRITTEN_NAMES = {
  SwarmventCalendar: 'Swarmvent Calendar',
  IMDDaily: 'IMD Daily',
  IMDDailyVault: 'IMD Daily',
  FlashLoanArbitrage: 'Flash Loan Arbitrage',
  FiveWords: 'fivewords',
  Changeme: 'changeme',
};

/** "SwarmPegHook" -> "Swarm Peg Hook", "IMDDaily" -> "IMD Daily", "ImdPicksEscrow" -> "IMD Picks Escrow"; written names win. */
export function displayName(raw) { return spaced(raw).replace(/\bImd\b/g, 'IMD'); }
function spaced(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return '';
  if (Object.prototype.hasOwnProperty.call(WRITTEN_NAMES, s)) return WRITTEN_NAMES[s];
  if (/\s/.test(s) || !/^[A-Za-z0-9_]+$/.test(s)) return s;
  // "IMDuel", "IMDenza": the IMD prefix glued to a lowercase word stays one word.
  const glued = /^IMD[a-z]/.test(s) ? /^IMD[a-z]+/.exec(s)[0] : '';
  if (glued) return [glued, spaced(s.slice(glued.length))].filter(Boolean).join(' ');
  return s
    .replace(/_/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-z])(\d+)$/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

// Contracts every launch kit deploys next to the app itself. Never the name of a launch.
const KIT = /^(LaunchToken|LaunchHook|MerkleDistributor|PoolInitializationGuard)$/;
// Helpers that sit beside an app's main contract.
const HELPER = /(Hook|HookDeployer|Deployer|Renderer|Distributor|Art[A-Z]?\d*|Chunk\d*|ArtChunk\d*|Field|Storage|Guard|Encoder|Verifier|Vesting|Pricer|Judge|Relay|Liquidity|Lock|Designs|Modules|Links|Catalog|Directory|Policy)$/;
// A contract that is only a token or a pool hook, or one every launch kit deploys beside them.
const PLUMBING = /(?:Token|Hook)(?:V?\d+)?$/i;
/** A launch that holds only a token or a pool hook and has no site of its own is not an app to list (its page still opens by address). */
export function isPlumbing(apps, contracts) {
  const list = (contracts || []).map((c) => apps?.[c]).filter(Boolean);
  return list.length > 0 && !list.some((a) => a.siteUrl) && list.every((a) => { const n = String(a.name || '').trim(); return KIT.test(n) || PLUMBING.test(n); });
}
// Repository slugs that are a workflow's name, not the app's.
const JUNK_SLUG = /^(workflow-contract-stage-context|please-deploy-repository-contracts|test|deploy-repository-.*|build-.*|write-smart-contract-.*|start-existing-code-reuse|complete-missing-application-deployment|what-build-.*|continue-delivered-.*|launch-kind-.*)$/;

const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Score of a contract as the main contract of its launch (higher is better).
 * apps: address -> app; slug: the launch's repo slug.
 */
export function mainScore(app, slug) {
  const name = typeof app?.name === 'string' ? app.name : '';
  let s = 0;
  if (app?.siteUrl) s += 8;
  if (app?.previewUrl) s += 4;
  if (KIT.test(name)) s -= 20;
  else if (HELPER.test(name)) s -= 6;
  const n = squash(name); const sl = squash(slug);
  if (n && sl && !JUNK_SLUG.test(slug || '') && (sl.includes(n) || n.includes(sl))) s += 5;
  // the contract named exactly like the launch (WishGarden for "wishgarden") beats WishGardenBurnSink
  if (n && sl && n === sl && !JUNK_SLUG.test(slug || '') && !KIT.test(name) && !HELPER.test(name)) s += 3;
  return s;
}

/** The launch's main contract among `contracts` (addresses), stable for equal scores. */
export function mainContract(apps, contracts) {
  const list = [...(contracts || [])];
  const slugOf = (c) => apps[c]?.launchSlug || '';
  return list.sort((x, y) => (mainScore(apps[y], slugOf(y)) - mainScore(apps[x], slugOf(x))) ||
    ((Number(apps[x]?.launchBlock) || Infinity) - (Number(apps[y]?.launchBlock) || Infinity)) || (x < y ? -1 : x > y ? 1 : 0))[0];
}

/** A launch's title: its main contract's name, else its repo slug, else "launch #n". */
export function launchTitle(apps, lead, launchNumber) {
  const a = apps?.[lead] || {};
  const name = typeof a.name === 'string' ? a.name.trim() : '';
  if (name && !KIT.test(name)) return displayName(name);
  const slug = typeof a.launchSlug === 'string' ? a.launchSlug : '';
  if (slug && !JUNK_SLUG.test(slug)) return slug.replace(/-/g, ' ');
  return launchNumber != null ? `launch #${launchNumber}` : displayName(name) || 'an app';
}

// ---------- avatar: a 3x3 block pattern drawn from the address ----------

/** 9 booleans (row-major, left/right mirrored) and a hue, from a 0x address. */
export function avatarPattern(addr) {
  const hex = String(addr || '').toLowerCase().replace(/^0x/, '').padEnd(40, '0');
  let h = 0;
  for (let i = 0; i < hex.length; i++) h = (Math.imul(h, 31) + parseInt(hex[i], 16)) >>> 0;
  const bits = [];
  for (let i = 0; i < 6; i++) bits.push(parseInt(hex[2 + i * 3], 16) % 2 === 1);
  if (!bits.some(Boolean)) bits[4] = true; // never an empty square
  const cells = [];
  for (let r = 0; r < 3; r++) {
    const left = bits[r * 2]; const mid = bits[r * 2 + 1];
    cells.push(left, mid, left);
  }
  return { cells, hue: h % 360 };
}

const SVG = 'http://www.w3.org/2000/svg';
/** A 24px square SVG avatar for a wallet (decorative: aria-hidden). */
export function avatar(doc, addr, cls = 'avatar') {
  const { cells, hue } = avatarPattern(addr);
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 3 3');
  svg.setAttribute('class', cls);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const bg = doc.createElementNS(SVG, 'rect');
  bg.setAttribute('width', '3'); bg.setAttribute('height', '3'); bg.setAttribute('fill', `hsl(${hue} 60% 92%)`);
  svg.appendChild(bg);
  cells.forEach((on, i) => {
    if (!on) return;
    const r = doc.createElementNS(SVG, 'rect');
    r.setAttribute('x', String(i % 3)); r.setAttribute('y', String(Math.floor(i / 3)));
    r.setAttribute('width', '1'); r.setAttribute('height', '1');
    r.setAttribute('fill', `hsl(${hue} 55% 38%)`);
    r.setAttribute('shape-rendering', 'crispEdges');
    svg.appendChild(r);
  });
  return svg;
}

// ---------- IPFS pictures: our gateway first, then public ones ----------

export const IPFS_GATEWAYS = ['https://imd-ipfs.xyz/ipfs/', 'https://ipfs.io/ipfs/', 'https://dweb.link/ipfs/', 'https://w3s.link/ipfs/'];
const CID_PATH = /^(?:ipfs:\/\/(?:ipfs\/)?|https:\/\/[^/]+\/ipfs\/)([A-Za-z0-9]{40,100}(?:\/[^\s"'<>\\?#]*)?)(?:[?#].*)?$/i;

/** Every URL to try for a picture, best first. A non-IPFS source is its own only candidate. */
export function pictureCandidates(src) {
  if (typeof src !== 'string') return [];
  const m = CID_PATH.exec(src.trim());
  if (!m) return [src];
  return IPFS_GATEWAYS.map((g) => g + m[1]);
}

// Shape check only: the name was already ENSIP-15 normalized and forward-verified in ens.mjs.
// Accepts any ENS name (Unicode labels, DNS names such as taylor.fyi); refuses empty text,
// a single label, whitespace, control characters and markup characters. Shown as plain text.
export function looksLikeEnsName(n) {
  if (typeof n !== 'string' || n.length < 3 || n.length > 255) return false;
  if (/[\s\u0000-\u001f\u007f<>"'&`\\/]/u.test(n)) return false;
  const labels = n.split('.');
  return labels.length >= 2 && labels.every((l) => l.length > 0);
}