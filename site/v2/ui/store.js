// Browser storage that fails quietly: private windows and blocked storage just don't remember. A
// full one is warned of once a page (only in the console), as it also drops the 429 hold's key.

import {league} from "../lib/settings.js";

let warned = false;
export const storage = {
    get(key) {
        try {
            return window.localStorage.getItem(key);
        } catch (error) {
            return null;
        }
    },
    set(key, value) {
        try {
            window.localStorage.setItem(key, value);
        } catch (error) {
            if (!warned) {
                warned = true;
                console.warn("[fuad] couldn't keep in browser storage:", error);
            }
        }
    },
    remove(key) {
        try {
            window.localStorage.removeItem(key);
        } catch (error) {
        }
    }
};

// Leagues on one MFL host share a browser's storage, so what's kept is kept per league, and per
// settings for a test league. MFL's player list, NFL kickoffs and byes, and the NFL data hub's values
// file are the same for every league.
const SHARED = /^fuad\.(playerList|kickoff|byes|values\.values\/)/;
const keyOf = (key) => (SHARED.test(key) ? key : `${key}@${league.keyId}`);

// takes out what's kept, so the next read asks afresh
export function forget(key) {
    storage.remove(keyOf(key));
}

// what's kept from before it was kept per league, a bid run for up to a year, a list v2 no longer
// keeps, Moves' copy of the league export from when it kept the owners' names and emails, the
// player list as the export's objects, the season's facts from before they were kept per viewer, and
// Lineup on the home page's switch from while it was tried out
const UNUSED = /^fuad\.(?:(?:context|rules|home|league|rosters|history|capUsed|bids|players)\.[^@]*|homeTabs|inPage|tidied[234]?\.\d+|league\.\d+\.\d+@.*|context\.\d+@.*)$/;
// a new name when there's more to tidy, so each browser tidies once more
const TIDIED = "fuad.tidied5";

// Also what this league kept under settings it no longer has, nothing else would ever remove it. Once
// for the settings a browser has, as MFL's pages fill this storage too and this is on every page.
export function dropUnusedKeys() {
    try {
        if (storage.get(`${TIDIED}.${league.id}`) === league.keyId) {
            return;
        }
        const own = `@${league.id}-`;
        const current = `@${league.keyId}`;
        Object.keys(window.localStorage)
            .filter((name) => UNUSED.test(name) || (name.startsWith("fuad.") && name.includes(own) && !name.endsWith(current)))
            .forEach((name) => window.localStorage.removeItem(name));
        storage.set(`${TIDIED}.${league.id}`, league.keyId);
    } catch (error) {
        // storage is blocked: nothing is kept
    }
}

// A number a display panel doesn't know (NaN, a field MFL left out: ui/checked.js lenient) is kept as
// one, where JSON would make it null, which reads as none
const UNKNOWN = "fuad:unknown";
const keepUnknown = (name, value) => (typeof value === "number" && Number.isNaN(value) ? UNKNOWN : value);
const readUnknown = (name, value) => (value === UNKNOWN ? NaN : value);

// {storedAt, value} under `key`, or null
export function saved(key) {
    try {
        const entry = JSON.parse(storage.get(keyOf(key)), readUnknown);
        return entry && "storedAt" in entry ? entry : null;
    } catch (error) {
        return null;
    }
}

// `keptFor`, in ms: how long anything reads it, after which the sweep takes it out
// `storedAt`: when what's kept was asked for, which a write since outdates (beforeWrite)
export function save(key, value, keptFor, storedAt = Date.now()) {
    sweep();
    // an answer asked for before the one kept, arriving after it, doesn't replace it (one kept later
    // than now is from before the clock was set back)
    const current = saved(key);
    if (current && current.storedAt > storedAt && current.storedAt <= Date.now()) {
        return;
    }
    storage.set(keyOf(key), JSON.stringify(keptFor ? {storedAt, expires: storedAt + keptFor, value} : {storedAt, value}, keepUnknown));
}

// the longest anything is read without an expiry of its own (a panel's saved copy, the launch's
// season, an entry from before entries had one)
const YEAR = 365 * 24 * 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

// The last write on this device (docs/design.md: Freshness): whatever v2 sends MFL (mflSend), a
// form of MFL's v2 restyles as it's sent, and a reload. What was read or drawn before it, and is kept
// less than a day, is out of date: a member's own change shows on the next screen they see.
// Kept per league, and on the page too, for storage that's full or blocked. A read asked in the
// same millisecond as the mark is after it: the mark is set as a send ends.
const WROTE = "fuad.wroteAt";
// A write to what's kept a day (Franchise setup: a team's name, in the league's settings) outdates
// those copies too, up to a day; one kept longer (a bid run, History) holds nothing it changes.
const WROTE_DAY = "fuad.wroteDayAt";
const here = {[WROTE]: 0, [WROTE_DAY]: 0};

export function markWrite(now = Date.now(), {day = false} = {}) {
    for (const mark of day ? [WROTE, WROTE_DAY] : [WROTE]) {
        here[mark] = now;
        storage.set(keyOf(mark), String(now));
    }
}

// The later of storage's (another page's too) and the page's own (storage full or blocked). One later
// than now is from before the clock was set back, and ignored: it would otherwise outdate everything,
// every read included, until the clock caught up.
const markAt = (mark) => {
    const now = Date.now();
    return Math.max(0, ...[Number(storage.get(keyOf(mark))) || 0, here[mark]].filter((at) => at <= now));
};
export const wroteAt = () => markAt(WROTE);

// A form MFL saves as it loads the next page (Franchise setup) is marked as it's sent, and again on
// that page, as a read in between, asked before MFL saved, would otherwise be taken for after it:
// what's kept a day so for a day. sessionStorage's, as the next page is this tab's; honoured only
// briefly, so one whose page never came isn't taken for a later load.
const SENT_DAY = "fuad.dayWriteSent";
const SENT_FOR = 2 * 60 * 1000;
export function markDayWriteSent(now = Date.now()) {
    markWrite(now, {day: true});
    try {
        window.sessionStorage.setItem(SENT_DAY, String(now));
    } catch (error) {
        // storage is blocked: the mark as sent stands alone
    }
}
export function markDayWriteLanded(now = Date.now()) {
    try {
        const sent = Number(window.sessionStorage.getItem(SENT_DAY));
        window.sessionStorage.removeItem(SENT_DAY);
        if (sent && now - sent < SENT_FOR) {
            markWrite(now, {day: true});
        }
    } catch (error) {
        // storage is blocked: nothing was kept to tell
    }
}

// sessionStorage's mark on a reload a page makes on its own (ui/back.js), not the member's Refresh:
// its time, honoured only briefly, so one that didn't happen isn't taken for a later Refresh
export const OWN_RELOAD = "fuad.ownReload";
export const OWN_RELOAD_FOR = 10 * 1000;


// whether a copy made at `at`, kept for `maxAge`, is from before the last write, so not to be shown:
// placeholders take its place until MFL answers
export const beforeWrite = (at, maxAge) => (maxAge < DAY ? at < wroteAt() : maxAge <= DAY && at < markAt(WROTE_DAY));

// whether a copy made at `at`, good for `maxAge`, is still to be used
export function upToDate(at, maxAge, now = Date.now()) {
    return now - at < maxAge && !beforeWrite(at, maxAge);
}

// MFL's pages share this storage, and keys carry a season or week, so what's expired goes just before
// the first thing a page keeps is kept, making room for it: reading every entry is slow on a phone,
// so once a page.
let swept = false;
export function sweep() {
    if (swept) {
        return;
    }
    swept = true;
    const now = Date.now();
    try {
        for (const name of Object.keys(window.localStorage)) {
            if (!name.startsWith("fuad.")) {
                continue;
            }
            let entry = null;
            try {
                entry = JSON.parse(window.localStorage.getItem(name));
            } catch (error) {
                // not one of these (a look's folder, the beta's version)
            }
            if (!entry || typeof entry !== "object") {
                continue;
            }
            const done = typeof entry.expires === "number" ? entry.expires <= now
                : typeof entry.storedAt === "number" && now - entry.storedAt > YEAR;
            if (done) {
                window.localStorage.removeItem(name);
            }
        }
    } catch (error) {
    }
}

// `keep(value)` false: the value is used but not kept, so the next call loads again. `keptFor`: how
// long it's read for, when longer than `maxAge` (cachedOrStale). `changedByWrites` false: nothing a
// member writes changes it (GitHub's), so a write doesn't outdate it.
export async function cached(key, maxAge, load, {keep = () => true, keptFor = maxAge, changedByWrites = true} = {}) {
    const entry = saved(key);
    if (entry && (changedByWrites ? upToDate(entry.storedAt, maxAge) : Date.now() - entry.storedAt < maxAge)) {
        return entry.value;
    }
    const asked = Date.now();
    const value = await load();
    if (keep(value)) {
        save(key, value, keptFor, asked);
    }
    return value;
}

// A copy older than `maxAge` but within `staleAge` is used, so the page draws at once, and is asked
// for again behind it, for the next page. Only for what's shown.
export async function cachedOrStale(key, maxAge, staleAge, load) {
    const entry = saved(key);
    // one from before a write isn't shown at all
    if (!entry || Date.now() - entry.storedAt >= staleAge || beforeWrite(entry.storedAt, maxAge)) {
        return cached(key, maxAge, load, {keptFor: staleAge});
    }
    if (!upToDate(entry.storedAt, maxAge)) {
        const asked = Date.now();
        Promise.resolve().then(load).then((value) => save(key, value, staleAge, asked)).catch((error) => console.warn(`[fuad] couldn't refresh ${key}:`, error));
    }
    return entry.value;
}
