// The NFL contracts file the NFL data hub publishes (jobs/nfl-contracts.mjs): where it is and how it
// reads. No DOM or fetching.

// the hub every league's site reads NFL data from (docs/design.md: NFL data): its own GitHub Pages,
// so publishing data never redeploys this site; a fork reads it too
export const NFL_DATA = "https://bborchardt.github.io/fuad-nfl-data/";
// versioned: a change readers of this one can't take publishes contracts/v2.json beside it
export const CONTRACTS_FILE = "contracts/v1.json";
export const CONTRACTS_URL = `${NFL_DATA}${CONTRACTS_FILE}`;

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
