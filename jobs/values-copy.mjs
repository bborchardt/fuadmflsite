// The season's copy of the players' trade values (docs/design.md: A season keeps the values it ended
// with): the NFL data hub's file in the league's format, kept in league-data and published with the
// snapshots, so a season the league has renewed from shows the values it turned over with.

import {existsSync, mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {PROFILES, valuesFile} from "./nfl-values.mjs";
import {withCause} from "./network-error.mjs";

// the hub's Pages address, which v2 reads too (site/v2/ui/nfl-contracts-model.js NFL_DATA)
export const HUB = "https://bborchardt.github.io/fuad-nfl-data/";

// as v2 names it (site/v2/ui/nfl-values-model.js copyFile): values/v1/sf-half-tep.json's 2026 copy is
// values-2026-sf-half-tep-v1.json
export const copyName = (format, season) => valuesFile(format).replace(/^values\/(v\d+)\/([\w-]+)\.json$/, `values-${season}-$2-$1.json`);

// a file as the hub's job writes it, as v2 would read it (site/v2/ui/nfl-values-model.js readValues):
// when it was asked, and a player with a whole value
function readable(text) {
    try {
        const json = JSON.parse(text);
        const players = json && json.players;
        return !Number.isNaN(Date.parse(json.asked)) && Boolean(players) && typeof players === "object" && !Array.isArray(players)
            && Object.values(players).some((player) => player && Number.isInteger(player.value) && player.value >= 0);
    } catch (error) {
        return false;
    }
}

// whether it wrote one. Each run writes this season's, so the last before the league renews stays as
// the season's; a run that can't have the file leaves yesterday's, as the next will catch up. `state`:
// the league chores' (league-state.mjs), null when they couldn't read the league.
export async function run(ctx, state, fetchImpl = fetch) {
    const {lib, dryRun, season, dataDir, dataIsThisLeagues, userAgent, log} = ctx;
    const {default: settings} = lib.settings;
    const {asArray} = lib.mfl;
    const format = settings.tradeValues;
    // a dry run of another league leaves this one's copies alone
    if (!dataIsThisLeagues || !Object.prototype.hasOwnProperty.call(PROFILES, format)) {
        return false;
    }
    // The run's season is the year's until January (daily.mjs leagueSeason), so a league renewed in
    // December is told by its export listing the next, which v2 goes by too (ui/context.js laterSeason):
    // from then the copy is final, as browsers keep it a year. Unread, it waits for the next run.
    if (!state) {
        log(`The league couldn't be read, so the ${season} values copy is kept as it was.`);
        return false;
    }
    const history = state.league && state.league.history;
    if (asArray(history && history.league).some((entry) => Number(entry && entry.year) > season)) {
        return false;
    }
    const url = HUB + valuesFile(format);
    let text;
    try {
        const response = await fetchImpl(url, {headers: {"User-Agent": userAgent}, cache: "no-store"});
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        text = await response.text();
    } catch (error) {
        log(`Couldn't have the NFL data hub's ${valuesFile(format)} (${withCause(error)}); the ${season} values copy is kept as it was.`);
        return false;
    }
    if (!readable(text)) {
        throw new Error(`the NFL data hub's ${valuesFile(format)} isn't as its job writes it, so the ${season} values copy is kept as it was`);
    }
    const name = copyName(format, season);
    const file = join(dataDir, "data", name);
    if (existsSync(file) && readFileSync(file, "utf8") === text) {
        return false;
    }
    if (dryRun) {
        log(`Dry run: would copy the values to ${name}.`);
        return false;
    }
    mkdirSync(join(dataDir, "data"), {recursive: true});
    writeFileSync(file, text);
    // the run's log, not the chore log the commissioner reads, which a copy a day would crowd
    log(`Copied the values to ${name}.`);
    return true;
}
