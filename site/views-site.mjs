// appcaster: the site page, its own chunk (loaded by views.mjs route() on the first visit to it).

import {
  h, link, img, nameTile, previewOf, feedItem, statusBar, buildFeed, visibleEvents,
  appName, walletLabel, shortAddr, safeUrl, etherscanAddr, isAddress, isMint, num,
  replaceStatus, captureFocus, restoreFocus, STEP, appCard, timeText, txUrl,
  appIcon, cleanDesc, launchGroups, rankApps, filterChips, mintId,
  hasPicture, resultPic, swarmRequest, availableFilters, appGroups, leadOf, srcOf, MAKERS,
} from './home.mjs';
import { walletName, appNameMark } from './feed.mjs';
import { launchTitle } from './names.mjs';
import { placePictures } from './feed.mjs';
import { groupFeed, mergePeople, groupPlanned, foldPictures, fillList, moreButton, isWallet, isKnownContract, walletLink, legacyStart, adoptRows, groupsSig } from './feed.mjs';
import { avatar } from './names.mjs';
import { loadSites, sitesList, sitesState, retrySites, onSites } from './sites-store.mjs';
import { CONTRACT_BLOCK } from './contracts.mjs';
import { verdictOf, requestVerdicts, onVerdicts } from './wallets.mjs';
import {
  ARTIFACT, ctx, dateText, page, place, redrawSoon, setTitle, siteIcon, sitesData, sitesPending,
} from './views.mjs';

const VERSIONS_SHOWN = 5;
let allVersions = '';
export function renderSite(root, state, host) {
  const doc = root.ownerDocument;
  const c = ctx(state);
  const sd = sitesData();
  const s = sd ? sd.sites.find((x) => x.host === host) : null;
  setTitle(doc, s ? s.name : 'site');
  if (!sd) { place(root, page(doc, c, 'site-view', 'site', sitesPending(doc))); return { site: null }; }
  if (!s) { place(root, page(doc, c, 'site-view', 'site', h(doc, 'p', { class: 'empty' }, 'no site with that address in the list'), h(doc, 'div', { class: 'links pad' }, link(doc, '#/apps?filter=sites', 'all sites', 'btn')))); return { site: null }; }
  const full = ARTIFACT(s.shot);
  const shot = s.thumb || full;
  const vs = [...s.versions].reverse();
  const known = s.n <= s.versions.length;
  const open = allVersions === s.host;
  const shownVs = open ? vs : vs.slice(0, VERSIONS_SHOWN);
  // the same white card as an app page: the screenshot left (420px), the facts right
  let pic = null;
  if (shot) {
    const im = img(doc, s.thumb || full, `screenshot of ${s.name}`);
    im.setAttribute('width', '320'); im.setAttribute('height', '200');
    // the small copy first; the full screenshot replaces it when there is one
    if (s.thumb && full && typeof Image === 'function') { const big = new Image(); big.onload = () => im.setAttribute('src', full); big.src = full; }
    pic = h(doc, 'figure', { class: 'shot-lg site-shot' }, im);
  } else pic = h(doc, 'div', { class: 'shot-lg shot-icon site-shot', 'aria-hidden': 'true' }, siteIcon(doc, s, 'site-ico-xl'));
  const head = h(doc, 'div', { class: 'head app-head site-head' }, pic,
    h(doc, 'div', { class: 'head-body' },
      h(doc, 'h1', { class: 'title nm' }, siteIcon(doc, s, 'site-ico site-ico-lg'), h(doc, 'span', null, s.name)),
      h(doc, 'p', { class: 'label addr' }, s.host),
      h(doc, 'dl', { class: 'facts site-facts' },
        s.maker ? h(doc, 'dt', null, 'made by') : null,
        s.maker ? h(doc, 'dd', null, walletLink(doc, s.maker, c.names)) : null,
        h(doc, 'dt', null, known ? 'first published' : 'oldest version read'),
        h(doc, 'dd', null, dateText(s.first)),
        h(doc, 'dt', null, 'versions'),
        h(doc, 'dd', null, String(s.n))),
      h(doc, 'div', { class: 'links' }, link(doc, s.url, 'open site', 'btn primary', true))));
  const more = !open && vs.length > VERSIONS_SHOWN ? (() => {
    const b = h(doc, 'button', { type: 'button', class: 'fold more-mints' }, `show all ${vs.length}`);
    b.addEventListener?.('click', () => { allVersions = s.host; redrawSoon(); });
    return h(doc, 'p', { class: 'quiet pad' }, b);
  })() : null;
  place(root, page(doc, c, 'site-view site-page', s.name, head,
    h(doc, 'h2', { class: 'section-title' }, 'versions'),
    // the newest 5, each "{date} · {job title}" linking to the explorer job
    h(doc, 'ol', { class: 'versions' }, ...shownVs.map((v) => h(doc, 'li', null,
      link(doc, `https://explorer.imd.fun/jobs/${v[0]}`, `${dateText(v[1])} · ${v[3] ? String(v[3]) : 'explorer job'}`, 'version-link', true)))),
    more,
    s.n > vs.length ? h(doc, 'p', { class: 'quiet pad' }, `${s.n - vs.length} earlier ${s.n - vs.length === 1 ? 'version is' : 'versions are'} listed on the explorer`) : null));
  return { site: s.host };
}

// A ranking with `checking`: the number of first-seen addresses it left out while their
// wallet check is pending (the page says so rather than claiming they are not there).
