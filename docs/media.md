# Appcaster picture cache

The cache covers the Ethereum snapshot through block **26,586,955**. The snapshot has 67,305 events, of which 2,912 are NFT mint logs matching 2,854 distinct contract and token ID keys. Repeated mints of the same token share one media entry.

| Coverage | Count |
| --- | ---: |
| App screenshot entries | 5 |
| NFT mint keys with pictures | 74 |
| NFT mint keys with text only | 32 |
| NFT mint keys without a cache entry | 2,748 |
| Unique raster files | 78 |
| Unique raster bytes | 2,233,680 |

## Sources

- The child export supplied all five app screenshot entries, 63 mint pictures and 32 text-only entries. Its bundle SHA-256 is `bbc46fe046d218588d3e07dac548b8a8e94ec52f2d1adee620c9a65bf28a02e1`. The base is `0243d7da4a4337ae8b16bcdf15bb4ead736fd68f` and `refs/heads/imd-submission` resolved to `b3e0d43ec83ece82e769748feae83cb4fa917b07`. The import used only matching keys from `dist/media.json` and their referenced files from `dist/media/`. [Bundle](https://api.imd.fun/bundles/bbc46fe046d218588d3e07dac548b8a8e94ec52f2d1adee620c9a65bf28a02e1) · [Child repository](https://github.com/identity-md-launches/launch-3697-build-publish-appcaster-read-only)
- The screenshot keys cover FlashLoanArbitrage, Changeme, FiveWords, IMDDailyVault and IMDDaily. Their catalogue site URLs and preview hashes matched the sites API. All four distinct source artifacts matched their preview hashes, and each local screenshot was compared with its source. IMDDaily and IMDDailyVault share one image. [Sites API](https://api.imd.fun/sites)
- The live build added 11 IMDDaily pictures for token IDs 23–33 using read-only Ethereum `eth_call` requests and the returned token metadata. Some Swarmvent artwork requests received HTTP 429 from an IPFS gateway, and some Nightshift metadata requests received HTTP 522. Available metadata can supply a text card. Mints without a local entry remain eligible for lazy loading. [Ethereum RPC](https://rpc.mevblocker.io)

## Build and verify

- `node scripts/cache-media.mjs --max-mints 50` reuses local files first and attempts up to 50 missing mint images, starting with the newest. The builder can use optional Sharp for resizing and re-encoding.
- `node scripts/cache-media.mjs --offline --max-mints 0` reproduced the shipped manifest byte for byte.
- `node --test tests/cache-release.test.mjs` checks relative paths, file hashes and dimensions, catalogue and snapshot membership, offline reuse, missing inputs, newest-first fetches and content deduplication.
- A local Sharp decode verified every shipped raster. Swarmvent Calendar #1, contract `0xa6c835f3791bea91820267155e1291b752128376` at block 26,531,964, decoded as a 480 × 480 WebP. The manifest references files relative to the site root.
