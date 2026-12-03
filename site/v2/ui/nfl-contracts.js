// The player popup's NFL contract: OverTheCap's, which this repository's NFL data workflow keeps on
// its nfl-data branch (jobs/nfl-contracts.mjs), read from there rather than from Pages, where a file
// changing most days would have every member download v2 again (docs/design.md: NFL data).
// Read once a page, the browser keeping it as GitHub says (5 minutes, then asking again).

import {CONTRACTS_FILE, contractsUrl, readContracts} from "./nfl-contracts-model.js";

export {contractSection} from "./nfl-contracts-view.js";

let loading = null;
// the contracts, or null when there are none to show: not served from GitHub Pages, or a file that can't be had
// or read, which is logged, as it's the job's or GitHub's to mend, not the member's
export function loadContracts(siteBase, fetchImpl = (url) => {
    // eslint-disable-next-line no-restricted-syntax -- this repository's NFL data on GitHub, not MFL's
    return fetch(url);
}) {
    const url = contractsUrl(siteBase);
    if (!url) {
        return Promise.resolve(null);
    }
    loading = loading || fetchImpl(url).then((response) => {
        // not there (the workflow hasn't run, as in a fork's first day): none for the page, as asking again won't change that
        if (response.status === 404) {
            console.warn(`[fuad] there's no ${CONTRACTS_FILE} yet`);
            return null;
        }
        if (!response.ok) {
            throw new Error(`${CONTRACTS_FILE} returned HTTP ${response.status}`);
        }
        return response.json();
    }).then((json) => {
        if (json === null) {
            return null;
        }
        const read = readContracts(json);
        if (!read) {
            console.error(`[fuad] the NFL data workflow's ${CONTRACTS_FILE} has changed`);
        }
        return read;
    }).catch((error) => {
        console.warn("[fuad] couldn't load the NFL contracts:", error);
        loading = null;
        return null;
    });
    return loading;
}
