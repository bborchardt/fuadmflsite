// Players' trade values: FantasyCalc's, from the NFL data hub (docs/design.md: NFL data). Read once a
// page, when a view first wants them; the browser keeps the file as Pages says (10 minutes, then
// asking again). Shown only on the league's newest season, as they're today's.

import settings from "../lib/settings.js";
import {FORMATS, readValues, valuesUrl} from "./nfl-values-model.js";

export {valueSection, valuesCredit} from "./nfl-values-view.js";

let loading = null;
// the values in the league's format (its `tradeValues` setting), or null when there are none to show:
// a league without one, or a file that can't be had or read, which is logged, as it's the hub's or
// GitHub's to mend, not the member's
export function loadValues(fetchImpl = (url) => {
    // eslint-disable-next-line no-restricted-syntax -- the NFL data hub's file, not MFL's
    return fetch(url);
}, format = settings.tradeValues) {
    if (!Object.prototype.hasOwnProperty.call(FORMATS, format)) {
        return Promise.resolve(null);
    }
    const {file, name} = FORMATS[format];
    loading = loading || fetchImpl(valuesUrl(format)).then((response) => {
        // not there (the hub hasn't published it): none for the page, as asking again won't change that
        if (response.status === 404) {
            console.warn(`[fuad] there's no ${file} yet`);
            return null;
        }
        if (!response.ok) {
            throw new Error(`${file} returned HTTP ${response.status}`);
        }
        return response.json();
    }).then((json) => {
        if (json === null) {
            return null;
        }
        const read = readValues(json);
        if (read) {
            read.format = name;
        } else {
            console.error(`[fuad] the NFL data hub's ${file} has changed`);
        }
        return read;
    }).catch((error) => {
        console.warn("[fuad] couldn't load the players' values:", error);
        loading = null;
        return null;
    });
    return loading;
}
