// Which version runs a listed league's season: `rules` in settings/<league>/<season>.json
// (docs/settings.md), read before any version's lib/ is loaded, with the versions that have a copy of
// it in their own format (<season>.<version>.json), which a beta runs. The season's file is chosen as
// v2's lib/settings.js chooses it: its own, else the newest before, else the first; with no season,
// the newest. Null for a league with no files.

import {existsSync, readFileSync, readdirSync} from "node:fs";
import {join} from "node:path";

export function seasonRules(root, leagueId, season) {
    const folder = join(root, "settings", String(leagueId));
    if (!/^\d+$/.test(String(leagueId)) || !existsSync(folder)) {
        return null;
    }
    const seasons = readdirSync(folder).map((name) => (/^(\d{4})\.json$/.exec(name) || [])[1]).filter(Boolean).sort();
    if (!seasons.length) {
        return null;
    }
    const from = season ? seasons.filter((each) => Number(each) <= Number(season)) : seasons;
    const chosen = from.length ? from[from.length - 1] : seasons[0];
    const {rules} = JSON.parse(readFileSync(join(folder, `${chosen}.json`), "utf8"));
    const copies = readdirSync(folder).map((name) => (new RegExp(`^${chosen}\\.(v\\d+)\\.json$`).exec(name) || [])[1]).filter(Boolean);
    return {season: Number(chosen), rules, copies};
}

// The version a run loads: a dry run's RULES_VERSION (`given`), else the job's beta (JOB_BETA), which
// the season's file names or has a copy for, else the one the league's file names (`named`,
// seasonRules), else v2 for a league with none. v1's lib lacks the settings, payouts and offseason
// lengths the job needs; v2's holds its rules.
export function jobVersion({named, given, beta = null, leagueId}) {
    const version = given || (named ? beta || named.rules : "v2");
    const file = named && `settings/${leagueId}/${named.season}.json`;
    if (!/^v\d+$/.test(version) || version === "v1") {
        throw new Error(given ? `RULES_VERSION must name a version from v2 on, as v2, not "${version}"`
            : beta && !given ? `JOB_BETA must name a version from v2 on, as v2, not "${version}"`
                : `${file} names "${version}" as its rules, and the job needs a version from v2 on: set JOB_BETA to one the season has a copy for`);
    }
    if (!given && named && beta && beta !== named.rules && !named.copies.includes(beta)) {
        throw new Error(`JOB_BETA is ${beta}, and ${file} neither names it nor has a copy for it (${named.season}.${beta}.json)`);
    }
    return version;
}
