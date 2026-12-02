// Which version runs a listed league's season: `rules` in settings/<league>/<season>.json
// (docs/settings.md), read before any version's lib/ is loaded. The season's file is chosen as v2's
// lib/settings.js chooses it: its own, else the newest before, else the first; with no season, the
// newest. Null for a league with no files.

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
    return {season: Number(chosen), rules};
}
