// One request per URL for the life of the page: the context line, the season's checks and Home
// each read the NFL schedule, the calendar and the draft, and MFL throttles bursts. A failed request
// is forgotten, so Retry asks again. Exports that rarely change are also kept in the browser
// (`keepFor`), so the next page reuses them instead of asking MFL again.

import {forget, markWrite, storage, sweep, wroteAt} from "./store.js";
import {TIME_ZONE} from "../lib/zone.js";
import {HELD} from "../lib/mfl.js";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const KEEP = "fuad.keep.";
const WAIT_KEY = "fuad.mflWait";
const WAIT = 30 * 1000;
export const MOVES_KEPT = 2 * MINUTE;

export const leagueDate = (date) => date.toLocaleDateString("en-CA", {timeZone: TIME_ZONE});

// whether this week's NFL schedule has a game today; unknown counts as a game day
export function gameToday(schedule, now) {
    if (!schedule) {
        return true;
    }
    const matchups = [].concat(schedule.matchup || []);
    return matchups.some((matchup) => Number(matchup.kickoff) > 0 && leagueDate(new Date(Number(matchup.kickoff) * 1000)) === leagueDate(now));
}

// How long an export may be kept, in ms (0: not kept). `liveWeek` is the week MFL's page is on;
// `gameDay()` says whether an NFL game is played today. Nothing here feeds Moves' checks.
export function keepFor(url, {liveWeek, gameDay}) {
    const parsed = new URL(url);
    if (!parsed.pathname.endsWith("/export")) {
        return 0;
    }
    const params = parsed.searchParams;
    const week = params.get("W");
    switch (params.get("TYPE")) {
        // `schedule`: the season's matchups, which Scores waits on before it draws
        case "nflSchedule":
        case "league":
        case "calendar":
        case "schedule":
            return DAY;
        // for display only: Moves' checks ask MFL fresh, and a write on this device outdates them (store.js markWrite)
        case "rosters":
        case "salaryAdjustments":
        case "transactions":
        case "freeAgents":
        case "pendingWaivers":
        case "pendingTrades":
        case "messageBoard":
            return MOVES_KEPT;
        case "weeklyResults":
            return week ? 0 : HOUR;
        case "injuries":
            // a past week's report is final; this week's (Lineup) is always asked; today's is what
            // shows a starter ruled out, so on game days it's kept only a few minutes
            if (week) {
                return liveWeek && Number(week) < liveWeek ? DAY : 0;
            }
            return gameDay() ? 5 * MINUTE : HOUR;
        default:
            return 0;
    }
}

// Some exports answer for whoever is logged in (the calendar, pending bids and trades), so what's
// kept is the viewer's own: `fuad.keep.<team or guest>|<url>`
export const viewer = () => (typeof window !== "undefined" && window.franchise_id) || "guest";
const keyOf = (url) => `${KEEP}${viewer()}|${url}`;

// only an answer with its section: MFL reports an error, a login one included, with HTTP 200
export function keepable(url, body) {
    try {
        const parsed = JSON.parse(body);
        return Boolean(parsed) && !parsed.error && new URL(url).searchParams.get("TYPE") in parsed;
    } catch (error) {
        return false;
    }
}

// A member's change in Franchise setup (a team's name) is in the league export, kept a day, which a
// write doesn't outdate (store.js markWrite): its copies are forgotten, so the next screen asks
// afresh. Every viewer's on this device, as a name is the same for each. When, too: an answer asked
// for before, still on its way, isn't kept (`keep`).
const FORGOT = "fuad.leagueForgotAt.";
const leagueOf = (url) => {
    try {
        const params = new URL(url).searchParams;
        return params.get("TYPE") === "league" ? params.get("L") : null;
    } catch (error) {
        return null;
    }
};
export function forgetLeague({season, leagueId}, now = Date.now()) {
    const isLeagues = (url) => leagueOf(url) === String(leagueId);
    storage.set(`${FORGOT}${leagueId}`, String(now));
    try {
        Object.keys(window.localStorage).filter((name) => name.startsWith(KEEP) && isLeagues(name.slice(name.indexOf("|") + 1)))
            .forEach((name) => storage.remove(name));
    } catch (error) {
        // storage is blocked: nothing is kept
    }
    // Moves' copy (ui/moves.js)
    forget(`fuad.leagueSettings.${season}.${leagueId}`);
}

// one kept less than a day is out of date once it's older than the last write (store.js markWrite)
function keptEntry(key, maxAge) {
    try {
        const entry = JSON.parse(storage.get(key));
        return entry && entry.expires > Date.now() && (maxAge >= DAY || (entry.asked || 0) >= wroteAt()) ? entry : null;
    } catch (error) {
        return null;
    }
}
const kept = (key, maxAge) => (keptEntry(key, maxAge) || {}).body ?? null;

// what's expired goes with the store's sweep, whose entries have `expires` too
function keep(key, body, maxAge, asked) {
    sweep();
    // an answer asked for before the one kept, arriving after it, doesn't replace it
    const current = keptEntry(key, DAY);
    if (current && (current.asked || 0) > asked) {
        return;
    }
    // a league export asked for before Franchise setup's save (forgetLeague) holds the old name
    const leagueId = leagueOf(key.slice(key.indexOf("|") + 1));
    if (leagueId && asked <= (Number(storage.get(`${FORGOT}${leagueId}`)) || 0)) {
        return;
    }
    storage.set(key, JSON.stringify({expires: Date.now() + maxAge, asked, body}));
}

const liveWeek = () => (typeof window !== "undefined" && Number(window.liveScoringWeek)) || 0;

function thisWeeksSchedule() {
    const week = liveWeek();
    const season = typeof window !== "undefined" && window.location && (window.location.pathname.match(/^\/(\d{4})\//) || [])[1];
    if (!week || !season) {
        return null;
    }
    const body = kept(keyOf(`https://api.myfantasyleague.com/${season}/export?TYPE=nflSchedule&W=${week}&JSON=1`), DAY);
    try {
        return body ? JSON.parse(body).nflSchedule : null;
    } catch (error) {
        return null;
    }
}

// how long a read waits for MFL to start answering; reading the answer isn't timed, as a slow phone
// takes a while over the players' list
export const READ_TIMEOUT = 20 * 1000;

// whatever asked it, MFL's 429 holds the reads after it, on every page
async function asked(url, init) {
    const response = await fetch(url, init);
    if (response.status === 429) {
        storage.set(WAIT_KEY, String(Date.now() + WAIT));
    }
    return response;
}

// A read MFL doesn't answer in READ_TIMEOUT fails as one cut off does (ui/panel.js cutOff), so a
// panel isn't left on its placeholders. AbortSignal.timeout is newer than the oldest devices, as is
// AbortSignal.any, so a caller's own `signal` isn't used: the timeout's replaces it.
async function timed(url, init = {}) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, READ_TIMEOUT);
    try {
        return await asked(url, {...init, signal: controller.signal});
    } catch (error) {
        throw timedOut ? Object.assign(new Error(`MFL didn't answer in ${READ_TIMEOUT / 1000} seconds`), {cutOff: true}) : error;
    } finally {
        clearTimeout(timer);
    }
}

// Every read from MFL, an action's first among them, but one confirming a move or finishing one
// under way (mflConfirm). After MFL answers 429 nothing is asked of it for a while, on any page; a
// read in that time answers 429 at once, so it fails as MFL's refusal would.
export async function mflFetch(url, init) {
    const until = Number(storage.get(WAIT_KEY)) || 0;
    if (Date.now() < until) {
        return new Response("", {status: 429, statusText: HELD});
    }
    return timed(url, init);
}

// A read that confirms a move, or finishes one under way (a form's reads once it has written): not
// held, as the move itself isn't, since a move made but not confirmed would show as failed, and one
// half made shouldn't stop there; timed, as giving up a read sends nothing
export const mflConfirm = timed;

// A move, or any other write: sent even while reads are held, and never timed, as one cut off may still
// have been made. One whose change is shown elsewhere from a kept copy (`changes`; not chat, the watch
// list or a look: docs/design.md) is marked a write before and after, so what was read meanwhile is
// read again too.
export function mflSend(url, init, {changes = true} = {}) {
    if (!changes) {
        return asked(url, init);
    }
    markWrite();
    return asked(url, init).finally(() => markWrite());
}

// Promise.all for reads asked at once: when several fail, a refusal (HTTP 429) is the error
// thrown, whichever failed first, so the page says the server is busy
export async function allAtOnce(reads) {
    const settled = await Promise.allSettled(reads);
    const failed = settled.filter((result) => result.status === "rejected").map((result) => result.reason);
    if (failed.length) {
        throw failed.find((error) => error && error.status === 429) || failed[0];
    }
    return settled.map((result) => result.value);
}

// how long until MFL may be asked again, in ms
export function waitLeft() {
    return Math.max(0, (Number(storage.get(WAIT_KEY)) || 0) - Date.now());
}

// each read's answer for this page, `{request, until}`: shared by every panel that asks within its keep
// time (MOVES_KEPT for one that isn't kept), as a page left open, or shown again, asks MFL afresh
const responses = new Map();

export function pageFetch(url, init) {
    const key = String(url);
    const held = responses.get(key);
    if (!held || held.until <= Date.now() || (held.short && held.asked < wroteAt())) {
        // a failed read is asked again next time, unless a newer one has taken its place
        const drop = () => {
            if ((responses.get(key) || {}).request === request) {
                responses.delete(key);
            }
        };
        const maxAge = keepFor(key, {liveWeek: liveWeek(), gameDay: () => gameToday(thisWeeksSchedule(), new Date())});
        const stored = maxAge ? keptEntry(keyOf(key), maxAge) : null;
        const askedAt = stored ? stored.asked || 0 : Date.now();
        const request = stored
            ? Promise.resolve(new Response(stored.body, {status: 200, headers: {"Content-Type": "application/json"}}))
            : mflFetch(url, init).then(async (response) => {
                if (!response.ok) {
                    drop();
                } else if (maxAge) {
                    const text = await response.clone().text();
                    if (keepable(key, text)) {
                        keep(keyOf(key), text, maxAge, askedAt);
                    }
                }
                return response;
            }, (error) => {
                drop();
                throw error;
            });
        responses.set(key, {request, until: stored ? stored.expires : Date.now() + (maxAge || MOVES_KEPT), asked: askedAt, short: maxAge < DAY});
    }
    // each caller reads its own copy of the body
    return responses.get(key).request.then((response) => response.clone());
}
