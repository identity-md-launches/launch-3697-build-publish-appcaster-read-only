// Addresses with code at block 26586955 that are not catalogued apps and not recognised smart wallets.
// Never shown or ranked as people. The list is site/contracts.json (scripts/contracts.mjs writes it); the build copies it
// into data/known.json, which the page reads beside home.json, so the 46 KB list is not part of the page script.
export const CONTRACT_BLOCK = 26586955;
export const CONTRACTS = new Set();
export function setContracts(list) { for (const a of Array.isArray(list) ? list : []) CONTRACTS.add(String(a).toLowerCase()); return CONTRACTS.size; }
