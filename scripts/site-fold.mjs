// One site per project, without swallowing a current site (used by scripts/sites.mjs; pure, unit-tested).
// The explorer lists every job of a project as its versions, also when a later job published under a new label:
// sidenotestest.imd.site's project holds hidelists.identitymd.eth.limo's three versions and hidelists.imd.site.
// A host the project left (x.identitymd.eth.limo before x.imd.site) is a version of the newer host. A host whose
// newest row in GET https://api.imd.fun/sites is replaced by nothing (supersededBy null) is still a site of its own:
// it keeps the versions up to its own publication, and the newer site keeps only the ones after it.

const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase(); } catch { return null; } };

/** stillOwn(host): the api's newest row for that host (by block) is replaced by nothing. */
export function ownTest(apiRows) {
  const newest = new Map();
  for (const r of Array.isArray(apiRows) ? apiRows : []) {
    const h = hostOf(r?.url); if (!h) continue;
    const o = newest.get(h);
    if (!o || (Number(r.blockNumber) || 0) > (Number(o.blockNumber) || 0)) newest.set(h, r);
  }
  return (h) => { const r = newest.get(String(h || '').toLowerCase()); return Boolean(r && !r.supersededBy); };
}

/** Folds siteRecs in place ({host, job, at, versions[{job, at}], updates, app}); returns the list. */
export function foldProjects(siteRecs, stillOwn = () => false) {
  const owner = new Map();
  for (const s of [...siteRecs].sort((x, y) => (y.at ?? 0) - (x.at ?? 0))) for (const v of s.versions) if (!owner.has(v.job)) owner.set(v.job, s);
  for (let i = siteRecs.length - 1; i >= 0; i--) {
    const s = siteRecs[i]; const o = owner.get(s.job);
    if (!o || o === s) continue;
    if (stillOwn(s.host)) {
      // split at this site's own publication: what came before (and itself) is its own, what came after is the newer site's
      const mine = s.versions.find((v) => v.job === s.job)?.at ?? s.at ?? 0;
      const all = new Map([...o.versions, ...s.versions].map((v) => [v.job, v]));
      s.versions = [...all.values()].filter((v) => (v.at ?? 0) <= mine).sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
      o.versions = o.versions.filter((v) => (v.at ?? 0) > mine);
      if (!o.versions.some((v) => v.job === o.job)) o.versions.push(all.get(o.job) || { job: o.job, at: o.at });
      s.updates = Math.max(0, s.versions.length - 1);
      o.updates = Math.max(0, o.versions.length - 1);
      for (const v of s.versions) owner.set(v.job, s);
      continue;
    }
    if (o.app == null) o.app = s.app;
    siteRecs.splice(i, 1);
  }
  return siteRecs;
}
