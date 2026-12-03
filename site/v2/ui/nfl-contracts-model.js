// The NFL contracts file this repository's NFL data workflow keeps on its nfl-data branch
// (jobs/nfl-contracts.mjs): where it is and how it reads. No DOM or fetching.

import {repoOf} from "./data-repo.js";

export const CONTRACTS_FILE = "nfl-contracts.json";

// the file's address in the repository the site is served from (its Pages address, `siteBase`), so a
// fork reads its own; null for a site served from anywhere else, as a local preview is
export function contractsUrl(siteBase) {
    const repo = siteBase ? repoOf(siteBase) : null;
    // an account's own Pages site has no repository in its address: its first folder is a version's
    return repo && !/^v\d+$/.test(repo.repo) ? `https://raw.githubusercontent.com/${repo.owner}/${repo.repo}/nfl-data/${CONTRACTS_FILE}` : null;
}

const isMoney = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;

const whole = (contract) => Boolean(contract) && typeof contract.team === "string" && Number.isInteger(contract.years)
    && Number.isInteger(contract.signed) && isMoney(contract.value) && isMoney(contract.apy) && isMoney(contract.guaranteed)
    && Array.isArray(contract.capHits) && contract.capHits.every((hit) => Array.isArray(hit) && Number.isInteger(hit[0]) && isMoney(hit[1]));

// Map(mflId → contract), or null for a file not as the job writes it: one with no player whole. A
// player not whole is left out, so one odd row costs his section, not everyone's
export function readContracts(json) {
    const players = json && typeof json === "object" ? json.players : null;
    if (!players || typeof players !== "object" || Array.isArray(players)) {
        return null;
    }
    const entries = Object.entries(players).filter(([, contract]) => whole(contract));
    return entries.length ? new Map(entries) : null;
}
