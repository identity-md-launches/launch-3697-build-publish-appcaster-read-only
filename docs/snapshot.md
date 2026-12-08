# appcaster data snapshot (2026-12-08)

## Cutoff
- events.json: fromBlock **26130075**, toBlock **26586955** (finalized), blockHash
  **0x5835cec706458f2a6d16ffdce415738b39587c2c258c4edc3f8c417b17f9aa9c**. The hash was re-checked after the scan.
- fromBlock is the lowest launchBlock of an app that has an event ABI. Earlier launches near
  26,129,110 have no verified ABI, so they have no events to read.

## Counts (live run)
- Launches fetched: 1105 (4 pages). Skipped: 122 not live, 411 on another chain, 362 custom_token.
- Launches kept: 210, contracts: 517. ABIs found (Sourcify v2): 287, missing: 230, failed: 0.
- Apps scanned for events (ABI has events): 273. Visible events: **67,305**.
- Sites: /sites returned 100. 4 were joined to apps by name, and 1 was ambiguous (imdpicks / imd-picks).

## Not produced
The machine's shell sandbox failed ("HTTP bridge socket is missing") right after the snapshot,
so these were not run or computed:
- `scripts/cache-media.mjs`: site/media.json and site/media/ hold whatever they held before.
- sharp install: npm failed with a proxy error, then the shell died.
- The 20 busiest apps (all time / 7 days), the mint picture/text/neither split, and the file byte sizes.
- `node --test tests/`.

## Script changes
- scripts/catalogue.mjs: Sourcify `https://sourcify.dev/server/v2/contract/1/<addr>?fields=abi`;
  `abiFromSourcify` accepts the v2 `{abi}` body (the v1 `files` form still works).
- site/chain.mjs: an HTTP 5xx on eth_getLogs (the RPC answers 504 on heavy 10,000-block windows) counts
  as a range limit, so the window is split instead of failing. Exports are unchanged.
- scripts/snapshot.mjs: 6 retries with a 1 s base delay. Before this, scans failed on transient
  "invalid argument 0" errors.
- scripts/cache-media.mjs: cached files are capped below 200 KB. sharp is loaded from `SHARP_DIR`
  (outside the repo) when it can't be imported directly.

## Commands
- `node scripts/catalogue.mjs`: ok, 14 s.
- `node scripts/snapshot.mjs`: run 1 failed ("invalid argument 0"), run 2 failed (HTTP 504),
  run 3 completed (67,305 events, 7m47s).
