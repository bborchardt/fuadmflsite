// The NFL contracts file the daily job keeps in league-data (jobs/nfl-contracts.mjs): where it is and
// how it reads. No DOM or fetching.

import {repoOf} from "./data-repo.js";

export const CONTRACTS_FILE = "nfl-contracts.json";

// the file's address in the league's repository, from where its daily job publishes; null without one
export function contractsUrl(dataBase) {
    const repo = dataBase ? repoOf(dataBase) : null;
    return repo ? `https://raw.githubusercontent.com/${repo.owner}/${repo.repo}/league-data/${CONTRACTS_FILE}` : null;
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
