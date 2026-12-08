# Written sentences (site/written.json)

Counted with `eth_getLogs` at https://rpc.mevblocker.io, all 517 contracts of site/apps.json in one call per 10,000-block window (split in halves when the RPC capped results at 10,000 logs), blocks **26129110 to 26587012** (latest at run time). Counted: every log except Approval, ApprovalForAll and Transfer, plus Transfer from the zero address. All top 8 have an ABI in site/abis.json.

| # | app | contract | visible logs |
|---|---|---|---|
| 1 | Ponziramid | `0x7742dbfe2dd4f1fbd574f4ea9013bb5ab59946de` | 43344 |
| 2 | OGHook | `0x22fded8abce0d93979ebb2a04cfc37c110abe0cc` | 5091 |
| 3 | HamsterHour | `0xe33ab493249a2df0d8c4a71ac54f46d1f7778367` | 1994 |
| 4 | MarginaliaHook | `0xf0457dd0cf526686190e4f057ba19db14d34a0cc` | 1831 |
| 5 | KeelNotes | `0xd9822f2878edb457ec6d04ff3b2c8311136ea9ff` | 1545 |
| 6 | Pepeolithic | `0x765956a7307222346b08fff681820a5d77e92028` | 1473 |
| 7 | BMCHook | `0xfda08a7527ba80f2a32196320ef607499c5960cc` | 1199 |
| 8 | IMDuelHook | `0xa92f72dcdd90229c32f6d51229f4cc5c916410cc` | 970 |

Next: NftGate 795, UnlkImdHook 685, NightFrogs 662.

siteUrl: https://api.imd.fun/sites (100 entries) lists none of these 8. Only OG's repository names a site: README says the export is served at **og.sites.imd.fun**, dist/index.html uses it as its og:image origin, and web/src/deployment.json in the same repo contains the hook address 0x22fd…0cc. All others: null. No maker is stated for any app.

## Ponziramid `0x7742dbfe2dd4f1fbd574f4ea9013bb5ab59946de`

Source: https://github.com/identity-md-launches/launch-1509-workflow-contract-stage-context — read README.md, src/Ponziramid.sol.

Line: Ponziramid: a pyramid game where players place bricks in rounds and the last brick of a round makes its pharaoh.

Site: none found

| event(ABI args) | template |
|---|---|
| BrickPlaced(uint256 brickId, uint256 roundId, address player, uint256 indexInRound, uint256 price, uint256 stone, uint256 mortar, uint256 expiresAt) | {player} placed brick #{brickId} in round {roundId} of {app} |
| BrickETHClaimed(uint256 brickId, address player, address recipient, uint256 dividends, uint256 diamondPrize) | {player} claimed from brick #{brickId} in {app} |
| RoundFinalized(uint256 roundId, address pharaoh, uint256 pharaohPrize, uint256 diamondPool, uint256 nextTombSeed) | {pharaoh} became pharaoh of round {roundId} in {app} |
| RoundStarted(uint256 roundId, uint256 startedAt, uint256 expiresAt, uint256 seededTomb) | {app} started round {roundId} |

## OGHook `0x22fded8abce0d93979ebb2a04cfc37c110abe0cc`

Source: https://github.com/identity-md-launches/launch-1040-og-symbol-og-the-launch-s-standard-token — read README.md, src/OGHook.sol, web/src/deployment.json, dist/index.html.

Line: The Uniswap v4 hook of the OG token pool, which splits swap fees between holder rewards and the team.

Site: https://og.sites.imd.fun

| event(ABI args) | template |
|---|---|
| FeeSplit(address router, bool buy, uint256 grossETH, uint256 rewards, uint256 team, uint256 surplus, bool asClaim) | {router} routed a swap through the {app} pool |
| PoolOpened(uint256 timestamp) | {app} opened its pool |

## HamsterHour `0xe33ab493249a2df0d8c4a71ac54f46d1f7778367`

Source: https://github.com/identity-md-launches/launch-2260-build-hamster-hour-v2 — read README.md, src/HamsterHour.sol.

Line: Hamster Hour: guess how far the Squeekchain hamster runs each hour and bet IMD on the result.

Site: none found

| event(ABI args) | template |
|---|---|
| TicketBought(uint256 k, address bettor, uint256 guess) | {bettor} guessed {guess} for hour {k} on {app} |
| BinaryBet(uint256 k, address bettor, uint8 market, bool side, uint256 amount) | {bettor} placed a bet on hour {k} on {app} |
| Claimed(uint256 k, address account, uint256 amount) | {account} collected winnings from hour {k} on {app} |
| Fed(address from, uint256 amount) | {from} fed the hamster on {app} |
| Settled(uint256 k, uint256 result, bytes32 requestId, address settler) | {settler} settled hour {k} on {app} |
| WindowCreated(uint256 k, uint64 startsAt, uint64 endsAt, uint256 line) | {app} opened hour {k} |

## MarginaliaHook `0xf0457dd0cf526686190e4f057ba19db14d34a0cc`

Source: https://github.com/identity-md-launches/launch-1283-marginalia-x-com-marginalia-md-notes-mar — read README.md, src/MarginaliaHook.sol.

Line: Marginalia: post a public note with a market call in the margin of a trade, and get scored when it settles.

Site: none found

| event(ABI args) | template |
|---|---|
| NotePosted(bytes32 id, address author, address x, uint8 class, uint8 side, uint32 targetBps, uint16 horizonDays, bytes32 parentId, string text) | {author} wrote a note: {text} |
| Sealed(bytes32 hash, address author, address x, bytes32 venueRef) | {author} sealed a note on {app} |
| Settled(bytes32 id, uint8 status, uint256 settlePrice, int256 scoreDelta, address keeper) | {keeper} settled a note on {app} |
| SwapFee(bool buy, address trader, uint256 poolImd, uint256 fee, uint256 stamp) | {trader} traded on {app} |

## KeelNotes `0xd9822f2878edb457ec6d04ff3b2c8311136ea9ff`

Source: https://github.com/identity-md-launches/launch-1716-keel-notes-erc-721-banknote — read README.md, src/KeelNotes.sol.

Line: Keel Notes: ERC-721 banknotes for the Keel launchpad, each with onchain art.

Site: none found

| event(ABI args) | template |
|---|---|
| NoteMinted(address to, uint256 noteId, uint64 mintedAt) | {to} minted Keel Note #{noteId} |
| NoteUpgraded(uint256 noteId, address creator, address backedToken, string symbol) | {creator} upgraded Keel Note #{noteId} to back {symbol} |
| NoteRedeemed(address owner, uint256 noteId, uint256 amount) | {owner} redeemed Keel Note #{noteId} |
| Transfer(address from, address to, uint256 tokenId) | {to} minted {app} #{id} |

## Pepeolithic `0x765956a7307222346b08fff681820a5d77e92028`

Source: https://github.com/identity-md-launches/launch-1076-pepeolithic-one-erc-721-contract — read README.md, src/Pepeolithic.sol.

Line: Pepeolithic: 737 numbered pieces of one cave wall painted live, each an ERC-721.

Site: none found

| event(ABI args) | template |
|---|---|
| Bought(uint256 id, address buyer, uint256 price) | {buyer} took Pepeolithic piece #{id} |
| Claimed(uint256 id, address wallet) | {wallet} claimed Pepeolithic piece #{id} |
| Transfer(address from, address to, uint256 tokenId) | {to} minted {app} #{id} |

## BMCHook `0xfda08a7527ba80f2a32196320ef607499c5960cc`

Source: https://github.com/identity-md-launches/launch-1341-launch-bmc-illuminati-community — read README.md, src/BMCHook.sol.

Line: The Uniswap v4 hook of BMC Illuminati, which sends a share of each buy to the community wallet and burns a share of each sale.

Site: none found

| event(ABI args) | template |
|---|---|
| SellBurn(uint256 amount, bool burnedDirectly) | {app} burned BMC from a sale |
| BuyFeeTaken(uint256 amount, bool paidDirectly) | {app} sent a buy fee to the community wallet |
| FeesCollected(uint256 ethPaid, uint256 tokensBurned) | {app} collected fees and burned BMC |

## IMDuelHook `0xa92f72dcdd90229c32f6d51229f4cc5c916410cc`

Source: https://github.com/identity-md-launches/launch-2843-launch-imduel-imduel-launch-json — read README.md, src/IMDuelHook.sol.

Line: IMDuel: chess played by swaps, where each swap bids on or plays the next move.

Site: none found

| event(ABI args) | template |
|---|---|
| Moved(bytes32 pool, uint32 gameNo, uint16 ply, uint16 move, address owner, uint256 size, uint16 strengthBps, uint8 captured, bool check) | {owner} played move {ply} in game {gameNo} of {app} |
| Bid(bytes32 pool, uint32 gameNo, uint16 ply, address owner, uint256 size, uint16 strengthBps) | {owner} bid on move {ply} in game {gameNo} of {app} |
| MatePaid(bytes32 pool, uint32 gameNo, address owner, address currency, uint256 amount) | {owner} gave checkmate in game {gameNo} of {app} |
| GameStarted(bytes32 pool, uint32 gameNo) | {app} started game {gameNo} |
| GameOver(bytes32 pool, uint32 gameNo, uint8 result, uint16 plies) | {app} finished game {gameNo} after {plies} moves |
| HookSwap(bytes32 id, address sender, int128 amount0, int128 amount1, uint24 swapFee) | {sender} swapped on {app} |

Templates use {argName} from the ABI, plus {app} and {id} (token id of a mint). An event with no address argument leads with {app}, matching "person = first address field, else the app".

## Playable apps (apps with a site) — one-liners

Every app that has a `siteUrl` in site/apps.json gets a one-line description, kept in
`PLAYABLE_LINES` in scripts/catalogue.mjs (applied only where no description is set). Each was
written from the README at the launch's `sourceRepoUrl`:

| app | contract | source read |
|---|---|---|
| FlashLoanArbitrage | `0x512c9c2f5705fa0f049df5f47192f38edc1afa54` | https://github.com/identity-md-launches/launch-3652-flashloanarbitrage README.md |
| Changeme | `0x23356e4960e00314949049ecf4651bd284294639` | https://github.com/identity-md-launches/launch-3609-workflow-contract-stage-context README.md |
| FiveWords | `0x241cc9f4525d6184b29e0bbc9f8af015dcaa4ea2` | https://github.com/identity-md-launches/launch-3460-workflow-contract-stage-context README.md |
| IMDDaily | `0xb8fd2b7fb37cbf03a26b4c4688ed5cce86c0a9c5` | https://github.com/identity-md-launches/launch-2368-the-imd-daily README.md |
| IMDDailyVault | `0x3343692c3667852a1d4a7d8052c24862e6c523c0` | same repo README.md (names this address as the vault) |

FiveWords templates (from its ABI and README): `WordAdded` → "{wallet} wrote the word "{word}" into
image {image} of {app}", `ImageOrdered` → "{payer} asked the swarm to draw image {image} of {app}",
`ImageDelivered` → "the swarm drew image {image} of {app}". Changeme `Contributed` uses the
requester's sentence "{contributor} made a wish: {wish}". The maker
0xb9aae5df8205c0393e58782cd437bdeb94f1421d is set only on apps named changeme and fivewords.

## How it is applied

`node scripts/catalogue.mjs` (full rebuild) and `node scripts/catalogue.mjs --overlay` (offline,
committed apps.json only) both lay site/written.json over apps.json by contract: a string
description/https siteUrl/template replaces; null or missing keeps the existing value (previews,
templates, sites); unknown contracts are ignored. The 8 keys were re-checked against the top 8 by
visible event count in the committed site/events.json (blocks 26130075–26586955): same set.
Counts after `--overlay`: 517 contracts, 210 launches, 6 contracts with a site (5 sites), 8 reviewed apps.
