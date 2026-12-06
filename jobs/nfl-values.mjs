// Dynasty and redraft trade values, one of the NFL data hub's sources (jobs/nfl-data.mjs):
// FantasyCalc's, from its values endpoint, within its terms (docs/design.md: NFL data). Each player is
// keyed by the MFL id FantasyCalc gives him.

import {networkError} from "./network-error.mjs";

export const NAME = "Dynasty values";
// who the hub's page credits, a line each (what, from whom): FantasyCalc's terms ask for a link to it
// anyone can follow without JavaScript or a login
export const CREDITS = [{what: "Dynasty and redraft trade values", by: [["FantasyCalc", "https://fantasycalc.com"]]}];
const VALUES = "https://api.fantasycalc.com/values/current";
// a league's format, named in its file's path. Of FantasyCalc's settings only the QBs and the TE
// premium move values much (team count and PPR about 1%, December 2026), so the leagues share this one
// until one needs another: superflex, half PPR, TE premium of 0.5 to 1 (FantasyCalc's te+)
export const PROFILES = {
    "sf-half-tep": {numQbs: 2, numTeams: 10, ppr: 0.5, tep: "te+"}
};
// the hub's files, versioned as v2 reads them: a change its reader can't take is written as v2/
export const valuesFile = (profile) => `values/v1/${profile}.json`;
export const FILES = Object.keys(PROFILES).map(valuesFile);
// FantasyCalc values about 400 players; far fewer is a feed that has changed, not a smaller market
export const MIN_PLAYERS = 300;
// its redraft values, for their trend, cover about 200 (December 2026); ids that had changed would leave
// next to none
export const MIN_REDRAFT = 50;
// FantasyCalc's terms: each format asked for at most once in this long (docs/design.md: NFL data)
export const ASK_EVERY = 3 * 60 * 60 * 1000;

// `dynasty` false: FantasyCalc's redraft values, asked for only for their 30-day trend, as the dynasty
// values' own redraft value covers every player
export const valuesUrl = (profile, dynasty = true) => `${VALUES}?${new URLSearchParams({isDynasty: String(dynasty), ...Object.fromEntries(Object.entries(PROFILES[profile]).map(([key, value]) => [key, String(value)]))})}`;

const whole = (number) => Number.isInteger(number);

const object = (value) => Boolean(value) && typeof value === "object";

// the rows of one of FantasyCalc's answers, or throws if it isn't a list or its first player's row
// (FantasyCalc may list a pick first) lacks one of `fields`
function checkedRows(rows, fields, what) {
    if (!Array.isArray(rows) || !rows.length) {
        throw new Error(`FantasyCalc's ${what} aren't a list`);
    }
    const first = rows.find((row) => object(row) && object(row.player) && row.player.position !== "PICK") || {};
    const missing = fields.filter((field) => !field.startsWith("player.") && !(field in first))
        .concat(fields.filter((field) => field.startsWith("player.") && !(object(first.player) && field.slice(7) in first.player)));
    if (missing.length) {
        throw new Error(`FantasyCalc's ${what} have changed: no ${missing.join(", ")}`);
    }
    return rows;
}

// FantasyCalc gives "UNK" for a player it has no MFL id for
const mflId = (player) => {
    const id = String(player.mflId || "");
    return /^\d+$/.test(id) ? id : null;
};

// Map(mflId → 30-day trend) from FantasyCalc's redraft answer. Throws as readValues does.
export function readRedraftTrends(rows) {
    const trends = new Map();
    // players left out for their trend, so a change to it isn't taken for one to the ids
    let untrended = 0;
    for (const row of checkedRows(rows, ["trend30Day", "player.mflId", "player.position"], "redraft values")) {
        const player = object(row) && object(row.player) ? row.player : null;
        const id = player && player.position !== "PICK" ? mflId(player) : null;
        if (!id || trends.has(id)) {
            continue;
        }
        if (whole(row.trend30Day)) {
            trends.set(id, row.trend30Day);
        } else {
            untrended++;
        }
    }
    if (trends.size < MIN_REDRAFT) {
        const why = untrended > trends.size ? `${untrended} had no whole trend` : "its ids may have changed";
        throw new Error(`only ${trends.size} of FantasyCalc's redraft players had MFL's id and a trend, under the ${MIN_REDRAFT} expected: ${why}`);
    }
    return trends;
}

// {players: Map(mflId → {value, trend, tier, redraft, redraftTrend}), picks: Map(name → value)} from
// FantasyCalc's dynasty answer, and `redraftTrends` from its redraft one: a trend, tier or redraft
// value it doesn't give is null, not 0, which the popup would show as "No change". Throws on an
// answer whose fields aren't there, or with too few players to be the list it was, rather than write
// a file that reads as "no values".
export function readValues(rows, redraftTrends = new Map()) {
    return withTrends(readDynasty(rows), redraftTrends);
}

function withTrends(read, redraftTrends) {
    for (const [id, player] of read.players) {
        player.redraftTrend = redraftTrends.has(id) ? redraftTrends.get(id) : null;
    }
    return read;
}

function readDynasty(rows) {
    checkedRows(rows, ["value", "trend30Day", "maybeTier", "redraftValue", "player.mflId", "player.name", "player.position"], "values");
    const players = new Map();
    const picks = new Map();
    // rows left out for their value, so a change to it isn't taken for one to the ids
    let unvalued = 0;
    for (const row of rows) {
        const player = object(row) && object(row.player) ? row.player : null;
        if (!player || !whole(row.value) || row.value < 0) {
            unvalued++;
            continue;
        }
        if (player.position === "PICK") {
            if (typeof player.name === "string" && player.name && !picks.has(player.name)) {
                picks.set(player.name, row.value);
            }
            continue;
        }
        const id = mflId(player);
        if (id && !players.has(id)) {
            players.set(id, {
                value: row.value, trend: whole(row.trend30Day) ? row.trend30Day : null, tier: whole(row.maybeTier) ? row.maybeTier : null,
                redraft: whole(row.redraftValue) && row.redraftValue >= 0 ? row.redraftValue : null
            });
        }
    }
    if (players.size < MIN_PLAYERS) {
        const why = unvalued > rows.length / 2 ? `${unvalued} of its ${rows.length} rows had no whole value` : "its ids may have changed";
        throw new Error(`only ${players.size} of FantasyCalc's players had MFL's id and a value, under the ${MIN_PLAYERS} expected: ${why}`);
    }
    return {players, picks};
}

// the file, a player a line, by id, so a day's change is a line's. `redraftAsked`: when the redraft
// trends were, as a failed redraft answer keeps the last file's (null: no trends)
export function valuesText(profile, asked, {players, picks}, redraftAsked = asked) {
    const lines = [...players.keys()].sort().map((id) => `${JSON.stringify(id)}:${JSON.stringify(players.get(id))}`);
    const head = JSON.stringify({source: "FantasyCalc", profile: PROFILES[profile], asked, redraftAsked}).slice(0, -1);
    return `${head},"players":{\n${lines.join(",\n")}\n},"picks":${JSON.stringify(Object.fromEntries(picks))}}\n`;
}

async function answer(url, fetchImpl) {
    const response = await fetchImpl(url, {signal: AbortSignal.timeout(60000)}).catch((error) => {
        throw new Error(`Couldn't load ${url}: ${networkError(error)}`);
    });
    if (!response.ok) {
        throw new Error(`Couldn't load ${url}: HTTP ${response.status}`);
    }
    const rows = await response.json().catch((error) => {
        throw new Error(`Couldn't read ${url}: ${error instanceof SyntaxError ? "not JSON" : networkError(error)}`);
    });
    return rows;
}

// {trends, asked}: the redraft trends in the hub's file, `text`, and when they were asked for; or none
function lastTrends(text) {
    const trends = new Map();
    try {
        const file = JSON.parse(text);
        for (const [id, player] of Object.entries(file.players)) {
            if (whole(player.redraftTrend)) {
                trends.set(id, player.redraftTrend);
            }
        }
        return {trends, asked: trends.size && typeof file.redraftAsked === "string" ? file.redraftAsked : null};
    } catch {
        // no file, or not one this job wrote: no trends to keep
        return {trends: new Map(), asked: null};
    }
}

// {values, redraftAsked, redraftFailed}. The redraft answer is asked for only once the dynasty one reads, so a
// dynasty answer that fails costs no redraft one; a redraft answer that fails keeps the trends of the
// hub's file, `published`, as the dynasty answer is still published, which keeps the 3 hours
async function profileValues(profile, fetchImpl, published, now) {
    const read = readDynasty(await answer(valuesUrl(profile), fetchImpl));
    try {
        return {values: withTrends(read, readRedraftTrends(await answer(valuesUrl(profile, false), fetchImpl))), redraftAsked: now.toISOString(), redraftFailed: null};
    } catch (error) {
        const last = lastTrends(published);
        return {values: withTrends(read, last.trends), redraftAsked: last.asked, redraftFailed: `${error.message}, so the last run's redraft trends were kept`};
    }
}

// The hub's source: {files: {path: text}, summary, failed: [message]}, a format that fails failing
// alone, so another's answer is still published. FantasyCalc is asked only by a run that can
// publish its answer, as a file holds when it was asked for: `published` is the hub's index (path →
// {updated}), and a format published under 3 hours ago isn't asked for again (a run by hand after
// the morning's), nor any on a dry run; the hub keeps its file. `current`: the hub's files (path →
// text).
export async function make({now = new Date(), fetchImpl = fetch, published = {}, current = new Map(), dryRun = false} = {}) {
    if (dryRun) {
        return {files: {}, summary: "not asked for on a dry run, as FantasyCalc allows once in 3 hours", failed: []};
    }
    const files = {};
    const counts = [];
    const failed = [];
    for (const profile of Object.keys(PROFILES)) {
        const updated = Date.parse((published[valuesFile(profile)] || {}).updated);
        if (now - updated < ASK_EVERY) {
            counts.push(`${profile} asked for under 3 hours ago, so kept`);
            continue;
        }
        try {
            const {values, redraftAsked, redraftFailed} = await profileValues(profile, fetchImpl, current.get(valuesFile(profile)), now);
            files[valuesFile(profile)] = valuesText(profile, now.toISOString(), values, redraftAsked);
            if (redraftFailed) {
                failed.push(Object.keys(PROFILES).length > 1 ? `${profile}: ${redraftFailed}` : redraftFailed);
            }
            const trended = [...values.players.values()].filter((each) => each.redraftTrend !== null).length;
            counts.push(`${profile} ${values.players.size} players (${trended} with a redraft trend), ${values.picks.size} picks`);
        } catch (error) {
            failed.push(Object.keys(PROFILES).length > 1 ? `${profile}: ${error.message}` : error.message);
            counts.push(`${profile} failed`);
        }
    }
    return {files, summary: counts.join("; "), failed};
}
