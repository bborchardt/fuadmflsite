// The player popup's NFL contract: OverTheCap's, which the daily job keeps in the league's
// league-data branch (jobs/nfl-contracts.mjs), read from there rather than from Pages, where a file
// changing most days would have every member download v2 again (docs/design.md: The daily job).
// Read once a page, the browser keeping it as GitHub says (5 minutes, then asking again).

import {CONTRACTS_FILE, contractsUrl, readContracts} from "./nfl-contracts-model.js";

export {contractSection} from "./nfl-contracts-view.js";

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
        // not there (no run has written it): none for the page, as asking again won't change that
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
