// The players' trade values the NFL data hub publishes (jobs/nfl-values.mjs): FantasyCalc's, where
// they are and how they read. No DOM or fetching.

import {NFL_DATA} from "./nfl-contracts-model.js";
import {ordinal} from "../lib/payouts.js";

// each league format the hub publishes values for (jobs/nfl-values.mjs PROFILES), as a league's
// `tradeValues` setting names it: its file, versioned (a change readers of this one can't take
// publishes values/v2/ beside it), and its name as the credit under a list of values gives it
export const FORMATS = {
    "sf-half-tep": {file: "values/v1/sf-half-tep.json", name: "superflex, TE premium"}
};
export const valuesUrl = (format) => `${NFL_DATA}${FORMATS[format].file}`;
// a season's copy of the file, which the league's daily job keeps while the season is the league's
// newest and publishes with its snapshots (jobs/values-copy.mjs, which names it the same way)
export const copyFile = (format, season) => FORMATS[format].file.replace(/^values\/(v\d+)\/([\w-]+)\.json$/, `values-${season}-$2-$1.json`);
// a redraft trend kept from an earlier answer (the redraft answer failing) is shown for this long
const TREND_KEPT = 2 * 24 * 60 * 60 * 1000;

const count = (value) => Number.isInteger(value) && value >= 0;
const change = (value) => Number.isInteger(value);

// {asked (ms), players: Map(mflId → {dynasty, dynastyTrend, redraft, redraftTrend, birthdate}), picks:
// Map(name → value)}, or null for a file not as the job writes it: one with no player whole. A player
// whose dynasty value isn't whole is left out; a redraft value or trend that isn't is null, as is a
// redraft trend over two days older than the values, and a birthdate not "YYYY-MM-DD" (a file from
// before the job wrote them has none). A pick ("2027 1st", "2027 1st (Early)") is left out unless its
// value is whole.
export function readValues(json) {
    const players = json && typeof json === "object" ? json.players : null;
    const asked = json && typeof json === "object" ? Date.parse(json.asked) : NaN;
    if (!players || typeof players !== "object" || Array.isArray(players) || Number.isNaN(asked)) {
        return null;
    }
    const trendsAsked = Date.parse(json.redraftAsked);
    const freshTrends = asked - trendsAsked <= TREND_KEPT;
    const read = new Map();
    for (const [id, player] of Object.entries(players)) {
        if (player && count(player.value)) {
            read.set(id, {
                dynasty: player.value, dynastyTrend: change(player.trend) ? player.trend : null,
                redraft: count(player.redraft) ? player.redraft : null,
                redraftTrend: freshTrends && change(player.redraftTrend) ? player.redraftTrend : null,
                birthdate: typeof player.birthdate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(player.birthdate) ? player.birthdate : null
            });
        }
    }
    const picks = new Map(Object.entries(json.picks && typeof json.picks === "object" ? json.picks : {}).filter(([, value]) => count(value)));
    return read.size ? {asked, players: read, picks} : null;
}

// a season's copy read without its trends: they're the 30 days before it was last kept, which a
// member looking back would take for the season's
export function withoutTrends(read) {
    if (!read) {
        return null;
    }
    const players = new Map([...read.players].map(([id, player]) => [id, {...player, dynastyTrend: null, redraftTrend: null}]));
    return {...read, players};
}

// The name FantasyCalc gives a pick: "2027 1st (Early)" by its slot, a third of the draft each, where
// it values the draft so; "2027 1st" otherwise. A draft it doesn't value the round in yet takes the
// latest one that it does. Null: none (it values only the first few rounds).
export function pickValue(picks, {year, round, slot = null, teams}) {
    const suffix = ` ${ordinal(round)}`;
    const years = [...picks.keys()].filter((name) => name.slice(4).startsWith(suffix)).map((name) => Number(name.slice(0, 4))).filter((known) => known <= year);
    if (!years.length) {
        return null;
    }
    const name = `${Math.max(...years)}${suffix}`;
    const third = slot && teams ? (slot <= teams / 3 ? "Early" : slot > teams * 2 / 3 ? "Late" : "Mid") : null;
    const named = third && picks.has(`${name} (${third})`) ? `${name} (${third})` : name;
    return picks.has(named) ? picks.get(named) : null;
}
