// Dynasty and redraft trade values, one of the NFL data hub's sources (jobs/nfl-data.mjs):
// FantasyCalc's, from its values endpoint, within its terms (docs/design.md: NFL data). Each player is
// keyed by the MFL id FantasyCalc gives him, with his birthdate from DynastyProcess's ids.

import {PLAYER_IDS, readCsv} from "./backup-starters.mjs";
import {networkError} from "./network-error.mjs";

export const NAME = "Dynasty values";
// who the hub's page credits, a line each (what, from whom): FantasyCalc's terms ask for a link to it
// anyone can follow without JavaScript or a login
export const CREDITS = [
    {what: "Dynasty and redraft trade values", by: [["FantasyCalc", "https://fantasycalc.com"]]},
    {what: "Players' birthdates", by: [["DynastyProcess", "https://github.com/dynastyprocess/data"]]}
];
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

const BIRTHDATE = /^\d{4}-\d{2}-\d{2}$/;

// Map(mflId → "YYYY-MM-DD") from DynastyProcess's id list, read as CSV rows. Throws on a list without
// the columns.
export function readBirthdates(ids) {
    if (!ids.length || !("mfl_id" in ids[0]) || !("birthdate" in ids[0])) {
        throw new Error("DynastyProcess's player ids have changed: no mfl_id or birthdate");
    }
    return new Map(ids.filter((row) => /^\d+$/.test(row.mfl_id) && BIRTHDATE.test(row.birthdate)).map((row) => [row.mfl_id, row.birthdate]));
}

async function fetched(url, fetchImpl, read, what) {
    const response = await fetchImpl(url, {signal: AbortSignal.timeout(60000)}).catch((error) => {
        throw new Error(`Couldn't load ${url}: ${networkError(error)}`);
    });
    if (!response.ok) {
        throw new Error(`Couldn't load ${url}: HTTP ${response.status}`);
    }
    return read(response).catch((error) => {
        throw new Error(`Couldn't read ${url}: ${error instanceof SyntaxError ? `not ${what}` : networkError(error)}`);
    });
}

const answer = (url, fetchImpl) => fetched(url, fetchImpl, (response) => response.json(), "JSON");

// {players, redraftAsked} of the hub's file, `text`; none for no file, or one this job didn't write
function lastFile(text) {
    try {
        const file = JSON.parse(text);
        return {players: object(file.players) ? file.players : {}, redraftAsked: file.redraftAsked};
    } catch {
        return {players: {}, redraftAsked: null};
    }
}

// {trends, asked}: the redraft trends in the hub's file, `text`, and when they were asked for; or none
function lastTrends(text) {
    const file = lastFile(text);
    const trends = new Map(Object.entries(file.players).filter(([, player]) => object(player) && whole(player.redraftTrend)).map(([id, player]) => [id, player.redraftTrend]));
    return {trends, asked: trends.size && typeof file.redraftAsked === "string" ? file.redraftAsked : null};
}

function withBirthdates(read, birthdates) {
    for (const [id, player] of read.players) {
        player.birthdate = birthdates.get(id) || null;
    }
    return read;
}

// the birthdates of the hub's file, `text`, as DynastyProcess's list gave them on its last run
const lastBirthdates = (text) => new Map(Object.entries(lastFile(text).players)
    .filter(([, player]) => object(player) && BIRTHDATE.test(player.birthdate)).map(([id, player]) => [id, player.birthdate]));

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

// FantasyCalc gives no ages; DynastyProcess's list has a birthdate for nearly every player it values
// (393 of 393, December 2026), so under half is a list whose ids have changed
async function birthdatesFor(read, birthdates, published) {
    try {
        const known = await birthdates();
        const matched = [...read.players.keys()].filter((id) => known.has(id)).length;
        if (matched < read.players.size / 2) {
            throw new Error(`only ${matched} of FantasyCalc's ${read.players.size} players had a birthdate in DynastyProcess's ids: they may have changed`);
        }
        return {values: withBirthdates(read, known), failed: null};
    } catch (error) {
        return {values: withBirthdates(read, lastBirthdates(published)), failed: `${error.message}, so the last run's birthdates were kept`};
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
    // asked for once a run, and only once a format is
    let ids = null;
    const birthdates = () => {
        ids = ids || fetched(PLAYER_IDS, fetchImpl, (response) => response.text().then(readCsv), "CSV").then(readBirthdates);
        return ids;
    };
    for (const profile of Object.keys(PROFILES)) {
        const updated = Date.parse((published[valuesFile(profile)] || {}).updated);
        if (now - updated < ASK_EVERY) {
            counts.push(`${profile} asked for under 3 hours ago, so kept`);
            continue;
        }
        try {
            const published = current.get(valuesFile(profile));
            const trended = await profileValues(profile, fetchImpl, published, now);
            const {values, failed: birthdatesFailed} = await birthdatesFor(trended.values, birthdates, published);
            files[valuesFile(profile)] = valuesText(profile, now.toISOString(), values, trended.redraftAsked);
            for (const message of [trended.redraftFailed, birthdatesFailed].filter(Boolean)) {
                failed.push(Object.keys(PROFILES).length > 1 ? `${profile}: ${message}` : message);
            }
            const withTrend = [...values.players.values()].filter((each) => each.redraftTrend !== null).length;
            const born = [...values.players.values()].filter((each) => each.birthdate !== null).length;
            counts.push(`${profile} ${values.players.size} players (${withTrend} with a redraft trend, ${born} a birthdate), ${values.picks.size} picks`);
        } catch (error) {
            failed.push(Object.keys(PROFILES).length > 1 ? `${profile}: ${error.message}` : error.message);
            counts.push(`${profile} failed`);
        }
    }
    return {files, summary: counts.join("; "), failed};
}
