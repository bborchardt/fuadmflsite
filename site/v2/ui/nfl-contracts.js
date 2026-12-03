// The player popup's NFL contract: OverTheCap's, from the NFL data hub (docs/design.md: NFL data).
// Read once a page, from when a popup first opens; the browser keeps it as Pages says (10 minutes,
// then asking again).

import {CONTRACTS_FILE, CONTRACTS_URL, readContracts} from "./nfl-contracts-model.js";

export {contractSection} from "./nfl-contracts-view.js";

let loading = null;
// the contracts, or null when there are none to show: a file that can't be had or read, which is
// logged, as it's the hub's or GitHub's to mend, not the member's
export function loadContracts(fetchImpl = (url) => {
    // eslint-disable-next-line no-restricted-syntax -- the NFL data hub's file, not MFL's
    return fetch(url);
}) {
    loading = loading || fetchImpl(CONTRACTS_URL).then((response) => {
        // not there (the hub hasn't published it): none for the page, as asking again won't change that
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
            console.error(`[fuad] the NFL data hub's ${CONTRACTS_FILE} has changed`);
        }
        return read;
    }).catch((error) => {
        console.warn("[fuad] couldn't load the NFL contracts:", error);
        loading = null;
        return null;
    });
    return loading;
}
