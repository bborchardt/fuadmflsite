// The settings of the league a page or the daily job is for (docs/settings.md): the defaults, under a
// listed league's own file for the season. An unlisted league is a test league: the defaults or a
// listed league's values (`extends`), under the settings line in its header. The daily job can't read
// a header, so only its dry run takes the same line, from MFL_SETTINGS. A listed league ignores that
// line, so a test league's header pasted into it changes nothing.

import data from "./settings-data.js";

// the zones MFL's Franchise setup › Customize › Time Zone offers, by the letters it writes after a time
export const ZONES = {ET: "America/New_York", CT: "America/Chicago", MT: "America/Denver", PT: "America/Los_Angeles", AKT: "America/Anchorage", HT: "Pacific/Honolulu", GMT: "UTC"};
const CHOICES = {
    timeZone: Object.keys(ZONES),
    "playoffs.wildcardsBy": ["allPlay", "standings"],
    "playoffs.allPlayTiesBy": ["standings", "points"],
    draftOrder: ["standingsThenPlayoffFinish", "allPlayThenPlayoffFinish"],
    tradeValues: ["none", "sf-half-tep"]
};
// taken whole: its positions are the ones a league uses
const WHOLE = ["rookieScale.firstPick", "rookieScale.firstPickFromRank"];
// a league has one of each pair: setting either drops the other it would otherwise inherit
const EITHER = {
    "rookieScale.firstPick": "firstPickFromRank", "rookieScale.firstPickFromRank": "firstPick",
    "payouts.allPlayPerGameOver500": "allPlayTop", "payouts.allPlayTop": "allPlayPerGameOver500",
    "payouts.places": "placeAmounts", "payouts.placeAmounts": "places"
};
const LISTS = {
    "payouts.places": (item) => isAmount(item) && item <= 1,
    "payouts.placeAmounts": (item) => isAmount(item),
    "payouts.allPlayTop": (item) => isAmount(item),
    // lib/rounds.js; only these keys, so a misspelt one isn't quietly left out. `advance` on a ranked
    // round before the last, and only there: Scores draws its cutoff from it while it's played
    "playoffs.rounds": (item, i, list) => isObject(item) && Object.keys(item).every((name) => ["weeks", "headToHead", "advance"].includes(name))
        && Number.isInteger(item.weeks) && item.weeks >= 1 && typeof item.headToHead === "boolean"
        && (!item.headToHead && i < list.length - 1 ? Number.isInteger(item.advance) && item.advance >= 1 : !("advance" in item)),
    renumberedFranchises: (item) => isObject(item) && typeof item.was === "string" && typeof item.now === "string" && isAmount(item.through)
};

// numbers the rules divide by, count with or take as a share; any other is an amount, 0 or more
const COUNT = {min: 1, whole: true};
const SHARE = {max: 1};
const NUMBERS = {
    "roster.min": {whole: true},
    "roster.max": COUNT,
    "weeks.tradeDeadline": COUNT,
    "franchiseTag.averageOfTop": COUNT,
    "rookieScale.dropPerPick": SHARE,
    "cutPenalty.shareOfRemainingContract": SHARE,
    // lengths are drawn as a button each, as v2 loads
    "contracts.maxYears": {...COUNT, max: 30},
    "contracts.defaultYears": COUNT,
    "playoffs.teams": COUNT,
    "playoffs.byes": {whole: true}
};
// each pair's first can't be over its second
const ORDERED = [["roster", "min", "max"], ["contracts", "defaultYears", "maxYears"]];

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isAmount = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;
const has = (object, name) => Object.prototype.hasOwnProperty.call(object, name);

// a listed league's `data`: fuad.js builds a URL from it as the bundle loads, so one the parser
// refuses would stop every page (tests/settings.test.mjs holds each file to it)
export function isDataAddress(value) {
    try {
        const url = new URL(value);
        return url.protocol === "https:" && url.href === value && value.endsWith("/") && !url.search && !url.hash;
    } catch (error) {
        return false;
    }
}

function merged(base, over, path = "") {
    const result = {...base};
    Object.keys(over).forEach((name) => {
        const here = path ? `${path}.${name}` : name;
        result[name] = isObject(over[name]) && isObject(base[name]) && !WHOLE.includes(here) ? merged(base[name], over[name], here) : over[name];
        if (EITHER[here]) {
            delete result[EITHER[here]];
        }
    });
    return result;
}

// why `value` can't be `path`'s, a setting `model` holds an example of; null if it can
function fault(path, value, model) {
    if (LISTS[path]) {
        return Array.isArray(value) && value.every(LISTS[path]) ? null : "isn't a list of the right values";
    }
    if (CHOICES[path] && !CHOICES[path].includes(value)) {
        return `must be one of ${CHOICES[path].join(", ")}`;
    }
    if (path === "rookieScale.firstPickFromRank") {
        return isObject(value) && Object.keys(value).length && Object.values(value).every((rank) => Number.isInteger(rank) && rank >= 1)
            ? null : "must name each position's rank, a whole number from 1";
    }
    if (WHOLE.includes(path)) {
        return isObject(value) && Object.keys(value).length && Object.values(value).every(isAmount) ? null : "must name each position's amount";
    }
    if (typeof model === "number") {
        const {min = 0, max = Infinity, whole = false} = NUMBERS[path] || {};
        if (!isAmount(value) || value < min || value > max || (whole && !Number.isInteger(value))) {
            return `must be a ${whole ? "whole " : ""}number, ${min} or more${max < Infinity ? ` and at most ${max}` : ""}`;
        }
        return null;
    }
    if (typeof value !== typeof model || Array.isArray(value) !== Array.isArray(model)) {
        return `must be a ${typeof model}`;
    }
    return null;
}

// A header's values that can be used, as {values, changes: [{path, value}], problems: ["path why"]}
function checked(header, base, path = "") {
    const values = {};
    const changes = [];
    const problems = [];
    Object.keys(header).forEach((name) => {
        const here = path ? `${path}.${name}` : name;
        if (!has(base, name) && !(EITHER[here] && has(base, EITHER[here]))) {
            problems.push(`${here} isn't a setting`);
        } else if (isObject(base[name]) && !WHOLE.includes(here)) {
            if (isObject(header[name])) {
                const inner = checked(header[name], base[name], here);
                values[name] = inner.values;
                changes.push(...inner.changes);
                problems.push(...inner.problems);
            } else {
                problems.push(`${here} must be an object`);
            }
        } else {
            const why = fault(here, header[name], base[name]);
            if (why) {
                problems.push(`${here} ${why}`);
            } else {
                values[name] = header[name];
                changes.push({path: here, value: header[name]});
            }
        }
    });
    return {values, changes, problems};
}

// so what's kept for a test league is dropped when its settings change
function fingerprint(text) {
    let hash = 5381;
    for (let i = 0; i < text.length; i++) {
        hash = (hash * 33 + text.charCodeAt(i)) % 2147483647;
    }
    return hash.toString(36);
}

// {settings, league}: `league` says how they were arrived at. `league.snapshots` is whether there are
// published franchise salaries to read (`data`, where the league's daily job publishes): a test league
// has them only from the listed league it extends.
export function resolveSettings({defaults, leagues}, id, header) {
    const listed = id !== undefined && id !== null && has(leagues, String(id));
    if (listed) {
        const settings = merged(defaults, leagues[id]);
        return {settings, league: {id: String(id), listed, test: false, base: null, changes: [], problems: [], snapshots: Boolean(settings.data), keyId: String(id)}};
    }
    const problems = [];
    let own = {};
    if (header !== undefined && header !== null) {
        if (isObject(header)) {
            own = header;
        } else {
            problems.push("the settings line must be an object");
        }
    }
    const {extends: parent, ...rest} = own;
    // snapshots hold a listed league's franchises, so a test league reads only those it extends
    if (has(rest, "data")) {
        delete rest.data;
        problems.push("data comes from the listed league a test league extends");
    }
    let base = null;
    if (parent !== undefined) {
        if (has(leagues, String(parent))) {
            base = String(parent);
        } else {
            problems.push(`extends names ${parent}, which isn't a listed league`);
        }
    }
    const under = base ? merged(defaults, leagues[base]) : defaults;
    const {values, changes: wanted, problems: faults} = checked(rest, under);
    let changes = wanted;
    ORDERED.forEach(([group, low, high]) => {
        const both = {...under[group], ...values[group]};
        if (both[low] > both[high]) {
            delete values[group][low];
            delete values[group][high];
            changes = changes.filter((change) => change.path !== `${group}.${low}` && change.path !== `${group}.${high}`);
            faults.push(`${group}.${low} can't be over ${group}.${high}`);
        }
    });
    const settings = merged(under, values);
    return {
        settings,
        league: {
            id: id === undefined || id === null ? null : String(id),
            listed,
            test: true,
            base,
            baseName: base ? under.wordmark : null,
            changes,
            problems: [...problems, ...faults],
            snapshots: Boolean(settings.data),
            keyId: `${id}-${fingerprint(JSON.stringify(settings))}`
        }
    };
}

// the league a page is for: `location` as window.location, `pageLeague` the page's league_id
export function leagueIdIn(location, pageLeague) {
    return (location.pathname.match(/\/home\/(\d+)/) || [])[1]
        || new URLSearchParams(location.search).get("L")
        || pageLeague;
}

// Each listed league's values for `season`: its file for that season, or its newest before. A season
// before its first file takes that first one, so a past season shows under the rules it has. With no
// season, its newest.
export function seasonEntries(leagues, season) {
    const entries = {};
    Object.keys(leagues).forEach((id) => {
        const seasons = Object.keys(leagues[id]).sort();
        const from = season ? seasons.filter((each) => Number(each) <= Number(season)) : seasons;
        const entry = leagues[id][from.length ? from[from.length - 1] : seasons[0]];
        // null: a file this version can't read, which leaves the league unlisted here
        if (entry) {
            entries[id] = entry;
        }
    });
    return entries;
}

// the season a page is for, from its address (/2026/home/48571) or MFL's own `year`
export function seasonIn(location, pageYear) {
    return (location.pathname.match(/^\/(\d{4})\//) || [])[1] || (pageYear ? String(pageYear) : null);
}

// what can't be parsed is left as text, which resolveSettings reports as a problem
function runSettings(text) {
    try {
        const parsed = JSON.parse(text);
        return parsed === null ? text : parsed;
    } catch (error) {
        return text;
    }
}

// Node's own, as a script on the page could define a `process`
const env = globalThis.process && globalThis.process.versions && globalThis.process.versions.node ? globalThis.process.env : null;

const season = env ? env.SEASON : seasonIn(window.location, window.year);
const listed = {defaults: data.defaults, leagues: seasonEntries(data.leagues, season)};

const resolved = env
    ? resolveSettings(listed, env.MFL_LEAGUE_ID, env.DRY_RUN === "true" && env.MFL_SETTINGS ? runSettings(env.MFL_SETTINGS) : undefined)
    : resolveSettings(listed, leagueIdIn(window.location, window.league_id), window.fuadSettings);

export const league = resolved.league;

export default resolved.settings;
