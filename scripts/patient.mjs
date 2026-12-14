// Loaded before every data step (node --import, scripts/digest.mjs): fetch that waits and asks again when a
// node or an api says "too many requests", whether as HTTP 429/503 or inside a JSON-RPC answer, and that never
// hangs on a request nobody answers. Everything else passes through untouched.
const real = globalThis.fetch;
const BUSY = /compute units per second|rate.?limit|too many requests|exceeded its/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
globalThis.fetch = async (url, init = {}) => {
  const rpc = String(init.method || 'GET').toUpperCase() === 'POST' && typeof init.body === 'string' && init.body.includes('"jsonrpc"');
  for (let i = 0; ; i++) {
    const last = i >= 8;
    let res;
    try { res = await real(url, init.signal ? init : { ...init, signal: AbortSignal.timeout(60000) }); } catch (e) { if (!rpc || last) throw e; await sleep(500 * 2 ** Math.min(i, 4)); continue; }
    if ((res.status === 429 || res.status === 503) && !last && (rpc || i < 4)) {
      await sleep(Math.min(30, Number(res.headers.get('retry-after')) || 2 ** Math.min(i, 4)) * 1000); continue;
    }
    if (!rpc || !res.ok) return res;
    const text = await res.text();
    if (!last && text.length < 2e6 && /"error"/.test(text) && BUSY.test(text)) { await sleep(400 * 2 ** Math.min(i, 5) * (0.5 + Math.random())); continue; }
    return new Response(text, { status: res.status, headers: { 'content-type': 'application/json' } });
  }
};
