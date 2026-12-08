# appcaster launch catalogue

`scripts/catalogue.mjs` builds `site/apps.json` and `site/abis.json`. It only reads public
APIs; it signs, sends and orders nothing.

```
node scripts/catalogue.mjs                    # build and write both files, print a JSON report
node scripts/catalogue.mjs --dry              # report only
node scripts/catalogue.mjs --abi-budget=420   # stop Sourcify lookups after 420 s (rest: "unchecked")
node scripts/catalogue.mjs --refetch-abis     # look up ABIs already in abis.json again
node --test tests/catalogue.test.mjs          # offline tests (stubbed network)
```

## Sources

| input | use |
|---|---|
| `GET https://api.imd.fun/launches?limit=500`, then `&before=<oldest launchNumber>` until an empty page | launches |
| `GET https://api.imd.fun/sites` | site URL and `previewHash` → `https://api.imd.fun/artifacts/<previewHash>` |
| `GET https://sourcify.dev/server/files/any/1/<address>` | ABI from `metadata.json` → `output.abi` |
| `eth_getBlockByNumber` on `https://rpc.mevblocker.io` | `launchTime` (block timestamp of the deploy block) |

## Rules

- Kept: `status == "live"`, `chainId == 1`, `kind != "custom_token"`. `evm_contracts`,
  `evm_project` and `univ4_hook` are kept.
- `apps.json` is keyed by lowercase contract address, one entry per launch artifact. Every
  contract of a multi-contract launch carries the same `launchNumber`, so a feed can emit one
  "new app" item per `launchNumber`.
- Fields: `name` (artifact contract name), `launchNumber`, `launchId`, `launchSlug` (repo name
  without `launch-N-`), `kind`, `launchBlock`, `launchTime` (UNIX s), `launchTx`, `siteUrl`,
  `sourceRepoUrl`, `sourceCommit`, `previewUrl`, `description`, `maker`, `templates` (event name →
  sentence), `createdAt`, and `sharedWith` (other launchNumbers listing the same contract).
  Unknown scalars are `null`; `templates` is `{}` when nothing is reviewed.
- Duplicate launches (same `id`) across pages are kept once. A contract listed by several
  launches is owned by the oldest one and lists the others in `sharedWith`.
- Site join: a site's normalised label (lowercase, alphanumerics only) must equal the normalised
  repo slug or a contract name of exactly one launch, and that launch must match exactly one
  site URL. Anything else is reported as ambiguous and left unjoined. `SITE_MAP` in the script
  (launchNumber → site label) is the explicit override; it is empty because no link beyond the
  name match is evidenced. Taken-down, superseded and failed sites are not used.
- `maker` is set only for changeme and fivewords (`0xb9aae5df8205c0393e58782cd437bdeb94f1421d`),
  the only maker supplied. No other maker is inferred.
- Reviewed text: the changeme `Contributed` template `{contributor} made a wish: {wish}` (given in
  the brief) is applied because its verified ABI has that event. Other templates and
  descriptions are for the item that reads the 8 most active apps' sources; whatever they write
  into `apps.json` is kept on rebuild (`description`, `templates`, and `siteUrl`/`previewUrl` when
  the entry has `"siteOverride": true`). Values a refresh cannot find are filled from the prior file.
- Failed refresh: if the launches API fails the script exits 1 and leaves both files as they
  were. A failed Sourcify lookup keeps the prior ABI. Verified ABIs already in `abis.json` are
  not refetched. An app without an ABI stays in `apps.json` (an app without events).

## Last run (2026-12-08, launches up to #3683)

| count | value |
|---|---|
| launch pages fetched | 4 (500, 500, 105, then empty) |
| launches fetched | 1105 (0 duplicate ids, 0 duplicate launchNumbers) |
| skipped: not live / not chain 1 / custom_token / no contracts | 122 / 411 / 362 / 0 |
| launches kept | 210 (launchNumbers 734 … 3652) |
| contracts in `apps.json` | 517 (evm_contracts 239, evm_project 122, univ4_hook 156) |
| contracts with `launchTime` | 517 |
| verified ABIs in `abis.json` | 287 |
| contracts without a verified ABI (Sourcify 404) | 230 |
| launches with no ABI on any contract | 43 |
| Sourcify lookups failed / not reached | 0 / 0 |
| sites returned / usable | 100 of a reported total of 1439 / 29 |
| launches joined to a site | 4 (5 contracts) |

Joined sites: #3652 FlashLoanArbitrage → flash-loan-arbitrage.imd.site, #3609 Changeme →
changeme.imd.site, #3460 FiveWords → fivewords.imd.site, #2368 IMDDaily + IMDDailyVault →
imddaily.imd.site. All four have a preview.

Shared contract: `0x784ff9a3ac5d88a30bfff6f7f2a270161fbe6000` (PoolInitializationGuard) is
listed by launch #761 and 32 later launches; it is kept under #761 with `sharedWith`.

### Ambiguous sites

- Launch #3528 matches both `imdpicks` and `imd-picks` (different URLs): left unjoined. Add a
  `SITE_MAP` row once the right one is confirmed.

### Unmatched sites (no unambiguous launch with that name on chain 1)

imd-christmas-tree-hang-an-13a0, swarmvent, made-by-chat, imd-christmas-tree-hang-an-ornam,
swarmpedia, finprism, imdpicks-v15-preview, plain-page-test, imd-picks-beyond-the-odds-0842,
imd-picks-beyond-the-odds, imd-picks-you-select-the-ga-e617, imdpicks,
imd-picks-you-pick-games-the-swa, imd-picks-you-select-the-ga-0229,
imd-picks-you-select-the-games-t, imd-picks-swarm-researched-0d2c,
imd-picks-swarm-researched-sport, imd-predictions, imd-picks, testadam,
the-imd-daily-free-to-read-colle, test-bcf3, fr-e09dc114, fr-23f22de6, everlight.

Many launches share the generic repo slug `workflow-contract-stage-context`; they match a site
only through their contract name.

### Missing ABI coverage

230 of 517 contracts have no verified source on Sourcify; their addresses are those in
`apps.json` without a key in `abis.json`. They stay in the catalogue as apps without events.

### Unavailable / limited inputs

- `/sites` returns only the newest 100 sites; `limit`, `offset`, `page`, `before`, `cursor` and
  `skip` are ignored, so older sites (1339 of the reported 1439) cannot be joined.
- The launches API has no app name, description or launch time; `name` is the contract name and
  `launchTime` comes from the deploy block on chain.
- Sourcify rate-limits bulk lookups (HTTP 429, "wait at least 60 seconds"). The script looks
  addresses up one at a time, waits 61 s on a 429, and reuses ABIs it already has. A first
  parallel run was throttled; the second run checked every contract.
