// The swarm job a delivery answers: the Intake's Completed log names the job's result, and the result names the job.
// Used at build time (scripts/swarm.mjs -> site/deliveries.json) and live (notes.mjs) for a delivery newer than the build.
const GATEWAYS = ['https://imd-ipfs.xyz/ipfs/', 'https://ipfs.io/ipfs/', 'https://dweb.link/ipfs/'];
const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CID_PATH = /^ipfs:\/\/(?:ipfs\/)?((?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{50,})\/[A-Za-z0-9._\-/]+)$/;
const ORACLE = /^https:\/\/api\.imd\.fun\/oracle\/requests\/[0-9a-f-]{36}(?:\/attestation)?$/;

/** The `uri` of Completed(bytes32 indexed requestId, uint8 status, bytes32 resultHash, string uri, bool delivered). */
export function completedUri(data) {
  const d = String(data ?? '').replace(/^0x/, '');
  const off = parseInt(d.substr(128, 64), 16) * 2; const len = parseInt(d.substr(off, 64), 16) * 2;
  if (!Number.isFinite(off) || !Number.isFinite(len) || len > 1000) return '';
  return (d.substr(off + 64, len).match(/../g) || []).map((x) => String.fromCharCode(parseInt(x, 16))).join('').trim();
}
/** The job id a result names: result.json's jobId, or the panelJobId of an oracle attestation (16 bytes, right-padded). */
export function jobOfResult(r) {
  const id = String(r?.jobId ?? '').toLowerCase();
  if (JOB_ID.test(id)) return id;
  const p = /^0x([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})0{32}$/.exec(String(r?.message?.panelJobId ?? '').toLowerCase());
  return p ? p.slice(1).join('-') : null;
}
/** The public record of the oracle question a failed result names (its jobId is the panel's job), or null. */
export function requestOfResult(r) {
  const id = String(r?.oracleRequestId ?? '').toLowerCase();
  return JOB_ID.test(id) ? `https://api.imd.fun/oracle/requests/${id}` : null;
}
/** Reads the result at `uri` and returns its job id, or null when nothing answered or it names none. */
export async function readJobOf(uri, fetchImpl = globalThis.fetch) {
  const m = CID_PATH.exec(String(uri ?? ''));
  const urls = m ? (m[1].includes('..') ? [] : GATEWAYS.map((g) => g + m[1])) : ORACLE.test(String(uri ?? '')) ? [uri] : [];
  const read = async (u) => { const r = await fetchImpl(u, { signal: AbortSignal.timeout(20000) }); return r.ok ? r.json() : null; };
  for (const u of urls) {
    try {
      const r = await read(u); if (!r) continue;
      const next = requestOfResult(r);
      return jobOfResult(r) || (next ? jobOfResult(await read(next)) : null);
    } catch { /* the next gateway */ }
  }
  return null;
}
