// Dynasty trade values, one of the NFL data hub's sources (jobs/nfl-data.mjs): FantasyCalc's, from
// its values endpoint, within its terms (docs/design.md: NFL data). Each player is keyed by the MFL
// id FantasyCalc gives him.

import {networkError} from "./network-error.mjs";

export const NAME = "Dynasty values";
// who the hub's page credits, a line each (what, from whom): FantasyCalc's terms ask for a link to it
// anyone can follow without JavaScript or a login
export const CREDITS = [{what: "Dynasty trade values", by: [["FantasyCalc", "https://fantasycalc.com"]]}];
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
// FantasyCalc's terms: each format asked for at most once in this long (docs/design.md: NFL data)
export const ASK_EVERY = 3 * 60 * 60 * 1000;

export const valuesUrl = (profile) => `${VALUES}?${new URLSearchParams({isDynasty: "true", ...Object.fromEntries(Object.entries(PROFILES[profile]).map(([key, value]) => [key, String(value)]))})}`;

const whole = (number) => Number.isInteger(number);

// {players: Map(mflId → {value, trend, tier}), picks: Map(name → value)} from FantasyCalc's answer.
// Throws on one whose fields aren't there, or with too few players to be the list it was, rather
// than write a file that reads as "no values".
export function readValues(rows) {
    if (!Array.isArray(rows) || !rows.length) {
        throw new Error("FantasyCalc's values aren't a list");
    }
    const object = (value) => Boolean(value) && typeof value === "object";
    // fields checked on the first player's row, as FantasyCalc may list a pick first
    const first = rows.find((row) => object(row) && object(row.player) && row.player.position !== "PICK") || {};
    const missing = ["value", "trend30Day", "maybeTier"].filter((field) => !(field in first))
        .concat(["mflId", "name", "position"].filter((field) => !(object(first.player) && field in first.player)).map((field) => `player.${field}`));
    if (missing.length) {
        throw new Error(`FantasyCalc's values have changed: no ${missing.join(", ")}`);
    }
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
        // FantasyCalc gives "UNK" for a player it has no MFL id for
        const id = String(player.mflId || "");
        if (/^\d+$/.test(id) && !players.has(id)) {
            players.set(id, {value: row.value, trend: whole(row.trend30Day) ? row.trend30Day : 0, tier: whole(row.maybeTier) ? row.maybeTier : null});
        }
    }
    if (players.size < MIN_PLAYERS) {
        const why = unvalued > rows.length / 2 ? `${unvalued} of its ${rows.length} rows had no whole value` : "its ids may have changed";
        throw new Error(`only ${players.size} of FantasyCalc's players had MFL's id and a value, under the ${MIN_PLAYERS} expected: ${why}`);
    }
    return {players, picks};
}

// the file, a player a line, by id, so a day's change is a line's
export function valuesText(profile, asked, {players, picks}) {
    const lines = [...players.keys()].sort().map((id) => `${JSON.stringify(id)}:${JSON.stringify(players.get(id))}`);
    const head = JSON.stringify({source: "FantasyCalc", profile: PROFILES[profile], asked}).slice(0, -1);
    return `${head},"players":{\n${lines.join(",\n")}\n},"picks":${JSON.stringify(Object.fromEntries(picks))}}\n`;
}

async function profileValues(profile, fetchImpl) {
    const url = valuesUrl(profile);
    const response = await fetchImpl(url, {signal: AbortSignal.timeout(60000)}).catch((error) => {
        throw new Error(`Couldn't load ${url}: ${networkError(error)}`);
    });
    if (!response.ok) {
        throw new Error(`Couldn't load ${url}: HTTP ${response.status}`);
    }
    const rows = await response.json().catch((error) => {
        throw new Error(`Couldn't read ${url}: ${error instanceof SyntaxError ? "not JSON" : networkError(error)}`);
    });
    return readValues(rows);
}

// The hub's source: {files: {path: text}, summary, failed: [message]}, a format that fails failing
// alone, so another's answer is still published. FantasyCalc is asked only by a run that can
// publish its answer, as a file holds when it was asked for: `published` is the hub's index (path →
// {updated}), and a format published under 3 hours ago isn't asked for again (a run by hand after
// the morning's), nor any on a dry run; the hub keeps its file.
export async function make({now = new Date(), fetchImpl = fetch, published = {}, dryRun = false} = {}) {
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
            const values = await profileValues(profile, fetchImpl);
            files[valuesFile(profile)] = valuesText(profile, now.toISOString(), values);
            counts.push(`${profile} ${values.players.size} players, ${values.picks.size} picks`);
        } catch (error) {
            failed.push(Object.keys(PROFILES).length > 1 ? `${profile}: ${error.message}` : error.message);
            counts.push(`${profile} failed`);
        }
    }
    return {files, summary: counts.join("; "), failed};
}
