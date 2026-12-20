// Players' trade values: FantasyCalc's, from the NFL data hub (docs/design.md: NFL data). Read once a
// page, when a view first wants them, and kept in the browser until the hub's next morning run, as
// they change once a day. The league's newest season shows today's; a season it has renewed from
// shows its own copy, as it stood at the turnover, which the league's daily job publishes.

import settings from "../lib/settings.js";
import {save, saved} from "./store.js";
import {FORMATS, copyFile, readValues, valuesUrl, withoutTrends} from "./nfl-values-model.js";

export {valueSection, valuesCredit} from "./nfl-values-view.js";

const HOUR = 60 * 60 * 1000;
// The hub asks FantasyCalc once a morning (about 11:10 UTC), so a kept file is used until a day and
// two hours after its values were asked; past that, one kept under an hour ago still is, so a late
// run isn't asked after on every page
const NEXT_RUN = 26 * HOUR;
const ASKED_AGAIN = HOUR;
// a season's copy doesn't change once the league has renewed; one asked for within two days of its
// values (the league just renewed, and the job's last copy perhaps not yet published) is asked for
// again, hourly, until one that's later is had. A final one is asked for again monthly, for a copy
// the commissioner mends on league-data.
const COPY_KEPT = 365 * 24 * HOUR;
const COPY_FINAL = 48 * HOUR;
const COPY_CHECKED = 30 * 24 * HOUR;
const COPY_MISSING = 24 * HOUR;

// under the file's path, so a file of another shape (values/v2/) is kept apart
export const valuesKey = (file) => `fuad.values.${file}`;

const fetchFile = (url) => {
    // eslint-disable-next-line no-restricted-syntax -- the NFL data hub's file and the league's copy, not MFL's
    return fetch(url);
};

// the file at `url`, read, from what's kept while `fresh` says so, else asked for and kept for
// `keptFor` once read; null when it isn't there or isn't as the job writes it. One that can't be had
// or read (GitHub down) falls back on what's kept, however old, as a day-old file beats none.
// `missingFor`: how long a 404 is kept, so a file that isn't there isn't asked for on every page.
function loadFile({key, url, label, name, fetchImpl, fresh, keptFor, missingFor = 0}) {
    const entry = saved(key);
    const now = Date.now();
    if (entry && entry.value && entry.value.missing && now - entry.storedAt < missingFor) {
        return Promise.resolve(null);
    }
    const kept = entry ? readValues(entry.value) : null;
    // one kept later than now is from before the clock was set back (store.js save)
    if (kept && entry.storedAt <= now && fresh(entry, now)) {
        return Promise.resolve({...kept, format: name});
    }
    const asked = now;
    const asking = fetchImpl(url).then((response) => {
        if (response.status === 404) {
            console.warn(`[fuad] there's no ${label} yet`);
            if (missingFor && !kept) {
                save(key, {missing: true}, missingFor, asked);
            }
            return null;
        }
        if (!response.ok) {
            throw new Error(`${label} returned HTTP ${response.status}`);
        }
        return response.json();
    }).then((json) => {
        if (json === null) {
            return null;
        }
        const read = readValues(json);
        if (!read) {
            console.error(`[fuad] ${label} has changed`);
            return null;
        }
        save(key, json, keptFor, asked);
        return {...read, format: name};
    });
    if (!kept) {
        return asking;
    }
    const keptRead = {...kept, format: name};
    return asking.then((read) => read || keptRead, (error) => {
        console.warn(`[fuad] couldn't load ${label}, so the copy kept is shown:`, error);
        return keptRead;
    });
}

const known = (format) => Object.prototype.hasOwnProperty.call(FORMATS, format);
// whether the league shows values at all (its `tradeValues` names a format the hub publishes)
export const valuesShown = (format = settings.tradeValues) => known(format);

let loading = null;
// the values in the league's format (its `tradeValues` setting), or null when there are none to show:
// a league without one, or a file that can't be had or read, which is logged, as it's the hub's or
// GitHub's to mend, not the member's
export function loadValues(fetchImpl = fetchFile, format = settings.tradeValues) {
    if (!known(format)) {
        return Promise.resolve(null);
    }
    const {file, name} = FORMATS[format];
    loading = loading || loadFile({
        key: valuesKey(file), url: valuesUrl(format), label: `the NFL data hub's ${file}`, name, fetchImpl,
        fresh: (entry, now) => now < Math.max(Date.parse(entry.value.asked) + NEXT_RUN, entry.storedAt + ASKED_AGAIN),
        // kept past then for a day GitHub is down
        keptFor: 3 * NEXT_RUN
    }).then((read) => read, (error) => {
        console.warn("[fuad] couldn't load the players' values:", error);
        loading = null;
        return null;
    });
    // not there (the hub hasn't published it) stays none for the page, as asking again won't change that
    return loading;
}

let dataBase = null;
const copies = new Map();
// once a page, before anything draws: where the league's daily job publishes (fuad.js DATA_BASE),
// null for a league with none, whose past seasons show no values
export function useValueCopies(base) {
    dataBase = base;
    copies.clear();
}

// A season's values: today's on the league's newest, its copy on one the league has renewed from
// (`renewed`), without trends. Null as loadValues's, and for a season with no copy (before the job
// kept them, or a league without the job's data).
export function seasonValues(season, renewed, fetchImpl = fetchFile, format = settings.tradeValues) {
    if (!renewed) {
        return loadValues(fetchImpl, format);
    }
    if (!known(format) || !dataBase) {
        return Promise.resolve(null);
    }
    const file = copyFile(format, season);
    if (!copies.has(file)) {
        copies.set(file, loadFile({
            key: valuesKey(file), url: new URL(file, dataBase).href, label: `the league's ${file}`, name: FORMATS[format].name, fetchImpl,
            fresh: (entry, now) => now - entry.storedAt < (entry.storedAt - Date.parse(entry.value.asked) > COPY_FINAL ? COPY_CHECKED : ASKED_AGAIN),
            keptFor: COPY_KEPT, missingFor: COPY_MISSING
        }).then(withoutTrends, (error) => {
            console.warn(`[fuad] couldn't load the ${season} values:`, error);
            copies.delete(file);
            return null;
        }));
    }
    return copies.get(file);
}

// A season's values as kept in the browser, however old, read at once without asking for them, or
// null where none are kept: for a drawing made before seasonValues answers (Rosters' teams, from
// what they kept), which its answer then replaces
export function keptSeasonValues(season, renewed, format = settings.tradeValues) {
    if (!known(format) || (renewed && !dataBase)) {
        return null;
    }
    const entry = saved(valuesKey(renewed ? copyFile(format, season) : FORMATS[format].file));
    const read = entry && entry.value && !entry.value.missing ? readValues(entry.value) : null;
    if (!read) {
        return null;
    }
    const named = {...read, format: FORMATS[format].name};
    return renewed ? withoutTrends(named) : named;
}

// whether a season has no values to show at all, as against values that couldn't be had just now: a
// league without a format, a renewed season without the league's data, or a copy known not to exist
export function valuesMissing(season, renewed, format = settings.tradeValues) {
    if (!known(format) || (renewed && !dataBase)) {
        return true;
    }
    const entry = renewed ? saved(valuesKey(copyFile(format, season))) : null;
    return Boolean(entry && entry.value && entry.value.missing);
}
