// The player popup's NFL contract: OverTheCap's, which the daily job keeps in the league's
// league-data branch (jobs/nfl-contracts.mjs), read from there rather than from Pages, where a file
// changing most days would have every member download v2 again (docs/design.md: The daily job).
// Read once a page, the browser keeping it as GitHub says (5 minutes, then asking again).

import {repoOf} from "./data-repo.js";
import {esc} from "./html.js";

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

// Map(mflId → contract), or null for a file not as the job writes it
export function readContracts(json) {
    const players = json && typeof json === "object" ? json.players : null;
    if (!players || typeof players !== "object" || Array.isArray(players)) {
        return null;
    }
    const entries = Object.entries(players);
    return entries.length && entries.every(([, contract]) => whole(contract)) ? new Map(entries) : null;
}

let loading = null;
// the contracts, or null when there are none to show: no data address, or a file that can't be had
// or read, which is logged, as it's the job's or GitHub's to mend, not the member's
export function loadContracts(dataBase, fetchImpl = (url) => {
    // eslint-disable-next-line no-restricted-syntax -- the league's own file on GitHub, not MFL's
    return fetch(url);
}) {
    const url = contractsUrl(dataBase);
    if (!url) {
        return Promise.resolve(null);
    }
    loading = loading || fetchImpl(url).then((response) => {
        if (!response.ok) {
            throw new Error(`${CONTRACTS_FILE} returned HTTP ${response.status}`);
        }
        return response.json();
    }).then((json) => {
        const read = readContracts(json);
        if (!read) {
            console.error(`[fuad] the daily job's ${CONTRACTS_FILE} has changed`);
        }
        return read;
    }).catch((error) => {
        console.warn("[fuad] couldn't load the NFL contracts:", error);
        loading = null;
        return null;
    });
    return loading;
}

// $55.0M, or $915K under a million
export function millions(amount) {
    return amount >= 1 ? `$${amount.toFixed(1)}M` : `$${Math.round(amount * 1000)}K`;
}

// the popup's section: the deal, its cap hits from `season` on, and OverTheCap's page
export function contractSection(contract, season) {
    const hits = contract.capHits.filter(([year]) => year >= season);
    const deal = [`${contract.years} yr`, millions(contract.value), `${millions(contract.apy)}/yr`].join(" · ");
    const terms = [contract.guaranteed > 0 ? `${millions(contract.guaranteed)} guaranteed` : "No guarantees", `signed ${contract.signed}`].join(" · ");
    return `
    <section class="fuad-nfl" aria-labelledby="fuad-popup-nfl">
        <h3 id="fuad-popup-nfl" class="fuad-label fuad-popup-subhead"><span>NFL contract</span><span class="fuad-popup-sum">${esc(contract.team)}</span></h3>
        <p class="fuad-nfl-deal">${esc(deal)}</p>
        <p class="fuad-meta">${esc(terms)}</p>
        ${hits.length ? `<dl class="fuad-nfl-caps" aria-label="Cap hit by season">${hits.map(([year, amount]) => `<div><dt>${year}</dt><dd>${esc(millions(amount))}</dd></div>`).join("")}</dl>` : ""}
        ${contract.page ? `<a class="fuad-nfl-link" href="https://overthecap.com/player/${esc(contract.page)}/" target="_blank" rel="noopener">OverTheCap ›</a>` : ""}
    </section>`;
}
