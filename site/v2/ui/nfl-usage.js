// The player popup's usage stats: nflverse's and ffverse's, counted by the NFL data hub (docs/design.md:
// NFL data). Read once a page, from when a popup first opens; the browser keeps it as Pages says (10
// minutes, then asking again).

import {USAGE_FILE, USAGE_URL, readUsage} from "./nfl-usage-model.js";

export {advancedTable, expectedPoints, seasonFigures, statsPosition, teamLine, usageTable} from "./nfl-usage-model.js";
export {statsSection, wireStats} from "./nfl-usage-view.js";

let loading = null;
// the stats, or null when there are none to show: a file that can't be had or read, which is logged,
// as it's the hub's or GitHub's to mend, not the member's
export function loadUsage(fetchImpl = (url) => {
    // eslint-disable-next-line no-restricted-syntax -- the NFL data hub's file, not MFL's
    return fetch(url);
}) {
    loading = loading || fetchImpl(USAGE_URL).then((response) => {
        // not there (the hub hasn't published it): none for the page, as asking again won't change that
        if (response.status === 404) {
            console.warn(`[fuad] there's no ${USAGE_FILE} yet`);
            return null;
        }
        if (!response.ok) {
            throw new Error(`${USAGE_FILE} returned HTTP ${response.status}`);
        }
        return response.json();
    }).then((json) => {
        if (json === null) {
            return null;
        }
        const read = readUsage(json);
        if (!read) {
            console.error(`[fuad] the NFL data hub's ${USAGE_FILE} has changed`);
        }
        return read;
    }).catch((error) => {
        console.warn("[fuad] couldn't load the usage stats:", error);
        loading = null;
        return null;
    });
    return loading;
}
